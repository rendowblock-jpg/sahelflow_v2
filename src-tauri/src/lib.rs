#![cfg_attr(debug_assertions, allow(dead_code))]

// SahelFlow Tauri library entry.
//
// Dev vs production:
//   - `tauri dev`: the user runs `bun run dev` manually. This hook does
//     nothing (cfg!(debug_assertions) is true) — preserves hot-reload.
//   - `tauri build` (release): this hook migrates the active database,
//     starts the mandatory Next.js server, proves readiness, and then starts
//     the degradable WhatsApp sidecar.

mod child_containment;
mod device_binding;
mod installation_root_key;
mod installation_root_rotation;
#[cfg_attr(debug_assertions, allow(dead_code))]
mod launch_screen;
mod license_clock;
mod migration_coordinator;
pub mod native_splash;
mod packaged_auth;
mod packaged_runtime;
mod process_authority;
mod runtime_integrity;
mod runtime_protocol;
mod runtime_supervisor;
mod second_launch;

#[cfg(not(debug_assertions))]
fn compiled_license_configuration() -> [(&'static str, &'static str); 3] {
    [
        ("SF_LICENSE_SERVICE_URL", env!("SF_LICENSE_SERVICE_URL")),
        (
            "SF_LICENSE_TRIAL_PUBLIC_KEYS",
            env!("SF_LICENSE_TRIAL_PUBLIC_KEYS"),
        ),
        (
            "SF_LICENSE_PERMANENT_PUBLIC_KEYS",
            env!("SF_LICENSE_PERMANENT_PUBLIC_KEYS"),
        ),
    ]
}

#[cfg(debug_assertions)]
fn compiled_license_configuration() -> [(&'static str, &'static str); 3] {
    [
        (
            "SF_LICENSE_SERVICE_URL",
            option_env!("SF_LICENSE_SERVICE_URL").unwrap_or(""),
        ),
        (
            "SF_LICENSE_TRIAL_PUBLIC_KEYS",
            option_env!("SF_LICENSE_TRIAL_PUBLIC_KEYS").unwrap_or(""),
        ),
        (
            "SF_LICENSE_PERMANENT_PUBLIC_KEYS",
            option_env!("SF_LICENSE_PERMANENT_PUBLIC_KEYS").unwrap_or(""),
        ),
    ]
}
mod startup_recovery;
mod startup_trace_history;
mod tray;
mod update_progress;
mod warm_set;

use runtime_protocol::RuntimeProtocol;
use runtime_supervisor::{RestartDecision, RuntimeSupervisor};
use std::ffi::OsString;
use std::io::{Error as IoError, ErrorKind, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU8, Ordering};
use std::time::{Duration, Instant};
#[cfg(not(debug_assertions))]
use tauri::Manager;

const SHUTDOWN_IDLE: u8 = 0;
const SHUTDOWN_RUNNING: u8 = 1;
const SHUTDOWN_COMPLETE: u8 = 2;

/// How long an update waits for a normal close that is already running.
#[cfg_attr(debug_assertions, allow(dead_code))]
const UPDATE_SHUTDOWN_WAIT: std::time::Duration = std::time::Duration::from_secs(20);

/// Coordinates one normal-close owner without blocking Tauri's event loop.
#[derive(Default)]
struct ShutdownCoordinator {
    phase: AtomicU8,
}

impl ShutdownCoordinator {
    fn begin(&self) -> bool {
        self.phase
            .compare_exchange(
                SHUTDOWN_IDLE,
                SHUTDOWN_RUNNING,
                Ordering::AcqRel,
                Ordering::Acquire,
            )
            .is_ok()
    }

    fn finish(&self) {
        self.phase.store(SHUTDOWN_COMPLETE, Ordering::Release);
    }

    fn is_finished(&self) -> bool {
        self.phase.load(Ordering::Acquire) == SHUTDOWN_COMPLETE
    }

    /// True once a normal close or an update owns the shutdown.
    fn has_begun(&self) -> bool {
        self.phase.load(Ordering::Acquire) != SHUTDOWN_IDLE
    }
}

/// Handles to spawned child processes (Next.js server + WhatsApp sidecar)
/// kept in app state so they can be killed on app exit.
struct SpawnedChildren {
    server: Option<child_containment::ContainedChild>,
    sidecar: Option<child_containment::ContainedChild>,
    sidecar_starting: Option<u64>,
    shutdown_authority: Option<RuntimeShutdownAuthority>,
    supervisor: RuntimeSupervisor,
}

impl SpawnedChildren {
    fn new() -> Self {
        Self {
            server: None,
            sidecar: None,
            sidecar_starting: None,
            shutdown_authority: None,
            supervisor: RuntimeSupervisor::default(),
        }
    }

    fn kill_all(&mut self) {
        self.supervisor.begin_shutdown();
        self.sidecar_starting = None;
        if self.server.is_some() {
            if let Some(authority) = self.shutdown_authority.take() {
                if let Err(error) = authority.flush_compile_cache() {
                    eprintln!(
                        "[sahelflow] compile cache could not be flushed before shutdown: {error}"
                    );
                }
            }
        }
        if let Some(child) = self.server.take() {
            match stop_process_tree(&child, "Next.js server") {
                Ok(()) => eprintln!("[sahelflow] killed Next.js server tree on exit"),
                Err(error) => eprintln!(
                    "[sahelflow] CRITICAL: Next.js server tree did not stop cleanly on exit: {error}"
                ),
            }
        }
        if let Some(child) = self.sidecar.take() {
            match stop_process_tree(&child, "WhatsApp sidecar") {
                Ok(()) => eprintln!("[sahelflow] killed WhatsApp sidecar tree on exit"),
                Err(error) => eprintln!(
                    "[sahelflow] CRITICAL: WhatsApp sidecar tree did not stop cleanly on exit: {error}"
                ),
            }
        }
    }
}

/// Sidecar respawn backoff state. The attempt counter resets when the sidecar
/// ran successfully for more than 60 seconds before crashing.
#[derive(Default)]
struct SidecarRespawnState {
    generation: u64,
    attempts: u8,
    last_spawn: Option<Instant>,
}

impl SidecarRespawnState {
    fn register_spawn(&mut self, generation: u64) {
        if self.generation != generation {
            self.generation = generation;
            self.attempts = 0;
        }
        self.last_spawn = Some(Instant::now());
    }

    fn next_attempt(&mut self, generation: u64) -> Option<(u64, u8)> {
        if self.generation != generation {
            return None;
        }
        let alive = self.last_spawn?.elapsed().as_secs();
        if alive >= 60 {
            self.attempts = 0;
        }
        self.attempts = self.attempts.saturating_add(1);
        Some((alive, self.attempts))
    }
}

/// Seconds to wait before respawning the WhatsApp sidecar after crash number
/// `attempt`: 5 s, 15 s, 60 s, then every 5 minutes without end. The inbox must
/// come back on its own, so there is no attempt after which we stop trying.
fn sidecar_respawn_delay_seconds(attempt: u8) -> u64 {
    match attempt {
        0 | 1 => 5,
        2 => 15,
        3 => 60,
        _ => 300,
    }
}

struct SpawnedRuntime {
    protocol: RuntimeProtocol,
    generation: u64,
}

struct PreparedRuntime {
    server_js: PathBuf,
    runtime_path: String,
}

const SIDECAR_NAME: &str = "sahelflow-whatsapp";
/// FD-063 MCP-11b: the stdio bridge an MCP client launches. The desktop app
/// never runs it; it only tells the web runtime where it is installed so the
/// Connected agents dialog can hand the seller a ready client configuration.
const MCP_BRIDGE_NAME: &str = "sahelflow-mcp";
const PROCESS_TREE_STOP_TIMEOUT: Duration = Duration::from_secs(10);
/// Time allowed until the server accepts a connection. The installed
/// Internal.42 cold open spent ~67s in that read and was then killed because
/// the same clock also covered database readiness. Semantic readiness has its
/// own budget once the port is open (`READY_AFTER_LISTENING`).
const MANDATORY_RUNTIME_READY_TIMEOUT: Duration = Duration::from_secs(150);
const RUNTIME_STDERR_CLASSIFICATIONS: &[(&str, &str)] = &[
    ("SF_ROTATION_STAGE_LEASE", "rotation-lease-stage"),
    (
        "SF_ROTATION_STAGE_RUNTIME_STOP",
        "rotation-runtime-stop-stage",
    ),
    (
        "SF_ROTATION_STAGE_TARGET_DISCOVERY",
        "rotation-target-discovery-stage",
    ),
    (
        "SF_ROTATION_STAGE_ROOT_LOADING",
        "rotation-root-loading-stage",
    ),
    ("SF_ROTATION_STAGE_DATABASE_CLIENT", "rotation-client-stage"),
    (
        "SF_ROTATION_STAGE_DATABASE_CONNECT",
        "rotation-connect-stage",
    ),
    ("SF_ROTATION_STAGE_CUSTOMERS", "rotation-customers-stage"),
    ("SF_ROTATION_STAGE_ORDERS", "rotation-orders-stage"),
    (
        "SF_ROTATION_STAGE_CONVERSATIONS",
        "rotation-conversations-stage",
    ),
    ("SF_ROTATION_STAGE_MESSAGES", "rotation-messages-stage"),
    ("SF_ROTATION_STAGE_SECRETS", "rotation-secrets-stage"),
    (
        "SF_ROTATION_STAGE_DATABASE_DISCONNECT",
        "rotation-disconnect-stage",
    ),
    (
        "SF_ROTATION_STAGE_ROOT_COMMIT",
        "rotation-root-commit-stage",
    ),
    ("SF_NODE_ENTRYPOINT_MISSING", "node-entrypoint-missing"),
    ("SF_NODE_ENTRYPOINT_INVALID", "node-entrypoint-invalid"),
    (
        "PRISMACLIENTINITIALIZATIONERROR",
        "prisma-initialization-failed",
    ),
    ("ERR_DLOPEN_FAILED", "native-module-load-failed"),
    ("MODULE_NOT_FOUND", "module-not-found"),
    ("EACCES", "access-denied"),
    ("EPERM", "operation-not-permitted"),
    ("ENOENT", "file-not-found"),
    ("EISDIR", "path-is-directory"),
];
const NODE_ENTRYPOINT_ENV: &str = "SF_NODE_ENTRYPOINT";
const NODE_ENTRYPOINT_BOOTSTRAP: &str = r#"(entry=>{const fs=require('fs'),crypto=require('crypto'),frame=Buffer.alloc(40);let offset=0;while(offset<frame.length){const read=fs.readSync(0,frame,offset,frame.length-offset,null);if(read===0){frame.fill(0);throw Error('SF_INSTALLATION_ROOT_FRAME_missing')}offset+=read}const extra=Buffer.alloc(1),extraRead=fs.readSync(0,extra,0,1,null);extra.fill(0);const expected=Buffer.from('SFRK0001','ascii');if(extraRead!==0||!crypto.timingSafeEqual(frame.subarray(0,8),expected)){frame.fill(0);throw Error('SF_INSTALLATION_ROOT_FRAME_invalid')}const key=Buffer.alloc(32);frame.copy(key,0,8);frame.fill(0);let used=false;const symbol=Symbol.for('sahelflow.installation-root.v1');Object.defineProperty(globalThis,symbol,{configurable:true,enumerable:false,value:()=>{if(used)throw Error('SF_INSTALLATION_ROOT_FRAME_consumed');used=true;delete globalThis[symbol];return key}});if(!entry)throw(Error('SF_NODE_ENTRYPOINT_missing'));if(entry.length<3||entry[1]!==':'||entry[2]!=='/')throw(Error('SF_NODE_ENTRYPOINT_invalid'));process.argv[1]=entry;require(entry)})(process.env.SF_NODE_ENTRYPOINT)"#;

fn node_entrypoint_environment_value(path: &Path) -> Result<String, IoError> {
    let raw = path.to_str().ok_or_else(|| {
        IoError::new(
            ErrorKind::InvalidData,
            "the installed Node entrypoint is not valid Unicode",
        )
    })?;

    #[cfg(windows)]
    {
        // Tauri may return an MSI resource path in Win32 verbatim form
        // (`\\?\C:\...`). Node's CommonJS realpath resolver does not accept
        // that namespace reliably. Keep the already validated protected file,
        // but transport it as an ordinary absolute drive path with separators
        // that do not cross another Windows escaping boundary.
        let conventional = raw.strip_prefix(r"\\?\").unwrap_or(raw);
        let normalized = conventional.replace('\\', "/");
        let bytes = normalized.as_bytes();
        if bytes.len() < 3
            || !bytes[0].is_ascii_alphabetic()
            || bytes[1] != b':'
            || bytes[2] != b'/'
        {
            return Err(IoError::new(
                ErrorKind::InvalidData,
                "the installed Node entrypoint is not an absolute local drive path",
            ));
        }
        Ok(normalized)
    }

    #[cfg(not(windows))]
    {
        if !path.is_absolute() {
            return Err(IoError::new(
                ErrorKind::InvalidData,
                "the installed Node entrypoint is not absolute",
            ));
        }
        Ok(raw.to_owned())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let rotate_installation_root =
        std::env::args_os().any(|argument| argument == "--rotate-installation-root");
    let builder = tauri::Builder::default();
    // A rotation invocation must reach its explicit live-runtime proof. The
    // Windows single-instance plugin otherwise forwards the arguments to the
    // existing UI process and terminates this command with a false exit 0.
    let builder = if rotate_installation_root {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            second_launch::handle(app);
        }))
    };
    let application = builder
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        // On Windows the updater starts the installer and ends this process
        // straight away. The before-exit hook that stops the contained trees
        // first is a property of each update, so it is attached where the
        // update is created: `check_for_update` below.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            check_for_update,
            download_update,
            install_downloaded_update
        ])
        .on_window_event(|_window, _event| {
            #[cfg(not(debug_assertions))]
            if _window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = _event {
                    api.prevent_close();
                    if tray::should_minimize_to_tray() {
                        // Keep WhatsApp sync and native desktop notifications
                        // running silently in the taskbar tray; Quit in the
                        // tray menu triggers `begin_normal_close`.
                        let _ = _window.hide();
                        return;
                    }
                    // Keep the WebView and event loop alive while the contained
                    // trees stop off-thread. Repeated close requests share the
                    // same coordinator and cannot start competing shutdowns.
                    // Remove the workspace from interaction synchronously so a
                    // seller cannot begin another mutation while the shutdown
                    // worker flushes the cache and stops the contained trees.
                    let _ = _window.hide();
                    begin_normal_close(_window.app_handle().clone());
                }
            }
        })
        .setup(move |app| {
            #[cfg(not(debug_assertions))]
            {
                use tauri::Manager;
                let app_data_dir = app.path().app_data_dir()?;
                // This process-lifetime authority is independent of Tauri's UI
                // single-instance forwarding. Both ordinary startup and root
                // rotation must own it before migration or key work begins.
                let process_authority = process_authority::acquire()?;
                app.manage(process_authority);
                app.manage(std::sync::Mutex::new(SpawnedChildren::new()));
                app.manage(std::sync::Mutex::new(SidecarRespawnState::default()));
                app.manage(ShutdownCoordinator::default());
                app.manage(AllowedWorkspacePort::new());
                if let Ok(local_data) = app.path().app_local_data_dir() {
                    sweep_stale_staged_updates(&local_data.join("updates"));
                }
                if !rotate_installation_root {
                    tray::setup(app, &app_data_dir);
                }
                let app_handle = app.handle().clone();
                // Keep the last launch's trace before this launch overwrites it.
                // A second copy of the app never reaches this line: the
                // single-instance plugin ends it while the app is built, and
                // the process authority above refuses a process that runs next
                // to another desktop or a rotation. Only the launch that owns
                // the app rotates the file, so a running launch keeps its trace.
                startup_trace_history::keep_previous_trace(&app_data_dir);
                startup_recovery::reset_startup_trace(&app_data_dir);
                startup_recovery::record_startup_stage(
                    &app_data_dir,
                    "workspace-window-pending",
                    None,
                );
                // FD-068: paint the launch screen from the first frame. The
                // hidden main window stays the only readiness authority.
                if !rotate_installation_root {
                    launch_screen::open(&app_handle, &app_data_dir);
                }

                // Migration, runtime-tree verification and service startup can
                // take materially longer on HDD systems. Keep them off Tauri's
                // event loop while the main window remains non-visible until
                // the authenticated workspace has hydrated.
                std::thread::spawn(move || {
                    let resource_dir = match app_handle.path().resource_dir() {
                        Ok(path) => path,
                        Err(error) => {
                            let detail = format!("the packaged resource directory is unavailable: {error}");
                            let _ = startup_recovery::show_blocked(
                                &app_handle,
                                "SF-RUNTIME-STARTUP-BLOCKED",
                                &detail,
                            );
                            if rotate_installation_root {
                                app_handle.exit(1);
                            }
                            return;
                        }
                    };

                    if rotate_installation_root {
                        // Preserve runtime-endpoint.json until both the native
                        // preflight and the leased worker prove its PID and
                        // port are stopped. Removing it here would erase the
                        // evidence needed to reject rotation against a live or
                        // orphaned packaged server.
                        startup_recovery::record_startup_stage(
                            &app_data_dir,
                            "installation-root-rotation-started",
                            None,
                        );
                        match installation_root_rotation::rotate_packaged_installation_root(
                            &app_data_dir,
                            &resource_dir,
                        ) {
                            Ok(_) => {
                                startup_recovery::record_startup_stage(
                                    &app_data_dir,
                                    "installation-root-rotation-complete",
                                    None,
                                );
                                std::process::exit(0);
                            }
                            Err(error) => {
                                let detail = error.to_string();
                                eprintln!(
                                    "[sahelflow] FATAL: protected installation-root rotation blocked: {detail}"
                                );
                                let _ = startup_recovery::show_blocked(
                                    &app_handle,
                                    "SF-INSTALLATION-ROOT-ROTATION-BLOCKED",
                                    &detail,
                                );
                                std::process::exit(1);
                            }
                        }
                        return;
                    }

                    let installation_authority_preexists =
                        match migration_coordinator::installation_authority_footprint_present(
                            &app_data_dir,
                        ) {
                            Ok(value) => value,
                            Err(error) => {
                                let detail = format!(
                                    "commercial authority footprint could not be inspected: {error}"
                                );
                                let _ = startup_recovery::show_blocked(
                                    &app_handle,
                                    "SF-LICENSE-AUTHORITY-BLOCKED",
                                    &detail,
                                );
                                return;
                            }
                        };
                    let license_device_binding = match device_binding::current_device_binding() {
                        Ok(value) => value,
                        Err(error) => {
                            let _ = startup_recovery::show_blocked(
                                &app_handle,
                                "SF-LICENSE-AUTHORITY-BLOCKED",
                                &error,
                            );
                            return;
                        }
                    };
                    if let Err(error) = license_clock::observe(
                        &license_device_binding,
                        installation_authority_preexists,
                    ) {
                        eprintln!("[sahelflow] protected commercial anchor unavailable: {error}");
                    }

                    // Read the packaged server into the standby list ONLY while
                    // migration runs, then stop. A cold random read of this tree
                    // (about 4,751 files) was the 67s before the port accepted a
                    // connection on one machine, but on the installed Internal.43
                    // trace of another the same read took 540s because every file
                    // open is slow there (startup-trace.json: runtime-warm-started
                    // to runtime-warm-complete). The pre-read is an optimization
                    // that must never gate startup: it gets a stop flag and the
                    // server launch never waits for it.
                    let standalone_dir = resource_dir.join("standalone");
                    let warm_stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
                    let warm_stop_for_thread = std::sync::Arc::clone(&warm_stop);
                    // Raised by the warm thread when it found a fresh, bounded boot set.
                    let warm_bounded = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
                    let warm_bounded_for_thread = std::sync::Arc::clone(&warm_bounded);
                    let warmup = std::thread::Builder::new()
                        .name("sahelflow-runtime-warm".to_string())
                        .spawn(move || {
                            warm_packaged_standalone(
                                &standalone_dir,
                                &warm_stop_for_thread,
                                &warm_bounded_for_thread,
                            )
                        })
                        .map_err(|error| {
                            eprintln!("[sahelflow] runtime warm thread did not start: {error}");
                        })
                        .ok();

                    // Validate the registry and migrate every registered shop
                    // before any business server can observe a database.
                    runtime_protocol::remove_manifest(&app_data_dir);
                    startup_recovery::record_startup_stage(
                        &app_data_dir,
                        "migration-started",
                        None,
                    );
                    let prepared_installation = match migration_coordinator::prepare_packaged_installation(
                        &app_data_dir,
                        &resource_dir,
                    ) {
                        Ok(prepared) => prepared,
                        Err(error) => {
                            let detail = error.to_string();
                            eprintln!("[sahelflow] FATAL: all-shop migration blocked: {detail}");
                            let _ = startup_recovery::show_blocked(
                                &app_handle,
                                "SF-MIGRATION-BLOCKED",
                                &detail,
                            );
                            return;
                        }
                    };
                    let migration_coordinator::PreparedInstallation {
                        authority,
                        installation_root,
                    } = prepared_installation;
                    let license_command_key =
                        license_clock::command_key(installation_root.as_bytes());
                    startup_recovery::record_startup_stage(
                        &app_data_dir,
                        "migration-complete",
                        None,
                    );
                    if !app_handle.manage(installation_root) {
                        let detail = "the desktop could not register installation-root authority";
                        let _ = startup_recovery::show_blocked(
                            &app_handle,
                            "SF-RUNTIME-STARTUP-BLOCKED",
                            detail,
                        );
                        return;
                    }
                    if !app_handle.manage(std::sync::Mutex::new(authority)) {
                        let detail = "the desktop could not register active shop authority";
                        let _ = startup_recovery::show_blocked(
                            &app_handle,
                            "SF-RUNTIME-STARTUP-BLOCKED",
                            detail,
                        );
                        return;
                    }
                    if let Err(error) = license_clock::start_runtime_observer(
                        license_device_binding,
                        app_data_dir.join("system"),
                        license_command_key,
                    ) {
                        let detail = format!(
                            "protected commercial authority observer could not start: {error}"
                        );
                        let _ = startup_recovery::show_blocked(
                            &app_handle,
                            "SF-LICENSE-AUTHORITY-BLOCKED",
                            &detail,
                        );
                        return;
                    }

                    startup_recovery::record_startup_stage(
                        &app_data_dir,
                        "runtime-warm-started",
                        None,
                    );
                    // Migration is done: tell the full-tree walk to stop and do NOT
                    // wait for it. A bounded boot-set read keeps going until the
                    // server answers (stopped below). If the thread has not decided
                    // yet, this stops it: the old behaviour.
                    if warm_set::warm_stop_point(
                        warm_bounded.load(std::sync::atomic::Ordering::SeqCst),
                    ) == warm_set::WarmStop::MigrationEnd
                    {
                        warm_stop.store(true, std::sync::atomic::Ordering::SeqCst);
                    }
                    drop(warmup);
                    startup_recovery::record_startup_stage(
                        &app_data_dir,
                        "runtime-warm-complete",
                        None,
                    );

                    let spawned = spawn_initial_services(&app_handle);
                    // Runtime ready or failed: a bounded boot-set read is done.
                    warm_stop.store(true, std::sync::atomic::Ordering::SeqCst);
                    let runtime = match spawned {
                        Ok(runtime) => runtime,
                        Err(error) => {
                            let detail = error.to_string();
                            eprintln!(
                                "[sahelflow] FATAL: mandatory local service startup failed: {detail}"
                            );
                            let _ = startup_recovery::show_blocked(
                                &app_handle,
                                "SF-RUNTIME-STARTUP-BLOCKED",
                                &detail,
                            );
                            return;
                        }
                    };

                    if let Err(error) = startup_recovery::show_ready(
                        &app_handle,
                        &runtime.protocol.bootstrap_url(),
                    ) {
                        if let Some(state) =
                            app_handle.try_state::<std::sync::Mutex<SpawnedChildren>>()
                        {
                            if let Ok(mut children) = state.lock() {
                                children.kill_all();
                            }
                        }
                        runtime_protocol::remove_manifest(&app_data_dir);
                        let detail = format!("the verified workspace could not be opened: {error}");
                        let _ = startup_recovery::show_blocked(
                            &app_handle,
                            "SF-WINDOW-NAVIGATION-BLOCKED",
                            &detail,
                        );
                    }
                });
            }

            // FD-025: the single configured workspace window, still hidden.
            // It is built only now, after the startup thread is running, so
            // WebView2 initialization overlaps migration and runtime startup
            // instead of preceding them on the critical path.
            create_workspace_window(app)?;
            #[cfg(not(debug_assertions))]
            {
                use tauri::Manager;
                let app_data_dir = app.path().app_data_dir()?;
                startup_recovery::record_startup_stage(
                    &app_data_dir,
                    "workspace-window-created",
                    None,
                );
                if let Some(started) = native_splash::process_started_unix_ms() {
                    startup_recovery::record_startup_stage_at(
                        &app_data_dir,
                        "process-started",
                        None,
                        started,
                    );
                }
            }

            #[cfg(debug_assertions)]
            {
                use tauri::Manager;
                app.manage(AllowedWorkspacePort::new());
                set_allowed_workspace_port(app.handle(), 3000);
                startup_recovery::show_ready(app.handle(), "http://localhost:3000")?;
            }
            Ok(())
        })
        .build(tauri::generate_context!());
    let application = match application {
        Ok(application) => application,
        Err(error) => {
            let operation = if rotate_installation_root {
                "protected installation-root rotation"
            } else {
                "desktop startup"
            };
            eprintln!("[sahelflow] FATAL: {operation} application setup failed: {error}");
            std::process::exit(1);
        }
    };
    application.run(|_app_handle, _event| {
        #[cfg(not(debug_assertions))]
        {
            use tauri::Manager;
            let shutdown = matches!(
                _event,
                tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
            );
            if shutdown {
                let normal_close_finished = _app_handle
                    .try_state::<ShutdownCoordinator>()
                    .is_some_and(|state| state.is_finished());
                if !normal_close_finished {
                    if let Some(state) =
                        _app_handle.try_state::<std::sync::Mutex<SpawnedChildren>>()
                    {
                        if let Ok(mut children) = state.lock() {
                            children.kill_all();
                        }
                    }
                }
                if let Ok(app_data_dir) = _app_handle.path().app_data_dir() {
                    runtime_protocol::remove_manifest(&app_data_dir);
                }
            }
        }
    });
}

pub(crate) struct AllowedWorkspacePort(std::sync::atomic::AtomicU16);

impl AllowedWorkspacePort {
    pub(crate) fn new() -> Self {
        Self(std::sync::atomic::AtomicU16::new(0))
    }

    pub(crate) fn set(&self, port: u16) {
        self.0.store(port, std::sync::atomic::Ordering::Release);
    }

    pub(crate) fn get(&self) -> u16 {
        self.0.load(std::sync::atomic::Ordering::Acquire)
    }
}

pub(crate) fn set_allowed_workspace_port(app: &tauri::AppHandle, port: u16) {
    use tauri::Manager;
    if let Some(state) = app.try_state::<AllowedWorkspacePort>() {
        state.set(port);
    }
}

fn is_allowed_workspace_navigation(
    url: &tauri::Url,
    allowed_port: u16,
    allow_localhost: bool,
) -> bool {
    if url.scheme() == "data" {
        let raw = url.as_str();
        return raw.len() <= 131_072 && raw.starts_with("data:text/html");
    }
    if url.scheme() != "http" || allowed_port == 0 {
        return false;
    }
    if url.port_or_known_default() != Some(allowed_port) {
        return false;
    }
    match url.host_str() {
        Some("127.0.0.1") => true,
        Some("localhost") => allow_localhost,
        _ => false,
    }
}

fn create_workspace_window(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    use tauri::Manager;
    let configuration = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "main")
        .cloned()
        .ok_or_else(|| IoError::new(ErrorKind::NotFound, "the main window is not configured"))?;
    let nav_app = app.handle().clone();
    tauri::WebviewWindowBuilder::from_config(app.handle(), &configuration)?
        .on_navigation(move |url| {
            let allowed_port = nav_app
                .try_state::<AllowedWorkspacePort>()
                .map(|state| state.get())
                .unwrap_or(0);
            is_allowed_workspace_navigation(url, allowed_port, cfg!(debug_assertions))
        })
        .build()?;
    Ok(())
}

#[cfg(not(debug_assertions))]
fn begin_normal_close(app: tauri::AppHandle) {
    use tauri::Manager;

    let Some(coordinator) = app.try_state::<ShutdownCoordinator>() else {
        eprintln!("[sahelflow] CRITICAL: shutdown coordinator is unavailable");
        app.exit(1);
        return;
    };
    if !coordinator.begin() {
        return;
    }

    std::thread::spawn(move || {
        stop_contained_trees(&app);

        // AppHandle::exit drives Tauri's ExitRequested/Exit lifecycle. App::run
        // owns final framework cleanup and process exit after the off-thread
        // child teardown has completed.
        app.exit(0);
    });
}

/// Stop the contained trees the way a normal close does: kill the server and
/// the sidecar (flushing the compile cache first), remove the runtime manifest
/// and mark the shutdown complete. Blocking; callers choose the thread.
#[cfg(not(debug_assertions))]
fn stop_contained_trees(app: &tauri::AppHandle) {
    use tauri::Manager;

    if let Some(state) = app.try_state::<std::sync::Mutex<SpawnedChildren>>() {
        if let Ok(mut children) = state.lock() {
            children.kill_all();
        }
    }
    if let Ok(app_data_dir) = app.path().app_data_dir() {
        runtime_protocol::remove_manifest(&app_data_dir);
    }
    if let Some(coordinator) = app.try_state::<ShutdownCoordinator>() {
        coordinator.finish();
    }
}

/// What the workspace needs to show an update and to hand it back to the
/// updater plugin. The same fields the plugin's own `check` command returns, so
/// the page can wrap it in the plugin's `Update` class unchanged.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateOffer {
    rid: tauri::ResourceId,
    current_version: String,
    version: String,
    date: Option<String>,
    body: Option<String>,
    raw_json: serde_json::Value,
}

/// Looks for a signed update and, if there is one, keeps it in the webview's
/// resource table exactly as the plugin's own `check` command does, so the
/// plugin's `download` and `install` commands work on it.
///
/// This exists because the before-exit hook is attached to an individual
/// update, and the plugin's JavaScript `check()` builds its updates with the
/// plugin's default hook. Here every update is built with ours, so an install
/// stops the contained trees before the installer starts.
#[tauri::command]
async fn check_for_update(webview: tauri::Webview) -> Result<Option<UpdateOffer>, String> {
    use tauri::Manager;
    use tauri_plugin_updater::UpdaterExt;

    let app = webview.app_handle().clone();
    let updater = webview
        .updater_builder()
        .on_before_exit(move || prepare_for_update_install(&app))
        .build()
        .map_err(|error| error.to_string())?;
    let Some(update) = updater.check().await.map_err(|error| error.to_string())? else {
        return Ok(None);
    };
    let date = update
        .raw_json
        .get("pub_date")
        .and_then(serde_json::Value::as_str)
        .map(str::to_owned);
    let current_version = update.current_version.clone();
    let version = update.version.clone();
    let body = update.body.clone();
    let raw_json = update.raw_json.clone();
    let rid = webview.resources_table().add(update);
    Ok(Some(UpdateOffer {
        rid,
        current_version,
        version,
        date,
        body,
        raw_json,
    }))
}

/// What the workspace hears while an update downloads. The same shape as the
/// plugin's own download events, with one difference that matters: `Progress`
/// carries the bytes received so far (not one chunk) and arrives a few times a
/// second (see `update_progress`), not once per network chunk.
#[derive(Clone, serde::Serialize)]
#[serde(tag = "event", content = "data")]
enum UpdateDownloadEvent {
    #[serde(rename_all = "camelCase")]
    Progress {
        downloaded: u64,
        content_length: Option<u64>,
    },
    Finished,
}

/// The downloaded installer spilled to a temporary file on disk instead of
/// holding ~107 MB pinned in heap RAM on 4 GB machines until the seller clicks
/// "Restart to update". Cleaned up automatically on Drop.
struct DownloadedUpdate {
    path: std::path::PathBuf,
    expected_sha256: [u8; 32],
}

impl Drop for DownloadedUpdate {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

impl tauri::Resource for DownloadedUpdate {}

fn is_link_or_reparse_point(metadata: &std::fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
        metadata.file_type().is_symlink()
            || (metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0)
    }
    #[cfg(not(windows))]
    {
        metadata.file_type().is_symlink()
    }
}

fn reject_update_reparse_point(path: &std::path::Path) -> Result<(), String> {
    match std::fs::symlink_metadata(path) {
        Ok(metadata) if is_link_or_reparse_point(&metadata) => Err(format!(
            "refused staged update path because it is a link or reparse point: {}",
            path.display()
        )),
        Ok(_) => Ok(()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("could not inspect update staging path: {error}")),
    }
}

fn compute_sha256(bytes: &[u8]) -> [u8; 32] {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(bytes);
    let mut out = [0_u8; 32];
    out.copy_from_slice(&digest);
    out
}

fn constant_time_eq_32(left: &[u8; 32], right: &[u8; 32]) -> bool {
    let mut diff = 0_u8;
    for (a, b) in left.iter().zip(right.iter()) {
        diff |= a ^ b;
    }
    diff == 0
}

fn sweep_stale_staged_updates(updates_dir: &std::path::Path) {
    if reject_update_reparse_point(updates_dir).is_err() {
        return;
    }
    let Ok(entries) = std::fs::read_dir(updates_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|value| value.to_str()) else {
            continue;
        };
        if name.starts_with("sahelflow-update-") && name.ends_with(".bin") {
            if let Ok(meta) = std::fs::symlink_metadata(&path) {
                if !is_link_or_reparse_point(&meta) && meta.is_file() {
                    let _ = std::fs::remove_file(&path);
                }
            }
        }
    }
}

fn stage_verified_update_bytes(
    updates_dir: &std::path::Path,
    bytes: &[u8],
) -> Result<(std::path::PathBuf, [u8; 32]), String> {
    use std::io::Write;

    if let Some(parent) = updates_dir.parent() {
        reject_update_reparse_point(parent)?;
    }
    std::fs::create_dir_all(updates_dir)
        .map_err(|error| format!("could not create private update staging directory: {error}"))?;
    reject_update_reparse_point(updates_dir)?;

    let expected_sha256 = compute_sha256(bytes);
    let mut nonce = [0u8; 16];
    getrandom::getrandom(&mut nonce).map_err(|error| error.to_string())?;
    let nonce_hex: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
    let staged_path = updates_dir.join(format!(
        "sahelflow-update-{}-{nonce_hex}.bin",
        std::process::id()
    ));
    reject_update_reparse_point(&staged_path)?;

    let mut file = std::fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&staged_path)
        .map_err(|error| format!("could not create staged update file: {error}"))?;
    if let Err(error) = file.write_all(bytes).and_then(|_| file.sync_all()) {
        drop(file);
        let _ = std::fs::remove_file(&staged_path);
        return Err(format!(
            "could not stage downloaded update on disk: {error}"
        ));
    }
    Ok((staged_path, expected_sha256))
}

fn read_and_verify_staged_update(
    staged_path: &std::path::Path,
    expected_sha256: &[u8; 32],
) -> Result<Vec<u8>, String> {
    reject_update_reparse_point(staged_path)?;
    let bytes = std::fs::read(staged_path)
        .map_err(|error| format!("could not read staged update from disk: {error}"))?;
    let actual_sha256 = compute_sha256(&bytes);
    if !constant_time_eq_32(&actual_sha256, expected_sha256) {
        let _ = std::fs::remove_file(staged_path);
        return Err("staged update integrity check failed (SHA-256 mismatch)".to_owned());
    }
    Ok(bytes)
}

/// Downloads the offered update. Same work as the plugin's `download` command
/// (the same `Update::download`, the same signature check) with one change: the
/// window is told about progress a few times a second instead of once per
/// network chunk. The plugin's way ran thousands of scripts in the window during
/// one download and starved every other page on a slow PC.
#[tauri::command]
async fn download_update(
    webview: tauri::Webview,
    rid: tauri::ResourceId,
    on_event: tauri::ipc::Channel<UpdateDownloadEvent>,
) -> Result<tauri::ResourceId, String> {
    use tauri::Manager;
    use tauri_plugin_updater::Update;

    let update = webview
        .resources_table()
        .get::<Update>(rid)
        .map_err(|error| error.to_string())?;
    let update = (*update).clone();
    let mut throttle = update_progress::ProgressThrottle::new();
    let mut content_length: Option<u64> = None;
    let bytes = update
        .download(
            |chunk_length, total| {
                content_length = total;
                if let Some(report) = throttle.record(chunk_length, total, Instant::now()) {
                    let _ = on_event.send(UpdateDownloadEvent::Progress {
                        downloaded: report.downloaded,
                        content_length: report.total,
                    });
                }
            },
            || {},
        )
        .await
        .map_err(|error| error.to_string())?;
    // Spill the minisign-verified installer to a private per-user local directory
    // and pin its SHA-256 digest in memory so it can never be tampered with on disk.
    let updates_dir = webview
        .app_handle()
        .path()
        .app_local_data_dir()
        .map_err(|error| format!("could not resolve local app data directory: {error}"))?
        .join("updates");
    let (staged_path, expected_sha256) = stage_verified_update_bytes(&updates_dir, &bytes)?;
    drop(bytes);
    // Whatever the clock said, the window ends on the true figure.
    let last = throttle.finish(content_length);
    let _ = on_event.send(UpdateDownloadEvent::Progress {
        downloaded: last.downloaded,
        content_length: last.total,
    });
    let _ = on_event.send(UpdateDownloadEvent::Finished);
    Ok(webview.resources_table().add(DownloadedUpdate {
        path: staged_path,
        expected_sha256,
    }))
}

/// Installs what `download_update` kept. The same call as the plugin's own
/// `install` command, so the update's before-exit hook (`check_for_update`
/// attached it) still stops the contained trees before the installer starts.
/// Async, so the blocking teardown never runs on the window's thread.
#[tauri::command]
async fn install_downloaded_update(
    webview: tauri::Webview,
    rid: tauri::ResourceId,
    bytes_rid: tauri::ResourceId,
) -> Result<(), String> {
    use tauri::Manager;
    use tauri_plugin_updater::Update;

    let update = webview
        .resources_table()
        .get::<Update>(rid)
        .map_err(|error| error.to_string())?;
    let staged = webview
        .resources_table()
        .get::<DownloadedUpdate>(bytes_rid)
        .map_err(|error| error.to_string())?;
    let bytes = read_and_verify_staged_update(&staged.path, &staged.expected_sha256)?;
    // Unlink staged file before invoking the elevated installer so it cannot be reused or left behind.
    let _ = std::fs::remove_file(&staged.path);
    drop(staged);
    let _ = webview.resources_table().close(bytes_rid);
    update.install(&bytes).map_err(|error| error.to_string())?;
    Ok(())
}

/// Waits until the shutdown has finished or the limit passes. True when it
/// finished.
#[cfg_attr(debug_assertions, allow(dead_code))]
fn wait_for_shutdown(coordinator: &ShutdownCoordinator, limit: std::time::Duration) -> bool {
    let deadline = std::time::Instant::now() + limit;
    while !coordinator.is_finished() {
        if std::time::Instant::now() >= deadline {
            return false;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    true
}

/// Runs on the updater's thread right before it starts the installer and ends
/// the process. The workspace is taken out of interaction, then the contained
/// trees stop, so nothing is writing to the shop databases while the installer
/// replaces the application. If a normal close is already running it owns the
/// teardown, and this waits for it instead of racing it.
///
/// The plugin's default hook also calls the framework's cleanup_before_exit.
/// That only removes tray icons (SahelFlow has none), empties in-memory
/// resource tables and hides windows (the workspace is already hidden), just
/// before the process ends. It is left out on purpose: the installed-runtime
/// contract keeps that call out of this file so that every normal close
/// finishes through `app.exit(0)`.
#[cfg(not(debug_assertions))]
fn prepare_for_update_install(app: &tauri::AppHandle) {
    use tauri::Manager;

    if let Some(coordinator) = app.try_state::<ShutdownCoordinator>() {
        if coordinator.begin() {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.hide();
            }
            tray::remove(app);
            stop_contained_trees(app);
        } else if !wait_for_shutdown(&coordinator, UPDATE_SHUTDOWN_WAIT) {
            eprintln!("[sahelflow] a normal close was still running when the update started");
        }
    }
}

/// Development builds run no contained trees, so there is nothing to stop.
#[cfg(debug_assertions)]
fn prepare_for_update_install(_app: &tauri::AppHandle) {}

/// Removes obsolete per-version Node compile caches and the retired pre-1.0
/// `runtime-cache` directory so upgrades never accumulate hundreds of MB on
/// seller disks. Never follows symlinks and never touches the running version.
fn prune_stale_local_caches(app_local_data_dir: &Path, current_version: &str) {
    let compile_cache_root = app_local_data_dir.join("node-compile-cache");
    if let Ok(entries) = std::fs::read_dir(&compile_cache_root) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            if name.to_str() == Some(current_version) {
                continue;
            }
            let path = entry.path();
            if let Ok(meta) = std::fs::symlink_metadata(&path) {
                if meta.file_type().is_dir() {
                    let _ = std::fs::remove_dir_all(&path);
                }
            }
        }
    }

    let legacy_runtime_cache = app_local_data_dir.join("runtime-cache");
    if let Ok(meta) = std::fs::symlink_metadata(&legacy_runtime_cache) {
        if meta.file_type().is_dir() {
            let _ = std::fs::remove_dir_all(&legacy_runtime_cache);
        }
    }
}

fn spawn_stale_local_cache_cleanup(app_local_data_dir: PathBuf, current_version: &'static str) {
    let _ = std::thread::Builder::new()
        .name("sahelflow-cache-prune".into())
        .spawn(move || prune_stale_local_caches(&app_local_data_dir, current_version));
}

/// Production error telemetry ingest endpoint baked into packaged builds.
/// Defaults to SahelFlow's self-hosted telemetry Worker; override at compile
/// time with `SF_TELEMETRY_INGEST_URL` (or `"off"` to disable in lab builds).
fn compiled_telemetry_ingest_url() -> Option<&'static str> {
    let configured = option_env!("SF_TELEMETRY_INGEST_URL")
        .unwrap_or("https://telemetry.sahelflow.com/v1/events")
        .trim();
    if configured.is_empty() || configured.eq_ignore_ascii_case("off") {
        None
    } else {
        Some(configured)
    }
}

/// Environment passed only to the mandatory application server.
fn server_env(
    app: &tauri::AppHandle,
    runtime: &RuntimeProtocol,
    authority: &migration_coordinator::ActiveShopAuthority,
    auth: &packaged_auth::PackagedAuth,
) -> Result<Vec<(String, String)>, Box<dyn std::error::Error>> {
    use tauri::Manager;
    let app_data_dir = app.path().app_data_dir()?;
    let app_local_data_dir = app.path().app_local_data_dir()?;
    let compile_cache_dir = app_local_data_dir
        .join("node-compile-cache")
        .join(env!("CARGO_PKG_VERSION"));
    spawn_stale_local_cache_cleanup(app_local_data_dir, env!("CARGO_PKG_VERSION"));
    let token_file = app_data_dir.join("sidecar-token");
    let resource_dir = app.path().resource_dir()?;
    let device_binding = device_binding::current_device_binding().map_err(IoError::other)?;
    let license_clock_anchor = match license_clock::observe(&device_binding, true) {
        Ok(anchor) => anchor,
        // A clock that cannot be read must not be reported as "missing".
        // Missing is the no-anchor state. A read failure starts no server.
        Err(error) => {
            return Err(format!("protected license clock unavailable: {error}").into());
        }
    };

    let mut environment = vec![
        (
            "DATABASE_URL".to_string(),
            format!("file:{}", authority.database_path.display()),
        ),
        (
            "SF_DATA_DIR".to_string(),
            app_data_dir.to_string_lossy().into_owned(),
        ),
        (
            "SIDECAR_TOKEN".to_string(),
            runtime.sidecar_token().to_string(),
        ),
        (
            "SIDECAR_TOKEN_FILE".to_string(),
            token_file.to_string_lossy().into_owned(),
        ),
        (
            "PRISMA_MIGRATIONS_DIR".to_string(),
            resource_dir
                .join("prisma/migrations")
                .to_string_lossy()
                .into_owned(),
        ),
        (
            "PRISMA_QUERY_ENGINE_LIBRARY".to_string(),
            resource_dir
                .join("runtime/query_engine-windows.dll.node")
                .to_string_lossy()
                .into_owned(),
        ),
        ("HOSTNAME".to_string(), "127.0.0.1".to_string()),
        ("PORT".to_string(), runtime.app_port().to_string()),
        ("SF_APP_URL".to_string(), runtime.app_url()),
        (
            "SF_RUNTIME_INSTANCE_ID".to_string(),
            runtime.instance_id().to_string(),
        ),
        (
            "SF_RUNTIME_TOKEN".to_string(),
            runtime.runtime_token().to_string(),
        ),
        (
            "SF_RUNTIME_APP_TOKEN".to_string(),
            runtime.app_token().to_string(),
        ),
        (
            "SF_RUNTIME_PORT".to_string(),
            runtime.app_port().to_string(),
        ),
        (
            "SF_RUNTIME_MANIFEST_PATH".to_string(),
            runtime.manifest_path().to_string_lossy().into_owned(),
        ),
        ("SF_MIGRATION_STATUS".to_string(), "ready".to_string()),
        (
            "SF_WORKSPACE_ID".to_string(),
            authority.workspace_id.clone(),
        ),
        (
            "SF_INSTALLATION_ID".to_string(),
            authority.installation_id.clone(),
        ),
        ("SF_DEVICE_BINDING".to_string(), device_binding),
        (
            "SF_LICENSE_CLOCK_ANCHOR_STATUS".to_string(),
            if license_clock_anchor.is_some() {
                "ready".to_string()
            } else {
                "missing".to_string()
            },
        ),
        (
            "SF_LICENSE_REVOCATION_FLOOR".to_string(),
            license_clock_anchor
                .map(|anchor| anchor.minimum_revocation_epoch.to_string())
                .unwrap_or_default(),
        ),
        (
            "SF_LICENSE_MINIMUM_PERMANENT_RECOVERY_EPOCH".to_string(),
            license_clock_anchor
                .map(|anchor| anchor.minimum_permanent_recovery_epoch.to_string())
                .unwrap_or_default(),
        ),
        ("SF_ACTIVE_SHOP_ID".to_string(), authority.shop_id.clone()),
        (
            "SF_SHOP_INCARNATION_ID".to_string(),
            authority.shop_incarnation_id.clone(),
        ),
        (
            "SF_DATABASE_FILE_ID".to_string(),
            authority.database_file_id.clone(),
        ),
        (
            "SF_REGISTRY_REVISION".to_string(),
            authority.registry_revision.to_string(),
        ),
        (
            "SF_MIGRATION_SET_SHA256".to_string(),
            authority.migration_set_sha256.clone(),
        ),
        ("WHATSAPP_SIDECAR_URL".to_string(), runtime.sidecar_url()),
        (
            "WHATSAPP_SIDECAR_PORT".to_string(),
            runtime.sidecar_port().to_string(),
        ),
        (
            "APP_VERSION".to_string(),
            env!("CARGO_PKG_VERSION").to_string(),
        ),
        ("NODE_ENV".to_string(), "production".to_string()),
        (
            "SF_INSTALLATION_ROOT_SOURCE".to_string(),
            "native-stdin-v1".to_string(),
        ),
        (
            "NODE_COMPILE_CACHE".to_string(),
            compile_cache_dir.to_string_lossy().into_owned(),
        ),
        ("SF_AUTH_MODE".to_string(), auth.mode().as_str().to_string()),
    ];
    if let Some(anchor) = license_clock_anchor {
        environment.push((
            "SF_LICENSE_CLOCK_ANCHOR_MS".to_string(),
            anchor.high_water_ms.to_string(),
        ));
    }
    if let Some(secret) = auth.secret() {
        environment.push(("AUTH_SECRET".to_string(), secret.to_string()));
    }
    if let Some(bridge) = bundled_mcp_bridge() {
        environment.push((
            "SF_MCP_BRIDGE_PATH".to_string(),
            bridge.to_string_lossy().into_owned(),
        ));
    }
    for (name, value) in compiled_license_configuration() {
        if !value.is_empty() {
            environment.push((name.to_string(), value.to_string()));
        }
    }
    if let Some(telemetry_url) = compiled_telemetry_ingest_url() {
        environment.push((
            "SF_TELEMETRY_INGEST_URL".to_string(),
            telemetry_url.to_string(),
        ));
    }
    if let Some(sentry_dsn) = option_env!("SENTRY_DSN")
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        environment.push(("SENTRY_DSN".to_string(), sentry_dsn.to_string()));
    }
    Ok(environment)
}

/// Least-privilege environment for the degradable WhatsApp sidecar.
fn sidecar_env(
    app: &tauri::AppHandle,
    runtime: &RuntimeProtocol,
) -> Result<Vec<(String, String)>, Box<dyn std::error::Error>> {
    use tauri::Manager;
    let app_data_dir = app.path().app_data_dir()?;
    let token_file = app_data_dir.join("sidecar-token");

    Ok(vec![
        (
            "SF_DATA_DIR".to_string(),
            app_data_dir.to_string_lossy().into_owned(),
        ),
        (
            "SIDECAR_TOKEN".to_string(),
            runtime.sidecar_token().to_string(),
        ),
        (
            "SIDECAR_TOKEN_FILE".to_string(),
            token_file.to_string_lossy().into_owned(),
        ),
        ("SF_APP_URL".to_string(), runtime.app_url()),
        (
            "SIDECAR_PORT".to_string(),
            runtime.sidecar_port().to_string(),
        ),
        ("SIDECAR_HOST".to_string(), "127.0.0.1".to_string()),
        ("NODE_ENV".to_string(), "production".to_string()),
    ])
}

/// Pull the packaged Next.js tree into the file cache with sequential reads,
/// for as long as `stop` stays false (the caller raises it when migration
/// finishes). The cold open was paying one slow `CreateFile` per module inside
/// Node; this must never delay the server launch, so it is cooperative and
/// is never joined.
fn warm_packaged_standalone(
    root: &std::path::Path,
    stop: &std::sync::atomic::AtomicBool,
    bounded: &std::sync::atomic::AtomicBool,
) {
    use std::io::Read;
    use std::sync::atomic::Ordering;
    if !root.is_dir() {
        return;
    }
    // A boot-set manifest next to server.js names the files the first page opens,
    // in order. Missing, stale or unsafe: fall through to the full walk below.
    let boot_plan = std::fs::read_to_string(root.join(warm_set::BOOT_SET_FILE))
        .ok()
        .and_then(|text| warm_set::parse_boot_set(&text))
        .and_then(|entries| {
            warm_set::warm_plan(root, &entries, |path| {
                std::fs::symlink_metadata(path)
                    .map(|meta| meta.is_file())
                    .unwrap_or(false)
            })
        });
    if let Some(plan) = boot_plan {
        bounded.store(warm_set::plan_is_bounded(plan.len()), Ordering::SeqCst);
        let mut buffer = vec![0_u8; 128 * 1024];
        for path in plan {
            if stop.load(Ordering::Relaxed) {
                return;
            }
            let Ok(mut file) = open_warm_file(&path) else {
                continue;
            };
            loop {
                if stop.load(Ordering::Relaxed) {
                    return;
                }
                match file.read(&mut buffer) {
                    Ok(0) | Err(_) => break,
                    Ok(_) => {}
                }
            }
        }
        return;
    }
    let mut stack = vec![root.to_path_buf()];
    let mut buffer = vec![0_u8; 128 * 1024];
    while let Some(dir) = stack.pop() {
        if stop.load(Ordering::Relaxed) {
            return;
        }
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if stop.load(Ordering::Relaxed) {
                return;
            }
            let path = entry.path();
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_symlink() {
                continue;
            }
            if kind.is_dir() {
                stack.push(path);
                continue;
            }
            if !kind.is_file() {
                continue;
            }
            let Ok(mut file) = open_warm_file(&path) else {
                continue;
            };
            loop {
                if stop.load(Ordering::Relaxed) {
                    return;
                }
                match file.read(&mut buffer) {
                    Ok(0) | Err(_) => break,
                    Ok(_) => {}
                }
            }
        }
    }
}

#[cfg(windows)]
fn open_warm_file(path: &std::path::Path) -> std::io::Result<std::fs::File> {
    use std::os::windows::fs::OpenOptionsExt;
    // FILE_FLAG_SEQUENTIAL_SCAN
    std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(0x0800_0000)
        .open(path)
}

#[cfg(not(windows))]
fn open_warm_file(path: &std::path::Path) -> std::io::Result<std::fs::File> {
    std::fs::File::open(path)
}

/// Validate and start the mandatory Next.js standalone server, prove it is
/// reachable, and only then start the optional WhatsApp sidecar.
fn spawn_initial_services(
    app: &tauri::AppHandle,
) -> Result<SpawnedRuntime, Box<dyn std::error::Error>> {
    use tauri::Manager;

    const MAX_INITIAL_ATTEMPTS: u8 = 2;
    let app_data_dir = app.path().app_data_dir()?;
    startup_recovery::record_startup_stage(&app_data_dir, "runtime-prepare-started", None);
    let prepared = prepare_runtime(app)?;
    startup_recovery::record_startup_stage(&app_data_dir, "runtime-prepare-complete", None);
    let mut last_error = None;
    for attempt in 1..=MAX_INITIAL_ATTEMPTS {
        startup_recovery::record_startup_stage(
            &app_data_dir,
            "runtime-attempt-started",
            Some(attempt),
        );
        match spawn_services(app, &prepared) {
            Ok(runtime) => {
                startup_recovery::record_startup_stage(
                    &app_data_dir,
                    "runtime-ready",
                    Some(attempt),
                );
                return Ok(runtime);
            }
            Err(error) => {
                startup_recovery::record_startup_stage(
                    &app_data_dir,
                    "runtime-attempt-failed",
                    Some(attempt),
                );
                eprintln!(
                    "[sahelflow] initial runtime launch {attempt}/{MAX_INITIAL_ATTEMPTS} failed: {error}"
                );
                last_error = Some(error);
            }
        }
    }
    Err(last_error.unwrap_or_else(|| IoError::other("initial runtime launch failed").into()))
}

/// One initial supervisor attempt maps to exactly one contained child launch,
/// while reusing the runtime tree verified once for this desktop launch.
fn spawn_services(
    app: &tauri::AppHandle,
    prepared: &PreparedRuntime,
) -> Result<SpawnedRuntime, Box<dyn std::error::Error>> {
    let generation = begin_runtime_generation(app)?;
    finish_runtime_generation_launch(app, generation, prepared)
}

fn spawn_restart_services(
    app: &tauri::AppHandle,
    expected_generation: u64,
    attempt: u8,
) -> Result<SpawnedRuntime, Box<dyn std::error::Error>> {
    let generation = begin_restart_runtime_generation(app, expected_generation, attempt)?;
    let prepared = prepare_runtime(app)?;
    finish_runtime_generation_launch(app, generation, &prepared)
}

fn finish_runtime_generation_launch(
    app: &tauri::AppHandle,
    generation: u64,
    prepared: &PreparedRuntime,
) -> Result<SpawnedRuntime, Box<dyn std::error::Error>> {
    match spawn_runtime_generation(app, generation, prepared) {
        Ok(runtime) => Ok(runtime),
        Err(error) => {
            cancel_runtime_generation(app, generation);
            Err(error)
        }
    }
}

fn spawn_runtime_generation(
    app: &tauri::AppHandle,
    generation: u64,
    prepared: &PreparedRuntime,
) -> Result<SpawnedRuntime, Box<dyn std::error::Error>> {
    use tauri::Manager;

    let app_data_dir = app.path().app_data_dir()?;
    let server_working_dir = app.path().app_local_data_dir()?.join("runtime-work");
    std::fs::create_dir_all(&server_working_dir)?;

    let authority = current_shop_authority(app)?;
    let auth = packaged_auth::load(&authority.database_path)?;
    let runtime_protocol =
        RuntimeProtocol::allocate(&app_data_dir, auth.mode().as_str(), &authority)?;
    let mut env = server_env(app, &runtime_protocol, &authority, &auth)?;
    env.push((
        NODE_ENTRYPOINT_ENV.to_string(),
        node_entrypoint_environment_value(&prepared.server_js)?,
    ));
    let sidecar_environment = sidecar_env(app, &runtime_protocol)?;
    let process_environment = process_environment(&env);
    let installation_root = app
        .try_state::<installation_root_key::InstallationRootKey>()
        .ok_or_else(|| IoError::other("installation-root authority state is missing"))?;
    let mut installation_root_frame = [0_u8; 40];
    installation_root_frame[..8].copy_from_slice(b"SFRK0001");
    installation_root_frame[8..].copy_from_slice(installation_root.as_bytes());
    let server_spawn =
        child_containment::ContainedChild::spawn_in_capturing_stderr_with_stdin_frame(
            Path::new(&prepared.runtime_path),
            &[
                OsString::from("--eval"),
                OsString::from(NODE_ENTRYPOINT_BOOTSTRAP),
            ],
            &process_environment,
            Some(&server_working_dir),
            &installation_root_frame,
        );
    installation_root_key::clear_secret_bytes(&mut installation_root_frame);
    let server_child = server_spawn.map_err(|error| {
        if error.containment_uncertain() {
            enter_runtime_safe_mode(app, generation);
        }
        IoError::other(format!(
            "failed to spawn the contained Next.js standalone server: {error}"
        ))
    })?;
    eprintln!(
        "[sahelflow] contained Next.js server spawned with bundled Node.js at {}",
        runtime_protocol.app_url()
    );

    let mut listening_recorded = false;
    match runtime_protocol.wait_until_ready(
        MANDATORY_RUNTIME_READY_TIMEOUT,
        || {
            server_child
                .try_wait()
                .map(|exit| exit.map(|exit| exit.code))
        },
        || {
            if !listening_recorded {
                startup_recovery::record_startup_stage(&app_data_dir, "runtime-listening", None);
                listening_recorded = true;
            }
        },
    )? {
        runtime_protocol::ReadinessOutcome::Ready => {}
        runtime_protocol::ReadinessOutcome::ProcessExited(code) => {
            stop_runtime_launch(app, generation, &server_child, "exited Next.js server")?;
            runtime_protocol::remove_manifest(&app_data_dir);
            let captured = server_child
                .stderr_snapshot(Duration::from_secs(1))
                .ok()
                .and_then(|raw| summarize_runtime_stderr(&raw));
            let captured = captured
                .map(|detail| format!("; stderr summary: {detail}"))
                .unwrap_or_default();
            return Err(IoError::other(format!(
                "the mandatory local server exited before authenticated readiness (exit code {code}){captured}"
            ))
            .into());
        }
        runtime_protocol::ReadinessOutcome::TimedOut => {
            stop_runtime_launch(app, generation, &server_child, "unready Next.js server")?;
            runtime_protocol::remove_manifest(&app_data_dir);
            return Err(IoError::new(
                ErrorKind::TimedOut,
                "the mandatory local server failed its authenticated readiness attempt",
            )
            .into());
        }
    }

    if let Err(error) = runtime_protocol.publish_manifest(env!("CARGO_PKG_VERSION")) {
        stop_runtime_launch(app, generation, &server_child, "unpublished Next.js server")?;
        return Err(error.into());
    }

    let registration = match app.try_state::<std::sync::Mutex<SpawnedChildren>>() {
        Some(state) => match state.lock() {
            Ok(mut children) => {
                if children.server.is_some() {
                    Err(IoError::other(
                        "refusing to overwrite a live mandatory server handle",
                    ))
                } else if let Err(error) = children.supervisor.register_ready(generation) {
                    Err(IoError::other(error))
                } else {
                    children.shutdown_authority =
                        Some(RuntimeShutdownAuthority::from_protocol(&runtime_protocol));
                    children.server = Some(server_child.clone());
                    Ok(())
                }
            }
            Err(_) => Err(IoError::other(
                "the desktop could not acquire its child-process supervisor state",
            )),
        },
        None => Err(IoError::other(
            "the desktop child-process supervisor state was not registered",
        )),
    };
    if let Err(error) = registration {
        stop_runtime_launch(
            app,
            generation,
            &server_child,
            "unregistered Next.js server",
        )?;
        runtime_protocol::remove_manifest(&app_data_dir);
        return Err(error.into());
    }

    watch_server(app.clone(), app_data_dir.clone(), generation, server_child);
    // WhatsApp is degradable. Start it only after the business server is
    // ready, but do not make the first window navigation wait on the spawn.
    let sidecar_app = app.clone();
    let sidecar_env = sidecar_environment;
    let sidecar_generation = generation;
    std::thread::Builder::new()
        .name("sahelflow-sidecar-start".to_string())
        .spawn(move || {
            if let Err(error) =
                spawn_sidecar_and_watch(sidecar_app, sidecar_env, sidecar_generation)
            {
                eprintln!("[sahelflow] WhatsApp sidecar failed to start: {error}");
            }
        })
        .map_err(|error| {
            IoError::other(format!(
                "failed to start the WhatsApp sidecar thread: {error}"
            ))
        })?;
    Ok(SpawnedRuntime {
        protocol: runtime_protocol,
        generation,
    })
}

fn prepare_runtime(app: &tauri::AppHandle) -> Result<PreparedRuntime, Box<dyn std::error::Error>> {
    use tauri::Manager;

    let resource_dir = app.path().resource_dir()?;
    let packaged_standalone = resource_dir.join("standalone");
    let server_js = packaged_runtime::resolve_installed_standalone(
        &packaged_standalone,
        env!("CARGO_PKG_VERSION"),
    )
    .and_then(|server| {
        runtime_integrity::verify_critical_standalone_files(&packaged_standalone)?;
        Ok(server)
    })
    .map_err(|error| {
        IoError::new(
            ErrorKind::InvalidData,
            format!("failed to resolve the installed standalone runtime: {error}"),
        )
    })?;
    let runtime_path = bundled_node(&resource_dir).ok_or_else(|| {
        IoError::new(
            ErrorKind::NotFound,
            "The bundled JavaScript runtime is missing. Reinstall SahelFlow.",
        )
    })?;
    Ok(PreparedRuntime {
        server_js,
        runtime_path,
    })
}

fn begin_runtime_generation(app: &tauri::AppHandle) -> Result<u64, Box<dyn std::error::Error>> {
    use tauri::Manager;
    let state = app
        .try_state::<std::sync::Mutex<SpawnedChildren>>()
        .ok_or_else(|| IoError::other("desktop child-process supervisor state is missing"))?;
    let mut children = state
        .lock()
        .map_err(|_| IoError::other("desktop child-process supervisor state is poisoned"))?;
    if children.server.is_some() {
        return Err(IoError::other("a mandatory server handle is already live").into());
    }
    children
        .supervisor
        .begin_generation()
        .map_err(|error| IoError::other(error).into())
}

fn begin_restart_runtime_generation(
    app: &tauri::AppHandle,
    expected_generation: u64,
    attempt: u8,
) -> Result<u64, Box<dyn std::error::Error>> {
    use tauri::Manager;
    let state = app
        .try_state::<std::sync::Mutex<SpawnedChildren>>()
        .ok_or_else(|| IoError::other("desktop child-process supervisor state is missing"))?;
    let mut children = state
        .lock()
        .map_err(|_| IoError::other("desktop child-process supervisor state is poisoned"))?;
    if children.server.is_some() {
        return Err(IoError::other("a mandatory server handle is already live").into());
    }
    children
        .supervisor
        .begin_restart_generation(expected_generation, attempt)
        .map_err(|error| IoError::other(error).into())
}

fn cancel_runtime_generation(app: &tauri::AppHandle, generation: u64) {
    use tauri::Manager;
    if let Some(state) = app.try_state::<std::sync::Mutex<SpawnedChildren>>() {
        if let Ok(mut children) = state.lock() {
            children.supervisor.cancel_generation(generation);
        }
    }
}

fn current_shop_authority(
    app: &tauri::AppHandle,
) -> Result<migration_coordinator::ActiveShopAuthority, Box<dyn std::error::Error>> {
    use tauri::Manager;
    let state = app
        .try_state::<std::sync::Mutex<migration_coordinator::ActiveShopAuthority>>()
        .ok_or_else(|| IoError::new(ErrorKind::NotFound, "shop authority state is missing"))?;
    let migration_set_sha256 = state
        .lock()
        .map_err(|_| IoError::other("shop authority state is poisoned"))?
        .migration_set_sha256
        .clone();
    let app_data_dir = app.path().app_data_dir()?;
    migration_coordinator::active_authority(&app_data_dir, &migration_set_sha256)
}

fn watch_server(
    app_handle: tauri::AppHandle,
    app_data_dir: PathBuf,
    generation: u64,
    server: child_containment::ContainedChild,
) {
    use tauri::Manager;

    let server_pid = server.pid();
    let started_at = Instant::now();
    std::thread::spawn(move || {
        let exit = server.wait_for_exit_and_close_tree(PROCESS_TREE_STOP_TIMEOUT);
        let sidecar = match take_terminated_generation(&app_handle, generation, server_pid) {
            Ok(Some(sidecar)) => sidecar,
            Ok(None) => return,
            Err(error) => {
                runtime_protocol::remove_manifest(&app_data_dir);
                enter_runtime_safe_mode(&app_handle, generation);
                show_containment_blocked(&app_handle, &error.to_string());
                return;
            }
        };

        let sidecar_stop = sidecar
            .as_ref()
            .map(|child| stop_process_tree(child, "sidecar from terminated runtime"))
            .transpose();
        let containment_error = exit
            .as_ref()
            .err()
            .map(ToString::to_string)
            .or_else(|| sidecar_stop.err().map(|error| error.to_string()));
        let decision = app_handle
            .try_state::<std::sync::Mutex<SpawnedChildren>>()
            .and_then(|state| {
                state.lock().ok().map(|mut children| {
                    if containment_error.is_some() {
                        children.supervisor.enter_safe_mode(generation);
                        RestartDecision::Ignore
                    } else {
                        children
                            .supervisor
                            .record_termination(generation, started_at.elapsed())
                    }
                })
            })
            .unwrap_or(RestartDecision::Ignore);

        runtime_protocol::remove_manifest(&app_data_dir);
        let detail = match exit {
            Ok(payload) => format!(
                "The mandatory local server terminated after readiness with exit code {}",
                payload.code
            ),
            Err(error) => format!(
                "The mandatory local server terminated but its process tree could not be proven stopped: {error}"
            ),
        };
        eprintln!("[sahelflow] FATAL: {detail}");
        if let Some(error) = containment_error {
            show_containment_blocked(&app_handle, &format!("{detail}: {error}"));
        } else {
            handle_server_restart_decision(&app_handle, &detail, decision, generation);
        }
    });
}

fn take_terminated_generation(
    app_handle: &tauri::AppHandle,
    generation: u64,
    server_pid: u32,
) -> Result<Option<Option<child_containment::ContainedChild>>, IoError> {
    use tauri::Manager;

    let deadline = Instant::now() + PROCESS_TREE_STOP_TIMEOUT;
    loop {
        let state = app_handle
            .try_state::<std::sync::Mutex<SpawnedChildren>>()
            .ok_or_else(|| IoError::other("desktop child-process supervisor state is missing"))?;
        let mut children = state
            .lock()
            .map_err(|_| IoError::other("desktop child-process supervisor state is poisoned"))?;
        let current = children.supervisor.current_generation() == generation
            && children
                .server
                .as_ref()
                .is_some_and(|child| child.pid() == server_pid);
        if !current {
            return Ok(None);
        }
        if children.sidecar_starting != Some(generation) {
            children.server.take();
            children.shutdown_authority = None;
            return Ok(Some(children.sidecar.take()));
        }
        drop(children);
        if Instant::now() >= deadline {
            return Err(IoError::new(
                ErrorKind::TimedOut,
                "the mandatory runtime terminated while a sidecar launch remained in flight; old-generation teardown is unproven",
            ));
        }
        std::thread::sleep(Duration::from_millis(10));
    }
}

fn show_containment_blocked(app_handle: &tauri::AppHandle, detail: &str) {
    if let Err(error) = startup_recovery::show_blocked(
        app_handle,
        "SF-RUNTIME-CONTAINMENT-BLOCKED",
        &format!(
            "{detail}. SahelFlow will not launch another runtime until the desktop is restarted."
        ),
    ) {
        eprintln!("[sahelflow] could not show containment failure: {error}");
    }
}

fn handle_server_restart_decision(
    app_handle: &tauri::AppHandle,
    detail: &str,
    decision: RestartDecision,
    generation: u64,
) {
    match decision {
        RestartDecision::Ignore => {}
        RestartDecision::Retry { attempt, delay } => {
            let retry_detail = format!(
                "{detail}. SahelFlow will retry the local runtime in {} seconds (attempt {attempt}/3).",
                delay.as_secs()
            );
            if let Err(error) = startup_recovery::show_blocked(
                app_handle,
                "SF-RUNTIME-RETRYING",
                &retry_detail,
            ) {
                eprintln!("[sahelflow] could not show runtime recovery: {error}");
            }
            schedule_server_restart(app_handle.clone(), generation, attempt, delay);
        }
        RestartDecision::EnterSafeMode { attempts } => {
            if let Err(error) = startup_recovery::show_blocked(
                app_handle,
                "SF-RUNTIME-CRASH-LOOP",
                &format!(
                    "{detail}. The automatic restart budget is exhausted after {attempts} attempts. SahelFlow is in safe mode until it is restarted."
                ),
            ) {
                eprintln!("[sahelflow] could not show runtime recovery: {error}");
            }
        }
    }
}

fn schedule_server_restart(
    app_handle: tauri::AppHandle,
    expected_generation: u64,
    attempt: u8,
    delay: Duration,
) {
    use tauri::Manager;

    std::thread::spawn(move || {
        std::thread::sleep(delay);
        let allows_restart = app_handle
            .try_state::<std::sync::Mutex<SpawnedChildren>>()
            .and_then(|state| {
                state.lock().ok().map(|children| {
                    children.server.is_none()
                        && children
                            .supervisor
                            .generation_can_restart(expected_generation, attempt)
                })
            })
            .unwrap_or(false);
        if !allows_restart {
            return;
        }

        match spawn_restart_services(&app_handle, expected_generation, attempt) {
            Ok(runtime) => {
                if let Err(error) =
                    startup_recovery::show_ready(&app_handle, &runtime.protocol.bootstrap_url())
                {
                    let detail = format!(
                        "Automatic runtime restart attempt {attempt}/3 became ready but navigation failed: {error}"
                    );
                    eprintln!("[sahelflow] {detail}");
                    if let Ok(app_data_dir) = app_handle.path().app_data_dir() {
                        runtime_protocol::remove_manifest(&app_data_dir);
                    }
                    match fail_runtime_generation(&app_handle, runtime.generation) {
                        Ok(decision) => handle_server_restart_decision(
                            &app_handle,
                            &detail,
                            decision,
                            runtime.generation,
                        ),
                        Err(error) => {
                            show_containment_blocked(&app_handle, &format!("{detail}: {error}"))
                        }
                    }
                }
            }
            Err(error) => {
                let detail =
                    format!("Automatic runtime restart attempt {attempt}/3 failed: {error}");
                eprintln!("[sahelflow] {detail}");
                let (generation, decision, containment_blocked) = app_handle
                    .try_state::<std::sync::Mutex<SpawnedChildren>>()
                    .and_then(|state| {
                        state.lock().ok().map(|mut children| {
                            let generation = children.supervisor.current_generation();
                            let decision = if children.server.is_none() {
                                children.supervisor.record_restart_failure(generation)
                            } else {
                                RestartDecision::Ignore
                            };
                            (
                                generation,
                                decision,
                                decision == RestartDecision::Ignore
                                    && children.supervisor.in_safe_mode(),
                            )
                        })
                    })
                    .unwrap_or((expected_generation, RestartDecision::Ignore, false));
                if containment_blocked {
                    show_containment_blocked(&app_handle, &detail);
                } else {
                    handle_server_restart_decision(&app_handle, &detail, decision, generation);
                }
            }
        }
    });
}

fn fail_runtime_generation(
    app_handle: &tauri::AppHandle,
    generation: u64,
) -> Result<RestartDecision, IoError> {
    use tauri::Manager;
    let processes = app_handle
        .try_state::<std::sync::Mutex<SpawnedChildren>>()
        .and_then(|state| {
            state.lock().ok().and_then(|mut children| {
                if children.supervisor.current_generation() != generation
                    || children.server.is_none()
                {
                    return None;
                }
                children.sidecar_starting = None;
                children.shutdown_authority = None;
                Some((children.server.take(), children.sidecar.take()))
            })
        });
    let Some((server, sidecar)) = processes else {
        return Ok(RestartDecision::Ignore);
    };

    let stop_result = server
        .as_ref()
        .map(|child| stop_process_tree(child, "failed runtime server"))
        .transpose()
        .and_then(|_| {
            sidecar
                .as_ref()
                .map(|child| stop_process_tree(child, "failed runtime sidecar"))
                .transpose()
        });
    if let Err(error) = stop_result {
        if let Some(state) = app_handle.try_state::<std::sync::Mutex<SpawnedChildren>>() {
            if let Ok(mut children) = state.lock() {
                children.supervisor.enter_safe_mode(generation);
            }
        }
        return Err(error);
    }

    Ok(app_handle
        .try_state::<std::sync::Mutex<SpawnedChildren>>()
        .and_then(|state| {
            state
                .lock()
                .ok()
                .map(|mut children| children.supervisor.record_restart_failure(generation))
        })
        .unwrap_or(RestartDecision::Ignore))
}

fn spawn_sidecar_and_watch(
    app_handle: tauri::AppHandle,
    env: Vec<(String, String)>,
    generation: u64,
) -> Result<(), IoError> {
    use tauri::Manager;

    if !claim_sidecar_spawn(&app_handle, generation) {
        return Ok(());
    }
    let sidecar_path = match bundled_sidecar() {
        Ok(path) => path,
        Err(error) => {
            eprintln!(
                "[sahelflow] WhatsApp sidecar binary not found; inbox remains degraded: {error}"
            );
            release_sidecar_spawn(&app_handle, generation);
            return Ok(());
        }
    };
    let child = match child_containment::ContainedChild::spawn(
        &sidecar_path,
        &[],
        &process_environment(&env),
    ) {
        Ok(child) => child,
        Err(error) => {
            if error.containment_uncertain() {
                let detail = format!(
                    "the WhatsApp sidecar failed during contained creation and cleanup could not be proven: {error}"
                );
                enter_runtime_safe_mode(&app_handle, generation);
                if let Err(teardown) = fail_runtime_generation(&app_handle, generation) {
                    show_containment_blocked(
                        &app_handle,
                        &format!("{detail}; mandatory runtime teardown also failed: {teardown}"),
                    );
                    return Err(IoError::other(format!("{detail}; {teardown}")));
                }
                show_containment_blocked(&app_handle, &detail);
                return Err(IoError::other(detail));
            }
            release_sidecar_spawn(&app_handle, generation);
            eprintln!("[sahelflow] failed to spawn contained WhatsApp sidecar: {error}");
            return Ok(());
        }
    };

    let port = env
        .iter()
        .find_map(|(key, value)| (key == "SIDECAR_PORT").then_some(value.as_str()))
        .unwrap_or("dynamic");
    let sidecar_pid = child.pid();
    eprintln!("[sahelflow] contained WhatsApp sidecar spawned on port {port}");
    let mut registered = false;
    if let Some(state) = app_handle.try_state::<std::sync::Mutex<SpawnedChildren>>() {
        if let Ok(mut children) = state.lock() {
            if children.supervisor.current_generation() == generation
                && children.supervisor.runtime_ready()
                && children.supervisor.allows_restart()
                && children.sidecar_starting == Some(generation)
                && children.sidecar.is_none()
            {
                children.sidecar = Some(child.clone());
                registered = true;
            }
            if children.sidecar_starting == Some(generation) {
                children.sidecar_starting = None;
            }
        }
    }
    if !registered {
        if let Err(error) = stop_process_tree(&child, "unregistered WhatsApp sidecar") {
            let detail = format!("rejected WhatsApp sidecar tree did not stop: {error}");
            enter_runtime_safe_mode(&app_handle, generation);
            let _ = fail_runtime_generation(&app_handle, generation);
            show_containment_blocked(&app_handle, &detail);
            return Err(IoError::other(detail));
        }
        return Ok(());
    }
    if let Some(state) = app_handle.try_state::<std::sync::Mutex<SidecarRespawnState>>() {
        if let Ok(mut respawn) = state.lock() {
            respawn.register_spawn(generation);
        }
    }

    let env_for_respawn = env.clone();
    let app_handle_for_watch = app_handle.clone();
    std::thread::spawn(move || {
        let exit = child.wait_for_exit_and_close_tree(PROCESS_TREE_STOP_TIMEOUT);
        match &exit {
            Ok(payload) => eprintln!("[whatsapp] terminated with exit code {}", payload.code),
            Err(error) => eprintln!(
                "[whatsapp] process tree could not be proven stopped after termination: {error}"
            ),
        }
        let was_current = clear_sidecar_handle(&app_handle_for_watch, generation, sidecar_pid);
        if was_current && exit.is_ok() {
            schedule_sidecar_respawn(
                app_handle_for_watch.clone(),
                env_for_respawn.clone(),
                generation,
            );
        }
    });
    Ok(())
}

fn claim_sidecar_spawn(app_handle: &tauri::AppHandle, generation: u64) -> bool {
    use tauri::Manager;
    app_handle
        .try_state::<std::sync::Mutex<SpawnedChildren>>()
        .and_then(|state| {
            state.lock().ok().map(|mut children| {
                let allowed = children.supervisor.current_generation() == generation
                    && children.supervisor.runtime_ready()
                    && children.supervisor.allows_restart()
                    && children.sidecar.is_none()
                    && children.sidecar_starting.is_none();
                if allowed {
                    children.sidecar_starting = Some(generation);
                }
                allowed
            })
        })
        .unwrap_or(false)
}

fn release_sidecar_spawn(app_handle: &tauri::AppHandle, generation: u64) {
    use tauri::Manager;
    if let Some(state) = app_handle.try_state::<std::sync::Mutex<SpawnedChildren>>() {
        if let Ok(mut children) = state.lock() {
            if children.sidecar_starting == Some(generation) {
                children.sidecar_starting = None;
            }
        }
    }
}

fn clear_sidecar_handle(app_handle: &tauri::AppHandle, generation: u64, sidecar_pid: u32) -> bool {
    use tauri::Manager;
    app_handle
        .try_state::<std::sync::Mutex<SpawnedChildren>>()
        .and_then(|state| {
            state.lock().ok().map(|mut children| {
                if children.supervisor.current_generation() != generation
                    || !children
                        .sidecar
                        .as_ref()
                        .is_some_and(|child| child.pid() == sidecar_pid)
                {
                    return false;
                }
                children.sidecar.take();
                true
            })
        })
        .unwrap_or(false)
}

fn schedule_sidecar_respawn(
    app_handle: tauri::AppHandle,
    env: Vec<(String, String)>,
    generation: u64,
) {
    use tauri::Manager;

    let runtime_allows_respawn = app_handle
        .try_state::<std::sync::Mutex<SpawnedChildren>>()
        .and_then(|state| {
            state.lock().ok().map(|children| {
                children.supervisor.current_generation() == generation
                    && children.supervisor.runtime_ready()
                    && children.supervisor.allows_restart()
                    && children.sidecar.is_none()
                    && children.sidecar_starting.is_none()
            })
        })
        .unwrap_or(false);
    if !runtime_allows_respawn {
        return;
    }

    let Some((alive_seconds, next_attempt)) =
        (if let Some(state) = app_handle.try_state::<std::sync::Mutex<SidecarRespawnState>>() {
            if let Ok(mut respawn) = state.lock() {
                respawn.next_attempt(generation)
            } else {
                None
            }
        } else {
            None
        })
    else {
        return;
    };

    let delay_seconds = sidecar_respawn_delay_seconds(next_attempt);
    eprintln!(
        "[sahelflow] WhatsApp sidecar crashed after {alive_seconds}s; respawning in {delay_seconds}s (attempt {next_attempt})"
    );

    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(delay_seconds));
        if let Err(error) = spawn_sidecar_and_watch(app_handle.clone(), env, generation) {
            show_containment_blocked(&app_handle, &error.to_string());
        }
    });
}

fn bundled_node(resource_dir: &std::path::Path) -> Option<String> {
    let executable = if cfg!(target_os = "windows") {
        "node.exe"
    } else {
        "node"
    };
    let candidate = resource_dir.join("runtime").join(executable);
    candidate
        .exists()
        .then(|| candidate.to_string_lossy().into_owned())
}

fn bundled_sidecar() -> Result<PathBuf, IoError> {
    let executable = if cfg!(target_os = "windows") {
        format!("{SIDECAR_NAME}.exe")
    } else {
        SIDECAR_NAME.to_string()
    };
    let current = std::env::current_exe()?;
    let parent = current
        .parent()
        .ok_or_else(|| IoError::other("desktop executable has no parent directory"))?;
    let candidate = parent.join(executable);
    if !candidate.is_file() {
        return Err(IoError::new(
            ErrorKind::NotFound,
            format!("sidecar is missing at {}", candidate.display()),
        ));
    }
    Ok(candidate)
}

/// The installed MCP bridge beside the desktop executable, when present.
fn bundled_mcp_bridge() -> Option<PathBuf> {
    let executable = if cfg!(target_os = "windows") {
        format!("{MCP_BRIDGE_NAME}.exe")
    } else {
        MCP_BRIDGE_NAME.to_string()
    };
    let current = std::env::current_exe().ok()?;
    let candidate = current.parent()?.join(executable);
    candidate.is_file().then_some(candidate)
}

fn process_environment(values: &[(String, String)]) -> Vec<(OsString, OsString)> {
    let mut environment = windows_safe_parent_environment();
    environment.extend(
        values
            .iter()
            .map(|(key, value)| (OsString::from(key), OsString::from(value))),
    );
    environment
}

fn summarize_runtime_stderr(raw: &str) -> Option<String> {
    if !raw
        .chars()
        .any(|character| character != '\0' && !character.is_whitespace())
    {
        return None;
    }

    let uppercase = raw.to_ascii_uppercase();
    let categories = RUNTIME_STDERR_CLASSIFICATIONS
        .iter()
        .filter_map(|(signature, category)| uppercase.contains(signature).then_some(*category))
        .collect::<Vec<_>>();

    if categories.is_empty() {
        Some("runtime process emitted stderr before readiness; raw output suppressed".to_string())
    } else {
        Some(format!(
            "runtime process emitted stderr before readiness (categories: {}); raw output suppressed",
            categories.join(", ")
        ))
    }
}

fn stop_process_tree(
    child: &child_containment::ContainedChild,
    label: &str,
) -> Result<(), IoError> {
    child
        .terminate_tree_and_wait(PROCESS_TREE_STOP_TIMEOUT)
        .map_err(|error| IoError::other(format!("{label} tree termination failed: {error}")))
}

fn stop_runtime_launch(
    app: &tauri::AppHandle,
    generation: u64,
    child: &child_containment::ContainedChild,
    label: &str,
) -> Result<(), IoError> {
    use tauri::Manager;
    if let Err(error) = stop_process_tree(child, label) {
        if let Some(state) = app.try_state::<std::sync::Mutex<SpawnedChildren>>() {
            if let Ok(mut children) = state.lock() {
                children.supervisor.enter_safe_mode(generation);
            }
        }
        return Err(error);
    }
    Ok(())
}

fn enter_runtime_safe_mode(app: &tauri::AppHandle, generation: u64) {
    use tauri::Manager;
    if let Some(state) = app.try_state::<std::sync::Mutex<SpawnedChildren>>() {
        if let Ok(mut children) = state.lock() {
            if children.sidecar_starting == Some(generation) {
                children.sidecar_starting = None;
            }
            children.supervisor.enter_safe_mode(generation);
        }
    }
}

/// Preserve only OS paths required by Windows process/runtime APIs. Product
/// configuration and credentials must always be injected explicitly above.
fn windows_safe_parent_environment() -> Vec<(std::ffi::OsString, std::ffi::OsString)> {
    std::env::vars_os()
        .filter(|(key, _)| is_windows_safe_parent_environment_key(key))
        .collect()
}

fn is_windows_safe_parent_environment_key(key: &std::ffi::OsStr) -> bool {
    let key = key.to_string_lossy();
    // USERPROFILE, HOMEDRIVE and HOMEPATH are the Windows home the packaged
    // server needs for os.homedir() (cloud restore). PATH and credentials
    // stay stripped.
    [
        "SystemRoot",
        "WINDIR",
        "TEMP",
        "TMP",
        "USERPROFILE",
        "HOMEDRIVE",
        "HOMEPATH",
    ]
    .iter()
    .any(|allowed| key.eq_ignore_ascii_case(allowed))
}

/// In-memory authority for the one authenticated shutdown-only cache flush.
/// The runtime token is never serialized or written to diagnostics.
#[derive(Clone)]
struct RuntimeShutdownAuthority {
    app_port: u16,
    instance_id: String,
    runtime_token: String,
}

impl RuntimeShutdownAuthority {
    fn from_protocol(protocol: &RuntimeProtocol) -> Self {
        Self {
            app_port: protocol.app_port(),
            instance_id: protocol.instance_id().to_string(),
            runtime_token: protocol.runtime_token().to_string(),
        }
    }

    fn flush_compile_cache(&self) -> Result<(), IoError> {
        const RESPONSE_LIMIT: u64 = 8 * 1024;
        // Connection, write and read can consume at most seven seconds in total,
        // leaving 23 seconds of the installed close gate for both 10-second
        // contained-tree stop bounds and Tauri lifecycle completion.
        const IO_TIMEOUT: Duration = Duration::from_secs(3);

        let address = SocketAddr::from((Ipv4Addr::LOCALHOST, self.app_port));
        let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(1))?;
        stream.set_read_timeout(Some(IO_TIMEOUT))?;
        stream.set_write_timeout(Some(IO_TIMEOUT))?;
        let request = format!(
            "POST /api/internal/runtime-shutdown HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAuthorization: Bearer {}\r\nx-sahelflow-runtime-instance: {}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            self.app_port, self.runtime_token, self.instance_id
        );
        stream.write_all(request.as_bytes())?;

        let mut response = Vec::new();
        stream.take(RESPONSE_LIMIT).read_to_end(&mut response)?;
        let response = String::from_utf8_lossy(&response);
        if !response.starts_with("HTTP/1.1 200 ") && !response.starts_with("HTTP/1.0 200 ") {
            return Err(IoError::other(
                "the authenticated runtime shutdown flush did not return HTTP 200",
            ));
        }
        Ok(())
    }
}

#[cfg(test)]
mod child_environment_tests {
    use super::{
        is_windows_safe_parent_environment_key, node_entrypoint_environment_value,
        sidecar_respawn_delay_seconds, summarize_runtime_stderr, ShutdownCoordinator,
        SidecarRespawnState,
    };
    use std::ffi::OsStr;
    use std::path::Path;

    // sidecar-respawn-tests:begin
    #[test]
    fn respawn_delay_backs_off_through_the_first_three_attempts() {
        assert_eq!(sidecar_respawn_delay_seconds(1), 5);
        assert_eq!(sidecar_respawn_delay_seconds(2), 15);
        assert_eq!(sidecar_respawn_delay_seconds(3), 60);
    }

    #[test]
    fn respawn_delay_settles_at_five_minutes_and_never_gives_up() {
        for attempt in [4u8, 5, 10, 100, u8::MAX] {
            assert_eq!(sidecar_respawn_delay_seconds(attempt), 300);
        }
    }

    #[test]
    fn respawn_delay_treats_attempt_zero_like_the_first() {
        assert_eq!(
            sidecar_respawn_delay_seconds(0),
            sidecar_respawn_delay_seconds(1)
        );
    }

    #[test]
    fn respawn_delay_is_never_zero() {
        for attempt in 0..=u8::MAX {
            assert!(sidecar_respawn_delay_seconds(attempt) > 0);
        }
    }

    #[test]
    fn respawn_state_keeps_offering_attempts_after_many_quick_crashes() {
        let mut state = SidecarRespawnState::default();
        state.register_spawn(1);
        for _ in 0..300 {
            assert!(state.next_attempt(1).is_some());
        }
        let (_, attempt) = state.next_attempt(1).expect("still retrying");
        assert_eq!(attempt, u8::MAX);
        assert_eq!(sidecar_respawn_delay_seconds(attempt), 300);
        assert!(state.next_attempt(2).is_none());
    }
    // sidecar-respawn-tests:end

    #[cfg(windows)]
    #[test]
    fn node_entrypoint_uses_a_conventional_absolute_drive_path() {
        let normalized = node_entrypoint_environment_value(Path::new(
            r"\\?\C:\Program Files\SahelFlow\standalone\server.js",
        ))
        .expect("normalize installed entrypoint");
        assert_eq!(
            normalized,
            "C:/Program Files/SahelFlow/standalone/server.js"
        );
    }

    #[cfg(windows)]
    #[test]
    fn node_entrypoint_rejects_non_local_or_drive_relative_paths() {
        for invalid in [
            r"\\server\share\server.js",
            r"\\?\UNC\server\share\server.js",
            r"C:standalone\server.js",
            r"standalone\server.js",
        ] {
            let error = node_entrypoint_environment_value(Path::new(invalid))
                .expect_err("reject unsupported Node entrypoint authority");
            assert!(error.to_string().contains("absolute local drive path"));
        }
    }

    #[test]
    fn child_environment_allowlist_excludes_ambient_credentials_and_configuration() {
        assert!(is_windows_safe_parent_environment_key(OsStr::new(
            "SystemRoot"
        )));
        assert!(is_windows_safe_parent_environment_key(OsStr::new("temp")));
        assert!(!is_windows_safe_parent_environment_key(OsStr::new(
            "AUTH_SECRET"
        )));
        assert!(!is_windows_safe_parent_environment_key(OsStr::new(
            "DATABASE_URL"
        )));
        assert!(is_windows_safe_parent_environment_key(OsStr::new(
            "USERPROFILE"
        )));
        assert!(!is_windows_safe_parent_environment_key(OsStr::new("PATH")));
    }

    #[test]
    fn runtime_stderr_summary_exposes_only_allowlisted_categories() {
        let raw = "PrismaClientInitializationError: SELECT * FROM orders WHERE seller = \
                   'private-seller'; MODULE_NOT_FOUND at C:\\seller\\shop.db; EISDIR; \
                   runtime-token-that-must-never-escape";
        let summary = summarize_runtime_stderr(raw).expect("summarize stderr");

        assert!(summary.contains("prisma-initialization-failed"));
        assert!(summary.contains("module-not-found"));
        assert!(summary.contains("path-is-directory"));
        assert!(summary.contains("raw output suppressed"));
        for private_value in [
            "SELECT",
            "orders",
            "private-seller",
            "C:\\seller\\shop.db",
            "runtime-token-that-must-never-escape",
        ] {
            assert!(!summary.contains(private_value));
        }
    }

    #[test]
    fn unclassified_runtime_stderr_is_suppressed_without_echoing_child_text() {
        let private_message = "seller Amira owes 12000 DZD";
        let summary = summarize_runtime_stderr(private_message).expect("summarize stderr");

        assert_eq!(
            summary,
            "runtime process emitted stderr before readiness; raw output suppressed"
        );
        assert!(!summary.contains(private_message));
    }

    #[test]
    fn empty_runtime_stderr_has_no_summary() {
        assert_eq!(summarize_runtime_stderr(" \r\n\t\0 "), None);
    }

    #[test]
    fn normal_close_has_one_shutdown_owner_and_a_visible_completion_state() {
        let coordinator = ShutdownCoordinator::default();

        assert!(coordinator.begin());
        assert!(!coordinator.begin());
        assert!(!coordinator.is_finished());

        coordinator.finish();
        assert!(coordinator.is_finished());
        assert!(!coordinator.begin());
    }

    #[test]
    fn an_update_waits_for_a_running_close_and_gives_up_if_it_never_ends() {
        use std::sync::Arc;
        use std::time::Duration;

        // Nothing running: the limit passes and the caller is told so.
        let idle = ShutdownCoordinator::default();
        assert!(!super::wait_for_shutdown(&idle, Duration::from_millis(120)));

        // Already finished: it returns at once, whatever the limit.
        let done = ShutdownCoordinator::default();
        assert!(done.begin());
        done.finish();
        assert!(super::wait_for_shutdown(&done, Duration::from_millis(0)));

        // A close that finishes while the update waits is waited for.
        let running = Arc::new(ShutdownCoordinator::default());
        assert!(running.begin());
        let closer = Arc::clone(&running);
        let worker = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(150));
            closer.finish();
        });
        assert!(super::wait_for_shutdown(&running, Duration::from_secs(10)));
        worker.join().expect("the closing thread ends cleanly");
    }

    #[test]
    fn stale_local_cache_pruning_keeps_current_version_and_cleans_legacy_dirs() {
        let root = std::env::temp_dir().join(format!(
            "sf-cache-prune-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let compile_root = root.join("node-compile-cache");
        let old_ver = compile_root.join("1.0.0-internal.10");
        let cur_ver = compile_root.join("1.0.0-internal.52");
        let legacy_runtime_cache = root.join("runtime-cache").join("1.0.0-internal.5");
        let webview = root.join("EBWebView");

        std::fs::create_dir_all(&old_ver).unwrap();
        std::fs::write(old_ver.join("a.cache"), b"old").unwrap();
        std::fs::create_dir_all(&cur_ver).unwrap();
        std::fs::write(cur_ver.join("b.cache"), b"cur").unwrap();
        std::fs::create_dir_all(&legacy_runtime_cache).unwrap();
        std::fs::write(legacy_runtime_cache.join("server.js"), b"legacy").unwrap();
        std::fs::create_dir_all(&webview).unwrap();
        std::fs::write(webview.join("state"), b"keep").unwrap();

        super::prune_stale_local_caches(&root, "1.0.0-internal.52");

        assert!(!old_ver.exists(), "old node-compile-cache version removed");
        assert!(
            cur_ver.join("b.cache").exists(),
            "current version preserved"
        );
        assert!(
            !root.join("runtime-cache").exists(),
            "legacy runtime-cache directory removed"
        );
        assert!(webview.join("state").exists(), "EBWebView untouched");

        let _ = std::fs::remove_dir_all(&root);
    }
}

#[cfg(test)]
mod audit_hardening_tests {
    use super::*;

    #[test]
    fn staged_update_verifies_sha256_and_rejects_tamper() {
        let dir = std::env::temp_dir().join(format!(
            "sahelflow-update-stage-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        let payload = b"signed-installer-payload-v1";
        let (staged, digest) = stage_verified_update_bytes(&dir, payload).expect("stage update");
        let verified = read_and_verify_staged_update(&staged, &digest).expect("verify unmodified");
        assert_eq!(verified, payload);

        std::fs::write(&staged, b"tampered-installer-payload!").expect("tamper file");
        let err = read_and_verify_staged_update(&staged, &digest)
            .expect_err("tampered payload must fail");
        assert!(err.contains("SHA-256 mismatch"));
        assert!(!staged.exists(), "tampered file should be unlinked");

        let stale = dir.join("sahelflow-update-999-deadbeef.bin");
        std::fs::write(&stale, b"stale").expect("write stale");
        sweep_stale_staged_updates(&dir);
        assert!(!stale.exists(), "stale bin should be swept");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn workspace_navigation_allows_only_allocated_loopback_origin_and_bounded_data() {
        let allowed = tauri::Url::parse("http://127.0.0.1:41234/orders").expect("url");
        assert!(is_allowed_workspace_navigation(&allowed, 41234, false));
        assert!(!is_allowed_workspace_navigation(&allowed, 41235, false));
        assert!(!is_allowed_workspace_navigation(&allowed, 0, false));

        let localhost = tauri::Url::parse("http://localhost:3000/").expect("url");
        assert!(!is_allowed_workspace_navigation(&localhost, 3000, false));
        assert!(is_allowed_workspace_navigation(&localhost, 3000, true));

        let external = tauri::Url::parse("https://evil.example/").expect("url");
        assert!(!is_allowed_workspace_navigation(&external, 41234, true));

        let data_ok = tauri::Url::parse("data:text/html;charset=utf-8,<h1>ok</h1>").expect("url");
        assert!(is_allowed_workspace_navigation(&data_ok, 0, false));
    }
}

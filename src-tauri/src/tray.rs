//! Native system tray (Windows taskbar hidden icons) support.
//!
//! Closing the main workspace window hides SahelFlow to the system tray so
//! WhatsApp sync and native desktop push notifications keep running silently in
//! the background. Clicking the tray icon (or opening SahelFlow again) brings
//! the workspace back immediately; choosing Quit from the tray menu runs the
//! standard clean shutdown path.
//!
//! Automated CI harnesses (`GITHUB_ACTIONS=true`) and explicit `SF_EXIT_ON_CLOSE=1`
//! runs bypass minimize-to-tray so `WM_CLOSE` still drives deterministic shutdown.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

#[cfg(not(debug_assertions))]
use tauri::menu::{Menu, MenuItem};
#[cfg(not(debug_assertions))]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::Manager;

#[cfg(not(debug_assertions))]
use crate::launch_screen;
use crate::launch_screen::Locale;

const TRAY_ID: &str = "sahelflow-tray";
const MENU_OPEN_ID: &str = "tray-open";
const MENU_QUIT_ID: &str = "tray-quit";

static TRAY_READY: AtomicBool = AtomicBool::new(false);

fn menu_labels(locale: Locale) -> (&'static str, &'static str) {
    match locale {
        Locale::Ar => ("فتح SahelFlow", "إنهاء SahelFlow"),
        Locale::Fr => ("Ouvrir SahelFlow", "Quitter SahelFlow"),
        Locale::En => ("Open SahelFlow", "Quit SahelFlow"),
    }
}

pub(crate) fn should_minimize_to_tray() -> bool {
    if std::env::var("GITHUB_ACTIONS").ok().as_deref() == Some("true") {
        return false;
    }
    if std::env::var("SF_EXIT_ON_CLOSE").ok().as_deref() == Some("1") {
        return false;
    }
    TRAY_READY.load(Ordering::SeqCst)
}

fn restore_workspace(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_minimized().unwrap_or(false) {
            let _ = window.unminimize();
        }
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg(not(debug_assertions))]
pub(crate) fn setup(app: &tauri::App, app_data_dir: &Path) {
    let locale = launch_screen::launch_locale(app_data_dir);
    let (open_label, quit_label) = menu_labels(locale);

    let open_item = match MenuItem::with_id(app, MENU_OPEN_ID, open_label, true, None::<&str>) {
        Ok(item) => item,
        Err(error) => {
            eprintln!("[sahelflow] tray open item unavailable: {error}");
            return;
        }
    };
    let quit_item = match MenuItem::with_id(app, MENU_QUIT_ID, quit_label, true, None::<&str>) {
        Ok(item) => item,
        Err(error) => {
            eprintln!("[sahelflow] tray quit item unavailable: {error}");
            return;
        }
    };
    let menu = match Menu::with_items(app, &[&open_item, &quit_item]) {
        Ok(menu) => menu,
        Err(error) => {
            eprintln!("[sahelflow] tray menu unavailable: {error}");
            return;
        }
    };

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("SahelFlow")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_OPEN_ID => restore_workspace(app),
            MENU_QUIT_ID => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
                crate::begin_normal_close(app.clone());
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
            | TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => restore_workspace(tray.app_handle()),
            _ => {}
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    match builder.build(app) {
        Ok(_) => TRAY_READY.store(true, Ordering::SeqCst),
        Err(error) => eprintln!("[sahelflow] system tray unavailable: {error}"),
    }
}

#[cfg(debug_assertions)]
pub(crate) fn setup(_app: &tauri::App, _app_data_dir: &Path) {}

#[cfg(not(debug_assertions))]
pub(crate) fn remove(app: &tauri::AppHandle) {
    let _ = app.remove_tray_by_id(TRAY_ID);
    TRAY_READY.store(false, Ordering::SeqCst);
}

#[cfg(debug_assertions)]
pub(crate) fn remove(_app: &tauri::AppHandle) {}

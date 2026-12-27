//! Thin native launcher for the SahelFlow MCP stdio bridge (FD-063).
//!
//! Instead of embedding a second ~95 MB JavaScript runtime into `sahelflow-mcp.exe`,
//! this tiny (~140 KB) zero-dependency Rust wrapper launches the bundled `runtime/node.exe`
//! against `runtime/sahelflow-mcp.cjs` with inherited stdio and environment.

use std::env;
use std::path::{Path, PathBuf};
use std::process::{self, Command, Stdio};

fn resolve_script(exe_dir: &Path) -> Option<PathBuf> {
    let candidates = [
        exe_dir.join("runtime").join("sahelflow-mcp.cjs"),
        exe_dir
            .join("..")
            .join("resources")
            .join("runtime")
            .join("sahelflow-mcp.cjs"),
    ];
    candidates.into_iter().find(|path| path.is_file())
}

fn resolve_node(exe_dir: &Path) -> Option<PathBuf> {
    let name = if cfg!(target_os = "windows") {
        "node.exe"
    } else {
        "node"
    };
    let candidates = [
        exe_dir.join("runtime").join(name),
        exe_dir
            .join("..")
            .join("resources")
            .join("runtime")
            .join(name),
    ];
    candidates.into_iter().find(|path| path.is_file())
}

fn main() {
    let current_exe = match env::current_exe() {
        Ok(path) => path,
        Err(err) => {
            eprintln!("[sahelflow-mcp] failed to resolve executable path: {err}");
            process::exit(1);
        }
    };
    let Some(exe_dir) = current_exe.parent() else {
        eprintln!("[sahelflow-mcp] executable has no parent directory");
        process::exit(1);
    };

    let Some(script_path) = resolve_script(exe_dir) else {
        eprintln!(
            "[sahelflow-mcp] bundled bridge script is missing beside {}",
            current_exe.display()
        );
        process::exit(1);
    };
    let Some(node_bin) = resolve_node(exe_dir) else {
        eprintln!(
            "[sahelflow-mcp] bundled Node.js runtime is missing beside {}",
            current_exe.display()
        );
        process::exit(1);
    };

    let status = Command::new(&node_bin)
        .arg(&script_path)
        .args(env::args_os().skip(1))
        .stdin(Stdio::inherit())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit())
        .status();

    match status {
        Ok(exit) => process::exit(exit.code().unwrap_or(1)),
        Err(err) => {
            eprintln!(
                "[sahelflow-mcp] failed to launch {} {}: {err}",
                node_bin.display(),
                script_path.display()
            );
            process::exit(1);
        }
    }
}

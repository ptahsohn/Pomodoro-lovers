//! Runs the on-device AI helper (helpers/coach.swift), which uses the language
//! model built into macOS. Prompts and answers never leave the Mac.

use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};

use serde::Deserialize;

#[derive(Debug, Deserialize)]
struct Reply {
    ok: bool,
    #[serde(default)]
    error: Option<String>,
    #[serde(default)]
    steps: Option<Vec<String>>,
    #[serde(default)]
    text: Option<String>,
}

fn helper_path() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = exe.parent().ok_or("No app folder")?;
    // Bundled apps carry it as "pl-coach"; dev builds keep the target suffix.
    for name in ["pl-coach", "pl-coach-aarch64-apple-darwin", "pl-coach-x86_64-apple-darwin"] {
        let path = dir.join(name);
        if path.exists() {
            return Ok(path);
        }
    }
    Err("The coach helper is missing from this build.".into())
}

fn run(mode: &str, input: &str) -> Result<Reply, String> {
    let mut child = Command::new(helper_path()?)
        .arg(mode)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Couldn't start the coach: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(input.as_bytes()).map_err(|e| e.to_string())?;
    }
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    let reply: Reply = serde_json::from_slice(&output.stdout)
        .map_err(|_| "The coach gave an answer the app couldn't read.".to_string())?;
    if reply.ok {
        Ok(reply)
    } else {
        Err(reply.error.unwrap_or_else(|| "The coach isn't available.".into()))
    }
}

/// Ok(()) if the on-device model can be used, or why not.
#[tauri::command]
pub async fn coach_status() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| run("status", "").map(|_| ()))
        .await
        .map_err(|e| e.to_string())?
}

/// Splits a task into pomodoro-sized steps.
#[tauri::command]
pub async fn coach_steps(task: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || run("steps", &task))
        .await
        .map_err(|e| e.to_string())?
        .map(|r| r.steps.unwrap_or_default())
}

/// A short reflection on a week of numbers (`summary` is plain text).
#[tauri::command]
pub async fn coach_reflect(summary: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || run("reflect", &summary))
        .await
        .map_err(|e| e.to_string())?
        .map(|r| r.text.unwrap_or_default())
}

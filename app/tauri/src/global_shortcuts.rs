//! System-wide keyboard shortcuts. Which keys do what is chosen in Settings;
//! the renderer sends the whole set with `set_global_shortcuts` at start and on
//! every change.

use std::collections::HashMap;
use std::str::FromStr;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{App, AppHandle, Manager, Runtime};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::popover;
use crate::timer::SharedTimer;

/// Minutes the "extend" shortcut adds.
const EXTEND_MINUTES: u32 = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Action {
    ShowApp,
    HideApp,
    OpenPanel,
    ToggleTimer,
    SkipPhase,
    ExtendTimer,
}

impl Action {
    fn from_id(id: &str) -> Option<Self> {
        Some(match id {
            "showApp" => Self::ShowApp,
            "hideApp" => Self::HideApp,
            "openPanel" => Self::OpenPanel,
            "toggleTimer" => Self::ToggleTimer,
            "skipPhase" => Self::SkipPhase,
            "extendTimer" => Self::ExtendTimer,
            _ => return None,
        })
    }
}

/// Registered shortcut id -> what it does.
static BINDINGS: Mutex<Vec<(u32, Action)>> = Mutex::new(Vec::new());

/// The shortcuts in use before the renderer sends the user's own.
const DEFAULTS: &[(&str, &str)] = &[("showApp", "Alt+Shift+S"), ("hideApp", "Alt+Shift+H")];

pub trait PomatezGlobalShortcutsSetup {
    fn setup_global_shortcuts(&self);
}

impl PomatezGlobalShortcutsSetup for App {
    fn setup_global_shortcuts(&self) {
        let plugin = tauri_plugin_global_shortcut::Builder::new()
            .with_handler(|app, shortcut, event| {
                if event.state() != ShortcutState::Pressed {
                    return;
                }
                let action = BINDINGS
                    .lock()
                    .unwrap()
                    .iter()
                    .find(|(id, _)| *id == shortcut.id())
                    .map(|(_, a)| *a);
                if let Some(action) = action {
                    run(app, action);
                }
            })
            .build();

        if let Err(e) = self.handle().plugin(plugin) {
            eprintln!("Failed to register global shortcut plugin: {e:?}");
        }
    }
}

fn run<R: Runtime>(app: &AppHandle<R>, action: Action) {
    match action {
        Action::ShowApp => popover::show_main(app),
        Action::HideApp => popover::hide_main(app),
        Action::OpenPanel => {
            // Reading the icon's place goes through the main thread, which may
            // be the one running this handler.
            let app = app.clone();
            std::thread::spawn(move || {
                let rect = app.tray_by_id(crate::system_tray::TRAY_ID).and_then(|t| t.rect().ok().flatten());
                if let Some(rect) = rect {
                    popover::toggle(&app, rect);
                }
            });
        }
        Action::ToggleTimer | Action::SkipPhase | Action::ExtendTimer => {
            let Some(timer) = app.try_state::<SharedTimer>() else {
                return;
            };
            timer.apply(app, |e, now| match action {
                Action::ToggleTimer => {
                    e.toggle(now);
                    None
                }
                Action::SkipPhase => e.skip(now),
                _ => {
                    e.extend(EXTEND_MINUTES, now);
                    None
                }
            });
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutProblem {
    pub action: String,
    pub message: String,
}

/// Replaces every global shortcut with `bindings` (action -> "Alt+Shift+S").
/// An empty string turns that action's shortcut off. Returns the bindings that
/// could not be used, with why.
pub fn apply_bindings<R: Runtime>(
    app: &AppHandle<R>,
    bindings: &HashMap<String, String>,
) -> Vec<ShortcutProblem> {
    let manager = app.global_shortcut();
    let _ = manager.unregister_all();
    let mut registered = Vec::new();
    let mut problems = Vec::new();

    let mut entries: Vec<_> = bindings.iter().collect();
    entries.sort();
    for (action_id, keys) in entries {
        let keys = keys.trim();
        if keys.is_empty() {
            continue;
        }
        let mut problem = |message: String| {
            problems.push(ShortcutProblem {
                action: action_id.clone(),
                message,
            })
        };
        let Some(action) = Action::from_id(action_id) else {
            problem("Unknown action".into());
            continue;
        };
        let shortcut = match Shortcut::from_str(keys) {
            Ok(s) => s,
            Err(e) => {
                problem(format!("\"{keys}\" is not a valid shortcut: {e}"));
                continue;
            }
        };
        if registered.iter().any(|(id, _)| *id == shortcut.id()) {
            problem(format!("{keys} is already used by another action"));
            continue;
        }
        match manager.register(shortcut) {
            Ok(()) => registered.push((shortcut.id(), action)),
            Err(e) => problem(format!("{keys} could not be registered: {e}")),
        }
    }

    *BINDINGS.lock().unwrap() = registered;
    problems
}

pub trait PomatezGlobalShortcutsRegister {
    fn register_global_shortcuts(&self);
}

impl PomatezGlobalShortcutsRegister for AppHandle {
    fn register_global_shortcuts(&self) {
        // Only until the renderer sends the user's choices.
        if BINDINGS.lock().unwrap().is_empty() {
            let defaults = DEFAULTS
                .iter()
                .map(|(a, k)| (a.to_string(), k.to_string()))
                .collect();
            for p in apply_bindings(self, &defaults) {
                eprintln!("Shortcut for {}: {}", p.action, p.message);
            }
        }
    }
}

#[tauri::command]
pub fn set_global_shortcuts<R: Runtime>(
    bindings: HashMap<String, String>,
    app: AppHandle<R>,
) -> Vec<ShortcutProblem> {
    apply_bindings(&app, &bindings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_shortcut_strings_settings_produces() {
        for keys in ["Alt+Shift+S", "Cmd+Shift+P", "Ctrl+Alt+1", "Cmd+Alt+Space", "Shift+F5"] {
            assert!(Shortcut::from_str(keys).is_ok(), "{keys}");
        }
        assert!(Shortcut::from_str("Alt+Shift+").is_err());
    }

    #[test]
    fn knows_every_action_id() {
        for id in ["showApp", "hideApp", "openPanel", "toggleTimer", "skipPhase", "extendTimer"] {
            assert!(Action::from_id(id).is_some(), "{id}");
        }
        assert!(Action::from_id("nope").is_none());
    }
}

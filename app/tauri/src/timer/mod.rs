//! Runs the timer engine on a background thread, independent of any window.
//!
//! The thread checks the engine four times a second, writes finished phases to
//! the database and tells every window about changes:
//! - `timer://state` carries a [`Snapshot`] whenever the shown second, the phase
//!   or the play state changes;
//! - `timer://event` carries an [`EngineEvent`] when a phase ends on its own or
//!   a special break starts.

pub mod engine;

use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Emitter, Manager, Runtime, State};

use crate::db::{CompletedTask, Db, NewCompletedTask, StoredSession};
use engine::{Engine, SessionRecord, Snapshot, TimerConfig};

pub const STATE_EVENT: &str = "timer://state";
pub const ENGINE_EVENT: &str = "timer://event";
/// Sent after a phase is saved, with its database id, so it can be rated.
pub const RECORDED_EVENT: &str = "timer://recorded";

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Recorded {
    id: i64,
    phase: engine::Phase,
    outcome: engine::Outcome,
    intention: String,
    actual_secs: i64,
}

const TICK: Duration = Duration::from_millis(250);

pub struct TimerService {
    engine: Mutex<Engine>,
    db: Option<Mutex<Db>>,
}

pub type SharedTimer = Arc<TimerService>;

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn local_hhmm() -> String {
    chrono::Local::now().format("%H:%M").to_string()
}

impl TimerService {
    pub fn new(db: Option<Db>) -> Self {
        Self {
            engine: Mutex::new(Engine::new(TimerConfig::default())),
            db: db.map(Mutex::new),
        }
    }

    fn record<R: Runtime>(&self, app: &AppHandle<R>, record: Option<SessionRecord>) {
        let (Some(record), Some(db)) = (record, &self.db) else {
            return;
        };
        let id = match db.lock() {
            Ok(db) => db.insert_session(&record),
            Err(_) => return,
        };
        match id {
            Ok(id) => {
                let _ = app.emit(
                    RECORDED_EVENT,
                    Recorded {
                        id,
                        phase: record.phase,
                        outcome: record.outcome,
                        intention: record.intention,
                        actual_secs: record.actual_secs,
                    },
                );
            }
            Err(e) => eprintln!("Failed to save session: {e}"),
        }
    }

    fn with_db<T>(&self, f: impl FnOnce(&Db) -> rusqlite::Result<T>) -> Result<T, String> {
        let db = self.db.as_ref().ok_or("The database is not available")?;
        let db = db.lock().map_err(|e| e.to_string())?;
        f(&db).map_err(|e| e.to_string())
    }

    /// Runs `f` on the engine, saves any record it returns and sends the new state.
    /// Runs `f` on the engine without saving or sending anything.
    pub(crate) fn with_engine<T>(&self, f: impl FnOnce(&mut Engine) -> T) -> T {
        f(&mut self.engine.lock().expect("timer engine lock poisoned"))
    }

    pub(crate) fn apply<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        f: impl FnOnce(&mut Engine, i64) -> Option<SessionRecord>,
    ) -> Snapshot {
        let now = now_ms();
        let (record, snapshot) = {
            let mut engine = self.engine.lock().expect("timer engine lock poisoned");
            let record = f(&mut engine, now);
            (record, engine.snapshot(now))
        };
        self.record(app, record);
        let _ = app.emit(STATE_EVENT, &snapshot);
        snapshot
    }
}

/// Opens the database (if possible), registers the service and starts the clock thread.
pub fn setup<R: Runtime>(app: &AppHandle<R>) {
    let db = app
        .path()
        .app_data_dir()
        .ok()
        .and_then(|dir| {
            std::fs::create_dir_all(&dir).ok()?;
            Some(dir.join("pomodoro-lovers.db"))
        })
        .and_then(|path| match Db::open(&path) {
            Ok(db) => Some(db),
            Err(e) => {
                eprintln!("Could not open database at {}: {e}", path.display());
                None
            }
        });

    let service: SharedTimer = Arc::new(TimerService::new(db));
    app.manage(service.clone());

    let app = app.clone();
    thread::Builder::new()
        .name("timer".into())
        .spawn(move || run_clock(app, service))
        .expect("failed to start timer thread");
}

fn run_clock<R: Runtime>(app: AppHandle<R>, service: SharedTimer) {
    let mut last_sent: Option<(i64, bool, engine::Phase)> = None;
    let mut keep_awake = app_nap::Guard::default();
    let mut watch = crate::focus::Watch::default();

    loop {
        let now = now_ms();
        let (result, snapshot) = {
            let mut engine = service.engine.lock().expect("timer engine lock poisoned");
            let result = engine.tick(now, &local_hhmm());
            (result, engine.snapshot(now))
        };

        for record in result.records {
            service.record(&app, Some(record));
        }

        // Shield, drift check, away detection, meeting warnings and the ring.
        watch.tick(&app, &service, &snapshot, now);

        // Keep macOS from napping the app while a phase is running, so the
        // end of a phase is noticed on time even with every window hidden.
        keep_awake.set(snapshot.playing);

        let shown_second = (snapshot.remaining_ms + 999) / 1000;
        let key = (shown_second, snapshot.playing, snapshot.phase);
        if last_sent != Some(key) || !result.events.is_empty() {
            let _ = app.emit(STATE_EVENT, &snapshot);
            // Time left next to the menu bar icon while a phase runs.
            let title = snapshot.playing.then(|| menu_bar_time(shown_second));
            crate::system_tray::set_tray_title(&app, title.as_deref());
            last_sent = Some(key);
        }
        for event in &result.events {
            let _ = app.emit(ENGINE_EVENT, event);
        }

        thread::sleep(TICK);
    }
}

/// "mm:ss", or "h:mm:ss" from an hour up.
pub fn menu_bar_time(seconds: i64) -> String {
    let s = seconds.max(0);
    let (h, m, sec) = (s / 3600, (s % 3600) / 60, s % 60);
    if h > 0 {
        format!("{h}:{m:02}:{sec:02}")
    } else {
        format!("{m:02}:{sec:02}")
    }
}

#[tauri::command]
pub fn timer_get_state(timer: State<'_, SharedTimer>) -> Snapshot {
    timer.engine.lock().expect("timer engine lock poisoned").snapshot(now_ms())
}

#[tauri::command]
pub fn timer_toggle<R: Runtime>(app: AppHandle<R>, timer: State<'_, SharedTimer>) -> Snapshot {
    timer.apply(&app, |e, now| {
        e.toggle(now);
        None
    })
}

#[tauri::command]
pub fn timer_skip<R: Runtime>(app: AppHandle<R>, timer: State<'_, SharedTimer>) -> Snapshot {
    timer.apply(&app, |e, now| e.skip(now))
}

#[tauri::command]
pub fn timer_reset<R: Runtime>(app: AppHandle<R>, timer: State<'_, SharedTimer>) -> Snapshot {
    timer.apply(&app, |e, now| e.reset(now))
}

#[tauri::command]
pub fn timer_reset_rounds<R: Runtime>(
    app: AppHandle<R>,
    timer: State<'_, SharedTimer>,
) -> Snapshot {
    timer.apply(&app, |e, now| e.reset_rounds(now))
}

#[tauri::command]
pub fn timer_set_config<R: Runtime>(
    config: TimerConfig,
    app: AppHandle<R>,
    timer: State<'_, SharedTimer>,
) -> Snapshot {
    timer.apply(&app, |e, now| {
        if e.config() == &config {
            None
        } else {
            e.set_config(config, now)
        }
    })
}

/// Adds minutes to the current phase. Refused past the extension limit.
#[tauri::command]
pub fn timer_extend<R: Runtime>(
    minutes: u32,
    app: AppHandle<R>,
    timer: State<'_, SharedTimer>,
) -> Snapshot {
    timer.apply(&app, |e, now| {
        e.extend(minutes, now);
        None
    })
}

#[tauri::command]
pub fn timer_set_intention<R: Runtime>(
    text: String,
    app: AppHandle<R>,
    timer: State<'_, SharedTimer>,
) -> Snapshot {
    timer.apply(&app, |e, _| {
        e.set_intention(&text);
        None
    })
}

#[tauri::command]
pub fn session_rate(id: i64, rating: i64, timer: State<'_, SharedTimer>) -> Result<(), String> {
    timer.with_db(|db| db.rate_session(id, rating).map(|_| ()))
}

#[tauri::command]
pub fn sessions_since(
    since_ms: i64,
    timer: State<'_, SharedTimer>,
) -> Result<Vec<StoredSession>, String> {
    timer.with_db(|db| db.sessions_since(since_ms))
}

#[tauri::command]
pub fn tasks_record_done(
    task: NewCompletedTask,
    timer: State<'_, SharedTimer>,
) -> Result<i64, String> {
    timer.with_db(|db| db.insert_completed_task(&task, now_ms()))
}

#[tauri::command]
pub fn tasks_record_undone(card_id: String, timer: State<'_, SharedTimer>) -> Result<(), String> {
    timer.with_db(|db| db.undo_completed_task(&card_id).map(|_| ()))
}

#[tauri::command]
pub fn tasks_delete_done(id: i64, timer: State<'_, SharedTimer>) -> Result<(), String> {
    timer.with_db(|db| db.delete_completed_task(id).map(|_| ()))
}

#[tauri::command]
pub fn tasks_done_since(
    since_ms: i64,
    timer: State<'_, SharedTimer>,
) -> Result<Vec<CompletedTask>, String> {
    timer.with_db(|db| db.completed_tasks_since(since_ms))
}

#[cfg(target_os = "macos")]
mod app_nap {
    use objc2::rc::Retained;
    use objc2::runtime::ProtocolObject;
    use objc2_foundation::{NSActivityOptions, NSObjectProtocol, NSProcessInfo, NSString};

    /// Holds a macOS "user initiated" activity while the timer runs. Lives on the
    /// timer thread only.
    #[derive(Default)]
    pub struct Guard(Option<Retained<ProtocolObject<dyn NSObjectProtocol>>>);

    impl Guard {
        pub fn set(&mut self, active: bool) {
            match (active, self.0.is_some()) {
                (true, false) => {
                    let info = NSProcessInfo::processInfo();
                    let reason = NSString::from_str("Pomodoro timer is running");
                    let token = info.beginActivityWithOptions_reason(
                        NSActivityOptions::UserInitiatedAllowingIdleSystemSleep,
                        &reason,
                    );
                    self.0 = Some(token);
                }
                (false, true) => {
                    if let Some(token) = self.0.take() {
                        unsafe { NSProcessInfo::processInfo().endActivity(&token) };
                    }
                }
                _ => {}
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod app_nap {
    #[derive(Default)]
    pub struct Guard;
    impl Guard {
        pub fn set(&mut self, _active: bool) {}
    }
}

#[cfg(test)]
mod tests {
    use super::menu_bar_time;

    #[test]
    fn formats_menu_bar_time() {
        assert_eq!(menu_bar_time(1500), "25:00");
        assert_eq!(menu_bar_time(59), "00:59");
        assert_eq!(menu_bar_time(3725), "1:02:05");
        assert_eq!(menu_bar_time(-3), "00:00");
    }
}

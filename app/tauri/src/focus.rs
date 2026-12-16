//! Helpers that protect focus time. They run on the timer thread
//! (see `timer::run_clock`), once per tick:
//!
//! - **Shield**: while a focus phase runs, hides the apps the person marked as
//!   distracting and runs their "Pomodoro Lovers Focus On/Off" shortcuts
//!   (which can turn on Do Not Disturb).
//! - **Drift check**: counts time spent in a distracting app and nudges after
//!   a minute in one.
//! - **Away**: pauses when the keyboard and mouse have been idle a while, and
//!   gives back the idle time.
//! - **Meetings**: warns when a starting focus phase would run into a
//!   calendar event.
//! - **Ring**: draws the phase's progress as a ring in the menu bar.
//!
//! Nothing here leaves the Mac.

use std::collections::HashSet;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Runtime};

use crate::timer::engine::{Phase, Snapshot};
use crate::timer::SharedTimer;

pub const NUDGE_EVENT: &str = "focus://nudge";
pub const AWAY_EVENT: &str = "focus://away";
pub const BACK_EVENT: &str = "focus://back";
pub const MEETING_EVENT: &str = "focus://meeting";

const SHORTCUT_ON: &str = "Pomodoro Lovers Focus On";
const SHORTCUT_OFF: &str = "Pomodoro Lovers Focus Off";
/// Time in a distracting app before the nudge.
const NUDGE_AFTER_MS: i64 = 60_000;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FocusSettings {
    pub hide_apps: bool,
    /// Bundle identifiers, such as "com.tinyspeck.slackmacgap".
    pub distracting_apps: Vec<String>,
    pub run_shortcuts: bool,
    pub drift_nudge: bool,
    pub away_pause: bool,
    pub away_minutes: u32,
    pub calendar_aware: bool,
    pub menu_bar_ring: bool,
}

static SETTINGS: Mutex<Option<FocusSettings>> = Mutex::new(None);

fn settings() -> FocusSettings {
    SETTINGS.lock().unwrap().clone().unwrap_or_default()
}

#[tauri::command]
pub fn focus_set_settings(settings: FocusSettings) {
    *SETTINGS.lock().unwrap() = Some(settings);
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Nudge {
    app: String,
    minutes: i64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Away {
    minutes: i64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Meeting {
    pub title: String,
    pub starts_at_ms: i64,
}

#[derive(Default)]
pub struct Watch {
    shield_on: bool,
    last_sample_ms: Option<i64>,
    distracting_since: Option<i64>,
    nudged: bool,
    away_since: Option<i64>,
    warned_meetings: HashSet<(String, i64)>,
    last_meeting_check_ms: Option<i64>,
    last_phase: Option<(Phase, u32)>,
    ring_step: Option<(i64, Phase)>,
}

impl Watch {
    pub fn tick<R: Runtime>(
        &mut self,
        app: &AppHandle<R>,
        timer: &SharedTimer,
        snapshot: &Snapshot,
        now: i64,
    ) {
        let s = settings();
        let focusing = snapshot.phase == Phase::StayFocus && snapshot.playing;

        let phase_key = (snapshot.phase, snapshot.round);
        if self.last_phase != Some(phase_key) {
            self.last_phase = Some(phase_key);
            self.warned_meetings.clear();
            self.last_meeting_check_ms = None;
            self.nudged = false;
        }

        self.shield(&s, focusing);
        if focusing && s.calendar_aware {
            self.meetings(app, snapshot, now);
        }
        self.away(app, timer, &s, snapshot, now);
        self.drift(app, timer, &s, focusing, now);
        self.ring(app, &s, snapshot);
    }

    fn shield(&mut self, s: &FocusSettings, focusing: bool) {
        if focusing == self.shield_on {
            return;
        }
        self.shield_on = focusing;
        if focusing && s.hide_apps {
            mac::hide_apps(&s.distracting_apps);
        }
        if s.run_shortcuts {
            run_shortcut(if focusing { SHORTCUT_ON } else { SHORTCUT_OFF });
        }
    }

    fn drift<R: Runtime>(
        &mut self,
        app: &AppHandle<R>,
        timer: &SharedTimer,
        s: &FocusSettings,
        focusing: bool,
        now: i64,
    ) {
        let watching = focusing && (s.drift_nudge || s.hide_apps) && !s.distracting_apps.is_empty();
        if !watching {
            self.last_sample_ms = None;
            self.distracting_since = None;
            return;
        }
        // Once a second is plenty.
        let last = self.last_sample_ms.unwrap_or(now - 1_000);
        if now - last < 1_000 {
            return;
        }
        self.last_sample_ms = Some(now);

        let Some((bundle, name)) = mac::frontmost_app() else {
            return;
        };
        if s.distracting_apps.iter().any(|b| b == &bundle) {
            timer.with_engine(|e| e.add_distracted(now - last));
            let since = *self.distracting_since.get_or_insert(now);
            if s.drift_nudge && !self.nudged && now - since >= NUDGE_AFTER_MS {
                self.nudged = true;
                let _ = app.emit(
                    NUDGE_EVENT,
                    Nudge {
                        app: name,
                        minutes: (now - since) / 60_000,
                    },
                );
            }
        } else {
            self.distracting_since = None;
        }
    }

    fn away<R: Runtime>(
        &mut self,
        app: &AppHandle<R>,
        timer: &SharedTimer,
        s: &FocusSettings,
        snapshot: &Snapshot,
        now: i64,
    ) {
        if !s.away_pause {
            self.away_since = None;
            return;
        }
        let idle_ms = mac::idle_ms();
        match self.away_since {
            None => {
                let limit = s.away_minutes.max(1) as i64 * 60_000;
                let focusing = snapshot.phase == Phase::StayFocus && snapshot.playing;
                if focusing && idle_ms >= limit {
                    timer.apply(app, |e, now| {
                        e.pause_away(idle_ms, now);
                        None
                    });
                    self.away_since = Some(now - idle_ms);
                    let _ = app.emit(AWAY_EVENT, Away { minutes: idle_ms / 60_000 });
                }
            }
            Some(since) => {
                if idle_ms < 3_000 {
                    self.away_since = None;
                    let _ = app.emit(BACK_EVENT, Away { minutes: (now - since) / 60_000 });
                }
            }
        }
    }

    fn meetings<R: Runtime>(&mut self, app: &AppHandle<R>, snapshot: &Snapshot, now: i64) {
        let Some(ends) = snapshot.ends_at_ms else {
            return;
        };
        // Checking the calendar every tick is wasteful; every 30 s will do.
        if matches!(self.last_meeting_check_ms, Some(t) if now - t < 30_000) {
            return;
        }
        self.last_meeting_check_ms = Some(now);
        for meeting in calendar::events_between(now, ends) {
            let key = (meeting.title.clone(), meeting.starts_at_ms);
            if meeting.starts_at_ms > now && self.warned_meetings.insert(key) {
                let _ = app.emit(MEETING_EVENT, meeting);
            }
        }
    }

    fn ring<R: Runtime>(&mut self, app: &AppHandle<R>, s: &FocusSettings, snapshot: &Snapshot) {
        if !(s.menu_bar_ring && snapshot.playing) {
            if self.ring_step.take().is_some() {
                crate::system_tray::restore_icon(app);
            }
            return;
        }
        let done = if snapshot.duration_ms > 0 {
            1.0 - snapshot.remaining_ms as f64 / snapshot.duration_ms as f64
        } else {
            0.0
        };
        let step = (done.clamp(0.0, 1.0) * 120.0).round() as i64;
        if self.ring_step == Some((step, snapshot.phase)) {
            return;
        }
        self.ring_step = Some((step, snapshot.phase));
        let rgba = ring_icon(step as f64 / 120.0, snapshot.phase == Phase::StayFocus);
        crate::system_tray::set_ring_icon(app, rgba, RING_SIZE);
    }
}

fn run_shortcut(name: &'static str) {
    std::thread::spawn(move || {
        let _ = std::process::Command::new("/usr/bin/shortcuts")
            .args(["run", name])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status();
    });
}

/// Whether both Do Not Disturb shortcuts exist in the Shortcuts app.
#[tauri::command]
pub async fn focus_shortcuts_ready() -> Result<bool, String> {
    let out = tauri::async_runtime::spawn_blocking(|| {
        std::process::Command::new("/usr/bin/shortcuts").arg("list").output()
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    let list = String::from_utf8_lossy(&out.stdout);
    let has = |name: &str| list.lines().any(|l| l.trim() == name);
    Ok(has(SHORTCUT_ON) && has(SHORTCUT_OFF))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningApp {
    pub bundle_id: String,
    pub name: String,
}

/// Apps open now, to pick distracting ones from.
#[tauri::command]
pub fn focus_running_apps() -> Vec<RunningApp> {
    mac::running_apps()
}

#[tauri::command]
pub async fn calendar_request_access() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(calendar::request_access)
        .await
        .map_err(|e| e.to_string())
}

/// Pixel size of the ring icon (18 pt at 2x).
pub const RING_SIZE: u32 = 36;

/// A template image: a faint track, the elapsed part solid, and a dot in the
/// middle during focus. macOS tints it for light and dark menu bars.
pub fn ring_icon(progress: f64, focus: bool) -> Vec<u8> {
    let n = RING_SIZE as usize;
    let c = (n as f64) / 2.0;
    let (r_out, r_in, r_dot) = (16.0, 12.5, 5.0);
    let mut px = vec![0u8; n * n * 4];
    let cover = |d: f64, edge: f64| (edge - d + 0.5).clamp(0.0, 1.0);
    for y in 0..n {
        for x in 0..n {
            let (dx, dy) = (x as f64 + 0.5 - c, y as f64 + 0.5 - c);
            let d = (dx * dx + dy * dy).sqrt();
            let ring = cover(d, r_out) * (1.0 - cover(d, r_in));
            // Angle from 12 o'clock, clockwise, 0..1.
            let a = (dx.atan2(-dy) / std::f64::consts::TAU).rem_euclid(1.0);
            let lit = if a <= progress { 1.0 } else { 0.3 };
            let dot = if focus { cover(d, r_dot) } else { 0.0 };
            let alpha = (ring * lit).max(dot);
            let i = (y * n + x) * 4;
            px[i + 3] = (alpha * 255.0).round() as u8;
        }
    }
    px
}

#[cfg(target_os = "macos")]
mod mac {
    use super::RunningApp;
    use objc2_app_kit::{NSApplicationActivationPolicy, NSWorkspace};

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(source: i32, event: u32) -> f64;
    }

    /// Time since the last key press, click or mouse move anywhere.
    pub fn idle_ms() -> i64 {
        // Combined session state, any input event.
        let secs = unsafe { CGEventSourceSecondsSinceLastEventType(0, u32::MAX) };
        (secs * 1000.0) as i64
    }

    pub fn frontmost_app() -> Option<(String, String)> {
        let app = NSWorkspace::sharedWorkspace().frontmostApplication()?;
        let bundle = app.bundleIdentifier()?.to_string();
        let name = app
            .localizedName()
            .map(|n| n.to_string())
            .unwrap_or_else(|| bundle.clone());
        Some((bundle, name))
    }

    pub fn hide_apps(bundles: &[String]) {
        for app in NSWorkspace::sharedWorkspace().runningApplications().iter() {
            let Some(bundle) = app.bundleIdentifier() else {
                continue;
            };
            if bundles.iter().any(|b| *b == bundle.to_string()) {
                app.hide();
            }
        }
    }

    pub fn running_apps() -> Vec<RunningApp> {
        let mut apps: Vec<RunningApp> = NSWorkspace::sharedWorkspace()
            .runningApplications()
            .iter()
            .filter(|a| a.activationPolicy() == NSApplicationActivationPolicy::Regular)
            .filter_map(|a| {
                Some(RunningApp {
                    bundle_id: a.bundleIdentifier()?.to_string(),
                    name: a.localizedName()?.to_string(),
                })
            })
            .filter(|a| a.bundle_id != "com.ptahsohn.pomodorolovers")
            .collect();
        apps.sort_by_key(|a| a.name.to_lowercase());
        apps.dedup_by(|a, b| a.bundle_id == b.bundle_id);
        apps
    }
}

#[cfg(target_os = "macos")]
mod calendar {
    use super::Meeting;
    use block2::RcBlock;
    use objc2::runtime::Bool;
    use objc2_event_kit::{EKAuthorizationStatus, EKEntityType, EKEventStore};
    use objc2_foundation::{NSDate, NSError};

    fn allowed() -> bool {
        let status = unsafe { EKEventStore::authorizationStatusForEntityType(EKEntityType::Event) };
        status == EKAuthorizationStatus::FullAccess
    }

    /// Asks macOS for calendar access (shows the system prompt once) and
    /// waits for the answer.
    pub fn request_access() -> bool {
        if allowed() {
            return true;
        }
        let (tx, rx) = std::sync::mpsc::channel::<bool>();
        let store = unsafe { EKEventStore::new() };
        let block = RcBlock::new(move |granted: Bool, _err: *mut NSError| {
            let _ = tx.send(granted.as_bool());
        });
        unsafe { store.requestFullAccessToEventsWithCompletion(&*block as *const _ as *mut _) };
        rx.recv_timeout(std::time::Duration::from_secs(300)).unwrap_or(false)
    }

    /// Timed (not all-day) events that start between `from_ms` and `to_ms`.
    pub fn events_between(from_ms: i64, to_ms: i64) -> Vec<Meeting> {
        if !allowed() || to_ms <= from_ms {
            return Vec::new();
        }
        let store = unsafe { EKEventStore::new() };
        let start = NSDate::dateWithTimeIntervalSince1970(from_ms as f64 / 1000.0);
        let end = NSDate::dateWithTimeIntervalSince1970(to_ms as f64 / 1000.0);
        let events = unsafe {
            let predicate =
                store.predicateForEventsWithStartDate_endDate_calendars(&start, &end, None);
            store.eventsMatchingPredicate(&predicate)
        };
        let mut out: Vec<Meeting> = events
            .iter()
            .filter(|e| unsafe { !e.isAllDay() })
            .map(|e| unsafe {
                Meeting {
                    title: e.title().to_string(),
                    starts_at_ms: (e.startDate().timeIntervalSince1970() * 1000.0) as i64,
                }
            })
            .filter(|m| m.starts_at_ms >= from_ms && m.starts_at_ms < to_ms)
            .collect();
        out.sort_by_key(|m| m.starts_at_ms);
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn alpha(px: &[u8], x: usize, y: usize) -> u8 {
        px[(y * RING_SIZE as usize + x) * 4 + 3]
    }

    #[test]
    fn ring_lights_the_elapsed_part() {
        let px = ring_icon(0.3, true);
        let mid = RING_SIZE as usize / 2;
        // Right side (3 o'clock, 25%) is lit at 30%. Left side (75%): faint.
        assert!(alpha(&px, RING_SIZE as usize - 4, mid) > 200);
        assert!(alpha(&px, 3, mid) < 120);
        // Focus dot in the middle.
        assert!(alpha(&px, mid, mid) > 200);
    }

    #[test]
    fn ring_has_no_dot_on_breaks() {
        let px = ring_icon(0.5, false);
        let mid = RING_SIZE as usize / 2;
        assert_eq!(alpha(&px, mid, mid), 0);
    }

    #[test]
    fn settings_accept_partial_json() {
        let s: FocusSettings = serde_json::from_str(r#"{"hideApps":true}"#).unwrap();
        assert!(s.hide_apps);
        assert_eq!(s.away_minutes, 0);
    }
}

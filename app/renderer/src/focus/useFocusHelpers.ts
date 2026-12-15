import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useAppSelector } from "hooks/storeHooks";
import { TimerStatus } from "store/timer/types";
import { useSoundscape } from "./soundscape";
import notificationIcon from "assets/logos/notification-dark.png";

function notify(title: string, body: string) {
  try {
    // eslint-disable-next-line no-new
    new window.Notification(title, { body, icon: notificationIcon });
  } catch (e) {
    console.warn("Notification failed", e);
  }
}

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * Runs in the main window only: sends the focus settings to the app's Rust
 * side, turns its focus events into notifications and plays the soundscape.
 */
export function useFocusHelpers() {
  const prefs = useAppSelector((s) => s.settings.focus);
  const timer = useAppSelector((s) => s.timer);

  useEffect(() => {
    const {
      distractingAppNames,
      askIntention,
      askRating,
      soundscape,
      soundVolume,
      ...rust
    } = prefs;
    invoke("focus_set_settings", { settings: rust }).catch(
      console.error
    );
  }, [prefs]);

  useEffect(() => {
    const subs = [
      listen<{ app: string; minutes: number }>("focus://nudge", (e) =>
        notify(
          "Drifting?",
          `You've been in ${e.payload.app} for a minute of focus time. Back to it?`
        )
      ),
      listen<{ minutes: number }>("focus://away", () =>
        notify(
          "Paused while you're away",
          "No keyboard or mouse for a while, so the focus timer is paused."
        )
      ),
      listen<{ minutes: number }>("focus://back", (e) =>
        notify(
          "Welcome back",
          `You were away ${Math.max(
            1,
            e.payload.minutes
          )} min. Press play when you're ready.`
        )
      ),
      listen<{ title: string; startsAtMs: number }>(
        "focus://meeting",
        (e) => {
          const mins = Math.max(
            0,
            Math.round((e.payload.startsAtMs - Date.now()) / 60000)
          );
          notify(
            "A meeting is coming up",
            `“${e.payload.title}” starts at ${clock(
              e.payload.startsAtMs
            )}, in ${mins} min, before this focus session ends.`
          );
        }
      ),
    ];
    return () => {
      subs.forEach((p) => p.then((u) => u()));
    };
  }, []);

  useSoundscape(
    prefs.soundscape,
    prefs.soundVolume,
    timer.playing && timer.timerType === TimerStatus.STAY_FOCUS
  );
}

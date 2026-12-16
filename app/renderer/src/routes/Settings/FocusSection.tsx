import React, { useEffect, useState } from "react";
import styled from "styled-components/macro";
import { invoke } from "@tauri-apps/api/core";
import { Toggler } from "components";
import { useAppDispatch, useAppSelector } from "hooks/storeHooks";
import { setFocusPrefs } from "store";
import type { FocusPrefs, Soundscape } from "store/settings/types";
import { hasEngine } from "timer/engineClient";
import { coach } from "focus/coach";
import SettingSection from "./SettingSection";

type RunningApp = { bundleId: string; name: string };

const soundscapes: { value: Soundscape; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "rain", label: "Rain" },
  { value: "brown", label: "Brown noise" },
  { value: "pink", label: "Pink noise" },
];

/** Settings for the focus helpers (see app/tauri/src/focus.rs). */
const FocusSection: React.FC = () => {
  const prefs = useAppSelector((s) => s.settings.focus);
  const dispatch = useAppDispatch();
  const set = (p: Partial<FocusPrefs>) => dispatch(setFocusPrefs(p));

  const [apps, setApps] = useState<RunningApp[] | null>(null);
  const [shortcutsReady, setShortcutsReady] = useState<boolean | null>(
    null
  );
  const [calendarNote, setCalendarNote] = useState<string | null>(null);
  const [coachNote, setCoachNote] = useState<string>("Checking…");

  useEffect(() => {
    if (!hasEngine()) return;
    coach
      .status()
      .then(() =>
        setCoachNote(
          "Ready. Runs on this Mac; nothing is sent anywhere."
        )
      )
      .catch((e) => setCoachNote(String(e)));
  }, []);

  useEffect(() => {
    if (!hasEngine() || !prefs.runShortcuts) return;
    invoke<boolean>("focus_shortcuts_ready")
      .then(setShortcutsReady)
      .catch(() => setShortcutsReady(false));
  }, [prefs.runShortcuts]);

  const loadApps = () => {
    if (!hasEngine()) return;
    invoke<RunningApp[]>("focus_running_apps")
      .then(setApps)
      .catch(console.error);
  };

  const toggleApp = (app: RunningApp) => {
    const on = prefs.distractingApps.includes(app.bundleId);
    set({
      distractingApps: on
        ? prefs.distractingApps.filter((b) => b !== app.bundleId)
        : [...prefs.distractingApps, app.bundleId],
      distractingAppNames: {
        ...prefs.distractingAppNames,
        [app.bundleId]: app.name,
      },
    });
  };

  const enableCalendar = async () => {
    if (prefs.calendarAware) {
      set({ calendarAware: false });
      return;
    }
    const granted = await invoke<boolean>(
      "calendar_request_access"
    ).catch(() => false);
    if (granted) {
      set({ calendarAware: true });
      setCalendarNote(null);
    } else {
      setCalendarNote(
        "Calendar access was not given. You can allow it in System Settings → Privacy & Security → Calendars."
      );
    }
  };

  // Apps already chosen stay in the list even if they aren't open now.
  const chosen = prefs.distractingApps.map((bundleId) => ({
    bundleId,
    name: prefs.distractingAppNames[bundleId] ?? bundleId,
  }));
  const listed = [
    ...chosen,
    ...(apps ?? []).filter(
      (a) => !prefs.distractingApps.includes(a.bundleId)
    ),
  ];

  return (
    <SettingSection heading="Focus helpers">
      <Toggler
        id="focus-ask-intention"
        label="Ask what each pomodoro is for"
        checked={prefs.askIntention}
        onChange={() => set({ askIntention: !prefs.askIntention })}
      />
      <Toggler
        id="focus-ask-rating"
        label="Ask how it went afterwards"
        checked={prefs.askRating}
        onChange={() => set({ askRating: !prefs.askRating })}
      />
      <Toggler
        id="focus-ring"
        label="Progress ring in the menu bar"
        checked={prefs.menuBarRing}
        onChange={() => set({ menuBarRing: !prefs.menuBarRing })}
      />
      <Toggler
        id="focus-away"
        label="Pause the timer when I'm away"
        checked={prefs.awayPause}
        onChange={() => set({ awayPause: !prefs.awayPause })}
      />
      {prefs.awayPause && (
        <StyledRow>
          <span>Away after</span>
          <select
            value={prefs.awayMinutes}
            onChange={(e) =>
              set({ awayMinutes: Number(e.target.value) })
            }
          >
            {[2, 3, 5, 10, 15].map((m) => (
              <option key={m} value={m}>
                {m} minutes
              </option>
            ))}
          </select>
        </StyledRow>
      )}

      <StyledSub>Distracting apps</StyledSub>
      <Toggler
        id="focus-hide"
        label="Hide them when focus starts"
        checked={prefs.hideApps}
        onChange={() => set({ hideApps: !prefs.hideApps })}
      />
      <Toggler
        id="focus-drift"
        label="Nudge me after a minute in one"
        checked={prefs.driftNudge}
        onChange={() => set({ driftNudge: !prefs.driftNudge })}
      />
      <StyledApps>
        {listed.length === 0 && (
          <StyledNote>No distracting apps chosen yet.</StyledNote>
        )}
        {listed.map((app) => (
          <label key={app.bundleId}>
            <input
              type="checkbox"
              checked={prefs.distractingApps.includes(app.bundleId)}
              onChange={() => toggleApp(app)}
            />
            <span>{app.name}</span>
          </label>
        ))}
      </StyledApps>
      <StyledLink type="button" onClick={loadApps}>
        {apps ? "Refresh open apps" : "Choose from open apps…"}
      </StyledLink>

      <StyledSub>Do Not Disturb</StyledSub>
      <Toggler
        id="focus-shortcuts"
        label="Turn on Do Not Disturb during focus"
        checked={prefs.runShortcuts}
        onChange={() => set({ runShortcuts: !prefs.runShortcuts })}
      />
      {prefs.runShortcuts && shortcutsReady === false && (
        <StyledNote>
          macOS lets apps change Focus only through Shortcuts. In the
          Shortcuts app, make two shortcuts named exactly{" "}
          <b>Pomodoro Lovers Focus On</b> (action: Set Focus → Do Not
          Disturb → On) and <b>Pomodoro Lovers Focus Off</b> (Set Focus
          → Off). The app runs them when focus starts and ends.
        </StyledNote>
      )}
      {prefs.runShortcuts && shortcutsReady && (
        <StyledNote>
          Both shortcuts found. Do Not Disturb will follow your focus
          time.
        </StyledNote>
      )}

      <StyledSub>Calendar</StyledSub>
      <Toggler
        id="focus-calendar"
        label="Warn me before a pomodoro runs into a meeting"
        checked={prefs.calendarAware}
        onChange={enableCalendar}
      />
      {calendarNote && <StyledNote>{calendarNote}</StyledNote>}

      <StyledSub>Soundscape during focus</StyledSub>
      <StyledRow>
        <select
          value={prefs.soundscape}
          onChange={(e) =>
            set({ soundscape: e.target.value as Soundscape })
          }
        >
          {soundscapes.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={prefs.soundVolume}
          aria-label="Soundscape volume"
          onChange={(e) => set({ soundVolume: Number(e.target.value) })}
        />
      </StyledRow>

      <StyledSub>On-device AI coach</StyledSub>
      <StyledNote>{coachNote}</StyledNote>
    </SettingSection>
  );
};

const StyledSub = styled.h4`
  margin: 1.2rem 0 0.2rem;
  font-size: 1.2rem;
  font-weight: 500;
  color: var(--color-heading-text);
`;

const StyledNote = styled.p`
  margin: 0.2rem 0 0.6rem;
  font-size: 1.15rem;
  line-height: 1.45;
  color: var(--color-body-text);
`;

const StyledRow = styled.div`
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 0.6rem 0;
  font-size: 1.2rem;
  color: var(--color-body-text);

  select {
    font-size: 1.2rem;
    padding: 0.2rem 0.4rem;
    color: var(--color-heading-text);
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border-primary);
    border-radius: 0.3rem;
  }
  input[type="range"] {
    flex: 1;
  }
`;

const StyledApps = styled.div`
  display: grid;
  gap: 0.4rem;
  padding: 0.4rem 0;
  max-height: 16rem;
  overflow-y: auto;

  label {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    font-size: 1.25rem;
    color: var(--color-heading-text);
  }
`;

const StyledLink = styled.button`
  justify-self: start;
  margin-bottom: 0.4rem;
  padding: 0;
  border: 0;
  background: none;
  font-size: 1.2rem;
  color: var(--color-primary);
  cursor: pointer;
`;

export default FocusSection;

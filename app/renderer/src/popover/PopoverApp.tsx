import React, {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { SVG } from "components";
import { CounterContext, CounterProvider } from "contexts";
import { useAppDispatch, useAppSelector } from "hooks/storeHooks";
import {
  addTaskCard,
  insertTaskCardsAfter,
  setFocusPrefs,
  setAutoStartWorkTime,
  setEnableStrictMode,
  setTaskCardDone,
  skipTaskCard,
  toggleNotificationSound,
} from "store";
import { TimerStatus } from "store/timer/types";
import { engine, hasEngine } from "timer/engineClient";
import { statsApi } from "stats/api";
import { ratings, useFocusSession } from "focus/session";
import { coach } from "focus/coach";
import type { Soundscape } from "store/settings/types";
import { buildReport, formatMinutes, startOfDay } from "stats/report";
import { padNum } from "utils";
import logo from "assets/logos/logo-dark.png";
import "./popover.css";

/** The menu bar panel. Runs in its own window (see app/tauri/src/popover.rs). */
export default function PopoverApp() {
  // Scopes popover.css's transparent page background to this window only.
  useEffect(() => {
    document.documentElement.classList.add("pl-popover");
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape")
        invoke("hide_popover").catch(console.error);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The window takes the height of what the panel shows.
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = panelRef.current;
    if (!el || !hasEngine() || typeof ResizeObserver === "undefined")
      return;
    let last = 0;
    const observer = new ResizeObserver(() => {
      const height = Math.ceil(el.getBoundingClientRect().height);
      if (height !== last) {
        last = height;
        invoke("resize_popover", { height }).catch(console.error);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <CounterProvider mirror>
      <div className="pl-panel" ref={panelRef}>
        <Header />
        <TimerSection />
        <FocusSession />
        <TasksSection />
        <TodaySection />
        <QuickSettings />
        <Footer />
      </div>
    </CounterProvider>
  );
}

/** Minutes added to the current phase, from the engine's state events. */
function useExtendedMs() {
  const [extendedMs, setExtendedMs] = useState(0);
  useEffect(() => {
    if (!hasEngine()) return;
    engine
      .getState()
      .then((s) => setExtendedMs(s.extendedMs))
      .catch(console.error);
    const unlisten = engine.onState((s) => setExtendedMs(s.extendedMs));
    return () => {
      unlisten.then((u) => u());
    };
  }, []);
  return extendedMs;
}

const phaseKey: Record<TimerStatus, string> = {
  [TimerStatus.STAY_FOCUS]: "timer.stayFocused",
  [TimerStatus.SHORT_BREAK]: "timer.shortBreak",
  [TimerStatus.LONG_BREAK]: "timer.longBreak",
  [TimerStatus.SPECIAL_BREAK]: "timer.specialBreak",
};

const phaseClass: Record<TimerStatus, string> = {
  [TimerStatus.STAY_FOCUS]: "focus",
  [TimerStatus.SHORT_BREAK]: "short",
  [TimerStatus.LONG_BREAK]: "long",
  [TimerStatus.SPECIAL_BREAK]: "special",
};

const openMain = (route?: string) =>
  invoke("open_main_window", { route }).catch(console.error);

function formatTime(seconds: number) {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0
    ? `${h}:${padNum(m)}:${padNum(sec)}`
    : `${padNum(m)}:${padNum(sec)}`;
}

function Header() {
  const { t } = useTranslation();
  const timer = useAppSelector((s) => s.timer);
  const rounds = useAppSelector((s) => s.config.sessionRounds);

  const status = timer.playing ? "Running" : "Paused";

  return (
    <header className="pl-header">
      <img className="pl-logo" src={logo} alt="" />
      <div className="pl-header-text">
        <div className="pl-title">Pomodoro Lovers</div>
        <div className="pl-subtitle">
          {t(phaseKey[timer.timerType])} · {status} · {timer.round}/
          {rounds}
        </div>
      </div>
      <button
        className="pl-link"
        onClick={() => openMain("/")}
        title="Open the full window"
      >
        Open window
      </button>
    </header>
  );
}

function TimerSection() {
  const { count, duration } = useContext(CounterContext);
  const timer = useAppSelector((s) => s.timer);
  const strict = useAppSelector((s) => s.settings.enableStrictMode);
  const soundOn = useAppSelector((s) => s.settings.notificationSoundOn);
  const dispatch = useAppDispatch();

  const locked = strict && timer.playing;
  const extendedMs = useExtendedMs();
  const extendedMin = Math.round(extendedMs / 60000);
  // Strict mode keeps breaks as they are; focus can always be extended.
  const canExtend =
    !strict || timer.timerType === TimerStatus.STAY_FOCUS;
  const progress = duration > 0 ? 1 - count / duration : 0;

  const run = useCallback((action: () => Promise<unknown>) => {
    if (hasEngine()) action().catch(console.error);
  }, []);

  return (
    <section
      className={`pl-card pl-timer ${phaseClass[timer.timerType]}`}
    >
      <div className="pl-time" aria-live="polite">
        {formatTime(count)}
      </div>
      <div className="pl-progress">
        <div
          className="pl-progress-fill"
          style={{ width: `${Math.min(100, progress * 100)}%` }}
        />
      </div>
      <div className="pl-controls">
        <button
          className="pl-round"
          onClick={() => run(engine.reset)}
          disabled={locked}
          title="Restart this phase"
        >
          <SVG name="reset" />
        </button>
        <button
          className="pl-play"
          onClick={() => run(engine.toggle)}
          disabled={locked}
          title={timer.playing ? "Pause" : "Start"}
        >
          <SVG name={timer.playing ? "pause" : "play"} />
        </button>
        <button
          className="pl-round"
          onClick={() => run(engine.skip)}
          disabled={locked}
          title="Skip to the next phase"
        >
          <SVG name="skip" />
        </button>
        <button
          className="pl-round"
          onClick={() => dispatch(toggleNotificationSound())}
          title={soundOn ? "Mute sounds" : "Turn sounds on"}
        >
          <SVG name={soundOn ? "volume-on" : "volume-mute"} />
        </button>
      </div>
      {locked && (
        <div className="pl-small">
          Strict mode is on: the timer can't be paused or skipped now.
        </div>
      )}
      <div className="pl-row-between pl-small">
        {locked ? (
          <span>
            {extendedMin > 0 ? `+${extendedMin} min added` : ""}
          </span>
        ) : (
          <button
            className="pl-link"
            onClick={() => run(engine.resetRounds)}
            title="Start again from round 1"
          >
            Reset rounds
          </button>
        )}
        <div className="pl-extend">
          {!locked && extendedMin > 0 && (
            <span className="pl-muted">+{extendedMin} min</span>
          )}
          {[1, 5, 10].map((m) => (
            <button
              key={m}
              className="pl-chip"
              disabled={!canExtend}
              onClick={() => run(() => engine.extend(m))}
              title={`Add ${m} minute${
                m === 1 ? "" : "s"
              } to this phase`}
            >
              +{m}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function TasksSection() {
  const tasks = useAppSelector((s) => s.tasks.present);
  const dispatch = useAppDispatch();
  const [text, setText] = useState("");

  const [splitting, setSplitting] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);

  const list = tasks.find((l) => l.priority);
  const open = list?.cards.filter((c) => !c.done) ?? [];
  const [current, ...next] = open;

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!list || !text.trim()) return;
    dispatch(addTaskCard({ listId: list._id, cardText: text }));
    setText("");
  };

  return (
    <section className="pl-section">
      <div className="pl-row-between">
        <h2 className="pl-heading">{list ? list.title : "Tasks"}</h2>
        <button
          className="pl-link"
          onClick={() => openMain("/task-list")}
        >
          All tasks…
        </button>
      </div>

      {!list ? (
        <p className="pl-muted">
          No task list yet.{" "}
          <button
            className="pl-link"
            onClick={() => openMain("/task-list")}
          >
            Create one
          </button>
        </p>
      ) : (
        <>
          {current ? (
            <div className="pl-card pl-current">
              <label className="pl-task">
                <input
                  type="checkbox"
                  checked={false}
                  onChange={() =>
                    dispatch(
                      setTaskCardDone({
                        listId: list._id,
                        cardId: current._id,
                      })
                    )
                  }
                />
                <span className="pl-task-text">{current.text}</span>
              </label>
              <button
                className="pl-link pl-small"
                disabled={splitting}
                onClick={() => {
                  setSplitting(true);
                  setCoachError(null);
                  coach
                    .steps(current.text)
                    .then((steps) =>
                      dispatch(
                        insertTaskCardsAfter({
                          listId: list._id,
                          afterCardId: current._id,
                          texts: steps,
                        })
                      )
                    )
                    .catch((e) => setCoachError(String(e)))
                    .finally(() => setSplitting(false));
                }}
                title="Let the on-device AI split this into pomodoro-sized steps"
              >
                {splitting ? "Thinking…" : "✨ Steps"}
              </button>
              {next.length > 0 && (
                <button
                  className="pl-link pl-small"
                  onClick={() => dispatch(skipTaskCard(list._id))}
                  title="Move this task behind the others"
                >
                  Later
                </button>
              )}
            </div>
          ) : (
            <p className="pl-muted">All tasks in this list are done.</p>
          )}

          {coachError && (
            <p className="pl-muted pl-small">{coachError}</p>
          )}
          {next.slice(0, 4).map((card) => (
            <label className="pl-task pl-next" key={card._id}>
              <input
                type="checkbox"
                checked={false}
                onChange={() =>
                  dispatch(
                    setTaskCardDone({
                      listId: list._id,
                      cardId: card._id,
                    })
                  )
                }
              />
              <span className="pl-task-text">{card.text}</span>
            </label>
          ))}
          {next.length > 4 && (
            <p className="pl-muted pl-small">
              and {next.length - 4} more
            </p>
          )}

          <form className="pl-add" onSubmit={add}>
            <input
              type="text"
              placeholder="Add a task"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </form>
        </>
      )}
    </section>
  );
}

/** What this pomodoro is for, and how the last one went. */
function FocusSession() {
  const prefs = useAppSelector((s) => s.settings.focus);
  const { intention, isFocus, setIntention, toRate, rate, dismiss } =
    useFocusSession(prefs.askRating);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setIntention(draft);
    setEditing(false);
  };

  const showIntention = prefs.askIntention && isFocus;
  if (!toRate && !showIntention) return null;

  return (
    <section className="pl-focus">
      {toRate && (
        <div className="pl-card pl-rate">
          <div className="pl-row-between">
            <span className="pl-small">
              How did{" "}
              {toRate.intention
                ? `“${toRate.intention}”`
                : "that pomodoro"}{" "}
              go?
            </span>
            <button
              className="pl-link pl-small"
              onClick={dismiss}
              title="Skip"
            >
              ✕
            </button>
          </div>
          <div className="pl-rate-buttons">
            {ratings.map((r) => (
              <button
                key={r.value}
                onClick={() => rate(toRate.id, r.value)}
                title={r.label}
              >
                <span aria-hidden>{r.emoji}</span>
                <span className="pl-small">{r.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {showIntention &&
        (intention && !editing ? (
          <button
            className="pl-intention"
            onClick={() => {
              setDraft(intention);
              setEditing(true);
            }}
            title="Change what this pomodoro is for"
          >
            🎯 {intention}
          </button>
        ) : (
          <form className="pl-add" onSubmit={save}>
            <input
              type="text"
              placeholder="What's this pomodoro for?"
              value={draft}
              maxLength={200}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => editing && setEditing(false)}
            />
          </form>
        ))}
    </section>
  );
}

/** Today's numbers, for a sense of what got done. */
function TodaySection() {
  const timer = useAppSelector((s) => s.timer);
  const tasks = useAppSelector((s) => s.tasks.present);
  const [text, setText] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!hasEngine()) return;
    const since = startOfDay(Date.now(), 1);
    Promise.all([
      statsApi.sessionsSince(since),
      statsApi.tasksDoneSince(since),
    ])
      .then(([sessions, done]) => {
        const { today } = buildReport(sessions, done, Date.now());
        setText(
          `${formatMinutes(today.focusMinutes)} focus · ${
            today.pomodoros
          } ` +
            `pomodoro${today.pomodoros === 1 ? "" : "s"} · ${
              today.tasksDone
            } ` +
            `task${today.tasksDone === 1 ? "" : "s"} done`
        );
      })
      .catch(console.error);
  }, []);

  // Refresh when the panel opens, a phase changes, or tasks change.
  useEffect(() => {
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [load]);
  useEffect(() => {
    const t = setTimeout(load, 400);
    return () => clearTimeout(t);
  }, [timer.timerType, timer.round, tasks, load]);

  if (text === null) return null;
  return (
    <section className="pl-section">
      <div className="pl-today">
        <h2 className="pl-heading">Today</h2>
        <button
          className="pl-link pl-small"
          onClick={() => openMain("/stats")}
        >
          Stats…
        </button>
      </div>
      <div className="pl-muted pl-today-numbers">{text}</div>
    </section>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label className="pl-toggle">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span className="pl-switch" aria-hidden />
    </label>
  );
}

function QuickSettings() {
  const settings = useAppSelector((s) => s.settings);
  const dispatch = useAppDispatch();

  const sounds: { value: Soundscape; label: string }[] = [
    { value: "off", label: "Off" },
    { value: "rain", label: "Rain" },
    { value: "brown", label: "Brown" },
    { value: "pink", label: "Pink" },
  ];

  return (
    <section className="pl-section">
      <div className="pl-row-between pl-small">
        <span>Sound during focus</span>
        <div className="pl-extend">
          {sounds.map((s) => (
            <button
              key={s.value}
              className={`pl-chip${
                settings.focus.soundscape === s.value ? " on" : ""
              }`}
              onClick={() =>
                dispatch(setFocusPrefs({ soundscape: s.value }))
              }
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <Toggle
        label="Start focus automatically after a break"
        checked={settings.autoStartWorkTime}
        onChange={() =>
          dispatch(setAutoStartWorkTime(!settings.autoStartWorkTime))
        }
      />
      <Toggle
        label="Strict mode"
        checked={settings.enableStrictMode}
        onChange={() =>
          dispatch(setEnableStrictMode(!settings.enableStrictMode))
        }
      />
    </section>
  );
}

function Footer() {
  return (
    <footer className="pl-footer">
      <button className="pl-link" onClick={() => openMain("/config")}>
        Timer rules…
      </button>
      <button className="pl-link" onClick={() => openMain("/settings")}>
        All settings…
      </button>
      <button
        className="pl-link"
        onClick={() => invoke("quit_app").catch(console.error)}
      >
        Quit
      </button>
    </footer>
  );
}

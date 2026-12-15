import { useCallback, useEffect, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import {
  engine,
  hasEngine,
  type EngineSnapshot,
} from "timer/engineClient";
import { TimerStatus } from "store/timer/types";

/** A phase that was just saved (see `timer://recorded` in timer/mod.rs). */
export type Recorded = {
  id: number;
  phase: TimerStatus;
  outcome: "completed" | "skipped" | "reset";
  intention: string;
  actualSecs: number;
};

export const RATED_EVENT = "focus://rated";

export const ratings = [
  { value: 1, emoji: "😣", label: "Rough" },
  { value: 2, emoji: "😐", label: "Okay" },
  { value: 3, emoji: "🙂", label: "Good" },
  { value: 4, emoji: "🔥", label: "Great" },
] as const;

/** Worth asking about: a focus phase that ran at least five minutes. */
export const shouldAskRating = (r: Recorded) =>
  r.phase === TimerStatus.STAY_FOCUS && r.actualSecs >= 300;

/**
 * The current focus phase's intention, and the last focus phase waiting for a
 * rating. Both windows use it; rating in one clears the prompt in the other.
 */
export function useFocusSession(askRating: boolean) {
  const [snapshot, setSnapshot] = useState<EngineSnapshot | null>(null);
  const [toRate, setToRate] = useState<Recorded | null>(null);

  useEffect(() => {
    if (!hasEngine()) return;
    engine.getState().then(setSnapshot).catch(console.error);
    const subs = [
      engine.onState(setSnapshot),
      listen<Recorded>("timer://recorded", (e) => {
        if (shouldAskRating(e.payload)) setToRate(e.payload);
      }),
      listen<number>(RATED_EVENT, (e) =>
        setToRate((r) => (r && r.id === e.payload ? null : r))
      ),
    ];
    return () => {
      subs.forEach((p) => p.then((u) => u()));
    };
  }, []);

  const setIntention = useCallback((text: string) => {
    if (hasEngine()) engine.setIntention(text).catch(console.error);
  }, []);

  const rate = useCallback(async (id: number, rating: number) => {
    setToRate(null);
    await invoke("session_rate", { id, rating }).catch(console.error);
    await emit(RATED_EVENT, id);
  }, []);

  const dismiss = useCallback(() => {
    setToRate((r) => {
      if (r) emit(RATED_EVENT, r.id);
      return null;
    });
  }, []);

  return {
    intention: snapshot?.intention ?? "",
    isFocus: snapshot?.phase === TimerStatus.STAY_FOCUS,
    setIntention,
    toRate: askRating ? toRate : null,
    rate,
    dismiss,
  };
}

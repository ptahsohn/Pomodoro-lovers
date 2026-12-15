import type { StoredSession } from "./api";
import { startOfDay } from "./report";

const focusOnly = (sessions: StoredSession[]) =>
  sessions.filter((s) => s.phase === "STAY_FOCUS");

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

const round5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);

export type LengthSuggestion = { minutes: number; reason: string };

/**
 * Suggests a focus length from how sessions actually went in the last 30
 * days, or null when the current one fits (or there's too little to go on).
 */
export function suggestFocusLength(
  sessions: StoredSession[],
  currentMinutes: number,
  now: number
): LengthSuggestion | null {
  const since = startOfDay(now, 30);
  const focus = focusOnly(sessions).filter(
    (s) => s.startedAtMs >= since && s.actualSecs >= 60
  );
  if (focus.length < 5) return null;

  const baseMinutes = (s: StoredSession) =>
    Math.round((s.plannedSecs - (s.extendedSecs ?? 0)) / 60);

  // 1. Often extended: the planned length is too short.
  const completed = focus.filter((s) => s.outcome === "completed");
  const extended = completed.filter((s) => (s.extendedSecs ?? 0) > 0);
  if (
    completed.length >= 4 &&
    extended.length / completed.length >= 0.4
  ) {
    const extra = median(extended.map((s) => s.extendedSecs / 60));
    const minutes = round5(currentMinutes + extra);
    if (minutes !== currentMinutes) {
      return {
        minutes,
        reason: `You added time to ${extended.length} of ${
          completed.length
        } finished sessions, about ${Math.round(extra)} min each.`,
      };
    }
  }

  // 2. Often stopped early: the planned length is too long.
  const atCurrent = focus.filter(
    (s) => baseMinutes(s) === currentMinutes
  );
  const stopped = atCurrent.filter((s) => s.outcome !== "completed");
  if (
    atCurrent.length >= 5 &&
    stopped.length / atCurrent.length >= 0.4
  ) {
    const typical = median(stopped.map((s) => s.actualSecs / 60));
    const minutes = round5(typical);
    if (typical >= 5 && minutes < currentMinutes) {
      return {
        minutes,
        reason: `${stopped.length} of ${
          atCurrent.length
        } ${currentMinutes}-minute sessions ended early, usually around ${Math.round(
          typical
        )} min.`,
      };
    }
  }

  // 3. Another length you've tried goes clearly better.
  const byLength = new Map<number, StoredSession[]>();
  focus.forEach((s) => {
    const m = baseMinutes(s);
    byLength.set(m, [...(byLength.get(m) ?? []), s]);
  });
  const rate = (xs: StoredSession[]) =>
    xs.filter((s) => s.outcome === "completed").length / xs.length;
  const current = byLength.get(currentMinutes);
  let best: { minutes: number; rate: number; n: number } | null = null;
  byLength.forEach((xs, minutes) => {
    if (minutes === currentMinutes || xs.length < 3) return;
    const r = rate(xs);
    if (!best || r > best.rate)
      best = { minutes, rate: r, n: xs.length };
  });
  if (current && current.length >= 3 && best) {
    const b = best as { minutes: number; rate: number; n: number };
    const cur = rate(current);
    if (b.rate >= cur + 0.15) {
      return {
        minutes: b.minutes,
        reason: `You finish ${Math.round(b.rate * 100)}% of ${
          b.minutes
        }-minute sessions and ${Math.round(
          cur * 100
        )}% of ${currentMinutes}-minute ones.`,
      };
    }
  }
  return null;
}

export type Insights = {
  /** e.g. { from: 9, to: 11 }: the two-hour window with most finished pomodoros. */
  bestHours: { from: number; to: number; pomodoros: number } | null;
  averageRating: number | null;
  ratedCount: number;
  distractedMinutes: number;
  /** Most frequent intentions this week. */
  topIntentions: string[];
};

export function buildInsights(
  sessions: StoredSession[],
  now: number
): Insights {
  const focus = focusOnly(sessions);
  const month = focus.filter(
    (s) => s.startedAtMs >= startOfDay(now, 30)
  );
  const week = focus.filter((s) => s.startedAtMs >= startOfDay(now, 6));

  const perHour = new Array(24).fill(0);
  month
    .filter((s) => s.outcome === "completed")
    .forEach((s) => (perHour[new Date(s.startedAtMs).getHours()] += 1));
  let bestHours: Insights["bestHours"] = null;
  for (let h = 0; h < 23; h++) {
    const n = perHour[h] + perHour[h + 1];
    if (n >= 3 && (!bestHours || n > bestHours.pomodoros)) {
      bestHours = { from: h, to: h + 2, pomodoros: n };
    }
  }

  const rated = week.filter((s) => s.rating);
  const counts = new Map<string, number>();
  week.forEach((s) => {
    const t = (s.intention ?? "").trim();
    if (t) counts.set(t, (counts.get(t) ?? 0) + 1);
  });

  return {
    bestHours,
    averageRating: rated.length
      ? rated.reduce((n, s) => n + (s.rating ?? 0), 0) / rated.length
      : null,
    ratedCount: rated.length,
    distractedMinutes: Math.round(
      week.reduce((n, s) => n + (s.distractedSecs ?? 0), 0) / 60
    ),
    topIntentions: Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([t]) => t),
  };
}

export const hourLabel = (h: number) =>
  new Date(2020, 0, 1, h).toLocaleTimeString(undefined, {
    hour: "numeric",
  });

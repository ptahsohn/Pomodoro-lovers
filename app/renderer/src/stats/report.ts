import type { CompletedTask, StoredSession } from "./api";

/** Local calendar day, "YYYY-MM-DD". */
export function dayKey(ms: number): string {
  const d = new Date(ms);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Midnight (local) of the day `daysAgo` days before `now`. */
export function startOfDay(now: number, daysAgo = 0): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.getTime();
}

export type DayTotals = {
  key: string;
  startMs: number;
  focusMinutes: number;
  pomodoros: number;
  tasksDone: number;
};

export type Report = {
  today: DayTotals;
  /** The last 7 days, oldest first, today last. */
  week: DayTotals[];
  weekTotals: {
    focusMinutes: number;
    pomodoros: number;
    tasksDone: number;
    extendedMinutes: number;
    /** Share of started focus sessions that ran to the end; null if none. */
    completionRate: number | null;
    /** Average focus minutes on days with any focus. */
    averageFocusMinutes: number;
  };
  /** Days in a row, up to today, with at least one finished pomodoro. */
  streakDays: number;
  bestDay: DayTotals | null;
};

const isFocus = (s: StoredSession) => s.phase === "STAY_FOCUS";

function emptyDay(startMs: number): DayTotals {
  return {
    key: dayKey(startMs),
    startMs,
    focusMinutes: 0,
    pomodoros: 0,
    tasksDone: 0,
  };
}

export function buildReport(
  sessions: StoredSession[],
  tasks: CompletedTask[],
  now: number
): Report {
  const byDay = new Map<string, DayTotals>();
  const day = (ms: number) => {
    const key = dayKey(ms);
    let totals = byDay.get(key);
    if (!totals) {
      totals = emptyDay(startOfDay(ms));
      byDay.set(key, totals);
    }
    return totals;
  };

  const focusSecsByDay = new Map<string, number>();
  for (const s of sessions) {
    if (!isFocus(s)) continue;
    const totals = day(s.startedAtMs);
    focusSecsByDay.set(
      totals.key,
      (focusSecsByDay.get(totals.key) ?? 0) + s.actualSecs
    );
    if (s.outcome === "completed") totals.pomodoros += 1;
  }
  focusSecsByDay.forEach((secs, key) => {
    byDay.get(key)!.focusMinutes = Math.round(secs / 60);
  });
  for (const t of tasks) day(t.completedAtMs).tasksDone += 1;

  const week: DayTotals[] = [];
  for (let ago = 6; ago >= 0; ago--) {
    const start = startOfDay(now, ago);
    week.push(byDay.get(dayKey(start)) ?? emptyDay(start));
  }
  const today = week[week.length - 1];

  const weekStart = week[0].startMs;
  const weekFocus = sessions.filter(
    (s) => isFocus(s) && s.startedAtMs >= weekStart
  );
  const finished = weekFocus.filter((s) => s.outcome === "completed");
  const activeDays = week.filter((d) => d.focusMinutes > 0);
  const sum = (f: (d: DayTotals) => number) =>
    week.reduce((n, d) => n + f(d), 0);

  let streakDays = 0;
  // Today only breaks the streak once it is over.
  let ago = today.pomodoros > 0 ? 0 : 1;
  for (; ; ago++) {
    const totals = byDay.get(dayKey(startOfDay(now, ago)));
    if (!totals || totals.pomodoros === 0) break;
    streakDays += 1;
  }

  const bestDay = activeDays.length
    ? activeDays.reduce((a, b) =>
        b.focusMinutes > a.focusMinutes ? b : a
      )
    : null;

  return {
    today,
    week,
    weekTotals: {
      focusMinutes: sum((d) => d.focusMinutes),
      pomodoros: sum((d) => d.pomodoros),
      tasksDone: sum((d) => d.tasksDone),
      extendedMinutes: Math.round(
        weekFocus.reduce((n, s) => n + (s.extendedSecs ?? 0), 0) / 60
      ),
      completionRate: weekFocus.length
        ? finished.length / weekFocus.length
        : null,
      averageFocusMinutes: activeDays.length
        ? Math.round(
            activeDays.reduce((n, d) => n + d.focusMinutes, 0) /
              activeDays.length
          )
        : 0,
    },
    streakDays,
    bestDay,
  };
}

/** "1 h 05 min", "25 min", "0 min". */
export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return `${h} h ${String(m).padStart(2, "0")} min`;
}

/** One sentence about how today is going, for a sense of accomplishment. */
export function headline(report: Report): string {
  const { today, weekTotals, streakDays } = report;
  if (today.pomodoros === 0 && today.focusMinutes === 0) {
    return streakDays > 0
      ? `You're on a ${streakDays}-day streak. One pomodoro today keeps it going.`
      : "No focus time yet today. Start a pomodoro when you're ready.";
  }
  const parts = [`${formatMinutes(today.focusMinutes)} of focus today`];
  const avg = weekTotals.averageFocusMinutes;
  if (avg > 0 && today.focusMinutes > avg) {
    parts.push(`more than your ${formatMinutes(avg)} daily average`);
  }
  let sentence = parts.join(", ") + ".";
  if (streakDays > 1) sentence += ` ${streakDays} days in a row.`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

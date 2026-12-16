import {
  buildReport,
  formatMinutes,
  headline,
  startOfDay,
} from "../report";
import type { CompletedTask, StoredSession } from "../api";

const NOW = new Date(2026, 11, 15, 17, 0).getTime(); // Tue 15 Dec, 17:00 local
const at = (daysAgo: number, hour: number) =>
  startOfDay(NOW, daysAgo) + hour * 3_600_000;

let id = 0;
function focus(
  start: number,
  minutes: number,
  outcome: StoredSession["outcome"] = "completed",
  extendedMin = 0
): StoredSession {
  return {
    id: ++id,
    phase: "STAY_FOCUS",
    round: 1,
    startedAtMs: start,
    endedAtMs: start + minutes * 60_000,
    plannedSecs: 1500,
    actualSecs: minutes * 60,
    extendedSecs: extendedMin * 60,
    outcome,
  };
}

function task(when: number): CompletedTask {
  return {
    id: ++id,
    cardId: `c${id}`,
    listTitle: "WORK",
    text: "Something",
    description: "",
    completedAtMs: when,
  };
}

describe("buildReport", () => {
  const sessions: StoredSession[] = [
    focus(at(0, 9), 25),
    focus(at(0, 10), 30, "completed", 5),
    focus(at(0, 11), 10, "skipped"),
    { ...focus(at(0, 12), 5), phase: "SHORT_BREAK" },
    focus(at(1, 9), 25),
    focus(at(2, 9), 25),
    focus(at(4, 9), 50),
    focus(at(10, 9), 25), // outside the week
  ];
  const tasks = [task(at(0, 9)), task(at(0, 10)), task(at(3, 9))];
  const report = buildReport(sessions, tasks, NOW);

  it("totals today", () => {
    expect(report.today.focusMinutes).toBe(65);
    expect(report.today.pomodoros).toBe(2);
    expect(report.today.tasksDone).toBe(2);
  });

  it("lays out the last 7 days, today last", () => {
    expect(report.week).toHaveLength(7);
    expect(report.week[6].key).toBe(report.today.key);
    expect(report.week.map((d) => d.focusMinutes)).toEqual([
      0, 0, 50, 0, 25, 25, 65,
    ]);
  });

  it("summarises the week", () => {
    const w = report.weekTotals;
    expect(w.focusMinutes).toBe(165);
    expect(w.pomodoros).toBe(5);
    expect(w.tasksDone).toBe(3);
    expect(w.extendedMinutes).toBe(5);
    expect(w.completionRate).toBeCloseTo(5 / 6);
    expect(w.averageFocusMinutes).toBe(41); // 165 / 4 days
    expect(report.bestDay?.key).toBe(report.today.key);
  });

  it("counts the streak back from today", () => {
    expect(report.streakDays).toBe(3);
  });

  it("keeps yesterday's streak alive before the first pomodoro today", () => {
    const r = buildReport(
      [focus(at(1, 9), 25), focus(at(2, 9), 25)],
      [],
      NOW
    );
    expect(r.streakDays).toBe(2);
    expect(headline(r)).toMatch(/2-day streak/);
  });

  it("handles no history", () => {
    const r = buildReport([], [], NOW);
    expect(r.streakDays).toBe(0);
    expect(r.weekTotals.completionRate).toBeNull();
    expect(r.bestDay).toBeNull();
    expect(headline(r)).toMatch(/No focus time yet/);
  });

  it("writes a headline", () => {
    expect(headline(report)).toBe(
      "1 h 05 min of focus today, more than your 41 min daily average. 3 days in a row."
    );
  });
});

describe("formatMinutes", () => {
  it("formats", () => {
    expect(formatMinutes(0)).toBe("0 min");
    expect(formatMinutes(25)).toBe("25 min");
    expect(formatMinutes(125)).toBe("2 h 05 min");
  });
});

import { buildInsights, suggestFocusLength } from "../insights";
import { startOfDay } from "../report";
import type { StoredSession } from "../api";

const NOW = new Date(2026, 11, 15, 17, 0).getTime();
let id = 0;
function s(
  daysAgo: number,
  hour: number,
  o: Partial<StoredSession> = {}
): StoredSession {
  const start = startOfDay(NOW, daysAgo) + hour * 3_600_000;
  return {
    id: ++id,
    phase: "STAY_FOCUS",
    round: 1,
    startedAtMs: start,
    endedAtMs: start + 1_500_000,
    plannedSecs: 1500,
    actualSecs: 1500,
    extendedSecs: 0,
    outcome: "completed",
    ...o,
  };
}

describe("suggestFocusLength", () => {
  it("says nothing with little history", () => {
    expect(suggestFocusLength([s(0, 9)], 25, NOW)).toBeNull();
  });

  it("suggests longer sessions when you keep extending", () => {
    const ext = {
      plannedSecs: 1800,
      extendedSecs: 300,
      actualSecs: 1800,
    };
    const sessions = [
      s(1, 9, ext),
      s(2, 9, ext),
      s(3, 9, ext),
      s(4, 9),
      s(5, 9),
    ];
    expect(suggestFocusLength(sessions, 25, NOW)).toEqual({
      minutes: 30,
      reason:
        "You added time to 3 of 5 finished sessions, about 5 min each.",
    });
  });

  it("suggests shorter sessions when you keep stopping early", () => {
    const early = { outcome: "skipped" as const, actualSecs: 16 * 60 };
    const sessions = [
      s(1, 9, early),
      s(2, 9, early),
      s(3, 9, early),
      s(4, 9),
      s(5, 9),
    ];
    const got = suggestFocusLength(sessions, 25, NOW);
    expect(got?.minutes).toBe(15);
  });

  it("is quiet when things go well", () => {
    const sessions = [1, 2, 3, 4, 5, 6].map((d) => s(d, 9));
    expect(suggestFocusLength(sessions, 25, NOW)).toBeNull();
  });
});

describe("buildInsights", () => {
  it("finds the best hours, rating, distraction and intentions", () => {
    const sessions = [
      s(1, 9, {
        rating: 4,
        intention: "Write intro",
        distractedSecs: 120,
      }),
      s(2, 10, { rating: 2, intention: "Write intro" }),
      s(3, 9),
      s(4, 15),
    ];
    const got = buildInsights(sessions, NOW);
    expect(got.bestHours).toEqual({ from: 9, to: 11, pomodoros: 3 });
    expect(got.averageRating).toBe(3);
    expect(got.ratedCount).toBe(2);
    expect(got.distractedMinutes).toBe(2);
    expect(got.topIntentions).toEqual(["Write intro"]);
  });
});

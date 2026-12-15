import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import styled from "styled-components/macro";
import { StyledSettings } from "styles";
import { SVG } from "components";
import { useAppSelector } from "hooks/storeHooks";
import { engine, hasEngine } from "timer/engineClient";
import {
  statsApi,
  type CompletedTask,
  type StoredSession,
} from "stats/api";
import {
  buildReport,
  dayKey,
  formatMinutes,
  headline,
  startOfDay,
  type Report,
} from "stats/report";

const HISTORY_DAYS = 90;
const PAGE = 40;

export default function Stats() {
  const [sessions, setSessions] = useState<StoredSession[]>([]);
  const [tasks, setTasks] = useState<CompletedTask[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const board = useAppSelector((s) => s.tasks.present);

  const load = useCallback(async () => {
    if (!hasEngine()) return;
    const since = startOfDay(Date.now(), HISTORY_DAYS);
    try {
      const [s, t] = await Promise.all([
        statsApi.sessionsSince(since),
        statsApi.tasksDoneSince(0),
      ]);
      setSessions(s);
      setTasks(t);
      setNow(Date.now());
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  // Reload when a phase ends and when tasks change on the board.
  useEffect(() => {
    load();
    if (!hasEngine()) return;
    const unlisten = engine.onEvent(() => load());
    return () => {
      unlisten.then((u) => u());
    };
  }, [load]);

  useEffect(() => {
    const t = setTimeout(load, 400);
    return () => clearTimeout(t);
  }, [board, load]);

  const report = useMemo(
    () => buildReport(sessions, tasks, now),
    [sessions, tasks, now]
  );

  const remove = async (id: number) => {
    setTasks((list) => list.filter((t) => t.id !== id));
    await statsApi.deleteDoneTask(id).catch(console.error);
  };

  return (
    <StyledSettings>
      <StyledPage>
        {error && (
          <StyledError>Couldn't read your history: {error}</StyledError>
        )}
        <StyledHeadline>{headline(report)}</StyledHeadline>
        <Today report={report} />
        <Week report={report} />
        <DoneTasks tasks={tasks} now={now} onDelete={remove} />
      </StyledPage>
    </StyledSettings>
  );
}

function Today({ report }: { report: Report }) {
  const { today } = report;
  return (
    <StyledSection>
      <StyledHeading>Today</StyledHeading>
      <StyledTiles>
        <Tile
          value={formatMinutes(today.focusMinutes)}
          label="focused"
        />
        <Tile value={String(today.pomodoros)} label="pomodoros" />
        <Tile value={String(today.tasksDone)} label="tasks done" />
      </StyledTiles>
    </StyledSection>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <StyledTile>
      <strong>{value}</strong>
      <span>{label}</span>
    </StyledTile>
  );
}

const weekday = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { weekday: "short" });

function Week({ report }: { report: Report }) {
  const { week, weekTotals, streakDays, bestDay } = report;
  const max = Math.max(30, ...week.map((d) => d.focusMinutes));

  return (
    <StyledSection>
      <StyledHeading>Last 7 days</StyledHeading>
      <StyledChart role="img" aria-label="Focus minutes per day">
        {week.map((d, i) => (
          <StyledBarColumn
            key={d.key}
            title={`${weekday(d.startMs)}: ${formatMinutes(
              d.focusMinutes
            )}, ${d.pomodoros} pomodoros, ${d.tasksDone} tasks`}
          >
            <span className="value">
              {d.focusMinutes > 0 ? d.focusMinutes : ""}
            </span>
            <div
              className={`bar${i === week.length - 1 ? " today" : ""}`}
              style={{ height: `${(d.focusMinutes / max) * 100}%` }}
            />
            <span className="day">{weekday(d.startMs)}</span>
          </StyledBarColumn>
        ))}
      </StyledChart>
      <StyledCaption>Minutes of focus per day</StyledCaption>

      <StyledFacts>
        <Fact
          label="Focus time"
          value={formatMinutes(weekTotals.focusMinutes)}
        />
        <Fact
          label="Pomodoros finished"
          value={String(weekTotals.pomodoros)}
        />
        <Fact label="Tasks done" value={String(weekTotals.tasksDone)} />
        <Fact
          label="Focus sessions run to the end"
          value={
            weekTotals.completionRate === null
              ? "–"
              : `${Math.round(weekTotals.completionRate * 100)}%`
          }
        />
        <Fact
          label="Daily average (days you focused)"
          value={formatMinutes(weekTotals.averageFocusMinutes)}
        />
        <Fact
          label="Best day"
          value={
            bestDay
              ? `${weekday(bestDay.startMs)}, ${formatMinutes(
                  bestDay.focusMinutes
                )}`
              : "–"
          }
        />
        <Fact
          label="Streak"
          value={streakDays === 1 ? "1 day" : `${streakDays} days`}
        />
        <Fact
          label="Time added with the extender"
          value={formatMinutes(weekTotals.extendedMinutes)}
        />
      </StyledFacts>
    </StyledSection>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="fact">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function dayLabel(key: string, now: number) {
  if (key === dayKey(now)) return "Today";
  if (key === dayKey(startOfDay(now, 1))) return "Yesterday";
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: y === new Date(now).getFullYear() ? undefined : "numeric",
  });
}

function DoneTasks({
  tasks,
  now,
  onDelete,
}: {
  tasks: CompletedTask[];
  now: number;
  onDelete: (id: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tasks;
    return tasks.filter((t) =>
      `${t.text} ${t.description} ${t.listTitle}`
        .toLowerCase()
        .includes(q)
    );
  }, [tasks, query]);

  const groups = useMemo(() => {
    const out: { key: string; items: CompletedTask[] }[] = [];
    for (const t of matches.slice(0, shown)) {
      const key = dayKey(t.completedAtMs);
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(t);
      else out.push({ key, items: [t] });
    }
    return out;
  }, [matches, shown]);

  return (
    <StyledSection>
      <StyledHeading>Completed tasks ({tasks.length})</StyledHeading>
      <StyledSearch
        type="search"
        placeholder="Search completed tasks"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setShown(PAGE);
        }}
      />
      {tasks.length === 0 && (
        <StyledMuted>
          Tasks you tick off are saved here, so you can look back at
          what you got done.
        </StyledMuted>
      )}
      {tasks.length > 0 && matches.length === 0 && (
        <StyledMuted>No completed task matches “{query}”.</StyledMuted>
      )}
      {groups.map((g) => (
        <div key={g.key}>
          <StyledDay>{dayLabel(g.key, now)}</StyledDay>
          {g.items.map((t) => (
            <StyledDone key={t.id}>
              <div className="text">
                <span>{t.text}</span>
                <small>
                  {t.listTitle} ·{" "}
                  {new Date(t.completedAtMs).toLocaleTimeString(
                    undefined,
                    {
                      hour: "2-digit",
                      minute: "2-digit",
                    }
                  )}
                </small>
              </div>
              <button
                type="button"
                title="Remove from history"
                onClick={() => onDelete(t.id)}
              >
                <SVG name="trash" />
              </button>
            </StyledDone>
          ))}
        </div>
      ))}
      {matches.length > shown && (
        <StyledMore
          type="button"
          onClick={() => setShown((n) => n + PAGE)}
        >
          Show more
        </StyledMore>
      )}
    </StyledSection>
  );
}

const StyledPage = styled.div`
  padding: 1.6rem 0 2.4rem;
  display: grid;
  gap: 2rem;
  color: var(--color-body-text);
`;

const StyledHeadline = styled.p`
  font-size: 1.5rem;
  font-weight: 500;
  line-height: 1.4;
  color: var(--color-heading-text);
`;

const StyledError = styled.p`
  font-size: 1.2rem;
  color: var(--color-pink);
`;

const StyledSection = styled.section`
  display: grid;
  gap: 1rem;
`;

const StyledHeading = styled.h3`
  font-size: 1.2rem;
  font-weight: 500;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-heading-text);
`;

const StyledTiles = styled.div`
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.8rem;
`;

const StyledTile = styled.div`
  padding: 1rem 0.6rem;
  border-radius: 0.6rem;
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border-secondary);
  display: grid;
  gap: 0.2rem;
  text-align: center;

  strong {
    font-size: 1.6rem;
    font-weight: 600;
    color: var(--color-primary);
    font-variant-numeric: tabular-nums;
  }
  span {
    font-size: 1.1rem;
  }
`;

const StyledChart = styled.div`
  height: 12rem;
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 0.6rem;
  align-items: end;
`;

const StyledBarColumn = styled.div`
  height: 100%;
  display: grid;
  grid-template-rows: 1.6rem 1fr 1.6rem;
  justify-items: center;
  align-items: end;

  .value {
    font-size: 1rem;
    font-variant-numeric: tabular-nums;
  }
  .bar {
    width: 100%;
    max-width: 2.6rem;
    min-height: 2px;
    border-radius: 0.3rem 0.3rem 0 0;
    background: rgba(var(--color-primary-rgb), 0.45);
  }
  .bar.today {
    background: var(--color-primary);
  }
  .day {
    font-size: 1rem;
    align-self: center;
  }
`;

const StyledCaption = styled.p`
  font-size: 1.1rem;
  margin-top: -0.4rem;
`;

const StyledFacts = styled.div`
  display: grid;

  .fact {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.6rem 0;
    font-size: 1.2rem;
    border-bottom: 1px solid var(--color-border-secondary);
  }
  .fact strong {
    font-weight: 500;
    color: var(--color-heading-text);
    text-align: right;
  }
`;

const StyledSearch = styled.input`
  width: 100%;
  padding: 0.6rem 0.8rem;
  font-size: 1.2rem;
  border-radius: 0.4rem;
  border: 1px solid var(--color-border-input-secondary);
  background: var(--color-bg-input);
  color: var(--color-heading-text);

  &:focus {
    outline: 1px solid var(--color-primary);
  }
`;

const StyledMuted = styled.p`
  font-size: 1.2rem;
`;

const StyledDay = styled.h4`
  margin: 0.8rem 0 0.2rem;
  font-size: 1.1rem;
  font-weight: 500;
  color: var(--color-heading-text);
`;

const StyledDone = styled.div`
  display: flex;
  align-items: center;
  gap: 0.8rem;
  padding: 0.6rem 0;
  border-bottom: 1px solid var(--color-border-secondary);

  .text {
    flex: 1;
    display: grid;
    gap: 0.1rem;
    min-width: 0;
  }
  .text span {
    font-size: 1.3rem;
    color: var(--color-heading-text);
    overflow-wrap: anywhere;
  }
  .text small {
    font-size: 1rem;
  }
  button {
    border: 0;
    background: none;
    padding: 0.4rem;
    color: var(--color-disabled-text);
    cursor: pointer;
    opacity: 0;
  }
  &:hover button,
  button:focus-visible {
    opacity: 1;
  }
  button:hover {
    color: var(--color-pink);
  }
  svg {
    width: 1.2rem;
    height: 1.2rem;
  }
`;

const StyledMore = styled.button`
  justify-self: start;
  border: 0;
  background: none;
  padding: 0;
  font-size: 1.2rem;
  color: var(--color-primary);
  cursor: pointer;
`;

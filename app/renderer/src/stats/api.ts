import { invoke } from "@tauri-apps/api/core";

export type StoredSession = {
  id: number;
  phase: "STAY_FOCUS" | "SHORT_BREAK" | "LONG_BREAK" | "SPECIAL_BREAK";
  round: number;
  startedAtMs: number;
  endedAtMs: number;
  plannedSecs: number;
  actualSecs: number;
  extendedSecs: number;
  outcome: "completed" | "skipped" | "reset";
  intention?: string;
  distractedSecs?: number;
  /** 1 (rough) to 4 (great), if rated. */
  rating?: number | null;
};

export type CompletedTask = {
  id: number;
  cardId: string;
  listTitle: string;
  text: string;
  description: string;
  completedAtMs: number;
};

export const statsApi = {
  sessionsSince: (sinceMs: number) =>
    invoke<StoredSession[]>("sessions_since", { sinceMs }),
  tasksDoneSince: (sinceMs: number) =>
    invoke<CompletedTask[]>("tasks_done_since", { sinceMs }),
  deleteDoneTask: (id: number) =>
    invoke<void>("tasks_delete_done", { id }),
};

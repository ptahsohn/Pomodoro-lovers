import type { Middleware } from "@reduxjs/toolkit";
import { invoke } from "@tauri-apps/api/core";
import type { TaskList } from "./tasks/types";

/**
 * Keeps the database's history of completed tasks in step with the task
 * board. It compares which cards are done before and after each action, so
 * every way of finishing a task counts (checkbox, drag, the menu bar panel)
 * and Undo takes the entry back.
 */

export type DoneCard = {
  cardId: string;
  listTitle: string;
  text: string;
  description: string;
};

export type DoneChanges = { done: DoneCard[]; undone: string[] };

function doneCards(lists: TaskList[]): Map<string, DoneCard> {
  const map = new Map<string, DoneCard>();
  for (const list of lists) {
    for (const card of list.cards) {
      if (card.done) {
        map.set(card._id, {
          cardId: card._id,
          listTitle: list.title,
          text: card.text,
          description: card.description ?? "",
        });
      }
    }
  }
  return map;
}

/** Cards newly done, and cards that were done but are back on the board undone. */
export function diffDone(
  before: TaskList[],
  after: TaskList[]
): DoneChanges {
  if (before === after) return { done: [], undone: [] };
  const was = doneCards(before);
  const now = doneCards(after);
  const stillOnBoard = new Set(
    after.flatMap((l) => l.cards.map((c) => c._id))
  );
  const done = Array.from(now.values()).filter(
    (c) => !was.has(c.cardId)
  );
  // A done card that was deleted stays in the history.
  const undone = Array.from(was.keys()).filter(
    (id) => !now.has(id) && stillOnBoard.has(id)
  );
  return { done, undone };
}

type Recorder = {
  done: (card: DoneCard) => Promise<unknown>;
  undone: (cardId: string) => Promise<unknown>;
};

const tauriRecorder: Recorder = {
  done: (task) => invoke("tasks_record_done", { task }),
  undone: (cardId) => invoke("tasks_record_undone", { cardId }),
};

export const createTaskHistoryMiddleware =
  (
    isEnabled: () => boolean,
    recorder: Recorder = tauriRecorder,
    skip: (action: unknown) => boolean = () => false
  ): Middleware =>
  (api) =>
  (next) =>
  (action) => {
    const before: TaskList[] = api.getState().tasks.present;
    const result = next(action);
    if (!isEnabled() || skip(action)) return result;
    const after: TaskList[] = api.getState().tasks.present;
    const { done, undone } = diffDone(before, after);
    done.forEach((c) => recorder.done(c).catch(console.error));
    undone.forEach((id) => recorder.undone(id).catch(console.error));
    return result;
  };

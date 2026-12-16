import { invoke } from "@tauri-apps/api/core";
import type { GlobalShortcuts } from "store/settings/types";

export type ShortcutProblem = { action: string; message: string };

type Listener = (problems: ShortcutProblem[]) => void;

let problems: ShortcutProblem[] = [];
const listeners = new Set<Listener>();

export const getShortcutProblems = () => problems;

export function onShortcutProblems(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Registers the shortcuts system-wide and keeps any that failed, with why. */
export async function applyGlobalShortcuts(bindings: GlobalShortcuts) {
  try {
    problems = await invoke<ShortcutProblem[]>("set_global_shortcuts", {
      bindings,
    });
  } catch (e) {
    problems = [{ action: "*", message: String(e) }];
  }
  listeners.forEach((l) => l(problems));
}

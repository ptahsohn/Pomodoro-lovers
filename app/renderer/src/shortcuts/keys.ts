import type { GlobalShortcutAction } from "store/settings/types";

/**
 * Shortcuts are stored as the app's Rust side reads them:
 * modifiers then one key, joined by "+", such as "Alt+Shift+S".
 */

export const shortcutActions: {
  action: GlobalShortcutAction;
  label: string;
}[] = [
  { action: "openPanel", label: "Open the menu bar panel" },
  { action: "toggleTimer", label: "Start or pause the timer" },
  { action: "extendTimer", label: "Add 5 minutes to the timer" },
  { action: "skipPhase", label: "Skip to the next phase" },
  { action: "showApp", label: "Show the app window" },
  { action: "hideApp", label: "Hide the app window" },
];

const MODIFIER_ORDER = ["Ctrl", "Alt", "Shift", "Cmd"] as const;

const SYMBOLS: Record<string, string> = {
  Ctrl: "⌃",
  Alt: "⌥",
  Shift: "⇧",
  Cmd: "⌘",
  Space: "Space",
};

type KeyLike = Pick<
  KeyboardEvent,
  "code" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey"
>;

/** The key part of a shortcut for a physical key, or null if not allowed. */
export function keyFromCode(code: string): string | null {
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1];
  m = /^Digit([0-9])$/.exec(code);
  if (m) return m[1];
  m = /^F([1-9]|1[0-9]|20)$/.exec(code);
  if (m) return code;
  if (code === "Space") return "Space";
  return null;
}

export type Recorded =
  | { kind: "set"; keys: string }
  | { kind: "clear" }
  | { kind: "cancel" }
  | { kind: "incomplete"; hint: string };

/** Turns a key press in the shortcut field into what to do with it. */
export function recordShortcut(e: KeyLike): Recorded {
  if (e.code === "Escape") return { kind: "cancel" };
  if (e.code === "Backspace" || e.code === "Delete")
    return { kind: "clear" };

  const mods: string[] = [];
  if (e.ctrlKey) mods.push("Ctrl");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  if (e.metaKey) mods.push("Cmd");

  const key = keyFromCode(e.code);
  if (!key) {
    return {
      kind: "incomplete",
      hint: "Hold ⌃, ⌥, ⇧ or ⌘ and press a letter, number, F-key or Space",
    };
  }
  const isFunctionKey = /^F\d+$/.test(key);
  const onlyShift = mods.length === 1 && mods[0] === "Shift";
  if (!isFunctionKey && (mods.length === 0 || onlyShift)) {
    return {
      kind: "incomplete",
      hint: "Add ⌃, ⌥ or ⌘ so the shortcut doesn't get in the way of typing",
    };
  }
  return { kind: "set", keys: [...mods, key].join("+") };
}

/** "Alt+Shift+S" -> "⌥⇧S"; "" -> "Off". */
export function formatShortcut(keys: string): string {
  if (!keys) return "Off";
  const parts = keys.split("+");
  const key = parts[parts.length - 1];
  const mods = MODIFIER_ORDER.filter((m) =>
    parts.slice(0, -1).includes(m)
  );
  return mods.map((m) => SYMBOLS[m]).join("") + (SYMBOLS[key] ?? key);
}

/** Actions that share the same keys with an earlier action. */
export function findDuplicates(
  bindings: Record<GlobalShortcutAction, string>
): Set<GlobalShortcutAction> {
  const seen = new Map<string, GlobalShortcutAction>();
  const dupes = new Set<GlobalShortcutAction>();
  for (const { action } of shortcutActions) {
    const keys = bindings[action];
    if (!keys) continue;
    if (seen.has(keys)) dupes.add(action);
    else seen.set(keys, action);
  }
  return dupes;
}

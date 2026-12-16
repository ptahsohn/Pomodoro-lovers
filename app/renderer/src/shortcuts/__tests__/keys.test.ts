import {
  findDuplicates,
  formatShortcut,
  recordShortcut,
} from "../keys";
import { defaultGlobalShortcuts } from "store/settings/defaultSettings";

const press = (
  code: string,
  mods: Partial<Record<string, boolean>> = {}
) =>
  recordShortcut({
    code,
    altKey: !!mods.alt,
    ctrlKey: !!mods.ctrl,
    metaKey: !!mods.cmd,
    shiftKey: !!mods.shift,
  });

describe("recordShortcut", () => {
  it("records modifiers in a fixed order and the physical key", () => {
    expect(press("KeyP", { shift: true, alt: true })).toEqual({
      kind: "set",
      keys: "Alt+Shift+P",
    });
    expect(press("Digit1", { cmd: true, ctrl: true })).toEqual({
      kind: "set",
      keys: "Ctrl+Cmd+1",
    });
    expect(press("Space", { alt: true })).toEqual({
      kind: "set",
      keys: "Alt+Space",
    });
  });

  it("allows function keys on their own", () => {
    expect(press("F6")).toEqual({ kind: "set", keys: "F6" });
  });

  it("refuses keys that would get in the way of typing", () => {
    expect(press("KeyA").kind).toBe("incomplete");
    expect(press("KeyA", { shift: true }).kind).toBe("incomplete");
    expect(press("BracketLeft", { alt: true }).kind).toBe("incomplete");
  });

  it("clears with Delete and cancels with Escape", () => {
    expect(press("Backspace")).toEqual({ kind: "clear" });
    expect(press("Escape")).toEqual({ kind: "cancel" });
  });
});

describe("formatShortcut", () => {
  it("shows Mac symbols", () => {
    expect(formatShortcut("Alt+Shift+S")).toBe("⌥⇧S");
    expect(formatShortcut("Cmd+Ctrl+1")).toBe("⌃⌘1");
    expect(formatShortcut("Alt+Shift+Space")).toBe("⌥⇧Space");
    expect(formatShortcut("")).toBe("Off");
  });
});

describe("findDuplicates", () => {
  it("flags the later of two actions with the same keys", () => {
    expect(findDuplicates(defaultGlobalShortcuts).size).toBe(0);
    const dupes = findDuplicates({
      ...defaultGlobalShortcuts,
      hideApp: defaultGlobalShortcuts.openPanel,
    });
    expect([...dupes]).toEqual(["hideApp"]);
  });
});

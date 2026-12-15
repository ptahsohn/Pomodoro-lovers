import { PayloadAction } from "@reduxjs/toolkit";

export type SettingTypes = {
  ignoreUpdate: string;
  alwaysOnTop: boolean;
  compactMode: boolean;
  enableFullscreenBreak: boolean;
  enableDarkTheme: boolean;
  followSystemTheme: boolean;
  enableStrictMode: boolean;
  enableProgressAnimation: boolean;
  enableVoiceAssistance: boolean;
  useNativeTitlebar: boolean;
  notificationSoundOn: boolean;
  closeToTray: boolean;
  minimizeToTray: boolean;
  autoStartWorkTime: boolean;
  notificationType: NotificationTypes;
  openAtLogin: boolean;
  language: LanguageOption;
  /** System-wide shortcuts, as "Alt+Shift+S"; "" means off. */
  globalShortcuts: GlobalShortcuts;
};

export type GlobalShortcutAction =
  | "showApp"
  | "hideApp"
  | "openPanel"
  | "toggleTimer"
  | "skipPhase"
  | "extendTimer";

export type GlobalShortcuts = Record<GlobalShortcutAction, string>;

export type LanguageCode = "en" | "es" | "zh" | "ja";

export type LanguageOption = "auto" | LanguageCode;

export const enum NotificationTypes {
  NONE = "none",
  NORMAL = "normal",
  EXTRA = "extra",
}

export type SettingsPayload<T extends keyof SettingTypes> =
  PayloadAction<SettingTypes[T]>;

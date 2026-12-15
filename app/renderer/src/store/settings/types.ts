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
  focus: FocusPrefs;
};

export type Soundscape = "off" | "rain" | "brown" | "pink";

/** Focus helpers. The first group is sent to the app's Rust side as is. */
export type FocusPrefs = {
  hideApps: boolean;
  /** Bundle identifiers of apps that distract. */
  distractingApps: string[];
  /** Names shown for `distractingApps`, by bundle identifier. */
  distractingAppNames: Record<string, string>;
  runShortcuts: boolean;
  driftNudge: boolean;
  awayPause: boolean;
  awayMinutes: number;
  calendarAware: boolean;
  menuBarRing: boolean;
  askIntention: boolean;
  askRating: boolean;
  soundscape: Soundscape;
  soundVolume: number;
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

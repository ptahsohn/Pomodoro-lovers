import {
  FocusPrefs,
  GlobalShortcuts,
  NotificationTypes,
  SettingTypes,
} from "./types";
import { detectOS, isPreferredDark } from "utils";

export const defaultFocusPrefs: Readonly<FocusPrefs> = Object.freeze({
  hideApps: false,
  distractingApps: [],
  distractingAppNames: {},
  runShortcuts: false,
  driftNudge: true,
  awayPause: true,
  awayMinutes: 5,
  calendarAware: false,
  menuBarRing: true,
  askIntention: true,
  askRating: true,
  soundscape: "off",
  soundVolume: 0.35,
});

export const defaultGlobalShortcuts: Readonly<GlobalShortcuts> =
  Object.freeze({
    showApp: "Alt+Shift+S",
    hideApp: "Alt+Shift+H",
    openPanel: "Alt+Shift+P",
    toggleTimer: "Alt+Shift+Space",
    skipPhase: "",
    extendTimer: "Alt+Shift+E",
  });

export const defaultSettings: Readonly<SettingTypes> = Object.freeze({
  alwaysOnTop: false,
  compactMode: false,
  ignoreUpdate: "",
  enableFullscreenBreak: false,
  enableStrictMode: false,
  enableDarkTheme: isPreferredDark(),
  followSystemTheme: true,
  enableProgressAnimation: true,
  enableVoiceAssistance: false,
  notificationSoundOn: true,
  notificationType: NotificationTypes.NONE,
  closeToTray: true,
  minimizeToTray: false,
  autoStartWorkTime: false,
  useNativeTitlebar: detectOS() === "Windows" ? false : true,
  openAtLogin: false,
  language: "auto",
  globalShortcuts: defaultGlobalShortcuts,
  focus: defaultFocusPrefs,
});

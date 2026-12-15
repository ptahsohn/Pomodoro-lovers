import { invoke } from "@tauri-apps/api/core";

/** The on-device AI coach (app/tauri/src/coach.rs). Nothing leaves the Mac. */
export const coach = {
  /** Resolves if the coach can be used; rejects with why not. */
  status: () => invoke<void>("coach_status"),
  steps: (task: string) => invoke<string[]>("coach_steps", { task }),
  reflect: (summary: string) =>
    invoke<string>("coach_reflect", { summary }),
};

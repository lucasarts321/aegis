import { invoke, isTauri } from "@tauri-apps/api/core";
import { DecisionLog } from "./decisions.ts";
import type { Cue } from "./companion";

/** The one training log of this window. It does nothing outside the app. */
export const training = new DecisionLog({
  note: (note) =>
    isTauri()
      ? invoke<number>("reading_note", { note })
      : Promise.reject(Error("Not in the app")),
  update: (update) => invoke("reading_update", { update }),
});

/** The advice without its artwork. */
export function adviceNote({ title, detail, view: shown }: Cue) {
  const view = shown && "picks" in shown ? shown : undefined;
  return {
    title,
    detail,
    ...(view?.source ? { source: view.source } : {}),
    ...(view?.picks?.length
      ? {
          picks: view.picks.map(({ name, effect, cost }) => ({
            name,
            effect,
            cost,
          })),
        }
      : {}),
    ...(view?.plan ? { plan: view.plan } : {}),
  };
}

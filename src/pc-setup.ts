import { useCallback, useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";

/** What Aegis does by itself on a new PC. See src-tauri/src/setup.rs. */
export type PcSetup = {
  working: boolean;
  done: number;
  total: number;
  dota: string | null;
  missing: string[];
  error: string | null;
};

/** Follows the setup until it ends, then says that new pictures are there. */
export function usePcSetup(arrived: (change: (n: number) => number) => void) {
  const [setup, update] = useState<PcSetup>();
  const [attempt, again] = useState(0);
  useEffect(() => {
    if (!isTauri()) return;
    let done = false,
      waited = false,
      timer = 0;
    async function follow() {
      const now = await invoke<PcSetup | undefined>("setup_status").catch(
        () => undefined,
      );
      if (done || !now) return;
      update(now);
      if (now.working) {
        waited = true;
        timer = window.setTimeout(follow, 400);
      } else if (waited) arrived((n) => n + 1);
    }
    void follow();
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [attempt]);
  const choose = useCallback(async (folder?: string) => {
    await invoke("setup_folder", { path: folder ?? null });
    again((n) => n + 1);
  }, []);
  return [setup, choose] as const;
}
/** What the player should know or do, if anything. */
export function pcProblem(setup?: PcSetup): [string, string] | undefined {
  if (!setup || setup.working) return;
  if (!setup.dota)
    return [
      "I can’t find Dota 2",
      "Paste the folder where Steam keeps it, such as D:\\SteamLibrary.",
    ];
  if (setup.error) return ["Dota isn’t connected yet", setup.error];
  if (setup.missing.length) {
    const some = setup.missing.slice(0, 4).join(", "),
      more = setup.missing.length - 4;
    return [
      setup.missing.length === 1
        ? "One picture is missing"
        : setup.missing.length + " pictures are missing",
      some +
        (more > 0 ? " and " + more + " more" : "") +
        ". The advice still works without them.",
    ];
  }
}

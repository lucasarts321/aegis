import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { validateBuild, openDotaId, type Build } from "./community";
import type { Entry } from "./reference";

type Snapshot = {
  builds: Build[];
  updated: number | null;
  status: string;
  error: string;
  enabled: boolean;
  busy: boolean;
  automatic: boolean;
};
export type Wins = Snapshot & {
  refresh: () => Promise<void>;
  stop: () => Promise<void>;
  setEnabled: (on: boolean) => Promise<void>;
  setAutomatic: (on: boolean) => Promise<void>;
};
const blank: Snapshot = {
  builds: [],
  updated: null,
  status: "",
  error: "",
  enabled: true,
  busy: false,
  automatic: true,
};

export function useWins(entries: Entry[]): Wins {
  const [data, set] = useState<Snapshot>(blank);
  const seq = useRef(0);
  const run = useCallback(
    async (cmd: string, args?: Record<string, unknown>) => {
      if (!isTauri()) {
        if (cmd !== "wins_status")
          set((v) => ({
            ...v,
            error: "Open the Windows app for automatic match discovery.",
          }));
        return;
      }
      const version = ++seq.current;
      try {
        const reply = await invoke<Snapshot>(cmd, args);
        if (!reply || version !== seq.current) return;
        const builds: Build[] = [];
        let invalid = 0;
        for (const row of reply.builds) {
          try {
            if (!openDotaId(row.url)) throw Error("Invalid match reference");
            const build = validateBuild(row, entries);
            build.enabled =
              build.enabled &&
              build.difficulty === 5 &&
              !!(build.opener || build.souvenirs.length === 1);
            builds.push(build);
          } catch {
            invalid++;
          }
        }
        set({
          ...reply,
          builds,
          error:
            reply.error ||
            (invalid
              ? invalid +
                " outdated builds skipped. Refresh to check for new wins."
              : ""),
        });
      } catch (e) {
        if (version === seq.current)
          set((v) => ({ ...v, busy: false, error: String(e) }));
      }
    },
    [entries],
  );
  useEffect(() => {
    if (entries.length) void run("wins_status");
    return () => {
      ++seq.current;
    };
  }, [entries, run]);
  useEffect(() => {
    if (!entries.length || !isTauri() || (!data.busy && !data.automatic))
      return;
    const timer = window.setTimeout(
      () => void run("wins_status"),
      data.busy ? 1500 : 15 * 60 * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [data, entries, run]);
  const configure = (enabled: boolean, automatic: boolean) =>
    run("wins_configure", { enabled, automatic });
  return {
    ...data,
    refresh: () => run("wins_refresh"),
    stop: () => run("wins_stop"),
    setEnabled: (on) => configure(on, data.automatic),
    setAutomatic: (on) => configure(data.enabled, on),
  };
}

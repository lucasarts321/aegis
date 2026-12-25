import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";

export type Update = {
  /** Such as 1.10, or empty outside the Windows app. */
  version: string;
  /** Only an installed Aegis updates itself. */
  installed: boolean;
  /** A newer version that is ready to install. */
  ready?: string;
  busy: boolean;
  error: string;
  install: () => void;
};
export const shortVersion = (v: string) => v.replace(/^(\d+\.\d+)\.0$/, "$1");
const seenKey = "version";

/** Aegis updates when it opens. This covers a version that arrives later. */
export function useUpdate(updated: (version: string) => void): Update {
  const [version, setVersion] = useState("");
  const [status, setStatus] = useState({ installed: false, ready: "" });
  const [busy, work] = useState(false);
  const [error, report] = useState("");
  useEffect(() => {
    if (!isTauri()) return;
    let done = false;
    async function check() {
      const found = await invoke<{
        installed: boolean;
        version: string | null;
      } | null>("update_status").catch(() => null);
      if (!done && found)
        setStatus({ installed: found.installed, ready: found.version ?? "" });
    }
    void check();
    const timer = window.setInterval(check, 5 * 60_000);
    getVersion()
      .then((now) => {
        if (done || !now) return;
        const before = localStorage.getItem(seenKey);
        localStorage.setItem(seenKey, now);
        setVersion(shortVersion(now));
        if (before && before !== now) updated(shortVersion(now));
      })
      .catch(() => {});
    return () => {
      done = true;
      clearInterval(timer);
    };
  }, []);
  async function install() {
    work(true);
    report("");
    // Aegis closes when this works, so only a failure comes back.
    await invoke("update_install").catch((e) => {
      report(String(e));
      work(false);
    });
  }
  return {
    version,
    installed: status.installed,
    ready: status.ready ? shortVersion(status.ready) : undefined,
    busy,
    error,
    install: () => void install(),
  };
}

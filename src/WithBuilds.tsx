import { useWins, type Wins } from "./wins";
import { useEffect, useState, useMemo, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  examples,
  normalizeLink,
  validateLibrary,
  type Build,
} from "./community";
import { useLibrary } from "./reference";

const key = "aegis.community.1";
async function read() {
  if (isTauri()) return invoke<Build[] | null>("community_load");
  return JSON.parse(localStorage.getItem(key) ?? "null");
}
async function openSource(raw: string) {
  const url = normalizeLink(raw);
  if (isTauri()) return invoke<void>("open_community_source", { url });
  window.open(url, "_blank", "noopener,noreferrer");
}
type Store = {
  wins: Wins;
  coachBuilds: Build[];
  builds: Build[];
  save: (next: Build[]) => Promise<void>;
  openSource: typeof openSource;
  error: string;
};
export default function WithBuilds({
  children,
}: {
  children: (store: Store) => ReactNode;
}) {
  const { entries, error: catalogError } = useLibrary();
  const wins = useWins(entries);
  const [builds, set] = useState<Build[]>([]);
  const [error, fail] = useState("Loading saved builds…");
  useEffect(() => {
    if (!entries.length) return;
    let live = true;
    read()
      .then((data) => {
        const list = validateLibrary(data ?? examples, entries);
        if (live) {
          set(list);
          fail("");
        }
      })
      .catch((e) => {
        if (live) fail("Your saved builds could not be opened. " + String(e));
      });
    return () => {
      live = false;
    };
  }, [entries]);
  async function save(rows: Build[]) {
    if (error) throw Error(error);
    const next = validateLibrary(rows, entries);
    if (isTauri()) await invoke("community_save", { builds: next });
    else localStorage.setItem(key, JSON.stringify(next));
    set(next);
  }
  const coachBuilds = useMemo(
    () =>
      wins.enabled
        ? [...builds, ...wins.builds.filter((b) => b.enabled)]
        : builds,
    [builds, wins.enabled, wins.builds],
  );
  return children({
    builds,
    wins,
    coachBuilds,
    save,
    openSource,
    error: catalogError || error,
  });
}

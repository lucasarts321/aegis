import { useState } from "react";
import { Download } from "lucide-react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Art, useLibrary } from "./reference";
import type { Build } from "./community";

type Player = { hero: string; items: string[]; unknown: number[] };
type Match = { seconds: number; players: Player[] };

function missing(player: Player) {
  const n = player.unknown.length;
  if (!n) return "";
  return (
    n +
    " unmapped " +
    (n === 1 ? "item" : "items") +
    " (" +
    player.unknown.map((id) => "#" + id).join(", ") +
    ")"
  );
}

// Imported equipment describes a player's final inventory. No match request
// is sent until the user clicks Load match, even for an existing link.
export default function MatchImport({
  matchId,
  build,
  apply,
}: {
  matchId: string;
  build: Build;
  apply: (fields: Partial<Build>) => void;
}) {
  const { find } = useLibrary();
  const [match, setMatch] = useState<Match>();
  const [loading, setLoading] = useState(false);
  const [error, fail] = useState("");
  const [selected, choose] = useState<Player>();
  async function load() {
    setLoading(true);
    fail("");
    try {
      if (!isTauri()) throw Error("Open AEGIS on Windows to load a match.");
      const result = await invoke<Match>("opendota_match", { matchId });
      if (!result.players.length)
        throw Error("No recognized Midway players in this match.");
      setMatch(result);
    } catch (reason) {
      fail(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoading(false);
    }
  }
  function pick(player: Player, seconds: number) {
    const different = build.hero && build.hero !== player.hero;
    apply({
      hero: player.hero,
      items: [...new Set(player.items)],
      seconds,
      ...(different
        ? {
            souvenirs: [],
            statsOn: [],
            damage: null,
            boss: null,
            finalBoss: null,
          }
        : {}),
    });
    choose(player);
  }
  return (
    <section className="cb-match">
      {!match ? (
        <div className="cb-between">
          <p>
            Load public equipment and run time by sending match ID{" "}
            <strong>{matchId}</strong> to OpenDota.
          </p>
          <button
            className="cb-add"
            type="button"
            disabled={loading}
            onClick={load}
          >
            <Download size={15} />
            {loading ? "Loading…" : "Load match"}
          </button>
        </div>
      ) : (
        <>
          <b>Choose a player</b>
          <p>
            This replaces equipment and run time. Switching heroes clears
            souvenirs, socket bonuses and damage.
          </p>
          <div className="cb-players">
            {match.players.map((player, index) => (
              <button
                type="button"
                key={index}
                aria-label={"Apply " + player.hero}
                aria-pressed={selected === player && player.hero === build.hero}
                onClick={() => pick(player, match.seconds)}
              >
                <Art entry={find("hero", player.hero)} />
                <span>
                  {player.hero}
                  <small>
                    {player.items.join(", ") || "No recognized equipment"}
                  </small>
                  {player.unknown.length > 0 && (
                    <small className="cb-missing">{missing(player)}</small>
                  )}
                </span>
              </button>
            ))}
          </div>
          {selected && selected.hero === build.hero && (
            <p role="status">
              Check equipment and add difficulty and souvenirs manually. Each
              distinct item appears once. Add damage and socket bonuses if
              known.
            </p>
          )}
        </>
      )}
      {error && (
        <div role="alert" className="cb-err">
          {error}
        </div>
      )}
    </section>
  );
}

// One plain answer to "is Aegis ready?", shared by the header, Play and Setup.
export type Tone = "live" | "ready" | "warn" | "off";
export type Link = {
  desktop: boolean;
  auto: boolean;
  status: string;
  problem?: string;
  /** Dota is sending a session whose mode Aegis could not identify. */
  unconfirmed: boolean;
  live: boolean;
  ended: boolean;
  watch: boolean;
  sharing: boolean;
  delivery: string;
};
export function appStatus(s: Link): { tone: Tone; label: string } {
  if (!s.desktop) return { tone: "off", label: "Manual planning" };
  if (!s.auto) return { tone: "off", label: "Live sync paused" };
  if (s.problem) return { tone: "warn", label: "Dota feed needs attention" };
  if (s.live) {
    if (!s.watch) return { tone: "warn", label: "Live, shop reading paused" };
    if (s.sharing && s.delivery === "offline")
      return { tone: "warn", label: "Live, phone offline" };
    if (s.sharing && s.delivery === "synced")
      return { tone: "live", label: "Live, phone synced" };
    return { tone: "live", label: "Live" };
  }
  if (s.unconfirmed) return { tone: "warn", label: "Is this Midway?" };
  if (s.ended) return { tone: "ready", label: "Run complete" };
  if (s.status === "Recording paused")
    return { tone: "warn", label: "Dota feed paused" };
  if (s.status === "Signal stale")
    return { tone: "warn", label: "Waiting for live data" };
  if (s.status === "Game paused")
    return { tone: "ready", label: "Game paused" };
  if (s.status === "Outside Midway")
    return { tone: "ready", label: "Not in Midway" };
  if (!s.watch) return { tone: "warn", label: "Shop reading paused" };
  return { tone: "ready", label: "Ready" };
}

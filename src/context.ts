import type { Entry } from "./reference";

export type Role = "tank" | "wave" | "boss" | "damage";
export type RunContext = {
  stage?: "unknown" | "wave" | "boss" | "approach" | "final";
  role?: "auto" | Role;
  team?: string[];
  need?: "auto" | Role | "balanced";
  opener?: string;
  difficulty?: number;
  community?: boolean;
  fullSockets?: string[];
};

export const eid = (e: Entry) => [e.collection, e.kind, e.key].join("/");

// Starting estimates of the jobs teammates can cover. They never outweigh
// an explicit call about the job the team currently needs.
const groups: Record<Role, string[]> = {
  tank: [
    "Axe",
    "Dawnbreaker",
    "Kunkka",
    "Legion Commander",
    "Mars",
    "Spirit Breaker",
    "Timbersaw",
  ],
  wave: [
    "Bex & Bogg",
    "Crystal Maiden",
    "Dark Seer",
    "Gyrocopter",
    "Hoodwink",
    "Keeper of the Light",
    "Snapfire",
    "Techies",
    "Venomancer",
    "Void Spirit",
  ],
  boss: [
    "Arc Warden",
    "Kez",
    "Lina",
    "Muerta",
    "Sniper",
    "Troll Warlord",
    "Ursa",
    "Windranger",
  ],
  damage: ["Dazzle", "Invoker", "Largo", "Marci", "Mirana", "Oracle"],
};
export function roleFor(hero: string): Role {
  return (
    (Object.keys(groups) as Role[]).find((k) => groups[k].includes(hero)) ??
    "damage"
  );
}
export function teamNeed(c: RunContext): Role | "balanced" | "unknown" {
  if (c.need && c.need !== "auto") return c.need;
  const roles = [...new Set((c.team ?? []).filter(Boolean))].map(roleFor);
  if (roles.length < 3) return "unknown";
  return (
    (["tank", "wave", "boss"] as const).find((k) => !roles.includes(k)) ??
    "balanced"
  );
}

export function slots(owned: Entry[], positions?: Record<string, string>) {
  const gear = owned.filter((e) => e.kind === "item"),
    byId = new Map(gear.map((e) => [eid(e), e]));
  const active: Entry[] = [],
    backpack: Entry[] = [];
  const seen = new Set<string>();
  for (let slot = 0; slot < 9; slot++) {
    const id = positions?.[slot];
    if (!id) continue;
    const e = byId.get(id);
    if (!e) continue;
    (slot < 6 ? active : backpack).push(e);
    seen.add(id);
  }
  for (const e of gear)
    if (!seen.has(eid(e))) (active.length < 6 ? active : backpack).push(e);
  return { active, backpack };
}

// Virtual offers reuse local art but have their own IDs. Buying an augment
// never adds a second copy of the souvenir or consumes another active slot.
export function specials(entries: Entry[]): Entry[] {
  const local = entries.filter((e) => e.collection === "midway");
  const icon =
    local.find((e) => e.kind === "item" && e.name === "Augment") ??
    local.find((e) => e.kind === "souvenir") ??
    local.find((e) => e.category === "Augment tool");
  if (!icon) return [];
  const make = (
    from: Entry,
    key: string,
    name: string,
    description: string,
  ): Entry => ({
    collection: "midway",
    kind: "upgrade",
    name,
    key,
    description,
    category: "Augment",
    source: from.source,
    path: from.path,
  });
  // GSI may also report these as temporary inventory. Shop quotes are
  // one-time actions, with separate IDs and the original tool artwork.
  const tools: Record<string, string> = {
    dark_carnival_socket_tool_cleanse: "tool_cleanser",
    dark_carnival_socket_tool_duplicate: "tool_duplicator",
    dark_carnival_socket_tool_extract: "tool_extractor",
    dark_carnival_socket_tool_upgrade: "tool_upgrader",
  };
  return [
    ...local
      .filter((e) => e.kind === "item" && Object.hasOwn(tools, e.key))
      .map((e) => make(e, tools[e.key], e.name, e.description ?? "")),
    make(
      icon,
      "support_all",
      "Augment Amplifier",
      "Boosts other augments on the same item. Check the rolled value and a free socket.",
    ),
    ...local
      .filter((e) => e.kind === "souvenir")
      .map((e) =>
        make(
          e,
          "relic_" + e.key,
          e.name + " augment",
          "Strengthen " +
            e.name +
            ". Check the effect, socket and any drawback.",
        ),
      ),
    make(
      icon,
      "item_stats",
      "Item Base Stats",
      "Amplify the stats and passive bonuses of a compatible item.",
    ),
    make(
      icon,
      "item_active",
      "Item Active Ability",
      "Strengthen the active ability of a compatible item.",
    ),
    ...["rare", "legendary", "unknown"].map((tier) =>
      make(
        icon,
        "random_" + tier,
        (tier === "unknown"
          ? "Random"
          : tier[0].toUpperCase() + tier.slice(1)) + " souvenir augment",
        "A random roll for an owned souvenir. Confirm the target and effect after choosing.",
      ),
    ),
  ];
}

export function cleanContext(
  c: RunContext | undefined,
  hero: string,
  library: Map<string, Entry>,
  souvenirs: string[],
): RunContext {
  const valid = new Set(Object.values(groups).flat());
  const team = [
    ...new Set(
      (Array.isArray(c?.team) ? c.team : []).filter(
        (n) => valid.has(n) && n !== hero,
      ),
    ),
  ].slice(0, 3);
  const result: RunContext = {};
  if (
    c?.difficulty &&
    Number.isInteger(c.difficulty) &&
    c.difficulty > 0 &&
    c.difficulty <= 99
  )
    result.difficulty = c.difficulty;
  if (c?.community === false) result.community = false;
  if (Array.isArray(c?.fullSockets))
    result.fullSockets = [
      ...new Set(
        c.fullSockets.filter((id) => library.get(id)?.kind === "item"),
      ),
    ].slice(0, 9);
  if (
    c?.stage &&
    ["unknown", "wave", "boss", "approach", "final"].includes(c.stage)
  )
    result.stage = c.stage;
  if (c?.role && ["auto", ...Object.keys(groups)].includes(c.role))
    result.role = c.role;
  if (c?.need && ["auto", "balanced", ...Object.keys(groups)].includes(c.need))
    result.need = c.need;
  if (team.length) result.team = team;
  if (
    c?.opener &&
    souvenirs.includes(c.opener) &&
    library.get(c.opener)?.kind === "souvenir"
  )
    result.opener = c.opener;
  return result;
}

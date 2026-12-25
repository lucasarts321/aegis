// Counts describe player builds at the end of a run. Each roll counts once per player.
export type RollStat = {
  key: string;
  label: string;
  kind: "ability" | "souvenir" | "utility";
  wins: number;
  stacked: number;
  copies: number;
  losses: number;
  late: number;
  hosts: [string, number][];
  /** How much more common in round 15 wins than losses, in log odds, after
   * comparing builds with similar gear. Missing when there is little data. */
  lift?: number;
  /** The same for carrying two or more copies. */
  again?: number;
};
export type Cohort = {
  hero: string;
  opener: string;
  wins: number;
  losses: number;
  late: number;
  rolls: RollStat[];
};
export type ArchiveInfo = {
  id: string;
  date: string;
  files: number;
  matches: number;
  wins: number;
  losses: number;
  builds: number;
  sockets: number;
  pairs: number;
  heroes: number;
  /** Set only when learned scoring beat popularity on unseen matches. */
  learned?: { accuracy: number; before: number; matches: number };
};
export type Book = { meta: ArchiveInfo; cohorts: Cohort[] };
export type OfferIntel = {
  name: string;
  key: string;
  label: string;
  bonus: number;
  /** Learned points for the roll, before any limits from this shop. */
  lift?: number;
  reason: string;
  observed?: number;
};
export type Intel = Cohort & {
  offers: OfferIntel[];
  archive: string;
  /** Augments worth hunting for the opening souvenir, best first. */
  chase: RollStat[];
};
/** Points for a roll by how many winning builds carried it. */
export const popularity = (hits: number, stacked: number, wins: number) =>
  Math.min(8, Math.round((7 * hits + stacked) / (wins + 5)));
/** Points for a roll by how it separates wins from round 15 losses. */
export const liftPoints = (lift: number) =>
  Math.max(-4, Math.min(8, Math.round(lift * 20))) || 0;
/** Validate a sidecar before overriding the bundled archive. */
export function validBook(data: Book): boolean {
  const count = (v: number) => Number.isSafeInteger(v) && v >= 0;
  const m = data?.meta;
  if (
    !m ||
    !m.id ||
    typeof m.date !== "string" ||
    !count(m.matches) ||
    !count(m.wins) ||
    !count(m.losses) ||
    m.wins + m.losses !== m.matches ||
    m.builds !== 4 * m.matches ||
    !count(m.files) ||
    !count(m.sockets) ||
    m.heroes !== 31 ||
    !Array.isArray(data.cohorts) ||
    m.pairs !== data.cohorts.length
  )
    return false;
  const pairs = new Set<string>();
  const heroes = new Set<string>();
  let n = 0;
  for (const g of data.cohorts) {
    if (
      !g ||
      typeof g.hero !== "string" ||
      typeof g.opener !== "string" ||
      !g.hero ||
      !g.opener ||
      !Array.isArray(g.rolls) ||
      !count(g.wins) ||
      !count(g.losses) ||
      !count(g.late) ||
      g.late > g.losses
    )
      return false;
    const key = g.hero + "\t" + g.opener;
    if (pairs.has(key)) return false;
    pairs.add(key);
    heroes.add(g.hero);
    n += g.wins + g.losses;
    const keys = new Set<string>();
    for (const r of g.rolls) {
      if (
        !r ||
        typeof r.key !== "string" ||
        typeof r.label !== "string" ||
        !["ability", "souvenir", "utility"].includes(r.kind) ||
        keys.has(r.key) ||
        !count(r.wins) ||
        !count(r.stacked) ||
        r.stacked > r.wins ||
        r.wins > g.wins ||
        !count(r.copies) ||
        r.copies < r.wins + r.stacked ||
        !count(r.losses) ||
        r.losses > g.losses ||
        !count(r.late) ||
        r.late > r.losses ||
        r.late > g.late ||
        ![r.lift, r.again].every(
          (v) => v === undefined || (Number.isFinite(v) && Math.abs(v) < 5),
        ) ||
        !Array.isArray(r.hosts) ||
        !r.hosts.every(
          (h) =>
            Array.isArray(h) &&
            typeof h[0] === "string" &&
            count(h[1]) &&
            h[1] <= r.wins,
        )
      )
        return false;
      keys.add(r.key);
    }
  }
  return n <= m.builds && heroes.size === m.heroes;
}

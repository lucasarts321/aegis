// Shops no one tuned on: every hero and first souvenir in the public archive
// except the recorded three, with offers dealt at random from a fixed seed.
//   node scripts/plans/generated.mjs <old src> <new src> [shops] [seed]
// This finds broken or worse plans. It cannot show that a plan wins games.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadCatalog } from "./catalog.mjs";
import { loadBook } from "./shops.mjs";

const [oldSrc, newSrc, n = "3000", seed = "7"] = process.argv.slice(2);
const load = async (src) => {
  const from = (f) => import(pathToFileURL(resolve(src, f)).href);
  return { ...(await from("shop.ts")), ...(await from("shop-plan.ts")) };
};
const versions = [await load(oldSrc), await load(newSrc)];
const catalog = loadCatalog(),
  book = loadBook();
const idOf = (e) => [e.collection, e.kind, e.key].join("/");
let state = Number(seed) || 1;
const random = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (list) => list[Math.floor(random() * list.length)];
const deal = (list, k) => {
  const rest = [...list];
  return Array.from(
    { length: Math.min(k, rest.length) },
    () => rest.splice(Math.floor(random() * rest.length), 1)[0],
  );
};
const items = catalog.filter(
  (e) =>
    e.kind === "item" &&
    e.collection === "midway" &&
    !e.key.startsWith("dark_carnival") &&
    e.category !== "Consumable",
);
const eul = catalog.find(
  (e) => e.key === "cyclone" && e.collection === "midway",
);
const life = catalog.find((e) => e.key === "dark_carnival_life_pickup");
const recorded = new Set(["Hoodwink", "Dawnbreaker", "Spirit Breaker"]);
const groups = book.cohorts.filter(
  (c) =>
    !recorded.has(c.hero) &&
    c.wins >= 200 &&
    catalog.some((e) => e.kind === "souvenir" && e.name === c.opener),
);
const totals = versions.map(() => ({
  overspent: 0,
  no_open_socket: 0,
  augment_without_a_place: 0,
  augments: 0,
  value: 0,
  weak: 0,
  proven: 0,
  opener_rolls_taken: 0,
  euls_kept_in_reach: 0,
  lives: 0,
  spent: 0,
  slowest_ms: 0,
}));
let shops = 0,
  changed = 0,
  rolls = 0,
  euls = 0,
  failed = 0;
while (shops < Number(n)) {
  const group = pick(groups);
  const opener = catalog.find(
    (e) => e.kind === "souvenir" && e.name === group.opener,
  );
  const abilities = catalog.filter(
    (e) => e.kind === "ability" && e.hero === group.hero,
  );
  const active = deal(items, 1 + Math.floor(random() * 6));
  const inventory = active.map((e, i) => {
    const sockets = 1 + Math.floor(random() * 3),
      empty = Math.floor(random() * (sockets + 1));
    return {
      host: idOf(e),
      slot: i,
      name: e.name,
      colors: Array(sockets).fill("blue"),
      occupied: sockets - empty,
      empty,
      bindings: [],
      redRims: Array(sockets).fill(false),
    };
  });
  const cards = [];
  const labels = new Map();
  for (const roll of deal(
    group.rolls.filter((r) => r.kind === "ability" && r.label.includes(" · ")),
    1 + Math.floor(random() * 3),
  )) {
    const [name, what] = roll.label.split(" · ");
    const entry = abilities.find((e) => e.name === name);
    if (!entry || labels.has(idOf(entry))) continue;
    labels.set(idOf(entry), roll);
    cards.push({
      entry,
      effect: what
        .split(" / ")
        .map((t) => (/cooldown|mana/i.test(t) ? t + " -12%" : t + " +20"))
        .join(" / "),
      cost: pick([495, 990, 1584]),
    });
  }
  for (const entry of deal(
    items.filter((e) => !active.includes(e) && e !== eul),
    4,
  ))
    cards.push({ entry, cost: 150 + Math.floor(random() * 3500) });
  const hasEul = random() < 0.3 && !active.includes(eul);
  if (hasEul)
    cards.push({ entry: eul, cost: 1900 + Math.floor(random() * 1200) });
  cards.push({ entry: life, cost: 680, pinnable: false });
  const gold = 400 + Math.floor(random() * 5000),
    lives = Math.floor(random() * 4);
  const stage = pick(["wave", "wave", "boss", "approach", "final"]);
  const input = {
    builds: [],
    book,
    catalog,
    hero: group.hero,
    inventory,
    goldKnown: true,
    gold,
    lives,
    livesKnown: true,
    context: { stage, opener: idOf(opener) },
    stats: { level: 1 + Math.floor(random() * 26) },
    positions: Object.fromEntries(active.map((e, i) => [i, idOf(e)])),
    augments: [],
    owned: [...active, opener],
    round: "shop",
    offers: cards,
  };
  let plans;
  try {
    plans = versions.map((v, i) => {
      const began = performance.now();
      const result = v.plan(input);
      const plan = v.shopPlan({
        result,
        gold,
        lives,
        context: input.context,
        owned: input.owned,
        positions: input.positions,
        inventory,
        hud: { reroll: { cost: 190 } },
        opener: opener.name,
      });
      totals[i].slowest_ms = Math.max(
        totals[i].slowest_ms,
        performance.now() - began,
      );
      return { result, plan };
    });
  } catch (e) {
    if (!failed++) console.log("Skipped:", e.message);
    if (failed > Number(n)) throw e;
    continue;
  }
  shops++;
  if (
    JSON.stringify(plans[0].plan.steps.map((s) => [s.name, s.cost])) !==
    JSON.stringify(plans[1].plan.steps.map((s) => [s.name, s.cost]))
  )
    changed++;
  const text = (opener.description ?? "").toLowerCase();
  const wanted = cards.filter(
    (c) =>
      c.entry.kind === "ability" &&
      text.includes(c.entry.name.toLowerCase()) &&
      c.cost <= gold - (lives ? 0 : 680),
  );
  rolls += wanted.length;
  if (process.env.WHY)
    for (const c of wanted) {
      const [was, now] = plans.map(({ result }) =>
        result.picks.some((p) => idOf(p.entry) === idOf(c.entry)),
      );
      if (was === now) continue;
      const row = plans[1].result.ranked.find(
        (r) => idOf(r.entry) === idOf(c.entry),
      );
      console.log(
        [
          "WHY",
          was ? "lost" : "gained",
          stage,
          hasEul ? "eul" : "-",
          /bounce|radius|targets/i.test(c.effect) ? "wide" : "-",
          "open" + inventory.reduce((n, r) => n + r.empty, 0),
          "score" + Math.round(row?.score ?? -1),
          group.hero,
          c.entry.name + " [" + c.effect + "] " + c.cost + "/" + gold,
          "=> " +
            plans[1].plan.steps
              .map((x) => x.name + " " + (x.cost ?? ""))
              .join("; "),
        ].join("|"),
      );
    }
  const reach = hasEul && stage !== "final" && eulCost(cards) > gold;
  euls += reach ? 1 : 0;
  plans.forEach(({ result, plan }, i) => {
    const t = totals[i];
    if (plan.remaining < 0) t.overspent++;
    const used = new Map();
    for (const s of plan.steps) {
      if (s.kind === "life") t.lives += Number(/^\d/.exec(s.name)?.[0] ?? 1);
      const roll = s.entry && labels.get(idOf(s.entry));
      if (s.kind !== "buy" || !roll) continue;
      t.augments++;
      t.value += roll.lift ?? 0;
      if ((roll.lift ?? 0) >= 0.025) t.proven++;
      if (
        (roll.lift ?? 0) < 0.025 &&
        !text.includes(s.entry.name.toLowerCase())
      )
        t.weak++;
      const host = s.socket?.split(/, (?:socket|which|if) /)[0];
      if (!host) t.augment_without_a_place++;
      else {
        used.set(host, (used.get(host) ?? 0) + 1);
        const row = inventory.find((r) => r.name === host);
        if (row && used.get(host) > row.empty) t.no_open_socket++;
      }
    }
    t.spent += gold - plan.remaining;
    t.opener_rolls_taken += wanted.filter((c) =>
      result.picks.some((p) => idOf(p.entry) === idOf(c.entry)),
    ).length;
    if (reach && plan.remaining >= gold * 0.5) t.euls_kept_in_reach++;
  });
}
function eulCost(list) {
  return list.find((c) => c.entry === eul).cost;
}
for (const t of totals) {
  t.value = +(t.value / (t.augments || 1)).toFixed(4);
  t.spent = Math.round(t.spent / shops);
  t.slowest_ms = Math.round(t.slowest_ms);
}
console.log({
  shops,
  heroes: new Set(groups.map((g) => g.hero)).size,
  changed,
  affordable_opener_rolls: rolls,
  euls_out_of_reach: euls,
  failed,
});
console.table({ old: totals[0], new: totals[1] });

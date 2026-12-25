// Reads each hero's base stats and what every item adds from the local Dota
// install, the event's own item values first, into src/hero-stats.json.
// Usage: node scripts/stats/game.mjs "<steam>/dota 2 beta/game"
import fs from "node:fs";
import path from "node:path";
import { kv, text } from "./kv.mjs";

const game = process.argv[2];
if (!game) throw Error("Pass the path of the Dota 2 game folder.");
const root = path.join(game, "dota");
const event = path.join(game, "dota_addons/dark_carnival/scripts/npc");
const catalog = JSON.parse(
  fs.readFileSync(
    new URL("../../reference/midway/catalog.json", import.meta.url),
    "utf8",
  ),
);

/** Text files inside the game's main archive, read without unpacking it. */
function archive(want) {
  const dir = path.join(root, "pak01_dir.vpk");
  const b = fs.readFileSync(dir);
  let p = b.readUInt32LE(4) === 2 ? 28 : 12;
  const end = p + b.readUInt32LE(8);
  const str = () => {
    const e = b.indexOf(0, p);
    const s = b.toString("utf8", p, e);
    p = e + 1;
    return s;
  };
  const found = new Map();
  for (let ext; (ext = str());)
    for (let folder; (folder = str());)
      for (let file; (file = str());) {
        p += 4;
        const pre = b.readUInt16LE(p),
          part = b.readUInt16LE(p + 2),
          offset = b.readUInt32LE(p + 4),
          size = b.readUInt32LE(p + 8);
        p += 14;
        const at = p;
        p += pre;
        const name = `${folder}/${file}.${ext}`;
        if (!want.has(name)) continue;
        const own = part === 0x7fff;
        const fd = fs.openSync(
          own
            ? dir
            : path.join(root, `pak01_${String(part).padStart(3, "0")}.vpk`),
          "r",
        );
        const rest = Buffer.alloc(size);
        fs.readSync(fd, rest, 0, size, own ? end + offset : offset);
        fs.closeSync(fd);
        found.set(name, text(Buffer.concat([b.subarray(at, at + pre), rest])));
      }
  return found;
}

const heroes = catalog.filter((e) => e.kind === "hero");
const heroFile = (key) => `scripts/npc/heroes/npc_dota_hero_${key}.txt`;
const words = "resource/localization/abilities_english.txt";
const files = archive(
  new Set([
    words,
    "scripts/npc/items.txt",
    heroFile("base"),
    ...heroes.map((h) => heroFile(h.key)),
  ]),
);
const block = (file, key) => {
  const t = kv(files.get(file) ?? "");
  return (t.DOTAHeroes ?? t)[key];
};
const base = block(heroFile("base"), "npc_dota_hero_base");
const missing = [];
const round = (n) => Math.round(n * 100) / 100;

const outHeroes = {};
for (const { key, name } of heroes) {
  const h = block(heroFile(key), `npc_dota_hero_${key}`);
  if (!h) {
    missing.push(name);
    continue;
  }
  const n = (k) => round(Number(h[k] ?? base[k]));
  const main = (h.AttributePrimary ?? base.AttributePrimary)
    .split("_")
    .at(-1)
    .toLowerCase();
  outHeroes[name] = {
    str: [n("AttributeBaseStrength"), n("AttributeStrengthGain")],
    agi: [n("AttributeBaseAgility"), n("AttributeAgilityGain")],
    int: [n("AttributeBaseIntelligence"), n("AttributeIntelligenceGain")],
    main: { strength: "str", agility: "agi", intellect: "int" }[main] ?? "all",
    armor: n("ArmorPhysical"),
    magic: n("MagicalResistance"),
    damage: round((n("AttackDamageMin") + n("AttackDamageMax")) / 2),
    speed: n("BaseAttackSpeed"),
    swing: n("AttackRate"),
    ...(n("AttackRange") > 350 ? { ranged: true } : {}),
  };
}

const main = kv(files.get("scripts/npc/items.txt")).DOTAAbilities;
const own = kv(
  text(fs.readFileSync(path.join(event, "npc_items_custom.txt"))),
).DOTAAbilities;
// The game's tooltips say which values the holder gains, such as "+$armor".
const label = new Map();
for (const file of [
  files.get(words),
  text(fs.readFileSync(path.join(event, "../../resource/addon_english.txt"))),
])
  for (const m of file.matchAll(
    /"DOTA_Tooltip_ability_item_([a-z0-9_]+)"\s+"[+%]*\$([a-z_]+)"/gi,
  ))
    label.set(m[1].toLowerCase(), m[2].toLowerCase());
const gains = {
  str: ["str"],
  agi: ["agi"],
  int: ["int"],
  all: ["str", "agi", "int"],
  selected_attrib: ["main"],
  primary_attribute: ["main"],
  health: ["health"],
  armor: ["armor"],
  spell_resist: ["magic"],
  damage: ["damage"],
  attack: ["speed"],
};
// Auras the holder also stands in, which tooltips describe in a sentence.
const auras = {
  assault: { armor: "aura_positive_armor", speed: "aura_attack_speed" },
  vladmir: { armor: "armor_aura" },
  ristuls_devotion: { armor: "armor_aura" },
  // Its tooltip leaves the armor out.
  pelt_of_the_old_wolf: { armor: "bonus_armor" },
};
const items = {};
const seen = new Set();
const both = [
  ...JSON.parse(
    fs.readFileSync(
      new URL("../../reference/dota/catalog.json", import.meta.url),
      "utf8",
    ),
  ),
  ...catalog,
].filter((e) => e.kind === "item");
for (const { key, name } of both) {
  if (seen.has(key)) continue;
  seen.add(key);
  const d = own["item_" + key] ?? main["item_" + key];
  if (!d) {
    missing.push(name);
    continue;
  }
  const value = (field) => {
    const raw = d.AbilityValues?.[field];
    return Number(
      String(typeof raw === "object" ? raw.value : raw).split(" ")[0],
    );
  };
  const adds = {};
  const add = (stat, n) => {
    if (n > 0) adds[stat] = round((adds[stat] ?? 0) + n);
  };
  let picked = 0,
    rest = 0;
  for (const field of Object.keys(d.AbilityValues ?? {})) {
    const tag = label.get(`${key}_${field}`.toLowerCase());
    for (const stat of gains[tag] ?? []) add(stat, value(field));
    if (tag === "selected_attrib") picked = value(field);
    if (tag === "all") rest = value(field);
  }
  // Boots that switch attributes give the picked one its own amount instead of
  // the shared one, not on top of it.
  if (picked && rest) adds.main = round(picked - rest);
  for (const [stat, field] of Object.entries(auras[key] ?? {}))
    add(stat, value(field));
  if (Object.keys(adds).length) items[key] = adds;
}
fs.writeFileSync(
  new URL("../../src/hero-stats.json", import.meta.url),
  JSON.stringify({ heroes: outHeroes, items }) + "\n",
);
console.log(
  Object.keys(outHeroes).length + " heroes",
  Object.keys(items).length + " items that add stats",
  missing.length ? "not found: " + missing.join(", ") : "nothing missing",
);

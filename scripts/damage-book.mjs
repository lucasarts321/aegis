// Run it in the folder with the study's out.jsonl (one replay per line). No player names or Steam ids are used.
// Replay damage equals Dota's event results: all damage within 2% and last boss damage exactly, 120 players in 30 games.
// Damage of winning (and last-boss-losing) Puppet King players by hero, in the scoreboard's own terms -> damage-book.json
import { DatabaseSync as D } from "node:sqlite";
import fs from "node:fs";
const cat = JSON.parse(
    fs.readFileSync(
      new URL("../reference/midway/catalog.json", import.meta.url),
    ),
  ).filter((e) => e.kind === "hero"),
  name = new Map(cat.map((e) => [e.key, e.name]));
const H = {};
const at = (h) => (H[h] ??= { win: [], boss: [], loss: [] });
const seen = new Set();
const d = new D(process.env.LOCALAPPDATA + "/local.midway.aegis/wins.sqlite3", {
  readOnly: true,
});
for (const r of d.prepare("select match_id,hero,payload from builds").all()) {
  const b = JSON.parse(r.payload);
  if (b.difficulty !== 5 || b.damage == null) continue;
  at(r.hero).win.push(b.damage);
  seen.add(r.match_id + r.hero);
  if (b.boss != null) at(r.hero).boss.push(b.boss);
}
for (const l of fs.readFileSync("out.jsonl", "utf8").split("\n")) {
  if (!l) continue;
  const r = JSON.parse(l);
  if (!r.starts.some((x) => x[0] === 14)) continue;
  const s = {};
  for (const [h, , v] of r.dmg) s[h] = (s[h] || 0) + v;
  for (const h in s) {
    const n = name.get(h.slice(14));
    if (!n) {
      console.log("no name", h);
      continue;
    }
    if (r.winner === 2) {
      if (!seen.has(r.id + n)) at(n).win.push(s[h]);
    } else at(n).loss.push(s[h]);
  }
}
const out = {};
for (const h of Object.keys(H).sort()) {
  const o = (out[h] = {});
  for (const k of ["win", "boss", "loss"])
    o[k] = H[h][k].sort((a, b) => a - b).map((x) => Math.round(x / 100) / 10);
}
fs.writeFileSync("damage-book.json", JSON.stringify(out));
console.log(
  Object.keys(out).length,
  Object.entries(out)
    .map(([h, o]) => [h, o.win.length, o.boss.length, o.loss.length].join(":"))
    .join(" "),
  fs.statSync("damage-book.json").size,
);

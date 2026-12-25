// Export only aggregate evidence to the desktop. The SQLite history stays on
// the data drive. A consistent transaction also supports a concurrent import.
import fs from "node:fs";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
const [file, destination] = process.argv.slice(2);
const db = new DatabaseSync(file, { readOnly: true });
db.exec("PRAGMA cache_size=-65536; PRAGMA temp_store=MEMORY; BEGIN;");
const get = (q) => db.prepare(q).get();
const { matches, wins } = get(
  "SELECT COUNT(*) matches,SUM(win) wins FROM matches WHERE conflict=0",
);
const { files, date } = get(
  "SELECT COUNT(*) files,MAX(published) date FROM batches",
);
const { builds, paired } = get(
  "SELECT COUNT(*) builds,COUNT(opener) paired FROM players p JOIN matches m ON m.id=p.match_id WHERE m.conflict=0",
);
const { sockets } = get(
  "SELECT COUNT(*) sockets FROM sockets s JOIN matches m ON m.id=(s.gid/24) WHERE m.conflict=0",
);
const items = new Map(
  db
    .prepare("SELECT * FROM items")
    .all()
    .map((i) => [i.id, i.name]),
);
const defs = new Map(
  db
    .prepare(
      "SELECT id,key,label,kind FROM rolls WHERE kind IN ('utility','ability','souvenir') AND key NOT LIKE 'event_npc_%'",
    )
    .all()
    .map(({ id, ...x }) => [id, x]),
);
// PID = match_id * 4 + player slot, GID = PID * 6 + equipment slot.
// Natural-key lookups avoid a large group-by on every socket.
const groups = new Map();
const players = db.prepare(
  "SELECT p.pid,p.hero,p.opener,m.win,m.round FROM players p JOIN matches m ON m.id=p.match_id WHERE m.conflict=0 AND p.opener IS NOT NULL ORDER BY p.pid",
);
const lookup = db.prepare(
  "SELECT e.item,s.roll FROM equipment e JOIN sockets s ON s.gid=e.gid WHERE e.gid BETWEEN ? AND ?",
);
players.setReturnArrays(true);
lookup.setReturnArrays(true);
for (const [pid, hero, opener, win, round] of players.iterate()) {
  const key = hero + "\t" + opener;
  let g = groups.get(key);
  if (!g) {
    g = { hero, opener, wins: 0, losses: 0, late: 0, rolls: new Map() };
    groups.set(key, g);
  }
  const late = !win && round === 15 ? 1 : 0;
  g.wins += win;
  g.losses += 1 - win;
  g.late += late;
  const player = new Map();
  for (const [host, roll] of lookup.iterate(pid * 6, pid * 6 + 5)) {
    if (!defs.has(roll)) continue;
    let seen = player.get(roll);
    if (!seen) {
      seen = [];
      player.set(roll, seen);
    }
    seen.push(host);
  }
  for (const [roll, hosts] of player) {
    let a = g.rolls.get(roll);
    if (!a) {
      a = {
        ...defs.get(roll),
        wins: 0,
        stacked: 0,
        copies: 0,
        losses: 0,
        late: 0,
        hosts: new Map(),
      };
      g.rolls.set(roll, a);
    }
    if (win) {
      a.wins++;
      a.copies += hosts.length;
      if (hosts.length >= 2) a.stacked++;
      for (const name of new Set(hosts.map((h) => items.get(h)))) {
        if (!name || name.startsWith("item_")) continue;
        a.hosts.set(name, (a.hosts.get(name) || 0) + 1);
      }
    } else {
      a.losses++;
      a.late += late;
    }
  }
}
const byName = (a, b) => a.localeCompare(b, "en");
const cohorts = [...groups.values()].sort(
  (a, b) => byName(a.hero, b.hero) || byName(a.opener, b.opener),
);
for (const g of cohorts) {
  g.rolls = [...g.rolls.values()]
    .map((a) => ({
      ...a,
      hosts: [...a.hosts]
        .sort((a, b) => b[1] - a[1] || byName(a[0], b[0]))
        .slice(0, 3),
    }))
    .sort(
      (a, b) =>
        b.wins - a.wins || b.stacked - a.stacked || byName(a.label, b.label),
    );
}
db.exec("COMMIT");
db.close();
const meta = {
  date,
  files,
  matches,
  wins,
  losses: matches - wins,
  builds,
  sockets,
  pairs: cohorts.length,
  heroes: new Set(cohorts.map((x) => x.hero)).size,
  paired,
};
if (cohorts.reduce((n, g) => n + g.wins + g.losses, 0) !== paired)
  throw Error("Player cohort mismatch");
const id = createHash("sha256")
  .update(JSON.stringify({ meta, cohorts }))
  .digest("hex");
const book = JSON.stringify({ meta: { ...meta, id }, cohorts });
fs.writeFileSync(destination + ".tmp", book);
fs.renameSync(destination + ".tmp", destination);
console.log({
  meta,
  id,
  bytes: book.length,
  qualified: cohorts.filter((c) => c.wins >= 10).length,
});
const h = cohorts.find(
  (g) => g.hero === "Hoodwink" && g.opener === "Seed Repeater",
);
if (h)
  console.table(
    h.rolls.slice(0, 8).map((r) => ({
      label: r.label,
      wins: r.wins + "/" + h.wins,
      repeats: r.stacked,
      losses: r.losses + "/" + h.losses,
      late: r.late + "/" + h.late,
    })),
  );

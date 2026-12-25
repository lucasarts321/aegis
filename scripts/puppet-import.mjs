// Incremental Puppet King archive. Each batch is committed separately. Only
// final loadouts and explicitly confirmed opening rewards are associated.
import fs from "node:fs";
import { resolve, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { DatabaseSync } from "node:sqlite";
const dir = resolve(process.argv[2]),
  target = resolve(process.argv[3]);
fs.mkdirSync(target, { recursive: true });
const read = (f) => fs.readFileSync(f, "utf8");
const rows = JSON.parse(read(join(dir, "parts.json"))).sort(
  (a, b) =>
    b.updated_at.localeCompare(a.updated_at) || a.name.localeCompare(b.name),
);
if (rows.some((r) => !fs.existsSync(r.part)))
  throw Error("Finish fetching and compacting all release assets first");
const names = Object.fromEntries(
  [
    ...read("src-tauri/src/rewards/names.rs").matchAll(
      /"([a-zA-Z0-9_]+)"\s*=>\s*"([^"]+)"/g,
    ),
  ].map((m) => [m[1], m[2]]),
);
const labels = JSON.parse(read("scripts/puppet-labels.json"));
const db = new DatabaseSync(join(target, "PuppetKing.sqlite3"));
db.exec(
  "PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL;PRAGMA synchronous=NORMAL;PRAGMA cache_size=-131072;PRAGMA temp_store=MEMORY;",
);
db.exec(
  "CREATE TABLE IF NOT EXISTS batches(id INTEGER PRIMARY KEY,file TEXT, digest TEXT UNIQUE, published TEXT, bytes INTEGER,scanned INTEGER,puppet INTEGER,accepted INTEGER,duplicates INTEGER, conflicts INTEGER);" +
    "CREATE TABLE IF NOT EXISTS matches(id INTEGER PRIMARY KEY, batch INTEGER REFERENCES batches(id),win INTEGER NOT NULL CHECK(win IN(0,1)),round INTEGER CHECK(round BETWEEN 0 AND 15), seconds INTEGER, conflict INTEGER DEFAULT 0);" +
    "CREATE TABLE IF NOT EXISTS players(pid INTEGER PRIMARY KEY,match_id INTEGER REFERENCES matches(id),slot INTEGER,hero TEXT,opener TEXT,relics TEXT,UNIQUE(match_id,hero));" +
    "CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY,key TEXT UNIQUE,name TEXT);" +
    "CREATE TABLE IF NOT EXISTS equipment(gid INTEGER PRIMARY KEY,pid INTEGER REFERENCES players(pid),slot INTEGER CHECK(slot BETWEEN 0 AND 5),item INTEGER REFERENCES items(id));" +
    "CREATE TABLE IF NOT EXISTS rolls(id INTEGER PRIMARY KEY,key TEXT UNIQUE,label TEXT,kind TEXT,base_levels TEXT);" +
    "CREATE TABLE IF NOT EXISTS penalties(raw INTEGER PRIMARY KEY,label TEXT);" +
    "CREATE TABLE IF NOT EXISTS sockets(gid INTEGER REFERENCES equipment(gid),position INTEGER,roll INTEGER REFERENCES rolls(id),level INTEGER,eldritch INTEGER,PRIMARY KEY(gid,position)) WITHOUT ROWID;" +
    "CREATE VIEW IF NOT EXISTS final_sockets AS SELECT p.match_id,p.slot player_slot,m.win,m.round,p.hero,p.opener,e.slot item_slot,i.name host,s.position,r.key,r.label,r.kind,s.level,s.eldritch,x.label penalty FROM players p JOIN matches m ON p.match_id=m.id JOIN equipment e ON e.pid=p.pid JOIN items i ON i.id=e.item JOIN sockets s ON s.gid=e.gid JOIN rolls r ON r.id=s.roll LEFT JOIN penalties x ON x.raw=s.eldritch WHERE m.conflict=0;",
);
for (const [id, name] of Object.entries(labels.penalties))
  db.prepare("INSERT OR IGNORE INTO penalties VALUES(?,?)").run(
    Number(id),
    name,
  );
const lookup = (table) =>
  new Map(
    db
      .prepare("SELECT key,id FROM " + table)
      .all()
      .map((r) => [r.key, r.id]),
  );
const items = lookup("items"),
  rolls = lookup("rolls");
const setItem = db.prepare("INSERT INTO items(key,name) VALUES(?,?)");
const setRoll = db.prepare(
  "INSERT INTO rolls(key,label,kind,base_levels) VALUES(?,?,?,?)",
);
function item(k) {
  if (!items.has(k))
    items.set(k, setItem.run(k, names[k] || k).lastInsertRowid);
  return items.get(k);
}
function roll(k) {
  const kind =
    !labels.labels[k] || /legacy/i.test(labels.labels[k])
      ? "unmapped"
      : k.startsWith("eldritch_")
        ? "penalty"
        : k.startsWith("relic_")
          ? "souvenir"
          : /^(item_|support_|event_npc_)/.test(k)
            ? "utility"
            : "ability";
  if (!rolls.has(k))
    rolls.set(
      k,
      setRoll.run(
        k,
        labels.labels[k] || k,
        kind,
        JSON.stringify(labels.levels[k] || []),
      ).lastInsertRowid,
    );
  return rolls.get(k);
}
const addBatch = db.prepare(
  "INSERT INTO batches(file,digest,published,bytes,scanned,puppet,accepted) VALUES(?,?,?,?,?,?,?)",
);
const addMatch = db.prepare(
  "INSERT OR IGNORE INTO matches(id,batch,win,round,seconds) VALUES(?,?,?,?,?)",
);
const addPlayer = db.prepare("INSERT INTO players VALUES(?,?,?,?,?,?)"),
  addItem = db.prepare("INSERT INTO equipment VALUES(?,?,?,?)"),
  addSocket = db.prepare("INSERT INTO sockets VALUES(?,?,?,?,?)");
const check = db.prepare(
  "SELECT m.win,m.round,p.slot,p.hero,p.opener FROM matches m JOIN players p ON p.match_id=m.id WHERE m.id=? ORDER BY p.slot",
);
const completed = new Set(
  db
    .prepare("SELECT digest FROM batches")
    .all()
    .map((r) => r.digest),
);
let current = 0;
for (const row of rows) {
  if (completed.has(row.digest)) continue;
  const { matches, stats } = JSON.parse(gunzipSync(fs.readFileSync(row.part)));
  db.exec("BEGIN IMMEDIATE");
  try {
    const batch = addBatch.run(
      row.name,
      row.digest,
      row.updated_at,
      row.size,
      stats.scanned,
      stats.puppet,
      stats.accepted,
    ).lastInsertRowid;
    let dup = 0,
      conflicts = 0;
    for (const [id, win, round, seconds, players] of matches) {
      if (!addMatch.run(id, batch, win, round, seconds).changes) {
        dup++;
        const previous = check.all(id);
        if (
          previous.length !== 4 ||
          previous.some(
            (p) =>
              p.win !== win ||
              p.round !== round ||
              p.hero !== players[p.slot][0] ||
              (p.opener &&
                players[p.slot][1] &&
                p.opener !== players[p.slot][1]),
          )
        ) {
          db.prepare("UPDATE matches SET conflict=1 WHERE id=?").run(id);
          conflicts++;
        }
        continue;
      }
      for (const [slot, [hero, opener, gear, relics]] of players.entries()) {
        const pid = id * 4 + slot;
        addPlayer.run(pid, id, slot, hero, opener, JSON.stringify(relics));
        for (const [position, key, sockets] of gear) {
          const gid = pid * 6 + position;
          addItem.run(gid, pid, position, item(key));
          for (const [ix, k, lvl, pen] of sockets)
            addSocket.run(gid, ix, roll(k), lvl, pen);
        }
      }
    }
    db.prepare("UPDATE batches SET duplicates=?, conflicts=? WHERE id=?").run(
      dup,
      conflicts,
      batch,
    );
    db.exec("COMMIT");
    completed.add(row.digest);
    if (++current % 40 === 0)
      console.log(new Date().toISOString(), current, "new batches");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
db.exec(
  "CREATE INDEX IF NOT EXISTS by_opener ON players(hero,opener);PRAGMA wal_checkpoint(TRUNCATE);",
);
for (const q of [
  "SELECT COUNT(*) files,SUM(scanned) scanned,SUM(puppet) rawTierFive,SUM(accepted) accepted,SUM(duplicates) duplicates,SUM(conflicts) conflicts FROM batches",
  "SELECT win,COUNT(*) total, SUM(round=15) last_round FROM matches WHERE conflict=0 GROUP BY win",
  "SELECT COUNT(*) builds,COUNT(opener) paired FROM players",
  "SELECT COUNT(*) sockets,COUNT(eldritch) penalties FROM sockets",
  "SELECT kind,COUNT(*) FROM rolls GROUP BY kind",
])
  console.log(db.prepare(q).all());
db.close();

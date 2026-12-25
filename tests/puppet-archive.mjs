// Independently reconstruct aggregate counts from normalized SQL, including
// end-of-run players with no occupied sockets and repeated sockets.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { validBook } from "../src/intelligence.ts";
const [path, bookPath] = process.argv.slice(2);
const d = new DatabaseSync(path, { readOnly: true });
const book = JSON.parse(fs.readFileSync(bookPath));
assert(validBook(book));
const { id, ...meta } = book.meta;
assert.equal(
  createHash("sha256")
    .update(JSON.stringify({ meta, cohorts: book.cohorts }))
    .digest("hex"),
  id,
);
const all = (q) => d.prepare(q).all(),
  one = (q) => d.prepare(q).get();
assert.equal(one("pragma integrity_check").integrity_check, "ok");
assert.deepEqual(all("pragma foreign_key_check"), []);
assert.equal(
  one("select count(*) n from players where pid!=match_id*4+slot").n,
  0,
);
assert.equal(
  one("select count(*) n from equipment where gid!=pid*6+slot").n,
  0,
);
assert.equal(
  one("select count(*) n from matches where win=1 and round<>15").n,
  0,
);
assert.equal(one("select count(*) n from batches").n, meta.files);
assert.equal(
  one("select count(*) n from matches where conflict=0").n,
  meta.matches,
);
assert.equal(
  one("select count(*) n from matches where conflict=0 and win=1").n,
  meta.wins,
);
assert.equal(
  one(
    "select count(*) n from players p join matches m on p.match_id=m.id where m.conflict=0",
  ).n,
  meta.builds,
);
assert.equal(one("select count(*) n from final_sockets").n, meta.sockets);
const pairs = all(
  "select hero,opener,sum(win) wins,sum(1-win) losses,sum(win=0 and round=15) late from players p join matches m on m.id=p.match_id where m.conflict=0 and opener is not null group by hero,opener",
);
assert.equal(pairs.length, book.cohorts.length);
for (const g of pairs) {
  const c = book.cohorts.find(
    (x) => x.hero === g.hero && x.opener === g.opener,
  );
  assert(c && c.wins === g.wins && c.losses === g.losses && c.late === g.late);
}
const query = d.prepare(
  "SELECT r.key, m.win, m.round, p.pid, i.name FROM players p INDEXED BY by_opener JOIN matches m ON p.match_id=m.id JOIN equipment e ON e.gid BETWEEN 6*p.pid AND 6*p.pid+5 JOIN sockets s ON s.gid=e.gid JOIN rolls r ON r.id=s.roll JOIN items i ON i.id=e.item WHERE m.conflict=0 AND p.hero=? AND p.opener=? AND r.kind IN ('ability','utility','souvenir') AND r.key NOT LIKE 'event_npc_%'",
);
const tested = new Set();
for (const c of [...book.cohorts].sort((a, b) => b.wins - a.wins)) {
  if (tested.has(c.hero)) continue;
  tested.add(c.hero);
  const rolls = new Map();
  for (const r of query.iterate(c.hero, c.opener)) {
    const k = rolls.get(r.key) || {
      wins: new Set(),
      losses: new Set(),
      late: new Set(),
      stacked: new Set(),
      hosts: new Map(),
      copies: 0,
    };
    if (r.win) {
      k.copies++;
      if (k.wins.has(r.pid)) k.stacked.add(r.pid);
      k.wins.add(r.pid);
      if (!k.hosts.has(r.name)) k.hosts.set(r.name, new Set());
      k.hosts.get(r.name).add(r.pid);
    } else {
      k.losses.add(r.pid);
      if (r.round === 15) k.late.add(r.pid);
    }
    rolls.set(r.key, k);
  }
  assert.equal(rolls.size, c.rolls.length);
  for (const a of c.rolls) {
    const sql = rolls.get(a.key);
    for (const key of ["wins", "losses", "late", "stacked"])
      assert.equal(sql[key].size, a[key]);
    assert.equal(sql.copies, a.copies);
    for (const [name, n] of a.hosts) assert.equal(sql.hosts.get(name).size, n);
  }
}
assert.equal(tested.size, 31);
console.log(
  "Puppet King archive verification passed",
  meta,
  "All cohorts verified. Rebuilt roll, host, repeat and late-loss counts in the largest winning cohort of each hero.",
);
d.close();

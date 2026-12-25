// Compact verified replay batches to per-match facts. No accounts or raw replay payloads.
import fs from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { createGunzip, gzipSync } from "node:zlib";
import { createInterface } from "node:readline";
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from "node:worker_threads";
const hash = (b) => createHash("sha256").update(b).digest("hex");
const source = fs.readFileSync("src-tauri/src/rewards/names.rs", "utf8");
const names = Object.fromEntries(
  [...source.matchAll(/"([a-zA-Z0-9_]+)"\s*=>\s*"([^"]+)"/g)].map((m) => [
    m[1],
    m[2],
  ]),
);
const version = hash(source + fs.readFileSync(new URL(import.meta.url))).slice(
  0,
  12,
);
const pathFor = (root, row) =>
  join(root, "parts", version + "-" + row.digest.slice(7) + ".gz");
const key = (s) => (typeof s === "string" && /^\w{1,165}$/.test(s) ? s : null);
function compact(row, stats) {
  if (row.difficulty !== 5) return;
  stats.puppet++;
  const id = Number(row.match_id),
    round = row.max_round,
    win = row.winner === 2;
  if (
    !Number.isSafeInteger(id) ||
    id < 1e9 ||
    id > 1e13 ||
    !Number.isInteger(round) ||
    round < 0 ||
    round > 15 ||
    (!win && row.winner !== 3) ||
    (win && round !== 15) ||
    !Number.isFinite(row.duration) ||
    row.duration <= 0 ||
    row.duration > 86400
  )
    return;
  if (
    !Array.isArray(row.players) ||
    row.players.length !== 4 ||
    new Set(row.players.map((p) => p.hero)).size !== 4 ||
    row.players.some(
      (p) => !names[p.hero] || !p.hero.startsWith("npc_dota_hero_"),
    ) ||
    row.players
      .map((p) => p.slot)
      .sort()
      .join() !== "0,1,2,3"
  )
    return;
  const roster = [];
  for (const p of row.players.sort((a, b) => a.slot - b.slot)) {
    const gear = [],
      seen = new Set(),
      end = p.final;
    if (
      !Array.isArray(end?.items) ||
      end.items.length > 40 ||
      !Array.isArray(end.relics) ||
      end.relics.length > 20 ||
      !Number.isInteger(p.slot)
    )
      return;
    const relics = end.relics.map((s) => key(s.relic)).filter(Boolean);
    const doors = Array.isArray(p.dialogs)
      ? p.dialogs.filter((d) => d.round === 0 && d.npc === "DoorPrize")
      : [];
    const choice = doors.length === 1 ? doors[0].picked?.item : null;
    const opener =
      choice &&
      relics.includes(choice) &&
      choice.startsWith("item_dark_carnival_relic_")
        ? names[choice] || null
        : null;
    for (const e of end.items) {
      if (!Number.isInteger(e.slot) || e.slot < 0 || e.slot >= 6) continue;
      if (seen.has(e.slot) || !key(e.item)) return;
      seen.add(e.slot);
      const sockets = [],
        indexes = new Set();
      if (e.sockets != null && !Array.isArray(e.sockets)) return;
      for (const s of e.sockets || []) {
        if (!s.augment) continue;
        const name = key(s.augment);
        if (
          !name?.startsWith("item_dark_carnival_affix_") ||
          !Number.isInteger(s.socket) ||
          s.socket < 0 ||
          s.socket > 32 ||
          indexes.has(s.socket)
        )
          return;
        indexes.add(s.socket);
        sockets.push([
          s.socket,
          name.slice("item_dark_carnival_affix_".length),
          Number.isInteger(s.level) && s.level >= 1 && s.level <= 100
            ? s.level
            : null,
          Number.isSafeInteger(s.eldritch) && s.eldritch > 0
            ? s.eldritch
            : null,
        ]);
      }
      gear.push([e.slot, e.item, sockets]);
    }
    roster.push([names[p.hero], opener, gear, relics]);
  }
  return [id, +win, round, Math.round(row.duration), roster];
}
async function batch(dir, row) {
  const file = join(dir, "batches", row.name);
  const input = fs.readFileSync(file);
  if (input.length !== row.size || "sha256:" + hash(input) !== row.digest)
    throw Error("Corrupt " + row.name);
  const stats = { scanned: 0, puppet: 0, accepted: 0 },
    matches = [];
  const stream = fs
    .createReadStream(file)
    .pipe(createGunzip({ chunkSize: 262144 }));
  let bytes = 0;
  stream.on("data", (b) => {
    bytes += b.length;
    if (bytes > 1400000000) stream.destroy(Error("Expansion bound exceeded"));
  });
  for await (const line of createInterface({
    input: stream,
    crlfDelay: Infinity,
  })) {
    if (!line.trim()) continue;
    stats.scanned++;
    if (line.length > 2000000) throw Error("Row too large");
    if (
      !line.startsWith('{"difficulty":5,') &&
      /^\{"difficulty":\d+,/.test(line)
    )
      continue;
    const m = compact(JSON.parse(line), stats);
    if (m) matches.push(m);
  }
  stats.accepted = matches.length;
  const dst = pathFor(dir, row);
  fs.writeFileSync(
    dst + ".tmp",
    gzipSync(JSON.stringify({ stats, matches }), { level: 2 }),
  );
  fs.renameSync(dst + ".tmp", dst);
}
if (!isMainThread) {
  parentPort.on("message", async (row) => {
    await batch(workerData, row);
    parentPort.postMessage(row.name);
  });
} else {
  const dir = resolve(process.argv[2]);
  fs.mkdirSync(join(dir, "parts"), { recursive: true });
  const list = JSON.parse(
    fs.readFileSync(join(dir, "manifest.json")),
  ).assets.filter(
    (r) =>
      /^rows-[a-zA-Z0-9_-]+\.jsonl\.gz$/.test(r.name) &&
      /^sha256:[0-9a-f]{64}$/.test(r.digest) &&
      r.size <= 100000000,
  );
  const entries = list
    .map((r) => ({ ...r, part: pathFor(dir, r) }))
    .sort((a, b) => b.size - a.size);
  fs.writeFileSync(
    join(dir, "parts.json"),
    JSON.stringify(
      entries.map(({ name, part, digest, size, updated_at }) => ({
        name,
        part,
        digest,
        size,
        updated_at,
      })),
    ),
  );
  const pending = entries.filter(
    (r) =>
      !fs.existsSync(r.part) && fs.existsSync(join(dir, "batches", r.name)),
  );
  console.log("Processing", pending.length, "of", list.length);
  let done = 0;
  await Promise.all(
    Array.from(
      { length: 3 },
      () =>
        new Promise((ok, bad) => {
          const w = new Worker(new URL(import.meta.url), { workerData: dir });
          const next = () => {
            if (pending.length) w.postMessage(pending.shift());
            else w.terminate().then(ok);
          };
          w.on("message", () => {
            if (++done % 15 === 0)
              console.log(
                new Date().toISOString(),
                done,
                pending.length,
                "queued",
              );
            next();
          });
          w.on("error", bad);
          next();
        }),
    ),
  );
  console.log(
    "Complete",
    entries.filter((r) => fs.existsSync(r.part)).length,
    "of",
    list.length,
  );
}

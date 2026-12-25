// Raw public rows -> fixed-size Int16 player records. Match ids only become a hash used to drop duplicates.
//   node extract.mjs <batches dir> <out dir> <threads>
import fs from "node:fs";
import z from "node:zlib";
import crypto from "node:crypto";
import os from "node:os";
import {
  Worker,
  isMainThread,
  parentPort,
  workerData as W,
} from "node:worker_threads";
export const L = {
  HEAD: 16,
  UPG: 128,
  ROUND: 16,
  ROUNDS: 16,
  SHOP: 48,
  SHOPS: 16,
  DLG: 8,
  DLGS: 10,
};
L.oU = L.HEAD;
L.oR = L.oU + L.UPG;
L.oS = L.oR + L.ROUND * L.ROUNDS;
L.oD = L.oS + L.SHOP * L.SHOPS;
L.N = L.oD + L.DLG * L.DLGS;
const ids = JSON.parse(fs.readFileSync("../build-path/ability-ids.json"));
const nameToId = {};
for (const k in ids) nameToId[ids[k]] ??= +k;
if (isMainThread) {
  const [src, out, T = "20"] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const F = fs
    .readdirSync(src)
    .filter((f) => f.endsWith(".gz"))
    .map((f) => [f, fs.statSync(src + "/" + f).size])
    .sort((a, b) => b[1] - a[1])
    .map((x) => x[0]);
  const vocab = { hero: {}, opt: {}, npc: {} };
  const V = (t, s) => (vocab[t][s] ??= Object.keys(vocab[t]).length + 1);
  const parts = [];
  let left = F.length,
    bad = 0;
  const t0 = Date.now();
  await Promise.all(
    Array.from(
      { length: +T },
      () =>
        new Promise((ok) => {
          const w = new Worker(new URL(import.meta.url), {
            workerData: { src },
          });
          const next = () => {
            const f = F.shift();
            if (f) w.postMessage(f);
            else w.terminate().then(ok);
          };
          w.on("message", (m) => {
            if (m.v) {
              w.postMessage({ r: m.v.map(([t, s]) => V(t, s)) });
              return;
            }
            parts.push(m);
            bad += m.bad;
            next();
          });
          w.on("error", (e) => {
            console.log(e);
            ok();
          });
          next();
        }),
    ),
  );
  // drop duplicate games, order by day
  parts.sort((a, b) => (a.f < b.f ? -1 : 1));
  const seen = new Set();
  const cnt = {};
  const fd = {};
  let dup = 0;
  for (const p of parts) {
    const rec = new Int16Array(p.buf);
    const maps = p.maps;
    for (let g = 0; g < p.h.length; g++) {
      const h = p.h[g];
      if (seen.has(h)) {
        dup++;
        continue;
      }
      seen.add(h);
      const d = p.d[g];
      const k = d === 5 ? "d5" : d < 5 ? "d" + d : "d6";
      const a = rec.subarray(g * 4 * L.N, (g + 1) * 4 * L.N);
      for (let q = 0; q < 4; q++) {
        const o = q * L.N;
        a[o] = maps.hero[a[o]] ? V("hero", maps.hero[a[o]]) : 0;
        for (let i = 0; i < L.DLGS; i++) {
          const e = o + L.oD + i * L.DLG;
          if (!a[e + 1]) continue;
          a[e + 1] = V("npc", maps.npc[a[e + 1]]);
          for (let j = 2; j < 8; j++)
            if (a[e + j]) a[e + j] = V("opt", maps.opt[a[e + j]]);
        }
      }
      fd[k] ??= fs.openSync(out + "/" + k + ".bin", "w");
      fs.writeSync(fd[k], Buffer.from(a.buffer, a.byteOffset, a.byteLength));
      cnt[k] = (cnt[k] ?? 0) + 1;
    }
    p.buf = null;
  }
  fs.writeFileSync(
    out + "/meta.json",
    JSON.stringify({ L, vocab, cnt, dup, bad }),
  );
  console.log(
    cnt,
    "dup",
    dup,
    "bad",
    bad,
    (((Date.now() - t0) / 1000) | 0) + "s",
  );
} else {
  const clamp = (x) => Math.max(-32768, Math.min(32767, x | 0));
  parentPort.on("message", (f) => {
    const maps = { hero: [0], opt: [0], npc: [0] },
      idx = { hero: {}, opt: {}, npc: {} };
    const V = (t, s) => {
      if (!s) return 0;
      if (idx[t][s]) return idx[t][s];
      maps[t].push(s);
      return (idx[t][s] = maps[t].length - 1);
    };
    const day = +f.slice(9, 13);
    const H = [],
      DD = [];
    const bufs = [];
    let bad = 0;
    const raw = z.gunzipSync(fs.readFileSync(W.src + "/" + f), {
      maxOutputLength: 2 ** 32,
    });
    for (let at = 0; at < raw.length;) {
      let e = raw.indexOf(10, at);
      if (e < 0) e = raw.length;
      const l = raw.toString("utf8", at, e);
      at = e + 1;
      if (!l) continue;
      let g;
      try {
        g = JSON.parse(l);
      } catch {
        bad++;
        continue;
      }
      if (
        g.players?.length !== 4 ||
        ![2, 3].includes(g.winner) ||
        !g.difficulty
      ) {
        bad++;
        continue;
      }
      const hb = crypto
        .createHash("md5")
        .update("x" + g.match_id)
        .digest();
      const R = new Int16Array(4 * L.N);
      g.players
        .sort((a, b) => a.slot - b.slot)
        .forEach((p, q) => {
          const o = q * L.N;
          const door = (p.dialogs ?? []).filter(
            (d) => d.npc === "DoorPrize" && d.round === 0,
          );
          R[o] = V("hero", p.hero.slice(14));
          R[o + 1] = +(g.winner === 2);
          R[o + 2] = g.max_round;
          R[o + 3] = day;
          R[o + 4] = (hb[0] * 256 + hb[1]) >> 1;
          R[o + 5] = g.difficulty;
          R[o + 6] = g.duration;
          if (door.length) {
            R[o + 7] = nameToId[door[0].picked?.item] ?? 0;
            (door[0].offered ?? [])
              .slice(0, 4)
              .forEach((x, i) => (R[o + 8 + i] = nameToId[x.item] ?? 0));
          }
          R[o + 12] = p.final?.shop_rolls ?? 0;
          R[o + 13] = p.final?.rerolls_bought ?? 0;
          R[o + 14] = p.final?.lives_bought ?? 0;
          R[o + 15] = p.final?.tomes_bought ?? 0;
          for (const k in p.upgrades ?? {})
            if (+k < 128) R[o + L.oU + +k] = clamp(p.upgrades[k]);
          for (const k in p.rounds ?? {}) {
            if (+k > 15) continue;
            const v = p.rounds[k],
              b = o + L.oR + k * L.ROUND;
            R[b] = v.level;
            R[b + 1] = clamp(v.net_worth / 4);
            R[b + 2] = clamp(v.gold / 4);
            R[b + 3] = v.lives_left;
            R[b + 4] = v.deaths;
            R[b + 5] = v.augments;
            for (const i of v.items ?? [])
              if (i.slot >= 0 && i.slot < 9)
                R[b + 6 + i.slot] = nameToId[i.item] ?? 0;
            R[b + 15] = 1;
          }
          let prev = null;
          for (const s of p.shop ?? []) {
            if (s.round < 1 || s.round > 15) {
              prev = s;
              continue;
            }
            const b = o + L.oS + s.round * L.SHOP;
            const po = prev?.offered ?? [],
              pb = prev?.bought ?? [];
            // 0 seen, 1 rolls here, 2 item count, 3.. 14 new items, 17 bought mask, 18..21 carried cards, 22 carried bought mask, 23..26 new limited, 27 limited bought mask, 28 n scrolls, 29..46 up to 6 x (id, level, bought)
            R[b] = 1;
            R[b + 1] = s.rerolls - (prev?.rerolls ?? 0);
            const nw = s.offered.filter((x) => !po.includes(x));
            R[b + 2] = nw.length;
            let m = 0;
            nw.slice(0, 14).forEach((x, i) => {
              R[b + 3 + i] = x;
              if (s.bought.includes(x)) m |= 1 << i;
            });
            R[b + 17] = m;
            const c = s.offered.filter((x) => po.includes(x));
            m = 0;
            c.slice(0, 4).forEach((x, i) => {
              R[b + 18 + i] = x;
              if (s.bought.includes(x)) m |= 1 << i;
            });
            R[b + 22] = m;
            R[b + 47] = c.length;
            const pl = prev?.lto_offered ?? [];
            m = 0;
            s.lto_offered
              .filter((x) => !pl.includes(x))
              .slice(0, 4)
              .forEach((x, i) => {
                R[b + 23 + i] = x;
                if (s.lto_bought.includes(x)) m |= 1 << i;
              });
            R[b + 27] = m;
            const key = (x) => x[0] + ":" + x[1],
              ps = (prev?.scrolls_offered ?? []).map(key),
              sb = (s.scrolls_bought ?? []).map(key);
            const ns = s.scrolls_offered.filter((x) => !ps.includes(key(x)));
            R[b + 28] = ns.length;
            ns.slice(0, 6).forEach((x, i) => {
              R[b + 29 + 3 * i] = x[0];
              R[b + 30 + 3 * i] = x[1];
              R[b + 31 + 3 * i] = +sb.includes(key(x));
            });
            prev = s;
          }
          (p.dialogs ?? []).slice(0, L.DLGS).forEach((d, i) => {
            const b = o + L.oD + i * L.DLG;
            R[b] = d.round;
            R[b + 1] = V("npc", d.npc);
            const nm = (x) => x && (x.item ?? x.option);
            R[b + 2] = V("opt", nm(d.picked));
            (d.offered ?? [])
              .slice(0, 5)
              .forEach((x, j) => (R[b + 3 + j] = V("opt", nm(x))));
          });
        });
      bufs.push(R);
      H.push(hb.toString("hex", 2, 10));
      DD.push(g.difficulty);
    }
    const all = new Int16Array(bufs.length * 4 * L.N);
    bufs.forEach((b, i) => all.set(b, i * 4 * L.N));
    parentPort.postMessage({ f, h: H, d: DD, buf: all.buffer, maps, bad }, [
      all.buffer,
    ]);
  });
}

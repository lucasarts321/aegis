import fs from "node:fs";
export const M = JSON.parse(fs.readFileSync("data/meta.json"));
export const L = M.L;
export function load(k) {
  const fd = fs.openSync("data/" + k + ".bin");
  const n = fs.fstatSync(fd).size;
  const s = new SharedArrayBuffer(n);
  const b = new Uint8Array(s);
  let at = 0;
  while (at < n) at += fs.readSync(fd, b, at, Math.min(1 << 30, n - at), at);
  fs.closeSync(fd);
  return new Int16Array(s);
}
export const rev = (t) =>
  Object.fromEntries(Object.entries(M.vocab[t]).map(([a, b]) => [b, a]));
export const ids = JSON.parse(
  fs.readFileSync("../build-path/ability-ids.json"),
);
export const nm = (x) =>
  (ids[x] ?? x + "").replace("item_dark_carnival_", "~").replace("item_", "");
export const nameToId = {};
for (const k in ids) nameToId[ids[k]] ??= +k;

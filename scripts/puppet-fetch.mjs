// Fetch the public release only. Reuse digest-verified batches on restart.
import fs from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
const run = promisify(execFile);
if (!process.argv[2])
  throw Error("Provide the archive directory on the data drive.");
const dir = resolve(process.argv[2]),
  folder = join(dir, "batches");
fs.mkdirSync(folder, { recursive: true });
const manifest = join(dir, "manifest.json");
const get = async (url, output, bytes) =>
  run("curl.exe", [
    "--fail",
    "--proto",
    "=https",
    "--silent",
    "--show-error",
    "--location",
    "--max-time",
    "150",
    "--max-filesize",
    String(bytes),
    "-o",
    output,
    url,
  ]);
if (!fs.existsSync(manifest) || process.argv.includes("--refresh")) {
  await get(
    "https://api.github.com/repos/madonchik123/dc-build-brain/releases/tags/dc-brain-rows",
    manifest + ".new",
    15000000,
  );
  if (!JSON.parse(fs.readFileSync(manifest + ".new")).assets?.length)
    throw Error("No assets.");
  fs.renameSync(manifest + ".new", manifest);
}
const rows = JSON.parse(fs.readFileSync(manifest))
  .assets.filter(
    (a) =>
      /^rows-[\da-zA-Z_-]+\.jsonl\.gz$/.test(a.name) &&
      /^sha256:[0-9a-f]{64}$/.test(a.digest) &&
      a.size > 0 &&
      a.size <= 100000000,
  )
  .sort((a, b) => b.size - a.size);
const good = (path, row) =>
  fs.existsSync(path) &&
  fs.statSync(path).size === row.size &&
  "sha256:" +
    createHash("sha256").update(fs.readFileSync(path)).digest("hex") ===
    row.digest;
let n = 0,
  bytes = 0,
  failed = 0,
  stop = false;
const queue = [...rows];
async function worker() {
  while (queue.length && !stop) {
    const row = queue.shift(),
      path = join(folder, row.name);
    if (!good(path, row)) {
      const target = path + ".part";
      try {
        await get(
          "https://github.com/madonchik123/dc-build-brain/releases/download/dc-brain-rows/" +
            row.name,
          target,
          row.size,
        );
        if (!good(target, row)) throw Error("SHA-256 mismatch");
        fs.renameSync(target, path);
      } catch (e) {
        console.log("failed", row.name, e.stderr || e.message);
        failed++;
        if (/429|403/.test(e.stderr || "") || failed > 12) stop = true;
        continue;
      }
      await sleep(160);
    }
    bytes += row.size;
    n++;
    if (n % 10 === 0)
      console.log(
        new Date().toISOString(),
        n,
        "/",
        rows.length,
        (bytes / 1e6).toFixed(1),
        "MB",
      );
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);
console.log("Verified", n, "/", rows.length, bytes, "bytes. Failed", failed);
if (n !== rows.length) process.exitCode = 1;

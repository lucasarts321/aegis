// Runs the browser tests, four at a time. Each one uses its own port.
//   node scripts/ui-tests.mjs           after npm run build
//   node scripts/ui-tests.mjs home-ui   only the named ones
import { spawn, spawnSync } from "node:child_process";
import { availableParallelism } from "node:os";
import { existsSync, readdirSync } from "node:fs";

spawnSync(process.execPath, ["scripts/placeholders.mjs"], { stdio: "inherit" });
const named = process.argv.slice(2);
const read = existsSync(".work/vision-shop.json");
const { pictures: draft } = await import("../tests/draft-frames.mjs");
const needsRead = ["sync", "ai-guard-ui"];
const other = [
  "draft-frames",
  "art",
  "nav",
  "pictures",
  "puppet-archive",
  "target-catalog",
];
const names = readdirSync("tests")
  .filter((f) => /^[\w-]+\.mjs$/.test(f))
  .map((f) => f.slice(0, -4))
  .filter((n) => (named.length ? named.includes(n) : !other.includes(n)));
const failed = [];
let finished = 0;
const queue = names.filter((n) => {
  if (n === "draft-ui" && draft.skip) {
    console.log("SKIP draft-ui, " + draft.skip);
    return false;
  }
  if (read || !needsRead.includes(n)) return true;
  console.log("SKIP " + n + ", run the local_ocr test first");
  return false;
});
const run = (name) =>
  new Promise((done) => {
    const child = spawn(process.execPath, ["tests/" + name + ".mjs"]);
    let text = "";
    child.stdout.on("data", (d) => (text += d));
    child.stderr.on("data", (d) => (text += d));
    child.on("close", (code) => {
      finished++;
      console.log(
        (code ? "FAIL " : "ok   ") + name + (code ? "\n" + text : ""),
      );
      if (code) {
        failed.push(name);
        // Shown on the pull request, without opening the log.
        if (process.env.GITHUB_ACTIONS)
          console.log(
            "::error title=" +
              name +
              "::" +
              text.trim().replace(/\r?\n/g, "%0A"),
          );
      }
      done();
    });
  });
const workers = Math.max(1, Math.min(4, availableParallelism() - 1));
await Promise.all(
  Array.from({ length: workers }, async () => {
    while (queue.length) await run(queue.shift());
  }),
);
console.log(finished - failed.length + " of " + finished + " passed");
if (failed.length || !finished) process.exitCode = 1;

// Builds the Aegis installer.
//   node scripts/installer.mjs            build it into release/installers
//   node scripts/installer.mjs --publish  hand that build to the installed Aegis,
//                                         which updates the next time it opens
// Publish only a build that passed its tests.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
process.chdir(root);
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
// AEGIS_UPDATES names the folder the installed app updates from, for a build
// made in another checkout.
// AEGIS_TEST_UPDATES builds a separate "Aegis Test" with its own data.
const test = process.env.AEGIS_TEST_UPDATES;
const updates = resolve(test || process.env.AEGIS_UPDATES || "release/updates");
const built = test ? updates : resolve("release/installers");
const file = "Aegis-" + version + "-setup.exe";

if (process.argv.includes("--publish")) {
  const setup = join(built, file);
  if (!existsSync(setup)) throw Error("Build " + file + " first.");
  mkdirSync(updates, { recursive: true });
  if (built !== updates) copyFileSync(setup, join(updates, file));
  const sha256 = createHash("sha256")
    .update(readFileSync(join(updates, file)))
    .digest("hex");
  // Written last and in one step, so Aegis never sees half a release.
  const latest = join(updates, "latest.json");
  writeFileSync(latest + ".new", JSON.stringify({ version, file, sha256 }));
  renameSync(latest + ".new", latest);
  console.log("Published Aegis " + version + " to " + updates);
  process.exit();
}
const cargo = readFileSync("src-tauri/Cargo.toml", "utf8");
const app = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
if (!cargo.includes('version="' + version + '"') || app.version !== version)
  throw Error("package.json, Cargo.toml and tauri.conf.json must agree.");
mkdirSync("src-tauri/gen", { recursive: true });
// Everyone else updates from the GitHub releases.
const own = test || process.env.AEGIS_UPDATES;
writeFileSync("src-tauri/gen/update-source.txt", own ? updates : "github");
const target = resolve(process.env.CARGO_TARGET_DIR || "src-tauri/target");
const output = join(target, "release/bundle/nsis");
rmSync(output, { recursive: true, force: true });
const configs = ["--config", "src-tauri/tauri.install.json"];
if (test)
  configs.push(
    "--config",
    JSON.stringify({
      productName: "Aegis Test",
      identifier: "local.midway.aegis-test",
    }),
  );
const { status } = spawnSync(
  process.execPath,
  [
    createRequire(import.meta.url).resolve("@tauri-apps/cli/tauri.js"),
    "build",
    ...configs,
  ],
  { stdio: "inherit" },
);
// The Tauri tool reformats this file on every build.
writeFileSync("src-tauri/Cargo.toml", cargo);
if (status) process.exit(status);
const setup = readdirSync(output).find((f) => f.endsWith("-setup.exe"));
if (!setup) throw Error("No installer was built.");
mkdirSync(built, { recursive: true });
copyFileSync(join(output, setup), join(built, file));
console.log("Built " + join(built, file));

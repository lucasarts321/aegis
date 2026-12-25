// Read-only inspection of the existing recorder. Print field coverage rather
// than personal IDs, credentials or raw packets. Supports 0.3+ snapshots.
import { DatabaseSync } from "node:sqlite";
import { inflateSync } from "node:zlib";
import { join } from "node:path";
import { readFileSync } from "node:fs";

// node scripts/check-session.mjs --timeline [--video-start=17:45:07]
// Clock times use the PC's local timezone. Negative offsets precede the video.
const videoArgument = process.argv
  .slice(2)
  .find((s) => s === "--video-start" || s.startsWith("--video-start="));
const timeline =
  process.argv.includes("--timeline") || videoArgument !== undefined;
const audit = process.argv.includes("--audit");
const videoTime = videoArgument?.match(
  /^--video-start=([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/,
);
if (videoArgument && !videoTime) {
  console.error("Use --video-start=HH:MM:SS with a local 24-hour time.");
  process.exit(2);
}

function clock(ms) {
  const t = new Date(ms);
  return (
    t.toTimeString().slice(0, 8) +
    "." +
    String(t.getMilliseconds()).padStart(3, "0")
  );
}

function sessionTimeline(row) {
  const origin = videoTime
    ? new Date(row.start).setHours(
        +videoTime[1],
        +videoTime[2],
        +videoTime[3],
        0,
      )
    : row.start;
  console.log(
    "\n" +
      new Date(row.start).toLocaleDateString() +
      " · " +
      clock(row.start) +
      " · " +
      (row.hero?.replace(/^npc_dota_hero_/, "") || "hero pending"),
  );
  console.log(
    "Local time   " +
      (videoTime ? "  Video s" : "Session s") +
      "     Gold  Changes",
  );
  let priorGold, priorState;
  let priorItems = new Map();
  return (ms, frame) => {
    const changes = [];
    const phase = frame.map?.game_state;
    if (phase && phase !== priorState) {
      changes.push(phase.replace(/^DOTA_GAMERULES_STATE_/, ""));
      priorState = phase;
    }
    if (Number.isSafeInteger(frame.gold)) {
      if (frame.gold < priorGold)
        changes.push(frame.gold - priorGold + " gold");
      priorGold = frame.gold;
    }
    // apply() mutates the preceding frame. Keep primitive values for comparison.
    // A missing section conveys no information. A minus marks a disappeared slot
    // in the reported inventory, without inferring a sale or a specific purchase.
    if (frame.items) {
      const items = new Map();
      for (const [slot, item] of Object.entries(frame.items)) {
        if (!/^(slot|stash|backpack|neutral|teleport)\d+$/.test(slot)) continue;
        if (item?.name && item.name !== "empty")
          items.set(slot, item.name.replace(/^item_/, ""));
      }
      const slots = [...new Set([...priorItems.keys(), ...items.keys()])].sort(
        (a, b) => a.localeCompare(b, "en", { numeric: true }),
      );
      for (const slot of slots) {
        const prev = priorItems.get(slot),
          next = items.get(slot);
        if (prev !== next)
          changes.push(
            slot +
              " " +
              (prev && next
                ? prev + " -> " + next
                : next
                  ? "+" + next
                  : "-" + prev),
          );
      }
      priorItems = items;
    }
    if (changes.length) {
      const seconds = ((ms - origin) / 1000).toFixed(3).padStart(9);
      console.log(
        [
          clock(ms),
          seconds,
          String(frame.gold ?? "—").padStart(8),
          changes.join(", "),
        ].join("  "),
      );
    }
  };
}

// node scripts/check-session.mjs --audit
// Replay only saved gameplay. Each snapshot is decoded at its original timestamp,
// without invoking the desktop app, observing the screen or replaying HTTP calls.
async function loadAudit() {
  const { decodeSignal } = await import("../src/live.ts");
  const { syncBuild } = await import("../src/autofill.ts");
  const { fresh } = await import("../src/run.ts");
  const entries = ["dota", "midway"].flatMap((collection) => {
    const file = new URL(
      "../reference/" + collection + "/catalog.json",
      import.meta.url,
    );
    return JSON.parse(readFileSync(file, "utf8")).map((e) => ({
      ...e,
      collection,
    }));
  });
  const labels = new Map(
    entries.map((e) => [[e.collection, e.kind, e.key].join("/"), e.name]),
  );
  const names = (ids) => ids.map((id) => labels.get(id) ?? "Unlisted item");
  // Compare quantities too. A single draft entry may represent two reported slots.
  function difference(left, right) {
    const rest = [...left];
    for (const id of right) {
      const i = rest.indexOf(id);
      if (i >= 0) rest.splice(i, 1);
    }
    return rest;
  }
  return (session) => {
    const coverage = {
      hero: 0,
      gold: 0,
      match: 0,
      lives: 0,
      souvenirs: 0,
      gear: 0,
      partialGear: 0,
    };
    const gaps = {
      fullMismatchFrames: 0,
      partialMismatchFrames: 0,
      unreportedGearFrames: 0,
      goldMismatchFrames: 0,
    };
    const eventFields = new Set(),
      unknown = new Set(),
      transitions = [];
    let previous,
      draft,
      priorView,
      start,
      end,
      activeFrames = 0,
      longestGapMs = 0,
      unknownFrames = 0;
    function observe(ms, frame) {
      const current = decodeSignal(
        { session, last: ms, enabled: true, error: null, live: frame },
        entries,
        ms,
      );
      if (
        !current.active ||
        current.midway !== true ||
        frame.map?.game_state !== "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS"
      )
        return;
      start ??= clock(ms);
      if (end !== undefined) longestGapMs = Math.max(longestGapMs, ms - end);
      end = ms;
      activeFrames++;
      for (const key of Object.keys(coverage))
        if (current[key] != null) coverage[key]++;
      for (const field of frame.eventFields ?? []) {
        if (/^(map|hero|player|items|abilities)\.[a-z_]+$/.test(field))
          eventFields.add(field);
      }
      if (current.unknown.length) unknownFrames++;
      for (const name of current.unknown) {
        // Include only game token names. Never print raw fields, match or account IDs.
        unknown.add(
          /^(?:item_|(?:dark_carnival_|dc_)?relic_)[a-z][a-z0-9_]*$/.test(
            name,
          ) && !/\d{6}/.test(name)
            ? name
            : "Unrecognized token",
        );
      }
      if (draft?.hero !== current.hero) {
        draft = fresh(current.hero);
        previous = undefined;
      }
      draft = syncBuild(draft, current, previous);
      previous = current;
      if (current.gold != null && draft.gold !== String(current.gold))
        gaps.goldMismatchFrames++;
      const reported = current.gear ?? current.partialGear;
      const kind = current.gear ? "full" : reported ? "partial" : "unreported";
      const view = JSON.stringify([current.hero, kind, reported, draft.gear]);
      const missing = reported ? difference(reported, draft.gear) : [];
      const retained = reported ? difference(draft.gear, reported) : [];
      if (!reported) gaps.unreportedGearFrames++;
      else if (missing.length || retained.length)
        gaps[kind + "MismatchFrames"]++;
      if (view !== priorView) {
        transitions.push({
          time: clock(ms),
          hero: current.hero,
          kind,
          reported: reported ? names(reported) : null,
          simulated: names(draft.gear),
          ...(missing.length ? { missingInCoach: names(missing) } : {}),
          ...(retained.length ? { retainedByCoach: names(retained) } : {}),
        });
        priorView = view;
      }
    }
    function report() {
      if (!activeFrames) return false;
      console.log(
        JSON.stringify(
          {
            start,
            end: clock(end),
            activeFrames,
            longestGapMs,
            coverage,
            eventFields: [...eventFields],
            unknownFrames,
            unknown: [...unknown],
            ...gaps,
            note: "Retained items in partial frames are unconfirmed. Gaps measure time between recorded changes.",
            transitions,
          },
          null,
          2,
        ),
      );
      return true;
    }
    return { observe, report };
  };
}

const createAudit = audit ? await loadAudit() : null;
let audited = 0;

const path = join(
  process.env.LOCALAPPDATA,
  "local.midway.aegis",
  "telemetry.sqlite3",
);
const db = new DatabaseSync(path, { readOnly: true });
const rows = db
  .prepare(
    "SELECT session,frames,hero,start,end FROM run_summary WHERE legacy=0 ORDER BY session DESC LIMIT 5",
  )
  .all();
if (!rows.length) console.log("No recorded sessions yet");
function apply(value, patch) {
  if (Array.isArray(patch)) return patch[0];
  if (patch === null || typeof patch !== "object") return patch;
  const out = value ?? {};
  for (const [k, v] of Object.entries(patch)) {
    if (k === "__proto__") continue;
    if (Array.isArray(v) && v.length === 0) delete out[k];
    else out[k] = apply(out[k], v);
  }
  return out;
}
const read = db.prepare(
  "SELECT codec,payload,ms FROM frames_v3 WHERE session=? ORDER BY id",
);
for (const row of rows) {
  let state = null;
  const replay = createAudit?.(row.session);
  const reportChange =
    replay?.observe ?? (timeline ? sessionTimeline(row) : null);
  const fields = {},
    unique = {},
    amounts = [],
    counts = {};
  for (const { codec, payload, ms } of read.iterate(row.session)) {
    const data = JSON.parse(
      Buffer.from(codec & 1 ? inflateSync(payload) : payload).toString(),
    );
    state = codec & 2 ? apply(state, data) : data;
    if (reportChange) {
      reportChange(ms, state);
      continue;
    }
    for (const k of state.sections || []) fields[k] = (fields[k] ?? 0) + 1;
    const add = (k, s) => {
      if (s != null) (unique[k] ??= new Set()).add(s);
    };
    for (const k of ["name", "customgamename", "game_state"])
      add(k, state.map?.[k]);
    for (const key of state.eventFields ?? []) add("eventFields", key);
    if (state.gold != null) amounts.push(state.gold);
    for (const k of ["items", "abilities"]) {
      const list = Object.values(state[k] ?? {});
      if (list.length) counts[k] = (counts[k] ?? 0) + 1;
      for (const item of list) add(k, item.name);
    }
    if (state.player?.lives != null) add("lives", state.player.lives);
  }
  if (replay) {
    if (replay.report()) audited++;
    continue;
  }
  if (timeline) continue;
  if (process.argv.includes("--last"))
    console.log({
      slots: state?.items,
      player: state?.player,
      state: state?.map?.game_state,
      matchPresent: Number(state?.map?.matchid) > 0,
      hero: state?.hero?.name,
    });
  console.log(
    JSON.stringify(
      {
        start: new Date(row.start).toLocaleTimeString(),
        end: new Date(row.end).toLocaleTimeString(),
        frames: row.frames,
        hero: row.hero,
        sections: fields,
        nonempty: counts,
        goldSamples: amounts.length,
        latestGold: amounts.at(-1),
        ...Object.fromEntries(
          Object.entries(unique).map(([k, v]) => [k, [...v].slice(0, 60)]),
        ),
      },
      null,
      2,
    ),
  );
}
if (audit && rows.length && !audited)
  console.log("No active Midway gameplay in these sessions.");
db.close();

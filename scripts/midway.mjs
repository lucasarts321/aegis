/**
 * Rebuild the Midway reference library from a read-only, installed Dota 2 client.
 * Usage: node scripts/midway.mjs <path to Source2Viewer-CLI.exe> <dota 2 beta/game>
 * No game process, RAM, Steam account, network access or GSI credentials needed.
 */
import {
  mkdirSync,
  mkdtempSync,
  existsSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import assert from "node:assert/strict";

const [cli, game] = process.argv.slice(2);
if (!cli || !game)
  throw Error(
    "Expected Source 2 Viewer CLI and Dota game paths. See scripts/midway.md.",
  );
const root = fileURLToPath(new URL("../reference/", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "aegis-midway-"));
const addon = join(game, "dota_addons", "dark_carnival");
const vpk = join(game, "dota", "pak01_dir.vpk");
const read = (...args) => readFileSync(join(...args), "utf8");
const stored = (...args) => read(tmp, "extracted", ...args);
const local = (...args) => read(addon, ...args);
const run = (...args) =>
  execFileSync(cli, ["-i", vpk, ...args], {
    encoding: "utf8",
    maxBuffer: 10_000_000,
    windowsHide: true,
  });
function exportFiles(paths) {
  for (let i = 0; i < paths.length; i += 90) {
    run(
      "-q",
      "-d",
      "-f",
      paths.slice(i, i + 90).join(","),
      "-o",
      join(tmp, "extracted"),
      "--threads",
      "4",
    );
  }
}
function parseKV(text) {
  // Valve's TXT files contain quoted KV1 records interleaved with comments.
  const tokens = text.matchAll(
    /\/\/[^\r\n]*|#base[^\r\n]*|"((?:\\.|[^"\\])*)"|[{}]/g,
  );
  const root = Object.create(null);
  const parents = [];
  let target = root,
    key = null;
  for (const [token, str] of tokens) {
    if (token === "{") {
      parents.push(target);
      target = target[key] = Object.create(null);
      key = null;
    } else if (token === "}") {
      target = parents.pop();
      key = null;
    } else if (str !== undefined) {
      if (key === null) key = str;
      else {
        target[key] = str;
        key = null;
      }
    }
  }
  return Object.values(root)[0];
}
const named = (v) =>
  v.replaceAll("_", " ").replace(/\b\w/g, (m) => m.toUpperCase());
const unique = (values) => [...new Set(values)];
// Concise descriptions for tooltips that need live-level values to render.
// Kept apart from Valve's labels so the icon keys stay exactly as installed.
const notes = {
  kunkka_admirals_rum:
    "When Kunkka takes heavy damage, rum boosts movement speed and delays part of the damage.",
  troll_warlord_battle_trance:
    "Locks onto a nearby enemy and attacks continuously, prioritizing heroes.",
  dawnbreaker_break_of_dawn_dc:
    "Losing health builds stacks of bonus base damage. Stacks decay while out of danger.",
  keeper_of_the_light_bright_speed_dc: "Intelligence increases movement speed.",
  largo_song_fight_song:
    "Damages nearby enemies and boosts the spells and attacks of nearby allies.",
  gyrocopter_call_down:
    "Missile strikes damage and slow enemies across the target area.",
  spirit_breaker_charge_of_darkness_dc:
    "Charges through obstacles toward a chosen enemy, accelerating along the way.",
  mars_dauntless_dc:
    "Nearby enemies and Captains amplify Mars’s health regeneration.",
  invoker_emp_dc:
    "Charges the target area before detonating and damaging nearby enemies.",
  ursa_earthshock:
    "Leap forward and slam the ground to damage and slow nearby enemies.",
  kez_echo_slash:
    "Slashes forward with the katana and strikes the same area again after a delay.",
  oracle_fates_edict_dc: "Spends a charge to reduce damage taken by an ally.",
  windrunner_focusfire_dc:
    "Rapidly attacks a single target at reduced damage and item potency.",
  crystal_maiden_freezing_field_dc:
    "Channels icy explosions around Crystal Maiden, slowing and damaging enemies.",
  sniper_headshot_dc:
    "Attacks can deal extra damage and knock enemies back. Close targets fly farther.",
  void_spirit_intrinsic_edge_dc:
    "Attributes grant extra attack damage and amplify their secondary bonuses.",
  sniper_keen_scope:
    "An attack deals more damage the farther Sniper is from his target.",
  dawnbreaker_land: "Landing action for Solar Guardian.",
  snapfire_lil_shredder:
    "Rapid turret fire reduces the target’s armor with each hit.",
  dawnbreaker_luminosity_dc:
    "Repeated attacks charge a critical strike that heals nearby allied heroes.",
  snapfire_mortimer_kisses:
    "Bombards enemies with globs of fire that leave slowing pools behind.",
  spirit_breaker_nether_strike_dc:
    "Teleports to the target area and strikes nearby enemies.",
  axe_one_man_army_dc: "Armor grants Axe extra Strength.",
  legion_commander_outfight_them:
    "Legion Commander and nearby allies gain temporary armor when casting spells.",
  legion_commander_overwhelming_odds_dc:
    "Slows and damages enemies in an area. More targets increase the damage.",
  windrunner_powershot_dc:
    "Charge an arrow to increase its damage and slow enemies along its path.",
  techies_land_mines:
    "Plants a hidden mine that detonates when an enemy lingers nearby.",
  dark_seer_aggrandize:
    "Intelligence grants attack speed. Leveling up restores health and mana.",
  kez_raptor_dance:
    "Briefly becomes invulnerable and dispels debuffs before slashing nearby targets.",
  arc_warden_summon_runes_dc:
    "Summons random power runes whose effects expire sooner than normal.",
  gyrocopter_side_gunner_spawn_ability_dc:
    "Side gunners automatically attack nearby enemies.",
  lina_slow_burn: "Lina’s spells inflict extra burn damage over time.",
  mirana_solar_flare: "Gradually boosts the team’s attack speed and damage.",
  dawnbreaker_solar_guardian:
    "Channels healing and damage pulses near an ally, then lands and stuns nearby enemies.",
  sniper_take_aim_dc:
    "Extends attack range. Activate for better vision, range and Headshot chance at the cost of movement speed.",
  muerta_the_calling:
    "Creates a slowing field where circling revenants damage and silence enemies.",
  bex_howling_mass:
    "Merges Bex and Bogg into a rolling creature with a barrier and resistance to slows.",
  marci_unleash:
    "Uses Fury charges to deliver bursts of rapid strikes that slow the target.",
  bex_unstoppable_madness_dc: "Hidden passive associated with Madness.",
  troll_warlord_whirling_axes_ranged:
    "Throws five axes in a cone, damaging and slowing enemies.",
  largo_amphibian_rhapsody:
    "Replaces attacks and abilities with three songs. Play them on the beat to strengthen their effects.",
  windrunner_focusfire_cancel_dc: "Ends Focus Fire early.",
  windrunner_gale_force_dc:
    "Pushes enemies in the target area in the chosen direction.",
  muerta_gunslinger:
    "Toggle for a chance to fire an extra shot at another enemy.",
  dark_seer_normal_punch_dc:
    "Hits a hero to create a replica and stun the target. Moving farther increases the effect.",
  item_aghanims_shard: "Adds or upgrades a hero ability.",
  item_blink: "Instantly reposition at a nearby point.",
  item_cloak: "Reduces magic damage taken.",
  item_hydras_breath:
    "Attacks poison enemies for a portion of their maximum health.",
  item_octarine_core: "Reduces cooldowns and increases health and mana.",
  item_ring_of_tarrasque: "Increases maximum health and health regeneration.",
};
const extractItems = (text) =>
  [...text.matchAll(/"(item_\w+)"/g)].map(([, key]) => key);
const labels = new Map();
function loadLabels(text) {
  for (const [, key, value] of text.matchAll(
    /^\s*"([^"\n]+)"\s+"((?:\\.|[^"\\])*)"/gm,
  )) {
    labels.set(
      key.toLowerCase(),
      value.replaceAll('\\"', '"').replaceAll("\\n", " ").trim(),
    );
  }
}
async function build() {
  const metadata = [
    "scripts/dark_carnival_game_mode.vdata_c",
    "scripts/dark_carnival_game_mode_item_pool.vdata_c",
    "scripts/npc/items.txt",
    "scripts/npc/heroes/npc_dota_hero_",
    "resource/localization/abilities_english.txt",
    "resource/localization/dota_english.txt",
  ];
  exportFiles(metadata);
  const stems = [
    "panorama/images/heroes/",
    "panorama/images/items/",
    "panorama/images/spellicons/",
  ];
  const icons = new Set(
    run("-l", "-f", stems.join(","), "-e", "vtex_c")
      .split(/\r?\n/)
      .map((x) => x.split(" ")[0]),
  );
  const itemPool = stored("scripts/dark_carnival_game_mode_item_pool.vdata");
  const gameMode = stored("scripts/dark_carnival_game_mode.vdata");
  const npc = (file) => parseKV(local("scripts/npc/" + file + ".txt"));
  const heroOverrides = Object.values(npc("npc_heroes_custom"));
  const abilities = npc("npc_abilities_custom");
  const items = {
    ...parseKV(stored("scripts/npc/items.txt")),
    ...npc("npc_items_custom"),
    ...npc("npc_items_relics"),
  };
  loadLabels(stored("resource/localization/abilities_english.txt"));
  loadLabels(stored("resource/localization/dota_english.txt"));
  loadLabels(local("resource/addon_english.txt"));
  const heroName = (id) =>
    labels.get(id + ":n") || named(id.replace("npc_dota_hero_", ""));
  const tooltip = (id, field = "") =>
    labels.get("dota_tooltip_ability_" + id + field);
  const itemName = (id) =>
    ({
      item_dagon_5: "Dagon (level 5)",
      item_necronomicon_3: "Necronomicon (level 3)",
      item_dc_boots_of_bearing: "Boots of Bearing (Midway)",
    })[id] ||
    tooltip(id) ||
    tooltip(id.replace("item_dc_", "item_")) ||
    named(id.replace(/^item_(dc_)?/, ""));
  const heroes = new Map();
  const pools = {
    Items: new Map(),
    Antiques: new Map(),
    Souvenirs: new Map(),
    FlexSouvenirPool: new Map(),
  };
  for (const [, hero, body] of itemPool.matchAll(
    /m_sHeroName = "(npc_dota_hero_\w+)"([\s\S]*?)(?=m_sHeroName|$)/g,
  )) {
    heroes.set(hero, heroName(hero));
    for (const [, type, values] of body.matchAll(
      /m_(\w+) =\s*\{\s*m_vecItemNames =\s*\[([^\]]+)\]/g,
    )) {
      for (const id of extractItems(values)) {
        if (!pools[type].has(id)) pools[type].set(id, []);
        pools[type].get(id).push(heroName(hero));
      }
    }
  }
  // Midway uses a painted heart for the shop. Its similarly named pickup is a generic sword.
  const heart =
    "panorama/images/events/dark_carnival/pve/icons/lives_png.vtex_c";
  const images = new Map();
  const catalog = [];
  function record({
    kind,
    key,
    name,
    stems,
    description,
    hero,
    category,
    pool,
    filename = key,
  }) {
    const path =
      "midway/" +
      {
        hero: "heroes",
        item: "items",
        souvenir: "souvenirs",
        ability: "abilities",
      }[kind] +
      "/" +
      filename +
      ".png";
    const source =
      key === "dark_carnival_life_pickup"
        ? heart
        : stems
            .flatMap((stem) =>
              ["_png", "_psd", "_tga", "_jpg"].map(
                (suffix) => "panorama/images/" + stem + suffix + ".vtex_c",
              ),
            )
            .find((k) => icons.has(k));
    assert(source, "Missing " + kind + " texture for " + key);
    assert(!images.has(path), path);
    images.set(path, source);
    catalog.push({
      kind,
      key,
      name,
      path,
      source:
        source === heart
          ? "steam://570/game/dota_addons/dark_carnival/" + source
          : "vpk://dota/" + source,
      description,
      hero,
      category,
      pool,
    });
  }

  for (const [id, name] of heroes) {
    const key = id.replace("npc_dota_hero_", "");
    const base = parseKV(stored("scripts/npc/heroes/" + id + ".txt"))[id];
    const override = heroOverrides.find((h) => h.override_hero === id);
    const effective = { ...base, ...override };
    const category = {
      DOTA_ATTRIBUTE_ALL: "Universal",
      DOTA_ATTRIBUTE_STRENGTH: "Strength",
      DOTA_ATTRIBUTE_AGILITY: "Agility",
      DOTA_ATTRIBUTE_INTELLECT: "Intelligence",
    }[base.AttributePrimary];
    const roles = base.Role?.replaceAll(",", ", ");
    const attack =
      base.AttackCapabilities === "DOTA_UNIT_CAP_MELEE_ATTACK"
        ? "Melee"
        : "Ranged";
    const slots = Object.keys(effective).filter((k) => /^Ability\d+$/.test(k));
    const spells = unique(slots.map((k) => effective[k])).filter(
      (v) =>
        v && !/^(generic|special_bonus|attribute_bonus|invoker_empty)/.test(v),
    );
    record({
      kind: "hero",
      key,
      name,
      category,
      stems: ["heroes/" + id + "_carnival", "heroes/" + id],
      description: [attack, roles].filter(Boolean).join(" · "),
    });
    for (const spell of spells) {
      const stem = spell.replace(/_dc$/, "");
      const texture = abilities[spell]?.AbilityTextureName;
      const title =
        tooltip(spell) || tooltip(stem) || named(stem.replace(key + "_", ""));
      const raw =
        tooltip(spell, "_shortdescription") ||
        tooltip(spell, "_description") ||
        tooltip(stem, "_description");
      const sentence = raw
        ?.split(/(?<=[.!?])\s|<br/i)[0]
        .replace(/<[^>]*>/g, "")
        .replace(/\s+/g, " ")
        .replace(/\.\.+$/, ".")
        .trim();
      const description =
        sentence && !/[%$]|[{}]/.test(sentence) && sentence.length < 320
          ? sentence
          : undefined;
      const filename =
        spell === "dawnbreaker_luminosity_dc"
          ? "dawnbreaker_luminosity"
          : spell;
      record({
        kind: "ability",
        key: spell,
        name: title,
        description: notes[spell] ?? description,
        hero: name,
        category: "Hero ability",
        stems: [texture, stem, spell]
          .filter(Boolean)
          .map((id) => "spellicons/" + id),
        filename,
      });
    }
  }
  const recipes = (id) => items[id.replace("item_", "item_recipe_")];
  const routes = (id) =>
    Object.values(recipes(id)?.ItemRequirements ?? {}).map((x) =>
      x.replaceAll("*", "").split(";"),
    );
  const antiques = new Set(pools.Antiques.keys());
  const gear = new Set(pools.Items.keys());
  for (const id of antiques) {
    for (const part of routes(id).flat()) {
      if (part.startsWith("item_dc_") || part === "item_pelt_of_the_old_wolf")
        antiques.add(part);
      else gear.add(part);
    }
  }
  const souvenirs = unique([
    ...pools.Souvenirs.keys(),
    ...pools.FlexSouvenirPool.keys(),
  ]);
  console.log("Pools", heroes.size, gear.size, antiques.size, souvenirs.length);
  assert(
    heroes.size >= 31 && antiques.size >= 31 && souvenirs.length >= 184,
    "Installed Midway data is incomplete or has changed. Review the source format.",
  );
  const limited = extractItems(
    gameMode.match(/m_LimitedTimeOfferItems =\s*\{[^}]+/)[0],
  );
  const event = "item_dark_carnival_unwavering_condition";
  const life = "item_dark_carnival_life_pickup";
  // GSI can report temporary inventory objects alongside permanent gear.
  // Their definitions are in npc_items_custom.txt, outside the hero pools.
  const inventory = {
    item_dark_carnival_fragile_egg: [
      "Event carry",
      `Reduces healing received by ${items.item_dark_carnival_fragile_egg.AbilityValues.heal_suppression_pct}%. The egg breaks if you die. Return it to Eggmund after the next boss for a reward.`,
    ],
    item_dark_carnival_tome_of_aghanim: [
      "Event consumable",
      `Grants the Aghanim’s Scepter upgrade for ${items.item_dark_carnival_tome_of_aghanim.AbilityValues.rounds} stages when consumed.`,
    ],
    item_dark_carnival_scroll_of_aghanim: [
      "Event consumable",
      `Grants the Aghanim’s Shard upgrade for ${items.item_dark_carnival_scroll_of_aghanim.AbilityValues.rounds} stages when consumed.`,
    ],
    item_dark_carnival_enchantment_paper: [
      "Augment tool",
      "Place this augment in an empty item socket to activate its effect.",
    ],
    item_dark_carnival_socket_tool_extract: [
      "Augment tool",
      "Returns a socketed augment to your inventory.",
    ],
    item_dark_carnival_socket_tool_upgrade: [
      "Augment tool",
      "Upgrades a selected augment.",
    ],
    item_dark_carnival_socket_tool_duplicate: [
      "Augment tool",
      "Creates a copy of a selected augment.",
    ],
    item_dark_carnival_socket_tool_cleanse: [
      "Augment tool",
      "Removes Eldritch power from a normal augment. Destroys a fully Eldritch augment.",
    ],
  };
  const ids = unique([
    ...gear,
    ...antiques,
    event,
    life,
    ...Object.keys(inventory),
    ...limited,
    "item_ring_of_tarrasque",
    "item_cloak",
    ...souvenirs,
  ]);
  for (const id of ids) {
    const key = id.slice(5);
    const texture = items[id]?.AbilityTextureName ?? key;
    const kind = souvenirs.includes(id) ? "souvenir" : "item";
    const stems = [
      texture.startsWith("file://{images}/")
        ? texture.slice(16, -4)
        : "items/" + texture.replace(/^item_/, ""),
      "items/" + key,
    ];
    let hero,
      category,
      description = notes[id];
    const name = id === life ? "Extra life" : itemName(id);
    if (kind === "souvenir") {
      const main = pools.Souvenirs.get(id) || [],
        flex = pools.FlexSouvenirPool.get(id) || [];
      const eligible = unique([...main, ...flex]);
      if (eligible.length === 1) hero = eligible[0];
      category = hero ? "Hero exclusive" : main.length ? "Shared" : "Flex";
      const values = { ...items[id], ...items[id].AbilityValues };
      const template =
        tooltip(id, "_shortdescription") || tooltip(id, "_description");
      const summary = template
        ?.replace(/%([\w_]+)%/g, (s, k) => {
          const val = values[k]?.value ?? values[k];
          return typeof val === "string" && /^-?[\d.]+$/.test(val) ? val : s;
        })
        .replaceAll("%%", "%")
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      description =
        summary && !/%\w+%|\$\w+/.test(summary) ? summary : undefined;
      if (!description)
        console.log("Unresolved", name, summary?.match(/%\w+%/g));
    } else if (antiques.has(id)) {
      category = "Antique";
      const recipe = recipes(id);
      const cost = Number(recipe?.ItemCost);
      const combos = routes(id).map(
        (parts) =>
          parts.map(itemName).join(" + ") +
          (cost > 0 ? " + " + cost.toLocaleString("en-US") + " gold" : ""),
      );
      description = combos.join(" or ");
    } else if (id === event) {
      category = "Event";
      description = "Limits maximum health and raises magic resistance.";
    } else if (id === life) {
      category = "Revive";
      description = "Adds one extra life.";
    } else if (inventory[id]) {
      [category, description] = inventory[id];
    } else {
      category = pools.Items.has(id)
        ? "Equipment"
        : gear.has(id)
          ? "Component"
          : limited.includes(id)
            ? "Limited offer"
            : "Component";
      const builds = [...antiques].filter((other) =>
        routes(other).flat().includes(id),
      );
      const parts = routes(id)[0];
      if (builds.length)
        description = "Builds into " + builds.map(itemName).join(", ") + ".";
      else if (parts?.length && parts.every((entry) => items[entry]))
        description =
          "Components include " + parts.map(itemName).join(", ") + ".";
    }
    // Keep only explicit pool membership. Ingredients and other offers
    // can still appear without being listed as hero-specific equipment.
    const pool = unique(
      Object.values(pools).flatMap((group) => group.get(id) ?? []),
    ).sort();
    record({ kind, key, name, hero, category, description, stems, pool });
  }

  const toExtract = unique([...images.values()]).filter((p) => p !== heart);
  exportFiles(toExtract);
  const heartFile = join(tmp, "lives.png");
  execFileSync(cli, ["-q", "-i", join(addon, heart), "-o", heartFile, "-d"], {
    windowsHide: true,
  });
  // Fully decode every image before refreshing any catalog entry.
  const outputs = new Map();
  for (const [path, source] of images) {
    const file =
      source === heart
        ? heartFile
        : join(tmp, "extracted", source.replace(".vtex_c", ".png"));
    const bytes = readFileSync(file);
    const {
      info: { width, height },
    } = await sharp(bytes, { failOn: "warning" })
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert(width >= 16 && height >= 16, path);
    outputs.set(path, bytes);
  }
  for (const path of new Set(
    [...images.keys()].map((p) => p.slice(0, p.lastIndexOf("/"))),
  ))
    mkdirSync(join(root, path), { recursive: true });
  for (const [path, bytes] of outputs) {
    const file = join(root, path);
    if (!existsSync(file) || !bytes.equals(readFileSync(file)))
      writeFileSync(file, bytes);
  }
  catalog.sort(
    (a, b) =>
      a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, "en"),
  );
  writeFileSync(
    join(root, "midway/catalog.json"),
    JSON.stringify(catalog, null, 2) + "\n",
  );
  console.log(
    Object.fromEntries(
      Object.entries(Object.groupBy(catalog, (x) => x.kind)).map(([k, v]) => [
        k,
        v.length,
      ]),
    ),
  );
}
try {
  await build();
} finally {
  rmSync(tmp, { force: true, recursive: true });
}

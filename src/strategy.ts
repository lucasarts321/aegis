import { fullRecipes } from "./recipes.ts";
/** Offline Midway strategy, keyed by the installed English catalog.
 * Scores are preference weights, not observed performance or win chances.
 * Gold, slots, bundling and whether to save are the planner's responsibility.
 */
export type StrategyEntry = {
  kind: string;
  name: string;
  key: string;
  description?: string;
  category?: string;
  hero?: string;
  pool?: readonly string[];
};

// These can occupy inventory slots without contributing to a permanent build.
const inventoryCategories = new Set([
  "Event carry",
  "Event consumable",
  "Augment tool",
]);
export function isInventoryOnly(entry: StrategyEntry): boolean {
  return entry.kind === "item" && inventoryCategories.has(entry.category ?? "");
}

type Trait =
  | "damage"
  | "speed"
  | "onHit"
  | "spell"
  | "cycle"
  | "mana"
  | "health"
  | "armor"
  | "barrier"
  | "heal"
  | "team"
  | "movement"
  | "control"
  | "debuff"
  | "summon"
  | "reach"
  | "attackDrain"
  | "spellDrain"
  | "strength"
  | "intelligence"
  | "agility"
  | "utility";

function profile(
  focus: string,
  priorities: Trait[],
  equipment: string[],
  signatures: string[],
) {
  return { focus, priorities, equipment, signatures };
}

// The first two priorities are the default plan. Acquired effects can
// elevate an alternative path, e.g. an attack-oriented caster's souvenirs.
const plans = new Map(
  Object.entries({
    "Arc Warden": profile(
      "Layer Magnetic Field and attack alongside Tempest Double.",
      ["speed", "onHit", "damage", "summon", "reach"],
      ["Mjollnir", "Hurricane Pike", "Daedalus"],
      ["Double Bubble", "Attunement Core"],
    ),
    Axe: profile(
      "Hold packs in Berserker’s Call and keep Counter Helix spinning.",
      ["health", "armor", "strength", "cycle", "control"],
      ["Vermillion Robe", "Giant's Ring", "Shiva's Guard"],
      ["Bloody Banner", "Raging Rotor"],
    ),
    "Bex & Bogg": profile(
      "Group enemies with Eldritch Grasp and spread Madness with Cosmic Horrors.",
      ["cycle", "spell", "summon", "control", "heal"],
      ["Octarine Core", "Bloodstone", "Spell Prism"],
      ["Bloated Bilesac", "Fertile Wraps"],
    ),
    "Crystal Maiden": profile(
      "Protect Freezing Field and keep packs inside the storm.",
      ["spell", "cycle", "mana", "barrier", "control"],
      ["Bloodstone", "Eul's Scepter of Divinity", "Octarine Core"],
      ["Arctic Coat", "Chilling Cane"],
    ),
    "Dark Seer": profile(
      "Pull enemies into Ion Shell with Vacuum and keep them there.",
      ["spell", "cycle", "control", "health", "intelligence"],
      ["Bloodstone", "Shiva's Guard", "Octarine Core"],
      ["Ishkafel's Kaleidoscope", "Pocket Mirror"],
    ),
    Dawnbreaker: profile(
      "Keep the team alive with Solar Guardian and Luminosity.",
      ["team", "barrier", "heal", "damage", "health", "cycle"],
      [
        "Pipe of Insight",
        "Arcanist's Armor",
        "Guardian Greaves",
        "Spell Prism",
      ],
      ["Gleaming Hammer", "Pulsar Explosion"],
    ),
    Dazzle: profile(
      "Cycle Shadow Wave and Shallow Grave while spreading Weave.",
      ["heal", "cycle", "team", "debuff", "reach"],
      ["Octarine Core", "Guardian Greaves", "Telescope"],
      ["Dezun Charm", "Nothl Sigil"],
    ),
    Gyrocopter: profile(
      "Scale attack damage for Flak Cannon and Side Gunner.",
      ["damage", "onHit", "speed", "attackDrain", "agility"],
      ["Daedalus", "Satanic", "Mjollnir"],
      ["Napalm Array", "Wingman's Badge"],
    ),
    Hoodwink: profile(
      "Scale Acorn Shot hits and catch groups with Bushwhack.",
      ["onHit", "damage", "cycle", "control", "movement"],
      ["Mjollnir", "Daedalus", "Gleipnir"],
      ["Seed Repeater", "Bandit's Net"],
    ),
    Invoker: profile(
      "Rotate control spells into Chaos Meteor and Sun Strike.",
      ["cycle", "spell", "mana", "control", "intelligence"],
      ["Octarine Core", "Spell Prism", "Refresher Orb"],
      ["Tarak's Triune Orb", "Sol Apex Mirror"],
    ),
    "Keeper of the Light": profile(
      "Line up Illuminate and use Chakra Magic to sustain the team.",
      ["cycle", "spell", "team", "reach", "heal"],
      ["Octarine Core", "Spell Prism", "Telescope"],
      ["Celestial Saddle", "Prayer Beads"],
    ),
    Kez: profile(
      "Stack Kazurai Katana damage and stay in range with Falcon Rush.",
      ["damage", "attackDrain", "onHit", "agility", "movement"],
      ["Daedalus", "Satanic", "Battle Fury"],
      ["Resonant Uchigatana", "Kraw's Old Faithful"],
    ),
    Kunkka: profile(
      "Maximize Tidebringer hits and group targets with Torrent.",
      ["damage", "cycle", "strength", "control", "health"],
      ["Daedalus", "Octarine Core", "Watcher's Gaze"],
      ["Claddish Cutlass", "Captain's Wheel"],
    ),
    Largo: profile(
      "Sustain allies with Amphibian Rhapsody and control waves with Frogstomp.",
      ["team", "heal", "strength", "cycle", "health"],
      ["Guardian Greaves", "Giant's Ring", "Ristul's Devotion"],
      ["Stomping Metronome", "Frogling Flippers"],
    ),
    "Legion Commander": profile(
      "Trade hits with Moment of Courage and sustain allies with Press the Attack.",
      ["damage", "armor", "speed", "heal", "strength"],
      ["Assault Cuirass", "Daedalus", "Vermillion Robe"],
      ["Stonehall Gauntlet", "Commander's Warhorn"],
    ),
    Lina: profile(
      "Use repeated casts to fuel Fiery Soul and mix in attacks.",
      ["spell", "damage", "onHit", "cycle", "intelligence"],
      ["Octarine Core", "Parasma", "Mjollnir"],
      ["Dragon Wings", "Splintered Bolt"],
    ),
    Marci: profile(
      "Make each Unleash combo count and stay close with Rebound.",
      ["damage", "onHit", "attackDrain", "health", "movement"],
      ["Daedalus", "Mjollnir", "Satanic"],
      ["Tempest Wraps", "Springstep Boots"],
    ),
    Mars: profile(
      "Contain packs in Arena of Blood and scale God’s Rebuke hits.",
      ["damage", "armor", "control", "strength", "health"],
      ["Assault Cuirass", "Giant's Ring", "Vermillion Robe"],
      ["Legion Standard", "Total Rebuke"],
    ),
    Mirana: profile(
      "Amplify Celestial Quiver attacks during Leap and Solar Flare.",
      ["damage", "onHit", "speed", "agility", "movement"],
      ["Mjollnir", "Daedalus", "Butterfly"],
      ["Sunburst Quiver", "Moonstrider Saddle"],
    ),
    Muerta: profile(
      "Keep firing with Gunslinger during Pierce the Veil.",
      ["speed", "damage", "onHit", "spell", "intelligence"],
      ["Parasma", "Mjollnir", "Daedalus"],
      ["Deadeye Flintlocks", "Veilwalker's Shroud"],
    ),
    Oracle: profile(
      "Chain Purifying Flames with Fate’s Edict and protect allies with False Promise.",
      ["heal", "cycle", "reach", "team", "spell"],
      ["Octarine Core", "Caduceus", "Telescope"],
      ["Flameweaver's Spark", "Fatespinner's Threads"],
    ),
    Snapfire: profile(
      "Control waves with Scatterblast and Mortimer Kisses.",
      ["spell", "cycle", "control", "reach", "onHit"],
      ["Octarine Core", "Bloodstone", "Spell Prism"],
      ["Dragon Shells", "Autocannon"],
    ),
    Sniper: profile(
      "Maintain distance and scale Headshot attacks during Take Aim.",
      ["damage", "speed", "onHit", "reach", "agility"],
      ["Daedalus", "Mjollnir", "Hurricane Pike", "Ballista"],
      ["Drum Magazine", "Sawed-off Barrel"],
    ),
    "Spirit Breaker": profile(
      "Build speed for Charge of Darkness and keep Greater Bash triggering.",
      ["movement", "speed", "control", "strength", "health"],
      ["Minotaur Horn", "Assault Cuirass", "Slippers of the Abyss"],
      ["Heavy Dice", "Frenzied Whistle"],
    ),
    Techies: profile(
      "Repeat Sticky Bomb and layer Proximity Mines to clear packs.",
      ["spell", "cycle", "mana", "control", "intelligence"],
      ["Octarine Core", "Spell Prism", "Bloodstone"],
      ["Cluster Charge", "Spare Coil"],
    ),
    Timbersaw: profile(
      "Sustain Chakram damage while Timber Chain keeps you moving.",
      ["spell", "spellDrain", "mana", "cycle", "health"],
      ["Bloodstone", "Octarine Core", "Kaya and Sange"],
      ["Warped Saw", "Barbed Plate"],
    ),
    "Troll Warlord": profile(
      "Preserve Fervor stacks and turn Battle Trance into sustained damage.",
      ["damage", "onHit", "attackDrain", "agility", "speed"],
      ["Satanic", "Mjollnir", "Daedalus"],
      ["Rage Band", "Hypnotic Salts"],
    ),
    Ursa: profile(
      "Stack Fury Swipes quickly and stay on target through Enrage.",
      ["speed", "attackDrain", "damage", "movement", "agility"],
      ["Satanic", "Battle Fury", "Harpoon"],
      ["Bear Scout's Sash", "Dirty Claws"],
    ),
    Venomancer: profile(
      "Spread poison and debuffs through Plague Wards and Venomous Gale.",
      ["debuff", "spell", "cycle", "summon", "control"],
      ["Bloodstone", "Octarine Core", "Parasma"],
      ["Miasma Fang", "Nesting Urn"],
    ),
    "Void Spirit": profile(
      "Weave Astral Step attacks between Resonant Pulse and Dissimilate.",
      ["cycle", "spell", "damage", "onHit", "barrier"],
      ["Octarine Core", "Parasma", "Bloodstone"],
      ["Aether Echoes", "Dimensional Blade"],
    ),
    Windranger: profile(
      "Trigger attack effects repeatedly with Focus Fire.",
      ["onHit", "damage", "movement", "reach", "attackDrain"],
      ["Mjollnir", "Monkey King Bar", "Daedalus"],
      ["Scattering Prism", "Bladed Fletchettes"],
    ),
  }),
);

export function heroTargets(hero: string): readonly string[] {
  return plans.get(hero)?.equipment ?? [];
}
export function heroPriorities(hero: string): readonly string[] {
  return plans.get(hero)?.priorities ?? [];
}
export function focus(hero: string): string {
  return (
    plans.get(hero)?.focus ??
    "Balance damage with a way to survive the next fight."
  );
}

// Short, player-facing explanations for the function of each gear family.
// Keep the role distinct from the name. "Axe" and "Boomstick" are souvenirs.
type Card = { traits: Trait[]; reason: string };
const gear = new Map<string, Card>();
function equipment(names: string[], traits: Trait[], reason: string) {
  for (const name of names) gear.set(name, { traits, reason });
}
equipment(
  ["Daedalus", "Crystalys"],
  ["damage"],
  "Critical hits reward high attack damage and repeated attacks.",
);
equipment(
  ["Broadsword", "Demon Edge", "Sacred Relic", "Mithril Hammer"],
  ["damage"],
  "More attack damage improves each hit.",
);
equipment(
  ["Battle Fury"],
  ["damage", "mana"],
  "Melee cleave turns single-target damage into wave clear.",
);
equipment(
  ["Desolator", "Watcher's Gaze"],
  ["damage", "debuff"],
  "Armor reduction sets up your team’s physical damage.",
);
equipment(
  ["Penta-Edged Sword"],
  ["damage", "control"],
  "An empowered critical strike slows the target.",
);
equipment(
  ["Hyperstone", "Moon Shard"],
  ["speed"],
  "Attack faster to trigger hit effects more often.",
);
equipment(
  ["Mjollnir"],
  ["onHit", "speed"],
  "Fast attacks trigger more lightning across grouped enemies.",
);
equipment(
  ["Hydra's Breath"],
  ["onHit", "debuff"],
  "Attack poison scales with enemy health.",
);
equipment(
  ["Monkey King Bar"],
  ["onHit", "damage"],
  "Repeated attacks give more chances to pierce evasion.",
);
equipment(
  ["Mage Slayer", "Prince's Knife"],
  ["onHit", "debuff", "barrier"],
  "Attack enemies to reduce their spell damage.",
);
equipment(
  ["Eye of Skadi"],
  ["onHit", "control", "health"],
  "Attack slows help keep targets in range.",
);
equipment(
  ["Ballista", "Enchanted Quiver"],
  ["onHit", "reach"],
  "Empower ranged attacks from farther away.",
);
equipment(
  ["Dragon Lance", "Hurricane Pike"],
  ["reach", "agility"],
  "Keep ranged attacks going from a safer position.",
);
equipment(
  ["Falcon Blade"],
  ["damage", "mana", "health"],
  "Combines attack damage with mana regeneration and health.",
);
equipment(
  ["Bloodthorn"],
  ["onHit", "control"],
  "Focus attacks into the silence window.",
);
equipment(
  ["Butterfly", "Elven Tunic"],
  ["speed", "armor", "agility"],
  "Attack faster while evading some incoming attacks.",
);
equipment(
  ["Talisman of Evasion", "Pelt of the Old Wolf"],
  ["armor"],
  "Evasion helps against waves of attacks.",
);
equipment(
  ["Manta Style"],
  ["agility", "summon", "movement"],
  "Use illusions and a dispel to keep attacking.",
);
equipment(
  ["Sange and Yasha"],
  ["strength", "agility", "movement"],
  "Combines durability and mobility for extended fights.",
);
equipment(
  ["Yasha", "Wraith Band", "Eaglesong"],
  ["agility", "speed"],
  "Agility adds attack speed and armor.",
);
equipment(
  ["Yasha and Kaya"],
  ["agility", "spell", "movement"],
  "Supports a mix of spells and attacks.",
);
equipment(
  ["Trident"],
  ["strength", "agility", "spell"],
  "Adds attributes for a mixed attack and spell build.",
);
equipment(
  ["Mask of Madness", "Vindicator's Axe"],
  ["speed", "movement", "attackDrain"],
  "The active speeds up attacks but silences you.",
);
equipment(
  ["Slippers of the Abyss"],
  ["speed", "movement"],
  "Sprint through units while attacking faster.",
);
equipment(
  ["Paladin Sword", "Vampire Fangs", "Satanic"],
  ["attackDrain", "damage"],
  "Recover health by dealing attack damage.",
);
equipment(
  ["Harpoon"],
  ["damage", "movement"],
  "Close the gap to keep melee attacks connecting.",
);
equipment(["Broom Handle"], ["damage", "reach"], "Extend melee attack reach.");
equipment(
  ["Bloodstone"],
  ["spellDrain", "spell", "health"],
  "Spell lifesteal turns sustained spell damage into healing.",
);
equipment(
  ["Octarine Core"],
  ["cycle", "mana", "health"],
  "Shorter cooldowns and a larger mana pool support repeated casts.",
);
equipment(
  ["Spell Prism", "Quickening Charm"],
  ["cycle"],
  "Reduce the time between casts and item activations.",
);
equipment(
  ["Refresher Orb"],
  ["cycle"],
  "Save enough mana to cast your key abilities twice.",
);
equipment(
  ["Kaya", "Fairy's Trinket", "Timeless Relic"],
  ["spell"],
  "Strengthen your spell damage.",
);
equipment(
  ["Kaya and Sange"],
  ["spell", "strength", "health"],
  "Raise spell damage without giving up durability.",
);
equipment(
  ["Gleipnir"],
  ["control", "spell"],
  "Root packs to keep them inside your area spells.",
);
equipment(
  ["Starforge", "Meteor Hammer"],
  ["control", "spell"],
  "Channel a meteor onto enemies held in place.",
);
equipment(
  ["Parasma"],
  ["onHit", "intelligence", "debuff"],
  "Weave attacks into spell casts to reduce magic resistance.",
);
equipment(
  ["Dagon (level 5)", "Devil's Will"],
  ["spell"],
  "Use a targeted burst to finish a Captain.",
);
equipment(
  ["Ethereal Blade"],
  ["spell", "control"],
  "Set up spell burst while the target is ethereal.",
);
equipment(
  ["Caduceus"],
  ["team", "heal", "movement"],
  "Unit-target spells can empower allies or slow enemies.",
);
equipment(
  ["Phylactery", "Khanda"],
  ["spell", "damage"],
  "Add burst to single-target spells.",
);
equipment(
  ["Aether Lens", "Keen Optic"],
  ["reach", "mana"],
  "Cast targeted spells from a safer position.",
);
equipment(
  ["Telescope"],
  ["reach", "team"],
  "Provide cast range and ranged attack reach to nearby allies.",
);
equipment(
  [
    "Null Talisman",
    "Mystic Staff",
    "Mantle of Intelligence",
    "Staff of Wizardry",
  ],
  ["intelligence", "mana"],
  "Intelligence expands the mana pool for longer fights.",
);
equipment(
  ["Sage's Mask", "Perseverance", "Soul Ring"],
  ["mana"],
  "Helps fund your next round of spells.",
);
equipment(
  ["Vambrace", "Apex", "Ultimate Orb"],
  ["utility"],
  "Adds flexible attributes to the build.",
);
equipment(
  ["Bracer", "Ogre Axe", "Reaver", "Sange"],
  ["strength", "health"],
  "Strength gives you more health to survive burst damage.",
);
equipment(
  ["Giant's Ring"],
  ["strength", "health", "movement"],
  "Move through enemies to deal damage based on Strength.",
);
equipment(
  ["Havoc Hammer"],
  ["strength", "control"],
  "Pull nearby enemies together for a Strength-based hit.",
);
equipment(
  ["Ring of Health", "Ring of Tarrasque", "Fluffy Hat"],
  ["health"],
  "Add a buffer against incoming damage.",
);
equipment(
  ["Helm of Iron Will", "Ring of Protection", "Vanguard"],
  ["armor"],
  "Reduce pressure from incoming physical attacks.",
);
equipment(
  ["Assault Cuirass"],
  ["armor", "speed", "team"],
  "Armor and attack speed support sustained team fights.",
);
equipment(
  ["Buckler", "Crimson Guard"],
  ["armor", "team"],
  "Protect nearby allies from physical pressure.",
);
equipment(
  ["Vermillion Robe"],
  ["armor", "health", "team"],
  "More max health strengthens the group block and burst.",
);
equipment(
  ["Shiva's Guard"],
  ["armor", "control", "spell"],
  "Slow nearby packs and blunt their attacks.",
);
equipment(
  ["Radiance"],
  ["spell", "armor"],
  "Burn nearby enemies while fighting in the middle of a pack.",
);
equipment(
  ["Cloak", "Glimmer Cape"],
  ["barrier"],
  "Reduce incoming magic damage.",
);
equipment(
  ["Pipe of Insight", "Arcanist's Armor"],
  ["team", "barrier"],
  "Protect nearby allies against spell damage.",
);
equipment(
  ["Solar Crest", "Trickster Cloak"],
  ["team", "barrier", "armor"],
  "Shield a teammate during a burst of damage.",
);
equipment(
  ["Black King Bar", "Minotaur Horn"],
  ["barrier", "movement"],
  "Use debuff immunity to avoid interruption.",
);
equipment(
  ["Wand of the Brine"],
  ["team", "heal", "barrier"],
  "Give an ally time to recover inside a protective bubble.",
);
equipment(
  ["Guardian Greaves"],
  ["team", "heal", "mana"],
  "Restore health and mana to nearby allies.",
);
equipment(
  ["Ristul's Devotion"],
  ["team", "attackDrain", "spellDrain"],
  "Give nearby allies lifesteal for both attacks and spells.",
);
equipment(
  ["Vladmir's Offering"],
  ["team", "attackDrain", "armor"],
  "Help nearby allies recover from physical attacks.",
);
equipment(
  ["Boots of Bearing", "Boots of Bearing (Midway)"],
  ["movement", "team", "speed"],
  "Give nearby allies a burst of movement and attack speed.",
);
equipment(
  ["Boots of Speed", "Phase Boots", "Wind Lace"],
  ["movement"],
  "Stay mobile to dodge attacks and reposition.",
);
equipment(
  ["Power Treads", "Treads of Ermacor"],
  ["movement", "utility", "speed"],
  "Switch attributes to match the fight.",
);
equipment(
  ["Sabatons of Mordiggian"],
  ["movement", "strength", "damage"],
  "The active adds Strength and damage but drains health.",
);
equipment(
  ["Force Staff", "Force Boots"],
  ["movement", "team"],
  "Push yourself or an ally out of danger.",
);
equipment(
  ["Blink Dagger"],
  ["movement"],
  "Reposition quickly to start fights or dodge threats.",
);
equipment(
  ["Overwhelming Blink"],
  ["movement", "strength", "control"],
  "Initiate with a Strength-based hit.",
);
equipment(
  ["Swift Blink"],
  ["movement", "agility", "damage"],
  "Close the gap and follow with quick attacks.",
);
equipment(["Arcane Blink"], ["movement", "mana"], "Reposition between casts.");
equipment(
  ["Eul's Scepter of Divinity", "Wind Waker"],
  ["movement", "control"],
  "Use a cyclone to buy time or escape.",
);
equipment(
  ["Necronomicon (level 3)", "Book of the Dead"],
  ["summon"],
  "Add summoned units to fight alongside you.",
);
equipment(
  ["Aghanim's Scepter", "Aghanim's Shard"],
  ["utility"],
  "Check the exact ability upgrade on the shop card.",
);
equipment(
  ["Crella's Crozier"],
  ["health", "control"],
  "Ghost form protects against attacks but increases magic vulnerability.",
);
equipment(
  ["Chasm Stone", "Consecrated Wraps"],
  ["utility"],
  "An ingredient for a later upgrade.",
);
equipment(
  ["Unwavering Condition"],
  ["barrier"],
  "Raises magic resistance but limits maximum health.",
);
equipment(
  ["Extra life"],
  ["health"],
  "Adds a revive if the next fight goes wrong.",
);

// Additional Dota references include ingredients listed in Midway recipes.
// A manual offer is evidence of availability. The index alone is not.
equipment(
  ["Claymore", "Blades of Attack"],
  ["damage"],
  "Increase physical attack damage.",
);
equipment(
  ["Quarterstaff", "Oblivion Staff"],
  ["speed", "damage"],
  "Improve repeated attacks.",
);
equipment(
  ["Quelling Blade"],
  ["damage"],
  "Prioritize full equipment over a cheap farming tool.",
);
equipment(
  ["Chainmail", "Platemail", "Splintmail"],
  ["armor"],
  "Strengthen defenses against physical damage.",
);
equipment(
  ["Belt of Strength", "Gauntlets of Strength"],
  ["strength", "health"],
  "Strength gives you more health for extended fights.",
);
equipment(
  ["Slippers of Agility", "Band of Elvenskin", "Blade of Alacrity"],
  ["agility", "speed"],
  "Agility improves attack speed and armor.",
);
equipment(
  ["Robe of the Magi"],
  ["intelligence", "mana"],
  "Intelligence helps sustain repeated casts.",
);
equipment(
  ["Circlet", "Diadem", "Crown", "Iron Branch"],
  ["utility"],
  "A general attribute boost for future upgrades.",
);
equipment(
  ["Blitz Knuckles", "Gloves of Haste"],
  ["speed"],
  "Trigger attack effects more frequently.",
);
equipment(
  ["Morbid Mask"],
  ["attackDrain"],
  "Recover health through physical attack damage.",
);
equipment(
  ["Voodoo Mask"],
  ["spellDrain"],
  "Spell lifesteal supports a sustained caster.",
);
equipment(
  ["Ring of Regen", "Vitality Booster", "Heart of Tarrasque"],
  ["health"],
  "Build up your health for longer fights.",
);
equipment(
  ["Shawl", "Hood of Defiance", "Eternal Shroud"],
  ["barrier"],
  "Help absorb incoming magic damage.",
);
equipment(
  ["Tranquil Boots"],
  ["movement", "health"],
  "Combine movement speed with health regeneration.",
);
equipment(
  ["Arcane Boots", "Ring of Basilius"],
  ["team", "mana"],
  "Help nearby allies sustain their mana.",
);
equipment(
  ["Boots of Travel", "Boots of Travel 2"],
  ["movement"],
  "Mainly a mobility purchase here.",
);
equipment(
  ["Mekansm", "Holy Locket", "Headdress"],
  ["team", "heal"],
  "Help allies recover health.",
);
equipment(
  ["Drum of Endurance"],
  ["team", "movement", "speed"],
  "Boost team movement and attack speed.",
);
equipment(
  ["Soul Booster", "Point Booster"],
  ["health", "mana"],
  "Expand your health and mana reserves.",
);
equipment(
  ["Void Stone", "Tiara of Selemene", "Energy Booster"],
  ["mana"],
  "Help fund repeated spells.",
);
equipment(
  ["Veil of Discord"],
  ["debuff", "spell"],
  "Weaken enemy defenses against spells.",
);
equipment(
  ["Witch Blade"],
  ["intelligence", "onHit", "debuff"],
  "Scale attack poison with Intelligence.",
);
equipment(
  ["Maelstrom"],
  ["onHit", "speed"],
  "Fast attacks give chain lightning more chances to trigger.",
);
equipment(
  ["Javelin"],
  ["onHit"],
  "Repeated attacks give more chances for a bonus hit.",
);
equipment(
  ["Specialist's Array"],
  ["damage", "reach"],
  "Split shots depend on ranged attacks.",
);
equipment(
  ["Orchid Malevolence"],
  ["control", "debuff"],
  "Focus damage during the silence.",
);
equipment(
  ["Echo Sabre"],
  ["damage", "onHit"],
  "Follow a melee hit with a second strike.",
);
equipment(
  ["Armlet of Mordiggian"],
  ["strength", "damage"],
  "Gain damage while active at the cost of health.",
);
equipment(
  ["Rod of Atos", "Scythe of Vyse"],
  ["control", "intelligence"],
  "Control a priority target before your next cast.",
);
equipment(
  ["Orb of Frost", "Orb of Blight", "Orb of Venom", "Orb of Corrosion"],
  ["debuff", "onHit"],
  "Apply a debuff through attacks.",
);
equipment(
  ["Pavise"],
  ["team", "barrier"],
  "Shield an ally from physical damage.",
);
equipment(
  ["Shadow Amulet", "Ghost Scepter"],
  ["utility"],
  "Situational protection when you can pause attacking.",
);
equipment(["Necronomicon"], ["summon"], "Add summoned allies.");
equipment(["Dagon"], ["spell"], "Use a targeted burst to finish an enemy.");
equipment(
  ["Blade Mail"],
  ["armor", "damage"],
  "Return damage when enemies focus you.",
);
equipment(
  ["Abyssal Blade", "Skull Basher"],
  ["control", "onHit"],
  "Repeated attacks offer more chances to bash.",
);

// Tags describe what a souvenir benefits from as well as what it grants.
// They are hints for a plan, not assertions about hidden proc mechanics.
const relics = new Map<string, Trait[]>();
function relic(tags: Trait[], ...names: string[]) {
  for (const name of names) relics.set(name, tags);
}
relic(
  ["damage", "speed"],
  "Drum Magazine",
  "Gatling Core",
  "Sharp Shredders",
  "Scattering Prism",
  "Side Gunner",
  "Springstep Boots",
  "Rage Band",
);
relic(
  ["damage", "onHit"],
  "Berserker's Kit",
  "Bladed Fletchettes",
  "Brightest Core",
  "Dimensional Blade",
  "Flightless Tachi",
  "Napalm Array",
  "Nightsilver Glaive",
  "Seed Repeater",
  "Spread Shooter",
  "Stonehall Gauntlet",
  "Trick Hatchets",
  "Smoldering Soul",
  "Aziyog Scythe",
);
relic(
  ["damage", "speed", "reach"],
  "Double Bubble",
  "Slyrak's Heart",
  "Sawed-off Barrel",
);
relic(
  ["damage", "attackDrain"],
  "Adept's Talon",
  "Jaw of the Vile",
  "Kraw's Old Faithful",
  "Nothl Sigil",
  "Hypnotic Salts",
  "Veilwalker's Shroud",
);
relic(["damage", "strength"], "Admiral's Cutlass", "Old Pebble");
relic(
  ["damage", "control"],
  "Axe",
  "Legion Standard",
  "Shodo Tanto",
  "Snowball from Cobalt",
);
relic(["damage", "cycle"], "Resonant Uchigatana", "Total Rebuke");
relic(["damage", "heal"], "Paragon's Hammer", "Sunward Armor");
relic(["damage", "speed", "heal"], "Solar Battery");
relic(["damage", "movement"], "Claddish Cutlass", "Trample Claws");
relic(["damage", "agility"], "Yurnero's Katana");
relic(["team", "onHit"], "Sunburst Quiver");
relic(
  ["speed", "onHit", "spell"],
  "Blastfire Wraith",
  "Deadeye Flintlocks",
  "Gaster's Focusing Lens",
);
relic(["speed", "onHit", "intelligence"], "Olympian Gauntlets");
relic(["speed", "movement"], "Zaru'Kina Cape", "Planeshifting Gauntlets");
relic(["speed", "barrier"], "Bronze Legion Emblem", "Reverberating Gloves");
relic(["speed", "debuff"], "Hexbloom Orchid", "Serpent Locket");
relic(["onHit", "agility"], "Azwraith's Spear");
relic(["onHit", "strength", "summon"], "Gummy Vitamin");
relic(["onHit", "mana"], "Lightning General's Hat");
relic(["damage", "intelligence"], "Quantum Knuckles");
relic(
  ["cycle", "spell"],
  "Aggron's Lucky Tibia",
  "Arctic Coat",
  "Autocannon",
  "Aviator's Radio",
  "Bandit's Net",
  "Cluster Charge",
  "Flux Capacitor",
  "Rampage Paws",
  "Rocket Rig",
  "Splintered Bolt",
  "Squirrel Scope",
  "Starcaller's Sight",
  "Tarak's Triune Orb",
  "Warped Saw",
  "Wingman's Badge",
  "Swan Song Score",
  "Wheel of Fortune",
  "Behemoth's Sinew",
  "Moonlit Fletching",
  "Training Scope",
);
relic(
  ["cycle", "control"],
  "Buluphont's Aureal Halo",
  "Captain's Wheel",
  "Colosseum",
  "Dragon Shells",
  "Flak Bombs",
  "Porter's Gauntlets",
  "Restless Round",
  "Revenant Charm",
  "Tiny Boat",
  "Spare Coil",
  "Sadron's Fourfold Splinter",
  "Boomstick",
);
relic(
  ["spell", "movement"],
  "Aether Echoes",
  "Bombastic Ordnance",
  "Dragon Wings",
  "Sea Legs",
  "Sol Apex Mirror",
  "Whirlwind Rig",
  "Wizard's Staff",
  "Xin's Flame",
);
relic(
  ["spell", "control"],
  "Engorger's Orb",
  "Ishkafel's Kaleidoscope",
  "Grand Magus Staff",
  "Nishai Totem",
);
relic(["spell", "spellDrain"], "Dirty Claws");
relic(["spell", "mana"], "Chilling Cane", "Raging Rotor");
relic(
  ["spell", "intelligence"],
  "Staff of the Scion",
  "Keen Beacon",
  "Frostburn Skull",
);
relic(["spell", "armor"], "Barbed Plate", "Rizzrak's Saw");
relic(["spell", "strength"], "Frogling Flippers", "Slom Whistle");
relic(
  ["spell", "debuff"],
  "Miasma Fang",
  "Ultimyr Hellchains",
  "King's Pincer",
  "Sunbreeze Twine",
  "Explosive Boots",
);
relic(
  ["health", "strength"],
  "Bottomless Gullet",
  "Veil of Avernus",
  "Phoenix Ash",
  "Strygwyr's Tooth",
);
relic(
  ["health", "armor"],
  "Rigwarl's Backplate",
  "Bloody Banner",
  "Fishing Pole",
);
relic(["health", "movement"], "Oyo Malt Draught", "Claszureme Cloak");
relic(["health", "debuff"], "Spiteblood Gland");
relic(
  ["movement", "control"],
  "Imperator's Regalia",
  "Frenzied Whistle",
  "Unicycle",
  "Loomkeeper's Chausses",
);
relic(["movement", "agility"], "Spectral Prowlers");
relic(["movement", "onHit"], "Conifer Caltrops");
relic(["movement", "cycle"], "Tempest Wraps", "Shadowhawk's Charm");
relic(
  ["team", "cycle"],
  "Prayer Beads",
  "False Prophet's Manuscripts",
  "Stomping Metronome",
);
relic(
  ["team", "heal"],
  "Bloody Stew",
  "Calming Mask",
  "Curse Whistle",
  "Frogling Bell",
  "Gravedigger's Cloak",
  "Shadow Priest's Chasuble",
  "Fundamental Threads",
  "Medic Spring",
  "Miniature Igloo",
  "Rift Aid Kit",
  "Sugarsnaps",
  "Flameweaver's Spark",
);
relic(
  ["team", "barrier"],
  "Dezun Charm",
  "Frosty Locket",
  "Lifeline Chain",
  "Royal Escort Sash",
  "Sanctified Shroud",
  "Fatespinner's Threads",
  "Moonstrider Saddle",
);
relic(["team", "movement"], "Celestial Saddle", "Damathryx' Belt");
relic(
  ["heal", "spell"],
  "Circlet of the Omniscience",
  "Bright Feather",
  "Gleaming Hammer",
);
relic(["heal", "health"], "Pyrebrand");
relic(["heal", "control", "speed"], "Heavy Dice");
relic(["barrier", "mana", "intelligence"], "Gorgon's Gem");
relic(["barrier", "intelligence"], "Stormcrafter's Armor");
relic(["strength", "onHit"], "Nothl Spear");
relic(
  ["summon", "spell"],
  "Bloated Bilesac",
  "Fertile Wraps",
  "Nesting Urn",
  "Voodoo Staff",
);
relic(
  ["summon", "damage"],
  "Attunement Core",
  "Commander's Warhorn",
  "Bear Scout's Sash",
);
relic(["summon", "cycle"], "Pocket Mirror");
relic(
  ["summon"],
  "Aiushtha's Pendant",
  "Chaotic Sacrifice",
  "Skeletal Grimoire",
);
relic(["spell", "team"], "Pulsar Explosion");
relic(
  ["utility"],
  "Razzil's Midas Tonic",
  "Shopkeeper's Favor",
  "Rune Cache",
  "Ball of Light",
  "Executioner's Whetstone",
);

type Combo = { withName: string; reason: string };
const combos = new Map<string, Combo[]>();
function pair(a: string, b: string, reason: string) {
  for (const [name, withName] of [
    [a, b],
    [b, a],
  ]) {
    const links = combos.get(name) ?? [];
    links.push({ withName, reason });
    combos.set(name, links);
  }
}
export function pairReason(a: string, b: string) {
  return combos.get(a)?.find((x) => x.withName === b)?.reason;
}
pair(
  "Spell Prism",
  "Octarine Core",
  "Their cooldown reductions stack in Midway.",
);
pair(
  "Warped Saw",
  "Bloodstone",
  "Two Chakrams give you more chances to recover through spell lifesteal.",
);
pair(
  "Warped Saw",
  "Gorgon's Gem",
  "A second Chakram helps refill the mana barrier with spell damage.",
);
pair(
  "Gorgon's Gem",
  "Frostburn Skull",
  "Converted Intelligence strengthens the Frostbite damage.",
);
pair(
  "Gorgon's Gem",
  "Staff of the Scion",
  "Converted Intelligence strengthens the automatic bolts.",
);
pair(
  "Gorgon's Gem",
  "Octarine Core",
  "Extra mana increases the size of the mana barrier.",
);
pair(
  "Fertile Wraps",
  "Bloated Bilesac",
  "Grasp kills can spawn more Horrors to explode on death.",
);
pair(
  "Blastfire Wraith",
  "Double Bubble",
  "Stacking attack speed helps trigger Spark Wraith more often.",
);
pair(
  "Gleaming Hammer",
  "Pulsar Explosion",
  "Both build on Solar Guardian and Celestial Hammer.",
);
pair(
  "Sunward Armor",
  "Solar Battery",
  "More attacks accelerate Luminosity charges for the extra smash.",
);
pair(
  "Conifer Caltrops",
  "Bandit's Net",
  "Scurry plants trees that become Bushwhack mines.",
);
pair(
  "Seed Repeater",
  "Moon Shard",
  "Faster attacks give more chances to trigger Acorn Shot.",
);
pair(
  "Frogling Flippers",
  "Stomping Metronome",
  "On-beat Frogstomps gain a reason to stack Strength.",
);
pair(
  "Frogling Flippers",
  "Bottomless Gullet",
  "Catchy Lick kills build permanent Strength for Frogstomp.",
);
pair(
  "Reverberating Gloves",
  "Dimensional Blade",
  "The barrier helps you land the three follow-up attacks faster.",
);
pair(
  "Dirty Claws",
  "Rampage Paws",
  "Enrage repeats Earthshock, which applies Fury Swipes and heals.",
);
pair(
  "Dirty Claws",
  "Bear Scout's Sash",
  "The cubs stack Fury Swipes for Earthshock.",
);
pair(
  "Lifeline Chain",
  "Whirlwind Rig",
  "Timber Chain now gives a barrier and triggers Whirling Death.",
);
pair(
  "Autocannon",
  "Dragon Shells",
  "Both upgrades focus damage on Scatterblast and Mortimer Kisses.",
);
pair(
  "Deadeye Flintlocks",
  "Restless Round",
  "Dead Shots from Gunslinger can set up more revenants.",
);
pair(
  "Captain's Wheel",
  "Tiny Boat",
  "Both improve the Torrent and Ghostship sequence.",
);
pair(
  "Springstep Boots",
  "Tempest Wraps",
  "Rebound extends active Unleash for more Fury combos.",
);
pair(
  "Miasma Fang",
  "Ultimyr Hellchains",
  "Venomous Gale can link packs for shared damage.",
);
pair(
  "Frenzied Whistle",
  "Heavy Dice",
  "Chain charges bring more chances to heal through Greater Bash.",
);
pair(
  "Gatling Core",
  "Drum Magazine",
  "Stationary Take Aim attacks build both attack speed bonuses.",
);
pair(
  "Dragon Wings",
  "Brightest Core",
  "The added Light Strike Arrays complement the fireball upgrade.",
);
pair(
  "Bloody Banner",
  "Rizzrak's Saw",
  "Taunts invite hits that build armor for the saw.",
);
pair(
  "Napalm Array",
  "Daedalus",
  "Flak Cannon’s fire scales with attack damage.",
);
pair(
  "Spell Prism",
  "Voodoo Staff",
  "More frequent ultimate casts can help trigger the ward when ready.",
);

pair(
  "Assault Cuirass",
  "Rizzrak's Saw",
  "The extra armor helps the saw hit harder.",
);
pair(
  "Moon Shard",
  "Blastfire Wraith",
  "Faster attacks launch Spark Wraiths sooner.",
);
pair("Moon Shard", "Flightless Tachi", "Repeated hits layer more bleeding.");
pair(
  "Moon Shard",
  "Stonehall Gauntlet",
  "More attacks mean more chances to trigger Moment of Courage.",
);
pair(
  "Moon Shard",
  "Yurnero's Katana",
  "Faster attacks help land critical hits between Swiftslashes.",
);
pair(
  "Solar Battery",
  "Daedalus",
  "Both prioritize stronger attacks during Luminosity.",
);
pair(
  "Solar Battery",
  "Moon Shard",
  "Faster attacks build Luminosity charges quickly.",
);
pair(
  "Giant's Ring",
  "Frogling Flippers",
  "The added Strength improves Frogstomp damage.",
);
pair(
  "Octarine Core",
  "Training Scope",
  "Shorter cooldowns help you attempt more Captain finishes.",
);
pair(
  "Mjollnir",
  "Spread Shooter",
  "Both build on your multi-target attack plan.",
);
pair(
  "Mjollnir",
  "Scattering Prism",
  "Lean into repeated attacks against groups.",
);
pair(
  "Stomping Metronome",
  "Frogling Bell",
  "Your songs and summoned Froglings both support nearby allies.",
);
pair(
  "Moon Shard",
  "Gatling Core",
  "Faster initial shots build stacks sooner while stationary.",
);
pair(
  "Satanic",
  "Daedalus",
  "Higher physical damage improves your attack lifesteal.",
);
pair(
  "Guardian Greaves",
  "Fundamental Threads",
  "Health and mana restoration can be shared with a tethered ally.",
);
pair(
  "Wand of the Brine",
  "Circlet of the Omniscience",
  "The healing bubble can power damage near the ally.",
);
pair(
  "Timeless Relic",
  "Warped Saw",
  "Both emphasize sustained spell damage from Chakram.",
);

// Highlight the mechanic that matters after the unlock. Many of the
// bundled tooltips open with only a level-one availability notice.
const highlights = new Map(
  Object.entries({
    "Aether Echoes":
      "Teleports leave pulling remnants at both ends. Learn Aether Remnant first.",
    "Arctic Coat":
      "Steer Freezing Field from a distance while Crystal Maiden stays put.",
    "Attunement Core": "The double lasts longer and loses its usual penalties.",
    Autocannon:
      "Mortimer Kisses repeatedly fires Scatterblast at a nearby enemy.",
    "Aviator's Radio": "Homing Missile calls a strike on impact.",
    "Barbed Plate":
      "Stack Reactive Armor to surround yourself with miniature Chakrams.",
    "Bombastic Ordnance":
      "Step onto a mine to launch forward and knock enemies away.",
    "Captain's Wheel": "Ghostship showers its crash site with Torrents.",
    "Commander's Warhorn":
      "Invulnerable troopers fight for your team inside the arena.",
    "Dimensional Blade":
      "Follow Astral Step with cleaving attacks that mark enemies.",
    "Dragon Shells":
      "Gain another Scatterblast charge and leave enemies burning.",
    "Engorger's Orb": "Nearby kills extend The Howling Mass and grow its area.",
    "False Prophet's Manuscripts":
      "False Promise leaves a stage-long boost to movement and damage.",
    "Hypnotic Salts":
      "Kills extend Battle Trance, especially against Captains and bosses.",
    "Kraw's Old Faithful":
      "Grappling Claw leaves a line of images that perform Raptor Dance.",
    "Nothl Sigil": "Keep the projection attacking to heal Dazzle’s body.",
    "Planeshifting Gauntlets":
      "Attack faster in ethereal form after Nether Strike.",
    "Pocket Mirror":
      "Repeated spell casts create more Wall of Replica illusions.",
    "Rampage Paws":
      "Enrage releases repeated Earthshocks at no extra mana cost.",
    "Shadowhawk's Charm":
      "Share Raven’s Veil with allies and shorten cooldowns by triggering marks.",
    "Spiteblood Gland":
      "Heavy incoming damage spreads plague. Plagued enemies deal less damage to you.",
    "Splintered Bolt": "Extra Laguna Blade bolts can focus a lone target.",
    "Springstep Boots":
      "Rebound grants a Fury combo or extends an active Unleash.",
    "Squirrel Scope":
      "Finishing Captains with Sharpshooter builds permanent spell amplification.",
    "Stomping Metronome":
      "Play songs on the beat to send out extra Frogstomps.",
    "Sunburst Quiver":
      "Solar Flare shares some of Celestial Quiver’s bonuses with allies.",
    "Tempest Wraps":
      "Finish Fury combos to gain speed and shorten other cooldowns.",
    "Tiny Boat": "Torrent calls a small Ghostship that also gives allies Rum.",
    "Training Scope":
      "Use Assassinate to finish Captains for permanent damage and agility.",
    "Veilwalker's Shroud":
      "Kills extend Pierce the Veil, keeping Muerta mobile and firing.",
    "Warped Saw":
      "A second independent Chakram helps cover more enemies at once.",
    "Wingman's Badge":
      "Each Call Down strike summons wingmen that fire Rocket Barrage.",
    "Bottomless Gullet":
      "Finish targets with Catchy Lick for a barrier and permanent Strength.",
    "Frenzied Whistle":
      "Charge chains toward distant enemies as long as you have the mana.",
    "Hexbloom Orchid":
      "Attacks on poisoned targets can spread Poison Touch and reapply Weave.",
    "Napalm Array":
      "Your first Flak Cannon volley leaves damaging fire trails.",
    "Nesting Urn":
      "Casting Plague Ward merges nearby wards into a stronger one.",
    "Old Pebble":
      "Trade attack speed for lasting damage, armor and movement each stage.",
    "Rizzrak's Saw":
      "Taking hits builds armor, which strengthens the saw triggered by spells.",
    "Stormcrafter's Armor":
      "Heavy hits trigger a knockback and a brief window of invulnerability.",
    "Chaotic Sacrifice":
      "Summon a golem at stage start and when someone on the team dies.",
    "Phoenix Ash": "Protect the sun to revive with abilities refreshed.",
    "Gorgon's Gem":
      "Base Strength converts into Intelligence, and your mana becomes a barrier.",
    "Gatling Core":
      "Keep attacking from one spot to stack speed. Moving resets the stacks.",
    "Flightless Tachi": "Frequent attacks stack more bleeding on the target.",
    "Bear Scout's Sash":
      "Summoned cubs help stack Fury Swipes on nearby enemies.",
    "Aggron's Lucky Tibia":
      "Repeated ability casts give you more chances for a free refresh.",
    "Veil of Avernus":
      "Gain a recurring barrier and strong dispel. The barrier costs max health.",
  }),
);

function card(entry: StrategyEntry): Card | undefined {
  if (entry.kind === "item") return gear.get(entry.name);
  if (entry.kind === "souvenir") {
    const traits = relics.get(entry.name);
    if (traits)
      return {
        traits,
        reason:
          highlights.get(entry.name) ??
          entry.description?.split(/(?<=[.!?])\s+/)[0] ??
          "Check its trigger against your current build.",
      };
  }
}
const melee = new Set([
  "Troll Warlord",
  "Kunkka",
  "Ursa",
  "Kez",
  "Legion Commander",
  "Marci",
  "Dawnbreaker",
  "Void Spirit",
  "Mars",
  "Largo",
  "Axe",
  "Timbersaw",
  "Spirit Breaker",
  "Dark Seer",
]);
export const boots = new Set([
  "Boots of Travel",
  "Boots of Travel 2",
  "Arcane Boots",
  "Tranquil Boots",
  "Boots of Speed",
  "Boots of Bearing",
  "Boots of Bearing (Midway)",
  "Slippers of the Abyss",
  "Phase Boots",
  "Force Boots",
  "Guardian Greaves",
  "Treads of Ermacor",
  "Sabatons of Mordiggian",
  "Power Treads",
]);
// Deliberately conservative. Buying an additional copy can be reasonable in
// some recipes, but this planner values unique effects, not spare ingredients.
function result(score: number, ...reasons: string[]) {
  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    reasons: [...new Set(reasons.filter(Boolean))].slice(0, 2),
  };
}
function ingredient(part: StrategyEntry, complete: StrategyEntry) {
  return (
    part.kind === "item" &&
    complete.kind === "item" &&
    fullRecipes[complete.key]?.some((route) => route.includes(part.key))
  );
}
export function traitsOf(entry:StrategyEntry):readonly string[]{return card(entry)?.traits??[]}
export function rate(
  hero: string,
  entry: StrategyEntry,
  owned: readonly StrategyEntry[],
) {
  const plan = plans.get(hero);
  if (!plan) return result(0, "Select a Midway hero first.");
  const { name, kind } = entry;
  if (isInventoryOnly(entry))
    return result(
      0,
      "Track this in your inventory. It is excluded from shop recommendations.",
    );
  if (kind === "hero" || entry.category === "Recipe")
    return result(0, "Choose a complete offer.");
  if (entry.hero && entry.hero !== hero)
    return result(0, "This upgrade belongs to " + entry.hero + ".");
  if (name === "Extra life")
    return result(60, "Adds a revive if the next fight goes wrong.");
  if (name === "Black King Bar")
    return result(0, "Your group gets little value from BKB in Midway. Look for Eul’s or magic resistance.");
  const build = owned.filter((o) => !isInventoryOnly(o));
  if (build.some((other) => other.kind === kind && other.key === entry.key))
    return result(0, "Already in your build.");
  const matched = card(entry);
  if (!matched) {
    if (kind === "ability" && entry.hero === hero)
      return result(
        50,
        "Check the offered upgrade to " + name + " against your build.",
      );
    return result(
      25,
      "No verified Midway role for this offer. Check its tooltip.",
    );
  }
  const relic = kind === "souvenir";
  // Several effects can cover a role. Keep the same explanations and
  // overlap penalties regardless of the order the player entered them.
  build.sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key),
  );
  const items = build.filter((o) => o.kind === "item");
  const names = new Set(build.map((o) => o.name));
  const entries = build.map((o) => ({
    entry: o,
    traits: card(o)?.traits ?? [],
  }));
  const has = (tag: Trait) => matched.traits.includes(tag);
  const likes = (tag: Trait) => plan.priorities.includes(tag);
  const held = (tag: Trait) =>
    entries.find((o) => o.traits.includes(tag))?.entry;
  const upgrade = items.find((o) => ingredient(o, entry));
  const reverse = items.find((o) => ingredient(entry, o));
  if (reverse)
    return result(18, "You already have the upgrade, " + reverse.name + ".");
  if (boots.has(name) && !upgrade && items.some((o) => boots.has(o.name)))
    return result(
      29,
      "Your boots already cover movement speed. Compare the secondary effects.",
    );
  if (
    (name === "Gorgon's Gem" && names.has("Nothl Spear")) ||
    (name === "Nothl Spear" && names.has("Gorgon's Gem"))
  ) {
    return result(0, "Nothl Spear removes the mana needed for Gorgon’s Gem.");
  }
  if (
    (name === "Lightning General's Hat" ||
      name === "Sage's Mask" ||
      name === "Soul Ring") &&
    names.has("Nothl Spear")
  )
    return result(8, "Nothl Spear removes your mana pool.");
  if (name === "Nothl Spear") {
    return result(
      likes("strength") && likes("damage") ? 55 : 23,
      "Spells cost health instead of mana. Only pick with enough healing.",
    );
  }
  if (name === "Shopkeeper's Favor")
    return result(
      63,
      "Free rerolls are valuable if you have more shops ahead.",
    );
  if (name === "Razzil's Midas Tonic")
    return result(59, "Take this early to earn gold over many waves.");
  if (name === "Unwavering Condition")
    return result(
      24,
      "The magic resistance comes with a maximum health limit.",
    );
  if (name === "Aziyog Scythe" && !melee.has(hero))
    return result(22, "The cleave needs melee attacks.");
  if (
    name === "Specialist's Array" &&
    melee.has(hero) &&
    hero !== "Troll Warlord"
  )
    return result(20, "Split shots require ranged attacks.");
  if ((name === "Battle Fury" || name === "Echo Sabre") && !melee.has(hero))
    return result(25, "This passive needs melee attacks.");

  const core = plan.equipment.includes(name) || plan.signatures.includes(name);
  const primary = plan.priorities.slice(0, 2).some(has);
  const matches = matched.traits.filter(likes).length;
  const dedicated = entry.hero === hero;
  const pool = entry.pool?.includes(hero) === true;
  let score = relic ? 42 : entry.category === "Component" ? 26 : 32;
  if (pool) score += 5;
  if (dedicated) score += 12;
  if (core) score += 12;
  score += primary ? 19 : matches ? 13 : 0;
  score += Math.max(0, matches - 1) * 4;
  const attacking = likes("damage") || likes("speed") || likes("onHit");
  const casting = likes("spell") || likes("cycle");
  // Reprioritize a build when a souvenir enables a different route.
  const attackPivot = entries.find(
    ({ entry, traits }) =>
      entry.kind === "souvenir" && traits.includes("onHit"),
  );
  const spellPivot = entries.find(
    ({ entry, traits }) =>
      entry.kind === "souvenir" && traits.includes("spell"),
  );
  const guard = has("armor") || has("barrier") || has("health");
  const recovery =
    has("heal") ||
    (has("spellDrain") && casting) ||
    (has("attackDrain") && attacking);
  const offense = has("spell") || has("damage") || has("onHit");
  let why = "";
  function bonus(value: number, reason: string) {
    score += value;
    if (!why) why = reason;
  }
  const combo = combos.get(name)?.find((c) => names.has(c.withName));
  if (combo) bonus(21, combo.withName + " pairs well here. " + combo.reason);

  if (relic && name === "Phoenix Ash")
    bonus(
      20,
      "Backup revive if the sun survives. It can trigger once per stage.",
    );
  if (name === "Gorgon's Gem" && !combo) {
    if (likes("strength"))
      bonus(
        -17,
        "Converting base Strength costs durability and weakens Strength scaling.",
      );
    else if (casting)
      bonus(
        13,
        "Spell damage refills the mana barrier. Watch the loss of base Strength.",
      );
  }
  if (
    !combo &&
    !relic &&
    !attacking &&
    attackPivot &&
    (has("damage") || has("speed") || has("onHit"))
  )
    bonus(
      21,
      "Follow the attack route opened by " + attackPivot.entry.name + ".",
    );
  if (
    !combo &&
    !relic &&
    !casting &&
    spellPivot &&
    (has("cycle") || has("spell") || has("spellDrain"))
  )
    bonus(
      21,
      "Follow the spell route opened by " + spellPivot.entry.name + ".",
    );
  if (name === "Old Pebble" && likes("speed"))
    bonus(-15, "The permanent attack speed tradeoff hurts this build.");
  if (name === "Calming Mask" && attacking)
    bonus(-9, "Standing still without attacking costs damage uptime.");
  if (name === "Gatling Core" && likes("movement"))
    bonus(-12, "Moving often removes the attack speed stacks.");
  if (name === "Aghanim's Scepter" || name === "Aghanim's Shard")
    return result(52, matched.reason);
  if (
    !relic &&
    !upgrade &&
    !combo &&
    (has("cycle") || has("reach") || has("attackDrain") || has("spellDrain"))
  ) {
    const overlap = matched.traits.find(
      (t) =>
        ["cycle", "reach", "spellDrain", "attackDrain"].includes(t) &&
        held(t)?.kind === "item",
    );
    if (overlap)
      bonus(
        -9,
        "Your " + held(overlap)!.name + " already covers a similar role.",
      );
  }
  const attackEngine = held("speed") ?? held("onHit");
  const casterEngine = held("spell") ?? held("debuff");
  if (!combo) {
    if (
      (has("onHit") || has("damage")) &&
      attackEngine &&
      (attacking || attackEngine.kind === "souvenir")
    )
      bonus(9, "Builds on the attack investment in " + attackEngine.name + ".");
    else if (has("speed") && held("onHit"))
      bonus(12, "More attacks help trigger " + held("onHit")!.name + ".");
    else if (
      (has("cycle") || has("spellDrain")) &&
      casterEngine &&
      (casting || casterEngine.kind === "souvenir")
    )
      bonus(
        10,
        "Supports repeated spell damage alongside " + casterEngine.name + ".",
      );
    else if (has("spell") && held("cycle"))
      bonus(
        9,
        "Strengthens the spell plan behind " + held("cycle")!.name + ".",
      );
    else if (has("debuff") && names.has("Ultimyr Hellchains"))
      bonus(12, "Debuffs help spread the bonds from Ultimyr Hellchains.");
    else if (has("heal") && names.has("Circlet of the Omniscience"))
      bonus(15, "Healing fuels Circlet of the Omniscience.");
    else if (name === "Circlet of the Omniscience" && held("heal"))
      bonus(
        13,
        "Healing from " + held("heal")!.name + " can feed nearby damage.",
      );
  }
  const defended = held("armor") || held("health") || held("barrier");
  const sustained =
    held("heal") ||
    (casting && held("spellDrain")) ||
    (attacking && held("attackDrain"));
  if (recovery && !sustained)
    bonus(
      build.length >= 2 ? 15 : 6,
      "Adds a way to recover health during fights.",
    );
  if (guard && !defended && !relic)
    bonus(
      build.length >= 2 ? 14 : 5,
      "Adds protection your selected gear lacks.",
    );
  if (
    offense &&
    items.length >= 2 &&
    !held("damage") &&
    !held("spell") &&
    !held("onHit")
  )
    bonus(12, "Your build has room for more damage.");
  if (!matches && !core && !relic && !upgrade && !guard && !recovery && !why)
    score -= 7;
  const effect =
    matched.reason.length <= 170
      ? matched.reason
      : "Check the trigger and conditions on the souvenir.";
  const fit = core
    ? "A priority for " + hero + "’s default build."
    : dedicated
      ? "Upgrades " + hero + "’s own abilities."
      : pool
        ? "Listed in " + hero + "’s Midway pool."
        : "";
  return result(score, why || effect, why ? effect : fit);
}

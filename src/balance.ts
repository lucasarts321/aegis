import type { Entry } from "./reference";
/** A player's rule, not a finding: public games record no damage, so they
 * cannot show when a build deals too little of it. With two defensive items and
 * nothing that deals damage, one damage item comes before other gear. */
const defense = new Set(
  "aeon_disk assault black_king_bar blade_mail consecrated_wraps crimson_guard dc_arcanists_armor dc_trickster_cloak dc_vermillion_robe eternal_shroud glimmer_cape guardian_greaves heart lotus_orb mekansm pavise pelt_of_the_old_wolf pipe ristuls_devotion shivas_guard solar_crest sphere vanguard wand_of_the_brine wraith_pact".split(
    " ",
  ),
);
const attack = new Set(
  "abyssal_blade armlet basher berserkers_sabatons bfury bloodthorn butterfly dc_apex dc_elven_tunic dc_paladin_sword dc_penta_edged_sword dc_vindicators_axe desolator diffusal_blade disperser echo_sabre greater_crit harpoon invis_sword lesser_crit maelstrom mask_of_madness mjollnir monkey_king_bar nullifier rapier satanic silver_edge skadi watchers_gaze".split(
    " ",
  ),
);
const spell = new Set(
  "angels_demise bloodstone dagon dagon_2 dagon_3 dagon_4 dagon_5 dc_devils_will dc_khanda dc_spell_prism dc_timeless_relic devastator ethereal_blade gungir kaya kaya_and_sange meteor_hammer octarine_core orchid phylactery radiance starforge witch_blade yasha_and_kaya".split(
    " ",
  ),
);
// What each hero's players own at the last boss on Puppet King. Three in four
// or more carry an attack item here, and one in four or fewer there. The other
// heroes use both kinds.
const attackers = new Set([
  "Arc Warden",
  "Dawnbreaker",
  "Gyrocopter",
  "Hoodwink",
  "Kez",
  "Legion Commander",
  "Marci",
  "Mirana",
  "Muerta",
  "Snapfire",
  "Sniper",
  "Troll Warlord",
  "Ursa",
  "Windranger",
]);
const casters = new Set([
  "Bex & Bogg",
  "Crystal Maiden",
  "Dark Seer",
  "Dazzle",
  "Invoker",
  "Keeper of the Light",
  "Largo",
  "Oracle",
  "Techies",
  "Timbersaw",
  "Venomancer",
]);
const key = (e: Entry) => e.key.replace("dark_carnival_", "dc_");

/** Whether this item brings the damage a purely defensive build lacks. */
export function fillsDamage(hero: string, active: Entry[], item: Entry) {
  const own = active.map(key);
  return (
    own.filter((k) => defense.has(k)).length >= 2 &&
    !own.some((k) => attack.has(k) || spell.has(k)) &&
    ((attack.has(key(item)) && !casters.has(hero)) ||
      (spell.has(key(item)) && !attackers.has(hero)))
  );
}

//! Translate individual Midway replay participants into the same catalog labels
//! used by manual builds. The caller checks the event, victory, difficulty and
//! player slot. No arbitrary URLs, names, notes or player identities are copied.
use serde::{Deserialize, Serialize};
use serde_json::Value;
mod names;

#[derive(Clone, Default, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rewards {
    pub hero: Option<String>,
    pub items: Vec<String>,
    pub souvenirs: Vec<String>,
    pub opener: Option<String>,
    pub stats_on: Vec<String>,
    pub damage: Option<u64>,
    pub boss: Option<u64>,
    pub final_boss: Option<u64>,
}

const STATS: &str = "item_dark_carnival_affix_item_stat_bonus";
const COGLIACCI: &str = "npc_dota_boss_cogliacci";
const MAX_DAMAGE: u64 = 9_999_999_999;

fn add(output: &mut Vec<String>, name: &str) {
    if !output.iter().any(|s| s == name) {
        output.push(name.to_owned());
    }
}

// A duplicate active slot would make the assignment of its sockets ambiguous.
#[derive(Default)]
struct Equipment([Option<(&'static str, bool)>; 6], u8);
impl Equipment {
    fn put(&mut self, slot: u64, key: &str, stats: bool) -> Option<()> {
        if slot >= 6 {
            return Some(());
        }
        let bit = 1u8 << slot;
        if self.1 & bit != 0 {
            return None;
        }
        self.1 |= bit;
        self.0[slot as usize] = names::item(key).map(|name| (name, stats));
        Some(())
    }
    fn finish(self, mut result: Rewards) -> Option<Rewards> {
        for (item, stats) in self.0.into_iter().flatten() {
            add(&mut result.items, item);
            if stats {
                add(&mut result.stats_on, item)
            }
        }
        if result.items.is_empty() || result.souvenirs.is_empty() || result.souvenirs.len() > 12 {
            return None;
        }
        Some(result)
    }
}

/// One participant in a published DC Build Brain replay row. The field
/// difficulty in its *parent* record comes from m_nCustomGameDifficulty,
/// which uses 1-based levels. Only the round-zero DoorPrize pick can establish
/// the actual opener. Neither offered nor sold items are treated as equipped.
pub fn replay(player: &Value) -> Option<Rewards> {
    let hero = names::hero(player["hero"].as_str()?)?;
    let mut out = Rewards {
        hero: Some(hero.to_owned()),
        ..Rewards::default()
    };
    let mut gear = Equipment::default();
    let final_state = &player["final"];
    let items = final_state["items"].as_array()?;
    if items.len() > 32 {
        return None;
    }
    for item in items {
        let slot = item["slot"].as_u64()?;
        if slot >= 6 {
            continue;
        }
        let stats = item["sockets"]
            .as_array()
            .is_some_and(|list| list.iter().any(|s| s["augment"] == STATS));
        gear.put(slot, item["item"].as_str()?, stats)?;
    }
    let relics = final_state["relics"].as_array()?;
    if relics.len() > 12 {
        return None;
    }
    for relic in relics {
        if let Some(label) = names::souvenir(relic["relic"].as_str()?) {
            add(&mut out.souvenirs, label)
        }
    }
    if let Some(dialogs) = player["dialogs"].as_array() {
        let mut first = dialogs
            .iter()
            .filter(|d| d["round"] == 0 && d["npc"] == "DoorPrize");
        if let Some(pick) = first.next() {
            if first.next().is_none() {
                out.opener = pick["picked"]["item"]
                    .as_str()
                    .and_then(names::souvenir)
                    .filter(|label| out.souvenirs.iter().any(|r| r == label))
                    .map(str::to_owned);
            }
        }
    }
    gear.finish(out)
}

// Valve's event-specific table separates direct and summoned damage. The
// generic OpenDota hero_damage field has a different meaning. Retain totals
// only when they reconcile with the detailed event rows, even for zero.
fn checked_total(rows: &Value, expected: Option<u64>) -> Option<u64> {
    let reported = expected.filter(|v| *v <= MAX_DAMAGE)?;
    let total = rows.as_object()?.values().try_fold(0u64, |sum, entry| {
        sum.checked_add(entry["damage"].as_u64()?)
    })?;
    (total == reported).then_some(total)
}
fn totals(player: &Value, out: &mut Rewards) {
    let damage = player["hero_damage"]
        .as_u64()
        .zip(player["unit_damage"].as_u64())
        .and_then(|(a, b)| a.checked_add(b));
    out.damage = checked_total(&player["damage_list"], damage);
    let bosses = &player["boss_damage_list"];
    out.boss = checked_total(bosses, player["boss_damage"].as_u64())
        .filter(|n| *n <= out.damage.unwrap_or(MAX_DAMAGE));
    if let (Some(limit), Some(entries)) = (out.boss, bosses.as_object()) {
        // Do not conflate other bosses, or a missing Cogliacci entry, with
        // damage done to Cogliacci specifically.
        let mut cog = entries.values().filter(|unit| unit["unit"] == COGLIACCI);
        if let Some(first) = cog.next() {
            if cog.next().is_none() {
                out.final_boss = first["damage"].as_u64().filter(|v| *v <= limit);
            }
        }
    }
}

/// One player_list value from Valve's decoded dark_carnival_event_metadata.
/// Player keys are the 0–3 lobby slots, not hero IDs. A reported final
/// souvenir set has no documented pick order, so opener remains unknown.
pub fn valve(player: &Value) -> Option<Rewards> {
    let mut out = Rewards::default();
    if let Some(damage) = player["damage_list"].as_object() {
        for entry in damage.values().filter(|d| d["is_hero"] == 1) {
            if let Some(hero) = entry["unit"].as_str().and_then(names::hero) {
                if out.hero.as_deref().is_some_and(|previous| previous != hero) {
                    return None;
                }
                out.hero = Some(hero.to_owned());
            }
        }
    }
    let mut gear = Equipment::default();
    let items = player["item_list"].as_object()?;
    if items.len() > 32 {
        return None;
    }
    for item in items.values() {
        let key = item["name"].as_str()?;
        match item["souvenir"].as_u64()? {
            1 => {
                if let Some(label) = names::souvenir(key) {
                    add(&mut out.souvenirs, label)
                }
            }
            0 => {
                let slot = item["slot"].as_u64()?;
                if slot >= 6 {
                    continue;
                }
                let stats = item["affix_list"]
                    .as_object()
                    .is_some_and(|list| list.values().any(|s| s["name"] == STATS));
                gear.put(slot, key, stats)?;
            }
            _ => return None,
        }
    }
    totals(player, &mut out);
    gear.finish(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    const OPEN: &str = "item_dark_carnival_relic_seed_repeater";
    const OTHER: &str = "item_dark_carnival_relic_bandits_net";
    const HERO: &str = "npc_dota_hero_hoodwink";
    fn replay_fixture() -> Value {
        json!({
            "hero":HERO,
            "dialogs":[
                {"round":0,"npc":"DoorPrize","offered":[{"item":OTHER},{"item":OPEN}],"picked":{"item":OPEN}},
                {"round":4,"npc":"SouvenirDealer","picked":{"item":OTHER}}
            ],
            "final":{
                "items":[
                    {"slot":1,"item":"item_greater_crit","sockets":[{"augment":STATS},{"augment":STATS}]},
                    {"slot":0,"item":"item_butterfly"},
                    {"slot":6,"item":"item_mjollnir","sockets":[{"augment":STATS}]},
                    {"slot":16,"item":"item_dark_carnival_souvenir_activator"}
                ],
                "relics":[{"relic":OTHER},{"relic":OPEN}]
            }
        })
    }
    fn valve_fixture() -> Value {
        json!({
            "item_list":{
                "1":{"slot":0,"name":"item_butterfly","souvenir":0},
                "2":{"slot":1,"name":"item_greater_crit","souvenir":0,"affix_list":{"1":{"name":STATS}}},
                "3":{"slot":6,"name":"item_mjollnir","souvenir":0,"affix_list":{"1":{"name":STATS}}},
                "4":{"slot":-1,"name":OTHER,"souvenir":1},
                "5":{"slot":-1,"name":OPEN,"souvenir":1}
            },
            "hero_damage":700,"unit_damage":200,"boss_damage":420,
            "damage_list":{"1":{"unit":HERO,"is_hero":1,"damage":700},"2":{"unit":"summon","is_hero":0,"damage":200}},
            "boss_damage_list":{"1":{"unit":"npc_dota_sven_automaton","damage":101},"2":{"unit":COGLIACCI,"damage":319}}
        })
    }
    #[test]
    fn slots_and_sockets_agree_across_sources() {
        let dc = replay(&replay_fixture()).unwrap();
        let meta = valve(&valve_fixture()).unwrap();
        for r in [&dc, &meta] {
            assert_eq!(r.hero.as_deref(), Some("Hoodwink"));
            assert_eq!(r.items, ["Butterfly", "Daedalus"]);
            assert_eq!(r.souvenirs, ["Bandit's Net", "Seed Repeater"]);
            assert_eq!(r.stats_on, ["Daedalus"]);
        }
        assert_eq!(dc.opener.as_deref(), Some("Seed Repeater"));
        assert_eq!(meta.opener, None);
        assert_eq!((dc.damage, dc.boss, dc.final_boss), (None, None, None));
        assert_eq!(
            (meta.damage, meta.boss, meta.final_boss),
            (Some(900), Some(420), Some(319))
        );
        let json = serde_json::to_value(meta).unwrap();
        assert_eq!(json["finalBoss"], 319);
        assert_eq!(json["statsOn"][0], "Daedalus");
    }
    #[test]
    fn no_opener_from_offers_or_a_missing_selection() {
        let mut doc = replay_fixture();
        doc["dialogs"][0]["picked"] = Value::Null;
        assert_eq!(replay(&doc).unwrap().opener, None);
        doc["dialogs"][0]["picked"] = json!({"item":OPEN});
        doc["final"]["relics"] = json!([{"relic":OTHER}]);
        assert_eq!(replay(&doc).unwrap().opener, None);
    }
    #[test]
    fn reject_ambiguous_or_unmapped_player_data() {
        let mut doc = valve_fixture();
        doc["damage_list"]["3"] = json!({"unit":"npc_dota_hero_axe","is_hero":1,"damage":3});
        assert!(valve(&doc).is_none());
        let mut doc = replay_fixture();
        doc["hero"] = json!("npc_dota_hero_fake");
        assert!(replay(&doc).is_none());
        doc["hero"] = json!(HERO);
        doc["final"]["items"][1]["slot"] = json!(1);
        assert!(replay(&doc).is_none());
        let mut doc = valve_fixture();
        doc["item_list"]["2"]["slot"] = json!(0);
        assert!(valve(&doc).is_none());
    }
    #[test]
    fn no_invented_boss_damage_or_impossible_totals() {
        let mut p = valve_fixture();
        p["boss_damage_list"]["2"]["unit"] = json!("unknown");
        let out = valve(&p).unwrap();
        assert_eq!(
            (out.damage, out.boss, out.final_boss),
            (Some(900), Some(420), None)
        );
        p["boss_damage_list"]["2"]["damage"] = json!(318);
        assert_eq!(valve(&p).unwrap().boss, None);
        p["hero_damage"] = json!(u64::MAX);
        assert_eq!(valve(&p).unwrap().damage, None);
        p["hero_damage"] = json!(699);
        assert_eq!(valve(&p).unwrap().damage, None);
    }
}

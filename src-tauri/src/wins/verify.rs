use super::index::Replay;
use crate::{midway_meta, opendota, rewards};
use serde_json::{json, Value};
use std::collections::HashSet;

// Always check the OpenDota match response, including all four neutral slots.
// A leaderboard or an unverified replay row alone is never sufficient.
pub(super) fn verify(id: u64, raw: &[u8], seed: Option<&Replay>) -> Option<Vec<Value>> {
    let data: Value = serde_json::from_slice(raw).ok()?;
    if data["radiant_win"] != true {
        return None;
    }
    let match_info = opendota::summarize(id, raw).ok()?;
    let mut heroes = HashSet::new();
    if match_info.players.len() != 4 || match_info.players.iter().any(|p| !heroes.insert(p.hero)) {
        return None;
    }
    let meta = midway_meta::parse(&data);
    if meta.is_none()
        && data
            .pointer("/metadata/data/metadata/event_game_custom_table")
            .is_some_and(|v| !v.is_null())
    {
        // A malformed or conflicting Valve table must not be downgraded silently.
        return None;
    }
    if meta.as_ref().is_some_and(|m| m.difficulty != 5) {
        return None;
    }
    if let Some(replay) = seed {
        if replay.id != id || replay.seconds.abs_diff(match_info.seconds as u64) > 300 {
            return None;
        }
        for (i, p) in match_info.players.iter().enumerate() {
            if replay.roster[i].hero.as_deref() != Some(p.hero) {
                return None;
            }
        }
    }
    let verified = meta.is_some() || seed.is_some();
    let mut result = vec![];
    for (slot, p) in match_info.players.into_iter().enumerate() {
        if p.items.is_empty() {
            continue;
        }
        let from_index = seed.map(|replay| &replay.roster[slot]);
        let from_valve = meta.as_ref().and_then(|m| rewards::valve(&m.players[slot]));
        if from_valve
            .as_ref()
            .and_then(|v| v.hero.as_deref())
            .is_some_and(|h| h != p.hero)
        {
            return None;
        }
        let known = from_valve.as_ref().or(from_index);
        if verified && known.is_none() {
            continue;
        }
        // Do not splice together mismatched end inventories. OpenDota has no
        // catalog label for some event IDs, so compare all known final items.
        if known.is_some_and(|r| p.items.iter().any(|s| !r.items.iter().any(|n| s == n))) {
            continue;
        }
        let items: Vec<String> = p.items.iter().map(|s| s.to_string()).collect();
        let souvenirs = known.map(|r| r.souvenirs.clone()).unwrap_or_default();
        let opener = from_index
            .and_then(|r| r.opener.as_ref())
            .filter(|h| souvenirs.contains(h));
        let hosts: Vec<_> = known
            .into_iter()
            .flat_map(|r| r.stats_on.iter())
            .filter(|s| items.contains(s))
            .collect();
        let mut notes = if from_valve.is_some() {
            "Valve metadata confirms Puppet King. Damage comes from the event results."
        } else if seed.is_some() {
            "Puppet King from the DC Build Brain replay. OpenDota confirms the win and equipment."
        } else {
            "OpenDota confirms the win. Difficulty and souvenirs are unknown."
        }
        .to_owned();
        if !p.unknown.is_empty() {
            notes.push_str(" Unrecognized equipment was omitted.")
        }
        // When several souvenirs are known but their order isn't, keep the row
        // visible in the library without scoring it against a particular opener.
        let enabled = verified && (opener.is_some() || souvenirs.len() == 1);
        if verified && !enabled {
            notes.push_str(" Opening pick unconfirmed. Reference only.")
        }
        result.push(json!({
           "url":format!("https://www.opendota.com/matches/{id}"),
           "title":format!("{} · Match {id}",p.hero),
           "hero":p.hero,"difficulty":verified.then_some(5),"seconds":match_info.seconds,
           "items":items,"souvenirs":souvenirs,"opener":opener,"statsOn":hosts,
           "damage":from_valve.as_ref().and_then(|r|r.damage),
           "boss":from_valve.as_ref().and_then(|r|r.boss),
           "finalBoss":from_valve.as_ref().and_then(|r|r.final_boss),
           "notes":notes,"enabled":enabled
        }));
    }
    (!result.is_empty()).then_some(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rewards::Rewards;
    fn fixture() -> Value {
        json!({"match_id":9123456789u64,"radiant_win":true,"duration":2400,"game_mode":19,"lobby_type":12,
   "players":([2,5,9,21].into_iter().enumerate().map(|(i,h)|json!({"hero_id":h,"player_slot":i,"item_neutral":12422,"item_0":1,"item_1":0,"item_2":0,"item_3":0,"item_4":0,"item_5":0,"account_id":88888,"hero_damage":123})).collect::<Vec<_>>())})
    }
    fn check(raw: Value, replay: Option<&Replay>) -> Option<Vec<Value>> {
        verify(9123456789, raw.to_string().as_bytes(), replay)
    }
    #[test]
    fn fail_closed_and_never_expose_accounts() {
        let rows = check(fixture(), None).unwrap();
        assert_eq!(rows.len(), 4);
        assert!(rows
            .iter()
            .all(|v| v["difficulty"].is_null() && v["damage"].is_null() && v["enabled"] == false));
        assert!(!format!("{rows:?}").contains("88888"));
        for (path, value) in [
            ("/match_id", json!(1)),
            ("/radiant_win", json!(false)),
            ("/players/1/hero_id", json!(2)),
            ("/players/2/item_neutral", json!(0)),
            ("/lobby_type", json!(0)),
            ("/players/3/hero_id", json!(8080)),
        ] {
            let mut m = fixture();
            *m.pointer_mut(path).unwrap() = value;
            assert!(check(m, None).is_none());
        }
    }
    #[test]
    fn roster_and_gear_must_match() {
        let mut replay = Replay {
            id: 9123456789,
            seconds: 2321,
            roster: ["Axe", "Crystal Maiden", "Mirana", "Windranger"].map(|hero| Rewards {
                hero: Some(hero.into()),
                items: vec!["Blink Dagger".into()],
                souvenirs: vec!["Bandit's Net".into(), "Seed Repeater".into()],
                opener: Some("Bandit's Net".into()),
                ..Default::default()
            }),
        };
        let rows = check(fixture(), Some(&replay)).unwrap();
        assert!(rows.iter().all(|v| v["difficulty"] == 5
            && v["enabled"] == true
            && v["opener"] == "Bandit's Net"
            && v["damage"].is_null()));
        replay.roster[2].items.clear();
        assert_eq!(check(fixture(), Some(&replay)).unwrap().len(), 3);
        replay.roster.swap(0, 1);
        assert!(check(fixture(), Some(&replay)).is_none());
    }
}

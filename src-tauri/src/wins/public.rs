//! Fallback match discovery using OpenDota's public 100-match pages.
//! List rows are candidates only. They do not establish event difficulty.
use crate::opendota::hero_name;
use serde_json::Value;
use std::{collections::HashSet, time::Duration};

const LIST: &str = "https://api.opendota.com/api/publicMatches";
const SIZE_LIMIT: usize = 256 * 1024;
const SPACING: Duration = Duration::from_millis(1400);
type Candidate = (u64, [u32; 4]);

fn id(row: &Value) -> Option<u64> {
    row.get("match_id")?
        .as_u64()
        .filter(|n| (1..=9_999_999_999_999_999).contains(n))
}

fn candidate(row: &Value) -> Option<Candidate> {
    if row.get("game_mode")? != 19
        || row.get("lobby_type")? != 12
        || row.get("radiant_win")? != true
        || !(1..=86_400).contains(&row.get("duration")?.as_u64()?)
        || !row.get("dire_team")?.as_array()?.is_empty()
    {
        return None;
    }
    let heroes = row.get("radiant_team")?.as_array()?;
    if heroes.len() != 4 {
        return None;
    }
    let mut team = [0; 4];
    for (i, hero) in heroes.iter().enumerate() {
        let hero = u32::try_from(hero.as_u64()?).ok()?;
        if team[..i].contains(&hero) || hero_name(hero).is_none() {
            return None;
        }
        team[i] = hero;
    }
    Some((id(row)?, team))
}

// A bounded look-up may stop early. Prefer matches covering unseen heroes,
// keeping the response order where coverage is equal.
fn cover(mut rows: Vec<Candidate>) -> Vec<u64> {
    let mut seen = HashSet::<u32>::new();
    let mut ids = HashSet::new();
    rows.retain(|(id, _)| ids.insert(*id));
    let mut ordered = Vec::with_capacity(rows.len());
    while !rows.is_empty() {
        let mut best = 0;
        let mut count = 0;
        for (i, (_, heroes)) in rows.iter().enumerate() {
            let new = heroes.iter().filter(|&hero| !seen.contains(hero)).count();
            if new > count {
                best = i;
                count = new;
            }
            if count == 4 {
                break;
            }
        }
        if count == 0 {
            ordered.extend(rows.into_iter().map(|(id, _)| id));
            break;
        }
        let (id, heroes) = rows.remove(best);
        seen.extend(heroes);
        ordered.push(id);
    }
    ordered
}

async fn page(client: &reqwest::Client, url: &str) -> Result<Vec<Value>, String> {
    let body = super::get(client, url, SIZE_LIMIT).await?;
    let rows: Vec<Value> = serde_json::from_slice(&body)
        .map_err(|_| "OpenDota returned an unreadable public match list.")?;
    if rows.len() > 100 {
        return Err("OpenDota returned an unexpected number of public matches.".into());
    }
    Ok(rows)
}

pub(super) async fn discover(client: &reqwest::Client) -> Result<Vec<u64>, String> {
    let recent = page(client, LIST).await?;
    // The newest IDs frequently represent zero-duration games. Leave a gap
    // before taking two pages below the current high-water mark.
    let Some(mut cursor) = recent
        .iter()
        .filter_map(id)
        .max()
        .and_then(|n| n.checked_sub(100_000))
    else {
        return Ok(vec![]);
    };
    let mut candidates = Vec::new();
    for _ in 0..2 {
        if cursor == 0 {
            break;
        }
        tokio::time::sleep(SPACING).await;
        let rows = page(client, &format!("{LIST}?less_than_match_id={cursor}")).await?;
        let Some(next) = rows.iter().filter_map(id).filter(|n| *n < cursor).min() else {
            break;
        };
        candidates.extend(
            rows.iter()
                .filter_map(candidate)
                .filter(|(n, _)| *n < cursor),
        );
        cursor = next;
    }
    Ok(cover(candidates))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn example() -> Value {
        json!({"match_id":9160549991_u64, "game_mode":19, "lobby_type":12, "duration":2515,
        "radiant_win":true, "radiant_team":[90,71,104,128], "dire_team":[]})
    }

    #[test]
    fn only_completed_four_player_midway_wins_are_candidates() {
        assert_eq!(
            candidate(&example()),
            Some((9160549991, [90, 71, 104, 128]))
        );
        for (key, bad) in [
            ("match_id", json!(0)),
            ("match_id", json!("malformed")),
            ("game_mode", json!(22)),
            ("lobby_type", json!(0)),
            ("duration", json!(0)),
            ("duration", json!(-1)),
            ("radiant_win", json!(false)),
            ("radiant_team", json!([90, 71, 104])),
            ("radiant_team", json!([90, 71, 104, 104])),
            ("radiant_team", json!([90, 71, 104, 1337])),
            ("dire_team", json!([2])),
            ("dire_team", Value::Null),
        ] {
            let mut row = example();
            row[key] = bad;
            assert!(candidate(&row).is_none(), "{key}");
        }
    }
    #[test]
    fn distinct_ids_and_hero_coverage_first() {
        let first = (100, [90, 71, 104, 128]);
        let second = (99, [71, 90, 104, 40]);
        let third = (98, [35, 155, 2, 123]);
        let fourth = (97, [90, 71, 104, 128]);
        assert_eq!(
            cover(vec![first, second, first, third, fourth]),
            vec![100, 98, 99, 97]
        );
        assert!(cover(vec![]).is_empty());
    }
}

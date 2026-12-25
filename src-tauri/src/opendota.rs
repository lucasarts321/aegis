//! Explicit, single-match OpenDota lookup. Only the numeric ID leaves Aegis.
//! The hero and item dictionaries are local. Ignore account details, hero_damage
//! and the rest of the response, which cannot establish event damage or rolls.
use reqwest::{redirect, retry, Client, StatusCode};
use serde::{Deserialize, Serialize};
use std::time::Duration;

mod ids;
pub(crate) fn hero_name(id: u32) -> Option<&'static str> {
    ids::hero(id)
}

const MAX_BYTES: usize = 2 * 1024 * 1024;
const SOUVENIR_ACTIVATOR: u32 = 12422;
const OVERSIZE: &str = "OpenDota returned too much data. Enter this build manually.";
const INCOMPLETE: &str = "OpenDota has no complete public record for this match.";

#[derive(Deserialize)]
struct Match {
    match_id: u64,
    game_mode: u32,
    lobby_type: u32,
    duration: u32,
    players: Vec<Participant>,
}

#[derive(Deserialize)]
struct Participant {
    player_slot: u8,
    hero_id: u32,
    item_neutral: u32,
    item_0: u32,
    item_1: u32,
    item_2: u32,
    item_3: u32,
    item_4: u32,
    item_5: u32,
}

#[derive(Serialize)]
pub struct Summary {
    pub(crate) seconds: u32,
    pub(crate) players: Vec<Loadout>,
}

#[derive(Serialize)]
pub(crate) struct Loadout {
    pub(crate) hero: &'static str,
    pub(crate) items: Vec<&'static str>,
    pub(crate) unknown: Vec<u32>,
}

fn parse_id(input: &str) -> Result<u64, String> {
    if (1..=16).contains(&input.len())
        && !input.starts_with('0')
        && input.bytes().all(|b| b.is_ascii_digit())
    {
        return input.parse().map_err(|_| "Invalid match ID.".into());
    }
    Err("Enter a numeric Dota match ID.".into())
}

pub(crate) fn summarize(id: u64, body: &[u8]) -> Result<Summary, String> {
    let mut report: Match = serde_json::from_slice(body).map_err(|_| INCOMPLETE)?;
    if report.match_id != id || !(1..=86400).contains(&report.duration) {
        return Err(INCOMPLETE.into());
    }
    // The lobby and mode are shared with other special events.
    report.players.sort_by_key(|p| p.player_slot);
    if report.game_mode != 19
        || report.lobby_type != 12
        || report.players.len() != 4
        || report
            .players
            .iter()
            .enumerate()
            .any(|(n, p)| p.player_slot as usize != n || p.item_neutral != SOUVENIR_ACTIVATOR)
    {
        return Err("This record does not identify a four-player Midway of Madness match.".into());
    }
    let mut players = Vec::new();
    for p in report.players {
        let Some(hero) = ids::hero(p.hero_id) else {
            continue;
        };
        let mut items = Vec::new();
        let mut unknown = Vec::new();
        for item in [p.item_0, p.item_1, p.item_2, p.item_3, p.item_4, p.item_5] {
            if item == 0 {
                continue;
            }
            if let Some(name) = ids::item(item) {
                if !items.contains(&name) {
                    items.push(name);
                }
            } else {
                unknown.push(item);
            }
        }
        players.push(Loadout {
            hero,
            items,
            unknown,
        });
    }
    if players.is_empty() {
        return Err("This match has no recognized Midway heroes.".into());
    }
    Ok(Summary {
        seconds: report.duration,
        players,
    })
}

fn unavailable(err: reqwest::Error) -> String {
    if err.is_timeout() {
        "OpenDota timed out. Try again later or enter the build manually."
    } else {
        "Could not reach OpenDota. Check your connection or enter the build manually."
    }
    .into()
}

#[tauri::command]
pub async fn opendota_match(match_id: String) -> Result<Summary, String> {
    let id = parse_id(&match_id)?;
    let client = Client::builder()
        .https_only(true)
        .redirect(redirect::Policy::none())
        .retry(retry::never())
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(12))
        .user_agent(concat!("Aegis/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(unavailable)?;
    let mut response = client
        .get(format!("https://api.opendota.com/api/matches/{id}"))
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(unavailable)?;
    match response.status() {
        StatusCode::OK => (),
        StatusCode::TOO_MANY_REQUESTS => {
            return Err("OpenDota rate limit reached. Try again later.".into())
        }
        StatusCode::NOT_FOUND => return Err(INCOMPLETE.into()),
        _ => return Err("OpenDota could not provide this match. Try again later.".into()),
    }
    if response
        .content_length()
        .is_some_and(|n| n > MAX_BYTES as u64)
    {
        return Err(OVERSIZE.into());
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(unavailable)? {
        if chunk.len() > MAX_BYTES - body.len() {
            return Err(OVERSIZE.into());
        }
        body.extend_from_slice(&chunk);
    }
    summarize(id, &body)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn fixture() -> Value {
        let players = [123,35,40,90].into_iter().enumerate().map(|(slot,hero)| json!({
            "hero_id":hero, "player_slot":slot, "item_neutral":12422,
            "item_0":141,"item_1":13452,"item_2":0,"item_3":999999,"item_4":141,"item_5":1858,
            "backpack_0":1,"account_id":8765,"personaname":"private","hero_damage":3800
        })).collect::<Vec<_>>();
        json!({"match_id":1234,"duration":2322,"game_mode":19,"lobby_type":12,"players":players})
    }

    #[test]
    fn accepts_only_decimal_ids() {
        assert_eq!(parse_id("9153891159").unwrap(), 9153891159);
        for id in [
            "",
            "0",
            "01",
            "-1",
            "+1",
            "1.0",
            "5e2",
            "12\n",
            "1?foo",
            "../",
            "https://example.com",
            "12345678901234567",
        ] {
            assert!(parse_id(id).is_err(), "{id}");
        }
    }

    #[test]
    fn maps_main_inventory_only_and_returns_no_personal_or_damage_data() {
        let data = fixture();
        let row = summarize(1234, data.to_string().as_bytes()).unwrap();
        let serialized = serde_json::to_value(row).unwrap();
        assert_eq!(serialized.as_object().unwrap().len(), 2);
        assert_eq!(serialized["seconds"], 2322);
        assert_eq!(
            serialized["players"][0],
            json!({
                "hero":"Hoodwink","items":["Daedalus","Arcanist's Armor","Hydra's Breath"],"unknown":[999999]
            })
        );
        assert_eq!(serialized["players"][3]["hero"], "Keeper of the Light");
    }

    #[test]
    fn fails_closed_on_ambiguous_or_missing_reports() {
        for path in [
            "/match_id",
            "/duration",
            "/game_mode",
            "/lobby_type",
            "/players/0/item_neutral",
            "/players/1/player_slot",
        ] {
            let mut data = fixture();
            *data.pointer_mut(path).unwrap() = json!(0);
            assert!(
                summarize(1234, data.to_string().as_bytes()).is_err(),
                "{path}"
            );
        }
        let mut data = fixture();
        data["players"].as_array_mut().unwrap().pop();
        assert!(summarize(1234, data.to_string().as_bytes()).is_err());
        assert!(summarize(1234, br#"{"error":"missing"}"#).is_err());
    }

    // These two public examples are exercised only when explicitly requested.
    #[tokio::test]
    #[ignore = "contacts api.opendota.com"]
    async fn public_opendota_examples() {
        for (id, duration, hero, item) in [
            (
                "9153891159",
                3252,
                "Keeper of the Light",
                "Arcanist's Armor",
            ),
            ("9115192441", 2833, "Gyrocopter", "Prince's Knife"),
        ] {
            let row = opendota_match(id.to_owned()).await.unwrap();
            assert_eq!(row.seconds, duration);
            assert_eq!(row.players.len(), 4);
            assert!(row.players.iter().all(|p| p.unknown.is_empty()));
            assert!(row
                .players
                .iter()
                .any(|p| p.hero == hero && p.items.contains(&item)));
        }
    }
}

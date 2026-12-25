//! Candidate list only. This is a bounded sample of public replay facts.
//! Only OpenDota can promote a candidate to a saved win. Never execute,
//! retain or follow paths from a downloaded file.
use super::{get, Keeper};
use crate::rewards::{self, Rewards};
use flate2::read::GzDecoder;
use reqwest::Client;
use serde::Deserialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::io::Read;

const INDEX: &str =
    "https://api.github.com/repos/madonchik123/dc-build-brain/releases/tags/dc-brain-rows";
const PREFIX: &str =
    "https://github.com/madonchik123/dc-build-brain/releases/download/dc-brain-rows/";
const MAX_EXPANDED: u64 = 32 * 1024 * 1024;
#[derive(Deserialize)]
struct Release {
    assets: Vec<Asset>,
}
#[derive(Deserialize)]
struct Asset {
    name: String,
    size: u64,
    updated_at: String,
}
impl Asset {
    fn valid(&self) -> bool {
        self.name.starts_with("rows-")
            && self.name.ends_with(".jsonl.gz")
            && self.name.len() < 96
            && self
                .name
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b'_'))
            && self.size > 0
            && self.size <= 2_000_000
    }
}

pub(super) struct Replay {
    pub id: u64,
    pub seconds: u64,
    pub roster: [Rewards; 4],
}
fn candidate(row: &Value) -> Option<Replay> {
    if row["winner"] != 2 || row["difficulty"] != 5 || row["max_round"] != 15 {
        return None;
    }
    let id = row["match_id"].as_str()?.parse().ok()?;
    let seconds = replay_seconds(&row["duration"])?;
    if !(1..=86400).contains(&seconds) || !(1_000_000_000..10_000_000_000_000).contains(&id) {
        return None;
    }
    let mut players: Vec<_> = row["players"].as_array()?.iter().collect();
    if players.len() != 4 {
        return None;
    }
    players.sort_by_key(|p| p["slot"].as_u64());
    let mut roster = Vec::new();
    for (slot, p) in players.into_iter().enumerate() {
        if p["slot"].as_u64() != Some(slot as u64) {
            return None;
        }
        let detail = rewards::replay(p)?;
        if detail.hero.is_none()
            || roster
                .iter()
                .any(|other: &Rewards| other.hero == detail.hero)
        {
            return None;
        }
        roster.push(detail);
    }
    Some(Replay {
        id,
        seconds,
        roster: roster.try_into().ok()?,
    })
}

// The release represents replay seconds as a JSON float, including 2836.0.
fn replay_seconds(v: &Value) -> Option<u64> {
    let n = v.as_f64()?;
    (1.0..=86400.0).contains(&n).then_some(n.round() as u64)
}
fn decode(bytes: &[u8]) -> Result<Vec<Replay>, String> {
    let mut content = Vec::new();
    GzDecoder::new(bytes)
        .take(MAX_EXPANDED + 1)
        .read_to_end(&mut content)
        .map_err(|_| "Invalid compressed replay index.")?;
    if content.len() as u64 > MAX_EXPANDED {
        return Err("Replay index is too large.".into());
    }
    Ok(content
        .split(|&b| b == b'\n')
        .take(1500)
        .filter(|line| line.len() <= 900000)
        .filter_map(|line| {
            serde_json::from_slice(line)
                .ok()
                .and_then(|v| candidate(&v))
        })
        .collect())
}

// Greedy coverage. Prefer underrepresented heroes, then more recent IDs.
// An ID appears at most once even if the publisher includes it in two batches.
pub(super) fn order(
    mut rows: Vec<Replay>,
    mut counts: HashMap<String, u32>,
    limit: usize,
) -> Vec<Replay> {
    let mut out = vec![];
    while !rows.is_empty() && out.len() < limit {
        let score = |r: &Replay| {
            let mut weights = [0u32; 4];
            for (i, player) in r.roster.iter().enumerate() {
                let n = counts
                    .get(player.hero.as_deref().unwrap_or_default())
                    .copied()
                    .unwrap_or(0);
                weights[i] = match n {
                    0 => 100_000,
                    1 => 12_000,
                    2 => 1800,
                    3 => 300,
                    _ => 100 / (n + 1),
                };
            }
            (weights.iter().sum::<u32>(), r.id)
        };
        let pos = rows
            .iter()
            .enumerate()
            .max_by_key(|(_, r)| score(r))
            .unwrap()
            .0;
        let next = rows.swap_remove(pos);
        for p in &next.roster {
            *counts.entry(p.hero.clone().unwrap()).or_default() += 1;
        }
        out.push(next);
    }
    out
}

pub(super) async fn sample(
    client: &Client,
    keeper: &Keeper,
    seen: &HashSet<u64>,
    counts: HashMap<String, u32>,
    limit: usize,
) -> Result<Vec<Replay>, String> {
    let body = get(client, INDEX, 8 * 1024 * 1024).await?;
    let mut files = serde_json::from_slice::<Release>(&body)
        .map_err(|_| "No readable replay index.")?
        .assets;
    files.retain(Asset::valid);
    files.sort_unstable_by(|a, b| b.updated_at.cmp(&a.updated_at));
    let mut known = seen.clone();
    let mut rows = vec![];
    let mut total = 0;
    let mut available = HashSet::new();
    for file in files.iter().take(8) {
        if keeper.stopped() {
            break;
        }
        if total + file.size > 4_000_000 {
            break;
        }
        total += file.size;
        let raw = match get(client, &format!("{PREFIX}{}", file.name), 2_000_000).await {
            Ok(bytes) if bytes.len() as u64 == file.size => bytes,
            Err(e) if e.contains("limit") => return Err(e),
            _ => continue,
        };
        let parsed = tokio::task::spawn_blocking(move || decode(&raw))
            .await
            .map_err(|_| "Replay index unavailable.")??;
        for row in parsed {
            if !known.insert(row.id) {
                continue;
            }
            for player in &row.roster {
                available.insert(player.hero.clone().unwrap());
            }
            rows.push(row);
        }
        if rows.len() >= limit * 2 && available.len() == 31 {
            break;
        }
    }
    Ok(order(rows, counts, limit))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn duration_accepts_decimal_replay_clock() {
        assert_eq!(replay_seconds(&serde_json::json!(2836.0)), Some(2836));
        assert_eq!(replay_seconds(&serde_json::json!(2836)), Some(2836));
        assert_eq!(replay_seconds(&serde_json::json!(-1.2)), None);
    }
    #[test]
    fn restrict_release_paths_and_junk() {
        for name in [
            "rows-../key.jsonl.gz",
            "rows-a?url.jsonl.gz",
            "other.jsonl.gz",
            "rows-foo.zip",
        ] {
            assert!(!Asset {
                name: name.into(),
                size: 100,
                updated_at: "".into()
            }
            .valid())
        }
        assert!(decode(b"invalid").is_err());
        assert!(
            candidate(&serde_json::json!({"winner":2,"difficulty":6,"max_round":15})).is_none()
        );
    }
    #[test]
    fn coverage_over_recency() {
        let make = |id, names: [&str; 4]| Replay {
            id,
            seconds: 1950,
            roster: names.map(|h| Rewards {
                hero: Some(h.into()),
                ..Default::default()
            }),
        };
        let rows = vec![
            make(1, ["A", "B", "C", "D"]),
            make(2, ["E", "F", "G", "H"]),
            make(3, ["E", "F", "G", "H"]),
        ];
        let selected = order(rows, HashMap::new(), 2);
        assert_eq!((selected[0].id, selected[1].id), (3, 1));
    }
}

//! Decode only the public event_game_custom_table from OpenDota's
//! GET /matches/{id}?meta=1 representation of Valve's CDOTAMatchMetadataFile.
//! Missing metadata is common. No inference from duration, names or damage.
use base64::{engine::general_purpose::STANDARD, Engine};
use flate2::Crc;
use serde_json::{Map, Value};

/// Players are indexed by Dota player_slot (Radiant 0..=3).
pub struct Metadata {
    pub difficulty: u32,
    pub players: [Value; 4],
}

const EVENT: &str = "dark_carnival_event_metadata";
// Valve limits the entire metadata message to 1,000,000 bytes.
const LIMIT: usize = 1_000_000;

fn read_id(v: &Value) -> Option<u64> {
    v.as_u64().or_else(|| v.as_str()?.parse().ok())
}

pub fn parse(report: &Value) -> Option<Metadata> {
    let data = report.pointer("/metadata/data")?;
    if report.get("radiant_win")? != true
        || report.get("game_mode")? != 19
        || report.get("lobby_type")? != 12
        || read_id(report.get("match_id")?)? != read_id(data.get("match_id")?)?
    {
        return None;
    }

    let encoded = data
        .pointer("/metadata/event_game_custom_table")?
        .as_str()?;
    if encoded.len() > LIMIT.div_ceil(3) * 4 {
        return None;
    }
    let bytes = STANDARD.decode(encoded).ok()?;
    let mut root = decode(&bytes)?;
    let event = root.get_mut(EVENT)?;
    if event.get("event_name")? != "dark_carnival" || event.get("won_game")? != 1 {
        return None;
    }
    // Valve localization indexes Clown at 0 through Puppet King at 4.
    // AEGIS and community reports number these 1 through 5.
    let raw = event.get("ascension_level")?.as_u64()?;
    if raw >= 99 {
        return None;
    }
    let players = event.get_mut("player_list")?.as_object_mut()?;
    if players.len() != 4 {
        return None;
    }
    let players = [
        players.remove("0")?,
        players.remove("1")?,
        players.remove("2")?,
        players.remove("3")?,
    ];
    if !players.iter().all(Value::is_object) {
        return None;
    }
    Some(Metadata {
        difficulty: raw as u32 + 1,
        players,
    })
}

fn decode(bytes: &[u8]) -> Option<Value> {
    if bytes.len() > LIMIT || bytes.get(..4)? != b"VBKV" {
        return None;
    }
    let expected = u32::from_le_bytes(bytes.get(4..8)?.try_into().ok()?);
    let mut rest = bytes.get(8..)?;
    let mut crc = Crc::new();
    crc.update(rest);
    if crc.sum() != expected {
        return None;
    }
    let root = object(&mut rest, 0, &mut 32_768)?;
    rest.is_empty().then_some(root)
}

fn take<const N: usize>(bytes: &mut &[u8]) -> Option<[u8; N]> {
    let value = bytes.get(..N)?.try_into().ok()?;
    *bytes = &bytes[N..];
    Some(value)
}

fn string(bytes: &mut &[u8]) -> Option<String> {
    let end = bytes.iter().position(|b| *b == 0)?;
    let value = std::str::from_utf8(&bytes[..end]).ok()?.to_owned();
    *bytes = &bytes[end + 1..];
    Some(value)
}

// The VBKV variant of Binary KeyValues terminates each object with tag 11.
// Unknown tags or duplicate keys invalidate the whole table, including partial results.
fn object(bytes: &mut &[u8], depth: usize, left: &mut usize) -> Option<Value> {
    if depth >= 20 {
        return None;
    }
    let mut out = Map::new();
    loop {
        let [tag] = take(bytes)?;
        if tag == 11 {
            return Some(Value::Object(out));
        }
        *left = left.checked_sub(1)?;
        let name = string(bytes)?;
        let value = match tag {
            0 => object(bytes, depth + 1, left)?,
            1 => Value::String(string(bytes)?),
            2 => i32::from_le_bytes(take(bytes)?).into(),
            3 => {
                let float = f32::from_le_bytes(take(bytes)?);
                if !float.is_finite() {
                    return None;
                }
                float.into()
            }
            7 => u64::from_le_bytes(take(bytes)?).into(),
            _ => return None,
        };
        if out.insert(name, value).is_some() {
            return None;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn encode(payload: &[u8]) -> Vec<u8> {
        let mut crc = Crc::new();
        crc.update(payload);
        let mut bytes = b"VBKV".to_vec();
        bytes.extend(crc.sum().to_le_bytes());
        bytes.extend(payload);
        bytes
    }

    fn fixture(level: i32, win: i32) -> Value {
        let mut payload =
            b"\0dark_carnival_event_metadata\0\x01event_name\0dark_carnival\0\x02won_game\0"
                .to_vec();
        payload.extend(win.to_le_bytes());
        payload.extend(b"\x02ascension_level\0");
        payload.extend(level.to_le_bytes());
        payload.extend(b"\0player_list\0");
        for slot in [2_i32, 0, 3, 1] {
            payload.extend([0, b'0' + slot as u8, 0]);
            payload.extend(b"\x02hero_damage\0");
            payload.extend((slot + 900).to_le_bytes());
            payload.push(11);
        }
        payload.extend([11, 11, 11]);
        json!({
            "match_id":9142007800_u64,"game_mode":19,"lobby_type":12,"radiant_win":true,
            "metadata":{"data":{"match_id":"9142007800","metadata":{
                "event_game_custom_table":STANDARD.encode(encode(&payload))
            }}}
        })
    }

    #[test]
    fn reads_valve_difficulty_and_aligns_radiant_slots() {
        for raw in [0, 1, 2, 3, 4, 5, 12] {
            let parsed = parse(&fixture(raw, 1)).unwrap();
            assert_eq!(parsed.difficulty, (raw + 1) as u32);
            assert_eq!(parsed.players[2]["hero_damage"], 902);
        }
    }

    #[test]
    fn rejects_missing_metadata_false_wins_or_wrong_match() {
        for (path, bad) in [
            ("/match_id", json!(1)),
            ("/metadata/data/match_id", Value::Null),
            ("/game_mode", json!(22)),
            ("/lobby_type", json!(7)),
            ("/metadata", json!({"data":null,"error":"no gcdata"})),
            (
                "/metadata/data/metadata/event_game_custom_table",
                json!("###"),
            ),
            ("/radiant_win", json!(false)),
        ] {
            let mut report = fixture(4, 1);
            *report.pointer_mut(path).unwrap() = bad;
            assert!(parse(&report).is_none(), "{path}");
        }
        for (level, win) in [(-1, 1), (99, 1), (4, 0)] {
            assert!(parse(&fixture(level, win)).is_none());
        }
    }

    #[test]
    fn invalid_binary_data_cannot_contribute_evidence() {
        let mut changed = encode(b"\x02k\0\x01\0\0\0\x0b");
        changed[11] ^= 1;
        assert!(decode(&changed).is_none());
        let nested = [0, b'x', 0].repeat(30);
        for bad in [
            b"\x01k\0unterminated".as_slice(),
            b"\x02k\0\x01",
            b"\0k\0\x0b\0k\0\x0b\x0b",
            b"\x0bextra",
            b"\xffk\0\x0b",
            &nested,
        ] {
            assert!(decode(&encode(bad)).is_none());
        }
    }
}

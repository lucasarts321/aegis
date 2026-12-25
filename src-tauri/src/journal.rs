//! One compact snapshot per observed end of a session. Never infer an ending
//! from a timeout, a menu packet, a dead hero or an empty inventory.
use crate::{analysis::match_id, storage};
use rusqlite::{params, Connection, OptionalExtension, Result};
use serde_json::{json, Value};
use std::collections::HashMap;

pub fn is_post_game(data: &Value) -> bool {
    matches!(
        data["map"]["game_state"].as_str(),
        Some("DOTA_GAMERULES_STATE_POST_GAME" | "POST_GAME")
    )
}

pub fn init(db: &Connection) -> Result<()> {
    // Creation and historical import share analysis::init's transaction. New
    // legacy frames appended after a rollback also pass through record().
    if db.table_exists(None, "run_endings")? {
        return Ok(());
    }
    db.execute_batch(
        "CREATE TABLE run_endings(
           session INTEGER PRIMARY KEY, ms INTEGER NOT NULL,
           winners INTEGER NOT NULL, data TEXT NOT NULL);",
    )?;
    if !db.table_exists(None, "frames_v3")? {
        return Ok(()); // Blank, analysis-only store.
    }
    let mut query = db.prepare(
        "SELECT session,match_id FROM run_summary s
         WHERE conflict=0 AND match_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM run_events e WHERE e.session=s.session AND e.kind='Phase'
            AND e.detail='POST GAME')",
    )?;
    for key in query.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))? {
        let (session, id) = key?;
        if let Some(end) = backfill(db, session, &id)? {
            end.store(db, session)?;
        }
    }
    Ok(())
}

struct Ending {
    ms: i64,
    // Union of winner observations. A contradictory report stays ambiguous
    // even if another packet repeats one side later.
    winners: u8,
    data: Value,
}

fn winner(data: &Value) -> u8 {
    match data["map"]["win_team"].as_str() {
        Some("radiant") => 1,
        Some("dire") => 2,
        _ => 0,
    }
}

fn parse(raw: String) -> Result<Value> {
    serde_json::from_str(&raw).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(2, rusqlite::types::Type::Text, Box::new(e))
    })
}

impl Ending {
    fn new(ms: i64, id: &str, data: &Value) -> Self {
        let mut end = Self {
            ms,
            winners: 0,
            data: json!({
                "map":{"game_state":"DOTA_GAMERULES_STATE_POST_GAME","matchid":id},
                "hero":{}, "items":{}, "player":{}, "abilities":{}, "emptyItemSlots":[]
            }),
        };
        end.fill(data);
        end
    }

    // Newest observations win, including zero. Only carry post-game counters
    // from another post-game snapshot. Never use last_hits or kills as the
    // Midway scoreboard number. Retain no account information or raw frames.
    fn fill(&mut self, older: &Value) {
        if is_post_game(older) {
            self.winners |= winner(older);
        }
        let out = &mut self.data;
        for field in ["id", "name"] {
            let a = &out["hero"][field];
            let b = &older["hero"][field];
            if !a.is_null() && !b.is_null() && a != b {
                return; // Never combine different players' equipment.
            }
        }
        for (group, key) in [
            ("map", "name"),
            ("map", "customgamename"),
            ("hero", "name"),
            ("hero", "id"),
            ("hero", "level"),
        ] {
            if out[group][key].is_null() && !older[group][key].is_null() {
                out[group][key] = older[group][key].clone();
            }
        }
        if is_post_game(older) {
            if out["gold"].is_null() && !older["gold"].is_null() {
                out["gold"] = older["gold"].clone();
            }
            for (group, key) in [("map", "clock_time"), ("player", "deaths")] {
                if out[group][key].is_null() && !older[group][key].is_null() {
                    out[group][key] = older[group][key].clone();
                }
            }
        }
        for group in ["items", "abilities"] {
            if let Some(entries) = older[group].as_object() {
                for (slot, item) in entries {
                    if out[group][slot].is_null()
                        && !(group == "items"
                            && out["emptyItemSlots"]
                                .as_array()
                                .unwrap()
                                .iter()
                                .any(|x| x.as_str() == Some(slot)))
                    {
                        if let Some(name) = item["name"].as_str() {
                            out[group][slot] = json!({"name":name});
                        }
                    }
                }
            }
        }
        if let Some(empty) = older["emptyItemSlots"].as_array() {
            for slot in empty.iter().filter_map(Value::as_str) {
                if out["items"][slot].is_null() {
                    let slots = out["emptyItemSlots"].as_array_mut().unwrap();
                    if !slots.iter().any(|s| s == slot) {
                        slots.push(json!(slot));
                    }
                }
            }
        }
    }

    fn store(&self, db: &Connection, session: i64) -> Result<()> {
        db.prepare_cached(
            "INSERT INTO run_endings(session,ms,winners,data) VALUES(?1,?2,?3,?4)
             ON CONFLICT(session) DO UPDATE SET
             ms=excluded.ms,winners=excluded.winners,data=excluded.data",
        )?
        .execute(params![
            session,
            self.ms,
            self.winners,
            self.data.to_string()
        ])?;
        Ok(())
    }
}

// Called inside the same transaction as the final frame and its run summary.
pub fn record(
    db: &Connection,
    session: i64,
    ms: i64,
    id: &str,
    data: &Value,
    prev: &Value,
) -> Result<()> {
    let stored = db
        .prepare_cached("SELECT ms,winners,data FROM run_endings WHERE session=?1")?
        .query_row([session], |r| {
            Ok(Ending {
                ms: r.get(0)?,
                winners: r.get(1)?,
                data: parse(r.get(2)?)?,
            })
        })
        .optional()?;
    let mut end = Ending::new(ms, id, data);
    if let Some(mut old) = stored {
        if old.ms > end.ms {
            std::mem::swap(&mut old, &mut end);
        }
        end.winners |= old.winners;
        end.fill(&old.data);
    } else if match_id(prev).as_deref() == Some(id) {
        end.fill(prev);
    }
    end.store(db, session)
}

fn backfill(db: &Connection, session: i64, id: &str) -> Result<Option<Ending>> {
    let mut cursor = None;
    let mut end: Option<Ending> = None;
    // Storage reads newest first. Skip cleanup packets, collect the sequence
    // of post-game updates and consult the preceding frame for sparse data.
    loop {
        let (rows, more) = storage::page(db, session, cursor)?;
        for row in rows {
            cursor = row["id"].as_i64();
            let frame = &row["data"];
            if match_id(frame).as_deref() != Some(id) {
                continue;
            }
            if let Some(ending) = &mut end {
                ending.fill(frame);
                if !is_post_game(frame) {
                    return Ok(end);
                }
            } else if is_post_game(frame) {
                if let Some(ms) = row["ms"].as_i64() {
                    end = Some(Ending::new(ms, id, frame));
                }
            }
        }
        if !more || cursor.is_none() {
            return Ok(end);
        }
    }
}

pub fn finished(db: &Connection) -> Result<Vec<Value>> {
    let mut q = db.prepare_cached(
        "SELECT s.match_id,s.session,s.start,f.ms,f.winners,f.data
         FROM run_endings f JOIN run_summary s USING(session)
         WHERE s.conflict=0 AND s.match_id IS NOT NULL
         ORDER BY f.ms DESC,s.session DESC",
    )?;
    let mut rows = q.query([])?;
    // A restart can give the same match several sessions. Keep the latest
    // post-game timestamp and use earlier, matching evidence for any blanks.
    let mut indices = HashMap::<String, usize>::new();
    let mut matches = Vec::<(String, i64, i64, Ending)>::new();
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let end = Ending {
            ms: row.get(3)?,
            winners: row.get(4)?,
            data: parse(row.get(5)?)?,
        };
        if match_id(&end.data).as_deref() != Some(&id) {
            continue;
        }
        if let Some(&index) = indices.get(&id) {
            let latest = &mut matches[index].3;
            latest.winners |= end.winners;
            latest.fill(&end.data);
        } else {
            indices.insert(id.clone(), matches.len());
            matches.push((id, row.get(1)?, row.get(2)?, end));
        }
    }
    Ok(matches
        .into_iter()
        .filter_map(|(id, session, start, mut end)| {
            if end.data["hero"]["name"].is_null() && end.data["hero"]["id"].is_null() {
                return None;
            }
            end.data["map"]["win_team"] = json!(match end.winners {
                1 => "radiant",
                2 => "dire",
                _ => "unknown",
            });
            Some(json!({"matchId":id,"session":session,"start":start,"end":end.ms,"data":end.data}))
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analysis;

    fn ready() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        storage::init(&db).unwrap();
        analysis::init(&db).unwrap();
        db
    }

    fn post(id: u64, team: &str) -> Value {
        json!({
            "map":{"matchid":id,"name":"camp","game_state":"DOTA_GAMERULES_STATE_POST_GAME",
                   "clock_time":1209,"win_team":team},
            "hero":{"name":"npc_dota_hero_dawnbreaker","level":11},
            "player":{"deaths":9,"last_hits":325,"kills":0},
            "gold":886,
            "items":{"slot4":{"name":"item_pipe"},"slot5":{"name":"item_phase_boots"}}
        })
    }

    fn frames(db: &Connection, session: i64, data: &[Value]) {
        let tx = db.unchecked_transaction().unwrap();
        let mut prev = None;
        for (i, value) in data.iter().enumerate() {
            let ms = session + i as i64;
            storage::append(&tx, session, ms, prev, value, i as i64).unwrap();
            analysis::update(&tx, session, ms, prev, value).unwrap();
            prev = Some(value);
        }
        tx.commit().unwrap();
    }

    #[test]
    fn post_game_survives_cleanup_restart_and_backfill_across_pages() {
        let db = ready();
        let mut batch = vec![
            json!({"map":{"matchid":"501","game_state":"DOTA_GAMERULES_STATE_GAME_IN_PROGRESS","name":"camp"},
                 "hero":{"name":"npc_dota_hero_dawnbreaker"},"items":{"slot0":{"name":"item_headdress"},"slot1":{"name":"item_cloak"}}}),
            post(501, "dire"),
        ];
        batch.extend((0..65).map(|_|json!({"map":{"matchid":"501","game_state":"POST_GAME","win_team":"none"},"emptyItemSlots":["slot1"]})));
        batch.push(json!({"map":{},"hero":{},"player":{},"gold":null}));
        frames(&db, 1000, &batch);
        let rows = finished(&db).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["matchId"], "501");
        assert_eq!(rows[0]["end"], 1066);
        let data = &rows[0]["data"];
        assert_eq!(data["hero"]["level"], 11);
        assert_eq!(data["map"]["win_team"], "dire");
        assert_eq!(data["map"]["clock_time"], 1209);
        assert_eq!(data["player"], json!({"deaths":9}));
        assert_eq!(data["gold"], 886);
        assert_eq!(data["items"]["slot0"]["name"], "item_headdress");
        assert_eq!(data["items"]["slot5"]["name"], "item_phase_boots");
        assert!(data["items"]["slot1"].is_null());
        assert_eq!(data["emptyItemSlots"], json!(["slot1"]));
        // Simulate a previous installation, then start twice.
        db.execute_batch("DROP TABLE run_endings;").unwrap();
        analysis::init(&db).unwrap();
        assert_eq!(finished(&db).unwrap(), rows);
        analysis::init(&db).unwrap();
        assert_eq!(finished(&db).unwrap(), rows);
        storage::prune(&db, 1000).unwrap();
        analysis::prune(&db, 1000).unwrap();
        assert_eq!(
            db.query_row("SELECT count(*) FROM run_endings", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            0
        );
    }

    #[test]
    fn ignores_menus_missing_match_incomplete_and_conflicts() {
        let db = ready();
        frames(&db, 1, &[json!({})]);
        frames(&db, 2, &[post(0, "radiant")]);
        frames(
            &db,
            3,
            &[
                json!({"map":{"matchid":"8","game_state":"DOTA_GAMERULES_STATE_GAME_IN_PROGRESS","win_team":"dire"},"hero":{"name":"npc_dota_hero_axe"}}),
            ],
        );
        frames(&db, 4, &[post(4, "dire"), post(5, "dire")]);
        frames(
            &db,
            6,
            &[json!({"map":{"game_state":"POST_GAME","matchid":"7"}})],
        );
        frames(
            &db,
            7,
            &[json!({"map":{"game_state":"POST_GAME"},"hero":{"name":"npc_dota_hero_axe"}})],
        );
        assert!(finished(&db).unwrap().is_empty());
        db.execute_batch("DROP TABLE run_endings;").unwrap();
        analysis::init(&db).unwrap();
        assert!(finished(&db).unwrap().is_empty());
    }

    #[test]
    fn newest_first_restart_dedup_and_disputed_winner() {
        let db = ready();
        frames(&db, 10, &[post(1, "none")]);
        assert_eq!(
            finished(&db).unwrap()[0]["data"]["map"]["win_team"],
            "unknown"
        );
        let mut late = post(1, "radiant");
        late["gold"] = json!(0);
        late["player"]["deaths"] = json!(0);
        frames(&db, 20, &[post(3, "dire")]);
        frames(&db, 30, &[late]);
        let rows = finished(&db).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0]["session"], 30);
        assert_eq!(rows[0]["data"]["map"]["win_team"], "radiant");
        assert_eq!(rows[0]["data"]["player"]["deaths"], 0);
        assert_eq!(rows[0]["data"]["gold"], 0);
        assert_eq!(rows[1]["matchId"], "3");
        frames(&db, 40, &[post(1, "dire")]);
        assert_eq!(
            finished(&db).unwrap()[0]["data"]["map"]["win_team"],
            "unknown"
        );
        frames(
            &db,
            50,
            &[post(7, "radiant"), post(7, "dire"), post(7, "dire")],
        );
        assert_eq!(
            finished(&db).unwrap()[0]["data"]["map"]["win_team"],
            "unknown"
        );
    }

    #[test]
    fn legacy_rollback_appends_and_retention_protects_legacy() {
        let db = ready();
        db.execute(
            "INSERT INTO frames(session,ms,data) VALUES(1,1,?1)",
            [post(11, "dire").to_string()],
        )
        .unwrap();
        analysis::init(&db).unwrap();
        assert_eq!(finished(&db).unwrap().len(), 1);
        db.execute(
            "INSERT INTO frames(session,ms,data) VALUES(2,2,?1)",
            [post(12, "radiant").to_string()],
        )
        .unwrap();
        analysis::init(&db).unwrap();
        analysis::prune(&db, 1).unwrap();
        assert_eq!(finished(&db).unwrap().len(), 2);
        db.execute_batch("DROP TABLE run_endings;").unwrap();
        analysis::init(&db).unwrap();
        assert_eq!(finished(&db).unwrap().len(), 2);
    }

    #[test]
    fn atomic_with_frame_and_summary() {
        let db = ready();
        let tx = db.unchecked_transaction().unwrap();
        let ending = post(78, "dire");
        storage::append(&tx, 1, 1, None, &ending, 0).unwrap();
        analysis::update(&tx, 1, 1, None, &ending).unwrap();
        assert_eq!(finished(&tx).unwrap().len(), 1);
        tx.rollback().unwrap();
        assert!(finished(&db).unwrap().is_empty());
        assert!(storage::page(&db, 1, None).unwrap().0.is_empty());
        assert!(analysis::overview(&db, None).unwrap()["summary"].is_null());
    }

    #[test]
    #[ignore = "requires a copied telemetry DB and a new JSON output path"]
    fn journal_fixture() {
        let path = std::env::var_os("AEGIS_JOURNAL_FIXTURE").unwrap();
        let dest = std::env::var_os("AEGIS_JOURNAL_OUTPUT").unwrap();
        let tmp = tempfile::tempdir().unwrap();
        let copy = tmp.path().join("fixture.db");
        let input =
            Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
        input
            .execute("VACUUM INTO ?1", [copy.to_str().unwrap()])
            .unwrap();
        let db = Connection::open(copy).unwrap();
        storage::init(&db).unwrap();
        analysis::init(&db).unwrap();
        let result = finished(&db).unwrap();
        assert!(!result.is_empty());
        analysis::init(&db).unwrap();
        assert_eq!(finished(&db).unwrap(), result);
        serde_json::to_writer_pretty(std::fs::File::create_new(dest).unwrap(), &result).unwrap();
    }
}

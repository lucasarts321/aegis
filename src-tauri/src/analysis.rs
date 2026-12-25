//! Compact read model for match review. The writer calls update in the frame transaction.
use rusqlite::{params, Connection, OptionalExtension, Result};
use serde_json::{json, Value};
use std::collections::BTreeMap;

pub fn init(db: &Connection) -> Result<()> {
    let tx = db.unchecked_transaction()?;
    tx.execute_batch("
    CREATE TABLE IF NOT EXISTS run_summary(
       session INTEGER PRIMARY KEY, start INTEGER NOT NULL, end INTEGER NOT NULL,
       hero TEXT, match_id TEXT, conflict INTEGER NOT NULL DEFAULT 0,
       frames INTEGER NOT NULL DEFAULT 0, events INTEGER NOT NULL DEFAULT 0,
       gaps INTEGER NOT NULL DEFAULT 0, gold_frames INTEGER NOT NULL DEFAULT 0,
       inventory_frames INTEGER NOT NULL DEFAULT 0, legacy INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS match_sessions ON run_summary(match_id,session);
    CREATE INDEX IF NOT EXISTS retention ON run_summary(legacy,end);
    CREATE TABLE IF NOT EXISTS run_events(
       id INTEGER PRIMARY KEY, session INTEGER NOT NULL, ms INTEGER NOT NULL,
       kind TEXT NOT NULL, detail TEXT NOT NULL, confidence TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS events_for_run ON run_events(session,id);
    CREATE TABLE IF NOT EXISTS legacy_watermark(id INTEGER PRIMARY KEY, last_frame INTEGER NOT NULL);
    INSERT OR IGNORE INTO legacy_watermark VALUES (1,0);")?;
    crate::journal::init(&tx)?;
    if tx.table_exists(None, "frames")? {
        // A v0.2 rollback can append to the old table. Import only new rows.
        let mut q=tx.prepare("SELECT id,session,ms,data FROM frames WHERE id>(SELECT last_frame FROM legacy_watermark WHERE id=1) ORDER BY id")?;
        let mut rows = q.query([])?;
        let mut last = None;
        let mut previous = None;
        let mut last_id = 0;
        while let Some(row) = rows.next()? {
            last_id = row.get::<_, i64>(0)?;
            let session = row.get::<_, i64>(1)?;
            let raw = row.get::<_, String>(3)?;
            let data: Value = serde_json::from_str(&raw).map_err(|err| {
                rusqlite::Error::FromSqlConversionFailure(
                    3,
                    rusqlite::types::Type::Text,
                    Box::new(err),
                )
            })?;
            if last != Some(session) {
                previous = None;
            }
            append(&tx, session, row.get(2)?, previous.as_ref(), &data, true)?;
            last = Some(session);
            previous = Some(data);
        }
        if last_id > 0 {
            tx.execute(
                "UPDATE legacy_watermark SET last_frame=?1 WHERE id=1",
                [last_id],
            )?;
        }
    }
    tx.commit()
}

fn number(v: &Value) -> Option<i64> {
    v.as_i64().or_else(|| v.as_str()?.parse().ok())
}
pub(crate) fn match_id(v: &Value) -> Option<String> {
    let id = &v["map"]["matchid"];
    id.as_u64()
        .or_else(|| id.as_str()?.parse().ok())
        .filter(|n| *n > 0)
        .map(|n| n.to_string())
}
fn label(raw: &str) -> String {
    raw.trim_start_matches("DOTA_GAMERULES_STATE_")
        .trim_start_matches("npc_dota_hero_")
        .trim_start_matches("item_")
        .trim_start_matches("dc_")
        .replace('_', " ")
}
fn inventory<'a>(items: &'a serde_json::Map<String, Value>) -> BTreeMap<&'a str, i32> {
    let mut map = BTreeMap::new();
    for name in items.values().filter_map(|v| v["name"].as_str()) {
        *map.entry(name).or_default() += 1;
    }
    map
}
pub fn update(
    db: &Connection,
    session: i64,
    ms: i64,
    prev: Option<&Value>,
    data: &Value,
) -> Result<()> {
    append(db, session, ms, prev, data, false)
}

fn append(
    db: &Connection,
    session: i64,
    ms: i64,
    prev: Option<&Value>,
    data: &Value,
    legacy: bool,
) -> Result<()> {
    let hero = data["hero"]["name"].as_str().filter(|s| !s.is_empty());
    let mid = match_id(data);
    let old = db
        .prepare_cached("SELECT end,match_id FROM run_summary WHERE session=?1")?
        .query_row([session], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, Option<String>>(1)?))
        })
        .optional()?;
    let mut count = 0;
    let mut event = |kind: &str, detail: String, confidence: &str| -> Result<()> {
        db.prepare_cached(
            "INSERT INTO run_events(session,ms,kind,detail,confidence) VALUES(?1,?2,?3,?4,?5)",
        )?
        .execute(params![session, ms, kind, detail, confidence])?;
        count += 1;
        Ok(())
    };
    let mut gap = false;
    let mut conflict = false;
    if let Some((end, prior_id)) = old {
        let delta = ms.saturating_sub(end);
        if delta > 20000 {
            gap = true;
            event(
                "Gap",
                format!(
                    "{}s between stored changes. The game may have been idle.",
                    delta / 1000
                ),
                "inferred",
            )?;
        }
        if delta < 0 {
            event(
                "Timing",
                "Received out of timestamp order".into(),
                "observed",
            )?;
        }
        if let Some(id) = &mid {
            if let Some(prior) = prior_id {
                conflict = prior != *id;
                if conflict {
                    event(
                        "Match conflict",
                        "Multiple match IDs in one session. Linking disabled.".into(),
                        "observed",
                    )?;
                }
            } else {
                event("Match identified", id.clone(), "observed")?;
            }
        }
    } else {
        event("Session", "First saved snapshot".into(), "observed")?;
    }
    let prev = prev.unwrap_or(&Value::Null);
    if let Some(h) = hero {
        if Some(h) != prev["hero"]["name"].as_str() {
            event("Hero", label(h), "observed")?;
        }
    }
    if let Some(phase) = data["map"]["game_state"].as_str() {
        if Some(phase) != prev["map"]["game_state"].as_str() {
            event("Phase", label(phase), "observed")?;
        }
    }
    if let (Some(a), Some(b)) = (
        prev["hero"]["alive"].as_bool(),
        data["hero"]["alive"].as_bool(),
    ) {
        if a != b {
            event(
                "Hero status",
                if b { "Alive" } else { "Dead" }.into(),
                "observed",
            )?;
        }
    }
    for (group, key, name) in [
        ("hero", "level", "Level"),
        ("player", "deaths", "Deaths"),
        ("player", "lives", "Lives"),
    ] {
        if let (Some(a), Some(b)) = (number(&prev[group][key]), number(&data[group][key])) {
            if a != b {
                event(name, format!("{a} → {b}"), "observed")?;
            }
        }
    }
    if let (Some(a), Some(b)) = (prev["items"].as_object(), data["items"].as_object()) {
        if a != b {
            let before = inventory(a);
            let after = inventory(b);
            for (left, right, kind) in [
                (&before, &after, "Item removed"),
                (&after, &before, "Item added"),
            ] {
                for (name, n) in left {
                    let diff = n - right.get(name).copied().unwrap_or_default();
                    if diff > 0 {
                        let mut text = label(name);
                        if diff > 1 {
                            text.push_str(&format!(" ×{diff}"));
                        }
                        event(kind, text, "observed")?;
                    }
                }
            }
        }
    }
    // Small gold ticks remain available in the snapshots. Spending is not proof of purchase.
    let gold = number(&data["gold"]);
    if let (Some(a), Some(b)) = (number(&prev["gold"]), gold) {
        if a.abs_diff(b) >= 100 {
            event("Gold", format!("{a} → {b}"), "observed")?;
        }
    }
    db.prepare_cached("INSERT INTO run_summary
      (session,start,end,hero,match_id,frames,events,gaps,gold_frames,inventory_frames,legacy)
      VALUES(?1,?2,?2,?3,?4,1,?5,?6,?7,?8,?9)
      ON CONFLICT(session) DO UPDATE SET
      end=max(end,excluded.end),hero=coalesce(excluded.hero,hero),
      match_id=coalesce(match_id,excluded.match_id),conflict=max(conflict,?10),
      frames=frames+1,events=events+excluded.events,gaps=gaps+excluded.gaps,
      gold_frames=gold_frames+excluded.gold_frames,inventory_frames=inventory_frames+excluded.inventory_frames,
      legacy=max(legacy,excluded.legacy)")?
      .execute(params![session,ms,hero,mid,count,gap,gold.is_some(),data["items"].is_object(),legacy,conflict])?;
    if let Some(id) = mid {
        if !conflict && crate::journal::is_post_game(data) {
            crate::journal::record(db, session, ms, &id, data, prev)?;
        }
    }
    Ok(())
}

pub fn overview(db: &Connection, selected: Option<i64>) -> Result<Value> {
    let sessions = db
        .prepare_cached("SELECT session FROM run_summary ORDER BY session DESC LIMIT 100")?
        .query_map([], |r| r.get::<_, i64>(0))?
        .collect::<Result<Vec<_>>>()?;
    let session = selected.or_else(|| sessions.first().copied()).unwrap_or(0);
    let mut summary=db.prepare_cached("SELECT start,end,hero,CASE WHEN conflict=0 THEN match_id END,frames,events,gaps,gold_frames,inventory_frames,legacy,conflict FROM run_summary WHERE session=?1")?
       .query_row([session],|r|Ok(json!({"start":r.get::<_,i64>(0)?,"end":r.get::<_,i64>(1)?,"hero":r.get::<_,Option<String>>(2)?,
       "matchId":r.get::<_,Option<String>>(3)?,"frames":r.get::<_,i64>(4)?,"events":r.get::<_,i64>(5)?,
       "gaps":r.get::<_,i64>(6)?,"goldFrames":r.get::<_,i64>(7)?,"inventoryFrames":r.get::<_,i64>(8)?,
       "legacy":r.get::<_,bool>(9)?,"matchConflict":r.get::<_,bool>(10)?,"related":[]}))).optional()?.unwrap_or(Value::Null);
    if let Some(id) = summary["matchId"].as_str() {
        let related=db.prepare_cached("SELECT session FROM run_summary WHERE match_id=?1 AND session<>?2 AND conflict=0 ORDER BY session DESC")?
            .query_map(params![id,session],|r|r.get::<_,i64>(0))?.collect::<Result<Vec<_>>>()?;
        summary["related"] = json!(related);
    }
    let events=db.prepare_cached("SELECT ms,kind,detail,confidence FROM run_events WHERE session=?1 ORDER BY id DESC LIMIT 30")?
        .query_map([session],|r|Ok(json!({"ms":r.get::<_,i64>(0)?,"kind":r.get::<_,String>(1)?,"detail":r.get::<_,String>(2)?,"confidence":r.get::<_,String>(3)?})))?
        .collect::<Result<Vec<_>>>()?;
    Ok(json!({"sessions":sessions,"session":session,"summary":summary,"events":events}))
}
pub fn expired(db: &Connection, cutoff: i64) -> Result<Vec<i64>> {
    let mut query = db.prepare_cached(
        "SELECT session FROM run_summary WHERE legacy=0 AND end<?1 ORDER BY end,session",
    )?;
    let rows = query.query_map([cutoff], |r| r.get(0))?.collect();
    rows
}
pub fn prune(db: &Connection, session: i64) -> Result<()> {
    if db.execute(
        "DELETE FROM run_summary WHERE session=?1 AND legacy=0",
        [session],
    )? > 0
    {
        db.execute("DELETE FROM run_events WHERE session=?1", [session])?;
        db.execute("DELETE FROM run_endings WHERE session=?1", [session])?;
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    fn db() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        init(&db).unwrap();
        db
    }
    #[test]
    fn late_match_links_and_conflict_isolation() {
        let db = db();
        assert!(overview(&db, None).unwrap()["summary"].is_null());
        let pending = json!({"map":{"matchid":"0"},"hero":{"name":"npc_dota_hero_dawnbreaker"}});
        let known = json!({"map":{"matchid":72},"gold":0});
        let resumed = json!({"map":{"matchid":"72"}});
        update(&db, 1, 1, None, &pending).unwrap();
        update(&db, 1, 2, Some(&pending), &known).unwrap();
        update(&db, 1, 3, Some(&known), &pending).unwrap();
        update(&db, 5, 5, None, &resumed).unwrap();
        let snap = overview(&db, Some(1)).unwrap();
        assert_eq!(snap["summary"]["related"], json!([5]));
        assert_eq!(snap["summary"]["goldFrames"], 1);
        assert_eq!(snap["summary"]["hero"], "npc_dota_hero_dawnbreaker");
        update(&db, 5, 6, Some(&resumed), &json!({"map":{"matchid":73}})).unwrap();
        assert_eq!(
            overview(&db, None).unwrap()["summary"]["matchConflict"],
            true
        );
        assert_eq!(
            overview(&db, Some(1)).unwrap()["summary"]["related"],
            json!([])
        );
    }
    #[test]
    fn events_preserve_item_multiplicity_and_unknowns() {
        let db = db();
        let item = json!({"name":"item_dc_cloak"});
        let first = json!({"items":{"slot0":item},"gold":2756});
        let second = json!({"items":{"slot1":item},"gold":2756});
        let third = json!({"items":{"slot0":item,"slot1":item},"gold":1829});
        update(&db, 1, 1, None, &first).unwrap();
        update(&db, 1, 2, Some(&first), &second).unwrap();
        update(&db, 1, 3, Some(&second), &third).unwrap();
        update(&db, 1, 30000, Some(&third), &json!({})).unwrap();
        let result = overview(&db, None).unwrap();
        assert_eq!(result["summary"]["frames"], 4);
        assert_eq!(result["summary"]["events"], 4);
        assert_eq!(result["summary"]["gaps"], 1);
        assert_eq!(result["events"][0]["confidence"], "inferred");
        assert_eq!(result["events"][2]["kind"], "Item added");
        assert_eq!(result["events"][2]["detail"], "cloak");
        assert!(expired(&db, 30000).unwrap().is_empty());
        assert_eq!(expired(&db, 30001).unwrap(), vec![1]);
        prune(&db, 1).unwrap();
        assert_eq!(overview(&db, Some(1)).unwrap()["events"], json!([]));
    }
    #[test]
    fn legacy_backfill_is_incremental_and_protected() {
        let db = db();
        db.execute_batch(
            "CREATE TABLE frames(id INTEGER PRIMARY KEY,session,ms,data);
     INSERT INTO frames VALUES(1,1,1,'{}');",
        )
        .unwrap();
        init(&db).unwrap();
        db.execute("INSERT INTO frames VALUES(2,1,2,'{}')", [])
            .unwrap();
        init(&db).unwrap();
        init(&db).unwrap();
        assert!(expired(&db, 100).unwrap().is_empty());
        prune(&db, 1).unwrap();
        assert_eq!(overview(&db, None).unwrap()["summary"]["frames"], 2);
    }
}

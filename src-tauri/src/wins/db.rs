use super::{err, now, DbResult};
use rusqlite::{params, Connection};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::Path;

pub(super) fn open(path: &Path) -> DbResult<Connection> {
    let conn = Connection::open(path).map_err(err)?;
    conn.execute_batch("
 CREATE TABLE IF NOT EXISTS options(id INTEGER PRIMARY KEY CHECK(id=1),automatic INTEGER NOT NULL DEFAULT 1,enabled INTEGER NOT NULL DEFAULT 1,attempt INTEGER NOT NULL DEFAULT 0,updated INTEGER);
 INSERT OR IGNORE INTO options(id) VALUES(1);
 CREATE TABLE IF NOT EXISTS builds(match_id INTEGER NOT NULL,hero TEXT NOT NULL,eligible INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(match_id,hero));
 CREATE INDEX IF NOT EXISTS by_hero ON builds(hero,eligible,match_id DESC);
 CREATE TABLE IF NOT EXISTS checked(match_id INTEGER PRIMARY KEY,verified INTEGER NOT NULL,at_ms INTEGER NOT NULL);
 ").map_err(err)?;
    Ok(conn)
}
pub(super) fn options(conn: &Connection) -> DbResult<(bool, bool, i64, Option<i64>)> {
    conn.query_row(
        "SELECT automatic,enabled,attempt,updated FROM options WHERE id=1",
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )
    .map_err(err)
}
pub(super) fn rows(conn: &Connection) -> DbResult<Vec<Value>> {
    let mut st = conn
        .prepare("SELECT payload FROM builds ORDER BY match_id DESC,hero")
        .map_err(err)?;
    let result = st
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(err)?
        .map(|raw| serde_json::from_str(&raw.map_err(err)?).map_err(err))
        .collect();
    result
}
pub(super) fn checked(conn: &Connection, verified_only: bool) -> DbResult<HashSet<u64>> {
    let mut st = conn
        .prepare("SELECT match_id FROM checked WHERE verified>=?1 AND at_ms>?2")
        .map_err(err)?;
    let rows = st
        .query_map(params![verified_only, now() - 30 * 86400000i64], |r| {
            r.get(0)
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)?;
    Ok(rows)
}
pub(super) fn counts(conn: &Connection) -> DbResult<HashMap<String, u32>> {
    let mut st = conn
        .prepare("SELECT hero,count(*) FROM builds WHERE eligible=1 GROUP BY hero")
        .map_err(err)?;
    let rows = st
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)?;
    Ok(rows)
}
pub(super) fn commit(conn: &Connection, id: u64, rows: &[Value]) -> DbResult<()> {
    let tx = conn.unchecked_transaction().map_err(err)?;
    let ready = rows.iter().any(|v| v["enabled"] == true);
    for v in rows {
        let name = v["hero"].as_str().ok_or("Missing hero.")?;
        let active = v["enabled"] == true;
        tx.execute("INSERT INTO builds(match_id,hero,eligible,payload) VALUES(?1,?2,?3,?4)
       ON CONFLICT(match_id,hero) DO UPDATE SET eligible=excluded.eligible,payload=excluded.payload WHERE excluded.eligible>=builds.eligible",
       params![id,name,active,v.to_string()]).map_err(err)?;
        tx.execute("DELETE FROM builds WHERE rowid IN (SELECT rowid FROM builds WHERE hero=?1 AND eligible=?2 ORDER BY match_id DESC LIMIT -1 OFFSET ?3)",params![name,active,if active{40}else{4}]).map_err(err)?;
    }
    tx.execute("INSERT INTO checked VALUES(?1,?2,?3) ON CONFLICT(match_id) DO UPDATE SET verified=max(checked.verified,excluded.verified),at_ms=excluded.at_ms",params![id,ready,now()]).map_err(err)?;
    tx.execute(
        "DELETE FROM checked WHERE at_ms<?1",
        [now() - 30 * 86400000i64],
    )
    .map_err(err)?;
    tx.execute("UPDATE options SET updated=?1 WHERE id=1", [now()])
        .map_err(err)?;
    tx.commit().map_err(err)
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn distinct_heroes_share_a_match_and_survive_reopen() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("wins.sqlite3");
        let c = open(&path).unwrap();
        assert_eq!(options(&c).unwrap(), (true, true, 0, None));
        for i in 0..50 {
            commit(
                &c,
                i,
                &[
                    json!({"hero":"Lina","enabled":true}),
                    json!({"hero":"Hoodwink","enabled":true}),
                ],
            )
            .unwrap()
        }
        commit(&c, 49, &[json!({"hero":"Hoodwink","enabled":false})]).unwrap();
        assert!(commit(&c, 50, &[json!({"hero":"Axe","enabled":true}), Value::Null]).is_err());
        drop(c);
        let c = open(&path).unwrap();
        assert_eq!(rows(&c).unwrap().len(), 80);
        assert_eq!(checked(&c, true).unwrap().len(), 50);
        assert_eq!(counts(&c).unwrap()["Hoodwink"], 40);
    }
}

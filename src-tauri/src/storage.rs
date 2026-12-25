//! V3 stores independent compressed snapshots every 50 samples, with sparse
//! changes between them. Reading one page never requires replaying the match.
use flate2::{read::ZlibDecoder, write::ZlibEncoder, Compression};
use rusqlite::{params, types::Type, Connection, Error, Result};
use serde_json::{json, Map, Value};
use std::io::{self, Read, Write};

const PAGE: usize = 50;
const LIMIT: u64 = 4 * 1024 * 1024;
const ZLIB: i64 = 1;
const PATCH: i64 = 2;

pub fn init(db: &Connection) -> Result<()> {
    db.execute_batch("
        CREATE TABLE IF NOT EXISTS frames(id INTEGER PRIMARY KEY,session INTEGER NOT NULL,ms INTEGER NOT NULL,data TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS timeline ON frames(session,id);
        CREATE TABLE IF NOT EXISTS frames_v3(
            id INTEGER PRIMARY KEY AUTOINCREMENT, session INTEGER NOT NULL,
            ms INTEGER NOT NULL, ordinal INTEGER NOT NULL, codec INTEGER NOT NULL,
            payload BLOB NOT NULL);
        CREATE INDEX IF NOT EXISTS timeline_v3 ON frames_v3(session,id);
        INSERT INTO sqlite_sequence(name,seq)
            SELECT 'frames_v3',max(1099511627776,coalesce((SELECT max(id) FROM frames),0))
            WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name='frames_v3');
    ")
}

fn invalid(why: &'static str) -> Error {
    Error::FromSqlConversionFailure(
        0,
        Type::Blob,
        Box::new(io::Error::new(io::ErrorKind::InvalidData, why)),
    )
}

// Object nodes merge recursively. A scalar (including null) replaces an
// existing value, [value] replaces a subtree and [] explicitly removes it.
fn diff(old: &Value, new: &Value) -> Value {
    match (old, new) {
        (Value::Object(a), Value::Object(b)) => {
            let mut out = Map::new();
            for (k, v) in b {
                match a.get(k) {
                    Some(p) if p == v => {}
                    Some(p) => {
                        out.insert(k.clone(), diff(p, v));
                    }
                    None => {
                        out.insert(k.clone(), Value::Array(vec![v.clone()]));
                    }
                }
            }
            for k in a.keys().filter(|k| !b.contains_key(*k)) {
                out.insert(k.clone(), Value::Array(Vec::new()));
            }
            Value::Object(out)
        }
        _ if new.is_object() || new.is_array() => Value::Array(vec![new.clone()]),
        _ => new.clone(),
    }
}

fn apply(current: &mut Value, patch: Value) -> Result<()> {
    match patch {
        Value::Object(changes) => {
            let dst = current
                .as_object_mut()
                .ok_or_else(|| invalid("Expected object baseline"))?;
            for (key, v) in changes {
                if v.as_array().is_some_and(Vec::is_empty) {
                    dst.remove(&key)
                        .ok_or_else(|| invalid("Invalid delta deletion"))?;
                } else {
                    apply(dst.entry(key).or_insert(Value::Null), v)?;
                }
            }
        }
        Value::Array(mut one) if one.len() == 1 => *current = one.pop().unwrap(),
        Value::Array(_) => return Err(invalid("Unexpected replacement length")),
        scalar => *current = scalar,
    }
    Ok(())
}

fn encode(data: &Value, prev: Option<&Value>) -> Result<(i64, Vec<u8>)> {
    let mut codec = 0;
    let patch;
    let src = if let Some(old) = prev {
        codec = PATCH;
        patch = diff(old, data);
        &patch
    } else {
        data
    };
    let raw = serde_json::to_vec(src).map_err(|e| Error::ToSqlConversionFailure(Box::new(e)))?;
    if raw.len() as u64 > LIMIT {
        return Err(invalid("Snapshot exceeds size limit"));
    }
    if raw.len() >= 384 {
        let mut enc = ZlibEncoder::new(Vec::new(), Compression::fast());
        enc.write_all(&raw)
            .map_err(|e| Error::ToSqlConversionFailure(Box::new(e)))?;
        let packed = enc
            .finish()
            .map_err(|e| Error::ToSqlConversionFailure(Box::new(e)))?;
        if packed.len() + 32 < raw.len() {
            return Ok((codec | ZLIB, packed));
        }
    }
    Ok((codec, raw))
}

fn decode(codec: i64, bytes: &[u8]) -> Result<Value> {
    if !(0..=3).contains(&codec) || bytes.len() as u64 > LIMIT {
        return Err(invalid("Unknown snapshot codec or length"));
    }
    let mut unpacked = Vec::new();
    let raw = if codec & ZLIB != 0 {
        ZlibDecoder::new(bytes)
            .take(LIMIT + 1)
            .read_to_end(&mut unpacked)
            .map_err(|_| invalid("Corrupt compressed snapshot"))?;
        if unpacked.len() as u64 > LIMIT {
            return Err(invalid("Invalid expanded snapshot size"));
        }
        &unpacked[..]
    } else {
        bytes
    };
    serde_json::from_slice(raw)
        .map_err(|e| Error::FromSqlConversionFailure(0, Type::Blob, Box::new(e)))
}

pub fn append(
    db: &Connection,
    session: i64,
    ms: i64,
    prev: Option<&Value>,
    data: &Value,
    ordinal: i64,
) -> Result<i64> {
    let (codec, payload) = encode(data, prev.filter(|_| ordinal % PAGE as i64 != 0))?;
    db.prepare_cached("INSERT INTO frames_v3(session,ms,ordinal,codec,payload) VALUES(?,?,?,?,?)")?
        .insert(params![session, ms, ordinal, codec, payload])
}

// Read in descending ID order until there is a baseline for the oldest row
// to display. The extra row determines whether another page is available.
pub fn page(db: &Connection, session: i64, before: Option<i64>) -> Result<(Vec<Value>, bool)> {
    let cursor = before.unwrap_or(i64::MAX);
    let mut stmt=db.prepare_cached("SELECT id,ms,ordinal,codec,payload FROM frames_v3 WHERE session=? AND id<? ORDER BY id DESC LIMIT ?")?;
    let mut rows = stmt.query(params![session, cursor, 2 * PAGE as i64])?;
    let mut chunk = Vec::<(i64, i64, i64, i64, Value)>::new();
    let mut more = false;
    while let Some(row) = rows.next()? {
        let codec: i64 = row.get(3)?;
        let data = decode(
            codec,
            row.get_ref(4)?
                .as_blob()
                .map_err(|_| invalid("Expected snapshot blob"))?,
        )?;
        chunk.push((row.get(0)?, row.get(1)?, row.get(2)?, codec, data));
        if chunk.len() >= PAGE && codec & PATCH == 0 {
            more = chunk.len() > PAGE || rows.next()?.is_some();
            break;
        }
    }
    let mut current = Value::Null;
    let mut previous = None;
    let mut out = Vec::with_capacity(PAGE);
    for (index, (id, ms, ordinal, codec, data)) in chunk.into_iter().enumerate().rev() {
        if codec & PATCH == 0 {
            current = data
        } else {
            if previous != ordinal.checked_sub(1) || previous.is_none() {
                return Err(invalid("Incomplete snapshot chain"));
            }
            apply(&mut current, data)?;
        }
        previous = Some(ordinal);
        if index < PAGE {
            out.push(json!({"id":id,"ms":ms,"data":current}));
        }
    }
    out.reverse();
    if !more {
        let mut legacy = db.prepare_cached(
            "SELECT id,ms,data FROM frames WHERE session=? AND id<? ORDER BY id DESC LIMIT ?",
        )?;
        let mut old = legacy.query(params![session, cursor, (PAGE + 1 - out.len()) as i64])?;
        while let Some(row) = old.next()? {
            if out.len() == PAGE {
                more = true;
                break;
            }
            let raw: String = row.get(2)?;
            let data = decode(0, raw.as_bytes())?;
            out.push(json!({"id":row.get::<_,i64>(0)?,"ms":row.get::<_,i64>(1)?,"data":data}));
        }
    }
    Ok((out, more))
}

pub fn prune(db: &Connection, session: i64) -> Result<()> {
    db.execute("DELETE FROM frames_v3 WHERE session=?", [session])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn changes_distinguish_null_removal_and_arrays() {
        let cases = [
            json!({}),
            json!({"a":1,"b":null,"c":{"x":0}}),
            json!({"a":[],"b":{"x":[null]},"c":false}),
            json!({"a":null,"c":{"x":null}}),
            json!([]),
            Value::Null,
        ];
        for from in &cases {
            for to in &cases {
                let mut v = from.clone();
                apply(&mut v, diff(from, to)).unwrap();
                assert_eq!(&v, to)
            }
        }
    }
    #[test]
    fn pages_roundtrip_across_legacy_and_restart() {
        let db = Connection::open_in_memory().unwrap();
        init(&db).unwrap();
        db.execute("INSERT INTO frames VALUES(1,7,1,'{}')", [])
            .unwrap();
        let mut prev = None;
        let mut expected = vec![json!({})];
        for n in 0..124 {
            let v = json!({"constant":"abc".repeat(500),"n":n,"items":if n%2==1{json!({"slot1":{"name":"item_dc_cloak"}})}else{json!({})}});
            let id = append(
                &db,
                7,
                n + 2,
                if n == 17 { None } else { prev.as_ref() },
                &v,
                n,
            )
            .unwrap();
            assert!(id > 1);
            prev = Some(v.clone());
            expected.push(v);
        }
        init(&db).unwrap();
        assert!(
            db.query_row("SELECT COUNT(*) FROM frames_v3 WHERE codec=1", [], |r| r
                .get::<_, i64>(0))
                .unwrap()
                >= 3
        );
        let mut before = None;
        for len in [50, 50, 25] {
            let (page, more) = page(&db, 7, before).unwrap();
            assert_eq!(page.len(), len);
            assert_eq!(more, len == 50);
            for row in page {
                assert_eq!(row["data"], expected.pop().unwrap());
                before = row["id"].as_i64();
            }
        }
        assert!(expected.is_empty());
        prune(&db, 7).unwrap();
        assert_eq!(page(&db, 7, None).unwrap().0.len(), 1);
    }
    #[test]
    fn no_silent_reconstruction_on_missing_delta() {
        let db = Connection::open_in_memory().unwrap();
        init(&db).unwrap();
        append(&db, 3, 1, None, &json!({}), 0).unwrap();
        append(&db, 3, 3, Some(&json!({})), &json!({"gold":45}), 2).unwrap();
        assert!(page(&db, 3, None).is_err());
    }
}

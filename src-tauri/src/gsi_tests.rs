use super::*;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

#[tokio::test]
async fn busy_receiver_recovers_without_relaunch_or_a_second_writer() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path().to_owned();
    let db = dir.join("telemetry.sqlite3");
    let key = uuid::Uuid::new_v4().simple().to_string();
    std::fs::write(dir.join("gsi.key"), &key).unwrap();
    let other = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = other.local_addr().unwrap();
    let service = Service::new(Err("Starting GSI.".into()));
    let supervisor = service.clone();
    let task = tokio::spawn(async move {
        supervise(supervisor, &dir, addr.port(), Duration::from_millis(25)).await;
    });
    tokio::time::timeout(Duration::from_secs(5), async {
        let port_label = format!("Port {}", addr.port());
        loop {
            let status = live_snapshot(&service);
            if status["error"].as_str().is_some_and(|s| s.contains(&port_label)) {
                assert_eq!(status["enabled"], false);
                assert!(status["error"].as_str().unwrap().contains("Retrying"));
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        tokio::time::sleep(Duration::from_millis(80)).await;
        assert!(!db.exists(), "no migration or writer while another app owns GSI");
        drop(other);
        while service.channel().is_err() {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        let mut stream = tokio::net::TcpStream::connect(addr).await.unwrap();
        let body = json!({"provider":{"appid":570},"player":{"gold":492}}).to_string();
        let request = format!("POST /gsi/{key} HTTP/1.1\r\nHost: {addr}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).await.unwrap();
        assert!(response.starts_with("HTTP/1.1 200"));
        let state = live_snapshot(&service);
        assert!(state["error"].is_null());
        assert_eq!(state["enabled"], true);
        assert_eq!(state["live"]["gold"], 492);
        let report = service.channel().unwrap().report(None, None).unwrap();
        assert_eq!(report["metrics"]["written"], 1);
    })
    .await
    .expect("receiver did not recover");
    task.abort();
    let _ = task.await;
}

#[tokio::test]
async fn receiver_distinguishes_setup_and_storage_errors_from_a_busy_port() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path();
    let service = Service::new(Err("Starting GSI.".into()));
    let mut writer = None;
    std::fs::write(dir.join("gsi.key"), "invalid").unwrap();
    let error = receive(&service, dir, 0, &mut writer).await.unwrap_err();
    assert!(error.contains("Invalid GSI setup key"));
    assert!(!dir.join("telemetry.sqlite3").exists());
    std::fs::write(dir.join("gsi.key"), "a".repeat(32)).unwrap();
    std::fs::create_dir(dir.join("telemetry.sqlite3")).unwrap();
    let error = receive(&service, dir, 0, &mut writer).await.unwrap_err();
    assert!(error.contains("telemetry database"));
    assert!(writer.is_none());
}

#[tokio::test]
async fn simulated_shop_over_http() {
    let temp = tempfile::tempdir().unwrap();
    let store = open(&temp.path().join("shop.db")).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let app = router("test", store.clone());
    let task = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let send = |key: &'static str, origin: &'static str, v: V| async move {
        let mut c = tokio::net::TcpStream::connect(addr).await.unwrap();
        let data = v.to_string();
        let req=format!("POST /gsi/{key} HTTP/1.1\r\nHost: {addr}\r\n{origin}Content-Length: {}\r\nConnection: close\r\n\r\n{data}",data.len());
        c.write_all(req.as_bytes()).await.unwrap();
        let mut response = String::new();
        c.read_to_string(&mut response).await.unwrap();
        response[9..12].to_owned()
    };
    let mut v = json!({"provider":{"appid":570},"map":{"matchid":"12345","customgamename":"sample"},"hero":{"name":"npc_dota_hero_dawnbreaker","level":22},"player":{"steamid":"PRIVATE","name":"PRIVATE","gold_reliable":2000,"gold_unreliable":756},"items":{},"abilities":{"ability0":{"name":"solar_guardian","cooldown":2}},"auth":{"token":"PRIVATE"}});
    assert_eq!(send("wrong", "", v.clone()).await, "404");
    assert_eq!(
        send("test", "Origin: http://example.org\r\n", v.clone()).await,
        "403"
    );
    assert_eq!(
        send("test", "", json!({"provider":{"appid":730}})).await,
        "400"
    );
    for _ in 0..3 {
        assert_eq!(send("test", "", v.clone()).await, "200");
    }
    v["player"]["gold"] = json!(1829);
    v["items"] = json!({"slot0":{"name":"item_dc_cloak"},"slot1":{"name":"item_dc_cloak"}});
    assert_eq!(send("test", "", v.clone()).await, "200");
    v["player"]["gold"] = json!(1149);
    assert_eq!(send("test", "", v).await, "200");
    let r = store.report(None, None).unwrap();
    assert!(!r.to_string().contains("PRIVATE"));
    let rows = r["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 3);
    assert_eq!(rows[0]["data"]["gold"], 1149);
    assert_eq!(rows[1]["data"]["gold"], 1829);
    assert_eq!(rows[2]["data"]["gold"], 2756);
    assert_eq!(rows[0]["data"]["items"]["slot1"]["base"], "item_cloak");
    assert_eq!(rows[0]["data"]["abilities"]["ability0"]["cooldown"], 2);
    task.abort();
}
#[test]
fn handles_gaps_pause_paging_and_match_changes() {
    let mut log = init_db(Connection::open_in_memory().unwrap()).unwrap();

    for t in 1..61 {
        log.record(json!({"map":{"matchid":"25"},"gold":t}), t)
            .unwrap()
    }
    let page = read_page(&log.db, None, None).unwrap();
    assert_eq!(page["more"], true);
    assert_eq!(
        read_page(&log.db, Some(1), page["rows"][49]["id"].as_i64()).unwrap()["rows"]
            .as_array()
            .unwrap()
            .len(),
        10
    );
    log.record(json!({"map":{"matchid":26}}), 61).unwrap();
    log.record(json!({"hero":{}}), 100000).unwrap();
    log.state.enabled = false;
    log.record(json!({"gold":42}), 100001).unwrap();
    let r = read_page(&log.db, None, None).unwrap();
    assert_eq!(r["sessions"], json!([100000, 61, 1]));
    assert_eq!(log.state.last, 100000);
}
#[test]
fn restart_reopens_saved_match() {
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    std::fs::create_dir(&dir).unwrap();
    let path = dir.join("test.sqlite3");
    {
        let mut db = init_db(Connection::open(&path).unwrap()).unwrap();
        let v = json!({"map":{"matchid":"860"},"player":{"gold":0,"souvenir_choices":"PRIVATE","deaths":2}});
        db.record(normalize(&v).unwrap(), 700).unwrap();
    }
    {
        let db = init_db(Connection::open(&path).unwrap()).unwrap();
        let result = read_page(&db.db, None, None).unwrap();
        assert_eq!(db.state.last, 0);
        let row = &result["rows"][0]["data"];
        assert_eq!(row["gold"], 0);
        assert_eq!(row["eventFields"][0], "player.souvenir_choices");
        assert!(!row.to_string().contains("PRIVATE"));
    }
    std::fs::remove_file(path).unwrap();
    std::fs::remove_dir(dir).unwrap();
}
#[test]
#[ignore = "Local disk benchmark, run explicitly in release mode"]
fn telemetry_benchmark() {
    use std::time::Instant;
    let path = std::env::temp_dir().join(format!("aegis-bench-{}.sqlite", uuid::Uuid::new_v4()));
    let mut log = init_db(Connection::open(&path).unwrap()).unwrap();

    let mut v = json!({"provider":{"appid":570},"map":{"game_state":"DOTA_GAMERULES_STATE_GAME_IN_PROGRESS"},"hero":{"name":"npc_dota_hero_dawnbreaker","health":2323,"max_health":2600,"level":22,"alive":true,"mana":1050},"player":{"gold":2756,"kills":150,"deaths":3},"abilities":{},"items":{}});
    for i in 0..6 {
        v["items"][format!("slot{i}")] =
            json!({"name":"item_dc_cloak","charges":0,"can_cast":false,"cooldown":0});
        v["abilities"][format!("ability{i}")] =
            json!({"name":"dawnbreaker_solar_guardian","level":3,"cooldown":5,"can_cast":false});
    }
    let mut writes = vec![];
    let start = Instant::now();
    for i in 0..360000i64 {
        v["map"]["matchid"] = json!(1000 + i / 3600);
        v["map"]["clock_time"] = json!((i % 3600) / 2);
        v["player"]["gold"] = json!(i % 5000);
        let body = v.to_string();
        let t = Instant::now();
        let parsed = serde_json::from_str(&body).unwrap();
        log.record(normalize(&parsed).unwrap(), 1800000000000 + i * 500)
            .unwrap();
        writes.push(t.elapsed().as_nanos());
        if [3600, 36000, 360000].contains(&(i + 1)) {
            let mut reads = vec![];
            for _ in 0..40 {
                let t = Instant::now();
                let r = read_page(&log.db, None, None).unwrap();
                let out = r.to_string();
                std::hint::black_box(&out);
                reads.push(t.elapsed().as_nanos());
                assert_eq!(r["rows"][0]["data"]["gold"], i % 5000);
                assert_eq!(
                    r["sessions"].as_array().unwrap().len(),
                    (i + 1) as usize / 3600
                );
            }
            reads.sort_unstable();
            println!(
                "{} frames read median {:.2}ms p95 {:.2}ms",
                i + 1,
                reads[19] as f64 / 1e6,
                reads[37] as f64 / 1e6
            );
        }
    }
    println!("elapsed {:?}", start.elapsed());
    writes.sort_unstable();
    println!(
        "write median {:.3}ms p95 {:.3}ms p99 {:.3}ms max {:.3}ms",
        writes[179999] as f64 / 1e6,
        writes[341999] as f64 / 1e6,
        writes[356399] as f64 / 1e6,
        writes[359999] as f64 / 1e6
    );
    drop(log);

    println!("{} bytes", std::fs::metadata(&path).unwrap().len());
    let db = Connection::open(&path).unwrap();
    assert_eq!(
        db.query_row("SELECT COUNT(*) FROM frames_v3", [], |row| row
            .get::<_, i64>(0))
            .unwrap(),
        360000
    );
    drop(db);
    std::fs::remove_file(path).unwrap();
}

#[test]
fn failed_transaction_does_not_publish_or_break_delta_chain() {
    let mut writer = init_db(Connection::open_in_memory().unwrap()).unwrap();
    writer.record(json!({"gold":1}), 1).unwrap();
    writer.db.execute_batch("CREATE TRIGGER fail BEFORE UPDATE ON run_summary BEGIN SELECT RAISE(ABORT,'simulated failure');END;").unwrap();
    assert!(writer.record(json!({"gold":2}), 2).is_err());
    assert_eq!(writer.state.written, 1);
    assert_eq!(writer.state.value.as_deref().unwrap()["gold"], 1);
    writer.db.execute_batch("DROP TRIGGER fail;").unwrap();
    writer.record(json!({"gold":3}), 3).unwrap();
    let r = read_page(&writer.db, None, None).unwrap();
    assert_eq!(r["rows"].as_array().unwrap().len(), 2);
    assert_eq!(r["rows"][0]["data"]["gold"], 3);
}
#[test]
fn retention_respects_legacy_active_and_opt_in() {
    let mut w = init_db(Connection::open_in_memory().unwrap()).unwrap();
    w.db.execute("INSERT INTO frames VALUES(1,1,1,'{}')", [])
        .unwrap();
    analysis::init(&w.db).unwrap();
    for n in 2..5 {
        w.record(json!({"map":{"matchid":n}}), n).unwrap()
    }
    w.apply(Action::Retain(0)).unwrap();
    assert!(w.apply(Action::Retain(1)).is_err());
    assert_eq!(
        analysis::overview(&w.db, None).unwrap()["sessions"],
        json!([4, 3, 2, 1])
    );
    w.apply(Action::Retain(30)).unwrap();
    assert_eq!(
        analysis::overview(&w.db, None).unwrap()["sessions"],
        json!([4, 1])
    );
    for table in ["frames_v3", "run_events", "run_summary"] {
        assert_eq!(
            w.db.query_row(
                &format!("SELECT count(*) FROM {table} WHERE session IN (2,3)"),
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            0
        )
    }
}
fn percentiles(label: &str, mut us: Vec<u128>) {
    us.sort_unstable();
    let n = us.len();
    println!(
        "{label} n={n} median={:.3}ms p95={:.3}ms p99={:.3}ms max={:.3}ms",
        us[(n - 1) / 2] as f64 / 1e6,
        us[(95 * n - 1) / 100] as f64 / 1e6,
        us[(99 * n - 1) / 100] as f64 / 1e6,
        us[n - 1] as f64 / 1e6
    );
}
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "Uses isolated loopback HTTP and disk"]
async fn transport_benchmark() {
    let tmp = tempfile::tempdir().unwrap();
    let file = tmp.path().join("transport.sqlite");
    let store = open(&file).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let api = router("bench", store.clone());
    let server = tokio::spawn(async move { axum::serve(listener, api).await.unwrap() });
    let mut sample = json!({"provider":{"appid":570},"map":{"matchid":"500"},"hero":{"name":"npc_dota_hero_dawnbreaker","level":20},"items":{},"abilities":{},"player":{"gold":0}});
    for i in 0..6 {
        sample["items"][format!("slot{i}")] =
            json!({"name":"item_dc_cloak","charges":0,"can_cast":false,"cooldown":0});
        sample["abilities"][format!("ability{i}")] =
            json!({"name":"dawnbreaker_solar_guardian","level":3,"cooldown":5,"can_cast":false});
    }
    let reader = store.clone();
    let scanning = tokio::task::spawn_blocking(move || {
        let mut reads = vec![];
        for _ in 0..120 {
            let t = Instant::now();
            let r = reader.report(None, None).unwrap();
            std::hint::black_box(r.to_string());
            reads.push(t.elapsed().as_nanos());
            std::thread::sleep(std::time::Duration::from_millis(3));
        }
        percentiles("concurrent dashboard queries", reads);
    });
    let mut latency = vec![];
    let begin = Instant::now();
    for i in 0..1500 {
        sample["player"]["gold"] = json!(i);
        sample["hero"]["level"] = json!(1 + i / 60);
        sample["abilities"]["ability0"]["cooldown"] = json!(i % 6);
        let data = sample.to_string();
        let req=format!("POST /gsi/bench HTTP/1.1\r\nHost: {addr}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{data}",data.len());
        let t = Instant::now();
        let mut c = tokio::net::TcpStream::connect(addr).await.unwrap();
        c.write_all(req.as_bytes()).await.unwrap();
        let mut response = String::new();
        c.read_to_string(&mut response).await.unwrap();
        latency.push(t.elapsed().as_nanos());
        assert!(response.starts_with("HTTP/1.1 200"));
    }
    println!(
        "HTTP throughput {:.0}/s",
        1500. / begin.elapsed().as_secs_f64()
    );
    percentiles("HTTP roundtrip incl fresh connection", latency);
    scanning.await.unwrap();
    let t = Instant::now();
    for _ in 0..1000000 {
        std::hint::black_box(store.monitor.snapshot());
    }
    println!("1M live lookups {:?}", t.elapsed());
    let mut jobs = vec![];
    let t = Instant::now();
    for j in 0..32 {
        let sender = store.clone();
        jobs.push(tokio::spawn(async move {
            for i in 0..100 {
                sender
                    .submit(Action::Packet(json!({"gold":j*100+i}), now()))
                    .await
                    .unwrap();
            }
        }));
    }
    for job in jobs {
        job.await.unwrap();
    }
    println!(
        "32 concurrent producers, 3200 queued writes {:?}",
        t.elapsed()
    );
    let r = store.report(None, None).unwrap();
    assert_eq!(r["metrics"]["written"], 4700);
    assert_eq!(r["metrics"]["rejected"], 0);
    server.abort();
    let _ = server.await;
    drop(store);
    let db = Connection::open(&file).unwrap();
    assert_eq!(
        db.query_row("pragma integrity_check", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "ok"
    );
}
#[test]
#[ignore = "Run explicit v0.2 migration and retention benchmark"]
fn legacy_benchmark() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("legacy.db");
    let db = Connection::open(&path).unwrap();
    storage::init(&db).unwrap();
    db.execute_batch("WITH RECURSIVE sample(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM sample WHERE i<36000) INSERT INTO frames(session,ms,data) SELECT 1+(i-1)/3600,i*500,json_object('gold',i,'hero',json_object('name','test')) FROM sample;").unwrap();
    let t = Instant::now();
    let mut w = init_db(db).unwrap();
    println!("36000 legacy backfill {:?}", t.elapsed());
    let t = Instant::now();
    analysis::init(&w.db).unwrap();
    println!("repeat migration {:?}", t.elapsed());
    for i in 0..10000 {
        w.record(
            json!({"map":{"matchid":11+i/1000},"gold":i}),
            50000000 + i * 500,
        )
        .unwrap()
    }
    let t = Instant::now();
    purge(&mut w.db, 30, now(), 0).unwrap();
    println!("prune 10000 changes {:?}", t.elapsed());
    assert_eq!(
        w.db.query_row("SELECT count(*) FROM frames", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        36000
    );
    assert_eq!(
        w.db.query_row("SELECT count(*) FROM frames_v3", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        0
    );
}
#[test]
#[ignore = "Variable gameplay trace with readback and integrity check"]
fn variable_benchmark() {
    let tmp = tempfile::tempdir().unwrap();
    let file = tmp.path().join("battle.sqlite");
    let mut writer = init_db(Connection::open(&file).unwrap()).unwrap();
    let mut canonical_bytes = 0;
    let mut durations = vec![];
    let frame = |i: i64| {
        let mut v = json!({"map":{"matchid":9000+i/3600,"clock_time":(i%3600)/2},
 "hero":{"name":"npc_dota_hero_timbersaw","level":1+(i%3600)/150,"health":1000+(i*7919)%1451,"mana":(i*173)%700,"alive":i%180>10},
 "player":{"gold":(i*17)%3600,"deaths":(i%3600)/180,"kills":(i%3600)/4},"items":{},"abilities":{}});
        for j in 0..6 {
            v["items"][format!("slot{j}")] = json!({"name":format!("item_dc_part_{}",(i/300+j)%9),"charges":i%4,"cooldown":(i+j)%20,"can_cast":i%3==0});
            v["abilities"][format!("ability{j}")] = json!({"name":format!("shredder_spell_{j}"),"level":3,"cooldown":(i+j)%16,"can_cast":i%5==0});
        }
        normalize(&v).unwrap()
    };
    let start = 1800000000000i64;
    for i in 0..36000 {
        let data = frame(i);
        canonical_bytes += data.to_string().len();
        let t = Instant::now();
        writer.record(data, start + i * 500).unwrap();
        durations.push(t.elapsed().as_nanos());
    }
    percentiles("high-change writes (normalized)", durations);
    drop(writer);
    println!(
        "high-change canonical JSON {}B, database {}B",
        canonical_bytes,
        std::fs::metadata(&file).unwrap().len()
    );
    let reader = Connection::open(&file).unwrap();
    let mut reads = vec![];
    for s in 0..10 {
        let mut cursor = None;
        let mut i = (s + 1) * 3600;
        loop {
            let t = Instant::now();
            let (rows, more) = storage::page(&reader, start + s * 3600 * 500, cursor).unwrap();
            reads.push(t.elapsed().as_nanos());
            for r in rows {
                i -= 1;
                cursor = r["id"].as_i64();
                assert_eq!(r["data"], frame(i));
            }
            if !more {
                break;
            }
        }
        assert_eq!(i, s * 3600);
    }
    percentiles("high-change pages", reads);
    assert_eq!(
        reader
            .query_row("pragma integrity_check", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "ok"
    );
    println!("all 36000 high-change snapshots equal after reopen");
}

#[tokio::test]
async fn queue_saturation_is_explicit_and_control_order_is_preserved() {
    let (tx, _rx) = mpsc::channel(1);
    let (reply, _) = oneshot::channel();
    tx.try_send((Action::Enable(true), reply)).ok().unwrap();
    let chan = Channel {
        monitor: Arc::new(Monitor::default()),
        tx,
        reader: Mutex::new(Connection::open_in_memory().unwrap()),
    };
    assert!(chan.submit(Action::Packet(json!({}), 1)).await.is_err());
    let tmp = tempfile::tempdir().unwrap();
    let state = open(&tmp.path().join("pause.sqlite")).unwrap();
    state.submit(Action::Enable(false)).await.unwrap();
    state
        .submit(Action::Packet(json!({"gold":33}), 1))
        .await
        .unwrap();
    assert_eq!(state.report(None, None).unwrap()["metrics"]["written"], 0);
    state.submit(Action::Enable(true)).await.unwrap();
    state
        .submit(Action::Packet(json!({"gold":44}), 2))
        .await
        .unwrap();
    assert_eq!(state.report(None, None).unwrap()["live"]["gold"], 44);
}

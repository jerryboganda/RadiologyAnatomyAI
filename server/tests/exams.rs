//! Practice exams: nothing is given away early, nothing can be changed late, and the server keeps the time.
mod common;
use axum::Router;
use common::*;
use serde_json::{Value, json};
use sqlx::PgPool;
use std::{path::Path, sync::Arc};
use strata_server::{App, Config, pack, router};
use uuid::Uuid;

/// The app with the cases it ships with, and anatomy questions on one of its normal films.
async fn shipped(db: &PgPool) -> Router {
    pack::load(db, Path::new("../cases")).await.unwrap(); let dir = std::env::temp_dir().join(format!("strata-test-pack-{}", Uuid::now_v7())); std::fs::create_dir_all(&dir).unwrap();
    let spot = |i: usize, seen: bool| json!({ "id": format!("test-{i}"), "media": "cxr-034", "title": "Chest X-ray", "at": [100 + i, 100], "q": "Which structure is marked?", "opts": [format!("Right one {i}"), "B", "C", "D", "E"], "note": "A secret note.", "slug": "heart", "region": "thorax", "modality": "X-ray", "seen": if seen { "2026-12-29" } else { "" } });
    std::fs::write(dir.join("spots.json"), json!({ "name": "A second reader", "items": [spot(0, true), spot(1, true), spot(2, true), spot(3, false)] }).to_string()).unwrap();
    router(App { db: db.clone(), cfg: Arc::new(Config { dist: "../public".into(), pack: dir, ..cfg() }) })
}
fn file(id: &str) -> Value { let p = std::fs::read_dir("../cases/pack").unwrap().map(|e| e.unwrap().path()).find(|p| p.to_str().unwrap().ends_with(&format!("-{id}.json"))).unwrap(); serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap() }
async fn begin(a: &Router, c: &str, b: Value) -> Value { let g = post(a, "/api/exams", Some(c), b).await; assert_eq!(g.status, 200, "{}", g.body); g.body }
async fn say(a: &Router, c: &str, e: &Value, b: Value) -> Got { post(a, &format!("/api/exams/{}/answer", e["id"].as_str().unwrap()), Some(c), b).await }
async fn finish(a: &Router, c: &str, e: &Value) -> Value { let g = post(a, &format!("/api/exams/{}/finish", e["id"].as_str().unwrap()), Some(c), json!({})).await; assert_eq!(g.status, 200, "{}", g.body); g.body }
async fn again(a: &Router, c: &str, e: &Value) -> Got { call(a, "GET", &format!("/api/exams/{}", e["id"].as_str().unwrap()), Some(c), None).await }
/// What the questions are about, which only the database knows.
async fn about(db: &PgPool, e: &Value) -> Vec<(String, String)> { let v: Value = sqlx::query_scalar("select items from exams where id = $1::uuid").bind(e["id"].as_str().unwrap()).fetch_one(db).await.unwrap(); v.as_array().unwrap().iter().map(|i| (i["k"].as_str().unwrap().to_owned(), i["id"].as_str().unwrap().to_owned())).collect() }
fn right<'a>(f: &'a Value, l: &str) -> &'a str { f[l].as_array().unwrap().iter().find(|c| c["ok"] == true).unwrap()["t"].as_str().unwrap() }
fn at(l: &Value, t: &str) -> usize { l.as_array().unwrap().iter().position(|x| x == t).unwrap_or_else(|| panic!("{t} is not in {l}")) }
/// Nothing in an open exam may say what is right.
fn silent(v: &Value) { let t = v.to_string(); for w in ["\"key\"", "\"case\"", "\"finds\"", "\"name\"", "\"why\"", "\"source\"", "\"describe\"", "\"seal\"", "secret note"] { assert!(!t.contains(w), "{w} is in {t}") } }

#[sqlx::test]
async fn nothing_is_given_away_before_the_end_and_nothing_changes_after_it(db: PgPool) {
    let a = shipped(&db).await; let who = join(&a, "sara@example.edu").await; let c = who.as_str(); let e = begin(&a, c, json!({ "mode": "best", "n": 6 })).await; silent(&e); assert_eq!((e["items"].as_array().unwrap().len(), &e["done"], &e["ends"]), (6, &json!(false), &Value::Null));
    let l = about(&db, &e).await; assert!(l.iter().any(|x| x.0 == "next") && l.iter().any(|x| x.0 == "dx"));
    // the first is right, the second wrong, the third is left out, the rest is right
    for (i, (k, id)) in l.iter().enumerate() { if i == 2 { continue } let f = file(id); let o = &e["items"][i]["opts"]; let r = at(o, right(&f, k)); let g = say(&a, c, &e, json!({ "i": i, "pick": if i == 1 { (r + 1) % o.as_array().unwrap().len() } else { r }, "sure": 3, "ms": 5000 })).await; assert_eq!(g.status, 200, "{}", g.body); silent(&g.body) }
    assert_eq!(say(&a, c, &e, json!({ "i": 0, "pick": 99 })).await.status, 422); assert_eq!(say(&a, c, &e, json!({ "i": 77, "pick": 0 })).await.status, 422); assert_eq!(say(&a, c, &e, json!({ "i": 0, "pick": 0, "sure": 9 })).await.status, 422);
    let mid = again(&a, c, &e).await.body; silent(&mid); assert_eq!(mid["items"][1]["mine"]["sure"], 3); assert_eq!(mid["items"][0]["opts"], e["items"][0]["opts"], "the order stays the same");
    let end = finish(&a, c, &e).await; assert_eq!((&end["done"], &end["result"]["right"], &end["result"]["of"], &end["result"]["total"]), (&json!(true), &json!(4), &json!(6), &json!(67)));
    for (i, (k, id)) in l.iter().enumerate() { assert_eq!(end["items"][i]["case"]["id"], json!(id)); assert_eq!(end["items"][i]["opts"][end["items"][i]["key"]["pick"].as_u64().unwrap() as usize], right(&file(id), k)); }
    // too late
    assert_eq!(say(&a, c, &e, json!({ "i": 1, "pick": 0 })).await.status, 409); assert_eq!(finish(&a, c, &e).await["result"], end["result"]); assert_eq!(post(&a, &format!("/api/exams/{}/drop", e["id"].as_str().unwrap()), Some(c), json!({})).await.status, 409);
    // the wrong one is a card now, the one left out is not
    let s = state(&a, c).await; let cards = s["own"]["cards"].as_object().unwrap(); assert_eq!(cards.len(), 1, "{cards:?}"); assert!(cards.contains_key(&format!("case-{}-{}", l[1].1, l[1].0)));
    // another person, or nobody, finds nothing
    let other = join(&a, "omar@example.edu").await; assert_eq!(again(&a, &other, &e).await.status, 404); assert_eq!(say(&a, &other, &e, json!({ "i": 0, "pick": 0 })).await.status, 404); assert_eq!(post(&a, "/api/exams", None, json!({ "mode": "best", "n": 3 })).await.status, 401);
}
#[sqlx::test]
async fn films_are_called_normal_or_not_and_the_place_counts(db: PgPool) {
    let a = shipped(&db).await; let who = join(&a, "sara@example.edu").await; let c = who.as_str(); let e = begin(&a, c, json!({ "mode": "read", "n": 30 })).await; silent(&e); let l = about(&db, &e).await;
    let (mut norm, mut odd) = (0, 0);
    for (i, (_, id)) in l.iter().enumerate() { let f = file(id);
        let b = if f["normal"] == true { norm += 1; json!({ "i": i, "normal": true }) } else { odd += 1; let x = &f["finds"][0]; let p = x["p"].as_array().unwrap(); let first = &p[0]; let shot = x["f"].as_array().map_or(json!(0), |r| r[0].clone());
            // one in the right place, one in no place, one called normal
            match odd { 2 => json!({ "i": i, "normal": false }), 3 => json!({ "i": i, "normal": true }), _ => json!({ "i": i, "normal": false, "mark": { "study": x["study"].as_u64().unwrap_or(0), "f": shot, "x": first[0], "y": first[1] } }) } };
        let g = say(&a, c, &e, b).await; assert_eq!(g.status, 200, "{}", g.body) }
    assert!(norm >= 1 && odd >= 5, "{norm} normal, {odd} not"); assert_eq!(say(&a, c, &e, json!({ "i": 0, "normal": false, "mark": { "study": 9, "x": 1, "y": 1 } })).await.status, 422); assert_eq!(say(&a, c, &e, json!({ "i": 0, "normal": false, "mark": { "study": 0, "x": 1e9, "y": 1 } })).await.status, 422);
    let end = finish(&a, c, &e).await; let all = (norm + odd) as f64; assert_eq!(end["result"]["total"], json!((100.0 * (all - 1.5) / all).round() as i64)); assert_eq!(end["result"]["right"], json!(norm + odd - 2));
    let s = call(&a, "GET", "/api/exams/stats", Some(c), None).await.body; assert_eq!((&s["read"]["tp"], &s["read"]["fn"], &s["read"]["tn"], &s["read"]["fp"], &s["read"]["placed"]), (&json!(odd - 1), &json!(1), &json!(norm), &json!(0), &json!(odd - 2))); assert_eq!(s["n"], json!(norm + odd));
}
#[sqlx::test]
async fn the_server_keeps_the_time(db: PgPool) {
    let a = shipped(&db).await; let who = join(&a, "sara@example.edu").await; let c = who.as_str(); let e = begin(&a, c, json!({ "mode": "rapid", "n": 10 })).await; let left = e["ends"].as_i64().unwrap() - e["now"].as_i64().unwrap(); assert!((595_000..=600_000).contains(&left), "{left}");
    assert_eq!(say(&a, c, &e, json!({ "i": 0, "normal": true, "ms": 99_999_999 })).await.status, 200); let ms: i64 = sqlx::query_scalar("select (given#>>'{0,ms}')::bigint from exams").fetch_one(&db).await.unwrap(); assert!(ms < 60_000, "nobody takes longer than the exam has run");
    sqlx::query("update exams set started_at = now() - interval '11 minutes', ends_at = now() - interval '1 minute'").execute(&db).await.unwrap();
    assert_eq!(say(&a, c, &e, json!({ "i": 1, "normal": true })).await.status, 409); let end = again(&a, c, &e).await.body; assert_eq!((&end["done"], &end["items"][1]["mine"]), (&json!(true), &json!({}))); assert_eq!(end["result"]["items"][1]["answered"], false);
    // one that nobody comes back to is marked when the list is opened
    let e = begin(&a, c, json!({ "mode": "best", "n": 2, "timed": true })).await; assert_eq!((e["ends"].as_i64().unwrap() - e["now"].as_i64().unwrap() + 500) / 1000, 180); sqlx::query("update exams set ends_at = now() - interval '1 minute' where ended_at is null").execute(&db).await.unwrap();
    let l = call(&a, "GET", "/api/exams", Some(c), None).await.body; assert!(l["list"].as_array().unwrap().iter().all(|x| x["ended"].is_i64()), "{l}"); assert_eq!(l["spots"], 3); assert!(l["have"].as_array().unwrap().iter().any(|h| h["specialty"] == "Chest" && h["modality"] == "X-ray" && h["n"].as_i64().unwrap() > 10));
}
#[sqlx::test]
async fn a_report_is_handed_in_before_its_choices_come(db: PgPool) {
    let a = shipped(&db).await; let who = join(&a, "sara@example.edu").await; let c = who.as_str(); let e = begin(&a, c, json!({ "mode": "short", "n": 2, "timed": true })).await; silent(&e); assert!(e["items"][0].get("opts").is_none() && e["items"][0].get("nexts").is_none() && e["items"][0]["modality"] == "X-ray"); let l = about(&db, &e).await; let f = file(&l[0].1);
    assert_eq!(say(&a, c, &e, json!({ "i": 0, "pick": 0 })).await.status, 422, "the report comes first"); let text: Vec<&str> = f["words"].as_array().unwrap().iter().map(|w| w["any"][0].as_str().unwrap()).collect();
    let g = say(&a, c, &e, json!({ "i": 0, "text": text.join(". ") })).await.body; silent(&g); let (dx, next) = (at(&g["opts"], right(&f, "dx")), at(&g["nexts"], right(&f, "next"))); assert_eq!(say(&a, c, &e, json!({ "i": 0, "text": "Something better" })).await.status, 409, "it cannot be written again");
    assert_eq!(say(&a, c, &e, json!({ "i": 0, "pick": dx, "next": next, "sure": 2 })).await.status, 200); let end = finish(&a, c, &e).await; assert_eq!(end["result"]["items"][0]["got"], 1.0, "{}", end["items"][0]["key"]["words"]); assert_eq!(end["result"]["total"], 50); assert!(end["items"][0]["key"]["words"].as_array().unwrap().iter().all(|w| w["hit"] == true));
}
#[sqlx::test]
async fn a_spoken_exam_goes_one_question_at_a_time(db: PgPool) {
    let a = shipped(&db).await; let who = join(&a, "sara@example.edu").await; let c = who.as_str(); let e = begin(&a, c, json!({ "mode": "oral", "n": 1, "specialty": "Bones and joints" })).await; silent(&e); let l = about(&db, &e).await; let f = file(&l[0].1); let name = right(&f, "dx"); assert!(!e.to_string().contains(name)); let of = e["items"][0]["of"].as_u64().unwrap() as usize; assert_eq!((of, &e["items"][0]["past"]), (4, &json!([])));
    let one = say(&a, c, &e, json!({ "i": 0, "text": f["words"][0]["any"][0] })).await.body; assert!(!one.to_string().contains(name) || format!("{}{}", f["describe"], f["words"]).contains(name), "only the model answer may name it: {one}"); assert_eq!(one["past"][0]["points"][0]["ok"], true); assert_eq!(one["past"].as_array().unwrap().len(), 1);
    // the learner may judge better than the matcher
    let n = one["past"][0]["points"].as_array().unwrap().len(); let g = say(&a, c, &e, json!({ "i": 0, "ticks": vec![true; n] })).await.body; assert!(g["past"][0]["points"].as_array().unwrap().iter().all(|p| p["ok"] == true)); assert_eq!(say(&a, c, &e, json!({ "i": 0, "ticks": vec![true; 30] })).await.status, 422);
    let mut last = Value::Null; for _ in 1..of { last = say(&a, c, &e, json!({ "i": 0, "text": "I am not sure" })).await.body } assert!(last.get("q").is_none()); assert!(last["past"][2]["q"].as_str().unwrap().contains(name)); assert_eq!(say(&a, c, &e, json!({ "i": 0, "text": "More" })).await.status, 409);
    let end = finish(&a, c, &e).await; assert_eq!(end["result"]["items"][0]["own"], true); assert_eq!(call(&a, "GET", "/api/exams/stats", Some(c), None).await.body["n"], 0, "what a learner judged is not counted as accuracy");
}
#[sqlx::test]
async fn unchecked_and_withdrawn_items_never_come_up(db: PgPool) {
    let a = shipped(&db).await; let who = join(&a, "sara@example.edu").await; let c = who.as_str(); let e = begin(&a, c, json!({ "mode": "spot", "n": 40 })).await; silent(&e); assert_eq!(e["items"].as_array().unwrap().len(), 3, "only what the second reader passed"); assert!(e["items"][0]["at"]["x"].is_number());
    let l = about(&db, &e).await; for (i, (_, id)) in l.iter().enumerate() { let t = id.replace("test-", "Right one "); say(&a, c, &e, json!({ "i": i, "pick": at(&e["items"][i]["opts"], &t) })).await; } let end = finish(&a, c, &e).await; assert_eq!(end["result"]["total"], 100); assert_eq!(end["items"][0]["key"]["seal"], json!({ "by": "ai", "name": "A second reader", "at": "2026-12-29" }), "the learner is told who checked it");
    sqlx::query("update cases set ai = null, signed_by = null where id <> 'cxr-001'").execute(&db).await.unwrap(); let e = begin(&a, c, json!({ "mode": "best", "n": 40 })).await; assert_eq!(about(&db, &e).await, [("dx".to_owned(), "cxr-001".to_owned())]);
    sqlx::query("update cases set status = 'archived', live = null where id = 'cxr-001'").execute(&db).await.unwrap(); for m in ["best", "read", "rapid", "short", "long", "oral"] { assert_eq!(post(&a, "/api/exams", Some(c), json!({ "mode": m, "n": 5 })).await.status, 422, "{m}") }
    assert_eq!(post(&a, "/api/exams", Some(c), json!({ "mode": "official", "n": 5 })).await.status, 422); assert_eq!(post(&a, "/api/exams", Some(c), json!({ "mode": "best", "n": 5, "specialty": "Magic" })).await.status, 422);
    // an exam that is under way keeps the version it began with
    assert_eq!(again(&a, c, &e).await.body["items"][0]["opts"], e["items"][0]["opts"]);
}
#[sqlx::test]
async fn there_is_one_daily_exam_and_everybody_gets_the_same(db: PgPool) {
    let a = shipped(&db).await; let (sara, omar) = (join(&a, "sara@example.edu").await, join(&a, "omar@example.edu").await); let e = begin(&a, &sara, json!({ "mode": "daily", "n": 5 })).await; silent(&e); let l = about(&db, &e).await; let kinds: Vec<&str> = l.iter().map(|x| x.0.as_str()).collect(); assert_eq!(kinds[..3], ["read", "read", "dx"]); assert!(matches!(kinds[3], "next" | "dx") && kinds[4] == "spot" && kinds.len() == 5, "{kinds:?}");
    assert_eq!(begin(&a, &sara, json!({ "mode": "daily", "n": 5 })).await["id"], e["id"]); finish(&a, &sara, &e).await; assert_eq!(begin(&a, &sara, json!({ "mode": "daily" })).await["done"], true); let o = begin(&a, &omar, json!({ "mode": "daily" })).await; assert_ne!(o["id"], e["id"]); assert_eq!(about(&db, &o).await, l);
}
#[sqlx::test]
async fn a_teacher_sets_an_exam_and_a_case_and_sees_how_it_went(db: PgPool) {
    let a = shipped(&db).await; let t = as_role(&db, &a, "teach@example.edu", "educator").await; let who = join(&a, "sara@example.edu").await; let c = who.as_str(); let task = |id: &str, mode: &str, to: &str, n: i32| json!({ "t": "task", "id": format!("k1/{id}"), "v": { "title": "Week one", "mode": mode, "ref": to, "regions": ["thorax"], "count": n, "due": "2030-01-04", "status": "open" } });
    assert_eq!(change(&a, &t, json!([{ "t": "class", "id": "k1", "v": { "name": "Year one", "term": "Spring", "code": "KTR-482" } }])).await.status, 200); assert_eq!(post(&a, "/api/classes/join", Some(c), json!({ "code": "KTR-482" })).await.status, 204);
    for bad in [task("a0", "exam", "daily", 5), task("a0", "exam", "official", 5), task("a0", "case", "../x", 1)] { assert_eq!(change(&a, &t, json!([bad])).await.status, 422) } let g = change(&a, &t, json!([task("a1", "exam", "best", 4), task("a2", "case", "cxr-001", 1)])).await; assert_eq!(g.status, 200, "{}", g.body);
    let e = begin(&a, c, json!({ "task": "k1/a1" })).await; assert_eq!((&e["mode"], e["items"].as_array().unwrap().len(), e["ends"].is_i64(), &e["task"]), (&json!("best"), 4, true, &json!(true))); assert_eq!(begin(&a, c, json!({ "task": "k1/a1" })).await["id"], e["id"], "it goes on where it was left"); let other = join(&a, "omar@example.edu").await; assert_eq!(post(&a, "/api/exams", Some(&other), json!({ "task": "k1/a1" })).await.status, 422);
    let l = about(&db, &e).await; let (k, id) = &l[0]; say(&a, c, &e, json!({ "i": 0, "pick": at(&e["items"][0]["opts"], right(&file(id), k)) })).await; finish(&a, c, &e).await;
    let go = post(&a, "/api/cases/cxr-001/start", Some(c), json!({})).await.body; let at_ = format!("/api/attempts/{}", go["attempt"].as_str().unwrap()); let r = post(&a, &format!("{at_}/look"), Some(c), json!({ "show": true })).await.body; let f = file("cxr-001"); let r = post(&a, &format!("{at_}/decide"), Some(c), json!({ "dx": at(&r["think"]["dx"], right(&f, "dx")), "next": at(&r["think"]["next"], right(&f, "next")) })).await.body; assert_eq!(r["stage"], "done");
    let k = state(&a, &t).await["classes"][0]["assignments"].clone(); let res = |i: usize| k[i]["results"].as_object().unwrap().values().next().unwrap()["score"].clone(); assert_eq!(res(0), 25); assert_eq!(res(1), r["done"]["score"]["total"]); assert!(k[0]["hard"].as_array().unwrap().iter().any(|h| h["v"] == 100)); assert!(k[1]["hard"].as_array().unwrap().iter().any(|h| h["n"] == "Finding it"));
}

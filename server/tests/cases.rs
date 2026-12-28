//! Radiology cases: what a learner may see and when, how a try is marked, and who may write and publish.
mod common;
use axum::{Router, body::Body, http::{Request, header}};
use common::*;
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sqlx::PgPool;
use std::{path::Path, sync::Arc};
use strata_server::{App, Config, media, pack, router};
use tower::ServiceExt;

/// The app with the cases it ships with, and their scans.
async fn shipped(db: &PgPool) -> Router { pack::load(db, Path::new("../cases")).await.unwrap(); router(App { db: db.clone(), cfg: Arc::new(Config { dist: "../public".into(), pack: "../cases".into(), ..cfg() }) }) }
fn file(id: &str) -> Value { let p = std::fs::read_dir("../cases/pack").unwrap().map(|e| e.unwrap().path()).find(|p| p.to_str().unwrap().ends_with(&format!("-{id}.json"))).unwrap(); serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap() }
async fn start(a: &Router, id: &str, c: Option<&str>) -> Value { let g = post(a, &format!("/api/cases/{id}/start"), c, json!({})).await; assert_eq!(g.status, 200, "{}", g.body); g.body }
async fn act(a: &Router, go: &Value, what: &str, c: Option<&str>, b: Value) -> Got { post(a, &format!("/api/attempts/{}/{what}", go["attempt"].as_str().unwrap()), c, b).await }
/// The place of a text in a list as it was shown.
fn at(l: &Value, t: &str) -> usize { l.as_array().unwrap().iter().position(|x| x == t).unwrap_or_else(|| panic!("{t} is not in {l}")) }
fn the(l: &Value, ok: bool) -> Vec<String> { l.as_array().unwrap().iter().filter(|x| x["ok"].as_bool().unwrap_or(false) == ok).map(|x| x["t"].as_str().unwrap().to_owned()).collect() }
/// A point inside a label of a case scan.
fn inside(scan: &str, want: u8) -> [f64; 3] {
    let s: Value = serde_json::from_str(&std::fs::read_to_string(format!("../public/data/scans/{scan}/scan.json")).unwrap()).unwrap(); let d: Vec<usize> = s["dim"].as_array().unwrap().iter().map(|x| x.as_u64().unwrap() as usize).collect();
    let mut b = vec![]; std::io::Read::read_to_end(&mut flate2::read::GzDecoder::new(std::fs::File::open(format!("../cases/scans/{scan}/lab.bin")).unwrap()), &mut b).unwrap(); let i = b.iter().position(|x| *x == want).unwrap(); [(i % d[0]) as f64, (i / d[0] % d[1]) as f64, (i / d[0] / d[1]) as f64]
}
fn doc(media: &str) -> Value {
    json!({ "title": "A cough for three weeks", "region": "thorax", "modality": "X-ray", "specialty": "Chest", "level": "Core", "minutes": 4, "age": "Adult", "history": "A cough and a fever.", "ask": "Read the film and mark what is wrong.",
        "studies": [{ "media": media, "title": "Chest X-ray", "win": { "c": 128, "w": 256 } }], "finds": [{ "n": "Secret consolidation", "study": 0, "near": 4, "p": [[10, 10], [30, 10], [30, 30], [10, 30]] }],
        "signs": [{ "t": "Air bronchograms", "ok": true }, { "t": "A shifted trachea" }], "describe": "There is secret consolidation.", "words": [{ "t": "Consolidation", "any": ["consolidation", "airspace opacity"] }],
        "dx": [{ "t": "Pneumonia", "ok": true, "why": "Secret reason." }, { "t": "Collapse", "why": "No volume loss." }, { "t": "Effusion", "why": "No meniscus." }], "next": [{ "t": "Treat and repeat the film", "ok": true, "why": "Secret plan." }, { "t": "CT now", "why": "Not needed." }, { "t": "Nothing", "why": "Ill." }],
        "reveal": [{ "t": "Secret explanation", "find": 0 }], "teach": ["Secret lesson"], "sources": [{ "text": "Open textbook", "url": "https://openstax.org" }] })
}
fn png(w: u32, h: u32) -> Vec<u8> { let mut b = std::io::Cursor::new(vec![]); image::GrayImage::from_fn(w, h, |x, y| image::Luma([(x * 5 + y) as u8])).write_to(&mut b, image::ImageFormat::Png).unwrap(); b.into_inner() }
async fn send(a: &Router, path: &str, c: &str, b: Vec<u8>) -> u16 { a.clone().oneshot(Request::post(path).header("x-strata", "1").header(header::COOKIE, format!("strata_sid={c}")).body(Body::from(b)).unwrap()).await.unwrap().status().as_u16() }
async fn get(a: &Router, path: &str, c: Option<&str>) -> (u16, Vec<u8>) { let mut r = Request::get(path); if let Some(c) = c { r = r.header(header::COOKIE, format!("strata_sid={c}")) } let g = a.clone().oneshot(r.body(Body::empty()).unwrap()).await.unwrap(); (g.status().as_u16(), g.into_body().collect().await.unwrap().to_bytes().to_vec()) }
/// Uploads a picture, prepares it and names its source.
async fn film(a: &App, w: &Router, c: &str) -> String {
    let id = post(w, "/api/author/media", Some(c), json!({ "name": "Chest" })).await.body["id"].as_str().unwrap().to_owned(); assert_eq!(send(w, &format!("/api/author/media/{id}/file?n=0"), c, png(48, 40)).await, 200);
    assert_eq!(post(w, &format!("/api/author/media/{id}/finish"), Some(c), json!({})).await.status, 200); assert!(media::step(a).await.unwrap());
    let s = json!({ "source": { "title": "Secret title", "author": "A. Author", "url": "https://commons.wikimedia.org/wiki/File:X", "licence": "CC0 1.0" } }); assert_eq!(post(w, &format!("/api/author/media/{id}"), Some(c), s).await.status, 200); id
}
async fn write(a: &Router, c: &str, d: Value) -> (String, Value) {
    let id = post(a, "/api/author/cases", Some(c), json!({ "title": "A cough for three weeks" })).await.body["id"].as_str().unwrap().to_owned(); let g = post(a, &format!("/api/author/cases/{id}"), Some(c), json!({ "base": 1, "doc": d })).await; assert_eq!(g.status, 200, "{}", g.body); (id, g.body["ver"].clone())
}
async fn walk(a: &Router, c: &str, id: &str, from: &str, to: &str, ver: &Value) -> Got { post(a, &format!("/api/author/cases/{id}/step"), Some(c), json!({ "from": from, "to": to, "base": ver })).await }

#[sqlx::test]
async fn a_case_from_the_first_look_to_the_cards_for_what_was_missed(db: PgPool) {
    let a = shipped(&db).await; let who = join(&a, "sara@example.edu").await; let c = Some(who.as_str()); let l = content(&a).await["cases"].clone(); let l = l.as_array().unwrap();
    assert_eq!(l[..5].iter().map(|x| x["id"].as_str().unwrap()).collect::<Vec<_>>(), ["glioma", "lung-nodule", "liver-lesions", "colon-mass", "aortic-aneurysm"]); let seals: Value = serde_json::from_str(&std::fs::read_to_string("../cases/checks.json").unwrap()).unwrap(); assert!(l.iter().all(|x| !seals["items"][x["id"].as_str().unwrap()].is_null()), "only checked cases"); assert!(l.iter().all(|x| x["seal"]["by"] == "ai"), "checked by an AI, and it says so");
    let f = file("glioma"); let g = start(&a, "glioma", c).await; assert_eq!((&g["stage"], &g["tries"], &g["counts"], &g["history"]), (&json!("look"), &json!(0), &json!(true), &f["history"]));
    let miss = json!({ "mark": { "study": 0, "v": [1, 1, 1] } }); let one = act(&a, &g, "look", c, miss.clone()).await.body; assert_eq!((&one["stage"], &one["tries"], &one["marks"][0]["ok"]), (&json!("look"), &json!(1), &json!(false)));
    let two = act(&a, &g, "look", c, miss).await.body; assert_eq!((&two["stage"], &two["found"]), (&json!("think"), &json!(false)));
    let d = &two["think"]["dx"]; assert_eq!(act(&a, &g, "decide", c, json!({})).await.body["field"], "dx"); let wrong = &the(&f["dx"], false)[0]; let end = act(&a, &g, "decide", c, json!({ "dx": at(d, wrong), "signs": [], "text": "" })).await.body;
    let off = f["signs"].as_array().unwrap().iter().filter(|s| s["ok"] != true).count(); let part = (20.0 * off as f64 / f["signs"].as_array().unwrap().len() as f64).round() as i64;
    assert_eq!((&end["stage"], &end["done"]["score"]["total"], &end["done"]["score"]["look"]), (&json!("done"), &json!(part), &json!([0, 40]))); assert_eq!(end["done"]["dx"][end["done"]["answer"]["dx"].as_u64().unwrap() as usize]["t"], json!(wrong));
    let s = state(&a, &who).await; assert_eq!(s["own"]["cases"]["glioma"]["score"], part); let cards = s["own"]["cards"].as_object().unwrap(); assert_eq!(cards.len(), 3, "{cards:?}"); assert!(cards.values().all(|x| x["kind"] == "case" && x["ref"] == "glioma" && x["mem"]["due"] == x["added"])); assert!(cards["case-glioma-dx"]["back"].as_str().unwrap().starts_with(&the(&f["dx"], true)[0]));
    // a card the server wrote is a card like any other
    let mut k = cards["case-glioma-dx"].clone(); k["mem"]["reps"] = json!(2); assert_eq!(change(&a, &who, json!([{ "t": "cards", "id": "case-glioma-dx", "v": k }])).await.status, 200);
    // too late to change it, by sending again or by writing the result oneself
    let again = act(&a, &g, "decide", c, json!({ "dx": at(d, &the(&f["dx"], true)[0]) })).await.body; assert_eq!(again["done"]["score"], end["done"]["score"]); assert_eq!(act(&a, &g, "look", c, json!({ "none": true })).await.body["tries"], 2);
    assert_eq!(change(&a, &who, json!([{ "t": "cases", "id": "glioma", "v": { "at": 1_798_000_000_000u64, "score": 100 } }])).await.status, 403);
    // the second time everything is right
    let g = post(&a, "/api/cases/glioma/start", c, json!({ "again": true })).await.body; let t = act(&a, &g, "look", c, json!({ "mark": { "study": 0, "v": inside("case-glioma", 2) } })).await.body; assert_eq!((&t["found"], &t["marks"][0]["mm"], &t["tries"]), (&json!(true), &json!(0.0), &json!(1)));
    let signs: Vec<usize> = the(&f["signs"], true).iter().map(|s| at(&t["think"]["signs"], s)).collect(); let end = act(&a, &g, "decide", c, json!({ "dx": at(&t["think"]["dx"], &the(&f["dx"], true)[0]), "signs": signs, "sure": 3 })).await.body; assert_eq!((&end["done"]["score"]["total"], &end["done"]["cards"]), (&json!(100), &json!([])));
    assert_eq!(state(&a, &who).await["own"]["cases"]["glioma"]["score"], 100);
}

#[sqlx::test]
async fn no_answer_leaves_the_server_early(db: PgPool) {
    let a = shipped(&db).await; let (one, two) = (join(&a, "x@example.edu").await, join(&a, "y@example.edu").await); let (x, y) = (Some(one.as_str()), Some(two.as_str()));
    for id in ["glioma", "lung-nodule", "liver-lesions", "colon-mass", "aortic-aneurysm"] {
        let f = file(id); let g = start(&a, id, x).await; let n = g["attempt"].as_str().unwrap().to_owned(); let right = the(&f["dx"], true); let first = g.to_string(); let list = content(&a).await["cases"].to_string();
        let mut secret: Vec<String> = f["reveal"].as_array().unwrap().iter().chain(f["finds"].as_array().unwrap()).filter_map(|r| r["t"].as_str().or(r["n"].as_str()).map(str::to_owned)).collect(); secret.extend(f["teach"].as_array().unwrap().iter().map(|t| t.as_str().unwrap().to_owned())); secret.extend(f["dx"].as_array().unwrap().iter().map(|d| d["why"].as_str().unwrap().to_owned()));
        for s in secret.iter().chain(&the(&f["dx"], false)).chain(&the(&f["signs"], true)).chain(&right) { let s = json!(s).to_string(); let s = s.trim_matches('"'); assert!(!first.contains(s) && !list.contains(s), "{id} gives away: {s}") }
        assert!(g.get("think").is_none() && g.get("done").is_none()); assert_eq!(get(&a, &format!("/api/attempts/{n}/labels/0"), x).await.0, 403); assert_eq!(act(&a, &g, "decide", x, json!({ "dx": 0 })).await.status, 409);
        // nobody else gets in, signed in or not
        for who in [y, None] { assert_eq!(get(&a, &format!("/api/attempts/{n}"), who).await.0, 404); assert_eq!(act(&a, &g, "look", who, json!({ "show": true })).await.status, 404) }
        let t = act(&a, &g, "look", x, json!({ "show": true })).await.body; assert_eq!((&t["stage"], &t["found"]), (&json!("think"), &json!(false))); let second = t.to_string(); assert!(t.get("done").is_none() && !second.contains("\"ok\":") && !second.contains("\"why\""));
        for s in &secret { let s = json!(s).to_string(); assert!(!second.contains(s.trim_matches('"')), "{id} gives away: {s}") } assert_eq!(get(&a, &format!("/api/attempts/{n}/labels/0"), x).await.0, 200); assert_eq!(t["think"]["dx"].as_array().unwrap().len(), f["dx"].as_array().unwrap().len()); at(&t["think"]["dx"], &right[0]);
        for bad in [json!({ "dx": 99 }), json!({ "dx": 0, "signs": [99] }), json!({ "dx": 0, "sure": 9 }), json!({ "dx": 0, "text": "x".repeat(4001) }), json!({ "dx": 0, "score": 100 })] { assert_eq!(act(&a, &g, "decide", x, bad).await.status, 422) }
    }
    // the answers do not come in the same order every time, so the first is not always right
    let f = file("glioma"); let mut places = std::collections::HashSet::new(); for _ in 0..12 { let g = post(&a, "/api/cases/glioma/start", x, json!({ "again": true })).await.body; let t = act(&a, &g, "look", x, json!({ "show": true })).await.body; places.insert(at(&t["think"]["dx"], &the(&f["dx"], true)[0])); } assert!(places.len() > 1);
    for bad in ["../glioma", "nothing-here"] { assert_eq!(post(&a, &format!("/api/cases/{}/start", bad.replace('/', "%2F")), x, json!({})).await.status, 404) }
}

#[sqlx::test]
async fn a_visitor_reads_a_case_and_takes_it_along(db: PgPool) {
    let a = shipped(&db).await; let g = start(&a, "lung-nodule", None).await; let id = g["attempt"].clone(); let t = act(&a, &g, "look", None, json!({ "none": true })).await.body; assert_eq!((&t["found"], &t["stage"]), (&json!(false), &json!("think")));
    // the page was closed, and the same visitor comes back to it
    let back = post(&a, "/api/cases/lung-nodule/start", None, json!({ "resume": id })).await.body; assert_eq!((&back["attempt"], &back["stage"], &back["think"]), (&id, &json!("think"), &t["think"]));
    let end = act(&a, &g, "decide", None, json!({ "dx": 0, "next": 0 })).await.body; assert_eq!(end["stage"], "done"); assert!(!end["done"]["cards"].as_array().unwrap().is_empty());
    let c = join(&a, "sara@example.edu").await; assert_eq!(state(&a, &c).await["own"]["cases"], json!({})); assert_eq!(post(&a, "/api/attempts/claim", None, json!({ "ids": [id] })).await.status, 401); assert_eq!(post(&a, "/api/attempts/claim", Some(&c), json!({ "ids": [id] })).await.body["taken"], 1);
    let s = state(&a, &c).await; assert_eq!(s["own"]["cases"]["lung-nodule"]["score"], end["done"]["score"]["total"]); assert_eq!(s["own"]["cards"].as_object().unwrap().len(), end["done"]["cards"].as_array().unwrap().len());
    let d = join(&a, "other@example.edu").await; assert_eq!(post(&a, "/api/attempts/claim", Some(&d), json!({ "ids": [id] })).await.body["taken"], 0, "it belongs to somebody now");
}

#[sqlx::test]
async fn an_unchecked_case_never_counts(db: PgPool) {
    let app = App { db: db.clone(), cfg: Arc::new(cfg()) }; let a = router(app.clone()); let (r, m, d) = (as_role(&db, &a, "r@example.edu", "reviewer").await, as_role(&db, &a, "m@example.edu", "admin").await, as_role(&db, &a, "d@example.edu", "reviewer").await); let pupil = join(&a, "s@example.edu").await; let s = Some(pupil.as_str());
    let f = film(&app, &a, &r).await; let (id, ver) = write(&a, &r, doc(&f)).await; assert_eq!(post(&a, &format!("/api/cases/{id}/start"), s, json!({})).await.status, 404); assert_eq!(content(&a).await["cases"], json!([]));
    assert_eq!(walk(&a, &r, &id, "draft", "published", &ver).await.status, 422, "a second look comes first"); assert_eq!(walk(&a, &r, &id, "draft", "review", &ver).await.status, 200); assert_eq!(content(&a).await["cases"], json!([])); assert_eq!(walk(&a, &r, &id, "review", "published", &ver).await.status, 200);
    let c = content(&a).await["cases"][0].clone(); assert_eq!((&c["id"], c.get("seal")), (&json!(id), None)); let g = start(&a, &id, s).await; assert_eq!(g["counts"], false);
    let play = |g: Value| { let (a, s) = (a.clone(), pupil.clone()); async move { let t = act(&a, &g, "look", Some(&s), json!({ "mark": { "study": 0, "x": 20, "y": 20 } })).await.body; assert_eq!(t["found"], true); act(&a, &g, "decide", Some(&s), json!({ "dx": at(&t["think"]["dx"], "Collapse"), "next": 0, "text": "No consolidation. An airspace opacity on the right." })).await.body } };
    let end = play(g).await; assert_eq!((&end["done"]["cards"], &end["done"]["words"][0]["hit"], &end["done"]["dx"][0]["t"]), (&json!([]), &json!(true), &json!("Pneumonia"))); let o = state(&a, &pupil).await["own"].clone(); assert_eq!((&o["cases"], &o["cards"]), (&json!({}), &json!({})), "no score and no cards from a case nobody checked");
    // a radiologist publishes it, so it is signed, and now it counts
    let who = user_id(&db, "d@example.edu").await; assert_eq!(change(&a, &m, json!([{ "t": "user", "id": who, "v": { "radiologist": true } }])).await.status, 200); assert_eq!(walk(&a, &d, &id, "published", "published", &ver).await.status, 200); assert_eq!(content(&a).await["cases"][0]["seal"]["by"], "radiologist");
    let end = play(post(&a, &format!("/api/cases/{id}/start"), s, json!({})).await.body).await; assert_eq!(state(&a, &pupil).await["own"]["cases"][&id]["score"], end["done"]["score"]["total"]);
    // without the mark the signature is gone, and so is the count
    change(&a, &m, json!([{ "t": "user", "id": who, "v": { "radiologist": false } }])).await; assert!(content(&a).await["cases"][0].get("seal").is_none()); assert_eq!(post(&a, &format!("/api/cases/{id}/start"), s, json!({ "again": true })).await.body["counts"], false);
    // taken down
    assert_eq!(walk(&a, &r, &id, "published", "archived", &ver).await.status, 200); assert_eq!(content(&a).await["cases"], json!([])); assert_eq!(post(&a, &format!("/api/cases/{id}/start"), s, json!({ "again": true })).await.status, 404); assert_eq!(get(&a, &format!("/api/media/{f}/f0.webp"), s).await.0, 404);
}

#[sqlx::test]
async fn only_reviewers_write_cases_and_see_uploads(db: PgPool) {
    let app = App { db: db.clone(), cfg: Arc::new(cfg()) }; let a = router(app.clone()); let r = as_role(&db, &a, "r@example.edu", "reviewer").await; let f = film(&app, &a, &r).await; let (id, ver) = write(&a, &r, doc(&f)).await;
    let s = join(&a, "s@example.edu").await; let e = as_role(&db, &a, "e@example.edu", "educator").await; let (case, up) = (format!("/api/author/cases/{id}"), format!("/api/author/media/{f}"));
    for (who, want) in [(Some(&s), 403), (Some(&e), 403), (None, 401)] {
        let who = who.map(String::as_str); for p in ["/api/author/cases", "/api/author/media", &case, &up, &format!("{case}/versions")] { assert_eq!(get(&a, p, who).await.0, want, "{p}") }
        for (p, b) in [("/api/author/cases", json!({ "title": "x" })), ("/api/author/media", json!({ "name": "x" })), (&case, json!({ "base": ver, "doc": {} })), (&format!("{case}/step"), json!({ "from": "draft", "to": "review", "base": ver })), (&format!("{case}/say"), json!({ "text": "x" })), (&up, json!({ "name": "x" })), (&format!("{up}/finish"), json!({})), (&format!("{up}/remove"), json!({}))] { assert_eq!(post(&a, p, who, b).await.status, want, "{p}") }
        assert_eq!(get(&a, &format!("/api/media/{f}/f0.webp"), who).await.0, 404, "a picture of a draft"); assert_eq!(post(&a, &format!("/api/cases/{id}/start"), who, json!({ "preview": true })).await.status, 403);
    }
    assert_eq!(send(&a, &format!("{up}/file?n=1"), &s, png(20, 20)).await, 403); assert_eq!(get(&a, &format!("/api/media/{f}/f0.webp"), Some(&r)).await.0, 200); for bad in ["..%2F00000", "00000", "f0.png", "original", "fx.webp"] { assert_eq!(get(&a, &format!("/api/media/{f}/{bad}"), Some(&r)).await.0, 404, "{bad}") }
    // the author goes through it like a learner, and that leaves no result
    let g = post(&a, &format!("/api/cases/{id}/start"), Some(&r), json!({ "preview": true })).await.body; assert_eq!((&g["n"], &g["counts"], &g["studies"][0]["media"]["meta"]["w"]), (&json!(0), &json!(false), &json!(48))); assert!(!g.to_string().contains("Secret"), "not even the name of the file: {g}");
    // published for people on a paid plan
    let mut d = doc(&f); d["pro"] = json!(true); let ver = post(&a, &case, Some(&r), json!({ "base": ver, "doc": d })).await.body["ver"].clone(); walk(&a, &r, &id, "draft", "review", &ver).await; assert_eq!(walk(&a, &r, &id, "review", "published", &ver).await.status, 200);
    for (who, want) in [(None, 404), (Some(s.as_str()), 404)] { assert_eq!(get(&a, &format!("/api/media/{f}/f0.webp"), who).await.0, want); assert_eq!(post(&a, &format!("/api/cases/{id}/start"), who, json!({})).await.status, 403) }
    sqlx::query("update users set plan = 'Pro' where email = 's@example.edu'").execute(&db).await.unwrap(); assert_eq!(get(&a, &format!("/api/media/{f}/t.jpg"), Some(&s)).await.0, 200); start(&a, &id, Some(&s)).await;
    // published for everybody
    d["pro"] = json!(false); let ver = post(&a, &case, Some(&r), json!({ "base": ver, "doc": d })).await.body["ver"].clone(); assert_eq!(walk(&a, &r, &id, "published", "published", &ver).await.status, 200); assert_eq!(get(&a, &format!("/api/media/{f}/f0.webp"), None).await.0, 200);
    // what learners look at keeps its licence and its crop, and is not thrown away
    assert_eq!(post(&a, &up, Some(&r), json!({ "source": { "author": "" } })).await.status, 422); assert_eq!(post(&a, &up, Some(&r), json!({ "edit": { "turn": 1 } })).await.status, 409); assert_eq!(post(&a, &format!("{up}/remove"), Some(&r), json!({})).await.status, 409);
}

#[sqlx::test]
async fn an_upload_becomes_a_picture_or_says_why_not(db: PgPool) {
    let app = App { db: db.clone(), cfg: Arc::new(cfg()) }; let a = router(app.clone()); let r = as_role(&db, &a, "r@example.edu", "reviewer").await; let new = || async { let id = post(&a, "/api/author/media", Some(&r), json!({ "name": "Film" })).await.body["id"].as_str().unwrap().to_owned(); format!("/api/author/media/{id}") };
    let p = new().await; for bad in [b"<html><script>".to_vec(), b"%PDF-1.7".to_vec(), vec![0; 400], vec![]] { assert_eq!(send(&a, &format!("{p}/file?n=0"), &r, bad).await, 422) } assert_eq!(post(&a, &format!("{p}/finish"), Some(&r), json!({})).await.status, 409); assert_eq!(send(&a, &format!("{p}/file?n=99999"), &r, png(20, 20)).await, 422);
    // starts like a picture, but is none
    let mut torn = png(60, 60); torn.truncate(80); assert_eq!(send(&a, &format!("{p}/file?n=0"), &r, torn).await, 200); post(&a, &format!("{p}/finish"), Some(&r), json!({})).await; assert!(media::step(&app).await.unwrap()); let g = call(&a, "GET", &p, Some(&r), None).await.body; assert_eq!(g["state"], "failed"); assert!(g["why"].as_str().unwrap().contains("damaged"));
    assert_eq!(send(&a, &format!("{p}/file?n=0"), &r, png(20, 20)).await, 409, "a closed upload stays as it is"); assert_eq!(post(&a, &format!("{p}/remove"), Some(&r), json!({})).await.status, 200); assert_eq!(call(&a, "GET", &p, Some(&r), None).await.status, 404);
    // three pictures of a series, then only a part of them, a quarter turned
    let p = new().await; for n in 0..3 { assert_eq!(send(&a, &format!("{p}/file?n={n}"), &r, png(48, 40)).await, 200) } post(&a, &format!("{p}/finish"), Some(&r), json!({})).await; assert!(media::step(&app).await.unwrap()); assert!(!media::step(&app).await.unwrap(), "nothing left to do");
    let g = call(&a, "GET", &p, Some(&r), None).await.body; assert_eq!((&g["state"], &g["meta"]["w"], &g["meta"]["h"], &g["meta"]["n"]), (&json!("ready"), &json!(48), &json!(40), &json!(3)));
    assert_eq!(post(&a, &p, Some(&r), json!({ "edit": { "crop": [4, 4, 20, 16], "turn": 1 } })).await.status, 200); media::step(&app).await.unwrap(); let h = call(&a, "GET", &p, Some(&r), None).await.body; assert_eq!((&h["meta"]["w"], &h["meta"]["h"]), (&json!(16), &json!(20))); assert_ne!(g["meta"]["rev"], h["meta"]["rev"]);
    for bad in [json!({ "source": { "licence": "Found online" } }), json!({ "source": { "url": "http://example.org" } }), json!({ "name": " " })] { assert_eq!(post(&a, &p, Some(&r), bad).await.status, 422) }
}

#[sqlx::test]
async fn two_authors_never_write_over_each_other_and_learners_keep_their_version(db: PgPool) {
    let app = App { db: db.clone(), cfg: Arc::new(cfg()) }; let a = router(app.clone()); let (x, y) = (as_role(&db, &a, "x@example.edu", "reviewer").await, as_role(&db, &a, "y@example.edu", "reviewer").await); let f = film(&app, &a, &x).await; let (id, ver) = write(&a, &x, doc(&f)).await; let p = format!("/api/author/cases/{id}");
    let with = |t: &str| { let mut d = doc(&f); d["title"] = json!(t); d }; let save = |c: String, base: Value, t: &'static str| { let (a, p, d) = (a.clone(), p.clone(), with(t)); async move { post(&a, &p, Some(&c), json!({ "base": base, "doc": d })).await.body } };
    let g = save(y.clone(), json!(1), "From Y").await; assert_eq!((&g["aside"]["by"], &g["ver"]), (&json!("Sara Lind"), &ver)); assert_eq!(call(&a, "GET", &p, Some(&y), None).await.body["doc"]["title"], "A cough for three weeks"); let v = call(&a, "GET", &format!("{p}/versions"), Some(&y), None).await.body; assert_eq!((&v[0]["aside"], &v[0]["doc"]["title"]), (&json!(true), &json!("From Y")));
    assert_eq!(walk(&a, &y, &id, "draft", "review", &json!(1)).await.status, 409, "no step on work nobody has seen"); assert_eq!(post(&a, &p, Some(&x), json!({ "base": ver, "doc": { "title": "x", "admin": true } })).await.status, 422);
    let ver = save(y.clone(), ver, "From Y").await["ver"].clone(); walk(&a, &y, &id, "draft", "review", &ver).await; walk(&a, &y, &id, "review", "published", &ver).await; let s = join(&a, "s@example.edu").await; let g = start(&a, &id, Some(&s)).await; assert_eq!((&g["title"], &g["n"]), (&json!("From Y"), &json!(1)));
    // the working copy moves on; learners see it when it is published, and nobody loses the case they are in
    let ver = save(x.clone(), ver, "Better title").await["ver"].clone(); assert_eq!(content(&a).await["cases"][0]["title"], "From Y"); assert_eq!(call(&a, "GET", &p, Some(&y), None).await.body["changed"], true); assert_eq!(walk(&a, &x, &id, "published", "published", &ver).await.status, 200);
    assert_eq!(content(&a).await["cases"][0]["title"], "Better title"); let t = act(&a, &g, "look", Some(&s), json!({ "show": true })).await.body; assert_eq!((&t["title"], &t["n"]), (&json!("From Y"), &json!(1))); let g = post(&a, &format!("/api/cases/{id}/start"), Some(&s), json!({ "again": true })).await.body; assert_eq!((&g["title"], &g["n"]), (&json!("Better title"), &json!(2)));
    // every step is on record
    let l = call(&a, "GET", &p, Some(&x), None).await.body["notes"].clone(); assert_eq!(l.as_array().unwrap().iter().map(|n| n["text"].as_str().unwrap()).collect::<Vec<_>>(), ["Started", "Sent for review", "Published", "Published changes"]);
    // what is missing stops it, in words
    let ver = save(x.clone(), ver, "").await; assert_eq!(ver["missing"][0], "Give the case a title."); let g = walk(&a, &x, &id, "published", "published", &ver["ver"]).await; assert_eq!((g.status.as_u16(), &g.body["message"]), (422, &json!("Give the case a title.")));
}

#[sqlx::test]
async fn shipped_cases_load_once_and_leave_the_work_of_staff_alone(db: PgPool) {
    // every file is taken in, and only the ones the second reader has passed are open to learners
    let all = std::fs::read_dir("../cases/pack").unwrap().count(); let open = serde_json::from_str::<Value>(&std::fs::read_to_string("../cases/checks.json").unwrap()).unwrap()["items"].as_object().unwrap().len(); assert!(all >= open && open >= 5);
    assert_eq!(pack::load(&db, Path::new("../cases")).await.unwrap(), (all, open)); assert_eq!(pack::load(&db, Path::new("../cases")).await.unwrap(), (all, 0)); assert_eq!(pack::load(&db, Path::new("tests/none")).await.unwrap(), (0, 0));
    let a = app(&db); let r = as_role(&db, &a, "r@example.edu", "reviewer").await; let p = "/api/author/cases/glioma"; let g = call(&a, "GET", p, Some(&r), None).await.body; assert_eq!((&g["seal"]["by"], &g["missing"], &g["status"]), (&json!("ai"), &json!([]), &json!("published"))); let mut d = g["doc"].clone(); d["title"] = json!("Edited here"); let ver = post(&a, p, Some(&r), json!({ "base": g["ver"], "doc": d })).await.body["ver"].clone();
    let t = std::env::temp_dir().join(format!("strata-pack-{}", uuid::Uuid::now_v7())); std::fs::create_dir_all(t.join("pack")).unwrap(); let put = |id: &str, title: &str| { let mut f = file(id); f["title"] = json!(title); std::fs::write(t.join(format!("pack/{id}.json")), f.to_string()).unwrap() };
    put("glioma", "From a new file"); put("colon-mass", "Reworded"); assert_eq!(pack::load(&db, &t).await.unwrap(), (2, 0)); assert_eq!(call(&a, "GET", p, Some(&r), None).await.body["doc"]["title"], "Edited here");
    // reworded in a file and not read again by the second reader: learners keep the wording that was checked
    let c = call(&a, "GET", "/api/author/cases/colon-mass", Some(&r), None).await.body; assert_eq!((&c["doc"]["title"], &c["changed"], &c["status"]), (&json!("Reworded"), &json!(true), &json!("published"))); assert!(content(&a).await["cases"].as_array().unwrap().iter().all(|c| c["title"] != "Reworded"));
    // publishing changed words takes the AI's name off them
    assert_eq!(walk(&a, &r, "glioma", "published", "published", &ver).await.status, 200); assert!(content(&a).await["cases"][0].get("seal").is_none());
    std::fs::write(t.join("pack/bad.json"), "{\"id\":\"bad\",\"title\":\"Half a case\"}").unwrap(); assert!(pack::load(&db, &t).await.unwrap_err().to_string().contains("bad"), "a broken file is not passed over"); std::fs::remove_dir_all(&t).unwrap();
}

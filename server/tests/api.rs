//! Accounts, classes, reviews and administration.
mod common;
use common::*;
use axum::{Router, body::Body, http::{Request, StatusCode, header}};
use serde_json::{Value, json};
use sqlx::PgPool;
use std::sync::Arc;
use strata_server::{App, Config, router};
use tower::ServiceExt;
use uuid::Uuid;

fn card(id: &str, back: &str) -> Value { json!({ "t": "cards", "id": id, "v": { "id": id, "kind": "structure", "ref": "talus", "front": "Name this bone", "back": back, "region": "lower-limb", "added": 1_798_000_000_000u64 } }) }
fn note(id: &str) -> Value { json!({ "t": "notes", "id": id, "v": { "id": id, "ref": "talus", "title": "Talus", "text": "No muscle attaches here", "at": 1_798_000_000_000u64 } }) }
fn result(total: u32, correct: u32, oks: &[bool]) -> Value { json!({ "t": "sessions", "id": "s1", "v": { "id": "s1", "at": 1_798_000_000_000u64, "mode": "3d", "title": "Lower limb", "total": total, "correct": correct, "seconds": 60, "items": oks.iter().map(|o| json!({ "prompt": "Find the talus", "ref": "talus", "answer": "Talus", "given": "Talus", "ok": o, "kind": "3d", "region": "lower-limb" })).collect::<Vec<_>>() } }) }

#[sqlx::test]
async fn an_account_opens_empty_and_its_cookie_is_out_of_reach_of_scripts(db: PgPool) {
    let a = app(&db);
    let g = post(&a, "/api/auth/sign-up", None, json!({ "name": " Sara Lind ", "mail": "Sara@Example.edu", "pass": PASS })).await;
    assert_eq!(g.status, 201); assert!(g.raw.contains("HttpOnly") && g.raw.contains("SameSite=Lax"), "{}", g.raw);
    assert_eq!(g.body["me"]["name"], "Sara Lind"); assert_eq!(g.body["role"], "learner"); assert_eq!(g.body["onboarded"], false); assert_eq!(g.body["own"]["cards"], json!({}));
    let (hash, token): (String, Vec<u8>) = sqlx::query_as("select u.pass_hash, l.token_hash from users u join logins l on l.user_id = u.id").fetch_one(&db).await.unwrap();
    assert!(hash.starts_with("$argon2id$") && !hash.contains(PASS)); assert_ne!(token, g.cookie.unwrap().into_bytes(), "the token itself is never stored");
}

#[sqlx::test]
async fn sign_up_and_sign_in_refuse_bad_input_without_saying_too_much(db: PgPool) {
    let a = app(&db); join(&a, "sara@example.edu").await;
    for (b, field) in [(json!({ "name": "S", "mail": "x@example.edu", "pass": PASS }), "name"), (json!({ "name": "Sam", "mail": "x@example", "pass": PASS }), "mail"), (json!({ "name": "Sam", "mail": "x@example.edu", "pass": "short" }), "pass")] {
        let g = post(&a, "/api/auth/sign-up", None, b).await; assert_eq!((g.status, g.body["field"].as_str()), (StatusCode::UNPROCESSABLE_ENTITY, Some(field)));
    }
    let twice = post(&a, "/api/auth/sign-up", None, json!({ "name": "Sam", "mail": "SARA@example.edu", "pass": PASS })).await; assert_eq!(twice.status, 409);
    let (wrong, nobody) = (enter(&a, "sara@example.edu", "not the password").await, enter(&a, "nobody@example.edu", "not the password").await);
    assert_eq!(wrong.status, 422); assert_eq!(wrong.body, nobody.body, "both answers read the same"); assert!(wrong.cookie.is_none());
    assert_eq!(enter(&a, " Sara@Example.EDU ", PASS).await.status, 200);
}

#[sqlx::test]
async fn nothing_works_without_a_session_or_from_another_site(db: PgPool) {
    let a = app(&db); let c = join(&a, "sara@example.edu").await;
    assert_eq!(call(&a, "GET", "/api/state", None, None).await.status, 401); assert_eq!(call(&a, "GET", "/api/state", Some("made-up"), None).await.status, 401);
    assert_eq!(post(&a, "/api/changes", None, json!({ "key": Uuid::now_v7(), "changes": [] })).await.status, 401);
    let r = Request::post("/api/auth/delete").header(header::COOKIE, format!("strata_sid={c}")).header(header::CONTENT_TYPE, "application/json").body(Body::from("{\"confirm\":\"delete\"}")).unwrap();
    assert_eq!(a.clone().oneshot(r).await.unwrap().status(), 403, "a form on another site cannot act for the person"); state(&a, &c).await;
    let r = Request::get("/api/state").header(header::COOKIE, format!("strata_sid={c}")).header("x-strata-user", Uuid::now_v7().to_string()).body(Body::empty()).unwrap();
    assert_eq!(a.clone().oneshot(r).await.unwrap().status(), 401, "a tab that shows somebody else is turned away");
    sqlx::query("update logins set expires_at = now() - interval '1 second'").execute(&db).await.unwrap();
    assert_eq!(call(&a, "GET", "/api/state", Some(&c), None).await.status, 401, "an old session ends");
}

#[sqlx::test]
async fn work_is_there_on_the_next_device_and_a_retry_counts_once(db: PgPool) {
    let a = app(&db); let c = join(&a, "sara@example.edu").await; let key = Uuid::now_v7();
    let b = json!({ "key": key, "changes": [card("c1", "Talus"), note("n1"), { "t": "onboarded", "id": "", "v": true }, { "t": "physio", "id": "pv-loop", "v": { "done": [0, 2] } }] });
    let first = post(&a, "/api/changes", Some(&c), b.clone()).await; assert_eq!(first.status, 200, "{}", first.body);
    assert_eq!(change(&a, &c, json!([{ "t": "cards", "id": "c1", "v": null }])).await.status, 200);
    assert_eq!(post(&a, "/api/changes", Some(&c), b).await.status, 200);
    let two = enter(&a, "sara@example.edu", PASS).await; let s = state(&a, &two.cookie.unwrap()).await;
    assert_eq!(s["own"]["cards"], json!({}), "the late retry did not bring the deleted card back"); assert_eq!(s["own"]["notes"]["n1"]["text"], "No muscle attaches here"); assert_eq!(s["onboarded"], true); assert_eq!(s["own"]["physio"]["pv-loop"]["done"], json!([0, 2]));
    assert_eq!(call(&a, "GET", &format!("/api/state?rev={}&content={}", s["rev"], s["content"]["rev"]), Some(&c), None).await.status, 204);
}

#[sqlx::test]
async fn one_person_never_reaches_another(db: PgPool) {
    let a = app(&db); let (x, y) = (join(&a, "x@example.edu").await, join(&a, "y@example.edu").await);
    change(&a, &x, json!([card("c1", "Belongs to x")])).await; change(&a, &y, json!([card("c1", "Belongs to y")])).await;
    assert_eq!(change(&a, &y, json!([{ "t": "cards", "id": "c1", "v": null }])).await.status, 200);
    assert_eq!(state(&a, &x).await["own"]["cards"]["c1"]["back"], "Belongs to x"); assert_eq!(state(&a, &y).await["own"]["cards"], json!({}));
    let g = change(&a, &y, json!([{ "t": "me", "id": "", "v": { "name": "Y", "email": "X@example.edu", "stage": "", "goal": "", "avatar": "var(--c1)" } }])).await; assert_eq!(g.status, 422);
}

#[sqlx::test]
async fn a_new_address_needs_the_password_and_tells_the_old_one(db: PgPool) {
    let a = app(&db); let (x, y) = (join(&a, "x@example.edu").await, join(&a, "y@example.edu").await);
    assert_eq!(change(&a, &y, json!([{ "t": "me", "id": "", "v": { "email": "new@example.edu" } }])).await.status, 403, "not through the back door");
    let to = |mail: &str, pass: &str| json!({ "mail": mail, "pass": pass });
    let g = post(&a, "/api/auth/email", Some(&y), to("new@example.edu", "not the password")).await; assert_eq!((g.status, g.body["field"].as_str()), (StatusCode::UNPROCESSABLE_ENTITY, Some("pass")));
    assert_eq!(post(&a, "/api/auth/email", Some(&y), to("X@example.edu", PASS)).await.status, 409, "an address in use cannot be taken over");
    assert_eq!(post(&a, "/api/auth/email", None, to("new@example.edu", PASS)).await.status, 401);
    assert_eq!(post(&a, "/api/auth/email", Some(&y), to(" new@example.edu ", PASS)).await.status, 204);
    assert_eq!(state(&a, &y).await["me"]["email"], "new@example.edu"); assert_eq!(state(&a, &x).await["me"]["email"], "x@example.edu"); assert_eq!(enter(&a, "y@example.edu", PASS).await.status, 422);
    assert_eq!(sqlx::query_scalar::<_, String>("select to_addr from outbox").fetch_all(&db).await.unwrap(), ["y@example.edu"]);
}

#[sqlx::test]
async fn without_a_way_to_send_email_no_link_is_promised(db: PgPool) {
    let a = router(App { db: db.clone(), cfg: Arc::new(Config { secure: true, mail_dir: None, ..cfg() }) });
    let g = post(&a, "/api/auth/sign-up", None, json!({ "name": "Sara Lind", "mail": "sara@example.edu", "pass": PASS })).await; assert!(g.raw.contains("; Secure"));
    assert_eq!(post(&a, "/api/auth/forgot", None, json!({ "mail": "sara@example.edu" })).await.status, 422); assert_eq!(post(&a, "/api/auth/forgot", None, json!({ "mail": "nobody@example.edu" })).await.status, 422);
}

#[sqlx::test]
async fn changes_outside_the_rules_are_refused_whole(db: PgPool) {
    let a = app(&db); let c = join(&a, "sara@example.edu").await; let before = state(&a, &c).await;
    let mut wide = card("c9", "x"); wide["v"]["admin"] = json!(true);
    let mut long = note("n9"); long["v"]["text"] = json!("x".repeat(8001));
    let away = json!({ "t": "recent", "id": "//evil.example", "v": { "ref": "x", "title": "x", "kind": "Scan", "href": "//evil.example", "at": 1_798_000_000_000u64 } });
    let mut other = card("c9", "x"); other["id"] = json!("c8");
    for (bad, want) in [(json!({ "t": "role", "id": "", "v": "admin" }), 403), (json!({ "t": "plan", "id": "", "v": { "tier": "Pro" } }), 403), (json!({ "t": "users", "id": "u1", "v": {} }), 403), (wide, 422), (long, 422), (away, 422), (other, 422), (result(2, 2, &[true, false]), 422), (result(1, 2, &[true]), 422), (json!({ "t": "onboarded", "id": "", "v": false }), 403)] {
        let g = change(&a, &c, json!([card("c1", "Talus"), bad])).await; assert_eq!(g.status, want, "{bad} gave {}", g.body);
    }
    assert_eq!(state(&a, &c).await, before, "not even the valid half was kept"); assert_eq!(change(&a, &c, json!([result(2, 1, &[true, false])])).await.status, 200);
}

#[sqlx::test]
async fn settings_merge_field_by_field_and_stay_in_range(db: PgPool) {
    let a = app(&db); let v = call(&a, "GET", "/api/session", None, None).await.body; assert_eq!(v["user"], Value::Null); assert!(v["now"].as_u64().unwrap() > 1_790_000_000_000, "the app is told the time"); let c = join(&a, "sara@example.edu").await;
    let put = |v: Value| json!([{ "t": "study", "id": "", "v": v }]);
    assert_eq!(change(&a, &c, put(json!({ "minutes": 45 }))).await.status, 200); assert_eq!(change(&a, &c, put(json!({ "exam": "2027-03-01" }))).await.status, 200); assert_eq!(change(&a, &c, json!([{ "t": "prefs", "id": "", "v": { "reminders": false } }, { "t": "me", "id": "", "v": { "goal": "Prepare for surgery" } }])).await.status, 200);
    for v in [json!({ "minutes": 9000 }), json!({ "exam": "soon" }), json!({ "focus": [] }), json!({ "mastery": { "head": 0.5 } }), json!({ "extra": 1 }), json!({ "subs": ["Magic"] }), json!({ "target": "driving test" }), json!({ "days": [{ "date": "2026-12-29", "tasks": [{ "id": "a", "kind": "case", "title": "t", "minutes": 5, "region": "head", "href": "https://elsewhere.example", "done": false }] }] }), json!(7)] { assert_eq!(change(&a, &c, put(v)).await.status, 422) }
    let s = call(&a, "GET", "/api/session", Some(&c), None).await.body["user"].clone(); assert_eq!((&s["study"]["minutes"], &s["study"]["exam"]), (&json!(45), &json!("2027-03-01"))); assert_eq!(s["prefs"]["reminders"], false); assert_eq!(s["prefs"]["reminderAt"], "18:30"); assert_eq!((&s["me"]["name"], &s["me"]["goal"]), (&json!("Sara Lind"), &json!("Prepare for surgery")));
}

#[sqlx::test]
async fn a_new_password_ends_other_sessions(db: PgPool) {
    let a = app(&db); let here = join(&a, "sara@example.edu").await; let there = enter(&a, "sara@example.edu", PASS).await.cookie.unwrap();
    assert_eq!(post(&a, "/api/auth/password", Some(&here), json!({ "old": "wrong one here", "now": "another quiet room" })).await.body["field"], "old");
    assert_eq!(post(&a, "/api/auth/password", Some(&here), json!({ "old": PASS, "now": "another quiet room" })).await.status, 204);
    state(&a, &here).await; assert_eq!(call(&a, "GET", "/api/state", Some(&there), None).await.status, 401); assert_eq!(enter(&a, "sara@example.edu", PASS).await.status, 422); assert_eq!(enter(&a, "sara@example.edu", "another quiet room").await.status, 200);
}

#[sqlx::test]
async fn a_reset_link_works_once_and_tells_strangers_nothing(db: PgPool) {
    let a = app(&db); let c = join(&a, "sara@example.edu").await;
    assert_eq!(post(&a, "/api/auth/forgot", None, json!({ "mail": "nobody@example.edu" })).await.status, 204); assert_eq!(post(&a, "/api/auth/forgot", None, json!({ "mail": "sara@example.edu" })).await.status, 204);
    let mails: Vec<(String, String)> = sqlx::query_as("select to_addr, body from outbox").fetch_all(&db).await.unwrap(); assert_eq!(mails.len(), 1); assert_eq!(mails[0].0, "sara@example.edu");
    let t = mails[0].1.split("reset=").nth(1).unwrap().split_whitespace().next().unwrap(); let b = json!({ "token": t, "pass": "another quiet room" });
    assert_eq!(post(&a, "/api/auth/reset", None, json!({ "token": t, "pass": "short" })).await.status, 422);
    let g = post(&a, "/api/auth/reset", None, b.clone()).await; assert_eq!(g.status, 200); state(&a, &g.cookie.unwrap()).await;
    assert_eq!(call(&a, "GET", "/api/state", Some(&c), None).await.status, 401); assert_eq!(post(&a, "/api/auth/reset", None, b).await.status, 422);
}

#[sqlx::test]
async fn guessing_is_slowed_down_and_a_suspended_account_is_shut(db: PgPool) {
    let a = app(&db); let c = join(&a, "sara@example.edu").await;
    for _ in 0..10 { assert_eq!(enter(&a, "sara@example.edu", "a wild guess").await.status, 422) }
    assert_eq!(enter(&a, "sara@example.edu", PASS).await.status, 429); sqlx::query("update throttle set ends = now() - interval '1 second'").execute(&db).await.unwrap();
    assert_eq!(enter(&a, "sara@example.edu", PASS).await.status, 200);
    sqlx::query("update users set status = 'suspended'").execute(&db).await.unwrap(); assert_eq!(enter(&a, "sara@example.edu", PASS).await.status, 403); assert_eq!(call(&a, "GET", "/api/state", Some(&c), None).await.status, 401);
}

#[sqlx::test]
async fn deleting_an_account_leaves_nothing(db: PgPool) {
    let a = app(&db); let (c, other) = (join(&a, "sara@example.edu").await, join(&a, "y@example.edu").await); change(&a, &c, json!([card("c1", "Talus")])).await; change(&a, &other, json!([card("c1", "Talus")])).await; post(&a, "/api/auth/forgot", None, json!({ "mail": "sara@example.edu" })).await;
    assert_eq!(post(&a, "/api/auth/delete", Some(&c), json!({ "confirm": "yes" })).await.status, 422); assert_eq!(post(&a, "/api/auth/delete", Some(&c), json!({ "confirm": "delete" })).await.status, 204);
    assert_eq!(call(&a, "GET", "/api/state", Some(&c), None).await.status, 401);
    let n: (i64, i64, i64, i64) = sqlx::query_as("select (select count(*) from users), (select count(*) from records), (select count(*) from logins), (select count(*) from outbox)").fetch_one(&db).await.unwrap(); assert_eq!(n, (1, 1, 1, 0));
}

#[sqlx::test]
async fn two_devices_saving_at_once_both_count(db: PgPool) {
    let a = app(&db); let c = join(&a, "sara@example.edu").await;
    let jobs: Vec<_> = (0..12).map(|i| { let (a, c) = (a.clone(), c.clone()); tokio::spawn(async move { change(&a, &c, json!([card(&format!("c{i}"), "Talus")])).await.status }) }).collect();
    for j in jobs { assert_eq!(j.await.unwrap(), 200) }
    let s = state(&a, &c).await; assert_eq!(s["own"]["cards"].as_object().unwrap().len(), 12); assert_eq!(s["rev"], 13);
}

#[sqlx::test]
async fn the_web_app_and_its_limits_are_served_together(db: PgPool) {
    let a = app(&db);
    for p in ["/", "/scans/thorax"] {
        let r = a.clone().oneshot(Request::get(p).body(Body::empty()).unwrap()).await.unwrap(); assert_eq!(r.status(), 200); let h = r.headers();
        assert!(h["content-security-policy"].to_str().unwrap().contains("'sha256-")); assert_eq!(h["cache-control"], "no-cache, no-transform"); assert_eq!(h["x-content-type-options"], "nosniff");
    }
    assert_eq!(call(&a, "GET", "/api/nothing", None, None).await.status, 404); assert_eq!(call(&a, "GET", "/api/health", None, None).await.status, 200);
}

// ---- classes
fn class(id: &str, code: &str) -> Value { json!({ "t": "class", "id": id, "v": { "name": "Gross anatomy 1A", "term": "Spring 2027", "code": code } }) }
fn work(at: &str, status: &str) -> Value { json!({ "t": "task", "id": at, "v": { "title": "Lower limb", "mode": "3d", "regions": ["lower-limb"], "count": 2, "due": "2027-01-04", "status": status } }) }
fn pupil(at: &str, mail: &str) -> Value { json!({ "t": "student", "id": at, "v": { "name": "Invited Name", "email": mail } }) }
fn hand(at: &str, score: i32) -> Value { json!({ "t": "handin", "id": at, "v": { "session": "s1", "score": score } }) }

#[sqlx::test]
async fn a_class_from_invitation_to_result(db: PgPool) {
    let a = app(&db); let t = as_role(&db, &a, "teacher@example.edu", "educator").await; let (s, z) = (join(&a, "sara@example.edu").await, join(&a, "zoe@example.edu").await);
    let g = change(&a, &t, json!([class("k1", "KTR-482"), pupil("k1/st1", "Sara@example.edu"), pupil("k1/st2", "nobody@example.edu"), work("k1/a1", "draft")])).await; assert_eq!(g.status, 200, "{}", g.body);
    // the teacher sees the name they typed and nothing that says the address has an account
    let k = state(&a, &t).await["classes"][0].clone(); assert_eq!(k["students"].as_array().unwrap().len(), 2); for i in 0..2 { assert_eq!((&k["students"][i]["name"], &k["students"][i]["last"], &k["students"][i]["mastery"]["neck"]), (&json!("Invited Name"), &json!(0), &json!(0))) }
    let me = state(&a, &s).await; assert_eq!(me["classes"], json!([])); assert_eq!(me["invites"], json!([{ "id": "k1", "name": "Gross anatomy 1A", "by": "Sara Lind" }])); assert_eq!(me["notices"][0]["title"], "You are invited to a class");
    assert_eq!(post(&a, "/api/classes/accept", Some(&z), json!({ "id": "k1" })).await.status, 403, "an invitation is for one person");
    assert_eq!(post(&a, "/api/classes/accept", Some(&s), json!({ "id": "k1" })).await.status, 204); assert_eq!(post(&a, "/api/classes/join", Some(&z), json!({ "code": " ktr 482" })).await.status, 204);
    assert_eq!(state(&a, &s).await["classes"][0]["assignments"], json!([]), "a draft stays with the teacher"); let before = state(&a, &s).await["rev"].as_i64().unwrap();
    assert_eq!(change(&a, &t, json!([work("k1/a1", "open")])).await.status, 200);
    let me = state(&a, &s).await; assert!(me["rev"].as_i64().unwrap() > before); assert_eq!(me["classes"][0]["assignments"][0]["title"], "Lower limb"); assert_eq!((&me["notices"][0]["body"], &me["notices"][0]["href"]), (&json!("New assignment from Gross anatomy 1A, due Monday 4 January."), &json!("/practice/run?region=lower-limb&n=2&task=k1.a1")));
    // a class member learns nothing about the others
    assert_eq!(me["classes"][0]["students"].as_array().unwrap().len(), 1); assert_eq!(me["classes"][0]["code"], ""); assert!(!me.to_string().contains("zoe@") && !me.to_string().contains("nobody@"));
    // the score is checked against the session and may only be lower
    assert_eq!(change(&a, &s, json!([result(2, 1, &[true, false]), hand("k1/a1", 90)])).await.status, 422); assert_eq!(change(&a, &s, json!([hand("k1/a1", 50)])).await.status, 422, "no such session");
    assert_eq!(change(&a, &s, json!([result(2, 1, &[true, false]), hand("k1/a1", 50)])).await.status, 200);
    let k = state(&a, &t).await["classes"][0].clone(); let id = k["students"].as_array().unwrap().iter().find(|x| x["email"] == "sara@example.edu").unwrap()["id"].as_str().unwrap().to_owned();
    assert_eq!(k["students"].as_array().unwrap().len(), 3); assert_eq!(k["assignments"][0]["results"][&id]["score"], 50); assert_eq!(k["assignments"][0]["hard"], json!([{ "n": "Talus", "v": 50 }])); assert_eq!(state(&a, &s).await["classes"][0]["assignments"][0]["results"]["me"]["score"], 50); assert_eq!(state(&a, &z).await["classes"][0]["assignments"][0]["results"], json!({}));
    // closed work keeps the session but not the result, and says so
    assert_eq!(change(&a, &t, json!([work("k1/a1", "closed")])).await.status, 200); let r = state(&a, &z).await["rev"].as_i64().unwrap();
    let g = change(&a, &z, json!([result(2, 2, &[true, true]), hand("k1/a1", 100)])).await; assert_eq!((g.status, g.body["rev"].as_i64()), (StatusCode::OK, Some(r + 2))); let me = state(&a, &z).await; assert_eq!(me["notices"][0]["title"], "Not handed in"); assert_eq!(me["own"]["sessions"]["s1"]["correct"], 2); assert_eq!(state(&a, &t).await["classes"][0]["assignments"][0]["results"].as_object().unwrap().len(), 1);
}

#[sqlx::test]
async fn only_its_teacher_can_touch_a_class(db: PgPool) {
    let a = app(&db); let (t, u) = (as_role(&db, &a, "t@example.edu", "educator").await, as_role(&db, &a, "u@example.edu", "educator").await); let (s, r) = (join(&a, "s@example.edu").await, as_role(&db, &a, "r@example.edu", "reviewer").await);
    change(&a, &t, json!([class("k1", "KTR-482"), work("k1/a1", "open")])).await; post(&a, "/api/classes/join", Some(&s), json!({ "code": "KTR-482" })).await; let whole = state(&a, &t).await["classes"].clone();
    for who in [&u, &s, &r] {
        for l in [json!([class("k1", "KTR-482")]), json!([{ "t": "class", "id": "k1", "v": null }]), json!([pupil("k1/st9", "x@example.edu")]), json!([work("k1/a1", "closed")]), json!([{ "t": "task", "id": "k1/a1", "v": null }])] { assert_eq!(change(&a, who, l).await.status, 403) }
        assert_eq!(post(&a, "/api/classes/nudge", Some(who), json!({ "class": "k1", "students": [] })).await.status, 403);
    }
    assert_eq!(change(&a, &s, json!([class("k2", "BQN-730")])).await.status, 403, "a learner cannot make a class"); assert_eq!(state(&a, &u).await["classes"], json!([])); assert_eq!(state(&a, &r).await["classes"], json!([]));
    assert_eq!(post(&a, "/api/classes/join", Some(&u), json!({ "code": "KTR-482" })).await.status, 403);
    let mut bad = work("k1/a2", "open"); bad["v"]["due"] = json!("2027-02-30"); let mut long = work("k1/a2", "open"); long["v"]["title"] = json!("x".repeat(91)); let mut to = work("k1/a2", "open"); to["v"]["ref"] = json!("../../x"); let mut many = work("k1/a2", "open"); many["v"]["count"] = json!(1000);
    for l in [bad, long, to, many, class("K 1", "KTR-111"), class("k3", "ktr-1"), json!({ "t": "student", "id": "k1", "v": { "name": "A", "email": "a@example.edu" } }), pupil("k1/st1", "not an address")] { assert_eq!(change(&a, &t, json!([l])).await.status, 422) }
    assert_eq!(change(&a, &u, json!([class("k9", "KTR-482")])).await.status, 409, "codes are not shared"); assert_eq!(state(&a, &t).await["classes"], whole, "nothing above left a trace");
}

#[sqlx::test]
async fn undo_brings_things_back_but_not_a_student_who_left(db: PgPool) {
    let a = app(&db); let t = as_role(&db, &a, "t@example.edu", "educator").await; let s = join(&a, "s@example.edu").await;
    change(&a, &t, json!([class("k1", "KTR-482"), work("k1/a1", "open")])).await; post(&a, "/api/classes/join", Some(&s), json!({ "code": "KTR-482" })).await; change(&a, &s, json!([result(2, 1, &[true, false]), hand("k1/a1", 50)])).await;
    let whole = state(&a, &t).await["classes"].clone(); let id = format!("k1/{}", whole[0]["students"][0]["id"].as_str().unwrap()); let gone = |t: &str, id: &str| json!([{ "t": t, "id": id, "v": null }]);
    for (cut, back) in [(gone("student", &id), pupil(&id, "s@example.edu")), (gone("task", "k1/a1"), work("k1/a1", "open")), (gone("class", "k1"), class("k1", "KTR-482"))] {
        assert_eq!(change(&a, &t, cut).await.status, 200); let me = state(&a, &s).await; assert!(me["classes"].as_array().unwrap().iter().all(|k| k["assignments"].as_array().unwrap().is_empty())); assert_eq!(change(&a, &t, json!([back])).await.status, 200); assert_eq!(state(&a, &t).await["classes"], whole); assert_eq!(state(&a, &s).await["classes"][0]["assignments"][0]["results"]["me"]["score"], 50);
    }
    assert_eq!(state(&a, &s).await["notices"].as_array().unwrap().len(), 0, "bringing work back is not announced again");
    assert_eq!(post(&a, "/api/classes/leave", Some(&s), json!({ "id": "k1" })).await.status, 204); assert_eq!(state(&a, &t).await["classes"][0]["students"], json!([])); assert_eq!(change(&a, &t, json!([pupil(&id, "s@example.edu")])).await.status, 403);
    assert_eq!(post(&a, "/api/classes/join", Some(&s), json!({ "code": "KTR482" })).await.status, 204); assert_eq!(state(&a, &t).await["classes"], whole);
    assert_eq!(post(&a, "/api/auth/delete", Some(&s), json!({ "confirm": "delete" })).await.status, 204); let k = state(&a, &t).await["classes"][0].clone(); assert_eq!((&k["students"], &k["assignments"][0]["results"]), (&json!([]), &json!({})), "a deleted account leaves the class too");
}

#[sqlx::test]
async fn reminders_reach_those_who_joined_once_an_hour(db: PgPool) {
    let a = app(&db); let t = as_role(&db, &a, "t@example.edu", "educator").await; let s = join(&a, "s@example.edu").await; change(&a, &t, json!([class("k1", "KTR-482"), pupil("k1/st1", "nobody@example.edu"), work("k1/a1", "open")])).await; post(&a, "/api/classes/join", Some(&s), json!({ "code": "KTR-482" })).await;
    let ids: Vec<Value> = state(&a, &t).await["classes"][0]["students"].as_array().unwrap().iter().map(|x| x["id"].clone()).collect(); let b = json!({ "class": "k1", "students": ids, "task": "a1" });
    assert_eq!(post(&a, "/api/classes/nudge", Some(&t), b.clone()).await.body["sent"], 1); assert_eq!(post(&a, "/api/classes/nudge", Some(&t), b).await.body["sent"], 0); assert_eq!(post(&a, "/api/classes/nudge", Some(&t), json!({ "class": "k1", "students": ids })).await.body["sent"], 1);
    let n = state(&a, &s).await["notices"].clone(); assert_eq!(n.as_array().unwrap().len(), 2); assert_eq!(n[1]["title"], "Reminder: Lower limb"); let id = n[0]["id"].as_str().unwrap();
    change(&a, &t, json!([{ "t": "notice", "id": id, "v": { "read": true } }])).await; assert_eq!(state(&a, &s).await["notices"][0]["read"], false, "nobody else can mark it"); change(&a, &s, json!([{ "t": "notice", "id": id, "v": { "read": true } }])).await; assert_eq!(state(&a, &s).await["notices"][0]["read"], true);
    for _ in 0..10 { post(&a, "/api/classes/join", Some(&s), json!({ "code": "AAA-111" })).await; } assert_eq!(post(&a, "/api/classes/join", Some(&s), json!({ "code": "AAA-111" })).await.status, 429, "codes cannot be guessed quickly");
}

#[sqlx::test]
async fn a_busy_class_never_locks_up(db: PgPool) {
    let a = app(&db); let (t, u) = (as_role(&db, &a, "t@example.edu", "educator").await, as_role(&db, &a, "u@example.edu", "educator").await); change(&a, &t, json!([class("k1", "KTR-482"), work("k1/a1", "open")])).await; change(&a, &u, json!([class("k2", "BQN-730"), work("k2/a1", "open")])).await;
    let mut who = vec![]; for i in 0..6 { let c = join(&a, &format!("s{i}@example.edu")).await; post(&a, "/api/classes/join", Some(&c), json!({ "code": "KTR-482" })).await; who.push(c) }
    let mut jobs = vec![];
    for r in 0..5 {
        for (c, k) in [(&t, "k1/a1"), (&u, "k2/a1")] { let (a, c, k) = (a.clone(), c.clone(), k.to_owned()); jobs.push(tokio::spawn(async move { change(&a, &c, json!([work(&k, if r % 2 == 0 { "draft" } else { "open" })])).await.status })); }
        for (i, c) in who.iter().enumerate() { let (a, c) = (a.clone(), c.clone()); jobs.push(tokio::spawn(async move { match (r + i) % 3 { 0 => post(&a, "/api/classes/join", Some(&c), json!({ "code": "BQN-730" })).await.status, 1 => change(&a, &c, json!([result(2, 1, &[true, false]), hand("k1/a1", 50)])).await.status, _ => post(&a, "/api/classes/leave", Some(&c), json!({ "id": "k2" })).await.status } })); }
    }
    for j in jobs { assert!(j.await.unwrap().is_success()) }
}

// ---- review, publishing and administration
fn plate(id: &str) -> Value { json!({ "kind": "plate", "ref": id, "title": "Hand, palm side", "region": "upper-limb" }) }
fn talus() -> Value { json!({ "kind": "text", "ref": "talus", "title": "Talus", "region": "lower-limb" }) }
fn pins(n: usize) -> Value { (0..n).map(|i| json!({ "n": format!("Part {i}"), "x": 10.5 + i as f64, "y": 20 })).collect() }
fn step(t: &str, id: &str, about: Value, more: Value) -> Value { let mut v = more; v["about"] = about; json!({ "t": t, "id": id, "v": v }) }
fn decide(id: &str, about: Value, from: &str, to: &str) -> Value { step("decide", id, about, json!({ "from": from, "to": to })) }

#[sqlx::test]
async fn landmarks_reach_everybody_only_once_published(db: PgPool) {
    let a = app(&db); let (r, s) = (as_role(&db, &a, "r@example.edu", "reviewer").await, join(&a, "s@example.edu").await); let id = "plate-101-3"; let p = || plate("101-3");
    assert_eq!(content(&a).await["pins"], json!({})); let (rev, seen) = { let x = state(&a, &s).await; (x["rev"].clone(), x["content"]["rev"].clone()) }; let ask = format!("/api/state?rev={rev}&content={seen}");
    assert_eq!(change(&a, &r, json!([step("draft", id, p(), json!({ "pins": pins(4) }))])).await.status, 200); assert_eq!(change(&a, &r, json!([decide(id, p(), "waiting", "approved")])).await.status, 422, "four are not enough");
    let mut twice = pins(5); twice[4]["n"] = json!("part 0 "); change(&a, &r, json!([step("draft", id, p(), json!({ "pins": twice }))])).await; assert_eq!(change(&a, &r, json!([decide(id, p(), "waiting", "approved")])).await.status, 422);
    assert_eq!(change(&a, &r, json!([step("comment", id, p(), json!({ "text": "Check the ulnar side" })), step("draft", id, p(), json!({ "pins": pins(5) })), decide(id, p(), "waiting", "approved")])).await.status, 200);
    assert_eq!(content(&a).await["pins"], json!({})); assert_eq!(call(&a, "GET", &ask, Some(&s), None).await.status, 204, "approved is not published");
    assert_eq!(change(&a, &r, json!([decide(id, p(), "approved", "published")])).await.status, 200);
    let g = call(&a, "GET", &ask, Some(&s), None).await; assert_eq!(g.status, 200); assert_eq!(g.body["content"]["pins"]["101-3"].as_array().unwrap().len(), 5); assert!(!g.body.to_string().contains("ulnar side"), "comments stay with the staff"); assert_eq!(content(&a).await["pins"]["101-3"][1]["x"], 11.5);
    // an unfinished correction stays with the reviewer, a finished one goes out
    change(&a, &r, json!([step("draft", id, p(), json!({ "pins": pins(3) }))])).await; assert_eq!(content(&a).await["pins"]["101-3"].as_array().unwrap().len(), 5); change(&a, &r, json!([step("draft", id, p(), json!({ "pins": pins(6) }))])).await; assert_eq!(content(&a).await["pins"]["101-3"].as_array().unwrap().len(), 6);
    let l = call(&a, "GET", "/api/reviews", Some(&r), None).await.body; assert_eq!((l[0]["status"].as_str(), l[0]["comments"][0]["by"].as_str(), l[0]["history"].as_array().unwrap().len()), (Some("published"), Some("Sara Lind"), 2));
    assert_eq!(change(&a, &r, json!([decide(id, p(), "published", "waiting")])).await.status, 200); assert_eq!(content(&a).await["pins"], json!({}));
}

#[sqlx::test]
async fn a_text_goes_out_with_the_changes_that_were_taken(db: PgPool) {
    let a = app(&db); let r = as_role(&db, &a, "r@example.edu", "reviewer").await; let id = "text-talus"; let text = json!({ "is": "The ankle bone.", "clinic": "Its neck can break." });
    change(&a, &r, json!([step("draft", id, talus(), json!({ "text": text, "checks": { "is": true } }))])).await; assert_eq!(change(&a, &r, json!([decide(id, talus(), "waiting", "approved")])).await.status, 422, "one change is undecided");
    assert_eq!(change(&a, &r, json!([step("draft", id, talus(), json!({ "checks": { "is": true, "clinic": false } })), decide(id, talus(), "waiting", "approved")])).await.status, 200);
    assert_eq!(change(&a, &r, json!([decide(id, talus(), "waiting", "changes")])).await.status, 409, "decided on a page that is out of date"); assert_eq!(change(&a, &r, json!([decide(id, talus(), "approved", "published")])).await.status, 200);
    assert_eq!(content(&a).await["text"], json!({ "talus": { "is": "The ankle bone." } }));
    let mut back = decide(id, talus(), "published", "approved"); assert_eq!(change(&a, &r, json!([back.clone()])).await.status, 422); back["v"]["undo"] = json!(true); assert_eq!(change(&a, &r, json!([back])).await.status, 200); assert_eq!(content(&a).await["text"], json!({}));
    for bad in [json!({ "text": { "is": "  " } }), json!({ "text": { "id": "x" } }), json!({ "text": { "is": "x".repeat(3001) } }), json!({ "pins": pins(5) }), json!({ "checks": { "axial": true } }), json!({ "status": "published" })] { assert_eq!(change(&a, &r, json!([step("draft", id, talus(), bad)])).await.status, 422) }
    for (id, about) in [("text-other", talus()), ("plate-talus", talus()), ("labels-thorax-3", json!({ "kind": "labels", "ref": "thorax", "title": "Heart", "region": "thorax" })), ("text-../x", json!({ "kind": "text", "ref": "../x", "title": "x", "region": "thorax" }))] { assert_eq!(change(&a, &r, json!([decide(id, about, "waiting", "approved")])).await.status, 422) }
    let lb = json!({ "kind": "labels", "ref": "thorax", "label": 3, "title": "Heart", "region": "thorax" }); assert_eq!(change(&a, &r, json!([step("draft", "labels-thorax-3", lb.clone(), json!({ "checks": { "axial": true, "coronal": true } })), decide("labels-thorax-3", lb.clone(), "waiting", "approved")])).await.status, 422);
    assert_eq!(change(&a, &r, json!([step("comment", "labels-thorax-3", lb.clone(), json!({ "text": "A step here", "vox": [10, 20.5, 30], "where": "Axial slice 31" })), step("draft", "labels-thorax-3", lb.clone(), json!({ "checks": { "axial": true, "coronal": true, "sagittal": true } })), decide("labels-thorax-3", lb, "waiting", "approved")])).await.status, 200);
}

#[sqlx::test]
async fn staff_doors_stay_shut_for_everybody_else(db: PgPool) {
    let a = app(&db); let (s, t, r) = (join(&a, "s@example.edu").await, as_role(&db, &a, "t@example.edu", "educator").await, as_role(&db, &a, "r@example.edu", "reviewer").await); let sid = user_id(&db, "s@example.edu").await;
    let work = [step("draft", "text-talus", talus(), json!({ "text": { "is": "x" } })), step("comment", "text-talus", talus(), json!({ "text": "x" })), decide("text-talus", talus(), "waiting", "changes")];
    let rule = [json!({ "t": "hide", "id": "thorax", "v": { "off": true, "title": "Chest CT" } }), json!({ "t": "user", "id": sid, "v": { "role": "admin" } }), json!({ "t": "log", "id": "x", "v": { "action": "Exported user list", "target": "3 accounts" } })];
    for who in [&s, &t] { for w in &work { assert_eq!(change(&a, who, json!([w])).await.status, 403) } assert_eq!(call(&a, "GET", "/api/reviews", Some(who), None).await.status, 403) }
    for who in [&s, &t, &r] {
        for w in &rule { assert_eq!(change(&a, who, json!([w])).await.status, 403) }
        for p in ["/api/admin/people", "/api/admin/log"] { assert_eq!(call(&a, "GET", p, Some(who), None).await.status, 403); assert_eq!(call(&a, "GET", p, None, None).await.status, 401) }
        assert_eq!(post(&a, "/api/admin/invite", Some(who), json!({ "name": "New", "mail": "n@example.edu", "role": "admin" })).await.status, 403); assert_eq!(post(&a, "/api/admin/invite-again", Some(who), json!({ "id": sid })).await.status, 403);
    }
    let n: (i64, i64, i64) = sqlx::query_as("select (select count(*) from reviews), (select count(*) from audit), (select count(*) from users where role = 'admin')").fetch_one(&db).await.unwrap(); assert_eq!(n, (0, 0, 0), "nothing above left a trace");
}

#[sqlx::test]
async fn an_admin_changes_others_and_every_step_is_on_record(db: PgPool) {
    let a = app(&db); let m = as_role(&db, &a, "m@example.edu", "admin").await; let s = join(&a, "s@example.edu").await; let (mid, sid) = (user_id(&db, "m@example.edu").await, user_id(&db, "s@example.edu").await); let user = |id: &str, v: Value| json!([{ "t": "user", "id": id, "v": v }]);
    let was = state(&a, &s).await; assert_eq!(was["plan"], "Free"); assert_eq!(change(&a, &m, user(&sid, json!({ "role": "educator", "plan": "Pro" }))).await.status, 200); let now = state(&a, &s).await; assert_eq!((&now["role"], &now["plan"], &now["onboarded"]), (&json!("educator"), &json!("Pro"), &json!(true))); assert!(now["rev"].as_i64() > was["rev"].as_i64());
    assert_eq!(change(&a, &m, user(&mid, json!({ "role": "learner" }))).await.status, 403, "not their own account"); for v in [json!({ "role": "owner" }), json!({ "plan": "Gold" }), json!({ "status": "gone" }), json!({ "email": "x@example.edu" })] { assert_eq!(change(&a, &m, user(&sid, v)).await.status, 422) }
    assert_eq!(change(&a, &m, user(&sid, json!({ "status": "suspended" }))).await.status, 200); assert_eq!(call(&a, "GET", "/api/state", Some(&s), None).await.status, 401, "signed out at once"); assert_eq!(enter(&a, "s@example.edu", PASS).await.status, 403); assert_eq!(change(&a, &m, user(&sid, json!({ "status": "active" }))).await.status, 200); assert_eq!(enter(&a, "s@example.edu", PASS).await.status, 200);
    let hide = |off: bool| json!([{ "t": "hide", "id": "thorax", "v": { "off": off, "title": "Chest CT" } }]); change(&a, &m, hide(true)).await; change(&a, &m, hide(true)).await; assert_eq!(content(&a).await["hidden"], json!(["thorax"])); change(&a, &m, hide(false)).await; assert_eq!(content(&a).await["hidden"], json!([]));
    assert_eq!(change(&a, &m, json!([{ "t": "log", "id": "x", "v": { "action": "Did nothing wrong", "target": "" } }])).await.status, 403, "the log cannot be written freely"); change(&a, &m, json!([{ "t": "log", "id": "x", "v": { "action": "Exported user list", "target": "2 accounts" } }])).await;
    let l = call(&a, "GET", "/api/admin/log", Some(&m), None).await.body; let l: Vec<&str> = l.as_array().unwrap().iter().map(|x| x["action"].as_str().unwrap()).collect(); assert_eq!(l, ["Exported user list", "Showed scan", "Hid scan", "Reinstated account", "Suspended account", "Changed plan to Pro", "Changed role to educator"]);
    let p = call(&a, "GET", "/api/admin/people", Some(&m), None).await.body; assert_eq!(p.as_array().unwrap().len(), 2); assert!(!p.to_string().contains("argon2")); post(&a, "/api/auth/delete", Some(&enter(&a, "s@example.edu", PASS).await.cookie.unwrap()), json!({ "confirm": "delete" })).await;
    let l = call(&a, "GET", "/api/admin/log", Some(&m), None).await.body; assert_eq!((l.as_array().unwrap().len(), l[3]["target"].as_str()), (7, Some("Deleted account")), "the log outlives the account without its name");
}

#[sqlx::test]
async fn an_invitation_opens_one_account_once(db: PgPool) {
    let a = app(&db); let m = as_role(&db, &a, "m@example.edu", "admin").await; let ask = |mail: &str, role: &str| json!({ "name": "Rana Test", "mail": mail, "role": role });
    let g = post(&a, "/api/admin/invite", Some(&m), ask("rana@example.edu", "reviewer")).await; assert_eq!(g.status, 200, "{}", g.body); let of = |g: &Got| g.body["link"].as_str().unwrap().split("reset=").nth(1).unwrap().to_owned(); let first = of(&g);
    assert_eq!(post(&a, "/api/admin/invite", Some(&m), ask("Rana@example.edu", "learner")).await.status, 409); assert_eq!(post(&a, "/api/admin/invite", Some(&m), ask("x", "learner")).await.body["field"], "mail"); assert_eq!(post(&a, "/api/admin/invite", Some(&m), ask("x@example.edu", "owner")).await.status, 422);
    assert_eq!(enter(&a, "rana@example.edu", "").await.status, 422); assert_eq!(enter(&a, "rana@example.edu", PASS).await.status, 422); assert_eq!(post(&a, "/api/auth/sign-up", None, json!({ "name": "Somebody Else", "mail": "rana@example.edu", "pass": PASS })).await.status, 409, "knowing the address does not open the account");
    let id = user_id(&db, "rana@example.edu").await; let second = of(&post(&a, "/api/admin/invite-again", Some(&m), json!({ "id": id })).await); let open = |t: &str| json!({ "token": t, "pass": PASS }); assert_eq!(post(&a, "/api/auth/reset", None, open(&first)).await.status, 422, "a newer link ends the older one");
    // suspended and back before they ever came in: still invited, and the link is gone
    let user = |s: &str| json!([{ "t": "user", "id": id, "v": { "status": s } }]); change(&a, &m, user("suspended")).await; assert_eq!(post(&a, "/api/auth/reset", None, open(&second)).await.status, 422); change(&a, &m, user("active")).await;
    let third = of(&post(&a, "/api/admin/invite-again", Some(&m), json!({ "id": id })).await); let g = post(&a, "/api/auth/reset", None, open(&third)).await; assert_eq!(g.status, 200); assert_eq!((&g.body["role"], &g.body["onboarded"]), (&json!("reviewer"), &json!(true))); assert_eq!(post(&a, "/api/auth/reset", None, open(&third)).await.status, 422);
    assert_eq!(enter(&a, "rana@example.edu", PASS).await.status, 200);
    // somebody who joined and lost the password gets a link too; it is on record and ends the old password
    let g = post(&a, "/api/admin/invite-again", Some(&m), json!({ "id": id })).await; assert!(!g.body["link"].as_str().unwrap().contains("welcome")); let l = call(&a, "GET", "/api/admin/log", Some(&m), None).await.body; assert_eq!(l[0]["action"], "Made a password link");
    assert_eq!(post(&a, "/api/auth/reset", None, json!({ "token": of(&g), "pass": "another long password" })).await.status, 200); assert_eq!(enter(&a, "rana@example.edu", PASS).await.status, 422); assert_eq!(enter(&a, "rana@example.edu", "another long password").await.status, 200);
    change(&a, &m, json!([{ "t": "user", "id": id, "v": { "status": "suspended" } }])).await; assert_eq!(post(&a, "/api/admin/invite-again", Some(&m), json!({ "id": id })).await.status, 409);
}

#[sqlx::test]
async fn two_reviewers_cannot_both_decide(db: PgPool) {
    let a = app(&db); let (x, y) = (as_role(&db, &a, "x@example.edu", "reviewer").await, as_role(&db, &a, "y@example.edu", "admin").await); let mut n = 0;
    let jobs: Vec<_> = [x.clone(), y, x].into_iter().map(|c| { let a = a.clone(); tokio::spawn(async move { change(&a, &c, json!([decide("text-talus", talus(), "waiting", "approved")])).await.status }) }).collect(); for j in jobs { let s = j.await.unwrap(); if s == 200 { n += 1 } else { assert_eq!(s, 409) } }
    assert_eq!(n, 1); assert_eq!(sqlx::query_scalar::<_, i64>("select count(*) from audit").fetch_one(&db).await.unwrap(), 1);
}

// ---- who stands behind an item, and work that is never lost
async fn versions(a: &Router, c: &str, id: &str) -> Value { let g = call(a, "GET", &format!("/api/reviews/versions?id={id}"), Some(c), None).await; assert_eq!(g.status, 200); g.body }

#[sqlx::test]
async fn only_a_radiologist_makes_an_item_look_checked(db: PgPool) {
    let a = app(&db); let (m, r, d) = (as_role(&db, &a, "m@example.edu", "admin").await, as_role(&db, &a, "r@example.edu", "reviewer").await, as_role(&db, &a, "d@example.edu", "reviewer").await); let s = join(&a, "s@example.edu").await;
    let (did, sid) = (user_id(&db, "d@example.edu").await, user_id(&db, "s@example.edu").await); let id = "text-talus"; let mark = |id: &str, on: bool| json!([{ "t": "user", "id": id, "v": { "radiologist": on } }]);
    let write = |s: &str| step("draft", id, talus(), json!({ "text": { "is": s }, "checks": { "is": true } })); let out = || [decide(id, talus(), "waiting", "approved"), decide(id, talus(), "approved", "published")];
    // publishing is not the same as being checked
    let [x, y] = out(); assert_eq!(change(&a, &r, json!([write("One."), x, y])).await.status, 200); let c = content(&a).await; assert_eq!((&c["checked"], &c["changed"]), (&json!({}), &json!([id])));
    // nobody gives themselves the mark, and a learner cannot carry it
    for who in [&r, &d, &s] { assert_eq!(change(&a, who, mark(&did, true)).await.status, 403) }
    assert_eq!(change(&a, &m, mark(&sid, true)).await.status, 422); assert_eq!(change(&a, &m, mark(&did, true)).await.status, 200);
    for v in [json!({ "checked": true }), json!({ "signed": "Dr Nobody" })] { assert_eq!(change(&a, &r, json!([step("draft", id, talus(), v)])).await.status, 422) }
    change(&a, &d, json!([decide(id, talus(), "published", "waiting")])).await; let [x, y] = out(); assert_eq!(change(&a, &d, json!([x, y])).await.status, 200); assert_eq!(content(&a).await["checked"][id]["name"], "Sara Lind");
    // somebody else changes a word, so the signature no longer holds
    let ver = call(&a, "GET", "/api/reviews", Some(&r), None).await.body[0]["ver"].clone(); let mut w = write("Two."); w["v"]["base"] = ver; assert_eq!(change(&a, &r, json!([w])).await.status, 200); let c = content(&a).await; assert_eq!((&c["text"]["talus"]["is"], &c["checked"]), (&json!("Two."), &json!({})));
    // and it goes with the mark, with a new role, and with the account
    let again = || async { change(&a, &d, json!([decide(id, talus(), "published", "waiting")])).await; let [x, y] = out(); assert_eq!(change(&a, &d, json!([x, y])).await.status, 200) };
    again().await; assert!(content(&a).await["checked"][id].is_object()); change(&a, &m, mark(&did, false)).await; assert_eq!(content(&a).await["checked"], json!({}));
    change(&a, &m, mark(&did, true)).await; again().await; change(&a, &m, json!([{ "t": "user", "id": did, "v": { "role": "learner" } }])).await; assert_eq!(content(&a).await["checked"], json!({})); change(&a, &m, json!([{ "t": "user", "id": did, "v": { "role": "reviewer" } }])).await; assert_eq!(content(&a).await["checked"], json!({}), "the mark does not come back by itself");
    change(&a, &m, mark(&did, true)).await; again().await; assert_eq!(change(&a, &d, json!([{ "t": "me", "id": "", "v": { "name": "Sara Berg" } }])).await.status, 200); assert_eq!(content(&a).await["checked"][id]["name"], "Sara Berg", "a new name shows at once");
    post(&a, "/api/auth/delete", Some(&d), json!({ "confirm": "delete" })).await; assert_eq!(content(&a).await["checked"], json!({}));
}

#[sqlx::test]
async fn two_reviewers_never_write_over_each_other(db: PgPool) {
    let a = app(&db); let (x, y, s) = (as_role(&db, &a, "x@example.edu", "reviewer").await, as_role(&db, &a, "y@example.edu", "reviewer").await, join(&a, "s@example.edu").await); let id = "text-talus";
    let write = |s: &str, base: Option<i64>| { let mut v = json!({ "text": { "is": s }, "checks": { "is": true } }); if let Some(b) = base { v["base"] = json!(b) } step("draft", id, talus(), v) }; let now = || async { call(&a, "GET", "/api/reviews", Some(&x), None).await.body[0].clone() };
    let g = change(&a, &x, json!([write("From X.", Some(0))])).await; assert_eq!((g.status.as_u16(), &g.body["vers"][id], &g.body["aside"]), (200, &json!(1), &Value::Null));
    // Y opened the page before X saved
    for base in [Some(0), None] { let g = change(&a, &y, json!([write("From Y.", base)])).await; assert_eq!((g.status.as_u16(), &g.body["aside"][id]["by"], &g.body["aside"][id]["ver"]), (200, &json!("Sara Lind"), &json!(1))); assert_eq!(now().await["text"]["is"], "From X.") }
    assert_eq!(change(&a, &y, json!([write("From Y.", Some(0)), decide(id, talus(), "waiting", "approved")])).await.status, 409, "no decision on work nobody has seen"); assert_eq!(now().await["status"], "waiting");
    let l = versions(&a, &x, id).await; assert_eq!((l.as_array().unwrap().len(), &l[0]["aside"], &l[0]["work"]["text"]["is"]), (2, &json!(true), &json!("From Y.")));
    // Y looks, decides to keep theirs, and what X wrote stays within reach
    let g = change(&a, &y, json!([write("From Y.", Some(1))])).await; assert_eq!((&g.body["vers"][id], &g.body["aside"]), (&json!(2), &Value::Null)); assert_eq!(now().await["text"]["is"], "From Y."); let l = versions(&a, &x, id).await; assert_eq!((&l[0]["aside"], &l[0]["work"]["text"]["is"]), (&json!(false), &json!("From X.")));
    // one person typing does not fill the shelf, and the same words are not a new version
    let g = change(&a, &y, json!([write("From Y, longer.", Some(2))])).await; assert_eq!(g.body["vers"][id], 3); assert_eq!(change(&a, &y, json!([write("From Y, longer.", Some(3))])).await.body["vers"][id], 3); assert_eq!(versions(&a, &x, id).await.as_array().unwrap().len(), 3);
    assert_eq!(call(&a, "GET", &format!("/api/reviews/versions?id={id}"), Some(&s), None).await.status, 403); assert_eq!(call(&a, "GET", &format!("/api/reviews/versions?id={id}"), None, None).await.status, 401);
    // both at the same moment: one is saved, the other is kept beside it
    let jobs: Vec<_> = [(x.clone(), "X again."), (y.clone(), "Y again.")].into_iter().map(|(c, s)| { let (a, w) = (a.clone(), write(s, Some(3))); tokio::spawn(async move { change(&a, &c, json!([w])).await.body["aside"].is_object() }) }).collect(); let mut set = 0; for j in jobs { if j.await.unwrap() { set += 1 } } assert_eq!(set, 1);
}

#[sqlx::test]
async fn sources_and_lessons_go_through_the_same_door(db: PgPool) {
    let a = app(&db); let r = as_role(&db, &a, "r@example.edu", "reviewer").await; let id = "lesson-ecg"; let about = || json!({ "kind": "lesson", "ref": "ecg", "title": "Build an ECG", "region": "thorax" });
    let good = json!({ "text": { "step-1": "Lead II points down and to the left." }, "checks": { "step-1": true }, "cites": { "step-1": [{ "text": "Open textbook, chapter 19", "url": "https://openstax.org/details/books/anatomy-and-physiology-2e" }] } });
    assert_eq!(change(&a, &r, json!([step("draft", id, about(), good.clone()), decide(id, about(), "waiting", "approved")])).await.status, 200); assert_eq!(content(&a).await["lessons"], json!({})); assert_eq!(change(&a, &r, json!([decide(id, about(), "approved", "published")])).await.status, 200);
    let c = content(&a).await; assert_eq!((&c["lessons"]["ecg"], &c["cites"][id], &c["changed"]), (&good["text"], &good["cites"], &json!([id]))); assert_eq!(c["text"], json!({}), "a lesson is not a structure of the same name");
    for url in ["http://example.org", "javascript:alert(1)", "https://a b.org"] { assert_eq!(change(&a, &r, json!([step("draft", id, about(), json!({ "cites": { "step-1": [{ "text": "x", "url": url }] } }))])).await.status, 422, "{url}") }
    for bad in [json!({ "text": { "Step 1": "x" } }), json!({ "cites": { "step-1": [{ "text": " " }] } }), json!({ "pins": pins(5) }), json!({ "cites": { "step-1": [{ "text": "x", "by": "me" }] } })] { assert_eq!(change(&a, &r, json!([step("draft", id, about(), bad)])).await.status, 422) }
}

#[sqlx::test]
async fn a_mistake_reaches_the_reviewers_and_the_answer_comes_back(db: PgPool) {
    let a = app(&db); let (m, r, s) = (as_role(&db, &a, "m@example.edu", "admin").await, as_role(&db, &a, "r@example.edu", "reviewer").await, join(&a, "s@example.edu").await);
    let say = |about: &str, text: &str| json!({ "about": about, "title": "Talus", "href": "/library/talus", "text": text }); let list = |who: String| { let a = a.clone(); async move { call(&a, "GET", "/api/reports", Some(&who), None).await } };
    assert_eq!(post(&a, "/api/reports", Some(&s), say("text-talus", "The label points at the calcaneus.")).await.status, 201); assert_eq!(post(&a, "/api/reports", Some(&s), say("help", "How do I join a class?")).await.status, 201);
    // a visitor may write too, but for a question there must be a way to answer
    assert_eq!(post(&a, "/api/reports", None, say("case-glioma", "The text says left, the scan shows right.")).await.status, 201); assert_eq!(post(&a, "/api/reports", None, say("help", "I cannot sign in.")).await.body["field"], "mail");
    let mut h = say("help", "I cannot sign in."); h["mail"] = json!("lost@example.edu"); assert_eq!(post(&a, "/api/reports", None, h).await.status, 201);
    for bad in [say("text-talus", "no"), say("Text Talus", "Long enough to be read."), json!({ "about": "x", "title": "T", "href": "//evil.example", "text": "Long enough." }), json!({ "about": "x", "title": "T", "href": "/", "text": "Long enough.", "by": "me" })] { assert_eq!(post(&a, "/api/reports", Some(&s), bad).await.status, 422) }
    // reviewers see mistakes, administrators also see questions and addresses, learners see nothing
    assert_eq!(list(s.clone()).await.status, 403); let l = list(r.clone()).await.body; assert_eq!(l.as_array().unwrap().len(), 2); assert!(l.as_array().unwrap().iter().all(|x| x["mail"] == "" && x["about"] != "help" && x["member"] == (x["by"] != "A visitor"))); let all = list(m.clone()).await.body; assert_eq!(all.as_array().unwrap().len(), 4); assert!(all.as_array().unwrap().iter().any(|x| x["mail"] == "lost@example.edu"));
    let id = |l: &Value, about: &str| l.as_array().unwrap().iter().find(|x| x["about"] == about).unwrap()["id"].as_str().unwrap().to_owned(); let shut = |id: String, who: String, t: &'static str| { let a = a.clone(); async move { post(&a, &format!("/api/reports/{id}/close"), Some(&who), json!({ "answer": t })).await.status } };
    assert_eq!(shut(id(&all, "text-talus"), s.clone(), "x").await, 403); assert_eq!(shut(id(&all, "help"), r.clone(), "x").await, 409, "a question is not theirs"); assert_eq!(shut(id(&all, "text-talus"), r.clone(), "Thank you. The label is corrected.").await, 204); assert_eq!(shut(id(&all, "text-talus"), m.clone(), "").await, 409);
    let n = call(&a, "GET", "/api/state", Some(&s), None).await.body["notices"].clone(); assert_eq!((&n[0]["title"], &n[0]["body"], &n[0]["href"]), (&json!("Answer: Talus"), &json!("Thank you. The label is corrected."), &json!("/account/notifications")));
    // what was said stays when its writer leaves, without the name
    post(&a, "/api/auth/delete", Some(&s), json!({ "confirm": "delete" })).await; assert!(list(m).await.body.as_array().unwrap().iter().all(|x| x["by"] == "A visitor"));
}

/// Before Strata opens to all, only people with the code get an account. Those who have one sign in as before.
#[sqlx::test]
async fn while_it_is_closed_an_account_needs_the_invitation_code(db: PgPool) {
    let a = router(App { db: db.clone(), cfg: Arc::new(Config { code: Some("Pilot-27".into()), ..cfg() }) }); let up = |code: Value| { let a = a.clone(); async move { let mut b = json!({ "name": "Sara Lind", "mail": "sara@example.edu", "pass": PASS }); if !code.is_null() { b["code"] = code } post(&a, "/api/auth/sign-up", None, b).await } };
    for c in [Value::Null, json!(""), json!("pilot-2"), json!("pilot-277")] { let g = up(c).await; assert_eq!((g.status, g.body["field"].as_str()), (StatusCode::UNPROCESSABLE_ENTITY, Some("code"))); }
    // nor does anybody look around without one
    assert_eq!(call(&a, "GET", "/api/session", None, None).await.body["closed"], true); assert_eq!(post(&a, "/api/cases/glioma/start", None, json!({})).await.status, 403); assert_eq!(call(&app(&db), "GET", "/api/session", None, None).await.body["closed"], false);
    assert_eq!(sqlx::query_scalar::<_, i64>("select count(*) from users").fetch_one(&db).await.unwrap(), 0); assert_eq!(up(json!(" pilot-27 ")).await.status, 201); assert_eq!(enter(&a, "sara@example.edu", PASS).await.status, 200);
}

/// Faults are counted without names, only administrators read them, and the watchman hears of a server that keeps failing.
#[sqlx::test]
async fn faults_are_counted_and_the_watchman_hears_of_them(db: PgPool) {
    let a = app(&db); let (m, s) = (as_role(&db, &a, "m@example.edu", "admin").await, join(&a, "s@example.edu").await); let list = |who: Option<String>| { let a = a.clone(); async move { call(&a, "GET", "/api/admin/faults", who.as_deref(), None).await } };
    let crash = |place: &str, said: &str| json!({ "place": place, "said": said }); for _ in 0..2 { assert_eq!(post(&a, "/api/faults", None, crash("/exams/01a2bfd2-de91-73fc-ae20-68a042ff2977?mail=x@example.edu", "x is undefined")).await.status, 204) }
    for bad in [crash("https://evil.example", "x"), crash("/", " "), json!({ "place": "/", "said": "x", "who": "me" })] { assert_eq!(post(&a, "/api/faults", Some(&s), bad).await.status, 422) }
    assert_eq!((list(None).await.status.as_u16(), list(Some(s.clone())).await.status.as_u16()), (401, 403)); let l = list(Some(m.clone())).await.body; assert_eq!((l.as_array().unwrap().len(), &l[0]["place"], &l[0]["kind"]), (1, &json!("/exams/:id"), &json!("page"))); assert_eq!(call(&a, "GET", "/api/health/calm", None, None).await.status, 200, "a page that fails is not a server that fails");
    // a table that is gone makes the server fail; one time is noted, five times are an alarm
    sqlx::query("alter table reports rename to reports_away").execute(&db).await.unwrap(); let fall = || { let (a, m) = (a.clone(), m.clone()); async move { call(&a, "GET", "/api/reports", Some(&m), None).await.status } };
    assert_eq!(fall().await, 500); assert_eq!(call(&a, "GET", "/api/health/calm", None, None).await.status, 200); let l = list(Some(m.clone())).await.body; assert!(l.as_array().unwrap().iter().any(|x| x["kind"] == "server" && x["place"] == "GET /reports" && x["said"] == "500"), "{l}");
    for _ in 0..4 { fall().await; } assert_eq!(call(&a, "GET", "/api/health/calm", None, None).await.status, 500); sqlx::query("update faults set at = at - interval '11 minutes'").execute(&db).await.unwrap(); assert_eq!(call(&a, "GET", "/api/health/calm", None, None).await.status, 200);
    for _ in 0..20 { post(&a, "/api/faults", None, crash("/", "again")).await; } assert_eq!(post(&a, "/api/faults", None, crash("/", "again")).await.status, 429);
}

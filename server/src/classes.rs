//! Classes: a teacher's own, and the ones a learner has joined. A learner never receives anything about the others in the class.
use crate::{App, auth::{self, Me}, fail::{Fail, Res}, shape::{self, Region}};
use axum::{Json, extract::State, http::StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sqlx::PgConnection;
use std::collections::{BTreeMap, HashSet};
use uuid::Uuid;

const CLASSES: i64 = 100;
const STUDENTS: i64 = 500;
const TASKS: i64 = 300;
pub fn teaches(role: &str) -> bool { matches!(role, "educator" | "admin") }

#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Group { name: String, term: String, code: String }
#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Pupil { name: String, email: String }
#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Task { title: String, mode: String, regions: Vec<Region>, count: i32, due: String, status: String, #[serde(default, rename = "ref")] to: Option<String> }
#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Handed { session: String, score: i32 }

fn bad() -> Fail { Fail::invalid("That could not be saved. Refresh the page and try again.") }
fn nowhere() -> Fail { Fail::denied("This class is not yours or was removed.") }
/// Ids are made by the app, so they are checked like any other input.
fn key(s: &str) -> bool { (2..=40).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') }
fn words(s: &str, min: usize, max: usize) -> bool { (min..=max).contains(&s.trim().chars().count()) && !s.chars().any(char::is_control) }
fn code(s: &str) -> bool { let b = s.as_bytes(); b.len() == 7 && b[..3].iter().all(u8::is_ascii_uppercase) && b[3] == b'-' && b[4..].iter().all(u8::is_ascii_digit) }
fn read<T: serde::de::DeserializeOwned>(v: &Value) -> Res<T> { serde_json::from_value(v.clone()).map_err(|_| bad()) }
fn clash(e: sqlx::Error, say: &str) -> Fail { if e.as_database_error().is_some_and(|d| d.is_unique_violation()) { Fail::conflict(say) } else { e.into() } }

/// Where a piece of set work opens. The same address the app builds for itself.
fn href(class: &str, id: &str, mode: &str, regions: &Value, count: i32, to: Option<&str>) -> String {
    let r = regions.as_array().map(|l| l.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(",")).unwrap_or_default();
    match mode { "exam" => return format!("/practice/exams?task={class}.{id}"), "case" => return format!("/cases/{}", to.unwrap_or_default()), _ => {} }
    let q = match mode { "scan" => format!("mode=scan&scan={}&n={count}", to.unwrap_or("thorax")), "plate" => format!("mode=plate&plate={}", to.unwrap_or("119-1")), "mixed" => format!("mode=mixed&region={r}&n={count}"), _ => format!("region={r}&n={count}") };
    format!("/practice/run?{q}&task={class}.{id}")
}
pub async fn tell(db: &mut PgConnection, user: Uuid, title: &str, body: &str, href: &str) -> Res<()> {
    sqlx::query("insert into notices (id, user_id, title, body, href) values ($1, $2, $3, $4, $5)").bind(Uuid::now_v7()).bind(user).bind(title).bind(body).bind(href).execute(db).await?; Ok(())
}
/// Learners in these classes, or invited to them, have something new to fetch.
/// Locks are taken in one order everywhere, class before people and people by id, so nobody can block each other for good.
pub async fn stir(db: &mut PgConnection, classes: &[String]) -> Res<()> {
    sqlx::query("with m as (select id from users where id in (select user_id from members where class_id = any($1)) or lower(email) in (select lower(email) from members where class_id = any($1) and user_id is null) order by id for no key update) update users u set rev = u.rev + 1 from m where u.id = m.id").bind(classes).execute(db).await?; Ok(())
}

/// One change a teacher made: `class` by its id, `student` and `task` by `class/id`. Returns the class it touched.
pub async fn teach(db: &mut PgConnection, me: Uuid, t: &str, id: &str, v: Option<&Value>) -> Res<String> {
    let (class, item) = id.split_once('/').unwrap_or((id, ""));
    if !key(class) || (t == "class") != item.is_empty() || (t != "class" && !key(item)) { return Err(bad()) }
    let found: Option<(Uuid, bool, String)> = sqlx::query_as("select owner, gone_at is not null, name from classes where id = $1 for no key update").bind(class).fetch_optional(&mut *db).await?;
    if found.as_ref().is_some_and(|f| f.0 != me) || (t != "class" && found.as_ref().is_none_or(|f| f.1)) { return Err(nowhere()) }
    match (t, v) {
        ("class", None) => { sqlx::query("update classes set gone_at = now() where id = $1 and gone_at is null").bind(class).execute(&mut *db).await?; }
        ("class", Some(v)) => {
            let g: Group = read(v)?;
            if !words(&g.name, 3, 90) || !words(&g.term, 1, 40) || !code(&g.code) { return Err(bad()) }
            if found.is_some() { sqlx::query("update classes set name = $2, term = $3, gone_at = null where id = $1").bind(class).bind(g.name.trim()).bind(g.term).execute(&mut *db).await?; }
            else {
                let n: i64 = sqlx::query_scalar("select count(*) from classes where owner = $1 and gone_at is null").bind(me).fetch_one(&mut *db).await?;
                if n >= CLASSES { return Err(Fail::invalid(format!("You can have up to {CLASSES} classes."))) }
                sqlx::query("insert into classes (id, owner, name, term, code) values ($1, $2, $3, $4, $5)").bind(class).bind(me).bind(g.name.trim()).bind(g.term).bind(g.code).execute(&mut *db).await.map_err(|e| clash(e, "That code is in use. Press the button once more for another."))?;
            }
        }
        ("student", None) => { sqlx::query("update members set gone_at = now() where class_id = $1 and id = $2 and gone_at is null").bind(class).bind(item).execute(&mut *db).await?; }
        ("student", Some(v)) => {
            let p: Pupil = read(v)?; let say = "This person is already in the class.";
            if !words(&p.name, 1, 80) || !shape::email(&p.email) { return Err(bad()) }
            // somebody coming back through undo keeps their place and their results
            let was: Option<bool> = sqlx::query_scalar("select quit from members where class_id = $1 and id = $2").bind(class).bind(item).fetch_optional(&mut *db).await?;
            if was == Some(true) { return Err(Fail::denied("This student left the class. They can come back with the code.")) }
            if was.is_some() { sqlx::query("update members set gone_at = null where class_id = $1 and id = $2").bind(class).bind(item).execute(&mut *db).await.map_err(|e| clash(e, say))?; }
            else {
                let (n, twice): (i64, bool) = sqlx::query_as("select count(*), coalesce(bool_or(lower(u.email) = lower($2)), false) from members m left join users u on u.id = m.user_id where m.class_id = $1 and m.gone_at is null").bind(class).bind(&p.email).fetch_one(&mut *db).await?;
                if twice { return Err(Fail::conflict(say)) }
                if n >= STUDENTS { return Err(Fail::invalid(format!("A class can hold up to {STUDENTS} students."))) }
                sqlx::query("insert into members (class_id, id, name, email) values ($1, $2, $3, $4)").bind(class).bind(item).bind(p.name.trim()).bind(&p.email).execute(&mut *db).await.map_err(|e| clash(e, say))?;
                // the teacher is not told whether this address has an account
                if let Some(u) = sqlx::query_scalar::<_, Uuid>("select id from users where lower(email) = lower($1) and role = 'learner' and status = 'active'").bind(&p.email).fetch_optional(&mut *db).await? {
                    tell(&mut *db, u, "You are invited to a class", &format!("{}. Join it from your profile.", found.map(|f| f.2).unwrap_or_default()), "/account/profile").await?;
                }
            }
        }
        ("task", None) => { sqlx::query("update tasks set gone_at = now() where class_id = $1 and id = $2 and gone_at is null").bind(class).bind(item).execute(&mut *db).await?; }
        ("task", Some(v)) => {
            let a: Task = read(v)?;
            let to = match (a.mode.as_str(), a.to.as_deref()) { ("scan" | "plate" | "case", Some(r)) => key(r), ("exam", Some(r)) => r != "daily" && crate::exams::MODES.iter().any(|m| m.id == r), ("3d" | "mixed", None) => true, _ => false };
            if !words(&a.title, 3, 90) || !to || !matches!(a.status.as_str(), "draft" | "open" | "closed") || !(1..=8).contains(&a.regions.len()) || !(1..=100).contains(&a.count) || shape::day(&a.due).is_none() { return Err(bad()) }
            let was: Option<String> = sqlx::query_scalar("select status from tasks where class_id = $1 and id = $2").bind(class).bind(item).fetch_optional(&mut *db).await?;
            if was.is_none() && sqlx::query_scalar::<_, i64>("select count(*) from tasks where class_id = $1 and gone_at is null").bind(class).fetch_one(&mut *db).await? >= TASKS { return Err(Fail::invalid(format!("A class can hold up to {TASKS} assignments."))) }
            let regions = json!(a.regions);
            sqlx::query("insert into tasks (class_id, id, title, mode, regions, count, due, status, ref) values ($1, $2, $3, $4, $5, $6, $7::date, $8, $9) on conflict (class_id, id) do update set title = excluded.title, mode = excluded.mode, regions = excluded.regions, count = excluded.count, due = excluded.due, status = excluded.status, ref = excluded.ref, gone_at = null")
                .bind(class).bind(item).bind(a.title.trim()).bind(&a.mode).bind(&regions).bind(a.count).bind(&a.due).bind(&a.status).bind(&a.to).execute(&mut *db).await?;
            if a.status == "open" && was.is_none_or(|w| w == "draft") {
                let day: String = sqlx::query_scalar("select to_char($1::date, 'FMDay FMDD FMMonth')").bind(&a.due).fetch_one(&mut *db).await?;
                let (body, link) = (format!("New assignment from {}, due {day}.", found.map(|f| f.2).unwrap_or_default()), href(class, item, &a.mode, &regions, a.count, a.to.as_deref()));
                for u in sqlx::query_scalar::<_, Uuid>("select user_id from members where class_id = $1 and gone_at is null and user_id is not null").bind(class).fetch_all(&mut *db).await? { tell(&mut *db, u, a.title.trim(), &body, &link).await?; }
            }
        }
        _ => return Err(bad()),
    }
    Ok(class.to_owned())
}

/// A finished session handed in for a class. The score can be lower than the session's own (unanswered questions count), never higher.
/// Says false when the work is no longer open; the session itself is kept either way.
pub async fn hand_in(db: &mut PgConnection, me: Uuid, id: &str, v: &Value) -> Res<bool> {
    let h: Handed = read(v)?; let (class, task) = id.split_once('/').ok_or_else(bad)?;
    let s: Value = sqlx::query_scalar("select body from records where user_id = $1 and kind = 'sessions' and id = $2").bind(me).bind(&h.session).fetch_optional(&mut *db).await?.ok_or_else(bad)?;
    let (ok, all) = (s["correct"].as_f64().unwrap_or(0.0), s["total"].as_f64().unwrap_or(0.0)); let items = s["items"].as_array().cloned().unwrap_or_default();
    if items.is_empty() || all < 1.0 || h.score < 0 || f64::from(h.score) > (100.0 * ok / all).round() { return Err(bad()) }
    if class.is_empty() || task.is_empty() { return Err(bad()) }
    keep(db, me, id, h.score, items.iter().map(|i| json!({ "n": i["answer"], "ok": i["ok"] })).collect(), &format!("/practice/results/{}", h.session)).await
}
/// Files a result under set work, `class/id`, when it is still open. `items` are the questions with their names. Otherwise the learner is told, with the way to their own result.
pub async fn keep(db: &mut PgConnection, me: Uuid, id: &str, score: i32, kept: Vec<Value>, back: &str) -> Res<bool> {
    let (class, task) = id.split_once('/').ok_or_else(bad)?;
    let m: Option<String> = sqlx::query_scalar("select m.id from members m join classes c on c.id = m.class_id join tasks t on t.class_id = c.id where c.id = $1 and t.id = $2 and m.user_id = $3 and t.status = 'open' and m.gone_at is null and c.gone_at is null and t.gone_at is null").bind(class).bind(task).bind(me).fetch_optional(&mut *db).await?;
    let Some(m) = m else { tell(db, me, "Not handed in", "This work was closed before you finished. The result is kept in your own practice.", back).await?; return Ok(false) };
    sqlx::query("insert into results (class_id, task_id, member_id, score, items) values ($1, $2, $3, $4, $5) on conflict (class_id, task_id, member_id) do update set score = excluded.score, items = excluded.items, at = now()").bind(class).bind(task).bind(m).bind(score).bind(Value::Array(kept)).execute(db).await?;
    Ok(true)
}
/// The kind and length of an exam a teacher set, for a learner of that class.
pub async fn exam(db: &mut PgConnection, me: Uuid, id: &str) -> Res<(String, usize)> {
    let (class, task) = id.split_once('/').ok_or_else(bad)?;
    let (mode, n): (String, i32) = sqlx::query_as("select t.ref, t.count from members m join classes c on c.id = m.class_id join tasks t on t.class_id = c.id where c.id = $1 and t.id = $2 and m.user_id = $3 and t.mode = 'exam' and t.status = 'open' and m.gone_at is null and c.gone_at is null and t.gone_at is null").bind(class).bind(task).bind(me).fetch_optional(db).await?.ok_or_else(|| Fail::invalid("This work is closed, or it was not set for you."))?;
    Ok((mode, n.max(1) as usize))
}
/// A case somebody finished counts for every class that set it.
pub async fn case_read(db: &mut PgConnection, me: Uuid, case: &str, score: i32, steps: Vec<Value>) -> Res<()> {
    let l: Vec<(String, String)> = sqlx::query_as("select t.class_id, t.id from members m join classes c on c.id = m.class_id join tasks t on t.class_id = c.id where m.user_id = $1 and t.mode = 'case' and t.ref = $2 and t.status = 'open' and m.gone_at is null and c.gone_at is null and t.gone_at is null").bind(me).bind(case).fetch_all(&mut *db).await?;
    for (class, task) in l { keep(&mut *db, me, &format!("{class}/{task}"), score, steps.clone(), "/cases").await?; } Ok(())
}

#[derive(Serialize)] struct Student { id: String, name: String, email: String, mastery: Value, last: i64, streak: u32 }
/// Study days in a row up to today. Today may still be ahead, and a planned day off does not break the run.
fn streak(study: &Value, today: i64) -> u32 {
    let on: HashSet<i64> = study["active"].as_array().into_iter().flatten().filter_map(|d| shape::day(d.as_str()?)).collect();
    let rest: HashSet<i64> = study["rest"].as_array().into_iter().flatten().filter_map(Value::as_i64).collect(); let mut n = 0;
    // 1 January 1970 was a Thursday, day 4
    for k in 0..4000 { let d = today - k; if on.contains(&d) { n += 1 } else if k > 0 && !rest.contains(&(d + 4).rem_euclid(7)) { break } }
    n
}
type Row = (String, String, String, String, Value, i32, String, String, Option<String>);
fn task(r: &Row, results: Map<String, Value>) -> Value { let (_, id, title, mode, regions, count, due, status, to) = r; let mut v = json!({ "id": id, "title": title, "mode": mode, "regions": regions, "count": count, "due": due, "status": status, "results": results }); if let Some(t) = to { v["ref"] = json!(t) } v }

/// Everything about the classes this teacher owns.
pub async fn taught(db: &mut PgConnection, me: Uuid) -> Res<Value> {
    let l: Vec<(String, String, String, String)> = sqlx::query_as("select id, name, term, code from classes where owner = $1 and gone_at is null order by created_at, id").bind(me).fetch_all(&mut *db).await?;
    let ids: Vec<String> = l.iter().map(|k| k.0.clone()).collect(); let today: i32 = sqlx::query_scalar("select current_date - date '1970-01-01'").fetch_one(&mut *db).await?;
    let people: Vec<(String, String, String, String, Option<Value>, i64)> = sqlx::query_as("select m.class_id, m.id, coalesce(u.name, m.name), coalesce(u.email, m.email), u.study, coalesce((extract(epoch from u.seen_at) * 1000)::bigint, 0) from members m left join users u on u.id = m.user_id where m.class_id = any($1) and m.gone_at is null order by m.n").bind(&ids).fetch_all(&mut *db).await?;
    let tasks: Vec<Row> = sqlx::query_as("select class_id, id, title, mode, regions, count, due::text, status, ref from tasks where class_id = any($1) and gone_at is null order by n").bind(&ids).fetch_all(&mut *db).await?;
    let done: Vec<(String, String, String, i32, i64)> = sqlx::query_as("select r.class_id, r.task_id, r.member_id, r.score, (extract(epoch from r.at) * 1000)::bigint from results r join members m on m.class_id = r.class_id and m.id = r.member_id where r.class_id = any($1) and m.gone_at is null").bind(&ids).fetch_all(&mut *db).await?;
    let missed: Vec<(String, String, String, i32)> = sqlx::query_as("select class_id, task_id, n, v from (select r.class_id, r.task_id, i->>'n' as n, round(100.0 * count(*) filter (where not (i->>'ok')::boolean) / count(*))::int as v, row_number() over (partition by r.class_id, r.task_id order by count(*) filter (where not (i->>'ok')::boolean) desc, count(*), i->>'n') as k from results r join members m on m.class_id = r.class_id and m.id = r.member_id and m.gone_at is null cross join jsonb_array_elements(r.items) i where r.class_id = any($1) group by 1, 2, 3) x where k <= 6 and v > 0 order by v desc, n").bind(&ids).fetch_all(&mut *db).await?;
    let mut students: BTreeMap<String, Vec<Student>> = BTreeMap::new();
    for (class, id, name, email, study, last) in people { students.entry(class).or_default().push(Student { id, name, email, last, streak: study.as_ref().map_or(0, |s| streak(s, today.into())), mastery: study.map_or_else(|| crate::state::new_study()["mastery"].clone(), |mut s| s["mastery"].take()) }) }
    Ok(l.into_iter().map(|(id, name, term, code)| {
        let work: Vec<Value> = tasks.iter().filter(|t| t.0 == id).map(|t| {
            let r = done.iter().filter(|d| d.0 == id && d.1 == t.1).map(|d| (d.2.clone(), json!({ "score": d.3, "at": d.4 }))).collect();
            let mut v = task(t, r); v["hard"] = missed.iter().filter(|m| m.0 == id && m.1 == t.1).map(|m| json!({ "n": m.2, "v": m.3 })).collect(); v
        }).collect();
        json!({ "id": id, "name": name, "term": term, "code": code, "students": students.remove(&id).unwrap_or_default(), "assignments": work })
    }).collect())
}
/// The classes a learner is in, with their own results only, and the ones they are invited to.
pub async fn joined(db: &mut PgConnection, me: Uuid, name: &str, email: &str) -> Res<(Value, Value)> {
    let l: Vec<(String, String, String, String)> = sqlx::query_as("select c.id, c.name, c.term, m.id from members m join classes c on c.id = m.class_id where m.user_id = $1 and m.gone_at is null and c.gone_at is null order by c.created_at, c.id").bind(me).fetch_all(&mut *db).await?;
    let ids: Vec<String> = l.iter().map(|k| k.0.clone()).collect();
    let tasks: Vec<Row> = sqlx::query_as("select class_id, id, title, mode, regions, count, due::text, status, ref from tasks where class_id = any($1) and gone_at is null and status <> 'draft' order by n").bind(&ids).fetch_all(&mut *db).await?;
    let done: Vec<(String, String, i32, i64)> = sqlx::query_as("select r.class_id, r.task_id, r.score, (extract(epoch from r.at) * 1000)::bigint from results r join members m on m.class_id = r.class_id and m.id = r.member_id where m.user_id = $1 and m.gone_at is null").bind(me).fetch_all(&mut *db).await?;
    let classes = l.into_iter().map(|(id, title, term, _)| {
        let work: Vec<Value> = tasks.iter().filter(|t| t.0 == id).map(|t| task(t, done.iter().filter(|d| d.0 == id && d.1 == t.1).map(|d| ("me".to_owned(), json!({ "score": d.2, "at": d.3 }))).collect())).collect();
        json!({ "id": id, "name": title, "term": term, "code": "", "students": [{ "id": "me", "name": name, "email": email, "mastery": {}, "last": 1, "streak": 0 }], "assignments": work })
    }).collect();
    let asked: Vec<(String, String, String)> = sqlx::query_as("select c.id, c.name, u.name from members m join classes c on c.id = m.class_id join users u on u.id = c.owner where m.user_id is null and lower(m.email) = lower($1) and m.gone_at is null and c.gone_at is null order by m.n limit 20").bind(email).fetch_all(db).await?;
    Ok((classes, asked.into_iter().map(|(id, name, by)| json!({ "id": id, "name": name, "by": by })).collect()))
}

#[derive(Deserialize)] pub struct Code { code: String }
/// Joining is always the learner's own step, because the teacher then sees their progress.
pub async fn join(State(app): State<App>, me: Me, Json(b): Json<Code>) -> Res<StatusCode> {
    auth::limit(&app.db, format!("join:{}", me.id), 10, 15).await?;
    let c: String = b.code.chars().filter(char::is_ascii_alphanumeric).map(|c| c.to_ascii_uppercase()).take(7).collect();
    let id: Option<String> = if c.len() == 6 { sqlx::query_scalar("select id from classes where code = $1 and gone_at is null").bind(format!("{}-{}", &c[..3], &c[3..])).fetch_optional(&app.db).await? } else { None };
    enter(&app, me.id, &id.ok_or_else(|| Fail::invalid("No class has this code. Check it with your teacher.").on("code"))?, true).await
}
#[derive(Deserialize)] pub struct Which { id: String }
pub async fn accept(State(app): State<App>, me: Me, Json(b): Json<Which>) -> Res<StatusCode> { enter(&app, me.id, &b.id, false).await }

async fn enter(app: &App, me: Uuid, class: &str, by_code: bool) -> Res<StatusCode> {
    let mut tx = app.db.begin().await?;
    if sqlx::query("select 1 from classes where id = $1 and gone_at is null for no key update").bind(class).fetch_optional(&mut *tx).await?.is_none() { return Err(nowhere()) }
    let (role, name, email): (String, String, String) = sqlx::query_as("select role, name, email from users where id = $1 for no key update").bind(me).fetch_one(&mut *tx).await?;
    if role != "learner" { return Err(Fail::denied("Only learners can join a class.")) }
    if sqlx::query("select 1 from members where class_id = $1 and user_id = $2 and gone_at is null").bind(class).bind(me).fetch_optional(&mut *tx).await?.is_some() { return Ok(StatusCode::NO_CONTENT) }
    let invited = sqlx::query("delete from members where class_id = $1 and user_id is null and gone_at is null and lower(email) = lower($2)").bind(class).bind(&email).execute(&mut *tx).await?.rows_affected() > 0;
    if !invited && !by_code { return Err(nowhere()) }
    // somebody who left and returns finds their results again
    let back = sqlx::query("update members set gone_at = null, quit = false where class_id = $1 and id = (select id from members where class_id = $1 and user_id = $2 order by n desc limit 1)").bind(class).bind(me).execute(&mut *tx).await?.rows_affected() > 0;
    if !back {
        let n: i64 = sqlx::query_scalar("select count(*) from members where class_id = $1 and gone_at is null").bind(class).fetch_one(&mut *tx).await?;
        if n >= STUDENTS { return Err(Fail::invalid("This class is full. Tell your teacher.").on("code")) }
        sqlx::query("insert into members (class_id, id, user_id, name, email) values ($1, $2, $3, $4, $5)").bind(class).bind(format!("m{}", Uuid::now_v7().simple())).bind(me).bind(name).bind(email).execute(&mut *tx).await?;
    }
    sqlx::query("update users set rev = rev + 1 where id = $1").bind(me).execute(&mut *tx).await?;
    tx.commit().await?; Ok(StatusCode::NO_CONTENT)
}
/// Leaves a class, or turns an invitation down.
pub async fn leave(State(app): State<App>, me: Me, Json(b): Json<Which>) -> Res<StatusCode> {
    let mut tx = app.db.begin().await?;
    sqlx::query("select 1 from classes where id = $1 for no key update").bind(&b.id).execute(&mut *tx).await?;
    sqlx::query("update members m set gone_at = now(), quit = true from users u where u.id = $2 and m.class_id = $1 and m.gone_at is null and (m.user_id = u.id or (m.user_id is null and lower(m.email) = lower(u.email)))").bind(&b.id).bind(me.id).execute(&mut *tx).await?;
    sqlx::query("update users set rev = rev + 1 where id = $1").bind(me.id).execute(&mut *tx).await?;
    tx.commit().await?; Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)] pub struct Nudge { class: String, students: Vec<String>, #[serde(default)] task: Option<String> }
/// A reminder inside Strata, at most one an hour to each student about the same thing. Answers how many were reached.
pub async fn nudge(State(app): State<App>, me: Me, Json(b): Json<Nudge>) -> Res<Json<Value>> {
    if b.students.len() > STUDENTS as usize { return Err(bad()) }
    auth::limit(&app.db, format!("nudge:{}", me.id), 60, 60).await?;
    let mut tx = app.db.begin().await?;
    let name: String = sqlx::query_scalar("select c.name from classes c join users u on u.id = c.owner where c.id = $1 and c.owner = $2 and c.gone_at is null and u.role in ('educator', 'admin')").bind(&b.class).bind(me.id).fetch_optional(&mut *tx).await?.ok_or_else(nowhere)?;
    let (title, body, link) = if let Some(t) = &b.task {
        let (title, mode, regions, count, to, due): (String, String, Value, i32, Option<String>, String) = sqlx::query_as("select title, mode, regions, count, ref, to_char(due, 'FMDay FMDD FMMonth') from tasks where class_id = $1 and id = $2 and status = 'open' and gone_at is null").bind(&b.class).bind(t).fetch_optional(&mut *tx).await?.ok_or_else(|| Fail::invalid("This assignment is not open."))?;
        (format!("Reminder: {title}"), format!("{name}, due {due}."), href(&b.class, t, &mode, &regions, count, to.as_deref()))
    } else { ("Your teacher sent a reminder".to_owned(), format!("{name}. A short session today keeps you with the class."), "/practice".to_owned()) };
    let to: Vec<Uuid> = sqlx::query_scalar("select m.user_id from members m where m.class_id = $1 and m.id = any($2) and m.gone_at is null and m.user_id is not null and not exists (select 1 from notices n where n.user_id = m.user_id and n.title = $3 and n.href = $4 and n.at > now() - interval '1 hour')").bind(&b.class).bind(&b.students).bind(&title).bind(&link).fetch_all(&mut *tx).await?;
    for u in &to { tell(&mut tx, *u, &title, &body, &link).await?; }
    stir(&mut tx, &[b.class]).await?; tx.commit().await?;
    Ok(Json(json!({ "sent": to.len() })))
}

pub async fn notices(db: &mut PgConnection, me: Uuid, role: &str) -> Res<Value> {
    let l: Vec<(Uuid, i64, String, String, String, bool)> = sqlx::query_as("select id, (extract(epoch from at) * 1000)::bigint, title, body, href, read from notices where user_id = $1 order by at desc, id desc limit 50").bind(me).fetch_all(db).await?;
    Ok(l.into_iter().map(|(id, at, title, body, href, read)| json!({ "id": id, "at": at, "title": title, "body": body, "href": href, "read": read, "to": role })).collect())
}

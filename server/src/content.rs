//! Review and publishing. Reviewers work on a copy; learners get only what was published, and never the comments.
use crate::{App, admin::{self, note}, auth::Me, fail::{Fail, Res}, shape::Region};
use axum::{Json, extract::State};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sqlx::PgConnection;
use std::collections::{BTreeMap, HashSet};
use uuid::Uuid;

pub fn reviews(role: &str) -> bool { matches!(role, "reviewer" | "admin") }
const PLANES: [&str; 3] = ["axial", "coronal", "sagittal"];
const FIELDS: [&str; 10] = ["is", "about", "from", "to", "nerve", "root", "does", "joins", "clinic", "scan"];

#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct About { kind: String, #[serde(rename = "ref")] to: String, title: String, region: Region, #[serde(default)] label: Option<i32> }
#[derive(Deserialize, Serialize)] #[serde(deny_unknown_fields)] struct Pin { n: String, x: f64, y: f64 }
#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Draft { about: About, #[serde(default)] pins: Option<Vec<Pin>>, #[serde(default)] text: Option<BTreeMap<String, String>>, #[serde(default)] checks: Option<BTreeMap<String, bool>> }
#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Said { about: About, text: String, #[serde(default)] vox: Option<[f64; 3]>, #[serde(default, rename = "where")] place: Option<String> }
#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Decision { about: About, from: String, to: String, #[serde(default)] undo: bool }
#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Hide { off: bool, title: String }

fn bad() -> Fail { Fail::invalid("That could not be saved. Refresh the page and try again.") }
fn read<T: serde::de::DeserializeOwned>(v: &Value) -> Res<T> { serde_json::from_value(v.clone()).map_err(|_| bad()) }
fn key(s: &str) -> bool { (1..=120).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') }
fn words(s: &str, max: usize) -> bool { !s.trim().is_empty() && s.chars().count() <= max && !s.chars().any(|c| c.is_control() && c != '\n') }
async fn bump(db: &mut PgConnection) -> Res<()> { sqlx::query("update site set content = content + 1").execute(db).await?; Ok(()) }

struct Item { kind: String, title: String, status: String, prev: String, work: Value }
/// The item, locked. It gets its row the first time somebody works on it. The address says what it is, so there is one of each.
async fn open(db: &mut PgConnection, id: &str, a: &About) -> Res<Item> {
    let want = match (a.kind.as_str(), a.label) { ("plate" | "text", None) => format!("{}-{}", a.kind, a.to), ("labels", Some(l)) if (1..=65_535).contains(&l) => format!("labels-{}-{l}", a.to), _ => return Err(bad()) };
    if want != id || !key(&a.to) || !words(&a.title, 200) { return Err(bad()) }
    let region = serde_json::to_value(a.region).ok().and_then(|v| v.as_str().map(str::to_owned)).ok_or_else(bad)?;
    sqlx::query("insert into reviews (id, kind, ref, label, title, region) values ($1, $2, $3, $4, $5, $6) on conflict do nothing").bind(id).bind(&a.kind).bind(&a.to).bind(a.label).bind(a.title.trim()).bind(region).execute(&mut *db).await?;
    let (kind, title, status, prev, work) = sqlx::query_as("select kind, title, status, prev, work from reviews where id = $1 for update").bind(id).fetch_one(db).await?;
    Ok(Item { kind, title, status, prev, work })
}
/// What still stands in the way of approval. The review page says the same, but the server decides.
fn ready(i: &Item) -> Res<()> {
    let no = |m: &str| Err(Fail::invalid(m)); let on = |k: &str| i.work["checks"][k].as_bool();
    match i.kind.as_str() {
        "plate" => if let Some(p) = i.work["pins"].as_array() {
            let names: Vec<String> = p.iter().filter_map(|x| x["n"].as_str()).map(|n| n.trim().to_lowercase()).collect();
            if p.len() < 5 { return no("Place at least 5 landmarks first.") }
            if names.iter().any(String::is_empty) { return no("One landmark has no name.") }
            if names.iter().collect::<HashSet<_>>().len() < names.len() { return no("One name is on the plate twice.") }
        },
        "labels" => if PLANES.iter().any(|k| on(k) != Some(true)) { return no("Check all three planes first.") },
        _ => if i.work["text"].as_object().is_some_and(|t| t.keys().any(|k| on(k).is_none())) { return no("One change still needs a yes or a no.") },
    }
    Ok(())
}
/// What learners get from an item: its landmarks, or the wording that was taken.
fn public(i: &Item) -> Value {
    match i.kind.as_str() {
        "plate" => json!({ "pins": i.work["pins"] }),
        "text" => json!({ "text": i.work["text"].as_object().map(|t| t.iter().filter(|(k, _)| i.work["checks"][k.as_str()] == true).map(|(k, v)| (k.clone(), v.clone())).collect::<Map<_, _>>()).unwrap_or_default() }),
        _ => json!({}),
    }
}

/// A reviewer's landmarks, wording or ticks, kept while they work.
pub async fn draft(db: &mut PgConnection, id: &str, v: &Value) -> Res<()> {
    let d: Draft = read(v)?; let mut i = open(&mut *db, id, &d.about).await?;
    if d.pins.as_ref().is_some_and(|p| i.kind != "plate" || p.len() > 200 || p.iter().any(|p| p.n.chars().count() > 120 || p.n.chars().any(char::is_control) || !(0.0..=100.0).contains(&p.x) || !(0.0..=100.0).contains(&p.y))) { return Err(bad()) }
    if d.text.as_ref().is_some_and(|t| i.kind != "text" || t.iter().any(|(k, s)| !FIELDS.contains(&k.as_str()) || !words(s, 3000))) { return Err(Fail::invalid("A text cannot be empty or longer than 3,000 characters.")) }
    if d.checks.as_ref().is_some_and(|c| c.keys().any(|k| match i.kind.as_str() { "labels" => !PLANES.contains(&k.as_str()), "text" => !FIELDS.contains(&k.as_str()), _ => true })) { return Err(bad()) }
    if !i.work.is_object() { i.work = json!({}) }
    if let Some(p) = d.pins { i.work["pins"] = json!(p) }
    if let Some(t) = d.text { i.work["text"] = json!(t) }
    if let Some(c) = d.checks { i.work["checks"] = json!(c) }
    sqlx::query("update reviews set work = $2 where id = $1").bind(id).bind(&i.work).execute(&mut *db).await?;
    // a correction to something published reaches learners as soon as it is complete
    if i.status == "published" && ready(&i).is_ok() { sqlx::query("update reviews set live = $2 where id = $1").bind(id).bind(public(&i)).execute(&mut *db).await?; bump(db).await?; }
    Ok(())
}
pub async fn say(db: &mut PgConnection, me: Uuid, id: &str, v: &Value) -> Res<()> {
    let s: Said = read(v)?; open(&mut *db, id, &s.about).await?;
    if !words(&s.text, 4000) { return Err(Fail::invalid("A comment can have up to 4,000 characters.")) }
    if s.place.as_ref().is_some_and(|p| !words(p, 60)) || s.vox.is_some_and(|v| v.iter().any(|x| !(0.0..=4096.0).contains(x))) { return Err(bad()) }
    if sqlx::query_scalar::<_, i64>("select count(*) from review_notes where review_id = $1").bind(id).fetch_one(&mut *db).await? >= 1000 { return Err(Fail::invalid("This item has reached its limit of comments.")) }
    sqlx::query("insert into review_notes (review_id, user_id, said, text, vox, place) values ($1, $2, true, $3, $4, $5)").bind(id).bind(me).bind(s.text.trim()).bind(s.vox.map(|v| json!(v))).bind(s.place).execute(db).await?; Ok(())
}
/// Every decision is one step: the state, the history line and the log entry, or none of them.
pub async fn decide(db: &mut PgConnection, me: Uuid, id: &str, v: &Value) -> Res<()> {
    let d: Decision = read(v)?; let mut i = open(&mut *db, id, &d.about).await?;
    if i.status != d.from { return Err(Fail::conflict("Somebody else decided on this in the meantime. Refresh the page to see it.")) }
    let text = if d.undo { if d.to != i.prev { return Err(bad()) } "Decision undone" } else {
        match (d.from.as_str(), d.to.as_str()) { ("waiting" | "changes", "approved") => "Approved", ("waiting" | "changes", "changes") => "Requested changes", ("approved", "published") => "Published", ("approved", "waiting") => "Reopened", ("published", "waiting") => "Took it down", _ => return Err(bad()) }
    };
    if matches!(d.to.as_str(), "approved" | "published") { ready(&i)?; }
    let live = (d.to == "published").then(|| public(&i));
    if d.to == "published" && i.kind == "text" && let Some(l) = &live { i.work["text"] = l["text"].clone() }
    sqlx::query("update reviews set status = $2, prev = $3, at = now(), work = $4, live = $5 where id = $1").bind(id).bind(&d.to).bind(&d.from).bind(&i.work).bind(live).execute(&mut *db).await?;
    sqlx::query("insert into review_notes (review_id, user_id, said, text) values ($1, $2, false, $3)").bind(id).bind(me).bind(text).execute(&mut *db).await?;
    note(&mut *db, me, if d.undo { "Undid a decision" } else { text }, &i.title, None).await?;
    if d.from == "published" || d.to == "published" { bump(db).await?; }
    Ok(())
}
/// Takes a scan away from learners, or gives it back.
pub async fn hide(db: &mut PgConnection, me: Uuid, id: &str, v: &Value) -> Res<()> {
    let h: Hide = read(v)?; if !key(id) || id.len() > 40 || !words(&h.title, 200) { return Err(bad()) }
    let n = if h.off { sqlx::query("insert into hidden (scan) values ($1) on conflict do nothing") } else { sqlx::query("delete from hidden where scan = $1") }.bind(id).execute(&mut *db).await?.rows_affected();
    if n > 0 { note(&mut *db, me, if h.off { "Hid scan" } else { "Showed scan" }, &h.title, None).await?; bump(db).await?; }
    Ok(())
}

/// What everybody gets on top of the files that ship with the app. None when the caller already has this version.
pub async fn content(db: &mut PgConnection, have: Option<i64>) -> Res<Option<Value>> {
    let rev: i64 = sqlx::query_scalar("select content from site").fetch_one(&mut *db).await?; if have == Some(rev) { return Ok(None) }
    let l: Vec<(String, String, Value)> = sqlx::query_as("select kind, ref, live from reviews where status = 'published' and live is not null").fetch_all(&mut *db).await?;
    let hidden: Vec<String> = sqlx::query_scalar("select scan from hidden order by 1").fetch_all(db).await?; let (mut pins, mut text) = (Map::new(), Map::new());
    for (kind, to, mut v) in l { if kind == "plate" && v["pins"].is_array() { pins.insert(to, v["pins"].take()); } else if kind == "text" && v["text"].as_object().is_some_and(|t| !t.is_empty()) { text.insert(to, v["text"].take()); } }
    Ok(Some(json!({ "rev": rev, "pins": pins, "text": text, "hidden": hidden })))
}
/// Everything reviewers have worked on, with comments and history.
pub async fn list(State(app): State<App>, me: Me) -> Res<Json<Value>> {
    let mut db = app.db.acquire().await?; if !reviews(&admin::role(&mut db, me.id).await?) { return Err(Fail::denied("Only reviewers can open this.")) }
    type Row = (String, String, String, Option<i32>, String, String, String, i64, Value);
    type Line = (String, String, i64, bool, String, Option<Value>, Option<String>);
    let l: Vec<Row> = sqlx::query_as("select id, kind, ref, label, title, region, status, (extract(epoch from at) * 1000)::bigint, work from reviews").fetch_all(&mut *db).await?;
    let notes: Vec<Line> = sqlx::query_as("select n.review_id, coalesce(u.name, 'Former reviewer'), (extract(epoch from n.at) * 1000)::bigint, n.said, n.text, n.vox, n.place from review_notes n left join users u on u.id = n.user_id order by n.n").fetch_all(&mut *db).await?;
    let mut said: BTreeMap<String, (Vec<Value>, Vec<Value>)> = BTreeMap::new();
    for (id, by, at, is, text, vox, place) in notes { let e = said.entry(id).or_default(); let mut v = json!({ "by": by, "at": at, "text": text }); if let Some(x) = vox { v["vox"] = x; v["where"] = json!(place) }
        if is { e.0.push(v) } else { e.1.push(v) } }
    Ok(Json(l.into_iter().map(|(id, kind, to, label, title, region, status, at, work)| {
        let (comments, history) = said.remove(&id).unwrap_or_default();
        let mut v = json!({ "id": id, "type": kind, "ref": to, "title": title, "region": region, "status": status, "at": at, "comments": comments, "history": history });
        if let Some(l) = label { v["label"] = json!(l) }
        if let Some(w) = work.as_object() { for (k, x) in w { v[k] = x.clone() } }
        v
    }).collect()))
}

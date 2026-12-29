//! Review and publishing. Reviewers work on a copy; learners get only what was published, and never the comments.
use crate::{App, Config, admin::{self, note}, auth::Me, cases, fail::{Fail, Res}, shape::Region};
use axum::{Json, extract::{Query, State}};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sqlx::PgConnection;
use std::{collections::{BTreeMap, HashSet}, sync::{Arc, Mutex, PoisonError}};
use uuid::Uuid;

pub fn reviews(role: &str) -> bool { matches!(role, "reviewer" | "admin") }
const PLANES: [&str; 3] = ["axial", "coronal", "sagittal"];
const FIELDS: [&str; 10] = ["is", "about", "from", "to", "nerve", "root", "does", "joins", "clinic", "scan"];

#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct About { kind: String, #[serde(rename = "ref")] to: String, title: String, region: Region, #[serde(default)] label: Option<i32> }
#[derive(Deserialize, Serialize)] #[serde(deny_unknown_fields)] struct Pin { n: String, x: f64, y: f64 }
#[derive(Deserialize, Serialize, Clone, Default, Debug)] #[serde(deny_unknown_fields)] pub struct Cite { pub text: String, #[serde(default)] pub url: String }
/// `base` is the version the reviewer had in front of them.
#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Draft { about: About, #[serde(default)] base: Option<i64>, #[serde(default)] cites: Option<BTreeMap<String, Vec<Cite>>>, #[serde(default)] pins: Option<Vec<Pin>>, #[serde(default)] text: Option<BTreeMap<String, String>>, #[serde(default)] checks: Option<BTreeMap<String, bool>> }
#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Said { about: About, text: String, #[serde(default)] vox: Option<[f64; 3]>, #[serde(default, rename = "where")] place: Option<String> }
#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Decision { about: About, from: String, to: String, #[serde(default)] undo: bool }
#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Hide { off: bool, title: String }

fn bad() -> Fail { Fail::invalid("That could not be saved. Refresh the page and try again.") }
fn read<T: serde::de::DeserializeOwned>(v: &Value) -> Res<T> { serde_json::from_value(v.clone()).map_err(|_| bad()) }
fn key(s: &str) -> bool { (1..=120).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') }
fn words(s: &str, max: usize) -> bool { !s.trim().is_empty() && s.chars().count() <= max && !s.chars().any(|c| c.is_control() && c != '\n') }
/// Which parts of an item have words of their own.
fn part(kind: &str, k: &str) -> bool { match kind { "text" => FIELDS.contains(&k), "lesson" => key(k) && k.len() <= 24, _ => false } }
fn cite(c: &Cite) -> bool { words(&c.text, 300) && (c.url.is_empty() || (c.url.starts_with("https://") && c.url.len() <= 500 && !c.url.chars().any(|x| x.is_whitespace() || x.is_control()))) }
/// What has been published, with its version. Everybody gets the same, so it is read from the database once and not for each person.
pub type Shown = Mutex<Option<(i64, Arc<Value>)>>;
/// The names of radiologists stand under what they signed. Say so before one of them changes a name or leaves.
pub async fn signer(db: &mut PgConnection, id: Uuid) -> Res<()> { sqlx::query("update site set content = content + 1 where exists (select 1 from users where id = $1 and radiologist)").bind(id).execute(db).await?; Ok(()) }
pub async fn bump(db: &mut PgConnection) -> Res<()> { sqlx::query("update site set content = content + 1").execute(db).await?; Ok(()) }

struct Item { kind: String, title: String, status: String, prev: String, work: Value, live: Option<Value>, ver: i64, by: Option<Uuid>, old: bool }
/// The item, locked. It gets its row the first time somebody works on it. The address says what it is, so there is one of each.
async fn open(db: &mut PgConnection, id: &str, a: &About) -> Res<Item> {
    let want = match (a.kind.as_str(), a.label) { ("plate" | "text" | "lesson", None) => format!("{}-{}", a.kind, a.to), ("labels", Some(l)) if (1..=65_535).contains(&l) => format!("labels-{}-{l}", a.to), _ => return Err(bad()) };
    if want != id || !key(&a.to) || !words(&a.title, 200) { return Err(bad()) }
    let region = serde_json::to_value(a.region).ok().and_then(|v| v.as_str().map(str::to_owned)).ok_or_else(bad)?;
    sqlx::query("insert into reviews (id, kind, ref, label, title, region) values ($1, $2, $3, $4, $5, $6) on conflict do nothing").bind(id).bind(&a.kind).bind(&a.to).bind(a.label).bind(a.title.trim()).bind(region).execute(&mut *db).await?;
    let (kind, title, status, prev, work, live, ver, by, old) = sqlx::query_as("select kind, title, status, prev, work, live, ver, saved_by, coalesce(saved_at < now() - interval '10 minutes', false) from reviews where id = $1 for update").bind(id).fetch_one(db).await?;
    Ok(Item { kind, title, status, prev, work, live, ver, by, old })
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
    let mut v = match i.kind.as_str() {
        "plate" => json!({ "pins": i.work["pins"] }),
        "text" | "lesson" => json!({ "text": i.work["text"].as_object().map(|t| t.iter().filter(|(k, _)| i.work["checks"][k.as_str()] == true).map(|(k, v)| (k.clone(), v.clone())).collect::<Map<_, _>>()).unwrap_or_default() }),
        _ => json!({}),
    };
    if i.work["cites"].as_object().is_some_and(|c| !c.is_empty()) { v["cites"] = i.work["cites"].clone() }
    v
}
/// A radiologist who publishes signs for what learners see. Anybody else's change takes the signature away, because it was given to other words.
async fn sign(db: &mut PgConnection, me: Uuid, id: &str, changed: bool) -> Res<()> {
    let n = sqlx::query("insert into signed (item, user_id) select $1, id from users where id = $2 and radiologist on conflict (item) do update set user_id = excluded.user_id, at = now()").bind(id).bind(me).execute(&mut *db).await?.rows_affected();
    if n == 0 && changed { sqlx::query("delete from signed where item = $1").bind(id).execute(db).await?; }
    Ok(())
}
async fn keep(db: &mut PgConnection, id: &str, i: &Item, by: Option<Uuid>, aside: bool, work: &Value) -> Res<()> {
    sqlx::query("insert into review_versions (review_id, ver, user_id, aside, work) values ($1, $2, $3, $4, $5)").bind(id).bind(i.ver).bind(by).bind(aside).bind(work).execute(db).await?; Ok(())
}
/// What became of a draft: the version there is now, and who had saved first when it had to be set aside.
pub struct Kept { pub ver: i64, pub first: Option<String> }

/// A reviewer's landmarks, wording, sources or ticks, kept while they work. It never replaces what somebody else saved in the meantime.
pub async fn draft(db: &mut PgConnection, me: Uuid, id: &str, v: &Value) -> Res<Kept> {
    let d: Draft = read(v)?; let mut i = open(&mut *db, id, &d.about).await?;
    if d.pins.as_ref().is_some_and(|p| i.kind != "plate" || p.len() > 200 || p.iter().any(|p| p.n.chars().count() > 120 || p.n.chars().any(char::is_control) || !(0.0..=100.0).contains(&p.x) || !(0.0..=100.0).contains(&p.y))) { return Err(bad()) }
    if d.text.as_ref().is_some_and(|t| t.len() > 200 || t.iter().any(|(k, s)| !part(&i.kind, k) || !words(s, 3000))) { return Err(Fail::invalid("A text cannot be empty or longer than 3,000 characters.")) }
    if d.checks.as_ref().is_some_and(|c| c.keys().any(|k| match i.kind.as_str() { "labels" => !PLANES.contains(&k.as_str()), x => !part(x, k) })) { return Err(bad()) }
    if d.cites.as_ref().is_some_and(|c| c.len() > 200 || c.iter().any(|(k, l)| !(part(&i.kind, k) || (i.kind == "plate" && k == "pins")) || l.len() > 10 || !l.iter().all(cite))) { return Err(Fail::invalid("A source needs a name, and its link has to start with https://.")) }
    if !i.work.is_object() { i.work = json!({}) }
    let was = i.work.clone();
    if let Some(p) = d.pins { i.work["pins"] = json!(p) }
    if let Some(t) = d.text { i.work["text"] = json!(t) }
    if let Some(c) = d.checks { i.work["checks"] = json!(c) }
    if let Some(c) = d.cites { i.work["cites"] = json!(c.into_iter().filter(|(_, l)| !l.is_empty()).collect::<BTreeMap<_, _>>()) }
    if d.base.map_or(i.by.is_some_and(|b| b != me), |b| b != i.ver) {
        keep(&mut *db, id, &i, Some(me), true, &i.work).await?;
        let first: Option<String> = sqlx::query_scalar("select name from users where id = $1").bind(i.by).fetch_optional(db).await?; return Ok(Kept { ver: i.ver, first: Some(first.unwrap_or_else(|| "Somebody else".into())) })
    }
    if i.work == was { return Ok(Kept { ver: i.ver, first: None }) }
    // one person typing makes one version, not hundreds
    if i.ver > 0 && (i.by != Some(me) || i.old) { keep(&mut *db, id, &i, i.by, false, &was).await?; }
    let ver: i64 = sqlx::query_scalar("update reviews set work = $2, ver = ver + 1, saved_by = $3, saved_at = now() where id = $1 returning ver").bind(id).bind(&i.work).bind(me).fetch_one(&mut *db).await?;
    // a correction to something published reaches learners as soon as it is complete
    if i.status == "published" && ready(&i).is_ok() { let live = public(&i); sqlx::query("update reviews set live = $2 where id = $1").bind(id).bind(&live).execute(&mut *db).await?; sign(&mut *db, me, id, i.live.as_ref() != Some(&live)).await?; bump(db).await?; }
    Ok(Kept { ver, first: None })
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
    if d.to == "published" && matches!(i.kind.as_str(), "text" | "lesson") && let Some(l) = &live { i.work["text"] = l["text"].clone() }
    sqlx::query("update reviews set status = $2, prev = $3, at = now(), work = $4, live = $5 where id = $1").bind(id).bind(&d.to).bind(&d.from).bind(&i.work).bind(live).execute(&mut *db).await?;
    if d.to == "published" { sign(&mut *db, me, id, true).await? } else { sqlx::query("delete from signed where item = $1").bind(id).execute(&mut *db).await?; }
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
pub async fn content(cfg: &Config, db: &mut PgConnection, have: Option<i64>) -> Res<Option<Arc<Value>>> {
    let rev: i64 = sqlx::query_scalar("select content from site").fetch_one(&mut *db).await?; if have == Some(rev) { return Ok(None) }
    if let Some((n, v)) = &*cfg.shown.lock().unwrap_or_else(PoisonError::into_inner) && *n == rev { return Ok(Some(v.clone())) }
    let v = Arc::new(read_all(db, rev).await?); *cfg.shown.lock().unwrap_or_else(PoisonError::into_inner) = Some((rev, v.clone())); Ok(Some(v))
}
async fn read_all(db: &mut PgConnection, rev: i64) -> Res<Value> {
    let l: Vec<(String, String, String, Value)> = sqlx::query_as("select id, kind, ref, live from reviews where status = 'published' and live is not null").fetch_all(&mut *db).await?;
    let (mut pins, mut text, mut lessons, mut cites, mut changed) = (Map::new(), Map::new(), Map::new(), Map::new(), vec![]);
    let signed: Vec<(String, String, i64)> = sqlx::query_as("select s.item, u.name, (extract(epoch from s.at) * 1000)::bigint from signed s join users u on u.id = s.user_id and u.radiologist join reviews r on r.id = s.item and r.status = 'published'").fetch_all(&mut *db).await?;
    let hidden: Vec<String> = sqlx::query_scalar("select scan from hidden order by 1").fetch_all(&mut *db).await?; let cases = cases::list(db).await?;
    for (id, kind, to, mut v) in l {
        if v["cites"].is_object() { cites.insert(id.clone(), v["cites"].take()); }
        if v["pins"].is_array() || v["text"].as_object().is_some_and(|t| !t.is_empty()) { changed.push(id) }
        if kind == "plate" && v["pins"].is_array() { pins.insert(to, v["pins"].take()); } else if kind == "text" && v["text"].as_object().is_some_and(|t| !t.is_empty()) { text.insert(to, v["text"].take()); } else if kind == "lesson" && v["text"].as_object().is_some_and(|t| !t.is_empty()) { lessons.insert(to, v["text"].take()); }
    }
    // `changed` tells the app that a check made on the words it shipped with no longer covers these items
    let checked: Map<String, Value> = signed.into_iter().map(|(id, name, at)| (id, json!({ "name": name, "at": at }))).collect();
    Ok(json!({ "rev": rev, "pins": pins, "text": text, "lessons": lessons, "cites": cites, "changed": changed, "checked": checked, "hidden": hidden, "cases": cases }))
}
/// Everything reviewers have worked on, with comments and history.
pub async fn list(State(app): State<App>, me: Me) -> Res<Json<Value>> {
    let mut db = app.db.acquire().await?; if !reviews(&admin::role(&mut db, me.id).await?) { return Err(Fail::denied("Only reviewers can open this.")) }
    type Row = (String, String, String, Option<i32>, String, String, String, i64, Value, i64);
    type Line = (String, String, i64, bool, String, Option<Value>, Option<String>);
    let l: Vec<Row> = sqlx::query_as("select id, kind, ref, label, title, region, status, (extract(epoch from at) * 1000)::bigint, work, ver from reviews").fetch_all(&mut *db).await?;
    let notes: Vec<Line> = sqlx::query_as("select n.review_id, coalesce(u.name, 'Former reviewer'), (extract(epoch from n.at) * 1000)::bigint, n.said, n.text, n.vox, n.place from review_notes n left join users u on u.id = n.user_id order by n.n").fetch_all(&mut *db).await?;
    let mut said: BTreeMap<String, (Vec<Value>, Vec<Value>)> = BTreeMap::new();
    for (id, by, at, is, text, vox, place) in notes { let e = said.entry(id).or_default(); let mut v = json!({ "by": by, "at": at, "text": text }); if let Some(x) = vox { v["vox"] = x; v["where"] = json!(place) }
        if is { e.0.push(v) } else { e.1.push(v) } }
    Ok(Json(l.into_iter().map(|(id, kind, to, label, title, region, status, at, work, ver)| {
        let (comments, history) = said.remove(&id).unwrap_or_default();
        let mut v = json!({ "id": id, "type": kind, "ref": to, "title": title, "region": region, "status": status, "at": at, "ver": ver, "comments": comments, "history": history });
        if let Some(l) = label { v["label"] = json!(l) }
        if let Some(w) = work.as_object() { for (k, x) in w { v[k] = x.clone() } }
        v
    }).collect()))
}

#[derive(Deserialize)] pub struct Which { id: String }
/// Earlier work on an item, and work that was set aside, newest first.
pub async fn versions(State(app): State<App>, me: Me, Query(q): Query<Which>) -> Res<Json<Value>> {
    let mut db = app.db.acquire().await?; if !reviews(&admin::role(&mut db, me.id).await?) { return Err(Fail::denied("Only reviewers can open this.")) }
    type Old = (i64, i64, String, i64, bool, Value);
    let l: Vec<Old> = sqlx::query_as("select v.n, v.ver, coalesce(u.name, 'Former reviewer'), (extract(epoch from v.at) * 1000)::bigint, v.aside, v.work from review_versions v left join users u on u.id = v.user_id where v.review_id = $1 order by v.n desc limit 100").bind(&q.id).fetch_all(&mut *db).await?;
    Ok(Json(l.into_iter().map(|(n, ver, by, at, aside, work)| json!({ "id": n.to_string(), "ver": ver, "by": by, "at": at, "aside": aside, "work": work })).collect()))
}

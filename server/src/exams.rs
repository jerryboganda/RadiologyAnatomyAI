//! Practice exams. The server picks the questions, keeps the time and the right answers, and marks everything when the exam is over.
use crate::{App, auth::{Me, limit}, casedoc::{Choice, Doc, MODALITIES, SPECIALTIES}, cases::{self, Film, Mark, mixed, says}, classes, content::reviews, fail::{Fail, Res}};
use axum::{Json, extract::{Path, State}, http::StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::PgConnection;
use std::{cmp::Reverse, collections::{BTreeMap, HashMap}, path::Path as FsPath};
use uuid::Uuid;

/// `secs` is the time for one question when the clock runs. The numbers come from the exams these modes are in the style of.
pub struct Mode { pub id: &'static str, secs: i64, most: usize }
pub const MODES: [Mode; 8] = [Mode { id: "spot", secs: 54, most: 40 }, Mode { id: "read", secs: 0, most: 30 }, Mode { id: "rapid", secs: 60, most: 30 }, Mode { id: "best", secs: 90, most: 40 }, Mode { id: "short", secs: 288, most: 25 }, Mode { id: "long", secs: 750, most: 6 }, Mode { id: "oral", secs: 0, most: 6 }, Mode { id: "daily", secs: 0, most: 5 }];
fn mode(id: &str) -> Option<&'static Mode> { MODES.iter().find(|m| m.id == id) }

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, Debug)] #[serde(rename_all = "lowercase")] enum Kind { Read, Dx, Next, Report, Oral, Spot }
#[derive(Deserialize, Serialize, Clone, Debug)] struct Ask { k: Kind, id: String, #[serde(default)] n: i32 }
/// One thing said in a spoken exam or written in a report. It cannot be changed once the answer to it was shown.
#[derive(Deserialize, Serialize, Clone, Default)] #[serde(default)] struct Said { text: String, ticks: Vec<bool> }
#[derive(Deserialize, Serialize, Clone, Default)] #[serde(default)] struct Given { #[serde(skip_serializing_if = "Option::is_none")] normal: Option<bool>, #[serde(skip_serializing_if = "Option::is_none")] mark: Option<Mark>, #[serde(skip_serializing_if = "Option::is_none")] pick: Option<usize>, #[serde(skip_serializing_if = "Option::is_none")] next: Option<usize>, #[serde(skip_serializing_if = "Option::is_none")] sure: Option<u8>, #[serde(skip_serializing_if = "Vec::is_empty")] said: Vec<Said>, #[serde(skip_serializing_if = "none")] ms: u64 }
fn none(n: &u64) -> bool { *n == 0 }
impl Given { fn any(&self) -> bool { self.normal.is_some() || self.pick.is_some() || !self.said.is_empty() } }

/// A place on a picture, with five names. The first name is the right one. `seen` is the day on which the second reader passed it, and `by` is that reader.
#[derive(Deserialize, Clone)] pub struct Spot { id: String, pub media: String, title: String, at: [f64; 2], #[serde(default)] f: u32, q: String, opts: Vec<String>, #[serde(default)] note: String, #[serde(default)] slug: String, region: String, modality: String, #[serde(default)] seen: String, #[serde(skip)] by: String }
/// Pictures the second reader has passed. The file is small and read when it is needed, so new ones need no restart.
pub fn spots(dir: &FsPath) -> HashMap<String, Spot> {
    #[derive(Deserialize)] struct File { #[serde(default)] name: String, items: Vec<Spot> }
    std::fs::read_to_string(dir.join("spots.json")).ok().and_then(|t| serde_json::from_str::<File>(&t).map_err(|e| tracing::error!(error = %e, "spots.json")).ok()).map(|f| f.items.into_iter().filter(|s| !s.seen.is_empty() && s.opts.len() > 1).map(|s| (s.id.clone(), Spot { by: f.name.clone(), ..s })).collect()).unwrap_or_default()
}

/// The kind of finding a case is about, for results by finding.
pub fn topic(d: &Doc) -> &'static str {
    const L: [(&str, &[&str]); 12] = [("Fracture", &["fracture"]), ("Pneumothorax", &["pneumothorax", "hydropneumothorax"]), ("Pleural effusion", &["pleural effusion", "empyema"]), ("Infection", &["pneumonia", "tuberculosis", "abscess", "infection", "mastitis", "osteomyelitis", "appendicitis"]), ("Stroke", &["infarct", "stroke"]), ("Bleeding", &["haemorrhage", "haematoma", "bleed"]), ("Benign lump", &["cyst", "fibroadenoma", "fibroepithelial", "papilloma", "lymph node", "benign", "lipoma"]), ("Cancer", &["cancer", "carcinoma", "metasta", "glioma", "tumour", "lymphoma", "sarcoma", "nodul"]), ("Heart and vessels", &["heart", "cardiac", "aneurysm", "dissection", "embolism", "oedema"]), ("Lung disease", &["emphysema", "fibrosis", "sarcoidosis", "atelectasis", "collapse", "bronchiectasis"]), ("Stomach and bowel", &["obstruction", "volvulus", "bowel", "hernia", "perforation"]), ("Joint disease", &["arthritis", "arthrosis", "dislocation", "gout"])];
    if d.normal { return "Normal" } let t = d.dx.iter().find(|c| c.ok).map(|c| c.t.to_lowercase()).unwrap_or_default(); L.iter().find(|(_, w)| w.iter().any(|w| t.contains(w))).map_or("Other", |l| l.0)
}
fn right(l: &[Choice]) -> Option<usize> { l.iter().position(|c| c.ok) }

// ---- the questions of a spoken exam ----
struct Step { q: String, points: Vec<(String, Vec<String>)>, model: String }
/// The examiner's questions about one case. Each one is asked only after the one before was answered, because it may give that answer away.
fn steps(d: &Doc) -> Vec<Step> {
    let list: Vec<&Choice> = d.dx.iter().filter(|c| c.ok || c.keep).collect();
    let mut l = vec![Step { q: "Tell me what you see.".into(), points: d.words.iter().map(|w| (w.t.clone(), w.any.clone())).collect(), model: d.describe.clone() },
        Step { q: "What is your differential diagnosis, and which one do you favour?".into(), points: list.iter().map(|c| (c.t.clone(), vec![c.t.clone()])).collect(), model: list.iter().map(|c| format!("{}. {}", c.t, c.why)).collect::<Vec<_>>().join("\n") }];
    if let (Some(x), Some(n)) = (right(&d.dx).map(|i| &d.dx[i]), right(&d.next).map(|i| &d.next[i])) { l.push(Step { q: format!("The diagnosis is: {}. What do you do next?", x.t), points: vec![(n.t.clone(), vec![])], model: n.why.clone() }) }
    if !d.teach.is_empty() { l.push(Step { q: "What else should you keep in mind here?".into(), points: d.teach.iter().take(3).map(|t| (t.clone(), vec![])).collect(), model: String::new() }) }
    l
}

// ---- one exam ----
struct Exam { id: Uuid, user: Uuid, mode: String, items: Vec<Ask>, given: Vec<Given>, started: i64, ends: Option<i64>, done: bool, late: bool, result: Option<Value>, task: Option<String> }
type Raw = (Uuid, Uuid, String, Value, Value, i64, Option<i64>, bool, bool, Option<Value>, Option<String>);
fn gone() -> Fail { Fail { message: "This exam is not here any more.".into(), ..Fail::missing() } }
fn stored(e: serde_json::Error) -> Fail { tracing::error!(error = %e, "stored exam"); Fail::server() }
/// Somebody's own exam, locked. Another person's does not exist for them.
async fn open(db: &mut PgConnection, me: Uuid, id: Uuid) -> Res<Exam> {
    let (id, user, mode, items, given, started, ends, done, late, result, task): Raw = sqlx::query_as("select id, user_id, mode, items, given, (extract(epoch from started_at) * 1000)::bigint, (extract(epoch from ends_at) * 1000)::bigint, ended_at is not null, coalesce(now() > ends_at + interval '5 seconds', false), result, task from exams where id = $1 and user_id = $2 for update").bind(id).bind(me).fetch_optional(db).await?.ok_or_else(gone)?;
    let (items, mut given): (Vec<Ask>, Vec<Given>) = (serde_json::from_value(items).map_err(stored)?, serde_json::from_value(given).map_err(stored)?); given.resize_with(items.len(), Given::default);
    Ok(Exam { id, user, mode, items, given, started, ends, done, late, result, task })
}
/// What the questions are about: the cases at the version that was asked, the anatomy pictures, and the films of both.
struct Books { docs: HashMap<(String, i32), Doc>, spots: HashMap<String, Spot>, films: Vec<Film> }
async fn books(db: &mut PgConnection, dir: &FsPath, l: &[Ask]) -> Res<Books> {
    let (ids, ns): (Vec<&str>, Vec<i32>) = l.iter().filter(|a| a.k != Kind::Spot).map(|a| (a.id.as_str(), a.n)).unzip();
    let rows: Vec<(String, i32, Value)> = if ids.is_empty() { vec![] } else { sqlx::query_as("select d.case_id, d.n, d.doc from case_docs d join unnest($1::text[], $2::int4[]) w(id, n) on d.case_id = w.id and d.n = w.n").bind(&ids).bind(&ns).fetch_all(&mut *db).await? };
    let mut docs = HashMap::new(); for (id, n, d) in rows { docs.insert((id, n), serde_json::from_value::<Doc>(d).map_err(stored)?); }
    let spots = if l.iter().any(|a| a.k == Kind::Spot) { spots(dir) } else { HashMap::new() };
    let want: Vec<&str> = docs.values().flat_map(|d| d.studies.iter().filter_map(|s| s.media.as_deref())).chain(l.iter().filter_map(|a| spots.get(&a.id).filter(|_| a.k == Kind::Spot).map(|s| s.media.as_str()))).collect();
    let films = if want.is_empty() { vec![] } else { sqlx::query_as("select id, meta, source from media where id = any($1)").bind(&want).fetch_all(db).await? };
    Ok(Books { docs, spots, films })
}
/// The order in which the choices of a question are shown: `list` 0 for diagnoses and names, 1 for next steps.
fn order(e: &Exam, i: usize, list: u8, n: usize) -> Vec<usize> { mixed(e.id, 2 * i as u8 + list, n) }
fn texts(l: &[Choice], o: &[usize]) -> Vec<String> { o.iter().map(|k| l[*k].t.clone()).collect() }
fn whys(l: &[Choice], o: &[usize]) -> Vec<String> { o.iter().map(|k| l[*k].why.clone()).collect() }

/// One question as this person may see it now. What is right joins only when the exam is over.
fn item(e: &Exam, i: usize, b: &Books) -> Value {
    let (a, g) = (&e.items[i], &e.given[i]); let mut v = json!({ "k": a.k, "mine": g });
    if a.k == Kind::Spot {
        let Some(s) = b.spots.get(&a.id) else { v["gone"] = json!(true); return v }; let (o, film) = (order(e, i, 0, s.opts.len()), b.films.iter().find(|m| m.0 == s.media));
        v["q"] = json!(s.q); v["modality"] = json!(s.modality); v["at"] = json!({ "f": s.f, "x": s.at[0], "y": s.at[1] }); v["studies"] = json!([{ "title": s.title, "media": film.map(|m| json!({ "id": m.0, "meta": m.1 })) }]); if e.done { v["studies"][0]["media"]["source"] = json!(film.map(|m| &m.2)) } v["opts"] = json!(o.iter().map(|k| s.opts[*k].as_str()).collect::<Vec<_>>());
        if e.done { v["key"] = json!({ "pick": o.iter().position(|k| *k == 0), "id": s.id, "note": s.note, "slug": s.slug, "seal": { "by": "ai", "name": s.by, "at": s.seen } }) } return v
    }
    let Some(d) = b.docs.get(&(a.id.clone(), a.n)) else { v["gone"] = json!(true); return v }; let (dx, next) = (order(e, i, 0, d.dx.len()), order(e, i, 1, d.next.len())); let at = |l: &[Choice], o: &[usize]| right(l).and_then(|r| o.iter().position(|k| *k == r));
    for (k, x) in [("modality", json!(d.modality)), ("age", json!(d.age)), ("history", json!(d.history)), ("studies", json!(cases::studies(d, &b.films, e.done)))] { v[k] = x }
    if e.done { v["case"] = json!({ "id": a.id, "title": d.title }); v["finds"] = json!(cases::finds(d, true)); v["name"] = json!(right(&d.dx).map(|i| d.dx[i].t.as_str())) }
    match a.k {
        Kind::Read => if e.done { v["key"] = json!({ "normal": d.normal, "placed": placed(d, g), "describe": d.describe, "reveal": d.reveal.iter().map(|r| r.t.as_str()).collect::<Vec<_>>() }) },
        Kind::Dx => { v["q"] = json!("What is the most likely diagnosis?"); v["opts"] = json!(texts(&d.dx, &dx)); if e.done { v["key"] = json!({ "pick": at(&d.dx, &dx), "why": whys(&d.dx, &dx) }) } }
        Kind::Next => { v["q"] = json!(format!("The diagnosis is: {}. What is the best next step?", right(&d.dx).map(|i| d.dx[i].t.as_str()).unwrap_or_default())); v["opts"] = json!(texts(&d.next, &next)); if e.done { v["key"] = json!({ "pick": at(&d.next, &next), "why": whys(&d.next, &next) }) } }
        // the choices could help with the writing, so they wait until the report is handed in
        Kind::Report => { if e.done || !g.said.is_empty() { v["opts"] = json!(texts(&d.dx, &dx)); v["nexts"] = json!(texts(&d.next, &next)) }
            if e.done { let t = g.said.first().map(|s| s.text.as_str()).unwrap_or_default(); v["key"] = json!({ "describe": d.describe, "words": d.words.iter().map(|w| json!({ "t": w.t, "hit": says(t, &w.any) })).collect::<Vec<_>>(), "pick": at(&d.dx, &dx), "why": whys(&d.dx, &dx), "next": at(&d.next, &next), "whyNext": whys(&d.next, &next) }) } }
        Kind::Oral => { let l = steps(d); v["of"] = json!(l.len()); v["past"] = json!(l.iter().zip(&g.said).map(|(s, x)| json!({ "q": s.q, "text": x.text, "model": s.model, "points": s.points.iter().enumerate().map(|(k, p)| json!({ "t": p.0, "ok": x.ticks.get(k).copied().unwrap_or(false) })).collect::<Vec<_>>() })).collect::<Vec<_>>()); if let Some(s) = l.get(g.said.len()).filter(|_| !e.done) { v["q"] = json!(s.q) } }
        Kind::Spot => {}
    }
    v
}
fn room(e: &Exam, b: &Books, now: i64) -> Value { json!({ "id": e.id, "mode": e.mode, "started": e.started, "ends": e.ends, "now": now, "done": e.done, "task": e.task.is_some(), "result": e.result, "items": (0..e.items.len()).map(|i| item(e, i, b)).collect::<Vec<_>>() }) }
async fn now(db: &mut PgConnection) -> Res<i64> { Ok(sqlx::query_scalar("select (extract(epoch from now()) * 1000)::bigint").fetch_one(db).await?) }

// ---- marking ----
/// Is the mark on one of the findings?
fn placed(d: &Doc, g: &Given) -> bool { g.mark.as_ref().is_some_and(|m| cases::on_film(d, m)) }
/// One marked question. `own` says that the learner judged it, so it stays out of the figures about accuracy.
#[derive(Serialize, Deserialize, Clone, Default)] #[serde(default)] struct Done { k: String, n: String, ok: bool, got: f64, own: bool, answered: bool, sure: Option<u8>, ms: u64, specialty: String, modality: String, topic: String, normal: Option<bool>, called: Option<bool>, placed: Option<bool> }
fn mark(e: &Exam, i: usize, b: &Books) -> Option<(Done, Vec<&'static str>)> {
    let (a, g) = (&e.items[i], &e.given[i]); let mut m = Done { k: json!(a.k).as_str().unwrap_or_default().into(), answered: g.any(), sure: g.sure, ms: g.ms, ..Done::default() }; let chose = |o: Vec<usize>, p: Option<usize>| p.and_then(|p| o.get(p).copied());
    if a.k == Kind::Spot { let s = b.spots.get(&a.id)?; m.ok = chose(order(e, i, 0, s.opts.len()), g.pick) == Some(0); m.got = f64::from(m.ok); m.n = s.opts[0].clone(); m.specialty = "Anatomy".into(); m.modality = s.modality.clone(); m.topic = "Anatomy".into(); return Some((m, vec![])) }
    let d = b.docs.get(&(a.id.clone(), a.n))?; m.n = right(&d.dx).map(|i| d.dx[i].t.clone()).unwrap_or_default(); m.specialty = d.specialty.clone(); m.modality = d.modality.clone(); m.topic = topic(d).into();
    let dx = right(&d.dx).is_some() && chose(order(e, i, 0, d.dx.len()), g.pick) == right(&d.dx); let mut miss = vec![];
    match a.k {
        // calling it abnormal is half of it, showing where is the other half
        Kind::Read => { let p = placed(d, g); m.normal = Some(d.normal); m.called = g.normal; if !d.normal { m.placed = Some(p && g.normal == Some(false)) } m.got = match (d.normal, g.normal) { (true, Some(true)) => 1.0, (false, Some(false)) => if p { 1.0 } else { 0.5 }, _ => 0.0 }; m.ok = m.got >= 1.0; if !m.ok { miss.push("look") } }
        Kind::Dx => { m.ok = dx; m.got = f64::from(dx); if !dx { miss.push("dx") } }
        Kind::Next => { m.ok = right(&d.next).is_some() && chose(order(e, i, 1, d.next.len()), g.pick) == right(&d.next); m.got = f64::from(m.ok); m.n = right(&d.next).map(|i| d.next[i].t.clone()).unwrap_or_default(); if !m.ok { miss.push("next") } }
        Kind::Report => { let t = g.said.first().map(|s| s.text.as_str()).unwrap_or_default(); let w = d.words.iter().filter(|w| says(t, &w.any)).count() as f64 / d.words.len().max(1) as f64; let step = !d.next.is_empty(); let next = step && chose(order(e, i, 1, d.next.len()), g.next) == right(&d.next);
            m.ok = dx; m.got = if step { 0.4 * w + 0.4 * f64::from(dx) + 0.2 * f64::from(next) } else { 0.5 * w + 0.5 * f64::from(dx) }; if !dx { miss.push("dx") }
            if step && !next { miss.push("next") } }
        Kind::Oral => { let l = steps(d); let all: usize = l.iter().map(|s| s.points.len()).sum(); let hit = l.iter().zip(&g.said).map(|(s, x)| x.ticks.iter().take(s.points.len()).filter(|t| **t).count()).sum::<usize>(); m.own = true; m.got = hit as f64 / all.max(1) as f64; m.ok = m.got >= 0.5 }
        Kind::Spot => {}
    }
    Some((m, miss))
}
/// Marks the exam, keeps the result, makes cards of what was missed and hands the work in when a teacher set it.
async fn end(db: &mut PgConnection, e: &mut Exam, b: &Books) -> Res<()> {
    if e.done { return Ok(()) }
    let l: Vec<(usize, Done, Vec<&str>)> = (0..e.items.len()).filter_map(|i| mark(e, i, b).map(|(d, m)| (i, d, m))).collect(); let of = l.len().max(1) as f64; let total = (100.0 * l.iter().map(|x| x.1.got).sum::<f64>() / of).round() as i32;
    let r = json!({ "total": total, "right": l.iter().filter(|x| x.1.ok).count(), "of": l.len(), "items": l.iter().map(|x| &x.1).collect::<Vec<_>>() });
    let at: i64 = sqlx::query_scalar("update exams set ended_at = least(now(), coalesce(ends_at, now())), result = $2 where id = $1 returning (extract(epoch from ended_at) * 1000)::bigint").bind(e.id).bind(&r).fetch_one(&mut *db).await?;
    // only what was tried and missed comes back, the first ten of it
    let cards = l.iter().filter(|x| x.1.answered).flat_map(|(i, d, miss)| { let a = &e.items[*i];
        if a.k == Kind::Spot { return b.spots.get(&a.id).filter(|s| !d.ok && !s.slug.is_empty()).map(|s| cases::due(&format!("spot-{}", s.id), "fact", &s.slug, &format!("{} {}", s.title, s.q), &format!("{}. {}", s.opts[0], s.note), &s.region, at)).into_iter().collect::<Vec<_>>() }
        let Some(doc) = b.docs.get(&(a.id.clone(), a.n)) else { return vec![] }; miss.iter().filter_map(|k| cases::card(doc, k).map(|(f, t)| cases::due(&format!("case-{}-{k}", a.id), "case", &a.id, &f, &t, &doc.region, at))).collect() }).take(10).collect::<Vec<_>>();
    for c in cards { sqlx::query("insert into records (user_id, kind, id, body) values ($1, 'cards', $2, $3) on conflict (user_id, kind, id) do update set body = excluded.body, updated_at = now()").bind(e.user).bind(c["id"].as_str()).bind(&c).execute(&mut *db).await?; }
    if let Some(t) = &e.task { classes::keep(&mut *db, e.user, t, total, l.iter().map(|x| json!({ "n": x.1.n, "ok": x.1.ok })).collect(), &format!("/practice/exams/{}", e.id)).await?; }
    sqlx::query("update users set rev = rev + 1 where id = $1").bind(e.user).execute(db).await?; e.done = true; e.result = Some(r); Ok(())
}

// ---- choosing the questions ----
fn draw(salt: Uuid, s: &str) -> [u8; 32] { Sha256::new().chain_update(salt).chain_update(s).finalize().into() }
type Pick = (String, i32, Doc);
/// Published cases somebody has checked and this person may open. The ones not met for longest come first, or, for the daily one, the same order for everybody.
async fn pool(db: &mut PgConnection, me: Uuid, salt: Uuid, w: &Want, fresh: bool) -> Res<Vec<Pick>> {
    let (role, plan): (String, String) = sqlx::query_as("select role, plan from users where id = $1").bind(me).fetch_one(&mut *db).await?;
    let rows: Vec<(String, i32, Value, Option<i64>)> = sqlx::query_as("select c.id, c.live, d.doc, (select extract(epoch from max(a.started_at))::bigint from attempts a where a.user_id = $1 and a.case_id = c.id) from cases c join case_docs d on d.case_id = c.id and d.n = c.live left join users u on u.id = c.signed_by and u.radiologist where c.status = 'published' and (u.id is not null or c.ai is not null) and ($2 or not coalesce((d.doc->>'pro')::boolean, false)) and ($3 = '' or d.doc->>'specialty' = $3) and ($4 = '' or d.doc->>'modality' = $4)").bind(me).bind(plan != "Free" || reviews(&role)).bind(&w.specialty).bind(&w.modality).fetch_all(&mut *db).await?;
    let met = met(db, me).await?; let mut l = vec![];
    for (id, n, d, at) in rows { let seen = if fresh { at.unwrap_or(0).max(met.get(&id).copied().unwrap_or(0)) } else { 0 }; l.push((seen, draw(salt, &id), (id, n, serde_json::from_value::<Doc>(d).map_err(stored)?))) }
    l.sort_by_key(|x| (x.0, x.1)); Ok(l.into_iter().map(|x| x.2).collect())
}
async fn met(db: &mut PgConnection, me: Uuid) -> Res<HashMap<String, i64>> { Ok(sqlx::query_as::<_, (String, i64)>("select i->>'id', extract(epoch from max(e.started_at))::bigint from exams e cross join jsonb_array_elements(e.items) i where e.user_id = $1 group by 1").bind(me).fetch_all(db).await?.into_iter().collect()) }
/// A set to call normal or abnormal. Around four in ten are normal, as far as there are normal ones, and nobody can work out how many.
fn films(l: Vec<Pick>, salt: Uuid, n: usize) -> Vec<Ask> {
    let (norm, odd): (Vec<Pick>, Vec<Pick>) = l.into_iter().filter(|c| c.2.studies.iter().all(|s| s.media.is_some())).partition(|c| c.2.normal);
    let k = (0..n).filter(|i| draw(salt, &format!("normal {i}"))[0] < 108).count().clamp(n / 4, (3 * n).div_ceil(5)).max(n.saturating_sub(odd.len())).min(norm.len());
    let mut l: Vec<Pick> = odd.into_iter().take(n - k).chain(norm.into_iter().take(k)).collect(); l.sort_by_cached_key(|c| draw(salt, &format!("order {}", c.0))); l.into_iter().map(|c| Ask { k: Kind::Read, id: c.0, n: c.1 }).collect()
}
/// Diagnoses, and a next step for every third question where a case has one.
fn best(l: Vec<Pick>, n: usize) -> Vec<Ask> { l.into_iter().filter(|c| c.2.dx.len() > 2).take(n).enumerate().map(|(i, c)| Ask { k: if i % 3 == 2 && !c.2.next.is_empty() { Kind::Next } else { Kind::Dx }, id: c.0, n: c.1 }).collect() }
fn places(s: HashMap<String, Spot>, met: &HashMap<String, i64>, salt: Uuid, w: &Want, n: usize) -> Vec<Ask> { let mut l: Vec<Spot> = s.into_values().filter(|s| w.modality.is_empty() || s.modality == w.modality).collect(); l.sort_by_cached_key(|s| (met.get(&s.id).copied().unwrap_or(0), draw(salt, &s.id))); l.into_iter().take(n).map(|s| Ask { k: Kind::Spot, id: s.id, n: 0 }).collect() }

#[derive(Deserialize, Default)] #[serde(deny_unknown_fields, default)] pub struct Want { mode: String, n: usize, timed: bool, specialty: String, modality: String, task: Option<String> }
/// Starts an exam. The daily one, and one a teacher set, go on where they were left.
pub async fn start(State(app): State<App>, me: Me, Json(mut w): Json<Want>) -> Res<Json<Value>> {
    limit(&app.db, format!("exam:{}", me.id), 60, 60).await?; let mut tx = app.db.begin().await?; sqlx::query("select 1 from users where id = $1 for no key update").bind(me.id).execute(&mut *tx).await?;
    if let Some(t) = &w.task { let (m, n) = classes::exam(&mut tx, me.id, t).await?; w.mode = m; w.n = n; w.timed = true; w.specialty.clear(); w.modality.clear() }
    let m = mode(&w.mode).ok_or_else(|| Fail::invalid("There is no exam of this kind."))?; let (daily, n) = (m.id == "daily", w.n.clamp(1, m.most)); if daily { w.specialty.clear(); w.modality.clear() }
    if !(w.specialty.is_empty() || SPECIALTIES.contains(&w.specialty.as_str())) || !(w.modality.is_empty() || MODALITIES.contains(&w.modality.as_str())) { return Err(Fail::invalid("One of the choices is not on the list.")) }
    let old: Option<Uuid> = if daily { sqlx::query_scalar("select id from exams where user_id = $1 and day = current_date").bind(me.id).fetch_optional(&mut *tx).await? } else if w.task.is_some() { sqlx::query_scalar("select id from exams where user_id = $1 and task = $2 and ended_at is null order by started_at desc limit 1").bind(me.id).bind(&w.task).fetch_optional(&mut *tx).await? } else { None };
    if let Some(id) = old { let v = see(&mut tx, &app, me.id, id).await?; tx.commit().await?; return Ok(Json(v)) }
    if sqlx::query_scalar::<_, i64>("select count(*) from exams where user_id = $1 and ended_at is null").bind(me.id).fetch_one(&mut *tx).await? >= 20 { return Err(Fail::invalid("You have 20 unfinished exams. Finish one or throw one away first.")) }
    let (id, stage): (Uuid, String) = (Uuid::now_v7(), sqlx::query_scalar("select stage from users where id = $1").bind(me.id).fetch_one(&mut *tx).await?); let hard = senior(&stage);
    let salt = if daily { let d: String = sqlx::query_scalar("select current_date::text").fetch_one(&mut *tx).await?; let h = draw(Uuid::nil(), &format!("{d}{hard}")); Uuid::from_slice(&h[..16]).unwrap_or_default() } else { id };
    let items = match m.id {
        "spot" => { let met = met(&mut tx, me.id).await?; places(spots(&app.cfg.pack), &met, salt, &w, n) }
        "read" | "rapid" => films(pool(&mut tx, me.id, salt, &w, true).await?, salt, n),
        "best" => best(pool(&mut tx, me.id, salt, &w, true).await?, n),
        "short" => { w.modality = "X-ray".into(); pool(&mut tx, me.id, salt, &w, true).await?.into_iter().filter(|c| !c.2.words.is_empty()).take(n).map(|c| Ask { k: Kind::Report, id: c.0, n: c.1 }).collect() }
        // cross-sectional studies and pairs of films first
        "long" => { let mut l = pool(&mut tx, me.id, salt, &w, true).await?; l.retain(|c| !c.2.words.is_empty()); l.sort_by_key(|c| c.2.modality == "X-ray" && c.2.studies.len() < 2); l.into_iter().take(n).map(|c| Ask { k: Kind::Report, id: c.0, n: c.1 }).collect() }
        "oral" => { let mut l = pool(&mut tx, me.id, salt, &w, true).await?; l.retain(|c| !c.2.words.is_empty()); l.into_iter().take(n).map(|c| Ask { k: Kind::Oral, id: c.0, n: c.1 }).collect() }
        _ => { let mut l = pool(&mut tx, me.id, salt, &w, false).await?; if hard { l.sort_by_key(|c| Reverse(c.2.level != "Core")) } let first = films(l.iter().take(24).cloned().collect(), salt, 2); l.retain(|c| !first.iter().any(|f| f.id == c.0)); let mut a = first; a.extend(best(l, 3).into_iter().skip(1)); a.extend(places(spots(&app.cfg.pack), &HashMap::new(), salt, &w, 1)); a }
    };
    if items.is_empty() { return Err(Fail::invalid("There are no checked questions for this choice yet. Choose something wider.")) }
    let secs = if m.id == "rapid" || w.timed { m.secs * items.len() as i64 } else { 0 };
    sqlx::query("insert into exams (id, user_id, mode, items, given, ends_at, day, task) values ($1, $2, $3, $4, $5, case when $6 > 0 then now() + make_interval(secs => $6::float8) end, case when $7 then current_date end, $8)").bind(id).bind(me.id).bind(m.id).bind(json!(items)).bind(json!(vec![json!({}); items.len()])).bind(secs).bind(daily).bind(&w.task).execute(&mut *tx).await?;
    let v = see(&mut tx, &app, me.id, id).await?; tx.commit().await?; Ok(Json(v))
}
/// Senior trainees and consultants start with the harder cases.
pub fn senior(stage: &str) -> bool { stage.starts_with("Consultant") || matches!(stage, "Radiology trainee, year 4" | "Radiology trainee, year 5" | "Radiology fellow") }

/// The exam as it stands. One whose time ran out is marked on the way.
async fn see(db: &mut PgConnection, app: &App, me: Uuid, id: Uuid) -> Res<Value> { let mut e = open(db, me, id).await?; let b = books(db, &app.cfg.pack, &e.items).await?; if e.late { end(db, &mut e, &b).await? } let t = now(db).await?; Ok(room(&e, &b, t)) }
pub async fn read(State(app): State<App>, me: Me, Path(id): Path<Uuid>) -> Res<Json<Value>> { let mut tx = app.db.begin().await?; let v = see(&mut tx, &app, me.id, id).await?; tx.commit().await?; Ok(Json(v)) }

#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct Put { i: usize, #[serde(default)] normal: Option<bool>, #[serde(default)] mark: Option<Mark>, #[serde(default)] pick: Option<usize>, #[serde(default)] next: Option<usize>, #[serde(default)] sure: Option<u8>, #[serde(default)] text: Option<String>, #[serde(default)] ticks: Option<Vec<bool>>, #[serde(default)] ms: u64 }
/// Keeps one answer. It can be changed until the exam is over; what was said or written before an answer was shown cannot.
pub async fn answer(State(app): State<App>, me: Me, Path(id): Path<Uuid>, Json(p): Json<Put>) -> Res<Json<Value>> {
    let bad = || Fail::invalid("That answer could not be read. Try again."); let mut tx = app.db.begin().await?; let mut e = open(&mut tx, me.id, id).await?; if e.done { return Err(Fail::conflict("This exam is over. Its answers cannot be changed.")) }
    if e.late { let b = books(&mut tx, &app.cfg.pack, &e.items).await?; end(&mut tx, &mut e, &b).await?; tx.commit().await?; return Err(Fail::conflict("The time is over. Your answers were marked.")) }
    let a = e.items.get(p.i).cloned().ok_or_else(bad)?; let b = books(&mut tx, &app.cfg.pack, std::slice::from_ref(&a)).await?; let d = b.docs.get(&(a.id.clone(), a.n)); let (mut g, t) = (e.given[p.i].clone(), now(&mut tx).await?);
    if p.sure.is_some_and(|s| !(1..=3).contains(&s)) || p.text.as_ref().is_some_and(|t| t.chars().count() > 4000 || t.contains('\0')) { return Err(bad()) } let within = |i: Option<usize>, n: usize| i.is_none_or(|i| i < n);
    match (a.k, d) {
        (Kind::Spot, _) => { let n = b.spots.get(&a.id).map_or(0, |s| s.opts.len()); if !within(p.pick, n) { return Err(bad()) } g.pick = p.pick; g.sure = p.sure }
        (_, None) => return Err(gone()),
        (Kind::Read, Some(d)) => { if p.mark.as_ref().is_some_and(|m| !cases::fits(d, m)) { return Err(Fail::invalid("That mark is outside the picture. Place it again.")) } g.normal = p.normal; g.mark = p.mark.filter(|_| p.normal == Some(false)); g.sure = p.sure }
        (Kind::Dx, Some(d)) => { if !within(p.pick, d.dx.len()) { return Err(bad()) } g.pick = p.pick; g.sure = p.sure }
        (Kind::Next, Some(d)) => { if !within(p.pick, d.next.len()) { return Err(bad()) } g.pick = p.pick; g.sure = p.sure }
        (Kind::Report, Some(d)) => {
            if let Some(t) = p.text { if !g.said.is_empty() { return Err(Fail::conflict("This report is handed in already.")) } g.said.push(Said { text: t.trim().into(), ticks: vec![] }) }
            else { if g.said.is_empty() || !within(p.pick, d.dx.len()) || !within(p.next, d.next.len()) { return Err(bad()) } g.pick = p.pick; g.next = p.next; g.sure = p.sure }
        }
        (Kind::Oral, Some(d)) => { let l = steps(d);
            if let Some(t) = p.text { let s = l.get(g.said.len()).ok_or_else(|| Fail::conflict("This question was answered already."))?; let t = t.trim(); g.said.push(Said { text: t.into(), ticks: s.points.iter().map(|q| says(t, &q.1)).collect() }) }
            else { let k = g.said.len(); let (Some(x), Some(q)) = (g.said.last_mut(), p.ticks) else { return Err(bad()) }; if q.len() != l[k - 1].points.len() { return Err(bad()) } x.ticks = q }
        }
    }
    // the browser says how long it took, but no longer than the exam has run
    g.ms = p.ms.min((t - e.started).max(0) as u64); sqlx::query("update exams set given = jsonb_set(given, array[$2::text], $3) where id = $1").bind(id).bind(p.i.to_string()).bind(json!(g)).execute(&mut *tx).await?;
    e.given[p.i] = g; let v = item(&e, p.i, &b); tx.commit().await?; Ok(Json(v))
}
/// Hands the exam in. A second time shows the same result.
pub async fn finish(State(app): State<App>, me: Me, Path(id): Path<Uuid>) -> Res<Json<Value>> { let mut tx = app.db.begin().await?; let mut e = open(&mut tx, me.id, id).await?; let b = books(&mut tx, &app.cfg.pack, &e.items).await?; end(&mut tx, &mut e, &b).await?; let t = now(&mut tx).await?; let v = room(&e, &b, t); tx.commit().await?; Ok(Json(v)) }
/// Throws an unfinished exam away. A finished one stays in the results.
pub async fn discard(State(app): State<App>, me: Me, Path(id): Path<Uuid>) -> Res<StatusCode> { if sqlx::query("delete from exams where id = $1 and user_id = $2 and ended_at is null").bind(id).bind(me.id).execute(&app.db).await?.rows_affected() == 0 { return Err(Fail::conflict("Only an unfinished exam can be thrown away.")) } Ok(StatusCode::NO_CONTENT) }

/// Unfinished and past exams, and what there is to choose from.
pub async fn list(State(app): State<App>, me: Me) -> Res<Json<Value>> {
    let mut tx = app.db.begin().await?;
    for id in sqlx::query_scalar::<_, Uuid>("select id from exams where user_id = $1 and ended_at is null and now() > ends_at + interval '5 seconds' limit 20").bind(me.id).fetch_all(&mut *tx).await? { see(&mut tx, &app, me.id, id).await?; }
    let l: Vec<Value> = sqlx::query_scalar("select jsonb_build_object('id', id, 'mode', mode, 'of', jsonb_array_length(items), 'answered', (select count(*) from jsonb_array_elements(given) g where g ? 'normal' or g ? 'pick' or g ? 'said'), 'started', (extract(epoch from started_at) * 1000)::bigint, 'ends', (extract(epoch from ends_at) * 1000)::bigint, 'ended', (extract(epoch from ended_at) * 1000)::bigint, 'total', result->'total', 'secs', (select round(coalesce(sum((g->>'ms')::numeric), 0) / 1000)::bigint from jsonb_array_elements(given) g), 'today', day is not null and day = current_date) from exams where user_id = $1 order by started_at desc limit 60").bind(me.id).fetch_all(&mut *tx).await?;
    let (role, plan): (String, String) = sqlx::query_as("select role, plan from users where id = $1").bind(me.id).fetch_one(&mut *tx).await?;
    let have: Vec<(String, String, i64)> = sqlx::query_as("select d.doc->>'specialty', d.doc->>'modality', count(*) from cases c join case_docs d on d.case_id = c.id and d.n = c.live left join users u on u.id = c.signed_by and u.radiologist where c.status = 'published' and (u.id is not null or c.ai is not null) and ($1 or not coalesce((d.doc->>'pro')::boolean, false)) group by 1, 2 order by 1, 2").bind(plan != "Free" || reviews(&role)).fetch_all(&mut *tx).await?;
    tx.commit().await?; Ok(Json(json!({ "list": l, "have": have.into_iter().map(|(s, m, n)| json!({ "specialty": s, "modality": m, "n": n })).collect::<Vec<_>>(), "spots": spots(&app.cfg.pack).len() })))
}
/// How this person reads, over everything they finished: by part of radiology, by kind of picture, by finding, and how well their certainty fits.
pub async fn stats(State(app): State<App>, me: Me) -> Res<Json<Value>> {
    let l: Vec<(String, Value)> = sqlx::query_as("select mode, result->'items' from exams where user_id = $1 and ended_at is not null order by ended_at desc limit 400").bind(me.id).fetch_all(&app.db).await?;
    let mut all: Vec<Done> = vec![]; let mut pace: BTreeMap<String, (u64, u64)> = BTreeMap::new();
    for (m, v) in l { for d in serde_json::from_value::<Vec<Done>>(v).map_err(stored)?.into_iter().filter(|d| d.answered) { if d.ms > 0 { let p = pace.entry(m.clone()).or_default(); p.0 += d.ms; p.1 += 1 }
        if !d.own { all.push(d) } } }
    // cases read one at a time count as well, for the diagnosis
    let one: Vec<(String, String, Value, Option<Value>)> = sqlx::query_as("select d.doc->>'specialty', d.doc->>'modality', jsonb_build_object('normal', d.doc->'normal', 'dx', d.doc->'dx'), a.answer from attempts a join case_docs d on d.case_id = a.case_id and d.n = a.n where a.user_id = $1 and a.stage = 'done' and a.counts order by a.ended_at desc limit 400").bind(me.id).fetch_all(&app.db).await?;
    for (specialty, modality, d, a) in one { let doc: Doc = serde_json::from_value(d).map_err(stored)?; let a = a.unwrap_or_default(); let pick = a["dx"].as_u64().map(|i| i as usize); all.push(Done { ok: pick.is_some() && pick == right(&doc.dx), sure: a["sure"].as_u64().map(|s| s as u8), specialty, modality, topic: topic(&doc).into(), k: "case".into(), ..Done::default() }) }
    let by = |f: fn(&Done) -> &str| { let mut m: BTreeMap<&str, (u32, u32)> = BTreeMap::new(); for d in &all { let e = m.entry(f(d)).or_default(); e.0 += 1; e.1 += u32::from(d.ok) } m.into_iter().map(|(k, (n, ok))| json!({ "k": k, "n": n, "ok": ok })).collect::<Vec<_>>() };
    let read = |normal: bool, called: bool| all.iter().filter(|d| d.normal == Some(normal) && d.called == Some(called)).count(); let sure = |s: u8| { let l: Vec<&Done> = all.iter().filter(|d| d.sure == Some(s)).collect(); json!({ "sure": s, "n": l.len(), "ok": l.iter().filter(|d| d.ok).count() }) };
    Ok(Json(json!({ "n": all.len(), "ok": all.iter().filter(|d| d.ok).count(), "specialty": by(|d| &d.specialty), "modality": by(|d| &d.modality), "topic": by(|d| &d.topic), "read": { "tp": read(false, false), "fn": read(false, true), "tn": read(true, true), "fp": read(true, false), "placed": all.iter().filter(|d| d.placed == Some(true)).count() }, "sure": [sure(1), sure(2), sure(3)], "pace": pace.into_iter().map(|(k, (ms, n))| json!({ "mode": k, "seconds": ms / n / 1000 })).collect::<Vec<_>>() })))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn doc(dx: &str, normal: bool) -> Doc { Doc { normal, dx: vec![Choice { t: dx.into(), ok: true, ..Default::default() }, Choice::default(), Choice::default()], studies: vec![crate::casedoc::Study { media: Some("m".into()), ..Default::default() }], ..Default::default() } }
    #[test]
    fn a_case_belongs_to_one_kind_of_finding() { for (t, want) in [("Spiral fracture of the tibial shaft", "Fracture"), ("Right hydropneumothorax", "Pneumothorax"), ("Very large left pleural effusion", "Pleural effusion"), ("Viral pneumonia, such as COVID-19", "Infection"), ("Simple cyst", "Benign lump"), ("Fibroepithelial lesion: a fibroadenoma or a phyllodes tumour", "Benign lump"), ("Liver metastases", "Cancer"), ("Pulmonary oedema from heart failure", "Heart and vessels"), ("Hiatus hernia", "Stomach and bowel"), ("Something else", "Other")] { assert_eq!(topic(&doc(t, false)), want, "{t}") } assert_eq!(topic(&doc("Normal chest X-ray", true)), "Normal") }
    #[test]
    fn a_set_holds_normal_films_and_never_more_than_there_are() {
        let l = |odd: usize, norm: usize| (0..odd + norm).map(|i| (format!("c{i}"), 1, doc("x", i >= odd))).collect::<Vec<Pick>>(); let count = |v: &[Ask], odd: usize| v.iter().filter(|a| a.id[1..].parse::<usize>().unwrap() >= odd).count();
        for _ in 0..50 { let s = Uuid::now_v7(); let v = films(l(40, 30), s, 20); assert_eq!(v.len(), 20); assert!((5..=12).contains(&count(&v, 40)), "{}", count(&v, 40)); assert_eq!(films(l(40, 3), s, 20).len(), 20); assert_eq!(films(l(5, 30), s, 20).len(), 20); assert_eq!(films(l(3, 2), s, 20).len(), 5) }
    }
}

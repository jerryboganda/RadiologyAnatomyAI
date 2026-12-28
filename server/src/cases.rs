//! A learner's way through a radiology case. The server keeps the answers, marks every step and only then shows them.
use crate::{App, Config, auth::{From, Me, limit}, casedoc::{self, Doc}, classes, content::reviews, fail::{Fail, Res}};
use axum::{Json, extract::{Path, State}, http::header, response::{IntoResponse, Response}};
use flate2::read::GzDecoder;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use sqlx::PgConnection;
use std::{collections::HashSet, io::Read, path::PathBuf, sync::Arc};
use uuid::Uuid;

/// What the case list shows. The diagnosis, and whether there is anything to find at all, stay out of it.
pub async fn list(db: &mut PgConnection) -> Res<Vec<Value>> {
    Ok(sqlx::query_scalar("select jsonb_strip_nulls(jsonb_build_object('id', c.id, 'n', c.live, 'title', d.doc->'title', 'region', d.doc->'region', 'modality', d.doc->'modality', 'specialty', d.doc->'specialty', 'level', d.doc->'level', 'minutes', d.doc->'minutes', 'pro', d.doc->'pro', 'age', d.doc->'age', 'history', d.doc->'history', 'scan', d.doc#>'{studies,0,scan}', 'media', d.doc#>'{studies,0,media}', 'at', (extract(epoch from d.at) * 1000)::bigint,
        'seal', case when u.id is not null then jsonb_build_object('by', 'radiologist', 'name', u.name, 'at', (extract(epoch from c.signed_at) * 1000)::bigint) when c.ai is not null then jsonb_build_object('by', 'ai', 'name', c.ai->'name', 'at', (extract(epoch from (c.ai->>'at')::date) * 1000)::bigint) end))
        from cases c join case_docs d on d.case_id = c.id and d.n = c.live left join users u on u.id = c.signed_by and u.radiologist where c.status = 'published' order by c.seq").fetch_all(db).await?)
}

// ---- marking ----
type V3 = [f64; 3];
#[derive(Deserialize)] struct Label { l: u16, #[serde(flatten)] rest: Map<String, Value> }
#[derive(Deserialize)] struct Size { dim: [usize; 3], zoom: V3 }
/// Label files of cases are kept apart from the scans, because they hold the answer. Atlas scans show theirs to everybody.
fn labels_of(cfg: &Config, scan: &str) -> (PathBuf, bool) { let own = cfg.pack.join("scans").join(scan); if own.join("lab.bin").is_file() { (own, true) } else { (cfg.dist.join("data/scans").join(scan), false) } }
fn volume(cfg: &Config, scan: &str) -> Option<(Vec<u8>, [usize; 3], V3)> {
    if !casedoc::key(scan) { return None }
    let s: Size = serde_json::from_slice(&std::fs::read(cfg.dist.join("data/scans").join(scan).join("scan.json")).ok()?).ok()?; let n = s.dim.iter().product::<usize>(); if n == 0 || n > 1 << 28 { return None }
    let mut b = Vec::with_capacity(n); GzDecoder::new(std::fs::File::open(labels_of(cfg, scan).0.join("lab.bin")).ok()?).take(n as u64 + 1).read_to_end(&mut b).ok()?;
    (b.len() == n).then_some((b, s.dim, s.zoom))
}
/// Distance in millimetres from a marked voxel to the closest one that carries a wanted label, up to 60 mm.
pub fn nearest(lab: &[u8], dim: [usize; 3], mm: V3, at: V3, want: &[u16], z: Option<[i64; 2]>) -> Option<f64> {
    const FAR: f64 = 60.0; let p = at.map(|v| v.floor() as i64); let r = mm.map(|m| (FAR / m).ceil() as i64);
    let (lo, hi) = (|i: usize, a: i64| (p[i] - r[i]).max(a), |i: usize, b: i64| (p[i] + r[i]).min(b)); let mut hit = [false; 256]; for w in want { if let Some(h) = hit.get_mut(usize::from(*w)) { *h = true } }
    let mut best = f64::INFINITY; let d = |i: usize, v: i64| ((v - p[i]) as f64 * mm[i]).powi(2);
    for k in lo(2, z.map_or(0, |z| z[0]))..=hi(2, z.map_or(i64::MAX, |z| z[1]).min(dim[2] as i64 - 1)) { for j in lo(1, 0)..=hi(1, dim[1] as i64 - 1) {
        let (row, far) = (dim[0] * (j as usize + dim[1] * k as usize), d(1, j) + d(2, k)); if far >= best { continue }
        for i in lo(0, 0)..=hi(0, dim[0] as i64 - 1) { if hit[usize::from(lab[row + i as usize])] { best = best.min(far + d(0, i)) } }
    } }
    (best.sqrt() <= FAR).then(|| best.sqrt())
}
/// Distance in picture points from a mark to an outline, 0 inside it.
pub fn outside(p: &[[f64; 2]], [x, y]: [f64; 2]) -> f64 {
    let (mut best, mut inside, mut a) = (f64::INFINITY, false, match p.last() { Some(a) => *a, None => return f64::INFINITY });
    for b in p {
        if (a[1] > y) != (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0] { inside = !inside }
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]); let l = dx * dx + dy * dy; let t = if l > 0.0 { (((x - a[0]) * dx + (y - a[1]) * dy) / l).clamp(0.0, 1.0) } else { 0.0 };
        best = best.min((x - a[0] - t * dx).hypot(y - a[1] - t * dy)); a = *b;
    }
    if inside { 0.0 } else { best }
}
/// A learner's mark: a voxel of a volume, or a point on one frame of a picture.
#[derive(Deserialize, serde::Serialize, Clone)] #[serde(deny_unknown_fields)] pub struct Mark { study: usize, #[serde(default, skip_serializing_if = "Option::is_none")] v: Option<V3>, #[serde(default)] f: u32, #[serde(default)] x: f64, #[serde(default)] y: f64 }
/// Is the mark on a finding, and how far is it from the closest one in millimetres when that is known.
fn hits(cfg: &Config, d: &Doc, m: &Mark, mm: Option<f64>) -> Res<(bool, Option<f64>)> {
    let bad = || Fail::invalid("That mark is outside the picture. Place it again."); let s = d.studies.get(m.study).ok_or_else(bad)?; let finds = || d.finds.iter().filter(|f| f.study == m.study);
    if let Some(scan) = &s.scan {
        let at = m.v.filter(|v| v.iter().all(|x| (0.0..1e5).contains(x))).ok_or_else(bad)?; let (lab, dim, zoom) = volume(cfg, scan).ok_or_else(Fail::server)?;
        let all: Vec<(f64, f64)> = finds().filter_map(|f| nearest(&lab, dim, zoom, at, &f.labels, f.z).map(|d| (d, f.near))).collect();
        return Ok((all.iter().any(|(d, near)| d <= near), all.iter().map(|a| a.0).reduce(f64::min)))
    }
    if m.v.is_some() || !m.x.is_finite() || !m.y.is_finite() { return Err(bad()) }
    let all: Vec<(f64, f64)> = finds().filter(|f| f.f.is_none_or(|[a, b]| (a..=b).contains(&m.f))).map(|f| (outside(&f.p, [m.x, m.y]), f.near)).collect();
    Ok((all.iter().any(|(d, near)| d <= near), all.iter().map(|a| a.0).reduce(f64::min).zip(mm).map(|(d, k)| d * k)))
}
/// A mark that can be on this picture at all.
pub fn fits(d: &Doc, m: &Mark) -> bool { m.study < d.studies.len() && m.v.is_none() && [m.x, m.y].iter().all(|x| (-10.0..=20_000.0).contains(x)) }
/// The same question as `hits`, for pictures only.
pub fn on_film(d: &Doc, m: &Mark) -> bool { m.v.is_none() && d.finds.iter().any(|f| f.study == m.study && f.f.is_none_or(|[a, b]| (a..=b).contains(&m.f)) && outside(&f.p, [m.x, m.y]) <= f.near) }
/// Lower case, one space between words, nothing else.
fn plain(s: &str) -> String { s.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ") }
/// The statements a sentence makes. "The heart is not enlarged, both lungs are clear" is two, "no effusion, consolidation or pneumothorax is seen" is one.
fn clauses(s: &str) -> Vec<String> {
    const VERB: [&str; 12] = ["is", "are", "was", "were", "has", "have", "shows", "show", "looks", "look", "appears", "appear"]; let verb = |p: &str| p.split(' ').any(|w| VERB.contains(&w));
    let mut l: Vec<String> = vec![]; for p in s.split(',').map(plain) { match l.last_mut() { Some(a) if !(verb(a) && verb(&p)) => { a.push(' '); a.push_str(&p) } _ => l.push(p) } } l
}
/// Does a description make this point? "No effusion" does not count as "effusion", but it does count as "no effusion".
pub fn says(text: &str, any: &[String]) -> bool {
    const NOT: [&str; 7] = ["no", "not", "without", "absent", "never", "neither", "nor"];
    // a sentence ends what "no" speaks about, and so does "but"
    text.to_lowercase().replace(" but ", ". ").split(['.', ';', '\n']).flat_map(|s| std::iter::once(plain(s)).chain(clauses(s))).any(|s| { let s = format!(" {s}"); any.iter().map(|a| plain(a)).filter(|a| !a.is_empty()).any(|a| {
        let own = a.split(' ').any(|w| NOT.contains(&w));
        s.match_indices(&format!(" {a}")).any(|(i, _)| own || !s[..i].split(' ').rev().take(4).any(|w| NOT.contains(&w)))
    }) })
}

#[derive(Deserialize, serde::Serialize, Clone, Default)] #[serde(deny_unknown_fields, default)] pub struct Answer { signs: Vec<usize>, dx: Option<usize>, also: Vec<usize>, next: Option<usize>, text: String, sure: Option<u8> }
/// Finding it 40, the signs 20, the diagnosis 40, or 30 with 10 for the next step. A second try at finding it is worth half. A case without signs is marked on the rest.
pub fn score(d: &Doc, tries: i32, found: bool, a: &Answer) -> Value {
    let right = |l: &[casedoc::Choice], i: Option<usize>| i.and_then(|i| l.get(i)).is_some_and(|c| c.ok); let picked: HashSet<usize> = a.signs.iter().copied().collect();
    let look = if found { if tries <= 1 { 40 } else { 20 } } else { 0 }; let (dx, step) = if d.next.is_empty() { (40, 0) } else { (30, 10) };
    let same = d.signs.iter().enumerate().filter(|(i, s)| s.ok == picked.contains(i)).count(); let signs = if d.signs.is_empty() { (0, 0) } else { ((20.0 * same as f64 / d.signs.len() as f64).round() as i32, 20) };
    let (got_dx, got_step) = (if right(&d.dx, a.dx) { dx } else { 0 }, if step > 0 && right(&d.next, a.next) { step } else { 0 }); let max = 40 + signs.1 + dx + step;
    json!({ "look": [look, 40], "signs": [signs.0, signs.1], "dx": [got_dx, dx], "next": [got_step, step], "total": (100.0 * f64::from(look + signs.0 + got_dx + got_step) / f64::from(max)).round() as i32 })
}
fn cut(s: &str, max: usize) -> String { if s.chars().count() <= max { s.into() } else { s.chars().take(max - 1).collect::<String>().trim_end().to_owned() + "…" } }
/// The two sides of a card about one step of a case: `look`, `dx` or `next`.
pub fn card(d: &Doc, k: &str) -> Option<(String, String)> {
    let ok = |c: &[casedoc::Choice]| c.iter().find(|c| c.ok).cloned(); let picture = &d.modality;
    let (f, b) = match k {
        "look" => (format!("You read the {picture} of “{}”. What was there to see?", d.title), if d.normal { "Nothing abnormal. It is a normal examination.".into() } else { d.reveal.first().map(|r| r.t.clone()).unwrap_or_else(|| d.finds.iter().map(|f| f.n.as_str()).collect::<Vec<_>>().join(", ")) }),
        "dx" => { let c = ok(&d.dx)?; (format!("{}\n\nWhat is the most likely diagnosis on the {picture}?", cut(&d.history, 420)), format!("{}. {}", c.t, c.why)) }
        "next" => { let c = ok(&d.next)?; (format!("{}. What is the next step?", ok(&d.dx).map(|c| c.t).unwrap_or_default()), format!("{}. {}", c.t, c.why)) }
        _ => return None,
    };
    Some((cut(&f, 590), cut(&b, 590)))
}
/// What was missed, as cards to see again. At most three, the finding first.
fn misses(id: &str, d: &Doc, found: bool, a: &Answer) -> Vec<(String, String, String)> {
    let right = |c: &[casedoc::Choice], i: Option<usize>| i.and_then(|i| c.get(i)).is_some_and(|c| c.ok);
    let mut l: Vec<(String, String, String)> = [("look", !found), ("dx", !right(&d.dx, a.dx)), ("next", !d.next.is_empty() && !right(&d.next, a.next))].into_iter().filter(|x| x.1).filter_map(|(k, _)| card(d, k).map(|(f, b)| (format!("case-{id}-{k}"), f, b))).collect();
    if let Some((_, s)) = d.signs.iter().enumerate().find(|(i, s)| s.ok && !a.signs.contains(i)) { l.push((format!("case-{id}-sign"), cut(&format!("Name a sign you left out in “{}”.", d.title), 590), cut(&s.t, 590))) }
    l.truncate(3); l
}
/// A card with the memory it gets when it was not known at all, due straight away.
pub fn due(id: &str, kind: &str, to: &str, front: &str, back: &str, region: &str, at: i64) -> Value { json!({ "id": id, "kind": kind, "ref": to, "front": cut(front, 590), "back": cut(back, 590), "region": region, "added": at, "mem": { "s": 0.4872, "d": 7.6214, "last": at, "due": at, "reps": 1, "lapses": 1 } }) }

// ---- one go at a case ----
struct Go { id: Uuid, case: String, n: i32, user: Option<Uuid>, stage: String, tries: i32, found: bool, marks: Value, answer: Answer, score: Option<Value>, counts: bool, ended: Option<i64>, doc: Doc }
const GO: &str = "select a.id, a.case_id, a.n, a.user_id, a.stage, a.tries, a.found, a.marks, a.answer, a.score, a.counts, (extract(epoch from a.ended_at) * 1000)::bigint, d.doc from attempts a join case_docs d on d.case_id = a.case_id and d.n = a.n where";
type Raw = (Uuid, String, i32, Option<Uuid>, String, i32, bool, Value, Option<Value>, Option<Value>, bool, Option<i64>, Value);
fn go((id, case, n, user, stage, tries, found, marks, answer, score, counts, ended, doc): Raw) -> Res<Go> { Ok(Go { id, case, n, user, stage, tries, found, marks, answer: answer.and_then(|a| serde_json::from_value(a).ok()).unwrap_or_default(), score, counts, ended, doc: serde_json::from_value(doc).map_err(|e| { tracing::error!(error = %e, "stored case"); Fail::server() })? }) }
fn gone() -> Fail { Fail { message: "This case is not here any more. Open it again from the list.".into(), ..Fail::missing() } }
/// A person's own attempt, locked, or a visitor's by its random id. Someone who signs in keeps the case they are in.
async fn open(db: &mut PgConnection, me: Option<&Me>, id: Uuid) -> Res<Go> {
    let mut g = go(sqlx::query_as(sqlx::AssertSqlSafe(format!("{GO} a.id = $1 for update of a"))).bind(id).fetch_optional(&mut *db).await?.ok_or_else(gone)?)?;
    match (g.user, me) { (Some(u), Some(m)) if u == m.id => {} (None, None) => {} (None, Some(m)) => { sqlx::query("update attempts set user_id = $2 where id = $1").bind(id).bind(m.id).execute(db).await?; g.user = Some(m.id) } _ => return Err(gone()) }
    Ok(g)
}
/// The same answers in an order of its own for each attempt, so that the right one is not always first.
pub fn mixed(id: Uuid, salt: u8, n: usize) -> Vec<usize> { let mut l: Vec<(Vec<u8>, usize)> = (0..n).map(|i| (Sha256::new().chain_update(id).chain_update([salt, i as u8]).finalize().to_vec(), i)).collect(); l.sort(); l.into_iter().map(|x| x.1).collect() }

/// Id, measures and source of a picture.
pub type Film = (String, Value, Value);
/// The studies of a case. The name and address of a picture often say what is in it, so they wait for the end, like the key pictures.
pub fn studies(d: &Doc, media: &[Film], done: bool) -> Vec<Value> {
    d.studies.iter().map(|s| { let m = media.iter().find(|m| Some(&m.0) == s.media.as_ref()); let mut v = json!({ "title": s.title, "when": s.when, "prior": s.prior, "plane": s.plane, "preset": s.preset, "second": s.second, "win": s.win }); if let Some(x) = &s.scan { v["scan"] = json!(x) }
        if let Some(m) = m { v["media"] = json!({ "id": m.0, "meta": m.1 }); if done { v["media"]["source"] = m.2.clone() } }
        if done { v["keys"] = json!(s.keys) } v }).collect()
}
/// Where the findings are. A finding's name often is the diagnosis, so it waits for the answer.
pub fn finds(d: &Doc, named: bool) -> Vec<Value> { d.finds.iter().map(|f| json!({ "n": if named { f.n.as_str() } else { "" }, "study": f.study, "p": f.p, "f": f.f, "labels": f.labels, "at": f.at })).collect() }

/// Everything the learner may see at this point, and nothing that comes later.
async fn room(db: &mut PgConnection, cfg: &Arc<Config>, g: &Go) -> Res<Value> {
    let d = &g.doc; let ids: Vec<&str> = d.studies.iter().filter_map(|s| s.media.as_deref()).collect();
    let media: Vec<Film> = if ids.is_empty() { vec![] } else { sqlx::query_as("select id, meta, source from media where id = any($1)").bind(&ids).fetch_all(&mut *db).await? }; let past = g.stage != "look";
    let mut r = json!({ "attempt": g.id, "id": g.case, "n": g.n, "stage": g.stage, "tries": g.tries, "found": g.found, "counts": g.counts, "marks": g.marks, "title": d.title, "region": d.region, "modality": d.modality, "specialty": d.specialty, "level": d.level, "minutes": d.minutes, "age": d.age, "history": d.history, "ask": d.ask, "studies": studies(d, &media, g.stage == "done") });
    if !past { return Ok(r) }
    // only in the order shown, because the place in the case itself would give the right one away
    let list = |salt: u8, l: Vec<&str>| mixed(g.id, salt, l.len()).into_iter().map(|i| l[i].to_owned()).collect::<Vec<_>>(); let done = g.stage == "done";
    let mut labels = Map::new();
    for (i, s) in d.studies.iter().enumerate() { if let Some(scan) = &s.scan { let (dir, own) = labels_of(cfg, scan); if own && let Ok(b) = tokio::fs::read(dir.join("labels.json")).await && let Ok(l) = serde_json::from_slice::<Vec<Label>>(&b) {
        labels.insert(i.to_string(), l.into_iter().map(|mut x| { x.rest.insert("l".into(), json!(x.l)); if !done { x.rest.insert("n".into(), json!("Finding")); } Value::Object(x.rest) }).collect()); } } }
    r["think"] = json!({ "signs": list(1, d.signs.iter().map(|s| s.t.as_str()).collect()), "dx": list(2, d.dx.iter().map(|s| s.t.as_str()).collect()), "next": list(3, d.next.iter().map(|s| s.t.as_str()).collect()), "finds": finds(d, done), "labels": labels, "write": !d.words.is_empty(), "normal": done && d.normal });
    if !done { return Ok(r) }
    let a = &g.answer; let cards: Vec<Value> = if g.counts { cards(g) } else { vec![] };
    r["done"] = json!({ "score": g.score, "answer": a, "normal": d.normal, "signs": d.signs, "dx": d.dx, "next": d.next, "describe": d.describe, "words": d.words.iter().map(|w| json!({ "t": w.t, "hit": says(&a.text, &w.any) })).collect::<Vec<_>>(), "reveal": d.reveal, "teach": d.teach, "links": d.links, "sources": d.sources, "cards": cards });
    Ok(r)
}
fn cards(g: &Go) -> Vec<Value> {
    let at = g.ended.unwrap_or_default();
    misses(&g.case, &g.doc, g.found, &g.answer).into_iter().map(|(id, front, back)| due(&id, "case", &g.case, &front, &back, &g.doc.region, at)).collect()
}
/// The result and the cards for what was missed, in the person's own records. A card missed again starts over; one taken along from a visit stays as it is.
async fn record(db: &mut PgConnection, g: &Go, again: bool) -> Res<()> {
    let Some(me) = g.user.filter(|_| g.counts && g.stage == "done") else { return Ok(()) };
    let r = json!({ "at": g.ended, "score": g.score.as_ref().map_or(json!(0), |s| s["total"].clone()), "attempt": g.id });
    sqlx::query("insert into records (user_id, kind, id, body) values ($1, 'cases', $2, $3) on conflict (user_id, kind, id) do update set body = excluded.body, updated_at = now() where (records.body->>'at')::float8 < (excluded.body->>'at')::float8").bind(me).bind(&g.case).bind(r).execute(&mut *db).await?;
    let hit = |k: &str| g.score.as_ref().is_some_and(|s| s[k][0] == s[k][1]); let steps: Vec<Value> = [("look", "Finding it"), ("dx", "The diagnosis"), ("next", "The next step")].iter().filter(|(k, _)| g.score.as_ref().is_some_and(|s| s[*k][1] != 0)).map(|(k, t)| json!({ "n": t, "ok": hit(k) })).collect();
    classes::case_read(&mut *db, me, &g.case, g.score.as_ref().and_then(|s| s["total"].as_i64()).unwrap_or(0) as i32, steps).await?;
    for c in cards(g) { sqlx::query("insert into records (user_id, kind, id, body) values ($1, 'cards', $2, $3) on conflict (user_id, kind, id) do update set body = excluded.body, updated_at = now() where $4").bind(me).bind(c["id"].as_str()).bind(&c).bind(again).execute(&mut *db).await?; }
    sqlx::query("update users set rev = rev + 1 where id = $1").bind(me).execute(db).await?; Ok(())
}
/// Somebody who is not signed in is a visitor here, not a mistake.
pub fn maybe(me: Res<Me>) -> Res<Option<Me>> { match me { Ok(m) => Ok(Some(m)), Err(f) if f.code == "auth" => Ok(None), Err(f) => Err(f) } }

#[derive(Deserialize, Default)] #[serde(deny_unknown_fields, default)] pub struct Start { resume: Option<Uuid>, again: bool, preview: bool }
/// Opens a case, or goes on where this person left it.
pub async fn start(State(app): State<App>, from: From, me: Res<Me>, Path(id): Path<String>, Json(b): Json<Start>) -> Res<Json<Value>> {
    let me = maybe(me)?; if !casedoc::key(&id) { return Err(gone()) }
    if me.is_none() && app.cfg.code.is_some() { return Err(Fail::denied("Strata is open to invited people only for now.")) }
    limit(&app.db, me.as_ref().map_or_else(|| format!("case:{}", from.0), |m| format!("case:{}", m.id)), 120, 10).await?;
    let mut tx = app.db.begin().await?; let who: Option<(String, String)> = if let Some(m) = &me { Some(sqlx::query_as("select role, plan from users where id = $1").bind(m.id).fetch_one(&mut *tx).await?) } else { None };
    if b.preview {
        if !who.as_ref().is_some_and(|w| reviews(&w.0)) { return Err(Fail::denied("Only reviewers can open this.")) }
        let doc: Value = sqlx::query_scalar("select doc from cases where id = $1").bind(&id).fetch_optional(&mut *tx).await?.ok_or_else(gone)?;
        sqlx::query("insert into case_docs (case_id, n, doc, by) values ($1, 0, $2, $3) on conflict (case_id, n) do update set doc = excluded.doc, by = excluded.by, at = now()").bind(&id).bind(doc).bind(me.as_ref().map(|m| m.id)).execute(&mut *tx).await?;
        sqlx::query("delete from attempts where case_id = $1 and n = 0 and user_id = $2").bind(&id).bind(me.as_ref().map(|m| m.id)).execute(&mut *tx).await?;
    } else if let Some(a) = b.resume.filter(|_| !b.again) && let Ok(g) = open(&mut tx, me.as_ref(), a).await && g.case == id { let r = room(&mut tx, &app.cfg, &g).await?; tx.commit().await?; return Ok(Json(r)) }
    let (n, pro, counts): (i32, bool, bool) = if b.preview { (0, false, false) } else { sqlx::query_as("select c.live, coalesce((d.doc->>'pro')::boolean, false), u.id is not null or c.ai is not null from cases c join case_docs d on d.case_id = c.id and d.n = c.live left join users u on u.id = c.signed_by and u.radiologist where c.id = $1 and c.status = 'published'").bind(&id).fetch_optional(&mut *tx).await?.ok_or_else(|| Fail { message: "There is no case at this address. It may have been withdrawn for correction.".into(), ..Fail::missing() })? };
    if pro && !who.as_ref().is_some_and(|w| w.1 != "Free" || reviews(&w.0)) { return Err(Fail::denied("This case is part of Pro.")) }
    let old: Option<Uuid> = if b.preview || b.again { None } else if let Some(m) = &me { sqlx::query_scalar("select id from attempts where user_id = $1 and case_id = $2 and n = $3 and stage <> 'done' and started_at > now() - interval '30 days' order by started_at desc limit 1").bind(m.id).bind(&id).bind(n).fetch_optional(&mut *tx).await? } else { None };
    let a: Uuid = match old { Some(a) => a, None => sqlx::query_scalar("insert into attempts (case_id, n, user_id, counts) values ($1, $2, $3, $4) returning id").bind(&id).bind(n).bind(me.as_ref().map(|m| m.id)).bind(counts).fetch_one(&mut *tx).await? };
    let g = open(&mut tx, me.as_ref(), a).await?; let r = room(&mut tx, &app.cfg, &g).await?; tx.commit().await?; Ok(Json(r))
}
pub async fn read(State(app): State<App>, me: Res<Me>, Path(id): Path<Uuid>) -> Res<Json<Value>> { let me = maybe(me)?; let mut tx = app.db.begin().await?; let g = open(&mut tx, me.as_ref(), id).await?; let r = room(&mut tx, &app.cfg, &g).await?; tx.commit().await?; Ok(Json(r)) }

#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct Look { #[serde(default)] mark: Option<Mark>, /** "I see nothing abnormal" */ #[serde(default)] none: bool, /** the learner asks to be shown */ #[serde(default)] show: bool }
/// Marks one try at finding it. Two tries, then the finding is shown.
pub async fn look(State(app): State<App>, me: Res<Me>, Path(id): Path<Uuid>, Json(b): Json<Look>) -> Res<Json<Value>> {
    let me = maybe(me)?; let mut tx = app.db.begin().await?; let mut g = open(&mut tx, me.as_ref(), id).await?;
    // a repeated request after a lost answer gets the state there is
    if g.stage == "look" {
        let mut say = json!({}); let mut end = b.show;
        if b.none { g.tries += 1; g.found = g.doc.normal; say = json!({ "none": true, "ok": g.found }); end = true }
        else if let Some(m) = b.mark {
            let mm = match g.doc.studies.get(m.study).and_then(|s| s.media.as_deref()) { Some(k) => sqlx::query_scalar::<_, Option<f64>>("select (meta#>>'{mm,0}')::float8 from media where id = $1").bind(k).fetch_optional(&mut *tx).await?.flatten(), None => None };
            let (cfg, doc, at) = (app.cfg.clone(), g.doc.clone(), m.clone()); let (ok, far) = tokio::task::spawn_blocking(move || hits(&cfg, &doc, &at, mm)).await.map_err(|_| Fail::server())??;
            g.tries += 1; g.found = ok; say = json!({ "study": m.study, "f": m.f, "x": m.x, "y": m.y, "ok": ok, "mm": far.map(f64::round) }); if let Some(v) = m.v { say["v"] = json!(v) } end = ok || g.tries >= 2;
        } else if !b.show { return Err(Fail::invalid("Mark the picture first.")) }
        if say.get("ok").is_some() && let Some(l) = g.marks.as_array_mut() { l.push(say) }
        if end { g.stage = "think".into() }
        sqlx::query("update attempts set stage = $2, tries = $3, found = $4, marks = $5 where id = $1").bind(id).bind(&g.stage).bind(g.tries).bind(g.found).bind(&g.marks).execute(&mut *tx).await?;
    }
    let r = room(&mut tx, &app.cfg, &g).await?; tx.commit().await?; Ok(Json(r))
}
/// Takes the answer, as places in the lists that were shown, marks it, and shows the expert's.
pub async fn decide(State(app): State<App>, me: Res<Me>, Path(id): Path<Uuid>, Json(mut b): Json<Answer>) -> Res<Json<Value>> {
    let me = maybe(me)?; let mut tx = app.db.begin().await?; let mut g = open(&mut tx, me.as_ref(), id).await?;
    if g.stage == "look" { return Err(Fail::conflict("Look at the pictures first.")) }
    if g.stage == "think" {
        let d = &g.doc; if b.dx.is_none_or(|i| i >= d.dx.len()) { return Err(Fail::invalid("Pick the diagnosis you would defend.").on("dx")) }
        if !d.next.is_empty() && b.next.is_none_or(|i| i >= d.next.len()) { return Err(Fail::invalid("Pick what you would do next.").on("next")) }
        if b.signs.len() > d.signs.len() || b.signs.iter().any(|i| *i >= d.signs.len()) || b.also.len() > d.dx.len() || b.also.iter().any(|i| *i >= d.dx.len()) || b.text.chars().count() > 4000 || b.text.contains('\0') || b.sure.is_some_and(|s| !(1..=3).contains(&s)) { return Err(Fail::invalid("That answer could not be read. Try again.")) }
        // the learner names places in the order shown; from here on it is the order of the case
        let (signs, dx, next) = (mixed(id, 1, d.signs.len()), mixed(id, 2, d.dx.len()), mixed(id, 3, d.next.len())); b.signs = b.signs.iter().map(|i| signs[*i]).collect(); b.signs.sort_unstable(); b.signs.dedup(); b.also = b.also.iter().map(|i| dx[*i]).collect(); b.dx = b.dx.map(|i| dx[i]); b.next = b.next.filter(|_| !next.is_empty()).map(|i| next[i]);
        let s = score(d, g.tries, g.found, &b);
        g.ended = sqlx::query_scalar("update attempts set stage = 'done', answer = $2, score = $3, ended_at = now() where id = $1 returning (extract(epoch from ended_at) * 1000)::bigint").bind(id).bind(json!(b)).bind(&s).fetch_one(&mut *tx).await?;
        g.stage = "done".into(); g.score = Some(s); g.answer = b; record(&mut tx, &g, true).await?;
    }
    let r = room(&mut tx, &app.cfg, &g).await?; tx.commit().await?; Ok(Json(r))
}
/// The outlines of a case scan, once looking for them is over.
pub async fn labels(State(app): State<App>, me: Res<Me>, Path((id, study)): Path<(Uuid, usize)>) -> Res<Response> {
    let me = maybe(me)?; let mut tx = app.db.begin().await?; let g = open(&mut tx, me.as_ref(), id).await?; tx.commit().await?;
    if g.stage == "look" { return Err(Fail::denied("Look for it first.")) }
    let scan = g.doc.studies.get(study).and_then(|s| s.scan.as_deref()).filter(|s| casedoc::key(s)).ok_or_else(gone)?;
    let b = tokio::fs::read(labels_of(&app.cfg, scan).0.join("lab.bin")).await.map_err(|_| gone())?; Ok(([(header::CONTENT_TYPE, "application/octet-stream")], b).into_response())
}
#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct Claim { ids: Vec<Uuid> }
/// Cases a visitor finished before making an account.
pub async fn claim(State(app): State<App>, me: Me, Json(b): Json<Claim>) -> Res<Json<Value>> {
    if b.ids.len() > 200 { return Err(Fail::invalid("Too much at once.")) }
    let mut tx = app.db.begin().await?; let mut n = 0;
    for id in b.ids { let Ok(g) = open(&mut tx, Some(&me), id).await else { continue }; if g.stage == "done" { record(&mut tx, &g, false).await?; n += 1 } }
    tx.commit().await?; Ok(Json(json!({ "taken": n })))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_mark_is_measured_to_the_outline_and_to_the_label() {
        let p = [[10.0, 10.0], [20.0, 10.0], [20.0, 20.0], [10.0, 20.0]]; assert_eq!(outside(&p, [15.0, 15.0]), 0.0); assert_eq!(outside(&p, [25.0, 15.0]), 5.0); assert!((outside(&p, [23.0, 24.0]) - 5.0).abs() < 1e-9); assert_eq!(outside(&[], [1.0, 1.0]), f64::INFINITY);
        let mut lab = vec![0u8; 1000]; lab[5 + 10 * (5 + 10 * 5)] = 2;
        assert_eq!(nearest(&lab, [10; 3], [2.0; 3], [5.4, 5.0, 5.0], &[2], None), Some(0.0)); assert_eq!(nearest(&lab, [10; 3], [2.0; 3], [2.0, 5.0, 5.0], &[1, 2], None), Some(6.0)); assert_eq!(nearest(&lab, [10; 3], [2.0; 3], [5.0, 5.0, 5.0], &[1], None), None); assert_eq!(nearest(&lab, [10; 3], [2.0; 3], [5.0, 5.0, 5.0], &[2], Some([6, 9])), None); assert_eq!(nearest(&lab, [10; 3], [2.0; 3], [900.0, 5.0, 5.0], &[2], None), None);
    }
    #[test]
    fn a_description_is_read_with_its_noes() {
        let a = |s: &str| vec![s.to_owned()]; assert!(says("There is a left-sided Pleural effusion.", &a("pleural effusion"))); assert!(!says("No pleural effusion", &a("effusion"))); assert!(says("No pleural effusion", &a("no pleural effusion"))); assert!(!says("no evidence of pleural effusion", &a("pleural effusion"))); assert!(says("No fracture. Effusion on the left", &a("effusion"))); assert!(says("consolidations", &a("consolidation"))); assert!(!says("", &a("x"))); assert!(!says("anything", &a("")));
        assert!(says("The heart is not enlarged, both lungs are clear", &a("lungs are clear"))); assert!(says("There is no effusion but consolidation on the left", &a("consolidation")));
        for s in ["No effusion, consolidation or pneumothorax is seen", "There is no effusion, consolidation or pneumothorax", "The heart is normal, no effusion or consolidation is seen"] { assert!(!says(s, &a("consolidation")), "{s}") }
    }
    #[test]
    fn a_case_is_marked_out_of_a_hundred() {
        let c = |ok| casedoc::Choice { ok, ..Default::default() }; let s = |ok| casedoc::Sign { ok, ..Default::default() }; let mut d = Doc { dx: vec![c(true), c(false), c(false)], signs: vec![s(true), s(true), s(false), s(false)], ..Default::default() };
        let t = |d: &Doc, tries, found, a: Answer| score(d, tries, found, &a)["total"].as_i64().unwrap(); let best = Answer { signs: vec![0, 1], dx: Some(0), ..Default::default() };
        assert_eq!(t(&d, 1, true, best.clone()), 100); assert_eq!(t(&d, 2, true, best.clone()), 80); assert_eq!(t(&d, 2, false, Answer { signs: vec![0], dx: Some(1), ..Default::default() }), 15); assert_eq!(t(&d, 1, true, Answer { signs: vec![0, 0, 0], dx: Some(0), ..Default::default() }), 95);
        d.next = vec![c(false), c(true), c(false)]; assert_eq!(t(&d, 1, true, best.clone()), 90); d.signs.clear(); assert_eq!(t(&d, 1, true, Answer { dx: Some(0), next: Some(1), ..Default::default() }), 100);
    }
}

//! Writing cases: a working copy with history, a check of what is missing, and the step that gives learners a new version.
use crate::{App, admin::{self, note}, auth::Me, casedoc::{self, Doc}, content::{bump, reviews}, fail::{Fail, Res}, media};
use axum::{Json, extract::{Path, State}, http::header, response::{IntoResponse, Response}};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

fn gone() -> Fail { Fail { message: "This case is not here any more.".into(), ..Fail::missing() } }
async fn staff(db: &mut PgConnection, me: &Me) -> Res<()> { if reviews(&admin::role(db, me.id).await?) { Ok(()) } else { Err(Fail::denied("Only reviewers can open this.")) } }
/// What stands in the way of showing it, with the uploads looked up.
pub async fn missing(db: &mut PgConnection, d: &Doc) -> Res<Vec<String>> { let ids: Vec<String> = d.studies.iter().filter_map(|s| s.media.clone()).collect(); let ok = media::ready(db, &ids).await?; Ok(casedoc::missing(d, &|m| ok.contains(m))) }

/// Gives learners this wording as a new version. A radiologist who does it signs for it; an AI's check stays only with the words it read.
pub async fn publish(db: &mut PgConnection, id: &str, by: Option<Uuid>, ai: Option<Value>) -> Res<()> {
    let n: i32 = sqlx::query_scalar("select coalesce(max(n), 0) + 1 from case_docs where case_id = $1").bind(id).fetch_one(&mut *db).await?; let same: bool = sqlx::query_scalar("select coalesce((select d.doc = c.doc from cases c join case_docs d on d.case_id = c.id and d.n = c.live where c.id = $1), false)").bind(id).fetch_one(&mut *db).await?;
    sqlx::query("insert into case_docs (case_id, n, doc, by) select id, $2, doc, $3 from cases where id = $1").bind(id).bind(n).bind(by).execute(&mut *db).await?;
    sqlx::query("update cases c set status = 'published', live = $2, at = now(), ai = case when $4::jsonb is not null then $4 when $5 then c.ai end, signed_by = coalesce(u.id, case when $5 then c.signed_by end), signed_at = case when u.id is not null then now() when $5 then c.signed_at end from (select 1) one left join users u on u.id = $3 and u.radiologist where c.id = $1").bind(id).bind(n).bind(by).bind(ai).bind(same).execute(&mut *db).await?;
    media::reopen(&mut *db).await?; bump(db).await
}
/// The old wording goes into the history when somebody else, or a new sitting, changes it.
pub async fn keep(db: &mut PgConnection, id: &str, by: Option<Uuid>, aside: Option<&Value>) -> Res<()> {
    match aside { Some(d) => sqlx::query("insert into case_versions (case_id, ver, user_id, aside, doc) select id, ver, $2, true, $3 from cases where id = $1").bind(id).bind(by).bind(d), None => sqlx::query("insert into case_versions (case_id, ver, user_id, aside, doc) select id, ver, saved_by, false, doc from cases where id = $1").bind(id) }.execute(db).await?; Ok(())
}
async fn line(db: &mut PgConnection, id: &str, by: Uuid, said: bool, text: &str) -> Res<()> { sqlx::query("insert into case_notes (case_id, user_id, said, text) values ($1, $2, $3, $4)").bind(id).bind(by).bind(said).bind(text).execute(db).await?; Ok(()) }

pub async fn list(State(app): State<App>, me: Me) -> Res<Json<Vec<Value>>> {
    let mut db = app.db.acquire().await?; staff(&mut db, &me).await?;
    Ok(Json(sqlx::query_scalar("select jsonb_build_object('id', c.id, 'title', c.doc->'title', 'modality', c.doc->'modality', 'specialty', c.doc->'specialty', 'level', c.doc->'level', 'status', c.status, 'ver', c.ver, 'at', (extract(epoch from greatest(c.saved_at, c.at)) * 1000)::bigint, 'by', coalesce(s.name, 'Strata'), 'changed', c.live is not null and c.doc <> d.doc, 'scan', c.doc#>'{studies,0,scan}', 'media', c.doc#>'{studies,0,media}', 'seal', case when u.id is not null then 'radiologist' when c.ai is not null and c.live is not null then 'ai' end)
        from cases c left join case_docs d on d.case_id = c.id and d.n = c.live left join users u on u.id = c.signed_by and u.radiologist left join users s on s.id = c.saved_by order by greatest(c.saved_at, c.at) desc, c.seq desc limit 2000").fetch_all(&mut *db).await?))
}
#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct New { title: String }
pub async fn create(State(app): State<App>, me: Me, Json(b): Json<New>) -> Res<Json<Value>> {
    let mut tx = app.db.begin().await?; staff(&mut tx, &me).await?; if b.title.trim().is_empty() { return Err(Fail::invalid("Give the case a title.").on("title")) } let doc = casedoc::read(&json!({ "title": b.title.trim(), "level": "Core", "minutes": 5 }))?;
    let slug = b.title.to_lowercase().split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join("-"); let id = format!("{}-{}", if slug.is_empty() { "case" } else { slug[..slug.len().min(40)].trim_end_matches('-') }, &Uuid::new_v4().simple().to_string()[..5]);
    sqlx::query("insert into cases (id, doc, saved_by) values ($1, $2, $3)").bind(&id).bind(json!(doc)).bind(me.id).execute(&mut *tx).await?; line(&mut tx, &id, me.id, false, "Started").await?; note(&mut tx, me.id, "Started a case", b.title.trim(), None).await?; tx.commit().await?; Ok(Json(json!({ "id": id })))
}
pub async fn read(State(app): State<App>, me: Me, Path(id): Path<String>) -> Res<Json<Value>> {
    let mut tx = app.db.begin().await?; staff(&mut tx, &me).await?;
    let mut v: Value = sqlx::query_scalar("select jsonb_build_object('id', c.id, 'status', c.status, 'ver', c.ver, 'doc', c.doc, 'live', c.live, 'changed', c.live is not null and c.doc <> d.doc, 'by', coalesce(s.name, 'Strata'), 'at', (extract(epoch from c.saved_at) * 1000)::bigint, 'seal', case when u.id is not null then jsonb_build_object('by', 'radiologist', 'name', u.name, 'at', (extract(epoch from c.signed_at) * 1000)::bigint) when c.ai is not null and c.live is not null then jsonb_build_object('by', 'ai', 'name', c.ai->'name', 'at', (extract(epoch from (c.ai->>'at')::date) * 1000)::bigint) end, 'notes', coalesce((select jsonb_agg(jsonb_build_object('by', coalesce(w.name, 'Former reviewer'), 'at', (extract(epoch from n.at) * 1000)::bigint, 'said', n.said, 'text', n.text) order by n.n) from case_notes n left join users w on w.id = n.user_id where n.case_id = c.id), '[]'))
        from cases c left join case_docs d on d.case_id = c.id and d.n = c.live left join users u on u.id = c.signed_by and u.radiologist left join users s on s.id = c.saved_by where c.id = $1").bind(&id).fetch_optional(&mut *tx).await?.ok_or_else(gone)?;
    let doc: Doc = casedoc::read(&v["doc"])?; v["missing"] = json!(missing(&mut tx, &doc).await?); v["doc"] = json!(doc); tx.commit().await?; Ok(Json(v))
}
#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct Save { base: i64, doc: Value, #[serde(default)] over: bool }
/// Keeps a working copy. When somebody else saved first, theirs stays and this one is put aside, not lost.
pub async fn save(State(app): State<App>, me: Me, Path(id): Path<String>, Json(b): Json<Save>) -> Res<Json<Value>> {
    let doc = casedoc::read(&b.doc)?; let mut tx = app.db.begin().await?; staff(&mut tx, &me).await?;
    let (ver, by, old, was): (i64, Option<Uuid>, bool, Value) = sqlx::query_as("select ver, saved_by, saved_at < now() - interval '10 minutes', doc from cases where id = $1 for update").bind(&id).fetch_optional(&mut *tx).await?.ok_or_else(gone)?; let new = json!(doc); let lack = missing(&mut tx, &doc).await?;
    if ver != b.base { keep(&mut tx, &id, Some(me.id), Some(&new)).await?; let who: Option<String> = sqlx::query_scalar("select name from users where id = $1").bind(by).fetch_optional(&mut *tx).await?; tx.commit().await?; return Ok(Json(json!({ "ver": ver, "aside": { "by": who.unwrap_or_else(|| "Somebody else".into()) } }))) }
    if new == was { return Ok(Json(json!({ "ver": ver, "missing": lack }))) }
    if by != Some(me.id) || old || b.over { keep(&mut tx, &id, None, None).await?; }
    let ver: i64 = sqlx::query_scalar("update cases set doc = $2, ver = ver + 1, saved_by = $3, saved_at = now() where id = $1 returning ver").bind(&id).bind(&new).bind(me.id).fetch_one(&mut *tx).await?; tx.commit().await?; Ok(Json(json!({ "ver": ver, "missing": lack })))
}
#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct Step { from: String, to: String, base: i64, #[serde(default)] text: String }
/// Draft, review, published, archived. The state, the history line and the log entry come together or not at all.
pub async fn step(State(app): State<App>, me: Me, Path(id): Path<String>, Json(b): Json<Step>) -> Res<Json<Value>> {
    let mut tx = app.db.begin().await?; staff(&mut tx, &me).await?; let (status, ver, doc): (String, i64, Value) = sqlx::query_as("select status, ver, doc from cases where id = $1 for update").bind(&id).fetch_optional(&mut *tx).await?.ok_or_else(gone)?;
    if status != b.from || ver != b.base { return Err(Fail::conflict("Somebody else changed this case in the meantime. Refresh the page to see it.")) }
    if b.text.chars().count() > 2000 || b.text.contains('\0') { return Err(Fail::invalid("A comment can have up to 2,000 characters.")) }
    let said = match (b.from.as_str(), b.to.as_str()) { ("draft", "review") => "Sent for review", ("review", "draft") => "Sent back", ("review", "published") => "Published", ("published", "published") => "Published changes", ("published", "draft") => "Took it down", ("draft" | "review" | "published", "archived") => "Archived", ("archived", "draft") => "Brought back", _ => return Err(Fail::invalid("That step is not possible from here.")) };
    let doc = casedoc::read(&doc)?; if matches!(b.to.as_str(), "review" | "published") && let Some(m) = missing(&mut tx, &doc).await?.first() { return Err(Fail::invalid(m.clone())) }
    if !b.text.trim().is_empty() { line(&mut tx, &id, me.id, true, b.text.trim()).await?; } line(&mut tx, &id, me.id, false, said).await?; note(&mut tx, me.id, &format!("Case: {}", said.to_lowercase()), &doc.title, None).await?;
    if b.to == "published" { publish(&mut tx, &id, Some(me.id), None).await? } else { sqlx::query("update cases set status = $2, live = null, ai = null, signed_by = null, signed_at = null, at = now() where id = $1").bind(&id).bind(&b.to).execute(&mut *tx).await?; if b.from == "published" { media::reopen(&mut tx).await?; bump(&mut tx).await?; } }
    tx.commit().await?; Ok(Json(json!({})))
}
#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct Say { text: String }
pub async fn say(State(app): State<App>, me: Me, Path(id): Path<String>, Json(b): Json<Say>) -> Res<Json<Value>> {
    let mut tx = app.db.begin().await?; staff(&mut tx, &me).await?; if b.text.trim().is_empty() || b.text.chars().count() > 2000 || b.text.contains('\0') { return Err(Fail::invalid("A comment can have up to 2,000 characters.")) } sqlx::query_scalar::<_, i32>("select 1 from cases where id = $1").bind(&id).fetch_optional(&mut *tx).await?.ok_or_else(gone)?;
    line(&mut tx, &id, me.id, true, b.text.trim()).await?; tx.commit().await?; Ok(Json(json!({})))
}
pub async fn versions(State(app): State<App>, me: Me, Path(id): Path<String>) -> Res<Json<Vec<Value>>> {
    let mut db = app.db.acquire().await?; staff(&mut db, &me).await?;
    Ok(Json(sqlx::query_scalar("select jsonb_build_object('id', v.n::text, 'ver', v.ver, 'by', coalesce(u.name, 'Strata'), 'at', (extract(epoch from v.at) * 1000)::bigint, 'aside', v.aside, 'doc', v.doc) from case_versions v left join users u on u.id = v.user_id where v.case_id = $1 order by v.n desc limit 100").bind(id).fetch_all(&mut *db).await?))
}
/// Names and outlines of a case scan, for the person who writes about it. Learners get them only with the answer; atlas scans carry theirs already.
pub async fn scan(State(app): State<App>, me: Me, Path((id, what)): Path<(String, String)>) -> Res<Response> {
    let mut db = app.db.acquire().await?; staff(&mut db, &me).await?; drop(db); if !casedoc::key(&id) { return Err(gone()) }
    let (file, kind) = match what.as_str() { "names" => ("labels.json", "application/json"), "outlines" => ("lab.bin", "application/octet-stream"), _ => return Err(gone()) };
    let b = tokio::fs::read(app.cfg.pack.join("scans").join(&id).join(file)).await.map_err(|_| gone())?; Ok(([(header::CONTENT_TYPE, kind)], b).into_response())
}

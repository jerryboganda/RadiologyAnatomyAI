//! Pictures of cases: uploads by reviewers, the job that prepares them, and handing them out to those who may see them.
use crate::{App, admin, auth::Me, casedoc::{self, LICENCES}, content::reviews, convert::{self, Edit}, fail::{Fail, Res}};
use axum::{Json, body::Bytes, extract::{Path, Query, State}, http::header, response::{IntoResponse, Response}};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::PgConnection;
use std::{collections::HashSet, path::PathBuf, time::Duration};
use uuid::Uuid;

/// Where a picture comes from. Without an author and a licence nobody but reviewers sees it.
#[derive(Deserialize, Serialize, Default)] #[serde(deny_unknown_fields, default)] pub struct Source { pub title: String, pub author: String, pub url: String, pub licence: String, pub note: String, pub checked: String }
impl Source {
    pub fn whole(&self) -> bool { !self.author.trim().is_empty() && LICENCES.contains(&self.licence.as_str()) && (!self.url.is_empty() || matches!(self.licence.as_str(), "Own work" | "Written permission")) }
    fn fits(&self) -> bool { [&self.title, &self.author, &self.note].iter().all(|s| s.chars().count() <= 300 && !s.chars().any(char::is_control)) && (self.licence.is_empty() || LICENCES.contains(&self.licence.as_str())) && (self.url.is_empty() || (self.url.starts_with("https://") && self.url.len() <= 500 && !self.url.chars().any(char::is_whitespace))) }
}
/// Which of these pictures are prepared and may be shown, licence included.
pub async fn ready(db: &mut PgConnection, ids: &[String]) -> Res<HashSet<String>> { let l: Vec<(String, Value)> = sqlx::query_as("select id, source from media where id = any($1) and state = 'ready'").bind(ids).fetch_all(db).await?; Ok(l.into_iter().filter(|(_, s)| Source::deserialize(s).is_ok_and(|s| s.whole())).map(|x| x.0).collect()) }
/// Who may fetch a picture follows from the published cases it is in. Anatomy questions use theirs without a case.
pub async fn reopen(db: &mut PgConnection) -> Res<()> {
    sqlx::query("with shown as (select s->>'media' id, bool_or(not coalesce((d.doc->>'pro')::boolean, false)) free from cases c join case_docs d on d.case_id = c.id and d.n = c.live cross join jsonb_array_elements(d.doc->'studies') s where c.status = 'published' and s ? 'media' group by 1), now_open as (select m.id, case when m.spot then 'all' when s.id is null then 'no' when s.free then 'all' else 'pro' end o from media m left join shown s on s.id = m.id) update media m set open = n.o from now_open n where n.id = m.id and m.open <> n.o").execute(db).await?; Ok(())
}
async fn staff(app: &App, me: &Me) -> Res<()> { if reviews(&admin::role(&mut *app.db.acquire().await?, me.id).await?) { Ok(()) } else { Err(Fail::denied("Only reviewers can open this.")) } }
fn gone() -> Fail { Fail { message: "This picture is not here any more.".into(), ..Fail::missing() } }
const ROW: &str = "select jsonb_build_object('id', m.id, 'name', m.name, 'state', m.state, 'why', m.why, 'edit', m.edit, 'meta', m.meta, 'source', m.source, 'files', m.files, 'bytes', m.bytes, 'pack', m.pack, 'by', coalesce(u.name, 'Strata'), 'at', (extract(epoch from m.at) * 1000)::bigint) from media m left join users u on u.id = m.owner";

pub async fn list(State(app): State<App>, me: Me) -> Res<Json<Vec<Value>>> { staff(&app, &me).await?; Ok(Json(sqlx::query_scalar(sqlx::AssertSqlSafe(format!("{ROW} order by m.at desc limit 500"))).fetch_all(&app.db).await?)) }
pub async fn read(State(app): State<App>, me: Me, Path(id): Path<String>) -> Res<Json<Value>> { staff(&app, &me).await?; Ok(Json(sqlx::query_scalar(sqlx::AssertSqlSafe(format!("{ROW} where m.id = $1"))).bind(id).fetch_optional(&app.db).await?.ok_or_else(gone)?)) }

#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct New { name: String }
pub async fn create(State(app): State<App>, me: Me, Json(b): Json<New>) -> Res<Json<Value>> {
    staff(&app, &me).await?; let name = b.name.trim(); if name.is_empty() || name.chars().count() > 160 || name.chars().any(char::is_control) { return Err(Fail::invalid("Give the picture a name.").on("name")) }
    let id = format!("m-{}", &Uuid::new_v4().simple().to_string()[..12]); sqlx::query("insert into media (id, owner, name) values ($1, $2, $3)").bind(&id).bind(me.id).bind(name).execute(&app.db).await?; Ok(Json(json!({ "id": id })))
}
#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct Change { #[serde(default)] name: Option<String>, #[serde(default)] source: Option<Source>, #[serde(default)] edit: Option<Edit> }
/// Name, source and licence, or another crop, which prepares the picture again from the original.
pub async fn change(State(app): State<App>, me: Me, Path(id): Path<String>, Json(b): Json<Change>) -> Res<Json<Value>> {
    staff(&app, &me).await?; let mut tx = app.db.begin().await?; let (state, pack, open): (String, bool, String) = sqlx::query_as("select state, pack, open from media where id = $1 for update").bind(&id).fetch_optional(&mut *tx).await?.ok_or_else(gone)?;
    if pack { return Err(Fail::denied("This picture ships with Strata and cannot be changed here.")) }
    if let Some(n) = b.name { let n = n.trim(); if n.is_empty() || n.chars().count() > 160 || n.chars().any(char::is_control) { return Err(Fail::invalid("Give the picture a name.").on("name")) } sqlx::query("update media set name = $2 where id = $1").bind(&id).bind(n).execute(&mut *tx).await?; }
    if let Some(mut s) = b.source {
        if !s.fits() { return Err(Fail::invalid("The source needs plain text, a link that starts with https://, and a licence from the list.")) }
        if open != "no" && !s.whole() { return Err(Fail::invalid("Learners see this picture, so its author, address and licence have to stay.")) }
        s.checked = sqlx::query_scalar("select to_char(now(), 'YYYY-MM-DD')").fetch_one(&mut *tx).await?; sqlx::query("update media set source = $2 where id = $1").bind(&id).bind(json!(s)).execute(&mut *tx).await?;
    }
    if let Some(e) = b.edit { if state != "ready" && state != "failed" { return Err(Fail::conflict("The picture is still being prepared.")) }
    if open != "no" { return Err(Fail::conflict("Learners see this picture. Take its case down before you crop it, because marked findings would move.")) } sqlx::query("update media set edit = $2, state = 'waiting', why = '' where id = $1").bind(&id).bind(json!(e)).execute(&mut *tx).await?; }
    tx.commit().await?; app.cfg.bell.notify_one(); Ok(Json(json!({})))
}
#[derive(Deserialize)] pub struct Nth { n: usize }
pub const FILE: usize = 96 << 20; const ALL: i64 = 2 << 30;
/// One file of an upload, as it is. The type is read from the file itself, and originals are never handed out.
pub async fn upload(State(app): State<App>, me: Me, Path(id): Path<String>, Query(q): Query<Nth>, b: Bytes) -> Res<Json<Value>> {
    staff(&app, &me).await?; if convert::kind(&b).is_none() { return Err(Fail::invalid("Strata can read DICOM, PNG, JPEG and WebP files.")) }
    if q.n >= convert::FRAMES { return Err(Fail::invalid(format!("A series can have up to {} files.", convert::FRAMES))) }
    let n = sqlx::query("update media set bytes = bytes + $2, files = files + 1 where id = $1 and state = 'filling' and not pack and bytes + $2 <= $3").bind(&id).bind(b.len() as i64).bind(ALL).execute(&app.db).await?.rows_affected(); if n == 0 { return Err(Fail::conflict("This upload is closed or larger than 2 GB. Start a new one.")) }
    let d = app.cfg.files.join("original").join(&id); let save = async { tokio::fs::create_dir_all(&d).await?; tokio::fs::write(d.join(format!("{:05}", q.n)), &b).await }; save.await.map_err(|e| { tracing::error!(error = %e, "upload"); Fail::server() })?; Ok(Json(json!({ "bytes": b.len() })))
}
pub async fn finish(State(app): State<App>, me: Me, Path(id): Path<String>) -> Res<Json<Value>> {
    staff(&app, &me).await?; let n = sqlx::query("update media set state = 'waiting' where id = $1 and state = 'filling' and files > 0").bind(&id).execute(&app.db).await?.rows_affected(); if n == 0 { return Err(Fail::conflict("There is nothing to prepare yet.")) } app.cfg.bell.notify_one(); Ok(Json(json!({})))
}
/// An upload no case uses can go, with its original.
pub async fn remove(State(app): State<App>, me: Me, Path(id): Path<String>) -> Res<Json<Value>> {
    staff(&app, &me).await?; let used: bool = sqlx::query_scalar("select exists (select 1 from cases where doc->'studies' @> jsonb_build_array(jsonb_build_object('media', $1::text))) or exists (select 1 from case_docs where doc->'studies' @> jsonb_build_array(jsonb_build_object('media', $1::text)))").bind(&id).fetch_one(&app.db).await?; if used { return Err(Fail::conflict("A case uses this picture.")) }
    let n = sqlx::query("delete from media where id = $1 and not pack and state <> 'working'").bind(&id).execute(&app.db).await?.rows_affected(); if n == 0 { return Err(gone()) }
    for k in ["original", "media"] { let _ = tokio::fs::remove_dir_all(app.cfg.files.join(k).join(&id)).await; } Ok(Json(json!({})))
}

/// Prepares the picture that has waited longest. False when there is none.
pub async fn step(app: &App) -> Res<bool> {
    let next: Option<(String, Value)> = sqlx::query_as("update media set state = 'working' where id = (select id from media where state = 'waiting' order by at limit 1 for update skip locked) returning id, edit").fetch_optional(&app.db).await?; let Some((id, edit)) = next else { return Ok(false) };
    let (from, new, to) = (app.cfg.files.join("original").join(&id), app.cfg.files.join("media").join(format!("{id}.new")), app.cfg.files.join("media").join(&id)); let edit: Edit = serde_json::from_value(edit).unwrap_or_default();
    let done = tokio::task::spawn_blocking(move || { let _ = std::fs::remove_dir_all(&new); let mut m = convert::prepare(&from, &new, &edit)?; let _ = std::fs::remove_dir_all(&to); std::fs::rename(&new, &to).map_err(|e| { tracing::error!(error = %e, "media"); "The disk did not take the picture. Try again.".to_owned() })?; m["rev"] = json!(Uuid::new_v4().simple().to_string()[..8]); Ok::<Value, String>(m) }).await.unwrap_or_else(|e| { tracing::error!(error = %e, "convert"); Err("One of the files is damaged or in a form Strata cannot read.".into()) });
    match done { Ok(m) => sqlx::query("update media set state = 'ready', why = '', meta = $2 where id = $1").bind(&id).bind(m), Err(w) => sqlx::query("update media set state = 'failed', why = $2 where id = $1").bind(&id).bind(w) }.execute(&app.db).await?; Ok(true)
}
/// Runs next to the server, one picture at a time, so that a large upload does not slow anybody down.
pub async fn work(app: App) {
    if let Err(e) = sqlx::query("update media set state = 'waiting' where state = 'working'").execute(&app.db).await { tracing::warn!(error = %e, "media") }
    loop { if !matches!(step(&app).await, Ok(true)) { tokio::select! { () = app.cfg.bell.notified() => {}, () = tokio::time::sleep(Duration::from_secs(60)) => {} } } }
}

/// What a picture is, for a viewer that knows only its name. The source stays out of it, because it often says what there is to see.
async fn about(app: &App, id: &str) -> Res<Value> { Ok(sqlx::query_scalar("select meta from media where id = $1").bind(id).fetch_one(&app.db).await?) }
/// One prepared file. Pictures of published cases are for everybody, or for people on a paid plan; the rest is for reviewers.
pub async fn file(State(app): State<App>, me: Res<Me>, Path((id, name)): Path<(String, String)>) -> Res<Response> {
    let ext = name.rsplit_once('.').filter(|(a, _)| *a == "t" || (a.starts_with('f') && a.len() <= 5 && a.len() > 1 && a[1..].bytes().all(|b| b.is_ascii_digit()))).map(|x| x.1); let kind = match ext { _ if name == "about" => "application/json", Some("webp") => "image/webp", Some("jpg") => "image/jpeg", Some("gz") => "application/octet-stream", _ => return Err(gone()) };
    if !casedoc::key(&id) { return Err(gone()) } let (pack, open): (bool, String) = sqlx::query_as("select pack, open from media where id = $1 and state = 'ready'").bind(&id).fetch_optional(&app.db).await?.ok_or_else(gone)?;
    if open != "all" { let (role, plan): (String, String) = sqlx::query_as("select role, plan from users where id = $1").bind(me.map_err(|_| gone())?.id).fetch_one(&app.db).await?; if !reviews(&role) && (open == "no" || plan == "Free") { return Err(gone()) } }
    if name == "about" { return Ok(Json(about(&app, &id).await?).into_response()) }
    let dir: PathBuf = if pack { app.cfg.pack.join("media") } else { app.cfg.files.join("media") }; let b = tokio::fs::read(dir.join(&id).join(&name)).await.map_err(|_| gone())?;
    Ok(([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, if open == "all" { "public, max-age=604800" } else { "private, max-age=3600" })], b).into_response())
}

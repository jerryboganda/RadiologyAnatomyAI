//! Mistakes people find, and questions they have. They are answered here, because an account may be the only way to reach somebody.
use crate::{App, admin::{self, note}, auth::{self, From, Me, limit}, cases::maybe, classes::tell, content::reviews, fail::{Fail, Res}};
use axum::{Json, extract::{Path, State}, http::StatusCode};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

/// `about` is the item, such as `case-cxr-001`, or `help` for a question. `mail` is for somebody who cannot sign in.
#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct New { about: String, title: String, href: String, text: String, #[serde(default)] mail: String }
fn key(s: &str) -> bool { (1..=120).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') }
fn words(s: &str, max: usize) -> bool { s.chars().count() <= max && !s.chars().any(|c| c.is_control() && c != '\n') }
pub async fn send(State(app): State<App>, from: From, me: Res<Me>, Json(b): Json<New>) -> Res<StatusCode> {
    let me = maybe(me)?; let text = b.text.trim();
    if !key(&b.about) || !words(&b.title, 200) || !b.href.starts_with('/') || b.href.starts_with("//") || !words(&b.href, 300) { return Err(Fail::invalid("That could not be sent. Refresh the page and try again.")) }
    if text.chars().count() < 5 || !words(text, 2000) { return Err(Fail::invalid("Say what is wrong, in a sentence or two.").on("text")) }
    let mail = if me.is_none() && !b.mail.trim().is_empty() { auth::address(&b.mail)? } else { String::new() };
    if me.is_none() && b.about == "help" && mail.is_empty() { return Err(Fail::invalid("Enter an address we can answer to.").on("mail")) }
    limit(&app.db, me.as_ref().map_or_else(|| format!("said:{}", from.0), |m| format!("said:{}", m.id)), 20, 60).await?;
    sqlx::query("insert into reports (id, user_id, mail, about, title, href, said) values ($1, $2, $3, $4, $5, $6, $7)").bind(Uuid::now_v7()).bind(me.map(|m| m.id)).bind(mail).bind(&b.about).bind(b.title.trim()).bind(&b.href).bind(text).execute(&app.db).await?;
    Ok(StatusCode::CREATED)
}
/// Questions about an account are for administrators; mistakes are for everybody who reviews.
pub async fn list(State(app): State<App>, me: Me) -> Res<Json<Value>> {
    let mut db = app.db.acquire().await?; let role = admin::role(&mut db, me.id).await?; if !reviews(&role) { return Err(Fail::denied("Only reviewers can open this.")) }
    Ok(Json(sqlx::query_scalar("select coalesce(jsonb_agg(x.v), '[]') from (select jsonb_build_object('id', r.id, 'about', r.about, 'title', r.title, 'href', r.href, 'text', r.said, 'at', (extract(epoch from r.at) * 1000)::bigint, 'by', coalesce(u.name, 'A visitor'), 'member', u.id is not null, 'mail', case when $1 then coalesce(u.email, r.mail) else '' end, 'done', r.done_at is not null, 'answer', r.answer, 'closer', coalesce(d.name, '')) v
        from reports r left join users u on u.id = r.user_id left join users d on d.id = r.done_by where $1 or r.about <> 'help' order by r.done_at is not null, r.at desc limit 1000) x").bind(role == "admin").fetch_one(&mut *db).await?))
}
#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct Close { answer: String }
/// Closes a report. Words written with it reach the person as a notice.
pub async fn close(State(app): State<App>, me: Me, Path(id): Path<Uuid>, Json(b): Json<Close>) -> Res<StatusCode> {
    let mut tx = app.db.begin().await?; let role = admin::role(&mut tx, me.id).await?; if !reviews(&role) { return Err(Fail::denied("Only reviewers can do this.")) }
    let answer = b.answer.trim(); if !words(answer, 1000) { return Err(Fail::invalid("Keep the answer under 1,000 characters.").on("answer")) }
    let (who, title): (Option<Uuid>, String) = sqlx::query_as("update reports set done_at = now(), done_by = $2, answer = $3 where id = $1 and done_at is null and ($4 or about <> 'help') returning user_id, title").bind(id).bind(me.id).bind(answer).bind(role == "admin").fetch_optional(&mut *tx).await?.ok_or_else(|| Fail::conflict("Somebody else has closed this already."))?;
    if let Some(w) = who.filter(|_| !answer.is_empty()) { tell(&mut tx, w, &format!("Answer: {title}"), answer, "/account/notifications").await?; sqlx::query("update users set rev = rev + 1 where id = $1").bind(w).execute(&mut *tx).await?; }
    note(&mut tx, me.id, "Closed a report", &title, None).await?; tx.commit().await?; Ok(StatusCode::NO_CONTENT)
}

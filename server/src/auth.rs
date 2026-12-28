//! Accounts and sign-in: hashed passwords, random tokens in a cookie scripts cannot read, limits on guessing.
use crate::{App, content, fail::{Fail, Res}, shape, state};
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use axum::{Json, extract::{ConnectInfo, FromRequestParts, State}, http::{HeaderMap, HeaderValue, StatusCode, header, request::Parts}, response::{IntoResponse, Response}};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use sqlx::{PgConnection, PgPool};
use std::{net::SocketAddr, sync::LazyLock};
use uuid::Uuid;

const COOKIE: &str = "strata_sid";
const DAYS: i32 = 30;

/// The person behind a request. Handlers that take this cannot run for anybody else.
pub struct Me { pub id: Uuid, pub token: Vec<u8> }
impl FromRequestParts<App> for Me {
    type Rejection = Fail;
    async fn from_request_parts(p: &mut Parts, app: &App) -> Res<Self> {
        let token = digest(cookie(&p.headers).ok_or_else(Fail::auth)?);
        let (id, stale): (Uuid, bool) = sqlx::query_as("select u.id, l.seen_at < now() - interval '1 hour' from logins l join users u on u.id = l.user_id where l.token_hash = $1 and l.expires_at > now() and u.status = 'active'")
            .bind(&token).fetch_optional(&app.db).await?.ok_or_else(Fail::auth)?;
        // a tab still showing somebody who signed out must not write into the next person's account
        if p.headers.get("x-strata-user").is_some_and(|v| v.as_bytes() != id.to_string().as_bytes()) { return Err(Fail::auth()) }
        if stale {
            sqlx::query("update logins set seen_at = now(), expires_at = now() + make_interval(days => $2) where token_hash = $1").bind(&token).bind(DAYS).execute(&app.db).await?;
            sqlx::query("update users set seen_at = now() where id = $1").bind(id).execute(&app.db).await?;
        }
        Ok(Me { id, token })
    }
}
/// Where the request came from, for limits. Behind a proxy the address it reports is used only when told to.
pub struct From(pub String);
impl FromRequestParts<App> for From {
    type Rejection = Fail;
    async fn from_request_parts(p: &mut Parts, app: &App) -> Res<Self> {
        let told = app.cfg.behind_proxy.then(|| p.headers.get("x-forwarded-for")?.to_str().ok()?.rsplit(',').next().map(|s| s.trim().to_owned())).flatten();
        Ok(From(told.or_else(|| p.extensions.get::<ConnectInfo<SocketAddr>>().map(|c| c.0.ip().to_string())).unwrap_or_else(|| "local".into())))
    }
}

fn cookie(h: &HeaderMap) -> Option<&str> { h.get_all(header::COOKIE).iter().filter_map(|v| v.to_str().ok()).flat_map(|v| v.split(';')).find_map(|c| c.trim().strip_prefix(COOKIE)?.strip_prefix('=')) }
fn digest(s: &str) -> Vec<u8> { Sha256::digest(s.as_bytes()).to_vec() }
fn token() -> String { rand::random::<[u8; 32]>().iter().map(|b| format!("{b:02x}")).collect() }

async fn hash(pass: String) -> Res<String> {
    tokio::task::spawn_blocking(move || Argon2::default().hash_password(pass.as_bytes()).map(|h| h.to_string())).await.ok().and_then(Result::ok).ok_or_else(Fail::server)
}
/// Compared even when nobody has the address, so the answer takes as long either way.
static NOBODY: LazyLock<String> = LazyLock::new(|| Argon2::default().hash_password(b"nobody has this password").map(|h| h.to_string()).unwrap_or_default());
async fn matches(pass: String, hash: Option<String>) -> bool {
    tokio::task::spawn_blocking(move || {
        let real = hash.is_some(); let h = hash.unwrap_or_else(|| NOBODY.clone());
        PasswordHash::new(&h).is_ok_and(|p| Argon2::default().verify_password(pass.as_bytes(), &p).is_ok()) && real
    }).await.unwrap_or(false)
}
pub async fn limit(db: &PgPool, key: String, max: i32, minutes: i32) -> Res<()> {
    let n: i32 = sqlx::query_scalar("insert into throttle as t (key, n, ends) values ($1, 1, now() + make_interval(mins => $2)) on conflict (key) do update set n = case when t.ends < now() then 1 else t.n + 1 end, ends = case when t.ends < now() then excluded.ends else t.ends end returning n")
        .bind(key).bind(minutes).fetch_one(db).await?;
    if n > max { Err(Fail::busy()) } else { Ok(()) }
}
fn set_cookie(app: &App, value: &str, age: i64) -> Res<HeaderValue> {
    HeaderValue::from_str(&format!("{COOKIE}={value}; Path=/; HttpOnly; SameSite=Lax; Max-Age={age}{}", if app.cfg.secure { "; Secure" } else { "" })).map_err(|_| Fail::server())
}
async fn welcome(app: &App, id: Uuid, status: StatusCode) -> Res<Response> {
    let t = token();
    sqlx::query("insert into logins (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(days => $3))").bind(digest(&t)).bind(id).bind(DAYS).execute(&app.db).await?;
    sqlx::query("update users set seen_at = now() where id = $1").bind(id).execute(&app.db).await?;
    let body = state::load(app, id, None).await?;
    Ok((status, [(header::SET_COOKIE, set_cookie(app, &t, i64::from(DAYS) * 86_400)?)], Json(body)).into_response())
}
fn password(p: &str) -> Res<()> {
    let n = p.chars().count();
    if n < 10 { return Err(Fail::invalid(format!("Use at least 10 characters. You have {n}.")).on("pass")) }
    if n > 200 { return Err(Fail::invalid("Use at most 200 characters.").on("pass")) }
    Ok(())
}
pub fn address(m: &str) -> Res<String> { let m = m.trim(); if shape::email(m) { Ok(m.to_owned()) } else { Err(Fail::invalid("This address is missing something, such as the part after @.").on("mail")) } }

#[derive(Deserialize)] pub struct New { name: String, mail: String, pass: String, #[serde(default)] code: String }
pub async fn sign_up(State(app): State<App>, From(ip): From, Json(b): Json<New>) -> Res<Response> {
    if !shape::name(&b.name) { return Err(Fail::invalid("Enter your name.").on("name")) }
    let mail = address(&b.mail)?; password(&b.pass)?;
    limit(&app.db, format!("up:{ip}"), 20, 60).await?;
    if app.cfg.code.as_ref().is_some_and(|c| !c.trim().eq_ignore_ascii_case(b.code.trim())) { return Err(Fail::invalid(if b.code.trim().is_empty() { "Strata is open to invited people for now. Enter your invitation code." } else { "This invitation code is not right." }).on("code")) }
    let (id, h) = (Uuid::now_v7(), hash(b.pass).await?);
    let made = sqlx::query("insert into users (id, email, name, pass_hash, study, prefs) values ($1, $2, $3, $4, jsonb_set($5, '{exam}', to_jsonb(to_char(now() + interval '60 days', 'YYYY-MM-DD'))), $6) on conflict do nothing").bind(id).bind(&mail).bind(b.name.trim()).bind(h).bind(state::new_study()).bind(state::new_prefs()).execute(&app.db).await?;
    if made.rows_affected() == 0 { return Err(Fail::conflict("There is already an account with this address. Sign in instead.").on("mail")) }
    welcome(&app, id, StatusCode::CREATED).await
}

#[derive(Deserialize)] pub struct Known { mail: String, pass: String }
pub async fn sign_in(State(app): State<App>, From(ip): From, Json(b): Json<Known>) -> Res<Response> {
    let mail = b.mail.trim().to_lowercase();
    if mail.len() > 254 || b.pass.len() > 2000 { return Err(Fail::invalid("That email and password do not match.")) }
    let pair = format!("in:{ip}:{mail}");
    limit(&app.db, format!("in:{ip}"), 100, 15).await?; limit(&app.db, format!("in:*:{mail}"), 100, 15).await?; limit(&app.db, pair.clone(), 10, 15).await?;
    let row: Option<(Uuid, String, String)> = sqlx::query_as("select id, pass_hash, status from users where lower(email) = $1").bind(&mail).fetch_optional(&app.db).await?;
    // somebody invited has no password yet, and that must not show in how long this takes
    let ok = matches(b.pass, row.as_ref().map(|r| r.1.clone()).filter(|h| !h.is_empty())).await;
    let Some((id, _, status)) = row.filter(|_| ok) else { return Err(Fail::invalid("That email and password do not match.")) };
    if status == "suspended" { return Err(Fail::denied("This account is suspended.")) }
    sqlx::query("delete from throttle where key = $1").bind(pair).execute(&app.db).await?;
    welcome(&app, id, StatusCode::OK).await
}

pub async fn sign_out(State(app): State<App>, h: HeaderMap) -> Res<Response> {
    if let Some(t) = cookie(&h) { sqlx::query("delete from logins where token_hash = $1").bind(digest(t)).execute(&app.db).await?; }
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, set_cookie(&app, "", 0)?)]).into_response())
}

#[derive(Deserialize)] pub struct Swap { old: String, now: String }
/// A new password signs out every other device.
pub async fn change_password(State(app): State<App>, me: Me, Json(b): Json<Swap>) -> Res<StatusCode> {
    limit(&app.db, format!("pw:{}", me.id), 10, 15).await?;
    let old: String = sqlx::query_scalar("select pass_hash from users where id = $1").bind(me.id).fetch_one(&app.db).await?;
    if !matches(b.old, Some(old)).await { return Err(Fail::invalid("This is not your password now.").on("old")) }
    password(&b.now).map_err(|f| f.on("now"))?;
    let h = hash(b.now).await?; let mut tx = app.db.begin().await?;
    sqlx::query("update users set pass_hash = $2 where id = $1").bind(me.id).bind(h).execute(&mut *tx).await?;
    sqlx::query("delete from logins where user_id = $1 and token_hash <> $2").bind(me.id).bind(&me.token).execute(&mut *tx).await?;
    sqlx::query("delete from resets where user_id = $1").bind(me.id).execute(&mut *tx).await?;
    tx.commit().await?; Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)] pub struct Move { mail: String, pass: String }
/// The address decides who can reset the password, so an open tab alone is not enough to change it.
pub async fn change_email(State(app): State<App>, me: Me, Json(b): Json<Move>) -> Res<StatusCode> {
    let mail = address(&b.mail)?; limit(&app.db, format!("pw:{}", me.id), 10, 15).await?;
    let (old, was): (String, String) = sqlx::query_as("select pass_hash, email from users where id = $1").bind(me.id).fetch_one(&app.db).await?;
    if !matches(b.pass, Some(old)).await { return Err(Fail::invalid("This is not your password now.").on("pass")) }
    let mut tx = app.db.begin().await?;
    if let Err(e) = sqlx::query("update users set email = $2, rev = rev + 1 where id = $1").bind(me.id).bind(&mail).execute(&mut *tx).await {
        return Err(if e.as_database_error().is_some_and(|d| d.is_unique_violation()) { Fail::conflict("Another account already uses this address.").on("mail") } else { e.into() })
    }
    sqlx::query("delete from resets where user_id = $1").bind(me.id).execute(&mut *tx).await?;
    tx.commit().await?;
    crate::mail::queue(&app, &was, "Your Strata address was changed", &format!("Your Strata account now uses {mail}.\n\nIf this was not you, reply to this message.\n")).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)] pub struct Forgot { mail: String }
/// Always the same answer, so nobody can find out who has an account.
pub async fn forgot(State(app): State<App>, From(ip): From, Json(b): Json<Forgot>) -> Res<StatusCode> {
    let mail = address(&b.mail)?;
    // never promise a message that cannot leave
    if app.cfg.mail_dir.is_none() { return Err(Fail::invalid("Strata cannot send email yet, so a password cannot be reset this way. Write to us and we send you a link.")) }
    limit(&app.db, format!("forgot:{ip}"), 20, 60).await?;
    if limit(&app.db, format!("forgot:*:{}", mail.to_lowercase()), 5, 60).await.is_err() { return Ok(StatusCode::NO_CONTENT) }
    if let Some((id, to, name)) = sqlx::query_as::<_, (Uuid, String, String)>("select id, email, name from users where lower(email) = lower($1) and status = 'active'").bind(&mail).fetch_optional(&app.db).await? {
        let t = token();
        sqlx::query("insert into resets (token_hash, user_id, expires_at) values ($1, $2, now() + interval '1 hour')").bind(digest(&t)).bind(id).execute(&app.db).await?;
        crate::mail::queue(&app, &to, "Set a new Strata password", &format!("Hello {name},\n\nOpen this link within one hour to set a new password:\n{}/signin#reset={t}\n\nIf you did not ask for this, you can ignore it. Your password stays as it is.\n", app.cfg.origin)).await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

/// A link an administrator hands over: for an invited person a week long, for a lost password one day. Making a new one ends the old one.
pub async fn way_in(db: &mut PgConnection, app: &App, id: Uuid, new: bool) -> Res<String> {
    let t = token(); sqlx::query("delete from resets where user_id = $1").bind(id).execute(&mut *db).await?;
    sqlx::query("insert into resets (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(days => $3))").bind(digest(&t)).bind(id).bind(if new { 7 } else { 1 }).execute(db).await?;
    Ok(format!("{}/signin{}#reset={t}", app.cfg.origin, if new { "?welcome=1" } else { "" }))
}

#[derive(Deserialize)] pub struct Fresh { token: String, pass: String }
pub async fn reset(State(app): State<App>, From(ip): From, Json(b): Json<Fresh>) -> Res<Response> {
    password(&b.pass)?; limit(&app.db, format!("reset:{ip}"), 30, 60).await?;
    let h = hash(b.pass).await?; let mut tx = app.db.begin().await?;
    let id: Uuid = sqlx::query_scalar("delete from resets where token_hash = $1 and expires_at > now() returning user_id").bind(digest(&b.token)).fetch_optional(&mut *tx).await?
        .ok_or_else(|| Fail::invalid("This link has expired or was already used. Ask for a new one."))?;
    sqlx::query("update users set pass_hash = $2, status = case when status = 'invited' then 'active' else status end where id = $1").bind(id).bind(h).execute(&mut *tx).await?;
    sqlx::query("delete from logins where user_id = $1").bind(id).execute(&mut *tx).await?;
    sqlx::query("delete from resets where user_id = $1").bind(id).execute(&mut *tx).await?;
    tx.commit().await?; welcome(&app, id, StatusCode::OK).await
}

#[derive(Deserialize)] pub struct Sure { confirm: String }
/// Removes the account and, through the table rules, everything that belongs to it.
pub async fn delete(State(app): State<App>, me: Me, Json(b): Json<Sure>) -> Res<Response> {
    if b.confirm != "delete" { return Err(Fail::invalid("Type delete to confirm.")) }
    let mut tx = app.db.begin().await?; content::signer(&mut tx, me.id).await?;
    sqlx::query("with gone as (delete from users where id = $1 returning email) delete from outbox where lower(to_addr) in (select lower(email) from gone)").bind(me.id).execute(&mut *tx).await?; tx.commit().await?;
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, set_cookie(&app, "", 0)?)]).into_response())
}

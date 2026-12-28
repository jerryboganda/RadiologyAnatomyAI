//! People, their roles and plans, and the log nobody can edit.
use crate::{App, auth::{self, Me}, classes::teaches, content::{bump, reviews}, fail::{Fail, Res}, shape, state};
use axum::{Json, extract::State};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

pub async fn role(db: &mut PgConnection, id: Uuid) -> Res<String> { Ok(sqlx::query_scalar("select role from users where id = $1").bind(id).fetch_one(db).await?) }
async fn only_admin(db: &mut PgConnection, id: Uuid) -> Res<()> { if role(db, id).await? == "admin" { Ok(()) } else { Err(Fail::denied("Only administrators can open this.")) } }
/// One line in the log, written in the same step as the change it is about.
pub async fn note(db: &mut PgConnection, me: Uuid, action: &str, target: &str, person: Option<Uuid>) -> Res<()> {
    sqlx::query("insert into audit (user_id, action, target, person) values ($1, $2, $3, $4)").bind(me).bind(action).bind(target).bind(person).execute(db).await?; Ok(())
}
fn known(r: &str) -> bool { r == "learner" || r == "reviewer" || teaches(r) || reviews(r) }

#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Edit { #[serde(default)] role: Option<String>, #[serde(default)] plan: Option<String>, #[serde(default)] status: Option<String>, #[serde(default)] radiologist: Option<bool> }
/// An administrator changes somebody else. Nobody changes their own account, so the last administrator cannot be lost by accident.
pub async fn edit(db: &mut PgConnection, me: Uuid, id: &str, v: &Value) -> Res<()> {
    let bad = || Fail::invalid("That could not be saved. Refresh the page and try again."); let e: Edit = serde_json::from_value(v.clone()).map_err(|_| bad())?; let who = Uuid::parse_str(id).map_err(|_| bad())?;
    if who == me { return Err(Fail::denied("Your own account stays as it is.")) }
    let (role, plan, status): (String, String, String) = sqlx::query_as("select role, plan, status from users where id = $1 for no key update").bind(who).fetch_optional(&mut *db).await?.ok_or_else(|| Fail::conflict("This account no longer exists."))?;
    if let Some(r) = e.role.filter(|r| *r != role) {
        if !known(&r) { return Err(bad()) }
        // staff have no study plan to set up first
        sqlx::query("update users set role = $2, onboarded = onboarded or $2 <> 'learner', radiologist = radiologist and $3 where id = $1").bind(who).bind(&r).bind(reviews(&r)).execute(&mut *db).await?; bump(&mut *db).await?;
        note(&mut *db, me, &format!("Changed role to {}", match r.as_str() { "reviewer" => "content reviewer", "admin" => "platform admin", x => x }), "", Some(who)).await?;
    }
    // the mark decides what learners read under an item, so it is on record like a role
    if let Some(m) = e.radiologist {
        let n = sqlx::query("update users set radiologist = $2 where id = $1 and radiologist <> $2 and (not $2 or role in ('reviewer', 'admin'))").bind(who).bind(m).execute(&mut *db).await?.rows_affected();
        if n > 0 { note(&mut *db, me, if m { "Marked as radiologist" } else { "Removed the radiologist mark" }, "", Some(who)).await?; bump(&mut *db).await?; } else if m && !sqlx::query_scalar::<_, bool>("select radiologist from users where id = $1").bind(who).fetch_one(&mut *db).await? { return Err(Fail::invalid("Only a reviewer can be marked as a radiologist.")) }
    }
    if let Some(p) = e.plan.filter(|p| *p != plan) {
        if !matches!(p.as_str(), "Free" | "Pro" | "Campus") { return Err(bad()) }
        sqlx::query("update users set plan = $2 where id = $1").bind(who).bind(&p).execute(&mut *db).await?; note(&mut *db, me, &format!("Changed plan to {p}"), "", Some(who)).await?;
    }
    if let Some(s) = e.status {
        if !matches!(s.as_str(), "active" | "invited" | "suspended") { return Err(bad()) }
        if s == "suspended" && status != "suspended" {
            for q in ["update users set status = 'suspended' where id = $1", "delete from logins where user_id = $1", "delete from resets where user_id = $1"] { sqlx::query(q).bind(who).execute(&mut *db).await?; }
            note(&mut *db, me, "Suspended account", "", Some(who)).await?;
        } else if s != "suspended" && status == "suspended" {
            // somebody who never came in goes back to being invited
            sqlx::query("update users set status = case when seen_at = created_at then 'invited' else 'active' end where id = $1").bind(who).execute(&mut *db).await?; note(&mut *db, me, "Reinstated account", "", Some(who)).await?;
        }
    }
    sqlx::query("update users set rev = rev + 1 where id = $1").bind(who).execute(db).await?; Ok(())
}
#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Line { action: String, target: String }
/// Things that change nothing but should be on record.
pub async fn line(db: &mut PgConnection, me: Uuid, v: &Value) -> Res<()> {
    let l: Line = serde_json::from_value(v.clone()).map_err(|_| Fail::invalid("That could not be saved."))?;
    if l.action != "Exported user list" || l.target.chars().count() > 60 { return Err(Fail::denied("This cannot be changed here.")) }
    note(db, me, &l.action, &l.target, None).await
}

pub async fn people(State(app): State<App>, me: Me) -> Res<Json<Value>> {
    let mut db = app.db.acquire().await?; only_admin(&mut db, me.id).await?;
    type Row = (Uuid, String, String, String, String, String, i64, i64, bool);
    let l: Vec<Row> = sqlx::query_as("select id, name, email, role, plan, status, (extract(epoch from created_at) * 1000)::bigint, (extract(epoch from seen_at) * 1000)::bigint, radiologist from users order by seen_at desc limit 20000").fetch_all(&mut *db).await?;
    Ok(Json(l.into_iter().map(|(id, name, email, role, plan, status, joined, last, radiologist)| json!({ "id": id, "radiologist": radiologist, "name": name, "email": email, "role": role, "plan": plan, "status": status, "joined": joined, "last": last, "country": "" })).collect()))
}
pub async fn log(State(app): State<App>, me: Me) -> Res<Json<Value>> {
    let mut db = app.db.acquire().await?; only_admin(&mut db, me.id).await?;
    let l: Vec<(i64, i64, String, String, String)> = sqlx::query_as("select a.id, (extract(epoch from a.at) * 1000)::bigint, coalesce(u.name, 'Deleted account'), a.action, coalesce(p.name, nullif(a.target, ''), 'Deleted account') from audit a left join users u on u.id = a.user_id left join users p on p.id = a.person order by a.id desc limit 5000").fetch_all(&mut *db).await?;
    Ok(Json(l.into_iter().map(|(id, at, who, action, target)| json!({ "id": id.to_string(), "at": at, "who": who, "action": action, "target": target })).collect()))
}

#[derive(Deserialize)] pub struct New { name: String, mail: String, role: String }
/// Makes the account and answers with a link for its owner. Only that link opens it, because an address alone proves nothing.
pub async fn invite(State(app): State<App>, me: Me, Json(b): Json<New>) -> Res<Json<Value>> {
    let mut tx = app.db.begin().await?; only_admin(&mut tx, me.id).await?;
    if !shape::name(&b.name) { return Err(Fail::invalid("Enter their name.").on("name")) }
    if !known(&b.role) { return Err(Fail::invalid("Choose a role.").on("role")) }
    let mail = auth::address(&b.mail)?; let id = Uuid::now_v7();
    let made = sqlx::query("insert into users (id, email, name, pass_hash, role, status, onboarded, study, prefs) values ($1, $2, $3, '', $4, 'invited', $4 <> 'learner', jsonb_set($5, '{exam}', to_jsonb(to_char(now() + interval '60 days', 'YYYY-MM-DD'))), $6) on conflict do nothing").bind(id).bind(&mail).bind(b.name.trim()).bind(&b.role).bind(state::new_study()).bind(state::new_prefs()).execute(&mut *tx).await?;
    if made.rows_affected() == 0 { return Err(Fail::conflict("This address already has an account.").on("mail")) }
    note(&mut tx, me.id, "Invited person", "", Some(id)).await?; let link = auth::way_in(&mut tx, &app, id, true).await?;
    tx.commit().await?; Ok(Json(json!({ "link": link })))
}
#[derive(Deserialize)] pub struct Again { id: Uuid }
/// A new link for somebody who was invited, or for somebody who joined and lost the password.
pub async fn invite_again(State(app): State<App>, me: Me, Json(b): Json<Again>) -> Res<Json<Value>> {
    let mut tx = app.db.begin().await?; only_admin(&mut tx, me.id).await?;
    let was: String = sqlx::query_scalar("select status from users where id = $1 and status <> 'suspended' for no key update").bind(b.id).fetch_optional(&mut *tx).await?.ok_or_else(|| Fail::conflict("This account is suspended or no longer exists."))?;
    // nobody signs in as somebody else unseen: every link is on record, and using it ends the sessions there were
    let new = was == "invited"; note(&mut tx, me.id, if new { "Sent invitation again" } else { "Made a password link" }, "", Some(b.id)).await?; let link = auth::way_in(&mut tx, &app, b.id, new).await?;
    tx.commit().await?; Ok(Json(json!({ "link": link })))
}

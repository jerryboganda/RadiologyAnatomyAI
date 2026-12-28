//! Reading and changing what belongs to the person signed in.
use crate::{App, admin, auth::Me, classes, content, fail::{Fail, Res}, shape};
use axum::{Json, extract::{Query, State}, http::StatusCode, response::{IntoResponse, Response}};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use sqlx::Row;
use uuid::Uuid;

pub async fn load(app: &App, id: Uuid, have: Option<i64>) -> Res<Value> {
    let mut tx = app.db.begin().await?;
    sqlx::query("set transaction isolation level repeatable read, read only").execute(&mut *tx).await?;
    let u = sqlx::query("select email, name, role, onboarded, stage, goal, avatar, study, prefs, rev, plan from users where id = $1").bind(id).fetch_optional(&mut *tx).await?.ok_or_else(Fail::auth)?;
    let rows: Vec<(String, String, Value)> = sqlx::query_as("select kind, id, body from records where user_id = $1").bind(id).fetch_all(&mut *tx).await?;
    let (name, email, role) = (u.get::<String, _>("name"), u.get::<String, _>("email"), u.get::<String, _>("role"));
    let (groups, invites) = if classes::teaches(&role) { (classes::taught(&mut tx, id).await?, json!([])) } else if role == "learner" { classes::joined(&mut tx, id, &name, &email).await? } else { (json!([]), json!([])) };
    let notices = classes::notices(&mut tx, id, &role).await?; let content = content::content(&app.cfg, &mut tx, have).await?;
    tx.commit().await?;
    let mut own: Map<String, Value> = shape::KINDS.iter().map(|(k, _)| ((*k).to_owned(), json!({}))).collect();
    for (kind, rid, body) in rows { if let Some(Value::Object(m)) = own.get_mut(&kind) { m.insert(rid, body); } }
    let s = |k: &str| u.get::<String, _>(k);
    Ok(json!({
        "id": id, "rev": u.get::<i64, _>("rev"), "role": role, "onboarded": u.get::<bool, _>("onboarded"),
        "me": { "name": name, "email": email, "stage": s("stage"), "goal": s("goal"), "avatar": s("avatar") },
        "study": u.get::<Value, _>("study"), "prefs": u.get::<Value, _>("prefs"), "own": own, "classes": groups, "invites": invites, "notices": notices, "plan": s("plan"), "content": content.as_deref(),
    }))
}

pub fn new_study() -> Value { json!({ "exam": "", "minutes": 30, "rest": [0], "focus": ["upper-limb", "thorax", "abdomen"], "mastery": { "head": 0, "neck": 0, "thorax": 0, "back": 0, "abdomen": 0, "pelvis": 0, "upper-limb": 0, "lower-limb": 0 }, "days": [], "streak": 0, "active": [] }) }
pub fn new_prefs() -> Value { json!({ "reminders": true, "reminderAt": "18:30", "weekly": true, "product": false }) }
/// Changed fields over what is stored, so two quick edits to different settings both stay.
fn merge(mut old: Value, new: &Value) -> Res<Value> {
    let (Some(o), Some(n)) = (old.as_object_mut(), new.as_object()) else { return Err(Fail::invalid("That could not be saved.")) };
    for (k, v) in n { o.insert(k.clone(), v.clone()); }
    Ok(old)
}

/// Asked once when the app opens. A visitor gets no user, which is an answer and not an error, and what has been published.
pub async fn session(State(app): State<App>, me: Result<Me, Fail>) -> Res<Json<Value>> {
    // a computer's own clock can be off, so it is told the time here
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as u64;
    match me {
        Ok(m) => Ok(Json(json!({ "user": load(&app, m.id, None).await?, "now": now }))),
        Err(f) if f.status == StatusCode::UNAUTHORIZED => Ok(Json(json!({ "user": null, "now": now, "closed": app.cfg.code.is_some(), "content": content::content(&app.cfg, &mut *app.db.acquire().await?, None).await?.as_deref() }))),
        Err(f) => Err(f),
    }
}
#[derive(Deserialize)] pub struct Since { rev: Option<i64>, content: Option<i64> }
/// The whole state, or an empty answer when the caller already has this version.
pub async fn read(State(app): State<App>, me: Me, Query(q): Query<Since>) -> Res<Response> {
    // a teacher's classes change with every student, so only a learner's version says that nothing is new
    if let Some(r) = q.rev && sqlx::query_scalar::<_, bool>("select rev = $2 and role = 'learner' and (select content from site) = $3 from users where id = $1").bind(me.id).bind(r).bind(q.content.unwrap_or(0)).fetch_one(&app.db).await? { return Ok(StatusCode::NO_CONTENT.into_response()) }
    Ok(Json(load(&app, me.id, q.content).await?).into_response())
}

#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct Change { t: String, id: String, #[serde(default)] v: Option<Value> }
#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct Batch { key: Uuid, changes: Vec<Change> }
#[derive(Deserialize)] #[serde(deny_unknown_fields)] struct Person { name: String, email: String, stage: String, goal: String, avatar: String }

/// All changes land together or none do. A repeated `key` is answered without applying anything twice.
pub async fn change(State(app): State<App>, me: Me, Json(b): Json<Batch>) -> Res<Json<Value>> {
    if b.changes.len() > 1000 { return Err(Fail::invalid("Too much at once.")) }
    let mut tx = app.db.begin().await?;
    // the row lock also puts two devices of one person in line
    let (rev, role, mut person, mut study, mut prefs): (i64, String, Value, Value, Value) = sqlx::query_as("select rev, role, jsonb_build_object('name', name, 'email', email, 'stage', stage, 'goal', goal, 'avatar', avatar), study, prefs from users where id = $1 for no key update").bind(me.id).fetch_optional(&mut *tx).await?.ok_or_else(Fail::auth)?;
    let fresh = sqlx::query("insert into applied (user_id, key) values ($1, $2) on conflict do nothing").bind(me.id).bind(b.key).execute(&mut *tx).await?.rows_affected() == 1;
    if !fresh { return Ok(Json(json!({ "rev": rev }))) }
    let (mut grew, mut stirred, mut step): (Vec<&(&str, i64)>, Vec<String>, i64) = (vec![], vec![], 1); let (mut vers, mut aside) = (serde_json::Map::new(), serde_json::Map::new());
    for c in &b.changes {
        match (c.t.as_str(), &c.v) {
            ("me", Some(v)) => {
                let (was, name) = (person["email"].as_str().unwrap_or_default().to_owned(), person["name"].clone()); person = merge(person, v)?; let p = Person::deserialize(&person).map_err(|_| Fail::invalid("That could not be saved."))?;
                if !shape::name(&p.name) { return Err(Fail::invalid("Enter your name.").on("name")) }
                if p.email != was { return Err(Fail::denied("Changing the address needs your password.").on("mail")) }
                if !shape::short(&p.stage) || !shape::short(&p.goal) || !matches!(p.avatar.as_str(), "var(--c1)" | "var(--c2)" | "var(--c3)" | "var(--c4)" | "var(--c5)") { return Err(Fail::invalid("That could not be saved.")) }
                if json!(p.name.trim()) != name { content::signer(&mut tx, me.id).await?; }
                sqlx::query("update users set name = $2, stage = $3, goal = $4, avatar = $5 where id = $1").bind(me.id).bind(p.name.trim()).bind(p.stage).bind(p.goal).bind(p.avatar).execute(&mut *tx).await?;
            }
            ("onboarded", Some(Value::Bool(true))) => { sqlx::query("update users set onboarded = true where id = $1").bind(me.id).execute(&mut *tx).await?; }
            ("study", Some(v)) => { study = merge(study, v)?; shape::check("study", "study", &study)?; sqlx::query("update users set study = $2 where id = $1").bind(me.id).bind(&study).execute(&mut *tx).await?; }
            ("prefs", Some(v)) => { prefs = merge(prefs, v)?; shape::check("prefs", "prefs", &prefs)?; sqlx::query("update users set prefs = $2 where id = $1").bind(me.id).bind(&prefs).execute(&mut *tx).await?; }
            ("class" | "student" | "task", v) => {
                if !classes::teaches(&role) { return Err(Fail::denied("Only teachers can change a class.")) }
                let k = classes::teach(&mut tx, me.id, &c.t, &c.id, v.as_ref()).await?; if !stirred.contains(&k) { stirred.push(k) }
            }
            ("draft" | "comment" | "decide", Some(v)) => {
                if !content::reviews(&role) { return Err(Fail::denied("Only reviewers can change this.")) }
                match c.t.as_str() {
                    "draft" => { let k = content::draft(&mut tx, me.id, &c.id, v).await?; if let Some(by) = k.first { aside.insert(c.id.clone(), json!({ "ver": k.ver, "by": by })); } vers.insert(c.id.clone(), json!(k.ver)); }
                    "decide" if aside.contains_key(&c.id) => return Err(Fail::conflict("Somebody else changed this in the meantime. Look at their work before you decide.")),
                    "comment" => content::say(&mut tx, me.id, &c.id, v).await?, _ => content::decide(&mut tx, me.id, &c.id, v).await?,
                }
            }
            ("hide" | "user" | "log", Some(v)) => {
                if role != "admin" { return Err(Fail::denied("Only administrators can change this.")) }
                match c.t.as_str() { "hide" => content::hide(&mut tx, me.id, &c.id, v).await?, "user" => admin::edit(&mut tx, me.id, &c.id, v).await?, _ => admin::line(&mut tx, me.id, v).await? }
            }
            // a bigger step tells the app that what it shows is not what was kept, so it asks again
            ("handin", Some(v)) => if !classes::hand_in(&mut tx, me.id, &c.id, v).await? { step = 2 },
            ("notice", Some(_)) => { let n = Uuid::parse_str(&c.id).map_err(|_| Fail::invalid("That could not be saved."))?; sqlx::query("update notices set read = true where id = $1 and user_id = $2").bind(n).bind(me.id).execute(&mut *tx).await?; }
            (t, v) => {
                let k = shape::KINDS.iter().find(|(k, _)| *k == t).ok_or_else(|| Fail::denied("This cannot be changed here."))?;
                match v {
                    Some(v) => {
                        shape::check(t, &c.id, v)?;
                        sqlx::query("insert into records (user_id, kind, id, body) values ($1, $2, $3, $4) on conflict (user_id, kind, id) do update set body = excluded.body, updated_at = now()").bind(me.id).bind(t).bind(&c.id).bind(v).execute(&mut *tx).await?;
                        if !grew.iter().any(|g| g.0 == k.0) { grew.push(k) }
                    }
                    None => { sqlx::query("delete from records where user_id = $1 and kind = $2 and id = $3").bind(me.id).bind(t).bind(&c.id).execute(&mut *tx).await?; }
                }
            }
        }
    }
    for (k, max) in grew {
        let n: i64 = sqlx::query_scalar("select count(*) from records where user_id = $1 and kind = $2").bind(me.id).bind(k).fetch_one(&mut *tx).await?;
        if n > *max { return Err(Fail::invalid(format!("You have reached the limit of {max} saved here. Delete a few first."))) }
    }
    if !stirred.is_empty() { classes::stir(&mut tx, &stirred).await?; }
    let rev: i64 = sqlx::query_scalar("update users set rev = rev + $2 where id = $1 returning rev").bind(me.id).bind(step).fetch_one(&mut *tx).await?;
    tx.commit().await?;
    let mut a = json!({ "rev": rev }); if !vers.is_empty() { a["vers"] = vers.into() }
    if !aside.is_empty() { a["aside"] = aside.into() }
    Ok(Json(a))
}

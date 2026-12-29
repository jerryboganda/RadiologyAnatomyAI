//! What went wrong, on the server and on people's screens, counted for the administrators. No names, no addresses, nothing a person wrote.
use crate::{App, admin, auth::{From, Me, limit}, fail::{Fail, Res}};
use axum::{Json, extract::{Request, State}, http::StatusCode, middleware::Next, response::Response};
use serde::Deserialize;
use serde_json::Value;
use sqlx::PgPool;

/// The way without the parts that belong to one person or one record.
fn plain(path: &str) -> String { path.split(['?', '#']).next().unwrap_or("").split('/').map(|s| if s.len() > 40 || uuid::Uuid::try_parse(s).is_ok() { ":id" } else { s }).collect::<Vec<_>>().join("/").chars().take(120).collect() }
async fn add(db: &PgPool, kind: &str, place: &str, said: &str) -> Result<(), sqlx::Error> {
    sqlx::query("insert into faults as f (kind, place, said) values ($1, $2, $3) on conflict (at, kind, place, said) do update set n = f.n + 1").bind(kind).bind(place).bind(said).execute(db).await.map(drop)
}
/// Notes every answer that says the server itself failed. The health checks are left out, because they fail on purpose.
pub async fn watch(State(app): State<App>, r: Request, next: Next) -> Response {
    let place = format!("{} {}", r.method(), plain(r.uri().path())); let a = next.run(r).await;
    if a.status().is_server_error() && !place.contains("/health") && let Err(e) = add(&app.db, "server", &place, a.status().as_str()).await { tracing::warn!(error = %e, "fault not noted") }
    a
}
/// For the watchman outside: well while fewer than five answers failed in the last ten minutes.
pub async fn calm(State(app): State<App>) -> Res<&'static str> {
    let n: i64 = sqlx::query_scalar("select coalesce(sum(n), 0)::bigint from faults where kind = 'server' and at > now() - interval '10 minutes'").fetch_one(&app.db).await?;
    if n < 5 { Ok("ok") } else { Err(Fail::server()) }
}
#[derive(Deserialize)] #[serde(deny_unknown_fields)] pub struct New { place: String, said: String }
/// A page that stopped working says so by itself.
pub async fn send(State(app): State<App>, from: From, Json(b): Json<New>) -> Res<StatusCode> {
    let said: String = b.said.chars().filter(|c| !c.is_control()).take(300).collect(); if said.trim().is_empty() || !b.place.starts_with('/') { return Err(Fail::invalid("There is nothing to note.")) }
    limit(&app.db, format!("fault:{}", from.0), 20, 60).await?; add(&app.db, "page", &plain(&b.place), said.trim()).await?; Ok(StatusCode::NO_CONTENT)
}
/// The last 30 days, the latest first.
pub async fn list(State(app): State<App>, me: Me) -> Res<Json<Value>> {
    let mut db = app.db.acquire().await?; if admin::role(&mut db, me.id).await? != "admin" { return Err(Fail::denied("Only administrators can open this.")) }
    Ok(Json(sqlx::query_scalar("select coalesce(jsonb_agg(x.v), '[]') from (select jsonb_build_object('kind', kind, 'place', place, 'said', said, 'n', sum(n), 'first', (extract(epoch from min(at)) * 1000)::bigint, 'last', (extract(epoch from max(at)) * 1000)::bigint) v from faults group by kind, place, said order by max(at) desc limit 200) x").fetch_one(&mut *db).await?))
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_place_names_no_person_and_no_record() {
        assert_eq!(super::plain("/exams/01a2bfd2-de91-73fc-ae20-68a042ff2977/answer?x=1"), "/exams/:id/answer"); assert_eq!(super::plain("/cases/cxr-001"), "/cases/cxr-001"); assert_eq!(super::plain(&format!("/signin/{}#t", "a".repeat(64))), "/signin/:id");
    }
}

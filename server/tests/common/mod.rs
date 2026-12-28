//! The real router against a real, throwaway PostgreSQL database per test.
#![allow(dead_code)] // no test file uses all of it
use axum::{Router, body::Body, http::{Request, StatusCode, header}};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sqlx::PgPool;
use std::sync::Arc;
use strata_server::{App, Config, router};
use tower::ServiceExt;
use uuid::Uuid;

pub const PASS: &str = "a quiet anatomy room";
/// Every test has a folder of its own for uploads, and no cases until it loads some.
pub fn cfg() -> Config { Config { dist: "tests/site".into(), origin: "http://strata.test".into(), secure: false, behind_proxy: false, mail_dir: Some(std::env::temp_dir().join("strata-test-mail")), code: None, pack: "tests/none".into(), files: std::env::temp_dir().join(format!("strata-test-files-{}", Uuid::now_v7())), bell: tokio::sync::Notify::new(), shown: Default::default() } }
pub fn app(db: &PgPool) -> Router { router(App { db: db.clone(), cfg: Arc::new(cfg()) }) }

pub struct Got { pub status: StatusCode, pub body: Value, pub cookie: Option<String>, pub raw: String }
pub async fn call(a: &Router, method: &str, path: &str, cookie: Option<&str>, body: Option<Value>) -> Got {
    let mut r = Request::builder().method(method).uri(path).header("x-strata", "1").header(header::CONTENT_TYPE, "application/json");
    if let Some(c) = cookie { r = r.header(header::COOKIE, format!("other=1; strata_sid={c}")) }
    let res = a.clone().oneshot(r.body(body.map_or(Body::empty(), |b| Body::from(b.to_string()))).unwrap()).await.unwrap();
    let raw = res.headers().get(header::SET_COOKIE).map(|v| v.to_str().unwrap().to_owned()).unwrap_or_default();
    let cookie = raw.strip_prefix("strata_sid=").and_then(|s| s.split(';').next()).filter(|s| !s.is_empty()).map(str::to_owned);
    let status = res.status(); let b = res.into_body().collect().await.unwrap().to_bytes();
    Got { status, body: serde_json::from_slice(&b).unwrap_or(Value::Null), cookie, raw }
}
pub async fn post(a: &Router, p: &str, c: Option<&str>, b: Value) -> Got { call(a, "POST", p, c, Some(b)).await }
pub async fn join(a: &Router, mail: &str) -> String { let g = post(a, "/api/auth/sign-up", None, json!({ "name": "Sara Lind", "mail": mail, "pass": PASS })).await; assert_eq!(g.status, 201, "{}", g.body); g.cookie.unwrap() }
pub async fn enter(a: &Router, mail: &str, pass: &str) -> Got { post(a, "/api/auth/sign-in", None, json!({ "mail": mail, "pass": pass })).await }
pub async fn state(a: &Router, c: &str) -> Value { let g = call(a, "GET", "/api/state", Some(c), None).await; assert_eq!(g.status, 200); g.body }
pub async fn change(a: &Router, c: &str, l: Value) -> Got { post(a, "/api/changes", Some(c), json!({ "key": Uuid::now_v7(), "changes": l })).await }
pub async fn as_role(db: &PgPool, a: &Router, mail: &str, role: &'static str) -> String { let c = join(a, mail).await; sqlx::query("update users set role = $2, onboarded = true where email = $1").bind(mail).bind(role).execute(db).await.unwrap(); c }
pub async fn content(a: &Router) -> Value { call(a, "GET", "/api/session", None, None).await.body["content"].clone() }
pub async fn user_id(db: &PgPool, mail: &str) -> String { sqlx::query_scalar::<_, Uuid>("select id from users where email = $1").bind(mail).fetch_one(db).await.unwrap().to_string() }

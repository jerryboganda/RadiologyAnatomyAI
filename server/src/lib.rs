//! The Strata server: accounts, each person's data, and the built web app, all from one address.
pub mod admin;
pub mod auth;
pub mod author;
pub mod casedoc;
pub mod cases;
pub mod classes;
pub mod content;
pub mod convert;
pub mod exams;
pub mod fail;
pub mod faults;
pub mod mail;
pub mod media;
pub mod pack;
pub mod reports;
pub mod shape;
pub mod state;

use axum::{Router, extract::{DefaultBodyLimit, Request, State}, http::{HeaderValue, Method, header}, middleware::{Next, from_fn, from_fn_with_state}, response::{IntoResponse, Response}, routing::{get, post}};
use base64::{Engine, prelude::BASE64_STANDARD};
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use tokio::sync::Notify;
use std::{path::{Path, PathBuf}, sync::Arc, time::Duration};
use tower_http::{compression::{CompressionLayer, DefaultPredicate, Predicate, predicate::NotForContentType}, services::{ServeDir, ServeFile}};

/// `pack` holds the cases that ship with the app, `files` what reviewers upload. `bell` wakes the job that prepares pictures. `shown` is what everybody sees, kept since it was last read.
pub struct Config { pub dist: PathBuf, pub origin: String, pub secure: bool, pub behind_proxy: bool, pub mail_dir: Option<PathBuf>, /** Asked for at sign-up while Strata is open to invited people only. */ pub code: Option<String>, pub pack: PathBuf, pub files: PathBuf, pub bell: Notify, pub shown: content::Shown }
#[derive(Clone)] pub struct App { pub db: PgPool, pub cfg: Arc<Config> }

/// Browsers will not add this header for another site without asking first, and this server never says yes.
async fn same_site(r: Request, next: Next) -> Response {
    if r.method() != Method::GET && r.method() != Method::HEAD && !r.headers().contains_key("x-strata") { return fail::Fail::denied("This request did not come from Strata.").into_response() }
    let mut a = next.run(r).await;
    a.headers_mut().entry(header::CACHE_CONTROL).or_insert(HeaderValue::from_static("no-store")); a
}
/// The page may run its own files and the small inline theme script, nothing else.
fn policy(dist: &Path) -> HeaderValue {
    // a browser reads every line end as \n before it takes the fingerprint, so a page built on Windows must be read the same way
    let html = std::fs::read_to_string(dist.join("index.html")).unwrap_or_default().replace("\r\n", "\n");
    let inline: String = html.split("<script>").skip(1).filter_map(|s| s.split("</script>").next()).map(|s| format!(" 'sha256-{}'", BASE64_STANDARD.encode(Sha256::digest(s.as_bytes())))).collect();
    HeaderValue::from_str(&format!("default-src 'self'; script-src 'self' 'wasm-unsafe-eval'{inline}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")).unwrap_or_else(|_| HeaderValue::from_static("default-src 'self'"))
}
async fn guard(State((csp, secure)): State<(HeaderValue, bool)>, r: Request, next: Next) -> Response {
    let hashed = r.uri().path().starts_with("/assets/");
    let mut a = next.run(r).await; let ok = a.status().is_success(); let h = a.headers_mut();
    let html = h.get(header::CONTENT_TYPE).is_some_and(|t| t.as_bytes().starts_with(b"text/html"));
    // no-transform keeps a proxy on the way from adding scripts of its own to the page
    if ok && !h.contains_key(header::CACHE_CONTROL) { h.insert(header::CACHE_CONTROL, HeaderValue::from_static(if html { "no-cache, no-transform" } else if hashed { "public, max-age=31536000, immutable" } else { "public, max-age=3600" })); }
    h.insert(header::CONTENT_SECURITY_POLICY, csp);
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    h.insert(header::REFERRER_POLICY, HeaderValue::from_static("same-origin"));
    if secure { h.insert(header::STRICT_TRANSPORT_SECURITY, HeaderValue::from_static("max-age=31536000")); }
    a
}

pub fn router(app: App) -> Router {
    let api = Router::new()
        .route("/health", get(|State(a): State<App>| async move { sqlx::query("select 1").execute(&a.db).await.map(|_| "ok").map_err(fail::Fail::from) }))
        .route("/health/calm", get(faults::calm)).route("/faults", post(faults::send)).route("/admin/faults", get(faults::list))
        .route("/session", get(state::session)).route("/state", get(state::read)).route("/changes", post(state::change))
        .route("/auth/sign-up", post(auth::sign_up)).route("/auth/sign-in", post(auth::sign_in)).route("/auth/sign-out", post(auth::sign_out))
        .route("/auth/password", post(auth::change_password)).route("/auth/email", post(auth::change_email)).route("/auth/forgot", post(auth::forgot)).route("/auth/reset", post(auth::reset)).route("/auth/delete", post(auth::delete))
        .route("/classes/join", post(classes::join)).route("/classes/accept", post(classes::accept)).route("/classes/leave", post(classes::leave)).route("/classes/nudge", post(classes::nudge))
        .route("/reviews", get(content::list)).route("/reviews/versions", get(content::versions)).route("/admin/people", get(admin::people)).route("/admin/log", get(admin::log)).route("/admin/invite", post(admin::invite)).route("/admin/invite-again", post(admin::invite_again))
        .route("/exams", get(exams::list).post(exams::start)).route("/exams/stats", get(exams::stats)).route("/exams/{id}", get(exams::read)).route("/exams/{id}/answer", post(exams::answer)).route("/exams/{id}/finish", post(exams::finish)).route("/exams/{id}/drop", post(exams::discard))
        .route("/reports", get(reports::list).post(reports::send)).route("/reports/{id}/close", post(reports::close))
        .route("/cases/{id}/start", post(cases::start)).route("/attempts/claim", post(cases::claim)).route("/attempts/{id}", get(cases::read)).route("/attempts/{id}/look", post(cases::look)).route("/attempts/{id}/decide", post(cases::decide)).route("/attempts/{id}/labels/{study}", get(cases::labels))
        .route("/author/cases", get(author::list).post(author::create)).route("/author/cases/{id}", get(author::read).post(author::save)).route("/author/cases/{id}/step", post(author::step)).route("/author/cases/{id}/say", post(author::say)).route("/author/cases/{id}/versions", get(author::versions)).route("/author/scans/{id}/{what}", get(author::scan))
        .route("/author/media", get(media::list).post(media::create)).route("/author/media/{id}", get(media::read).post(media::change)).route("/author/media/{id}/file", post(media::upload).layer(DefaultBodyLimit::max(media::FILE))).route("/author/media/{id}/finish", post(media::finish)).route("/author/media/{id}/remove", post(media::remove))
        .route("/media/{id}/{file}", get(media::file))
        .fallback(|| async { fail::Fail::missing() }).layer(DefaultBodyLimit::max(4 << 20)).layer(from_fn_with_state(app.clone(), faults::watch)).layer(from_fn(same_site));
    let d = &app.cfg.dist;
    // scans and models are packed already; squeezing them again only costs time
    let squeeze = CompressionLayer::new().compress_when(DefaultPredicate::new().and(NotForContentType::const_new("application/octet-stream")));
    Router::new().nest("/api", api).fallback_service(ServeDir::new(d).fallback(ServeFile::new(d.join("index.html"))))
        .layer(squeeze).layer(from_fn_with_state((policy(d), app.cfg.secure), guard)).with_state(app)
}

/// Clears out what has expired, once an hour.
pub async fn sweep(db: PgPool) {
    let mut every = tokio::time::interval(Duration::from_secs(3600));
    loop {
        every.tick().await;
        for q in ["delete from logins where expires_at < now()", "delete from resets where expires_at < now()", "delete from throttle where ends < now()", "delete from applied where at < now() - interval '3 days'", "delete from outbox where created_at < now() - interval '30 days'",
            "delete from classes where gone_at < now() - interval '1 day'", "delete from tasks where gone_at < now() - interval '1 day'", "delete from members where gone_at < now() - interval '1 day'", "delete from notices where at < now() - interval '120 days'", "delete from attempts where user_id is null and started_at < now() - interval '14 days'", "delete from reports where done_at < now() - interval '1 year'", "delete from faults where at < now() - interval '30 days'", "delete from exams where ended_at is null and ends_at is null and started_at < now() - interval '60 days'"] {
            if let Err(e) = sqlx::query(q).execute(&db).await { tracing::warn!(error = %e, "sweep") }
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_inline_script_is_allowed_however_its_lines_end() {
        let d = std::env::temp_dir().join(format!("strata-policy-{}", uuid::Uuid::now_v7())); std::fs::create_dir_all(&d).unwrap();
        let of = |html: &str| { std::fs::write(d.join("index.html"), html).unwrap(); super::policy(&d) };
        let unix = of("<script>\nlet a = 1\n</script>"); assert_eq!(unix, of("<script>\r\nlet a = 1\r\n</script>")); assert!(unix.to_str().unwrap().contains("'sha256-")); assert_ne!(unix, of("<script>\nlet a = 2\n</script>"));
        std::fs::remove_dir_all(&d).unwrap();
    }
}

//! What a client sees when something goes wrong. Details stay in the server log.
use axum::{Json, http::StatusCode, response::{IntoResponse, Response}};
use serde_json::json;

#[derive(Debug)]
pub struct Fail { pub status: StatusCode, pub code: &'static str, pub message: String, pub field: Option<&'static str> }
pub type Res<T> = Result<T, Fail>;

impl Fail {
    fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self { Self { status, code, message: message.into(), field: None } }
    pub fn invalid(m: impl Into<String>) -> Self { Self::new(StatusCode::UNPROCESSABLE_ENTITY, "invalid", m) }
    pub fn conflict(m: impl Into<String>) -> Self { Self::new(StatusCode::CONFLICT, "conflict", m) }
    pub fn denied(m: impl Into<String>) -> Self { Self::new(StatusCode::FORBIDDEN, "denied", m) }
    pub fn auth() -> Self { Self::new(StatusCode::UNAUTHORIZED, "auth", "Please sign in again.") }
    pub fn busy() -> Self { Self::new(StatusCode::TOO_MANY_REQUESTS, "limit", "Too many tries. Wait a few minutes, then try again.") }
    pub fn missing() -> Self { Self::new(StatusCode::NOT_FOUND, "missing", "There is nothing here.") }
    pub fn server() -> Self { Self::new(StatusCode::INTERNAL_SERVER_ERROR, "server", "The server did not answer. Your changes are still here.") }
    pub fn on(mut self, field: &'static str) -> Self { self.field = Some(field); self }
}
impl From<sqlx::Error> for Fail { fn from(e: sqlx::Error) -> Self { tracing::error!(error = %e, "database"); Self::server() } }
impl IntoResponse for Fail {
    fn into_response(self) -> Response { (self.status, Json(json!({ "code": self.code, "message": self.message, "field": self.field }))).into_response() }
}

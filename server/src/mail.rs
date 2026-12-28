//! Outgoing email. Until a mail service is chosen, messages wait in the `outbox` table; on a developer's PC they are also written to a folder.
use crate::{App, fail::Res};

pub async fn queue(app: &App, to: &str, subject: &str, body: &str) -> Res<()> {
    let id: i64 = sqlx::query_scalar("insert into outbox (to_addr, subject, body) values ($1, $2, $3) returning id").bind(to).bind(subject).bind(body).fetch_one(&app.db).await?;
    if let Some(d) = &app.cfg.mail_dir {
        let r = async { tokio::fs::create_dir_all(d).await?; tokio::fs::write(d.join(format!("{id:06}.txt")), format!("To: {to}\nSubject: {subject}\n\n{body}")).await }.await;
        if let Err(e) = r { tracing::warn!(error = %e, "could not write the mail file") }
    }
    Ok(())
}

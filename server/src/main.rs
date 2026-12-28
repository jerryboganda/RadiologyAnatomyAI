use sqlx::postgres::PgPoolOptions;
use std::{env, error::Error, net::SocketAddr, path::PathBuf, sync::Arc, time::Duration};
use strata_server::{App, Config, media, pack, router, sweep};

fn on(k: &str) -> bool { env::var(k).is_ok_and(|v| v == "1") }

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error + Send + Sync>> {
    tracing_subscriber::fmt().with_target(false).init();
    let db = PgPoolOptions::new().max_connections(20).acquire_timeout(Duration::from_secs(5)).connect(&env::var("DATABASE_URL").map_err(|_| "DATABASE_URL is not set")?).await?;
    sqlx::migrate!().run(&db).await?;
    // strata-server role <email> <role>: the first administrator has to come from somewhere
    let a: Vec<String> = env::args().skip(1).collect();
    if let [cmd, mail, role] = a.as_slice() && cmd == "role" {
        let n = sqlx::query("update users set role = $2, onboarded = true, rev = rev + 1 where lower(email) = lower($1)").bind(mail).bind(role).execute(&db).await?.rows_affected();
        println!("{}", if n == 1 { "done" } else { "nobody has that address" }); return Ok(())
    }
    let addr: SocketAddr = env::var("STRATA_ADDR").unwrap_or_else(|_| "127.0.0.1:5190".into()).parse()?;
    let cfg = Config { dist: env::var("STRATA_DIST").unwrap_or_else(|_| "../dist".into()).into(), origin: env::var("STRATA_ORIGIN").unwrap_or_else(|_| format!("http://{addr}")), secure: on("STRATA_SECURE"), behind_proxy: on("STRATA_BEHIND_PROXY"), mail_dir: env::var("STRATA_MAIL_DIR").ok().map(PathBuf::from), pack: env::var("STRATA_CASES").unwrap_or_else(|_| "../cases".into()).into(), files: env::var("STRATA_FILES").unwrap_or_else(|_| ".data/files".into()).into(), bell: tokio::sync::Notify::new() };
    if !cfg.dist.join("index.html").is_file() { return Err(format!("no web app at {}: run npm run build first", cfg.dist.display()).into()) }
    let (all, open) = pack::load(&db, &cfg.pack).await?; tracing::info!("{all} cases ship with the app, {open} newly published");
    let app = App { db: db.clone(), cfg: Arc::new(cfg) }; tokio::spawn(sweep(db)); tokio::spawn(media::work(app.clone()));
    let l = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!("Strata is ready at {}", app.cfg.origin);
    axum::serve(l, router(app).into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(async { let _ = tokio::signal::ctrl_c().await; }).await?;
    Ok(())
}

use sqlx::postgres::PgPoolOptions;
use std::{env, error::Error, net::SocketAddr, path::PathBuf, sync::Arc, time::Duration};
use strata_server::{App, Config, media, pack, router, sweep};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

fn on(k: &str) -> bool { env::var(k).is_ok_and(|v| v == "1") }
/// Asks the server in the same container whether it is well. The image has no other tool that could.
async fn well(a: SocketAddr) -> bool {
    let ask = async { let mut s = tokio::net::TcpStream::connect(("127.0.0.1", a.port())).await?; s.write_all(b"GET /api/health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n").await?; let mut b = vec![]; s.read_to_end(&mut b).await?; Ok::<_, std::io::Error>(b.starts_with(b"HTTP/1.1 200")) };
    tokio::time::timeout(Duration::from_secs(4), ask).await.is_ok_and(|r| r.unwrap_or(false))
}
/// Waits for the wish to stop. Containers are asked with SIGTERM, a terminal sends Ctrl+C.
async fn stop() {
    #[cfg(unix)] { let mut t = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("signals"); tokio::select! { _ = t.recv() => {} _ = tokio::signal::ctrl_c() => {} } }
    #[cfg(not(unix))] { let _ = tokio::signal::ctrl_c().await; }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error + Send + Sync>> {
    tracing_subscriber::fmt().with_target(false).init();
    let addr: SocketAddr = env::var("STRATA_ADDR").unwrap_or_else(|_| "127.0.0.1:5190".into()).parse()?; let a: Vec<String> = env::args().skip(1).collect();
    if a == ["check"] { std::process::exit(i32::from(!well(addr).await)) }
    // the database is shared with other projects, so Strata takes few of its connections
    let db = PgPoolOptions::new().max_connections(env::var("STRATA_DB_CONNECTIONS").ok().and_then(|n| n.parse().ok()).unwrap_or(10)).acquire_timeout(Duration::from_secs(5)).connect(&env::var("DATABASE_URL").map_err(|_| "DATABASE_URL is not set")?).await?;
    // a step back to the version before must start although the database already knows a newer change; changes only ever add
    sqlx::migrate!().set_ignore_missing(true).run(&db).await?;
    // strata-server role <email> <role>: the first administrator has to come from somewhere
    if let [cmd, mail, role] = a.as_slice() && cmd == "role" {
        let n = sqlx::query("update users set role = $2, onboarded = true, rev = rev + 1 where lower(email) = lower($1)").bind(mail).bind(role).execute(&db).await?.rows_affected();
        println!("{}", if n == 1 { "done" } else { "nobody has that address" }); return Ok(())
    }
    let cfg = Config { dist: env::var("STRATA_DIST").unwrap_or_else(|_| "../dist".into()).into(), origin: env::var("STRATA_ORIGIN").unwrap_or_else(|_| format!("http://{addr}")), secure: on("STRATA_SECURE"), behind_proxy: on("STRATA_BEHIND_PROXY"), mail_dir: env::var("STRATA_MAIL_DIR").ok().map(PathBuf::from), code: env::var("STRATA_SIGNUP_CODE").ok().filter(|c| !c.trim().is_empty()), pack: env::var("STRATA_CASES").unwrap_or_else(|_| "../cases".into()).into(), files: env::var("STRATA_FILES").unwrap_or_else(|_| ".data/files".into()).into(), bell: tokio::sync::Notify::new(), shown: strata_server::content::Shown::default() };
    if !cfg.dist.join("index.html").is_file() { return Err(format!("no web app at {}: run npm run build first", cfg.dist.display()).into()) }
    let (all, open) = pack::load(&db, &cfg.pack).await?; tracing::info!("{all} cases ship with the app, {open} newly published");
    let app = App { db: db.clone(), cfg: Arc::new(cfg) }; tokio::spawn(sweep(db)); tokio::spawn(media::work(app.clone()));
    let l = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!("Strata is ready at {}", app.cfg.origin);
    axum::serve(l, router(app).into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(stop()).await?;
    Ok(())
}

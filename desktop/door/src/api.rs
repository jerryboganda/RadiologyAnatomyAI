//! Passes the app's questions to the Strata server. The page never sees the sign-in key; it is kept here and in one file of this user.
use http::{HeaderMap, Request, Response, StatusCode, header};
use std::{fs, io::Write, path::PathBuf, sync::{Mutex, PoisonError}, time::Duration};

const COOKIE: &str = "strata_sid";
/// The app shows its own "you are offline" message for this answer, and keeps unsent work.
const OFFLINE: &[u8] = br#"{"code":"offline","message":"You are offline. Nothing was lost; try again when you are back."}"#;

pub struct Api { http: reqwest::Client, server: String, file: PathBuf, key: Mutex<Option<String>> }

/// What a `Set-Cookie` says about the sign-in key: a new one, an end to it, or nothing.
fn told(set: &str) -> Option<Option<String>> {
    let (pair, rest) = set.split_once(';').unwrap_or((set, "")); let v = pair.trim().strip_prefix(COOKIE)?.strip_prefix('=')?;
    Some((!v.is_empty() && !rest.split(';').any(|a| a.trim().eq_ignore_ascii_case("max-age=0"))).then(|| v.to_owned()))
}
fn offline() -> Response<Vec<u8>> { let mut r = Response::new(OFFLINE.to_vec()); *r.status_mut() = StatusCode::SERVICE_UNAVAILABLE; r.headers_mut().insert(header::CONTENT_TYPE, header::HeaderValue::from_static("application/json")); r }

impl Api {
    /// `server` has no slash at the end. A key kept for another server is not used.
    pub fn new(server: &str, file: PathBuf) -> reqwest::Result<Self> {
        let key = fs::read_to_string(&file).ok().and_then(|t| t.split_once('\n').filter(|(s, _)| *s == server).map(|(_, k)| k.to_owned()));
        let http = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).connect_timeout(Duration::from_secs(8)).timeout(Duration::from_secs(20)).build()?;
        Ok(Self { http, server: server.to_owned(), file, key: Mutex::new(key) })
    }
    fn keep(&self, k: Option<String>) {
        let mut now = self.key.lock().unwrap_or_else(PoisonError::into_inner); if *now == k { return }
        // when the file cannot be written, the person stays signed in until the app closes
        let _ = match &k { None => fs::remove_file(&self.file), Some(k) => self.write(k) }; *now = k;
    }
    fn write(&self, k: &str) -> std::io::Result<()> {
        if let Some(d) = self.file.parent() { fs::create_dir_all(d)? }
        let mut o = fs::OpenOptions::new(); o.write(true).create(true).truncate(true);
        #[cfg(unix)] { use std::os::unix::fs::OpenOptionsExt; o.mode(0o600); }
        o.open(&self.file)?.write_all(format!("{}\n{k}", self.server).as_bytes())
    }
    pub async fn pass(&self, r: Request<Vec<u8>>) -> Response<Vec<u8>> { self.ask(r).await.unwrap_or_else(|_| offline()) }
    async fn ask(&self, r: Request<Vec<u8>>) -> reqwest::Result<Response<Vec<u8>>> {
        let (p, body) = r.into_parts(); let mut h = HeaderMap::new();
        for n in ["content-type", "x-strata", "x-strata-user"] { if let Some(v) = p.headers.get(n) { h.insert(n, v.clone()); } }
        if let Some(v) = self.key.lock().unwrap_or_else(PoisonError::into_inner).as_ref().and_then(|k| format!("{COOKIE}={k}").parse().ok()) { h.insert(header::COOKIE, v); }
        let a = self.http.request(p.method, format!("{}{}", self.server, p.uri.path_and_query().map_or("/", |q| q.as_str()))).headers(h).body(body).send().await?;
        for v in a.headers().get_all(header::SET_COOKIE) { if let Some(k) = v.to_str().ok().and_then(told) { self.keep(k) } }
        let (status, kind) = (a.status(), a.headers().get(header::CONTENT_TYPE).cloned()); let mut o = Response::new(a.bytes().await?.to_vec());
        *o.status_mut() = status; o.headers_mut().insert(header::CACHE_CONTROL, header::HeaderValue::from_static("no-store")); if let Some(k) = kind { o.headers_mut().insert(header::CONTENT_TYPE, k); }
        Ok(o)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::Read, net::TcpListener, sync::mpsc};
    /// A server that gives these answers in turn and hands back what it was asked.
    fn server(answers: Vec<&'static str>) -> (String, mpsc::Receiver<String>) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap(); let at = format!("http://{}", l.local_addr().unwrap()); let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || for a in answers { let (mut s, _) = l.accept().unwrap(); let mut b = [0; 4096]; let n = s.read(&mut b).unwrap(); tx.send(String::from_utf8_lossy(&b[..n]).to_lowercase()).unwrap(); s.write_all(a.as_bytes()).unwrap() });
        (at, rx)
    }
    fn file(n: &str) -> PathBuf { let f = std::env::temp_dir().join(format!("strata-key-{n}-{}", std::process::id())); let _ = fs::remove_file(&f); f }
    fn get(p: &str) -> Request<Vec<u8>> { Request::builder().uri(format!("strata://localhost{p}")).header("x-strata", "1").header("cookie", "mine=1").body(Vec::new()).unwrap() }

    #[test]
    fn reads_cookies() {
        assert_eq!(told("strata_sid=abc; Path=/; HttpOnly"), Some(Some("abc".into())));
        assert_eq!((told("strata_sid=; Max-Age=0"), told("strata_sid=x; max-age=0")), (Some(None), Some(None)));
        assert_eq!((told("other=1"), told("strata_sid2=1")), (None, None));
    }
    #[tokio::test]
    async fn keeps_the_key_and_hides_it() {
        let (at, asked) = server(vec!["HTTP/1.1 200 OK\r\nset-cookie: strata_sid=k1; HttpOnly\r\ncontent-type: application/json\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{}", "HTTP/1.1 401 No\r\ncontent-length: 0\r\nconnection: close\r\n\r\n", "HTTP/1.1 200 OK\r\nset-cookie: strata_sid=; Max-Age=0\r\ncontent-length: 0\r\nconnection: close\r\n\r\n"]);
        let f = file("keep"); let a = Api::new(&at, f.clone()).unwrap(); let r = a.pass(get("/api/session?a=1")).await;
        assert_eq!((r.status().as_u16(), r.body().as_slice(), r.headers().get("set-cookie")), (200, &b"{}"[..], None));
        let q = asked.recv().unwrap(); assert!(q.starts_with("get /api/session?a=1 ") && q.contains("x-strata: 1") && !q.contains("mine=1"), "{q}");
        // another start of the app, same person; another server must not get the key
        assert!(Api::new("http://elsewhere", f.clone()).unwrap().key.lock().unwrap().is_none());
        let b = Api::new(&at, f.clone()).unwrap(); assert_eq!(b.pass(get("/api/state")).await.status(), 401); assert!(asked.recv().unwrap().contains("cookie: strata_sid=k1"));
        b.pass(get("/api/auth/sign-out")).await; assert!(!f.exists());
    }
    #[tokio::test]
    async fn says_offline() { let r = Api::new("http://127.0.0.1:9", file("off")).unwrap().pass(get("/api/session")).await; assert_eq!((r.status().as_u16(), r.body().as_slice()), (503, OFFLINE)) }
}

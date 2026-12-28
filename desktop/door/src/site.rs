//! The built web app, read from the folder installed with the program.
use base64::{Engine, prelude::BASE64_STANDARD};
use http::{Response, header};
use sha2::{Digest, Sha256};
use std::path::{Component, Path, PathBuf};

pub struct Site { root: PathBuf, policy: String }

/// The same rules the server sends to browsers: the app's own files and its small theme script, nothing else.
fn policy(html: &str) -> String {
    // a browser reads every line end as \n before it takes the fingerprint, so a page built on Windows must be read the same way
    let html = html.replace("\r\n", "\n");
    let inline: String = html.split("<script>").skip(1).filter_map(|s| s.split("</script>").next()).map(|s| format!(" 'sha256-{}'", BASE64_STANDARD.encode(Sha256::digest(s.as_bytes())))).collect();
    format!("default-src 'self'; script-src 'self' 'wasm-unsafe-eval'{inline}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
}
fn kind(p: &Path) -> &'static str {
    match p.extension().and_then(|e| e.to_str()).unwrap_or_default() {
        "html" => "text/html; charset=utf-8", "js" => "text/javascript; charset=utf-8", "css" => "text/css; charset=utf-8", "json" => "application/json",
        "wasm" => "application/wasm", "svg" => "image/svg+xml", "webp" => "image/webp", "woff2" => "font/woff2", _ => "application/octet-stream",
    }
}

impl Site {
    pub fn new(root: PathBuf) -> std::io::Result<Self> { let policy = policy(&std::fs::read_to_string(root.join("index.html"))?); Ok(Self { root, policy }) }
    /// Addresses that are not files belong to the app's own pages, so they get the app.
    fn file(&self, path: &str) -> PathBuf {
        let p = Path::new(path.trim_start_matches('/')); let inside = p.components().all(|c| matches!(c, Component::Normal(_)));
        let f = self.root.join(p); if inside && f.is_file() { f } else { self.root.join("index.html") }
    }
    pub fn answer(&self, path: &str) -> Response<Vec<u8>> {
        let f = self.file(path);
        let (status, body) = match std::fs::read(&f) { Ok(b) => (200, b), Err(_) => (500, Vec::new()) };
        Response::builder().status(status).header(header::CONTENT_TYPE, kind(&f)).header(header::CACHE_CONTROL, if path.starts_with("/assets/") { "public, max-age=31536000, immutable" } else { "no-cache" })
            .header(header::CONTENT_SECURITY_POLICY, &self.policy).header(header::X_CONTENT_TYPE_OPTIONS, "nosniff").body(body).unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn site(name: &str) -> Site {
        let d = std::env::temp_dir().join(format!("strata-site-{name}-{}", std::process::id())); std::fs::create_dir_all(d.join("web/assets")).unwrap();
        for (f, t) in [("secret.txt", "no"), ("web/index.html", "<script>a()</script>"), ("web/assets/e.wasm", "w")] { std::fs::write(d.join(f), t).unwrap() }
        Site::new(d.join("web")).unwrap()
    }
    #[test]
    fn files_and_pages() {
        let s = site("files"); let w = s.answer("/assets/e.wasm");
        assert_eq!((w.headers()["content-type"].to_str().unwrap(), w.body().as_slice()), ("application/wasm", &b"w"[..]));
        assert_eq!(policy("<script>\r\na()\r\n</script>"), policy("<script>\na()\n</script>"));
        for p in ["/", "/atlas", "/library/talus"] { assert_eq!(s.answer(p).headers()["content-type"], "text/html; charset=utf-8", "{p}") }
        assert!(s.answer("/").headers()["content-security-policy"].to_str().unwrap().contains(&format!("'sha256-{}'", BASE64_STANDARD.encode(Sha256::digest(b"a()")))));
    }
    #[test]
    fn nothing_outside_the_folder() {
        let s = site("outside"); let secret = s.root.parent().unwrap().join("secret.txt"); assert!(secret.is_file());
        for p in ["/../secret.txt".to_owned(), "/assets/../../secret.txt".into(), "/..\\secret.txt".into(), format!("/{}", secret.display()), format!("//{}", secret.display())] { assert_ne!(s.answer(&p).body(), b"no", "{p}") }
    }
}

//! Strata for Windows and Mac: the same app in its own window, with its models and scans already on the computer.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use strata_door::{Api, Site};
use tauri::{Manager, Url, WebviewUrl, WebviewWindowBuilder, async_runtime as rt, webview::{NewWindowResponse, PageLoadEvent}};
use tauri_plugin_window_state::StateFlags;

const SERVER: &str = env!("STRATA_SERVER");
struct App { api: Api, site: Site }

/// Windows shows `strata://localhost` as `http://strata.localhost`. Downloads the app makes itself are blobs.
fn ours(u: &Url) -> bool { matches!(u.scheme(), "strata" | "blob") || u.host_str() == Some("strata.localhost") }
/// Everything else opens in the person's own browser.
fn outside(u: &Url) { if matches!(u.scheme(), "https" | "http" | "mailto") { let _ = tauri_plugin_opener::open_url(u.as_str(), None::<&str>); } }

fn main() {
    tauri::Builder::default()
        // the window is shown once the first page is ready, so being visible is not something to restore
        .plugin(tauri_plugin_window_state::Builder::new().with_state_flags(StateFlags::all().difference(StateFlags::VISIBLE)).build())
        .register_asynchronous_uri_scheme_protocol("strata", |c, r, out| {
            let app = c.app_handle().clone();
            if r.uri().path().starts_with("/api/") { rt::spawn(async move { out.respond(app.state::<App>().api.pass(r).await) }); }
            else { rt::spawn_blocking(move || out.respond(app.state::<App>().site.answer(r.uri().path()))); }
        })
        .setup(|app| {
            let p = app.path(); app.manage(App { api: Api::new(SERVER, p.app_local_data_dir()?.join("session"))?, site: Site::new(p.resource_dir()?.join("web"))? });
            let w = WebviewWindowBuilder::new(app, "main", WebviewUrl::CustomProtocol("strata://localhost/".parse()?))
                .title("Strata").inner_size(1440., 900.).min_inner_size(380., 600.).visible(false)
                // links that people share have to point at the server, not into this app
                .initialization_script(format!("globalThis.strataOrigin = {SERVER:?}"))
                .on_navigation(|u| { let ok = ours(u); if !ok { outside(u) } ok })
                .on_new_window(|u, _| { outside(&u); NewWindowResponse::Deny })
                .on_page_load(|w, p| if matches!(p.event(), PageLoadEvent::Finished) { let _ = w.show(); });
            // a build for a server on this computer is a test build, and only that one lets a test look inside. New Windows web views ignore the same wish from outside.
            let w = match std::env::var("STRATA_TEST_PORT") { Ok(p) if SERVER.starts_with("http://127.0.0.1:") && p.parse::<u16>().is_ok() => w.additional_browser_args(&format!("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={p}{}", if std::env::var_os("SOFT_GL").is_some() { " --use-angle=swiftshader --enable-unsafe-swiftshader" } else { "" })), _ => w };
            // Windows has its own download list; a Mac window saves files only when told to
            #[cfg(target_os = "macos")] let w = w.on_download(|_, _| true);
            w.build()?; Ok(())
        })
        .run(tauri::generate_context!()).expect("Strata could not start");
}

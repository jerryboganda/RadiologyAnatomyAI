/// The app belongs to one server, chosen when it is built. A release never guesses it.
fn main() {
    println!("cargo:rerun-if-env-changed=STRATA_SERVER");
    let s = std::env::var("STRATA_SERVER").unwrap_or_default(); let s = s.trim_end_matches('/');
    assert!(s.starts_with("https://") || s.starts_with("http://127.0.0.1:"), "Set STRATA_SERVER to the address of the Strata server, for example https://strata.example. Only this computer may be used without https.");
    println!("cargo:rustc-env=STRATA_SERVER={s}");
    tauri_build::build()
}

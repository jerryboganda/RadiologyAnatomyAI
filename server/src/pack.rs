//! Cases that ship with the app. They are read when the server starts, so a new case needs no change to the program. What staff changed since is left alone.
use crate::{author, casedoc, exams, media::{self, Source}};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use std::{collections::BTreeMap, error::Error, fs, path::Path};

#[derive(Deserialize, Default)] struct Check { sum: String, at: String }
/// Results of the second reader. Each one holds for exactly the words it was given.
#[derive(Deserialize, Default)] struct Checks { name: String, items: BTreeMap<String, Check> }
#[derive(Deserialize)] struct Meta { name: String, meta: Value, source: Source }

/// The first 16 letters of the file's fingerprint, the same whichever way its lines end.
pub fn sum(text: &str) -> String { Sha256::digest(text.replace("\r\n", "\n").as_bytes()).iter().take(8).map(|b| format!("{b:02x}")).collect() }
type Any = Box<dyn Error + Send + Sync>;
pub async fn load(db: &PgPool, dir: &Path) -> Result<(usize, usize), Any> {
    if !dir.is_dir() { return Ok((0, 0)) } let bad = |f: &str, e: &dyn std::fmt::Display| -> Any { format!("{f}: {e}").into() };
    let inside = |d: &str| { let mut l: Vec<_> = fs::read_dir(dir.join(d)).map(|r| r.filter_map(|e| e.ok().map(|e| e.path())).collect()).unwrap_or_default(); l.sort(); l };
    for p in inside("media") {
        let (id, f) = (p.file_name().and_then(|n| n.to_str()).unwrap_or_default().to_owned(), p.join("meta.json")); if !f.is_file() { continue } let m: Meta = serde_json::from_str(&fs::read_to_string(&f)?).map_err(|e| bad(&id, &e))?;
        if !casedoc::key(&id) || !m.source.whole() { return Err(bad(&id, &"a picture needs an author, an address and a licence")) }
        sqlx::query("insert into media (id, name, state, pack, meta, source) values ($1, $2, 'ready', true, $3, $4) on conflict (id) do update set name = excluded.name, meta = excluded.meta, source = excluded.source where media.pack").bind(&id).bind(m.name).bind(m.meta).bind(json!(m.source)).execute(db).await?;
    }
    // pictures of the anatomy questions the second reader has passed
    let shown: Vec<String> = exams::spots(dir).into_values().map(|s| s.media).collect(); let mut tx = db.begin().await?;
    if sqlx::query("update media set spot = (id = any($1)) where pack and spot <> (id = any($1))").bind(&shown).execute(&mut *tx).await?.rows_affected() > 0 { media::reopen(&mut tx).await.map_err(|e| bad("spots.json", &e.message))?; } tx.commit().await?;
    let checks: Checks = match fs::read_to_string(dir.join("checks.json")) { Ok(t) => serde_json::from_str(&t).map_err(|e| bad("checks.json", &e))?, Err(_) => Checks::default() }; let (mut all, mut open) = (0, 0);
    for p in inside("pack") {
        let text = fs::read_to_string(&p)?; let name = p.file_name().and_then(|n| n.to_str()).unwrap_or_default(); if !name.ends_with(".json") { continue } let (origin, mut v): (String, Value) = (sum(&text), serde_json::from_str(&text).map_err(|e| bad(name, &e))?);
        let id = v.as_object_mut().and_then(|o| o.remove("id")).and_then(|i| i.as_str().map(str::to_owned)).filter(|i| casedoc::key(i)).ok_or_else(|| bad(name, &"no id"))?; let doc = casedoc::read(&v).map_err(|e| bad(name, &e.message))?;
        let ai = checks.items.get(&id).filter(|c| c.sum == origin).map(|c| json!({ "name": checks.name, "at": c.at })); let mut tx = db.begin().await?; all += 1;
        let row: Option<(Option<String>, bool, String, bool)> = sqlx::query_as("select origin, saved_by is not null, status, ai is not null from cases where id = $1 for update").bind(&id).fetch_optional(&mut *tx).await?;
        let fresh = match &row {
            None => { sqlx::query("insert into cases (id, doc, status, origin) values ($1, $2, 'review', $3)").bind(&id).bind(json!(doc)).bind(&origin).execute(&mut *tx).await?; true }
            // somebody works on it here, or took it down, and that counts for more than the file
            Some((_, true, ..)) => false, Some((_, _, s, _)) if s == "archived" || s == "draft" => false,
            Some((o, _, s, had)) if o.as_deref() == Some(&origin) => ai.is_some() && (s == "review" || !had),
            Some(_) => { author::keep(&mut tx, &id, None, None).await.map_err(|e| bad(&id, &e.message))?; sqlx::query("update cases set doc = $2, origin = $3, ver = ver + 1, saved_at = now() where id = $1").bind(&id).bind(json!(doc)).bind(&origin).execute(&mut *tx).await?; true }
        };
        let lack = author::missing(&mut tx, &doc).await.map_err(|e| bad(&id, &e.message))?; if let Some(m) = lack.first() { return Err(bad(&id, m)) }
        if fresh && ai.is_some() { author::publish(&mut tx, &id, None, ai).await.map_err(|e| bad(&id, &e.message))?; open += 1 } tx.commit().await?;
    }
    Ok((all, open))
}

//! What a radiology case consists of, what may be written in it, and what is still missing before anybody else sees it.
use crate::{content::Cite, fail::{Fail, Res}};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const MODALITIES: [&str; 8] = ["X-ray", "CT", "MRI", "Ultrasound", "Mammography", "Fluoroscopy", "Nuclear medicine", "PET-CT"];
pub const SPECIALTIES: [&str; 12] = ["Chest", "Bones and joints", "Abdomen", "Brain and spine", "Head and neck", "Breast", "Heart", "Vessels", "Children", "Emergency", "Women", "Urinary tract"];
pub const LEVELS: [&str; 3] = ["Core", "Advanced", "Expert"];
pub const AGES: [&str; 6] = ["Baby", "Child", "Adolescent", "Young adult", "Adult", "Older adult"];
const REGIONS: [&str; 8] = ["head", "neck", "thorax", "back", "abdomen", "pelvis", "upper-limb", "lower-limb"];
/// Licences that allow teaching use, changes and, if it comes to that, a paid plan.
pub const LICENCES: [&str; 14] = ["CC0 1.0", "Public domain", "CC BY 4.0", "CC BY 3.0", "CC BY 2.5", "CC BY 2.0", "CC BY-SA 4.0", "CC BY-SA 3.0", "CC BY-SA 2.5", "CC BY-SA 2.0", "Unrestricted use", "Free use with notice", "Own work", "Written permission"];

#[derive(Deserialize, Serialize, Clone, Default, Debug)] #[serde(deny_unknown_fields, default)]
pub struct Doc {
    pub title: String, pub region: String, pub modality: String, pub specialty: String, pub level: String, pub minutes: u32, pub pro: bool, pub age: String,
    pub history: String, pub ask: String, pub normal: bool, pub studies: Vec<Study>, pub finds: Vec<Find>, pub signs: Vec<Sign>, pub describe: String, pub words: Vec<Word>,
    pub dx: Vec<Choice>, pub next: Vec<Choice>, pub reveal: Vec<Shown>, pub teach: Vec<String>, pub links: Vec<Link>, pub sources: Vec<Cite>,
}
/// One examination: a volume that ships with the app, or an uploaded film or stack. `prior` is an earlier one to compare with.
#[derive(Deserialize, Serialize, Clone, Default, Debug)] #[serde(deny_unknown_fields, default)]
pub struct Study { pub title: String, pub when: String, pub prior: bool, pub scan: Option<String>, pub media: Option<String>, pub plane: String, pub preset: String, pub second: String, pub win: Option<Win>, pub keys: Vec<Key> }
#[derive(Deserialize, Serialize, Clone, Copy, Default, Debug)] #[serde(deny_unknown_fields)] pub struct Win { pub c: f64, pub w: f64 }
/// A picture worth going back to, with its own window.
#[derive(Deserialize, Serialize, Clone, Default, Debug)] #[serde(deny_unknown_fields, default)] pub struct Key { pub t: String, pub f: f64, pub win: Option<Win> }
/// Where a finding is: an outline in picture points on some frames, or labels of a volume. A mark within `near` counts, in points for a picture and millimetres for a volume.
#[derive(Deserialize, Serialize, Clone, Default, Debug)] #[serde(deny_unknown_fields, default)]
pub struct Find { pub n: String, pub study: usize, pub near: f64, pub p: Vec<[f64; 2]>, pub f: Option<[u32; 2]>, pub labels: Vec<u16>, pub z: Option<[i64; 2]>, pub at: Option<[f64; 3]> }
#[derive(Deserialize, Serialize, Clone, Default, Debug)] #[serde(deny_unknown_fields, default)] pub struct Sign { pub t: String, pub ok: bool }
/// A point a good description makes, with other ways to say it.
#[derive(Deserialize, Serialize, Clone, Default, Debug)] #[serde(deny_unknown_fields, default)] pub struct Word { pub t: String, pub any: Vec<String> }
/// A diagnosis or a next step. `keep` marks one that belongs in the differential.
#[derive(Deserialize, Serialize, Clone, Default, Debug)] #[serde(deny_unknown_fields, default)]
pub struct Choice { pub t: String, pub ok: bool, pub why: String, #[serde(rename = "for")] pub pro: Vec<String>, #[serde(rename = "against")] pub con: Vec<String>, pub keep: bool }
#[derive(Deserialize, Serialize, Clone, Default, Debug)] #[serde(deny_unknown_fields, default)] pub struct Shown { pub t: String, pub label: Option<u16>, pub find: Option<usize> }
#[derive(Deserialize, Serialize, Clone, Default, Debug)] #[serde(deny_unknown_fields, default)] pub struct Link { pub t: String, pub href: String }

pub fn key(s: &str) -> bool { (1..=60).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') && !s.starts_with('-') }
fn short(s: &str, max: usize) -> bool { s.chars().count() <= max && !s.chars().any(|c| c.is_control() && c != '\n') }
fn number(x: f64) -> bool { x.is_finite() && x.abs() < 1e6 }

/// Reads a working copy. It may be half finished, but nothing in it may be of the wrong kind or without end.
pub fn read(v: &Value) -> Res<Doc> {
    let d: Doc = serde_json::from_value(v.clone()).map_err(|e| { tracing::warn!(error = %e, "case refused"); Fail::invalid("That case could not be saved. Refresh the page and try again.") })?;
    let one = |s: &str, l: &[&str]| s.is_empty() || l.contains(&s);
    if !one(&d.region, &REGIONS) || !one(&d.modality, &MODALITIES) || !one(&d.specialty, &SPECIALTIES) || !one(&d.level, &LEVELS) || !one(&d.age, &AGES) || d.minutes > 120 { return Err(Fail::invalid("One of the choices is not on the list.")) }
    if !short(&d.title, 120) || !short(&d.history, 2000) || !short(&d.ask, 400) || !short(&d.describe, 4000) { return Err(Fail::invalid("One of the texts is too long.")) }
    let win = |w: &Option<Win>| w.is_none_or(|w| number(w.c) && number(w.w) && w.w > 0.0);
    let study = |s: &Study| short(&s.title, 120) && short(&s.when, 60) && s.scan.as_deref().is_none_or(key) && s.media.as_deref().is_none_or(key) && one(&s.plane, &["axial", "coronal", "sagittal", "quad"]) && short(&s.preset, 40) && short(&s.second, 40) && win(&s.win) && s.keys.len() <= 30 && s.keys.iter().all(|k| short(&k.t, 200) && (0.0..1e5).contains(&k.f) && win(&k.win));
    if d.studies.len() > 8 || !d.studies.iter().all(study) { return Err(Fail::invalid("One of the studies could not be saved.")) }
    let find = |f: &Find| short(&f.n, 160) && f.study < 8 && (0.0..=500.0).contains(&f.near) && f.p.len() <= 400 && f.p.iter().flatten().all(|x| (-10.0..=20_000.0).contains(x)) && f.f.is_none_or(|[a, b]| a <= b && b < 100_000) && f.labels.len() <= 20 && f.z.is_none_or(|[a, b]| (0..=b).contains(&a) && b < 100_000) && f.at.is_none_or(|v| v.iter().all(|x| (0.0..1e5).contains(x)));
    if d.finds.len() > 30 || !d.finds.iter().all(find) { return Err(Fail::invalid("One of the findings could not be saved.")) }
    let pick = |c: &Choice| short(&c.t, 200) && short(&c.why, 1200) && c.pro.len() <= 10 && c.con.len() <= 10 && c.pro.iter().chain(&c.con).all(|s| short(s, 400));
    if d.dx.len() > 10 || d.next.len() > 8 || !d.dx.iter().chain(&d.next).all(pick) { return Err(Fail::invalid("One of the answers is too long.")) }
    if d.signs.len() > 12 || !d.signs.iter().all(|s| short(&s.t, 200)) || d.words.len() > 20 || !d.words.iter().all(|w| short(&w.t, 200) && w.any.len() <= 20 && w.any.iter().all(|a| short(a, 80))) { return Err(Fail::invalid("One of the signs or key points is too long.")) }
    if d.reveal.len() > 12 || !d.reveal.iter().all(|r| short(&r.t, 600)) || d.teach.len() > 10 || !d.teach.iter().all(|t| short(t, 800)) { return Err(Fail::invalid("One of the teaching points is too long.")) }
    if d.links.len() > 8 || !d.links.iter().all(|l| short(&l.t, 100) && l.href.len() <= 200 && (l.href.is_empty() || (l.href.starts_with('/') && !l.href.starts_with("//") && !l.href.contains('\\')))) { return Err(Fail::invalid("A link has to lead to a page inside Strata.")) }
    if d.sources.len() > 20 || !d.sources.iter().all(|c| short(&c.text, 300) && (c.url.is_empty() || (c.url.starts_with("https://") && c.url.len() <= 500 && !c.url.chars().any(char::is_whitespace)))) { return Err(Fail::invalid("A source needs a name, and its link has to start with https://.")) }
    Ok(d)
}

/// What still stands in the way of showing this case to somebody else, in the words the editor shows. `ready` says which uploads are prepared and have a licence.
pub fn missing(d: &Doc, ready: &dyn Fn(&str) -> bool) -> Vec<String> {
    let mut m: Vec<String> = vec![]; let mut need = |bad: bool, t: &str| if bad { m.push(t.into()) }; let blank = |s: &str| s.trim().is_empty();
    need(blank(&d.title), "Give the case a title."); need(blank(&d.region) || blank(&d.modality) || blank(&d.specialty) || blank(&d.level) || d.minutes == 0, "Choose the region, modality, specialty, level and minutes."); need(blank(&d.age), "Choose an age group.");
    need(blank(&d.history), "Write the history."); need(blank(&d.ask), "Say what the learner should do with the pictures.");
    need(d.studies.is_empty(), "Add a picture or a scan."); need(d.studies.iter().any(|s| s.scan.is_some() == s.media.is_some()), "One study has no picture."); need(d.studies.iter().filter_map(|s| s.media.as_deref()).any(|m| !ready(m)), "A picture is not ready, or has no author, address or licence yet.");
    need(d.studies.len() > 1 && d.studies.iter().any(|s| blank(&s.title)), "Name every study.");
    if d.normal { need(!d.finds.is_empty(), "A normal case has no findings to mark.") } else { need(d.finds.is_empty(), "Mark at least one finding, or say that the case is normal.") }
    need(d.finds.iter().any(|f| f.study >= d.studies.len() || blank(&f.n) || match d.studies.get(f.study) { Some(s) if s.media.is_some() => f.p.len() < 3, _ => f.labels.is_empty() || f.near <= 0.0 }), "One finding has no name or no outline.");
    need(d.signs.len() == 1 || d.signs.iter().any(|s| blank(&s.t)) || (!d.signs.is_empty() && !d.signs.iter().any(|s| s.ok)), "Give at least two signs, and one that is present.");
    let one = |l: &[Choice]| l.iter().filter(|c| c.ok).count() == 1 && l.len() >= 3 && l.iter().all(|c| !blank(&c.t) && !blank(&c.why));
    need(!one(&d.dx), "Give at least three diagnoses, one of them right, each with its reason."); need(!d.next.is_empty() && !one(&d.next), "Give at least three next steps, one of them right, each with its reason.");
    need(d.words.iter().any(|w| blank(&w.t) || w.any.iter().all(|a| blank(a))), "Every key point needs words to look for."); need(!d.words.is_empty() && blank(&d.describe), "Write the expert description that goes with the key points.");
    need(d.reveal.iter().any(|r| blank(&r.t) || r.find.is_some_and(|f| f >= d.finds.len())), "One explanation is empty or points at a finding that is gone.");
    need(d.teach.is_empty() || d.teach.iter().any(|t| blank(t)), "Write at least one teaching point."); need(d.sources.is_empty() || d.sources.iter().any(|c| blank(&c.text)), "Name at least one source for what the case teaches."); need(d.links.iter().any(|l| blank(&l.t) || blank(&l.href)), "One link is not complete.");
    m
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn a_draft_may_be_empty_but_never_strange() {
        assert!(read(&json!({})).is_ok()); assert!(!missing(&read(&json!({})).unwrap(), &|_| true).is_empty());
        for bad in [json!({ "title": "x".repeat(121) }), json!({ "colour": "red" }), json!({ "modality": "Magic" }), json!({ "links": [{ "t": "x", "href": "https://example.org" }] }), json!({ "links": [{ "t": "x", "href": "//example.org" }] }), json!({ "sources": [{ "text": "x", "url": "http://example.org" }] }), json!({ "studies": [{ "media": "../secret" }] }), json!({ "finds": [{ "n": "x", "p": [[0, 1e9]] }] }), json!({ "minutes": -1 })] { assert!(read(&bad).is_err(), "{bad}") }
    }
}

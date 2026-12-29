//! The only shapes a learner's own records may have. Unknown fields, long text and odd numbers are refused.
use crate::{casedoc::SPECIALTIES, fail::{Fail, Res}};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
#[serde(rename_all = "kebab-case")]
pub enum Region { Head, Neck, Thorax, Back, Abdomen, Pelvis, UpperLimb, LowerLimb }

/// Milliseconds since 1970, as JavaScript counts them, from 2020 to 2100.
fn when(t: f64) -> bool { (1.577e12..4.102e12).contains(&t) }
fn text(s: &str, max: usize) -> bool { s.chars().count() <= max && !s.contains('\0') }
/// Days since 1970 for a real calendar day written as 2026-12-28.
pub fn day(s: &str) -> Option<i64> {
    let b = s.as_bytes(); if b.len() != 10 || !b.iter().enumerate().all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() }) { return None }
    let (y, m, d): (i64, i64, i64) = (s[..4].parse().ok()?, s[5..7].parse().ok()?, s[8..].parse().ok()?);
    let long = match m { 2 => if y % 4 == 0 && (y % 100 != 0 || y % 400 == 0) { 29 } else { 28 }, 4 | 6 | 9 | 11 => 30, 1..=12 => 31, _ => return None };
    if !(1900..=2200).contains(&y) || !(1..=long).contains(&d) { return None }
    // years start in March here, so the leap day comes last
    let (y, m) = if m > 2 { (y, m - 3) } else { (y - 1, m + 9) };
    Some(365 * y + y / 4 - y / 100 + y / 400 + (153 * m + 2) / 5 + d - 1 - 719_468)
}
fn date(s: &str) -> bool { day(s).is_some() }
/// An address inside the app, never another site.
fn path(s: &str) -> bool { s.starts_with('/') && !s.starts_with("//") && !s.contains('\\') && text(s, 2000) }

trait Shape { fn ok(&self) -> bool; }

#[derive(Deserialize)] #[serde(deny_unknown_fields)]
struct Mem { s: f64, d: f64, last: f64, due: f64, reps: u32, lapses: u32 }
#[derive(Deserialize)] #[serde(rename_all = "lowercase")]
enum CardKind { Structure, Scan, Plate, Fact, Case }
#[derive(Deserialize)] #[serde(deny_unknown_fields)]
struct Card { id: String, #[serde(rename = "kind")] _kind: CardKind, #[serde(rename = "ref")] to: String, #[serde(default, rename = "label")] _label: Option<u16>, front: String, back: String, #[serde(rename = "region")] _region: Region, #[serde(default)] mem: Option<Mem>, added: f64 }
impl Shape for Card { fn ok(&self) -> bool { text(&self.id, 80) && text(&self.to, 200) && text(&self.front, 600) && text(&self.back, 600) && when(self.added) && self.mem.as_ref().is_none_or(|m| m.s > 0.0 && m.s < 1e6 && (0.0..=10.0).contains(&m.d) && when(m.last) && when(m.due) && m.reps < 1_000_000 && m.lapses <= m.reps) } }

#[derive(Deserialize)] #[serde(deny_unknown_fields)]
struct Item { prompt: String, #[serde(rename = "ref")] to: String, answer: String, given: String, ok: bool, kind: String, #[serde(rename = "region")] _region: Region }
#[derive(Deserialize)] #[serde(deny_unknown_fields)]
struct Session { id: String, at: f64, mode: String, title: String, total: u32, correct: u32, seconds: f64, items: Vec<Item> }
impl Shape for Session { fn ok(&self) -> bool {
    let right = self.items.iter().filter(|i| i.ok).count() as u32;
    text(&self.id, 80) && when(self.at) && text(&self.mode, 40) && text(&self.title, 300) && self.total <= 500 && self.correct <= self.total && self.items.len() <= self.total as usize && right <= self.correct
        // with every question listed, the score has to match the answers
        && (self.items.len() < self.total as usize || right == self.correct) && (0.0..=86_400.0).contains(&self.seconds)
        && self.items.iter().all(|i| text(&i.prompt, 600) && text(&i.to, 200) && text(&i.answer, 300) && text(&i.given, 300) && text(&i.kind, 40))
} }

#[derive(Deserialize)] #[serde(deny_unknown_fields)]
struct Note { id: String, #[serde(rename = "ref")] to: String, title: String, text: String, at: f64 }
impl Shape for Note { fn ok(&self) -> bool { text(&self.id, 80) && text(&self.to, 200) && text(&self.title, 300) && text(&self.text, 8000) && when(self.at) } }
#[derive(Deserialize)] #[serde(deny_unknown_fields)]
struct View { id: String, title: String, at: f64, query: String, view: String }
impl Shape for View { fn ok(&self) -> bool { text(&self.id, 80) && !self.title.trim().is_empty() && text(&self.title, 200) && when(self.at) && text(&self.query, 4000) && text(&self.view, 40_000) } }
#[derive(Deserialize)] #[serde(deny_unknown_fields)]
struct Recent { #[serde(rename = "ref")] to: String, title: String, kind: String, href: String, at: f64 }
impl Shape for Recent { fn ok(&self) -> bool { text(&self.to, 200) && text(&self.title, 300) && text(&self.kind, 80) && path(&self.href) && when(self.at) } }

#[derive(Deserialize)] #[serde(rename_all = "lowercase")]
enum Who { Me, Tutor }
#[derive(Deserialize)] #[serde(deny_unknown_fields)]
struct Chip { label: String, #[serde(default)] say: Option<String>, #[serde(default)] href: Option<String> }
#[derive(Deserialize)] #[serde(deny_unknown_fields)]
struct Chat { id: String, #[serde(rename = "who")] _who: Who, text: String, at: f64, #[serde(default)] chips: Option<Vec<Chip>>, #[serde(default)] did: Option<String> }
impl Shape for Chat { fn ok(&self) -> bool { text(&self.id, 80) && text(&self.text, 12_000) && when(self.at) && self.did.as_ref().is_none_or(|d| text(d, 600)) && self.chips.iter().flatten().count() <= 12 && self.chips.iter().flatten().all(|c| text(&c.label, 200) && c.say.as_ref().is_none_or(|s| text(s, 600)) && c.href.as_ref().is_none_or(|h| path(h))) } }

#[derive(Deserialize)] #[serde(deny_unknown_fields)]
struct Physio { done: Vec<u32> }
impl Shape for Physio { fn ok(&self) -> bool { self.done.len() <= 50 && self.done.iter().all(|x| *x < 50) } }

/// What a radiologist in training can work towards. The names live in `src/lib/level.ts`.
const TARGETS: [&str; 7] = ["frcr1", "frcr2a", "frcr2b", "edir", "abr", "other", "none"];
#[derive(Deserialize)] #[serde(rename_all = "lowercase")]
enum TaskKind { Review, Learn, Scan, Plate, Physio, Test, Case, Exam }
#[derive(Deserialize)] #[serde(deny_unknown_fields)]
struct Task { id: String, #[serde(rename = "kind")] _kind: TaskKind, title: String, minutes: f64, #[serde(rename = "region")] _region: Region, href: String, #[serde(rename = "done")] _done: bool, #[serde(default, rename = "count")] _count: Option<u32>, #[serde(default)] note: Option<String> }
#[derive(Deserialize)] #[serde(deny_unknown_fields)]
struct Day { date: String, tasks: Vec<Task> }
#[derive(Deserialize)] #[serde(deny_unknown_fields)]
struct Study { exam: String, minutes: f64, rest: Vec<u8>, focus: Vec<Region>, mastery: BTreeMap<Region, f64>, days: Vec<Day>, #[serde(rename = "streak")] _streak: u32, active: Vec<String>, #[serde(default)] subs: Vec<String>, #[serde(default)] target: Option<String> }
impl Shape for Study { fn ok(&self) -> bool {
    date(&self.exam) && (5.0..=600.0).contains(&self.minutes) && self.rest.len() <= 6 && self.rest.iter().all(|d| *d < 7) && (1..=8).contains(&self.focus.len()) && self.mastery.len() == 8 && self.mastery.values().all(|v| (0.0..=1.0).contains(v))
        && self.days.len() <= 60 && self.days.iter().all(|d| date(&d.date) && d.tasks.len() <= 40 && d.tasks.iter().all(|t| text(&t.id, 80) && text(&t.title, 300) && (0.0..=600.0).contains(&t.minutes) && path(&t.href) && t.note.as_ref().is_none_or(|n| text(n, 120))))
        && self.subs.len() <= 12 && self.subs.iter().all(|s| SPECIALTIES.contains(&s.as_str())) && self.target.as_ref().is_none_or(|t| TARGETS.contains(&t.as_str()))
        && self.active.len() <= 5000 && self.active.iter().all(|d| date(d))
} }
#[derive(Deserialize)] #[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Prefs { #[serde(rename = "reminders")] _reminders: bool, reminder_at: String, #[serde(rename = "weekly")] _weekly: bool, #[serde(rename = "product")] _product: bool }
impl Shape for Prefs { fn ok(&self) -> bool { let b = self.reminder_at.as_bytes(); b.len() == 5 && b[2] == b':' && self.reminder_at[..2].parse::<u8>().is_ok_and(|h| h < 24) && self.reminder_at[3..].parse::<u8>().is_ok_and(|m| m < 60) } }

fn is<T: Shape + DeserializeOwned>(v: &Value) -> Result<bool, serde_json::Error> { T::deserialize(v).map(|x| x.ok()) }

/// Kinds of records, with how many of each one account may hold. A learner writes all of them but `cases`: those results come from the server that marked the case.
pub const KINDS: [(&str, i64); 8] = [("cards", 20_000), ("sessions", 20_000), ("notes", 5_000), ("views", 1_000), ("recent", 60), ("chat", 200), ("physio", 500), ("cases", 1_000)];

/// Is `v` a well-formed record of this kind? Its own id, when it has one, must be the id it is filed under.
pub fn check(kind: &str, id: &str, v: &Value) -> Res<()> {
    let bad = || Fail::invalid("That could not be saved. Refresh the page and try again.");
    if !text(id, 2000) || id.is_empty() { return Err(bad()) }
    let own = match kind { "recent" => v.get("href"), "physio" | "study" | "prefs" => None, _ => v.get("id") };
    if own.is_some_and(|x| x != id) { return Err(bad()) }
    let r = match kind { "cards" => is::<Card>(v), "sessions" => is::<Session>(v), "notes" => is::<Note>(v), "views" => is::<View>(v), "recent" => is::<Recent>(v), "chat" => is::<Chat>(v), "physio" => is::<Physio>(v), "study" => is::<Study>(v), "prefs" => is::<Prefs>(v), _ => return Err(Fail::denied("This cannot be changed here.")) };
    match r { Ok(true) => Ok(()), Ok(false) => { tracing::warn!(kind, "record out of range"); Err(bad()) } Err(e) => { tracing::warn!(kind, error = %e, "record refused"); Err(bad()) } }
}

pub fn email(s: &str) -> bool {
    let Some((a, b)) = s.split_once('@') else { return false };
    !a.is_empty() && s.len() <= 254 && !b.contains('@') && !s.chars().any(|c| c.is_whitespace() || c.is_control()) && b.rsplit_once('.').is_some_and(|(h, t)| !h.is_empty() && t.len() >= 2 && t.chars().all(|c| c.is_ascii_alphabetic()))
}
pub fn name(s: &str) -> bool { let n = s.trim().chars().count(); (2..=80).contains(&n) && !s.chars().any(char::is_control) }
pub fn short(s: &str) -> bool { text(s, 80) }

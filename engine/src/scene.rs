//! What of the body is shown: every structure's visibility, ghosting and position, how they glide there,
//! and which triangles that leaves to draw. No graphics calls, so all of it is tested on its own.
use crate::math::*;

/// Numbers the screens use for the three systems that behave differently from the rest.
pub const ATTACHMENT: u8 = 0;
pub const BONE: u8 = 1;
pub const SKIN: u8 = 2;
pub const LEVELS: usize = 4;
pub const FOV: f64 = 0.5;

#[derive(Clone, Copy, Default)]
pub struct Range { pub first: u32, pub count: u32 }
#[derive(Clone, Default)]
pub struct Part {
    pub min: V3, pub max: V3, pub c: V3,
    /// When it goes as the body is peeled: 0 skin first, 7 the skeleton, which never goes.
    pub peel: f64, pub band: u8, pub sys: u8, pub region: i32, pub variant: bool, pub chunk: usize,
    /// Triangles at full detail, then lighter and lighter.
    pub level: [Range; LEVELS],
}
#[derive(Clone, Default)]
pub struct View {
    pub peel: f64, pub systems_off: u32, pub region: i32, pub xray: bool, pub variants: bool, pub explode: f64,
    pub hidden: Vec<u32>, pub isolate: Vec<u32>, pub selected: Vec<u32>, pub attachments: Vec<u32>, pub solid: Vec<u32>,
}
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Look { pub vis: f64, pub ghost: f64, pub sel: f64, pub off: V3 }
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Pass { Solid, Dissolving, Behind, Ghost, Pick }
/// Where the picture is taken from.
#[derive(Clone, Copy)]
pub struct Shot { pub m: M4, pub eye: V3, pub near: f64, pub far: f64 }
/// How coarse a shape may be: how far a surface may move, in pixels, and pixels per metre at one metre.
#[derive(Clone, Copy)]
pub struct Detail { pub slack: f64, pub scale: f64 }

#[derive(Default)]
pub struct Scene {
    pub parts: Vec<Part>, pub now: Vec<Look>, pub to: Vec<Look>, pub errors: [f64; LEVELS],
    /// Parts of each chunk in the order their triangles are stored, so neighbours can share a draw call.
    order: Vec<Vec<u32>>,
    pub cut: bool, pub moving: bool,
}
impl Scene {
    pub fn new(parts: Vec<Part>, errors: [f64; LEVELS]) -> Self {
        let mut order = vec![vec![]; parts.iter().map(|p| p.chunk + 1).max().unwrap_or(0)];
        for (i, p) in parts.iter().enumerate() { order[p.chunk].push(i as u32) }
        for l in &mut order { l.sort_by_key(|&i| parts[i as usize].level[0].first) }
        let n = parts.len();
        Self { parts, now: vec![Look::default(); n], to: vec![Look::default(); n], errors, order, cut: false, moving: true }
    }

    /// Work out where everything should end up. `step` then takes it there.
    pub fn set(&mut self, v: &View, instant: bool) {
        let n = self.parts.len();
        let flags = |l: &[u32]| { let mut f = vec![false; n]; for &i in l { if let Some(x) = f.get_mut(i as usize) { *x = true } } f };
        let (hid, iso, sel, att, keep) = (flags(&v.hidden), flags(&v.isolate), flags(&v.selected), flags(&v.attachments), flags(&v.solid));
        let alone = !v.isolate.is_empty();
        let mut lo = [f64::INFINITY; 3]; let mut hi = [f64::NEG_INFINITY; 3];
        for (p, _) in self.parts.iter().zip(&iso).filter(|x| *x.1) { for k in 0..3 { lo[k] = lo[k].min(p.min[k]); hi[k] = hi[k].max(p.max[k]) } }
        for (i, p) in self.parts.iter().enumerate() {
            // whole or gone; the dissolve plays out in time
            let mut vis = p.peel + 0.14 > v.peel || p.band == 7;
            let mut ghost = 0.;
            if p.sys == ATTACHMENT { vis = att[i] } else {
                if v.systems_off >> p.sys & 1 == 1 || v.region >= 0 && p.region != v.region || p.variant && !v.variants { vis = false }
                if alone { vis = iso[i]; if !vis && v.xray && p.sys == BONE { ghost = 0.55; vis = true } }
                // a selected structure is always worth seeing, even when its layer has been peeled away
                vis = !hid[i] && (vis || sel[i]);
            }
            if v.xray && !alone && !sel[i] && !keep[i] && vis { ghost = match p.sys { BONE => 0.7, SKIN => 0.5, _ => 0.22 } }
            let from = if alone { [(lo[0] + hi[0]) / 2., (lo[1] + hi[1]) / 2., (lo[2] + hi[2]) / 2.] } else { [0., 0., p.c[2]] };
            let d = sub(p.c, from); let len = dot(d, d).sqrt(); let len = if len == 0. { 1. } else { len };
            let out = if p.band < 7 && !sel[i] && !vis { 0.035 } else { 0. };
            let e = v.explode;
            self.to[i] = Look { vis: vis as u8 as f64, ghost, sel: sel[i] as u8 as f64, off: [d[0] * e * 0.9 + d[0] / len * out, d[1] * e * 1.5 + d[1] / len * out, d[2] * e * 0.9] };
        }
        if instant { self.now.copy_from_slice(&self.to) }
        self.moving = true;
    }

    /// One step of time towards the target. False once everything has arrived.
    pub fn step(&mut self, dt: f64) -> bool {
        if !self.moving { return false }
        let (a, f) = (1. - (-dt * 11.).exp(), 1. - (-dt * 13.).exp());
        let mut more = false;
        let mut go = |x: &mut f64, t: f64, k: f64, near: f64| { let d = t - *x; if d.abs() < near { *x = t } else { *x += d * k; more = true } };
        for (x, t) in self.now.iter_mut().zip(&self.to) {
            if x == t { continue }
            go(&mut x.vis, t.vis, a, 0.006); go(&mut x.ghost, t.ghost, f, 0.006); go(&mut x.sel, t.sel, f, 0.01);
            for k in 0..3 { go(&mut x.off[k], t.off[k], a, 1e-5) }
        }
        self.moving = more;
        true
    }

    fn wants(&self, l: &Look, pass: Pass) -> bool {
        match pass {
            Pass::Solid => l.ghost < 0.01 && !self.cut && l.vis > 0.995,
            Pass::Dissolving => l.ghost < 0.01 && (self.cut || l.vis <= 0.995),
            Pass::Behind => l.sel > 0.02,
            Pass::Ghost => l.ghost >= 0.01,
            Pass::Pick => l.vis > 0.5 && l.ghost < 0.01,
        }
    }
    pub fn any(&self, pass: Pass) -> bool { self.now.iter().any(|l| self.wants(l, pass)) }

    /// The lightest copy whose error stays invisible from `gap` metres away.
    fn level(&self, p: &Part, gap: f64, d: Detail) -> usize {
        (1..LEVELS).rev().find(|&k| p.level[k].count > 0 && self.errors[k] * d.scale <= d.slack * gap).unwrap_or(0)
    }

    /// Triangles of one chunk that one pass has to draw: on screen, wanted, and joined where they touch in memory.
    pub fn ranges(&self, chunk: usize, pass: Pass, shot: &Shot, d: Option<Detail>, first: &mut Vec<i32>, count: &mut Vec<i32>) {
        first.clear(); count.clear();
        let sides = planes(&shot.m);
        let mut list: Vec<(f64, Range)> = vec![];
        for &i in self.order.get(chunk).map_or(&[][..], |l| l) {
            let (p, l) = (&self.parts[i as usize], &self.now[i as usize]);
            if l.vis < 0.004 || !self.wants(l, pass) { continue }
            let o = l.off;
            if sides.iter().any(|s| (0..3).map(|k| s[k] * (if s[k] > 0. { p.max[k] } else { p.min[k] } + o[k])).sum::<f64>() + s[3] < 0.) { continue }
            let gap = (0..3).map(|k| (p.min[k] + o[k] - shot.eye[k]).max(shot.eye[k] - p.max[k] - o[k]).max(0.).powi(2)).sum::<f64>().sqrt();
            let r = p.level[d.map_or(0, |d| self.level(p, gap, d))];
            if r.count > 0 { list.push((gap, r)) }
        }
        // nearest first, so that what is behind is thrown away before it is coloured
        if pass == Pass::Solid { list.sort_by(|a, b| a.0.total_cmp(&b.0)) }
        let mut end = u32::MAX;
        for (_, r) in list {
            if r.first == end { *count.last_mut().unwrap() += r.count as i32 } else { first.push(r.first as i32); count.push(r.count as i32) }
            end = r.first + r.count;
        }
    }
}

/// The camera circles `target`; angles in radians, distances in metres.
pub fn shoot(yaw: f64, pitch: f64, dist: f64, target: V3, shift: [f64; 2], aspect: f64) -> Shot {
    let cp = pitch.cos();
    let eye = add(target, [yaw.sin() * cp, -yaw.cos() * cp, pitch.sin()], dist);
    let (near, far) = ((dist - 1.6).max(0.008), dist + 1.9);
    Shot { m: mul(&perspective(FOV, aspect, near, far, shift[0], shift[1]), &look_at(eye, target)), eye, near, far }
}
/// The same picture blown up so that a single point fills it.
pub fn narrow(s: Shot, x: f64, y: f64, w: f64, h: f64) -> Shot {
    let (nx, ny) = (x / w * 2. - 1., 1. - y / h * 2.);
    Shot { m: mul(&[w, 0., 0., 0., 0., h, 0., 0., 0., 0., 1., 0., -nx * w, -ny * h, 0., 1.], &s.m), ..s }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn part(x: f64, peel: f64, band: u8, sys: u8, at: u32) -> Part {
        Part { min: [x - 0.05, -0.05, 0.85], max: [x + 0.05, 0.05, 0.95], c: [x, 0., 0.9], peel, band, sys, region: 1, variant: false, chunk: 0, level: [Range { first: at * 300, count: 300 }, Range { first: 900 + at * 60, count: 60 }, Range { first: 1080 + at * 12, count: 12 }, Range::default()] }
    }
    fn scene() -> Scene { Scene::new(vec![part(-0.2, 0.1, 0, SKIN, 0), part(0., 2.3, 2, 5, 1), part(0.2, 7.2, 7, BONE, 2)], [0., 0.0006, 0.0016, 0.004]) }
    fn view() -> View { View { region: -1, ..View::default() } }
    fn seen(s: &Scene) -> Vec<bool> { s.to.iter().map(|l| l.vis > 0.5).collect() }
    fn drawn(s: &Scene, pass: Pass, dist: f64, d: Option<Detail>) -> (Vec<i32>, Vec<i32>) { let (mut a, mut b) = (vec![], vec![]); s.ranges(0, pass, &shoot(0., 0., dist, [0., 0., 0.9], [0., 0.], 1.6), d, &mut a, &mut b); (a, b) }

    #[test]
    fn peeling_takes_layers_away_but_never_the_skeleton() {
        let mut s = scene();
        for (peel, want) in [(0., [true, true, true]), (1., [false, true, true]), (7., [false, false, true])] { s.set(&View { peel, ..view() }, true); assert_eq!(seen(&s), want) }
    }
    #[test]
    fn selection_shows_a_peeled_layer_and_hiding_wins() {
        let mut s = scene();
        s.set(&View { peel: 7., selected: vec![0], ..view() }, true); assert_eq!(seen(&s), [true, false, true]);
        s.set(&View { selected: vec![0], hidden: vec![0], ..view() }, true); assert_eq!(seen(&s), [false, true, true]);
    }
    #[test]
    fn isolating_leaves_one_and_xray_keeps_ghost_bones() {
        let mut s = scene();
        s.set(&View { isolate: vec![1], ..view() }, true); assert_eq!(seen(&s), [false, true, false]);
        s.set(&View { isolate: vec![1], xray: true, ..view() }, true); assert_eq!(seen(&s), [false, true, true]); assert_eq!(s.to[2].ghost, 0.55);
        s.set(&View { xray: true, selected: vec![1], ..view() }, true); assert_eq!((s.to[0].ghost, s.to[1].ghost, s.to[2].ghost), (0.5, 0., 0.7));
    }
    #[test]
    fn systems_regions_and_out_of_range_ids() {
        let mut s = scene();
        s.set(&View { systems_off: 1 << 5, ..view() }, true); assert_eq!(seen(&s), [true, false, true]);
        s.set(&View { region: 2, ..view() }, true); assert_eq!(seen(&s), [false, false, false]);
        s.set(&View { hidden: vec![999], ..view() }, true); assert_eq!(seen(&s), [true, true, true]);
    }
    #[test]
    fn movement_arrives_and_then_stops() {
        let mut s = scene(); s.set(&view(), true); s.set(&View { peel: 1., ..view() }, false);
        let mut n = 0; while s.step(1. / 60.) { n += 1; assert!(n < 120) }
        assert!(n > 10); assert_eq!(s.now, s.to);
    }
    #[test]
    fn neighbours_share_a_draw_call_and_what_is_off_screen_is_skipped() {
        let mut s = scene(); s.set(&view(), true);
        assert_eq!(drawn(&s, Pass::Solid, 3., None), (vec![300, 0, 600], vec![300; 3]));
        assert_eq!(drawn(&s, Pass::Solid, 0.3, None), (vec![300], vec![300]));
        s.set(&View { hidden: vec![1], ..view() }, true);
        assert_eq!(drawn(&s, Pass::Solid, 3., None), (vec![0, 600], vec![300, 300]));
        s.cut = true;
        assert!(drawn(&s, Pass::Solid, 3., None).0.is_empty()); assert_eq!(drawn(&s, Pass::Dissolving, 3., None).0.len(), 2);
    }
    #[test]
    fn far_away_is_lighter_but_never_by_more_than_the_slack() {
        let mut s = scene(); s.set(&view(), true);
        let d = Some(Detail { slack: 0.5, scale: 900. / (2. * (FOV / 2.).tan()) });
        for (dist, count) in [(0.6, 300), (3., 60), (9., 12)] { let n: i32 = drawn(&s, Pass::Pick, dist, d).1.iter().sum(); assert_eq!(n % count, 0, "{dist}"); assert!(n <= count * 3, "{dist}: {n}") }
    }
}

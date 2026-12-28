//! The body made of blocks: what is left after digging, and the faces that leaves to draw.
use crate::math::*;

pub const SIDE: usize = 16;
type I3 = [i32; 3];
/// Outward, across and up for each of the six faces.
const FACES: [(I3, I3, I3); 6] = [([1, 0, 0], [0, 1, 0], [0, 0, 1]), ([-1, 0, 0], [0, 0, 1], [0, 1, 0]), ([0, 1, 0], [0, 0, 1], [1, 0, 0]), ([0, -1, 0], [1, 0, 0], [0, 0, 1]), ([0, 0, 1], [1, 0, 0], [0, 1, 0]), ([0, 0, -1], [0, 1, 0], [1, 0, 0])];

#[derive(Default)]
struct Stroke { at: Vec<u32>, was: Vec<u8> }
pub struct Blocks {
    pub dim: [usize; 3], orig: Vec<u8>, lab: Vec<u8>, hidden: [bool; 256], cut: i32,
    pub chunks: [usize; 3], pub stale: Vec<bool>,
    done: Vec<Stroke>, undone: Vec<Stroke>, now: Option<Stroke>,
}
/// How many blocks of each label a change took away; negative when it brought them back.
pub type Tally = Vec<(u8, i32)>;
impl Blocks {
    pub fn new(dim: [usize; 3], lab: Vec<u8>) -> Option<Self> {
        if lab.len() != dim[0] * dim[1] * dim[2] { return None }
        let chunks = dim.map(|d| d.div_ceil(SIDE));
        Some(Self { dim, orig: lab.clone(), lab, hidden: [false; 256], cut: 0, chunks, stale: vec![true; chunks[0] * chunks[1] * chunks[2]], done: vec![], undone: vec![], now: None })
    }
    /// Label at a cell after peeling, cutting and digging; 0 is empty.
    #[inline]
    pub fn at(&self, p: I3) -> u8 {
        let [x, y, z] = self.dim;
        if p[0] < 0 || p[1] < self.cut.max(0) || p[2] < 0 || p[0] as usize >= x || p[1] as usize >= y || p[2] as usize >= z { return 0 }
        let l = self.lab[p[0] as usize + x * (p[1] as usize + y * p[2] as usize)];
        if self.hidden[l as usize] { 0 } else { l }
    }
    pub fn corner(&self, chunk: usize) -> [usize; 3] { let [a, b, _] = self.chunks; [chunk % a * SIDE, chunk / a % b * SIDE, chunk / (a * b) * SIDE] }
    /// Four numbers a corner: the cell, then face, shade, corner and label packed together.
    pub fn mesh(&mut self, chunk: usize, v: &mut Vec<u16>, ix: &mut Vec<u32>) {
        v.clear(); ix.clear(); self.stale[chunk] = false;
        let o = self.corner(chunk); let [x1, y1, z1]: [usize; 3] = std::array::from_fn(|k| (o[k] + SIDE).min(self.dim[k]));
        let plus = |a: I3, b: I3, k: i32| [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
        for z in o[2]..z1 { for y in o[1].max(self.cut.max(0) as usize)..y1 { for x in o[0]..x1 {
            let c = [x as i32, y as i32, z as i32]; let l = self.at(c);
            if l == 0 { continue }
            for (f, &(n, u, w)) in FACES.iter().enumerate() {
                let next = plus(c, n, 1);
                if self.at(next) != 0 { continue }
                let b = v.len() as u32 / 4; let front = if f % 2 == 0 { 1 } else { 0 };
                let mut shade = [0; 4];
                for (k, s) in shade.iter_mut().enumerate() {
                    let (cu, cw) = ((k == 1 || k == 2) as i32, (k >= 2) as i32); let (du, dw) = (cu * 2 - 1, cw * 2 - 1);
                    let full = |p: I3| (self.at(p) != 0) as u16;
                    let (a, e, g) = (full(plus(next, u, du)), full(plus(next, w, dw)), full(plus(plus(next, u, du), w, dw)));
                    *s = if a == 1 && e == 1 { 0 } else { 3 - a - e - g };
                    for i in 0..3 { v.push((c[i] + n[i].abs() * front + u[i] * cu + w[i] * cw) as u16) }
                    v.push(f as u16 | *s << 3 | (k as u16) << 5 | (l as u16) << 8);
                }
                // flip the diagonal where the corner shade would otherwise crease
                ix.extend(if shade[0] + shade[2] > shade[1] + shade[3] { [b, b + 1, b + 2, b, b + 2, b + 3] } else { [b + 1, b + 2, b + 3, b + 1, b + 3, b] });
            }
        } } }
    }
    /// A block's neighbours are shaded by it too, so their chunks go stale with its own.
    fn touch(&mut self, p: I3) {
        for k in 0..8 {
            let q: I3 = std::array::from_fn(|i| p[i] + if k >> i & 1 == 1 { 1 } else { -1 });
            if (0..3).any(|i| q[i] < 0 || q[i] as usize >= self.chunks[i] * SIDE) { continue }
            let c = q.map(|v| v as usize / SIDE); self.stale[c[0] + self.chunks[0] * (c[1] + self.chunks[1] * c[2])] = true;
        }
    }
    pub fn hide(&mut self, l: &[u8]) { self.hidden = [false; 256]; for &i in l { self.hidden[i as usize] = true } self.stale.fill(true) }
    pub fn cut(&mut self, to: i32) {
        if to == self.cut { return }
        let (a, b) = (to.min(self.cut) - 1, to.max(self.cut) + 1); self.cut = to;
        for i in 0..self.stale.len() { let y = self.corner(i)[1] as i32; if y <= b && y + SIDE as i32 >= a { self.stale[i] = true } }
    }
    /// Walk the grid from `from` along `dir` until a filled cell is met. Both are in cells, from the grid's corner.
    pub fn pick(&self, from: V3, dir: V3) -> Option<(I3, u8)> {
        let (mut t0, mut t1) = (0f64, 1e9f64);
        for i in 0..3 { let (a, b) = (-from[i] / dir[i], (self.dim[i] as f64 - from[i]) / dir[i]); t0 = t0.max(a.min(b)); t1 = t1.min(a.max(b)) }
        if t0 >= t1 { return None }
        let p = add(from, dir, t0 + 1e-3); let mut c = p.map(|v| v.floor() as i32);
        let step = dir.map(|d| if d > 0. { 1 } else { -1 }); let dt = dir.map(|d| (1. / d).abs());
        let mut tm: V3 = std::array::from_fn(|i| if step[i] > 0 { c[i] as f64 + 1. - p[i] } else { p[i] - c[i] as f64 } * dt[i]);
        for _ in 0..400 {
            let l = self.at(c); if l != 0 { return Some((c, l)) }
            let i = if tm[0] < tm[1] { if tm[0] < tm[2] { 0 } else { 2 } } else if tm[1] < tm[2] { 1 } else { 2 };
            c[i] += step[i]; tm[i] += dt[i];
            if c[i] < 0 || c[i] as usize >= self.dim[i] { return None }
        }
        None
    }
    /// Take a ball of blocks out.
    pub fn dig(&mut self, at: I3, r: i32) -> Tally {
        let mut n = [0i32; 256]; let lim = (r as f64 + 0.35).powi(2);
        for z in -r..=r { for y in -r..=r { for x in -r..=r {
            if (x * x + y * y + z * z) as f64 > lim { continue }
            let p = [at[0] + x, at[1] + y, at[2] + z]; let l = self.at(p); if l == 0 { continue }
            let i = p[0] as usize + self.dim[0] * (p[1] as usize + self.dim[1] * p[2] as usize);
            if let Some(s) = &mut self.now { s.at.push(i as u32); s.was.push(l) }
            self.lab[i] = 0; n[l as usize] += 1; self.touch(p);
        } } }
        tally(&n)
    }
    pub fn begin(&mut self) { self.now = Some(Stroke::default()) }
    pub fn end(&mut self) { if let Some(s) = self.now.take().filter(|s| !s.at.is_empty()) { self.done.push(s); self.undone.clear() } }
    pub fn undos(&self) -> usize { self.done.len() }
    pub fn redos(&self) -> usize { self.undone.len() }
    pub fn undo(&mut self) -> Tally { let Some(s) = self.done.pop() else { return vec![] }; let t = self.put(&s, true); self.undone.push(s); t }
    pub fn redo(&mut self) -> Tally { let Some(s) = self.undone.pop() else { return vec![] }; let t = self.put(&s, false); self.done.push(s); t }
    fn put(&mut self, s: &Stroke, back: bool) -> Tally {
        let mut n = [0i32; 256]; let [x, y, _] = self.dim;
        for (&i, &l) in s.at.iter().zip(&s.was) { let i = i as usize; self.lab[i] = if back { l } else { 0 }; n[l as usize] += if back { -1 } else { 1 }; self.touch([(i % x) as i32, (i / x % y) as i32, (i / (x * y)) as i32]) }
        tally(&n)
    }
    pub fn reset(&mut self) { self.lab.copy_from_slice(&self.orig); self.done.clear(); self.undone.clear(); self.now = None; self.stale.fill(true) }
}
fn tally(n: &[i32; 256]) -> Tally { n.iter().enumerate().filter(|x| *x.1 != 0).map(|(l, &c)| (l as u8, c)).collect() }

#[cfg(test)]
mod tests {
    use super::*;
    fn solid() -> Blocks { Blocks::new([20, 20, 20], vec![7; 8000]).unwrap() }
    fn faces(b: &mut Blocks) -> usize { let (mut v, mut i) = (vec![], vec![]); (0..b.stale.len()).map(|c| { b.mesh(c, &mut v, &mut i); assert_eq!(v.len() / 16, i.len() / 6); i.len() / 6 }).sum() }

    #[test]
    fn only_the_outside_is_drawn() { assert!(Blocks::new([2, 2, 2], vec![1; 7]).is_none()); assert_eq!(faces(&mut solid()), 6 * 400) }
    #[test]
    fn a_dug_block_opens_five_faces_and_undo_closes_them() {
        let mut b = solid(); faces(&mut b);
        b.begin(); assert_eq!(b.dig([10, 0, 10], 0), [(7, 1)]); b.end();
        assert!(b.stale.iter().any(|x| *x)); assert_eq!(faces(&mut b), 2400 - 1 + 5);
        assert_eq!(b.undo(), [(7, -1)]); assert_eq!(faces(&mut b), 2400); assert_eq!((b.undos(), b.redos()), (0, 1));
        assert_eq!(b.redo(), [(7, 1)]); b.reset(); assert_eq!((b.undos(), b.redos(), faces(&mut b)), (0, 0, 2400));
    }
    #[test]
    fn picking_meets_the_first_block_that_is_left() {
        let mut b = solid(); let (eye, dir) = ([10.5, -9., 10.5], norm([1e-9, 1., 1e-9]));
        assert_eq!(b.pick(eye, dir), Some(([10, 0, 10], 7))); b.dig([10, 0, 10], 2); assert_eq!(b.pick(eye, dir), Some(([10, 3, 10], 7)));
        b.cut(6); assert_eq!(b.pick(eye, dir), Some(([10, 6, 10], 7))); b.hide(&[7]); assert_eq!(b.pick(eye, dir), None);
        assert_eq!(solid().pick(eye, norm([1e-9, -1., 1e-9])), None);
    }
}

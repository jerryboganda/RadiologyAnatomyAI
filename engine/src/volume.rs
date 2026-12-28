//! A labelled scan: which label sits where, and what the 3D pane and the names on a slice need from that.
pub struct Volume { pub dim: [usize; 3], pub lab: Vec<u8>, boxes: Vec<Option<Box3>>, vis: [u8; 256], sel: u8, step: usize }
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Box3 { pub min: [usize; 3], pub max: [usize; 3] }
impl Box3 {
    fn join(self, o: Self) -> Self { Self { min: std::array::from_fn(|k| self.min[k].min(o.min[k])), max: std::array::from_fn(|k| self.max[k].max(o.max[k])) } }
    pub fn size(&self) -> [usize; 3] { std::array::from_fn(|k| self.max[k] - self.min[k] + 1) }
}
/// Where a label is on one slice: how much of it, its middle, and the nearest point to the middle that is really inside it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot { pub label: u8, pub count: u32, pub u: f64, pub v: f64 }

impl Volume {
    pub fn new(dim: [usize; 3], lab: Vec<u8>) -> Option<Self> {
        let [x, y, z] = dim;
        if x * y * z == 0 || lab.len() != x * y * z { return None }
        let mut b: Vec<Option<Box3>> = vec![None; 256];
        for (r, row) in lab.chunks_exact(x).enumerate() {
            let (cy, cz) = (r % y, r / y); let mut i = 0;
            // labels come in long runs, so only their ends need looking at
            while i < x { let l = row[i]; let from = i; while i < x && row[i] == l { i += 1 } if l != 0 { let n = Box3 { min: [from, cy, cz], max: [i - 1, cy, cz] }; let e = &mut b[l as usize]; *e = Some(e.map_or(n, |o| o.join(n))) } }
        }
        Some(Self { dim, step: if lab.len() > 9_000_000 { 2 } else { 1 }, lab, boxes: b, vis: [0; 256], sel: 0 })
    }
    pub fn mask_dim(&self) -> [usize; 3] { self.dim.map(|d| (d / self.step).max(1)) }

    /// Change what is shown. Returns the part of the mask that is no longer right, in mask cells.
    pub fn show(&mut self, vis: &[u8; 256], sel: u8, all: bool) -> Option<Box3> {
        let mut dirty: Option<Box3> = None;
        for l in 1..256 {
            let was = (self.vis[l], self.sel as usize == l); let now = (vis[l], sel as usize == l);
            if let (true, Some(b)) = (was != now, self.boxes[l]) { dirty = Some(dirty.map_or(b, |d| d.join(b))) }
        }
        self.vis = *vis; self.sel = sel;
        let m = self.mask_dim(); let whole = Box3 { min: [0; 3], max: m.map(|d| d - 1) };
        if all { return Some(whole) }
        dirty.map(|d| Box3 { min: std::array::from_fn(|k| (d.min[k] / self.step).min(m[k] - 1)), max: std::array::from_fn(|k| (d.max[k] / self.step).min(m[k] - 1)) })
    }
    /// Two bytes a cell: shown at all, and selected.
    pub fn mask(&self, b: Box3, out: &mut Vec<u8>) {
        out.clear(); let [x, y, _] = self.dim; let s = self.step;
        let table: [[u8; 2]; 256] = std::array::from_fn(|l| if l == 0 { [0, 0] } else { [self.vis[l], if l == self.sel as usize { 255 } else { 0 }] });
        for z in b.min[2]..=b.max[2] { for r in b.min[1]..=b.max[1] {
            let row = &self.lab[x * (r * s + y * z * s)..][..x];
            out.extend(row[b.min[0] * s..=b.max[0] * s].iter().step_by(s).flat_map(|&l| table[l as usize]));
        } }
    }
    /// Labels on one slice. `u` runs across, `v` down, `w` through; 0, 1, 2 are the volume's own axes.
    pub fn spots(&self, u: usize, v: usize, w: usize, at: usize) -> Vec<Spot> {
        let (nu, nv) = (self.dim[u], self.dim[v]); let jump = [1, self.dim[0], self.dim[0] * self.dim[1]];
        if at >= self.dim[w] { return vec![] }
        let each = |f: &mut dyn FnMut(usize, usize, u8)| for b in 0..nv { let mut i = at * jump[w] + b * jump[v]; for a in 0..nu { let l = self.lab[i]; if l != 0 { f(a, b, l) } i += jump[u] } };
        let mut sum = [(0u32, 0u64, 0u64); 256];
        each(&mut |a, b, l| { let s = &mut sum[l as usize]; s.0 += 1; s.1 += a as u64; s.2 += b as u64 });
        let mid: [(f64, f64); 256] = std::array::from_fn(|l| { let s = sum[l]; if s.0 == 0 { (0., 0.) } else { (s.1 as f64 / s.0 as f64, s.2 as f64 / s.0 as f64) } });
        // the middle of a curved structure may lie outside it; then the nearest point inside is used
        let inside = |l: usize| { let (a, b) = ((mid[l].0 + 0.5).floor() as usize, (mid[l].1 + 0.5).floor() as usize); self.lab[at * jump[w] + b * jump[v] + a * jump[u]] == l as u8 };
        let out: [bool; 256] = std::array::from_fn(|l| sum[l].0 > 0 && !inside(l));
        let mut best = mid; let mut gap = [f64::INFINITY; 256];
        if out.iter().any(|x| *x) { each(&mut |a, b, l| { let l = l as usize; if out[l] { let e = (a as f64 - mid[l].0).powi(2) + (b as f64 - mid[l].1).powi(2); if e < gap[l] { gap[l] = e; best[l] = (a as f64, b as f64) } } }) }
        (1..256).filter(|&l| sum[l].0 > 0).map(|l| Spot { label: l as u8, count: sum[l].0, u: best[l].0, v: best[l].1 }).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// A C-shaped label 1, whose middle is empty, and a small label 2.
    fn vol() -> Volume { let mut l = vec![0; 10 * 10 * 4]; for z in 0..4 { for i in 1..9 { l[i + 10 * (1 + 10 * z)] = 1; l[i + 10 * (8 + 10 * z)] = 1; l[1 + 10 * (i + 10 * z)] = 1 } l[7 + 10 * (4 + 10 * z)] = 2 } Volume::new([10, 10, 4], l).unwrap() }
    #[test]
    fn a_curved_label_is_marked_where_it_really_is() {
        let v = vol(); let s = v.spots(0, 1, 2, 1);
        assert_eq!(s.len(), 2); assert_eq!(s[0].count, 22); assert_eq!(v.lab[s[0].u as usize + 10 * (s[0].v as usize + 10)], 1);
        assert_eq!(s[1], Spot { label: 2, count: 1, u: 7., v: 4. }); assert!(v.spots(0, 1, 2, 9).is_empty()); assert_eq!(v.spots(1, 2, 0, 7).len(), 2);
    }
    #[test]
    fn only_what_changed_is_rebuilt_and_it_matches_a_full_rebuild() {
        let mut v = vol(); let mut vis = [0; 256]; vis[1] = 255; vis[2] = 255;
        let whole = v.show(&vis, 0, true).unwrap(); let (mut a, mut b) = (vec![], vec![]); v.mask(whole, &mut a); assert_eq!(a.len(), 800);
        assert_eq!(v.show(&vis, 0, false), None);
        let d = v.show(&vis, 2, false).unwrap(); assert_eq!(d, Box3 { min: [7, 4, 0], max: [7, 4, 3] });
        v.mask(d, &mut b); assert_eq!(b, [255, 255].repeat(4));
        for z in 0..4 { let i = (7 + 10 * (4 + 10 * z)) * 2; a[i..i + 2].copy_from_slice(&b[z * 2..z * 2 + 2]) }
        v.mask(whole, &mut b); assert_eq!(a, b);
    }
    #[test]
    fn refuses_a_volume_of_the_wrong_size() { assert!(Volume::new([4, 4, 4], vec![0; 63]).is_none()); assert!(Volume::new([0, 4, 4], vec![]).is_none()) }
}

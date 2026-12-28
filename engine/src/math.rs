//! Just enough 3D arithmetic. Everything is worked out in f64 and only rounded when it goes to the graphics card.
pub type V3 = [f64; 3];
/// Column-major, as WebGL wants it.
pub type M4 = [f64; 16];

pub fn sub(a: V3, b: V3) -> V3 { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
pub fn add(a: V3, b: V3, k: f64) -> V3 { [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k] }
pub fn dot(a: V3, b: V3) -> f64 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
pub fn cross(a: V3, b: V3) -> V3 { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }
pub fn norm(a: V3) -> V3 { let l = dot(a, a).sqrt(); if l == 0. { a } else { [a[0] / l, a[1] / l, a[2] / l] } }

pub fn mul(a: &M4, b: &M4) -> M4 {
    std::array::from_fn(|i| { let (c, r) = (i / 4, i % 4); (0..4).map(|k| a[k * 4 + r] * b[c * 4 + k]).sum() })
}
/// Perspective with the optical centre shifted by (ox, oy), so a target can sit in the free part of the canvas.
pub fn perspective(fov: f64, asp: f64, n: f64, f: f64, ox: f64, oy: f64) -> M4 {
    let t = 1. / (fov / 2.).tan();
    [t / asp, 0., 0., 0., 0., t, 0., 0., -ox, -oy, (f + n) / (n - f), -1., 0., 0., 2. * f * n / (n - f), 0.]
}
pub fn look_at(e: V3, t: V3) -> M4 {
    let z = norm(sub(e, t)); let x = norm(cross([0., 0., 1.], z)); let y = cross(z, x);
    [x[0], y[0], z[0], 0., x[1], y[1], z[1], 0., x[2], y[2], z[2], 0., -dot(x, e), -dot(y, e), -dot(z, e), 1.]
}
pub fn apply(m: &M4, p: V3) -> [f64; 4] { std::array::from_fn(|r| m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]) }
/// The six sides of what the camera sees; a point is inside when every one gives a positive number.
pub fn planes(m: &M4) -> [[f64; 4]; 6] {
    std::array::from_fn(|i| { let (r, s) = (i / 2, if i % 2 == 0 { 1. } else { -1. }); std::array::from_fn(|c| m[c * 4 + 3] + s * m[c * 4 + r]) })
}
pub fn f32s<const N: usize>(a: &[f64; N]) -> [f32; N] { std::array::from_fn(|i| a[i] as f32) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn target_lands_in_the_shifted_centre() {
        let (e, t) = ([0.4, -3., 1.2], [0.1, 0., 0.9]);
        let m = mul(&perspective(0.5, 1.6, 0.1, 9., 0.2, -0.1), &look_at(e, t));
        let q = apply(&m, t);
        assert!((q[0] / q[3] - 0.2).abs() < 1e-9 && (q[1] / q[3] + 0.1).abs() < 1e-9);
        assert!(planes(&m).iter().all(|p| p[0] * t[0] + p[1] * t[1] + p[2] * t[2] + p[3] > 0.));
        let behind = add(e, sub(e, t), 1.);
        assert!(planes(&m).iter().any(|p| p[0] * behind[0] + p[1] * behind[1] + p[2] * behind[2] + p[3] < 0.));
    }
}

//! Strata's 3D engine. `scene`, `blocks` and `volume` decide what to show; `body`, `cubes` and `scan` put it on the graphics card.
pub mod blocks;
pub mod math;
pub mod scene;
pub mod volume;
#[cfg(target_arch = "wasm32")]
mod body;
#[cfg(target_arch = "wasm32")]
mod cubes;
#[cfg(target_arch = "wasm32")]
mod gl;
#[cfg(target_arch = "wasm32")]
mod scan;

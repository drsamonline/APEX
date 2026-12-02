//! Batch 2 — procedural terrain, erosion and biome classification.
//!
//! Planned surface (keep in sync with `src/world/terrain.ts`):
//!   * `heightmap(seed, size, resolution) -> Vec<f32>` — deterministic fBm.
//!   * `erode(&mut heights, iterations)` — hydraulic erosion pass.
//!   * `biome(temperature, moisture, altitude) -> u8` — 20-way blended biome id.
//!
//! Reference implementations to port from: `AskAlice/threejs-worldgen`
//! (seeded climate + quadtree streaming) and `CK42BB/procedural-landscapes-threejs`
//! (WebGPU compute terrain). See docs/REPOS.md.

/// Deterministic 32-bit hash — shared by every generator in the project.
pub fn hash32(mut x: u32) -> u32 {
    x ^= x >> 16;
    x = x.wrapping_mul(0x7feb_352d);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846c_a68b);
    x ^= x >> 16;
    x
}

/// Placeholder fBm so the crate has a callable, tested entry point.
pub fn height(seed: u32, x: f32, z: f32) -> f32 {
    let mut amp = 1.0f32;
    let mut freq = 0.02f32;
    let mut sum = 0.0f32;
    let mut norm = 0.0f32;
    for octave in 0..4u32 {
        let n = hash32(seed ^ octave.wrapping_mul(0x9e37_79b9)) as f32 / u32::MAX as f32;
        sum += (x * freq + n * 6.283).sin() * (z * freq + n * 3.1).cos() * amp;
        norm += amp;
        amp *= 0.5;
        freq *= 2.0;
    }
    sum / norm
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn height_is_stable_for_a_seed() {
        assert_eq!(height(7, 12.5, -3.25), height(7, 12.5, -3.25));
    }

    #[test]
    fn height_stays_bounded() {
        for i in 0..1000 {
            let h = height(1, i as f32 * 0.7, i as f32 * -1.3);
            assert!(h.abs() <= 1.0);
        }
    }
}

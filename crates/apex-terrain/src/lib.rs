//! Procedural terrain: seeded fBm, biome classification and chunk generation.
//!
//! Everything here is a pure function of `(seed, x, z)`. That property is what
//! makes the world streamable — a chunk can be discarded and regenerated
//! identically, so nothing has to be persisted and a client can predict terrain
//! it has never been sent.
//!
//! `src/world/heightmap.ts` mirrors this file operation for operation. Change
//! one, change the other: the renderer and the physics worker must agree on
//! where the ground is, to the millimetre.

/// Number of biome ids the classifier can return.
pub const BIOME_COUNT: u32 = 6;

pub const BIOME_WATER: u32 = 0;
pub const BIOME_SAND: u32 = 1;
pub const BIOME_GRASS: u32 = 2;
pub const BIOME_FOREST: u32 = 3;
pub const BIOME_ROCK: u32 = 4;
pub const BIOME_SNOW: u32 = 5;

#[inline]
fn smooth(t: f32) -> f32 {
    t * t * (3.0 - 2.0 * t)
}

#[inline]
fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    if edge0 == edge1 {
        return if x < edge0 { 0.0 } else { 1.0 };
    }
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Deterministic 2D hash → [0,1). The basis of every noise function here.
#[inline]
fn hash2(ix: i32, iz: i32, seed: u32) -> f32 {
    let mut h = seed
        ^ (ix as u32).wrapping_mul(0x27d4_eb2d)
        ^ (iz as u32).wrapping_mul(0x1656_67b1);
    h ^= h >> 15;
    h = h.wrapping_mul(0x2c1b_3c6d);
    h ^= h >> 12;
    h = h.wrapping_mul(0x297a_2d39);
    h ^= h >> 15;
    (h & 0x00ff_ffff) as f32 / 16_777_215.0
}

/// Bilinear value noise with smooth interpolation.
pub fn value_noise(x: f32, z: f32, seed: u32) -> f32 {
    let x0 = x.floor();
    let z0 = z.floor();
    let fx = x - x0;
    let fz = z - z0;
    let ix = x0 as i32;
    let iz = z0 as i32;

    let a = hash2(ix, iz, seed);
    let b = hash2(ix + 1, iz, seed);
    let c = hash2(ix, iz + 1, seed);
    let d = hash2(ix + 1, iz + 1, seed);

    let u = smooth(fx);
    let v = smooth(fz);
    let ab = a + (b - a) * u;
    let cd = c + (d - c) * u;
    ab + (cd - ab) * v
}

/// Fractal brownian motion, normalised to [0,1].
pub fn fbm(x: f32, z: f32, seed: u32, octaves: u32) -> f32 {
    let mut amp = 1.0f32;
    let mut freq = 1.0f32;
    let mut sum = 0.0f32;
    let mut norm = 0.0f32;
    for o in 0..octaves {
        sum += value_noise(x * freq, z * freq, seed ^ o.wrapping_mul(0x9e37_79b9)) * amp;
        norm += amp;
        amp *= 0.5;
        // Irrational-ish lacunarity: octaves never line up, so no grid repeats.
        freq *= 2.03;
    }
    sum / norm
}

/// World height in metres at a world position. Sea level is 0.
pub fn height(seed: u32, x: f32, z: f32) -> f32 {
    // Continents: very low frequency, decides where land is at all.
    let continent = fbm(x * 0.00055, z * 0.00055, seed, 4);
    let continental = (continent - 0.42) * 3.2;

    // Rolling ground.
    let hills = fbm(x * 0.006, z * 0.006, seed ^ 0x51, 5) - 0.5;

    // Ridged mountains, masked to the interior of continents.
    let ridge_noise = fbm(x * 0.0022, z * 0.0022, seed ^ 0xa7, 4);
    let ridge = 1.0 - (2.0 * ridge_noise - 1.0).abs();
    let mountain_mask = smoothstep(0.58, 0.88, continent);

    let mut h = continental * 26.0 + hills * 14.0 + ridge * ridge * 130.0 * mountain_mask;

    // River valleys: carve where a low-frequency field crosses its midpoint.
    let river = fbm(x * 0.0016, z * 0.0016, seed ^ 0x3c, 3);
    let carve = smoothstep(0.035, 0.0, (river - 0.5).abs());
    h -= carve * 18.0;

    h
}

/// Biome id from height, slope (0 = flat, 1 = vertical) and moisture.
pub fn biome(h: f32, slope: f32, moisture: f32) -> u32 {
    if h < 0.5 {
        BIOME_WATER
    } else if h < 3.5 {
        BIOME_SAND
    } else if slope > 0.55 {
        BIOME_ROCK
    } else if h > 128.0 {
        BIOME_SNOW
    } else if h > 84.0 {
        BIOME_ROCK
    } else if moisture > 0.55 {
        BIOME_FOREST
    } else {
        BIOME_GRASS
    }
}

/// Moisture field, [0,1]. Separate from height so forest and grass can interleave.
pub fn moisture(seed: u32, x: f32, z: f32) -> f32 {
    fbm(x * 0.0031, z * 0.0031, seed ^ 0x77, 3)
}

/// Sample a square patch. Returns `(res+1)^2` heights, row-major in z then x:
/// index = `j * (res+1) + i` for grid cell `(i, j)`.
pub fn chunk(seed: u32, x0: f32, z0: f32, size: f32, res: u32) -> Vec<f32> {
    let n = (res + 1) as usize;
    let step = size / res as f32;
    let mut out = Vec::with_capacity(n * n);
    for j in 0..n {
        let z = z0 + j as f32 * step;
        for i in 0..n {
            let x = x0 + i as f32 * step;
            out.push(height(seed, x, z));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn height_is_pure() {
        assert_eq!(height(7, 12.5, -3.25), height(7, 12.5, -3.25));
    }

    #[test]
    fn height_varies_with_seed() {
        assert_ne!(height(7, 120.0, 40.0), height(8, 120.0, 40.0));
    }

    #[test]
    fn height_is_continuous() {
        // A one-metre step must never move the ground by more than a few metres,
        // or chunks will crack against each other.
        let mut worst = 0.0f32;
        for i in 0..2000 {
            let x = i as f32 * 3.7;
            let a = height(1, x, 11.0);
            let b = height(1, x + 1.0, 11.0);
            worst = worst.max((a - b).abs());
        }
        assert!(worst < 6.0, "worst one-metre delta {worst}");
    }

    #[test]
    fn heights_stay_in_a_sane_range() {
        for i in 0..5000 {
            let x = (i % 100) as f32 * 37.0;
            let z = (i / 100) as f32 * 41.0;
            let h = height(3, x, z);
            assert!(h > -120.0 && h < 400.0, "height {h} out of range at {x},{z}");
        }
    }

    #[test]
    fn chunk_has_the_right_shape() {
        let res = 16;
        let c = chunk(1, 0.0, 0.0, 64.0, res);
        assert_eq!(c.len(), ((res + 1) * (res + 1)) as usize);
    }

    #[test]
    fn chunk_matches_direct_sampling() {
        let res = 8;
        let size = 64.0;
        let c = chunk(5, 100.0, -50.0, size, res);
        let n = (res + 1) as usize;
        let step = size / res as f32;
        for j in 0..n {
            for i in 0..n {
                let expected = height(5, 100.0 + i as f32 * step, -50.0 + j as f32 * step);
                assert!((c[j * n + i] - expected).abs() < 1e-4);
            }
        }
    }

    #[test]
    fn biomes_are_ordered_by_height() {
        assert_eq!(biome(-5.0, 0.1, 0.5), BIOME_WATER);
        assert_eq!(biome(1.0, 0.1, 0.5), BIOME_SAND);
        assert_eq!(biome(20.0, 0.1, 0.2), BIOME_GRASS);
        assert_eq!(biome(20.0, 0.1, 0.9), BIOME_FOREST);
        assert_eq!(biome(200.0, 0.1, 0.9), BIOME_SNOW);
        assert_eq!(biome(40.0, 0.9, 0.9), BIOME_ROCK);
    }

    #[test]
    fn noise_is_bounded() {
        for i in 0..1000 {
            let v = fbm(i as f32 * 0.13, i as f32 * -0.7, 9, 5);
            assert!((0.0..=1.0).contains(&v), "fbm out of range: {v}");
        }
    }
}

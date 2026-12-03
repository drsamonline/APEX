//! APEX deterministic simulation core.
//!
//! The page owns wall-clock time. This crate owns *simulation* time: it is
//! advanced only by an explicit `tick(input, yaw, dt)` call at a fixed 1/60 s
//! step. Given the same tick sequence it produces the same state on every
//! platform — that is what makes client-side prediction and, later, an
//! authoritative Rust shard possible (Blueprint §3, Phase 8).
//!
//! The TypeScript implementation in `src/sim/ts-core.ts` mirrors this file
//! operation for operation. If you change one, change the other: the browser
//! falls back to the TS core when the WASM module has not been built yet, and
//! the two must be behaviourally identical.

use wasm_bindgen::prelude::*;

/// Input bitmask — mirrors `INPUT` in `src/sim/types.ts`.
pub const IN_FORWARD: u32 = 1 << 0;
pub const IN_BACK: u32 = 1 << 1;
pub const IN_LEFT: u32 = 1 << 2;
pub const IN_RIGHT: u32 = 1 << 3;
pub const IN_JUMP: u32 = 1 << 4;
pub const IN_SPRINT: u32 = 1 << 5;
pub const IN_FLY: u32 = 1 << 6;
pub const IN_DESCEND: u32 = 1 << 7;

/// State bitmask — mirrors `STATE` in `src/sim/types.ts`.
pub const ST_GROUNDED: u32 = 1 << 0;
pub const ST_FLYING: u32 = 1 << 1;
pub const ST_SPRINTING: u32 = 1 << 2;
pub const ST_JUMPED: u32 = 1 << 3;

const GRAVITY: f32 = -24.0;
const TERMINAL_VELOCITY: f32 = -60.0;
const WALK_SPEED: f32 = 6.0;
const SPRINT_SPEED: f32 = 11.0;
const FLY_SPEED: f32 = 26.0;
const GROUND_ACCEL: f32 = 70.0;
const AIR_ACCEL: f32 = 14.0;
const FLY_ACCEL: f32 = 26.0;
const JUMP_VELOCITY: f32 = 8.4;

/// Number of f32 values in the state block: pos(3) vel(3) yaw pitch state frame.
pub const STATE_LEN: usize = 10;

#[inline]
fn move_toward(current: f32, target: f32, max_delta: f32) -> f32 {
    let d = target - current;
    if d.abs() <= max_delta {
        target
    } else if d > 0.0 {
        current + max_delta
    } else {
        current - max_delta
    }
}

#[wasm_bindgen]
pub struct Core {
    px: f32,
    py: f32,
    pz: f32,
    vx: f32,
    vy: f32,
    vz: f32,
    yaw: f32,
    pitch: f32,
    grounded: bool,
    flying: bool,
    sprinting: bool,
    jumped: bool,
    frame: u32,
    /// Seconds since the player was last grounded. Lets a jump land just after
    /// walking off a ledge, which is the difference between "responsive" and
    /// "it ate my input".
    coyote: f32,
    /// Seconds since jump was pressed. Lets a jump pressed just before landing
    /// fire on contact instead of being swallowed.
    jump_buffer: f32,
    prev_jump: bool,
}

impl Default for Core {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
impl Core {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Core {
        Core {
            px: 0.0,
            py: 6.0,
            pz: 0.0,
            vx: 0.0,
            vy: 0.0,
            vz: 0.0,
            yaw: 0.0,
            pitch: 0.0,
            grounded: false,
            flying: false,
            sprinting: false,
            jumped: false,
            frame: 0,
            coyote: 0.0,
            jump_buffer: 0.0,
            prev_jump: false,
        }
    }

    /// Advance the simulation exactly one fixed step.
    pub fn tick(&mut self, input: u32, yaw: f32, dt: f32) {
        self.yaw = yaw;

        // --- desired horizontal direction, in world space, from yaw ---
        let (sy, cy) = (yaw.sin(), yaw.cos());
        let mut fx = 0.0f32;
        let mut fz = 0.0f32;
        if input & IN_FORWARD != 0 {
            fx -= sy;
            fz -= cy;
        }
        if input & IN_BACK != 0 {
            fx += sy;
            fz += cy;
        }
        if input & IN_LEFT != 0 {
            fx -= cy;
            fz += sy;
        }
        if input & IN_RIGHT != 0 {
            fx += cy;
            fz -= sy;
        }
        let len = (fx * fx + fz * fz).sqrt();
        if len > 1e-5 {
            fx /= len;
            fz /= len;
        }

        self.flying = input & IN_FLY != 0;
        self.sprinting = input & IN_SPRINT != 0;

        let max_speed = if self.flying {
            FLY_SPEED
        } else if self.sprinting {
            SPRINT_SPEED
        } else {
            WALK_SPEED
        };
        let accel = if self.flying {
            FLY_ACCEL
        } else if self.grounded {
            GROUND_ACCEL
        } else {
            AIR_ACCEL
        };

        let step = accel * dt;
        self.vx = move_toward(self.vx, fx * max_speed, step);
        self.vz = move_toward(self.vz, fz * max_speed, step);

        // --- vertical ---
        self.jumped = false;
        if self.flying {
            let target_vy = if input & IN_DESCEND != 0 {
                -FLY_SPEED * 0.6
            } else if input & IN_JUMP != 0 {
                FLY_SPEED * 0.6
            } else {
                0.0
            };
            self.vy = move_toward(self.vy, target_vy, FLY_ACCEL * dt);
        } else {
            self.vy += GRAVITY * dt;
            if self.vy < TERMINAL_VELOCITY {
                self.vy = TERMINAL_VELOCITY;
            }

            // Coyote time and jump buffering. Both are short by design: long
            // enough to forgive a frame of lateness, short enough that the
            // player never feels the game jump for them.
            const COYOTE: f32 = 0.12;
            const BUFFER: f32 = 0.14;
            let jump_now = input & IN_JUMP != 0;
            if self.grounded {
                self.coyote = COYOTE;
            } else {
                self.coyote = (self.coyote - dt).max(0.0);
            }
            if jump_now && !self.prev_jump {
                self.jump_buffer = BUFFER;
            } else {
                self.jump_buffer = (self.jump_buffer - dt).max(0.0);
            }
            self.prev_jump = jump_now;

            if self.jump_buffer > 0.0 && self.coyote > 0.0 {
                self.vy = JUMP_VELOCITY;
                self.grounded = false;
                self.jumped = true;
                self.coyote = 0.0;
                self.jump_buffer = 0.0;
            }
        }

        // --- integrate (prediction; the physics worker is authoritative) ---
        self.px += self.vx * dt;
        self.py += self.vy * dt;
        self.pz += self.vz * dt;
        // No hard floor: the ground is terrain and only the physics worker knows
        // where it is. Grounding arrives through `set_grounded`.

        self.frame = self.frame.wrapping_add(1);
    }

    /// Physics worker reports contact with the world.
    pub fn set_grounded(&mut self, grounded: bool) {
        self.grounded = grounded;
        if grounded {
            self.coyote = 0.12;
            if self.vy < 0.0 {
                self.vy = 0.0;
            }
        }
    }

    /// Add to velocity. A shove from outside the simulation: a hit, a dash, a
    /// blast wave. Clamped so nothing launches the player into orbit.
    pub fn push(&mut self, vx: f32, vy: f32, vz: f32) {
        self.vx = (self.vx + vx).clamp(-40.0, 40.0);
        self.vy = (self.vy + vy).clamp(-40.0, 40.0);
        self.vz = (self.vz + vz).clamp(-40.0, 40.0);
        self.grounded = false;
    }

    /// Restore a full state from an authoritative snapshot. Reconciliation
    /// replays every input after this point, so velocity has to come back too —
    /// position alone would silently change where the player is going.
    pub fn set_state(&mut self, x: f32, y: f32, z: f32, vx: f32, vy: f32, vz: f32) {
        self.px = x;
        self.py = y;
        self.pz = z;
        self.vx = vx;
        self.vy = vy;
        self.vz = vz;
    }

    /// Adopt the authoritative position resolved by the physics worker.
    pub fn set_position(&mut self, x: f32, y: f32, z: f32) {
        self.px = x;
        self.py = y;
        self.pz = z;
    }

    pub fn set_look(&mut self, yaw: f32, pitch: f32) {
        self.yaw = yaw;
        self.pitch = pitch;
    }

    /// pos(3) vel(3) yaw pitch state_bits frame
    pub fn state(&self) -> Vec<f32> {
        vec![
            self.px,
            self.py,
            self.pz,
            self.vx,
            self.vy,
            self.vz,
            self.yaw,
            self.pitch,
            self.state_bits() as f32,
            self.frame as f32,
        ]
    }

    pub fn state_bits(&self) -> u32 {
        let mut bits = 0u32;
        if self.grounded {
            bits |= ST_GROUNDED;
        }
        if self.flying {
            bits |= ST_FLYING;
        }
        if self.sprinting {
            bits |= ST_SPRINTING;
        }
        if self.jumped {
            bits |= ST_JUMPED;
        }
        bits
    }

    pub fn reset(&mut self) {
        *self = Core::new();
    }

    /// Cheap determinism probe: a replay of N ticks must produce this value.
    pub fn checksum(&self) -> f64 {
        (self.px as f64) * 0.13
            + (self.py as f64) * 1.7
            + (self.pz as f64) * 0.31
            + (self.vx as f64) * 3.1
            + (self.vy as f64) * 0.77
            + (self.vz as f64) * 5.3
            + self.frame as f64
    }

    #[wasm_bindgen(getter)]
    pub fn version(&self) -> String {
        env!("CARGO_PKG_VERSION").to_string()
    }
}

// ---------------------------------------------------------------------------
// Terrain surface.
//
// The generator lives in `apex-terrain` as a pure library; these thin wrappers
// put it behind the same WASM module as the simulation core so the page loads
// one binary, not two.
// ---------------------------------------------------------------------------

/// World height in metres at a world position.
#[wasm_bindgen]
pub fn terrain_height(seed: u32, x: f32, z: f32) -> f32 {
    apex_terrain::height(seed, x, z)
}

/// A square patch of heights, `(res+1)^2` values, row-major in z then x.
#[wasm_bindgen]
pub fn terrain_chunk(seed: u32, x0: f32, z0: f32, size: f32, res: u32) -> Vec<f32> {
    apex_terrain::chunk(seed, x0, z0, size, res)
}

/// Biome id for a point, given its height, slope and moisture.
#[wasm_bindgen]
pub fn terrain_biome(h: f32, slope: f32, moisture: f32) -> u32 {
    apex_terrain::biome(h, slope, moisture)
}

/// Moisture field in [0,1].
#[wasm_bindgen]
pub fn terrain_moisture(seed: u32, x: f32, z: f32) -> f32 {
    apex_terrain::moisture(seed, x, z)
}

// ---------------------------------------------------------------------------
// NPC surface — the brain and the director live in `apex-ai`.
// ---------------------------------------------------------------------------

/// One NPC's decision machine.
#[wasm_bindgen]
pub struct NpcBrain {
    inner: apex_ai::Brain,
}

#[wasm_bindgen]
impl NpcBrain {
    #[wasm_bindgen(constructor)]
    pub fn new(seed: u32) -> NpcBrain {
        NpcBrain { inner: apex_ai::Brain::new(seed) }
    }

    /// Returns the intent bitmask for this tick.
    pub fn tick(&mut self, distance: f32, player_speed: f32, noise: f32, dt: f32) -> u32 {
        self.inner.tick(distance, player_speed, noise, dt)
    }

    #[wasm_bindgen(getter)]
    pub fn state(&self) -> u32 {
        self.inner.state()
    }

    #[wasm_bindgen(getter)]
    pub fn alert(&self) -> f32 {
        self.inner.alert()
    }

    #[wasm_bindgen(getter)]
    pub fn wander(&self) -> f32 {
        self.inner.wander()
    }
}

/// The world director.
#[wasm_bindgen]
pub struct WorldDirector {
    inner: apex_ai::Director,
}

#[wasm_bindgen]
impl WorldDirector {
    #[wasm_bindgen(constructor)]
    pub fn new() -> WorldDirector {
        WorldDirector { inner: apex_ai::Director::new() }
    }

    pub fn update(&mut self, speed: f32, altitude: f32, casts: f32, dt: f32) -> f32 {
        self.inner.update(speed, altitude, casts, dt)
    }

    #[wasm_bindgen(getter)]
    pub fn spawn_rate(&self) -> f32 {
        self.inner.spawn_rate()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn replay(ticks: u32) -> Core {
        let mut c = Core::new();
        for i in 0..ticks {
            // Deterministic pseudo-input so the test exercises every branch.
            let phase = i % 240;
            let input = match phase {
                0..=59 => IN_FORWARD | IN_SPRINT,
                60..=119 => IN_FORWARD | IN_JUMP,
                120..=179 => IN_RIGHT | IN_FLY,
                _ => IN_BACK,
            };
            let yaw = (i as f32) * 0.01;
            c.tick(input, yaw, 1.0 / 60.0);
            c.set_grounded(i % 7 == 0);
        }
        c
    }

    #[test]
    fn replay_is_deterministic() {
        let a = replay(600);
        let b = replay(600);
        assert_eq!(a.checksum(), b.checksum());
    }

    #[test]
    fn state_block_shape_is_stable() {
        let c = replay(1);
        assert_eq!(c.state().len(), STATE_LEN);
    }

    #[test]
    fn forward_input_moves_along_negative_z_at_zero_yaw() {
        let mut c = Core::new();
        for _ in 0..60 {
            c.tick(IN_FORWARD, 0.0, 1.0 / 60.0);
        }
        assert!(c.state()[2] < -0.5, "expected travel along -Z, got {:?}", c.state());
    }

    #[test]
    fn jump_only_fires_when_grounded() {
        let mut c = Core::new();
        c.set_grounded(false);
        c.tick(IN_JUMP, 0.0, 1.0 / 60.0);
        assert!(!c.jumped);
        c.set_grounded(true);
        c.tick(IN_JUMP, 0.0, 1.0 / 60.0);
        assert!(c.jumped);
    }
}

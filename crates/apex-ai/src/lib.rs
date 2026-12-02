//! NPC cognition and the world director.
//!
//! The decision layer is pure: it takes what an NPC can see and returns what it
//! wants to do. It holds no references, allocates nothing, and is therefore
//! testable without a renderer, a physics world or a browser — which is the only
//! reason a behaviour system this small is worth writing at all.
//!
//! `src/ai/brain.ts` mirrors this file. Change one, change the other.

use wasm_bindgen::prelude::*;

// --- states ---------------------------------------------------------------
pub const NPC_IDLE: u32 = 0;
pub const NPC_PATROL: u32 = 1;
pub const NPC_INVESTIGATE: u32 = 2;
pub const NPC_FLEE: u32 = 3;
pub const NPC_ATTACK: u32 = 4;

// --- what the brain wants ------------------------------------------------
/// Move toward the player at walking speed.
pub const INTENT_APPROACH: u32 = 1 << 0;
/// Move away from the player.
pub const INTENT_RETREAT: u32 = 1 << 1;
/// Move along the patrol heading.
pub const INTENT_WANDER: u32 = 1 << 2;
/// Attack if in range.
pub const INTENT_ATTACK: u32 = 1 << 3;
/// Sprint: the difference between a chase and a stroll.
pub const INTENT_SPRINT: u32 = 1 << 4;

const SIGHT_RANGE: f32 = 42.0;
const ATTACK_RANGE: f32 = 3.2;
const FLEE_RANGE: f32 = 7.5;

/// Minimal deterministic RNG (xorshift32) — no `rand` dependency in WASM.
pub struct Rng(u32);

impl Rng {
    pub fn new(seed: u32) -> Self {
        Rng(if seed == 0 { 0x9e37_79b9 } else { seed })
    }

    pub fn next_u32(&mut self) -> u32 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.0 = x;
        x
    }

    pub fn next_f32(&mut self) -> f32 {
        self.next_u32() as f32 / u32::MAX as f32
    }
}

/// One NPC's decision machine.
#[wasm_bindgen]
pub struct Brain {
    state: u32,
    timer: f32,
    wander: f32,
    rng: Rng,
    /// 0..1. Raised by noise and by being seen; decays when nothing happens.
    alert: f32,
}

#[wasm_bindgen]
impl Brain {
    #[wasm_bindgen(constructor)]
    pub fn new(seed: u32) -> Brain {
        Brain {
            state: NPC_PATROL,
            timer: 0.0,
            wander: 0.0,
            rng: Rng::new(seed),
            alert: 0.0,
        }
    }

    /// Advance one tick and return the intent bitmask.
    ///
    /// `distance` is metres to the player, `player_speed` is how fast they are
    /// moving, `noise` is 0..1 from anything loud nearby.
    pub fn tick(&mut self, distance: f32, player_speed: f32, noise: f32, dt: f32) -> u32 {
        self.timer -= dt;
        if self.timer <= 0.0 {
            self.timer = 0.8 + self.rng.next_f32() * 1.6;
            self.wander = (self.rng.next_f32() - 0.5) * 1.2;
        }

        // Alert rises with noise and proximity, falls when neither is present.
        let proximity = (1.0 - (distance / SIGHT_RANGE)).clamp(0.0, 1.0);
        let stimulus = noise.max(proximity);
        let target_alert = if distance < SIGHT_RANGE { stimulus } else { 0.0 };
        let rate = if target_alert > self.alert { 4.0 } else { 0.35 };
        self.alert += (target_alert - self.alert) * (rate * dt).min(1.0);

        // A fast player is frightening; a stationary one is only noticed.
        let threat = self.alert * (0.6 + player_speed / 20.0).min(1.4);

        self.state = if distance < ATTACK_RANGE {
            NPC_ATTACK
        } else if distance < FLEE_RANGE && threat > 0.75 {
            NPC_FLEE
        } else if self.alert > 0.55 {
            NPC_INVESTIGATE
        } else if self.alert > 0.15 {
            NPC_PATROL
        } else {
            NPC_IDLE
        };

        match self.state {
            NPC_ATTACK => INTENT_APPROACH | INTENT_ATTACK | INTENT_SPRINT,
            NPC_FLEE => INTENT_RETREAT | INTENT_SPRINT,
            NPC_INVESTIGATE => INTENT_APPROACH,
            NPC_PATROL => INTENT_WANDER,
            _ => 0,
        }
    }

    #[wasm_bindgen(getter)]
    pub fn state(&self) -> u32 {
        self.state
    }

    #[wasm_bindgen(getter)]
    pub fn alert(&self) -> f32 {
        self.alert
    }

    /// The heading offset a patrolling NPC should drift by, radians.
    #[wasm_bindgen(getter)]
    pub fn wander(&self) -> f32 {
        self.wander
    }
}

/// The world director: reads how the player is behaving and decides how much
/// trouble they are in.
#[wasm_bindgen]
pub struct Director {
    tension: f32,
    spawn_rate: f32,
    quiet_time: f32,
}

#[wasm_bindgen]
impl Director {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Director {
        Director {
            tension: 0.15,
            spawn_rate: 0.35,
            quiet_time: 0.0,
        }
    }

    /// `speed` in m/s, `altitude` in metres, `casts` since the last tick.
    pub fn update(&mut self, speed: f32, altitude: f32, casts: f32, dt: f32) -> f32 {
        // Activity raises tension; standing still and low lets it drain.
        let activity = (speed / 26.0).min(1.0) * 0.5
            + (altitude / 180.0).min(1.0) * 0.25
            + (casts * 0.2).min(0.5);

        if activity < 0.08 {
            self.quiet_time += dt;
        } else {
            self.quiet_time = 0.0;
        }

        let target = (activity + (self.quiet_time * 0.01).min(0.2)).clamp(0.0, 1.0);
        self.tension += (target - self.tension) * (dt * 0.5).min(1.0);
        self.spawn_rate = 0.25 + self.tension * 1.75;
        self.tension
    }

    #[wasm_bindgen(getter)]
    pub fn spawn_rate(&self) -> f32 {
        self.spawn_rate
    }
}

impl Default for Director {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rng_is_reproducible_and_bounded() {
        let mut a = Rng::new(42);
        let mut b = Rng::new(42);
        for _ in 0..100 {
            let (x, y) = (a.next_f32(), b.next_f32());
            assert_eq!(x, y);
            assert!((0.0..=1.0).contains(&x));
        }
    }

    #[test]
    fn zero_seed_is_reseeded() {
        let mut r = Rng::new(0);
        assert_ne!(r.next_u32(), 0);
    }

    #[test]
    fn a_distant_npc_does_not_attack() {
        let mut brain = Brain::new(1);
        for _ in 0..120 {
            brain.tick(30.0, 2.0, 0.0, 1.0 / 60.0);
        }
        assert_ne!(brain.state(), NPC_ATTACK);
        assert_ne!(brain.state(), NPC_FLEE);
    }

    #[test]
    fn an_adjacent_npc_attacks() {
        let mut brain = Brain::new(1);
        for _ in 0..120 {
            brain.tick(2.0, 0.0, 1.0, 1.0 / 60.0);
        }
        assert_eq!(brain.state(), NPC_ATTACK);
    }

    #[test]
    fn a_close_fast_player_is_fled_from() {
        let mut brain = Brain::new(3);
        for _ in 0..240 {
            brain.tick(6.0, 20.0, 1.0, 1.0 / 60.0);
        }
        assert_eq!(brain.state(), NPC_FLEE);
    }

    #[test]
    fn quiet_decays_alert_back_to_idle() {
        let mut brain = Brain::new(5);
        for _ in 0..240 {
            brain.tick(2.0, 0.0, 1.0, 1.0 / 60.0);
        }
        for _ in 0..1200 {
            brain.tick(200.0, 0.0, 0.0, 1.0 / 60.0);
        }
        assert_eq!(brain.state(), NPC_IDLE);
    }

    #[test]
    fn director_raises_spawn_rate_with_activity() {
        let mut d = Director::new();
        let quiet = d.spawn_rate();
        for _ in 0..600 {
            d.update(26.0, 180.0, 1.0, 1.0 / 60.0);
        }
        assert!(d.spawn_rate() > quiet);
        assert!(d.spawn_rate() <= 2.0);
    }
}

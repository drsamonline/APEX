//! Batch 7 — NPC cognition and the world director.
//!
//! Planned surface (keep in sync with `src/ai/npc.ts`):
//!   * `BehaviourTree` — sequence/selector/condition/action nodes.
//!   * `Goap` — planner over world-state predicates.
//!   * `Director` — reads player telemetry, tunes spawn rate, weather and
//!     mission availability for dramatic pacing.
//!
//! Line-of-sight and navigation queries go through Rapier on the worker side;
//! this crate holds only the decision layer, which is pure and testable.

/// A single behaviour-tree node outcome.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    Success,
    Failure,
    Running,
}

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
}

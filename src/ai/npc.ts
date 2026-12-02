/**
 * Batch 7 — NPC cognition and the world director. STUB.
 *
 * The decision layer lives in `crates/apex-ai` (pure, testable, deterministic);
 * this module is the page-side handle that feeds it perception and consumes its
 * intents. Line-of-sight and navigation queries go through the physics worker.
 */

export const PHASE = 7

export type NpcArchetype = 'civilian' | 'police' | 'gang' | 'hero' | 'creature'

export interface NpcSpawn {
  archetype: NpcArchetype
  x: number
  y: number
  z: number
  seed: number
}

export interface DirectorState {
  tension: number
  spawnRateMultiplier: number
  weatherBias: 'clear' | 'overcast' | 'storm'
  missionAvailable: boolean
}

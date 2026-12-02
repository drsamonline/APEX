//! Batch 8 — the authoritative shard.
//!
//! The same `apex-core` crate compiles natively into the server. Clients send
//! input frames; the server replays them and broadcasts snapshots. Because the
//! world is seed-deterministic, only *deltas* (destroyed geometry, opened
//! doors) travel over the wire.

/// One client input frame, as it would arrive on the wire.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct InputFrame {
    pub tick: u32,
    pub input_bits: u32,
    pub yaw_milli: i32,
}

/// Encode/decode helpers so the wire format is stable across JS and Rust.
pub fn encode(frame: &InputFrame) -> [u8; 12] {
    let mut out = [0u8; 12];
    out[0..4].copy_from_slice(&frame.tick.to_le_bytes());
    out[4..8].copy_from_slice(&frame.input_bits.to_le_bytes());
    out[8..12].copy_from_slice(&frame.yaw_milli.to_le_bytes());
    out
}

pub fn decode(bytes: &[u8]) -> Option<InputFrame> {
    if bytes.len() != 12 {
        return None;
    }
    Some(InputFrame {
        tick: u32::from_le_bytes(bytes[0..4].try_into().ok()?),
        input_bits: u32::from_le_bytes(bytes[4..8].try_into().ok()?),
        yaw_milli: i32::from_le_bytes(bytes[8..12].try_into().ok()?),
    })
}

/// One authoritative state broadcast, 32 bytes: tick, position, velocity, bits.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Snapshot {
    pub tick: u32,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub vx: f32,
    pub vy: f32,
    pub vz: f32,
    pub state_bits: u32,
}

impl Snapshot {
    pub const LEN: usize = 32;

    pub fn encode(&self) -> [u8; Self::LEN] {
        let mut out = [0u8; Self::LEN];
        out[0..4].copy_from_slice(&self.tick.to_le_bytes());
        out[4..8].copy_from_slice(&self.x.to_le_bytes());
        out[8..12].copy_from_slice(&self.y.to_le_bytes());
        out[12..16].copy_from_slice(&self.z.to_le_bytes());
        out[16..20].copy_from_slice(&self.vx.to_le_bytes());
        out[20..24].copy_from_slice(&self.vy.to_le_bytes());
        out[24..28].copy_from_slice(&self.vz.to_le_bytes());
        out[28..32].copy_from_slice(&self.state_bits.to_le_bytes());
        out
    }

    pub fn decode(bytes: &[u8]) -> Option<Snapshot> {
        if bytes.len() != Self::LEN {
            return None;
        }
        let f = |i: usize| f32::from_le_bytes([bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]]);
        let u = |i: usize| u32::from_le_bytes([bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]]);
        Some(Snapshot {
            tick: u(0),
            x: f(4),
            y: f(8),
            z: f(12),
            vx: f(16),
            vy: f(20),
            vz: f(24),
            state_bits: u(28),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wire_roundtrip() {
        let f = InputFrame { tick: 1234, input_bits: 0b1011, yaw_milli: -500 };
        assert_eq!(decode(&encode(&f)), Some(f));
    }

    #[test]
    fn wrong_length_is_rejected() {
        assert_eq!(decode(&[0u8; 5]), None);
    }

    #[test]
    fn snapshot_roundtrip() {
        let s = Snapshot { tick: 99, x: 1.5, y: -2.25, z: 3.0, vx: 0.5, vy: 0.0, vz: -0.5, state_bits: 3 };
        let bytes = s.encode();
        assert_eq!(bytes.len(), Snapshot::LEN);
        assert_eq!(Snapshot::decode(&bytes), Some(s));
    }

    #[test]
    fn snapshot_rejects_short_buffers() {
        assert_eq!(Snapshot::decode(&[0u8; 31]), None);
    }
}

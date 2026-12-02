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
}

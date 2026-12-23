//! Outbound WebSocket frames and `playerRoutes` packets. Server frames are unmasked, so one frame can be shared by
//! every recipient; shared frames are built once, lazily, on the I/O thread.

use std::io::Write;
use std::sync::{Arc, OnceLock};

use base64::Engine;
use bytes::{BufMut, Bytes, BytesMut};
use flate2::{Compression, GzBuilder};

pub const OPCODE_TEXT: u8 = 0x1;
pub const OPCODE_BINARY: u8 = 0x2;
pub const OPCODE_CLOSE: u8 = 0x8;

/// Batches whose route rows serialize to at least this many UTF-16 code units are gzipped.
const COMPRESS_ROUTES_UNITS: usize = 256;

pub fn frame(opcode: u8, payload: &[u8]) -> Bytes {
    let length = payload.len();
    let mut out = BytesMut::with_capacity(length + 10);
    out.put_u8(0x80 | opcode);
    if length < 126 {
        out.put_u8(length as u8);
    } else if length <= 0xffff {
        out.put_u8(126);
        out.put_u16(length as u16);
    } else {
        out.put_u8(127);
        out.put_u64(length as u64);
    }
    out.put_slice(payload);
    out.freeze()
}

pub fn close_frame(code: u16) -> Bytes {
    frame(OPCODE_CLOSE, &code.to_be_bytes())
}

/// A text payload sent to several sockets, framed once.
pub struct Shared {
    payload: Bytes,
    frame: OnceLock<Bytes>,
}

impl Shared {
    pub fn new(payload: Bytes) -> Arc<Self> {
        Arc::new(Shared { payload, frame: OnceLock::new() })
    }

    pub fn frame(&self) -> Bytes {
        self.frame.get_or_init(|| frame(OPCODE_TEXT, &self.payload)).clone()
    }
}

/// One `playerRoutes` packet: route rows as JSON, joined, maybe gzipped and framed the first time a socket takes it.
pub struct RoutePacket {
    rows: Vec<Bytes>,
    at: String,
    frame: OnceLock<Bytes>,
}

impl RoutePacket {
    pub fn new(rows: Vec<Bytes>, at: String) -> Arc<Self> {
        Arc::new(RoutePacket { rows, at, frame: OnceLock::new() })
    }

    pub fn frame(&self) -> Bytes {
        self.frame.get_or_init(|| frame(OPCODE_TEXT, &self.body())).clone()
    }

    fn body(&self) -> Vec<u8> {
        let mut rows = Vec::with_capacity(self.rows.iter().map(|row| row.len() + 1).sum::<usize>() + 2);
        rows.push(b'[');
        for (index, row) in self.rows.iter().enumerate() {
            if index > 0 {
                rows.push(b',');
            }
            rows.extend_from_slice(row);
        }
        rows.push(b']');
        let mut body = Vec::with_capacity(rows.len() + 64);
        body.extend_from_slice(b"{\"type\":\"playerRoutes\",\"t\":");
        body.extend_from_slice(self.at.as_bytes());
        if utf16_length(&rows) < COMPRESS_ROUTES_UNITS {
            body.extend_from_slice(b",\"routes\":");
            body.extend_from_slice(&rows);
        } else {
            body.extend_from_slice(b",\"gzip\":\"");
            body.extend_from_slice(base64::engine::general_purpose::STANDARD.encode(gzip(&rows)).as_bytes());
            body.push(b'"');
        }
        body.push(b'}');
        body
    }
}

/// Length of UTF-8 text in UTF-16 code units, as JavaScript's `String#length` counts it.
fn utf16_length(text: &[u8]) -> usize {
    text.iter().map(|&byte| usize::from(byte & 0xc0 != 0x80) + usize::from(byte >= 0xf0)).sum()
}

fn gzip(data: &[u8]) -> Vec<u8> {
    // Header as zlib writes it on Unix (no file name, mtime 0, OS 3), so only the deflate stream may differ from Node.
    let mut encoder = GzBuilder::new().operating_system(3).write(Vec::with_capacity(data.len() / 3 + 32), Compression::new(5));
    // Writing into a Vec cannot fail.
    let _ = encoder.write_all(data);
    encoder.finish().unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_utf16_units() {
        assert_eq!(utf16_length("a甲😀".as_bytes()), 4);
    }

    #[test]
    fn frames_lengths() {
        assert_eq!(&frame(OPCODE_TEXT, b"hi")[..], &[0x81, 2, b'h', b'i']);
        assert_eq!(frame(OPCODE_TEXT, &[0; 200])[1], 126);
        assert_eq!(frame(OPCODE_TEXT, &[0; 70_000])[1], 127);
    }
}

//! The I/O thread. It owns every upgraded connection: reads, frame decoding, unmasking, UTF-8 checks, the message
//! size limit, ping/pong, the close handshake, framing and writes. All outbound work arrives through one ordered
//! command queue, so everything sent to a socket keeps the order in which JavaScript issued it.

use std::cell::RefCell;
use std::collections::{HashMap, VecDeque};
use std::io::{self, IoSlice, Read, Write};
use std::os::fd::{AsRawFd, OwnedFd};
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use tokio::net::TcpStream;
use tokio::sync::mpsc::UnboundedReceiver;
use tokio::sync::Notify;
use tokio::time::Instant;
use tungstenite::error::{CapacityError, ProtocolError};
use tungstenite::protocol::frame::coding::CloseCode;
use tungstenite::protocol::frame::{CloseFrame, Utf8Bytes};
use tungstenite::protocol::{Role, WebSocketConfig, WebSocketContext};
use tungstenite::{Error as WsError, Message};

use crate::packet::{self, RoutePacket, Shared};

/// Time to wait for the peer to finish the close handshake, as `ws` does.
const CLOSE_TIMEOUT: Duration = Duration::from_secs(30);
/// Messages handled per wake-up of one connection before other connections get a turn.
const MESSAGES_PER_TURN: usize = 64;
/// Undelivered messages of one connection at which reading its socket stops, and at which it starts again. While
/// JavaScript is busy the peer is then held back by TCP, as it is when Node reads the socket, instead of filling memory.
const PAUSE_AT: usize = 32;
const RESUME_AT: usize = 8;
const NO_STATUS: u16 = 1005;
const ABNORMAL: u16 = 1006;

/// Messages of one connection on their way to JavaScript, shared by the I/O thread and the JavaScript thread.
#[derive(Default)]
pub struct Flow {
    pending: AtomicUsize,
    paused: AtomicBool,
}

impl Flow {
    /// I/O thread: one message was handed over. Checks `pending` again after pausing, so a concurrent
    /// `delivered` cannot leave the connection paused with nothing left to resume it.
    fn sent(&self) {
        if self.pending.fetch_add(1, Ordering::SeqCst) + 1 >= PAUSE_AT {
            self.paused.store(true, Ordering::SeqCst);
            if self.pending.load(Ordering::SeqCst) <= RESUME_AT {
                self.paused.store(false, Ordering::SeqCst);
            }
        }
    }

    fn paused(&self) -> bool {
        self.paused.load(Ordering::SeqCst)
    }

    /// JavaScript thread: one message reached its listener. True when the I/O thread must be told to read again.
    pub fn delivered(&self) -> bool {
        self.pending.fetch_sub(1, Ordering::SeqCst) - 1 <= RESUME_AT && self.paused.swap(false, Ordering::SeqCst)
    }
}

pub enum Out {
    Text(Bytes),
    Binary(Bytes),
    Shared(Arc<Shared>),
}

pub enum Cmd {
    Adopt { id: u32, fd: OwnedFd, head: Vec<u8>, response: Bytes, high_water_mark: usize, max_payload: usize, flow: Arc<Flow> },
    Resume { id: u32 },
    Send { id: u32, out: Out },
    Close { id: u32, code: Option<u16>, reason: String },
    Terminate { id: u32 },
    ClearMissed { id: u32 },
    /// One route batch to the sockets of one sector, deciding the missed-batch marker per socket.
    RouteBatch { batch: u32, packet: Arc<RoutePacket>, conns: Vec<u32> },
    /// Clears the missed-batch marker and sends fresh rows, unless the socket is backed up again.
    Recover { id: u32, since: u32, packet: Option<Arc<RoutePacket>> },
    Many(Vec<Cmd>),
}

pub enum Event {
    Message { id: u32, data: Vec<u8>, binary: bool },
    Drain { id: u32, missed: Option<u32> },
    Close { id: u32, code: u16, reason: Vec<u8> },
}

pub type Emit = Box<dyn Fn(Event)>;

struct Conn {
    ws: WebSocketContext,
    head: Vec<u8>,
    head_read: usize,
    flow: Arc<Flow>,
    /// Reading stopped before the socket ran dry, so decoded input may wait that the socket will not signal.
    unread: bool,
    out: VecDeque<Bytes>,
    /// Bytes of the front chunk already written.
    out_written: usize,
    queued: usize,
    high_water_mark: usize,
    need_drain: bool,
    missed: Option<u32>,
    /// Data may still be sent: no close frame was sent or received.
    open: bool,
    close_sent: bool,
    /// Incoming bytes still go through the WebSocket decoder; otherwise they are read and dropped.
    decode: bool,
    /// Shut down the write side once everything queued is written.
    ending: bool,
    shut: bool,
    eof: bool,
    deadline: Option<Instant>,
    peer_close: Option<(u16, Vec<u8>)>,
    done: bool,
}

struct ConnCell {
    stream: TcpStream,
    state: RefCell<Conn>,
    wake: Notify,
}

/// Read side: first the bytes Node had already read past the HTTP request, then the socket. Write side: tungstenite's
/// control frames (pong, close) join the ordered outbound queue at a frame boundary.
struct Adaptor<'a> {
    stream: &'a TcpStream,
    head: &'a [u8],
    head_read: &'a mut usize,
    out: &'a mut VecDeque<Bytes>,
    queued: &'a mut usize,
}

impl Read for Adaptor<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if *self.head_read < self.head.len() {
            let count = buf.len().min(self.head.len() - *self.head_read);
            buf[..count].copy_from_slice(&self.head[*self.head_read..*self.head_read + count]);
            *self.head_read += count;
            return Ok(count);
        }
        self.stream.try_read(buf)
    }
}

impl Write for Adaptor<'_> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.out.push_back(Bytes::copy_from_slice(buf));
        *self.queued += buf.len();
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

struct Io {
    conns: RefCell<HashMap<u32, Rc<ConnCell>>>,
    dirty: RefCell<Vec<u32>>,
    emit: Emit,
}

pub fn run(mut commands: UnboundedReceiver<Cmd>, emit: Emit) {
    let runtime = match tokio::runtime::Builder::new_current_thread().enable_io().enable_time().build() {
        Ok(runtime) => runtime,
        Err(error) => {
            eprintln!("wego-engine: the native I/O thread could not start: {error}");
            return;
        }
    };
    let local = tokio::task::LocalSet::new();
    let io = Rc::new(Io { conns: RefCell::new(HashMap::new()), dirty: RefCell::new(Vec::new()), emit });
    local.block_on(&runtime, async move {
        while let Some(command) = commands.recv().await {
            io.apply(command);
            while let Ok(command) = commands.try_recv() {
                io.apply(command);
            }
            io.flush_dirty();
        }
    });
}

impl Io {
    fn conn(&self, id: u32) -> Option<Rc<ConnCell>> {
        self.conns.borrow().get(&id).cloned()
    }

    fn apply(self: &Rc<Self>, command: Cmd) {
        match command {
            Cmd::Adopt { id, fd, head, response, high_water_mark, max_payload, flow } => {
                self.adopt(id, fd, head, response, high_water_mark, max_payload, flow)
            }
            Cmd::Resume { id } => {
                if let Some(cell) = self.conn(id) {
                    cell.wake.notify_one();
                }
            }
            Cmd::Send { id, out } => {
                if let Some(cell) = self.conn(id) {
                    let mut conn = cell.state.borrow_mut();
                    if conn.open {
                        let frame = match out {
                            Out::Text(payload) => packet::frame(packet::OPCODE_TEXT, &payload),
                            Out::Binary(payload) => packet::frame(packet::OPCODE_BINARY, &payload),
                            Out::Shared(shared) => shared.frame(),
                        };
                        self.enqueue(id, &cell, &mut conn, frame);
                    }
                }
            }
            Cmd::Close { id, code, reason } => {
                if let Some(cell) = self.conn(id) {
                    let mut conn = cell.state.borrow_mut();
                    if conn.open && !conn.close_sent {
                        let frame = code.map(|code| CloseFrame { code: CloseCode::from(code), reason: Utf8Bytes::from(reason) });
                        conn.open = false;
                        conn.close_sent = true;
                        conn.deadline.get_or_insert_with(|| Instant::now() + CLOSE_TIMEOUT);
                        let closed = {
                            let Conn { ws, head, head_read, out, queued, .. } = &mut *conn;
                            ws.close(&mut Adaptor { stream: &cell.stream, head, head_read, out, queued }, frame)
                        };
                        if closed.is_err() {
                            conn.done = true;
                        }
                        self.mark_dirty(id);
                        cell.wake.notify_one();
                    }
                }
            }
            Cmd::Terminate { id } => {
                if let Some(cell) = self.conn(id) {
                    cell.state.borrow_mut().done = true;
                    cell.wake.notify_one();
                }
            }
            Cmd::ClearMissed { id } => {
                if let Some(cell) = self.conn(id) {
                    cell.state.borrow_mut().missed = None;
                }
            }
            Cmd::RouteBatch { batch, packet, conns } => {
                for id in conns {
                    let Some(cell) = self.conn(id) else { continue };
                    let mut conn = cell.state.borrow_mut();
                    if !conn.open {
                        continue;
                    }
                    if conn.need_drain && conn.missed.is_none() {
                        conn.missed = Some(batch);
                    }
                    if conn.missed.is_some() {
                        continue;
                    }
                    self.enqueue(id, &cell, &mut conn, packet.frame());
                }
            }
            Cmd::Recover { id, since, packet } => {
                if let Some(cell) = self.conn(id) {
                    let mut conn = cell.state.borrow_mut();
                    if conn.open && conn.missed == Some(since) && !conn.need_drain {
                        conn.missed = None;
                        if let Some(packet) = packet {
                            self.enqueue(id, &cell, &mut conn, packet.frame());
                        }
                    }
                }
            }
            Cmd::Many(commands) => {
                for command in commands {
                    self.apply(command);
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn adopt(
        self: &Rc<Self>, id: u32, fd: OwnedFd, head: Vec<u8>, response: Bytes, high_water_mark: usize, max_payload: usize,
        flow: Arc<Flow>,
    ) {
        let std_stream = std::net::TcpStream::from(fd);
        let stream = match std_stream.set_nonblocking(true).and_then(|_| TcpStream::from_std(std_stream)) {
            Ok(stream) => stream,
            Err(_) => {
                (self.emit)(Event::Close { id, code: ABNORMAL, reason: Vec::new() });
                return;
            }
        };
        let _ = stream.set_nodelay(true);
        let config = WebSocketConfig::default()
            .max_message_size(Some(max_payload))
            .max_frame_size(Some(max_payload))
            .accept_unmasked_frames(false);
        let cell = Rc::new(ConnCell {
            stream,
            state: RefCell::new(Conn {
                ws: WebSocketContext::new(Role::Server, Some(config)),
                unread: !head.is_empty(),
                head,
                head_read: 0,
                flow,
                out: VecDeque::new(),
                out_written: 0,
                queued: 0,
                high_water_mark,
                need_drain: false,
                missed: None,
                open: true,
                close_sent: false,
                decode: true,
                ending: false,
                shut: false,
                eof: false,
                deadline: None,
                peer_close: None,
                done: false,
            }),
            wake: Notify::new(),
        });
        self.conns.borrow_mut().insert(id, cell.clone());
        {
            let mut conn = cell.state.borrow_mut();
            self.enqueue(id, &cell, &mut conn, response);
        }
        let io = self.clone();
        tokio::task::spawn_local(async move { io.drive(id, cell).await });
    }

    fn mark_dirty(&self, id: u32) {
        self.dirty.borrow_mut().push(id);
    }

    /// Queues one frame. Backpressure follows Node's `writableNeedDrain`: set once the bytes not yet taken by the
    /// kernel reach the socket's high-water mark, cleared with a drain notification when they are all written.
    fn enqueue(&self, id: u32, cell: &ConnCell, conn: &mut Conn, frame: Bytes) {
        if conn.queued > 0 && conn.queued + frame.len() >= conn.high_water_mark {
            write_out(cell, conn);
        }
        conn.queued += frame.len();
        conn.out.push_back(frame);
        if conn.queued >= conn.high_water_mark {
            conn.need_drain = true;
            write_out(cell, conn);
        }
        self.mark_dirty(id);
    }

    fn flush_dirty(&self) {
        let dirty = std::mem::take(&mut *self.dirty.borrow_mut());
        for id in dirty {
            if let Some(cell) = self.conn(id) {
                let mut conn = cell.state.borrow_mut();
                if conn.out.is_empty() && !conn.need_drain && !conn.ending && !conn.done {
                    continue;
                }
                write_out(&cell, &mut conn);
                self.after_write(id, &cell, &mut conn);
            }
        }
    }

    fn after_write(&self, id: u32, cell: &ConnCell, conn: &mut Conn) {
        if !conn.out.is_empty() {
            // The kernel buffer is full: the connection task waits until the socket is writable.
            cell.wake.notify_one();
            return;
        }
        if conn.need_drain {
            conn.need_drain = false;
            (self.emit)(Event::Drain { id, missed: conn.missed });
        }
        if conn.ending && !conn.shut {
            conn.shut = true;
            // SAFETY: shutdown on a socket descriptor this connection owns; it only half-closes the stream.
            unsafe { libc::shutdown(cell.stream.as_raw_fd(), libc::SHUT_WR) };
        }
        if conn.ending && conn.eof {
            conn.done = true;
        }
        if conn.done {
            cell.wake.notify_one();
        }
    }

    async fn drive(self: Rc<Self>, id: u32, cell: Rc<ConnCell>) {
        loop {
            let (want_read, unread, want_write, deadline) = {
                let conn = cell.state.borrow();
                if conn.done {
                    break;
                }
                let want_read = !conn.eof && !conn.flow.paused();
                (want_read, want_read && conn.unread, !conn.out.is_empty(), conn.deadline)
            };
            // Bytes already read, including those Node read past the HTTP request, are not signalled by the socket.
            let readable = async {
                if unread {
                    Ok(())
                } else {
                    cell.stream.readable().await
                }
            };
            tokio::select! {
                ready = readable, if want_read => {
                    if ready.is_err() {
                        cell.state.borrow_mut().done = true;
                    } else {
                        self.on_readable(id, &cell);
                        tokio::task::yield_now().await;
                    }
                }
                ready = cell.stream.writable(), if want_write => {
                    let mut conn = cell.state.borrow_mut();
                    if ready.is_err() {
                        conn.done = true;
                    } else {
                        write_out(&cell, &mut conn);
                        self.after_write(id, &cell, &mut conn);
                    }
                }
                _ = cell.wake.notified() => {}
                _ = tokio::time::sleep_until(deadline.unwrap_or_else(Instant::now)), if deadline.is_some() => {
                    cell.state.borrow_mut().done = true;
                }
            }
        }
        self.conns.borrow_mut().remove(&id);
        let (code, reason) = cell.state.borrow_mut().peer_close.take().unwrap_or((ABNORMAL, Vec::new()));
        // Dropping the last reference closes the descriptor before JavaScript hears about it.
        drop(cell);
        (self.emit)(Event::Close { id, code, reason });
    }

    fn on_readable(&self, id: u32, cell: &ConnCell) {
        let mut conn = cell.state.borrow_mut();
        conn.unread = true;
        for _ in 0..MESSAGES_PER_TURN {
            if conn.done || conn.eof || conn.flow.paused() {
                break;
            }
            if !conn.decode {
                let mut sink = [0u8; 8192];
                match cell.stream.try_read(&mut sink) {
                    Ok(0) => conn.eof = true,
                    Ok(_) => continue,
                    Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                        conn.unread = false;
                        break;
                    }
                    Err(_) => conn.done = true,
                }
                continue;
            }
            let result = {
                let Conn { ws, head, head_read, out, queued, .. } = &mut *conn;
                ws.read(&mut Adaptor { stream: &cell.stream, head, head_read, out, queued })
            };
            match result {
                Ok(Message::Text(text)) => {
                    conn.flow.sent();
                    (self.emit)(Event::Message { id, data: text.as_bytes().to_vec(), binary: false });
                }
                Ok(Message::Binary(data)) => {
                    conn.flow.sent();
                    (self.emit)(Event::Message { id, data: data.to_vec(), binary: true });
                }
                Ok(Message::Close(frame)) => {
                    conn.peer_close = Some(match frame {
                        Some(frame) => (u16::from(frame.code), frame.reason.as_bytes().to_vec()),
                        None => (NO_STATUS, Vec::new()),
                    });
                    conn.open = false;
                    conn.close_sent = true;
                    conn.deadline.get_or_insert_with(|| Instant::now() + CLOSE_TIMEOUT);
                }
                Ok(_) => {}
                Err(WsError::Io(error)) if error.kind() == io::ErrorKind::WouldBlock => {
                    conn.unread = false;
                    break;
                }
                Err(WsError::ConnectionClosed | WsError::AlreadyClosed) => {
                    conn.decode = false;
                    conn.ending = true;
                }
                Err(WsError::Protocol(ProtocolError::ResetWithoutClosingHandshake)) => {
                    // The peer ended the stream without a close frame: end ours too, then close with 1006.
                    conn.open = false;
                    conn.decode = false;
                    conn.ending = true;
                    conn.eof = true;
                }
                Err(WsError::Io(_)) => conn.done = true,
                Err(error) => {
                    let code = match error {
                        WsError::Capacity(CapacityError::MessageTooLong { .. }) => 1009,
                        WsError::Capacity(_) => 1009,
                        WsError::Utf8(_) => 1007,
                        _ => 1002,
                    };
                    self.fail(id, cell, &mut conn, code);
                }
            }
        }
        drop(conn);
        self.mark_dirty(id);
        let mut conn = cell.state.borrow_mut();
        write_out(cell, &mut conn);
        self.after_write(id, cell, &mut conn);
    }

    /// The peer broke the protocol: send a close frame with `code`, end the stream and drop further input, like `ws`.
    fn fail(&self, id: u32, cell: &ConnCell, conn: &mut Conn, code: u16) {
        conn.open = false;
        conn.decode = false;
        conn.ending = true;
        conn.deadline.get_or_insert_with(|| Instant::now() + CLOSE_TIMEOUT);
        if !conn.close_sent {
            conn.close_sent = true;
            self.enqueue(id, cell, conn, packet::close_frame(code));
        }
    }
}

/// Writes as much of the queue as the kernel takes. A write error ends the connection.
fn write_out(cell: &ConnCell, conn: &mut Conn) {
    while !conn.out.is_empty() {
        let mut slices = [IoSlice::new(&[]); 64];
        let mut count = 0;
        for (index, chunk) in conn.out.iter().take(slices.len()).enumerate() {
            slices[index] = IoSlice::new(if index == 0 { &chunk[conn.out_written..] } else { chunk });
            count += 1;
        }
        match cell.stream.try_write_vectored(&slices[..count]) {
            Ok(mut written) => {
                conn.queued -= written;
                while written > 0 {
                    let front = conn.out.front().map_or(0, |chunk| chunk.len() - conn.out_written);
                    if written >= front {
                        written -= front;
                        conn.out.pop_front();
                        conn.out_written = 0;
                    } else {
                        conn.out_written += written;
                        written = 0;
                    }
                }
            }
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => return,
            Err(_) => {
                conn.done = true;
                conn.out.clear();
                conn.out_written = 0;
                conn.queued = 0;
                return;
            }
        }
    }
}

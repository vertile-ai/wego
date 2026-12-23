//! Node-API layer of the WEGO engine's native modules. The logic lives in the other modules; this file only converts
//! values and holds the JavaScript-thread side of the transport.

mod grid;
mod hub;
mod io;
mod packet;

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::os::fd::BorrowedFd;
use std::sync::Arc;

use bytes::Bytes;
use napi::bindgen_prelude::*;
use napi::threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode};
use napi_derive::napi;
use tokio::sync::mpsc::{unbounded_channel, UnboundedSender};

use crate::io::{Cmd, Event, Flow, Out};

// ---------------------------------------------------------------------------------------------------------------
// Transport

const EVENT_MESSAGE: u32 = 0;
const EVENT_DRAIN: u32 = 1;
const EVENT_CLOSE: u32 = 2;

type EventArgs = FnArgs<(u32, u32, f64, Option<Buffer>)>;
type EventFunction = ThreadsafeFunction<Event, Unknown<'static>, EventArgs, Status, false, true>;

/// The JavaScript-thread side of the transport: the command queue, open connections, and the event function.
struct Transport {
    commands: UnboundedSender<Cmd>,
    events: Arc<EventFunction>,
    open: HashSet<u32>,
    /// Every connection whose close event is still to come.
    flows: HashMap<u32, Arc<Flow>>,
    next_id: u32,
}

thread_local! {
    static TRANSPORT: RefCell<Option<Transport>> = const { RefCell::new(None) };
}

fn with_transport<T>(work: impl FnOnce(&mut Transport) -> Result<T>) -> Result<T> {
    TRANSPORT.with(|cell| match cell.borrow_mut().as_mut() {
        Some(transport) => work(transport),
        None => Err(Error::from_reason("The native transport was not started.")),
    })
}

fn submit(commands: Vec<Cmd>) {
    if commands.is_empty() {
        return;
    }
    TRANSPORT.with(|cell| {
        if let Some(transport) = cell.borrow().as_ref() {
            let command = if commands.len() == 1 { commands.into_iter().next() } else { Some(Cmd::Many(commands)) };
            if let Some(command) = command {
                let _ = transport.commands.send(command);
            }
        }
    });
}

fn is_open(conn: u32) -> bool {
    TRANSPORT.with(|cell| cell.borrow().as_ref().is_some_and(|transport| transport.open.contains(&conn)))
}

/// Starts the I/O thread. `callback(kind, id, value, data)` receives connection events in order.
#[napi]
pub fn transport_start(callback: Function<EventArgs, Unknown<'static>>) -> Result<()> {
    if TRANSPORT.with(|cell| cell.borrow().is_some()) {
        return Ok(());
    }
    let events: EventFunction = callback
        .build_threadsafe_function::<Event>()
        .callee_handled::<false>()
        .weak::<true>()
        .build_callback(|context| {
            let args = match context.value {
                Event::Message { id, data, binary } => (EVENT_MESSAGE, id, f64::from(u8::from(binary)), Some(Buffer::from(data))),
                Event::Drain { id, missed } => (EVENT_DRAIN, id, missed.map_or(-1.0, f64::from), None),
                Event::Close { id, code, reason } => {
                    TRANSPORT.with(|cell| {
                        if let Some(transport) = cell.borrow_mut().as_mut() {
                            transport.open.remove(&id);
                            transport.flows.remove(&id);
                        }
                    });
                    (EVENT_CLOSE, id, f64::from(code), Some(Buffer::from(reason)))
                }
            };
            Ok(args.into())
        })?;
    let (commands, receiver) = unbounded_channel();
    let events = Arc::new(events);
    let thread_events = events.clone();
    std::thread::Builder::new()
        .name("wego-engine-io".into())
        .spawn(move || {
            io::run(receiver, Box::new(move |event| {
                // After the environment shut down the call is refused; there is nobody left to tell.
                thread_events.call(event, ThreadsafeFunctionCallMode::NonBlocking);
            }))
        })
        .map_err(|error| Error::from_reason(format!("The native I/O thread could not start: {error}")))?;
    TRANSPORT.with(|cell| *cell.borrow_mut() = Some(Transport { commands, events, open: HashSet::new(), flows: HashMap::new(), next_id: 1 }));
    Ok(())
}

/// Takes over an upgraded TCP connection: duplicates `fd` (the caller destroys its own socket right after), queues the
/// handshake response, and hands everything to the I/O thread. Returns the connection id.
#[napi]
pub fn transport_adopt(fd: i32, head: Buffer, response: String, high_water_mark: u32, max_payload: u32) -> Result<u32> {
    if fd < 0 {
        return Err(Error::from_reason("The socket has no file descriptor."));
    }
    // SAFETY: the descriptor belongs to a live Node socket for the duration of this call; it is only duplicated here.
    let owned = unsafe { BorrowedFd::borrow_raw(fd) }
        .try_clone_to_owned()
        .map_err(|error| Error::from_reason(format!("Duplicating the socket failed: {error}")))?;
    with_transport(|transport| {
        let id = transport.next_id;
        transport.next_id += 1;
        transport.open.insert(id);
        let flow = Arc::new(Flow::default());
        transport.flows.insert(id, flow.clone());
        let _ = transport.commands.send(Cmd::Adopt {
            id,
            fd: owned,
            head: head.to_vec(),
            response: Bytes::from(response),
            high_water_mark: high_water_mark as usize,
            max_payload: max_payload as usize,
            flow,
        });
        Ok(id)
    })
}

/// A message reached its listener: lets the I/O thread read more from a connection it had paused.
#[napi]
pub fn transport_delivered(id: u32) {
    let _ = with_transport(|transport| {
        if transport.flows.get(&id).is_some_and(|flow| flow.delivered()) {
            let _ = transport.commands.send(Cmd::Resume { id });
        }
        Ok(())
    });
}

#[napi]
pub fn transport_send(id: u32, data: Either<String, Buffer>, binary: bool) {
    let out = match data {
        Either::A(text) if !binary => Out::Text(Bytes::from(text)),
        Either::A(text) => Out::Binary(Bytes::from(text)),
        Either::B(buffer) if binary => Out::Binary(Bytes::copy_from_slice(&buffer)),
        Either::B(buffer) => Out::Text(Bytes::copy_from_slice(&buffer)),
    };
    submit(vec![Cmd::Send { id, out }]);
}

/// Starts the close handshake; the connection stops counting as open at once.
#[napi]
pub fn transport_close(id: u32, code: Option<u32>, reason: String) {
    let _ = with_transport(|transport| {
        transport.open.remove(&id);
        Ok(())
    });
    submit(vec![Cmd::Close { id, code: code.map(|code| code as u16), reason }]);
}

#[napi]
pub fn transport_terminate(id: u32) {
    let _ = with_transport(|transport| {
        transport.open.remove(&id);
        Ok(())
    });
    submit(vec![Cmd::Terminate { id }]);
}

/// Keeps the process alive while connections are open.
#[napi]
pub fn transport_ref(env: Env, keep_alive: bool) -> Result<()> {
    with_transport(|transport| {
        let raw = transport.events.raw();
        // SAFETY: called on the JavaScript thread that owns the threadsafe function, which lives as long as `transport`.
        let status = unsafe {
            if keep_alive {
                napi::sys::napi_ref_threadsafe_function(env.raw(), raw)
            } else {
                napi::sys::napi_unref_threadsafe_function(env.raw(), raw)
            }
        };
        if status == napi::sys::Status::napi_ok {
            Ok(())
        } else {
            Err(Error::from_reason("Changing the native transport's hold on the event loop failed."))
        }
    })
}

// ---------------------------------------------------------------------------------------------------------------
// Presence hub

struct JsHost<'a> {
    env: &'a Env,
    moved: &'a FunctionRef<u32, String>,
    row: &'a FunctionRef<FnArgs<(u32, f64, u32)>, String>,
    error: Option<Error>,
}

impl hub::Host for JsHost<'_> {
    fn moved(&mut self, id: u32) -> Bytes {
        match self.moved.borrow_back(self.env).and_then(|function| function.call(id)) {
            Ok(json) => Bytes::from(json),
            Err(error) => {
                self.error.get_or_insert(error);
                Bytes::from_static(b"null")
            }
        }
    }

    fn row(&mut self, id: u32, at: f64, batch: u32) -> Bytes {
        match self.row.borrow_back(self.env).and_then(|function| function.call((id, at, batch).into())) {
            Ok(json) => Bytes::from(json),
            Err(error) => {
                self.error.get_or_insert(error);
                Bytes::from_static(b"null")
            }
        }
    }

    fn is_open(&self, conn: u32) -> bool {
        is_open(conn)
    }
}

#[napi]
pub struct PresenceHub {
    hub: RefCell<hub::Hub>,
    moved: FunctionRef<u32, String>,
    row: FunctionRef<FnArgs<(u32, f64, u32)>, String>,
}

fn mode_of(mode: u32) -> hub::Mode {
    match mode {
        1 => hub::Mode::Crossing,
        2 => hub::Mode::Snapshot,
        3 => hub::Mode::Move,
        _ => hub::Mode::Change,
    }
}

fn conn_of(conn: i32) -> Option<u32> {
    u32::try_from(conn).ok()
}

#[napi]
impl PresenceHub {
    #[napi(constructor)]
    pub fn new(moved: Function<u32, String>, row: Function<FnArgs<(u32, f64, u32)>, String>) -> Result<Self> {
        Ok(PresenceHub { hub: RefCell::new(hub::Hub::default()), moved: moved.create_ref()?, row: row.create_ref()? })
    }

    fn run(&self, env: &Env, work: impl FnOnce(&mut hub::Hub, &mut JsHost) -> hub::Outcome) -> Result<(bool, Vec<u32>)> {
        let mut hub = self.hub.try_borrow_mut().map_err(|_| Error::from_reason("Presence hooks must not call the presence hub."))?;
        let mut host = JsHost { env, moved: &self.moved, row: &self.row, error: None };
        let outcome = work(&mut hub, &mut host);
        // A hook threw: send nothing from this call rather than placeholders, keep every entry known, and rethrow.
        if let Some(error) = host.error {
            return Err(error);
        }
        let released = hub.release_idle(outcome.touched);
        drop(hub);
        submit(outcome.commands);
        Ok((outcome.schedule, released))
    }

    #[napi]
    pub fn register(&self, id: u32, left: String, last_route_batch: u32) -> Result<()> {
        let mut hub = self.hub.try_borrow_mut().map_err(|_| Error::from_reason("Presence hooks must not call the presence hub."))?;
        hub.register(id, Bytes::from(left), last_route_batch);
        Ok(())
    }

    /// The entry's next area: none without `key`, the current one with `key` alone, a new one with `key` and `keys`.
    /// Returns the ids released, with -1 first when the flush timer must be scheduled.
    #[napi]
    pub fn update(&self, env: Env, id: u32, conn: i32, mode: u32, key: Option<String>, keys: Option<Vec<String>>) -> Result<Vec<i64>> {
        let next = match (key, keys) {
            (Some(key), Some(keys)) => hub::NextArea::New { key, keys },
            (Some(_), None) => hub::NextArea::Same,
            _ => hub::NextArea::None,
        };
        let (schedule, released) = self.run(&env, |hub, host| hub.update(host, id, conn_of(conn), next, mode_of(mode)))?;
        Ok(flags(schedule, released))
    }

    #[napi]
    pub fn flush(&self, env: Env, at: f64, at_text: String) -> Result<Vec<i64>> {
        let (schedule, released) = self.run(&env, |hub, host| hub.flush(host, at, &at_text))?;
        Ok(flags(schedule, released))
    }

    #[napi]
    pub fn drained(&self, id: u32, conn: i32, since: u32) -> Result<bool> {
        let mut hub = self.hub.try_borrow_mut().map_err(|_| Error::from_reason("Presence hooks must not call the presence hub."))?;
        Ok(hub.drained(id, conn_of(conn), since))
    }

    #[napi]
    pub fn forget_missed(&self, env: Env, id: u32, conn: i32) -> Result<Vec<i64>> {
        let (schedule, released) = self.run(&env, |hub, _| hub.forget_missed(id, conn_of(conn)))?;
        Ok(flags(schedule, released))
    }

    #[napi]
    pub fn nearby(&self, keys: Vec<String>) -> Result<Vec<u32>> {
        let hub = self.hub.try_borrow().map_err(|_| Error::from_reason("Presence hooks must not call the presence hub."))?;
        Ok(hub.nearby(&keys))
    }
}

fn flags(schedule: bool, released: Vec<u32>) -> Vec<i64> {
    let mut out = Vec::with_capacity(released.len() + 1);
    if schedule {
        out.push(-1);
    }
    out.extend(released.into_iter().map(i64::from));
    out
}

// ---------------------------------------------------------------------------------------------------------------
// Grid

#[napi]
pub struct MapHandle {
    grid: grid::Grid,
}

#[napi]
impl MapHandle {
    #[napi(constructor)]
    pub fn new(columns: i64, rows: i64, walkable: Utf16String) -> Self {
        MapHandle { grid: grid::Grid::new(columns, rows, &walkable) }
    }

    /// The map's current portals as `x, y, radiusX, radiusY` quadruples.
    #[napi]
    pub fn set_portals(&mut self, flat: Float64Array) {
        self.grid.portals = flat
            .chunks_exact(4)
            .map(|chunk| grid::Portal { x: chunk[0], y: chunk[1], radius_x: chunk[2], radius_y: chunk[3] })
            .collect();
    }

    #[napi]
    pub fn is_reachable(&mut self, from_x: i64, from_y: i64, to_x: i64, to_y: i64) -> bool {
        self.grid.is_reachable((from_x, from_y), (to_x, to_y))
    }

    #[napi]
    pub fn is_standable(&mut self, x: i64, y: i64, cell_size: f64) -> bool {
        self.grid.is_standable((x, y), cell_size)
    }

    #[napi]
    pub fn nearest_standable(&mut self, x: i64, y: i64, cell_size: f64) -> Option<Vec<i64>> {
        self.grid.nearest_standable((x, y), cell_size).map(|(x, y)| vec![x, y])
    }

    #[napi]
    pub fn has_line_of_sight(&self, from_x: i64, from_y: i64, to_x: i64, to_y: i64, goal_x: i64, goal_y: i64) -> bool {
        self.grid.has_line_of_sight((from_x, from_y), (to_x, to_y), (goal_x, goal_y))
    }

    /// Cells of the breadth-first route as `x, y` pairs, start and goal included; null when unreachable.
    #[napi]
    pub fn route_cells(&self, start_x: i64, start_y: i64, goal_x: i64, goal_y: i64) -> Option<Int32Array> {
        self.grid.route_cells((start_x, start_y), (goal_x, goal_y)).map(|cells| {
            Int32Array::new(cells.into_iter().flat_map(|(x, y)| [x as i32, y as i32]).collect())
        })
    }
}

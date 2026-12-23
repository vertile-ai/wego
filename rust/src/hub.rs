//! The presence hub's sector table and route batching, mirroring `server/area-of-interest.ts`. JavaScript supplies
//! only hook results (presence and route rows as JSON); every send becomes a command for the I/O thread, in the
//! order the TypeScript hub would send it.

use std::collections::HashMap;
use std::sync::Arc;

use bytes::Bytes;

use crate::io::{Cmd, Out};
use crate::packet::{RoutePacket, Shared};

/// Players in view from which moves are batched.
const CROWD_SIZE: usize = 64;

#[derive(Clone, Copy, PartialEq)]
pub enum Mode {
    Change,
    Crossing,
    Snapshot,
    Move,
}

#[derive(Clone)]
pub struct Area {
    key: u32,
    keys: Vec<u32>,
}

pub enum NextArea {
    None,
    /// Same key as the entry's current area.
    Same,
    New { key: String, keys: Vec<String> },
}

/// What the hub needs from JavaScript while it runs.
pub trait Host {
    /// `JSON.stringify({ type: "playerMoved", ...presence(entry) })`.
    fn moved(&mut self, id: u32) -> Bytes;
    /// One route row as JSON; `batch` is 0 for recovery rows, otherwise the batch that takes this entry's move.
    fn row(&mut self, id: u32, at: f64, batch: u32) -> Bytes;
    fn is_open(&self, conn: u32) -> bool;
}

struct Entry {
    area: Option<Area>,
    conn: Option<u32>,
    last_route_batch: u32,
    left: Arc<Shared>,
    /// Position in `pending` (0 when not pending); a stale list slot has another sequence number.
    pending: u64,
    drained: u64,
    drained_since: u32,
}

#[derive(Default)]
pub struct Hub {
    key_ids: HashMap<String, u32>,
    sectors: HashMap<u32, Vec<u32>>,
    entries: HashMap<u32, Entry>,
    pending: Vec<(u32, u64)>,
    drained: Vec<(u32, u64)>,
    sequence: u64,
    route_batch: u32,
}

pub struct Outcome {
    pub commands: Vec<Cmd>,
    /// The flush timer must be scheduled.
    pub schedule: bool,
    /// Entries to release if they turn out idle; see `release_idle`.
    pub touched: Vec<u32>,
}

impl Hub {
    pub fn register(&mut self, id: u32, left: Bytes, last_route_batch: u32) {
        self.entries.insert(id, Entry {
            area: None,
            conn: None,
            last_route_batch,
            left: Shared::new(left),
            pending: 0,
            drained: 0,
            drained_since: 0,
        });
    }

    fn intern(&mut self, key: String) -> u32 {
        let next = self.key_ids.len() as u32;
        *self.key_ids.entry(key).or_insert(next)
    }

    fn sector_size(&self, key: u32) -> usize {
        self.sectors.get(&key).map_or(0, Vec::len)
    }

    fn members(&self, key: u32) -> Vec<u32> {
        self.sectors.get(&key).cloned().unwrap_or_default()
    }

    fn open_conn(&self, host: &dyn Host, id: u32) -> Option<u32> {
        self.entries.get(&id).and_then(|entry| entry.conn).filter(|&conn| host.is_open(conn))
    }

    fn set_conn(&mut self, id: u32, conn: Option<u32>) {
        if let Some(entry) = self.entries.get_mut(&id) {
            entry.conn = conn;
        }
    }

    pub fn nearby(&self, keys: &[String]) -> Vec<u32> {
        keys.iter()
            .filter_map(|key| self.key_ids.get(key))
            .flat_map(|key| self.sectors.get(key).into_iter().flatten().copied())
            .collect()
    }

    fn add_pending(&mut self, id: u32) {
        self.sequence += 1;
        let sequence = self.sequence;
        if let Some(entry) = self.entries.get_mut(&id) {
            if entry.pending == 0 {
                entry.pending = sequence;
                self.pending.push((id, sequence));
            }
        }
    }

    fn delete_pending(&mut self, id: u32) {
        if let Some(entry) = self.entries.get_mut(&id) {
            entry.pending = 0;
        }
    }

    fn delete_drained(&mut self, id: u32) {
        if let Some(entry) = self.entries.get_mut(&id) {
            entry.drained = 0;
        }
    }

    /// Drops the entries among `ids` that have no area and are queued nowhere; JavaScript then forgets their ids.
    pub fn release_idle(&mut self, ids: Vec<u32>) -> Vec<u32> {
        let mut released = Vec::new();
        for id in ids {
            let idle = self.entries.get(&id).is_some_and(|entry| entry.area.is_none() && entry.pending == 0 && entry.drained == 0);
            if idle {
                self.entries.remove(&id);
                released.push(id);
            }
        }
        released
    }

    pub fn update(&mut self, host: &mut dyn Host, id: u32, conn: Option<u32>, next: NextArea, mode: Mode) -> Outcome {
        self.set_conn(id, conn);
        let mut outcome = Outcome { commands: Vec::new(), schedule: false, touched: vec![id] };
        self.update_area(host, id, next, mode, &mut outcome);
        outcome
    }

    // A crossing changes both players' views. The overlap already has the route.
    // Login and portal replies include a snapshot, so only notify the other side.
    fn update_area(&mut self, host: &mut dyn Host, id: u32, next: NextArea, mut mode: Mode, outcome: &mut Outcome) {
        let Some(entry) = self.entries.get(&id) else { return };
        let previous = entry.area.clone();
        let changed = !matches!(next, NextArea::Same);
        let next = match next {
            NextArea::None => None,
            NextArea::Same => previous.clone(),
            NextArea::New { key, keys } => Some(Area {
                key: self.intern(key),
                keys: keys.into_iter().map(|key| self.intern(key)).collect(),
            }),
        };
        let crowded = |hub: &Hub, area: &Area| area.keys.iter().map(|&key| hub.sector_size(key)).sum::<usize>() >= CROWD_SIZE;
        if mode == Mode::Move && next.as_ref().is_some_and(|area| crowded(self, area)) {
            self.add_pending(id);
            outcome.schedule = true;
            // Deliver new appearances and departures immediately, even during a batch.
            mode = Mode::Crossing;
        } else if mode != Mode::Crossing {
            // A full update, teleport or disconnect supersedes the queued move.
            self.delete_pending(id);
        }
        let own_conn = self.open_conn(host, id);
        if changed {
            if let Some(previous) = &previous {
                if let Some(bucket) = self.sectors.get_mut(&previous.key) {
                    if let Some(position) = bucket.iter().position(|&member| member == id) {
                        bucket.remove(position);
                    }
                    if bucket.is_empty() {
                        self.sectors.remove(&previous.key);
                    }
                }
                let Some(left) = self.entries.get(&id).map(|entry| entry.left.clone()) else { return };
                for &key in &previous.keys {
                    if next.as_ref().is_some_and(|area| area.keys.contains(&key)) {
                        continue;
                    }
                    for other in self.members(key) {
                        if let Some(conn) = self.open_conn(host, other) {
                            outcome.commands.push(Cmd::Send { id: conn, out: Out::Shared(left.clone()) });
                        }
                        if mode != Mode::Snapshot {
                            if let (Some(conn), Some(other)) = (own_conn, self.entries.get(&other)) {
                                outcome.commands.push(Cmd::Send { id: conn, out: Out::Shared(other.left.clone()) });
                            }
                        }
                    }
                }
            }
            if let Some(next) = &next {
                self.sectors.entry(next.key).or_default().push(id);
            }
            if let Some(entry) = self.entries.get_mut(&id) {
                entry.area = next.clone();
            }
        }
        let Some(next) = next else { return };
        let mut moved: Option<Arc<Shared>> = None;
        for &key in &next.keys {
            let entered = !previous.as_ref().is_some_and(|area| area.keys.contains(&key));
            if !entered && mode == Mode::Crossing {
                continue;
            }
            for other in self.members(key) {
                if other == id {
                    continue;
                }
                if let Some(conn) = self.open_conn(host, other) {
                    let shared = moved.get_or_insert_with(|| Shared::new(host.moved(id))).clone();
                    outcome.commands.push(Cmd::Send { id: conn, out: Out::Shared(shared) });
                }
                if entered && mode != Mode::Snapshot {
                    if let Some(conn) = own_conn {
                        outcome.commands.push(Cmd::Send { id: conn, out: Out::Text(host.moved(other)) });
                    }
                }
            }
        }
    }

    pub fn flush(&mut self, host: &mut dyn Host, at: f64, at_text: &str) -> Outcome {
        let mut outcome = Outcome { commands: Vec::new(), schedule: false, touched: Vec::new() };
        self.route_batch += 1;
        let batch = self.route_batch;
        let mut batches: Vec<(u32, Vec<Bytes>)> = Vec::new();
        let mut batch_index: HashMap<u32, usize> = HashMap::new();
        let pending = std::mem::take(&mut self.pending);
        for (id, sequence) in pending {
            let Some(entry) = self.entries.get_mut(&id) else { continue };
            if entry.pending != sequence {
                continue;
            }
            entry.pending = 0;
            outcome.touched.push(id);
            let Some(area) = entry.area.clone() else { continue };
            entry.last_route_batch = batch;
            let row = host.row(id, at, batch);
            for key in area.keys {
                if !self.sectors.contains_key(&key) {
                    continue;
                }
                match batch_index.get(&key) {
                    Some(&index) => batches[index].1.push(row.clone()),
                    None => {
                        batch_index.insert(key, batches.len());
                        batches.push((key, vec![row.clone()]));
                    }
                }
            }
        }
        // Everyone in a sector has the same view. Receivers ignore their own row.
        for (key, rows) in batches {
            let conns: Vec<u32> = self.members(key).into_iter().filter_map(|other| self.open_conn(host, other)).collect();
            if conns.is_empty() {
                continue;
            }
            outcome.commands.push(Cmd::RouteBatch { batch, packet: RoutePacket::new(rows, at_text.to_owned()), conns });
        }
        // Drain can follow the last move. Send one fresh row per changed actor
        // still in view, including actors that have reached their destination.
        let drained = std::mem::take(&mut self.drained);
        let mut recoveries: HashMap<(u32, u32), Option<Arc<RoutePacket>>> = HashMap::new();
        for (id, sequence) in drained {
            let Some(entry) = self.entries.get_mut(&id) else { continue };
            if entry.drained != sequence {
                continue;
            }
            entry.drained = 0;
            outcome.touched.push(id);
            let since = entry.drained_since;
            let Some(area) = entry.area.clone() else { continue };
            let Some(conn) = self.open_conn(host, id) else { continue };
            let packet = match recoveries.get(&(area.key, since)) {
                Some(packet) => packet.clone(),
                None => {
                    let mut rows = Vec::new();
                    for &sector in &area.keys {
                        for actor in self.members(sector) {
                            if self.entries.get(&actor).is_some_and(|actor| actor.last_route_batch >= since) {
                                rows.push(host.row(actor, at, 0));
                            }
                        }
                    }
                    let packet = (!rows.is_empty()).then(|| RoutePacket::new(rows, at_text.to_owned()));
                    recoveries.insert((area.key, since), packet.clone());
                    packet
                }
            };
            outcome.commands.push(Cmd::Recover { id: conn, since, packet });
        }
        outcome
    }

    /// The entry's socket drained while it had missed batches since `since`: recover it at the next flush.
    pub fn drained(&mut self, id: u32, conn: Option<u32>, since: u32) -> bool {
        self.set_conn(id, conn);
        self.sequence += 1;
        let sequence = self.sequence;
        let Some(entry) = self.entries.get_mut(&id) else { return false };
        if entry.drained == 0 {
            entry.drained = sequence;
            self.drained.push((id, sequence));
        }
        entry.drained_since = since;
        true
    }

    /// Forgets missed batches of an entry whose connection was replaced or closed.
    pub fn forget_missed(&mut self, id: u32, conn: Option<u32>) -> Outcome {
        self.set_conn(id, conn);
        self.delete_drained(id);
        let mut outcome = Outcome { commands: Vec::new(), schedule: false, touched: vec![id] };
        if let Some(conn) = conn {
            outcome.commands.push(Cmd::ClearMissed { id: conn });
        }
        outcome
    }
}

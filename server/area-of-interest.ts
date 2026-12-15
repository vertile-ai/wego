import type { Socket } from "node:net";
import { gzipSync } from "node:zlib";
import { WebSocket } from "ws";
import { serverNow, serverSchedule } from "../runtime";
import type { Cell } from "../world/grid";

/**
 * Area of interest: each map is cut into sectors about one client view wide, and a player sees the 3 x 3 sectors
 * around its own. The hub keeps the sector table, pushes appearances, departures and moves, batches moves in crowded
 * areas, and recovers sockets that missed batches while their send buffer was full.
 */

/** The map size and half of the client view, in cells. */
export interface SectorGrid {
  columns: number;
  rows: number;
  halfView: readonly [number, number];
}

export interface Area {
  key: string;
  keys: string[];
}

/** Extra cells added to the half view so a smoothed camera and moves between messages stay covered. */
export const CAMERA_MARGIN = 6;

function sectorAxis(tile: number, span: number, halfView: number): number {
  // The client camera stops following the player at the map edges. Clamp both players
  // the same way so visibility stays symmetric even in a short final sector.
  const center = Math.max(halfView - 0.5, Math.min(tile, span - 0.5 - halfView));
  return Math.floor(center / (Math.ceil(halfView) + CAMERA_MARGIN));
}

export function sectorOf(grid: SectorGrid, [x, y]: Cell): Cell {
  return [sectorAxis(x, grid.columns, grid.halfView[0]), sectorAxis(y, grid.rows, grid.halfView[1])];
}

export function areaOf(mapId: string, grid: SectorGrid, cell: Cell): Area {
  const [x, y] = sectorOf(grid, cell);
  const keys: string[] = [];
  for (let row = y - 1; row <= y + 1; row++) {
    for (let col = x - 1; col <= x + 1; col++) keys.push(`${mapId}:${col}:${row}`);
  }
  return { key: `${mapId}:${x}:${y}`, keys };
}

// One click can cross several sectors without another request. Keep only the
// next boundary timer and use the same step clock as the authoritative walk.
export function watchSectorCrossings(
  grid: SectorGrid,
  from: Cell,
  steps: readonly { cell: Cell; atMs: number }[],
  startedAtMs: number,
  crossed: () => void,
): (() => void) | undefined {
  const times: number[] = [];
  let [x, y] = sectorOf(grid, from);
  const now = serverNow();
  for (const step of steps) {
    const [nextX, nextY] = sectorOf(grid, step.cell);
    if (x === nextX && y === nextY) continue;
    x = nextX;
    y = nextY;
    if (startedAtMs + step.atMs > now) times.push(startedAtMs + step.atMs);
  }
  if (!times.length) return;
  let index = 0;
  let cancel = serverSchedule(tick, times[0] - serverNow());
  function tick() {
    const at = serverNow();
    // If the event loop was busy, reconcile directly at the current position.
    while (index < times.length && times[index] <= at) index++;
    if (index < times.length) cancel = serverSchedule(tick, times[index] - at);
    crossed();
  }
  return () => cancel();
}

/** Fields the hub keeps on each loaded account entry. */
export interface PresenceEntry {
  /** The live connection; undefined while offline. */
  connection?: WebSocket;
  transport?: Socket;
  lastRouteBatch?: number;
  missedRouteBatch?: number;
  area?: Area;
  cancelCrossing?: () => void;
}

export interface PresenceHooks<Entry extends PresenceEntry> {
  lookup(accountId: string): Entry | undefined;
  accountId(entry: Entry): string;
  /** The entry's current area. */
  area(entry: Entry): Area;
  /** What other players see of this entry; sent as the body of "playerMoved". */
  presence(entry: Entry): object;
  /** One row of a "playerRoutes" batch. */
  routeRow(entry: Entry, atMs: number): unknown;
  /** Calls `crossed` whenever the entry's current walk enters another sector; returns a cancel function. */
  watchCrossings(entry: Entry, crossed: () => void): (() => void) | undefined;
  /** Keeps an entry visible while it has no open connection. */
  keepOffline(entry: Entry): boolean;
}

/** Players in view from which moves are batched. */
const CROWD_SIZE = 64;
/** Batch interval in milliseconds. */
const CROWD_ROUTE_MS = 83;
/** Batches whose route rows serialize to at least this many characters are gzipped. */
const COMPRESS_ROUTES_BYTES = 256;

export type PresenceMode = "change" | "crossing" | "snapshot" | "move";

export function send(connection: WebSocket | undefined, message: object): void {
  if (connection?.readyState === WebSocket.OPEN) connection.send(JSON.stringify(message));
}

export function createPresenceHub<Entry extends PresenceEntry>(hooks: PresenceHooks<Entry>) {
  const sectors = new Map<string, Set<Entry>>();
  const pendingRoutes = new Set<Entry>();
  const drainedPlayers = new Set<Entry>();
  let routeBatch = 0;
  let routeTimer: (() => void) | undefined;

  /** Presence of every entry in `area` that is not excluded. */
  function nearby(area: Area, exclude: (entry: Entry) => boolean): object[] {
    const players = [];
    for (const key of area.keys) {
      for (const other of sectors.get(key) ?? []) {
        if (!exclude(other)) players.push(hooks.presence(other));
      }
    }
    return players;
  }

  function removePresence(entry: Entry): void {
    drainedPlayers.delete(entry);
    delete entry.missedRouteBatch;
    entry.cancelCrossing?.();
    entry.cancelCrossing = undefined;
    updateArea(entry, undefined, "snapshot");
  }

  function reconcilePresence(accountId: string, mode: "change" | "snapshot" | "move" = "change"): void {
    const entry = hooks.lookup(accountId);
    if (!entry) return;
    if (entry.connection?.readyState !== WebSocket.OPEN && !hooks.keepOffline(entry)) {
      return removePresence(entry);
    }
    entry.cancelCrossing?.();
    entry.cancelCrossing = hooks.watchCrossings(entry, () => {
      updateArea(entry, hooks.area(entry), "crossing");
    });
    updateArea(entry, hooks.area(entry), mode);
  }

  function routePacket(routes: unknown[], at: number): Buffer {
    const rows = JSON.stringify(routes);
    return Buffer.from(rows.length < COMPRESS_ROUTES_BYTES
      ? `{"type":"playerRoutes","t":${at},"routes":${rows}}`
      : JSON.stringify({ type: "playerRoutes", t: at, gzip: gzipSync(rows, { level: 5 }).toString("base64") }));
  }

  function flushRoutes(): void {
    routeTimer = undefined;
    routeBatch++;
    const at = serverNow();
    const batches = new Map<string, unknown[]>();
    for (const entry of pendingRoutes) {
      const { area } = entry;
      if (!area) continue;
      entry.lastRouteBatch = routeBatch;
      const row = hooks.routeRow(entry, at);
      for (const key of area.keys) {
        if (!sectors.has(key)) continue;
        const batch = batches.get(key);
        if (batch) batch.push(row);
        else batches.set(key, [row]);
      }
    }
    pendingRoutes.clear();
    // Everyone in a sector has the same view. Receivers ignore their own row.
    for (const [key, routes] of batches) {
      let packet: Buffer | undefined;
      for (const other of sectors.get(key)!) {
        if (other.connection?.readyState !== WebSocket.OPEN) continue;
        if (other.transport?.writableNeedDrain) other.missedRouteBatch ??= routeBatch;
        if (other.missedRouteBatch !== undefined) continue;
        other.connection.send(packet ??= routePacket(routes, at), { binary: false });
      }
    }
    // Drain can follow the last move. Send one fresh row per changed actor
    // still in view, including actors that have reached their destination.
    if (!drainedPlayers.size) return;
    const recoveries = new Map<string, Buffer | null>();
    for (const entry of drainedPlayers) {
      const { area, connection, missedRouteBatch: since } = entry;
      if (since === undefined || !area || connection?.readyState !== WebSocket.OPEN || entry.transport?.writableNeedDrain) continue;
      delete entry.missedRouteBatch;
      const key = `${area.key}:${since}`;
      let packet = recoveries.get(key);
      if (packet === undefined) {
        const rows: unknown[] = [];
        for (const sector of area.keys) {
          for (const actor of sectors.get(sector) ?? []) {
            if ((actor.lastRouteBatch ?? 0) >= since) rows.push(hooks.routeRow(actor, at));
          }
        }
        packet = rows.length ? routePacket(rows, at) : null;
        recoveries.set(key, packet);
      }
      if (packet) connection.send(packet, { binary: false });
    }
    drainedPlayers.clear();
  }

  // A crossing changes both players' views. The overlap already has the route.
  // Login and portal replies include a snapshot, so only notify the other side.
  function updateArea(entry: Entry, next: Area | undefined, mode: PresenceMode): void {
    const previous = entry.area;
    const accountId = hooks.accountId(entry);
    if (mode === "move" && next && next.keys.reduce((n, key) => n + (sectors.get(key)?.size ?? 0), 0) >= CROWD_SIZE) {
      pendingRoutes.add(entry);
      routeTimer ??= serverSchedule(flushRoutes, CROWD_ROUTE_MS);
      // Deliver new appearances and departures immediately, even during a batch.
      mode = "crossing";
    } else if (mode !== "crossing") {
      // A full update, teleport or disconnect supersedes the queued move.
      pendingRoutes.delete(entry);
    }
    if (previous?.key !== next?.key) {
      if (previous) {
        const bucket = sectors.get(previous.key)!;
        bucket.delete(entry);
        if (!bucket.size) sectors.delete(previous.key);
        for (const key of previous.keys) {
          if (next?.keys.includes(key)) continue;
          for (const other of sectors.get(key) ?? []) {
            send(other.connection, { type: "playerLeft", accountId });
            if (mode !== "snapshot") send(entry.connection, { type: "playerLeft", accountId: hooks.accountId(other) });
          }
        }
      }
      if (next) {
        let bucket = sectors.get(next.key);
        if (!bucket) sectors.set(next.key, bucket = new Set());
        bucket.add(entry);
      }
      entry.area = next;
    }
    if (!next) return;
    let moved: string | undefined;
    for (const key of next.keys) {
      const entered = !previous?.keys.includes(key);
      if (!entered && mode === "crossing") continue;
      for (const other of sectors.get(key) ?? []) {
        if (other === entry) continue;
        if (other.connection?.readyState === WebSocket.OPEN) {
          moved ??= JSON.stringify({ type: "playerMoved", ...hooks.presence(entry) });
          other.connection.send(moved);
        }
        if (entered && mode !== "snapshot" && entry.connection?.readyState === WebSocket.OPEN) {
          send(entry.connection, { type: "playerMoved", ...hooks.presence(other) });
        }
      }
    }
  }

  /** The entry's socket drained: schedule recovery of the batches it missed. */
  function drained(entry: Entry): void {
    if (entry.missedRouteBatch === undefined) return;
    drainedPlayers.add(entry);
    routeTimer ??= serverSchedule(flushRoutes, CROWD_ROUTE_MS);
  }

  /** Forgets missed batches of an entry whose connection was replaced or closed. */
  function forgetMissed(entry: Entry): void {
    delete entry.missedRouteBatch;
    drainedPlayers.delete(entry);
  }

  return {
    nearby, removePresence, reconcilePresence, drained, forgetMissed,
    close: () => routeTimer?.(),
  };
}

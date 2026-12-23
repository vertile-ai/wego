import { serverNow, serverSchedule } from "../../runtime";
import type { Area, PresenceEntry, PresenceHooks, PresenceMode } from "../../server/area-of-interest";
import { binding } from "../binding";
import { connectionId, missedRouteBatch } from "./connection";

export {
  areaOf, CAMERA_MARGIN, sectorOf, send, watchSectorCrossings,
  type Area, type PresenceEntry, type PresenceHooks, type PresenceMode, type SectorGrid,
} from "../../server/area-of-interest";

/**
 * Native presence hub: the same interface and messages as `server/area-of-interest.ts`. The sector table and route
 * batching live in Rust; every message goes through the I/O thread's ordered queue, which also decides the
 * missed-batch marker from the socket's real backpressure.
 *
 * The hub reads `entry.connection` whenever an entry is passed to it (reconcilePresence, removePresence, drained,
 * forgetMissed) and caches each entry's `playerLeft` message, so an entry's account id must not change.
 */

/** Batch interval in milliseconds. */
const CROWD_ROUTE_MS = 83;
const OPEN = 1;
const MODES: Record<PresenceMode, number> = { change: 0, crossing: 1, snapshot: 2, move: 3 };

export function createPresenceHub<Entry extends PresenceEntry>(hooks: PresenceHooks<Entry>) {
  const ids = new Map<Entry, number>();
  const entries = new Map<number, Entry>();
  let nextId = 1;
  let routeTimer: (() => void) | undefined;
  const native = new binding.PresenceHub(
    (id) => JSON.stringify({ type: "playerMoved", ...hooks.presence(entries.get(id)!) }),
    (id, at, batch) => {
      const entry = entries.get(id)!;
      if (batch) entry.lastRouteBatch = batch;
      return JSON.stringify(hooks.routeRow(entry, at)) ?? "null";
    },
  );

  function idOf(entry: Entry): number {
    let id = ids.get(entry);
    if (id === undefined) {
      id = nextId++;
      ids.set(entry, id);
      entries.set(id, entry);
      native.register(id, JSON.stringify({ type: "playerLeft", accountId: hooks.accountId(entry) }), entry.lastRouteBatch ?? 0);
    }
    return id;
  }

  const connOf = (entry: Entry) => (entry.connection ? connectionId(entry.connection) : -1);

  /** Handles the result of a native call: -1 schedules the flush, other values are released entry ids. */
  function settle(result: number[]): void {
    for (const value of result) {
      if (value < 0) {
        routeTimer ??= serverSchedule(flushRoutes, CROWD_ROUTE_MS);
        continue;
      }
      const entry = entries.get(value);
      entries.delete(value);
      if (entry !== undefined) ids.delete(entry);
    }
  }

  /** Presence of every entry in `area` that is not excluded. */
  function nearby(area: Area, exclude: (entry: Entry) => boolean): object[] {
    const players = [];
    for (const id of native.nearby(area.keys)) {
      const other = entries.get(id)!;
      if (!exclude(other)) players.push(hooks.presence(other));
    }
    return players;
  }

  function updateArea(entry: Entry, next: Area | undefined, mode: PresenceMode): void {
    const id = idOf(entry);
    const changed = entry.area?.key !== next?.key;
    if (changed) entry.area = next;
    settle(native.update(id, connOf(entry), MODES[mode], next?.key, changed ? next?.keys : undefined));
  }

  function removePresence(entry: Entry): void {
    settle(native.forgetMissed(idOf(entry), connOf(entry)));
    entry.cancelCrossing?.();
    entry.cancelCrossing = undefined;
    updateArea(entry, undefined, "snapshot");
  }

  function reconcilePresence(accountId: string, mode: "change" | "snapshot" | "move" = "change"): void {
    const entry = hooks.lookup(accountId);
    if (!entry) return;
    if (entry.connection?.readyState !== OPEN && !hooks.keepOffline(entry)) {
      return removePresence(entry);
    }
    entry.cancelCrossing?.();
    entry.cancelCrossing = hooks.watchCrossings(entry, () => {
      updateArea(entry, hooks.area(entry), "crossing");
    });
    updateArea(entry, hooks.area(entry), mode);
  }

  function flushRoutes(): void {
    routeTimer = undefined;
    const at = serverNow();
    settle(native.flush(at, String(at)));
  }

  /** The entry's socket drained: schedule recovery of the batches it missed. */
  function drained(entry: Entry): void {
    const since = entry.connection ? missedRouteBatch(entry.connection) : undefined;
    if (since === undefined) return;
    if (native.drained(idOf(entry), connOf(entry), since)) routeTimer ??= serverSchedule(flushRoutes, CROWD_ROUTE_MS);
  }

  /** Forgets missed batches of an entry whose connection was replaced or closed. */
  function forgetMissed(entry: Entry): void {
    settle(native.forgetMissed(idOf(entry), connOf(entry)));
  }

  return {
    nearby, removePresence, reconcilePresence, drained, forgetMissed,
    close: () => routeTimer?.(),
  };
}

import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/**
 * Typed loader of the Rust addon behind the `wego-rust` export condition. The condition never falls back to the
 * TypeScript engine: without a built addon, importing any native module fails here.
 */

export interface PresenceHubHandle {
  register(id: number, left: string, lastRouteBatch: number): void;
  /**
   * Next area: none without `key`, the current one with `key` alone, a new one with `key` and `keys`.
   * Returns released ids, led by -1 when the flush timer is due.
   */
  update(id: number, conn: number, mode: number, key: string | undefined, keys: string[] | undefined): number[];
  flush(at: number, atText: string): number[];
  drained(id: number, conn: number, since: number): boolean;
  forgetMissed(id: number, conn: number): number[];
  nearby(keys: string[]): number[];
}

export interface MapHandle {
  setPortals(flat: Float64Array): void;
  isReachable(fromX: number, fromY: number, toX: number, toY: number): boolean;
  isStandable(x: number, y: number, cellSize: number): boolean;
  nearestStandable(x: number, y: number, cellSize: number): [number, number] | null;
  hasLineOfSight(fromX: number, fromY: number, toX: number, toY: number, goalX: number, goalY: number): boolean;
  routeCells(startX: number, startY: number, goalX: number, goalY: number): Int32Array | null;
}

export interface Binding {
  transportStart(callback: (kind: number, id: number, value: number, data: Buffer | null) => void): void;
  transportAdopt(fd: number, head: Buffer, response: string, highWaterMark: number, maxPayload: number): number;
  transportDelivered(id: number): void;
  transportSend(id: number, data: string | Buffer, binary: boolean): void;
  transportClose(id: number, code: number | undefined, reason: string): void;
  transportTerminate(id: number): void;
  transportRef(keepAlive: boolean): void;
  PresenceHub: new (moved: (id: number) => string, row: (id: number, at: number, batch: number) => string) => PresenceHubHandle;
  MapHandle: new (columns: number, rows: number, walkable: string) => MapHandle;
}

const path = fileURLToPath(new URL("./wego_engine.node", import.meta.url));
if (!existsSync(path)) {
  throw new Error(
    "wego-engine: the Rust engine was selected with the `wego-rust` condition, but native/wego_engine.node is missing. "
    + "Run `npm run build:rust` in the wego-engine package, or start Node without --conditions=wego-rust.",
  );
}

export const binding = createRequire(import.meta.url)(path) as Binding;

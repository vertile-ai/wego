import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as tsGrid from "../world/grid";
import type { Cell, MapGrid, MapPortal } from "../world/grid";
import * as tsRoute from "../world/plan-route";

/** Runs the TypeScript modules and their native counterparts side by side over seeded random inputs. */

const built = existsSync(new URL("../native/wego_engine.node", import.meta.url));
const native = built
  ? {
    grid: await import("../native/world/grid"),
    route: await import("../native/world/plan-route"),
  }
  : undefined;

/** mulberry32: a small seeded generator so every run checks the same inputs. */
function generator(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (low: number, high: number) => low + Math.floor(next() * (high - low));
  const pick = <T>(values: readonly T[]) => values[int(0, values.length)];
  return { next, int, pick };
}

describe.skipIf(!built)("native modules match the TypeScript engine (requires npm run build:rust)", () => {
  it("agrees on regions, standable cells, line of sight and planned routes on random maps with portals", () => {
    const random = generator(2);
    let checked = 0;
    for (let index = 0; index < 60; index++) {
      const columns = random.int(4, 36);
      const rows = random.int(4, 28);
      const density = 0.55 + random.next() * 0.4;
      let walkable = "";
      for (let cell = 0; cell < columns * rows; cell++) walkable += random.next() < density ? "1" : "0";
      const cellSize = random.pick([32, 48]);
      const portal = (): MapPortal => ({
        cell: [random.int(0, columns), random.int(0, rows)],
        radii: [cellSize * (0.3 + random.next() * 1.5), cellSize * (0.3 + random.next() * 1.5)],
        targetMapId: "elsewhere",
        arrival: [0, 0],
      });
      const map: MapGrid = {
        id: `map-${index}`, name: `Map ${index}`, moveSpeed: 1, columns, rows, spawn: [0, 0],
        portals: Array.from({ length: random.int(0, 4) }, portal), walkable,
      };
      // Portals may be added right after construction, before the map is first used.
      if (random.next() < 0.3) map.portals.push(portal());
      const cell = (): Cell => [random.int(-2, columns + 2), random.int(-2, rows + 2)];
      for (let probe = 0; probe < 50; probe++) {
        const from = cell();
        const to = cell();
        expect(native!.grid.isReachable(map, from, to)).toBe(tsGrid.isReachable(map, from, to));
        // An occasional other cell size rebuilds the main-area cache in both engines.
        const size = probe % 10 === 9 ? 40 : cellSize;
        expect(native!.grid.isStandable(map, from, size)).toBe(tsGrid.isStandable(map, from, size));
        expect(native!.grid.hasLineOfSight(map, from, to, to)).toBe(tsGrid.hasLineOfSight(map, from, to, to));
        const nearest = (grid: typeof tsGrid) => {
          try { return grid.nearestStandableCell(map, from, cellSize); } catch (error) { return (error as Error).message; }
        };
        expect(nearest(native!.grid as typeof tsGrid)).toEqual(nearest(tsGrid));
        expect(native!.route.planRoute(map, from, to, native!.grid.hasLineOfSight))
          .toEqual(tsRoute.planRoute(map, from, to, tsGrid.hasLineOfSight));
        checked++;
      }
      // Later portal changes reach per-call checks but not the region cache built on first use, in both engines.
      if (random.next() < 0.5) {
        map.portals.push(portal());
        for (let probe = 0; probe < 10; probe++) {
          const from = cell();
          const to = cell();
          expect(native!.grid.isReachable(map, from, to)).toBe(tsGrid.isReachable(map, from, to));
          expect(native!.route.planRoute(map, from, to, tsGrid.hasLineOfSight))
            .toEqual(tsRoute.planRoute(map, from, to, tsGrid.hasLineOfSight));
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(3_000);
  });
});

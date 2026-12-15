import type { Cell } from "./grid";

type DynamicBlock = {
  mapId: string;
  cells: Cell[];
};

export interface DynamicBlockSnapshot {
  id: string;
  cells: Cell[];
}

export interface DynamicBlockRegistry {
  /** Registers or replaces the occupied cells of one stable object. */
  set(id: string, mapId: string, cells: readonly Cell[]): void;
  /** Releases every cell an object currently occupies. */
  remove(id: string): void;
  /** Snapshot of the cells on a map occupied by at least one object. */
  blockedSnapshot(mapId: string): Cell[];
  /** Full per-object masks, so the client can rebuild overlap counts from the same data. */
  snapshot(mapId: string): DynamicBlockSnapshot[];
}

function cellKey([x, y]: Cell): string {
  return `${x},${y}`;
}

function copyCell(cell: Cell): Cell {
  return [cell[0], cell[1]];
}

/**
 * Minimal in-memory model of dynamic map objects: each object keeps its own cell mask, and each map counts
 * overlaps per cell. A cell is released only when its count reaches zero; replacing an object releases the
 * old mask before registering the new one.
 */
export function createDynamicBlockRegistry(changed?: (mapId: string) => void): DynamicBlockRegistry {
  const objects = new Map<string, DynamicBlock>();
  const countsByMap = new Map<string, Map<string, number>>();

  function remove(id: string): void {
    const previous = objects.get(id);
    if (!previous) return;
    const counts = countsByMap.get(previous.mapId);
    if (counts) {
      for (const cell of previous.cells) {
        const key = cellKey(cell);
        const count = counts.get(key);
        if (count === undefined) continue;
        if (count <= 1) counts.delete(key);
        else counts.set(key, count - 1);
      }
      if (counts.size === 0) countsByMap.delete(previous.mapId);
    }
    objects.delete(id);
  }

  function set(id: string, mapId: string, cells: readonly Cell[]): void {
    remove(id);
    const copied = cells.map(copyCell);
    objects.set(id, { mapId, cells: copied });
    if (copied.length === 0) return;
    let counts = countsByMap.get(mapId);
    if (!counts) {
      counts = new Map();
      countsByMap.set(mapId, counts);
    }
    for (const cell of copied) {
      const key = cellKey(cell);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  function blockedSnapshot(mapId: string): Cell[] {
    const counts = countsByMap.get(mapId);
    if (!counts) return [];
    return [...counts.keys()].map(value => {
      const [x, y] = value.split(",").map(Number);
      return [x, y] as Cell;
    });
  }

  function snapshot(mapId: string): DynamicBlockSnapshot[] {
    return [...objects.entries()].filter(([, object]) => object.mapId === mapId)
      .map(([id, object]) => ({ id, cells: object.cells.map(copyCell) }));
  }

  return {
    set(id, mapId, cells) {
      const oldMap = objects.get(id)?.mapId;
      set(id, mapId, cells);
      if (oldMap !== undefined && oldMap !== mapId) changed?.(oldMap);
      changed?.(mapId);
    },
    remove(id) {
      const mapId = objects.get(id)?.mapId;
      remove(id);
      if (mapId !== undefined) changed?.(mapId);
    },
    blockedSnapshot,
    snapshot,
  };
}

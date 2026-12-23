import type { MapGrid } from "../../world/grid";
import { binding, type MapHandle } from "../binding";

/**
 * One native copy per MapGrid object, dropped with the map. A map is immutable except that its `portals` array may
 * be changed right after construction, so the current portals are compared on every call and resent when they
 * differ; region and main-area caches keep the portals they were built with, as the TypeScript caches do.
 */
const handles = new WeakMap<MapGrid, { handle: MapHandle; portals: Float64Array }>();

export function mapHandle(map: MapGrid): MapHandle {
  let state = handles.get(map);
  if (!state) {
    state = { handle: new binding.MapHandle(map.columns, map.rows, map.walkable), portals: new Float64Array(0) };
    handles.set(map, state);
  }
  const { portals } = map;
  let same = state.portals.length === portals.length * 4;
  for (let index = 0; same && index < portals.length; index++) {
    const { cell, radii } = portals[index];
    const at = index * 4;
    same = cell[0] === state.portals[at] && cell[1] === state.portals[at + 1]
      && radii[0] === state.portals[at + 2] && radii[1] === state.portals[at + 3];
  }
  if (!same) {
    const flat = new Float64Array(portals.length * 4);
    portals.forEach(({ cell, radii }, index) => flat.set([cell[0], cell[1], radii[0], radii[1]], index * 4));
    state.handle.setPortals(flat);
    state.portals = flat;
  }
  return state.handle;
}

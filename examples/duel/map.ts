import type { SectorGrid } from "../../server/area-of-interest";
import type { Cell, MapGrid } from "../../world/grid";

/** The only map of the sample: a walled yard with one long wall and a block of crates. `#` is blocked, `.` is floor. */
const LAYOUT = [
  "########################################",
  "#..........#...........................#",
  "#..........#...........................#",
  "#..........#..............####.........#",
  "#..........#..............####.........#",
  "#..........#...........................#",
  "#......................................#",
  "#......................................#",
  "########################################",
];

for (const row of LAYOUT) if (row.length !== LAYOUT[0].length) throw new Error("Map rows must all have the same width.");

export const SPAWN: Cell = [3, 4];

export const YARD: MapGrid = {
  id: "yard",
  name: "Training Yard",
  moveSpeed: 1,
  columns: LAYOUT[0].length,
  rows: LAYOUT.length,
  spawn: SPAWN,
  portals: [],
  walkable: LAYOUT.join("").replaceAll("#", "0").replaceAll(".", "1"),
};

/** Players see the 3 x 3 sectors around their own; a sector is about one client view wide. */
export const YARD_SECTORS: SectorGrid = { columns: YARD.columns, rows: YARD.rows, halfView: [3, 3] };

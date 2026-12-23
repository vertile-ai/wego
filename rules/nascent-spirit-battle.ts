import type { NascentSpiritSlot, SideId, UnitId } from "./types";

/** Stable battle unit id of an account-level nascent spirit. */
export function nascentSpiritUnitId(side: SideId, slot: NascentSpiritSlot): UnitId {
  return `${side}-nascent-spirit-${slot}`;
}

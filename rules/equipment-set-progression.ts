import { PlayerError } from "../player-error";
import { setList } from "./sets";
import type { SetLoadout } from "./types";

/** Account equipment set collection: opening pieces and assigning the best tier to characters. */

export const EQUIPMENT_SET_FRAGMENTS_PER_OPENING = 2;

export interface EquipmentSetState {
  /** Pieces of each set the account has opened; a tier can be shared by several characters at once. */
  owned: Record<string, number>;
  /** Character id to the assigned set. */
  assignments: Record<string, SetLoadout>;
}

export function emptyEquipmentSetState(): EquipmentSetState {
  return { owned: {}, assignments: {} };
}

/** A character always uses the highest tier the owned pieces open, at most five; fewer than three cannot be assigned. */
export function equipmentSetPieceCount(owned: number): 3 | 4 | 5 | undefined {
  return owned >= 3 ? Math.min(owned, 5) as 3 | 4 | 5 : undefined;
}

export function normalizeEquipmentSetState(saved: EquipmentSetState | undefined): EquipmentSetState {
  const owned: Record<string, number> = {};
  for (const definition of setList) {
    const value = saved?.owned?.[definition.id];
    if (Number.isSafeInteger(value) && (value as number) > 0) owned[definition.id] = value as number;
  }

  const assignments: Record<string, SetLoadout> = {};
  for (const [characterId, loadout] of Object.entries(saved?.assignments ?? {})) {
    if (!characterId || !loadout || typeof loadout !== "object") continue;
    if (!setList.some(definition => definition.id === loadout.setId)) continue;
    const pieceCount = equipmentSetPieceCount(owned[loadout.setId] ?? 0);
    if (pieceCount === undefined) continue;
    assignments[characterId] = { setId: loadout.setId, pieceCount };
  }
  return { owned, assignments };
}

/** Open one piece of the set at `index` in setList (drawn uniformly by the caller); assigned characters move up a tier. */
export function openEquipmentSet(state: EquipmentSetState, index: number): string {
  if (!Number.isInteger(index) || index < 0 || index >= setList.length) {
    throw new Error("套装开启随机结果无效。");
  }
  const openedSetId = setList[index]!.id;
  state.owned[openedSetId] = (state.owned[openedSetId] ?? 0) + 1;
  const pieceCount = equipmentSetPieceCount(state.owned[openedSetId]);
  for (const loadout of Object.values(state.assignments)) {
    if (loadout.setId === openedSetId && pieceCount !== undefined) loadout.pieceCount = pieceCount;
  }
  return openedSetId;
}

/** Assign a set to a character the caller has checked; an empty set id clears the assignment. */
export function assignEquipmentSet(state: EquipmentSetState, characterId: string, setId: string): void {
  if (setId === "") {
    delete state.assignments[characterId];
    return;
  }
  if (!setList.some(definition => definition.id === setId)) throw new PlayerError("该套装尚未开放分配。");
  const owned = state.owned[setId] ?? 0;
  const pieceCount = equipmentSetPieceCount(owned);
  if (pieceCount === undefined) throw new PlayerError(`套装「${setId}」已开启 ${owned} 件，至少需要3件才能分配。`);
  state.assignments[characterId] = { setId, pieceCount };
}

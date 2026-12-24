import { getInventoryItem, type InventorySlot } from "./inventory";
import { resolveParticipation, type BattleParticipation } from "./participation";
import type { ScenarioHeroLoadout } from "./scenario";
import type { BattleState, SideId } from "./types";

/**
 * Settlement facts of a battle: combat items used from the bag, and which summons, nascent spirits and heroes fought. The game
 * applies them to its player accounts.
 */

export interface CombatItemConsumption {
  sourceIndex: number;
  itemId: string;
  quantity: number;
  durabilityUsed?: number;
}

/** Combat item bar of one hero at battle entry, with the bag slot behind each bar slot. */
export interface CombatItemSettlement {
  side: SideId;
  unitId: string;
  initialSlots: Array<InventorySlot | null>;
  sourceIndices: number[];
}

export function combatItemSettlementsFor(playerHeroes: ScenarioHeroLoadout[], side: SideId = "ours"): CombatItemSettlement[] {
  return playerHeroes.flatMap((loadout) => {
    const slots = loadout.combatItemSlots;
    const sourceIndices = loadout.combatItemSourceIndices;
    if (!slots || !sourceIndices) return [];
    const count = Math.min(slots.length, sourceIndices.length);
    if (count === 0) return [];
    return [{
      side,
      unitId: `${side}-${loadout.slot}`,
      initialSlots: slots.slice(0, count).map((slot) => slot ? { ...slot } : null),
      sourceIndices: sourceIndices.slice(0, count),
    }];
  });
}

/**
 * Quantities and hidden weapon durability used since battle entry, by side, against each bag slot fixed at entry. Every
 * settlement is then rebased on what remains, so a multi-stage battle that settles after each stage only counts new use.
 */
export function settleCombatItemUsage(settlements: CombatItemSettlement[], state: BattleState): Map<SideId, CombatItemConsumption[]> {
  const consumptionsBySide = new Map<SideId, CombatItemConsumption[]>();
  for (const settlement of settlements) {
    const finalSlots = state.units[settlement.unitId]?.combatItemSlots;
    for (let index = 0; index < settlement.initialSlots.length; index += 1) {
      const initial = settlement.initialSlots[index];
      if (!initial) continue;
      const final = finalSlots?.[index];
      const finalQuantity = final?.itemId === initial.itemId ? final.quantity : 0;
      const quantity = Math.max(0, initial.quantity - finalQuantity);
      const sourceIndex = settlement.sourceIndices[index];
      const durabilityUsed = getInventoryItem(initial.itemId).combatEffect?.kind === "hidden-weapon"
        ? Math.max(0, (initial.remainingUses ?? 0) - (final?.remainingUses ?? 0)) : 0;
      if ((quantity > 0 || durabilityUsed > 0) && Number.isInteger(sourceIndex) && sourceIndex >= 0) {
        const consumptions = consumptionsBySide.get(settlement.side) ?? [];
        consumptions.push({ sourceIndex, itemId: initial.itemId, quantity, ...(durabilityUsed > 0 ? { durabilityUsed } : {}) });
        consumptionsBySide.set(settlement.side, consumptions);
      }
    }
    settlement.initialSlots = settlement.initialSlots.map((initial, index) => {
      const final = finalSlots?.[index];
      return initial && final?.itemId === initial.itemId ? { ...initial, quantity: final.quantity,
        ...(final.remainingUses === undefined ? {} : { remainingUses: final.remainingUses }) } : null;
    });
  }
  return consumptionsBySide;
}

/** Save ids of the summons of `side` that fought; a nascent spirit counts by its spirit save id. */
export function foughtSummonIds(state: BattleState, side: SideId): string[] {
  return [...new Set(Object.values(state.units).flatMap(unit => (
    unit.side === side && unit.kind === "summon" && unit.collectionSummonId ? [unit.collectionSummonId]
      : unit.side === side && unit.kind === "nascent-spirit" && unit.spiritId ? [unit.spiritId] : [])))];
}

/** Slots of the player-controlled heroes of `side` that fought. */
export function foughtHeroSlots(state: BattleState, side: SideId): string[] {
  return Object.values(state.units)
    .filter(unit => unit.side === side && unit.kind === "hero" && unit.playerControlled === true)
    .map(unit => unit.id.replace(/^(?:ours|enemy)-/, ""));
}

/** Participation of our side now: summons on the field as they stand, nascent spirits by whether they entered this battle. */
export function battleParticipationOf(
  state: BattleState, nascentSpiritEntries: readonly { spiritId: string }[] | undefined,
): BattleParticipation {
  return {
    ...resolveParticipation(state),
    nascentSpiritIds: [...new Set((nascentSpiritEntries ?? []).map(entry => entry.spiritId))],
  };
}

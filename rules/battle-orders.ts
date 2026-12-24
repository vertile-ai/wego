import { isAbilityId } from "./abilities";
import { validateOrders, type OrderValidationContext } from "./order-validation";
import type { BattleState, RoundOrder, RoundOrders, SideId, UnitState } from "./types";

/**
 * Parsing of orders submitted by a player: input shape, ownership and corpse mirrors. Validation against the battle rules is
 * `validateOrders` in `order-validation`.
 */

/** A temporary corpse mirror acts on its own; players cannot order it. */
export function isCorpseMirrorUnit(unit: UnitState): boolean {
  return unit.kind === "summon" && unit.id.includes("-corpse-mirror-");
}

/** Parses submitted orders and validates them for `side`; the rules are in `validateOrders`, this only checks shape, ownership and corpse mirrors. */
export function lockOrders(
  state: BattleState, side: SideId, input: unknown, allowAutomatedMirrorOrders = false, ctx: OrderValidationContext = {},
): RoundOrders {
  return validateOrders(state, side, parseOrders(state, side, input, allowAutomatedMirrorOrders), ctx).orders;
}

/** Checks the shape and ownership of raw orders from `side`; unordered units are filled in later from automatic orders. */
export function parseOrders(state: BattleState, side: SideId, input: unknown, allowAutomatedMirrorOrders: boolean): RoundOrders {
  if (!Array.isArray(input)) {
    throw new Error("orders 必须是数组。");
  }

  const parsed: RoundOrders = [];

  for (const candidate of input) {
    if (!candidate || typeof candidate !== "object") {
      throw new Error("每条指令都必须是对象。");
    }

    const raw = candidate as {
      actorId?: unknown;
      abilityId?: unknown;
      targetIds?: unknown;
      targetAbilityId?: unknown;
      transformationCardId?: unknown;
      itemSlot?: unknown;
      planAllyId?: unknown;
      summonId?: unknown;
      spiritId?: unknown;
      starBurst?: unknown;
      formationSkill?: unknown;
      lingyueSecondOrder?: unknown;
    };
    if (typeof raw.actorId !== "string" || !isAbilityId(raw.abilityId)) {
      throw new Error("每条指令都需要有效的 actorId 和 abilityId。");
    }

    const actor = state.units[raw.actorId];
    if (!actor || actor.side !== side) {
      throw new Error(`单位 ${raw.actorId} 不归该玩家操控。`);
    }
    if (isCorpseMirrorUnit(actor) && !allowAutomatedMirrorOrders) {
      throw new Error(`单位 ${raw.actorId} 是自动行动的尸体镜像，不能接受玩家指令。`);
    }
    if (raw.targetIds !== undefined && !Array.isArray(raw.targetIds)) {
      throw new Error(`${actor.id} 的 targetIds 必须是数组。`);
    }
    if (raw.targetAbilityId !== undefined && !isAbilityId(raw.targetAbilityId)) {
      throw new Error(`${actor.id} 的 targetAbilityId 必须是有效技能。`);
    }
    if (raw.transformationCardId !== undefined && typeof raw.transformationCardId !== "string") {
      throw new Error(`${actor.id} 的 transformationCardId 必须是已有的变身卡。`);
    }
    if (raw.planAllyId !== undefined && typeof raw.planAllyId !== "string") {
      throw new Error(`${actor.id} 的 planAllyId 必须是另一名队友。`);
    }
    if (raw.itemSlot !== undefined && typeof raw.itemSlot !== "number") {
      const itemSlotCount = state.units[actor.combatItemOwnerId ?? actor.id]?.combatItemSlots?.length ?? 0;
      throw new Error(`${actor.id} 的 itemSlot 必须是它 ${itemSlotCount} 个战斗物品栏之一。`);
    }
    if (raw.starBurst !== undefined && raw.starBurst !== false && raw.starBurst !== true) {
      throw new Error(`${actor.id} 的 starBurst 必须是布尔值。`);
    }
    if (raw.formationSkill !== undefined && raw.formationSkill !== false && raw.formationSkill !== true) {
      throw new Error(`${actor.id} 的 formationSkill 必须是布尔值。`);
    }

    parsed.push({
      actorId: actor.id,
      abilityId: raw.abilityId,
      targetIds: Array.isArray(raw.targetIds)
        ? raw.targetIds.filter((targetId): targetId is string => typeof targetId === "string")
        : undefined,
      ...(raw.targetAbilityId === undefined ? {} : { targetAbilityId: raw.targetAbilityId as string }),
      ...(raw.transformationCardId === undefined ? {} : { transformationCardId: raw.transformationCardId as string }),
      ...(raw.itemSlot === undefined ? {} : { itemSlot: raw.itemSlot as number }),
      ...(raw.planAllyId === undefined ? {} : { planAllyId: raw.planAllyId as string }),
      ...(raw.summonId === undefined ? {} : { summonId: raw.summonId as string }),
      ...(raw.spiritId === undefined ? {} : { spiritId: raw.spiritId as string }),
      ...(raw.starBurst === true ? { starBurst: true as const } : {}),
      ...(raw.formationSkill === true ? { formationSkill: true as const } : {}),
      // validateLingyueSecondOrder checks and normalizes the second Lingyue order's shape together with its rules.
      ...(raw.lingyueSecondOrder === undefined ? {} : { lingyueSecondOrder: raw.lingyueSecondOrder as RoundOrder["lingyueSecondOrder"] }),
    });
  }

  return parsed;
}

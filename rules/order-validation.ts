import { isCicadaEscape } from "./mhxy-summon-skills";
import { unavailableNative } from "./native-moves";
import { getAbility, isAbilityId } from "./abilities";
import { JINXUAN_STRATEGY_ABILITY_ID } from "./character-skills";
import { canUnitFlee } from "./flee";
import { formationSkillOverview } from "./formation-skills";
import { validateLingyueSecondOrder } from "./lingyue-second-order";
import { isSectAbilityId } from "./sects";
import { buildupAttacks, isGhostSeal } from "./summon-skills";
import { matchesPlannedTarget } from "./round/targets";
import { meetsAbilitySkillLevel } from "./skill-level";
import { assertStarBurstOrder } from "./star-burst";
import type { AbilityDefinition, BattleEvent, BattleState, RoundOrder, RoundOrders, SideId, UnitId, UnitState } from "./types";
import { COMBAT_CONSUMABLE_SLOT_COUNT, combatItemSlotBlocked, getInventoryItem } from "./inventory";
import { PLAYABLE_TRANSFORMATION_CARDS } from "./transformation-cards";
import { PlayerError } from "../player-error";

/** A knocked-out character keeps orders to run after revival; ghosts and fully withdrawn summons take no normal orders. */
export function canPlanBattleAction(unit: UnitState): boolean {
  return unit.condition === "active" || unit.kind === "hero" && unit.condition === "downed";
}

/** A pending revival comes too late for start-of-round formation effects. */
export function canCarryFormationSkill(unit: UnitState): boolean {
  return unit.kind === "hero" && unit.condition === "active";
}

function validatePlannedTargets(
  state: BattleState, actor: UnitState, ability: AbilityDefinition, targetIds: readonly UnitId[] | undefined, second = false,
): void {
  const single = ability.targetKind !== undefined || isGhostSeal(ability);
  if (!single && (!second || !ability.targetSide || ability.targetSide === "none")) return;
  if (single && targetIds?.length !== 1 || targetIds?.some(id => {
    const target = state.units[id];
    return !target || !matchesPlannedTarget(state, actor, target, ability);
  })) {
    throw new PlayerError(second ? "连诀第二指令的目标类型、阵营或状态不符合该技能要求。" : "目标的类型、阵营或状态不符合该技能要求。");
  }
}

/** Maximum summons each character can field in one battle. */
export const SUMMON_LIMIT = 7;

/** Count actual deployments only. Clones, spirits and interrupted orders do not spend a summon. */
export function recordSummonUse(
  event: Extract<BattleEvent, { type: "SummonCreated" }>, called: Record<UnitId, UnitState>, uses: Record<UnitId, number>,
): boolean {
  const summon = called[event.sourceId];
  if (summon?.kind !== "summon" || summon.id !== event.targetId) return false;
  const owner = summon.summonOwnerId ?? event.sourceId;
  uses[owner] = (uses[owner] ?? 0) + 1;
  return true;
}

export interface OrderValidationContext {
  /** Summons each character has fielded this battle; when given, the seven limit is checked, callers without records skip the check. */
  summonUses?: Readonly<Record<UnitId, number>>;
  /** Exemptions per side; only the monster side in player-versus-environment battles has them, see MONSTER_EXEMPTIONS. */
  exempt?: OrderExemptions;
}

/** Order permissions monsters legitimately have and players do not; each listed by name, no master switch. */
export interface OrderExemptions {
  /** Internal skills outside the usable skill bar: exclusive skills of Zhenmo Jiuli and Tiangang star characters, and the generic physical attack for summon monsters without a skill bar. */
  abilitiesOutsideLoadout?: boolean;
  /** The monster side does not distinguish characters, summons and nascent spirits: sect skills, character divine skills and summon-only skills are not limited by unit kind. */
  abilitiesAcrossUnitKinds?: boolean;
  /** System characters call summons without a collection id; the server takes the next reserve summon directly. */
  callSummonFromReserve?: boolean;
}

/** Derived by checking the actual monster orders in end-to-end runs of Shenmo Tower, Zhenmo, hero dungeons and non-player battles; no monster order with an invalid target type, side or status was found. */
const MONSTER_EXEMPTIONS: OrderExemptions = {
  abilitiesOutsideLoadout: true,
  abilitiesAcrossUnitKinds: true,
  callSummonFromReserve: true,
};

export interface OrderValidationResult {
  orders: RoundOrders;
  /** Units whose orders were ignored because they cannot act now (withdrawn, knocked-out non-character units, and so on). */
  ignoredActorIds: UnitId[];
}

/**
 * Rule validation of one side's whole-round orders; reads no match session, only the position and this batch of orders.
 * Input orders are already well typed; raw input parsing, ownership and corpse-mirror checks happen at each entry point.
 * Units that cannot act raise no error; their orders are dropped and listed in `ignoredActorIds`.
 */
export function validateOrders(state: BattleState, side: SideId, orders: RoundOrders, ctx: OrderValidationContext = {}): OrderValidationResult {
  const seen = new Set<UnitId>();
  const locked: RoundOrders = [];
  const ignoredActorIds: UnitId[] = [];
  const exempt = ctx.exempt ?? {};

  for (const order of orders) {
    const actor = state.units[order.actorId];
    if (!actor || actor.side !== side) {
      throw new Error(`指令单位 ${order.actorId} 不在 ${side} 一方。`);
    }
    if (seen.has(actor.id)) {
      throw new Error(`${actor.id} 提交了不止一条指令。`);
    }
    if (!isAbilityId(order.abilityId)) {
      throw new PlayerError(`未知战斗指令：${order.abilityId}。`);
    }
    seen.add(actor.id);

    if (order.abilityId === "flee" && (!canPlanBattleAction(actor) || !canUnitFlee(actor))) {
      throw new Error(actor.kind === "summon" && actor.traits.includes("summon.divineBeast")
        ? "神兽永不逃跑。" : "当前单位不能逃跑。");
    }
    if (!canPlanBattleAction(actor)) {
      ignoredActorIds.push(actor.id);
      continue;
    }

    const ability = getAbility(order.abilityId);
    if (unavailableNative(actor, ability, state.round, state.time?.isNight ?? false, state.mode)) {
      throw new PlayerError(ability.label + "当前无法使用。");
    }
    if (!meetsAbilitySkillLevel(ability, actor)) {
      throw new PlayerError(`技能等级不足，需要师门技能达到${ability.minimumSkillLevel}级。`);
    }
    const copiedAbility = actor.kind === "hero" ? actor.starTalentBattle?.wumingStarShiftCopiedAbility : undefined;
    const hasCopiedAbility = copiedAbility?.abilityId === order.abilityId && copiedAbility.untilRound >= state.round;
    const hasLoadoutAbility = (actor.kind === "hero" || actor.kind === "summon" || actor.kind === "nascent-spirit")
      && (actor.abilityIds?.includes(order.abilityId) === true || hasCopiedAbility);
    if (actor.kind === "summon") {
      const isDefaultSummonAbility = order.abilityId === "basicAttack"
        || order.abilityId === "defend"
        || order.abilityId === "protect"
        || order.abilityId === "useItem"
        || order.abilityId === "flee";
      if ((isSectAbilityId(order.abilityId) && !exempt.abilitiesAcrossUnitKinds)
        || (!hasLoadoutAbility && !isDefaultSummonAbility && !exempt.abilitiesOutsideLoadout)) {
        throw new Error(`技能 ${order.abilityId} 不在 ${actor.id} 的技能栏中。`);
      }
    } else if (actor.kind === "nascent-spirit") {
      const isDefaultNascentSpiritAbility = order.abilityId === "basicAttack"
        || order.abilityId === "defend"
        || order.abilityId === "protect"
        || order.abilityId === "flee";
      if (!hasLoadoutAbility && !isDefaultNascentSpiritAbility && !exempt.abilitiesOutsideLoadout) {
        throw new Error(`技能 ${order.abilityId} 不在 ${actor.id} 的技能栏中。`);
      }
    } else if (ability.summonOnly && !hasCopiedAbility && !exempt.abilitiesAcrossUnitKinds) {
      throw new Error(`技能 ${order.abilityId} 只能由召唤兽使用。`);
    } else if (
      actor.kind === "hero"
      && actor.abilityIds
      && !hasLoadoutAbility
      && !exempt.abilitiesOutsideLoadout
      // Characters may only use skills on their skill bar and generic orders; internal generic skills (forced withdrawal, seal, area damage, and so on) are for systems and monsters only.
      && !["basicAttack", "defend", "protect", "useItem", "callSummon", "callNascentSpirit", "flee"].includes(order.abilityId)
    ) {
      throw new Error(`技能 ${order.abilityId} 不在 ${actor.id} 的技能栏中。`);
    }

    if (ability.id.endsWith("_spell_buildup") && !buildupAttacks(actor).length) {
      throw new PlayerError("蓄势待发需要至少一个主动攻击技能。");
    }
    if (isCicadaEscape(order.abilityId) && (actor.kind !== "summon" || !actor.collectionSummonId
      || actor.cloneSourceId || !actor.summonOwnerId || typeof order.summonId !== "string")) {
      throw new PlayerError("金蝉蜕壳需要指定主人本场未出战的召唤兽。");
    }
    if (order.abilityId === "callSummon" && (actor.kind !== "hero"
      || (typeof order.summonId !== "string" && !exempt.callSummonFromReserve))) {
      throw new Error("召唤需要人物和本人携带的召唤兽标识。");
    }
    if (order.abilityId === "callNascentSpirit" && (actor.kind !== "hero" || typeof order.spiritId !== "string")) {
      throw new Error("召唤元神需要人物和本号元神标识。");
    }
    if (actor.kind === "nascent-spirit" && order.abilityId === "useItem") {
      throw new PlayerError("元神不能使用人物战斗道具。");
    }
    if ((actor.kind === "summon" || actor.kind === "nascent-spirit") && order.abilityId.startsWith("rage_") && !exempt.abilitiesAcrossUnitKinds) {
      throw new PlayerError("召唤兽和元神不能使用人物神技。");
    }
    if (order.abilityId === "basicAttack" && order.targetIds) {
      for (const targetId of order.targetIds) {
        const target = state.units[targetId];
        if (target?.side === side && (target.id === actor.id || target.kind === "system" || target.condition !== "active")) {
          throw new PlayerError("攻击友方需要选择另一名存活友方单位。");
        }
      }
    }
    if (order.abilityId === "protect") {
      const target = order.targetIds?.length === 1 ? state.units[order.targetIds[0]!] : undefined;
      if (!target || target.side !== side || target.id === actor.id || target.condition !== "active") {
        throw new PlayerError("保护需要选择另一名存活友方。");
      }
    }
    validatePlannedTargets(state, actor, ability, order.targetIds);

    if (order.targetAbilityId !== undefined) {
      const targetId = order.targetIds?.[0];
      const target = targetId === undefined ? undefined : state.units[targetId];
      const standardAbility = order.targetAbilityId === "basicAttack" || order.targetAbilityId === "defend";
      const targetHasAbility = target?.kind === "hero" || target?.kind === "summon" || target?.kind === "nascent-spirit"
        ? target.abilityIds?.includes(order.targetAbilityId) ?? false
        : false;
      if (!standardAbility && !targetHasAbility) {
        throw new Error(`${actor.id} 的 targetAbilityId 不在所选目标的技能栏中。`);
      }
    }

    if (order.transformationCardId !== undefined
      && !PLAYABLE_TRANSFORMATION_CARDS.some((card) => card.itemId === order.transformationCardId)) {
      throw new Error(`${actor.id} 的 transformationCardId 必须是已有的变身卡。`);
    }

    if (ability.characterId !== undefined) {
      if (!hasCopiedAbility && (actor.kind !== "hero" || actor.characterId !== ability.characterId)) {
        throw new Error(`技能 ${order.abilityId} 属于其他角色。`);
      }
      if (ability.id === JINXUAN_STRATEGY_ABILITY_ID) {
        throw new PlayerError("运筹帷幄只能附在门派指令上，不能单独下令。");
      }
    }
    if (order.planAllyId !== undefined) {
      const ally = state.units[order.planAllyId];
      if (actor.kind !== "hero" || actor.characterId !== "xiahou-jinxuan") {
        throw new Error(`Only 夏侯瑾轩 can plan an ally action.`);
      }
      if (!ally || ally.side !== side || ally.id === actor.id) {
        throw new Error(`${actor.id} 的 planAllyId 必须是另一名队友。`);
      }
    }

    const itemOwnerId = actor.combatItemOwnerId ?? actor.id;
    const itemSlotCount = state.units[itemOwnerId]?.combatItemSlots?.length ?? 0;
    if (order.itemSlot !== undefined && (!Number.isInteger(order.itemSlot) || order.itemSlot < 0 || order.itemSlot >= itemSlotCount)) {
      throw new Error(`${actor.id} 的 itemSlot 必须是它 ${itemSlotCount} 个战斗物品栏之一。`);
    }
    if (order.abilityId === "useItem" && order.itemSlot !== undefined && combatItemSlotBlocked(itemOwnerId,
      Object.values(state.units).filter(unit => unit.side === side && unit.combatItemOwnerId === undefined), order.itemSlot)) {
      throw new PlayerError(`本组已启用${COMBAT_CONSUMABLE_SLOT_COUNT}格药品，或该药品已被同队另一组启用。`);
    }
    if (order.abilityId === "useItem" && order.itemSlot === undefined) {
      throw new Error(`${actor.id} 使用物品需要 itemSlot。`);
    }
    if (order.abilityId === "useItem" && order.itemSlot !== undefined) {
      const slot = state.units[itemOwnerId]?.combatItemSlots?.[order.itemSlot];
      if (!slot || slot.quantity <= 0) throw new PlayerError("这个战斗道具格已用完。");
      const item = getInventoryItem(slot.itemId);
      const recipient = order.targetIds?.length === 1 ? state.units[order.targetIds[0]!] : undefined;
      if (item.id !== "lingxin_pill" && recipient?.statuses.some(s => s.statusId === "sealed" && s.sourceSkillId?.endsWith("_3407"))) {
        throw new PlayerError("封心靡音期间只能接受灵心丸。");
      }
      const entry = actor.kind === "hero" ? item.interactions.battleCharacterUse : item.interactions.battleSummonUse;
      if (entry.function !== "useCombatItem") throw new Error(entry.description);
      if (item.combatEffect?.kind === "hidden-weapon") {
        if ((slot.remainingUses ?? 0) <= 0) throw new PlayerError("暗器耐久已耗尽。");
        const target = order.targetIds?.length === 1 ? state.units[order.targetIds[0]!] : undefined;
        if (!target || target.side === side || target.condition !== "active") throw new PlayerError("暗器需要选择一名存活敌人。");
      }
    }
    if (order.starBurst !== undefined && (order.starBurst as unknown) !== false) {
      if (order.starBurst !== true) throw new Error(`${actor.id} 的 starBurst 必须是布尔值。`);
      assertStarBurstOrder(actor);
    }

    if (order.formationSkill !== undefined && (order.formationSkill as unknown) !== false) {
      if (order.formationSkill !== true) throw new Error(`${actor.id} 的 formationSkill 必须是布尔值。`);
      const overview = formationSkillOverview(state, side);
      if (!canCarryFormationSkill(actor)) throw new PlayerError("只有在场且未倒地的人物可以发动阵技。");
      if (!overview) throw new PlayerError("本方阵法没有生效的阵技。");
      if (!overview.ready) throw new PlayerError(`士气不足，需要${overview.max}点，当前${overview.morale}点。`);
      if (locked.some(entry => entry.formationSkill)) throw new PlayerError("每回合只能发动一次阵技。");
    }

    const lingyueSecondOrder = validateLingyueSecondOrder(state, actor, order.lingyueSecondOrder);
    if (lingyueSecondOrder) {
      validatePlannedTargets(state, actor, getAbility(lingyueSecondOrder.abilityId), lingyueSecondOrder.targetIds, true);
    }
    const { starBurst, formationSkill, lingyueSecondOrder: _raw, ...rest } = order;
    locked.push({
      ...rest,
      ...(starBurst === true ? { starBurst: true as const } : {}),
      ...(formationSkill === true ? { formationSkill: true as const } : {}),
      ...(lingyueSecondOrder === undefined ? {} : { lingyueSecondOrder }),
    });
  }

  validateSummonCalls(state, side, locked, ctx);
  return { orders: locked, ignoredActorIds };
}

/** Summon rules decidable from the position and this batch of orders alone; carried lists, allocation and nascent spirit setup belong to the match session and are checked by the server. */
function validateSummonCalls(state: BattleState, side: SideId, orders: RoundOrders, ctx: OrderValidationContext): void {
  const used = new Set<string>();
  // Summons without a collection id are only issued by monsters (taking a reserve summon) and skip the id-based duplicate and on-field checks.
  const owners = new Set<UnitId>();
  for (const order of orders.filter(entry => (entry.abilityId === "callSummon" || isCicadaEscape(entry.abilityId)) && entry.summonId !== undefined)) {
    const owner = isCicadaEscape(order.abilityId) ? state.units[order.actorId]!.summonOwnerId! : order.actorId;
    if (owners.has(owner)) throw new PlayerError("同一位置不能同时召唤和使用金蝉蜕壳。");
    owners.add(owner);
    if (ctx.summonUses && (ctx.summonUses[owner] ?? 0) >= SUMMON_LIMIT) throw new PlayerError("每名人物本场最多派出七只召唤兽。");
    if (used.has(order.summonId!)) throw new Error("请选择本人携带且未重复召唤的召唤兽。");
    if (Object.values(state.units).some(unit => unit.side === side && unit.kind === "summon"
      && unit.condition !== "exited" && unit.collectionSummonId === order.summonId)) throw new PlayerError("这只召唤兽已经在场。");
    used.add(order.summonId!);
  }
  if (orders.filter(entry => entry.abilityId === "callNascentSpirit").length > 1) throw new PlayerError("每回合只能召唤一个元神。");
}

function sideValidationContext(state: BattleState, side: SideId, base: OrderValidationContext): OrderValidationContext {
  return state.mode === "pve" && side === "enemy" ? { ...base, exempt: MONSTER_EXEMPTIONS } : base;
}

/** Validate both teams as batches and preserve the submitted action order. */
export function validateRoundOrders(state: BattleState, orders: RoundOrders, base: OrderValidationContext = {}): RoundOrders {
  const grouped: Record<SideId, RoundOrders> = { ours: [], enemy: [] };
  for (const order of orders) {
    const actor = state.units[order.actorId];
    if (!actor) throw new Error(`指令单位 ${order.actorId} 不在场上。`);
    grouped[actor.side].push(order);
  }
  const accepted = new Map<UnitId, RoundOrder>();
  for (const side of ["ours", "enemy"] as const) {
    const result = validateOrders(state, side, grouped[side], sideValidationContext(state, side, base));
    for (const order of result.orders) accepted.set(order.actorId, order);
  }
  return orders.flatMap(order => accepted.get(order.actorId) ?? []);
}

/** An ignored order is not a candidate. Cross-actor constraints still require the batch check. */
export function isOrderAccepted(state: BattleState, side: SideId, order: RoundOrder, ctx: OrderValidationContext = {}): boolean {
  try {
    return validateOrders(state, side, [order], sideValidationContext(state, side, ctx)).orders.length === 1;
  } catch {
    return false;
  }
}

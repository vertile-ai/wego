import { getAbility, isAbilityId } from "./abilities";
import { JINXUAN_STRATEGY_ABILITY_ID } from "./character-skills";
import { isSectAbilityId } from "./sects";
import { isSoulFormulaAbilityId } from "./soul-formulas";
import type { AbilityDefinition, BattleState, RoundOrder, UnitState } from "./types";
import { PlayerError } from "../player-error";

/**
 * Reference client status 463: under the moon chain status "the second action can use skills and normal attacks".
 * Soul formulas are allowed because recorded reference matches show one used as the second action.
 * No such case was observed for rage abilities and character abilities, so they stay closed. Summon skills,
 * medicine, defend, protect, summon and flee cannot be the second action either.
 */
export function isLingyueSecondActionAbility(ability: AbilityDefinition): boolean {
  return ability.id === "basicAttack" || isSectAbilityId(ability.id) || isSoulFormulaAbilityId(ability.id);
}

/**
 * Validates and normalizes the nested second order of Lingyue Lianjue.
 *
 * Normal round locking and hero dungeons both enter from the raw order, so they share this validation.
 * It neither reads nor changes the Lianjue state; it only checks the skill catalog, caster permissions and target snapshot.
 */
export function validateLingyueSecondOrder(
  state: BattleState,
  actor: UnitState,
  value: unknown,
): NonNullable<RoundOrder["lingyueSecondOrder"]> | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${actor.id} 的 lingyueSecondOrder 必须是对象。`);
  }
  const raw = value as {
    abilityId?: unknown;
    targetIds?: unknown;
    targetAbilityId?: unknown;
    lingyueSecondOrder?: unknown;
    itemSlot?: unknown;
    summonId?: unknown;
    transformationCardId?: unknown;
    planAllyId?: unknown;
    starBurst?: unknown;
  };
  if (!isAbilityId(raw.abilityId)) {
    throw new Error(`${actor.id} 的 lingyueSecondOrder 需要有效的技能。`);
  }
  if (raw.lingyueSecondOrder !== undefined) {
    throw new Error("lingyueSecondOrder 不能嵌套。");
  }
  if (raw.itemSlot !== undefined || raw.summonId !== undefined || raw.transformationCardId !== undefined
    || raw.planAllyId !== undefined || raw.starBurst !== undefined) {
    throw new Error("lingyueSecondOrder 只接受技能及其目标。");
  }

  const ability = getAbility(raw.abilityId);
  if (!isLingyueSecondActionAbility(ability)) {
    throw new Error(`技能 ${raw.abilityId} 不能作为月咒连诀的第二次行动。`);
  }
  const copiedAbility = actor.kind === "hero" ? actor.starTalentBattle?.wumingStarShiftCopiedAbility : undefined;
  const hasCopiedAbility = copiedAbility?.abilityId === raw.abilityId && copiedAbility.untilRound >= state.round;
  const hasLoadoutAbility = (actor.kind === "hero" || actor.kind === "summon")
    && (actor.abilityIds?.includes(raw.abilityId) === true || hasCopiedAbility);
  if (actor.kind === "summon") {
    if (isSectAbilityId(raw.abilityId) || (!hasLoadoutAbility && raw.abilityId !== "basicAttack")) {
      throw new Error(`技能 ${raw.abilityId} 不在 ${actor.id} 的技能栏中。`);
    }
  } else {
    if (ability.summonOnly && !hasCopiedAbility) {
      throw new Error(`技能 ${raw.abilityId} 只能由召唤兽使用。`);
    }
    if (raw.abilityId !== "basicAttack" && !hasLoadoutAbility) {
      throw new Error(`技能 ${raw.abilityId} 不在 ${actor.id} 的技能栏中。`);
    }
  }
  if (ability.characterId !== undefined
    && (!hasCopiedAbility && (actor.kind !== "hero" || actor.characterId !== ability.characterId))) {
    throw new Error(`技能 ${raw.abilityId} 属于其他角色。`);
  }
  if (ability.id === JINXUAN_STRATEGY_ABILITY_ID) {
    throw new PlayerError("运筹帷幄不能作为连诀第二指令。");
  }

  if (raw.targetIds !== undefined && !Array.isArray(raw.targetIds)) {
    throw new Error(`${actor.id} 的 lingyueSecondOrder 中 targetIds 必须是数组。`);
  }
  const targetIds = raw.targetIds === undefined ? undefined : raw.targetIds.map((targetId) => {
    if (typeof targetId !== "string" || state.units[targetId] === undefined) {
      throw new Error(`${actor.id} 的 lingyueSecondOrder 中 targetIds 含有无效目标。`);
    }
    return targetId;
  });
  if (raw.targetAbilityId !== undefined && !isAbilityId(raw.targetAbilityId)) {
    throw new Error(`${actor.id} 的 lingyueSecondOrder 中 targetAbilityId 必须是有效技能。`);
  }
  if (raw.targetAbilityId !== undefined) {
    const target = targetIds?.[0] === undefined ? undefined : state.units[targetIds[0]];
    const standardAbility = raw.targetAbilityId === "basicAttack"
      || raw.targetAbilityId === "defend";
    const targetHasAbility = target?.kind === "hero" || target?.kind === "summon"
      ? target.abilityIds?.includes(raw.targetAbilityId) ?? false
      : false;
    if (!standardAbility && !targetHasAbility) {
      throw new Error(`${actor.id} 的 lingyueSecondOrder 中 targetAbilityId 不在所选目标的技能栏中。`);
    }
  }

  return {
    abilityId: raw.abilityId,
    ...(targetIds === undefined ? {} : { targetIds }),
    ...(raw.targetAbilityId === undefined ? {} : { targetAbilityId: raw.targetAbilityId }),
  };
}

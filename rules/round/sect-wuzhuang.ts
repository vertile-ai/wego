import { starTalentEffectId } from "../star-talents";
import { Battle } from "../battle";
import { evaluateStarTalentPhysical, LIFE_BREATH_STAR_FORCE_MAX_STACKS, LIFE_BREATH_STAR_FORCE_STACKS, WUZHUANG_SWORD_ATTACKS } from "../star-talent-physical";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition, BattleEvent, StatusInstance, UnitId } from "../types";
import { applyDamage } from "./damage";
import { type EventCollector, type RandomSource, type StarTalentDamageEvent } from "./shared";
import { emitPhysicalStatusApplied, hasJianyiStarForce, hasNativeStarTalent, hasStarTalentRoundMarker, starTalentRoll } from "./star-talent-physical";
import { applyStatus, emitStatusRemovals } from "./status";

/**
 * Changes the held shengsheng buxi in place: adds rounds and layers (at least 1; at most 7 with jianyi star force, else 3).
 * The entry is replaced rather than re-applied, so the same-source stacking merge does not add its layers twice.
 */
function extendWuzhuangLifeBreath(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  rounds: number,
  random: RandomSource,
  rules: CombatRulesConfig,
  sourceAbility: AbilityDefinition,
  addedStacks = 0,
): boolean {
  const current = actor.statuses.find((status): status is Extract<StatusInstance, { statusId: "lifeBreath" }> => (
    status.statusId === "lifeBreath"
  ));
  if (current === undefined || rounds < 0 || rounds === 0 && addedStacks === 0) return false;
  const maximumStacks = hasJianyiStarForce(actor) ? LIFE_BREATH_STAR_FORCE_MAX_STACKS : 3;
  const extended = {
    ...current,
    remainingRounds: current.remainingRounds + rounds,
    stacks: Math.min(maximumStacks, Math.max(1, current.stacks + addedStacks)),
  };
  actor.removeStatusInstance(current);
  actor.applyStatusInstance(extended);
  emitPhysicalStatusApplied(collector, actionId, actor.id, actor, extended);
  if (rounds === 0) return true;
  applyWuzhuangLifeBreathRegeneration(
    battle,
    collector,
    actionId,
    current.sourceId,
    actor,
    extended.remainingRounds,
    random,
    rules,
    sourceAbility,
  );
  return true;
}

/** The lifeBreath status and the regeneration of Shengsheng Buxi must use the same remaining rounds. */
function applyWuzhuangLifeBreathRegeneration(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  remainingRounds: number,
  random: RandomSource,
  rules: CombatRulesConfig,
  sourceAbility?: AbilityDefinition,
  sourceSkillId?: string,
): void {
  if (!target.isActive() || remainingRounds <= 0) return;
  applyStatus(battle, collector, actionId, sourceId, target, {
    kind: "status",
    statusId: "regeneration",
    remainingRounds,
    amount: Math.max(1, Math.floor(target.baseStats.maxHp * 500 / BASIS_POINTS)),
    injuryAmount: Math.max(1, Math.floor(target.baseStats.maxHp * 100 / BASIS_POINTS)),
  }, random, rules, sourceAbility, sourceSkillId);
}

/** Puts the lifeBreath marker on the target and syncs the existing WEGO regeneration parameters. */
export function applyWuzhuangLifeBreathWithRegeneration(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  remainingRounds: number,
  stacks: number,
  random: RandomSource,
  rules: CombatRulesConfig,
  sourceAbility?: AbilityDefinition,
): void {
  if (!target.isActive()) return;
  applyStatus(battle, collector, actionId, sourceId, target, {
    kind: "status",
    statusId: "lifeBreath",
    remainingRounds,
    stacks: Math.max(1, stacks),
  }, random, rules, sourceAbility);
  const current = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "lifeBreath" }> => (
    status.statusId === "lifeBreath" && status.sourceId === sourceId
  ));
  if (current === undefined) return;
  applyWuzhuangLifeBreathRegeneration(
    battle,
    collector,
    actionId,
    sourceId,
    target,
    current.remainingRounds,
    random,
    rules,
    sourceAbility,
  );
}

/** Puts the existing lifeBreath marker on a star talent Shengsheng Buxi target and reuses the same regeneration parameters. */
export function applyStarTalentLifeBreath(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  nativeTalentId: number,
  remainingRounds: number,
  random: RandomSource,
  rules: CombatRulesConfig,
  sourceAbility?: AbilityDefinition,
  stacks = 1,
): void {
  if (!target.isActive()) return;
  const sourceSkillId = `star-talent.${nativeTalentId}`;
  applyStatus(
    battle,
    collector,
    actionId,
    sourceId,
    target,
    {
      kind: "status",
      statusId: "lifeBreath",
      remainingRounds,
      stacks,
    },
    random,
    rules,
    sourceAbility,
    sourceSkillId,
  );
  const current = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "lifeBreath" }> => (
    status.statusId === "lifeBreath" && status.sourceId === sourceId
  ));
  if (current === undefined) return;
  applyWuzhuangLifeBreathRegeneration(
    battle,
    collector,
    actionId,
    sourceId,
    target,
    current.remainingRounds,
    random,
    rules,
    sourceAbility,
    sourceSkillId,
  );
}

export function applyWuzhuangExtraAttack(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: readonly BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (!actor.isActive() || ability.id !== "sect_zhenyuan_wuzhuang_sword_intent_sword_point") return;

  const primaryTarget = targets[0];
  if (primaryTarget === undefined || !primaryTarget.isTargetable()) return;
  if (ability.effect?.kind !== "multiDamage" || ability.effect.damageKind !== "physical") return;

  const evaluation = evaluateStarTalentPhysical({
    actor: actor.toState(),
    abilityId: ability.id,
    ability,
    target: primaryTarget.toState(),
    allies: battle.unitsOn(actor.side).map((unit) => unit.toState()),
    isMonsterBattle: battle.mode === "pve",
  });
  const chanceBps = evaluation.damage.extraAttackChanceBps;
  if (chanceBps <= 0) return;

  const nativeTalentId = evaluation.rules.some((rule) => starTalentEffectId(rule.nativeTalentId) === 9268) ? 9268 : 9260;
  const checkId = `star-talent.${nativeTalentId}.extra-attack` as `star-talent.${string}`;
  // When normal skill damage already has the same roll event before damage, reuse the first result, so the two hits of Chuanyun Zhan
  // do not reroll separately. Only when the follow-up function is called alone (for example tests or replays) is a roll made here.
  const existingRoll = collector.events.find((event): event is Extract<BattleEvent, { type: "ChanceRolled" }> => (
    event.type === "ChanceRolled"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.checkId === checkId
  ));
  const triggered = existingRoll?.success ?? starTalentRoll(
    battle,
    collector,
    random,
    actionId,
    actor.id,
    primaryTarget.id,
    nativeTalentId,
    "extra-attack",
    chanceBps,
  );
  if (!triggered || !primaryTarget.isTargetable()) return;

  const primaryHitIndexes = collector.events
    .filter((event): event is StarTalentDamageEvent => (
      event.type === "DamageApplied"
        && event.actionId === actionId
        && event.sourceId === actor.id
        && event.targetId === primaryTarget.id
        && event.damageKind === "physical"
        && event.trigger === undefined
        && event.hitIndex !== undefined
    ))
    .map((event) => event.hitIndex as number);
  const nextHitIndex = primaryHitIndexes.length === 0
    ? ability.effect.hits
    : Math.max(...primaryHitIndexes) + 1;

  applyDamage(battle, collector, {
    actionId,
    sourceId: actor.id,
    targetId: primaryTarget.id,
    damageKind: "physical",
    basePower: Math.max(1, ability.effect.basePower),
    abilityId: ability.id,
    targetCount: 1,
    isPrimaryTarget: true,
    damageTags: ability.effect.damageTags,
    defenseIgnoreBps: ability.effect.defenseIgnoreBps,
    injuryBps: ability.effect.injuryBps,
    hitIndex: nextHitIndex,
    trigger: "pursuit",
  }, random, rules);
}

export function consumeWuzhuangSwordIntentAfterCritical(
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  actionDamage: readonly StarTalentDamageEvent[],
): void {
  if (!actor.hasStatus("swordIntent") || !actionDamage.some((event) => event.critical === true)) return;
  emitStatusRemovals(collector, actionId, actor.id, actor.id,
    actor.removeStatuses((status) => status.statusId === "swordIntent", 1));
}

export function applyWuzhuangLifeBreathLifecycle(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  actionDamage: readonly StarTalentDamageEvent[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const swordAttack = WUZHUANG_SWORD_ATTACKS.has(ability.id);
  const killTalentId = hasNativeStarTalent(actor, 9259) ? 9259 : undefined;
  if (killTalentId === 9259
    && actor.isActive()
    && actor.hasStatus("lifeBreath")
    && actionDamage.some((event) => event.hpAfter === 0)
    && !hasStarTalentRoundMarker(collector, actor.id, "star-talent.9259.life-breath-kill", battle.round)) {
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId: actor.id,
      targetId: actor.id,
      checkId: "star-talent.9259.life-breath-kill",
      probabilityBps: BASIS_POINTS,
      rollBps: 0,
      success: true,
    });
    const extended = extendWuzhuangLifeBreath(battle, collector, actionId, actor, 2, random, rules, ability);
    const lifeBreath = actor.statuses.find((status): status is Extract<StatusInstance, { statusId: "lifeBreath" }> => (
      status.statusId === "lifeBreath"
    ));
    if (extended && lifeBreath !== undefined) {
      // The native text describes Sword Intent as vanishing after the first critical hit, with no separate round count; it expires together with
      // the Shengsheng Buxi extended this time, to avoid inventing a permanent cross-status duration.
      applyStatus(
        battle,
        collector,
        actionId,
        actor.id,
        actor,
        {
          kind: "status",
          statusId: "swordIntent",
          remainingRounds: lifeBreath.remainingRounds,
          criticalChanceBonusBps: 1_000,
          criticalDamageBonusBps: 2_000,
        },
        random,
        rules,
        ability,
        "star-talent.9259",
      );
    }
  }

  // Jianyi star force, in order after the action: a tiangang jianqi / chuanyun zhan use costs 1 layer (minimum 1),
  // then each enemy knocked out by this action adds 2 layers (maximum 7); lanyu 2 runs last.
  if (actor.isActive() && actor.hasStatus("lifeBreath") && hasJianyiStarForce(actor)) {
    if (swordAttack) extendWuzhuangLifeBreath(battle, collector, actionId, actor, 0, random, rules, ability, -1);
    const knockouts = new Set(actionDamage.filter((event) => event.hpAfter === 0).map((event) => event.targetId)).size;
    if (knockouts > 0) extendWuzhuangLifeBreath(battle, collector, actionId, actor, 0, random, rules, ability, knockouts * 2);
  }

  const talentId = hasNativeStarTalent(actor, 9252) ? 9252
    : hasNativeStarTalent(actor, 9265) ? 9265 : undefined;
  if (!swordAttack || talentId === undefined || !actor.isActive()) return;

  const checkId = `star-talent.${talentId}.life-breath` as `star-talent.${string}`;
  if (hasStarTalentRoundMarker(collector, actor.id, checkId, battle.round)) return;
  const targetWasDefeated = actionDamage.some((event) => event.hpAfter === 0);
  const triggered = targetWasDefeated || starTalentRoll(
    battle,
    collector,
    random,
    actionId,
    actor.id,
    actionDamage[0]?.targetId ?? actor.id,
    talentId,
    "life-breath",
    3_000,
  );
  if (targetWasDefeated) {
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId: actor.id,
      targetId: actionDamage[0]?.targetId ?? actor.id,
      checkId,
      probabilityBps: BASIS_POINTS,
      rollBps: 0,
      success: true,
    });
  }
  if (!triggered) return;

  // Lanyu 2: already holding shengsheng buxi gives +2 layers and +1 round; otherwise 5 layers for 3 rounds, on the hero only.
  if (!extendWuzhuangLifeBreath(battle, collector, actionId, actor, 1, random, rules, ability, 2)) {
    applyWuzhuangLifeBreathWithRegeneration(
      battle,
      collector,
      actionId,
      actor.id,
      actor,
      3,
      LIFE_BREATH_STAR_FORCE_STACKS,
      random,
      rules,
      ability,
    );
  }
}

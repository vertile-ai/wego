import { passive } from "../treasures";
import { rollSummonChance } from "./summon-skill-effects";
import { getAbility } from "../abilities";
import { Battle } from "../battle";
import { isBrave, isGhostCreature } from "../summon-skills";
import { evaluateStarTalentPhysical } from "../star-talent-physical";
import { evaluateStarTalentMagic } from "../star-talent-magic";
import { equipmentPassiveRuntime, type EquipmentPassiveRuntime } from "../equipment-passives";
import { getSetEffect, getSet, getSetEnergyCost, getSetTriggerChanceBps, isActiveSet } from "../sets";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition, AbilityEffect, StatusInstance, UnitId } from "../types";
import { applyDamage } from "./damage";
import { applyEffect } from "./effects";
import { applyHeal } from "./healing";
import { applyMingwangPetCurseFromOwnerCurse } from "./sect-mingwang";
import { isWumingExtendableBuff } from "./sect-wuming";
import { type EventCollector, type RandomSource, clamp, oppositeSide, readRoll } from "./shared";
import { hasNativeStarTalent } from "./star-talent-physical";
import { hasSealNativeStarTalent } from "./star-talent-seal";
import { hasSupportStarTalentSkill } from "./star-talent-support";
import { applyStatus } from "./status";
import { summonXiaotianDog } from "./summoned-units";
import { canSelectEnemy, resolveTargets } from "./targets";

/**
 * Equipment passive parameters a unit carries. Passive ids are part of the entry snapshot
 * and do not change during battle, so every read returns the same data.
 */
export function equipmentPassivesOf(unit: BattleUnit): EquipmentPassiveRuntime {
  const state = unit.toState();
  return state.kind === "hero" ? equipmentPassiveRuntime(state.equipmentPassiveIds) : {};
}

/** Fengsuo: after a divine skill resolves, give the caster a period of seal hit bonus. */
export function applyEquipmentSealAfterRage(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  passives: EquipmentPassiveRuntime,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  let bonusBps = passives.sealAfterRageBonusBps ?? 0;
  if (bonusBps === 0 || !ability.tags.includes("rage") || !actor.isActive()) {
    return;
  }
  const lock = passive(actor, 2304);
  if (lock && rollSummonChance(battle, collector, random, actionId, actor.id, actor.id, "sect-status", lock[0])) bonusBps += lock[1];
  applyStatus(
    battle,
    collector,
    actionId,
    actor.id,
    actor,
    {
      kind: "status",
      statusId: "sealFocus",
      remainingRounds: passives.sealAfterRageRounds ?? 2,
      amountBps: bonusBps,
    },
    random,
    rules,
  );
}

/**
 * Combo, knockback and damage splash: follow-up hits after a damage skill resolves. Splash and knockback apply to both physical and spell; combo only follows a single-target physical normal attack.
 * Each adds only once and deals fixed damage, so they do not trigger themselves.
 */
export function applyEquipmentStrikeFollowUps(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  damageKind: "physical" | "magic",
  targets: readonly BattleUnit[],
  sourceAbility: AbilityDefinition | undefined,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const source = battle.findUnit(sourceId);
  const primaryTarget = targets[0];
  if (
    source === undefined
    || !source.isActive()
    || primaryTarget === undefined
  ) {
    return;
  }
  const passives = equipmentPassivesOf(source);
  const mainDamage = collector.events.reduce((total, event) => (
    event.type === "DamageApplied"
      && event.actionId === actionId
      && event.targetId === primaryTarget.id
      && event.trigger === undefined
      ? total + event.amount
      : total
  ), 0);

  // Damage splash: based on the HP the main target actually lost this time, hits another standing enemy; both physical and spell damage trigger it.
  const splashBps = passives.splashBps ?? 0;
  if (splashBps > 0) {
    const splashTarget = battle.unitsOn(oppositeSide(source.side))
      .find((unit) => canSelectEnemy(source, unit, sourceAbility) && !targets.some((selected) => selected.id === unit.id));
    const splashAmount = Math.floor(mainDamage * splashBps / BASIS_POINTS);
    if (splashTarget !== undefined && splashAmount > 0) {
      const sourceState = source.toState();
      const splashEvaluation = evaluateStarTalentPhysical({
        actor: sourceState,
        talentIds: sourceState.starTalentIds,
        pageId: sourceState.starTalentPageId,
        abilityId: sourceAbility?.id ?? "",
        ability: sourceAbility,
        target: primaryTarget.toState(),
        allies: battle.unitsOn(source.side).map((unit) => unit.toState()),
        equipmentPassiveIds: sourceState.kind === "hero" ? sourceState.equipmentPassiveIds : undefined,
        isMonsterBattle: battle.mode === "pve",
        actorSpeed: source.effectiveStats().speed,
        roundNumber: battle.round,
      });
      const splashChanceBps = clamp(
        (passives.splashChanceBps ?? 0) + splashEvaluation.damage.splashChanceBonusBps,
        0,
        BASIS_POINTS,
      );
      const rollBps = readRoll(random, {
        round: battle.round,
        actionId,
        sourceId,
        targetId: splashTarget.id,
        checkId: "equipment.splash",
      });
      const success = rollBps < splashChanceBps;
      collector.emit({
        type: "ChanceRolled",
        actionId,
        sourceId,
        targetId: splashTarget.id,
        checkId: "equipment.splash",
        probabilityBps: splashChanceBps,
        rollBps,
        success,
      });
      if (success) {
        applyDamage(battle, collector, {
          actionId,
          sourceId,
          targetId: splashTarget.id,
          damageKind: "direct",
          basePower: splashAmount,
          trigger: "equipment-splash",
        }, random, rules);
      }
    }
  }

  // Weapon knockback is checked only after the current action dealt enough damage, from physical or spell damage; like the summon skill Kongxia it
  // excludes brave units, ghosts, bosses and player characters. The 10% base is a WEGO setting.
  const sourceState = source.toState();
  const knockbackEvaluation = evaluateStarTalentPhysical({
    actor: sourceState,
    talentIds: sourceState.starTalentIds,
    pageId: sourceState.starTalentPageId,
    abilityId: sourceAbility?.id ?? "",
    ability: sourceAbility,
    target: primaryTarget.toState(),
    allies: battle.unitsOn(source.side).map((unit) => unit.toState()),
    equipmentPassiveIds: sourceState.kind === "hero" ? sourceState.equipmentPassiveIds : undefined,
    isMonsterBattle: battle.mode === "pve",
    actorSpeed: source.effectiveStats().speed,
    roundNumber: battle.round,
  });
  const knockbackChanceBps = clamp(
    (passives.knockbackChanceBps ?? 0) + knockbackEvaluation.damage.knockbackChanceBonusBps,
    0,
    BASIS_POINTS,
  );
  const targetState = primaryTarget.toState();
  const knockbackEligible = knockbackChanceBps > 0
    && mainDamage > primaryTarget.level * 5
    && primaryTarget.isTargetable()
    && !primaryTarget.isPlayerCharacter()
    && targetState.isBoss !== true
    && !isGhostCreature(primaryTarget)
    && !isBrave(primaryTarget);
  if (knockbackEligible) {
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId,
      targetId: primaryTarget.id,
      checkId: "equipment.knockback",
    });
    const success = rollBps < knockbackChanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId,
      targetId: primaryTarget.id,
      checkId: "equipment.knockback",
      probabilityBps: knockbackChanceBps,
      rollBps,
      success,
    });
    if (success && primaryTarget.forceEscapeExit()) {
      collector.emit({
        type: "FleeResolved",
        actionId,
        actorId: primaryTarget.id,
        automatic: false,
        probabilityBps: knockbackChanceBps,
        success: true,
      });
    }
  }

  // Combo: checked only after a single-target physical normal attack; the added hit does not trigger combo again.
  const followUpChanceBps = sourceAbility?.id === "basicAttack" && damageKind === "physical"
    ? clamp(passives.followUpChanceBps ?? 0, 0, BASIS_POINTS)
    : 0;
  if (followUpChanceBps > 0 && primaryTarget.isTargetable()) {
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId,
      targetId: primaryTarget.id,
      checkId: "equipment.follow-up",
    });
    const success = rollBps < followUpChanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId,
      targetId: primaryTarget.id,
      checkId: "equipment.follow-up",
      probabilityBps: followUpChanceBps,
      rollBps,
      success,
    });
    if (success) {
      applyDamage(battle, collector, {
        actionId,
        sourceId,
        targetId: primaryTarget.id,
        damageKind: "physical",
        basePower: passives.followUpBasePower ?? 80,
        trigger: "equipment-follow-up",
      }, random, rules);
    }
  }

  // Attack guaxiang: after a normal attack knocks out its target, chase the next enemy with a chance; the chase does not trigger another chase.
  const chaseChanceBps = sourceAbility?.id === "basicAttack" && !primaryTarget.isTargetable()
    ? clamp(passives.guaChaseChanceBps ?? 0, 0, BASIS_POINTS)
    : 0;
  const chaseTarget = chaseChanceBps > 0
    ? battle.unitsOn(oppositeSide(source.side)).find((unit) => canSelectEnemy(source, unit, sourceAbility) && unit.id !== primaryTarget.id)
    : undefined;
  if (chaseTarget !== undefined) {
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId,
      targetId: chaseTarget.id,
      checkId: "guaxiang.chase",
    });
    const success = rollBps < chaseChanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId,
      targetId: chaseTarget.id,
      checkId: "guaxiang.chase",
      probabilityBps: chaseChanceBps,
      rollBps,
      success,
    });
    if (success) {
      applyDamage(battle, collector, {
        actionId,
        sourceId,
        targetId: chaseTarget.id,
        damageKind: "physical",
        basePower: 80,
        trigger: "guaxiang-chase",
      }, random, rules);
    }
  }
}

/** Qianji Shang, Qianji Bao, Qianji Ling; Qianji Ling keeps the old id setEnergyFlow, which the client uses for its icon. */
const KALEIDOSCOPE_STATUS_IDS = ["setDamageBoost", "setCriticalBoost", "setEnergyFlow"] as const;

/**
 * Qianji Baizhuan: first roll whether to gain one, two or three Qianji statuses, then pick randomly among Qianji Shang, Qianji Bao and Qianji Ling not yet on the unit;
 * existing Qianji statuses are not refreshed, and if too few remain, give as many as remain. All Qianji statuses are special: they take none of the four normal slots and cannot be dispelled.
 */
export function applySetKaleidoscope(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit | undefined,
  effect: Extract<AbilityEffect, { kind: "setKaleidoscope" }>,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const actor = battle.getUnit(sourceId);
  if (!actor.isActive()) {
    return;
  }

  if (target) {
    const points = actor.toState().attributePoints ?? {};
    const damageKind = (points.strength ?? 0) >= (points.intellect ?? 0) ? "physical" : "magic";
    applyDamage(battle, collector, {
      actionId, sourceId, targetId: target.id, damageKind,
      basePower: actor.level,
      abilityId: "set_kaleidoscope",
    }, random, rules);
  }

  const rollBps = readRoll(random, {
    round: battle.round,
    actionId,
    sourceId,
    targetId: sourceId,
    checkId: "set-kaleidoscope",
  });
  const allStateChanceBps = clamp(effect.allStateChanceBps, 0, BASIS_POINTS);
  const twoStateChanceBps = clamp(effect.twoStateChanceBps, 0, BASIS_POINTS - allStateChanceBps);
  const stateCount = rollBps < allStateChanceBps
    ? 3
    : rollBps < allStateChanceBps + twoStateChanceBps ? 2 : 1;
  const held = new Set(actor.statuses
    .filter(status => "setId" in status && status.setId === "kaleidoscope")
    .map(status => status.statusId));
  const pool = KALEIDOSCOPE_STATUS_IDS.filter(statusId => !held.has(statusId));
  const selected = new Set<string>();
  for (let pick = 0; pick < stateCount && pool.length > 0; pick += 1) {
    const index = Math.floor(readRoll(random, {
      round: battle.round,
      actionId,
      sourceId,
      targetId: sourceId,
      checkId: "set-kaleidoscope-pick",
    }) * pool.length / BASIS_POINTS);
    selected.add(pool.splice(index, 1)[0]!);
  }
  const remainingRounds = Math.max(1, effect.remainingRounds);

  const statuses: StatusInstance[] = [];
  if (selected.has("setDamageBoost")) {
    // Qianji Shang applies to both physical and spell.
    statuses.push({
      statusId: "setDamageBoost",
      sourceId,
      remainingRounds,
      setId: "kaleidoscope",
      special: true,
      damageBonusBps: Math.max(0, effect.damageBonusBps),
      criticalChanceBonusBps: 0,
    });
  }
  if (selected.has("setCriticalBoost")) {
    statuses.push({
      statusId: "setCriticalBoost",
      sourceId,
      remainingRounds,
      setId: "kaleidoscope",
      special: true,
      criticalChanceBonusBps: Math.max(0, effect.criticalChanceBonusBps),
      criticalDamageBonusBps: Math.max(0, effect.criticalDamageBonusBps),
    });
  }
  if (selected.has("setEnergyFlow")) {
    statuses.push({
      statusId: "setEnergyFlow",
      sourceId,
      remainingRounds,
      setId: "kaleidoscope",
      special: true,
      amount: Math.max(0, effect.rageAmount),
    });
  }

  for (const status of statuses) {
    actor.applyStatusInstance(status);
    collector.emit({
      type: "StatusApplied",
      actionId,
      sourceId,
      targetId: sourceId,
      statusId: status.statusId,
      sourceSkillId: status.sourceSkillId,
      remainingRounds: status.remainingRounds,
    });
  }
}

export function rollRuneDestiny(battle: Battle, collector: EventCollector, random: RandomSource,
  actionId: string | undefined, source: BattleUnit, target: BattleUnit, probabilityBps: number, hitIndex?: number): boolean {
  const rollBps = readRoll(random, { round: battle.round, actionId, sourceId: source.id, targetId: target.id, checkId: "rune-destiny", hitIndex });
  const success = rollBps < probabilityBps;
  collector.emit({ type: "ChanceRolled", actionId, sourceId: source.id, targetId: target.id, checkId: "rune-destiny", probabilityBps, rollBps, success,
    ...(hitIndex === undefined ? {} : { hitIndex }) });
  return success;
}

/** Entry and round end share the same energy thresholds and trigger effects. */
/** Native passive sets only add on after an enemy-targeted cast of the unit's own sect; trigger chance and normal seal hit follow separate rules. */
export function resolveReactiveSet(
  battle: Battle, collector: EventCollector, parentActionId: string, actor: BattleUnit,
  ability: AbilityDefinition, targets: readonly BattleUnit[], random: RandomSource, rules: CombatRulesConfig,
): void {
  const loadout = actor.toState().setLoadout;
  const definition = getSet(loadout?.setId);
  if (!loadout || definition?.kind !== "reactive" || !definition.reactiveAbilityId
    || !actor.isActive() || ability.sectId === undefined || ability.sectId !== actor.toState().sectId
    || ability.targetSide !== "enemy" || ability.tags.includes("rage")
    || (!ability.tags.includes("spell") && ability.sealSpell !== true)
    || (definition.requiresSeal && ability.sealSpell !== true)) return;
  // Group spells check only the manually chosen main target; randomly filled targets do not roll extra.
  const selected = targets[0];
  if (!selected?.isActive() || selected.side === actor.side) return;
  const probabilityBps = getSetTriggerChanceBps(loadout);
  if (probabilityBps === undefined) return;
  const actionId = `${parentActionId}-set`;
  const rollBps = readRoll(random, { round: battle.round, actionId, sourceId: actor.id,
    targetId: selected.id, checkId: "set-trigger" });
  const success = rollBps < probabilityBps;
  collector.emit({ type: "ChanceRolled", actionId, sourceId: actor.id, targetId: selected.id,
    checkId: "set-trigger", probabilityBps, rollBps, success });
  if (!success) return;
  const triggered = getAbility(definition.reactiveAbilityId);
  const triggeredTargets = resolveTargets(battle, actor, triggered,
    { actorId: actor.id, abilityId: triggered.id, targetIds: [selected.id] }, random, collector, actionId);
  collector.emit({ type: "TargetsSelected", actionId, actorId: actor.id, abilityId: triggered.id,
    targetIds: triggeredTargets.map(target => target.id), selectionRule: triggered.targetSelection ?? "scripted" });
  collector.emit({ type: "SetTriggered", actionId, sourceId: actor.id, setId: loadout.setId,
    pieceCount: loadout.pieceCount, probabilityBps, rollBps, energyCost: 0,
    energyBefore: actor.setEnergy, energyAfter: actor.setEnergy });
  if (triggered.effect) applyEffect(battle, collector, actionId, actor.id, triggered.effect,
    triggeredTargets, random, rules, triggered);
}

export function resolveAutomaticSets(
  battle: Battle, collector: EventCollector, random: RandomSource, rules: CombatRulesConfig,
  units: readonly BattleUnit[], entry = false,
): void {
  for (const unit of units) {
    if (unit.kind !== "hero" || !unit.isActive()) {
      continue;
    }

    const loadout = unit.toState().setLoadout;
    if (!loadout || isActiveSet(loadout)) {
      continue;
    }

    // While a status from the same set is still on, do not roll, spend energy or refresh it.
    if (unit.statuses.some(status => status.sourceSkillId === `set_${loadout.setId}`)
      || (loadout.setId === "beast_god_possession" && unit.hasStatus("beastForm"))
      || (loadout.setId === "yin_yang_eye" && unit.hasStatus("perception"))) {
      continue;
    }

    const energyCost = getSetEnergyCost(loadout);
    const baseProbabilityBps = getSetTriggerChanceBps(loadout);
    const unitState = unit.toState();
    const entrySetBonusBps = entry && !loadout.setId.startsWith("berserk_")
      ? evaluateStarTalentMagic({
          actor: unitState,
          talentIds: unitState.starTalentIds,
          pageId: unitState.starTalentPageId,
          abilityId: "",
          atBattleStart: true,
          isMonsterBattle: battle.mode === "pve",
        }).hooks.find((hook) => hook.event === "wind-lightning-set-trigger-chance")?.amountBps ?? 0
        + evaluateStarTalentPhysical({
          actor: unitState,
          talentIds: unitState.starTalentIds,
          pageId: unitState.starTalentPageId,
          abilityId: "",
          atBattleStart: true,
          isMonsterBattle: battle.mode === "pve",
        }).entrySetTriggerChanceBps
      : 0;
    const probabilityBps = baseProbabilityBps === undefined
      ? undefined
      : Math.min(BASIS_POINTS, baseProbabilityBps + Math.max(0, entrySetBonusBps));
    const effect = getSetEffect(loadout);
    if (
      effect?.summonXiaotianDog
      && battle.units.some((candidate) => (
        candidate.id.startsWith(`${unit.id}-xiaotian-dog-`) && candidate.isActive()
      ))
    ) {
      continue;
    }
    if (energyCost === undefined || probabilityBps === undefined || unit.setEnergy < energyCost || unit.hasStatus("sealed")) {
      continue;
    }

    const actionId = `r${battle.round}-${entry ? "entry-set" : "set"}-${unit.id}`;
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId: unit.id,
      targetId: unit.id,
      checkId: "set-trigger",
    });
    const success = rollBps < probabilityBps;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId: unit.id,
      targetId: unit.id,
      checkId: "set-trigger",
      probabilityBps,
      rollBps,
      success,
    });
    if (!success) {
      continue;
    }

    const energyBefore = unit.setEnergy;
    const energyAfter = unit.spendSetEnergy(energyCost).after;
    const setEffect = effect === undefined
      ? {}
      : effect.outgoingDamageReductionBps === undefined
        ? effect
        : {
            ...effect,
            outgoingDamageReductionBps: battle.mode === "pvp" ? effect.outgoingDamageReductionBps : 0,
          };
    const setStatuses = unit.applySetEffect(loadout.setId, setEffect, unit.id);
    for (const status of setStatuses) {
      const wumingBuffExtension = (hasNativeStarTalent(unit, 9752) || hasNativeStarTalent(unit, 9765)
        || hasSealNativeStarTalent(unit, 9791) || hasSealNativeStarTalent(unit, 12204))
        && isWumingExtendableBuff(status)
        ? { ...status, remainingRounds: status.remainingRounds + 4 }
        : status;
      const emittedStatus = status.statusId === "setCelestialBarrier"
        && (hasSealNativeStarTalent(unit, 11407) || hasSealNativeStarTalent(unit, 11420))
        ? { ...status, remainingRounds: status.remainingRounds + 2 }
        // Mingwang Lanyu III: set curses also last one extra round.
        : (status.statusId === "deathTether" || status.statusId === "fearOnFirstHit") && hasSupportStarTalentSkill(unit, 12087)
          ? { ...status, remainingRounds: status.remainingRounds + 1 }
          : wumingBuffExtension;
      if (emittedStatus !== status) unit.applyStatusInstance(emittedStatus);
      collector.emit({
        type: "StatusApplied",
        actionId,
        sourceId: unit.id,
        targetId: unit.id,
        statusId: emittedStatus.statusId,
        sourceSkillId: emittedStatus.sourceSkillId,
        remainingRounds: emittedStatus.remainingRounds,
        ...("amount" in emittedStatus ? { amount: emittedStatus.amount } : {}),
      });
      if (status.statusId === "deathTether" && hasSupportStarTalentSkill(unit, 9521)) {
        applyMingwangPetCurseFromOwnerCurse(battle, collector, actionId, unit, random, rules);
      }
    }
    if (effect?.perception) {
      for (const ally of battle.unitsOn(unit.side)) {
        if (!ally.isActive()) {
          continue;
        }
        applyStatus(
          battle,
          collector,
          actionId,
          unit.id,
          ally,
          { kind: "status", statusId: "perception", remainingRounds: 1 },
          random,
          rules,
          undefined,
          `set_${loadout.setId}`,
        );
      }
    }
    if (effect?.summonXiaotianDog) {
      summonXiaotianDog(battle, collector, actionId, unit.id);
    }
    collector.emit({
      type: "SetTriggered",
      actionId,
      sourceId: unit.id,
      setId: loadout.setId,
      pieceCount: loadout.pieceCount,
      probabilityBps,
      rollBps,
      energyCost,
      energyBefore,
      energyAfter,
      ...(effect?.damageKind === undefined ? {} : { damageKind: effect.damageKind }),
      ...(effect?.damageBonusBps === undefined ? {} : { damageBonusBps: effect.damageBonusBps }),
      ...(effect?.criticalChanceBonusBps === undefined
        ? {}
        : { criticalChanceBonusBps: effect.criticalChanceBonusBps }),
    });
    if (effect?.lotusSalvation !== undefined) {
      const immediateAmount = Math.max(0, Math.floor(
        unit.level * effect.lotusSalvation.immediateHpLevelMultiplier,
      ));
      if (immediateAmount > 0) {
        applyHeal(
          battle,
          collector,
          `${actionId}-lotus-extra-hp`,
          unit.id,
          unit,
          immediateAmount,
          rules,
          0,
          random,
        );
      }
    }
  }

}

import { starTalentEffectId } from "../star-talents";
import { canSelectEnemy } from "./targets";
import { getAbility } from "../abilities";
import { unitSkillLevel } from "../skill-level";
import { Battle } from "../battle";
import { statusIsPositive } from "../status-classes";
import { evaluateStarTalentMagic, hasMagicStarTalent, MOWANG_WILL_PROJECT_STATUS, MOWANG_WILL_ROUNDS } from "../star-talent-magic";
import { isRageAbilityId } from "../rage-abilities";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition, AbilityEffect, BattleEvent, StatusInstance, UnitId } from "../types";
import { gainRage } from "./character-skills";
import { applyManaDamage, poisonTickDamage } from "./damage-reactions";
import { applyDamage } from "./damage";
import { applyEffect } from "./effects";
import { type EventCollector, type RandomSource, friendlyOutputSectCountFor, oppositeSide, readRoll } from "./shared";
import { starEventBelongsToAction, starTalentRoll } from "./star-talent-physical";
import { applyStatus, emitStatusRemovals } from "./status";
import { give } from "./native-helpers";

/**
 * Turns the Mowang Shan entry hook into the existing Rongyi status structure.
 * The text only confirms the status name, the 3-round duration and the direction of the four changes; the exact magnitudes
 * are WEGO settings in star-talent-magic.ts, recorded through StatusApplied.
 */
function applyMowangWillHook(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  hook: Readonly<{
    nativeTalentId: number;
    statusId?: string;
    remainingRounds?: number;
    damageBonusBps?: number;
    criticalChanceBonusBps?: number;
    incomingDamageBonusBps?: number;
    sealVulnerabilityBps?: number;
  }>,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (!actor.isActive() || hook.statusId !== "mowangWill") return;
  applyStatus(
    battle,
    collector,
    actionId,
    actor.id,
    actor,
    {
      kind: "status",
      statusId: "mowangWill",
      remainingRounds: Math.max(1, hook.remainingRounds ?? MOWANG_WILL_ROUNDS),
      damageBonusBps: hook.damageBonusBps ?? MOWANG_WILL_PROJECT_STATUS.damageBonusBps,
      criticalChanceBonusBps: hook.criticalChanceBonusBps ?? MOWANG_WILL_PROJECT_STATUS.criticalChanceBonusBps,
      incomingDamageBonusBps: hook.incomingDamageBonusBps ?? MOWANG_WILL_PROJECT_STATUS.incomingDamageBonusBps,
      sealVulnerabilityBps: hook.sealVulnerabilityBps ?? MOWANG_WILL_PROJECT_STATUS.sealVulnerabilityBps,
    },
    random,
    rules,
    undefined,
    `star-talent.${hook.nativeTalentId}`,
  );
}

export function resolveMowangStarTalentAtBattleStart(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  rules: CombatRulesConfig,
  units: readonly BattleUnit[],
): void {
  for (const actor of units) {
    if (!actor.isActive() || actor.kind !== "hero" || actor.toState().sectId !== "mowang_shan") continue;
    const state = actor.toState();
    const evaluation = evaluateStarTalentMagic({
      actor: state,
      talentIds: state.starTalentIds,
      pageId: state.starTalentPageId,
      abilityId: "",
      atBattleStart: true,
      isMonsterBattle: battle.mode === "pve",
    });
    const hook = evaluation.hooks.find((candidate) => candidate.event === "gain-mowang-will");
    if (hasMagicStarTalent(actor, 9437, 9418) && !actor.hasStatus("fiendForm")) {
      gainFiendForm(collector, `r${battle.round}-entry-mowang-${actor.id}`, actor);
    }
    // Both initializeBattleSets and resolveRoundStart may be the entry point; the entry status is created only once.
    if (hook !== undefined && !actor.hasStatus("mowangWill")) {
      applyMowangWillHook(battle, collector, `r${battle.round}-entry-mowang-${actor.id}`, actor, hook, random, rules);
    }
  }
}

const DONGHAI_MAGIC_MP_LOSS_TALENTS = new Set([11615, 11618, 11620, 11605, 11607, 9192, 9135, 9196, 9124, 9197, 9125]);
/** Shimo duration; the text states 3 rounds. */
const MANA_CORROSION_ROUNDS = 3;
/** WEGO setting: the Kuangsha zhi Yi text only says more crits mean a higher chance; 10% per crit this round. */
const SAND_WILL_CHANCE_PER_CRITICAL_BPS = 1_000;

/**
 * Applies the extra MP damage effects of the Donghai Nuhai star talents that have explicit values.
 *
 * The damage entry already wrote ChanceRolled for chance nodes; this reuses that event first
 * and only turns the MP hook returned by the evaluator into ManaDrained, without rolling again.
 */
export function applyStarTalentMagicMpLossAfterHit(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  source: BattleUnit,
  target: BattleUnit,
  sourceAbility: AbilityDefinition | undefined,
  random: RandomSource,
  isPrimaryTarget: boolean,
  rules: CombatRulesConfig,
  baseMpLossAmount?: number,
  damageResultAmount?: number,
): void {
  if (sourceAbility === undefined || source.side === target.side) return;
  const sourceState = source.toState();
  const talentIds = (sourceState.starTalentIds ?? []).filter((talentId) => (
    DONGHAI_MAGIC_MP_LOSS_TALENTS.has(starTalentEffectId(talentId))
  ));
  if (talentIds.length === 0) return;

  const friendlyDonghaiPathMemberCount = battle.unitsOn(source.side).filter((unit) => {
    const state = unit.toState();
    return state.kind === "hero"
      && state.sectId === "donghai_longgong"
      && state.pathId === sourceState.pathId;
  }).length;
  const existingRoll = (checkId: string): boolean | undefined => {
    const event = collector.events.find((candidate) => (
      candidate.type === "ChanceRolled"
        && candidate.actionId === actionId
        && candidate.sourceId === source.id
        && candidate.targetId === target.id
        && candidate.checkId === checkId
    ));
    return event?.type === "ChanceRolled" ? event.success : undefined;
  };
  const evaluation = evaluateStarTalentMagic({
    actor: sourceState,
    talentIds,
    pageId: sourceState.starTalentPageId,
    abilityId: sourceAbility.id,
    ability: sourceAbility,
    target: target.toState(),
    isPrimaryTarget,
    isMonsterBattle: battle.mode === "pve",
    skillLevel: unitSkillLevel(source, sourceAbility.id),
    friendlyDonghaiPathMemberCount,
    dragonAbyssStackCountThisRound: source.starTalentBattle.dragonTidalStarTalentStacks ?? 0,
    roll: (checkId, probabilityBps) => {
      const previous = existingRoll(checkId);
      if (previous !== undefined) return previous;
      const rollBps = readRoll(random, {
        round: battle.round,
        actionId,
        sourceId: source.id,
        targetId: target.id,
        checkId: checkId as `star-talent.${string}`,
      });
      const success = rollBps < probabilityBps;
      collector.emit({
        type: "ChanceRolled",
        actionId,
        sourceId: source.id,
        targetId: target.id,
        checkId: checkId as `star-talent.${string}`,
        probabilityBps,
        rollBps,
        success,
      });
      return success;
    },
  });

  for (const hook of evaluation.hooks) {
    let amount = 0;
    switch (hook.event) {
      case "tidal-barrage-level-times-four-mp":
        amount = Math.max(0, Math.floor(hook.amount ?? 0));
        break;
      case "group-spell-level-mp-loss":
        amount = Math.min(Math.floor(hook.amount ?? 0), Math.floor((damageResultAmount ?? 0) * (hook.maxAmountBps ?? 0) / BASIS_POINTS));
        break;
      case "damage-result-mp-loss":
      case "single-soul-skill-damage-thirty-percent-mp":
        amount = Math.max(0, Math.floor((damageResultAmount ?? 0) * (hook.amountBps ?? 0) / BASIS_POINTS));
        break;
      case "single-soul-skill-max-mp-minus-ten":
        amount = Math.max(0, Math.floor(target.baseStats.maxMp * (hook.amountBps ?? 0) / BASIS_POINTS));
        break;
      case "dragon-howl-mp-loss-plus-twenty":
      case "dragon-howl-mp-loss-plus-forty":
        if (baseMpLossAmount !== undefined) {
          amount = Math.max(0, Math.floor(baseMpLossAmount * (hook.amountBps ?? 0) / BASIS_POINTS));
        }
        break;
      default:
        break;
    }
    if (amount > 0) applyManaDamage(collector, actionId, source.id, target, amount);
  }
}

/** Nuhai Biyou III: with orange light III at full stacks, Nulong Yin gets a 30% damage bonus. */
export function dragonRoarDamageBonusBps(battle: Battle, source: BattleUnit, ability: AbilityDefinition | undefined): number {
  if (ability === undefined) return 0;
  const state = source.toState();
  return evaluateStarTalentMagic({
    actor: state,
    abilityId: ability.id,
    ability,
    friendlyDonghaiPathMemberCount: battle.unitsOn(source.side)
      .filter(unit => unit.kind === "hero" && unit.toState().sectId === "donghai_longgong" && unit.toState().pathId === state.pathId).length,
    dragonAbyssStackCountThisRound: source.starTalentBattle.dragonTidalStarTalentStacks ?? 0,
  }).damage.fixedDamageBonusBps;
}

export function actionTriggeredStarTalent(
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
): boolean {
  return collector.events.some((event) => (
    event.type === "ChanceRolled"
      && event.actionId === actionId
      && event.sourceId === sourceId
      && event.success === true
      && (event.checkId === "star-talent.7701.extra-target"
        || event.checkId === "star-talent.9169.star-trigger")
  ));
}

export function applyStarTalentMagicAfterAction(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: readonly BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const battleState = actor.starTalentBattle;
  const actionMagicEvents = collector.events.filter((event): event is Extract<BattleEvent, { type: "DamageApplied" }> => (
    event.type === "DamageApplied"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.damageKind === "magic"
  ));
  const actionDamage = collector.events.filter((event): event is Extract<BattleEvent, { type: "DamageApplied" }> => (
    event.type === "DamageApplied"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.damageKind === "magic"
      && event.amount > 0
  ));
  const primary = targets[0];
  const starTalentTriggered = actionTriggeredStarTalent(collector, actionId, actor.id);
  const starTalent9169Triggered = collector.events.some((event) => (
    event.type === "ChanceRolled"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.checkId === "star-talent.9169.star-trigger"
      && event.success
  ));
  const defeatedByAction = (target: BattleUnit) => {
    const targetId = target.id;
    const lethalOrDowned = actionMagicEvents.some((event) => (
      event.targetId === targetId
        && (event.hpAfter === 0
          || ["life-guard", "last-stand", "sword-guardian", "divine-blessing"].includes(event.trigger ?? ""))
    ));
    if (lethalOrDowned) return true;
    return collector.events.some((event) => {
      if (!("targetId" in event) || event.targetId !== targetId
        || !starEventBelongsToAction(event, collector, actionId)) return false;
      if (event.type === "HeroDowned" || event.type === "NascentSpiritDowned" || event.type === "SystemDowned"
        || event.type === "SummonGhosted" || event.type === "SummonExited" || event.type === "UnitExited"
        || event.type === "HeroRevived" || event.type === "NascentSpiritRevived"
        || event.type === "SummonRevived" || event.type === "SummonDivineRevived") {
        return true;
      }
      if (event.type === "StatusApplied" && (event.statusId === "unyielding" || event.statusId === "setImmortalityPhase")) {
        return true;
      }
      return event.type === "ChanceRolled"
        && event.success
        && ["equipment.divine-rescue", "summon.life-saving", "summon.imposing-presence", "tower.devout-revive"].includes(event.checkId);
    });
  };
  const targetWasDefeated = ability.sectId === "donghai_longgong"
    ? targets.some(defeatedByAction)
    : primary !== undefined && defeatedByAction(primary);
  // The Shuanglong combo is rolled before the first hit. If that hit left nobody to strike again, no combo happened,
  // so it does not block the extra cast after a knockout (9166).
  const doubleDragonCombo = collector.events.some((event) => (
    event.type === "ChanceRolled"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.checkId === "star-talent.9163.spell-combo"
      && event.success
  )) && (targets.some((target) => target.isTargetable()) || collector.events.some((event) => (
    event.type === "DamageApplied"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.trigger === "magic-combo"
  )));
  const actionCritical = actionDamage.some((event) => event.critical === true);
  const actorState = actor.toState();
  const friendlyOutputSectCount = friendlyOutputSectCountFor(battle, actor.side);
  const friendlyWindLightningPathMemberCount = battle.unitsOn(actor.side).filter((unit) => {
    const state = unit.toState();
    return state.kind === "hero"
      && state.sectId === "lingxiao_tiangong"
      && state.pathId === actorState.pathId;
  }).length;
  const evaluation = evaluateStarTalentMagic({
    actor: actorState,
    talentIds: actorState.starTalentIds,
    pageId: actorState.starTalentPageId,
    abilityId: ability.id,
    ability,
    target: primary?.toState(),
    isPrimaryTarget: primary !== undefined,
    allies: battle.unitsOn(actor.side).map((unit) => unit.toState()),
    isMonsterBattle: battle.mode === "pve",
    roundNumber: battle.round,
    starTalentTriggered,
    starTalent9169Triggered,
    targetWasDefeated,
    isCritical: actionCritical,
    actorHasPaintDragonEye: (battleState.paintDragonEyeUntilRound ?? 0) >= battle.round,
    donghaiTidalPierceDamageStacks: battleState.donghaiTidalPierceDamageStacks ?? 0,
    donghaiThunderHammerStarTriggerUsesRemaining: battleState.donghaiThunderHammerStarTriggerUsesRemaining ?? 0,
    mowangGroupNonCriticalStacks: battleState.mowangGroupNonCriticalStacks ?? 0,
    mowangPoisonKillDamageStacks: battleState.mowangPoisonKillDamageStacks ?? 0,
    eventAlreadyTriggeredThisRound: collector.events.some((event) => (
      event.type === "ChanceRolled"
        && event.round === battle.round
        && event.sourceId === actor.id
        && event.checkId === "star-talent.11453.pursuit"
    )),
    actorHasDragonHeart: (battleState.dragonHeartUntilRound ?? 0) >= battle.round,
    dragonAbyssTalentAttackBonusFlat: battleState.dragonAbyssTalentAttackBonusFlat ?? 0,
    dragonAbyssStackCountThisRound: battleState.dragonTidalStarTalentStacks ?? 0,
    friendlyOutputSectCount,
    friendlyWindLightningPathMemberCount,
    targetHasFlameSoul: primary?.statuses.some((status) => status.statusId === "flameSoul" && status.sourceId === actor.id),
    flameSoulStacks: primary?.statuses.find((status): status is Extract<StatusInstance, { statusId: "thunderSoul" | "flameSoul" }> => (
      status.statusId === "flameSoul" && status.sourceId === actor.id
    ))?.stacks,
    friendlyDonghaiPathMemberCount: battle.unitsOn(actor.side).filter((unit) => {
      const state = unit.toState();
      return state.kind === "hero"
        && state.sectId === "donghai_longgong"
        && state.pathId === actorState.pathId;
    }).length,
    starTalent9163ComboTriggered: doubleDragonCombo,
  });

  const applyFlameSoulHook = (target: BattleUnit, hook: ReturnType<typeof evaluateStarTalentMagic>["hooks"][number]): void => {
    if (hook.event !== "tianhuo-add-flame-soul" && hook.event !== "tianhuo-primary-add-flame-soul") return;
    if (!target.isActive()) return;
    applyStatus(battle, collector, actionId, actor.id, target, flameSoulEffect(actor), random, rules, ability);
  };

  const applyRandomDirectSplash = (amount: number, excluded: readonly BattleUnit[]): void => {
    if (amount <= 0) return;
    const candidates = battle.unitsOn(oppositeSide(actor.side))
      .filter((target) => canSelectEnemy(actor, target, ability) && !excluded.includes(target));
    for (let index = 0; index < 2 && candidates.length > 0; index += 1) {
      const rollBps = readRoll(random, {
        round: battle.round,
        actionId,
        sourceId: actor.id,
        targetId: actor.id,
        checkId: "star-burst",
        hitIndex: index + 1,
      });
      const selectedIndex = Math.min(candidates.length - 1, Math.floor(rollBps * candidates.length / BASIS_POINTS));
      const [target] = candidates.splice(selectedIndex, 1);
      if (target === undefined) continue;
      applyDamage(battle, collector, {
        actionId,
        sourceId: actor.id,
        targetId: target.id,
        damageKind: "direct",
        basePower: amount,
        trigger: "equipment-splash",
        // The extra star burst hit borrows the equipment-splash trigger but still belongs to this action, so it is active damage.
        damageOrigin: "active",
        hitIndex: index + 1,
      }, random, rules);
    }
  };

  const isWindLightningAction = actorState.sectId === "lingxiao_tiangong"
    && (ability.id === "sect_lingxiao_tiangong_wind_lightning_wind_call"
      || ability.id === "sect_lingxiao_tiangong_wind_lightning_sky_arc");
  if (actorState.sectId === "lingxiao_tiangong") {
    // Orange light II records "uses", so it increments after a Tianhuo action completes;
    // the current damage entry already used the pre-increment count for the first-three-uses damage bonus.
    if (ability.id === "sect_lingxiao_tiangong_wind_lightning_sky_arc"
      && evaluation.rules.some((rule) => starTalentEffectId(rule.nativeTalentId) === 11463 || starTalentEffectId(rule.nativeTalentId) === 11450)) {
      battleState.windLightningTianhuoUsesThisBattle = (battleState.windLightningTianhuoUsesThisBattle ?? 0) + 1;
    }

    // Zidian II is treated as "added after use": this damage reads the old stack count, and one stack is added after the action,
    // refreshing the three-round window to three rounds after the current one.
    if (ability.id === "sect_lingxiao_tiangong_wind_lightning_sky_arc"
      && evaluation.hooks.some((hook) => hook.event === "tianhuo-damage-stack")) {
      battleState.windLightningTianhuoDamageStacks = Math.min(
        3,
        Math.max(0, battleState.windLightningTianhuoDamageStacks ?? 0) + 1,
      );
      battleState.windLightningTianhuoDamageUntilRound = battle.round + 3;
    }

    if (hasMagicStarTalent(actor, 11465)) {
      if (isWindLightningAction) {
        battleState.windLightningKillsSinceGrant = (battleState.windLightningKillsSinceGrant ?? 0)
          + new Set(actionMagicEvents.filter((event) => event.hpAfter === 0).map((event) => event.targetId)).size;
      }
      // The double-damage roll already happened at the damage entry; win or lose, using Jifeng Lei removes it.
      if (ability.id === "sect_lingxiao_tiangong_wind_lightning_wind_call") battleState.windLightningStateActive = undefined;
    }
    if (ability.id === "sect_lingxiao_tiangong_wind_lightning_sky_arc" && hasMagicStarTalent(actor, 11442)
      && starTalentRoll(battle, collector, random, actionId, actor.id, actor.id, 11442, "thunderclap", 2_500)) {
      battleState.windLightningThunderclap = true;
    }
    if (ability.id === "sect_lingxiao_tiangong_wind_lightning_wind_call"
      && (battleState.windLightningThunderclap || actor.hasStatus("starGale"))) {
      battleState.windLightningThunderclap = undefined;
      const originalDamage = actionMagicEvents.find((event) => event.targetId === primary?.id);
      if (originalDamage !== undefined) applyRandomDirectSplash(originalDamage.amount, targets);
    }
  }

  if (actorState.sectId === "lingxiao_tiangong") {
    // Fengleipo Zidian I: after Jifeng Lei knocks out the main target, splash this damage result unchanged to two random targets.
    if (ability.id === "sect_lingxiao_tiangong_wind_lightning_wind_call"
      && targetWasDefeated
      && evaluation.hooks.some((hook) => hook.event === "wind-call-defeat-splash")) {
      const originalDamage = actionDamage.find((event) => event.targetId === primary?.id);
      if (originalDamage !== undefined) applyRandomDirectSplash(originalDamage.amount, targets);
    }

    // The Yanpo status is only applied by Fenglei itself; each hit target consumes the status hook once.
    for (const target of targets) {
      if (!actionMagicEvents.some((event) => event.targetId === target.id)) continue;
      const targetWasDefeatedForAction = actionMagicEvents.some((event) => event.targetId === target.id && event.hpAfter === 0);
      const targetEvaluation = evaluateStarTalentMagic({
        actor: actorState,
        talentIds: actorState.starTalentIds,
        pageId: actorState.starTalentPageId,
        abilityId: ability.id,
        ability,
        target: target.toState(),
        isPrimaryTarget: target === primary,
        allies: battle.unitsOn(actor.side).map((unit) => unit.toState()),
        isMonsterBattle: battle.mode === "pve",
        roundNumber: battle.round,
        targetWasDefeated: targetWasDefeatedForAction,
        friendlyOutputSectCount,
        friendlyWindLightningPathMemberCount,
        targetHasFlameSoul: target.statuses.some((status) => status.statusId === "flameSoul" && status.sourceId === actor.id),
        flameSoulStacks: target.statuses.find((status): status is Extract<StatusInstance, { statusId: "thunderSoul" | "flameSoul" }> => (
          status.statusId === "flameSoul" && status.sourceId === actor.id
        ))?.stacks,
        roll: (checkId, chanceBps) => starTalentRoll(battle, collector, random, actionId, actor.id, target.id,
          Number(checkId.split(".")[1]), checkId.split(".").slice(2).join("."), chanceBps),
      });
      for (const hook of targetEvaluation.hooks) applyFlameSoulHook(target, hook);
    }

    // Biyou II: when the first Duopo Zhou attack does not knock out the target, roll a 25% pursuit at most once per round.
    // The pursuit reuses Duopo Zhou's existing 320 base spell damage; this only adds one action segment and does not call
    // applyStarTalentMagicAfterAction again, so the pursuit cannot trigger 11453 itself.
    const pursuitHook = evaluation.hooks.find((hook) => hook.event === "soul-seizing-curse-pursuit-after-nonkill");
    if (ability.id === "soul_lingxiao_tiangong_soul-seizing-curse"
      && pursuitHook !== undefined
      && primary !== undefined
      && primary.isTargetable()
      && actionMagicEvents.some((event) => event.targetId === primary.id)
      && !targetWasDefeated
      && starTalentRoll(
        battle,
        collector,
        random,
        actionId,
        actor.id,
        primary.id,
        11453,
        "pursuit",
        pursuitHook.chanceBps ?? 2_500,
      )) {
      applyDamage(battle, collector, {
        actionId,
        sourceId: actor.id,
        targetId: primary.id,
        damageKind: "magic",
        element: ability.element,
        basePower: 320,
        targetCount: 1,
        isPrimaryTarget: true,
        abilityId: ability.id,
        trigger: "pursuit",
      }, random, rules);
    }
    return;
  }

  if (actorState.sectId === "mowang_shan") {
    applyMowangStarTalentAfterAction(battle, collector, actionId, actor, ability, targets, random, rules);
    return;
  }

  if (actorState.sectId === "donghai_longgong") {
    const isDonghaiSoulFormula = ability.soulFormula === true;

    // Qianlong Biyou III: using any Donghai soul formula opens a three-cast window, each cast in it consumes one;
    // using a soul formula again resets it to three.
    const thunderHammerWindowHook = evaluation.hooks.find((hook) => (
      hook.event === "activate-thunder-hammer-star-trigger-window"
    ));
    if (isDonghaiSoulFormula && thunderHammerWindowHook !== undefined) {
      battleState.donghaiThunderHammerStarTriggerUsesRemaining = Math.max(
        0,
        thunderHammerWindowHook.maxStacks ?? 3,
      );
    } else if (ability.tags.includes("spell")) {
      battleState.donghaiThunderHammerStarTriggerUsesRemaining = Math.max(
        0,
        (battleState.donghaiThunderHammerStarTriggerUsesRemaining ?? 0) - 1,
      );
    }

    const nextTrigger = evaluation.hooks.find(hook => hook.event === "next-star-talent-trigger-chance");
    if (nextTrigger?.amountBps !== undefined) {
      battleState.donghaiNextStarTalentTriggerBonusBps = nextTrigger.amountBps;
    }

    const isDoubleDragon = ability.id === "sect_donghai_longgong_tidal_wave_piercing_wave"
      || ability.id === "sect_donghai_longgong_deep_current_piercing_wave";
    if (isDoubleDragon
      && evaluation.rules.some((rule) => starTalentEffectId(rule.nativeTalentId) === 11608)) {
      battleState.donghaiTidalPierceDamageStacks = Math.min(
        5,
        Math.max(0, battleState.donghaiTidalPierceDamageStacks ?? 0) + 1,
      );
    }

    if (isDoubleDragon && hasMagicStarTalent(actor, 9195)) {
      for (const target of targets) {
        if (target.isExited() || !defeatedByAction(target)) continue;
        give(collector, actionId, target, { statusId: "manaCorrosion", sourceId: actor.id, sourceSkillId: ability.id,
          remainingRounds: MANA_CORROSION_ROUNDS });
      }
    }
    if (isDonghaiSoulFormula && hasMagicStarTalent(actor, 9152, 9109)) {
      battleState.donghaiSoulSurgeUntilRound = battle.round + 3;
    }
    if (hasMagicStarTalent(actor, 9156, 9127) && ability.tags.includes("spell") && ability.maximumTargets > 1
      && (targetWasDefeated || starTalentTriggered)) {
      battleState.donghaiGatheringRainStacks = Math.min(30, (battleState.donghaiGatheringRainStacks ?? 0) + 1);
    }

    // The extra Shuanglong of Biyou I must be a real effect; it does not re-enter after-action, so it cannot trigger itself recursively.
    const extraDoubleDragonHook = evaluation.hooks.find((hook) => hook.event === "piercing-wave-after-kill");
    const extraDoubleDragonReady = extraDoubleDragonHook !== undefined
      && targetWasDefeated
      && (battleState.donghaiDoubleDragonExtraCooldownUntilRound ?? 0) < battle.round
      && !doubleDragonCombo;
    if (extraDoubleDragonReady) {
      const extraTarget = battle.unitsOn(oppositeSide(actor.side)).find(target => canSelectEnemy(actor, target, ability));
      const extraAbility = getAbility("sect_donghai_longgong_tidal_wave_piercing_wave");
      if (extraTarget !== undefined && extraAbility.effect !== undefined) {
        applyEffect(
          battle,
          collector,
          actionId,
          actor.id,
          extraAbility.effect,
          [extraTarget],
          random,
          rules,
          extraAbility,
          undefined,
          undefined,
          1,
        );
        const sameTalentCount = battle.unitsOn(actor.side).filter((unit) => (
          unit.kind === "hero" && unit.toState().starTalentIds?.some(id => starTalentEffectId(id) === 9166) === true
        )).length;
        const interval = Math.max(0, extraDoubleDragonHook.intervalRounds ?? 3)
          + Math.max(0, sameTalentCount - 1) * 2;
        battleState.donghaiDoubleDragonExtraCooldownUntilRound = battle.round + interval;
      }
    }

    // Hualong Dianjing is a one-shot cross-round field; the added Shenglong reuses the real skill effect of the Nuhai path.
    const paintDragonEyeActive = (battleState.paintDragonEyeUntilRound ?? 0) >= battle.round;
    const isDonghaiGroupSpell = ability.targetSide === "enemy"
      && ability.maximumTargets > 1
      && ability.tags.includes("spell");
    const paintDragonEyeNode = evaluation.rules.some((rule) => starTalentEffectId(rule.nativeTalentId) === 11609 || starTalentEffectId(rule.nativeTalentId) === 11619);
    if (paintDragonEyeActive && paintDragonEyeNode && isDonghaiGroupSpell && primary?.isTargetable()) {
      const extraAscension = getAbility("sect_donghai_longgong_deep_current_swift_dragon");
      if (extraAscension.effect !== undefined) {
        applyEffect(
          battle,
          collector,
          actionId,
          actor.id,
          extraAscension.effect,
          [primary],
          random,
          rules,
          extraAscension,
          undefined,
          undefined,
          1,
        );
        if (primary.mp * 2 < primary.baseStats.maxMp) {
          battleState.paintDragonEyeIntervalRounds = Math.max(
            1,
            (battleState.paintDragonEyeIntervalRounds ?? 4) - 1,
          );
        }
        battleState.paintDragonEyeUntilRound = battle.round - 1;
      }
    }
  }

  for (const hook of evaluation.hooks) {
    if (hook.event === "gain-dragon-heart" && actor.isActive()) {
      // Longxin is a star talent cross-round field and does not fake an unregistered StatusInstance; repeat triggers in the same round only refresh the duration.
      const duration = Math.max(1, hook.remainingRounds ?? 4);
      battleState.dragonHeartUntilRound = Math.max(
        battleState.dragonHeartUntilRound ?? 0,
        battle.round + duration - 1,
      );
      continue;
    }

    if (hook.event === "dragon-abyss-star-talent-attack-stack") {
      const skillLevel = unitSkillLevel(actor, ability.id);
      const current = Math.max(0, Math.min(skillLevel, battleState.dragonAbyssTalentAttackBonusFlat ?? 0));
      const amount = Math.max(0, hook.amount ?? 0);
      battleState.dragonAbyssTalentAttackBonusFlat = Math.min(skillLevel, current + amount);
      continue;
    }

    if (hook.event === "qianlong-star-power-trigger-count") {
      battleState.donghaiStarPowerTriggerCount = (battleState.donghaiStarPowerTriggerCount ?? 0) + 1;
      continue;
    }

    if (hook.event === "tidal-wave-star-talent-stack") {
      // Orange light III adds at most one stack per round; kept across rounds until battle end.
      if (battleState.dragonTidalStarTalentStackRound === battle.round) continue;
      const maxStacks = Math.max(0, hook.maxStacks ?? 10);
      battleState.dragonTidalStarTalentStacks = Math.min(
        maxStacks,
        Math.max(0, battleState.dragonTidalStarTalentStacks ?? 0) + 1,
      );
      battleState.dragonTidalStarTalentStackRound = battle.round;
      continue;
    }

    if (hook.event === "dragon-abyss-plus-two-rounds") {
      const current = actor.statuses.find((status): status is Extract<StatusInstance, { statusId: "dragonAbyss" }> => (
        status.statusId === "dragonAbyss"
      ));
      if (current === undefined) continue;
      const next = {
        ...current,
        remainingRounds: current.remainingRounds + Math.max(0, hook.amount ?? 0),
      };
      actor.applyStatusInstance(next);
      collector.emit({
        type: "StatusApplied",
        actionId,
        sourceId: actor.id,
        targetId: actor.id,
        statusId: next.statusId,
        sourceSkillId: next.sourceSkillId,
        remainingRounds: next.remainingRounds,
        amount: next.magicAttackBonusBps,
      });
    }
  }
}

/**
 * Post-action handling of Mowang Shan star talents consumes existing round events:
 * magic poison, immediate poison damage, rage gain, gaining/extending Rongyi, and the lifecycle of existing statuses.
 * The four Rongyi magnitudes are declared in the magic module as WEGO settings; the boundary of what the text confirms stays in that module.
 */
function applyMowangStarTalentAfterAction(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: readonly BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const actorState = actor.toState();
  const actorHasMowangWill = actor.hasStatus("mowangWill");
  const actionMagicEvents = collector.events.filter((event): event is Extract<BattleEvent, { type: "DamageApplied" }> => (
    event.type === "DamageApplied"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.damageKind === "magic"
  ));
  const actionAffectedTargets = new Set<UnitId>([
    ...actionMagicEvents.map((event) => event.targetId),
    ...collector.events
      .filter((event): event is Extract<BattleEvent, { type: "DamageEvaded" }> => (
        event.type === "DamageEvaded"
          && event.actionId === actionId
          && event.sourceId === actor.id
          && event.damageKind === "magic"
      ))
      .map((event) => event.targetId),
  ]);
  const primary = targets[0];
  const actionCritical = actionMagicEvents.some((event) => event.critical === true);
  const friendlyMowangPathMemberCount = battle.unitsOn(actor.side).filter((unit) => {
    const state = unit.toState();
    return state.kind === "hero" && state.sectId === "mowang_shan" && state.pathId === actorState.pathId;
  }).length;
  const isMowangGroupSpell = ability.targetSide === "enemy"
    && ability.maximumTargets > 1
    && ability.tags.includes("spell");
  const hasMowangNonCriticalTalent = friendlyMowangPathMemberCount === 1
    && isMowangGroupSpell
    && actorState.starTalentIds?.some((talentId) => starTalentEffectId(talentId) === 9461 || starTalentEffectId(talentId) === 9474) === true;
  if (hasMowangNonCriticalTalent) {
    const actionTargetCritical = new Map<UnitId, boolean>();
    for (const event of actionMagicEvents) {
      const previous = actionTargetCritical.get(event.targetId) ?? false;
      actionTargetCritical.set(event.targetId, previous || event.critical === true);
    }
    const targetResults = [...actionTargetCritical.values()];
    const allGroupTargetsCritical = targetResults.length > 0 && targetResults.every(Boolean);
    const nonCriticalCount = targetResults.filter((critical) => !critical).length;
    if (allGroupTargetsCritical) {
      actor.starTalentBattle.mowangGroupNonCriticalStacks = 0;
      actor.starTalentBattle.mowangGroupNonCriticalCapRound = undefined;
    } else if (nonCriticalCount > 0) {
      const next = Math.min(
        30,
        Math.max(0, actor.starTalentBattle.mowangGroupNonCriticalStacks ?? 0) + nonCriticalCount,
      );
      actor.starTalentBattle.mowangGroupNonCriticalStacks = next;
      if (next >= 30 && actor.starTalentBattle.mowangGroupNonCriticalCapRound === undefined) {
        actor.starTalentBattle.mowangGroupNonCriticalCapRound = battle.round;
      }
    }
  }
  const existingRoll = (targetId: UnitId, checkId: string): boolean | undefined => {
    const event = collector.events.find((candidate) => (
      candidate.type === "ChanceRolled"
        && candidate.actionId === actionId
        && candidate.sourceId === actor.id
        && candidate.targetId === targetId
        && candidate.checkId === checkId
    ));
    return event?.type === "ChanceRolled" ? event.success : undefined;
  };
  const rollAfterAction = (targetId: UnitId, checkId: string, probabilityBps: number): boolean => {
    const previous = existingRoll(targetId, checkId);
    if (previous !== undefined) return previous;
    const match = /^star-talent\.(\d+)\.(.+)$/.exec(checkId);
    if (match === null) return false;
    return starTalentRoll(battle, collector, random, actionId, actor.id, targetId,
      Number(match[1]), match[2]!, probabilityBps);
  };
  const firstHitIndex = collector.events.indexOf(actionMagicEvents[0]!);
  const targetWasRevivedThisRound = (targetId: UnitId): boolean => collector.events.slice(0, Math.max(0, firstHitIndex)).some((event) => (
    (event.type === "HeroRevived" || event.type === "NascentSpiritRevived"
      || event.type === "SummonRevived" || event.type === "SummonDivineRevived")
      && event.targetId === targetId
  ));
  const targetDodged = (targetId: UnitId): boolean => collector.events.some((event) => (
    event.type === "DamageEvaded" && event.actionId === actionId && event.sourceId === actor.id && event.targetId === targetId
  ));
  const magicPoisonOf = (target: BattleUnit) => target.statuses.find((status): status is Extract<StatusInstance, { statusId: "poison" }> => (
    status.statusId === "poison" && status.poisonKind === "magic"
  ));
  const magicPoisonAppliedThisAction = (target: BattleUnit): boolean => (
    collector.events.some((event) => (
      event.type === "StatusApplied"
        && event.actionId === actionId
        && event.sourceId === actor.id
        && event.targetId === target.id
        && event.statusId === "poison"
    )) && magicPoisonOf(target) !== undefined
  );
  // Lanyu III: own magic poison damage +10%; brown crystal: poison added by Kuangsha Dushi another +50%.
  const poisonDamageBonusBps = (hasMagicStarTalent(actor, 11907, 9494) ? 1_000 : 0)
    + (ability.id === "sect_mowang_shan_red_flame_red_surge" && hasMagicStarTalent(actor, 9416) ? 5_000 : 0);
  const applyMagicPoisonDamageBonus = (target: BattleUnit): void => {
    const current = magicPoisonOf(target);
    if (current === undefined || poisonDamageBonusBps === 0) return;
    const boosted = { ...current, damage: Math.floor(current.damage * (BASIS_POINTS + poisonDamageBonusBps) / BASIS_POINTS) };
    // StatusBook stacks magic poison when written; first remove the entry just applied, then update that same
    // status, so the bonus is not multiplied again on every resolution or every target.
    target.removeStatuses((status) => status.statusId === "poison" && status.poisonKind === "magic", 1);
    target.applyStatusInstance(boosted);
    collector.emit({
      type: "StatusApplied",
      actionId,
      sourceId: actor.id,
      targetId: target.id,
      statusId: "poison",
      poisonKind: boosted.poisonKind,
      sourceSkillId: boosted.sourceSkillId,
      remainingRounds: boosted.remainingRounds,
      amount: boosted.damage,
      stacks: boosted.stacks,
    });
  };
  const extendStatus = (...statusIds: StatusInstance["statusId"][]): void => {
    const current = actor.statuses.find((status) => statusIds.includes(status.statusId));
    if (current === undefined) return;
    const next = { ...current, remainingRounds: current.remainingRounds + 1 };
    actor.applyStatusInstance(next);
    collector.emit({
      type: "StatusApplied",
      actionId,
      sourceId: actor.id,
      targetId: actor.id,
      statusId: next.statusId,
      sourceSkillId: next.sourceSkillId,
      remainingRounds: next.remainingRounds,
    });
  };
  const battleState = actor.starTalentBattle;
  if (battleState.mowangRageThisRound?.round !== battle.round) battleState.mowangRageThisRound = undefined;
  const rageThisRound = () => battleState.mowangRageThisRound ??= { round: battle.round };
  const poisonedHits = battleState.mowangPoisonedHits?.actionId === actionId ? battleState.mowangPoisonedHits.targetIds : [];
  let criticalWillExtended = false;

  for (const target of targets) {
    if (!actionAffectedTargets.has(target.id)) continue;
    const targetWasDefeated = actionMagicEvents.some((event) => event.targetId === target.id && event.hpAfter === 0);
    const evaluate = (extra: Partial<Parameters<typeof evaluateStarTalentMagic>[0]>) => evaluateStarTalentMagic({
      actor: actorState,
      talentIds: actorState.starTalentIds,
      pageId: actorState.starTalentPageId,
      abilityId: ability.id,
      ability,
      target: target.toState(),
      isPrimaryTarget: target === primary,
      isMonsterBattle: battle.mode === "pve",
      targetWasDefeated,
      targetWasRevivedThisRound: targetWasRevivedThisRound(target.id),
      targetHasMagicPoison: poisonedHits.includes(target.id),
      friendlyMowangPathMemberCount,
      isCritical: actionCritical,
      roll: (checkId, probabilityBps) => rollAfterAction(target.id, checkId, probabilityBps),
      ...extra,
    });

    // First apply magic poison and compute poison damage, then handle rage gain and immediate resolution.
    for (const hook of evaluate({ targetDodged: targetDodged(target.id) }).hooks) {
      if (hook.kind !== "apply-status" || hook.statusId !== "poison" || !target.isActive()) continue;
      applyStatus(battle, collector, actionId, actor.id, target, {
        kind: "status",
        statusId: "poison",
        remainingRounds: hook.remainingRounds ?? 3,
        amount: 240,
        poisonKind: "magic",
        ...(hook.chanceBps === undefined ? {} : { chanceBps: hook.chanceBps }),
      }, random, rules, ability);
    }
    const poisonApplied = magicPoisonAppliedThisAction(target);
    if (poisonApplied) applyMagicPoisonDamageBonus(target);

    let poisonTicked = false;
    for (const hook of evaluate({
      actorAppliedMagicPoison: poisonApplied,
      poisonAppliedRageGainedThisRound: battleState.mowangRageThisRound?.poisonApplied === true,
      poisonedHitRageGainedThisRound: battleState.mowangRageThisRound?.poisonedHit === true,
    }).hooks) {
      switch (hook.event) {
        case "mowang-will-after-critical":
          if (!criticalWillExtended) extendStatus("mowangWill");
          criticalWillExtended = true;
          break;
        case "flying-sand-kill-extends-mowang-state":
          extendStatus("mowangWill", "fiendForm");
          break;
        case "poison-kill-damage-stack":
          battleState.mowangPoisonKillDamageStacks = Math.min(4, (battleState.mowangPoisonKillDamageStacks ?? 0) + 1);
          break;
        case "self-magic-poison-plus-five-rage":
          if (battleState.mowangRageThisRound?.poisonApplied) break;
          rageThisRound().poisonApplied = true;
          gainRage(collector, actor, actor.id, hook.amount ?? 5, actionId);
          break;
        case "kill-plus-five-rage":
          if ((battleState.mowangRageThisRound?.kills ?? 0) >= 2) break;
          rageThisRound().kills = (battleState.mowangRageThisRound?.kills ?? 0) + 1;
          gainRage(collector, actor, actor.id, hook.amount ?? 5, actionId);
          break;
        case "magic-poison-target-plus-five-rage":
          rageThisRound().poisonedHit = true;
          gainRage(collector, actor, actor.id, hook.amount ?? 5, actionId);
          break;
        case "revived-target-plus-five-rage":
          if (battleState.mowangRageThisRound?.revived) break;
          rageThisRound().revived = true;
          gainRage(collector, actor, actor.id, hook.amount ?? 5, actionId);
          break;
        case "new-magic-poison-immediate-tick":
        case "poison-target-skill-immediate-tick": {
          const poison = magicPoisonOf(target);
          if (poison === undefined || poisonTicked) break;
          poisonTicked = true;
          applyDamage(battle, collector, {
            actionId,
            sourceId: actor.id,
            targetId: target.id,
            damageKind: "poison",
            basePower: poisonTickDamage(poison, target),
            injuryBps: poison.injuryBps,
            recordSpellMark: false,
            trigger: "poison-detonation",
            damageOrigin: "passive",
          }, random, rules);
          break;
        }
      }
    }
  }

  // Chixiao III: after knocking out a target, 50% chance to gain Moshen Futi for 3 rounds, extended by 1 round if already present; at most once per action.
  if (hasMagicStarTalent(actor, 9451, 9431) && actor.isActive() && actionMagicEvents.some((event) => event.hpAfter === 0)
    && starTalentRoll(battle, collector, random, actionId, actor.id, actor.id, 9431, "fiend-form", 5_000)) {
    if (actor.hasStatus("fiendForm")) extendStatus("fiendForm");
    else gainFiendForm(collector, actionId, actor);
  }
  if ((ability.id === "soul_mowang_shan_sky-collapse-earth-rend" || ability.id === "soul_mowang_shan_starfire-spreads")
    && hasMagicStarTalent(actor, 9443, 9423) && actor.isActive()) {
    gainFiendForm(collector, actionId, actor);
  }
  if (ability.id === "sect_mowang_shan_eruption_flying_sand" && actor.hasStatus("sandWill")) {
    emitStatusRemovals(collector, actionId, actor.id, actor.id, actor.removeStatuses((status) => status.statusId === "sandWill"));
  }

  const actorEvaluation = evaluateStarTalentMagic({
    actor: actor.toState(),
    talentIds: actorState.starTalentIds,
    pageId: actorState.starTalentPageId,
    abilityId: ability.id,
    ability,
    target: primary?.toState(),
    isMonsterBattle: battle.mode === "pve",
    friendlyMowangPathMemberCount,
  });
  const soulMowangWillHook = actorEvaluation.hooks.find((hook) => (
    hook.event === "soul-group-skill-gains-mowang-will"
  ));
  if (soulMowangWillHook !== undefined) {
    // Rongyi gained from a soul formula refreshes to the text's 3 rounds; the four values use the same WEGO settings.
    applyMowangWillHook(battle, collector, actionId, actor, soulMowangWillHook, random, rules);
  }
  const boneFlameTemplate = actor.statuses.find((status): status is Extract<StatusInstance, { statusId: "boneFlame" }> => (
    status.statusId === "boneFlame"
  ));
  const applyBoneFlameTalentStatus = (target: BattleUnit, remainingRounds: number): void => {
    if (!target.isActive()) return;
    applyStatus(
      battle,
      collector,
      actionId,
      actor.id,
      target,
      {
        kind: "status",
        statusId: "boneFlame",
        remainingRounds,
        poisonChanceBps: boneFlameTemplate?.poisonChanceBps ?? 3_000,
        poisonRemainingRounds: boneFlameTemplate?.poisonRemainingRounds ?? 4,
        poisonDamage: boneFlameTemplate?.poisonDamage ?? 240,
      },
      random,
      rules,
      ability,
    );
  };
  if (ability.id === "soul_mowang_shan_bone-burning-flame"
    && hasMagicStarTalent(actor, 11901, 11911)) {
    const anotherMage = battle.unitsOn(actor.side)
      .filter((unit) => unit.id !== actor.id && unit.kind === "hero" && unit.isActive())
      .filter((unit) => unit.toState().role === "spell")
      .sort((left, right) => left.id.localeCompare(right.id))[0];
    if (anotherMage !== undefined) applyBoneFlameTalentStatus(anotherMage, 2);
  }
  // Using a divine skill enters Shigu Lieyan; when a sect skill is absorbed or dodged there is a separate 30% chance to enter.
  if (isRageAbilityId(ability.id) && hasMagicStarTalent(actor, 11913)
    || ability.id.startsWith("sect_") && hasMagicStarTalent(actor, 9490, 9415)
      && collector.events.some((event) => (event.type === "DamageAbsorbed" || event.type === "DamageEvaded")
        && event.actionId === actionId && event.sourceId === actor.id)
      && starTalentRoll(battle, collector, random, actionId, actor.id, actor.id, 9415, "bone-flame", 3_000)) {
    applyBoneFlameTalentStatus(actor, 3);
  }
}

/** Nuyan grants Moshen Futi for 3 rounds; mutually exclusive with nascent spirit Nuyi, the later one overrides the earlier. */
function gainFiendForm(collector: EventCollector, actionId: string, actor: BattleUnit): void {
  emitStatusRemovals(collector, actionId, actor.id, actor.id, actor.removeStatuses((status) => status.statusId === "mowangWill"));
  give(collector, actionId, actor, { statusId: "fiendForm", sourceId: actor.id, remainingRounds: 3 });
}

/** Yanpo applied by Fenglei itself: Lanyu I makes it 5 rounds, Zidian III caps it at 4 stacks, Chixiao III gives level x 0.6 per stack. */
function flameSoulEffect(actor: BattleUnit): Extract<AbilityEffect, { kind: "status" }> {
  return {
    kind: "status",
    statusId: "flameSoul",
    remainingRounds: hasMagicStarTalent(actor, 11459, 11446) ? 5 : 4,
    stacks: 1,
    damagePerLevel: hasMagicStarTalent(actor, 11444, 8945) ? 0.6 : 0.4,
    maxStacks: hasMagicStarTalent(actor, 11467, 11457) ? 4 : 3,
  };
}

/** Qianlong Biyou I: 40% chance to gain a 15% spell damage bonus; lasts 1 round at battle start, 2 rounds at round end. */
function grantDonghaiSpellSurge(battle: Battle, collector: EventCollector, random: RandomSource, unit: BattleUnit, untilRound: number): void {
  if (!unit.isActive() || !hasMagicStarTalent(unit, 9150, 9107)) return;
  if (starTalentRoll(battle, collector, random, `r${battle.round}-star-talent-${unit.id}`, unit.id, unit.id, 9107, "spell-surge", 4_000)) {
    unit.starTalentBattle.donghaiSpellSurgeUntilRound = untilRound;
  }
}

/** Clears the Zidian II three-round window and the expiry flag of the Fenglei state. */
export function resolveStarTalentMagicAtRoundStart(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (battle.round === 1) {
    resolveMowangStarTalentAtBattleStart(battle, collector, random, rules, battle.units);
    for (const unit of battle.units) grantDonghaiSpellSurge(battle, collector, random, unit, 1);
  }
  for (const unit of battle.units) {
    const sectId = unit.toState().sectId;
    if (sectId === "mowang_shan"
      && (unit.starTalentBattle.mowangGroupNonCriticalCapRound ?? 0) > 0
      && battle.round - (unit.starTalentBattle.mowangGroupNonCriticalCapRound ?? battle.round) >= 3) {
      unit.starTalentBattle.mowangGroupNonCriticalStacks = 0;
      unit.starTalentBattle.mowangGroupNonCriticalCapRound = undefined;
    }
    if (sectId === "donghai_longgong"
      && (unit.starTalentBattle.paintDragonEyeUntilRound ?? 0) < battle.round) {
      unit.starTalentBattle.paintDragonEyeUntilRound = undefined;
    }
    if (sectId !== "lingxiao_tiangong") continue;
    const starTalentBattle = unit.starTalentBattle;
    if ((starTalentBattle.windLightningTianhuoDamageUntilRound ?? 0) < battle.round) {
      starTalentBattle.windLightningTianhuoDamageStacks = 0;
      starTalentBattle.windLightningTianhuoDamageUntilRound = undefined;
    }
  }
}

/**
 * Round-end node of Tiangong Fenglei. The Fenglei state is a battle snapshot field and does not fake a StatusInstance
 * without native status parameters; Yanpo uses the shared status entry, keeping its stack cap and
 * status blocking rules.
 */
export function resolveStarTalentMagicAtRoundEnd(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (battle.round <= 0) return;

  for (const actor of battle.units) {
    const state = actor.toState();
    if (state.sectId === "donghai_longgong") {
      grantDonghaiSpellSurge(battle, collector, random, actor, battle.round + 2);
      const evaluation = evaluateStarTalentMagic({
        actor: state,
        talentIds: state.starTalentIds,
        pageId: state.starTalentPageId,
        abilityId: "",
        atRoundEnd: true,
        actorDownedAtRoundEnd: !actor.isActive(),
        isMonsterBattle: battle.mode === "pve",
        roundNumber: battle.round,
      });
      const paintHook = evaluation.hooks.find((hook) => hook.event === "gain-paint-dragon-eye");
      if (paintHook !== undefined && actor.isActive()) {
        const interval = Math.max(1, actor.starTalentBattle.paintDragonEyeIntervalRounds ?? 4);
        const lastGrantRound = actor.starTalentBattle.paintDragonEyeLastGrantRound ?? 0;
        if (battle.round >= lastGrantRound + interval) {
          actor.starTalentBattle.paintDragonEyeUntilRound = battle.round + 1;
          actor.starTalentBattle.paintDragonEyeLastGrantRound = battle.round;
        }
      }
      continue;
    }
    if (hasMagicStarTalent(actor, 9433) && actor.isActive()) {
      const criticals = collector.events.filter((event) => event.type === "DamageApplied" && event.sourceId === actor.id && event.critical).length;
      if (criticals > 0 && starTalentRoll(battle, collector, random, `r${battle.round}-star-talent-${actor.id}`, actor.id, actor.id,
        9433, "sand-will", Math.min(BASIS_POINTS, criticals * SAND_WILL_CHANCE_PER_CRITICAL_BPS))) {
        give(collector, `r${battle.round}-star-talent-${actor.id}`, actor, { statusId: "sandWill", sourceId: actor.id, remainingRounds: 3 });
      }
    }
    if (state.sectId !== "lingxiao_tiangong") continue;

    const evaluation = evaluateStarTalentMagic({
      actor: state,
      talentIds: state.starTalentIds,
      pageId: state.starTalentPageId,
      abilityId: "",
      atRoundEnd: true,
      actorDownedAtRoundEnd: !actor.isActive(),
      isMonsterBattle: battle.mode === "pve",
      roundNumber: battle.round,
    });

    const windHook = evaluation.hooks.find((hook) => hook.event === "round-end-gain-wind-lightning");
    // Gained once every five rounds at round end; each knockout afterwards shortens the interval by one; not gained while downed, deferred to the next round end.
    if (windHook !== undefined && actor.isActive()
      && battle.round >= (actor.starTalentBattle.windLightningLastGrantRound ?? 0)
        + (windHook.intervalRounds ?? 5) - (actor.starTalentBattle.windLightningKillsSinceGrant ?? 0)) {
      actor.starTalentBattle.windLightningStateActive = true;
      actor.starTalentBattle.windLightningLastGrantRound = battle.round;
      actor.starTalentBattle.windLightningKillsSinceGrant = 0;
    }

    const flameHook = evaluation.hooks.find((hook) => hook.event === "round-end-random-flame-soul");
    if (flameHook === undefined || !actor.isActive()) continue;

    const candidates = battle.unitsOn(oppositeSide(actor.side)).filter(target => canSelectEnemy(actor, target));
    if (candidates.length === 0) continue;
    const nativeTalentId = flameHook.nativeTalentId;
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId: `r${battle.round}-star-talent-${actor.id}`,
      sourceId: actor.id,
      targetId: actor.id,
      checkId: `star-talent.${nativeTalentId}.round-end-target`,
    });
    const selectedIndex = Math.min(candidates.length - 1, Math.floor(rollBps * candidates.length / BASIS_POINTS));
    const target = candidates[selectedIndex];
    if (target === undefined) continue;

    applyStatus(
      battle,
      collector,
      `r${battle.round}-star-talent-${actor.id}`,
      actor.id,
      target,
      flameSoulEffect(actor),
      random,
      rules,
      undefined,
      `star-talent.${nativeTalentId}.round-end-flame-soul`,
    );
  }
}

/**
 * Biyou III (8769) judges "cannot cast" only by the unit's own non-divine spell, control or
 * support skills. Chenxin Dingqi and Jiezhou Shu are existing unseal orders usable under seal, but the text's
 * condition targets casting skills, so these two usable orders do not count as casting ability; and with no candidate
 * casting skill at all, the unit is not falsely judged as "cannot cast".
 */
export function starTalentCannotCast(unit: BattleUnit, battle: Battle): boolean {
  const exemptAbilityIds = new Set(["set_calm_focus", "set_dispel_fangcun"]);
  const candidates: AbilityDefinition[] = [];
  const state = unit.toState();
  const abilityIds = state.kind === "hero" || state.kind === "summon" ? state.abilityIds ?? [] : [];
  for (const abilityId of abilityIds) {
    const ability = getAbility(abilityId);
    // Defend and items still work under seal and do not count as casting.
    if (ability === undefined || isRageAbilityId(ability.id) || exemptAbilityIds.has(ability.id)
      || ability.id === "defend" || ability.tags.includes("item")) {
      continue;
    }
    if (ability.tags.includes("spell") || ability.tags.includes("control") || ability.tags.includes("support")) {
      candidates.push(ability);
    }
  }
  return candidates.length > 0 && candidates.every((ability) => unit.actionSkipReason(ability, battle.round) !== undefined);
}

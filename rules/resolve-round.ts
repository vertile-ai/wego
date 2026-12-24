import { applyStarEntry, concealedOrder, isSwallowed, lurkingOrder, raidOrders, releaseSwallowedOwners, resolveRelief } from "./round/mhxy-divine-star-effects";
import { castTreasure, afterTreasureAction, treasureCleanses } from "./round/treasures";
import { castNativeMove, nativeMoveBlocked } from "./round/native-moves";
import { rollSummonChance } from "./round/summon-skill-effects";
import { hasSoulSkill, SOUL_SKILL } from "./soul-skills";
import { accumulateFormationMorale, activateFormationSkills } from "./formation-skills";
import { getAbility } from "./abilities";
import { fleeSuccessRateBps, lowHpFleeChanceBps } from "./flee";
import { hasStarMoonHpBypass } from "./skill-level";
import { combatItemSlotBlocked } from "./inventory";
import { Battle } from "./battle";
import { buildupAttacks, focusQiManaFreeChanceBps, isHidden, summonManaCost, summonSkillValue } from "./summon-skills";
import { evaluateStarTalentPhysical, shadowFlashEnergyCost } from "./star-talent-physical";
import { starTalentEnergyCost } from "./star-talents";
import { evaluateStarTalentMagic } from "./star-talent-magic";
import { evaluateStarTalentSeal, FANG_HEART_LOSS_SEAL, FANGCUN_BINDING_LIGHT_REPLACEMENT_ABILITY_IDS, FANGCUN_BINDING_LIGHT_REPLACEMENT_COOLDOWN_ROUNDS, hasSealStarSkill, sealStarRageCost, soulTurningEnergyCost, xiuxinManaCost } from "./star-talent-seal";
import { applyLingyueActionState, evaluateStarTalentLingyue, lingyueAbilityKey } from "./star-talent-lingyue";
import { abilityWithSupportStarRage, WULIANG_GALAN_ABILITY_ID } from "./star-talent-support";
import { guiguSkillKey } from "./star-talent-guigu";
import { abilityWithPhoenixReturnRage, effectiveMpCost, effectiveRageCost } from "./rage-cost";
import { getSetAbilityId, getSetEnergyCost } from "./sets";
import { BASIS_POINTS, DEFAULT_COMBAT_RULES } from "./rules";
import { BattleUnit, blockedBySeal, createBattleUnit, HeroUnit, SummonUnit } from "./unit";
import { CHARACTER_SKILL_COOLDOWN_ROUNDS } from "./character-skills";
import { moonWindEnergyCost } from "./ability-availability";
import type {
  AbilityEffect, BattleEvent, BattleOutcome, BattleState, BaseStats, RoundOrder, RoundOrders, RoundResult, SideId, StatusInstance, UnitId, UnitState } from "./types";
import { applyCharacterSkill, applyJinxuanStrategy, characterSkillSkipReason, clearPvpTauntAfterHostileAction, gainRage, recordJinxuanRecall } from "./round/character-skills";
import { applyConsumableEffect } from "./round/consumables";
import { applyBoundActionDamage, resolveFormationAfterAction } from "./round/damage";
import { applyEffect, applySectDamageRecovery, consumeAbilityStatus, scaleSpecialtyCount } from "./round/effects";
import { traitSpecialtySkillBonus } from "./native-character-traits";
import { applyEquipmentSealAfterRage, equipmentPassivesOf, resolveAutomaticSets, resolveReactiveSet } from "./round/equipment";
import { applyGuiguAfterAction, commitGuiguAction, prepareGuiguAction, resolveGuiguRoundStart, resolveGuiguSpell } from "./round/guigu";
import { applyGuwuEnded, applyLingyuePostActionStatuses, ensureLingyueBattleStateOf, lingyueActionSkipReason, lingyueBattleStateOf, queueLingyueSecondOrder, revivesTargets, resolveStarTalentLingyueAtRoundStart } from "./round/lingyue";
import { resolveRoundEnd, resolveRoundStart } from "./round/round-phases";
import { applyStarTalentMingwangAfterAction } from "./round/sect-mingwang";
import { applyTianceGuardedRushCharge, consumeTianceGuardedRushCharge, hasTianceAmbush, queueTianceGuardedRushCharges } from "./round/sect-tiance";
import { applyTianmoNightShadowLifecycle } from "./round/sect-tianmo";
import { clearNonRetainedWanshouBeastForm, grantRampageStarBurstBeastRage } from "./round/sect-wanshou";
import { applyWumingNativeAfterAction, applyWumingStarForceRecovery } from "./round/sect-wuming";
import { type EventCollector, type PendingAction, type RandomSource, type ResolveRoundOptions, canUnitFleeWithStarTalent, clamp, createEventCollector, deterministicRoll, friendlyOutputSectCountFor, oppositeSide, readRoll, traitOf } from "./round/shared";
import { applySoulEntry, settleSoulAfterAction, syncSoulRevenge } from "./round/soul-skill-effects";
import { activateStarBursts, applyShadowStrikeStarBurst, applyStarBurstAfterAction } from "./round/star-burst";
import { announceBossShouts } from "./round/star-boss";
import { applyThunderOathAfterAction } from "./round/star-talent-curse";
import { applyStarTalentMagicAfterAction, resolveMowangStarTalentAtBattleStart } from "./round/star-talent-magic";
import { applyStarTalentPhysicalAfterAction, hasNativeStarTalent, starTalentActionDamageEvents, starTalentRoll } from "./round/star-talent-physical";
import { sealExtraTargets } from "./round/star-talent-seal-nodes";
import { applyStarTalentSealAfterAction, applyStarTalentSealAfterIncomingMagicDamage, hasSealNativeStarTalent, resolveStarTalentSealAtBattleStart } from "./round/star-talent-seal";
import { applyHeal } from "./round/healing";
import { applyDominionGuTaunt, applyPutuoAllyDowned, applyPutuoMidBattleSpirit, applyUnderworldCompanionStarTalents, applyWuliangAllyDowned, hasSupportStarTalentSkill, queueCompanionsAfterJudgment } from "./round/star-talent-support";
import { applyStatus, configureStatusReplacement, emitStatusRemovals } from "./round/status";
import { applyRuneAfterHeroDowned, settleNightWitchSeals } from "./round/rune-destiny";
import { applySummonAfterAction, applySummonBerserk, queueSummonEntryTalent } from "./round/summon-skill-effects";
import { queueAutomaticCloneOrders } from "./round/summoned-units";
import { canSelectEnemy, canTargetHiddenUnit, groupSpellTargetCount, removeStealth, resolveTargets, shouldBreakStealth } from "./round/targets";
import { PlayerError } from "../player-error";
import { isCicadaEscape } from "./mhxy-summon-skills";
import { validateRoundOrders } from "./order-validation";

export type { RandomContext, RandomSource, ResolveRoundOptions } from "./round/shared";
export { applyStarTalentPhysicalAfterAction, applyStarTalentPhysicalAfterIncomingDamage } from "./round/star-talent-physical";
/** Base value of the fixed heavenly fire of Zhenxie Qingming, on the same scale as other fixed spells; not given natively, WEGO setting. */
const EXORCIST_FIXED_FIRE_POWER = 500;

export { applyStarTalentSealAfterAction, applyStarTalentSealAfterIncomingMagicDamage, applyStarTalentSealAfterStatus } from "./round/star-talent-seal";

const PANSI_WANGE_LAMENT = "sect_pansi_ling_mourning_song_lament";

export function deriveEffectiveStats(unit: UnitState | BattleUnit, mode: BattleState["mode"]): BaseStats {
  return unit instanceof BattleUnit
    ? unit.effectiveStats()
    : createBattleUnit(unit, mode).effectiveStats();
}

/** Called by the server when creating a real battle, so the first snapshot already includes entry set results. */
export function initializeBattleSets(
  state: BattleState, options: ResolveRoundOptions = {}, side?: SideId,
): { state: BattleState; events: BattleEvent[] } {
  const battle = Battle.fromState(state);
  const collector = createEventCollector(battle, `-entry-${side ?? "all"}`);
  configureStatusReplacement(battle, collector, options.random ?? deterministicRoll);
  const entrants = side && battle.mode === "pvp" ? battle.unitsOn(side) : battle.units;
  for (const unit of entrants) unit.initializeSkillEnergy();
  resolveAutomaticSets(battle, collector, options.random ?? deterministicRoll,
    options.rules ?? DEFAULT_COMBAT_RULES, side ? battle.unitsOn(side) : battle.units, true);
  resolveMowangStarTalentAtBattleStart(
    battle,
    collector,
    options.random ?? deterministicRoll,
    options.rules ?? DEFAULT_COMBAT_RULES,
    side ? battle.unitsOn(side) : battle.units,
  );
  resolveStarTalentSealAtBattleStart(
    battle,
    collector,
    options.random ?? deterministicRoll,
    options.rules ?? DEFAULT_COMBAT_RULES,
    side ? battle.unitsOn(side) : battle.units,
  );
  resolveGuiguRoundStart(battle, collector, options.random ?? deterministicRoll, side);
  resolveStarTalentLingyueAtRoundStart(battle, collector, options.random ?? deterministicRoll, side);
  return { state: battle.toState(), events: collector.events };
}

/** Sanshi Jiachi only repeats single-hit attacks; multi-hit skills and skills that require rest after use do not trigger it. */
function singleStrikeOf(effect: AbilityEffect): AbilityEffect | undefined {
  const parts = effect.kind === "sequence" ? effect.effects : [effect];
  if (parts.some(part => part.kind === "multiDamage"
    || part.kind === "status" && (part.statusId === "resting" || part.statusId === "fatigued"))) return undefined;
  const strikes = parts.filter(part => part.kind === "damage");
  return strikes.length === 1 ? strikes[0] : undefined;
}

export function resolveRound(
  state: BattleState,
  orders: RoundOrders,
  options: ResolveRoundOptions = {},
): RoundResult {
  assertOneOrderPerActor(orders);
  // Every caller (live service, hero dungeons, rollouts and training) passes the same command rules here; commands of units that cannot act are dropped.
  orders = validateRoundOrders(state, orders, options.summonUses ? { summonUses: options.summonUses } : {});

  const battle = Battle.fromState(state, options.roundTime);
  battle.lifecycle = options.lifecycle;
  const random = options.random ?? deterministicRoll;
  const rules = options.rules ?? DEFAULT_COMBAT_RULES;
  const collector: EventCollector = createEventCollector(battle, "",
    event => {
      applyRuneAfterHeroDowned(battle, collector, event, random);
      applyWuliangAllyDowned(battle, collector, event.targetId, event.eventId);
      applyPutuoAllyDowned(battle, collector, event.targetId, event.eventId, random, rules);
    });
  configureStatusReplacement(battle, collector, random);
  const pending: PendingAction[] = orders.map((order, index) => withMissingStatusFallback(battle, { order: lurkingOrder(battle, order), index }));
  for (const actor of battle.units) {
    const charge = actor.statuses.find(s => s.statusId === "spellCharge");
    if (charge?.statusId !== "spellCharge" || !charge.sourceSkillId || !charge.linkedTarget || !actor.isActive()) continue;
    const order = {actorId:actor.id, abilityId:charge.sourceSkillId, targetIds:[charge.linkedTarget]};
    const index = pending.findIndex(a => a.order.actorId === actor.id);
    if (index < 0) pending.push({order,index:pending.length});
    else pending[index] = {order,index};
  }
  const downedActions: PendingAction[] = [];
  let resumedActionNumber = 0;
  const scheduledCloneIds = new Set<UnitId>(orders.map((order) => order.actorId));
  let actionNumber = 0;
  let forcedOutcome: BattleOutcome | null = null;

  // Relief (chiyuan) is once per hero per battle: removed from the reserve after entering; the server records it as used from the SummonCreated event.
  const reliefSummons = { ...options.reliefSummons };
  const enterRelief = (actionId: string, from: number): void => {
    for (const entrant of resolveRelief(battle, collector, actionId, from, reliefSummons, random)) {
      if (entrant.kind === "summon") delete reliefSummons[entrant.summonOwnerId!];
      applySoulEntry(battle, collector, actionId, battle.getUnit(entrant.id), random, rules);
      applyStarEntry(battle, collector, actionId, battle.getUnit(entrant.id), random);
      for (const queue of [pending, downedActions]) {
        for (let index = queue.length - 1; index >= 0; index--) if (queue[index]!.order.actorId === entrant.id) queue.splice(index, 1);
      }
    }
  };

  collector.emit({ type: "RoundStarted", orderCount: orders.length });
  announceBossShouts(battle, collector, orders);
  activateStarBursts(battle, collector, orders, random);
  activateFormationSkills(battle, collector, orders, random);
  resolveGuiguRoundStart(battle, collector, random);
  resolveRoundStart(battle, collector, random, rules);
  for (const order of raidOrders(battle, collector, random)) pending.push({ order, index: pending.length, forcedNext: true });
  queueTianceGuardedRushCharges(battle, pending, orders.length);
  queueAutomaticCloneOrders(battle, collector, pending, scheduledCloneIds, random, false);

  while (pending.length > 0 || downedActions.length > 0) {
    if (battle.lifecycle?.shouldStop?.(battle)) break;
    // Falling down only suspends commands not yet executed; after revival they join the end of this round and do not regain their original speed position.
    // Checked before every pick, which also covers the last normal action reviving a teammate and consecutive revivals at the tail.
    for (let index = 0; index < downedActions.length;) {
      const action = downedActions[index]!;
      if (battle.getUnit(action.order.actorId).isActive()) {
        downedActions.splice(index, 1);
        pending.push({ ...action, resumedOrder: ++resumedActionNumber });
      } else {
        index += 1;
      }
    }
    sortPending(battle, pending);
    const pendingAction = pending.shift();
    if (!pendingAction) {
      break;
    }

    let order = battle.lifecycle?.orderForActor
      ? battle.lifecycle.orderForActor(battle, pendingAction.order)
      : pendingAction.order;
    if (order === null) continue;
    const actor = battle.getUnit(order.actorId);
    if (actor.withdrewWithParty) continue;
    if ((actor.kind === "hero" && actor.condition === "downed") || (actor.kind === "summon" && actor.condition === "ghost")) {
      downedActions.push(pendingAction);
      continue;
    }
    const orderedAbility = getAbility(order.abilityId);
    if (pendingAction.isLingyueSecondOrder === true
      && !actor.statuses.some(status => status.statusId === "lingyueMoonChain")) {
      collector.emit({
        type: "ActionSelected",
        actionId: `r${state.round}-a${actionNumber + 1}`,
        actorId: actor.id,
        abilityId: orderedAbility.id,
        effectiveSpeed: effectiveActionSpeed(battle, order),
      });
      const skippedActionId = `r${state.round}-a${++actionNumber}`;
      collector.emit({
        type: "ActionSkipped",
        actionId: skippedActionId,
        actorId: actor.id,
        abilityId: orderedAbility.id,
        reason: "unavailable-ability",
      });
      continue;
    }
    // The automatic attack after the Yi Shou Wei Gong charge is locked: abnormal and control effects cannot turn it into another action; it is skipped only if the actor itself is down.
    const lockedGuardedRush = pendingAction.isTianceGuardedRushAuto === true;
    const forcedByAbnormal = !lockedGuardedRush && forcesBasicAttack(battle, actor, order);
    const requestedAbility = forcedByAbnormal ? getAbility("basicAttack") : orderedAbility;
    let ability = requestedAbility;
    // Terror only allows defending, so it also stops fleeing.
    const feared = actor.statuses.some(status => status.statusId === "feared" && (status.activeFromRound ?? 0) <= battle.round);
    const explicitFlee = requestedAbility.id === "flee" && !feared;
    const counterplotted = actor.kind === "summon" && actor.hasStatus("towerConfused");
    const actionStart = collector.events.length;
    const actionId = `r${state.round}-a${++actionNumber}`;
    const effectiveSpeed = effectiveActionSpeed(battle, forcedByAbnormal ? { actorId: actor.id, abilityId: "basicAttack" } : order);
    if (pendingAction.isSoulEntryAction === true) actor.soulBattle.entryActionId = actionId;

    collector.emit({
      type: "ActionSelected",
      actionId,
      actorId: actor.id,
      abilityId: requestedAbility.id,
      effectiveSpeed,
    });
    if (pendingAction.isTianceGuardedRushAuto === true) {
      consumeTianceGuardedRushCharge(actor, collector, actionId);
    }
    if (pendingAction.fallbackFromAbilityId !== undefined) {
      collector.emit({
        type: "ActionForced",
        actionId,
        actorId: actor.id,
        requestedAbilityId: pendingAction.fallbackFromAbilityId,
        forcedAbilityId: requestedAbility.id,
      });
    }
    if (forcedByAbnormal && orderedAbility.id !== requestedAbility.id) {
      collector.emit({
        type: "ActionForced",
        actionId,
        actorId: actor.id,
        requestedAbilityId: orderedAbility.id,
        forcedAbilityId: requestedAbility.id,
      });
    }

    if (actor.hasTowerMechanic("even-round-burst") && battle.round % 2 !== 0) {
      collector.emit({
        type: "ActionSkipped",
        actionId,
        actorId: actor.id,
        abilityId: requestedAbility.id,
        reason: "resting",
      });
      continue;
    }

    const fleeAbility = getAbility("flee");
    const fleeSkipReason = actor.actionSkipReason(fleeAbility, battle.round)
      ?? characterSkillSkipReason(battle, actor, fleeAbility);

    if (explicitFlee) {
      if (fleeSkipReason !== undefined) {
        collector.emit({
          type: "ActionSkipped",
          actionId,
          actorId: actor.id,
          abilityId: requestedAbility.id,
          reason: fleeSkipReason,
        });
        continue;
      }
      if (!canUnitFleeWithStarTalent(battle, actor)) {
        collector.emit({
          type: "ActionSkipped",
          actionId,
          actorId: actor.id,
          abilityId: requestedAbility.id,
          reason: "unavailable-ability",
        });
        continue;
      }
      const fleeResult = resolveFleeAction(battle, collector, actor, actionId, false, random);
      if (fleeResult.outcome !== null) {
        forcedOutcome = fleeResult.outcome;
        break;
      }
      continue;
    }

    // Automatic flee is checked only when the summon's turn comes and it is still active; flee is first validated against its own
    // control statuses, then the original skill is checked, so it does not inherit the original skill's seal, stealth, MP or target limits.
    const automaticFleeBlockedByLingyue = actor.statuses.some((status) => (
      status.statusId === "lingyueVoidGuard"
        || status.statusId === "lifeGuard" && lingyueAbilityKey(status.sourceSkillId ?? "") === "voidGuard"
    ));
    // Valiant of Hualong Ding: does not flee when using medicine at HP of at least 20% of max, and does not flee when acting at at least 10%.
    const valiantHolds = hasSoulSkill(actor, "valiant") && actor.hp * BASIS_POINTS >= actor.baseStats.maxHp
      * (requestedAbility.id === "useItem" ? SOUL_SKILL.valiantItemHpBps : SOUL_SKILL.valiantActionHpBps);
    const automaticFleeChance = actor.kind === "summon"
      && fleeSkipReason === undefined
      && !feared
      && !actor.hasStatus("unyielding")
      && !automaticFleeBlockedByLingyue
      && !valiantHolds
      && !actor.hasSummonSkill("lofty-justice")
      && canUnitFleeWithStarTalent(battle, actor)
      ? lowHpFleeChanceBps(actor.hp, actor.baseStats.maxHp)
      : 0;
    let automaticFlee = false;
    if (automaticFleeChance > 0) {
      const rollBps = readRoll(random, {
        round: battle.round,
        actionId,
        sourceId: actor.id,
        targetId: actor.id,
        checkId: "flee-trigger",
      });
      automaticFlee = rollBps < automaticFleeChance;
      collector.emit({
        type: "ChanceRolled",
        actionId,
        sourceId: actor.id,
        targetId: actor.id,
        checkId: "flee-trigger",
        probabilityBps: automaticFleeChance,
        rollBps,
        success: automaticFlee,
      });
    }

    if (automaticFlee) {
      ability = fleeAbility;
      collector.emit({
        type: "ActionForced",
        actionId,
        actorId: actor.id,
        requestedAbilityId: requestedAbility.id,
        forcedAbilityId: ability.id,
      });
      const fleeResult = resolveFleeAction(battle, collector, actor, actionId, true, random);
      if (fleeResult.outcome !== null) {
        forcedOutcome = fleeResult.outcome;
        break;
      }
      continue;
    }

    if (
      feared
      && requestedAbility.id !== "defend"
      && !lockedGuardedRush
    ) {
      ability = getAbility("defend");
      collector.emit({
        type: "ActionForced",
        actionId,
        actorId: actor.id,
        requestedAbilityId: requestedAbility.id,
        forcedAbilityId: ability.id,
      });
    }

    // Sow Discord (fanjian) only changes summon actions not stopped by another control; it uses basic attack resolution,
    // and target filtering in resolveTargets allows only other active summons on the same team.
    if (
      counterplotted
      && !feared
    ) {
      ability = getAbility("basicAttack");
      collector.emit({
        type: "ActionForced",
        actionId,
        actorId: actor.id,
        requestedAbilityId: requestedAbility.id,
        forcedAbilityId: ability.id,
      });
    }

    const furyOwner = ability.id === "summon_owner_fury" && actor.summonOwnerId ? battle.findUnit(actor.summonOwnerId) : undefined;
    if (ability.id === "summon_owner_fury" && (!furyOwner || furyOwner.rage < 80)) {
      ability = getAbility("basicAttack");
      collector.emit({ type: "ActionForced", actionId, actorId: actor.id, requestedAbilityId: requestedAbility.id, forcedAbilityId: ability.id });
    }

    // Fangcun Zidian III (8762): Luopo Mifu is randomly replaced by one of four explicit skills, after which Luopo Mifu cools down for 5 rounds. The replacement uses this cast's Luopo Mifu resource cost; the native text gives no
    // value for "greatly increases hit rate", so the star talent evaluator in applyStatus uses a WEGO setting.
    if (ability.id === FANG_HEART_LOSS_SEAL && hasSealNativeStarTalent(actor, 8762)
      && actor.actionSkipReason(ability, battle.round) === undefined) {
      const replacementTargetId = order.targetIds?.[0] ?? actor.id;
      const replacementRollBps = readRoll(random, {
        round: battle.round,
        actionId,
        sourceId: actor.id,
        targetId: replacementTargetId,
        checkId: "star-talent.8762.replace-skill",
      });
      const replacementIndex = Math.min(
        FANGCUN_BINDING_LIGHT_REPLACEMENT_ABILITY_IDS.length - 1,
        Math.floor(replacementRollBps * FANGCUN_BINDING_LIGHT_REPLACEMENT_ABILITY_IDS.length / BASIS_POINTS),
      );
      const requestedReplacementId = ability.id;
      const originalAbility = ability;
      const replacementAbility = getAbility(FANGCUN_BINDING_LIGHT_REPLACEMENT_ABILITY_IDS[replacementIndex]);
      ability = {
        ...replacementAbility,
        // The replaced internal skill does not require the hero to have its own skill bar permission.
        sectId: undefined,
        // It is still a soul formula cast: resource cost is unchanged, and "after using a soul formula" nodes trigger as usual.
        soulFormula: originalAbility.soulFormula,
        mpCost: originalAbility.mpCost,
        mpCostMultiplier: originalAbility.mpCostMultiplier,
        energyCost: originalAbility.energyCost,
        rageCost: originalAbility.rageCost,
        actionSpeedMultiplierBps: originalAbility.actionSpeedMultiplierBps,
      };
      actor.starTalentBattle.fangcunBindingLightReplacementRound = battle.round;
      collector.emit({
        type: "ChanceRolled",
        actionId,
        sourceId: actor.id,
        targetId: replacementTargetId,
        checkId: "star-talent.8762.replace-skill",
        probabilityBps: BASIS_POINTS,
        rollBps: replacementRollBps,
        success: true,
      });
      collector.emit({
        type: "ActionForced",
        actionId,
        actorId: actor.id,
        requestedAbilityId: requestedReplacementId,
        forcedAbilityId: ability.id,
      });
    }

    const talentActorState = actor.toState();
    const talentEvaluation = evaluateStarTalentPhysical({
      actor: talentActorState,
      abilityId: ability.id,
      ability,
      equipmentPassiveIds: talentActorState.kind === "hero" ? talentActorState.equipmentPassiveIds : undefined,
      tianweiThunderStrikeUseCount: actor.starTalentBattle.tiangongThunderStrikeUseCount ?? 0,
      tianweiThunderSpellComboCooldownUntilRound: actor.starTalentBattle.tiangongThunderSpellComboCooldownUntilRound,
      tianweiRageThunderSlashDamageStacks: actor.starTalentBattle.tiangongRageThunderSlashDamageStacks ?? 0,
      roundNumber: battle.round,
      isMonsterBattle: battle.mode === "pve",
    });
    if (talentEvaluation.replacement !== undefined) {
      const requestedReplacementId = ability.id;
      ability = {
        ...ability,
        id: talentEvaluation.replacement.abilityId,
        label: "星穹·狂怒雷斩",
        energyCost: talentEvaluation.replacement.energyCost,
        // The replacement skill is generated by the learned Zidian III; the hero no longer needs to learn the internal replacement id as a separate skill.
        sectId: undefined,
      };
      collector.emit({
        type: "ActionForced",
        actionId,
        actorId: actor.id,
        requestedAbilityId: requestedReplacementId,
        forcedAbilityId: ability.id,
      });
    }
    const talentAbility = talentEvaluation.ability;
    // At the action entry, magic star talents currently change only the verified rage cost; damage and status effects are still
    // consumed in the shared damage and post-action resolution, to avoid the same node stacking in two places.
    const magicTalentAbility = evaluateStarTalentMagic({
      actor: actor.toState(),
      talentIds: actor.toState().starTalentIds,
      pageId: actor.toState().starTalentPageId,
      abilityId: ability.id,
      ability,
      isMonsterBattle: battle.mode === "pve",
      roundNumber: battle.round,
    }).ability;
    const lingyueTalentEvaluation = evaluateStarTalentLingyue({
      actor: actor.toState(),
      talentIds: actor.toState().starTalentIds,
      pageId: actor.toState().starTalentPageId,
      abilityId: ability.id,
      ability,
      state: lingyueBattleStateOf(actor),
      isMonsterBattle: battle.mode === "pve",
      roundNumber: battle.round,
      starBurstActive: actor.activeStarBurst(battle.round)?.startsWith("lingyue/") === true,
      friendlyOutputSectCount: friendlyOutputSectCountFor(battle, actor.side),
    });
    const lingyueTalentAbility = lingyueTalentEvaluation.additionalTargetCount;
    if (talentAbility.rageCostDelta !== 0 || magicTalentAbility.rageCostDelta !== 0
      || talentAbility.energyCostDelta !== 0
      || talentAbility.mpCostDelta !== 0 || talentAbility.additionalTargetCount !== 0
      || talentAbility.minimumHpBpsOverride !== undefined || lingyueTalentAbility !== 0) {
      ability = { ...ability,
        rageCost: Math.max(0, (ability.rageCost ?? 0) + talentAbility.rageCostDelta
          + magicTalentAbility.rageCostDelta),
        energyCost: Math.max(0, (ability.energyCost ?? 0) + talentAbility.energyCostDelta),
        mpCost: Math.max(0, ability.mpCost + talentAbility.mpCostDelta),
        additionalTargetCount: (ability.additionalTargetCount ?? 0) + talentAbility.additionalTargetCount + lingyueTalentAbility,
        ...(lingyueTalentEvaluation.targetPriorityKind === "lowest-hp"
          ? { targetSelection: "selected-plus-lowest-hp-ratio" as const }
          : {}),
        ...(talentAbility.minimumHpBpsOverride === undefined ? {} : { minimumHpBps: talentAbility.minimumHpBpsOverride }),
      };
    }
    applyShadowStrikeStarBurst(battle, collector, actionId, actor, ability);
    // Ambush (anxi) Hejing enhances Gangqie: from 3 targets to 4, and while stealthed it ignores group attack rules.
    if (ability.id === "sect_tianmo_li_shadow_strike_silent_kill" && hasNativeStarTalent(actor, 8833)) {
      ability = { ...ability, additionalTargetCount: (ability.additionalTargetCount ?? 0) + 1,
        ...(actor.hasStatus("stealthed") ? { ignoresGroupAttackRule: true } : {}) };
    }
    ability = abilityWithSupportStarRage({ ...actor.toState(), starTalentBattle: actor.starTalentBattle }, ability, battle.round);
    // Awaken can target downed units only with Wange Lanyu III learned.
    if ((ability.nativeSkillId === 3409 || ability.id === "set_native_4120") && !hasSealStarSkill(actor, 12110)) {
      ability = { ...ability, targetConditions: ["active"] };
    }
    // Zhenxie Qingming: heavenly fire becomes fixed damage; base value not given natively, WEGO setting.
    if (ability.id === "sect_lingxiao_tiangong_exorcist_seal_exorcist_thunder" && hasSealStarSkill(actor, 8917)) {
      ability = { ...ability, effect: { kind: "fixedDamage", basePower: EXORCIST_FIXED_FIRE_POWER } };
    }
    if (nativeMoveBlocked(actor,ability,battle,collector,actionId,random)) {
      collector.emit({type:"ActionSkipped",actionId,actorId:actor.id,abilityId:ability.id,reason:"unavailable-ability"});
      continue;
    }
    const skipReason = lockedGuardedRush
      ? (actor.isActive() ? undefined : actor.actionSkipReason(ability, battle.round))
      : actor.actionSkipReason(ability, battle.round)
        ?? (isSwallowed(battle, actor) ? "swallowed" as const : undefined)
        ?? characterSkillSkipReason(battle, actor, ability)
        ?? lingyueActionSkipReason(actor, ability, battle.round);
    if (skipReason) {
      collector.emit({
        type: "ActionSkipped",
        actionId,
        actorId: actor.id,
        abilityId: ability.id,
        reason: skipReason,
      });
      continue;
    }

    if (
      ability.minimumHpBps !== undefined
      && !hasStarMoonHpBypass(ability, actor.statuses)
      && actor.hp * BASIS_POINTS < actor.baseStats.maxHp * Math.max(0, ability.minimumHpBps)
    ) {
      collector.emit({
        type: "ActionSkipped",
        actionId,
        actorId: actor.id,
        abilityId: ability.id,
        reason: "insufficient-hp",
      });
      continue;
    }

    if (
      ability.maximumHpBps !== undefined
      && actor.hp * BASIS_POINTS > actor.baseStats.maxHp * Math.max(0, ability.maximumHpBps)
    ) {
      collector.emit({
        type: "ActionSkipped",
        actionId,
        actorId: actor.id,
        abilityId: ability.id,
        reason: "excess-hp",
      });
      continue;
    }

    if (
      ability.id.startsWith("set_")
      && getSetAbilityId(actor.toState().setLoadout) !== ability.id
    ) {
      collector.emit({
        type: "ActionSkipped",
        actionId,
        actorId: actor.id,
        abilityId: ability.id,
        reason: "unavailable-ability",
      });
      continue;
    }

    // Tianshi star burst: this round sect skills cost no MP, HP or energy; rage is still checked and spent as usual.
    const freeSectCast = ability.nativeSkillId === 3209 && actor.hasStatus("spellCharge")
      || ability.sectId === "qixing_fangcun"
      && actor.activeStarBurst(battle.round) === "qixing_fangcun/talisman_guard";
    const manaCost = freeSectCast ? 0 : effectiveMpCost(summonManaCost(actor, ability), actor.statuses);
    // System units with locked MP count as having enough MP and do not skip their move because of maxMp or current MP.
    if (actor.toState().mpLocked !== true && actor.mp < manaCost) {
      collector.emit({
        type: "ActionSkipped",
        actionId,
        actorId: actor.id,
        abilityId: ability.id,
        reason: "insufficient-mp",
      });
      continue;
    }

    const guiguPlan = prepareGuiguAction(battle, collector, actionId, actor, ability, random);
    if (guiguPlan.additionalTargets > 0) ability = { ...ability,
      additionalTargetCount: (ability.additionalTargetCount ?? 0) + guiguPlan.additionalTargets };
    const usesSetEnergy = ability.id.startsWith("set_");
    // If the skill a star talent swaps in has its own energy cost, spend its own energy (Rage Thunder Slash); otherwise spend the energy of the original skill the player chose.
    const energyAbilityId = actor.energyCapOf(ability.id) > 0 ? ability.id : requestedAbility.id;
    let energyCost = freeSectCast || guiguPlan.freeEnergy || (ability.nativeSkillId === 1712 && guiguPlan.chartEffect) ? 0
      : usesSetEnergy ? getSetEnergyCost(actor.toState().setLoadout) ?? 0
      : starTalentEnergyCost(ability.id, actor.toState().starTalentIds) ?? ability.energyCost ?? 0;
    // Pansi Biyou I: when our side has only one Pansi disciple of the Manwu path, the Shenhun Diandao energy cost of the Xingying Xiangsui
    // summoned unit drops by 1; this changes only that soul skill, not Xingying Xiangsui itself.
    if (!freeSectCast && ability.id === "soul_pansi_ling_soul-turning") {
      energyCost = soulTurningEnergyCost(energyCost, actor.side, battle.unitsOn(actor.side).map(unit => unit.toState()));
    }
    if (!freeSectCast && ability.id === "soul_tianmo_li_shadow-flash") {
      energyCost = shadowFlashEnergyCost(energyCost, actor.toState(), battle.unitsOn(actor.side).map(unit => unit.toState()));
    }
    if (!usesSetEnergy && (ability.nativeSkillId ?? 0) < 29_000) {
      energyCost = moonWindEnergyCost(actor.statuses, energyCost, actor.energyOf(energyAbilityId));
    }
    if ((usesSetEnergy ? actor.setEnergy : actor.energyOf(energyAbilityId)) < energyCost) {
      collector.emit({
        type: "ActionSkipped",
        actionId,
        actorId: actor.id,
        abilityId: ability.id,
        reason: "insufficient-energy",
      });
      continue;
    }

    const actorPassives = equipmentPassivesOf(actor);
    const rageAbility = abilityWithPhoenixReturnRage(ability, battle.phoenixReturnUses[actor.id] ?? 0);
    let rageCost = effectiveRageCost(rageAbility, {
      statuses: actor.statuses,
      rageCostMultiplierBps: actorPassives.rageCostMultiplierBps,
      traitEffects: traitOf(actor),
    });
    rageCost = sealStarRageCost({ ...actor.toState(), starTalentBattle: actor.starTalentBattle }, ability, rageCost);

    const itemSlot = ability.id === "useItem" ? order.itemSlot : undefined;
    const itemOwnerId = actor.toState().combatItemOwnerId;
    const itemOwner = itemOwnerId ? battle.getUnit(itemOwnerId) : actor;
    if (itemOwner.side !== actor.side) throw new PlayerError("药栏必须属于同一队伍。");
    // A slot already enabled by another group on the same team, or a new slot after this group has ten, counts as unavailable.
    const itemSlotBlocked = itemSlot !== undefined && combatItemSlotBlocked(itemOwner.id,
      battle.units.filter((unit) => unit.side === actor.side)
        .map((unit) => ({ id: unit.id, combatItemActivated: unit.combatItemActivatedSlots,
          combatItemsFromBackpack: unit.toState().combatItemsFromBackpack })), itemSlot);
    const selectedConsumable = ability.id === "useItem"
      ? itemSlot !== undefined && Number.isInteger(itemSlot) && !itemSlotBlocked ? itemOwner.getConsumable(itemSlot, actor.kind) : null
      : null;
    if (ability.id === "useItem" && !selectedConsumable) {
      collector.emit({
        type: "ActionSkipped",
        actionId,
        actorId: actor.id,
        abilityId: ability.id,
        reason: "empty-consumable-slot",
      });
      continue;
    }

    // If the locked target is down, removed or untargetable, switch to another targetable enemy at random using the battle seed; void only if no enemy can be attacked.
    if (pendingAction.isTianceGuardedRushAuto === true) {
      const lockedTargetId = order.targetIds?.[0];
      const lockedTarget = lockedTargetId === undefined ? undefined : battle.findUnit(lockedTargetId);
      const canHit = (unit: BattleUnit) => unit.kind !== "system" && !unit.hasStatus("lingyueProtection")
        && canSelectEnemy(actor, unit, ability);
      const candidates = lockedTarget !== undefined && canHit(lockedTarget) ? [] : battle.units.filter(canHit)
        .sort((left, right) => left.id.localeCompare(right.id));
      if (lockedTargetId !== undefined && candidates.length > 0) {
        const hidden = lockedTarget?.isActive() && isHidden(lockedTarget) && !canTargetHiddenUnit(actor, ability);
        const rollBps = readRoll(random, {
          round: battle.round, actionId, sourceId: actor.id, targetId: lockedTargetId,
          checkId: hidden ? "retarget-hidden" : "retarget-defeated",
        });
        const replacement = candidates[Math.floor(rollBps * candidates.length / BASIS_POINTS)]!;
        collector.emit({
          type: "TargetRedirected",
          actionId,
          actorId: actor.id,
          requestedTargetId: lockedTargetId,
          forcedTargetId: replacement.id,
          reason: hidden ? "target-hidden" : "target-defeated",
        });
        order = { ...order, targetIds: [replacement.id] };
      } else if (lockedTarget === undefined || !canHit(lockedTarget)) {
        collector.emit({
          type: "ActionSkipped",
          actionId,
          actorId: actor.id,
          abilityId: ability.id,
          reason: "no-valid-target",
        });
        continue;
      }
    }

    order = concealedOrder(battle, collector, actionId, actor, order, random);
    const hiddenWeapon = selectedConsumable?.item.combatEffect?.kind === "hidden-weapon";
    const itemAbility = hiddenWeapon ? { ...ability, targetSide: "enemy" as const, targetConditions: ["active" as const] } : ability;
    const requestedWeaponTarget = hiddenWeapon && order.targetIds?.length === 1 ? battle.findUnit(order.targetIds[0]) : undefined;
    const breaksStealth = actor.hasStatus("stealthed") && shouldBreakStealth(itemAbility, actor);
    const targets = hiddenWeapon && (!requestedWeaponTarget || requestedWeaponTarget.side === actor.side || !requestedWeaponTarget.isActive())
      ? [] : resolveTargets(battle, actor, itemAbility, order, random, collector, actionId);
    targets.push(...sealExtraTargets(battle, actor, ability, targets));
    if (selectedConsumable && selectedConsumable.item.id !== "lingxin_pill"
        && targets.some(u => u.statuses.some(s => s.statusId === "sealed" && s.sourceSkillId?.endsWith("_3407")))) {
      collector.emit({type:"ActionSkipped",actionId,actorId:actor.id,abilityId:ability.id,reason:"no-valid-target"});
      continue;
    }
    const canResolveWithoutEnemy = ["sect_mowang_shan_red_flame_mountain_imp", "sect_mowang_shan_eruption_mountain_imp",
      "sect_wanshou_ling_cleave_predator_roar", "sect_wanshou_ling_rampage_blood_scent",
      "sect_wuming_gu_wind_guard_wind_blessing"].includes(ability.id)
      && (order.targetIds ?? []).every(id => {
        const requested = battle.findUnit(id);
        return requested !== undefined && requested.side !== actor.side && requested.isTargetable()
          && (!isHidden(requested) || canTargetHiddenUnit(actor, ability));
      });
    if (ability.targetSide !== "none" && targets.length === 0 && !canResolveWithoutEnemy) {
      collector.emit({
        type: "ActionSkipped",
        actionId,
        actorId: actor.id,
        abilityId: ability.id,
        reason: "no-valid-target",
      });
      continue;
    }

    // Wuzhuang Qiankun Xiuxin: when rage is insufficient, use MP instead once per battle.
    const xiuxinMana = xiuxinManaCost({ ...actor.toState(), starTalentBattle: actor.starTalentBattle }, ability, rageCost, manaCost);
    if (actor.rage < rageCost && xiuxinMana === 0) {
      collector.emit({
        type: "ActionSkipped",
        actionId,
        actorId: actor.id,
        abilityId: ability.id,
        reason: "insufficient-rage",
      });
      continue;
    }
    if (xiuxinMana > 0) {
      rageCost = 0;
      actor.starTalentBattle.wuzhuangXiuxinUsed = true;
    }

    if (ability.targetSide !== "none") {
      collector.emit({
        type: "TargetsSelected",
        actionId,
        actorId: actor.id,
        abilityId: ability.id,
        targetIds: targets.map((target) => target.id),
        selectionRule: ability.targetSelection ?? (targets.some((target) => !(order.targetIds ?? []).includes(target.id))
          ? "scripted-plus-sect-profile"
          : "scripted"),
      });
    }

    const mpBefore = actor.mp;
    const energyBefore = usesSetEnergy ? actor.setEnergy : actor.energyOf(energyAbilityId);
    const rageBefore = actor.rage;
    const hadBeastFormBeforeAction = actor.hasStatus("beastForm");
    const boundBeforeAction = actor.statuses.find((status): status is Extract<StatusInstance, { statusId: "bound" }> => (
      status.statusId === "bound"
    ));
    // Meditation: spells have a chance to cost no MP.
    const meditationChanceBps = manaCost > 0 && ability.tags.includes("spell")
      ? clamp(actorPassives.manaFreeChanceBps ?? 0, 0, BASIS_POINTS)
      : 0;
    let mpCostPaid = manaCost;
    if (meditationChanceBps > 0) {
      const rollBps = readRoll(random, {
        round: battle.round,
        actionId,
        sourceId: actor.id,
        targetId: actor.id,
        checkId: "equipment.meditation",
      });
      const success = rollBps < meditationChanceBps;
      collector.emit({
        type: "ChanceRolled",
        actionId,
        sourceId: actor.id,
        targetId: actor.id,
        checkId: "equipment.meditation",
        probabilityBps: meditationChanceBps,
        rollBps,
        success,
      });
      if (success) {
        mpCostPaid = 0;
      }
    }

    // Magic hexagram (gua): skills have a chance to cost no MP, rolled independently from Meditation.
    const guaManaFreeChanceBps = mpCostPaid > 0 ? clamp(actorPassives.guaManaFreeChanceBps ?? 0, 0, BASIS_POINTS) : 0;
    if (guaManaFreeChanceBps > 0) {
      const rollBps = readRoll(random, {
        round: battle.round,
        actionId,
        sourceId: actor.id,
        targetId: actor.id,
        checkId: "guaxiang.mana-free",
      });
      const success = rollBps < guaManaFreeChanceBps;
      collector.emit({
        type: "ChanceRolled",
        actionId,
        sourceId: actor.id,
        targetId: actor.id,
        checkId: "guaxiang.mana-free",
        probabilityBps: guaManaFreeChanceBps,
        rollBps,
        success,
      });
      if (success) {
        mpCostPaid = 0;
      }
    }

    // Focus Qi / Advanced Focus Qi (ningqi): active skills have a chance to cost no MP.
    const focusQiChanceBps = mpCostPaid > 0 ? focusQiManaFreeChanceBps(actor) : 0;
    if (focusQiChanceBps > 0) {
      const rollBps = readRoll(random, {
        round: battle.round,
        actionId,
        sourceId: actor.id,
        targetId: actor.id,
        checkId: "summon.focus-qi",
      });
      const success = rollBps < focusQiChanceBps;
      collector.emit({
        type: "ChanceRolled",
        actionId,
        sourceId: actor.id,
        targetId: actor.id,
        checkId: "summon.focus-qi",
        probabilityBps: focusQiChanceBps,
        rollBps,
        success,
      });
      if (success) {
        mpCostPaid = 0;
      }
    }

    // Rapid Cooldown: chance to spend no energy.
    const energyRetainChanceBps = energyCost > 0
      ? clamp(actorPassives.energyRetainChanceBps ?? 0, 0, BASIS_POINTS)
      : 0;
    let energyCostPaid = energyCost;
    if (energyRetainChanceBps > 0) {
      const rollBps = readRoll(random, {
        round: battle.round,
        actionId,
        sourceId: actor.id,
        targetId: actor.id,
        checkId: "equipment.energy-preservation",
      });
      const success = rollBps < energyRetainChanceBps;
      collector.emit({
        type: "ChanceRolled",
        actionId,
        sourceId: actor.id,
        targetId: actor.id,
        checkId: "equipment.energy-preservation",
        probabilityBps: energyRetainChanceBps,
        rollBps,
        success,
      });
      if (success) {
        energyCostPaid = 0;
      }
    }

    collector.primaryTargetId = targets[0]?.id;
    if (ability.id === "summon_super_eternity") {
      actor.eternitySnapshot = { hp: actor.hp, mp: actor.mp };
      mpCostPaid = actor.mp;
    }
    if (ability.id === "summon_super_miracle") actor.miraclePending = true;
    mpCostPaid += xiuxinMana;
    actor.spendMp(mpCostPaid);
    if (usesSetEnergy) actor.spendSetEnergy(energyCostPaid);
    else actor.spendEnergy(energyAbilityId, energyCostPaid);
    if ((ability.nativeSkillId ?? 0) >= 29000) {
      const power = (actor.starTalentBattle.treasurePower ?? 0) - (ability.energyCost ?? 0);
      actor.starTalentBattle.treasurePower = power;
      if (actor.starTalentBattle.treasureRanks) {
        for (const ally of battle.unitsOn(actor.side)) if (ally.starTalentBattle.treasureRanks) ally.starTalentBattle.treasurePower = power;
      }
    }
    const usesRageDiscount = ability.divineSkill
      && actor.statuses.some((status) => status.statusId === "setRageDiscount" && !status.used);
    actor.spendRage(rageCost);
    if (ability.sectId === "nanhai_putuo" && ability.id.endsWith("_lotus_guard")) actor.starTalentBattle.putuoLotusGuardRound = battle.round;
    if (rageCost > 0 && ability.tags.includes("rage") && hasSealStarSkill(actor, 11315)) {
      actor.starTalentBattle.tianmoRageSkillUses = (actor.starTalentBattle.tianmoRageSkillUses ?? 0) + 1;
    }
    if (rageCost > 0 && usesRageDiscount) {
      actor.consumeRageDiscount();
    }
    collector.emit({
      type: "ActionStarted",
      rootAction: true,
      actionId,
      actorId: actor.id,
      abilityId: ability.id,
      mpCost: mpCostPaid,
      mpBefore,
      mpAfter: actor.mp,
      energyCost: energyCostPaid,
      energyBefore,
      energyAfter: usesSetEnergy ? actor.setEnergy : actor.energyOf(energyAbilityId),
      ...(usesSetEnergy || actor.energyCapOf(energyAbilityId) === 0 ? {} : { energyAbilityId }),
      ...(rageCost === 0 ? {} : { rageCost, rageBefore, rageAfter: actor.rage }),
      ...(itemSlot === undefined ? {} : { itemSlot, itemId: selectedConsumable?.item.id }),
    });

    if (ability.id === "summon_owner_fury" && furyOwner) {
      const change = furyOwner.spendRage(80);
      collector.emit({ type: "RageDrained", actionId, sourceId: actor.id, targetId: furyOwner.id,
        amount: change.before - change.after, rageBefore: change.before, rageAfter: change.after });
    }

    // Lingyue spirit seal consumption must land after the command passes target, resource and action limits, so a skipped
    // command does not spend spirit seals. The mark ids of each base skill come from the sect skill snapshot.
    const lingyueState = ensureLingyueBattleStateOf(actor);
    if (lingyueState !== undefined) {
      const itemEffect = selectedConsumable?.item.combatEffect;
      const lingyueResult = applyLingyueActionState(lingyueState, actor.toState(), {
        abilityId: ability.id,
        actionId,
        roundNumber: battle.round,
        talentIds: actor.toState().starTalentIds,
        pageId: actor.toState().starTalentPageId,
        ability,
        target: (targets.find(target => target.condition === "downed"
          && (target.hasStatus("soulSevered") || target.hasStatus("banishedYin"))) ?? targets[0])?.toState(),
        isReviveAction: revivesTargets(ability.effect) || itemEffect?.kind === "medicine" && itemEffect.revive !== undefined,
        isMonsterBattle: battle.mode === "pve",
        friendlyOutputSectCount: friendlyOutputSectCountFor(battle, actor.side),
        markId: lingyueState.automaticMarkId,
        starBurstActive: actor.activeStarBurst(battle.round)?.startsWith("lingyue/") === true,
        roll: (checkId, probabilityBps) => {
          const rollBps = readRoll(random, {
            round: battle.round,
            actionId,
            sourceId: actor.id,
            targetId: actor.id,
            checkId: `star-talent.${checkId}`,
          });
          const success = rollBps < probabilityBps;
          collector.emit({
            type: "ChanceRolled",
            actionId,
            sourceId: actor.id,
            targetId: actor.id,
            checkId: `star-talent.${checkId}`,
            probabilityBps,
            rollBps,
            success,
          });
          return success;
        },
      });
      if (lingyueResult.gainedRage > 0) gainRage(collector, actor, actor.id, lingyueResult.gainedRage, actionId);
      if (lingyueResult.endedGuwu) applyGuwuEnded(collector, actionId, actor);
    }

    if (ability.characterId !== undefined && actor instanceof HeroUnit) {
      actor.characterSkillReadyRound = battle.round + CHARACTER_SKILL_COOLDOWN_ROUNDS;
    }
    actor.startRageSkillCooldown(ability);
    if (requestedAbility.id === FANG_HEART_LOSS_SEAL && actor.starTalentBattle.fangcunBindingLightReplacementRound === battle.round) {
      actor.startCooldown(requestedAbility.id, FANGCUN_BINDING_LIGHT_REPLACEMENT_COOLDOWN_ROUNDS);
    }
    recordJinxuanRecall(battle, collector, actionId, actor, ability, targets);
    commitGuiguAction(battle, collector, actionId, actor, guiguPlan);
    const hadRighteousFury = actor.hasStatus("righteousFury");

    const preparesTianceGuardedRush = pendingAction.isTianceGuardedRushAuto !== true
      && ability.prepareIfMissingStatus === true
      && ability.requiresStatus !== undefined
      && !actor.hasStatus(ability.requiresStatus);

    if (pendingAction.buildupBonusBps && ability.id === order.abilityId) {
      collector.buildup = { actionId, sourceId: actor.id, bonusBps: pendingAction.buildupBonusBps };
    }
    if (ability.id.endsWith("_spell_buildup") && targets[0]) {
      const charging = actor.statuses.find(status => status.statusId === "spellCharge" && status.sourceSkillId === ability.id);
      if (!charging) {
        actor.applyStatusInstance({ statusId: "spellCharge", sourceId: actor.id, sourceSkillId: ability.id,
          remainingRounds: 2, linkedTarget: targets[0].id });
        collector.emit({ type: "StatusApplied", actionId, sourceId: actor.id, targetId: actor.id,
          statusId: "spellCharge", sourceSkillId: ability.id, remainingRounds: 2 });
      } else {
        emitStatusRemovals(collector, actionId, actor.id, actor.id, actor.removeStatuses(status => status === charging));
        const pool = buildupAttacks(actor.toState());
        for (let i = 0; i < 2 && pool.length; i++) {
          const roll = readRoll(random, { round: battle.round, actionId, sourceId: actor.id,
            targetId: targets[0].id, checkId: "summon.spell-buildup", hitIndex: i });
          const id = pool.splice(Math.floor(roll * pool.length / BASIS_POINTS), 1)[0]!;
          pending.push({ order: { actorId: actor.id, abilityId: id, targetIds: [targets[0].id] },
            index: orders.length + actionNumber + i, forcedNext: true,
            buildupBonusBps: ability.id === "summon_advanced_spell_buildup" ? 3_000 : 1_500 });
        }
      }
    } else if (ability.id === "protect") {
      const target = targets[0];
      if (target && target.id !== actor.id && !hasTianceAmbush(target)
        && !target.statuses.some(status => status.statusId === "sealed" && status.sourceSkillId?.endsWith("_web_slow"))) {
        battle.protections.set(actor, { targetId: target.id, singleUse: true });
      }
    } else if (ability.id === "rage_beast_command") {
      const pet = targets[0];
      if (pet?.kind === "summon") {
        const petOrder = orders.find(entry => entry.actorId === pet.id);
        const petAbility = petOrder ? getAbility(petOrder.abilityId) : undefined;
        const attackOrder = petOrder && petAbility?.targetSide === "enemy"
          && !petAbility.tags.includes("rage")
          ? petOrder
          : { actorId: pet.id, abilityId: "basicAttack", targetIds: battle.unitsOn(oppositeSide(pet.side)).filter(unit => unit.isTargetable()).slice(0, 1).map(unit => unit.id) };
        // King of Beasts specializing in Yushoujue: the extra action count scales by the boost multiplier.
        const specialty = traitSpecialtySkillBonus(traitOf(actor), ability.id);
        const extraActions = specialty === undefined ? 1 : scaleSpecialtyCount(1, specialty.multiplierBps, () => readRoll(random, {
          round: battle.round, actionId, sourceId: actor.id, targetId: pet.id, checkId: "trait.specialty-rounds",
        }));
        for (let count = 0; count < extraActions; count += 1) {
          pending.push({ order: { ...attackOrder, starBurst: undefined }, index: orders.length + actionNumber, forcedNext: true });
        }
      }
    } else if (ability.id === "callSummon" || isCicadaEscape(ability.id)) {
      const called = options.calledSummons?.[actor.id];
      if (called?.kind === "summon" && (actor.kind === "hero" || isCicadaEscape(ability.id))) {
        const previous = battle.findUnit(called.id);
        const will = previous?.kind === "summon"
          ? called.skillIds?.includes("mhxy-super-legacy-will") ? 1_500
            : summonSkillValue({ hasSummonSkill: id => called.skillIds?.includes(id) ?? false }, "legacy-will", 500, 1_000)
          : 0;
        const priorState = will ? previous?.toState() : undefined;
        const entrant = createBattleUnit({
          ...called,
          ...(will && priorState?.kind === "summon" ? { inheritedWillBps: [will, ...(priorState.inheritedWillBps ?? []).slice(0, 1)] } : {}),
          statuses: called.statuses.map(status => status.statusId === "stealthed" ? { ...status, pendingStart: true } : status),
        }, battle.mode);
        if (previous?.kind === "summon" && entrant.hasSummonSkill("passing-torch") && previous.hp > 0) {
          applyStatus(battle, collector, actionId, entrant.id, entrant,
            { kind: "status", statusId: "shield", amount: previous.hp, remainingRounds: 2 }, random, rules, undefined, "passing-torch");
        }
        battle.replaceSummon(entrant);
        for (const queue of [pending, downedActions]) {
          for (let index = queue.length - 1; index >= 0; index--) {
            if (queue[index].order.actorId === called.id) queue.splice(index, 1);
          }
        }
        collector.emit({ type: "SummonCreated", actionId, sourceId: actor.id, targetId: called.id, label: called.label });
        if (ability.id === "summon_super_cicada_escape") {
          applyStatus(battle, collector, actionId, entrant.id, entrant,
            { kind: "status", statusId: "shield", amount: entrant.level * 3, remainingRounds: 2 }, random, rules, ability);
        } else if (isCicadaEscape(ability.id)) {
          const cost = Math.floor(entrant.baseStats.maxHp * (ability.id === "summon_cicada_escape" ? 45 : 30) / 100);
          const hp = entrant.setResource("hp", entrant.hp - cost);
          collector.emit({ type: "DamageApplied", actionId, sourceId: entrant.id, targetId: entrant.id,
            damageKind: "direct", damageOrigin: "passive", basePower: cost, amount: hp.before - hp.after,
            hpBefore: hp.before, hpAfter: hp.after, trigger: "self-sacrifice" });
        }
        applySoulEntry(battle, collector, actionId, battle.getUnit(called.id), random, rules);
        applyStarEntry(battle, collector, actionId, battle.getUnit(called.id), random);
        queueSummonEntryTalent(battle, called, random, actionId, pending, orders.length + actionNumber);
      }
    } else if (ability.id === "callNascentSpirit") {
      const called = options.calledSummons?.[actor.id];
      const occupant = called ? battle.findUnit(called.id) : undefined;
      if (actor.kind === "hero" && called?.kind === "nascent-spirit" && !occupant?.isActive()) {
        // After the nascent spirit in the same slot falls or leaves, the newly summoned nascent spirit replaces it.
        if (occupant) battle.replaceSummon(createBattleUnit(called, battle.mode));
        else battle.addUnit(createBattleUnit(called, battle.mode));
        collector.emit({ type: "SummonCreated", actionId, sourceId: actor.id, targetId: called.id, label: called.label });
      }
    } else if (ability.id === "useItem" && itemSlot !== undefined) {
      // Medicine Spirit (yaoling): a tier-3 medicine used by the hero or its pet does not use up the medicine slot.
      const usedMedicine = selectedConsumable?.item.combatEffect;
      const ownerId = actor instanceof SummonUnit ? actor.summonOwnerId : actor.id;
      const spiritHolder = usedMedicine?.kind === "medicine" && usedMedicine.tier === 3 && ownerId !== undefined
        ? battle.findUnit(ownerId) : undefined;
      const spirit = spiritHolder?.removeStatuses(status => status.statusId === "lingyueMedicineSpirit") ?? [];
      if (spiritHolder && spirit.length > 0) emitStatusRemovals(collector, actionId, actor.id, spiritHolder.id, spirit);
      const consumed = spirit.length > 0 && selectedConsumable
        ? { item: selectedConsumable.item, quality: selectedConsumable.slot.quality, remainingQuantity: selectedConsumable.slot.quantity }
        : itemOwner.consumeConsumable(itemSlot);
      if (consumed) {
        collector.emit({
          type: "ConsumableUsed",
          actionId,
          actorId: actor.id,
          itemId: consumed.item.id,
          slotIndex: itemSlot,
          ...(consumed.quality === undefined ? {} : { quality: consumed.quality }),
          remainingQuantity: consumed.remainingQuantity,
          consumablesUsed: itemOwner.consumablesUsed,
          ...(spirit.length === 0 ? {} : { free: true }),
        });
        applyConsumableEffect(
          battle,
          collector,
          actionId,
          actor.id,
          consumed.item.id,
          consumed.item,
          consumed.quality,
          targets,
          rules,
          random,
        );
      }
    } else if (preparesTianceGuardedRush) {
      const target = targets[0];
      if (target !== undefined) {
        applyTianceGuardedRushCharge(
          battle,
          collector,
          actionId,
          actor.id,
          actor,
          target,
          random,
          rules,
          ability,
        );
      }
    } else if (ability.characterId !== undefined) {
      applyCharacterSkill(battle, collector, actionId, actor, ability.characterId, targets, random, rules);
    } else if (!ability.nativeSkillId && ability.sectId === "guigu" && guiguSkillKey(ability.id, ability.effect) !== undefined) {
      resolveGuiguSpell(battle, collector, actionId, actor, ability, targets, random, rules);
    } else if (ability.effect) {
      if (pendingAction.isTianceGuardedRushAuto === true
        && ability.id === "sect_tiance_breakthrough_guard_rush") {
        applyStatus(
          battle,
          collector,
          actionId,
          actor.id,
          actor,
          {
            kind: "status",
            statusId: "attackUp",
            remainingRounds: 1,
            amountBps: 2_000,
            attackScope: "physical",
            applyTo: "source",
          },
          random,
          rules,
          ability,
        );
      }
      if (ability.id === "basicAttack" && actor.hasSummonSkill("peach-feast")
        && rollSummonChance(battle, collector, random, actionId, actor.id, actor.id, "summon.peach-feast", 2_000)) {
        collector.peachFeastActionId = actionId;
      }
      applySummonBerserk(battle, collector, actionId, actor, ability, actorPassives, random);
      grantRampageStarBurstBeastRage(battle, collector, actionId, actor, ability, random, rules);
      const castRiverUpheavalLastRound = ability.id === "summon_river_upheaval" && actor.hasStatus("riverUpheavalCast");
      const effect = pendingAction.isTianceGuardedRushAuto === true
        && ability.id === "sect_tiance_breakthrough_guard_rush"
        && ability.effect.kind === "sequence"
        ? { ...ability.effect, effects: ability.effect.effects.filter((nestedEffect) => nestedEffect.kind !== "selfDamage") }
        : ability.effect;
      if ((ability.nativeSkillId ?? 0) >= 29000) {
        castTreasure(battle, collector, actionId, actor, ability, targets, random, rules);
      } else if (ability.nativeSkillId) {
        castNativeMove(battle,collector,actionId,actor,ability,targets,random,rules,order.targetAbilityId);
      } else applyEffect(
        battle,
        collector,
        actionId,
        actor.id,
        effect,
        targets,
        random,
        rules,
        ability,
        order.targetAbilityId,
        order.transformationCardId,
        ability.targetSelection === "all-enemies"
          ? targets.length
          : ability.targetSelection === "selected-plus-random"
          ? groupSpellTargetCount(battle, actor, ability, targets.length, targets[0])
          : targets.filter((target) => (order.targetIds ?? []).includes(target.id)).length,
      );
      if (ability.id === WULIANG_GALAN_ABILITY_ID) {
        actor.starTalentBattle.wuliangGalanUses = (actor.starTalentBattle.wuliangGalanUses ?? 0) + 1;
        if (hasSupportStarTalentSkill(actor, 8685)) {
          applyHeal(battle, collector, actionId, actor.id, actor, actor.level * 2, rules, 0, random);
        }
      }
      const blessing = actor.statuses.find(status => status.statusId === "tripleBlessing");
      const blessedStrike = blessing && ability.maximumTargets === 1 && ability.targetSide === "enemy"
        && (ability.energyCost ?? 0) === 0 && ability.nativeSkillId !== 1202 ? singleStrikeOf(effect) : undefined;
      if (blessing && blessedStrike && actor.isActive() && targets[0]?.isTargetable()
        && rollSummonChance(battle,collector,random,actionId,actor.id,targets[0].id,"sect-status",7500)) {
        const blesser = battle.findUnit(blessing.sourceId);
        // Chanxin low-level Biyou III: the status does not vanish after triggering.
        if (!blesser || !hasSupportStarTalentSkill(blesser, 11109)) {
          emitStatusRemovals(collector,actionId,actor.id,actor.id,actor.removeStatuses(s => s.statusId === "tripleBlessing"));
        }
        applyEffect(battle,collector,actionId,actor.id,blessedStrike,targets,random,rules,ability);
        // Chanxin Zidian III: after triggering, 20% chance to trigger once more.
        if (blesser && hasSupportStarTalentSkill(blesser, 8699) && actor.isActive() && targets[0].isTargetable()
          && starTalentRoll(battle,collector,random,actionId,blesser.id,actor.id,8699,"three-world-repeat",2000)) {
          applyEffect(battle,collector,actionId,actor.id,blessedStrike,targets,random,rules,ability);
        }
      }
      if (ability.id === "defend") applyDefendRecovery(collector, actionId, actor);
      if (actor.toState().sectId === "wuming_gu") {
        applyWumingNativeAfterAction(
          battle,
          collector,
          actionId,
          actor,
          ability,
          targets,
          random,
          rules,
        );
      }
      applyLingyuePostActionStatuses(
        battle,
        collector,
        actionId,
        actor,
        ability,
        targets,
        random,
        rules,
      );
      consumeAbilityStatus(actor, ability, actionId, collector, battle.round);
      applySummonAfterAction(
        battle, collector, actionId, actor, ability, targets, castRiverUpheavalLastRound, random, rules,
      );
      queueAutomaticCloneOrders(battle, collector, pending, scheduledCloneIds, random, true);
    }

    if (ability.id.endsWith("_rain_touch") && actor.hasStatus("lotusIntent")) {
      const removed = actor.removeStatuses((status) => status.statusId === "lotusIntent", 1);
      for (const status of removed) {
        collector.emit({
          type: "StatusRemoved",
          actionId,
          sourceId: actor.id,
          targetId: actor.id,
          statusId: status.statusId,
          sourceSkillId: status.sourceSkillId,
        });
      }
      actor.starTalentBattle.putuoLotusIntentUntilRound = undefined;
    }

    applyBoundActionDamage(
      battle,
      collector,
      actionId,
      actor,
      ability,
      boundBeforeAction,
      random,
      rules,
    );
    applySectDamageRecovery(battle, collector, actionId, actor.id, ability, targets, rules, random);
    clearNonRetainedWanshouBeastForm(battle, actor, ability, hadBeastFormBeforeAction, actionId, collector);

    applyEquipmentSealAfterRage(battle, collector, actionId, actor, ability, actorPassives, random, rules);
    resolveReactiveSet(battle, collector, actionId, actor, ability, targets, random, rules);

    if (breaksStealth) {
      removeStealth(battle.getUnit(actor.id), collector, actionId);
    }

    // The three base Tianmo Ambush (anxi) skills, even without star talents, leave a Night Shadow window usable outside stealth after
    // successful resolution at the native chance; the star talent chance is rolled in the same lifecycle.
    applyTianmoNightShadowLifecycle(
      battle,
      collector,
      actionId,
      actor,
      ability,
      starTalentActionDamageEvents(battle, collector, actionId, actor),
      random,
      rules,
      (nativeTalentId) => hasNativeStarTalent(actor, nativeTalentId),
    );

    applyStarBurstAfterAction(battle, collector, actionId, actor, ability, targets, random, rules);
    applyGuiguAfterAction(battle, collector, actionId, actor, ability, targets, random, rules);
    applyStarTalentPhysicalAfterAction(battle, collector, actionId, actor, ability, targets, random, rules);
    applyStarTalentMingwangAfterAction(battle, collector, actionId, actor, ability, targets, random, rules);
    applyUnderworldCompanionStarTalents(battle, collector, actionId, actor, random, rules);
    if (ability.id.endsWith("_life_death_judgment") && hasSupportStarTalentSkill(actor, 9545)) {
      queueCompanionsAfterJudgment(battle, collector, actor, targets[0], pending, orders.length + actionNumber);
    }
    applyPutuoMidBattleSpirit(battle, collector, actionId, random);
    if (ability.soulFormula && hasSupportStarTalentSkill(actor, 9508)) {
      applyStatus(battle, collector, actionId, actor.id, actor,
        { kind: "status", statusId: "senluo", remainingRounds: 3 }, random, rules, ability);
    }
    applyStarTalentSealAfterAction(battle, collector, actionId, actor, ability, targets, random, rules);
    applyThunderOathAfterAction(battle, collector, actionId, actor, ability, random);
    const soulHarvestStarForce = evaluateStarTalentSeal({ actor: actor.toState(), abilityId: ability.id, ability })
      .rules.find(rule => rule.nativeSkillId === 8301);
    if (soulHarvestStarForce) {
      applyWumingStarForceRecovery(battle, collector, actionId, actor,
        starTalentActionDamageEvents(battle, collector, actionId, actor), soulHarvestStarForce.nativeTalentId, random, ability);
    }
    if (actor.toState().sectId === "donghai_longgong"
      || actor.toState().sectId === "lingxiao_tiangong"
      || actor.toState().sectId === "mowang_shan") {
      applyStarTalentMagicAfterAction(battle, collector, actionId, actor, ability, targets, random, rules);
    }
    applyStarTalentSealAfterIncomingMagicDamage(battle, collector, actionId, ability, random, rules);

    // Zhuzai Chixiao I: in player battles, a taunt left by the caster is usually cleared after a hostile command executes;
    // a caster with 9554 keeps the status, and other taunts are still removed by the native round lifecycle.
    clearPvpTauntAfterHostileAction(battle, collector, actionId, actor, ability);
    applyDominionGuTaunt(battle, collector, actionId, actor, ability, random, rules);

    // Lingyue Yuezhou Lianjue: a second command is queued once only after the first action succeeds. The second command carries
    // an internal marker so the same order is not read again and appended recursively; the normal status is consumed after the second command
    // succeeds, and persistent nodes such as 13048 decide retention through status fields.
    queueLingyueSecondOrder(
      actor,
      ability,
      pendingAction,
      pending,
      orders.length + actionNumber,
      collector,
      actionId,
    );

    // Pansi Wange Biyou I/III: the counter updates only after the action passes resource and target checks.
    // Seal checks read the snapshot from before this action, so the first Hongyan Boming can still get +40%;
    // the pending bonus after the divine skill is kept only until the next Hongyan Boming.
    if (ability.id === PANSI_WANGE_LAMENT) {
      actor.starTalentBattle.pansiWangeLamentUses = (actor.starTalentBattle.pansiWangeLamentUses ?? 0) + 1;
      actor.starTalentBattle.pansiWangeNextLamentBonusPending = false;
    } else if (ability.tags.includes("rage")
      && (hasSealNativeStarTalent(actor, 9699) || hasSealNativeStarTalent(actor, 12112))) {
      actor.starTalentBattle.pansiWangeNextLamentBonusPending = true;
    }

    if (hadRighteousFury) {
      for (const status of actor.removeStatuses((status) => status.statusId === "righteousFury")) {
        collector.emit({
          type: "StatusRemoved",
          actionId,
          sourceId: actor.id,
          targetId: actor.id,
          statusId: status.statusId,
          sourceSkillId: status.sourceSkillId,
        });
      }
    }

    afterTreasureAction(battle, collector, actionId, actor, ability, actionStart, random, rules);
    settleSoulAfterAction(battle, collector, actionId, actor, ability);
    settleNightWitchSeals(battle, collector, random);
    collector.emit({
      type: "ActionFinished",
      actionId,
      actorId: actor.id,
      abilityId: ability.id,
    });
    // Team withdrawal ends PvE immediately. PvP settles at round end without changing hero life states.
    if (ability.id === "soul_qixing_fangcun_cloud-somersault" && battle.mode !== "pvp"
      && collector.events.some(event => event.type === "FleeResolved" && event.actionId === actionId && event.success
        && battle.findUnit(event.actorId)?.side === actor.side)) {
      forcedOutcome = { winner: oppositeSide(actor.side), defeatedSides: [], reason: "escape", escapedSide: actor.side };
      break;
    }

    releaseSwallowedOwners(battle, collector, actionId);
    enterRelief(actionId, actionStart);
    resolveFormationAfterAction(battle, collector, actionId, actor);
    applyJinxuanStrategy(battle, collector, actionId, actor, order, pending);
    if (actor.isActive() && actor.hasSummonSkill("mhxy-super-agility") && !pendingAction.forcedNext
      && !pendingAction.isSoulEntryAction && !actor.hasStatus("resting") && !ability.id.endsWith("_spell_buildup")
      && rollSummonChance(battle, collector, random, actionId, actor.id, actor.id, "summon.super-agility", 500)) {
      pending.push({ order: { ...order, starBurst: undefined }, index: orders.length + actionNumber, forcedNext: true });
    }
  }

  if (forcedOutcome !== null) {
    collector.emit({ type: "BattleEnded", ...forcedOutcome });
    // The final round still consumes this resolved round; the server links this round's events with nextState.round - 1;
    // no round-end damage over time, status or energy side effects run.
    battle.advanceRound();
    return { nextState: battle.toState(), events: collector.events, outcome: forcedOutcome };
  }

  // Only commands still not revived after the action chain ends are finally voided; no resources are spent while suspended.
  for (const action of downedActions) {
    const reason = battle.getUnit(action.order.actorId).condition;
    if (reason !== "downed" && reason !== "ghost" && reason !== "exited") continue;
    const actionId = `r${state.round}-a${++actionNumber}`;
    collector.emit({ type: "ActionSelected", actionId, actorId: action.order.actorId,
      abilityId: action.order.abilityId, effectiveSpeed: effectiveActionSpeed(battle, action.order) });
    collector.emit({ type: "ActionSkipped", actionId, actorId: action.order.actorId,
      abilityId: action.order.abilityId, reason });
  }

  const endStart = collector.events.length;
  resolveRoundEnd(battle, collector, random, rules, orders);
  releaseSwallowedOwners(battle, collector, "round-end");
  enterRelief("round-end", endStart);
  for (const unit of collector.azureLuanUsers ?? []) {
    const id = unit.id;
    if (!unit.isActive() || battle.findUnit(id) !== unit) continue;
    for (const status of [
      { statusId: "attackDown", amount: 0, amountBps: 2_000, attackScope: "physical" },
      { statusId: "speedDown", amount: Math.floor(unit.baseStats.speed / 5) },
    ] as const) {
      const penalty = { ...status, sourceId: id, sourceSkillId: "azure-luan", remainingRounds: 1 };
      unit.applyStatusInstance(penalty);
      collector.emit({ type: "StatusApplied", actionId: "round-end", targetId: id, ...penalty });
    }
  }
  treasureCleanses(battle, collector, collector.events.slice(endStart), random);
  syncSoulRevenge(battle, collector, "round-end");
  accumulateFormationMorale(battle, collector, collector.events);
  collector.emit({ type: "RoundEnded" });
  const outcome = determineBattleOutcome(battle);
  if (outcome) {
    collector.emit({ type: "BattleEnded", ...outcome });
  }
  battle.advanceRound();

  return { nextState: battle.toState(), events: collector.events, outcome };
}

interface FleeActionResult {
  outcome: BattleOutcome | null;
}

function resolveFleeAction(
  battle: Battle,
  collector: EventCollector,
  actor: BattleUnit,
  actionId: string,
  automatic: boolean,
  random: RandomSource,
): FleeActionResult {
  const mpBefore = actor.mp;
  collector.emit({
    type: "ActionStarted",
    rootAction: true,
    actionId,
    actorId: actor.id,
    abilityId: "flee",
    mpCost: 0,
    mpBefore,
    mpAfter: mpBefore,
    energyCost: 0,
    energyBefore: 0,
    energyAfter: 0,
  });

  const rateRollBps = readRoll(random, {
    round: battle.round,
    actionId,
    sourceId: actor.id,
    targetId: actor.id,
    checkId: "flee-success-rate",
  });
  const probabilityBps = fleeSuccessRateBps(rateRollBps);
  const successRollBps = readRoll(random, {
    round: battle.round,
    actionId,
    sourceId: actor.id,
    targetId: actor.id,
    checkId: "flee-success",
  });
  const success = successRollBps < probabilityBps;
  collector.emit({
    type: "ChanceRolled",
    actionId,
    sourceId: actor.id,
    targetId: actor.id,
    checkId: "flee-success",
    probabilityBps,
    rollBps: successRollBps,
    success,
  });

  if (success && actor.kind === "summon") {
    actor.forceEscapeExit();
  }
  collector.emit({
    type: "FleeResolved",
    actionId,
    actorId: actor.id,
    automatic,
    probabilityBps,
    success,
  });
  collector.emit({
    type: "ActionFinished",
    actionId,
    actorId: actor.id,
    abilityId: "flee",
  });

  if (!success || actor.kind === "summon") {
    return { outcome: null };
  }

  return {
    outcome: {
      winner: oppositeSide(actor.side),
      defeatedSides: [],
      reason: "escape",
      escapedSide: actor.side,
    },
  };
}

export function determineBattleOutcome(state: BattleState): BattleOutcome | null;
export function determineBattleOutcome(battle: Battle): BattleOutcome | null;
export function determineBattleOutcome(input: BattleState | Battle): BattleOutcome | null {
  const battle = input instanceof Battle ? input : Battle.fromState(input);
  const oursDefeated = battle.isSideFullyDefeated("ours");
  const enemyDefeated = battle.isSideFullyDefeated("enemy");

  if (!oursDefeated && !enemyDefeated) {
    return null;
  }

  return {
    // PVE is settled after round-end effects: a defeated player side loses,
    // even if the enemy side was defeated earlier in this round.
    winner: oursDefeated ? "enemy" : "ours",
    defeatedSides: [
      ...(oursDefeated ? ["ours" as const] : []),
      ...(enemyDefeated ? ["enemy" as const] : []),
    ],
    reason: "complete-defeat",
  };
}

function assertOneOrderPerActor(orders: RoundOrders): void {
  const actorIds = new Set<UnitId>();
  for (const order of orders) {
    if (actorIds.has(order.actorId)) {
      throw new Error(`本回合指令中 ${order.actorId} 有不止一个行动。`);
    }
    actorIds.add(order.actorId);
  }
}

function forcesBasicAttack(battle: Battle, actor: BattleUnit, order: RoundOrder): boolean {
  if (actor.statuses.some(status => status.statusId === "feared" && (status.activeFromRound ?? 0) <= battle.round)) return false;
  return actor.hasStatus("frenzy") || actor.hasStatus("confused")
    || (actor.hasStatus("chaosSeal") && blockedBySeal(getAbility(order.abilityId), "physicalAndSpell"));
}

/**
 * Sort by the command that will actually run: units under madness or confusion (including dungeon confusion) are changed to basic attack when acting,
 * so they cannot borrow the original command's priority or speed to act first. The locked attack of the Yi Shou Wei Gong charge is unaffected; system unit commands are decided by dungeon scripts at action time.
 */
function sortingOrder(battle: Battle, action: PendingAction): RoundOrder {
  const actor = battle.getUnit(action.order.actorId);
  if (action.isTianceGuardedRushAuto === true || actor.kind === "system") return action.order;
  if (forcesBasicAttack(battle, actor, action.order)) {
    return { actorId: actor.id, abilityId: "basicAttack" };
  }
  return battle.lifecycle?.orderForActor?.(battle, action.order) ?? action.order;
}

function sortPending(battle: Battle, pending: PendingAction[]): void {
  if (pending.length < 2) return;
  // Actions can change speeds and orders. Keys are valid only for this selection.
  const ranked = pending.map(action => {
    const order = action.resumedOrder === undefined ? sortingOrder(battle, action) : undefined;
    return {
      action,
      priority: order ? getAbility(order.abilityId).actionPriority ?? 0 : 0,
      speed: order ? effectiveActionSpeed(battle, order) : 0,
    };
  });
  ranked.sort((left, right) => {
    const a = left.action, b = right.action;
    if (a.resumedOrder !== undefined || b.resumedOrder !== undefined) {
      if (a.resumedOrder === undefined) return -1;
      if (b.resumedOrder === undefined) return 1;
      return a.resumedOrder - b.resumedOrder;
    }
    if (a.forcedNext !== b.forcedNext) return a.forcedNext ? -1 : 1;
    return right.priority - left.priority || right.speed - left.speed
      || a.order.actorId.localeCompare(b.order.actorId) || a.index - b.index;
  });
  for (const [index, entry] of ranked.entries()) pending[index] = entry.action;
}

/**
 * Xunfeng Mozhen: while the caster is on the field, every unit's speed becomes a random value between the lowest and highest speed of living units on the field,
 * hashed stably by round and unit, so sorting and display agree within a round.
 */
function xunfengDomainSpeed(battle: Battle, actor: BattleUnit): number | undefined {
  const caster = battle.units.find(unit => unit.isActive() && unit.hasStatus("xunfengDomain"));
  if (caster === undefined) return undefined;
  const speeds = battle.units.filter(unit => unit.isActive()).map(unit => unit.effectiveStats().speed);
  const minimum = Math.min(...speeds);
  const maximum = Math.max(...speeds);
  let hash = 2_166_136_261;
  for (const char of `${battle.round}|${caster.id}|${actor.id}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16_777_619) >>> 0;
  return minimum + hash % (maximum - minimum + 1);
}

/**
 * Wanshouling beast-form skills (bite, flying strike, frenzied combo, trample, and so on): with no beast form at round start, cast this path's Beast God Possession (shoushen futi) this round instead,
 * keeping the original command's primary target; action speed and cost follow Beast God Possession.
 */
function withMissingStatusFallback(battle: Battle, action: PendingAction): PendingAction {
  const ability = getAbility(action.order.abilityId);
  const fallbackId = ability.missingStatusFallbackAbilityId;
  if (fallbackId === undefined || ability.requiresStatus === undefined) return action;
  if (battle.getUnit(action.order.actorId).hasStatus(ability.requiresStatus)) return action;
  const fallback = getAbility(fallbackId);
  const targetIds = action.order.targetIds?.slice(0, Math.max(1, fallback.maximumTargets));
  return {
    ...action,
    order: { ...action.order, abilityId: fallbackId, ...(targetIds === undefined ? {} : { targetIds }) },
    fallbackFromAbilityId: ability.id,
  };
}

function effectiveActionSpeed(battle: Battle, order: RoundOrder): number {
  const actor = battle.getUnit(order.actorId);
  const steed = battle.units.some(unit => unit.kind === "summon" && (unit === actor || unit.summonOwnerId === actor.id)
    && unit.isActive() && battle.round - unit.entryRound < 5 && unit.hasSummonSkill("cloud-steed"));
  const baseSpeed = xunfengDomainSpeed(battle, actor) ?? actor.effectiveStats().speed * (steed ? 1.1 : 1);
  const ability = getAbility(order.abilityId);
  const abilityMultiplierBps = ability.nativeSkillId === 3209 && actor.hasStatus("spellCharge") ? 18000 : Math.max(0, ability.actionSpeedMultiplierBps ?? BASIS_POINTS);
  // Zhiniao Aoxiang: the attached unit's action speed this round rises to 150%.
  const formationSpeedBps = actor.statuses.reduce((best, status) => (
    status.statusId === "formationSkill" && status.actionSpeedBps !== undefined ? Math.max(best, status.actionSpeedBps) : best
  ), BASIS_POINTS);
  return Math.floor(
    baseSpeed
      * abilityMultiplierBps
      / BASIS_POINTS
      * formationSpeedBps / BASIS_POINTS,
  );
}

/** Rage gained and share of max MP restored by defending: defending adds 5 rage and restores 5% MP. */
const DEFEND_RAGE_GAIN = 5;
const DEFEND_MANA_BPS = 500;

/** Defend: besides halving physical damage this round (skill effect), adds rage and restores MP; rage-locked units gain no rage (restoreRage blocks it). */
function applyDefendRecovery(collector: EventCollector, actionId: string, actor: BattleUnit): void {
  gainRage(collector, actor, actor.id, DEFEND_RAGE_GAIN, actionId);
  const mana = actor.restoreMp(Math.floor(actor.baseStats.maxMp * DEFEND_MANA_BPS / BASIS_POINTS));
  if (mana.after > mana.before) {
    collector.emit({
      type: "ManaRestored",
      actionId,
      sourceId: actor.id,
      targetId: actor.id,
      amount: mana.after - mana.before,
      mpBefore: mana.before,
      mpAfter: mana.after,
    });
  }
}

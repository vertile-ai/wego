import { starTalentEffectId } from "../star-talents";
import { Battle } from "../battle";
import { STAR_MOON_SKILL_ID } from "../skill-level";
import { evaluateStarTalentPhysical, LIFE_BREATH_STAR_FORCE_STACKS, starTalentPhysicalRulesFor } from "../star-talent-physical";
import { CELESTIAL_BARRIER_MAGIC_DEFENSE_BONUS_BPS, CELESTIAL_BARRIER_SEAL_RESISTANCE_BPS, SILKWORM_COCOON_PHYSICAL_DEFENSE_BONUS_BPS, SILKWORM_COCOON_SEAL_RESISTANCE_BPS } from "../sets";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition, BattleEvent, StatusInstance, UnitId } from "../types";
import { applyDamageRecovery, applyTianceExtraHpCost, applyTianceHiddenEdgeFatigueAvoidance, applyTianceHiddenEdgeFollowUp, applyTianceHiddenEdgeWarMarchFatiguePrevention, applyTianceSweepPetFollowUp, hasTianceAmbush } from "./sect-tiance";
import { applyTiangongRageThunderCombo, applyTiangongThunderProgression, applyTiangongThunderShock, applyTiangongTianweiAfterAction } from "./sect-tiangong";
import { applyTianmoColdCherrySlowBonus, applyTianmoDefeatRewards, applyTianmoLowHpExecute, applyTianmoPlantPoisonLifecycle, applyTianmoShadowAssault, applyTianmoStealthDamageReduction } from "./sect-tianmo";
import { applyWanshouBeastRageLifecycle, applyWanshouBreakAirLifecycle, applyWanshouCleaveAfterAction, applyWanshouRampageAfterAction, applyWanshouRestSuppression, applyWanshouSkyHuntLifecycle, extendWanshouBeastForm, extendWanshouBeastRage, extendWanshouBeastFormAtRoundEnd, extendWanshouBeastFormOnAcquire } from "./sect-wanshou";
import { applyWumingStarForceRecovery, applyWumingWindGuardLifecycle, isWumingExtendableBuff } from "./sect-wuming";
import { applyStarTalentLifeBreath, applyWuzhuangExtraAttack, applyWuzhuangLifeBreathLifecycle, consumeWuzhuangSwordIntentAfterCritical } from "./sect-wuzhuang";
import { gainRage } from "./character-skills";
import { type EventCollector, type RandomSource, type StarTalentDamageEvent, readRoll } from "./shared";
import { emitStarTalentStatusApplied, hasSealNativeStarTalent } from "./star-talent-seal";
import { applyStatus, emitStatusRemovals, hasSealTypeStatus, isSealTypeStatusId } from "./status";

/**
 * Entry statuses from physical star talents are created only once, in the first round. The node text gives the
 * status name and round count; shengsheng buxi's recovery over time reuses WEGO's existing shengsheng buxi
 * settings, and fenglin's seal resistance is stored in a dedicated status at the 15% given in the native text.
 */
export function resolveStarTalentPhysicalAtRoundStart(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (battle.round !== 1) return;
  for (const unit of battle.units) {
    if (!unit.isActive()) continue;
    const actionId = `r${battle.round}-star-talent-entry-${unit.id}`;
    if (hasNativeStarTalent(unit, 9752) || hasNativeStarTalent(unit, 9765)
      || hasSealNativeStarTalent(unit, 9791) || hasSealNativeStarTalent(unit, 12204)) {
      // Battle fixtures that skip initializeBattleSets may already carry the base status; only top up the base
      // duration once, so statuses already handled by the entry set path are not extended twice.
      for (const current of [...unit.statuses].filter(status => (
        isWumingExtendableBuff(status)
          && (status.remainingRounds <= 3 || status.statusId === "attackUp" && status.remainingRounds <= 1)
      ))) {
        const extended = { ...current, remainingRounds: current.remainingRounds + 4 };
        unit.applyStatusInstance(extended);
        emitPhysicalStatusApplied(collector, actionId, unit.id, unit, extended);
      }
    }
    const lifeBreathTalentId = [9253, 9266].find((nativeTalentId) => hasNativeStarTalent(unit, nativeTalentId));
    if (lifeBreathTalentId !== undefined
      && !unit.statuses.some((status) => (
        status.statusId === "lifeBreath"
          && status.sourceSkillId === `star-talent.${lifeBreathTalentId}`
      ))) {
      // Lanyu 3: 5 layers for 4 rounds.
      applyStarTalentLifeBreath(
        battle,
        collector,
        actionId,
        unit.id,
        unit,
        lifeBreathTalentId,
        4,
        random,
        rules,
        undefined,
        LIFE_BREATH_STAR_FORCE_STACKS,
      );
    }

    const windLinTalentId = [9751, 9764].find((nativeTalentId) => hasNativeStarTalent(unit, nativeTalentId));
    if (windLinTalentId !== undefined
      && !unit.statuses.some((status) => (
        status.statusId === "windLin"
          && status.sourceSkillId === `star-talent.${windLinTalentId}`
      ))) {
      applyStatus(
        battle,
        collector,
        actionId,
        unit.id,
        unit,
        { kind: "status", statusId: "windLin", remainingRounds: 3, amountBps: 1_500 },
        random,
        rules,
        undefined,
        `star-talent.${windLinTalentId}`,
      );
    }

    const dingShenTalentId = [8557, 8570].find((nativeTalentId) => hasNativeStarTalent(unit, nativeTalentId));
    if (dingShenTalentId !== undefined
      && !unit.statuses.some((status) => (
        status.statusId === "defenseUp"
          && status.defenseScope === "magic"
          && status.sourceSkillId === `star-talent.${dingShenTalentId}`
      ))) {
      // WEGO setting; the native text only confirms "raises magic defense" without an amount. Reuses the existing
      // fixed 300 magic defense of linggua sanjie, keeping a runnable status model and a clear evidence boundary.
      applyStatus(
        battle,
        collector,
        actionId,
        unit.id,
        unit,
        { kind: "status", statusId: "defenseUp", remainingRounds: 3, amount: 300, defenseScope: "magic" },
        random,
        rules,
        undefined,
        `star-talent.${dingShenTalentId}`,
      );
    }

    const celestialBarrierTalentId = [8969, 8982].find((nativeTalentId) => hasNativeStarTalent(unit, nativeTalentId));
    if (celestialBarrierTalentId !== undefined
      && !unit.statuses.some((status) => (
        status.statusId === "setCelestialBarrier"
          && status.sourceSkillId === `star-talent.${celestialBarrierTalentId}`
      ))) {
      // The offline text states entry grants 3 rounds of tiangang fazhang; the magic defense and seal resistance amounts reuse
      // WEGO's existing tiangang fazhang settings (15% each), without guessing another set of values from the text.
      applyStarTalentSetStatus(
        collector,
        actionId,
        unit,
        celestialBarrierTalentId,
        "setCelestialBarrier",
        3,
      );
    }
  }
}

/**
 * Consumes post-action effects of physical star talents that can be fully determined from existing round events.
 *
 * The main action resolver calls this after an action's normal effects, sect recovery and star-burst effects.
 * Only dedicated battle markers whose lifecycle the native text states are stored here; target selection,
 * pre-damage chances and summon frenzy are still consumed explicitly by the main resolver before damage.
 */
export function applyStarTalentPhysicalAfterAction(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: readonly BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const starRules = evaluateStarTalentPhysical({
    actor: actor.toState(),
    abilityId: ability.id,
    ability,
    target: targets[0]?.toState(),
    allies: battle.unitsOn(actor.side).map((unit) => unit.toState()),
    isMonsterBattle: battle.mode === "pve",
  }).rules;
  const hasBattleLifecycle = starRules.length > 0 || battle.units.some((unit) => (
    hasNativeStarTalent(unit, 9372)
      || hasNativeStarTalent(unit, 9392)
      || hasNativeStarTalent(unit, 9393)
      || hasNativeStarTalent(unit, 9397)
      || hasNativeStarTalent(unit, 9252)
      || hasNativeStarTalent(unit, 9265)
      || hasNativeStarTalent(unit, 9259)
      || hasNativeStarTalent(unit, 9253)
      || hasNativeStarTalent(unit, 9266)
      || hasNativeStarTalent(unit, 9260)
      || hasNativeStarTalent(unit, 9268)
      || hasNativeStarTalent(unit, 9272)
      || hasNativeStarTalent(unit, 9369)
      || hasNativeStarTalent(unit, 9370)
      || hasNativeStarTalent(unit, 9371)
      || hasNativeStarTalent(unit, 9374)
      || hasNativeStarTalent(unit, 9382)
      || hasNativeStarTalent(unit, 9383)
      || hasNativeStarTalent(unit, 9384)
      || hasNativeStarTalent(unit, 9386)
      || hasNativeStarTalent(unit, 9387)
      || hasNativeStarTalent(unit, 9388)
      || hasNativeStarTalent(unit, 9396)
      || hasNativeStarTalent(unit, 11815)
      || hasNativeStarTalent(unit, 11816)
      || hasNativeStarTalent(unit, 11817)
      || hasNativeStarTalent(unit, 11823)
      || hasNativeStarTalent(unit, 9751)
      || hasNativeStarTalent(unit, 9764)
      || hasNativeStarTalent(unit, 9755)
      || hasNativeStarTalent(unit, 9756)
      || hasNativeStarTalent(unit, 9769)
      || hasNativeStarTalent(unit, 9757)
      || hasNativeStarTalent(unit, 9770)
      || hasNativeStarTalent(unit, 9758)
      || hasNativeStarTalent(unit, 9771)
      || hasNativeStarTalent(unit, 9759)
      || hasNativeStarTalent(unit, 9772)
      || hasNativeStarTalent(unit, 9752)
      || hasNativeStarTalent(unit, 9765)
      || hasNativeStarTalent(unit, 9754)
      || hasNativeStarTalent(unit, 9767)
      || hasSealNativeStarTalent(unit, 9791)
      || hasSealNativeStarTalent(unit, 12204)
      || hasNativeStarTalent(unit, 9768)
      || hasSealNativeStarTalent(unit, 9793)
      || hasSealNativeStarTalent(unit, 12206)
  ));
  if (!hasBattleLifecycle) {
    settleStarTalentPhysicalReactions(battle, collector, random, rules, battle.round);
    return;
  }

  const hasTalent = (nativeTalentId: number): boolean => starRules.some((rule) => starTalentEffectId(rule.nativeTalentId) === nativeTalentId);

  // Wuzhuang zidian 1/chengguang 2: chuanyun zhan's extra attack is checked only once per action.
  // The follow-up reuses the first physical segment of the current skill and carries the existing extra-segment marker, so it cannot re-enter this post-processor.
  applyWuzhuangExtraAttack(battle, collector, actionId, actor, ability, targets, random, rules);

  const actionDamage = starTalentActionDamageEvents(battle, collector, actionId, actor);
  applyTianceSweepPetFollowUp(battle, collector, actionId, actor, ability, actionDamage, random, rules);
  applyTianceExtraHpCost(battle, collector, actionId, actor, ability, random, rules);
  applyTianceHiddenEdgeFatigueAvoidance(battle, collector, actionId, actor, ability, actionDamage, random);
  applyTianceHiddenEdgeWarMarchFatiguePrevention(battle, collector, actionId, actor, ability, actionDamage);
  // Low-HP-on-hit nodes must be consumed after every actual HP-loss event; this is a catch-all post-action entry,
  // and if the main damage pipeline already called it, the helper dedupes by the same action/check.
  for (const incomingDamage of collector.events.filter((event): event is StarTalentDamageEvent => (
    event.type === "DamageApplied"
      && event.actionId === actionId
      && (event.damageKind === "physical" || event.damageKind === "magic")
  ))) {
    applyStarTalentPhysicalAfterIncomingDamage(battle, collector, incomingDamage, random, rules);
  }

  // Anxi Zidian I: Gangqie consumes poisonErosion, before the plant poisons of this action can grant a new one.
  if (hasTalent(11300) && ability.id === "sect_tianmo_li_shadow_strike_silent_kill") {
    emitStatusRemovals(collector, actionId, actor.id, actor.id,
      actor.removeStatuses((status) => status.statusId === "poisonErosion"));
  }

  // Tianmo star-talent plant poison and the hanying sixue replacement are consumed after physical damage completes; placed before the yeying clear
  // so the yeying status still active at the start of this attack can be observed.
  applyTianmoPlantPoisonLifecycle(
    battle,
    collector,
    actionId,
    actor,
    ability,
    actionDamage,
    random,
    rules,
    hasTalent,
  );

  applyTianmoDefeatRewards(battle, collector, actionId, actor, ability, actionDamage, random, rules);
  applyTianmoShadowAssault(battle, collector, actionId, actor, ability, random, rules, hasTalent);
  applyTiangongTianweiAfterAction(battle, collector, actionId, actor, ability, random);

  // Tianwei chengguang 3: after nulei's first hit, check the spell combo only once; on success, it cannot trigger again
  // for five following rounds counted from this round. Zidian 3's star-talent kuangnu leizhan uses the nulei effect doubled,
  // so its 12% also doubles to 24% per the native text. The extra segment reuses the original skill effect and does not re-enter
  // this post-processor, so it never recursively triggers combos or double-increments zidian 3 stacks.
  applyTiangongRageThunderCombo(battle, collector, actionId, actor, ability, targets, random, rules,
    hasTalent(8973) ? 8973 : hasTalent(8986) ? 8986 : undefined);

  if (hasTalent(8979) && ability.id === "star_tianwei_rage_thunder_slash") {
    actor.starTalentBattle.tiangongRageThunderSlashDamageStacks = Math.max(0,
      actor.starTalentBattle.tiangongRageThunderSlashDamageStacks ?? 0) + 1;
  }

  // Tianwei zidian 1/biyou 1 update cross-round counters after leiting zhan; the main resolver reads these fields before damage.
  applyTiangongThunderProgression(battle, actor, ability, hasTalent(8977), hasTalent(8987));

  // Tianmo anxi lanyu 1: only consumes the event of entering stealth in this action; damage reduction applies for one round starting after this action.
  if (hasTalent(8891) || hasTalent(11304)) {
    applyTianmoStealthDamageReduction(battle, collector, actionId, actor, ability, random, rules);
  }

  // Tianmo anxi chengguang 3: after the original lianyou zhan/gangqie damage event, check for low-HP targets and add one direct damage hit.
  if ((hasTalent(8896) || hasTalent(11309))
    && (ability.id === "sect_tianmo_li_shadow_strike_night_blade"
      || ability.id === "sect_tianmo_li_shadow_strike_silent_kill")) {
    applyTianmoLowHpExecute(
      battle,
      collector,
      actionId,
      actor,
      ability,
      actionDamage,
      random,
      rules,
      hasTalent(8896) ? 8896 : 11309,
    );
  }

  // Tianmo anxi breakthrough biyou 2: hanying sixue has already applied frost, then the fixed slow effect rises by ten percentage points.
  if (hasTalent(8898) && ability.id === "soul_tianmo_li_cold-cherry-snow") {
    applyTianmoColdCherrySlowBonus(battle, collector, actionId, actor);
  }

  // Wuming star power: after a physical attack hits, restores HP, injury and mana by the damage result.
  // A knockout no longer rolls the 20% chance and triggers as the guaranteed case in the native text.
  if (hasTalent(2321) || hasTalent(2322)) {
    applyWumingStarForceRecovery(
      battle,
      collector,
      actionId,
      actor,
      actionDamage,
      hasTalent(2321) ? 2321 : 2322,
      random,
      ability,
    );
  }

  // Cangfeng chengguang 3: when dealing damage in the same round as being revived, restores HP equal to 20% of the damage result.
  if ((hasTalent(8599) || hasTalent(11012)) && actor.runeBattle.revivedRound === battle.round) {
    applyDamageRecovery(collector, actionId, actor, actionDamage, 2_000);
  }

  // Tianwei zidian 2: after leiting zhan hits, applies the actual jinglei zhan status at 35%.
  // The defense-down amount keeps the 20 points of the current jinglei zhan skill definition rather than guessing a new value from the node text.
  if (hasTalent(8978) && ability.id === "sect_lingxiao_tiangong_thunder_guard_thunder_cut") {
    applyTiangongThunderShock(battle, collector, actionId, actor, ability, actionDamage, random, rules);
  }

  // Cangfeng qingming: after hengsao tianxia knocks out a target, the unfinished segments continue on a random target.
  // The follow-up uses only the current skill's existing multi-segment damage parameters and does not copy a new skill definition.
  if ((hasTalent(8593) || hasTalent(11006)) && battle.mode === "pve"
    && ability.id === "sect_tiance_hidden_edge_war_march") {
    applyTianceHiddenEdgeFollowUp(battle, collector, actionId, actor, ability, targets, random, rules);
  }

  // Nushou biyou 3: cancels the rest caused by this frenzy combo when it does not knock out a target.
  if ((hasTalent(9394) || hasTalent(11821))
    && ability.id === "sect_wanshou_ling_rampage_rushdown") {
    applyWanshouRestSuppression(battle, collector, actionId, actor, actionDamage, hasTalent(11821), random);
  }

  // Changkong lanyu 2: shoushen futi lasts one extra round when gained.
  if (hasTalent(9364) || hasTalent(9377)) {
    extendWanshouBeastFormOnAcquire(collector, actionId, actor);
  }

  // Flying-strike consumption of down stacks, nushou frenzy renewal after a knockout, and wuzhuang shengsheng buxi triggers
  // must all be read after this damage and normal status effects, so the same attack is not counted toward itself early.
  applyWanshouSkyHuntLifecycle(battle, collector, actionId, actor, ability, actionDamage);
  applyWanshouBeastRageLifecycle(battle, collector, actionId, actor, ability, actionDamage, random, rules);
  consumeWuzhuangSwordIntentAfterCritical(collector, actionId, actor, actionDamage);
  applyWuzhuangLifeBreathLifecycle(battle, collector, actionId, actor, ability, actionDamage, random, rules);
  applyWanshouBreakAirLifecycle(battle, collector, actionId, actor, ability, actionDamage, random, rules);
  applyWumingWindGuardLifecycle(battle, collector, actionId, actor, ability, targets, random, rules);
  applyWanshouCleaveAfterAction(battle, collector, actionId, actor, ability, actionDamage, random);
  applyWanshouRampageAfterAction(battle, collector, actionId, actor, ability, targets, actionDamage, random, rules);
  settleStarTalentPhysicalReactions(battle, collector, random, rules, battle.round);
}

/**
 * Handles new events since the previous call: sealed, seal removed, downed, damaged, frenzy and possession ended.
 * These triggers are not limited to the unit's own actions. activeRound is the round "this round" effects apply
 * to; for expiries at round end it is the next round.
 */
export function settleStarTalentPhysicalReactions(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  rules: CombatRulesConfig,
  activeRound: number,
): void {
  const sealed = new Set<UnitId>();
  const unsealed = new Set<UnitId>();
  const defeated = new Set<UnitId>();
  for (let index = collector.physicalReactionCursor ?? 0; index < collector.events.length; index += 1) {
    const event = collector.events[index];
    if (!("targetId" in event) || event.targetId === undefined) continue;
    const unit = battle.findUnit(event.targetId);
    if (unit === undefined || unit.kind !== "hero" || !unit.starTalentIds?.length) continue;
    const learned = (...ids: number[]) => ids.find(id => hasNativeStarTalent(unit, id));
    const actionId = "actionId" in event && event.actionId !== undefined ? event.actionId : `r${battle.round}-star-physical-${unit.id}`;
    const state = unit.starTalentBattle;
    if (event.type === "DamageApplied" && event.amount > 0) {
      if (unit.hasStatus("battlePlanning") && learned(8547)) {
        state.tianceBattlePlanHits = Math.min(5, (state.tianceBattlePlanHits ?? 0) + 1);
      }
    } else if (event.type === "DamageEvaded" || event.type === "StatusResisted") {
      // The reference game's battle log writes both dodging a skill and a skill status failing to apply as "broke the opponent's skill"; dodging a basic attack does not count.
      if (learned(8916) && battle.findUnit(event.sourceId)?.side !== unit.side
        && collector.events.some(start => start.type === "ActionStarted" && start.actionId === event.actionId
          && start.actorId === event.sourceId && start.abilityId !== "basicAttack")) {
        state.tiangongTianweiUntilRound = battle.round + 4;
      }
    } else if (event.type === "StatusApplied" && isSealTypeStatusId(event.statusId) && !sealed.has(unit.id)) {
      sealed.add(unit.id);
      if (learned(8916)) state.tiangongTianweiUntilRound = battle.round + 4;
      if (learned(11811, 9337)) extendWanshouBeastRage(collector, actionId, unit, 2);
    } else if (event.type === "StatusRemoved" || event.type === "StatusExpired") {
      if (isSealTypeStatusId(event.statusId) && !hasSealTypeStatus(unit) && !unsealed.has(unit.id)) {
        unsealed.add(unit.id);
        const breakAirId = learned(9369, 9382);
        if (breakAirId !== undefined && unit.isActive()
          && starTalentRoll(battle, collector, random, actionId, unit.id, unit.id, breakAirId, "break-air-seal", 5_000)) {
          applyStatus(battle, collector, actionId, unit.id, unit,
            { kind: "status", statusId: "breakAir", remainingRounds: 2 }, random, rules, undefined, `star-talent.${breakAirId}`);
        }
        if (unit.hasStatus("beastRage") && learned(11813, 9329)) state.wanshouRageUnsealedRound = activeRound;
      }
      if (event.statusId === "beastRage" && !unit.hasStatus("beastRage")) {
        if (learned(9396)) state.wanshouBeastRageAftermathUntilRound = battle.round + 2;
        if (learned(11810, 9328)) state.wanshouPetFuryUntilRound = battle.round + 2;
      }
      if (event.statusId === "beastForm" && !unit.hasStatus("beastForm")) state.wanshouFormDownExtended = undefined;
    } else if (isStarTalentDefeatEvent(event) && !defeated.has(unit.id)) {
      defeated.add(unit.id);
      if (learned(9372)) state.wanshouSkyHuntDefeatStacks = Math.min(3, (state.wanshouSkyHuntDefeatStacks ?? 0) + 1);
      if (learned(9392)) extendWanshouBeastRage(collector, actionId, unit, 1);
      if (learned(11809, 9342)) state.wanshouPetGuardUntilRound = battle.round + 3;
    }
  }
  collector.physicalReactionCursor = collector.events.length;
}

/** Before round-end status ticks: changkong extends shoushen futi. */
export function resolveStarTalentPhysicalBeforeStatusTick(battle: Battle, collector: EventCollector, random: RandomSource): void {
  for (const unit of battle.units) {
    if (unit.kind !== "hero" || !unit.hasStatus("beastForm")) continue;
    const actionId = `r${battle.round}-star-physical-form-${unit.id}`;
    const roundEndId = [9365, 9378].find(id => hasNativeStarTalent(unit, id));
    if (roundEndId !== undefined) extendWanshouBeastFormAtRoundEnd(battle, collector, actionId, unit, random, roundEndId);
    if (!unit.isActive() && unit.starTalentBattle.wanshouFormDownExtended !== true
      && (hasNativeStarTalent(unit, 9357) || hasNativeStarTalent(unit, 9305))
      && !collector.events.some(event => event.type === "ActionStarted" && event.actorId === unit.id)) {
      unit.starTalentBattle.wanshouFormDownExtended = true;
      extendWanshouBeastForm(collector, actionId, unit, 1);
    }
  }
}

/** After round-end status ticks: rage, xingyue, tuxi and expiry triggers. statusesBeforeTick is the status snapshot before the tick. */
export function resolveStarTalentPhysicalAtRoundEnd(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  rules: CombatRulesConfig,
  statusesBeforeTick: ReadonlyMap<UnitId, readonly StatusInstance[]>,
): void {
  settleStarTalentPhysicalReactions(battle, collector, random, rules, battle.round + 1);
  for (const unit of battle.units) {
    if (unit.kind !== "hero") continue;
    const state = unit.starTalentBattle;
    if (!unit.hasStatus("battlePlanning")) state.tianceBattlePlanHits = undefined;
    if (!unit.isActive()) continue;
    const actionId = `r${battle.round}-star-physical-end-${unit.id}`;
    if ((hasNativeStarTalent(unit, 9239) || hasNativeStarTalent(unit, 9205))
      && statusesBeforeTick.get(unit.id)?.some(status => status.statusId === "lifeBreath")) {
      gainRage(collector, unit, unit.id, 10, actionId);
    }
    if ((hasNativeStarTalent(unit, 9247) || hasNativeStarTalent(unit, 9213))
      && unit.hp * 2 < unit.baseStats.maxHp && (state.wuzhuangStarMoonCooldownUntilRound ?? 0) < battle.round) {
      state.wuzhuangStarMoonCooldownUntilRound = battle.round + 5;
      // Same as the [xingyue] granted by xingyue poyun: physical attack +20%, 3 rounds.
      applyStatus(battle, collector, actionId, unit.id, unit,
        { kind: "status", statusId: "attackUp", remainingRounds: 3, amountBps: 2_000, attackScope: "physical" },
        random, rules, undefined, STAR_MOON_SKILL_ID);
    }
    const ambushId = [8590, 8526].find(id => hasNativeStarTalent(unit, id));
    if (ambushId !== undefined && battle.round >= 3 && !hasTianceAmbush(unit)
      && starTalentRoll(battle, collector, random, actionId, unit.id, unit.id, ambushId, "round-end-ambush", 3_000)) {
      // Attack value is the same as the cangfeng tuxi skill.
      applyStatus(battle, collector, actionId, unit.id, unit,
        { kind: "status", statusId: "attackUp", remainingRounds: 2, amount: 300, attackScope: "physical" },
        random, rules, undefined, "sect_tiance_hidden_edge_pursuit");
    }
  }
}

/**
 * Wuming chengguang 1: the low-HP trigger is checked only after damage has actually been applied, so attacks that
 * were immune, dodged or absorbed by a shield do not count as "being attacked". The main damage pipeline calls
 * this after each DamageApplied.
 * The temporary skill right from douzhuan xingyi is written to the star-talent temporary ability field and
 * consumed by the server snapshot and command validation.
 */
export function applyStarTalentPhysicalAfterIncomingDamage(
  battle: Battle,
  collector: EventCollector,
  damage: StarTalentDamageEvent,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const actionId = damage.actionId ?? `r${battle.round}-star-talent-incoming-${damage.targetId}`;
  const target = battle.findUnit(damage.targetId);
  const source = battle.findUnit(damage.sourceId);
  if (target === undefined || source === undefined
    || !target.isActive()
    || source.side === target.side
    || (damage.damageKind !== "physical" && damage.damageKind !== "magic")
    || damage.hpAfter <= 0
    || damage.hpAfter * BASIS_POINTS >= target.baseStats.maxHp * 3_000
    || target.hasStatus("firstAttackImmune")) {
    return;
  }
  const nativeTalentId = hasNativeStarTalent(target, 9754) ? 9754
    : hasNativeStarTalent(target, 9767) ? 9767
      // Ducui chengguang 1: the firstAttackImmune status carries douzhuan xingyi's one-attack immunity.
      : hasSealNativeStarTalent(target, 9793) ? 9793
        : hasSealNativeStarTalent(target, 12206) ? 12206
          : undefined;
  if (nativeTalentId === undefined) return;
  const checkId = `star-talent.${nativeTalentId}.douturn`;
  if (collector.events.some((event) => (
    event.type === "ChanceRolled"
      && event.actionId === actionId
      && event.sourceId === target.id
      && event.checkId === checkId
  ))) return;
  if (!starTalentRoll(battle, collector, random, actionId, target.id, source.id, nativeTalentId, "douturn", 1_000)) {
    return;
  }
  applyStatus(
    battle,
    collector,
    actionId,
    target.id,
    target,
    { kind: "status", statusId: "firstAttackImmune", remainingRounds: 1 },
    random,
    rules,
    undefined,
    `star-talent.${nativeTalentId}`,
  );
}

export function starTalentActionDamageEvents(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
): StarTalentDamageEvent[] {
  return collector.events.filter((event): event is StarTalentDamageEvent => (
    event.type === "DamageApplied"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.damageKind === "physical"
      && event.targetId !== actor.id
      && battle.findUnit(event.targetId)?.side !== actor.side
  ));
}

export function starTalentRoll(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  actionId: string,
  sourceId: UnitId,
  targetId: UnitId,
  nativeTalentId: number,
  checkName: string,
  probabilityBps: number,
): boolean {
  const checkId = `star-talent.${nativeTalentId}.${checkName}` as `star-talent.${string}`;
  const rollBps = readRoll(random, {
    round: battle.round,
    actionId,
    sourceId,
    targetId,
    checkId,
  });
  const success = rollBps < probabilityBps;
  collector.emit({
    type: "ChanceRolled",
    actionId,
    sourceId,
    targetId,
    checkId,
    probabilityBps,
    rollBps,
    success,
  });
  return success;
}

type StarTalentDefeatEvent = Extract<BattleEvent, {
  type: "HeroDowned" | "NascentSpiritDowned" | "SystemDowned" | "SummonGhosted" | "SummonExited" | "UnitExited";
}>;

export function hasNativeStarTalent(unit: BattleUnit, nativeTalentId: number): boolean {
  return starTalentPhysicalRulesFor(unit.starTalentIds ?? [], unit.starTalentPageId)
    .some((rule) => starTalentEffectId(rule.nativeTalentId) === nativeTalentId);
}

/** Jianyi star force (all four level pages): shengsheng buxi becomes a 5-7 layer status. */
export function hasJianyiStarForce(unit: BattleUnit): boolean {
  return hasNativeStarTalent(unit, 1760) || hasNativeStarTalent(unit, 1761);
}

export function starEventBelongsToAction(
  event: BattleEvent,
  collector: EventCollector,
  actionId: string,
): boolean {
  if ("actionId" in event && event.actionId === actionId) return true;
  if (!("causeEventId" in event) || event.causeEventId === undefined) return false;
  return collector.events.some((cause) => (
    cause.eventId === event.causeEventId
      && "actionId" in cause
      && cause.actionId === actionId
  ));
}

export function starTalentDefeatEventsForAction(
  collector: EventCollector,
  actionId: string,
): StarTalentDefeatEvent[] {
  return collector.events.filter((event): event is StarTalentDefeatEvent => (
    isStarTalentDefeatEvent(event) && starEventBelongsToAction(event, collector, actionId)
  ));
}

function isStarTalentDefeatEvent(event: BattleEvent): event is StarTalentDefeatEvent {
  return event.type === "HeroDowned"
    || event.type === "NascentSpiritDowned"
    || event.type === "SystemDowned"
    || event.type === "SummonGhosted"
    || event.type === "SummonExited"
    || event.type === "UnitExited";
}

export function hasStarTalentRoundMarker(
  collector: EventCollector,
  sourceId: UnitId,
  checkId: `star-talent.${string}`,
  round: number,
): boolean {
  return collector.events.some((event) => (
    event.type === "ChanceRolled"
      && event.round === round
      && event.sourceId === sourceId
      && event.checkId === checkId
      && event.success
  ));
}

export function emitPhysicalStatusApplied(
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  status: StatusInstance,
): void {
  collector.emit({
    type: "StatusApplied",
    actionId,
    sourceId,
    targetId: target.id,
    statusId: status.statusId,
    sourceSkillId: status.sourceSkillId,
    remainingRounds: status.remainingRounds,
    ...(status.statusId === "lifeBreath" ? { stacks: status.stacks } : {}),
    ...(status.statusId === "attackUp" ? {
      amount: status.amount,
      ...(status.amountBps === undefined ? {} : { amountBps: status.amountBps }),
      attackScope: status.attackScope,
    } : {}),
    ...(status.statusId === "beastRage" ? {
      damageBonusBps: status.damageBonusBps,
      criticalChanceBonusBps: status.criticalChanceBonusBps,
      incomingDamageBonusBps: status.incomingDamageBonusBps,
      sealVulnerabilityBps: status.sealVulnerabilityBps,
    } : {}),
    ...(status.statusId === "windLin" ? {
      sealResistanceBps: status.sealResistanceBps,
    } : {}),
    ...(status.statusId === "swordIntent" ? {
      criticalChanceBonusBps: status.criticalChanceBonusBps,
      criticalDamageBonusBps: status.criticalDamageBonusBps,
    } : {}),
  });
}

type StarTalentSetStatusId = "setSilkwormCocoon" | "setCelestialBarrier";

/**
 * Star talents only reuse the existing set status model. Values come from the WEGO settings in sets.ts; the
 * native text only confirms the status name and trigger round, not the defense or seal resistance amounts, so no
 * separate set of values is created here.
 */
export function applyStarTalentSetStatus(
  collector: EventCollector,
  actionId: string,
  target: BattleUnit,
  nativeTalentId: number,
  statusId: StarTalentSetStatusId,
  remainingRounds: number,
): StatusInstance {
  const sourceSkillId = `star-talent.${nativeTalentId}`;
  const rounds = Math.max(1, remainingRounds)
    + (statusId === "setCelestialBarrier"
      && (hasSealNativeStarTalent(target, 11407) || hasSealNativeStarTalent(target, 11420))
      ? 2
      : 0);
  const status: StatusInstance = statusId === "setCelestialBarrier"
    ? {
        statusId,
        sourceId: target.id,
        remainingRounds: rounds,
        setId: sourceSkillId,
        magicDefenseBonusBps: CELESTIAL_BARRIER_MAGIC_DEFENSE_BONUS_BPS,
        sealResistanceBps: CELESTIAL_BARRIER_SEAL_RESISTANCE_BPS,
        sourceSkillId,
      }
    : {
        statusId,
        sourceId: target.id,
        remainingRounds: rounds,
        setId: sourceSkillId,
        physicalDefenseBonusBps: SILKWORM_COCOON_PHYSICAL_DEFENSE_BONUS_BPS,
        sealResistanceBps: SILKWORM_COCOON_SEAL_RESISTANCE_BPS,
        sourceSkillId,
      };
  target.applyStatusInstance(status);
  emitStarTalentStatusApplied(collector, actionId, target.id, target, status);
  return status;
}

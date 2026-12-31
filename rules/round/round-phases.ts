import { applyStarEntry, resolveStarRoundEnd } from "./mhxy-divine-star-effects";
import { finishNativeRound } from "./native-moves";
import { give } from "./native-helpers";
import { getAbility } from "../abilities";
import { Battle } from "../battle";
import { statusIsDispellable } from "../status-classes";
import { hasTaming, tamingOf } from "../beast-taming";
import { ATTRIBUTE_DEBUFF_STATUS_IDS, isHidden, summonRoundRegen, summonEntryStatuses, summonSkillTier, summonSkillValue } from "../summon-skills";
import { evaluateStarTalentSeal } from "../star-talent-seal";
import { evaluateStarTalentSupport } from "../star-talent-support";
import { getSetEnergyCost } from "../sets";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit, type LifecycleTransition } from "../unit";
import type { RoundOrders, StatusInstance } from "../types";
import { applyMengliDreamWeaving, gainRage, passiveHealAmount } from "./character-skills";
import { isFaith, isSuperBook } from "../mhxy-blessing";
import { SUMMON_SKILL_CATALOG, type SummonSkillId } from "../summon-skill-catalog";
import { poisonTickDamage } from "./damage-reactions";
import { applyDamage } from "./damage";
import { commitConsumable, selectConsumable } from "./consumables";
import { resolveAutomaticSets, rollRuneDestiny } from "./equipment";
import { resolveGuiguRoundEnd } from "./guigu";
import { applyHeal, applyManaRestore, applyResolvedHeal, emitInjuryRestore, reviveFromDeath } from "./healing";
import { applyGhostChildShield, settleNightWitchSeals } from "./rune-destiny";
import { resolveLingyueVoidGuardAtRoundEnd, resolveStarTalentLingyueAtRoundEnd, resolveStarTalentLingyueAtRoundStart } from "./lingyue";
import { applyMingwangLifeSiphonEndEffects } from "./sect-mingwang";
import { type DamageRequest, type EventCollector, type RandomSource, oppositeSide, traitOf } from "./shared";
import { applySoulEntry } from "./soul-skill-effects";
import { cleanseNonSealDebuffs } from "./star-burst";
import { resolveFangcunRoundEndBolts, seedFangcunMarksAtRoundEnd } from "./star-talent-curse";
import { resolveStarTalentMagicAtRoundEnd, resolveStarTalentMagicAtRoundStart, starTalentCannotCast } from "./star-talent-magic";
import { resolveStarTalentPhysicalAtRoundEnd, resolveStarTalentPhysicalAtRoundStart, resolveStarTalentPhysicalBeforeStatusTick, starTalentRoll } from "./star-talent-physical";
import { emitStarTalentStatusApplied, hasSealNativeStarTalent, resolveStarTalentSealAtBattleStart, resolveStarTalentSealAtRoundEnd } from "./star-talent-seal";
import { resolveRemovedSeals, resolveSealNodesBeforeTick, resolveSelfUnsealAtRoundEnd } from "./star-talent-seal-nodes";
import { hasSupportStarTalentSkill, resolvePutuoLotusAtRoundEnd } from "./star-talent-support";
import { applySoulJourneyDefeatTrigger, emitDefeatTransition, emitStatusRemovals, hasSealTypeStatus, isSealTypeStatusId } from "./status";
import { refreshSummonStatus, rollSummonChance } from "./summon-skill-effects";
import { refreshWalkingCorpseCasterDefense, summonUnderworldCompanions } from "./summoned-units";
import { canSelectEnemy, isFangcunSpellMarkFrom } from "./targets";
import { resolveTowerRoundEnd, resolveTowerRoundStart } from "./tower";
import { resolveGuixuRoundStart } from "./guixu";

/** Fennian round-end damage = (magic attack x 0.9 - magic defense x 0.9 + 250) x 60%; 3000 magic attack against 500 magic defense gives about 1500. */
const FENNIAN_TICK_BASE_POWER = 250;
const FENNIAN_TICK_MULTIPLIER_BPS = 6_000;

const SUMMON_CLEANSE_STATUS_IDS = new Set<StatusInstance["statusId"]>([
  ...ATTRIBUTE_DEBUFF_STATUS_IDS, "poison", "sealed", "feared", "confused", "bound", "lightSleep", "itemSealed", "chaosSeal", "healingBlocked", "healingReversal", "lingeringMelody", "towerConfused",
  "frenzy",
]);

/** Points a hero's star-burst gauge gains at each round end while still on the field. */
const STAR_BURST_PER_ROUND = 10;

export function resolveRoundStart(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const actionId = `r${battle.round}-start`;

  resolveStarTalentMagicAtRoundStart(battle, collector, random, rules);
  resolveStarTalentPhysicalAtRoundStart(battle, collector, random, rules);
  if (battle.round === 1 && battle.mode === "pve") {
    for (const owner of battle.units.filter(unit => unit.isActive() && unit.kind === "hero")) {
      if (evaluateStarTalentSupport({ actor: owner.toState(), abilityId: "" }).rules.some(rule => rule.nativeSkillId === 9532)) {
        summonUnderworldCompanions(battle, collector, `r1-star-spirit-entry-${owner.id}`, owner.id, random, 1);
      }
    }
  }
  resolveStarTalentSealAtBattleStart(battle, collector, random, rules, battle.units);
  resolveStarTalentLingyueAtRoundStart(battle, collector, random);

  for (const unit of battle.units) {
    unit.resetRoundTriggers();
    if (unit.isActive()) {
      const regen = summonRoundRegen(unit);
      unit.focused = unit.hasSummonSkill("mhxy-super-wisdom-root")
        && rollSummonChance(battle, collector, random, actionId, unit.id, unit.id, "summon.super-wisdom", 1_500);
      const openingHp = unit.hasSummonSkill("mhxy-super-regeneration") ? unit.baseStats.dragonRoundHpRegen ?? 0 : regen.hp;
      if (openingHp > 0) applyHeal(battle, collector, `r${battle.round}-summon-regen-${unit.id}`,
        unit.id, unit, openingHp, rules, 0, random);
      for (const status of unit.statuses) {
        if (status.statusId === "setRegeneration") {
          applyHeal(battle, collector, actionId, status.sourceId, unit,
            Math.max(0, Math.floor(unit.level * status.levelMultiplier)), rules, 0, random);
        }
      }
    }
    if (unit.runeDestinyId === "celestial-yang" && unit.runeBattle.damageRound === battle.round - 1) {
      unit.runeBattle.burstRound = battle.round;
      unit.runeBattle.burstDamageBonus = Math.floor(unit.runeBattle.damageTaken * 100 / Math.max(1, unit.baseStats.maxHp * 15)) * 50;
    }
    if (battle.round === 1 && unit.isActive()) {
      for (const entry of summonEntryStatuses(unit.toState().skillIds ?? [], unit.id)) {
        if (unit.hasStatus(entry.statusId)) continue;
        unit.applyStatus({ kind: "status", statusId: entry.statusId as "rainAbundance" | "thickHide",
          remainingRounds: entry.remainingRounds }, unit.id, false, false, entry.sourceSkillId);
        collector.emit({ type: "StatusApplied", actionId, sourceId: unit.id, targetId: unit.id,
          statusId: entry.statusId, sourceSkillId: entry.sourceSkillId, remainingRounds: entry.remainingRounds });
      }
    }
    if (battle.round === 1) {
      applySoulEntry(battle, collector, actionId, unit, random, rules);
      applyStarEntry(battle, collector, actionId, unit, random);
    }
    if (battle.round === 1 && summonSkillTier(unit, "stone-skin") > 0 && !unit.hasStatus("stoneSkinOpening")) {
      refreshSummonStatus(collector, actionId, unit, "stoneSkinOpening", 3);
    }
  }

  refreshWalkingCorpseCasterDefense(battle, collector);
  resolveTowerRoundStart(battle, collector, random, rules);
  resolveGuixuRoundStart(battle, collector, random);
}

/**
 * Chanxin's revive of duanhun targets is paid out at round end. The pending value only stores the HP and injury
 * the original action already validated and computed; the actual status and events still enter the same battle
 * snapshot from here.
 */
function resolvePendingStarRevives(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  units: readonly BattleUnit[],
  rules: CombatRulesConfig,
): void {
  for (const target of units) {
    const pending = target.starTalentBattle.pendingStarRevive;
    if (pending === undefined) {
      continue;
    }

    // Consume the snapshot field first so the same pending entry is not paid out again by later status copies.
    target.starTalentBattle = { ...target.starTalentBattle };
    delete target.starTalentBattle.pendingStarRevive;

    const actionId = pending.item?.actionId ?? `r${battle.round}-star-revive-${target.id}`;
    const reviver = battle.findUnit(pending.sourceId);
    // A faster rescue or a shared slot used in the meantime must not cost another pill.
    const item = pending.item && reviver ? selectConsumable(battle, reviver, pending.item.slot) : null;
    if (pending.item && !item) continue;
    const hpAfter = reviveFromDeath(battle, collector, actionId, pending.sourceId, target, pending.hpAmount, pending.injuryAmount);
    if (hpAfter === null) {
      continue;
    }

    if (!pending.withoutBlessing) {
      cleanseNonSealDebuffs(collector, actionId, pending.sourceId, target);
      give(collector, actionId, target, {
        statusId: "birthBlessing", sourceId: pending.sourceId, remainingRounds: 2, initialRounds: 2, appliedRound: battle.round, special: true,
      });
    }
    if (pending.rage) gainRage(collector, target, pending.sourceId, pending.rage, actionId);

    if (reviver && pending.ghostChildEligible) applyGhostChildShield(battle, collector, actionId, reviver, target, random);

    if (battle.mode !== "pvp") emitInjuryRestore(collector, actionId, pending.sourceId, target, pending.injuryAmount);
    if (target.kind === "hero") {
      collector.emit({
        type: "HeroRevived",
        actionId,
        sourceId: pending.sourceId,
        targetId: target.id,
        hpAfter,
        injuryAfter: target.injury,
      });
    } else if (target.kind === "nascent-spirit") {
      collector.emit({
        type: "NascentSpiritRevived",
        actionId,
        sourceId: pending.sourceId,
        targetId: target.id,
        hpAfter,
        injuryAfter: target.injury,
      });
    }
    if (item) commitConsumable(battle, collector, actionId, item, target, rules, random);
  }
}

/**
 * Round-end order: remove abnormal statuses -> damage -> death checks (status expiry, ghosts and revive) -> heal
 * -> energy and star-burst gauge -> set triggers.
 * Heal-over-time statuses are snapshotted before ticking, so a status expiring on its last round still heals once.
 */
export function resolveRoundEnd(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  rules: CombatRulesConfig,
  orders: RoundOrders,
): void {
  const orderedUnits = [...battle.units].sort((left, right) => left.id.localeCompare(right.id));

  // The chanxin duanhun revive must enter this round's shared status settlement at round end before abnormal statuses and damage over time are handled.
  resolvePendingStarRevives(battle, collector, random, orderedUnits, rules);
  finishNativeRound(battle, collector, random, rules);
  resolveStarRoundEnd(battle, collector, random);

  // 1. Remove abnormal statuses: summon purify, miracle and self-heal resolve before poison damage.
  for (const unit of orderedUnits) {
    if ((unit.kind !== "summon" && !unit.toState().skillIds?.length) || !unit.isActive()) {
      continue;
    }
    const cleanseAction = `r${battle.round}-summon-cleanse-${unit.id}`;
    const ownerId = unit.summonOwnerId ?? unit.combatItemOwnerId;
    const owner = ownerId === undefined ? undefined : battle.findUnit(ownerId);
    if (owner?.isActive()) {
      const status = owner.statuses.find(status => SUMMON_CLEANSE_STATUS_IDS.has(status.statusId) && statusIsDispellable(status) && !isSealTypeStatusId(status.statusId));
      if (status && rollSummonChance(battle, collector, random, cleanseAction, unit.id, owner.id, "summon.cleansing",
        summonSkillValue(unit, "cleansing", 3_500, 5_000))) {
        emitStatusRemovals(collector, cleanseAction, unit.id, owner.id,
          owner.removeStatusInstance(status));
      }
    }
    // Miracle clears non-seal abnormal statuses; advanced miracle clears all abnormal statuses including seals.
    const miracleCleanses = (status: StatusInstance) => SUMMON_CLEANSE_STATUS_IDS.has(status.statusId) && statusIsDispellable(status)
      && (summonSkillTier(unit, "miracle") > 1 || !isSealTypeStatusId(status.statusId));
    if (unit.statuses.some(miracleCleanses) && rollSummonChance(
      battle, collector, random, cleanseAction, unit.id, unit.id, "summon.miracle", summonSkillValue(unit, "miracle", 3_500, 7_000),
    )) {
      emitStatusRemovals(collector, cleanseAction, unit.id, unit.id, unit.removeStatuses(miracleCleanses), "dispel");
    }
    if (unit.hasStatus("poison") && rollSummonChance(battle, collector, random, cleanseAction, unit.id, unit.id,
      "summon.self-healing", summonSkillValue(unit, "self-healing", 5_000, 7_000))) {
      for (const status of unit.removeStatuses(status => status.statusId === "poison")) {
        collector.emit({ type: "StatusRemoved", actionId: cleanseAction, sourceId: unit.id, targetId: unit.id, statusId: status.statusId });
      }
    }
  }

  // Periodic damage has a replay identity but is not an actor taking a turn.
  function tickDamage(id: string, request: DamageRequest) {
    const tickId = `r${battle.round}-${id}-${request.sourceId}-${request.targetId}`;
    collector.tickId = tickId;
    try {
      // Round-end status settlement has no action of its own, so all of it is passive damage.
      return applyDamage(battle, collector, { ...request, damageOrigin: "passive" }, context => random({
        ...context, actionId: context.actionId && context.actionId !== "round-end" ? context.actionId : tickId,
      }), rules);
    } finally {
      delete collector.tickId;
    }
  }

  // 2. Damage.
  for (const unit of orderedUnits) {
    if (!unit.isActive()) {
      continue;
    }

    for (const trigger of unit.takeSpellMarkTriggers()) {
      tickDamage("spell-mark", {
        sourceId: trigger.sourceId,
        targetId: unit.id,
        damageKind: "magic",
        basePower: trigger.damage,
        recordSpellMark: false,
      });
    }
  }

  // Zhouhun round-end shenxiao leifa: after the normal round-end talisman-mark damage and before status ticks,
  // so it is still judged by this round end's talisman-mark snapshot.
  resolveFangcunRoundEndBolts(battle, collector, random, rules, orderedUnits);

  for (const unit of orderedUnits) {
    if (!unit.isActive()) {
      continue;
    }

    // Shixin gu's toxic attachment: at each round end, clears all poison-type abnormal statuses from one target on our side.
    // The native text gives no target selection formula; WEGO reuses its deterministic lowest-HP-ratio pick for ongoing effects,
    // so replays of the same snapshot are stable; the clear happens before this round's poison damage.
    const poisonInfusions = unit.statuses.filter(
      (status): status is Extract<StatusInstance, { statusId: "poisonInfusion" }> => status.statusId === "poisonInfusion",
    );
    for (const _infusion of poisonInfusions) {
      const ally = battle.unitsOn(unit.side)
        .filter(candidate => candidate.isActive() && candidate.hasStatus("poison"))
        .sort((left, right) => (
          left.hp * Math.max(1, right.baseStats.maxHp)
            - right.hp * Math.max(1, left.baseStats.maxHp)
          || left.id.localeCompare(right.id)
        ))[0];
      if (ally === undefined) continue;
      const removedPoison = ally.removeStatuses(status => status.statusId === "poison");
      emitStatusRemovals(
        collector,
        `r${battle.round}-difu-poison-infusion-${unit.id}`,
        unit.id,
        ally.id,
        removedPoison,
      );
      // The current status clears poison only once; multiple attachment statuses still settle one by one.
    }
  }

  for (const unit of orderedUnits) {
    if (!unit.isActive()) continue;
    const poisonStatuses = unit.statuses.filter(
      (status): status is Extract<StatusInstance, { statusId: "poison" }> => status.statusId === "poison",
    );
    for (const poison of poisonStatuses) {
      if (!unit.isActive()) break;
      tickDamage(`poison-${poison.poisonKind ?? "summon"}`, {
        sourceId: poison.sourceId,
        targetId: unit.id,
        damageKind: "poison",
        basePower: poisonTickDamage(poison, unit),
        injuryBps: poison.injuryBps,
      });
      // Shigu lieyan's magic poison grows each round; it reuses the existing magic-poison stack cap and adds no gem field.
      if (
        unit.isActive()
        && poison.poisonKind === "magic"
        && poison.sourceSkillId === "soul_mowang_shan_bone-burning-flame"
        && poison.remainingRounds > 1
        && (poison.stacks ?? 1) < 3
      ) {
        const currentPoison = unit.statuses.find((status): status is Extract<StatusInstance, { statusId: "poison" }> => (
          status.statusId === "poison"
            && status.poisonKind === "magic"
            && status.sourceSkillId === poison.sourceSkillId
        ));
        if (currentPoison !== undefined) {
          const nextStacks = Math.min(3, (currentPoison.stacks ?? 1) + 1);
          unit.applyStatusInstance({ ...currentPoison, stacks: nextStacks });
          collector.emit({
            type: "StatusApplied",
            actionId: `r${battle.round}-bone-flame-ramp-${unit.id}`,
            sourceId: currentPoison.sourceId,
            targetId: unit.id,
            statusId: "poison",
            poisonKind: currentPoison.poisonKind,
            sourceSkillId: currentPoison.sourceSkillId,
            remainingRounds: currentPoison.remainingRounds,
            amount: currentPoison.damage,
            stacks: nextStacks,
          });
        }
      }
    }
    for (const burn of unit.statuses) {
      if (!unit.isActive()) break;
      if (burn.statusId === "thunderCalamity") {
        const caster = battle.findUnit(burn.sourceId);
        const tickId = `r${battle.round}-thunder-calamity-${burn.sourceId}-${unit.id}`;
        // The spell that placed the mark does not count as a subsequent hit.
        let struck = false;
        for (const event of collector.events) {
          if (event.type === "StatusApplied" && event.targetId === unit.id && event.statusId === "thunderCalamity") struck = false;
          if (event.type === "DamageApplied" && event.targetId === unit.id && event.damageKind === "magic") struck = true;
        }
        if (caster?.isActive() && !struck && !rollSummonChance(battle, collector, random, tickId,
          caster.id, unit.id, "summon.thunder-calamity", 5_000)) continue;
        emitStatusRemovals(collector, tickId, burn.sourceId, unit.id, unit.removeStatusInstance(burn));
        if (caster?.isActive()) {
          tickDamage("thunder-calamity", {
            sourceId: caster.id, targetId: unit.id, damageKind: "magic", element: "thunder", basePower: 220,
            abilityId: "summon_thunder_strike", trigger: "thunder-calamity", targetCount: 1, recordSpellMark: false,
          });
        }
        continue;
      }
      if (burn.statusId !== "burningHeart" && burn.statusId !== "waveFear") continue;
      tickDamage(burn.statusId === "waveFear" ? "wave-fear" : "burning-heart", {
        sourceId: burn.sourceId, targetId: unit.id, damageKind: "direct", basePower: burn.damage, recordSpellMark: false,
      });
    }
    for (const bleed of unit.statuses) {
      if (!unit.isActive()) break;
      if (bleed.statusId !== "towerBleeding") continue;
      tickDamage("bleeding", {
        sourceId: bleed.sourceId, targetId: unit.id,
        damageKind: "direct", basePower: bleed.damage,
        recordSpellMark: false,
      });
    }
    const demonCircles = unit.statuses.filter(
      (status): status is Extract<StatusInstance, { statusId: "demonCircle" }> => status.statusId === "demonCircle",
    );
    for (const circle of demonCircles) {
      if (!unit.isActive()) break;
      // Fixed damage like poison: every tick adds the caster's fixed-damage attribute (0 after the caster leaves).
      const casterFixedDamage = battle.findUnit(circle.sourceId)?.effectiveStats().fixedDamage ?? 0;
      tickDamage("demon-circle", {
        sourceId: circle.sourceId,
        targetId: unit.id,
        damageKind: "direct",
        basePower: circle.damage + casterFixedDamage,
        injuryBps: BASIS_POINTS,
      });
    }
    const fennianStatuses = unit.statuses.filter(
      (status): status is Extract<StatusInstance, { statusId: "rageSuppressed" }> => (
        status.statusId === "rageSuppressed"
        // Chiyan zhou and its set reuse the existing periodic damage; other sources reusing this status add no extra damage.
        && (status.sourceSkillId === "sect_mowang_shan_red_flame_searing_curse"
          || status.sourceSkillId === "soul_mowang_shan_bull-surge"
          || status.sourceSkillId === "set_native_4136")
      ),
    );
    for (const fennian of fennianStatuses) {
      // Chiyan zhou reduces HP each round; at the end of the round it hits, one extra magic hit is added (04109 status 182, PERFORM_DATA 6042).
      const hitThisRound = collector.events.some(event => (
        event.type === "StatusApplied"
          && event.round === battle.round
          && event.statusId === "rageSuppressed"
          && event.targetId === unit.id
          && event.sourceId === fennian.sourceId
      ));
      for (let tick = 0; tick < (hitThisRound ? 2 : 1); tick += 1) {
        if (!unit.isActive()) break;
        // Fennian: at round end, deals one single-target magic hit from the caster's magic attack, then applies the coefficient; can crit magically, causes no injury.
        tickDamage(`fennian-${tick}`, {
          sourceId: fennian.sourceId,
          targetId: unit.id,
          damageKind: "magic",
          basePower: FENNIAN_TICK_BASE_POWER,
          damageMultiplierBps: FENNIAN_TICK_MULTIPLIER_BPS,
          recordSpellMark: false,
        });
      }
    }
    // Life drain: removes target HP and returns the actual HP lost to the caster.
    const siphons = unit.statuses.filter(
      (status): status is Extract<StatusInstance, { statusId: "lifeSiphon" }> => status.statusId === "lifeSiphon",
    );
    for (const siphon of siphons) {
      const siphonAppliedThisRound = collector.events.some(event => (
        event.type === "StatusApplied"
          && event.round === battle.round
          && event.statusId === "lifeSiphon"
          && event.targetId === unit.id
          && event.sourceId === siphon.sourceId
      ));
      if (!unit.isActive()) {
        applyMingwangLifeSiphonEndEffects(
          battle, collector, unit, siphon, siphonAppliedThisRound, random, rules,
        );
        continue;
      }
      const uncappedAmount = Math.max(1, Math.floor(unit.baseStats.maxHp * siphon.damageBps / BASIS_POINTS));
      const amount = siphon.damageCapPerTargetLevel === undefined
        ? uncappedAmount
        : Math.min(uncappedAmount, Math.max(0, unit.level * siphon.damageCapPerTargetLevel));
      if (amount <= 0) {
        applyMingwangLifeSiphonEndEffects(
          battle, collector, unit, siphon, siphonAppliedThisRound, random, rules,
        );
        continue;
      }
      const resolution = tickDamage("life-siphon", {
        sourceId: siphon.sourceId,
        targetId: unit.id,
        damageKind: "direct",
        basePower: amount,
        recordSpellMark: false,
      });
      if (!resolution) continue;
      const actualDamage = resolution.hpBefore - resolution.hpAfter;
      const siphonSource = battle.findUnit(siphon.sourceId);
      if (actualDamage > 0 && siphonSource?.isActive()) {
        const finalHealAmount = siphon.healingCapPerSourceLevel === undefined
          ? actualDamage
          : Math.min(actualDamage, Math.max(0, siphonSource.level * siphon.healingCapPerSourceLevel));
        if (finalHealAmount <= 0) {
          applyMingwangLifeSiphonEndEffects(
            battle, collector, unit, siphon, siphonAppliedThisRound, random, rules,
          );
          continue;
        }
        applyHeal(
          battle,
          collector,
          `r${battle.round}-life-siphon-${siphon.sourceId}-${unit.id}`,
          siphon.sourceId,
          siphonSource,
          finalHealAmount,
          rules,
          0,
          random,
        );
        const sourceState = siphonSource.toState();
        const ownerId = sourceState.kind === "summon" ? sourceState.summonOwnerId : siphonSource.id;
        const owner = ownerId === undefined ? undefined : battle.findUnit(ownerId);
        const extra = owner && hasSupportStarTalentSkill(owner, 9541)
          && battle.units.some(ally => ally.isActive() && ally.id.startsWith(`${owner.id}-underworld-companion-ox-head-`))
          // Mingwang zidian 2: life siphon heals one more target each round.
          || owner && hasSupportStarTalentSkill(owner, 9526) ? 2 : 1;
        const allies = battle.unitsOn(siphonSource.side).filter(ally => ally.isActive() && ally.id !== siphonSource.id)
          .sort((left, right) => left.hp / left.baseStats.maxHp - right.hp / right.baseStats.maxHp || left.id.localeCompare(right.id));
        for (const ally of allies.slice(0, extra)) {
          applyHeal(battle, collector, `r${battle.round}-life-siphon-${siphon.sourceId}-${unit.id}`, siphonSource.id, ally, finalHealAmount, rules, 0, random);
        }
      }
      applyMingwangLifeSiphonEndEffects(
        battle, collector, unit, siphon, siphonAppliedThisRound, random, rules,
      );
    }
  }

  resolveLingyueVoidGuardAtRoundEnd(battle, collector);

  for (const unit of orderedUnits) {
    if (unit.runeDestinyId !== "rakshasa-yin" || !unit.isActive() || unit.runeBattle.damageRound !== battle.round
      || unit.runeBattle.damageTaken * 100 <= unit.baseStats.maxHp * 20) continue;
    const seal = (status: StatusInstance) => isSealTypeStatusId(status.statusId) && statusIsDispellable(status);
    const actionId = `r${battle.round}-rakshasa-cleanse-${unit.id}`;
    if (unit.statuses.some(seal) && rollRuneDestiny(battle, collector, random, actionId, unit, unit, 2_000)) {
      emitStatusRemovals(collector, actionId, unit.id, unit.id, unit.removeStatuses(seal), "dispel");
    }
  }
  settleNightWitchSeals(battle, collector, random);
  resolveSelfUnsealAtRoundEnd(battle, collector, random);
  resolveGuiguRoundEnd(battle, collector, random);
  resolveStarTalentPhysicalBeforeStatusTick(battle, collector, random);
  resolveSealNodesBeforeTick(battle, collector, random, rules);

  // Snapshot before ticking: qianji ling rage, heal-over-time statuses and zhimeng's seal condition all settle by this round end's statuses.
  const rageFlowAmounts = new Map(orderedUnits.map(unit => [
    unit.id,
    unit.statuses.reduce((sum, status) => status.statusId === "setEnergyFlow" ? sum + status.amount : sum, 0),
  ]));
  // This is the round-end snapshot before ticking; statuses are shallow-copied to keep the original remaining rounds for
  // checks such as lianhua dushi's first tick, so in-place changes by tickStatuses do not pollute the snapshot.
  const healingStatuses = new Map(orderedUnits.map(unit => [unit.id, unit.statuses.map(status => ({ ...status }))]));
  const mengliSealed = new Set(orderedUnits.filter(hasSealTypeStatus).map(unit => unit.id));
  const difuGuHealing = new Map(orderedUnits.map(unit => {
    const guStatusCount = battle.units.filter(target => target.side !== unit.side && target.statuses.some(status =>
      status.statusId === "poison" && status.poisonKind === "gu")).length;
    return [unit.id, evaluateStarTalentSupport({ actor: unit.toState(), abilityId: "", roundNumber: battle.round,
      guStatusCount }).ability.endRoundHealingFlat];
  }));
  // 8769's "cannot trigger while spell-banned" is judged by statuses before ticking; star-talent round-end hooks run
  // after the shared tick, so the snapshot is saved here.
  const cannotCastAtRoundEnd = new Map(orderedUnits.map(unit => [unit.id, hasSealNativeStarTalent(unit, 8769) && starTalentCannotCast(unit, battle)]));

  // 3. Death checks: assist expiry, status expiry (falling when buqu or bumie expires), ghost countdown and revive.
  const statusExpiryActionId = `r${battle.round}-status-expiry`;
  for (const unit of orderedUnits) {
    const aidExpires = unit.summonAidExpiresRound;
    if (aidExpires !== undefined && battle.round >= aidExpires && unit.isActive()) {
      const transition = unit.forceExit();
      if (transition) emitDefeatTransition(unit, transition, `r${battle.round}-aid-expired`, collector);
    }
    if (unit.kind === "summon" && unit.isExited()) {
      continue;
    }

    let immortalityPhaseExpiredEventId: string | undefined;
    for (const { statusId, sourceId: statusSourceId, sourceSkillId } of unit.tickStatuses()) {
      const expiredEvent = collector.emit({
        type: "StatusExpired",
        actionId: statusExpiryActionId,
        targetId: unit.id,
        statusId,
        statusSourceId,
        sourceSkillId,
      });
      if (statusId === "unyielding") {
        const transition = unit.forceDown();
        if (transition) emitDefeatTransition(unit, transition, expiredEvent.eventId, collector);
      }
      if (statusId === "setImmortalityPhase") {
        immortalityPhaseExpiredEventId = expiredEvent.eventId;
      }
      if (statusId === "setRegeneration" && unit.isActive()) {
        gainRage(collector, unit, unit.id, 60);
      }
    }
    if (immortalityPhaseExpiredEventId !== undefined) {
      const transition = unit.forceDown();
      if (transition) {
        applySoulJourneyDefeatTrigger(
          battle,
          collector,
          immortalityPhaseExpiredEventId,
          unit,
          transition,
          random,
          rules,
        );
        emitDefeatTransition(unit, transition, immortalityPhaseExpiredEventId, collector);
      }
    }
  }

  // A seal expiring naturally also counts as "a seal status the unit applied was removed".
  resolveRemovedSeals(battle, collector, random, rules);

  for (const unit of orderedUnits) {
    const transition = unit.advanceLifecycle();
    if (transition) {
      emitLifecycleTransition(unit, transition, collector);
    }
  }

  // 4. Heal: only units still on the field after the death checks.
  for (const unit of orderedUnits) {
    const guHealing = difuGuHealing.get(unit.id) ?? 0;
    if (unit.isActive() && guHealing > 0) {
      applyHeal(battle, collector, `r${battle.round}-star-gu-healing-${unit.id}`, unit.id, unit, guHealing, rules, 0, random);
    }
    if (mengliSealed.has(unit.id)) {
      applyMengliDreamWeaving(collector, unit, rules);
    }
    const traitRegenBps = traitOf(unit).roundRegenBps ?? 0;
    if (traitRegenBps > 0 && unit.isActive()) {
      applyResolvedHeal(collector, `r${battle.round}-trait-regen-${unit.id}`, unit.id, unit,
        passiveHealAmount(unit, Math.floor(unit.baseStats.maxHp * traitRegenBps / BASIS_POINTS), rules), 0);
    }
  }

  // Lianhua dushi: entry triggers start from the first round end; round-end triggers start from the next round end.
  for (const unit of orderedUnits) {
    if (!unit.isActive()) continue;
    const statuses = healingStatuses.get(unit.id) ?? [];
    for (const lotus of statuses) {
      if (lotus.statusId !== "setLotusSalvation") continue;
      const hpAmount = Math.max(0, Math.floor(unit.level * lotus.hpLevelMultiplier));
      const injuryAmount = Math.max(0, Math.floor(unit.level * lotus.injuryLevelMultiplier));
      if (hpAmount <= 0 && injuryAmount <= 0) continue;
      applyHeal(
        battle,
        collector,
        `r${battle.round}-lotus-salvation-${unit.id}`,
        lotus.sourceId,
        unit,
        hpAmount,
        rules,
        0,
        random,
        injuryAmount,
      );
    }
    for (const manaStatus of statuses) {
      if (manaStatus.statusId !== "setManaConcentration") continue;
      const amount = Math.max(0, Math.floor(unit.level * manaStatus.levelMultiplier));
      if (amount <= 0) continue;
      applyManaRestore(
        battle,
        collector,
        `r${battle.round}-mana-concentration-${unit.id}`,
        manaStatus.sourceId,
        unit,
        { kind: "manaRestore", amount },
      );
    }
    for (const lifeStatus of statuses) {
      if (lifeStatus.statusId !== "setLifeContinuance") continue;
      const amount = Math.max(0, Math.floor(unit.level * lifeStatus.levelMultiplier));
      if (amount <= 0) continue;
      applyHeal(
        battle,
        collector,
        `r${battle.round}-life-continuance-${unit.id}`,
        lifeStatus.sourceId,
        unit,
        amount,
        rules,
        0,
        random,
      );
    }
    for (const regeneration of statuses) {
      if (regeneration.statusId !== "regeneration") continue;
      if (!unit.isActive()) break;
      const regenActionId = `r${battle.round}-regeneration-${unit.id}`;
      applyHeal(
        battle,
        collector,
        regenActionId,
        regeneration.sourceId,
        unit,
        regeneration.hpAmount,
        rules,
        0,
        random,
        regeneration.injuryAmount,
        undefined,
        {
          firstRegenerationTick: regeneration.sourceSkillId?.endsWith("_rain_touch") === true
            && regeneration.activeFromRound === battle.round,
        },
      );
    }
  }

  // Tongling chixiao 3: when the owner is downed, an on-field tongling creature sacrifices itself to revive them, each restoring 10% of max HP.
  for (const unit of orderedUnits) {
    if (unit.condition !== "downed" || !hasSupportStarTalentSkill(unit, 12086)
      || (unit.starTalentBattle.difuCompanionReviveUntilRound ?? 0) >= battle.round) continue;
    const companions = battle.units.filter(ally => ally.isActive() && ally.id.startsWith(`${unit.id}-underworld-companion-`));
    if (companions.length === 0) continue;
    const actionId = `r${battle.round}-companion-sacrifice-${unit.id}`;
    const hpAfter = reviveFromDeath(battle, collector, actionId, companions[0]!.id, unit,
      Math.floor(unit.baseStats.maxHp * companions.length / 10), 0);
    if (hpAfter === null) continue;
    unit.starTalentBattle.difuCompanionReviveUntilRound = battle.round + 5;
    collector.emit({ type: "HeroRevived", actionId, sourceId: companions[0]!.id, targetId: unit.id, hpAfter, injuryAfter: unit.injury });
    for (const companion of companions) {
      const exit = companion.forceExit();
      if (exit) emitDefeatTransition(companion, exit, actionId, collector, actionId, companion.id);
    }
  }

  for (const unit of orderedUnits) {
    if (!unit.isActive()) continue;
    unit.restoreEternity();
    if (!unit.miraclePending || !unit.summonOwnerId) continue;
    const owner = battle.findUnit(unit.summonOwnerId);
    if (!owner || owner.condition !== "downed") continue;
    const actionId = "r" + battle.round + "-super-miracle-" + unit.id;
    let bonus = 100;
    for (const id of unit.toState().skillIds ?? []) {
      const book = SUMMON_SKILL_CATALOG[id as SummonSkillId];
      if (book && !isFaith(id) && !id.endsWith("faith-denial")) bonus += isSuperBook(id) ? 100 : book.special || book.tier === "advanced" ? 50 : 25;
    }
    const hpAfter = reviveFromDeath(battle, collector, actionId, unit.id, owner, Math.floor(owner.level * 12 * bonus / 100), 0);
    if (hpAfter === null) continue;
    emitStatusRemovals(collector, actionId, unit.id, owner.id, owner.removeStatuses(s => isSealTypeStatusId(s.statusId)), "dispel");
    collector.emit({ type: "HeroRevived", actionId, sourceId: unit.id, targetId: owner.id, hpAfter, injuryAfter: owner.injury });
    const exit = unit.forceExit();
    if (exit) emitDefeatTransition(unit, exit, actionId, collector, actionId, unit.id);
  }

  // Meditation: summons restore mana each round by level.
  for (const unit of orderedUnits) {
    if ((unit.kind !== "summon" && !unit.toState().skillIds?.length) || !unit.isActive()) {
      continue;
    }
    const regen = summonRoundRegen(unit);
    const actionId = `r${battle.round}-summon-regen-${unit.id}`;
    if (unit.hasSummonSkill("mhxy-super-regeneration")) {
      const burst = rollSummonChance(battle, collector, random, actionId, unit.id, unit.id, "summon.super-regeneration", 1_000);
      applyHeal(battle, collector, actionId, unit.id, unit, unit.level * (burst ? 12 : 1), rules, 0, random);
    }
    if (unit.hasSummonSkill("mhxy-super-meditation") && unit.summonOwnerId && battle.round - unit.entryRound < 5) {
      const owner = battle.findUnit(unit.summonOwnerId);
      if (owner?.isActive()) applyManaRestore(battle, collector, actionId, unit.id, owner,
        { kind: "manaRestore", amount: Math.floor(owner.level / 2) });
    }
    if (unit.hasSummonSkill("life-shelter")) {
      const ownerId = unit.summonOwnerId ?? unit.combatItemOwnerId;
      const owner = ownerId === undefined ? undefined : battle.findUnit(ownerId);
      if (owner?.isActive() && rollSummonChance(battle, collector, random, actionId, unit.id, owner.id,
        "summon.life-shelter", 3_000)) {
        // The original amounts are unspecified. Use ordinary regeneration and meditation rates.
        applyHeal(battle, collector, actionId, unit.id, owner, unit.level, rules, 0, random);
        applyManaRestore(battle, collector, actionId, unit.id, owner,
          { kind: "manaRestore", amount: Math.floor(unit.level / 2) });
      }
    }
    if (regen.mp > 0) {
      applyManaRestore(battle, collector, actionId, unit.id, unit, { kind: "manaRestore", amount: regen.mp });
    }
  }

  // 5. Energy and star-burst gauge: set energy grows even when downed; the star-burst gauge grows only for heroes on the field.
  for (const unit of orderedUnits) {
    if (unit.isActive()) {
      unit.gainStarBurst(STAR_BURST_PER_ROUND);
    }
    if (unit.setLoadout && getSetEnergyCost(unit.setLoadout) !== undefined) {
      const change = unit.restoreSetEnergy(1);
      collector.emit({ type: "EnergyRegenerated", resource: "set", targetId: unit.id,
        amount: change.after - change.before, energyBefore: change.before, energyAfter: change.after,
        condition: unit.condition });
    }
    // Each energy-cost skill recovers separately up to its own cap; skills disrupted by youming energy skip this, others recover as usual.
    for (const abilityId of unit.energySkillIds) {
      const energyBefore = unit.energyOf(abilityId);
      if (energyBefore >= unit.energyCapOf(abilityId)) continue;
      if (unit.hasEnergyBlockFor(abilityId)) {
        collector.emit({
          type: "EnergyRegenerationBlocked",
          targetId: unit.id,
          abilityId,
          preventedAmount: 1,
          energyBefore,
          energyAfter: energyBefore,
          condition: unit.condition,
        });
        continue;
      }
      const energyChange = unit.restoreEnergy(abilityId, 1);
      collector.emit({
        type: "EnergyRegenerated",
        targetId: unit.id,
        abilityId,
        amount: energyChange.after - energyBefore,
        energyBefore,
        energyAfter: energyChange.after,
        condition: unit.condition,
      });
    }
  }

  // Qianji ling: units on the field gain rage at each round end, including the last round.
  for (const unit of orderedUnits) {
    const amount = rageFlowAmounts.get(unit.id) ?? 0;
    if (amount > 0 && unit.isActive()) gainRage(collector, unit, unit.id, amount, `r${battle.round}-set-rage-flow-${unit.id}`);
    // Chanxin chixiao 3: restores five rage at each round end.
    if (unit.isActive() && hasSupportStarTalentSkill(unit, 8631)) {
      gainRage(collector, unit, unit.id, 5, `r${battle.round}-star-rage-${unit.id}`);
    }
  }

  for (const unit of orderedUnits) {
    const taming = tamingOf(unit);
    if (taming && unit.isActive() && taming.resetRound !== battle.round && hasTaming(unit, "rising-dragon")
      && !isHidden(unit) && collector.events.some(event => event.type === "ActionStarted"
        && event.actorId === unit.id && getAbility(event.abilityId).targetSide === "enemy")) {
      taming.dragonStacks = Math.min(3, (taming.dragonStacks ?? 0) + 1);
    }
  }
  resolvePutuoLotusAtRoundEnd(battle, collector, random, rules, healingStatuses);
  resolveStarTalentPhysicalAtRoundEnd(battle, collector, random, rules, healingStatuses);
  resolveStarTalentMagicAtRoundEnd(battle, collector, random, rules);
  seedFangcunMarksAtRoundEnd(battle, collector, random);
  resolveStarTalentSealAtRoundEnd(battle, collector, random, rules, cannotCastAtRoundEnd, healingStatuses);
  resolveStarTalentLingyueAtRoundEnd(battle, collector, random, rules);
  // Putuo zidian 2: in player-vs-player battles, gains lianyi at the round end every four rounds, so next round's
  // lianhua dushi reliably picks two targets; the status expires naturally at the next round end.
  if (battle.mode === "pvp" && battle.round > 0 && battle.round % 4 === 0) {
    for (const unit of orderedUnits) {
      if (!unit.isActive() || !hasSupportStarTalentSkill(unit, 9060)) continue;
      const status: StatusInstance = {
        statusId: "lotusIntent",
        sourceId: unit.id,
        remainingRounds: 1,
        sourceSkillId: "star-talent.9060",
        special: true,
      };
      unit.applyStatusInstance(status);
      unit.starTalentBattle.putuoLotusIntentUntilRound = battle.round + 1;
      emitStarTalentStatusApplied(
        collector,
        `r${battle.round}-star-talent-9060-${unit.id}`,
        unit.id,
        unit,
        status,
      );
    }
  }
  // 6. Set triggers.
  resolveAutomaticSets(battle, collector, random, rules, orderedUnits);

  resolveTowerRoundEnd(battle, collector, rules, random);
}

function emitLifecycleTransition(
  target: BattleUnit,
  transition: LifecycleTransition,
  collector: EventCollector,
): void {
  if (target.kind !== "summon") {
    return;
  }

  if (transition.type === "ghost-tick") {
    collector.emit({
      type: "GhostReviveTick",
      targetId: target.id,
      reviveRoundsRemaining: transition.reviveRoundsRemaining,
    });
    return;
  }

  collector.emit({ type: "SummonRevived", targetId: target.id, hpAfter: target.hp });
}

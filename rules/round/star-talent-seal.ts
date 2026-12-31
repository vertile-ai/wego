import { starTalentEffectId } from "../star-talents";
import { Battle } from "../battle";
import { statusIsNegative } from "../status-classes";
import { evaluateStarTalentSeal, hasSealStarSkill, STAR_HARVEST_SHIELD_SOURCE_IDS, starTalentSealRulesFor, type StarTalentSealHook } from "../star-talent-seal";
import { MANA_CONCENTRATION_LEVEL_MULTIPLIER } from "../sets";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition, AbilityEffect, BattleEvent, StatusInstance, UnitId } from "../types";
import { gainRage } from "./character-skills";
import { applyDamage } from "./damage";
import { applyHeal } from "./healing";
import { applyStarTalentLifeBreath } from "./sect-wuzhuang";
import { applySealAbilityFollowUp, applyStealthPoison, gainStarHarvestShield, isOwnPansiSeal, markStatus, recordSealAbilityUse, resolveRemovedSeals, rewardAnimalPoisonDefeat, settleSharedDrunk } from "./star-talent-seal-nodes";
import { type EventCollector, type RandomSource, type StarTalentDamageEvent, isQixingCurseSpellAbility, oppositeSide, readRoll } from "./shared";
import { starTalentCannotCast } from "./star-talent-magic";
import { applyStarTalentSetStatus, hasStarTalentRoundMarker, starTalentDefeatEventsForAction, starTalentRoll } from "./star-talent-physical";
import { applyStatus, isSealTypeStatusId } from "./status";
import { isFangcunSpellMarkFrom } from "./targets";

const isHeavenLockStatus = (status: StatusInstance): boolean => (
  status.statusId === "sealed" && status.sourceSkillId === "sect_zhenyuan_wuzhuang_heavenly_seal_heaven_lock"
);

export function resolveStarTalentSealAtRoundEnd(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  rules: CombatRulesConfig,
  cannotCastAtRoundEnd?: ReadonlyMap<UnitId, boolean>,
  sealsBeforeTick?: ReadonlyMap<UnitId, StatusInstance[]>,
): void {
  if (battle.round <= 0) return;

  // Pansi Wange Zidian I: at round end gain rage by the number of animal poisons on enemies, at most 5 per round.
  // The native text counts animal poisons on enemies regardless of who applied them.
  for (const actor of battle.units) {
    if (!actor.isActive() || !hasSealNativeStarTalent(actor, 12100)) continue;
    const animalPoisonCount = battle.unitsOn(oppositeSide(actor.side)).reduce((count, target) => count
      + target.statuses.filter((status) => (
        status.statusId === "poison"
          && status.poisonKind === "animal"
      )).length, 0);
    const rageAmount = Math.min(5, animalPoisonCount);
    if (rageAmount > 0) {
      gainRage(collector, actor, actor.id, rageAmount, `r${battle.round}-star-talent-${actor.id}`);
    }
  }

  // Duocui Hejing: at round end, without star shield, 20% chance to gain a shield of level x 1.
  for (const actor of battle.units) {
    if (!actor.isActive() || !hasSealStarSkill(actor, 9716) || actor.statuses.some(status => status.statusId === "shield"
      && STAR_HARVEST_SHIELD_SOURCE_IDS.includes(status.sourceSkillId ?? ""))) continue;
    const actionId = `r${battle.round}-star-talent-9716-${actor.id}`;
    if (starTalentRoll(battle, collector, random, actionId, actor.id, actor.id, 9716, "round-end-shield", 2_000)) {
      gainStarHarvestShield(collector, actionId, actor, actor.level);
    }
  }

  // Wuzhuang Zidian I: at round end gain rage by the number of Xiuli Qiankun statuses on enemies, 5 each, regardless of caster.
  for (const actor of battle.units) {
    if (!actor.isActive() || !hasSealNativeStarTalent(actor, 9299)) continue;
    const heavenLockCount = battle.unitsOn(oppositeSide(actor.side))
      .reduce((count, target) => count + target.statuses.filter(isHeavenLockStatus).length, 0);
    if (heavenLockCount > 0) {
      gainRage(collector, actor, actor.id, heavenLockCount * 5,
        `r${battle.round}-star-talent-${actor.id}-heaven-lock`);
    }
  }

  // Wuzhuang Zidian III: when a target sealed by own Xiuli Qiankun fails to act this round, restore 20 rage; each Xiuli Qiankun status triggers once.
  for (const event of collector.events) {
    if (event.type !== "ActionSkipped" || event.reason !== "sealed") continue;
    const target = battle.findUnit(event.actorId);
    if (target === undefined) continue;
    for (const status of sealsBeforeTick?.get(target.id) ?? target.statuses) {
      if (!isHeavenLockStatus(status) || status.starTriggered === true) continue;
      const actor = battle.findUnit(status.sourceId);
      if (!actor?.isActive() || actor.side === target.side || !hasSealNativeStarTalent(actor, 11701)) continue;
      status.starTriggered = true;
      const current = target.statuses.find((candidate) => isHeavenLockStatus(candidate) && candidate.sourceId === actor.id);
      if (current !== undefined) markStatus(target, current, { starTriggered: true });
      gainRage(collector, actor, actor.id, 20,
        `r${battle.round}-star-talent-${actor.id}-heaven-lock-failed-${target.id}`);
    }
  }

  // Wuzhuang Qiankun Lanyu II: at round end, an allied hero below 30% MP gets 3 rounds of Ningshen Juqi,
  // at most once per round, preferring the hero with the lowest MP ratio. Restore rate reuses the existing WEGO Ningshen Juqi status model (level x 2).
  for (const actor of battle.units) {
    if (!actor.isActive()) continue;
    const manaTalentId = [9291, 11704].find((candidate) => hasSealNativeStarTalent(actor, candidate));
    if (manaTalentId === undefined) continue;
    const actionId = `r${battle.round}-star-talent-${actor.id}`;
    const ally = battle.unitsOn(actor.side)
      .filter((unit) => unit.kind === "hero" && unit.isActive() && !unit.hasStatus("setManaConcentration")
        && unit.mp * BASIS_POINTS < unit.baseStats.maxMp * 3_000)
      .sort((left, right) => left.mp / left.baseStats.maxMp - right.mp / right.baseStats.maxMp || left.id.localeCompare(right.id))[0];
    if (ally !== undefined) {
      const status: StatusInstance = {
        statusId: "setManaConcentration",
        sourceId: actor.id,
        remainingRounds: 3,
        setId: "mana_concentration",
        levelMultiplier: MANA_CONCENTRATION_LEVEL_MULTIPLIER,
        sourceSkillId: `star-talent.${manaTalentId}`,
      };
      ally.applyStatusInstance(status);
      emitStarTalentStatusApplied(collector, actionId, actor.id, ally, status);
    }
  }

  for (const actor of battle.units) {
    if (!actor.isActive() || actor.baseStats.maxHp <= 0) continue;
    const hpBps = Math.floor(actor.hp * BASIS_POINTS / actor.baseStats.maxHp);
    if (hpBps > 3_000) continue;

    const state = actor.toState();
    const actionId = `r${battle.round}-star-talent-${actor.id}`;
    const evaluation = evaluateStarTalentSeal({
      actor: state,
      talentIds: state.starTalentIds,
      pageId: state.starTalentPageId,
      abilityId: "",
      atRoundEnd: true,
      actorCurrentHpBps: hpBps,
      // Statuses are decremented after this function; take the snapshot from before decrement, so a one-round seal
      // expiring first does not misjudge "cannot trigger while unable to cast" as triggerable.
      actorCannotCast: cannotCastAtRoundEnd?.get(actor.id) ?? starTalentCannotCast(actor, battle),
      roll: (checkId, chanceBps) => {
        const match = /^star-talent\.(\d+)\.(.+)$/.exec(checkId);
        if (match === null) return false;
        return starTalentRoll(
          battle,
          collector,
          random,
          actionId,
          actor.id,
          actor.id,
          Number(match[1]),
          match[2],
          chanceBps,
        );
      },
    });
    for (const hook of evaluation.hooks) {
      if (hook.event !== "fangcun-round-end-gain-piaomiao" || !actor.isActive()) continue;
      applyStatus(
        battle,
        collector,
        actionId,
        actor.id,
        actor,
        { kind: "status", statusId: "firstAttackImmune", remainingRounds: hook.remainingRounds ?? 2 },
        random,
        rules,
        undefined,
        `star-talent.${hook.nativeTalentId}`,
      );
    }
  }
}

/** Tiangong Lanyu II / entry node: creates the existing starGale (Tiangang Fazhang) status on the first round. */
export function resolveStarTalentSealAtBattleStart(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  rules: CombatRulesConfig,
  units: readonly BattleUnit[],
): void {
  if (battle.round !== 1) return;
  for (const unit of units) {
    if (!unit.isActive()) continue;
    // Duocui Hejing: gain a star shield of level x 1 on entering battle; both battle setup and the first round reach here, granted once.
    if (hasSealStarSkill(unit, 9716) && !unit.statuses.some(status => status.sourceSkillId === "star-talent.9716")) gainStarHarvestShield(collector, `r1-star-talent-9716-${unit.id}`, unit, unit.level);
    const nativeTalentId = [11408, 11421].find((candidate) => hasSealNativeStarTalent(unit, candidate));
    if (nativeTalentId === undefined) continue;
    if (unit.statuses.some((status) => (
      status.statusId === "setCelestialBarrier"
        && status.sourceSkillId === `star-talent.${nativeTalentId}`
    ))) continue;
    const evaluation = evaluateStarTalentSeal({
      actor: unit.toState(),
      talentIds: unit.toState().starTalentIds,
      pageId: unit.toState().starTalentPageId,
      abilityId: "star-talent-battle-start",
      atBattleStart: true,
    });
    const hook = evaluation.hooks.find((candidate) => candidate.event === "tiangong-battle-start-celestial-barrier");
    if (hook === undefined) continue;
    applyStarTalentSetStatus(
      collector,
      `r${battle.round}-star-talent-entry-${unit.id}`,
      unit,
      hook.nativeTalentId,
      "setCelestialBarrier",
      hook.remainingRounds ?? 5,
    );
  }
  void random;
  void rules;
}

export function hasSealNativeStarTalent(unit: BattleUnit, nativeTalentId: number): boolean {
  return starTalentSealRulesFor(unit.starTalentIds ?? [], unit.starTalentPageId)
    .some((rule) => starTalentEffectId(rule.nativeTalentId) === nativeTalentId);
}

/**
 * The base star HP loss of Pansi Wange is not given in the current 100-119 table; the reference client data only says
 * "triggers the HP loss effect of star power once". WEGO uses the level x 3 published by an older node of
 * the same path as a WEGO setting, and keeps real direct damage on the event for the
 * animal poison follow-up checks of 12102/12111.
 */
const PANSI_STAR_POWER_HP_LOSS_PER_LEVEL = 3;

export function applyPansiStarPowerHpLoss(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  source: BattleUnit,
  target: BattleUnit,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (!source.isActive() || !target.isTargetable() || source.side === target.side) return;

  // Manwu Hejing: a seal applied while the target has an abnormal status doubles its first HP loss.
  const doubled = target.statuses.find((status) => status.starPowerDoubled === true && status.sourceId === source.id);
  if (doubled !== undefined) markStatus(target, doubled, { starPowerDoubled: undefined });
  const amount = Math.max(1, target.level * PANSI_STAR_POWER_HP_LOSS_PER_LEVEL * (doubled === undefined ? 1 : 2));
  const resolution = applyDamage(
    battle,
    collector,
    {
      actionId,
      sourceId: source.id,
      targetId: target.id,
      damageKind: "direct",
      // Pansi star power HP loss is triggered by the seal being dispelled or expiring, with no action of its own, so it is passive damage.
      damageOrigin: "passive",
      basePower: amount,
      recordSpellMark: false,
    },
    random,
    rules,
  );
  if (resolution === null || !target.isActive()) return;

  const sourceState = source.toState();
  const evaluation = evaluateStarTalentSeal({
    actor: sourceState,
    talentIds: sourceState.starTalentIds,
    pageId: sourceState.starTalentPageId,
    abilityId: "pansi-star-power-hp-loss",
    target: target.toState(),
    starPowerHpLossEvent: true,
    roll: (checkId, chanceBps) => {
      const match = /^star-talent\.(\d+)\.(.+)$/.exec(checkId);
      return match !== null && starTalentRoll(
        battle,
        collector,
        random,
        actionId,
        source.id,
        target.id,
        Number(match[1]),
        match[2],
        chanceBps,
      );
    },
  });
  const poisonHook = evaluation.hooks.find((hook) => hook.event === "pansi-star-power-animal-poison");
  if (poisonHook === undefined || target.isActive() !== true) return;
  const chanceSucceeded = evaluation.chances.some((chance) => (
    chance.nativeTalentId === poisonHook.nativeTalentId
      && chance.checkId.endsWith(".animal-poison")
      && chance.success === true
  ));
  if (!chanceSucceeded) return;
  applyStatus(
    battle,
    collector,
    actionId,
    source.id,
    target,
    {
      kind: "status",
      statusId: "poison",
      remainingRounds: poisonHook.remainingRounds ?? 3,
      amount: 200,
      poisonKind: "animal",
    },
    random,
    rules,
    undefined,
    `star-talent.${poisonHook.nativeTalentId}`,
  );
}

export function applyStarTalentSealAfterAction(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: readonly BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  // Pansi "sealed or down" can still write the set status after the down event; writing directly
  // through applyStatusInstance is necessary because the normal status entry rejects downed targets.
  const defeatTargets = new Set(starTalentDefeatEventsForAction(collector, actionId).map((event) => event.targetId));
  for (const target of battle.units) {
    if (!defeatTargets.has(target.id)) continue;
    rewardAnimalPoisonDefeat(battle, collector, actionId, target);
    const talentId = [9654, 9667, 9693].find((candidate) => hasSealNativeStarTalent(target, candidate));
    if (talentId === undefined) continue;
    if (hasStarTalentRoundMarker(
      collector,
      target.id,
      `star-talent.${talentId}.silkworm-cocoon`,
      battle.round,
    )) continue;
    const evaluation = evaluateStarTalentSeal({
      actor: target.toState(),
      talentIds: target.toState().starTalentIds,
      pageId: target.toState().starTalentPageId,
      abilityId: ability.id,
      ability,
      actorWasSealedOrDowned: true,
      actorWasDowned: true,
      roll: (checkId, chanceBps) => {
        const match = /^star-talent\.(\d+)\.(.+)$/.exec(checkId);
        return match === null
          ? false
          : starTalentRoll(
              battle,
              collector,
              random,
              actionId,
              target.id,
              target.id,
              Number(match[1]),
              match[2],
              chanceBps,
            );
      },
    });
    const cocoonHook = evaluation.hooks.find((hook) => (
      hook.event === "pansi-gain-silkworm-cocoon"
        || hook.event === "pansi-wange-gain-silkworm-cocoon"
    ));
    if (cocoonHook !== undefined) {
      applyStarTalentSetStatus(
        collector,
        actionId,
        target,
        cocoonHook.nativeTalentId,
        "setSilkwormCocoon",
        cocoonHook.remainingRounds ?? 3,
      );
    }
  }

  // Pansi Chengguang III: after a Pansi unit with Tiancan Jian is actually hit by a hero unit, each Tiancan Jian
  // triggers animal poison at most once. This reads the real damage events already produced by this action, to avoid
  // treating misses, immunities or status-only actions as "attacked by a hero". Animal poison damage
  // uses the current WEGO Qianzhushou setting of 200; the native node only gives 3 rounds and 35% chance.
  if (actor.kind === "hero") {
    const heroAttackTargets = new Set(collector.events
      .filter((event): event is Extract<BattleEvent, { type: "DamageApplied" }> => (
        event.type === "DamageApplied"
          && event.actionId === actionId
          && event.sourceId === actor.id
          && event.amount > 0
          && (event.damageKind === "physical" || event.damageKind === "magic")
          && event.targetId !== actor.id
          && battle.findUnit(event.targetId)?.side !== actor.side
      ))
      .map((event) => event.targetId));
    for (const targetId of heroAttackTargets) {
      const cocoonTarget = battle.findUnit(targetId);
      if (cocoonTarget === undefined) continue;
      const talentId = [9696, 12109].find((candidate) => hasSealNativeStarTalent(cocoonTarget, candidate));
      const cocoon = cocoonTarget.statuses.find((status) => status.statusId === "setSilkwormCocoon" && status.starTriggered !== true);
      if (talentId === undefined || cocoon === undefined) continue;
      const targetState = cocoonTarget.toState();
      const evaluation = evaluateStarTalentSeal({
        actor: targetState,
        talentIds: targetState.starTalentIds,
        pageId: targetState.starTalentPageId,
        abilityId: ability.id,
        ability,
        target: actor.toState(),
        targetWasHeroAttack: true,
        actorHasSilkwormCocoon: true,
        roll: (checkId, chanceBps) => {
          const match = /^star-talent\.(\d+)\.(.+)$/.exec(checkId);
          return match !== null && starTalentRoll(
            battle,
            collector,
            random,
            actionId,
            cocoonTarget.id,
            actor.id,
            Number(match[1]),
            match[2],
            chanceBps,
          );
        },
      });
      const poisonHook = evaluation.hooks.find((hook) => hook.event === "pansi-cocoon-animal-poison");
      const chanceSucceeded = poisonHook !== undefined && evaluation.chances.some((chance) => (
        chance.nativeTalentId === poisonHook.nativeTalentId
          && chance.checkId.endsWith(".animal-poison")
          && chance.success === true
      ));
      if (!chanceSucceeded || poisonHook === undefined) continue;
      applyStatus(
        battle,
        collector,
        actionId,
        cocoonTarget.id,
        actor,
        {
          kind: "status",
          statusId: "poison",
          remainingRounds: poisonHook.remainingRounds ?? 3,
          amount: 200,
          poisonKind: "animal",
        },
        random,
        rules,
        undefined,
        `star-talent.${talentId}`,
      );
      markStatus(cocoonTarget, cocoon, { starTriggered: true });
    }
  }

  recordSealAbilityUse(battle, collector, actionId, actor, ability);
  settleSharedDrunk(battle, collector);
  applyStealthPoison(battle, collector, actionId, actor, ability, targets, random, rules);
  resolveRemovedSeals(battle, collector, random, rules);

  if (!actor.isActive()) return;
  applySealAbilityFollowUp(battle, collector, actionId, actor, ability, targets, random, rules);

  const actorState = actor.toState();
  const talentIds = actorState.starTalentIds ?? [];
  const hasTalent = (nativeTalentId: number): boolean => talentIds.some(id => starTalentEffectId(id) === nativeTalentId);
  // Wuming Duocui Biyou III: the shield after Wind Blade hits is computed from the total actual physical damage of this cast,
  // capped at hero level x 10, lasting 3 rounds; the shield source id lets the next damage read +10% physical damage.
  if (ability.id === "soul_wuming_gu_wind-blade") {
    const starHarvestTalentId = [9798, 12211].find(hasTalent);
    if (starHarvestTalentId !== undefined) {
      const damageTotal = collector.events
        .filter((event): event is StarTalentDamageEvent => (
          event.type === "DamageApplied"
            && event.actionId === actionId
            && event.sourceId === actor.id
            && event.damageKind === "physical"
            && event.amount > 0
            && battle.findUnit(event.targetId)?.side !== actor.side
        ))
        .reduce((total, event) => total + event.amount, 0);
      const shieldAmount = Math.min(actor.level * 10, Math.floor(damageTotal * 1_500 / BASIS_POINTS));
      if (shieldAmount > 0 && hasSealStarSkill(actor, 9716)) gainStarHarvestShield(collector, actionId, actor, shieldAmount);
      else if (shieldAmount > 0) {
        applyStatus(
          battle,
          collector,
          actionId,
          actor.id,
          actor,
          { kind: "status", statusId: "shield", remainingRounds: 3, amount: shieldAmount },
          random,
          rules,
          ability,
          `star-talent.${starHarvestTalentId}`,
        );
      }
    }
  }
  // Tianmo Ambush (anxi) Lanyu I / Biyou I: the next action after leaving stealth is checked once each.
  // The native text gives no unit for speed/level; WEGO converts the percentage ratio of speed to level into
  // basis points and adds the explicit native 5%; plant poison reuses the current Duxinshu WEGO setting of 200 / 2 rounds.
  const leftTianmoStealth = collector.events.some((event) => (
    event.type === "StatusRemoved"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.targetId === actor.id
      && event.statusId === "stealthed"
  ));
  if (leftTianmoStealth && (hasTalent(8852) || hasTalent(8865))) {
    const nativeTalentId = hasTalent(8852) ? 8852 : 8865;
    const chanceBps = Math.min(
      BASIS_POINTS,
      Math.max(0, Math.floor(actor.effectiveStats().speed * 100 / Math.max(1, actor.level)) + 500),
    );
    if (starTalentRoll(battle, collector, random, actionId, actor.id, actor.id,
      nativeTalentId, "stealth-exit-reduction", chanceBps)) {
      applyStatus(
        battle,
        collector,
        actionId,
        actor.id,
        actor,
        { kind: "status", statusId: "damageReduction", remainingRounds: 1, amountBps: 2_000 },
        random,
        rules,
        ability,
        `star-talent.${nativeTalentId}`,
      );
    }
  }
  const isYanFan = ability.id === "soul_tianmo_li_swallow-return";
  const isYuhun = ability.soulFormula === true;
  const evaluation = evaluateStarTalentSeal({
    actor: actorState,
    talentIds,
    pageId: actorState.starTalentPageId,
    abilityId: ability.id,
    ability,
    target: targets[0]?.toState(),
    afterYanFan: isYanFan,
    afterYuhunSpell: isYuhun,
  });

  // Zhouhun thunder nodes only read spell damage this action actually dealt; immune, missed or
  // already-downed targets get no new talisman mark. Mark sources all use the separate thunder talisman skill id,
  // so 11210/11207 do not mistake another system's spellMarked of the same name.
  const isShenxiaoLeiFa = ability.id === "sect_qixing_fangcun_curse_script_star_bolt";
  const isTaiyiShenLei = ability.id === "sect_qixing_fangcun_curse_script_dream_dominion";
  const isQixingCurseSpell = isQixingCurseSpellAbility(ability);
  const qixingDamageEvents = collector.events.filter((event): event is Extract<BattleEvent, { type: "DamageApplied" }> => (
    event.type === "DamageApplied"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && (event.damageKind === "magic" || event.damageKind === "physical")
      && event.amount > 0
      && battle.findUnit(event.targetId)?.side !== actor.side
  ));
  // Zhouhun Zidian I: attacking a target marked by this unit's own talisman restores only 5 rage per target per action; on the 120 and 150 level pages at most twice per round.
  // Take the snapshot before this action adds marks; marks on knocked-down targets are already cleared, so read the record from when they fell.
  const markRageLimit = hasSealStarSkill(actor, 8736) ? Number.POSITIVE_INFINITY : hasSealStarSkill(actor, 11218) ? 2 : 0;
  if (actor.kind === "hero" && markRageLimit > 0) {
    const rageState = actor.starTalentBattle.fangcunMarkRage?.round === battle.round
      ? actor.starTalentBattle.fangcunMarkRage : { round: battle.round, count: 0 };
    const rageTargets = new Set(collector.events
      .filter((event): event is Extract<BattleEvent, { type: "DamageApplied" }> => (
        event.type === "DamageApplied"
          && event.actionId === actionId
          && event.sourceId === actor.id
          && event.amount > 0
          && (event.damageKind === "physical" || event.damageKind === "magic")
          && battle.findUnit(event.targetId)?.side !== actor.side
      ))
      .map((event) => event.targetId));
    for (const targetId of rageTargets) {
      const target = battle.getUnit(targetId);
      const downedMarks = target.starTalentBattle.marksOnDown;
      const marks = [...target.statuses, ...(downedMarks?.actionId === actionId ? downedMarks.marks : [])];
      if (rageState.count >= markRageLimit || !marks.some((status) => isFangcunSpellMarkFrom(status, actor.id))) continue;
      rageState.count += 1;
      actor.starTalentBattle.fangcunMarkRage = rageState;
      gainRage(collector, actor, actor.id, 5, actionId);
    }
  }
  const applyFangcunSpellMark = (
    target: BattleUnit,
    sourceSkillId: string,
    remainingRounds = 4,
    stacks?: number,
  ): void => {
    if (!target.isActive()) return;
    applyStatus(
      battle,
      collector,
      actionId,
      actor.id,
      target,
      {
        kind: "status",
        statusId: "spellMarked",
        remainingRounds,
        amount: 24,
        damageRatioBps: 2_400,
        ...(stacks === undefined ? {} : { stacks }),
      },
      random,
      rules,
      undefined,
      sourceSkillId,
    );
    // StatusBook.write keeps the existing round-end trigger amount when stacking or refreshing; existing stacks are not
    // written again as a new status here, so the two talisman marks of 11206 are not counted twice.
  };
  if (actor.kind === "hero" && actorState.sectId === "qixing_fangcun") {
    for (const damageEvent of qixingDamageEvents) {
      const target = battle.findUnit(damageEvent.targetId);
      if (target === undefined || !target.isActive()) continue;
      const targetMarkCount = target.statuses.filter((status) => isFangcunSpellMarkFrom(status, actor.id))
        .reduce((count, status) => count + (status.stacks ?? 1), 0);
      const targetEvaluation = evaluateStarTalentSeal({
        actor: actorState,
        talentIds,
        pageId: actorState.starTalentPageId,
        abilityId: ability.id,
        ability,
        target: target.toState(),
        abilityIsQixingCurseSpell: isQixingCurseSpell,
        abilityIsShenxiaoLeiFa: isShenxiaoLeiFa,
        abilityIsTaiyiShenLei: isTaiyiShenLei,
        targetHasFangcunMark: targetMarkCount > 0,
        targetFangcunMarkCount: targetMarkCount,
        afterDamage: true,
        roll: (checkId, chanceBps) => {
          const match = /^star-talent\.(\d+)\.(.+)$/.exec(checkId);
          return match !== null && starTalentRoll(
            battle,
            collector,
            random,
            actionId,
            actor.id,
            target.id,
            Number(match[1]),
            match[2],
            chanceBps,
          );
        },
      });
      if (targetEvaluation.hooks.some((hook) => hook.event === "fangcun-curse-spell-mark")) {
        applyFangcunSpellMark(target, "sect_qixing_fangcun_curse_script_curse_mark", 4, 1);
      }
      if (targetEvaluation.hooks.some((hook) => hook.event === "fangcun-shenxiao-extra-mark")) {
        applyFangcunSpellMark(target, "sect_qixing_fangcun_curse_script_curse_mark", 4, 1);
      }
      const extendHook = targetEvaluation.hooks.find((hook) => hook.event === "fangcun-taiyi-extend-own-mark");
      if (extendHook !== undefined) {
        const ownMark = (status: StatusInstance): status is Extract<StatusInstance, { statusId: "spellMarked" }> => (
          isFangcunSpellMarkFrom(status, actor.id)
        );
        const mark = target.statuses.find(ownMark);
        if (mark?.statusId === "spellMarked") {
          const removed = target.removeStatuses(ownMark, 1);
          const currentMark = removed.find((status): status is Extract<StatusInstance, { statusId: "spellMarked" }> => (
            isFangcunSpellMarkFrom(status, actor.id)
          )) ?? mark;
          target.applyStatusInstance({
            ...currentMark,
            remainingRounds: currentMark.remainingRounds + (extendHook.amount ?? 1),
          });
          collector.emit({
            type: "StatusApplied",
            actionId,
            sourceId: actor.id,
            targetId: target.id,
            statusId: mark.statusId,
            sourceSkillId: mark.sourceSkillId,
            remainingRounds: currentMark.remainingRounds + (extendHook.amount ?? 1),
            amount: currentMark.damage,
          });
        }
      }
      if (isTaiyiShenLei && targetEvaluation.hooks.some((hook) => hook.event === "fangcun-taiyi-double-mark")) {
        const doubleMarkHook = targetEvaluation.hooks.find((hook) => hook.event === "fangcun-taiyi-double-mark");
        applyFangcunSpellMark(
          target,
          "sect_qixing_fangcun_curse_script_curse_mark",
          4,
          doubleMarkHook?.stackCount ?? 2,
        );
      }
    }
  }
  if (actor.kind === "hero" && isTaiyiShenLei && (hasTalent(8798) || hasTalent(11211))) {
    const defeatedHeroTargetIds = new Set(actor.starTalentBattle.fangcunTaiyiDefeatedHeroTargetIds ?? []);
    for (const damageEvent of qixingDamageEvents) {
      const target = battle.findUnit(damageEvent.targetId);
      if (target?.kind === "hero" && damageEvent.hpAfter <= 0) {
        defeatedHeroTargetIds.add(target.id);
      }
    }
    actor.starTalentBattle.fangcunTaiyiDefeatedHeroTargetIds = [...defeatedHeroTargetIds];
  }

  // Wuzhuang Chengguang II: group Jingxin / group Qingxin rolls 30% per target independently and writes the same
  // lifeBreath + regeneration status; recovery parameters still come from the existing lifeBreath helper.
  if (ability.id === "rage_group_clear_mind" || ability.id === "rage_group_calm_mind") {
    for (const target of targets) {
      if (!target.isActive()) continue;
      const targetEvaluation = evaluateStarTalentSeal({
        actor: actorState,
        talentIds,
        pageId: actorState.starTalentPageId,
        abilityId: ability.id,
        ability,
        target: target.toState(),
        afterGroupCleanse: true,
        roll: (checkId, chanceBps) => {
          const match = /^star-talent\.(\d+)\.(.+)$/.exec(checkId);
          return match === null
            ? false
            : starTalentRoll(
                battle,
                collector,
                random,
                actionId,
                actor.id,
                target.id,
                Number(match[1]),
                match[2],
                chanceBps,
              );
        },
      });
      const lifeBreathHook = targetEvaluation.hooks.find((hook) => hook.event === "wuzhuang-group-cleanse-life-breath");
      if (lifeBreathHook !== undefined) {
        applyStarTalentLifeBreath(
          battle,
          collector,
          actionId,
          actor.id,
          target,
          lifeBreathHook.nativeTalentId,
          lifeBreathHook.remainingRounds ?? 3,
          random,
          rules,
          ability,
        );
      }
    }
  }

  // 11210 clears one talisman mark from each thunder talisman target this action actually attacked; the status source must
  // match the candidate filter of resolveTargets, to avoid removing another system's mark of the same name.
  if (ability.id === "sect_qixing_fangcun_curse_script_star_bolt"
    && evaluation.rules.some((rule) => starTalentEffectId(rule.nativeTalentId) === 11210)) {
    const extraMarkedTargetIds = new Set(collector.events
      .filter((event): event is Extract<BattleEvent, { type: "ChanceRolled" }> => (
        event.type === "ChanceRolled"
          && event.actionId === actionId
          && event.sourceId === actor.id
          && event.checkId === "star-talent.11210.extra-attack"
          && event.success
      ))
      .map((event) => event.targetId));
    for (const target of targets) {
      if (!extraMarkedTargetIds.has(target.id)) continue;
      const removed = target.removeStatuses((status) => isFangcunSpellMarkFrom(status, actor.id), 1);
      for (const status of removed) {
        if (status.statusId === "spellMarked" && (status.stacks ?? 1) > 1) {
          target.applyStatusInstance({
            ...status,
            stacks: (status.stacks ?? 1) - 1,
          });
        }
        collector.emit({
          type: "StatusRemoved",
          actionId,
          sourceId: actor.id,
          targetId: target.id,
          statusId: status.statusId,
          sourceSkillId: status.sourceSkillId,
        });
      }
    }
  }

  // 8859 is the only Yanfan node on the current 100-119 page backed by current table evidence.
  const hasYanFanTalent = hasTalent(8859);
  if (isYanFan && (hasYanFanTalent || evaluation.hooks.some((hook) => (
    hook.event === "tianmo-yanfan-seal-immunity"
  )))) {
    const status = actor.applyStatus({
      kind: "status",
      statusId: "sealImmune",
      remainingRounds: 1,
    }, actor.id, false, false, ability.id);
    collector.emit({
      type: "StatusApplied",
      actionId,
      sourceId: actor.id,
      targetId: actor.id,
      statusId: status.statusId,
      sourceSkillId: status.sourceSkillId,
      remainingRounds: status.remainingRounds,
    });
  }

  // Biyou II on both Fangcun pages is explicitly "after using a soul formula, seal resistance +20% for 2 rounds".
  if (isYuhun && (hasTalent(8758) || hasTalent(8771)
    || evaluation.hooks.some((hook) => hook.event === "fangcun-yuhun-seal-ward"))) {
    const status = actor.applyStatus({
      kind: "status",
      statusId: "sealWard",
      remainingRounds: 2,
      amountBps: 2_000,
    }, actor.id, false, false, ability.id);
    const sealResistanceBps = status.statusId === "sealWard"
      ? status.sealResistanceBps
      : undefined;
    collector.emit({
      type: "StatusApplied",
      actionId,
      sourceId: actor.id,
      targetId: actor.id,
      statusId: status.statusId,
      sourceSkillId: status.sourceSkillId,
      remainingRounds: status.remainingRounds,
      ...(sealResistanceBps === undefined ? {} : { sealResistanceBps }),
    });
  }

  // Two follow-up effects of Piaomiao Fu: Chengguang I adds 1 round of duration (Piaomiao Fu added by star talents keeps its own native round count and is not extended),
  // and 8756 restores 3 per hero level. The restore value is explicit in the native text and uses the shared healing entry.
  if (ability.id === "sect_qixing_fangcun_talisman_guard_heavenly_seal") {
    const current = actor.statuses.find((status) => status.statusId === "firstAttackImmune" && status.sourceSkillId === ability.id);
    if (current !== undefined && hasSealStarSkill(actor, 8704)) {
      actor.removeStatusInstance(current);
      const extended = { ...current, remainingRounds: current.remainingRounds + 1 };
      actor.applyStatusInstance(extended);
      emitStarTalentStatusApplied(collector, actionId, actor.id, actor, extended);
    }
    if (hasTalent(8756)) {
      applyHeal(
        battle,
        collector,
        actionId,
        actor.id,
        actor,
        actor.level * 3,
        rules,
        0,
        random,
        0,
        undefined,
        { sourceAbilityId: ability.id },
      );
    }
  }

  // random/rules keep the same call signature as other star talent post-processors; this function has no unconfirmed chance.
  void battle;
  void random;
  void rules;
}

/**
 * Handles seal path events of the "after taking spell damage" kind produced by this action.
 *
 * The trigger of these nodes is the target that was hit, so they cannot hang on the caster's action hook; instead, after each
 * action's normal damage and sect follow-up effects resolve, each target is checked from this action's DamageApplied
 * events. Only native chances and round counts are used; Kongchan reuses the existing spell / divine skill
 * immunity, and the Wuzhuang spell barrier reuses magicImmune(enemyOnly) and the magic defense down status.
 */
export function applyStarTalentSealAfterIncomingMagicDamage(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  ability: AbilityDefinition,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const incomingMagicEvents = collector.events
    .filter((event): event is Extract<BattleEvent, { type: "DamageApplied" }> => (
      event.type === "DamageApplied"
        && event.actionId === actionId
        && event.damageKind === "magic"
        && event.amount > 0
    ))
    .filter((event) => {
      const source = battle.findUnit(event.sourceId);
      const target = battle.findUnit(event.targetId);
      return source !== undefined && target !== undefined && source.side !== target.side;
    });
  const targetIds = new Set(incomingMagicEvents.map((event) => event.targetId));

  for (const targetId of targetIds) {
    const target = battle.findUnit(targetId);
    if (target === undefined || target.baseStats.maxHp <= 0) continue;
    const targetMagicEvents = incomingMagicEvents.filter((event) => event.targetId === target.id);
    const actorWasDowned = !target.isActive() && targetMagicEvents.some((event) => event.hpAfter === 0);
    const hpBps = Math.floor(target.hp * BASIS_POINTS / target.baseStats.maxHp);
    const lowHpActive = target.isActive() && hpBps < 3_000;
    if (!lowHpActive && !actorWasDowned) continue;

    const talentIds = target.toState().starTalentIds ?? [];
    const evaluation = evaluateStarTalentSeal({
      actor: target.toState(),
      talentIds,
      pageId: target.toState().starTalentPageId,
      abilityId: ability.id,
      ability,
      afterMagicDamage: true,
      actorCurrentHpBps: hpBps,
      actorWasDowned,
      roll: (checkId, chanceBps) => {
        const match = /^star-talent\.(\d+)\.(.+)$/.exec(checkId);
        if (match === null) return false;
        return starTalentRoll(
          battle,
          collector,
          random,
          actionId,
          target.id,
          target.id,
          Number(match[1]),
          match[2],
          chanceBps,
        );
      },
    });

    for (const hook of evaluation.hooks) {
      if (hook.event === "tianmo-low-hp-stealth") {
        applyStatus(
          battle,
          collector,
          actionId,
          target.id,
          target,
          { kind: "status", statusId: "stealthed", remainingRounds: hook.remainingRounds ?? 1 },
          random,
          rules,
          undefined,
          `star-talent.${hook.nativeTalentId}`,
        );
      }
      if (hook.event === "tianmo-low-hp-empty-cicada") {
        const sourceSkillId = `star-talent.${hook.nativeTalentId}`;
        const magicImmune: StatusInstance = {
          statusId: "magicImmune",
          sourceId: target.id,
          remainingRounds: hook.remainingRounds ?? 1,
          sourceSkillId,
        };
        target.applyStatusInstance(magicImmune);
        emitStarTalentStatusApplied(collector, actionId, target.id, target, magicImmune);
        const rageImmune = target.applyStatus({
          kind: "status", statusId: "rageImmune", remainingRounds: hook.remainingRounds ?? 1,
        }, target.id, false, false, sourceSkillId);
        emitStarTalentStatusApplied(collector, actionId, target.id, target, rageImmune);
      }
      if (hook.event === "wuzhuang-low-hp-spell-shield" && lowHpActive) {
        const sourceSkillId = `star-talent.${hook.nativeTalentId}`;
        const magicImmune: StatusInstance = {
          statusId: "magicImmune",
          sourceId: target.id,
          remainingRounds: hook.remainingRounds ?? 1,
          enemyOnly: true,
          sourceSkillId,
        };
        target.applyStatusInstance(magicImmune);
        emitStarTalentStatusApplied(collector, actionId, target.id, target, magicImmune);
        const defenseDown: StatusInstance = {
          statusId: "defenseDown",
          sourceId: target.id,
          remainingRounds: hook.remainingRounds ?? 1,
          amount: 0,
          amountBps: 3_000,
          defenseScope: "both",
          sourceSkillId,
        };
        target.applyStatusInstance(defenseDown);
        emitStarTalentStatusApplied(collector, actionId, target.id, target, defenseDown);
      }
      if (hook.event === "wuzhuang-magic-defeat-spell-shield" && actorWasDowned) {
        const sourceSkillId = `star-talent.${hook.nativeTalentId}`;
        const magicImmune: StatusInstance = {
          statusId: "magicImmune",
          sourceId: target.id,
          remainingRounds: hook.remainingRounds ?? 2,
          enemyOnly: true,
          sourceSkillId,
        };
        target.applyStatusInstance(magicImmune);
        emitStarTalentStatusApplied(collector, actionId, target.id, target, magicImmune);
      }
    }
  }
}

/**
 * Star talent status events after a seal attempt ends.
 * The 50% roll of 9652 is made once only on a successful seal; the rage on being sealed of 11412/11425 resolves once per enemy
 * seal spell attempt, even if the seal is resisted.
 */
export function applyStarTalentSealAfterStatus(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  source: BattleUnit,
  target: BattleUnit,
  effect: Extract<AbilityEffect, { kind: "status" }>,
  sourceAbility: AbilityDefinition | undefined,
  sealed: boolean,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (!isSealTypeStatusId(effect.statusId) || !source.isActive()) return;

  const sourceState = source.toState();
  const evaluation = evaluateStarTalentSeal({
    actor: sourceState,
    talentIds: sourceState.starTalentIds,
    pageId: sourceState.starTalentPageId,
    abilityId: sourceAbility?.id ?? "star-talent-seal",
    ability: sourceAbility,
    target: target.toState(),
    sealSucceeded: sealed,
  });
  const sourceHasTalent = (nativeTalentId: number): boolean => evaluation.rules.some((rule) => (
    starTalentEffectId(rule.nativeTalentId) === nativeTalentId
  ));

  // After a failed Zhuihun Pojia / Lihun Shixin seal, a 40% chance leaves the matching one-round
  // "armor break / mind loss": it only lowers defense or spirit, and does not forbid skills. Amount reuses the fixed 200 of both skills on a successful seal.
  const failureStatusTalentId = [8751, 8764].find(sourceHasTalent);
  if (!sealed && failureStatusTalentId !== undefined
    && (sourceAbility?.id === "sect_qixing_fangcun_talisman_guard_armor_break"
      || sourceAbility?.id === "sect_qixing_fangcun_talisman_guard_returning_seal")
    && starTalentRoll(battle, collector, random, actionId, source.id, target.id, failureStatusTalentId, "failure-status", 4_000)) {
    const sourceSkillId = `star-talent.${failureStatusTalentId}`;
    applyStatus(
      battle,
      collector,
      actionId,
      source.id,
      target,
      sourceAbility.id.endsWith("armor_break")
        ? { kind: "status", statusId: "defenseDown", remainingRounds: 1, amount: 200, defenseScope: "physical" }
        : { kind: "status", statusId: "attackDown", remainingRounds: 1, amount: 200, attackScope: "magic" },
      random,
      rules,
      undefined,
      sourceSkillId,
    );
  }

  const extendTalentId = [9652, 9665].find((nativeTalentId) => sourceHasTalent(nativeTalentId));
  if (sealed && extendTalentId !== undefined) {
    const chanceBps = 5_000;
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId: source.id,
      targetId: target.id,
      checkId: `star-talent.${extendTalentId}.extend-abnormal`,
    });
    const success = rollBps < chanceBps;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId: source.id,
      targetId: target.id,
      checkId: `star-talent.${extendTalentId}.extend-abnormal`,
      probabilityBps: chanceBps,
      rollBps,
      success,
    });
    if (success) {
      for (const current of target.statuses.filter((status) => statusIsNegative(status))) {
        const extended = { ...current, remainingRounds: current.remainingRounds + 2 };
        // StatusBook.apply treats a magic poison write as a new stack.  This is a
        // duration refresh, so remove that exact entry first to preserve its stacks.
        if (current.statusId === "poison" && current.poisonKind === "magic") {
          target.removeStatuses((status) => (
            status.statusId === "poison" && status.poisonKind === "magic"
          ), 1);
        }
        target.applyStatusInstance(extended);
        emitStarTalentStatusApplied(collector, actionId, source.id, target, extended);
      }
    }
  }

  // Pansi Chengguang I: after a successful seal, 30% chance to put the target into two rounds of distraction (yiluan).
  const confusionTalentId = [9655, 9668].find((nativeTalentId) => sourceHasTalent(nativeTalentId));
  if (sealed && confusionTalentId !== undefined && target.isActive()
    && starTalentRoll(
      battle,
      collector,
      random,
      actionId,
      source.id,
      target.id,
      confusionTalentId,
      "confusion",
      3_000,
    )) {
    applyStatus(
      battle,
      collector,
      actionId,
      source.id,
      target,
      { kind: "status", statusId: "disoriented", remainingRounds: 2 },
      random,
      rules,
      sourceAbility,
      `star-talent.${confusionTalentId}`,
    );
  }

  // Wuzhuang Biyou I: on a successful seal, give self Shengsheng Buxi first; if self already has it, give it to a random
  // other allied unit still on the field. Target choice uses one plain random roll, with no invented extra chance.
  const lifeBreathTalentId = [9296, 11709].find((nativeTalentId) => sourceHasTalent(nativeTalentId));
  if (sealed && lifeBreathTalentId !== undefined) {
    let lifeBreathTarget: BattleUnit | undefined;
    if (!source.hasStatus("lifeBreath")) {
      lifeBreathTarget = source;
    } else {
      const allies = battle.unitsOn(source.side)
        .filter((unit) => unit.id !== source.id && unit.isActive())
        .sort((left, right) => left.id.localeCompare(right.id));
      if (allies.length > 0) {
        const rollBps = readRoll(random, {
          round: battle.round,
          actionId,
          sourceId: source.id,
          targetId: source.id,
          checkId: `star-talent.${lifeBreathTalentId}.life-breath-target`,
        });
        lifeBreathTarget = allies[Math.min(
          allies.length - 1,
          Math.floor(rollBps * allies.length / BASIS_POINTS),
        )];
      }
    }
    if (lifeBreathTarget !== undefined) {
      applyStarTalentLifeBreath(
        battle,
        collector,
        actionId,
        source.id,
        lifeBreathTarget,
        lifeBreathTalentId,
        3,
        random,
        rules,
        sourceAbility,
      );
    }
  }

  if (sealed && source.side !== target.side) {
    const isSectSeal = sourceAbility?.sectId !== undefined && sourceAbility.sectId === sourceState.sectId;
    // Yingfu Hejing: gain 5 rage after a successful sect seal, doubled when acting from stealth.
    if (isSectSeal && hasSealStarSkill(source, 11319)) {
      gainRage(collector, source, source.id, source.hasStatus("stealthed") ? 10 : 5, actionId);
    }
    // Tianshi Chixiao I (120 page): remember the primary target sealed this round for extra damage at round end.
    if (hasSealStarSkill(source, 8754) && collector.primaryTargetId === target.id) {
      source.starTalentBattle.fangcunSealedPrimary = { round: battle.round, targetId: target.id };
    }
    // Wange Chixiao I: after a successful Qingyi Mianmian seal, 30% chance to gain Tiancan Jian.
    if (sourceAbility?.id.endsWith("_silk_seal") && hasSealStarSkill(source, 9607)
      && starTalentRoll(battle, collector, random, actionId, source.id, source.id, 9607, "silkworm-cocoon", 3_000)) {
      applyStarTalentSetStatus(collector, actionId, source, 9607, "setSilkwormCocoon", 3);
    }
    const ownSeal = target.statuses.find((status) => status.statusId === effect.statusId && isOwnPansiSeal(status, source.id));
    // Wange Hejing: on a successful seal, immediately trigger one star HP loss and remove 10 rage from the target.
    if (ownSeal !== undefined && hasSealStarSkill(source, 9616)) {
      applyPansiStarPowerHpLoss(battle, collector, actionId, source, target, random, rules);
      const change = target.spendRage(Math.min(10, target.rage));
      if (change.before > change.after) {
        collector.emit({ type: "RageDrained", actionId, sourceId: source.id, targetId: target.id,
          amount: change.before - change.after, rageBefore: change.before, rageAfter: change.after });
      }
    }
  }

  // Tiangong Zidian I: after Xiangmo Ta hits, 30% chance to gain three rounds of starGale (Tiangang Fazhang).
  if (sealed && sourceAbility?.id === "sect_lingxiao_tiangong_exorcist_seal_suppress"
    && sourceHasTalent(11416)
    && starTalentRoll(battle, collector, random, actionId, source.id, source.id, 11416, "celestial-barrier", 3_000)) {
    applyStarTalentSetStatus(collector, actionId, source, 11416, "setCelestialBarrier", 3);
  }

  // Tiangong Zidian III: after a successful Xiangmo Ta seal, 50% chance to give the target three rounds of isolation.
  // Reuses the generic status entry, so the damage resolver still handles isolation's first-hit damage bonus and no-protection rule.
  if (sealed && sourceAbility?.id === "sect_lingxiao_tiangong_exorcist_seal_suppress"
    && sourceHasTalent(11418)
    && starTalentRoll(battle, collector, random, actionId, source.id, target.id, 11418, "isolated", 5_000)) {
    applyStatus(
      battle,
      collector,
      actionId,
      source.id,
      target,
      { kind: "status", statusId: "isolated", remainingRounds: 3 },
      random,
      rules,
      sourceAbility,
      "star-talent.11418",
    );
  }

  // The native subject of 11412/11425 is "when hit by an enemy seal spell".
  // So the Tiangong node belongs to the sealed target, not the sealing source; one enemy seal spell
  // attempt (success or failure) restores 5. Only when the skill dodge check of 1561/1562 succeeds in the same attempt
  // is the extra 5 of star power handed to the evaluator, so a normal seal is not counted as 10.
  if (source.side !== target.side) {
    const starPowerTriggered = collector.events.some((event) => (
      event.type === "ChanceRolled"
        && event.actionId === actionId
        && event.targetId === target.id
        && event.success
        && event.checkId.endsWith(".skill-evasion")
    ));
    const targetEvaluation = evaluateStarTalentSeal({
      actor: target.toState(),
      talentIds: target.toState().starTalentIds,
      pageId: target.toState().starTalentPageId,
      abilityId: sourceAbility?.id ?? "star-talent-seal",
      ability: sourceAbility,
      target: source.toState(),
      actorWasSealed: true,
      actorWasSealedOrDowned: sealed,
      // The target side only needs "gain Tiancan Jian when sealed"; the target's own
      // "after a successful seal" nodes are not mistaken for sealing-source nodes.
      sealSucceeded: false,
      starPowerTriggered,
    });
    let gainsPiaoMiao: StarTalentSealHook | undefined;
    if (sealed) {
      const targetCocoonEvaluation = evaluateStarTalentSeal({
        actor: target.toState(),
        talentIds: target.toState().starTalentIds,
        pageId: target.toState().starTalentPageId,
        abilityId: sourceAbility?.id ?? "star-talent-seal",
        ability: sourceAbility,
        target: source.toState(),
        actorWasSealed: true,
        actorWasSealedOrDowned: true,
        sealSucceeded: false,
        roll: (checkId, chanceBps) => {
          const match = /^star-talent\.(\d+)\.(.+)$/.exec(checkId);
          return match === null
            ? false
            : starTalentRoll(
                battle,
                collector,
                random,
                actionId,
                target.id,
                target.id,
                Number(match[1]),
                match[2],
                chanceBps,
              );
        },
      });
      // The 30% was already rolled in the evaluation above.
      gainsPiaoMiao = targetCocoonEvaluation.hooks.find(hook => hook.event === "fangcun-sealed-gain-piaomiao");
      const targetCocoonHook = targetCocoonEvaluation.hooks.find((hook) => (
        hook.event === "pansi-gain-silkworm-cocoon"
          || hook.event === "pansi-wange-gain-silkworm-cocoon"
      ));
      if (targetCocoonHook !== undefined) {
        if (targetCocoonEvaluation.chances.some((chance) => (
          chance.nativeTalentId === targetCocoonHook.nativeTalentId
            && chance.checkId.endsWith(".silkworm-cocoon")
            && chance.success === true
        ))) {
          applyStarTalentSetStatus(
            collector,
            actionId,
            target,
            targetCocoonHook.nativeTalentId,
            "setSilkwormCocoon",
            targetCocoonHook.remainingRounds ?? 3,
          );
        }
      }
    }
    // Yingfu Hejing: a target hit by a sect seal gains no rage from it.
    const rageGainBlocked = sealed && sourceAbility?.sectId === sourceState.sectId && hasSealStarSkill(source, 11319);
    if (!rageGainBlocked && targetEvaluation.rules.some((rule) => starTalentEffectId(rule.nativeTalentId) === 11412 || starTalentEffectId(rule.nativeTalentId) === 11425)) {
      for (const hook of targetEvaluation.hooks) {
        if (hook.event === "tiangong-seal-hit-rage" && hook.amount !== undefined) {
          gainRage(collector, target, target.id, hook.amount, actionId);
        }
      }
    }

    // When sealed, Piaomiao Fu rolls 30% independently per the native text; on success it grants two rounds of first-hit immunity.
    // This uses the existing firstAttackImmune instead of a separate "Piaomiao" status; it does not trigger when the seal is resisted.
    if (sealed && target.isActive()) {
      if (gainsPiaoMiao !== undefined) {
        applyStatus(
          battle,
          collector,
          actionId,
          target.id,
          target,
          { kind: "status", statusId: "firstAttackImmune", remainingRounds: 2 },
          random,
          rules,
          undefined,
          `star-talent.${gainsPiaoMiao.nativeTalentId}`,
        );
      }
    }
  }

  void sourceAbility;
  void rules;
}

export function emitStarTalentStatusApplied(
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  status: StatusInstance,
): void {
  const sealResistanceBps = status.statusId === "sealWard"
    ? status.sealResistanceBps
    : undefined;
  const defenseScope = status.statusId === "defenseUp" || status.statusId === "defenseDown"
    ? status.defenseScope
    : undefined;
  collector.emit({
    type: "StatusApplied",
    actionId,
    sourceId,
    targetId: target.id,
    statusId: status.statusId,
    sourceSkillId: status.sourceSkillId,
    remainingRounds: status.remainingRounds,
    ...(status.statusId === "poison" ? { poisonKind: status.poisonKind ?? "summon", amount: status.damage } : {}),
    ...(status.statusId === "sealed" ? { restriction: status.restriction } : {}),
    ...(sealResistanceBps === undefined ? {} : { sealResistanceBps }),
    ...(status.statusId === "sealImmune" && status.sealSectId !== undefined ? { sealSectId: status.sealSectId } : {}),
    ...("amount" in status && status.amount !== undefined ? { amount: status.amount } : {}),
    ...("amountBps" in status && status.amountBps !== undefined ? { amountBps: status.amountBps } : {}),
    ...(status.statusId === "healingBlocked" ? { healingRedirectBps: status.healingRedirectBps } : {}),
    ...(status.statusId === "fearOnFirstHit" ? { chanceBps: status.chanceBps } : {}),
    ...(defenseScope === undefined ? {} : { defenseScope }),
    ...(status.statusId === "magicImmune" && status.enemyOnly === true ? { enemyOnly: true } : {}),
    ...(status.statusId === "damageReduction" && status.targetCannotBeCritical === true
      ? { targetCannotBeCritical: true }
      : {}),
    ...(status.statusId === "lingyueMoonStrike"
      ? {
          criticalChanceBonusBps: status.criticalChanceBonusBps,
          criticalDamageBonusBps: status.criticalDamageBonusBps,
          physicalDamageBonusBps: status.physicalDamageBonusBps,
          ambushDamageBonusBps: status.ambushDamageBonusBps,
          ignoresRebound: status.ignoresRebound,
        }
      : {}),
    ...(status.statusId === "lingyueMoonChain"
      ? {
          incomingDamageBonusBps: status.incomingDamageBonusBps,
          sealVulnerabilityBps: status.sealVulnerabilityBps,
          secondActionPending: status.secondActionPending,
          persistentAfterAction: status.persistentAfterAction,
        }
      : {}),
    ...(status.statusId === "lingyueBaiJie"
      ? { criticalChanceBonusBps: status.criticalChanceBonusBps }
      : {}),
    ...(status.statusId === "lingyueVoidGuard"
      ? {
          damageBonusBps: status.damageBonusBps,
          downedRecoveryDamageBonusBps: status.downedRecoveryDamageBonusBps,
          forceDownAtRoundEnd: status.forceDownAtRoundEnd,
          triggeredDowned: status.triggeredDowned,
        }
      : {}),
    ...(status.statusId === "lingyueFoxHeart"
      ? { damageBonusBps: status.damageBonusBps, defenseIgnoreBps: status.defenseIgnoreBps }
      : {}),
    ...(status.statusId === "lingyueShieldGuard"
      ? {
          damageReductionBps: status.damageReductionBps,
          damageToHealingBps: status.damageToHealingBps,
          alsoRecoverInjury: status.alsoRecoverInjury,
        }
      : {}),
  });
}

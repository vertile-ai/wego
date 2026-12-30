import { starEffectSkillId } from "../star-talents";
import { getAbility } from "../abilities";
import { Battle } from "../battle";
import {
  evaluateStarTalentSupport, isPutuoLotus, isPutuoRadiance, isPutuoSpirit, isWuliangGalan, isWuliangLuohan, WULIANG_GALAN_ABILITY_ID, WULIANG_LUOHAN_ABILITY_ID,
} from "../star-talent-support";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { skillCurveScale, unitSkillLevel } from "../skill-level";
import { BattleUnit, type DefeatTransition } from "../unit";
import type { AbilityDefinition, BattleEvent, StatusInstance, UnitId } from "../types";
import { gainRage } from "./character-skills";
import { applyDamage } from "./damage";
import { applyCleanse, applyHeal } from "./healing";
import { type EventCollector, type PendingAction, type RandomSource, readRoll, spellSectCount } from "./shared";
import { starTalentRoll } from "./star-talent-physical";
import { emitStarTalentStatusApplied } from "./star-talent-seal";
import { applyStatus, emitStatusRemovals } from "./status";

/** Chunyu chengguang 1: after the lotus holder goes down, the lotus moves to the ally with the lowest current HP ratio. */
export function applyPutuoLotusTransferOnDefeat(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  defeatedTarget: BattleUnit,
  transition: DefeatTransition,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (transition.type !== "downed") return;
  const lotus = defeatedTarget.statuses.find((status): status is Extract<StatusInstance, { statusId: "regeneration" }> => (
    status.statusId === "regeneration"
      && status.sourceSkillId?.endsWith("_rain_touch") === true
  ));
  if (lotus === undefined) return;
  const source = battle.findUnit(lotus.sourceId);
  if (source === undefined) return;
  const sourceAbilityId = lotus.sourceSkillId ?? "";
  const checkAlreadySucceeded = (checkId: string): boolean => collector.events.some((event) => (
    event.type === "ChanceRolled"
      && event.checkId === checkId
      && event.success
      && (event.actionId?.startsWith(`r${battle.round}-`) === true || event.actionId === actionId)
  ));
  const support = evaluateStarTalentSupport({
    actor: source.toState(),
    target: defeatedTarget.toState(),
    talentIds: source.toState().starTalentIds,
    pageId: source.toState().starTalentPageId,
    abilityId: sourceAbilityId,
    isMonsterBattle: battle.mode === "pve",
    isPlayerBattle: battle.mode === "pvp",
    targetWasDefeated: true,
    targetHasLotus: true,
    roundNumber: battle.round,
    allies: battle.unitsOn(source.side).map(unit => unit.toState()),
    roll: (checkId, probabilityBps) => {
      const match = /^star-talent\.(\d+)\.(.+)$/.exec(checkId);
      if (match === null || checkAlreadySucceeded(checkId)) {
        return false;
      }
      return starTalentRoll(
        battle,
        collector,
        random,
        actionId,
        source.id,
        defeatedTarget.id,
        Number(match[1]),
        match[2]!,
        probabilityBps,
      );
    },
  });
  if (!support.hooks.some((hook) => hook.event === "putuo-lotus-transfer-now")) return;
  const candidate = battle.unitsOn(source.side)
    .filter((unit) => unit.isActive() && unit.id !== defeatedTarget.id)
    .sort((left, right) => (
      left.hp * Math.max(1, right.baseStats.maxHp) - right.hp * Math.max(1, left.baseStats.maxHp)
      || left.id.localeCompare(right.id)
    ))[0];
  if (candidate === undefined) return;
  attachPutuoLotus(battle, collector, actionId, source, candidate, random, rules);
}

/** Lianhua dushi attached by a star talent: uses the skill's own per-round healing for three rounds; one attached at round end starts healing at the end of the next round. */
export function attachPutuoLotus(
  battle: Battle, collector: EventCollector, actionId: string, source: BattleUnit, target: BattleUnit,
  random: RandomSource, rules: CombatRulesConfig, atRoundEnd = false,
): void {
  const ability = getAbility(`sect_nanhai_putuo_${source.toState().pathId}_rain_touch`);
  const lotus = ability.effect?.kind === "sequence"
    ? ability.effect.effects.find(effect => effect.kind === "status" && effect.statusId === "regeneration") : undefined;
  if (lotus?.kind !== "status") return;
  applyStatus(battle, collector, actionId, source.id, target, atRoundEnd
    ? { ...lotus, activeFromRound: battle.round + 1, amount: skillCurveScale(lotus.amount ?? 0, unitSkillLevel(source, ability.id)) }
    : lotus, random, rules, ability, ability.id);
}

/** Lingxing: the skill text only says it raises magic defense without giving the amount; WEGO setting uses a fixed defense increase of 300. */
const PUTUO_SPIRIT_MAGIC_DEFENSE = 300;

/** Extra effects after a putuo sect spell revival: chunyu 11515 gives lianhua dushi and clears healing reduction, ci'en 11509 gives lingxing. */
export function applyPutuoSectRevive(
  battle: Battle, collector: EventCollector, actionId: string, reviver: BattleUnit, target: BattleUnit,
  ability: AbilityDefinition | undefined, random: RandomSource, rules: CombatRulesConfig,
): void {
  if (ability?.sectId !== "nanhai_putuo" || ability.soulFormula) return;
  if (hasSupportStarTalentSkill(reviver, 11515)
    && starTalentRoll(battle, collector, random, actionId, reviver.id, target.id, 11515, "sect-revive-lotus", 7_000)) {
    emitStatusRemovals(collector, actionId, reviver.id, target.id,
      target.removeStatuses(status => HEALING_REDUCTION_STATUSES.has(status.statusId)), "dispel");
    if (!target.statuses.some(isPutuoLotus)) attachPutuoLotus(battle, collector, actionId, reviver, target, random, rules);
  }
  if (hasSupportStarTalentSkill(reviver, 11509) && !target.statuses.some(isPutuoSpirit)) {
    const spirit: StatusInstance = { statusId: "lingXing", sourceId: reviver.id, remainingRounds: 3,
      magicDefenseBonus: PUTUO_SPIRIT_MAGIC_DEFENSE, sourceSkillId: "star-talent.11509", special: true };
    target.applyStatusInstance(spirit);
    emitStarTalentStatusApplied(collector, actionId, reviver.id, target, spirit);
  }
}

/** Statuses that reduce healing received by the target. */
const HEALING_REDUCTION_STATUSES: ReadonlySet<StatusInstance["statusId"]> = new Set([
  "healingDown", "healingBlocked", "disoriented", "hunterMark", "lingeringMelody",
]);

/** Putuo effects when an allied hero goes down: ci'en 9022 restores rage; chunyu 9016 adds lianhua dushi to all allies when the chunyu hero itself goes down. */
export function applyPutuoAllyDowned(
  battle: Battle, collector: EventCollector, targetId: UnitId, actionId: string, random: RandomSource, rules: CombatRulesConfig,
): void {
  const downed = battle.getUnit(targetId);
  if (downed.kind !== "hero") return;
  const allies = battle.unitsOn(downed.side).filter(unit => unit.isActive() && unit.id !== targetId);
  for (const unit of allies) {
    if (!hasSupportStarTalentSkill(unit, 9022) || (unit.starTalentBattle.putuoDownedRageCooldowns?.[targetId] ?? 0) >= battle.round) continue;
    unit.starTalentBattle.putuoDownedRageCooldowns = { ...unit.starTalentBattle.putuoDownedRageCooldowns, [targetId]: battle.round + 3 };
    gainRage(collector, unit, unit.id, 5, actionId);
  }
  if (hasSupportStarTalentSkill(downed, 9016) && (downed.starTalentBattle.putuoFallenLotusCooldownUntilRound ?? 0) < battle.round) {
    downed.starTalentBattle.putuoFallenLotusCooldownUntilRound = battle.round + 8;
    for (const ally of allies) {
      if (!ally.statuses.some(isPutuoLotus)) attachPutuoLotus(battle, collector, actionId, downed, ally, random, rules);
    }
  }
}

/** Ci'en chixiao 2: with at least two allied magic sects, a magic-sect hero carrying the caster's lingyao gains five rage on knocking out a target, once per hero per round. */
export function applyPutuoRadianceDefeatRage(
  battle: Battle, collector: EventCollector, actionId: string, killer: BattleUnit, target: BattleUnit, transition: DefeatTransition,
): void {
  if (killer.side === target.side || !killer.isActive() || killer.kind !== "hero" || killer.toState().role !== "spell"
    || !["downed", "ghost", "exited"].includes(transition.type)
    || killer.starTalentBattle.putuoRadianceRageRound === battle.round) return;
  const radiance = killer.statuses.find(isPutuoRadiance);
  const caster = radiance && battle.findUnit(radiance.sourceId);
  if (!caster || !hasSupportStarTalentSkill(caster, 11514) || spellSectCount(battle.unitsOn(killer.side)) < 2) return;
  killer.starTalentBattle.putuoRadianceRageRound = battle.round;
  gainRage(collector, killer, caster.id, 5, actionId);
}

/** Chunyu round-end lianhua dushi: 9015 extra trigger, 9070 spreading, 11512 granted to dabeizhou targets. lotusByUnit is the snapshot taken before rounds tick down. */
export function resolvePutuoLotusAtRoundEnd(
  battle: Battle, collector: EventCollector, random: RandomSource, rules: CombatRulesConfig,
  statusesBeforeTick: ReadonlyMap<UnitId, readonly StatusInstance[]>,
): void {
  for (const owner of battle.units) {
    const learned = (skillId: number) => hasSupportStarTalentSkill(owner, skillId);
    if (owner.kind !== "hero" || owner.isExited() || owner.toState().sectId !== "nanhai_putuo") continue;
    const allies = battle.unitsOn(owner.side).filter(unit => unit.isActive());
    const ownLotus = (unit: BattleUnit) => (statusesBeforeTick.get(unit.id) ?? []).filter(isPutuoLotus)
      .find(status => status.sourceId === owner.id);
    if (learned(9015)) {
      let triggered = 0;
      for (const unit of allies) {
        const lotus = ownLotus(unit);
        const actionId = `r${battle.round}-star-lotus-again-${unit.id}`;
        if (triggered >= 2 || !lotus
          || !starTalentRoll(battle, collector, random, actionId, owner.id, unit.id, 9015, "lotus-again", 1_500)) continue;
        triggered += 1;
        applyHeal(battle, collector, actionId, owner.id, unit, lotus.hpAmount, rules, 0, random, lotus.injuryAmount, undefined,
          { sourceAbilityId: lotus.sourceSkillId, firstRegenerationTick: false });
      }
    }
    const attachAtRoundEnd = (skillId: number, from: BattleUnit, target: BattleUnit) =>
      attachPutuoLotus(battle, collector, `r${battle.round}-star-talent-${skillId}-${from.id}`, owner, target, random, rules, true);
    const candidates = () => allies.filter(unit => unit.hasStatus("greatCompassion") && !unit.statuses.some(isPutuoLotus));
    if (learned(9070)) {
      for (const unit of allies) {
        const lotus = ownLotus(unit);
        const target = candidates().find(candidate => candidate.id !== unit.id);
        if (!lotus || lotus.spread || !target
          || !starTalentRoll(battle, collector, random, `r${battle.round}-star-talent-9070-${unit.id}`, owner.id, target.id, 9070, "lotus-spread", 3_000)) continue;
        const live = unit.statuses.filter(isPutuoLotus).find(status => status.sourceId === owner.id);
        if (live) unit.applyStatusInstance({ ...live, spread: true });
        attachAtRoundEnd(9070, unit, target);
      }
    }
    if (learned(11512)) {
      const target = candidates().find(unit => starTalentRoll(battle, collector, random,
        `r${battle.round}-star-talent-11512-${unit.id}`, owner.id, unit.id, 11512, "compassion-lotus", 3_000));
      if (target) attachAtRoundEnd(11512, target, target);
    }
  }
}

/** Applies the explicit follow-up statuses of healing star talents; the statuses themselves still go through the shared applyStatus entry. */
export function applyStarTalentHealingFollowUps(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  sourceAbility: AbilityDefinition | undefined,
  sourceSupport: ReturnType<typeof evaluateStarTalentSupport> | undefined,
  isSelectedTarget: boolean,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (sourceSupport === undefined || sourceAbility === undefined) return;

  applyWuliangFormulaBenediction(
    battle,
    collector,
    actionId,
    sourceId,
    target,
    sourceAbility,
    sourceSupport,
    random,
    rules,
  );

  const luohanNow = sourceSupport.hooks.some((hook) => (
    hook.event === "wuliang-heal-luohan-now"
      || hook.event === "wuliang-shared-breath-selected-luohan-now"
      || hook.event === "wuliang-shared-breath-other-luohan-now"
  ));
  if (luohanNow) {
    applyWuliangBlessing(battle, collector, actionId, sourceId, target, WULIANG_LUOHAN_ABILITY_ID, random, rules);
    if (sourceSupport.hooks.some((hook) => (
      (hook.nativeSkillId === 8611)
        && (hook.event === "wuliang-shared-breath-selected-luohan-now"
          || hook.event === "wuliang-shared-breath-other-luohan-now")
    ))) {
      const source = battle.getUnit(sourceId);
      source.starTalentBattle.wuliangSharedBreathLuohanCooldownUntilRound = battle.round + 5;
    }
  }

  if (!isSelectedTarget || !sourceSupport.hooks.some((hook) => hook.event === "wuliang-heal-extend-galan-now")) {
    return;
  }
  extendStatuses(collector, actionId, sourceId, target, isWuliangGalan, 1);
}

/** Extends matching statuses on the target; returns whether any status was extended. */
function extendStatuses(
  collector: EventCollector, actionId: string, sourceId: UnitId, target: BattleUnit,
  matches: (status: StatusInstance) => boolean, rounds: number,
): boolean {
  const existing = target.statuses.filter(matches);
  for (const status of existing) {
    target.removeStatusInstance(status);
    const extended = { ...status, remainingRounds: status.remainingRounds + rounds };
    target.applyStatusInstance(extended);
    emitStarTalentStatusApplied(collector, actionId, sourceId, target, extended);
  }
  return existing.length > 0;
}

/** Luohan jinshen or qielan zhanqi attached by a star talent: uses the skill's own status values for two rounds, without the skill's instant healing. */
export function applyWuliangBlessing(
  battle: Battle, collector: EventCollector, actionId: string, sourceId: UnitId, target: BattleUnit,
  abilityId: string, random: RandomSource, rules: CombatRulesConfig,
): void {
  const ability = getAbility(abilityId);
  const effects = ability.effect?.kind === "sequence" ? ability.effect.effects : [ability.effect];
  for (const effect of effects) {
    if (effect?.kind !== "status") continue;
    applyStatus(battle, collector, actionId, sourceId, target, { ...effect, remainingRounds: 2 }, random, rules, ability, ability.id);
  }
}

/** Chanxin chixiao 1: physical damage bonus (level 120) and an extra luohan jinshen or heal (level 150) after a sect spell revives a target. */
export function applyWuliangSectRevive(
  battle: Battle, collector: EventCollector, actionId: string, reviver: BattleUnit, target: BattleUnit,
  ability: AbilityDefinition | undefined, random: RandomSource, rules: CombatRulesConfig,
): void {
  if (hasSupportStarTalentSkill(reviver, 8684)) {
    target.starTalentBattle.wuliangReviveDamage = { round: battle.round, amount: reviver.level };
  }
  if (ability?.sectId !== "wuliang" || !hasSupportStarTalentSkill(reviver, 11111)
    || !starTalentRoll(battle, collector, random, actionId, reviver.id, target.id, 11111, "sect-revive", 3_000)) return;
  if (!target.statuses.some(isWuliangLuohan)) {
    applyWuliangBlessing(battle, collector, actionId, reviver.id, target, WULIANG_LUOHAN_ABILITY_ID, random, rules);
    return;
  }
  const heal = getAbility("sect_wuliang_benediction_spring_dew");
  if (heal.effect?.kind !== "heal") return;
  applyHeal(battle, collector, actionId, reviver.id, target, heal.effect.amount, rules, heal.effect.healingPowerBps ?? 0,
    random, heal.effect.injuryAmount ?? 0, undefined, { sourceAbilityId: heal.id, activeSkillHeal: true });
}

/** Xuanhu chixiao 1: when an allied damage-dealing hero goes down, the unit restores five rage. */
export function applyWuliangAllyDowned(battle: Battle, collector: EventCollector, targetId: UnitId, actionId: string): void {
  const downed = battle.getUnit(targetId);
  const role = downed.toState().role;
  if (downed.kind !== "hero" || (role !== "physical" && role !== "spell")) return;
  for (const unit of battle.unitsOn(downed.side)) {
    if (unit.isActive() && unit.id !== targetId && hasSupportStarTalentSkill(unit, 8613)) gainRage(collector, unit, unit.id, 5, actionId);
  }
}

/**
 * Chanxin biyou 2: wanwu huichun and mohe wuliang extend the target's existing luohan jinshen and
 * qielan zhanqi by two rounds each; when it has neither, physical sects and physical pets gain
 * qielan zhanqi and other units gain luohan jinshen.
 */
export function applyWuliangFormulaBenediction(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  sourceAbility: AbilityDefinition | undefined,
  sourceSupport: ReturnType<typeof evaluateStarTalentSupport> | undefined,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const hook = sourceSupport?.hooks.find((entry) => entry.event === "wuliang-formula-benediction");
  if (hook === undefined || sourceAbility === undefined) return;
  if (extendStatuses(collector, actionId, sourceId, target,
    status => isWuliangLuohan(status) || isWuliangGalan(status), hook.remainingRounds ?? 2)) return;
  applyWuliangBlessing(battle, collector, actionId, sourceId, target,
    hook.statusId === "galanZhanqi" ? WULIANG_GALAN_ABILITY_ID : WULIANG_LUOHAN_ABILITY_ID, random, rules);
}

/** Putuo chengguang 1: a target called in during this action rolls for lingxing at most once per round. */
export function applyPutuoMidBattleSpirit(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  random: RandomSource,
): void {
  const created = collector.events
    .filter((event): event is Extract<BattleEvent, { type: "SummonCreated" }> => (
      event.type === "SummonCreated" && event.actionId === actionId
    ))
    .map(event => battle.findUnit(event.targetId))
    .filter((unit): unit is BattleUnit => unit !== undefined && unit.isActive());
  if (created.length === 0) return;

  for (const owner of battle.units) {
    if (!owner.isActive() || owner.starTalentBattle.putuoMidBattleSpiritTriggeredRound === battle.round) continue;
    if (!hasSupportStarTalentSkill(owner, 9004)) continue;
    for (const target of created.filter(unit => unit.side === owner.side)) {
      const evaluation = evaluateStarTalentSupport({
        actor: owner.toState(),
        target: target.toState(),
        talentIds: owner.toState().starTalentIds,
        pageId: owner.toState().starTalentPageId,
        abilityId: "star-talent.9004",
        targetEnteredMidBattle: true,
        isPlayerBattle: battle.mode === "pvp",
        isMonsterBattle: battle.mode === "pve",
        roundNumber: battle.round,
        roll: (checkId, probabilityBps) => {
          const match = /^star-talent\.(\d+)\.(.+)$/.exec(checkId);
          if (match === null) return false;
          return starTalentRoll(
            battle,
            collector,
            random,
            actionId,
            owner.id,
            target.id,
            Number(match[1]),
            match[2]!,
            probabilityBps,
          );
        },
      });
      // "Triggers at most once per round" limits the number of rolls, so a failed roll cannot be retried in
      // the same round through a later summon.
      owner.starTalentBattle.putuoMidBattleSpiritTriggeredRound = battle.round;
      const hook = evaluation.hooks.find(entry => entry.event === "putuo-mid-battle-spirit-now");
      if (hook === undefined) break;
      const lingXing: StatusInstance = {
        statusId: "lingXing",
        sourceId: owner.id,
        remainingRounds: hook.remainingRounds ?? 3,
        magicDefenseBonus: PUTUO_SPIRIT_MAGIC_DEFENSE,
        sourceSkillId: `star-talent.${hook.nativeTalentId}`,
        special: true,
      };
      target.applyStatusInstance(lingXing);
      emitStarTalentStatusApplied(collector, actionId, owner.id, target, lingXing);
      break;
    }
  }
}

export function hasSupportStarTalentSkill(unit: BattleUnit, nativeSkillId: number): boolean {
  return evaluateStarTalentSupport({ actor: unit.toState(), abilityId: "" }).rules.some(rule => starEffectSkillId(rule.nativeSkillId) === nativeSkillId);
}

export function applyUnderworldCompanionStarTalents(
  battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit,
  random: RandomSource, rules: CombatRulesConfig,
): void {
  if (!actor.id.includes("-underworld-companion-") || !actor.isActive()) return;
  const state = actor.toState();
  const owner = state.kind === "summon" && state.summonOwnerId ? battle.findUnit(state.summonOwnerId) : undefined;
  if (!owner) return;
  const attacks = collector.events.filter((event): event is Extract<BattleEvent, { type: "DamageApplied" }> =>
    event.type === "DamageApplied" && event.actionId === actionId && event.sourceId === actor.id
      && (event.damageKind === "physical" || event.damageKind === "magic"));
  if (attacks.length === 0) return;
  const targets = [...new Set(attacks.map(event => event.targetId))].map(id => battle.getUnit(id)).filter(target => target.side !== actor.side);
  if (actor.id.includes("-horse-face-") && hasSupportStarTalentSkill(owner, 9542)) {
    for (const target of targets) applyCleanse(battle, collector, actionId, actor.id, target, "positive", 1, undefined, [], random);
  }
  if (actor.id.includes("-ox-head-") && hasSupportStarTalentSkill(owner, 9544)) {
    const target = targets.find(unit => unit.isActive());
    if (target) {
      for (const unit of battle.units) {
        const removed = unit.removeStatuses(status => status.statusId === "lifeSiphon" && status.sourceId === actor.id);
        for (const status of removed) collector.emit({ type: "StatusRemoved", actionId, sourceId: actor.id, targetId: unit.id, statusId: status.statusId });
      }
      applyStatus(battle, collector, actionId, actor.id, target,
        { kind: "status", statusId: "lifeSiphon", remainingRounds: 2, amountBps: 500 }, random, rules);
    }
  }
  if (hasSupportStarTalentSkill(owner, 12085)) {
    const pet = battle.unitsOn(actor.side).filter(unit => unit.kind === "summon" && unit.isActive())
      .sort((left, right) => left.hp - right.hp || left.id.localeCompare(right.id))[0];
    if (pet) {
      const damage = attacks.reduce((sum, event) => sum + Math.max(0, event.hpBefore - event.hpAfter), 0);
      applyHeal(battle, collector, actionId, actor.id, pet, Math.max(pet.level * 2, Math.floor(damage * 0.3)), rules, 0, random);
    }
  }
  // Tongling Biyou II: the 150 page (9547) adds 15% HP per evolution, the lower pages (9539) 10%.
  const evolutionHpBps = hasSupportStarTalentSkill(owner, 9547) ? 1_500 : hasSupportStarTalentSkill(owner, 9539) ? 1_000 : undefined;
  if (evolutionHpBps !== undefined) {
    // Evolution raises current HP by the max HP increase; max HP and attack sync with the situation, and the HP change is recorded as a heal event.
    const evolved = battle.evolveUnderworldCompanion(actor.id, evolutionHpBps);
    if (evolved && evolved.hpAfter > evolved.hpBefore) {
      collector.emit({ type: "HealApplied", actionId, sourceId: owner.id, targetId: actor.id,
        amount: evolved.hpAfter - evolved.hpBefore, hpBefore: evolved.hpBefore, hpAfter: evolved.hpAfter });
    }
  }
}

/** Zhuzai zidian 2: after an enemy carrying shixingu actively attacks the unit, 50% chance to taunt it for two rounds. Must resolve after player battles clear taunt. */
export function applyDominionGuTaunt(
  battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, ability: AbilityDefinition,
  random: RandomSource, rules: CombatRulesConfig,
): void {
  if (ability.targetSide !== "enemy" || !actor.isActive()
    || !actor.statuses.some(status => status.statusId === "poison" && status.poisonKind === "gu")) return;
  const attacked = new Set(collector.events.flatMap(event => event.type === "DamageApplied" && event.actionId === actionId
    && event.sourceId === actor.id && event.damageOrigin === "active" ? [event.targetId] : []));
  for (const id of attacked) {
    const target = battle.getUnit(id);
    if (target.side === actor.side || !target.isActive() || !hasSupportStarTalentSkill(target, 9550)
      || !starTalentRoll(battle, collector, random, actionId, target.id, actor.id, 9550, "gu-taunt", 5_000)) continue;
    // The source is recorded as the dark aura, so the redirect rule matches the aura taunt; no ability is passed, to avoid rolling the aura chance again.
    applyStatus(battle, collector, actionId, target.id, actor, { kind: "status", statusId: "taunted", remainingRounds: 2 },
      random, rules, undefined, "sect_youming_difu_dominion_dark_aura");
  }
}

/** Tongling chixiao 1: after shengsipan, a mamian that has not acted attacks that target at once, and a niutou that has not acted switches to attacking that target this round. */
export function queueCompanionsAfterJudgment(
  battle: Battle, collector: EventCollector, actor: BattleUnit, target: BattleUnit | undefined, pending: PendingAction[], index: number,
): void {
  if (!target?.isTargetable() || target.side === actor.side) return;
  for (const companion of battle.units.filter(unit => unit.isActive() && unit.id.startsWith(`${actor.id}-underworld-companion-`))) {
    if (collector.events.some(event => event.type === "ActionStarted" && event.actorId === companion.id)) continue;
    const at = pending.findIndex(entry => entry.order.actorId === companion.id);
    if (at >= 0) pending.splice(at, 1);
    pending.push({ order: { actorId: companion.id, abilityId: "basicAttack", targetIds: [target.id] }, index,
      ...(companion.id.includes("-horse-face-") ? { forcedNext: true } : {}) });
  }
}

import type { Battle } from "../battle";
import { BASIS_POINTS, calculateDamage, type CombatRulesConfig } from "../rules";
import { unitSkillLevel } from "../skill-level";
import { starTalentEnergyCost } from "../star-talents";
import { FANG_DREAM_TALISMAN, hasSealStarSkill, STAR_HARVEST_SHIELD_SOURCE_IDS } from "../star-talent-seal";
import { statusIsDispellable } from "../status-classes";
import { getAbility } from "../abilities";
import type { BattleUnit } from "../unit";
import type { AbilityDefinition, BattleEvent, StatusInstance, UnitId } from "../types";
import { gainRage } from "./character-skills";
import { applyDamage } from "./damage";
import { applyEffect } from "./effects";
import { applyStatus, emitStatusRemovals, isSealTypeStatusId } from "./status";
import { canSelectEnemy, groupSpellTargetCount } from "./targets";
import { friendlyOutputSectCountFor, oppositeSide, TIANGONG_SUPPRESS_ABILITY_ID, type DamageRequest, type EventCollector, type RandomSource } from "./shared";
import { getSect } from "../sects";
import { applyStarTalentLifeBreath } from "./sect-wuzhuang";
import { starTalentCannotCast } from "./star-talent-magic";
import { starTalentRoll } from "./star-talent-physical";
import { applyPansiStarPowerHpLoss, emitStarTalentStatusApplied } from "./star-talent-seal";
import { summonSwordSpirit } from "./summoned-units";

const SWORD_SPIRIT_ABILITY_ID = "sect_zhenyuan_wuzhuang_heavenly_seal_sword_spirit";
const HEAVEN_LOCK_ABILITY_ID = "sect_zhenyuan_wuzhuang_heavenly_seal_heaven_lock";
const STARDUST_ABILITY_ID = "sect_zhenyuan_wuzhuang_heavenly_seal_star_dust_return";
const FOUR_SYMBOLS_ABILITY_ID = "sect_zhenyuan_wuzhuang_heavenly_seal_four_symbols_return";
const SHADOW_BIND_ABILITY_ID = "sect_tianmo_li_swift_seal_shadow_bind";
const DARTING_SLOW_ABILITY_ID = "sect_tianmo_li_swift_seal_darting_slow";
const LIFE_BREATH_ABILITY_ID = "sect_zhenyuan_wuzhuang_heavenly_seal_life_breath";
/** Tianshi Chixiao I (8713): points added to the unseal chance per sealed ally (including self); the native text only says "the more, the higher", so this is a WEGO setting. */
const TEAM_SEALED_UNSEAL_BONUS_BPS = 500;
/** Fenglei page-150 Chixiao I (8947), same native text as zhenxie 8950; Fenglei is not in the seal rule table, so it is checked by talent id. */
const WINDTHUNDER_UNSEAL_TALENT_ID = 8947;
/** Duocui Chixiao II: +5% per hit taken, up to 25%. */
const HIT_BONUS_BPS = 500;
const HIT_BONUS_CAP_BPS = 2_500;

const isDispellableSeal = (status: StatusInstance): boolean =>
  isSealTypeStatusId(status.statusId) && statusIsDispellable(status);

/** Marks one status on the target, leaving the rest unchanged. */
export function markStatus(unit: BattleUnit, status: StatusInstance, patch: Pick<StatusInstance, "starTriggered" | "starPowerDoubled">): void {
  if (unit.removeStatusInstance(status).length > 0) unit.applyStatusInstance({ ...status, ...patch });
}

/** Consecutive uses of Xiangmo Ta up to last round (excluding this one). */
export function suppressStreakOf(battle: Battle, unit: BattleUnit): number {
  return unit.starTalentBattle.tiangongSuppressLastRound === battle.round - 1
    ? unit.starTalentBattle.tiangongSuppressStreak ?? 0 : 0;
}

function recordSuppressUse(battle: Battle, unit: BattleUnit): void {
  unit.starTalentBattle.tiangongSuppressStreak = suppressStreakOf(battle, unit) + 1;
  unit.starTalentBattle.tiangongSuppressLastRound = battle.round;
}

/** Zhenxie Brown: within 3 rounds after its own seal on a target is removed, sealing that target again gets +15% success. */
export function removedSealBonusBps(battle: Battle, source: BattleUnit, target: BattleUnit): number {
  const removedRound = source.starTalentBattle.tiangongSealRemovedRounds?.[target.id];
  return removedRound !== undefined && battle.round - removedRound <= 3 && hasSealStarSkill(source, 8931) ? 1_500 : 0;
}

/**
 * Handles every "own seal removed" event since the last call: dispel, item removal, self-unseal and natural expiry all count.
 * Called once at action end and once at round end, deduplicated by event index.
 */
export function resolveRemovedSeals(battle: Battle, collector: EventCollector, random: RandomSource, rules: CombatRulesConfig): void {
  const start = collector.removedSealCursor ?? 0;
  for (const event of collector.events.slice(start)) {
    if ((event.type !== "StatusRemoved" && event.type !== "StatusExpired") || event.statusId !== "stealthed") continue;
    const revealed = battle.findUnit(event.targetId);
    if (revealed && hasSealStarSkill(revealed, 8834)) revealed.starTalentBattle.tianmoStealthPoisonPending = true;
  }
  const removed = collector.events.slice(start).filter((event): event is Extract<BattleEvent, { type: "StatusRemoved" | "StatusExpired" }> => (
    (event.type === "StatusRemoved" || event.type === "StatusExpired")
      && isSealTypeStatusId(event.statusId) && event.statusSourceId !== undefined
  ));
  collector.removedSealCursor = collector.events.length;
  const handled = new Set<string>();
  for (const event of removed) {
    const source = battle.findUnit(event.statusSourceId!);
    const target = battle.findUnit(event.targetId);
    if (!source || !target || source.side === target.side || handled.has(`${source.id}:${target.id}`)) continue;
    handled.add(`${source.id}:${target.id}`);
    if (hasSealStarSkill(source, 8931)) {
      const rounds = source.starTalentBattle.tiangongSealRemovedRounds ??= {};
      if (rounds[target.id] === undefined || battle.round - rounds[target.id]! > 5) rounds[target.id] = battle.round;
    }
    if (!source.isActive() || !target.isActive()) continue;
    const actionId = "actionId" in event && event.actionId ? event.actionId : `r${battle.round}-seal-removed`;
    if (hasSealStarSkill(source, 9608)) applyPansiStarPowerHpLoss(battle, collector, actionId, source, target, random, rules);
    if (hasSealStarSkill(source, 9620) && target.isActive()) {
      applyDamage(battle, collector, { actionId, sourceId: source.id, targetId: target.id, damageKind: "direct",
        damageOrigin: "passive", basePower: target.level * 3, recordSpellMark: false }, random, rules);
    }
  }
}

/** Before round-end status ticks: self-unseal for each school. */
export function resolveSelfUnsealAtRoundEnd(battle: Battle, collector: EventCollector, random: RandomSource): void {
  for (const unit of battle.units) {
    if (unit.isExited() || !unit.statuses.some(isDispellableSeal)) continue;
    const actionId = `r${battle.round}-star-unseal-${unit.id}`;
    const unseal = () => emitStatusRemovals(collector, actionId, unit.id, unit.id, unit.removeStatuses(isDispellableSeal), "dispel");
    // Heavy-hit unseal: more than 20% HP lost this round, can trigger even when knocked out, then does not trigger again for 5 rounds.
    if ((hasSealStarSkill(unit, 8950) || unit.starTalentIds?.includes(WINDTHUNDER_UNSEAL_TALENT_ID))
      && unit.runeBattle.damageRound === battle.round
      && unit.runeBattle.damageTaken * 5 > unit.baseStats.maxHp
      && battle.round > (unit.starTalentBattle.heavyLossUnsealCooldownUntilRound ?? 0)) {
      unit.starTalentBattle.heavyLossUnsealCooldownUntilRound = battle.round + 5;
      unseal();
      continue;
    }
    if (!unit.isActive()) continue;
    // Zhenxie Chixiao I: consumes Tiangang Fazhang to remove the seal.
    if (hasSealStarSkill(unit, 8929) && unit.hasStatus("setCelestialBarrier")) {
      emitStatusRemovals(collector, actionId, unit.id, unit.id,
        unit.removeStatuses(status => status.statusId === "setCelestialBarrier"));
      unseal();
      continue;
    }
    // Tianshi Chixiao I: base 1%, plus a WEGO-set amount per sealed ally.
    if (hasSealStarSkill(unit, 8713)) {
      const sealedAllies = battle.unitsOn(unit.side).filter(ally => ally.isActive()
        && ally.statuses.some(status => isSealTypeStatusId(status.statusId))).length;
      if (starTalentRoll(battle, collector, random, actionId, unit.id, unit.id, 8713, "unseal",
        Math.min(BASIS_POINTS, 100 + (sealedAllies - 1) * TEAM_SEALED_UNSEAL_BONUS_BPS))) unseal();
    }
  }
}

/** Damage and summon effects before round-end status ticks. */
export function resolveSealNodesBeforeTick(battle: Battle, collector: EventCollector, random: RandomSource, rules: CombatRulesConfig): void {
  settleSharedDrunk(battle, collector);
  // Wange Blue III: Quzhu Yin marked as awakened always turns revivable at round end, knocked-out targets included.
  for (const unit of battle.units) {
    for (const status of unit.statuses) {
      if (status.statusId !== "banishedYin" || !status.starTriggered) continue;
      unit.removeStatusInstance(status);
      emitStatusRemovals(collector, `r${battle.round}-star-talent-12110-${unit.id}`, status.sourceId, unit.id, [status]);
    }
  }
  for (const source of battle.units) {
    if (source.kind !== "hero") continue;
    if (source.isActive() && hasSealStarSkill(source, 8201)) resolvePansiRoundEnd(battle, collector, source, random, rules);
    if (source.isActive() && hasSealStarSkill(source, 8754)) resolveDamageEcho(battle, collector, source, random, rules);
    if (source.isActive() && hasSealStarSkill(source, 11724)) resolveSpiritSummon(battle, collector, source);
    if (hasSealStarSkill(source, 9227)) resolveSpiritLifeBreath(battle, collector, source, random, rules);
  }
}

/** Pansi star-sky power: targets under the user's own sect seal lose HP once at each round end; Yiluan applied by the user also triggers once each at 30%. */
function resolvePansiRoundEnd(battle: Battle, collector: EventCollector, source: BattleUnit, random: RandomSource, rules: CombatRulesConfig): void {
  const actionId = `r${battle.round}-star-talent-pansi-${source.id}`;
  const confusionTalent = hasSealStarSkill(source, 9629) ? 9629 : hasSealStarSkill(source, 9615) ? 9615 : undefined;
  for (const target of battle.unitsOn(oppositeSide(source.side))) {
    if (!target.isActive()) continue;
    if (target.statuses.some(status => isOwnPansiSeal(status, source.id))) {
      applyPansiStarPowerHpLoss(battle, collector, actionId, source, target, random, rules);
    }
    const confusion = target.isActive() && confusionTalent !== undefined
      ? target.statuses.find(status => status.statusId === "disoriented" && status.sourceId === source.id && !status.starTriggered) : undefined;
    if (confusion && starTalentRoll(battle, collector, random, actionId, source.id, target.id, confusionTalent!, "confusion-star-power", 3_000)) {
      markStatus(target, confusion, { starTriggered: true });
      applyPansiStarPowerHpLoss(battle, collector, actionId, source, target, random, rules);
    }
  }
}

export function isOwnPansiSeal(status: StatusInstance, sourceId: UnitId): boolean {
  return isSealTypeStatusId(status.statusId) && status.sourceId === sourceId
    && (status.sourceSkillId?.startsWith("sect_pansi_ling_") === true || status.sourceSkillId?.startsWith("soul_pansi_ling_") === true);
}

/** Wange Purple II: when a target with animal poison is knocked out, the applier gains 10 rage, once per animal poison, whoever knocked it out. */
export function rewardAnimalPoisonDefeat(battle: Battle, collector: EventCollector, actionId: string, target: BattleUnit): void {
  const poison = target.statuses.find(status => status.statusId === "poison" && status.poisonKind === "animal" && !status.starTriggered);
  const owner = poison && battle.findUnit(poison.sourceId);
  if (!poison || !owner?.isActive() || owner.side === target.side || !hasSealStarSkill(owner, 9611)) return;
  markStatus(target, poison, { starTriggered: true });
  gainRage(collector, owner, owner.id, 10, actionId);
}

/** Tianshi Chixiao I (page 120): the main target sealed this round takes extra damage at round end equal to 40% of its damage taken this round. */
function resolveDamageEcho(battle: Battle, collector: EventCollector, source: BattleUnit, random: RandomSource, rules: CombatRulesConfig): void {
  const sealed = source.starTalentBattle.fangcunSealedPrimary;
  if (sealed?.round !== battle.round || battle.round <= (source.starTalentBattle.fangcunDamageEchoCooldownUntilRound ?? 0)) return;
  if (battle.unitsOn(source.side).filter(unit => unit.kind === "hero" && unit.toState().sectId === "qixing_fangcun"
    && unit.toState().pathId === "talisman_guard").length !== 1) return;
  const target = battle.findUnit(sealed.targetId);
  if (!target?.isActive() || target.runeBattle.damageRound !== battle.round) return;
  const share = Math.floor(target.runeBattle.damageTaken * 4_000 / BASIS_POINTS);
  const amount = battle.mode === "pvp" ? share : Math.min(share, target.level * 15);
  if (amount <= 0) return;
  source.starTalentBattle.fangcunDamageEchoCooldownUntilRound = battle.round + 6;
  applyDamage(battle, collector, { actionId: `r${battle.round}-star-talent-echo-${source.id}`, sourceId: source.id, targetId: target.id,
    damageKind: "direct", damageOrigin: "passive", basePower: amount, recordSpellMark: false }, random, rules);
}

const swordSpiritOf = (battle: Battle, owner: BattleUnit) => battle.unitsOn(owner.side)
  .find(unit => unit.isActive() && unit.id.startsWith(`${owner.id}-sword-spirit-`));

/** Qiankun Chixiao II: at round end on low HP, spends Huaqi Weijian energy to summon a sword spirit. */
function resolveSpiritSummon(battle: Battle, collector: EventCollector, source: BattleUnit): void {
  if (source.hp * BASIS_POINTS >= source.baseStats.maxHp * 3_000
    || battle.round <= (source.starTalentBattle.wuzhuangSpiritCooldownUntilRound ?? 0)
    || battle.unitsOn(source.side).filter(unit => hasSealStarSkill(unit, 11724)).length !== 1
    || starTalentCannotCast(source, battle) || swordSpiritOf(battle, source)) return;
  const energyCost = starTalentEnergyCost(SWORD_SPIRIT_ABILITY_ID, source.starTalentIds) ?? getAbility(SWORD_SPIRIT_ABILITY_ID).energyCost ?? 0;
  if (source.energyCapOf(SWORD_SPIRIT_ABILITY_ID) <= 0 || source.energyOf(SWORD_SPIRIT_ABILITY_ID) < energyCost) return;
  const actionId = `r${battle.round}-star-talent-spirit-${source.id}`;
  const spent = source.spendEnergy(SWORD_SPIRIT_ABILITY_ID, energyCost);
  collector.emit({ type: "EnergyDrained", actionId, sourceId: source.id, targetId: source.id, abilityId: SWORD_SPIRIT_ABILITY_ID,
    amount: spent.before - spent.after, energyBefore: spent.before, energyAfter: spent.after });
  source.starTalentBattle.wuzhuangSpiritCooldownUntilRound = battle.round + 5;
  summonSwordSpirit(battle, collector, actionId, source.id, "剑灵");
}

/** Qiankun Chixiao I: a sword spirit on the field has a 50% chance at round end to cast Shengsheng Buxi once more; target count follows the owner's skill level, preferring allies without Shengsheng Buxi and with low HP. */
function resolveSpiritLifeBreath(battle: Battle, collector: EventCollector, source: BattleUnit, random: RandomSource, rules: CombatRulesConfig): void {
  const spirit = swordSpiritOf(battle, source);
  if (!spirit) return;
  const actionId = `r${battle.round}-star-talent-spirit-breath-${spirit.id}`;
  if (!starTalentRoll(battle, collector, random, actionId, source.id, spirit.id, 9227, "life-breath", 5_000)) return;
  const ability = getAbility(LIFE_BREATH_ABILITY_ID);
  const targets = battle.unitsOn(source.side).filter(unit => unit.isActive() && unit !== spirit)
    .sort((left, right) => Number(left.hasStatus("lifeBreath")) - Number(right.hasStatus("lifeBreath"))
      || left.hp / left.baseStats.maxHp - right.hp / right.baseStats.maxHp || left.id.localeCompare(right.id))
    .slice(0, groupSpellTargetCount(battle, source, ability, Number.MAX_SAFE_INTEGER));
  applyEffect(battle, collector, actionId, source.id, ability.effect!, targets, random, rules, ability);
}

/** Qiankun Brown: Xingchen Guishen restores 10 rage to characters and gives non-characters 3 rounds of Shengsheng Buxi. */
function applyStardustBonus(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit,
  targets: readonly BattleUnit[], random: RandomSource, rules: CombatRulesConfig): void {
  for (const target of targets) {
    if (!target.isActive()) continue;
    if (target.kind === "hero") gainRage(collector, target, actor.id, 10, actionId);
    else applyStarTalentLifeBreath(battle, collector, actionId, actor.id, target, 9230, 3, random, rules);
  }
}

/** Records seal skill uses and failures for later success-rate calculations. */
export function recordSealAbilityUse(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, ability: AbilityDefinition): void {
  const state = actor.starTalentBattle;
  if (ability.id === TIANGONG_SUPPRESS_ABILITY_ID) recordSuppressUse(battle, actor);
  if (ability.id === FANG_DREAM_TALISMAN) state.fangcunDreamSealUses = (state.fangcunDreamSealUses ?? 0) + 1;
  const attempts = collector.events.filter(event => event.type === "ChanceRolled" && event.actionId === actionId
    && event.sourceId === actor.id && event.checkId === "seal-hit");
  // Yingfu Purple II: after Modi fails, the next single-target seal gets the bonus; another failure grants it again without stacking.
  if (ability.id === SHADOW_BIND_ABILITY_ID) {
    state.tianmoFluteBonusPending = attempts.length > 0 && !attempts.some(event => event.type === "ChanceRolled" && event.success);
  } else if (attempts.length > 0 && ability.maximumTargets === 1) state.tianmoFluteBonusPending = false;
  // Qiankun Chixiao III: after Sixiang Tonggui actually transfers a debuff, seal bonus for 3 rounds.
  if (ability.id === FOUR_SYMBOLS_ABILITY_ID && collector.events.some(event => event.type === "StatusTransferred" && event.actionId === actionId)) {
    state.wuzhuangTransferSealUntilRound = battle.round + 3;
  }
}

/** Yingfu Biyou I: the next enemy-target command after leaving stealth has a 50% chance to put the main target into plant poison; no damage needed. Poison damage and rounds reuse the WEGO values of Duxin Shu. */
export function applyStealthPoison(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, ability: AbilityDefinition,
  targets: readonly BattleUnit[], random: RandomSource, rules: CombatRulesConfig): void {
  const target = targets[0];
  if (!actor.starTalentBattle.tianmoStealthPoisonPending || !target || target.side === actor.side) return;
  actor.starTalentBattle.tianmoStealthPoisonPending = false;
  if (!actor.isActive() || !target.isActive()
    || !starTalentRoll(battle, collector, random, actionId, actor.id, target.id, 8834, "stealth-exit-plant-poison", 5_000)) return;
  applyStatus(battle, collector, actionId, actor.id, target,
    { kind: "status", statusId: "poison", remainingRounds: 2, amount: 200, poisonKind: "plant" }, random, rules, ability, "star-talent.8834");
}

/** Follow-up effects after skill resolution. */
export function applySealAbilityFollowUp(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, ability: AbilityDefinition,
  targets: readonly BattleUnit[], random: RandomSource, rules: CombatRulesConfig): void {
  // Yingfu Chixiao I: Youdu Zhi Shu has a 50% chance to add 2 rounds of Luanxin Shu, at most 3 targets.
  if (ability.id.endsWith("_lure_poison") && hasSealStarSkill(actor, 11317)) {
    let applied = 0;
    for (const target of targets) {
      if (applied >= 3) break;
      if (!target.isActive() || !starTalentRoll(battle, collector, random, actionId, actor.id, target.id, 11317, "darting-slow", 5_000)) continue;
      applied += 1;
      applyStatus(battle, collector, actionId, actor.id, target,
        { kind: "status", statusId: "sealed", restriction: "skills", remainingRounds: 2, sealAlwaysHits: true }, random, rules, undefined, DARTING_SLOW_ABILITY_ID);
    }
  }
  // Yingfu Chixiao II: Mantian Guohai lasts 1 more round and immediately grants 1 round of sneaking.
  if (ability.nativeSkillId === 1527 && hasSealStarSkill(actor, 8814)) {
    const deception = actor.statuses.find(status => status.statusId === "deception" && status.sourceSkillId === ability.id);
    if (deception) {
      actor.removeStatusInstance(deception);
      actor.applyStatusInstance({ ...deception, remainingRounds: deception.remainingRounds + 1 });
    }
    applyStatus(battle, collector, actionId, actor.id, actor,
      { kind: "status", statusId: "stealthed", remainingRounds: 1 }, random, rules, undefined, "star-talent.8814");
  }
  if (ability.id === STARDUST_ABILITY_ID && hasSealStarSkill(actor, 9230)) applyStardustBonus(battle, collector, actionId, actor, targets, random, rules);
  // Qiankun Purple III (page 120): after Xiuli Qiankun fails twice in a row, 25% chance to seal again immediately.
  const target = targets[0];
  if (ability.id === HEAVEN_LOCK_ABILITY_ID && target?.isActive() && hasSealStarSkill(actor, 9226)
    && (actor.starTalentBattle.consecutiveSealFailureCount ?? 0) >= 2
    && starTalentRoll(battle, collector, random, actionId, actor.id, target.id, 9226, "retry-heaven-lock", 2_500)) {
    applyEffect(battle, collector, actionId, actor.id, ability.effect!, [target], random, rules, ability);
  }
}

/** Yu Jun Tong Zui: when a target with Tongzui gains rage, the caster gains the same amount; rage that came from Tongzui is not passed on again. */
export function settleSharedDrunk(battle: Battle, collector: EventCollector): void {
  const start = collector.sharedDrunkCursor ?? 0;
  const end = collector.events.length;
  for (let index = start; index < end; index += 1) {
    const event = collector.events[index]!;
    if (event.type !== "RageGained") continue;
    for (const status of battle.findUnit(event.targetId)?.statuses ?? []) {
      const caster = status.statusId === "sharedDrunk" ? battle.findUnit(status.sourceId) : undefined;
      if (caster?.isActive()) gainRage(collector, caster, event.targetId, event.amount, event.actionId);
    }
  }
  collector.sharedDrunkCursor = collector.events.length;
}

/** Units added beyond the normal targets by nodes. */
export function sealExtraTargets(battle: Battle, actor: BattleUnit, ability: AbilityDefinition, targets: readonly BattleUnit[]): BattleUnit[] {
  const main = targets[0];
  if (main === undefined || actor.kind !== "hero") return [];
  const byHp = (left: BattleUnit, right: BattleUnit): number =>
    left.hp / left.baseStats.maxHp - right.hp / right.baseStats.maxHp || left.id.localeCompare(right.id);
  const isOutput = (unit: BattleUnit): boolean => unit.kind === "hero"
    && ["physical", "spell"].includes(getSect(unit.toState().sectId)?.role ?? "");
  // Tianshi Chixiao II: with 3+ damage-dealer sects on the team, Lingtai Qingming used on a damage-dealer character affects one more damage-dealer character.
  if (ability.nativeSkillId === 1421 && isOutput(main) && hasSealStarSkill(actor, 11220)
    && friendlyOutputSectCountFor(battle, actor.side) >= 3) {
    return battle.unitsOn(actor.side).filter(unit => unit.isActive() && isOutput(unit) && !targets.includes(unit) && !unit.hasStatus("sealMirror"))
      .sort(byHp).slice(0, 1);
  }
  // Manwu Chixiao I (page 150): Yiluan affects two extra non-character units.
  if (ability.nativeSkillId === 3414 && hasSealStarSkill(actor, 9627)) {
    return battle.unitsOn(oppositeSide(actor.side)).filter(unit => unit.kind !== "hero" && !targets.includes(unit) && canSelectEnemy(actor, unit, ability))
      .sort(byHp).slice(0, 2);
  }
  // Qiankun Purple III: when no ally has Shengsheng Buxi, actively casting it affects two more targets.
  if (ability.id === LIFE_BREATH_ABILITY_ID && hasSealStarSkill(actor, 11718)
    && !battle.unitsOn(actor.side).some(unit => unit.hasStatus("lifeBreath"))) {
    return battle.unitsOn(actor.side).filter(unit => unit.isActive() && !targets.includes(unit)).sort(byHp).slice(0, 2);
  }
  return [];
}

/** Duocui Brown: accumulates the star-sky shield, absorbing at most level x 10; each gain resets it to 3 rounds. */
export function gainStarHarvestShield(collector: EventCollector, actionId: string, unit: BattleUnit, amount: number): void {
  if (amount <= 0 || !unit.isActive()) return;
  let total = amount;
  for (const status of unit.statuses) {
    if (status.statusId !== "shield" || !STAR_HARVEST_SHIELD_SOURCE_IDS.includes(status.sourceSkillId ?? "")) continue;
    total += status.amount;
    unit.removeStatusInstance(status);
  }
  const shield = { statusId: "shield", sourceId: unit.id, sourceSkillId: "star-talent.9716", remainingRounds: 3,
    amount: Math.min(unit.level * 10, total) } as const;
  unit.applyStatusInstance(shield);
  emitStarTalentStatusApplied(collector, actionId, unit.id, unit, shield);
}

/** The three sources of Yingfu Kongchan: Kongchan Zhi Shu, Yanfan, and the Biyou II trigger. */
export function isEmptyCicada(sourceSkillId: string | undefined): boolean {
  return sourceSkillId === "soul_tianmo_li_swallow-return" || sourceSkillId === "star-talent.8872"
    || (sourceSkillId?.startsWith("sect_tianmo_li_") === true && sourceSkillId.endsWith("_vanish_step"));
}

/** Damage an immunized spell would have dealt: shared formula on both sides' current panels, without crits or damage modifiers. */
export function preventedMagicDamage(battle: Battle, request: DamageRequest, target: BattleUnit, rules: CombatRulesConfig): number {
  const source = battle.getUnit(request.sourceId);
  return Math.max(1, Math.floor(calculateDamage({
    abilityId: request.abilityId, kind: "magic", attack: source.effectiveStats().magicAttack, defense: target.effectiveStats().magicDefense,
    basePower: request.basePower, level: source.level, skillLevel: unitSkillLevel(source, request.abilityId), targetCount: request.targetCount ?? 1,
  }, rules).amount * (request.damageMultiplierBps ?? BASIS_POINTS) / BASIS_POINTS));
}

/** Zhenxie Chixiao III (page 120): while the Xiaotian hound it summoned is on the field, the character and that hound take less magic damage. */
export function hasXiaotianGuard(battle: Battle, target: BattleUnit): boolean {
  const isDogOf = (owner: BattleUnit, unit: BattleUnit): boolean => unit.id.startsWith(`${owner.id}-xiaotian-dog-`);
  return battle.unitsOn(target.side).some(owner => (owner === target || isDogOf(owner, target)) && hasSealStarSkill(owner, 11405)
    && battle.unitsOn(owner.side).some(unit => isDogOf(owner, unit) && unit.isActive()));
}

/** Duocui Chixiao II: records hits taken this round for next round's damage bonus. */
export function recordWumingHit(battle: Battle, unit: BattleUnit): void {
  if (!hasSealStarSkill(unit, 9714)) return;
  const state = unit.starTalentBattle;
  if (state.wumingHitRound !== battle.round) {
    state.wumingPreviousHitRound = state.wumingHitRound;
    state.wumingPreviousHitCount = state.wumingHitCount;
    state.wumingHitRound = battle.round;
    state.wumingHitCount = 0;
  }
  state.wumingHitCount = (state.wumingHitCount ?? 0) + 1;
}

export function wumingHitBonusBps(battle: Battle, unit: BattleUnit): number {
  if (!hasSealStarSkill(unit, 9714)) return 0;
  const state = unit.starTalentBattle;
  const count = state.wumingHitRound === battle.round - 1 ? state.wumingHitCount ?? 0
    : state.wumingPreviousHitRound === battle.round - 1 ? state.wumingPreviousHitCount ?? 0 : 0;
  return Math.min(HIT_BONUS_CAP_BPS, count * HIT_BONUS_BPS);
}

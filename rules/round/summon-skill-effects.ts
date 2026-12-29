import { getAbility } from "../abilities";
import { Battle } from "../battle";
import { hasTaming, tamingOf, tamingStrengthChance } from "../beast-taming";
import { statusIsDispellable, statusIsPositive } from "../status-classes";
import { masteryFollowUps, ATTRIBUTE_DEBUFF_STATUS_IDS, SUMMON_SKILL, isBlessingStatus, isBrave, isGhostCreature, isHidden, isSingleTargetSpell, pointsRatioBps, hasSneakAttack, summonSkillTier, summonSkillValue } from "../summon-skills";
import type { EquipmentPassiveRuntime } from "../equipment-passives";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit, createBattleUnit, HeroUnit, SummonUnit } from "../unit";
import type { AbilityDefinition, AbilityEffect, BattleEvent, RoundOrders, StatusInstance, SummonSkillCheckId, UnitId, UnitState } from "../types";
import { applyDamage } from "./damage";
import { containsDamageEffect } from "./effects";
import { hasTianceAmbush } from "./sect-tiance";
import { applyHeal, applyManaRestore } from "./healing";
import { applyManaDamage } from "./damage-reactions";
import { hasNascentEnhance, hasNascentMastery } from "../nascent-spirit-traits";
import { type DamageRequest, type EventCollector, type RandomSource, clamp, oppositeSide, readRoll } from "./shared";
import { applyStatus, emitDefeatTransition, isSealTypeStatusId } from "./status";
import { canSelectEnemy } from "./targets";
import { hasFreeCloneCell } from "./tower";

/** Qiankun: chance to be unaffected by attribute-type debuffs. */
const QIANKUN_IMMUNITY_BPS = 1_500;
/** Poison guard (exorcism pill): chance not to be poisoned (not officially published; WEGO setting). */
const POISON_GUARD_IMMUNITY_BPS = 5_000;

/** Aid uses the departed summon's model and level, with explicit V1 stats. */
export function applySummonAid(battle: Battle, collector: EventCollector, actionId: string, source: BattleUnit, random: RandomSource): void {
  const state = source.toState();
  if (state.kind !== "summon" || !source.isExited() || !hasFreeCloneCell(battle, source.side, true)
    || battle.unitsOn(source.side).some(unit => unit.isActive() && unit.toState().summonAidExpiresRound !== undefined)) return;
  if (!rollSummonChance(battle, collector, random, actionId, source.id, source.id,
    "summon.aid", summonSkillValue(source, "aid", 1_500, 2_500))) return;
  const id = `${source.id}-aid-${battle.round}`;
  const baseStats = { ...state.baseStats, maxHp: Math.max(1, Math.floor(state.baseStats.maxHp / 2)),
    physicalAttack: Math.floor(state.baseStats.physicalAttack / 2), magicAttack: Math.floor(state.baseStats.magicAttack / 2) };
  battle.addUnit(createBattleUnit({ ...state, id, label: "援助", condition: "active", baseStats,
    hp: baseStats.maxHp, mp: baseStats.maxMp, rage: 0, injury: 0, traits: ["summon.conjured"], skillIds: [], skills: [],
    abilityIds: ["basicAttack"], statuses: [], revivable: false, unyieldingTriggers: 0,
    summonAidExpiresRound: battle.round + 9,
  }, battle.mode));
  collector.emit({ type: "SummonCreated", actionId, sourceId: source.id, targetId: id, label: "援助" });
}

export function bookEnemies(battle: Battle, source: BattleUnit, excludedId: UnitId): BattleUnit[] {
  return battle.units.filter(unit => unit.id !== excludedId && canSelectEnemy(source, unit));
}

function pickBookEnemy(battle: Battle, source: BattleUnit, excludedId: UnitId, random: RandomSource,
  actionId: string, checkId: SummonSkillCheckId): BattleUnit | undefined {
  const enemies = bookEnemies(battle, source, excludedId);
  if (enemies.length === 0) return undefined;
  const roll = readRoll(random, { round: battle.round, actionId, sourceId: source.id, targetId: source.id, checkId });
  return enemies[Math.min(enemies.length - 1, Math.floor(roll * enemies.length / BASIS_POINTS))];
}

function pickLowestBookEnemy(battle: Battle, source: BattleUnit, excludedId: UnitId): BattleUnit | undefined {
  return bookEnemies(battle, source, excludedId).reduce<BattleUnit | undefined>((lowest, candidate) => (
    lowest === undefined || candidate.hp < lowest.hp ? candidate : lowest
  ), undefined);
}

export function applySummonDistantStrike(battle: Battle, collector: EventCollector, request: DamageRequest,
  source: BattleUnit, original: BattleUnit, random: RandomSource, rules: CombatRulesConfig): void {
  if (!source.isActive() || source.hasStatus("distantStrikeUsed") || summonSkillTier(source, "distant-strike") === 0) return;
  // Only attacks on a single target trigger it; a group skill stays a group attack with one enemy left.
  if ((request.targetCount ?? 1) > 1 || request.abilityId !== undefined && getAbility(request.abilityId).maximumTargets > 1) return;
  const actionId = request.actionId ?? "round-end";
  const target = pickBookEnemy(battle, source, original.id, random, actionId, "summon.distant-strike-pick");
  if (!target || !rollSummonChance(battle, collector, random, actionId, source.id, target.id,
    "summon.distant-strike", summonSkillValue(source, "distant-strike", 2_000, 2_500))) return;
  refreshSummonStatus(collector, actionId, source, "distantStrikeUsed", 1);
  applyDamage(battle, collector, { actionId, sourceId: source.id, targetId: target.id,
    damageKind: "physical", basePower: 0, abilityId: "basicAttack", targetCount: 1, trigger: "distant-strike",
    damageMultiplierBps: summonSkillValue(source, "distant-strike", 5_000, 8_000) }, random, rules);
}

/** Yun Tianhe fights with a bow, so all his physical attacks are ranged. */
function isRangedAttacker(unit: BattleUnit): boolean {
  return unit instanceof HeroUnit && unit.characterId === "yun-tianhe";
}

export function isMeleePhysical(request: DamageRequest, source: BattleUnit): boolean {
  return request.damageKind === "physical"
    && request.trigger !== "distant-strike"
    && !isRangedAttacker(source)
    && (request.abilityId === undefined || getAbility(request.abilityId).physicalRange !== "ranged");
}

function resistsFear(target: BattleUnit): boolean {
  return target.hasTrait("summon.fearImmunity") || isBrave(target);
}

/** Impact prevents acting this round; terror takes effect from the next round. Statuses go through the shared entry, so every immunity and prohibition check applies. */
function applyBookControl(battle: Battle, collector: EventCollector, actionId: string, source: BattleUnit,
  target: BattleUnit, statusId: "resting" | "feared", random: RandomSource, rules: CombatRulesConfig): void {
  if (isGhostCreature(target) || statusId === "feared" && resistsFear(target)) {
    collector.emit({ type: "StatusBlocked", actionId, sourceId: source.id, targetId: target.id, statusId, reason: "summon-immune" });
    return;
  }
  applyStatus(battle, collector, actionId, source.id, target, {
    kind: "status", statusId, remainingRounds: statusId === "resting" ? 1 : 2,
    ...(statusId === "feared" ? { activeFromRound: battle.round + 1 } : {}),
  }, random, rules, undefined, summonSourceSkill(source, statusId === "resting" ? "impact" : "terror"));
}

function bookControlImmune(target: BattleUnit): boolean {
  const state = target.toState();
  return state.isBoss === true || state.kind === "hero";
}

/** Ancient charm: picks one of four extra effects with equal chance: drain rage, drain mana, extra damage, or stop acting for 1 round. */
function applyAncientCharm(battle: Battle, collector: EventCollector, actionId: string, source: BattleUnit,
  target: BattleUnit, actualHealthDamage: number, random: RandomSource, rules: CombatRulesConfig, abilityId: string): void {
  const branch = Math.floor(readRoll(random, { round: battle.round, actionId, sourceId: source.id,
    targetId: target.id, checkId: "summon.ancient-charm-branch" }) * 4 / BASIS_POINTS);
  if (branch === 0) {
    const change = target.spendRage(Math.floor(target.rage * SUMMON_SKILL.ancientCharmRageBps / BASIS_POINTS));
    if (change.before > change.after) {
      collector.emit({ type: "RageDrained", actionId, sourceId: source.id, targetId: target.id,
        amount: change.before - change.after, rageBefore: change.before, rageAfter: change.after });
    }
  } else if (branch === 1) {
    applyManaDamage(collector, actionId, source.id, target, Math.floor(target.mp * SUMMON_SKILL.ancientCharmManaBps / BASIS_POINTS));
  } else if (branch === 2) {
    const amount = Math.floor(actualHealthDamage * SUMMON_SKILL.ancientCharmExtraDamageBps / BASIS_POINTS);
    if (amount > 0) applyDamage(battle, collector, { actionId, sourceId: source.id, targetId: target.id,
      damageKind: "direct", basePower: amount, abilityId, targetCount: 1, trigger: "ancient-charm" }, random, rules);
  } else if (!bookControlImmune(target)) {
    applyStatus(battle, collector, actionId, source.id, target, { kind: "status", statusId: "resting", remainingRounds: 1 },
      random, rules, getAbility(abilityId));
  }
}

/** Dedicated statuses that signature skills put on the unit or the target (rock soul, purple gourd, burning heart), written and broadcast directly without the generic apply rules. */
export function grantSignatureStatus(collector: EventCollector, actionId: string, sourceId: UnitId, unit: BattleUnit, status: StatusInstance): void {
  unit.applyStatusInstance(status);
  collector.emit({
    type: "StatusApplied", actionId, sourceId, targetId: unit.id, statusId: status.statusId,
    sourceSkillId: status.sourceSkillId, remainingRounds: status.remainingRounds,
  });
}

/** Harmful signature status on an enemy: ghosts are immune, as with every other enemy status. */
function grantHostileSignatureStatus(collector: EventCollector, actionId: string, sourceId: UnitId, unit: BattleUnit, status: StatusInstance): void {
  if (isGhostCreature(unit)) {
    collector.emit({ type: "StatusBlocked", actionId, sourceId, targetId: unit.id, statusId: status.statusId, reason: "summon-immune" });
    return;
  }
  grantSignatureStatus(collector, actionId, sourceId, unit, status);
}

/** Gains rock soul after attacking with stone-shatter, or when a summon with stone-shatter takes a physical attack. */
export function grantRockSoul(collector: EventCollector, actionId: string, unit: BattleUnit): void {
  grantSignatureStatus(collector, actionId, unit.id, unit,
    { statusId: "rockSoul", sourceId: unit.id, remainingRounds: SUMMON_SKILL.rockSoulRounds });
}

/** After jiandang heshan is used in a player battle, purple gourd is usable within the next round; the status ticks down at the end of this round, so it is written as two rounds. */
export function grantPurpleGourd(collector: EventCollector, actionId: string, unit: BattleUnit): void {
  grantSignatureStatus(collector, actionId, unit.id, unit, { statusId: "purpleGourd", sourceId: unit.id, remainingRounds: 2 });
}

/**
 * Damage result multiplier of signature skills rewritten by target and match type; undefined when
 * it does not apply, so the skill's own multiplier is used.
 * Primordial break: always 140% in monster battles; otherwise uniform within 115%-150% against a
 * slower non-hero target.
 * Stone-shatter: with rock soul, or when attacking, the rock soul bonus applies directly, adding
 * the rock soul damage bonus on top of 130%.
 */
export function signatureDamageMultiplierBps(
  battle: Battle, collector: EventCollector, random: RandomSource, actionId: string,
  source: BattleUnit, target: BattleUnit, abilityId: string | undefined,
): number | undefined {
  if (abilityId === "summon_primal_break") {
    if (battle.mode === "pve") return SUMMON_SKILL.primalBreakPveBps;
    if (target.kind === "hero" || target.effectiveStats().speed >= source.effectiveStats().speed) return undefined;
    const rollBps = readRoll(random, { round: battle.round, actionId, sourceId: source.id, targetId: target.id, checkId: "summon.primal-break-roll" });
    return SUMMON_SKILL.primalBreakMinBps
      + Math.floor((SUMMON_SKILL.primalBreakMaxBps - SUMMON_SKILL.primalBreakMinBps) * rollBps / BASIS_POINTS);
  }
  if (abilityId === "summon_stone_shatter") {
    const empowered = source.hasStatus("rockSoul") || rollSummonChance(battle, collector, random, actionId, source.id, target.id,
      "summon.rock-soul-direct", SUMMON_SKILL.rockSoulDirectChanceBps + (target.kind === "summon" ? SUMMON_SKILL.rockSoulDirectSummonBonusBps : 0));
    return SUMMON_SKILL.stoneShatterDamageBps + (empowered ? SUMMON_SKILL.rockSoulStoneShatterBonusBps : 0);
  }
  return undefined;
}

/**
 * Summon on-hit effects: poison, frost, misfortune,
 * the matayun execute, and the defender's advanced counterattack.
 */
export function applySummonOnHit(
  battle: Battle,
  collector: EventCollector,
  request: DamageRequest,
  source: BattleUnit,
  target: BattleUnit,
  actualHealthDamage: number,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const actionId = request.actionId ?? "round-end";
  const enemy = source.side !== target.side;
  if (enemy && actualHealthDamage > 0 && (source.entryTime ?? battle.time).isNight && source.hasSummonSkill("mhxy-super-night-combat")) {
    target.superBooks.revealedTo = source.side;
  }
  if (enemy && request.damageKind === "physical" && actualHealthDamage > 0 && source.isActive()) {
    if (target.isActive() && source.hasSummonSkill("mhxy-super-strength") && !target.hasSummonSkill("mhxy-super-faith-denial")
      && rollSummonChance(battle, collector, random, actionId, source.id, target.id, "summon.super-strength", 1_000, request.hitIndex)) {
      target.superBooks.dazedThrough = battle.round + 1;
    }
    if (target.kind === "hero" && !request.trigger) {
      const pet = battle.unitsOn(target.side).find(u => u.summonOwnerId === target.id && u.isActive()
        && u.hasSummonSkill("mhxy-super-counterattack") && !u.superBooks.counterSpent);
      if (pet) {
        pet.superBooks.counterSpent = true;
        applyDamage(battle, collector, { actionId, sourceId: pet.id, targetId: source.id, damageKind: "physical",
          basePower: 0, targetCount: 1, trigger: "counterattack" }, random, rules);
      }
    }
  }
  // Nascent spirit wuming_gu: physical attacks have 20% chance to heal for 20% of the damage; knocking out the target always heals and restores mana at the same ratio.
  if (enemy && source.isActive() && request.damageKind === "physical" && actualHealthDamage > 0 && source.hasSummonSkill("sect-wuming_gu")) {
    const slain = !target.isActive();
    if (slain || rollSummonChance(battle, collector, random, actionId, source.id, target.id, "nascent.sect-wuming", 2_000, request.hitIndex)) {
      const amount = Math.max(1, Math.floor(actualHealthDamage * 2_000 / BASIS_POINTS));
      applyHeal(battle, collector, actionId, source.id, source, amount, rules, 0, random, 0, "lifesteal");
      if (slain) applyManaRestore(battle, collector, actionId, source.id, source, { kind: "manaRestore", amount });
    }
  }
  if (enemy && source.isActive() && (target.isActive() || target.condition === "downed")
    && request.abilityId === "summon_death_summon" && request.trigger === undefined
    && rollSummonChance(battle, collector, random, actionId, source.id, target.id,
      "summon.death-summon", SUMMON_SKILL.deathSummonBindChanceBps)) {
    applyStatus(battle, collector, actionId, source.id, target, {
      kind: "status", statusId: "reviveBlocked", remainingRounds: SUMMON_SKILL.deathSummonBindRounds,
    }, random, rules, getAbility("summon_death_summon"));
  }
  if (enemy && source.isActive() && target.isActive()) {
    if (request.abilityId === "summon_rain_ward" && actualHealthDamage >= 4
      && rollSummonChance(battle, collector, random, actionId, source.id, target.id, "summon.rain-ward",
        Math.floor(3_000 * pointsRatioBps(source.effectiveStats().summonMagicPoints, source.level) / BASIS_POINTS))) {
      grantHostileSignatureStatus(collector, actionId, source.id, target, {
        statusId: "waveFear", sourceId: source.id, sourceSkillId: request.abilityId, remainingRounds: 5,
        damage: Math.min(Math.floor(actualHealthDamage / 4), target.level * 6),
      });
    }
    if (request.abilityId === "summon_thunder_shadows"
      && rollSummonChance(battle, collector, random, actionId, source.id, target.id, "summon.thunder-shadows", 3_500)) {
      grantHostileSignatureStatus(collector, actionId, source.id, target, {
        statusId: "thunderCalamity", sourceId: source.id, sourceSkillId: request.abilityId, remainingRounds: 3,
      });
    }
    if (request.abilityId === "summon_lingering_melody" && request.damageKind === "magic" && request.trigger === undefined) {
      const probabilityBps = Math.floor(SUMMON_SKILL.lingeringMelodyMaxChanceBps
        * pointsRatioBps(source.effectiveStats().summonMagicPoints, source.level) / BASIS_POINTS)
        + (target.kind === "summon" ? SUMMON_SKILL.lingeringMelodySummonBonusBps : 0);
      if (rollSummonChance(battle, collector, random, actionId, source.id, target.id,
        "summon.lingering-melody", probabilityBps)) {
        applyStatus(battle, collector, actionId, source.id, target, {
          kind: "status", statusId: "lingeringMelody", remainingRounds: SUMMON_SKILL.lingeringMelodyRounds,
        }, random, rules, getAbility("summon_lingering_melody"));
      }
    }
    // Moonlight judgment: non-hero targets have physical or magic defense lowered for two rounds (equal chance of either); no trigger when damage is below target level x 3.
    if (request.abilityId === "summon_moonlight_judgment" && request.trigger === undefined && target.kind !== "hero"
      && actualHealthDamage >= target.level * SUMMON_SKILL.moonlightJudgmentMinimumDamagePerLevel) {
      const scopeRoll = readRoll(random, { round: battle.round, actionId, sourceId: source.id, targetId: target.id,
        checkId: "summon.moonlight-judgment-scope" });
      applyStatus(battle, collector, actionId, source.id, target, {
        kind: "status", statusId: "defenseDown", remainingRounds: SUMMON_SKILL.moonlightJudgmentRounds,
        amountBps: SUMMON_SKILL.moonlightJudgmentDefenseDownBps, defenseScope: scopeRoll < BASIS_POINTS / 2 ? "physical" : "magic",
      }, random, rules, getAbility("summon_moonlight_judgment"));
    }
    // Blazing heart: burning heart HP loss at each round end follows the poison rule (1/4 of this damage, at most target level x 5.5).
    if (actualHealthDamage > 0 && request.abilityId === "summon_blazing_heart" && request.damageKind === "magic" && request.trigger === undefined
      && rollSummonChance(battle, collector, random, actionId, source.id, target.id, "summon.blazing-heart", SUMMON_SKILL.blazingHeartChanceBps)) {
      grantHostileSignatureStatus(collector, actionId, source.id, target, {
        statusId: "burningHeart", sourceId: source.id, sourceSkillId: "summon_blazing_heart", remainingRounds: SUMMON_SKILL.blazingHeartRounds,
        damage: Math.max(1, Math.min(Math.floor(actualHealthDamage / SUMMON_SKILL.poisonDamageDivisor),
          Math.floor(target.level * SUMMON_SKILL.poisonCapPerLevelTenths / 10))),
      });
    }
    if (request.abilityId === "summon_binding_curse" && request.damageKind === "magic" && request.trigger === undefined
      && rollSummonChance(battle, collector, random, actionId, source.id, target.id, "summon.binding-curse",
        SUMMON_SKILL.bindingCurseChanceBps + (source.effectiveStats().magicAttack > target.effectiveStats().magicAttack
          ? SUMMON_SKILL.bindingCurseStrongerBonusBps : 0))) {
      applyStatus(battle, collector, actionId, source.id, target, {
        kind: "status", statusId: "healingBlocked", remainingRounds: SUMMON_SKILL.bindingCurseRounds,
      }, random, rules, getAbility("summon_binding_curse"));
    }
    // Cloud climb: when HP after the hit is below 5% of max, a chance based on the strength point ratio to take extra damage equal to its current HP.
    if (request.abilityId === "summon_cloud_climb" && request.trigger === undefined
      && target.hp * BASIS_POINTS < target.baseStats.maxHp * SUMMON_SKILL.cloudClimbExecuteHpBps
      && rollSummonChance(battle, collector, random, actionId, source.id, target.id, "summon.cloud-climb-execute",
        Math.floor(SUMMON_SKILL.cloudClimbExecuteMaxChanceBps
          * pointsRatioBps(source.toState().attributePoints?.strength, source.level) / BASIS_POINTS))) {
      applyDamage(battle, collector, { actionId, sourceId: source.id, targetId: target.id, damageKind: "direct",
        basePower: target.hp, abilityId: "summon_cloud_climb", targetCount: 1, trigger: "execute" }, random, rules);
    }
    if (request.abilityId === "summon_purple_gourd" && request.trigger === undefined && target.kind === "summon"
      && actualHealthDamage >= target.level * SUMMON_SKILL.purpleGourdMinimumDamagePerLevel && !bookControlImmune(target)) {
      applyStatus(battle, collector, actionId, source.id, target, {
        kind: "status", statusId: "resting", remainingRounds: SUMMON_SKILL.purpleGourdRestRounds,
      }, random, rules, getAbility("summon_purple_gourd"));
    }
    if (request.damageKind === "physical" && target.hasSummonSkill("stone-shatter")) grantRockSoul(collector, actionId, target);
    if (request.abilityId === `summon_super_${request.element}` && request.element && request.element !== "wood"
      && request.damageKind === "magic" && !isGhostCreature(target) && !summonSkillTier(target, "faith-denial")
      && rollSummonChance(battle, collector, random, actionId, source.id, target.id, "summon.element-weakness", 2_500, request.hitIndex)) {
      grantSignatureStatus(collector, actionId, source.id, target, {
        statusId: `${request.element}Weakness`, sourceId: source.id, sourceSkillId: request.abilityId, remainingRounds: 2,
      });
    }
    if ((request.abilityId === "summon_ancient_charm" || request.abilityId === "summon_primordial_charm")
      && request.damageKind === "magic" && (request.trigger === undefined || request.abilityId === "summon_primordial_charm" && request.trigger === "magic-combo")
      && rollSummonChance(battle, collector, random, actionId, source.id, target.id,
        "summon.ancient-charm", SUMMON_SKILL.ancientCharmChanceBps)) {
      applyAncientCharm(battle, collector, actionId, source, target, actualHealthDamage, random, rules, request.abilityId);
    }
    if (request.isPrimaryTarget !== false && !target.isPlayerCharacter() && !target.toState().isBoss
      && actualHealthDamage > target.level * 5 && rollSummonChance(
      battle, collector, random, actionId, source.id, target.id, "summon.impact", summonSkillValue(source, "impact", 2_000, 4_000),
    )) applyBookControl(battle, collector, actionId, source, target, "resting", random, rules);
    const terrorChance = summonSkillValue(source, "terror", 500, 1_000)
      * ((source.entryTime ?? battle.time).isNight ? 2 : 1)
      * (source.hasSummonSkill("advanced-terror") && target.isPlayerCharacter() ? 0.5 : 1);
    if (rollSummonChance(battle, collector, random, actionId, source.id, target.id, "summon.terror", terrorChance)) {
      applyBookControl(battle, collector, actionId, source, target, "feared", random, rules);
    }
    // Poison / advanced poison: loss per round = 1/4 of the damage taken when poisoned, at most target level x 5.5, for 5 rounds.
    const superPoison = source.hasSummonSkill("mhxy-super-poison");
    const poisonChanceBps = superPoison ? (request.damageKind === "physical" ? 2_000 : 0) : source.hasSummonSkill("advanced-poison")
      ? SUMMON_SKILL.advancedPoisonChanceBps
      : source.hasSummonSkill("poison")
        ? SUMMON_SKILL.poisonChanceBps
        : 0;
    const poisonDamage = Math.min(
      Math.floor(actualHealthDamage / SUMMON_SKILL.poisonDamageDivisor),
      Math.floor(target.level * SUMMON_SKILL.poisonCapPerLevelTenths / 10),
    );
    if (
      poisonDamage > 0
      && rollSummonChance(battle, collector, random, actionId, source.id, target.id, "summon.poison",
        poisonChanceBps * (!superPoison && summonSkillTier(target, "sturdiness") > 0 ? 2 : 1))
    ) {
      applyStatus(battle, collector, actionId, source.id, target, {
        kind: "status",
        statusId: "poison",
        remainingRounds: SUMMON_SKILL.poisonRounds,
        amount: poisonDamage,
      }, random, rules, undefined, superPoison ? "mhxy-super-poison" : summonSourceSkill(source, "poison"));
      if (superPoison && target.statuses.some(s => s.statusId === "poison" && s.sourceId === source.id)) {
        const stat = readRoll(random, { round: battle.round, actionId, sourceId: source.id, targetId: target.id,
          checkId: "summon.super-poison-stat", hitIndex: request.hitIndex });
        const scope = stat < 5_000 ? "physical" : "magic";
        applyStatus(battle, collector, actionId, source.id, target, {
          kind: "status", remainingRounds: SUMMON_SKILL.poisonRounds, amountBps: 1_000,
          ...(stat % 5_000 < 2_500 ? { statusId: "attackDown", attackScope: scope } : { statusId: "defenseDown", defenseScope: scope }),
        }, random, rules, undefined, "mhxy-super-poison");
      }
    }

    // Both frost tiers last 3 rounds; normal slows by 10%, advanced by 20%.
    if (request.damageKind === "magic" && summonSkillTier(source, "frost") > 0) {
      // Heroes with a frost transformation card use their total panel intellect points, the counterpart of summon magic points.
      const magicPoints = source.kind === "hero"
        ? source.toState().attributePoints?.intellect
        : source.effectiveStats().summonMagicPoints;
      const chanceBps = Math.floor(
        summonSkillValue(source, "frost", 2_000, 3_500) * pointsRatioBps(magicPoints, source.level) / BASIS_POINTS,
      );
      if (rollSummonChance(battle, collector, random, actionId, source.id, target.id, "summon.frost", chanceBps)) {
        applyStatus(battle, collector, actionId, source.id, target, {
          kind: "status",
          statusId: "speedDown",
          remainingRounds: 3,
          amount: Math.floor(target.effectiveStats().speed * summonSkillValue(source, "frost", 1_000, 2_000) / BASIS_POINTS),
        }, random, rules, undefined, summonSourceSkill(source, "frost"));
      }
    }

    // Advanced misfortune dispels one random blessing with a fixed 15% chance.
    if (summonSkillTier(source, "misfortune") > 0) {
      const blessings = target.statuses.filter(status => isBlessingStatus(status) && statusIsDispellable(status));
      if (blessings.length > 0) {
        const pickRoll = readRoll(random, {
          round: battle.round,
          actionId,
          sourceId: source.id,
          targetId: target.id,
          checkId: "summon.misfortune-pick",
        });
        const picked = blessings[Math.min(blessings.length - 1, Math.floor(pickRoll * blessings.length / BASIS_POINTS))];
        if (rollSummonChance(
          battle, collector, random, actionId, source.id, target.id, "summon.misfortune", summonSkillValue(source, "misfortune", 500, 1_500),
        )) {
          const removed = target.removeStatusInstance(picked);
          for (const status of removed) {
            collector.emit({
              type: "StatusRemoved", removalReason: "dispel",
              actionId,
              sourceId: source.id,
              targetId: target.id,
              statusId: status.statusId,
              sourceSkillId: status.sourceSkillId,
            });
          }
        }
      }
    }

    // Nascent spirit frost sight: a spell hitting a hidden target removes its invisibility.
    if (request.damageKind === "magic" && hasNascentMastery(source, "frost-sight") && isHidden(target)) {
      for (const status of target.removeStatuses(status => status.statusId === "stealthed")) {
        collector.emit({ type: "StatusRemoved", removalReason: "dispel", actionId, sourceId: source.id, targetId: target.id,
          statusId: status.statusId, sourceSkillId: status.sourceSkillId });
      }
    }
    // Nascent spirit soul suppress: enemies hit cannot be revived for 2 rounds.
    if (actualHealthDamage > 0 && hasNascentMastery(source, "soul-suppress")) {
      applyStatus(battle, collector, actionId, source.id, target, { kind: "status", statusId: "reviveBlocked", remainingRounds: 2 }, random, rules);
    }
    // Nascent spirit sky burn: after a spell crit, adds one 30% fire spell hit.
    const lastHit = request.damageKind === "magic" && request.trigger !== "flame-slash" && hasNascentMastery(source, "sky-burn")
      ? [...collector.events].reverse().find(event => event.type === "DamageApplied" && event.sourceId === source.id && event.targetId === target.id)
      : undefined;
    if (lastHit?.type === "DamageApplied" && lastHit.critical) {
      applyDamage(battle, collector, { actionId, sourceId: source.id, targetId: target.id, damageKind: "magic", element: "fire",
        basePower: request.basePower, targetCount: 1, damageMultiplierBps: 3_000, trigger: "flame-slash" }, random, rules);
    }

    // Matayun: after a single-target spell, a target below 10% HP, up to 25% (converted from magic points), is knocked down directly.
    if (
      request.damageKind === "magic"
      && isSingleTargetSpell(request.abilityId)
      && source.hasSummonSkill("horse-treads-clouds")
      && target.hp * BASIS_POINTS < (target.baseStats.hpPercentBasis ?? target.baseStats.maxHp) * SUMMON_SKILL.horseExecuteThresholdBps
    ) {
      const chanceBps = Math.floor(
        SUMMON_SKILL.horseExecuteMaxChanceBps
          * pointsRatioBps(source.effectiveStats().summonMagicPoints, source.level) / BASIS_POINTS,
      );
      if (rollSummonChance(battle, collector, random, actionId, source.id, target.id, "summon.execute", chanceBps)) {
        applyDamage(battle, collector, {
          actionId,
          sourceId: source.id,
          targetId: target.id,
          damageKind: "direct",
          basePower: target.hp,
          trigger: "execute",
        }, random, rules);
      }
    }

    if (target.isActive() && !bookControlImmune(target) && !resistsFear(target) && !isGhostCreature(target) && rollSummonChance(
      battle, collector, random, actionId, source.id, target.id, "summon.fright", summonSkillValue(source, "fright", 1_000, 2_000),
    )) {
      const transition = target.forceExit();
      if (transition) {
        emitDefeatTransition(target, transition, collector.events[collector.events.length - 1].eventId, collector, actionId, source.id);
        applySummonAid(battle, collector, actionId, target, random);
      }
    }
  }

  if (enemy && actualHealthDamage >= 2 && target.isActive() && target.hasSummonSkill("radiant-shield")
    && rollSummonChance(battle, collector, random, actionId, target.id, target.id, "summon.radiant-shield", 2_500)) {
    applyStatus(battle, collector, actionId, target.id, target, {
      kind: "status", statusId: "shield", remainingRounds: 2, amount: Math.floor(actualHealthDamage / 2),
    }, random, rules, undefined, "radiant-shield");
  }
  if (enemy && request.damageKind === "magic" && actualHealthDamage > 0 && source.isTargetable() && !hasSneakAttack(source)
    && !source.hasSummonSkill("mhxy-super-spell-fluctuation") && summonSkillTier(target, "spell-reflection") > 0
    && rollSummonChance(battle, collector, random, actionId, target.id, source.id, "summon.spell-reflection", 3_000)) {
    const reflected = Math.floor(actualHealthDamage * summonSkillValue(target, "spell-reflection", 0.25, 0.5));
    if (reflected) applyDamage(battle, collector, {
      actionId, sourceId: target.id, targetId: source.id, damageKind: "direct", basePower: reflected,
      trigger: "reflection", damageOrigin: "passive",
    }, random, rules);
  }
  const superReflection = target.hasSummonSkill("mhxy-super-reflection");
  if (enemy && (superReflection ? request.damageKind === "physical" : isMeleePhysical(request, source))
    && actualHealthDamage > 0 && source.isTargetable()
    && !hasSneakAttack(source) && !hasTianceAmbush(source) && rollSummonChance(battle, collector, random, actionId, target.id, source.id,
      "summon.reflection", superReflection ? 3_000 : summonSkillValue(target, "reflection", 2_000, 3_000))) {
    // Nascent spirit zhenyue: reflection damage result +50%.
    const reflected = superReflection ? Math.floor(actualHealthDamage * 0.6) : Math.floor(actualHealthDamage / 2 * (hasNascentEnhance(target, "reflection") ? 1.5 : 1));
    // A much higher-level attacker cannot be killed by reflected book damage.
    const amount = !superReflection && source.level >= target.level + 20 ? Math.min(reflected, Math.max(0, source.hp - 1)) : reflected;
    if (amount > 0) applyDamage(battle, collector, {
      actionId, sourceId: target.id, targetId: source.id, damageKind: "direct", basePower: amount, trigger: "reflection", damageOrigin: "passive",
    }, random, rules);
  }
  // Nascent spirit house guard: after taking a melee physical attack, 25% chance to reflect 50% of that damage.
  if (enemy && isMeleePhysical(request, source) && actualHealthDamage > 0 && source.isTargetable() && hasNascentMastery(target, "house-guard")
    && rollSummonChance(battle, collector, random, actionId, target.id, source.id, "nascent.house-guard", 2_500)) {
    applyDamage(battle, collector, { actionId, sourceId: target.id, targetId: source.id, damageKind: "direct",
      basePower: Math.floor(actualHealthDamage / 2), trigger: "reflection", damageOrigin: "passive" }, random, rules);
  }
  const defending = collector.events.some(event => event.type === "ActionStarted" && event.actorId === target.id && event.abilityId === "defend");
  if (enemy && isMeleePhysical(request, source) && target.isActive() && source.isTargetable()
    && !hasSneakAttack(source) && !hasTianceAmbush(source)) {
    const chance = summonSkillTier(target, "magic-counterattack") > 0
      ? defending ? 600 : summonSkillValue(target, "magic-counterattack", 2_000, 3_000) : 0;
    if (rollSummonChance(battle, collector, random, actionId, target.id, source.id, "summon.magic-counterattack", chance)) {
      applyDamage(battle, collector, {
        actionId, sourceId: target.id, targetId: source.id, damageKind: "magic", element: request.element ?? "fire",
        basePower: 220, targetCount: 1, trigger: "magic-counterattack",
      }, random, rules);
    }
  }
  if (
    enemy
    && (isMeleePhysical(request, source) || request.damageKind === "physical" && target.hasSummonSkill("sacred-tree-descent"))
    && target.isActive()
    && source.isTargetable()
    && (target.hasSummonSkill("mhxy-super-counterattack") && request.abilityId === "basicAttack" || summonSkillTier(target, "counterattack") > 0 || target.hasSummonSkill("sacred-tree-descent"))
    && !hasSneakAttack(source) && !hasTianceAmbush(source)
    && rollSummonChance(
      battle, collector, random, actionId, target.id, source.id, "summon.counterattack", target.hasSummonSkill("mhxy-super-counterattack") ? 3_000 : Math.max(target.hasSummonSkill("sacred-tree-descent") ? 3_000 : 0, defending ? 600 : summonSkillValue(target, "counterattack", 2_000, 3_000)),
    )
  ) {
    const basicAttack = getAbility("basicAttack").effect;
    applyDamage(battle, collector, {
      actionId,
      sourceId: target.id,
      targetId: source.id,
      damageKind: "physical",
      basePower: basicAttack?.kind === "damage" ? basicAttack.basePower : 0,
      targetCount: 1,
      trigger: "counterattack",
    }, random, rules);
    // Nascent spirit moon shadow: after a counterattack, 30% chance to counter once more.
    if (hasNascentMastery(target, "moon-shadow") && target.isActive() && source.isTargetable()
      && rollSummonChance(battle, collector, random, actionId, target.id, source.id, "nascent.moon-shadow", 3_000)) {
      applyDamage(battle, collector, {
        actionId, sourceId: target.id, targetId: source.id, damageKind: "physical",
        basePower: basicAttack?.kind === "damage" ? basicAttack.basePower : 0, targetCount: 1, trigger: "counterattack", hitIndex: 1,
      }, random, rules);
    }
  }
}

/**
 * Status immunity from summon skills: ghost spirit is unaffected by debuffs and halves support
 * effect rounds; bravery skills are immune to terror and fright; poison / advanced poison give a
 * chance to resist poisoning; focus gives 35% immunity to seals and 20% to attribute debuffs.
 */
export function summonStatusImmunity(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
  effect: Extract<AbilityEffect, { kind: "status" }>,
  random: RandomSource,
): "immune" | "halved" | undefined {
  if (ATTRIBUTE_DEBUFF_STATUS_IDS.has(effect.statusId) && target.hasStatus("qiankun")
    && rollSummonChance(battle, collector, random, actionId, sourceId, target.id, "summon.qiankun", QIANKUN_IMMUNITY_BPS)) {
    return "immune";
  }
  const nativePoisonGuard = target.statuses.some(status => status.statusId === "poisonGuard"
    && (status.sourceSkillId === "sect_zhenyuan_wuzhuang_sword_intent_purify_poison"
      || status.sourceSkillId === "sect_zhenyuan_wuzhuang_heavenly_seal_purify_poison"));
  if (effect.statusId === "poison" && target.hasStatus("poisonGuard")
    && rollSummonChance(battle, collector, random, actionId, sourceId, target.id, "summon.poison-guard", nativePoisonGuard ? BASIS_POINTS : POISON_GUARD_IMMUNITY_BPS)) {
    return "immune";
  }
  if (target.kind !== "summon" && !target.toState().skillIds?.length) {
    return undefined;
  }
  const source = battle.findUnit(sourceId);
  const fromEnemy = source !== undefined && source.side !== target.side;
  const positive = statusIsPositive({ statusId: effect.statusId } as StatusInstance);
  if (fromEnemy && isSealTypeStatusId(effect.statusId) && target.hasSummonSkill("mhxy-super-parry") && !target.superBooks.parrySpent) {
    target.superBooks.parrySpent = true;
    return "immune";
  }
  if (target.hasSummonSkill("mhxy-super-faith-denial") && (positive || fromEnemy)) return "immune";
  if (fromEnemy && !positive && target.hasSummonSkill("mhxy-super-miracle")
    && !source?.hasSummonSkill("mhxy-super-faith-denial") && effect.statusId !== "bound") return "immune";
  if (!source?.hasSummonSkill("mhxy-super-faith-denial") && summonSkillTier(target, "ghost") > 0) {
    if (!positive && fromEnemy) {
      return "immune";
    }
    if (positive && sourceId !== target.id && summonSkillTier(target, "ghost") === 1) {
      return "halved";
    }
  }
  if (effect.statusId === "feared" && resistsFear(target)) {
    return "immune";
  }
  if (effect.statusId === "poison") {
    if (target.hasSummonSkill("mhxy-super-poison")) return "immune";
    const immunityBps = target.hasSummonSkill("advanced-poison")
      ? SUMMON_SKILL.advancedPoisonImmunityBps
      : target.hasSummonSkill("poison")
        ? SUMMON_SKILL.poisonImmunityBps
        : 0;
    if (rollSummonChance(battle, collector, random, actionId, target.id, target.id, "summon.poison-immunity", immunityBps)) {
      return "immune";
    }
  }
  if (fromEnemy && summonSkillTier(target, "composure") > 0) {
    const immunityBps = isSealTypeStatusId(effect.statusId)
      ? summonSkillValue(target, "composure", 3_500, 7_000)
      : ATTRIBUTE_DEBUFF_STATUS_IDS.has(effect.statusId)
        ? summonSkillValue(target, "composure", 2_000, 4_000)
        : 0;
    if (rollSummonChance(battle, collector, random, actionId, target.id, target.id, "summon.composure", immunityBps)) {
      return "immune";
    }
  }
  if (fromEnemy && (target.hasSummonSkill("mhxy-super-spirit-focus") || summonSkillTier(target, "spirit-focus") > 0) && isSealTypeStatusId(effect.statusId)) {
    return "immune";
  }
  // Faith denial: every enemy debuff has no effect, and buffs applied by others cannot be gained either.
  if (summonSkillTier(target, "faith-denial") > 0 && (positive ? sourceId !== target.id : fromEnemy)) {
    return "immune";
  }
  return undefined;
}

/** One summon skill chance roll: records a ChanceRolled event and returns whether it succeeded. */
export function rollSummonChance(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  actionId: string | undefined,
  sourceId: UnitId,
  targetId: UnitId,
  checkId: SummonSkillCheckId | "sect-status" | "sect-target-count",
  probabilityBps: number,
  hitIndex?: number,
): boolean {
  const chanceBps = clamp(probabilityBps, 0, BASIS_POINTS);
  if (chanceBps <= 0) {
    return false;
  }
  const rollBps = readRoll(random, { round: battle.round, actionId, sourceId, targetId, checkId, hitIndex });
  const success = rollBps < chanceBps;
  collector.emit({
    type: "ChanceRolled",
    actionId,
    sourceId,
    targetId,
    checkId,
    probabilityBps: chanceBps,
    rollBps,
    success,
  });
  return success;
}

function summonSourceSkill(unit: BattleUnit, base: string): string {
  if (unit.hasSummonSkill(`advanced-${base}`)) return `advanced-${base}`;
  if (unit.hasSummonSkill(`basic-${base}`)) return `basic-${base}`;
  return base;
}

/** Refreshes a summon skill marker status: removes the old one first and applies the new round count. */
export function refreshSummonStatus(
  collector: EventCollector,
  actionId: string,
  unit: BattleUnit,
  statusId: "momentum" | "intimidation" | "shieldQi" | "weakened" | "riverUpheavalCast" | "unyielding" | "stoneSkinOpening" | "concealmentStealth" | "concealmentCooldown" | "distantStrikeUsed",
  remainingRounds: number,
): void {
  unit.removeStatuses((status) => status.statusId === statusId);
  const bases: Record<typeof statusId, string> = {
    momentum: "momentum", intimidation: "intimidation", shieldQi: "shield-qi", unyielding: "unyielding",
    stoneSkinOpening: "stone-skin", concealmentStealth: "concealment", concealmentCooldown: "concealment",
    distantStrikeUsed: "distant-strike", weakened: "river-upheaval", riverUpheavalCast: "river-upheaval",
  };
  const status = unit.applyStatus({ kind: "status", statusId, remainingRounds }, unit.id, false, false, summonSourceSkill(unit, bases[statusId]));
  collector.emit({
    type: "StatusApplied",
    actionId,
    sourceId: unit.id,
    targetId: unit.id,
    statusId: status.statusId,
    sourceSkillId: status.sourceSkillId,
    remainingRounds: status.remainingRounds,
  });
}

/**
 * Dragon spear: +10% chance for this skill to trigger berserk; the triggered berserk (attack +30%)
 * lasts 2 rounds. Berserk is rolled before acting, so this attack already gets the bonus.
 */
export function applySummonBerserk(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  actorPassives: EquipmentPassiveRuntime,
  random: RandomSource,
): void {
  const effect = ability.effect;
  if (effect?.kind !== "damage" || effect.berserk === undefined) {
    return;
  }
  const chanceBps = (actorPassives.berserkChanceBps ?? 0) + effect.berserk.chanceBonusBps;
  if (!rollSummonChance(battle, collector, random, actionId, actor.id, actor.id, "summon.berserk", chanceBps)) {
    return;
  }
  const amount = Math.floor(actor.effectiveStats().physicalAttack * SUMMON_SKILL.berserkAttackBonusBps / BASIS_POINTS);
  const status = actor.applyStatus({
    kind: "status",
    statusId: "attackUp",
    remainingRounds: effect.berserk.remainingRounds,
    amount,
    attackScope: "physical",
  }, actor.id, false, false, "dragon-spear");
  collector.emit({
    type: "StatusApplied",
    actionId,
    sourceId: actor.id,
    targetId: actor.id,
    statusId: status.statusId,
    sourceSkillId: status.sourceSkillId,
    remainingRounds: status.remainingRounds,
    amount,
    attackScope: "physical",
  });
}

/** Summon effects after an action: river weakening, attack follow-ups and momentum renewal. */
export function applySummonAfterAction(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: readonly BattleUnit[],
  castRiverUpheavalLastRound: boolean,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (actor.kind !== "summon" && !actor.toState().skillIds?.length) {
    return;
  }
  if (ability.id === "summon_river_upheaval") {
    // Consecutive use: if fanjiangdaohai was also cast last round, the unit becomes weakened.
    if (castRiverUpheavalLastRound) {
      refreshSummonStatus(collector, actionId, actor, "weakened", SUMMON_SKILL.weakenedRounds);
    }
    refreshSummonStatus(collector, actionId, actor, "riverUpheavalCast", 2);
  }

  const attackedEnemies = targets.filter((target) => target.side !== actor.side);
  if (ability.id === "summon_war_truce" && actor.isActive()) {
    grantSignatureStatus(collector, actionId, actor.id, actor, {
      statusId: "unloadForce", sourceId: actor.id, sourceSkillId: ability.id, remainingRounds: 1,
    });
  }
  const victim = attackedEnemies[0];
  if (ability.id === "basicAttack" && actor.hasSummonSkill("shadow-raid") && actor.isActive() && victim?.isTargetable()
    && collector.events.some(e => e.type === "DamageApplied" && e.actionId === actionId && e.sourceId === actor.id
      && e.targetId === victim.id && e.abilityId === "basicAttack" && e.damageKind === "physical")
    && rollSummonChance(battle, collector, random, actionId, actor.id, victim.id, "summon.shadow-raid", 3_000)) {
    applyDamage(battle, collector, {
      actionId, sourceId: actor.id, targetId: victim.id, damageKind: "magic", abilityId: "summon_shadow_raid",
      basePower: 220, targetCount: 1, isPrimaryTarget: true, trigger: "shadow-raid", damageOrigin: "passive",
    }, random, rules);
  }
  if (ability.id === "basicAttack") {
    for (const target of attackedEnemies) {
      if (!actor.isActive() || !target.isTargetable()
        || target.hasSummonSkill("mhxy-super-reflection")
        || summonSkillTier(target, "reflection") > 0 && !hasSneakAttack(actor)) continue;
      const superCombo = actor.hasSummonSkill("mhxy-super-combo");
      const triple = !superCombo && actor.hasSummonSkill("righteous-fury")
        && rollSummonChance(battle, collector, random, actionId, actor.id, target.id, "summon.righteous-fury", 4_000);
      const comboTriggered = triple || collector.peachFeastActionId === actionId
        || ((superCombo || !actor.hasSummonSkill("righteous-fury")) && rollSummonChance(battle, collector, random, actionId, actor.id, target.id,
          "summon.combo", superCombo ? 5_500 : summonSkillValue(actor, "combo", 4_500, 5_500)));
      if (comboTriggered) {
        applyDamage(battle, collector, {
          actionId, sourceId: actor.id, targetId: target.id, damageKind: "physical", basePower: 0,
          abilityId: "basicAttack", targetCount: 1, trigger: "combo", hitIndex: 1,
        }, random, rules);
        // Nascent spirit qianren: after a combo, 30% chance to combo once more.
        if (actor.isActive() && target.isTargetable() && (triple
          || superCombo && rollSummonChance(battle, collector, random, actionId, actor.id, target.id, "summon.super-combo", 1_500)
          || hasNascentMastery(actor, "thousand-blades")
          && rollSummonChance(battle, collector, random, actionId, actor.id, target.id, "nascent.thousand-blades", 3_000))) {
          applyDamage(battle, collector, {
            actionId, sourceId: actor.id, targetId: target.id, damageKind: "physical", basePower: 0,
            abilityId: "basicAttack", targetCount: 1, trigger: "combo", hitIndex: 2,
          }, random, rules);
        }
      }
      if (actor.isActive() && target.isTargetable() && summonSkillTier(actor, "combo") > 0 && hasTaming(actor, "chain")
        && rollSummonChance(battle, collector, random, actionId, actor.id, target.id, "taming.chain",
          comboTriggered ? 2_500 : 1_250)) {
        applyTamingStrike(battle, collector, actionId, actor, target, "taming-chain", random, rules);
      }
    }
  }
  if (actor.isActive() && victim && actor.hasSummonSkill("azure-luan") && ability.tags.includes("physical")
    && !collector.azureLuanUsers?.has(actor)) {
    const hit = collector.events.find(e => e.type === "DamageApplied" && e.actionId === actionId && e.sourceId === actor.id
      && e.damageKind === "physical" && (e.trigger === "combo" || !e.trigger && e.critical));
    if (hit?.type === "DamageApplied") {
      const next = pickBookEnemy(battle, actor, hit.targetId, random, actionId, "summon.azure-luan");
      if (next) {
        (collector.azureLuanUsers ??= new Set()).add(actor);
        applyDamage(battle, collector, { actionId, sourceId: actor.id, targetId: next.id, abilityId: "basicAttack",
          damageKind: "physical", basePower: 0, attackPowerBonusBps: 1_000, targetCount: 1, trigger: "azure-luan" }, random, rules);
      }
    }
  }
  const magicDamageEffect = ability.tags.includes("spell") && ability.effect?.kind === "damage"
    && ability.effect.damageKind === "magic" ? ability.effect : undefined;
  for (const { id, multiplier } of masteryFollowUps(actor, ability.id)) {
    if (!actor.isActive() || !victim?.isTargetable()) break;
    const extra = getAbility(id);
    if (extra.effect?.kind !== "damage") continue;
    applyDamage(battle, collector, {
      actionId, sourceId: actor.id, targetId: victim.id, damageKind: "magic", element: extra.element,
      basePower: extra.effect.basePower, abilityId: id, targetCount: 1, damageMultiplierBps: multiplier,
      trigger: "element-mastery", damageOrigin: "passive", isPrimaryTarget: true,
    }, random, rules);
  }
  // Nascent spirit guigu: spells have 25% chance to spell-combo, +10% when the unit already has spell combo.
  const guigu = actor.hasSummonSkill("sect-guigu");
  const superCombo = actor.hasSummonSkill("mhxy-super-magic-combo");
  const magicComboTier = superCombo ? 2 : summonSkillTier(actor, "magic-combo");
  // Double thunder has built-in spell combo: takes the higher chance of it and the skill book spell combo, combo damage is not reduced, and both chance and damage rise when the target has a buff.
  const doubleThunder = ability.id === "summon_double_thunder";
  const doubleThunderBlessed = doubleThunder && attackedEnemies[0]?.statuses.some(isBlessingStatus) === true;
  const doubleThunderChance = !doubleThunder ? 0 : doubleThunderBlessed ? SUMMON_SKILL.doubleThunderComboBlessedChanceBps
    : SUMMON_SKILL.doubleThunderComboChanceBps + (attackedEnemies[0]?.kind === "summon" ? SUMMON_SKILL.doubleThunderComboSummonBonusBps : 0);
  const magicComboChance = Math.max(doubleThunderChance,
    superCombo ? 3_000 : summonSkillValue(actor, "magic-combo", 2_500, 3_500) + (guigu ? magicComboTier > 0 ? 1_000 : 2_500 : 0));
  const magicCombo = magicDamageEffect && actor.isActive() && (magicComboTier > 0 || guigu || doubleThunder)
    && attackedEnemies.some(target => target.isTargetable())
    && rollSummonChance(battle, collector, random, actionId, actor.id, actor.id,
      "summon.magic-combo", magicComboChance);
  const stacks = actor instanceof SummonUnit ? actor.secondWindStacks : 0;
  if (magicDamageEffect && actor instanceof SummonUnit && actor.hasSummonSkill("second-wind")) {
    actor.secondWindStacks = magicCombo ? 0 : Math.min(2, stacks + 1);
  }
  if (magicCombo) {
    const agility = hasTaming(actor, "agility") && rollSummonChance(battle, collector, random, actionId,
      actor.id, actor.id, "taming.agility", 2_000);
    // Nascent spirit backwash: the extra hit targets all enemies at 50% damage.
    const backwash = hasNascentMastery(actor, "backwash");
    const comboTargets = backwash ? battle.units.filter(unit => canSelectEnemy(actor, unit, ability)) : attackedEnemies;
    // Mastery: the second hit has 40% chance not to lose damage.
    const mastered = !backwash && !doubleThunder && actor instanceof SummonUnit && actor.starBattle?.nature === "mastery"
      && rollSummonChance(battle, collector, random, actionId, actor.id, actor.id, "star.mastery", 4_000);
    for (const target of comboTargets) {
      if (!actor.isActive() || !target.isTargetable()) continue;
      applyDamage(battle, collector, {
        actionId, sourceId: actor.id, targetId: target.id, damageKind: "magic", element: ability.element,
        basePower: magicDamageEffect.basePower, abilityId: ability.id, targetCount: comboTargets.length,
        damageMultiplierBps: (backwash ? 5_000 : doubleThunder
          ? BASIS_POINTS + (doubleThunderBlessed ? SUMMON_SKILL.doubleThunderComboBlessedBonusBps : 0) : mastered ? BASIS_POINTS : superCombo ? 7_500 : 6_000)
          * (2 + stacks) / 2,
        trigger: "magic-combo", hitIndex: 1,
        isPrimaryTarget: target === comboTargets[0],
        primaryTargetBonusBps: target === comboTargets[0] ? magicDamageEffect.primaryTargetBonusBps : undefined,
      }, random, rules);
    }
    if (agility) for (const target of attackedEnemies) {
      if (!actor.isActive() || !target.isTargetable()) continue;
      applyDamage(battle, collector, {
        actionId, sourceId: actor.id, targetId: target.id, damageKind: "magic", element: ability.element,
        basePower: magicDamageEffect.basePower, abilityId: ability.id, targetCount: attackedEnemies.length,
        damageMultiplierBps: 5_000, trigger: "taming-agility", hitIndex: 2,
        isPrimaryTarget: target === attackedEnemies[0],
      }, random, rules);
    }
  } else if (magicDamageEffect && actor.isActive() && attackedEnemies.some(target => target.isTargetable())
    && summonSkillTier(actor, "magic-combo") > 0 && hasTaming(actor, "agility")
    && rollSummonChance(battle, collector, random, actionId, actor.id, actor.id, "taming.agility", 1_000)) {
    for (const target of attackedEnemies) {
      if (!actor.isActive() || !target.isTargetable()) continue;
      applyDamage(battle, collector, {
        actionId, sourceId: actor.id, targetId: target.id, damageKind: "magic", element: ability.element,
        basePower: magicDamageEffect.basePower, abilityId: ability.id, targetCount: attackedEnemies.length,
        damageMultiplierBps: 5_000, trigger: "taming-agility", hitIndex: 1,
        isPrimaryTarget: target === attackedEnemies[0],
      }, random, rules);
    }
  }
  if (actor instanceof SummonUnit && actor.isActive() && victim) {
    if (magicDamageEffect && actor.hasSummonSkill("soul-snare")) {
      actor.snareCasts += magicCombo ? 2 : 1;
      if (actor.snareCasts >= 4) {
        actor.snareCasts -= 4;
        const target = battle.units.filter(unit => canSelectEnemy(actor, unit, ability))
          .sort((a, b) => a.hp / a.baseStats.maxHp - b.hp / b.baseStats.maxHp)[0];
        if (target) applyDamage(battle, collector, {
          actionId, sourceId: actor.id, targetId: target.id, damageKind: "magic", element: ability.element,
          basePower: magicDamageEffect.basePower, abilityId: ability.id, targetCount: 1, damageMultiplierBps: 8_000,
          trigger: "soul-snare", damageOrigin: "passive", isPrimaryTarget: true,
        }, random, rules);
      }
    }
    if (ability.tags.includes("physical") && (actor.hasSummonSkill("victory-rush") || actor.hasSummonSkill("falling-embers"))) {
      const blows = collector.events.filter(e => e.type === "DamageApplied" && e.actionId === actionId && e.sourceId === actor.id
        && e.damageKind === "physical" && e.abilityId === ability.id && (!e.trigger || e.trigger === "combo")).length;
      if (ability.id === "basicAttack" && actor.hasSummonSkill("victory-rush")) {
        actor.victoryHits += blows;
        // With the target already down, the count is kept for the next normal attack.
        if (actor.victoryHits >= 4 && victim.isTargetable()) {
          actor.victoryHits -= 4;
          for (let i = 0; i < 2 && actor.isActive() && victim.isTargetable(); i++) {
            applyDamage(battle, collector, { actionId, sourceId: actor.id, targetId: victim.id, damageKind: "physical",
              basePower: 0, abilityId: ability.id, targetCount: 1, damageMultiplierBps: 4_000,
              trigger: "victory-rush", damageOrigin: "passive", hitIndex: i }, random, rules);
          }
        }
      }
      if (actor.hasSummonSkill("falling-embers")) {
        actor.emberHits += blows;
        while (actor.emberHits >= 3 && actor.isActive()) {
          actor.emberHits -= 3;
          const cap = Math.min(3, Math.max(1, Math.floor(actor.level / 30)));
          const group = [victim, ...bookEnemies(battle, actor, victim.id)].filter(unit => canSelectEnemy(actor, unit)).slice(0, cap);
          for (const target of group) {
            if (!actor.isActive() || !target.isTargetable()) continue;
            applyDamage(battle, collector, { actionId, sourceId: actor.id, targetId: target.id, damageKind: "magic",
              element: "fire", basePower: 220, targetCount: group.length, isPrimaryTarget: target === group[0],
              trigger: "falling-embers", damageOrigin: "passive" }, random, rules);
          }
        }
      }
    }
  }
  const primary = attackedEnemies[0];
  if (ability.id === "summon_puppet_chase" && primary && actor.isActive()
    && !collector.events.some(e => e.type === "DamageApplied" && e.sourceId === actor.id && e.trigger === "puppet-chase")) {
    const hit = collector.events.find(e => e.type === "DamageApplied" && e.actionId === actionId
      && e.sourceId === actor.id && e.abilityId === ability.id && e.targetId === primary.id);
    if (hit?.type === "DamageApplied" && (!primary.isActive()
      || rollSummonChance(battle, collector, random, actionId, actor.id, primary.id, "summon.puppet-chase", 2_000))) {
      const next = pickBookEnemy(battle, actor, primary.id, random, actionId, "summon.puppet-chase-pick");
      if (next) applyDamage(battle, collector, {
        actionId, sourceId: actor.id, targetId: next.id, damageKind: "magic", abilityId: ability.id, basePower: hit.basePower,
        targetCount: 1, isPrimaryTarget: true, damageMultiplierBps: 5_000, trigger: "puppet-chase",
      }, random, rules);
    }
  }
  if (ability.id === "basicAttack" && actor.hasSummonSkill("first-strike")) {
    for (const target of attackedEnemies) {
      if (!actor.isActive() || !target.isTargetable()
        || actor.effectiveStats().speed <= target.effectiveStats().speed) {
        continue;
      }
      if (rollSummonChance(
        battle, collector, random, actionId, actor.id, target.id,
        "summon.first-strike", SUMMON_SKILL.firstStrikeFollowUpChanceBps,
      )) {
        applyDamage(battle, collector, {
          actionId, sourceId: actor.id, targetId: target.id,
          damageKind: "physical", basePower: 0, abilityId: "basicAttack", targetCount: 1,
          damageMultiplierBps: SUMMON_SKILL.firstStrikeFollowUpMultiplierBps,
          trigger: "first-strike", hitIndex: 1,
        }, random, rules);
      }
    }
  }
  if (ability.id === "basicAttack" && actor.hasSummonSkill("flame-slash")) {
    for (const target of attackedEnemies) {
      if (!actor.isActive() || !target.isTargetable()) {
        continue;
      }
      if (rollSummonChance(
        battle, collector, random, actionId, actor.id, target.id, "summon.flame-slash", SUMMON_SKILL.flameSlashChanceBps,
      )) {
        applyDamage(battle, collector, {
          actionId,
          sourceId: actor.id,
          targetId: target.id,
          damageKind: "magic",
          element: "fire",
          basePower: SUMMON_SKILL.flameSlashBasePower,
          targetCount: 1,
          trigger: "flame-slash",
        }, random, rules);
      }
    }
  }

  const bloodChase = actor.hasSummonSkill("blood-chase") && ability.tags.includes("physical")
    && !collector.events.some(e => e.type === "DamageApplied" && e.sourceId === actor.id && e.trigger === "pursuit");
  if (actor.isActive() && (bloodChase || ability.id === "basicAttack" && summonSkillTier(actor, "pursuit") > 0)) {
    // Includes knockdowns from this normal attack's extra attack or fright.
    const defeated = collector.events.find((event): event is Extract<BattleEvent, {
      type: "HeroDowned" | "NascentSpiritDowned" | "SystemDowned" | "SummonGhosted" | "SummonExited" | "UnitExited";
    }> => (
      (event.type === "HeroDowned" || event.type === "NascentSpiritDowned" || event.type === "SystemDowned" || event.type === "SummonGhosted"
        || event.type === "SummonExited" || event.type === "UnitExited")
      && battle.findUnit(event.targetId)?.side !== actor.side
      && collector.events.some(cause => cause.eventId === event.causeEventId
        && "actionId" in cause && cause.actionId === actionId
        && "sourceId" in cause && cause.sourceId === actor.id
        && (!bloodChase || cause.type === "DamageApplied" && cause.damageKind === "physical"))
    ));
    if (defeated) {
      const chasedByLowestHp = hasTaming(actor, "victory")
        && rollSummonChance(battle, collector, random, actionId, actor.id, defeated.targetId, "taming.victory", 3_000)
        ? pickLowestBookEnemy(battle, actor, defeated.targetId) : undefined;
      const chased = chasedByLowestHp
        ?? pickBookEnemy(battle, actor, defeated.targetId, random, actionId, "summon.pursuit-pick");
      if (chased) {
        // Nascent spirit soul sever: chase damage +30%, and a chase that knocks down again always chases one more enemy.
        const soulSever = hasNascentMastery(actor, "soul-sever");
        const pursuitBps = (bloodChase ? 10_000 : summonSkillValue(actor, "pursuit", 5_000, 10_000)) + (soulSever ? 3_000 : 0);
        applyDamage(battle, collector, { actionId, sourceId: actor.id, targetId: chased.id,
        damageKind: "physical", basePower: 0, abilityId: "basicAttack", targetCount: 1,
        damageMultiplierBps: pursuitBps, trigger: "pursuit" }, random, rules);
        const severed = soulSever && actor.isActive() && !chased.isActive()
          ? pickBookEnemy(battle, actor, chased.id, random, actionId, "summon.pursuit-pick") : undefined;
        if (severed) applyDamage(battle, collector, { actionId, sourceId: actor.id, targetId: severed.id,
          damageKind: "physical", basePower: 0, abilityId: "basicAttack", targetCount: 1,
          damageMultiplierBps: pursuitBps, trigger: "pursuit", hitIndex: 1 }, random, rules);
        let previous = chased;
        for (let extra = 0; extra < 2 && actor.isActive() && hasTaming(actor, "victory"); extra++) {
          if (!rollSummonChance(battle, collector, random, actionId, actor.id, previous.id, "taming.victory",
            previous.isActive() ? 2_000 : BASIS_POINTS, extra)) break;
          const next = pickBookEnemy(battle, actor, previous.id, random, actionId, "taming.pick");
          if (!next) break;
          applyTamingStrike(battle, collector, actionId, actor, next, "taming-victory", random, rules);
          previous = next;
        }
      }
    }
  }

  // Nascent spirit blood feast: after a normal attack crit knocks out the target, immediately normal-attacks another enemy.
  if (ability.id === "basicAttack" && actor.isActive() && hasNascentMastery(actor, "blood-feast")) {
    const slain = collector.events.find(event => event.type === "DamageApplied" && event.actionId === actionId
      && event.sourceId === actor.id && event.critical === true && battle.findUnit(event.targetId)?.isActive() === false
      && battle.findUnit(event.targetId)?.side !== actor.side);
    const next = slain?.type === "DamageApplied" ? pickBookEnemy(battle, actor, slain.targetId, random, actionId, "summon.pursuit-pick") : undefined;
    if (next) applyDamage(battle, collector, { actionId, sourceId: actor.id, targetId: next.id, damageKind: "physical",
      basePower: 0, abilityId: "basicAttack", targetCount: 1, damageMultiplierBps: BASIS_POINTS, trigger: "pursuit" }, random, rules);
  }

  const attacked = ability.effect !== undefined
    && containsDamageEffect(ability.effect)
    && attackedEnemies.length > 0;
  if (attacked && actor.isActive()) {
    const cooldown = actor.hasStatus("concealmentCooldown");
    const probability = cooldown ? summonSkillValue(actor, "concealment", 1_500, 2_500)
      : summonSkillValue(actor, "concealment", 2_500, 4_000);
    if (rollSummonChance(battle, collector, random, actionId, actor.id, actor.id, "summon.concealment", probability)) {
      if (!isHidden(actor)) {
        const status = actor.applyStatus({ kind: "status", statusId: "stealthed", remainingRounds: 1 }, actor.id, false, false, summonSourceSkill(actor, "concealment"));
        collector.emit({ type: "StatusApplied", actionId, sourceId: actor.id, targetId: actor.id, statusId: "stealthed", sourceSkillId: status.sourceSkillId, remainingRounds: status.remainingRounds });
      }
      refreshSummonStatus(collector, actionId, actor, "concealmentStealth", 1);
      refreshSummonStatus(collector, actionId, actor, "concealmentCooldown", 2);
    }
  }
  if (attacked && actor.isActive() && summonSkillTier(actor, "momentum") > 0) {
    // After attacking the opponent, 20% chance to gain momentum next round, lasting until the end of the next round.
    if (rollSummonChance(
      battle, collector, random, actionId, actor.id, actor.id, "summon.momentum", summonSkillValue(actor, "momentum", 2_000, 4_000),
    )) {
      refreshSummonStatus(collector, actionId, actor, "momentum", 2);
    }
  }
  if (attacked && actor.isActive() && rollSummonChance(
    battle, collector, random, actionId, actor.id, actor.id, "summon.intimidation", summonSkillValue(actor, "intimidation", 2_000, 4_000),
  )) {
    refreshSummonStatus(collector, actionId, actor, "intimidation", 2);
  }
}

/**
 * Instant strike and instant spell: a unit summoned onto the field immediately gets one extra
 * action against a random selectable enemy. Instant strike uses a normal attack; instant spell
 * uses the unit's first single-target spell.
 */
export function queueSummonEntryTalent(
  battle: Battle,
  called: UnitState,
  random: RandomSource,
  actionId: string,
  pending: Array<{ order: RoundOrders[number]; index: number; forcedNext?: boolean; isSoulEntryAction?: true }>,
  index: number,
): void {
  if (called.kind !== "summon") return;
  const entrant = battle.getUnit(called.id);
  // Mountain-shaker: on mid-battle entry, casts this skill once on a random enemy summon, borrowing the 80% damage marker of the entry extra action.
  if (called.skillIds?.includes("mountain-shaker") === true) {
    const pets = battle.unitsOn(oppositeSide(called.side)).filter((unit) => unit.kind === "summon" && canSelectEnemy(entrant, unit, getAbility("summon_mountain_shaker")));
    if (pets.length > 0) {
      const roll = readRoll(random, {
        round: battle.round, actionId, sourceId: called.id, targetId: called.id, checkId: "summon.mountain-shaker-entry-target",
      });
      const target = pets[Math.min(pets.length - 1, Math.floor(roll * pets.length / 10_000))];
      pending.push({ order: { actorId: called.id, abilityId: "summon_mountain_shaker", targetIds: [target.id] }, index,
        forcedNext: true, isSoulEntryAction: true });
    }
  }
  const traits = called.traits ?? [];
  const singleSpells = (called.abilityIds ?? []).filter((id) => {
    const ability = getAbility(id);
    return ability.targetSide === "enemy" && ability.maximumTargets === 1 && ability.tags.includes("spell");
  });
  // Hualongding instant strike and instant spell: on being summoned, a normal attack at 80% damage or a random single-target spell.
  const soulEntry = called.skillIds?.includes("soul-instant-strike") === true
    || called.skillIds?.includes("soul-instant-spell") === true && singleSpells.length > 0;
  const soulSpell = called.skillIds?.includes("soul-instant-spell") === true && singleSpells.length > 0
    ? singleSpells[Math.min(singleSpells.length - 1, Math.floor(readRoll(random, {
      round: battle.round, actionId, sourceId: called.id, targetId: called.id, checkId: "soul.instant-spell-pick",
    }) * singleSpells.length / 10_000))]
    : undefined;
  const abilityId = called.skillIds?.includes("soul-instant-strike") === true ? "basicAttack"
    : soulSpell !== undefined ? soulSpell
    : traits.includes("summon.entryStrike") ? "basicAttack"
    : traits.includes("summon.entrySpell")
      ? (called.abilityIds ?? []).find((id) => {
        const ability = getAbility(id);
        return ability.targetSide === "enemy" && ability.maximumTargets === 1;
      })
      : undefined;
  if (!abilityId) return;
  const foes = battle.unitsOn(oppositeSide(called.side)).filter(unit => canSelectEnemy(entrant, unit, getAbility(abilityId)));
  if (foes.length === 0) return;
  const roll = readRoll(random, {
    round: battle.round, actionId, sourceId: called.id, targetId: called.id, checkId: "summon.entry-target",
  });
  const target = foes[Math.min(foes.length - 1, Math.floor(roll * foes.length / 10_000))];
  pending.push({ order: { actorId: called.id, abilityId, targetIds: [target.id] }, index, forcedNext: true,
    ...(soulEntry ? { isSoulEntryAction: true as const } : {}) });
}

/** Rolled before damage and stacks at once; if an early failure still knocks out the target, one guaranteed stack is granted directly. */
export function applyFrenzy(
  battle: Battle, collector: EventCollector, actionId: string | undefined,
  source: BattleUnit, targetId: UnitId, defeated: boolean, random: RandomSource, hitIndex?: number,
): boolean {
  const frenzy = tamingOf(source);
  if (!frenzy || !hasTaming(source, "frenzy") || !source.isActive()) return false;
  if (frenzy.frenzyRound === battle.round) return false;
  if (defeated) {
    // The knockout guarantee draws no random number and does not recompute damage already dealt.
    collector.emit({ type: "ChanceRolled", actionId, sourceId: source.id, targetId,
      checkId: "taming.frenzy", probabilityBps: BASIS_POINTS, rollBps: 0, success: true, hitIndex });
  } else if (!rollSummonChance(battle, collector, random, actionId, source.id, targetId,
    "taming.frenzy", tamingStrengthChance(source, 3_000), hitIndex)) {
    return false;
  }
  frenzy.frenzyRound = battle.round;
  frenzy.frenzyStacks = Math.min(3, (frenzy.frenzyStacks ?? 0) + 1);
  return true;
}

export function applyTamingStrike(
  battle: Battle, collector: EventCollector, actionId: string | undefined,
  source: BattleUnit, target: BattleUnit,
  trigger: "taming-chain" | "taming-victory" | "taming-counter" | "taming-struggle",
  random: RandomSource, rules: CombatRulesConfig,
): void {
  if (!source.isActive() || !target.isTargetable()) return;
  applyDamage(battle, collector, { actionId, sourceId: source.id, targetId: target.id,
    abilityId: "basicAttack", damageKind: "physical", basePower: 80,
    targetCount: 1, isPrimaryTarget: true, trigger }, random, rules);
}

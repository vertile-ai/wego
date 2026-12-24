import { canSelectEnemy } from "./targets";
import { Battle } from "../battle";
import { statusIsDispellable, statusIsNegative } from "../status-classes";
import { ZHENMO_BOSS_SINGLE_POWER, ZHENMO_BOSS_SPELL_POWER } from "../zhenmo-boss-abilities";
import { isTowerCommonerCloneId, TOWER_LIFE_LINK_ROUND } from "../tower-mechanics";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit, createBattleUnit, skillEnergyCaps } from "../unit";
import type { AbilityDefinition, AbilityEffect, SideId, StatusInstance, UnitId, UnitState } from "../types";
import { applyDamage } from "./damage";
import { applyEffect } from "./effects";
import { applyHeal } from "./healing";
import { type EventCollector, type RandomSource, canUnitFleeWithStarTalent, oppositeSide, readRoll } from "./shared";
import { applyStatus, emitDefeatTransition, emitStatusRemovals } from "./status";

/** An owner's defeat makes allied tower puppets exit without downed or ghost states. */
export function resolveTowerPuppetExit(
  battle: Battle,
  collector: EventCollector,
  defeatedOwner: BattleUnit,
  causeEventId: string,
  actionId: string,
): void {
  if (!defeatedOwner.hasTowerMechanic("puppet-owner")) {
    return;
  }

  for (const puppet of battle.unitsOn(defeatedOwner.side)) {
    if (puppet.kind !== "summon" || !puppet.isActive() || !puppet.hasTowerMechanic("puppet")) {
      continue;
    }
    collector.emit({
      type: "TowerMechanicTriggered",
      actionId,
      sourceId: defeatedOwner.id,
      targetId: puppet.id,
      mechanicId: "puppet",
    });
    const transition = puppet.forceExit();
    if (transition !== null) {
      emitDefeatTransition(puppet, transition, causeEventId, collector, actionId, defeatedOwner.id);
    }
  }
}

const TOWER_DEAD_MAN_TRIGGER_THRESHOLD_BPS = 3_000;
const TOWER_DEAD_MAN_BLAST_BPS = 2_000;
const TOWER_BLOOD_SWEAT_CURRENT_HP_BPS = 2_000;
const TOWER_CATCHER_MARK_CHANCE_BPS = 3_000;
const TOWER_BELL_SUMMON_FLEE_CHANCE_BPS = 5_000;
const TOWER_SELF_HEAL_BPS = 2_000;
/** Guardian blessing revives at 50% max HP; altar summon brings back at most two per round (WEGO settings). */
const TOWER_GUARDIAN_BLESSING_HP_BPS = 5_000;
const TOWER_ALTAR_SUMMON_PER_ROUND = 2;
const TOWER_BELL_SUMMON_FLEE_PER_BELL = 2;
const BATTLE_FIELD_CELL_COUNT = 12;
/** Normal cells for five characters and five summons; the left and right summoned-unit slots are for summoned units only. */
const NORMAL_FIELD_CELL_COUNT = 10;

export function emitTowerStatusApplied(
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
    ...(status.statusId === "towerMarked" ? { amount: status.damageMultiplierBps } : {}),
  });
}

export function resolveTowerRoundStart(
  battle: Battle,
  collector: EventCollector,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  // Commoner clones that fell last round and no longer hold a cell leave the field at the start of the new round; otherwise they refill every round and stay after dying, and the unit count grows without bound.
  // Done at round start: last round's hit and knockdown animations have finished, and this round's events will not reference them.
  // Kept while any unit still carries a status it applied, because status resolution must still find the source.
  const statusSources = new Set(battle.units.flatMap(unit => unit.statuses.map(status => status.sourceId)));
  for (const unit of battle.units) {
    const state = unit.toState();
    if (state.cloneSourceId !== undefined && isTowerCommonerCloneId(unit.id) && !unit.isActive()
      && (state.condition === "exited" || state.revivable === false) && !statusSources.has(unit.id)) {
      battle.removeUnit(unit.id);
    }
  }

  const actionId = `r${battle.round}-tower-start`;
  const orderedUnits = [...battle.units].sort((left, right) => left.id.localeCompare(right.id));

  // Guardian blessing: while any guardian is on the field, every other active ally without divine blessing gets one for this round.
  for (const guardian of orderedUnits.filter((unit) => unit.isActive() && unit.hasTowerMechanic("guardian-blessing"))) {
    for (const ally of orderedUnits) {
      if (ally.side !== guardian.side || !ally.isActive() || ally.hasTowerMechanic("guardian-blessing") || ally.hasStatus("divineBlessing")) continue;
      const status: StatusInstance = {
        statusId: "divineBlessing", sourceId: guardian.id, remainingRounds: 1, hpPercentBps: TOWER_GUARDIAN_BLESSING_HP_BPS,
      };
      ally.applyStatusInstance(status);
      emitTowerStatusApplied(collector, actionId, guardian.id, ally, status);
      collector.emit({ type: "TowerMechanicTriggered", actionId, sourceId: guardian.id, targetId: ally.id, mechanicId: "guardian-blessing" });
    }
  }

  if (battle.round === TOWER_LIFE_LINK_ROUND) {
    for (const unit of orderedUnits.filter((candidate) => candidate.isActive() && candidate.hasTowerMechanic("life-link"))) {
      collector.emit({ type: "TowerMechanicTriggered", actionId, sourceId: unit.id, targetId: unit.id, mechanicId: "life-link" });
    }
  }

  for (const unit of orderedUnits) {
    if (!unit.isActive() || !unit.hasTowerMechanic("miracle-cleanse") || battle.round < 2) continue;
    const removed = unit.removeStatuses(status => statusIsNegative(status) && statusIsDispellable(status)
      && status.sourceId !== unit.id
      && status.statusId !== "lightSleep");
    if (removed.length === 0) continue;
    emitStatusRemovals(collector, actionId, unit.id, unit.id, removed);
    collector.emit({
      type: "TowerMechanicTriggered", actionId, sourceId: unit.id, targetId: unit.id,
      mechanicId: "miracle-cleanse", amount: removed.length,
    });
  }

  // The rich unit's Fanjian is a round-start tower mechanic, before players and normal sects act; its seal only lasts until
  // the start of the next round, so an active rich unit unseals itself now, then turns one active enemy summon for one round.
  const richUnits = orderedUnits
    .filter((unit) => unit.isActive() && unit.hasTowerMechanic("rich-counterplot"))
    .sort((left, right) => {
      const speedDifference = right.effectiveStats().speed - left.effectiveStats().speed;
      return speedDifference !== 0 ? speedDifference : left.id.localeCompare(right.id);
    });
  for (const rich of richUnits) {
    const removedSeals = rich.removeStatuses((status) => status.statusId === "sealed" && statusIsDispellable(status));
    for (const status of removedSeals) {
      collector.emit({
        type: "StatusRemoved",
        actionId,
        sourceId: rich.id,
        targetId: rich.id,
        statusId: status.statusId,
        sourceSkillId: status.sourceSkillId,
        statusSourceId: status.sourceId,
      });
    }
    if (removedSeals.length > 0) {
      collector.emit({
        type: "TowerMechanicTriggered",
        actionId,
        sourceId: rich.id,
        targetId: rich.id,
        mechanicId: "rich-counterplot",
        amount: removedSeals.length,
      });
    }

    const summons = battle.unitsOn(oppositeSide(rich.side))
      .filter((unit) => unit.kind === "summon" && unit.isActive())
      .sort((left, right) => left.id.localeCompare(right.id));
    if (summons.length === 0) {
      continue;
    }
    // The reference game turns a random pet; sorting only fixes the candidate set, and the pick still uses this round's random source.
    const pickRollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId: rich.id,
      targetId: rich.id,
      checkId: "tower.rich-counterplot-pick",
    });
    const target = summons[Math.min(
      summons.length - 1,
      Math.floor(pickRollBps * summons.length / BASIS_POINTS),
    )];
    applyStatus(
      battle,
      collector,
      actionId,
      rich.id,
      target,
      { kind: "status", statusId: "towerConfused", remainingRounds: 1 },
      random,
      rules,
    );
    collector.emit({
      type: "TowerMechanicTriggered",
      actionId,
      sourceId: rich.id,
      targetId: target.id,
      mechanicId: "rich-counterplot",
    });
  }

  // Blood sweat loses 20% current HP at round start and adds +10% attack damage.
  for (const unit of orderedUnits) {
    if (!unit.isActive() || !unit.hasTowerMechanic("blood-sweat")) {
      continue;
    }
    const amount = Math.max(1, Math.floor(unit.hp * TOWER_BLOOD_SWEAT_CURRENT_HP_BPS / BASIS_POINTS));
    collector.emit({
      type: "TowerMechanicTriggered",
      actionId,
      sourceId: unit.id,
      targetId: unit.id,
      mechanicId: "blood-sweat",
      amount,
    });
    applyDamage(
      battle,
      collector,
      {
        actionId,
        sourceId: unit.id,
        targetId: unit.id,
        damageKind: "direct",
        // The round-start blood-sweat self damage in the tower is not action damage but passive damage.
        damageOrigin: "passive",
        basePower: amount,
        recordSpellMark: false,
      },
      random,
      rules,
    );
  }

  // Dead men at or below 30% HP explode for 20% max HP; both are WEGO values.
  for (const unit of orderedUnits) {
    if (
      !unit.isActive()
      || !unit.hasTowerMechanic("dead-man")
      || unit.hp * BASIS_POINTS > unit.baseStats.maxHp * TOWER_DEAD_MAN_TRIGGER_THRESHOLD_BPS
    ) {
      continue;
    }
    const trigger = collector.emit({
      type: "TowerMechanicTriggered",
      actionId,
      sourceId: unit.id,
      mechanicId: "dead-man",
      amount: TOWER_DEAD_MAN_TRIGGER_THRESHOLD_BPS,
    });
    const blastAmount = Math.max(1, Math.floor(unit.baseStats.maxHp * TOWER_DEAD_MAN_BLAST_BPS / BASIS_POINTS));
    for (const target of battle.unitsOn(oppositeSide(unit.side)).filter((candidate) => candidate.isActive())) {
      applyDamage(
        battle,
        collector,
        {
          actionId,
          sourceId: unit.id,
          targetId: target.id,
          damageKind: "direct",
          // The death-squad self-destruct happens at round start with no action, so it is passive damage.
          damageOrigin: "passive",
          basePower: blastAmount,
          recordSpellMark: false,
        },
        random,
        rules,
      );
    }
    const transition = unit.forceExit();
    if (transition !== null) {
      emitDefeatTransition(unit, transition, trigger.eventId, collector, actionId, unit.id);
    }
  }

  // At the start of every round each bell checks at most two enemy summons; the two bells check at most four in total.
  if (battle.round >= 1) {
    let bellTargetCount = 0;
    for (const bell of orderedUnits.filter((unit) => unit.isActive() && unit.hasTowerMechanic("bell-summon-flee"))) {
      if (bellTargetCount >= TOWER_BELL_SUMMON_FLEE_PER_BELL * 2) {
        break;
      }
      const summons = battle.unitsOn(oppositeSide(bell.side))
        .filter((unit) => unit.kind === "summon" && unit.isActive() && canUnitFleeWithStarTalent(battle, unit))
        .sort((left, right) => left.id.localeCompare(right.id))
        .slice(0, Math.min(TOWER_BELL_SUMMON_FLEE_PER_BELL, TOWER_BELL_SUMMON_FLEE_PER_BELL * 2 - bellTargetCount));
      if (summons.length === 0) {
        continue;
      }
      bellTargetCount += summons.length;
      const fleeing = summons.filter((summon) => {
        const rollBps = readRoll(random, {
          round: battle.round,
          actionId,
          sourceId: bell.id,
          targetId: summon.id,
          checkId: "tower.bell-summon-flee",
        });
        const success = rollBps < TOWER_BELL_SUMMON_FLEE_CHANCE_BPS;
        collector.emit({
          type: "ChanceRolled",
          actionId,
          sourceId: bell.id,
          targetId: summon.id,
          checkId: "tower.bell-summon-flee",
          probabilityBps: TOWER_BELL_SUMMON_FLEE_CHANCE_BPS,
          rollBps,
          success,
        });
        return success;
      });
      const trigger = collector.emit({
        type: "TowerMechanicTriggered",
        actionId,
        sourceId: bell.id,
        mechanicId: "bell-summon-flee",
        amount: fleeing.length,
      });
      for (const summon of fleeing) {
        const transition = summon.forceExit();
        if (transition !== null) {
          emitDefeatTransition(summon, transition, trigger.eventId, collector, actionId, bell.id);
        }
      }
    }
  }

  // From the start of round 3, the night watchman clears own-side seals each round and wakes the drunkard and the night watchman.
  if (battle.round >= 3) {
    for (const watchman of orderedUnits.filter((unit) => unit.isActive() && unit.hasTowerMechanic("watchman-cleanse"))) {
      collector.emit({
        type: "TowerMechanicTriggered",
        actionId,
        sourceId: watchman.id,
        mechanicId: "watchman-cleanse",
      });
      for (const ally of battle.unitsOn(watchman.side)) {
        const removedSeals = ally.removeStatuses((status) => status.statusId === "sealed" && statusIsDispellable(status));
        for (const status of removedSeals) {
          collector.emit({
            type: "StatusRemoved",
            actionId,
            sourceId: watchman.id,
            targetId: ally.id,
            statusId: status.statusId,
            sourceSkillId: status.sourceSkillId,
            statusSourceId: status.sourceId,
          });
        }
        if (ally.hasTowerMechanic("watchman-sleep") || ally.hasTowerMechanic("drunk-sleep")) {
          const removedSleep = ally.removeStatuses((status) => status.statusId === "lightSleep" && statusIsDispellable(status));
          for (const status of removedSleep) {
            collector.emit({
              type: "StatusRemoved",
              actionId,
              sourceId: watchman.id,
              targetId: ally.id,
              statusId: status.statusId,
              sourceSkillId: status.sourceSkillId,
            });
          }
        }
      }
    }
  }

  // A catcher may mark the first opposing target; only that catcher's hit consumes it.
  for (const catcher of orderedUnits.filter((unit) => unit.isActive() && unit.hasTowerMechanic("catcher-mark"))) {
    const target = battle.unitsOn(oppositeSide(catcher.side))
      .filter(unit => canSelectEnemy(catcher, unit))
      .sort((left, right) => left.id.localeCompare(right.id))[0];
    if (target === undefined || target.statuses.some((status) => (
      status.statusId === "towerMarked" && status.sourceId === catcher.id
    ))) {
      continue;
    }
    const rollBps = readRoll(random, {
      round: battle.round,
      actionId,
      sourceId: catcher.id,
      targetId: target.id,
      checkId: "tower.catcher-mark",
    });
    const success = rollBps < TOWER_CATCHER_MARK_CHANCE_BPS;
    collector.emit({
      type: "ChanceRolled",
      actionId,
      sourceId: catcher.id,
      targetId: target.id,
      checkId: "tower.catcher-mark",
      probabilityBps: TOWER_CATCHER_MARK_CHANCE_BPS,
      rollBps,
      success,
    });
    if (!success) {
      continue;
    }
    const status: StatusInstance = {
      statusId: "towerMarked",
      sourceId: catcher.id,
      remainingRounds: 2,
      damageMultiplierBps: 20_000,
    };
    target.applyStatusInstance(status);
    emitTowerStatusApplied(collector, actionId, catcher.id, target, status);
    collector.emit({
      type: "TowerMechanicTriggered",
      actionId,
      sourceId: catcher.id,
      targetId: target.id,
      mechanicId: "catcher-mark",
      amount: status.damageMultiplierBps,
    });
  }
}

/**
 * Whether the field still has a free cell. Five characters and five summons make ten normal cells, plus the left and right summoned-unit slots for summoned units only (aid, mirror images, and so on).
 * Clones are not summoned units and may only take normal cells (summoned is false); revivable knocked-out units still hold their cells.
 */
export function hasFreeCloneCell(battle: Battle, side: SideId, summoned = false): boolean {
  const occupied = battle.unitsOn(side).filter((unit) => {
    const state = unit.toState();
    if (state.condition === "exited" || !unit.isActive() && state.revivable === false) return false;
    return summoned || state.kind !== "nascent-spirit" && !isSummonedUnit(state);
  });
  return occupied.length < (summoned ? BATTLE_FIELD_CELL_COUNT : NORMAL_FIELD_CELL_COUNT);
}

/** Summoned unit: aid, mirror image or spirit with an owner or a leave round; may take the left and right summoned-unit slots. */
function isSummonedUnit(state: UnitState): boolean {
  return state.summonOwnerId !== undefined || state.summonAidExpiresRound !== undefined;
}

// The id includes the round number: fallen clones are removed from the field, and sequential numbering would let a new clone reuse an old clone's id.
function nextTowerCloneId(battle: Battle, sourceId: UnitId): UnitId {
  const root = sourceId.replace(/-clone-r\d+(-\d+)?$/, "").replace(/-clone(-\d+)?$/, "");
  let cloneId = `${root}-clone-r${battle.round}`;
  let serial = 2;
  while (battle.findUnit(cloneId) !== undefined) {
    cloneId = `${root}-clone-r${battle.round}-${serial}`;
    serial += 1;
  }
  return cloneId;
}

export function resolveTowerRoundEnd(
  battle: Battle,
  collector: EventCollector,
  rules: CombatRulesConfig,
  random: RandomSource,
): void {
  // Self-heal restores 20% maximum HP at round end, a fixed WEGO V1 value.
  for (const unit of battle.units) {
    if (!unit.isActive() || !unit.hasTowerMechanic("self-heal")) {
      continue;
    }
    const amount = Math.max(1, Math.floor(unit.baseStats.maxHp * TOWER_SELF_HEAL_BPS / BASIS_POINTS));
    applyHeal(
      battle,
      collector,
      `r${battle.round}-tower-self-heal-${unit.id}`,
      unit.id,
      unit,
      amount,
      rules,
      0,
      random,
    );
  }

  // Altar summon: while the altar unit stands, bring back fallen allies as fresh clones, at most two per round,
  // never more active units than the side opened with. Fallen clones leave next round with the commoner clones.
  for (const altar of [...battle.units].filter((unit) => unit.isActive() && unit.hasTowerMechanic("altar-summon"))) {
    const side = battle.unitsOn(altar.side);
    const originals = side.filter((unit) => unit.toState().cloneSourceId === undefined);
    const room = Math.min(TOWER_ALTAR_SUMMON_PER_ROUND, originals.length - side.filter((unit) => unit.isActive()).length);
    const fallen = originals
      .filter((unit) => unit.id !== altar.id && !unit.isActive()
        && !side.some((clone) => clone.isActive() && clone.toState().cloneSourceId === unit.id))
      .sort((left, right) => left.id.localeCompare(right.id))
      .slice(0, Math.max(0, room));
    for (const source of fallen) {
      const sourceState = source.toState();
      const cloneId = nextTowerCloneId(battle, source.id);
      const cloneState = {
        ...sourceState,
        id: cloneId,
        cloneSourceId: source.id,
        condition: "active",
        hp: sourceState.baseStats.maxHp,
        mp: sourceState.baseStats.maxMp,
        statuses: [],
        skillEnergy: skillEnergyCaps("abilityIds" in sourceState ? sourceState.abilityIds : undefined),
      } as UnitState;
      battle.addUnit(createBattleUnit(cloneState, battle.mode));
      const actionId = `r${battle.round}-tower-altar-${cloneId}`;
      collector.emit({ type: "SummonCreated", actionId, sourceId: altar.id, targetId: cloneId, label: cloneState.label });
      collector.emit({ type: "TowerMechanicTriggered", actionId, sourceId: altar.id, targetId: cloneId, mechanicId: "altar-summon" });
    }
  }

  // Only original commoner units clone, at most one per original per round; clones lack commoner-clone and cannot clone again.
  for (const commoner of [...battle.units].filter((unit) => (
    unit.isActive()
    && unit.hasTowerMechanic("commoner-clone")
    && unit.toState().cloneSourceId === undefined
  ))) {
    if (!hasFreeCloneCell(battle, commoner.side)) {
      continue;
    }
    const cloneId = nextTowerCloneId(battle, commoner.id);
    const sourceState = commoner.toState();
    const cloneState: UnitState = {
      ...sourceState,
      id: cloneId,
      label: sourceState.label,
      cloneSourceId: commoner.id,
      condition: "active",
      hp: sourceState.baseStats.maxHp,
      mp: sourceState.baseStats.maxMp,
      rage: 0,
      statuses: [],
      towerMechanics: (sourceState.towerMechanics ?? []).filter((mechanic) => mechanic !== "commoner-clone"),
      ...(sourceState.kind === "summon" ? { reviveRoundsRemaining: undefined } : {}),
    } as UnitState;
    battle.addUnit(createBattleUnit(cloneState, battle.mode));
    const actionId = `r${battle.round}-tower-clone-${commoner.id}`;
    collector.emit({ type: "SummonCreated", actionId, sourceId: commoner.id, targetId: cloneId, label: cloneState.label });
    collector.emit({
      type: "TowerMechanicTriggered",
      actionId,
      sourceId: commoner.id,
      targetId: cloneId,
      mechanicId: "commoner-clone",
    });
  }
}

/**
 * Zhenmo boss exclusive skills. All damage uses normal damage resolution (spell damage formula, group attack factor, guardian halving, absorption and crits as usual);
 * this only handles the observed target picks, hit counts, freezing, isolation, rest clearing and the Houtu Zhenjie chain.
 */
export function applyZhenmoBossSkill(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  skill: Extract<AbilityEffect, { kind: "zhenmoBossSkill" }>["skill"],
  targets: BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
  sourceAbility: AbilityDefinition | undefined,
): void {
  const source = battle.getUnit(sourceId);
  const foes = () => battle.unitsOn(oppositeSide(source.side)).filter(unit => canSelectEnemy(source, unit, sourceAbility));
  const roll = (targetId: UnitId, hitIndex: number) => readRoll(random, {
    round: battle.round, actionId, sourceId, targetId, checkId: "zhenmo.boss", hitIndex,
  });
  const between = (minimum: number, maximum: number, hitIndex: number) =>
    minimum + Math.floor(roll(sourceId, hitIndex) * (maximum - minimum + 1) / BASIS_POINTS);
  const pick = (pool: BattleUnit[], count: number, hitIndex: number) => pool
    .map(unit => ({ unit, order: roll(unit.id, hitIndex) }))
    .sort((left, right) => left.order - right.order || left.unit.id.localeCompare(right.unit.id))
    .slice(0, count).map(entry => entry.unit);
  const damage = (hitTargets: BattleUnit[], damageKind: "physical" | "magic", basePower: number, injuryBps?: number) => {
    if (hitTargets.length === 0 || !source.isActive()) return;
    applyEffect(battle, collector, actionId, sourceId, {
      kind: "damage", damageKind, basePower, ...(injuryBps === undefined ? {} : { injuryBps }),
    }, hitTargets, random, rules, sourceAbility);
  };
  const place = (target: BattleUnit, status: StatusInstance) => {
    target.applyStatusInstance(status);
    collector.emit({ type: "StatusApplied", actionId, sourceId, targetId: target.id, statusId: status.statusId,
      remainingRounds: status.remainingRounds });
  };
  switch (skill) {
    case "xikan": {
      // Observed: each cast hits 2 to 5 targets, 0 to 3 of them frozen for 2 rounds; the description says it randomly freezes 1 to 3.
      const hit = pick(foes(), between(2, 5, 0), 1);
      damage(hit, "magic", ZHENMO_BOSS_SPELL_POWER);
      for (const target of pick(hit.filter(unit => unit.isActive()), between(1, 3, 2), 3)) {
        place(target, { statusId: "formationFrozen", sourceId, remainingRounds: 2 });
      }
      return;
    }
    case "xunfeng":
      place(source, { statusId: "xunfengDomain", sourceId, remainingRounds: 99 });
      return;
    case "tianhuo":
      // Cast twice, 3 random targets each; Shenhuo Rantian burns for 5 rounds per its description, each tick caster level x 2 (WEGO setting).
      for (let cast = 0; cast < 2; cast++) {
        const hit = pick(foes(), 3, 10 + cast);
        damage(hit, "magic", ZHENMO_BOSS_SPELL_POWER);
        for (const target of hit.filter(unit => unit.isActive())) {
          applyStatus(battle, collector, actionId, sourceId, target, {
            kind: "status", statusId: "poison", remainingRounds: 5, amount: source.level * 2,
          }, random, rules, sourceAbility);
        }
      }
      return;
    case "houtu": {
      // Single-target physical at 100% damage rate, then a falling rock deals earth spell damage and 30% injury; on knockout it switches to the lowest HP-ratio target, at most 3 times. Then a normal attack follows.
      let target = targets.find(unit => unit.isTargetable()) ?? pick(foes(), 1, 20)[0];
      for (let cast = 0; cast < 3 && target !== undefined && source.isActive(); cast++) {
        damage([target], "physical", 0);
        if (target.isActive()) damage([target], "magic", ZHENMO_BOSS_SPELL_POWER, 3_000);
        if (target.isActive()) break;
        target = foes().sort((left, right) => left.hp / Math.max(1, left.baseStats.maxHp) - right.hp / Math.max(1, right.baseStats.maxHp)
          || left.id.localeCompare(right.id))[0];
      }
      const follow = pick(foes(), 1, 30)[0];
      if (follow !== undefined && source.isActive()) damage([follow], "physical", 0);
      return;
    }
    case "jiuxiao": {
      // Observed: 4 casts, 3 random targets each, repeats allowed; targets hit two or more times are isolated for 2 rounds.
      const hits = new Map<UnitId, number>();
      for (let cast = 0; cast < 4; cast++) {
        const hit = pick(foes(), 3, 40 + cast);
        damage(hit, "magic", ZHENMO_BOSS_SPELL_POWER);
        for (const unit of hit) hits.set(unit.id, (hits.get(unit.id) ?? 0) + 1);
      }
      for (const [unitId, count] of hits) {
        const unit = battle.getUnit(unitId);
        if (count >= 2 && unit.isActive()) {
          applyStatus(battle, collector, actionId, sourceId, unit,
            { kind: "status", statusId: "isolated", remainingRounds: 2 }, random, rules, sourceAbility);
        }
      }
      return;
    }
    case "nupo": {
      // Observed: after Nupo Jiuxiao's single-target spell damage, one normal attack follows in the same round.
      const target = targets.find(unit => unit.isTargetable()) ?? pick(foes(), 1, 50)[0];
      if (target === undefined) return;
      damage([target], "magic", ZHENMO_BOSS_SINGLE_POWER);
      const follow = target.isTargetable() ? target : pick(foes(), 1, 51)[0];
      if (follow !== undefined) damage([follow], "physical", 0);
      return;
    }
    case "tianhe": {
      for (const unit of battle.units) {
        emitStatusRemovals(collector, actionId, sourceId, unit.id,
          unit.removeStatuses(status => status.statusId === "resting" || status.statusId === "fatigued"));
      }
      damage(foes(), "magic", ZHENMO_BOSS_SPELL_POWER);
      return;
    }
  }
}

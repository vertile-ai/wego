import { Battle } from "../battle";
import { evaluateStarTalentSupport, isYoumingNetherStrikeAbilityId } from "../star-talent-support";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition, BattleEvent, StatusInstance } from "../types";
import { gainRage } from "./character-skills";
import type { EventCollector, RandomSource, StarTalentDamageEvent } from "./shared";
import { starTalentRoll } from "./star-talent-physical";
import { emitStarTalentStatusApplied } from "./star-talent-seal";
import { hasSupportStarTalentSkill } from "./star-talent-support";
import { applyStatus } from "./status";

/** Minimal status combination for mingwang star-talent support: the curse itself and terror-on-hit must keep the same source. */
function applyMingwangCursePair(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  source: BattleUnit,
  target: BattleUnit,
  remainingRounds: number,
  oncePerRoundChanceBps: number | undefined,
  sourceSkillId: string,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (!target.isTargetable()) return;
  applyStatus(
    battle,
    collector,
    actionId,
    source.id,
    target,
    { kind: "status", statusId: "deathTether", remainingRounds, sealResistanceBps: 2_500 },
    random,
    rules,
    undefined,
    sourceSkillId,
  );
  // The counter-terror lasts as long as the curse; when the curse is blocked, no counter-terror is left alone.
  const curse = target.statuses.find(status => status.statusId === "deathTether" && status.sourceSkillId === sourceSkillId);
  if (curse === undefined) return;
  const fear: Extract<StatusInstance, { statusId: "fearOnFirstHit" }> = {
    statusId: "fearOnFirstHit",
    sourceId: source.id,
    sourceSkillId,
    remainingRounds: curse.remainingRounds,
    chanceBps: oncePerRoundChanceBps ?? 3_500,
    triggeredThisRound: false,
    ...(oncePerRoundChanceBps === undefined ? {} : { oncePerRound: true }),
  };
  target.applyStatusInstance(fear);
  emitStarTalentStatusApplied(collector, actionId, source.id, target, fear);
}

function ownedActiveMingwangPets(battle: Battle, owner: BattleUnit): BattleUnit[] {
  return battle.units.filter((unit) => {
    const state = unit.toState();
    return unit.kind === "summon"
      && unit.isActive()
      && state.kind === "summon"
      && state.summonOwnerId === owner.id;
  });
}

function strongestMingwangPet(battle: Battle, owner: BattleUnit): BattleUnit | undefined {
  return ownedActiveMingwangPets(battle, owner).sort((left, right) => {
    const leftPoints = left.toState().attributePoints;
    const rightPoints = right.toState().attributePoints;
    const leftPrimary = Math.max(leftPoints?.strength ?? 0, leftPoints?.intellect ?? 0);
    const rightPrimary = Math.max(rightPoints?.strength ?? 0, rightPoints?.intellect ?? 0);
    return rightPrimary - leftPrimary || left.id.localeCompare(right.id);
  })[0];
}

function mingwangOwnerOf(battle: Battle, unit: BattleUnit): BattleUnit | undefined {
  const state = unit.toState();
  if (state.kind !== "summon" || state.summonOwnerId === undefined) return unit;
  return battle.findUnit(state.summonOwnerId);
}

export function applyMingwangPetCurseFromOwnerCurse(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  owner: BattleUnit,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (collector.events.some(event => (
    event.type === "ChanceRolled"
      && event.actionId === actionId
      && event.sourceId === owner.id
      && event.checkId === "star-talent.9521.pet-curse"
  ))) return;
  const pet = ownedActiveMingwangPets(battle, owner).sort((left, right) => left.id.localeCompare(right.id))[0];
  if (pet === undefined || !starTalentRoll(
    battle, collector, random, actionId, owner.id, pet.id, 9521, "pet-curse", 3_000,
  )) return;
  applyMingwangCursePair(
    battle, collector, actionId, owner, pet, 1, undefined,
    "star-talent.9521", random, rules,
  );
}

/** Mingwang 12021 and star burst: after a successful action, hands the same curse combination to the pet. */
export function applyStarTalentMingwangAfterAction(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  _targets: readonly BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const actorState = actor.toState();
  const supportRules = evaluateStarTalentSupport({
    actor: actorState,
    talentIds: actorState.starTalentIds,
    pageId: actorState.starTalentPageId,
    abilityId: ability.id,
  }).rules;
  const hasTalent = (nativeSkillId: number): boolean => supportRules.some(rule => rule.nativeSkillId === nativeSkillId);
  if (supportRules.length === 0) return;

  const gainedOwnCurse = collector.events.some(event => (
    event.type === "StatusApplied"
      && event.actionId === actionId
      && event.statusId === "deathTether"
      && event.targetId === actor.id
      && event.sourceId === actor.id
  ));
  if (gainedOwnCurse && hasTalent(9521)) {
    applyMingwangPetCurseFromOwnerCurse(battle, collector, actionId, actor, random, rules);
  }

  if (hasTalent(9552) && ability.tags.includes("rage")) {
    const action = collector.events.find((event): event is Extract<BattleEvent, { type: "ActionStarted" }> => (
      event.type === "ActionStarted" && event.actionId === actionId && event.actorId === actor.id
    ));
    const rageCost = action?.rageCost ?? 0;
    const refund = Math.min(20, Math.floor(rageCost * 2_000 / BASIS_POINTS));
    if (refund > 0) gainRage(collector, actor, actor.id, refund, actionId);
  }

  if (hasTalent(8151)
    && actor.activeStarBurst(battle.round) === "youming_difu/nether_king"
    && isYoumingNetherStrikeAbilityId(ability.id)) {
    const pet = strongestMingwangPet(battle, actor);
    if (pet !== undefined) {
      applyMingwangCursePair(
        battle, collector, actionId, actor, pet, 1, BASIS_POINTS,
        ability.id, random, rules,
      );
    }
  }
}

/** Mingwang chengguang 1: only after a hit actually exceeds the threshold, roll the 40% curse check. */
export function applyMingwangHeavyHitCurse(
  battle: Battle,
  collector: EventCollector,
  damage: StarTalentDamageEvent,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  if (damage.actionId === undefined || damage.amount <= 0) return;
  const target = battle.findUnit(damage.targetId);
  const source = battle.findUnit(damage.sourceId);
  if (target === undefined || source === undefined || !target.isActive()
    || source.side === target.side || !hasSupportStarTalentSkill(target, 9522)) return;
  const thresholdBps = battle.mode === "pve" ? 1_000 : 2_000;
  const actualDamage = Math.max(0, damage.hpBefore - damage.hpAfter);
  if (actualDamage * BASIS_POINTS <= target.baseStats.maxHp * thresholdBps) return;
  const actionId = damage.actionId;
  if (collector.events.some(event => (
    event.type === "ChanceRolled"
      && event.actionId === actionId
      && event.sourceId === target.id
      && event.targetId === target.id
      && event.checkId === "star-talent.9522.heavy-hit-curse"
  ))) return;
  if (!starTalentRoll(battle, collector, random, actionId, target.id, target.id, 9522, "heavy-hit-curse", 4_000)) return;
  applyMingwangCursePair(
    battle,
    collector,
    actionId,
    target,
    target,
    2,
    undefined,
    "star-talent.9522",
    random,
    rules,
  );
}

/** Mingwang zidian 2/3: consumed only once, at the round end matching the life siphon status. */
export function applyMingwangLifeSiphonEndEffects(
  battle: Battle,
  collector: EventCollector,
  target: BattleUnit,
  siphon: Extract<StatusInstance, { statusId: "lifeSiphon" }>,
  appliedThisRound: boolean,
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const siphonSource = battle.findUnit(siphon.sourceId);
  const owner = siphonSource === undefined ? undefined : mingwangOwnerOf(battle, siphonSource);
  if (owner === undefined) return;

  if (appliedThisRound && !target.isActive() && hasSupportStarTalentSkill(owner, 12025)) {
    applyStatus(
      battle,
      collector,
      `r${battle.round}-mingwang-life-siphon-defeat-${target.id}`,
      owner.id,
      target,
      { kind: "status", statusId: "feared", remainingRounds: 2 },
      random,
      rules,
      undefined,
      "star-talent.12025",
    );
  }

  if (!target.isActive() || !hasSupportStarTalentSkill(owner, 12082) || siphon.starTalentFearTriggered === true) return;
  const actionId = `r${battle.round}-mingwang-life-siphon-${target.id}`;
  // "Only once per life siphon status" includes failed checks; write the consumed marker before handling the terror status.
  const current = target.statuses.find((status): status is Extract<StatusInstance, { statusId: "lifeSiphon" }> => (
    status.statusId === "lifeSiphon" && status.sourceId === siphon.sourceId
  ));
  if (current === undefined) return;
  target.applyStatusInstance({ ...current, starTalentFearTriggered: true });
  if (!starTalentRoll(battle, collector, random, actionId, owner.id, target.id, 12082, "life-siphon-fear", 3_000)) return;
  applyStatus(
    battle,
    collector,
    actionId,
    owner.id,
    target,
    { kind: "status", statusId: "feared", remainingRounds: 2 },
    random,
    rules,
    undefined,
    "star-talent.12082",
  );
}

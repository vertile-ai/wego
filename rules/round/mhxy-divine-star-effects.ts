import type { Battle } from "../battle";
import { MHXY_STAR_TUNING, SWALLOW_DAMAGE_BPS, TAOTIE_EVOLUTIONS, type DivineNatureId } from "../mhxy-divine-star";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import type { AbilityId, RoundOrder, UnitId, UnitState } from "../types";
import { createBattleUnit, SummonUnit, type BattleUnit } from "../unit";
import { applyDamage } from "./damage";
import { applyHeal } from "./healing";
import { type DamageRequest, type EventCollector, type RandomSource, readRoll } from "./shared";
import { rollSummonChance } from "./summon-skill-effects";

export const hasNature = (unit: BattleUnit | undefined, nature: DivineNatureId): unit is SummonUnit =>
  unit instanceof SummonUnit && unit.starBattle?.nature === nature;

export const hasThirdStar = (unit: BattleUnit): boolean => unit instanceof SummonUnit && (unit.starBattle?.level ?? 0) >= 3;

const opposite = (side: BattleUnit["side"]) => side === "ours" ? "enemy" as const : "ours" as const;

/** A summon called in mid-battle starts acting the next round, and that round counts as its first round. */
const inFirstRound = (battle: Battle, unit: BattleUnit) => battle.round <= (unit.entryRound > 1 ? unit.entryRound + 1 : 1);

/** Lurking: every order in the first round becomes defend. */
export function lurkingOrder(battle: Battle, order: RoundOrder): RoundOrder {
  const actor = battle.findUnit(order.actorId);
  return hasNature(actor, "lurk") && inFirstRound(battle, actor) ? { actorId: order.actorId, abilityId: "defend" } : order;
}

/** Damage result adjustment from star upgrades and taotie, added to other summon result bonuses. */
export function starDamageBonusBps(battle: Battle, source: BattleUnit, target: BattleUnit, kind: DamageRequest["damageKind"]): number {
  if (source.side === target.side) return 0;
  let bonus = 0;
  if (kind === "physical") {
    if (source.hasSummonSkill("mighty-strength")) bonus += 500;
    if (target.hasSummonSkill("mighty-strength")) bonus -= 500;
  }
  if (source.kind === "hero" && battle.mode === "pve") {
    const pet = battle.units.find(unit => unit.summonOwnerId === source.id && unit.isActive() && hasNature(unit, "cheer"));
    if (pet instanceof SummonUnit) bonus += pet.starBattle?.cheerBps ?? 0;
  }
  if (!(source instanceof SummonUnit) || !source.starBattle) return bonus;
  if (source.starBattle.swallowedOwnerId) bonus += SWALLOW_DAMAGE_BPS;
  if (hasNature(source, "lone") && battle.unitsOn(source.side).filter(unit => unit.kind === "hero").length === 1) bonus += 500;
  if (hasNature(source, "vanguard")) bonus += inFirstRound(battle, source) ? 1_000 : -1_500;
  if (hasNature(source, "lurk") && !inFirstRound(battle, source)) bonus += 800;
  return bonus;
}

/** Pierce: ignores 5% of defense, capped at one tenth of the unit's own damage or magic damage. */
export function pierceDefenseIgnoreBps(source: BattleUnit, attack: number, defense: number | undefined): number {
  if (!hasNature(source, "pierce") || !defense || defense <= 0) return 0;
  return Math.min(500, Math.floor(attack * 0.1 * BASIS_POINTS / defense));
}

/** Accord: +10% critical chance against the first target the owner attacks this round. */
export function accordCriticalBps(collector: EventCollector, source: BattleUnit, target: BattleUnit): number {
  if (!hasNature(source, "accord") || source.side === target.side) return 0;
  const first = collector.events.find(event => event.type === "TargetsSelected" && event.actorId === source.summonOwnerId
    && event.targetIds.length > 0 && !event.targetIds[0]!.startsWith(source.side + "-"));
  return first?.type === "TargetsSelected" && first.targetIds[0] === target.id ? 1_000 : 0;
}

/** Riposte: 5% chance against monsters to dodge an attack and counter at once; returns whether it dodged. */
export function resolveRiposte(battle: Battle, collector: EventCollector, request: DamageRequest, source: BattleUnit, target: BattleUnit,
  random: RandomSource, rules: CombatRulesConfig): boolean {
  if (battle.mode !== "pve" || source.side === target.side || !hasNature(target, "riposte")
    || !rollSummonChance(battle, collector, random, request.actionId, target.id, source.id, "star.riposte", 500, request.hitIndex)) return false;
  collector.emit({ type: "DamageEvaded", actionId: request.actionId, sourceId: source.id, targetId: target.id,
    damageKind: request.damageKind, trigger: request.trigger, hitIndex: request.hitIndex, probabilityBps: 500 });
  if (target.isActive() && source.isTargetable()) {
    applyDamage(battle, collector, { actionId: request.actionId, sourceId: target.id, targetId: source.id, damageKind: "physical",
      basePower: 0, targetCount: 1, trigger: "counterattack" }, random, rules);
  }
  return true;
}

/** Recoil: once per action, restores level x 0.5; does not apply when the unit has any lifesteal skill. */
export function resolveRecoil(battle: Battle, collector: EventCollector, request: DamageRequest, source: BattleUnit, target: BattleUnit,
  damage: number, random: RandomSource, rules: CombatRulesConfig): void {
  if (damage <= 0 || !request.actionId || source.side === target.side || !source.isActive() || !hasNature(source, "recoil")
    || source.recoilActionId === request.actionId
    || ["lifesteal", "advanced-lifesteal", "mhxy-super-lifesteal"].some(id => source.hasSummonSkill(id))) return;
  source.recoilActionId = request.actionId;
  applyHeal(battle, collector, request.actionId, source.id, source, Math.floor(source.level * 0.5), rules, 0, random);
}

/** Conceal: when a monster picks a summon with conceal, it has a chance to switch to another attackable target. */
export function concealedOrder(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, order: RoundOrder, random: RandomSource): RoundOrder {
  const requestedId = order.targetIds?.[0];
  const requested = requestedId === undefined ? undefined : battle.findUnit(requestedId);
  if (battle.mode !== "pve" || !requested || requested.side === actor.side || !hasNature(requested, "conceal")) return order;
  const others = battle.unitsOn(requested.side).filter(unit => unit !== requested && unit.isTargetable() && !unit.hasStatus("stealthed"));
  if (others.length === 0 || !rollSummonChance(battle, collector, random, actionId, requested.id, actor.id,
    "star.conceal", MHXY_STAR_TUNING.concealRedirectBps)) return order;
  const roll = readRoll(random, { round: battle.round, actionId, sourceId: requested.id, targetId: actor.id, checkId: "star.conceal-target" });
  const replacement = others[Math.floor(roll * others.length / BASIS_POINTS)]!;
  collector.emit({ type: "TargetRedirected", actionId, actorId: actor.id, requestedTargetId: requested.id,
    forcedTargetId: replacement.id, reason: "nature-conceal" });
  return { ...order, targetIds: [replacement.id, ...order.targetIds!.slice(1).filter(id => id !== replacement.id)] };
}

/** Raid: when the summon's speed at battle start is higher than every enemy's, 3% chance of one extra normal attack. */
export function raidOrders(battle: Battle, collector: EventCollector, random: RandomSource): RoundOrder[] {
  if (battle.round !== 1) return [];
  return battle.units.flatMap((unit): RoundOrder[] => {
    if (!hasNature(unit, "raid") || !unit.isActive()) return [];
    const enemies = battle.unitsOn(opposite(unit.side)).filter(enemy => enemy.isActive());
    const targets = enemies.filter(enemy => enemy.isTargetable() && !enemy.hasStatus("stealthed"));
    const speed = unit.effectiveStats().speed;
    if (targets.length === 0 || enemies.some(enemy => enemy.effectiveStats().speed >= speed)
      || !rollSummonChance(battle, collector, random, "r1-start", unit.id, unit.id, "star.raid", 300)) return [];
    const roll = readRoll(random, { round: 1, actionId: "r1-start", sourceId: unit.id, targetId: unit.id, checkId: "star.raid-target" });
    return [{ actorId: unit.id, abilityId: "basicAttack", targetIds: [targets[Math.floor(roll * targets.length / BASIS_POINTS)]!.id] }];
  });
}

/** On entry: cheer fixes this battle's damage bonus; a three-star taotie gains whale swallow directly. */
export function applyStarEntry(battle: Battle, collector: EventCollector, actionId: string, unit: BattleUnit, random: RandomSource): void {
  if (!(unit instanceof SummonUnit) || !unit.starBattle || !unit.isActive()) return;
  if (hasNature(unit, "cheer") && unit.starBattle.cheerBps === undefined) {
    const roll = readRoll(random, { round: battle.round, actionId, sourceId: unit.id, targetId: unit.id, checkId: "star.cheer" });
    const { cheerMinBps, cheerMaxBps } = MHXY_STAR_TUNING;
    unit.starBattle.cheerBps = cheerMinBps + Math.floor(roll * (cheerMaxBps - cheerMinBps + 1) / BASIS_POINTS);
  }
  if (unit.starBattle.level >= 3 && unit.hasSummonSkill("law-of-jungle")) {
    unit.gainSkills(["swallow"], []);
    swallowOwner(battle, collector, actionId, unit);
  }
}

const canEvolve = (unit: BattleUnit): unit is SummonUnit => unit instanceof SummonUnit && unit.isActive() && unit.starBattle !== undefined
  && unit.hasSummonSkill("natural-selection") && (unit.starBattle.evolution ?? 0) < TAOTIE_EVOLUTIONS.length;

function evolve(battle: Battle, collector: EventCollector, actionId: string, unit: SummonUnit, reason: "round-end" | "knockout" | "law-of-jungle"): void {
  const stage = (unit.starBattle!.evolution ?? 0) + 1;
  const form = TAOTIE_EVOLUTIONS[stage - 1]!;
  unit.starBattle!.evolution = stage;
  unit.gainSkills(form.skillIds, form.abilityIds as readonly AbilityId[]);
  unit.setModelId(form.modelId);
  collector.emit({ type: "SummonEvolved", actionId, targetId: unit.id, stage, modelId: form.modelId, reason });
  if (unit.hasSummonSkill("swallow")) swallowOwner(battle, collector, actionId, unit);
}

/** Whale swallow: the owner goes into the belly, cannot act or be targeted until the taotie leaves the field, and the taotie gains a shield based on the owner's max HP. */
function swallowOwner(battle: Battle, collector: EventCollector, actionId: string, unit: SummonUnit): void {
  const owner = unit.summonOwnerId ? battle.findUnit(unit.summonOwnerId) : undefined;
  if (unit.starBattle!.swallowedOwnerId || owner?.kind !== "hero" || !owner.isTargetable()) return;
  unit.starBattle!.swallowedOwnerId = owner.id;
  owner.setUntargetable(true);
  collector.emit({ type: "OwnerSwallowed", actionId, sourceId: unit.id, targetId: owner.id });
  const shield = { statusId: "shield", sourceId: unit.id, sourceSkillId: "swallow", remainingRounds: MHXY_STAR_TUNING.swallowShieldRounds,
    amount: Math.floor(owner.baseStats.maxHp * MHXY_STAR_TUNING.swallowShieldBps / BASIS_POINTS) } as const;
  unit.applyStatusInstance(shield);
  collector.emit({ type: "StatusApplied", actionId, targetId: unit.id, ...shield });
}

export function isSwallowed(battle: Battle, owner: BattleUnit): boolean {
  return owner.kind === "hero" && battle.units.some(unit => unit instanceof SummonUnit && unit.starBattle?.swallowedOwnerId === owner.id);
}

/** After the taotie is knocked away, becomes a ghost, or flees, the owner returns to the field. */
export function releaseSwallowedOwners(battle: Battle, collector: EventCollector, actionId: string): void {
  for (const unit of battle.units) {
    if (!(unit instanceof SummonUnit) || !unit.starBattle?.swallowedOwnerId || unit.isActive()) continue;
    const ownerId = unit.starBattle.swallowedOwnerId;
    delete unit.starBattle.swallowedOwnerId;
    battle.findUnit(ownerId)?.setUntargetable(false);
    collector.emit({ type: "OwnerSwallowed", actionId, sourceId: unit.id, targetId: ownerId, released: true });
  }
}

/** Natural selection and survival of the fittest: resolved after an enemy unit is truly knocked out (not saved by divine protection or similar). */
export function resolveStarKnockout(battle: Battle, collector: EventCollector, actionId: string, source: BattleUnit, target: BattleUnit, random: RandomSource): void {
  if (source.side === target.side || target.kind === "system" || target.isActive()) return;
  if (canEvolve(source)) evolve(battle, collector, actionId, source, "knockout");
  for (const ally of battle.unitsOn(source.side)) {
    if (ally === source || !ally.hasSummonSkill("law-of-jungle") || !canEvolve(ally)) continue;
    const chance = MHXY_STAR_TUNING.jungleBps[ally.starBattle!.level >= 3 ? 3 : 2];
    if (rollSummonChance(battle, collector, random, actionId, ally.id, target.id, "star.jungle", chance)) {
      evolve(battle, collector, actionId, ally, "law-of-jungle");
    }
  }
}

/** Natural selection: chance to evolve at the end of each round. */
export function resolveStarRoundEnd(battle: Battle, collector: EventCollector, random: RandomSource): void {
  const actionId = `r${battle.round}-star-end`;
  for (const unit of [...battle.units].sort((left, right) => left.id.localeCompare(right.id))) {
    if (canEvolve(unit) && rollSummonChance(battle, collector, random, actionId, unit.id, unit.id, "star.evolve", MHXY_STAR_TUNING.evolveRoundEndBps)) {
      evolve(battle, collector, actionId, unit, "round-end");
    }
  }
}

/**
 * Relief: in monster battles, when the current summon is knocked away, a divine beast with relief
 * waiting off the field has a chance to enter directly, with max HP reduced by 30%.
 * `from` is the event index at the start of this action; returns the unit that entered, and the
 * caller applies its entry effects.
 */
export function resolveRelief(battle: Battle, collector: EventCollector, actionId: string, from: number,
  reserves: Readonly<Record<UnitId, UnitState>> | undefined, random: RandomSource): UnitState[] {
  if (battle.mode !== "pve" || !reserves) return [];
  return collector.events.slice(from).flatMap((event): UnitState[] => {
    if (event.type !== "SummonExited") return [];
    const fallen = battle.findUnit(event.targetId);
    const owner = fallen?.summonOwnerId ? battle.findUnit(fallen.summonOwnerId) : undefined;
    const reserve = owner && reserves[owner.id];
    if (!fallen || fallen.isActive() || !owner?.isActive() || reserve?.kind !== "summon"
      || !rollSummonChance(battle, collector, random, actionId, reserve.id, owner.id, "star.relief",
        fallen.hasTrait("summon.divineBeast") ? BASIS_POINTS : 5_000)) return [];
    const maxHp = Math.floor(reserve.baseStats.maxHp * 0.7);
    const entrant: UnitState = { ...reserve, hp: Math.min(reserve.hp, maxHp), baseStats: { ...reserve.baseStats, maxHp } };
    battle.replaceSummon(createBattleUnit(entrant, battle.mode));
    collector.emit({ type: "SummonCreated", actionId, sourceId: owner.id, targetId: entrant.id, label: entrant.label });
    return [entrant];
  });
}

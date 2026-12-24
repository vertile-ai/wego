import { abilities } from "./abilities";
import { canPayAbilityCost } from "./ability-availability";
import { abilityDamageKind, bypassesMagicImmunity, canChoose, estimatedPower, estimateStrikes, flattenEffects, healthRatio, immuneTo, isDamaging, type DamageKind } from "./ai-core";
import { calculateDamage, type StrikeScale } from "./rules";
import { isSealTypeStatusId, sameSkill, skillStatusAlreadyPresent } from "./round/status";
import { abilityInsight, type AbilityInsight } from "./ability-insight";
import { statusIsNegative, statusIsPositive } from "./status-classes";
import { meetsAbilitySkillLevel, skillCurveScale, statusRoundsAtSkillLevel, unitSkillLevel } from "./skill-level";
import type { AbilityDefinition, AbilityEffect, BattleEvent, BattleState, SideId, UnitId, UnitState } from "./types";

/**
 * Value estimate for ally buffs, healing, and heal-over-time, all converted into "HP equivalent":
 * attack and damage buffs count the extra damage the beneficiary deals, defense and damage
 * reduction count the HP not lost, and healing and heal-over-time count only the non-overflowing
 * part. Everything uses deterministic formulas, with no randomness.
 *
 * score = sum over beneficiaries (value per round x beneficial rounds e_b); defensive effects and healing are also multiplied by the crisis factor c.
 * - remaining rounds R = total remaining enemy HP / our expected damage per round on the focus target, capped at 30;
 * - beneficial rounds e_b = min(R, duration - 1 + (beneficiary slower than caster ? 1 : 0)): statuses tick down at round end, so someone who already acted this round gets nothing this round;
 * - crisis c = clamp(1 + 4 x our heroes' damage taken per round / our heroes' total max HP + (lowest hero below 50% ? 0.5 : 0), 1, 3).
 * Attack buffs only count the damage kind that can hurt the current focus target (0 if immune);
 * defense and damage reduction use the physical and magic damage the beneficiary recently took, separately.
 */
export interface SupportContext {
  side: SideId;
  /** Total max HP of our heroes on the field. */
  teamHp: number;
  remainingRounds: number;
  crisis: number;
  focus?: UnitState;
  /** Each of our units' expected damage per round on the focus target, split into physical and magic (only kinds that can hurt it). */
  output: Map<UnitId, Partial<Record<"physical" | "magic", Output>>>;
  /** Damage each of our units takes per round. */
  incoming: Map<UnitId, Incoming>;
  enemyAttack: Record<"physical" | "magic", number>;
  enemyLevel: number;
  /** Our expected total damage per round on the focus target. */
  teamOutput: number;
  /** Total damage our whole side takes per round. */
  teamIncoming: number;
  /** Whether damage taken comes from recent battle records (true) or is estimated from enemy stats at the start (false). */
  recorded: boolean;
  /** Healing each of our units already gets per round from our other healing (from records when available, otherwise estimated from support healing skills at the start). */
  healIn: Map<UnitId, number>;
}

interface Output { damage: number; basePower: number; attack: number; defense: number; level: number }
interface Incoming { physical: number; magic: number; other: number }

/** Estimate result: heal is effective healing (crisis applied), buff is buff value (crisis applied to defensive parts). */
export interface SupportValue {
  value: number; heal: number; buff: number; note?: string;
  /** Effect kinds read from the resolution simulation, so the behavior tree can treat it as revive, unseal, dispel, or heal. */
  effects?: SupportEffects;
}

export interface SupportEffects { revive?: boolean; unseal?: boolean; cleanse?: boolean; heal?: boolean }

const STANDARD_POWER = 300;
const MAX_REMAINING_ROUNDS = 30;
const HP_BPS = 10_000;

/** Estimates the average damage one target takes using the real damage formula with the actor's stats and target defense; damage whose power cannot be read (fixed damage and similar) uses the skill table estimate. */
export function expectedDamagePerTarget(actor: UnitState, ability: AbilityDefinition, targets: UnitState[]): number {
  if (targets.length === 0) return 0;
  const hit = (kind: "physical" | "magic", basePower: number, scale?: StrikeScale) => targets.reduce((sum, target) => sum + calculateDamage({
    strike: scale, kind, basePower, level: actor.level,
    abilityId: ability.id, skillLevel: unitSkillLevel(actor, ability.id), panelPhysicalAttack: actor.baseStats.physicalAttack,
    targetCount: ability.ignoresGroupAttackRule ? 1 : targets.length,
    attack: kind === "physical" ? actor.baseStats.physicalAttack : actor.baseStats.magicAttack,
    defense: kind === "physical" ? target.baseStats.physicalDefense : target.baseStats.magicDefense,
  }).damageForce, 0) / targets.length;
  return flattenEffects(ability.effect).reduce((sum, part) => {
    if (part.kind === "damage" && (part.damageKind === "physical" || part.damageKind === "magic")) return sum + hit(part.damageKind, part.basePower);
    if (part.kind === "multiDamage" && (part.damageKind === "physical" || part.damageKind === "magic")) return sum + estimateStrikes(actor, ability, part, hit);
    if (part.kind === "twoStageDamage" && (part.damageKind === "physical" || part.damageKind === "magic")) {
      return sum + hit(part.damageKind, part.firstBasePower) + hit(part.damageKind, part.secondBasePower);
    }
    return sum + estimatedPower(part) * 10;
  }, 0);
}

function mainBasePower(ability: AbilityDefinition): number {
  for (const part of flattenEffects(ability.effect)) {
    if ((part.kind === "damage" || part.kind === "multiDamage") && part.basePower !== undefined) return part.basePower;
    if (part.kind === "twoStageDamage") return part.firstBasePower;
  }
  return STANDARD_POWER;
}

/** Damage this unit can deal per round on the focus target: for each damage kind, the strongest usable skill; kinds the target is immune to are skipped. */
function unitOutput(unit: UnitState, focus: UnitState | undefined, state: BattleState): Partial<Record<"physical" | "magic", Output>> {
  const result: Partial<Record<"physical" | "magic", Output>> = {};
  if (!focus || unit.condition !== "active") return result;
  const ids = [...new Set([...(unit.kind === "system" ? [] : unit.abilityIds ?? []), ...(unit.kind === "summon" ? ["basicAttack"] : [])])];
  for (const id of ids) {
    const ability = abilities[id];
    if (!ability || ability.targetSide !== "enemy" || !isDamaging(ability) || !meetsAbilitySkillLevel(ability, unit)
      || !canChoose(unit, ability) || !canPayAbilityCost(unit, ability, state)) continue;
    const kind = abilityDamageKind(ability);
    if (kind !== "physical" && kind !== "magic") continue;
    if (immuneTo(focus, kind) && !(kind === "magic" && bypassesMagicImmunity(ability))) continue;
    const damage = expectedDamagePerTarget(unit, ability, [focus]);
    if (damage > (result[kind]?.damage ?? 0)) {
      result[kind] = { damage, basePower: mainBasePower(ability), level: unit.level ?? 119,
        attack: kind === "physical" ? unit.baseStats.physicalAttack : unit.baseStats.magicAttack,
        defense: kind === "physical" ? focus.baseStats.physicalDefense : focus.baseStats.magicDefense };
    }
  }
  return result;
}

function emptyIncoming(): Incoming { return { physical: 0, magic: 0, other: 0 }; }

/** Shared team valuation context, computed once per round of planning. events are recent battle events (may be empty: at the start, damage taken is estimated from enemy threat). */
export function supportContext(state: BattleState, side: SideId, focusId: UnitId | undefined, events?: readonly BattleEvent[]): SupportContext {
  const ours = Object.values(state.units).filter((unit) => unit.side === side && unit.condition === "active");
  const heroes = ours.filter((unit) => unit.kind === "hero");
  const enemies = Object.values(state.units).filter((unit) => unit.side !== side && unit.condition === "active");
  const focus = focusId === undefined ? undefined : state.units[focusId];
  const output = new Map(ours.map((unit) => [unit.id, unitOutput(unit, focus?.condition === "active" ? focus : undefined, state)]));
  const perRound = [...output.values()].reduce((sum, entry) => sum + Math.max(entry.physical?.damage ?? 0, entry.magic?.damage ?? 0), 0);
  const enemyHp = enemies.reduce((sum, unit) => sum + unit.hp, 0);
  const remainingRounds = Math.min(MAX_REMAINING_ROUNDS, enemyHp / Math.max(1, perRound));

  const incoming = new Map<UnitId, Incoming>(ours.map((unit) => [unit.id, emptyIncoming()]));
  const window = (events ?? []).filter((event): event is Extract<BattleEvent, { type: "DamageApplied" }> => event.type === "DamageApplied"
    && event.round >= state.round - 2 && event.round < state.round);
  const rounds = new Set(window.map((event) => event.round)).size;
  if (rounds > 0) {
    for (const event of window) {
      const entry = incoming.get(event.targetId);
      const source = state.units[event.sourceId];
      if (!entry || !source || source.side === side) continue;
      const amount = Math.max(0, event.hpBefore - event.hpAfter) / rounds;
      if (event.damageKind === "physical") entry.physical += amount;
      else if (event.damageKind === "magic") entry.magic += amount;
      else entry.other += amount;
    }
  } else if (ours.length > 0) {
    // No battle records yet: each enemy hits once at standard power, using the higher of physical and magic attack, spread over our units on the field.
    for (const enemy of enemies) {
      const kind = enemy.baseStats.physicalAttack >= enemy.baseStats.magicAttack ? "physical" : "magic";
      for (const unit of ours) {
        incoming.get(unit.id)![kind] += calculateDamage({ kind, basePower: STANDARD_POWER, level: enemy.level ?? 119,
          attack: kind === "physical" ? enemy.baseStats.physicalAttack : enemy.baseStats.magicAttack,
          defense: kind === "physical" ? unit.baseStats.physicalDefense : unit.baseStats.magicDefense }).damageForce / ours.length;
      }
    }
  }
  const teamIncoming = [...incoming.values()].reduce((sum, entry) => sum + entry.physical + entry.magic + entry.other, 0);
  const healIn = new Map<UnitId, number>(ours.map((unit) => [unit.id, 0]));
  const heals = (events ?? []).filter((event): event is Extract<BattleEvent, { type: "HealApplied" }> => event.type === "HealApplied"
    && event.round >= state.round - 2 && event.round < state.round && state.units[event.sourceId]?.side === side);
  if (rounds > 0) {
    for (const event of heals) {
      if (healIn.has(event.targetId)) healIn.set(event.targetId, healIn.get(event.targetId)! + Math.max(0, event.hpAfter - event.hpBefore) / rounds);
    }
  } else {
    // No healing records at the start: estimate how much our supports can heal per round at most, spread by each unit's share of damage taken, with the total capped at damage taken.
    const capacity = Math.min(teamIncoming, heroes.filter((unit) => unit.role === "support")
      .reduce((sum, unit) => sum + healCapacity(unit, ours, state), 0));
    for (const unit of ours) {
      const entry = incoming.get(unit.id)!;
      healIn.set(unit.id, teamIncoming <= 0 ? 0 : capacity * (entry.physical + entry.magic + entry.other) / teamIncoming);
    }
  }
  const teamHp = heroes.reduce((sum, unit) => sum + unit.baseStats.maxHp, 0);
  const heroIncoming = heroes.reduce((sum, unit) => {
    const entry = incoming.get(unit.id)!;
    return sum + entry.physical + entry.magic + entry.other;
  }, 0);
  const lowest = Math.min(1, ...heroes.map(healthRatio));
  const crisis = Math.min(3, Math.max(1, 1 + 4 * heroIncoming / Math.max(1, teamHp) + (lowest < 0.5 ? 0.5 : 0)));
  const average = (kind: "physical" | "magic") => enemies.length === 0 ? 0
    : enemies.reduce((sum, unit) => sum + (kind === "physical" ? unit.baseStats.physicalAttack : unit.baseStats.magicAttack), 0) / enemies.length;
  return {
    side, teamHp, remainingRounds, crisis, focus, output, incoming,
    enemyAttack: { physical: average("physical"), magic: average("magic") },
    enemyLevel: enemies[0]?.level ?? 119,
    teamOutput: perRound,
    teamIncoming,
    recorded: rounds > 0,
    healIn,
  };
}

/** The most one support can heal per round: among usable healing skills, the highest single-target heal x target count. */
function healCapacity(unit: UnitState, ours: UnitState[], state: BattleState): number {
  if (unit.kind !== "hero") return 0;
  const averageHp = ours.reduce((sum, entry) => sum + entry.baseStats.maxHp, 0) / Math.max(1, ours.length);
  let best = 0;
  for (const id of unit.abilityIds ?? []) {
    const ability = abilities[id];
    if (!ability || ability.targetSide !== "ally" || ability.tags.includes("rage") || !meetsAbilitySkillLevel(ability, unit)
      || !canPayAbilityCost(unit, ability, state)) continue;
    const level = unitSkillLevel(unit, ability.id);
    const perTarget = flattenEffects(ability.effect).reduce((sum, effect) => effect.kind !== "heal" ? sum
      : sum + (effect.amount > 0 ? (ability.sectId ? skillCurveScale(effect.amount, level) : effect.amount) : 0)
        + averageHp * ((effect as { maxHpBps?: number }).maxHpBps ?? 0) / HP_BPS, 0);
    const targets = Math.min(ours.length, ability.targetsBySkillLevel
      ? ability.targetsBySkillLevel.reduce((most, row) => level >= row.skillLevel ? Math.max(most, row.targets) : most, 1)
      : ability.maximumTargets);
    best = Math.max(best, perTarget * targets);
  }
  return best;
}

function missing(unit: UnitState): number {
  return Math.max(0, unit.baseStats.maxHp - (unit.injury ?? 0) - unit.hp);
}

function incomingTotal(context: SupportContext, unit: UnitState): number {
  const entry = context.incoming.get(unit.id) ?? emptyIncoming();
  return entry.physical + entry.magic + entry.other;
}

/** Urgency of direct healing: the more endangered the unit, the more this heal is worth. */
function danger(unit: UnitState): number {
  const ratio = healthRatio(unit);
  return ratio <= 0.32 ? 3 : ratio <= 0.48 ? 2 : ratio <= 0.6 ? 1.5 : 1;
}

/**
 * Effective amount of n heal-over-time ticks: each tick is capped at the HP missing at that time.
 * Missing then = missing now + (damage taken per round - our other healing per round) x tick
 * number - already healed by earlier ticks. Damage our other healing already covers would make
 * heal-over-time overflow. Without damage records at the start, only the current missing HP counts.
 */
function hot(context: SupportContext, unit: UnitState, tick: number, ticks: number): number {
  // Without damage records we do not know who the damage will land on (the estimate is an even spread), so heal-over-time only counts HP missing now, rather than treating damage not yet taken as HP to restore.
  const net = context.recorded ? Math.max(0, incomingTotal(context, unit) - (context.healIn.get(unit.id) ?? 0)) : 0;
  let total = 0;
  for (let t = 1; t <= Math.min(ticks, Math.ceil(context.remainingRounds)); t += 1) {
    total += Math.max(0, Math.min(tick, missing(unit) + net * t - total));
  }
  return total;
}

function rounds(context: SupportContext, actor: UnitState, ability: AbilityDefinition, unit: UnitState, duration: number): number {
  const casterSpeed = actor.baseStats.speed * (ability.actionSpeedMultiplierBps ?? HP_BPS) / HP_BPS;
  const later = unit.id !== actor.id && unit.baseStats.speed < casterSpeed ? 1 : 0;
  return Math.max(0, Math.min(context.remainingRounds, duration - 1 + later));
}

/** Extra damage of this kind per round after adding amount attack. */
function attackGain(context: SupportContext, unit: UnitState, kind: "physical" | "magic", amount: number): number {
  const entry = context.output.get(unit.id)?.[kind];
  if (!entry || amount <= 0) return 0;
  const base = calculateDamage({ kind, basePower: entry.basePower, level: entry.level, attack: entry.attack, defense: entry.defense }).damageForce;
  const up = calculateDamage({ kind, basePower: entry.basePower, level: entry.level, attack: entry.attack + amount, defense: entry.defense }).damageForce;
  // Converted as extra damage per hit x the skill's hit count; the ratio distorts when base damage is very low, so the gain is capped at the original damage of one round.
  const hits = Math.min(10, entry.damage / Math.max(1, base));
  return Math.max(0, Math.min(entry.damage, (up - base) * hits));
}

function damageOf(context: SupportContext, unit: UnitState, kind?: "physical" | "magic"): number {
  const entry = context.output.get(unit.id);
  if (!entry) return 0;
  return kind === undefined ? (entry.physical?.damage ?? 0) + (entry.magic?.damage ?? 0) : entry[kind]?.damage ?? 0;
}

/** Damage of this kind avoided per round after adding amount defense. */
function defenseGain(context: SupportContext, unit: UnitState, kind: "physical" | "magic", amount: number): number {
  const taken = context.incoming.get(unit.id)?.[kind] ?? 0;
  if (taken <= 0 || amount <= 0) return 0;
  const defense = kind === "physical" ? unit.baseStats.physicalDefense : unit.baseStats.magicDefense;
  const at = (value: number) => calculateDamage({ kind, basePower: STANDARD_POWER, level: context.enemyLevel,
    attack: context.enemyAttack[kind], defense: value }).damageForce;
  const base = at(defense);
  return base <= 0 ? 0 : taken * Math.max(0, 1 - at(defense + amount) / base);
}

/** The target already has this status from the same skill: reapplying fails, even on the last round, because it only expires at round end. No gain. */
function fresh(unit: UnitState, statusId: string, ability: AbilityDefinition): boolean {
  return !unit.statuses.some((status) => status.statusId === statusId
    && (status.sourceSkillId === undefined || sameSkill(status.sourceSkillId, ability.id)));
}

const WUZHUANG = "zhenyuan_wuzhuang";

function swordIntent(unit: UnitState): boolean {
  return unit.kind === "hero" && unit.sectId === WUZHUANG && unit.pathId === "sword_intent";
}

function starTalents(unit: UnitState): number[] {
  return (unit as { starTalentIds?: number[] }).starTalentIds ?? [];
}

/** Value of one status effect for one beneficiary: [healing, offense, defense], none with crisis applied. undefined means the status cannot be read. */
function statusValue(context: SupportContext, actor: UnitState, ability: AbilityDefinition, effect: Extract<AbilityEffect, { kind: "status" }>, unit: UnitState): [number, number, number] | undefined {
  const e = effect as Record<string, unknown> & { statusId: string; remainingRounds: number };
  const n = (key: string) => typeof e[key] === "number" ? e[key] as number : 0;
  const duration = statusRoundsAtSkillLevel(effect, unitSkillLevel(actor, ability.id));
  if (!fresh(unit, e.statusId, ability)) return [0, 0, 0];
  const r = rounds(context, actor, ability, unit, duration);
  switch (e.statusId) {
    case "regeneration":
      return [hot(context, unit, n("amount"), duration), 0, 0];
    case "attackUp": {
      const scope = (e.attackScope as string | undefined) ?? "both";
      const physical = scope === "magic" ? 0 : attackGain(context, unit, "physical", n("amount") + Math.floor(unit.baseStats.physicalAttack * n("amountBps") / HP_BPS));
      const magic = scope === "physical" ? 0 : attackGain(context, unit, "magic", n("amount") + Math.floor(unit.baseStats.magicAttack * n("amountBps") / HP_BPS));
      return [0, (physical + magic) * r, 0];
    }
    case "setDamageBoost":
    case "danceFormation":
    case "petCommand": {
      if (e.statusId === "petCommand" && unit.kind !== "summon") return [0, 0, 0];
      const kind = e.damageKind === "physical" || e.damageKind === "magic" ? e.damageKind : undefined;
      return [0, damageOf(context, unit, kind) * n("damageBonusBps") / HP_BPS * r, 0];
    }
    case "defenseUp": {
      const scope = (e.defenseScope as string | undefined) ?? "both";
      const gain = (kind: "physical" | "magic") => defenseGain(context, unit, kind, n("amount")
        + Math.floor((kind === "physical" ? unit.baseStats.physicalDefense : unit.baseStats.magicDefense) * n("amountBps") / HP_BPS));
      return [0, 0, ((scope === "magic" ? 0 : gain("physical")) + (scope === "physical" ? 0 : gain("magic"))) * r];
    }
    case "damageReduction": {
      const taken = context.incoming.get(unit.id) ?? emptyIncoming();
      const kind = e.damageKind as DamageKind | undefined;
      const base = kind === "physical" ? taken.physical : kind === "magic" ? taken.magic : taken.physical + taken.magic;
      return [0, 0, base * Math.min(1, n("amountBps") / HP_BPS) * r];
    }
    case "dodgeBoost": {
      const taken = context.incoming.get(unit.id) ?? emptyIncoming();
      return [0, 0, (e.physicalOnly === true ? taken.physical : taken.physical + taken.magic) * Math.min(1, n("amountBps") / HP_BPS) * r];
    }
    default:
      return undefined;
  }
}

/** Life breath: effective healing of 5% max HP x 3 ticks, plus wuzhuang synergies (sword intent zidian 2, chengguang 2, sword intent stack attack, qiankun biyou 2). */
function lifeBreathValue(context: SupportContext, state: BattleState, actor: UnitState, unit: UnitState): [number, number, number] {
  const heal = hot(context, unit, Math.max(1, Math.floor(unit.baseStats.maxHp * 0.05)), 3);
  const lacking = !unit.statuses.some((status) => status.statusId === "lifeBreath");
  const span = Math.min(3, context.remainingRounds);
  let offense = 0;
  let defense = 0;
  for (const hero of Object.values(state.units)) {
    if (hero.side !== actor.side || hero.condition !== "active" || hero.kind !== "hero" || hero.sectId !== WUZHUANG) continue;
    const talents = starTalents(hero);
    if (swordIntent(hero)) {
      // Zidian 2: chuanyunzhan damage +3% per ally carrying life breath.
      if (lacking && talents.includes(9261)) offense += damageOf(context, hero, "physical") * 0.03 * span;
      // Chengguang 2 and biyou 3: chuanyunzhan attack + level when the unit itself carries life breath.
      if (lacking && hero.id === unit.id && (talents.includes(9255) || talents.includes(9272))) {
        offense += attackGain(context, hero, "physical", hero.level ?? 0) * span;
      }
    } else if (lacking && (talents.includes(9297) || talents.includes(11710))) {
      // Qiankun biyou 2: each ally carrying life breath gives the unit +2% spell damage reduction.
      defense += (context.incoming.get(hero.id)?.magic ?? 0) * 0.02 * span;
    }
  }
  // Sword intent stacks: the same caster adds one more stack, keeping the per-stack attack of the existing stack (0 when applied by the skill itself, 18 when triggered by lanyu 2), at most 3 stacks.
  const own = unit.statuses.find((status): status is Extract<UnitState["statuses"][number], { statusId: "lifeBreath" }> =>
    status.statusId === "lifeBreath" && status.sourceId === actor.id);
  if (own && swordIntent(unit) && own.stacks < 3 && own.attackPerStack > 0) {
    offense += attackGain(context, unit, "physical", own.attackPerStack) * span;
  }
  return [heal, offense, defense];
}

/** Dahai wuliang: cashes out the remaining ticks (at least two) of the target's putuo lianhua dushi + 200; subtracts what those ticks would have healed without cashing out, then adds half the value of reapplying lianhua dushi afterwards. */
function cashoutValue(context: SupportContext, state: BattleState, actor: UnitState, unit: UnitState): [number, number, number] | undefined {
  const lotus = unit.statuses.filter((status): status is Extract<UnitState["statuses"][number], { statusId: "regeneration" }> =>
    status.statusId === "regeneration" && state.units[status.sourceId]?.sectId === "nanhai_putuo");
  if (lotus.length === 0) return undefined;
  let now = 0;
  let later = 0;
  for (const status of lotus) {
    now += status.hpAmount * Math.max(2, status.remainingRounds) + 200;
    later += hot(context, unit, status.hpAmount, status.remainingRounds);
  }
  const immediate = Math.min(now, missing(unit)) * danger(unit);
  const relotus = ("abilityIds" in actor ? actor.abilityIds ?? [] : []).some((id: string) => id.endsWith("_rain_touch")) ? 0.5 * hot(context, unit, lotus[0]!.hpAmount, 3) : 0;
  return [Math.max(0, immediate - later + relotus), 0, 0];
}

/** Allies the resolver actually applies this skill to (a simplification consistent with round/targets.ts): the picked first target plus fill-ins by rule; without a fill-in rule, just the picked targets. */
function beneficiaries(state: BattleState, actor: UnitState, ability: AbilityDefinition, targetIds: readonly UnitId[]): UnitState[] {
  const allies = Object.values(state.units).filter((unit) => unit.side === actor.side && unit.condition === "active"
    && (ability.targetKind === undefined || unit.kind === ability.targetKind));
  const chosen = targetIds.map((id) => state.units[id]).filter((unit): unit is UnitState => unit?.condition === "active");
  if (ability.targetSelection === "all-allies") return allies;
  const level = unitSkillLevel(actor, ability.id);
  const count = Math.min(allies.length, ability.targetsBySkillLevel
    ? ability.targetsBySkillLevel.reduce((best, row) => level >= row.skillLevel ? Math.max(best, row.targets) : best, 1)
    : ability.maximumTargets);
  const primary = chosen[0];
  if (ability.targetSelection === "selected-plus-lowest-hp-ratio" || ability.targetsBySkillLevel) {
    if (!primary) return [];
    const others = allies.filter((unit) => unit.id !== primary.id)
      .sort((left, right) => healthRatio(left) - healthRatio(right) || left.id.localeCompare(right.id));
    return [primary, ...others.slice(0, Math.max(0, count - 1))];
  }
  if (ability.targetSelection !== undefined && ability.targetSelection !== "selected-plus-random" && count > 1) {
    const stat = (unit: UnitState) => ability.targetSelection === "highest-physical-attack" ? unit.baseStats.physicalAttack
      : ability.targetSelection === "highest-magic-attack" ? unit.baseStats.magicAttack
        : ability.targetSelection === "highest-attack" ? Math.max(unit.baseStats.physicalAttack, unit.baseStats.magicAttack)
          : -healthRatio(unit);
    return [...allies].sort((left, right) => stat(right) - stat(left) || left.id.localeCompare(right.id)).slice(0, count);
  }
  return chosen;
}

/** Weight for the value of keeping a summon alive: output / average output of our damage-dealing units, capped at 1; heroes and shield pets are 1. */
function summonWeight(context: SupportContext, unit: UnitState): number {
  if (unit.kind !== "summon" || context.focus === undefined || (unit.skillIds ?? []).includes("furnace-mastery")) return 1;
  const dealers = [...context.output.keys()].filter((id) => ownOutput(context, { id } as UnitState) > 0).length;
  const average = context.teamOutput / Math.max(1, dealers);
  return average <= 0 ? 1 : Math.min(1, ownOutput(context, unit) / average);
}

/** soulFormulas with a dedicated estimate (including sect synergies); every other soulFormula is valued from the effects the resolution simulation reads. */
export const VALUED_FORMULAS = new Set(["sect-regeneration", "putuo-cashout-lotus"]);

/** Effect kinds the valuation formula reads directly; a skill with any other kind (soulFormula, status transfer, mana restore, rage restore, nirvana, and so on) is handed to the resolution simulation as a whole. */
const DECLARATIVE_KINDS = new Set<AbilityEffect["kind"]>(["heal", "status", "cleanse", "revive", "sequence"]);

/** Whether this skill needs the resolution simulation to read its effects: it has an effect the valuation formula does not know (except the two formulas with dedicated estimates). */
export function needsSimulation(ability: AbilityDefinition): boolean {
  return flattenEffects(ability.effect).some((effect) => effect.kind === "soulFormula" ? !VALUED_FORMULAS.has(effect.formula)
    : !DECLARATIVE_KINDS.has(effect.kind));
}

/** Statuses without readable values (protection, seal immunity, transformation, and so on) are valued at this share of the beneficiary's max HP x beneficial rounds. */
const GENERIC_STATUS_BPS = 300;
/** HP below this share of max after the skill resolves counts as "one breath left" and is priced like being downed. */
const NEAR_DEATH_RATIO = 0.1;

/**
 * Valuation from per-unit differences in the resolution simulation (see ability-insight.ts):
 * - our healing counts non-overflowing actual healing x urgency; our HP loss (death pact draining a summon, blood sacrifice, nirvana) counts negative; a revive counts half of max HP x 3;
 * - mana restore counts the amount when mana is below half, otherwise 20% of it; rage restore counts one point as 10 HP;
 * - new buffs with readable values (attack, defense, damage reduction, dodge, heal-over-time, damage bonus) use the buff formulas, spell and physical immunity use the matching damage taken,
 *   others use GENERIC_STATUS_BPS; new debuffs count negative;
 * - a removed seal counts the sealed unit's value per round (output converted to HP equivalent, at least 8% of max HP) x remaining rounds,
 *   removed poison counts damage per tick x remaining rounds, other debuffs use GENERIC_STATUS_BPS;
 * - enemy HP lost counts as offense; a newly summoned ally counts its normal attack damage on the focus target over three rounds.
 */
function simulatedValue(context: SupportContext, state: BattleState, actor: UnitState, ability: AbilityDefinition, insight: AbilityInsight): SupportValue {
  let heal = 0;
  let offense = 0;
  let defense = 0;
  const effects: SupportEffects = {};
  for (const change of insight.changes) {
    const unit = state.units[change.unitId];
    if (!unit) continue;
    if (unit.side !== actor.side) {
      offense += Math.max(0, -change.hp);
      for (const status of change.added) if (statusIsNegative(status)) offense += unit.baseStats.maxHp * GENERIC_STATUS_BPS / HP_BPS;
      continue;
    }
    const weight = summonWeight(context, unit);
    const own = unit.id === actor.id;
    if (change.revived) {
      heal += unit.baseStats.maxHp * 0.5 * 3;
      effects.revive = true;
    } else if (change.hp > 0) {
      heal += Math.min(change.hp, missing(unit)) * danger(unit) * weight;
      effects.heal = true;
    } else if (change.downed || change.hp < 0 && unit.hp + change.hp < unit.baseStats.maxHp * NEAR_DEATH_RATIO) {
      // Knocked down or left with one breath (skills such as blood sacrifice and death pact trade one's own or a teammate's life): counts negative at the same price as reviving one unit.
      heal -= unit.baseStats.maxHp * 0.5 * 3 * (own ? 1 : weight);
    } else if (change.hp < 0) {
      heal += change.hp * (own ? 1 : weight);
    }
    if (change.mp > 0) defense += ((unit as { mp?: number }).mp ?? 0) < unit.baseStats.maxMp * 0.5 ? change.mp : change.mp * 0.2;
    if (change.rage > 0 && !own) defense += change.rage * 10;
    for (const status of change.added) {
      if (!fresh(unit, status.statusId, ability)) continue;
      const span = Math.max(0, Math.min(context.remainingRounds, status.remainingRounds));
      if (statusIsPositive(status)) {
        const known = statusValue(context, actor, ability, { kind: "status", ...status } as unknown as Extract<AbilityEffect, { kind: "status" }>, unit);
        const taken = context.incoming.get(unit.id) ?? emptyIncoming();
        // Defensive statuses (shields, immunities, other buffs) prepay for future damage: while enemies have not acted yet (no damage records), use the same rule as heal-over-time,
        // counting only what HP already lost can justify, with no prepaying at the start; with records, use recorded damage taken, and shields are capped at the damage due over these rounds.
        const exposure = context.recorded ? 1 : Math.min(1, missing(unit) / Math.max(1, unit.baseStats.maxHp) * 4);
        if (known) {
          heal += known[0] * weight; offense += known[1]; defense += known[2] * weight;
        } else if (status.statusId === "magicImmune" || status.statusId === "physicalImmune") {
          defense += (status.statusId === "magicImmune" ? taken.magic : taken.physical) * Math.max(1, span) * weight * exposure;
        } else if (status.statusId === "shield") {
          defense += Math.min((status as { amount?: number }).amount ?? 0, (taken.physical + taken.magic) * Math.max(1, span)) * weight * exposure;
        } else {
          defense += Math.min(unit.baseStats.maxHp * GENERIC_STATUS_BPS / HP_BPS, taken.physical + taken.magic) * Math.max(1, span) * weight * exposure;
        }
      } else if (statusIsNegative(status)) {
        defense -= unit.baseStats.maxHp * GENERIC_STATUS_BPS / HP_BPS * Math.max(1, span);
      }
    }
    for (const status of change.removed) {
      if (!statusIsNegative(status)) continue;
      const span = Math.max(1, Math.min(context.remainingRounds, status.remainingRounds));
      if (isSealTypeStatusId(status.statusId)) {
        defense += Math.max(forgoneOutput(context, unit), unit.baseStats.maxHp * 0.08) * span;
        effects.unseal = true;
      } else if (status.statusId === "poison") {
        defense += status.damage * (status.stacks ?? 1) * span;
        effects.cleanse = true;
      } else {
        defense += unit.baseStats.maxHp * GENERIC_STATUS_BPS / HP_BPS * span;
        effects.cleanse = true;
      }
    }
  }
  // A newly summoned unit: estimates a few rounds of output from its normal attack on the focus target (the first enemy on the field when there is no focus target).
  const victim = context.focus ?? Object.values(state.units).find((unit) => unit.side !== actor.side && unit.condition === "active");
  for (const unit of insight.summoned) {
    offense += victim ? expectedDamagePerTarget(unit, abilities.basicAttack, [victim]) * Math.min(3, Math.max(1, context.remainingRounds)) : 0;
  }
  const healValue = heal * context.crisis;
  const buff = offense + defense * context.crisis;
  return { value: healValue + buff, heal: healValue, buff, effects };
}

/**
 * Total value (HP equivalent) of casting an ally skill on picked targets targetIds (the first is the primary target). Returns undefined for unreadable statuses or formulas, and the caller keeps the old rules.
 */
export function supportValue(context: SupportContext, state: BattleState, actor: UnitState, ability: AbilityDefinition, targetIds: readonly UnitId[]): SupportValue | undefined {
  if (needsSimulation(ability)) return simulatedValue(context, state, actor, ability, abilityInsight(state, actor, ability, targetIds));
  const primary = state.units[targetIds[0] ?? actor.id];
  if (!primary || primary.condition !== "active") return undefined;
  const effects = flattenEffects(ability.effect).filter((effect) => !("applyTo" in effect && effect.applyTo === "source"));
  const units = beneficiaries(state, actor, ability, ability.targetSide === "none" ? [actor.id] : targetIds);
  let heal = 0;
  let offense = 0;
  let defense = 0;
  let understood = false;
  for (const unit of units) {
    // The value of keeping a summon alive is weighted by its output on the focus target: one that cannot hurt it (a physical pet against physical immunity) is 0, since the owner only calls a summon that can after it falls. Shield pets are not weighted.
    const weight = summonWeight(context, unit);
    if (weight <= 0) continue;
    const before = { heal, defense };
    // Heal plus status: when the target already has this skill's status, the whole skill has no effect on it.
    if (effects.some((effect) => effect.kind === "status" && skillStatusAlreadyPresent(unit, effect, ability.id, ability))
      && effects.some((effect) => effect.kind === "heal")) continue;
    for (const effect of effects) {
      if (effect.kind === "heal") {
        const level = unitSkillLevel(actor, ability.id);
        const amount = (effect.amount > 0 ? (ability.sectId ? skillCurveScale(effect.amount, level) : effect.amount) : 0)
          + Math.floor(unit.baseStats.maxHp * ((effect as { maxHpBps?: number }).maxHpBps ?? 0) / HP_BPS);
        heal += Math.min(amount, missing(unit)) * danger(unit);
        understood = true;
      } else if (effect.kind === "status") {
        const value = statusValue(context, actor, ability, effect, unit);
        if (value === undefined) continue;
        understood = true;
        heal += value[0]; offense += value[1]; defense += value[2];
      } else if (effect.kind === "soulFormula" && effect.formula === "sect-regeneration") {
        const value = lifeBreathValue(context, state, actor, unit);
        understood = true;
        heal += value[0]; offense += value[1]; defense += value[2];
      } else if (effect.kind === "soulFormula" && effect.formula === "putuo-cashout-lotus") {
        understood = true;
        if (unit.id !== primary.id) continue;
        const value = cashoutValue(context, state, actor, unit);
        if (value === undefined) return { value: 0, heal: 0, buff: 0, note: "目标身上没有莲华度世" };
        heal += value[0];
      }
    }
    heal = before.heal + (heal - before.heal) * weight;
    defense = before.defense + (defense - before.defense) * weight;
  }
  if (!understood) return undefined;
  const healValue = heal * context.crisis;
  const buff = offense + defense * context.crisis;
  return { value: healValue + buff, heal: healValue, buff };
}

/** Converts HP equivalent into tactical priority: normalized by our heroes' total max HP, with a higher start and cap for support roles. */
export function supportPriority(context: SupportContext, value: number, support: boolean): number {
  const scaled = Math.floor(value * 20_000 / Math.max(1, context.teamHp));
  return support ? 5_000 + Math.min(3_800, scaled) : 3_400 + Math.min(2_000, scaled);
}

/**
 * Ally skills handed to value estimation: statuses on teammates, soulFormulas that can be valued
 * (including heal plus status), and our skills whose effects need the resolution simulation (other
 * soulFormulas, status transfer, mana and rage restore, nirvana, and so on, including self-casts);
 * pure heals, normal revives, and normal dispels keep the old rules.
 */
export function valuedSupport(ability: AbilityDefinition): boolean {
  if (isDamaging(ability) || ability.tags.includes("item")) return false;
  if (needsSimulation(ability)) return ability.targetSide === "ally" || ability.targetSide === "none";
  if (ability.targetSide !== "ally" || ability.targetConditions?.includes("downed")) return false;
  const effects = flattenEffects(ability.effect);
  if (effects.some((effect) => effect.kind === "revive" || effect.kind === "cleanse")) return false;
  return effects.some((effect) => effect.kind === "status" && effect.applyTo !== "source"
    || effect.kind === "soulFormula" && VALUED_FORMULAS.has(effect.formula));
}

/** Damage this unit can deal per round on the focus target (the higher of physical and magic). */
export function ownOutput(context: SupportContext, unit: UnitState): number {
  const entry = context.output.get(unit.id);
  return Math.max(entry?.physical?.damage ?? 0, entry?.magic?.damage ?? 0);
}

/**
 * Cost of a damage dealer giving up one round of output, in the same HP equivalent: the lost
 * damage drags the battle out by (own damage / team damage per round) rounds, and over those
 * rounds the whole team takes another (damage taken per round x crisis) HP.
 */
export function forgoneOutput(context: SupportContext, unit: UnitState): number {
  return ownOutput(context, unit) / Math.max(1, context.teamOutput) * context.teamIncoming * context.crisis;
}

import { unitSkillLevel } from "./skill-level";
import { getInventoryItem } from "./inventory";
import { getAbility } from "./abilities";
import { canPayAbilityCost } from "./ability-availability";
import { canChoose, estimatedPower, estimateStrikes, flattenEffects, healthRatio, isDamaging, oppositeSide } from "./ai-core";
import { medicineCleanseStatusIds } from "./medicine-cleanse";
import { HERO_BASE_PHYSICAL_CRITICAL_CHANCE_BPS } from "./build";
import { ADVERSITY_ABILITY_ID } from "./npc-units";
import { deriveEffectiveStats } from "./resolve-round";
import { isOrderAccepted } from "./order-validation";
import { orderTargetMode } from "./round/targets";
import { skillStatusAlreadyPresent } from "./round/status";
import { BOSS_SCRIPTS, bossPhase } from "./star-boss-scripts";
import { getZhenmoConfig } from "./config-loader";
import {
  scaleCultivationDamage, addCultivationFlat, BASIS_POINTS, calculateDamage, type StrikeScale, calculateDodgeChanceBps, calculatePhysicalDodgeChanceBps, cultivationAdjustmentFor, skillPhysicalHitBonus,
  DEFAULT_CRITICAL_MULTIPLIER_BPS, fixedDamageMultiplier, fixedDamageSkillTerm, groupAttackCoefficientBps, npcPhysicalDodge, npcPhysicalHit,
} from "./rules";
import type {
  AbilityDefinition, AbilityEffect, BaseStats, BattleState, BossShoutRecord, MonsterCommand, MonsterTreeId, RoundOrder, RoundOrders, SideId, StatusInstance, UnitState,
} from "./types";

// Shared thresholds and priority constants for monster AI
const ALLY_HURT_THRESHOLD = 0.6;  // HP ratio at which an ally counts as hurt
const ALLY_CRITICAL_THRESHOLD = 0.3;  // HP ratio at which an ally counts as critical
const BOSS_LOW_HP_THRESHOLD = 0.5;  // HP ratio at which the boss counts as low
const DYING_THRESHOLD = 0.5;  // HP ratio at which a unit counts as nearly dead

// Behavior probability constants
const PRIORITY_FINISH_DYING = 0.6;  // Chance for the physical tree to finish off a nearly dead target
const PRIORITY_SPELL_FINISH_DYING = 0.5;  // Chance for the magic tree to finish off a nearly dead target
const PRIORITY_SEAL_TOP_THREAT = 0.7;  // Chance to seal the top threat
const PRIORITY_SEAL_SUPPORT = 0.7;  // Chance to seal the opposing support first
const PRIORITY_SEAL_CONTROL = 0.5;  // Chance to seal the opposing sealer
const PRIORITY_DEFENSE_BUFF = 0.7;  // Chance to cast a defensive buff
const PRIORITY_OFFENSE_BUFF_WITH_DYING = 0.9;  // Chance to cast an offensive buff when a nearly dead foe exists
const PRIORITY_OFFENSE_BUFF_NO_DYING = 0.6;  // Chance to cast an offensive buff when no nearly dead foe exists
const PRIORITY_REVIVE = 0.8;  // Chance to revive an ally
const PRIORITY_HEAL_CRITICAL = 0.8;  // Chance to heal a critical ally
const PRIORITY_CLEANSE_SEAL = 0.7;  // Chance to unseal an ally
const PRIORITY_GROUP_HEAL = 0.6;  // Chance to cast a group heal
const PRIORITY_CLEANSE_DEBUFF = 0.5;  // Chance to dispel debuffs
const PRIORITY_COUNTER_THREAT = 0.7;  // Chance to respond to a threat

// Weight constants
const WEIGHT_HEAL_VS_MEDICINE = [70, 30];  // Heal vs. feed-medicine weights
const WEIGHT_PHYSICAL_GROUP_SINGLE_OTHER = [40, 45, 15];  // Physical tree: area attack, single-target, other skill weights
const WEIGHT_SPELL_GROUP_SINGLE_OTHER = [60, 30, 10];  // Magic tree: group spell, single-target spell, other skill weights
const WEIGHT_SEAL_OUTPUT_SEAL = [70, 30];  // Sealer after three or more foes are sealed: damage vs. top-up seal weights
const WEIGHT_SEAL_NORMAL = [70, 30];  // Sealer default: seal vs. damage weights
const WEIGHT_UNSEAL_SKILL_SPECIAL_ITEM = [50, 30, 20];  // Unseal means: skill, special skill, medicine weights
const WEIGHT_GUARD_PHYSICAL = [40, 40, 20];  // Physical protection: immunity, defense-up/damage reduction, guard weights
const WEIGHT_GUARD_MAGIC = [60, 40];  // Magic protection: reflect/immunity, defense-up/damage reduction weights
const WEIGHT_SUPPORT_ROUTINE = [40, 40, 20];  // Support default: buff, damage, seal weights

// Decision threshold constants
const FOE_THREAT_THRESHOLD = 2;  // Opposing damage-dealer count that counts as a threat
const SEALED_FOES_THRESHOLD = 3;  // Number of sealed foes at which a sealer switches to damage
const STAR_CAPTAIN_ROUND_MODULO = 3;  // Star-general boss casts area damage every this many rounds

/**
 * Monster behavior tree: the fallback command source for system-generated enemy units that have no trained
 * policy network. It is unrelated to the player-side tactical player in `tactical-ai.ts`.
 * Each monster walks, every round: boss telegraphed ultimate -> adversity -> minion threat response -> dedicated
 * tree -> role tree -> basic attack -> defend. When a boss hits a trigger, its command also carries a shout.
 * Dedicated trees are attached per mode or monster through the unit's `aiProfile`; when their conditions fail,
 * the role tree takes over.
 * Trees are built from five node types: selector, condition, chance, weighted draw and action. Conditions read
 * the situation library and decide whether to do something; chance and weighted draws make the same situation
 * not always produce the same choice.
 * A tree only states what it wants to do and the possible ways to do it. Whether a way is possible depends on
 * the command permissions (skills, special skills, items) and current state; an impossible way is replaced by
 * the next draw.
 * Reads only the snapshot from the start of the round, never the player's commands for this round.
 */

export interface MonsterDecision {
  order: RoundOrders[number];
  /** Human-readable reason (Chinese): which skill was used and which branch chose it. */
  reason: string;
}

/** What the skill or medicine does in the current situation; cleanse means removing statuses the other side put on our units. */
type Use = "damage" | "seal" | "heal" | "revive" | "cleanse" | "buff" | "other";

interface Option {
  ability: AbilityDefinition;
  /** Command category; for medicine, `ability` is use-item and the medicine is on `item`. */
  command: MonsterCommand;
  use: Use;
  /** Can remove seals; only meaningful for cleanse. */
  unseals?: boolean;
  item?: { slot: number; label: string };
  /** Targets the option actually helps right now; skills without targets list the caster. */
  useful: UnitState[];
}

/** Default command permissions: skills and special skills, no medicine. */
const DEFAULT_COMMANDS: readonly MonsterCommand[] = ["skill", "special"];

interface Context {
  state: BattleState;
  actor: UnitState;
  allies: UnitState[];
  foes: UnitState[];
  options: Option[];
  random: () => number;
  /** A monster has already cast the adversity special skill this round; it is cast at most once per round. The opposing threat estimate is shared by the team and computed on first use. */
  board: { adversityCast: boolean; threats?: FoeThreat[] };
}

type Node = (context: Context) => MonsterDecision | undefined;

// ---------- Nodes ----------

/** Selector: tries children in order and takes the first that yields a command. */
function select(...nodes: Node[]): Node {
  return (context) => {
    for (const node of nodes) {
      const decision = node(context);
      if (decision && isOrderAccepted(context.state, context.actor.side, decision.order)) return decision;
    }
    return undefined;
  };
}

/** Condition: tries the child only when the condition holds. */
function when(condition: (context: Context) => boolean, node: Node): Node {
  return (context) => condition(context) ? node(context) : undefined;
}

/** Chance: tries the child only when the roll succeeds. */
function chance(probability: number, node: Node): Node {
  return (context) => context.random() < probability ? node(context) : undefined;
}

/** Weighted draw: when the drawn child fails, redraw from the rest; fails only when all children fail. */
function weighted(...entries: Array<[number, Node]>): Node {
  return (context) => {
    const remaining = [...entries];
    while (remaining.length > 0) {
      const entry = weightedPick(remaining, ([weight]) => weight, context.random);
      const decision = entry[1](context);
      if (decision) return decision;
      remaining.splice(remaining.indexOf(entry), 1);
    }
    return undefined;
  };
}

interface ActionSpec {
  /** Which candidate skills qualify. */
  skill: (option: Option) => boolean;
  /** Keeps only targets that meet the condition; the action fails if none remain. `pool` is every useful target of this skill. */
  targets?: (unit: UnitState, pool: UnitState[]) => boolean;
  /** Target order: random (default), weakest, threat (foes), worth (allies). */
  order?: "random" | "weakest" | "threat" | "worth";
  /** When several skills qualify: draw weighted by power (default), highest power, or widest coverage. */
  choose?: "weighted" | "strongest" | "widest";
  reason: string;
}

/** Action: picks a skill and targets; fails when no skill or suitable target is available. Basic attack is not chosen when another skill is usable. */
function act(spec: ActionSpec): Node {
  return (context) => {
    const pool = context.options.flatMap((option) => {
      if (!spec.skill(option)) return [];
      const useful = spec.targets ? option.useful.filter((unit) => spec.targets!(unit, option.useful)) : option.useful;
      return useful.length > 0 ? [{ ...option, useful }] : [];
    });
    const skills = pool.some((option) => option.ability.id !== "basicAttack")
      ? pool.filter((option) => option.ability.id !== "basicAttack") : pool;
    if (skills.length === 0) return undefined;
    const option = spec.choose === "strongest" ? maxBy(skills, power)
      : spec.choose === "widest" ? maxBy(skills, (entry) => reach(entry) * 1_000 + power(entry))
        : weightedPick(skills, (entry) => Math.max(10, power(entry)), context.random);
    return decide(context, option, spec.order ?? "random", spec.reason);
  };
}

function decide(context: Context, option: Option, order: NonNullable<ActionSpec["order"]>, reason: string): MonsterDecision {
  const { ability, item } = option;
  const ordered = option.useful.slice().sort((left, right) => left.id.localeCompare(right.id));
  if (order === "random") {
    // The resolver treats the first target as the clicked target and fills the remaining targets of group skills itself, so only the first one is ordered:
    // damage clicks the nearly dead foe first, and an invisible foe even earlier when the actor has detection; healing clicks the ally with the lowest HP.
    shuffle(ordered, context.random);
    if (option.use === "damage") ordered.sort((left, right) => clickPriority(right, option.useful) - clickPriority(left, option.useful));
    else if (option.use === "heal") ordered.sort((left, right) => healthRatio(left) - healthRatio(right));
  } else if (order === "weakest") ordered.sort((left, right) => healthRatio(left) - healthRatio(right) || left.id.localeCompare(right.id));
  else {
    const rank = order === "threat" ? threat : worth;
    ordered.sort((left, right) => rank(right) - rank(left) || healthRatio(left) - healthRatio(right) || left.id.localeCompare(right.id));
  }
  const targetIds = ability.targetSide === "none" ? [] : ordered.slice(0, ability.maximumTargets).map((unit) => unit.id);
  return {
    order: {
      actorId: context.actor.id, abilityId: ability.id,
      ...(item ? { itemSlot: item.slot } : {}),
      ...(targetIds.length > 0 ? { targetIds } : {}),
    },
    reason: `${item?.label ?? ability.label}：${reason}`,
  };
}

// ---------- Situation library ----------
// All tree conditions come from here; add new situations here so every tree can share them.

/** Sealed units on our side. */
function sealedAllies(context: Context): UnitState[] {
  return context.allies.filter((unit) => unit.condition === "active" && isSealed(unit));
}

/** Downed units on our side that can be revived. */
function downedAllies(context: Context): UnitState[] {
  return context.allies.filter((unit) => unit.condition === "downed" && unit.revivable !== false);
}

/** Units on our side at or below the given HP ratio. */
function hurtAllies(context: Context, ratio: number): UnitState[] {
  return context.allies.filter((unit) => unit.condition === "active" && healthRatio(unit) <= ratio);
}

/** Units on our side carrying statuses applied by the other side (other than seals, e.g. poison, stat-down). */
function debuffedAllies(context: Context): UnitState[] {
  return context.allies.filter((unit) => unit.condition === "active"
    && unit.statuses.some((status) => status.statusId !== "sealed" && fromSide(context.state, status) === oppositeSide(unit.side)));
}

/** Sealed units on the opposing side. */
function sealedFoes(context: Context): UnitState[] {
  return context.foes.filter(isSealed);
}

/** Our side is under pressure: two or more units below 60% HP, or the boss below half HP. */
function underPressure(context: Context): boolean {
  return hurtAllies(context, ALLY_HURT_THRESHOLD).length >= 2
    || context.allies.some((unit) => unit.isBoss === true && unit.condition === "active" && healthRatio(unit) < BOSS_LOW_HP_THRESHOLD);
}

/** Number of opposing damage dealers that can deal damage this round or next: those able to deal damage plus those preparing. */
function foeThreat(context: Context): number {
  return context.foes.filter((unit) => isFoeOutput(unit) && foeOutputState(context.state, unit) !== "idle").length;
}

/** Opposing damage dealers: heroes with a physical or magic role. Summons act almost every round, so they are not used to read the opponent's attack rhythm. */
function isFoeOutput(unit: UnitState): boolean {
  return unit.kind === "hero" && (unit.role === "physical" || unit.role === "spell");
}

/**
 * Current attack state of an opposing damage dealer, from the snapshot only:
 * able: has a damage skill it can cast now; preparing: its main skill still lacks a prerequisite state (e.g. a
 * wanshou unit not yet transformed), so it can only prepare this round and deal damage next round;
 * unable: resting (after eagle strike, chain strike or sweep), sealed, frozen, or no castable damage skill.
 * Basic attack does not count as damage output.
 */
function foeOutputState(state: BattleState, unit: UnitState): "ready" | "preparing" | "idle" {
  if (unit.statuses.some((status) => status.statusId === "formationFrozen")) return "idle";
  const usable = ownedAbilities(unit).filter((ability) => isDamaging(ability)
    && ability.id !== "basicAttack"
    && canChoose(unit, ability) && canPayAbilityCost(unit, ability, state));
  if (usable.length === 0) return "idle";
  return usable.some((ability) => ability.requiresStatus !== undefined
    && !unit.statuses.some((status) => status.statusId === ability.requiresStatus)) ? "preparing" : "ready";
}

/** The most painful move an opposing unit has this round: estimated total damage to our side, damage type, and estimated damage to each of our units. */
interface FoeThreat {
  unit: UnitState;
  total: number;
  kind: "physical" | "magic";
  abilityId: string;
  hits: Map<string, number>;
}

/** Opposing threats from high to low; monsters see the real stats of every opposing unit. Heroes and summons are scored separately. */
function foeThreats(context: Context): FoeThreat[] {
  context.board.threats ??= assessThreats(context.state, context.actor.side);
  return context.board.threats;
}

/** The opposing unit with the highest threat; none when no opposing unit can deal damage this round. */
function topThreat(context: Context): FoeThreat | undefined {
  return foeThreats(context)[0];
}

/** This unit of ours would fall to the top threat's move. */
function endangered(context: Context): (unit: UnitState) => boolean {
  const top = topThreat(context);
  return (unit) => (top?.hits.get(unit.id) ?? 0) >= unit.hp;
}

/**
 * For each opposing unit, among the damage skills it can cast now (basic attack included; excluded when sealed,
 * resting, frozen, or short of mana or rage), the move with the highest total damage to our side.
 * Estimated with both sides' actual stats this round (battle snapshot plus all current statuses, so inspire,
 * battle spirit, transformation and so on are already included) through the official damage formulas, then
 * adjusted for the cultivation difference and multiplied by the expected hit, crit and frenzy factors. Group
 * skills are split across the target count, and the hardest-hit units on our side are summed.
 */
function assessThreats(state: BattleState, side: SideId): FoeThreat[] {
  const ours = Object.values(state.units).filter((unit) => unit.side === side && unit.condition === "active" && !unit.untargetable);
  const stats = new Map<string, BaseStats>();
  const statsOf = (unit: UnitState) => stats.get(unit.id) ?? stats.set(unit.id, deriveEffectiveStats(unit, state.mode)).get(unit.id)!;
  return Object.values(state.units)
    .filter((unit) => unit.side !== side && unit.condition === "active"
      && !unit.statuses.some((status) => status.statusId === "formationFrozen"))
    .flatMap((foe): FoeThreat[] => {
      let best: FoeThreat | undefined;
      for (const ability of ownedAbilities(foe)) {
        const kind = damageKindOf(ability);
        if (!kind || !canChoose(foe, ability) || !canPayAbilityCost(foe, ability, state)) continue;
        const targets = ours.filter((unit) => ability.targetKind === undefined || unit.kind === ability.targetKind);
        const count = Math.min(ability.maximumTargets, targets.length);
        if (count === 0) continue;
        const hits = new Map(targets.map((target) => [target.id, expectedHit(state, foe, statsOf(foe), ability, target, statsOf(target), count)]));
        const total = [...hits.values()].sort((left, right) => right - left).slice(0, count).reduce((sum, value) => sum + value, 0);
        if (!best || total > best.total) best = { unit: foe, total, kind, abilityId: ability.id, hits };
      }
      return best && best.total > 0 ? [best] : [];
    })
    .sort((left, right) => right.total - left.total || left.unit.id.localeCompare(right.unit.id));
}

/** Damage type of a skill: physical if it has a physical segment, else magic if it has a magic segment; fixed damage and other untyped skills use the skill tags. */
function damageKindOf(ability: AbilityDefinition): "physical" | "magic" | undefined {
  if (!isDamaging(ability)) return undefined;
  const parts = flattenEffects(ability.effect);
  const kinds = parts.map((part) => "damageKind" in part ? part.damageKind : undefined);
  if (kinds.includes("physical")) return "physical";
  if (kinds.includes("magic")) return "magic";
  return ability.tags.includes("physical") ? "physical" : ability.tags.includes("spell") ? "magic" : undefined;
}

/** Per-level hit value the skill declares; when absent the resolver uses a shared coefficient. */
function skillHitPerLevel(ability: AbilityDefinition): number | undefined {
  const effect = ability.effect;
  return effect?.kind === "damage" || effect?.kind === "multiDamage" ? effect.skillHitPerLevel : undefined;
}

/** Expected damage of one move against one of our units. */
function expectedHit(
  state: BattleState, foe: UnitState, foeStats: BaseStats, ability: AbilityDefinition, target: UnitState, targetStats: BaseStats, targetCount: number,
): number {
  const strike = (kind: "physical" | "magic", basePower: number, scale?: StrikeScale) => {
    // Frenzy raises the attack of this hit; the increase uses the resolver default.
    const berserk = kind === "physical" ? Math.min(BASIS_POINTS, foeStats.berserkChanceBps ?? 0) * BERSERK_ATTACK_BONUS_BPS / BASIS_POINTS : 0;
    const attack = (kind === "physical" ? foeStats.physicalAttack : foeStats.magicAttack) * (BASIS_POINTS + berserk) / BASIS_POINTS;
    // Pierce ignores a proportion of physical defense.
    const defense = kind === "physical"
      ? targetStats.physicalDefense * Math.max(0, BASIS_POINTS - (foeStats.physicalDefenseIgnoreBps ?? 0)) / BASIS_POINTS
      : targetStats.magicDefense;
    const cultivation = cultivationAdjustmentFor(kind, foe.cultivation, target.cultivation);
    const force = scaleCultivationDamage(calculateDamage({
      strike: scale, kind, basePower, level: foe.level, attack, defense,
      abilityId: ability.id, skillLevel: unitSkillLevel(foe, ability.id), panelPhysicalAttack: foe.baseStats.physicalAttack,
      targetCount: ability.ignoresGroupAttackRule ? 1 : targetCount,
    }).damageForce, cultivation);
    const dodgeBps = kind === "physical"
      ? calculatePhysicalDodgeChanceBps(
        (foeStats.physicalHit ?? npcPhysicalHit(foe.level ?? 1))
          + (ability.id !== "basicAttack" ? skillPhysicalHitBonus(foe.level ?? 1, skillHitPerLevel(ability)) : 0), targetStats.physicalDodge ?? npcPhysicalDodge(target.level ?? 1),
        (foeStats.physicalHitRateBps ?? BASIS_POINTS) - BASIS_POINTS, targetStats.physicalDodgeRateBps ?? 0)
      : calculateDodgeChanceBps((foeStats.magicHitRateBps ?? BASIS_POINTS) - BASIS_POINTS, targetStats.magicDodgeRateBps ?? 0);
    // Physical crit: heroes already have it in their panel, other units get an extra 5% from the resolver; crit resistance offsets it.
    const critBps = kind === "physical"
      ? Math.max(0, (foeStats.physicalCriticalChanceBps ?? 0) + (foe.kind === "hero" ? 0 : HERO_BASE_PHYSICAL_CRITICAL_CHANCE_BPS)
        - (targetStats.physicalCriticalResistanceBps ?? 0))
      : Math.max(0, (foeStats.magicCriticalChanceBps ?? 0) - (targetStats.magicCriticalResistanceBps ?? 0));
    const critMultiplierBps = ((kind === "physical" ? foeStats.physicalCriticalMultiplierBps : foeStats.magicCriticalMultiplierBps)
      ?? DEFAULT_CRITICAL_MULTIPLIER_BPS) + (kind === "magic" ? foeStats.dragonMagicCriticalDamageBonusBps ?? 0 : 0);
    const critFactor = 1 + Math.min(BASIS_POINTS, critBps) / BASIS_POINTS * (Math.max(BASIS_POINTS, critMultiplierBps) / BASIS_POINTS - 1);
    const blockFactor = kind === "physical" ? Math.max(0, BASIS_POINTS - (targetStats.physicalBlockBps ?? 0)) / BASIS_POINTS : 1;
    return Math.max(Math.min(1, force), addCultivationFlat(force * critFactor, cultivation) * blockFactor) * (BASIS_POINTS - dodgeBps) / BASIS_POINTS;
  };
  return flattenEffects(ability.effect).reduce((sum, part) => {
    if (part.kind === "damage" && (part.damageKind === "physical" || part.damageKind === "magic")) return sum + strike(part.damageKind, part.basePower);
    if (part.kind === "multiDamage" && (part.damageKind === "physical" || part.damageKind === "magic")) return sum + estimateStrikes(foe, ability, part, strike, state.mode === "pvp");
    if (part.kind === "twoStageDamage" && (part.damageKind === "physical" || part.damageKind === "magic")) {
      return sum + strike(part.damageKind, part.firstBasePower) + strike(part.damageKind, part.secondBasePower);
    }
    if (part.kind === "fixedDamage" && part.resource !== "mp") {
      const amount = Math.floor(fixedDamageSkillTerm(part, foe.level ?? 1, undefined, foe.skillLevel)
        * groupAttackCoefficientBps(targetCount) / BASIS_POINTS) + (foeStats.fixedDamage ?? 0);
      return sum + amount * fixedDamageMultiplier(state, foe.side, target.side);
    }
    if (part.kind === "drain" && part.resource === "hp") return sum + expectedDrain(foe, foeStats, ability, part, target);
    // Detonate poison: deals the remaining rounds of poison damage, capped by target level; does nothing if the target is not poisoned.
    if (part.kind === "poisonDetonate") {
      const poisons = target.statuses.filter((status): status is Extract<StatusInstance, { statusId: "poison" }> => status.statusId === "poison");
      const poison = poisons.find((status) => status.poisonKind === "magic") ?? poisons[0];
      if (!poison) return sum;
      const rounds = part.maximumRounds === undefined ? 1 : Math.max(1, Math.min(part.maximumRounds, poison.remainingRounds));
      const total = poison.damage * (poison.stacks ?? 1) * rounds;
      return sum + (part.capPerTargetLevel === undefined ? total : Math.min(total, (target.level ?? 1) * part.capPerTargetLevel));
    }
    return sum;
  }, 0);
}

/**
 * Expected HP drain: removes a share of the target's current HP (or a fixed amount, or attribute points), capped
 * three ways by the numeric cap, the caster-level cap and the target-level cap. Skills with a success rate are
 * weighted between success and failure; on failure, any level-capped amount is still removed. Drains that skip
 * non-player units (e.g. some summon drains) are zero against monsters.
 */
function expectedDrain(
  foe: UnitState, foeStats: BaseStats, ability: AbilityDefinition, effect: Extract<AbilityEffect, { kind: "drain" }>, target: UnitState,
): number {
  if (effect.excludesSystem || effect.excludesBoss && target.isBoss) return 0;
  // Pansi meixin is capped by skill level; the others by caster level.
  const sourceLevel = ability.sectId === "pansi_ling" && ability.id.endsWith("_soul_thread") ? foe.skillLevel ?? foe.level ?? 1 : foe.level ?? 1;
  const amount = (perSourceLevel: number | undefined) => Math.min(
    effect.targetAttribute === undefined
      ? Math.min(effect.maximumAmount ?? Number.MAX_SAFE_INTEGER, Math.max(0, (effect.amountBps === undefined ? effect.amount ?? 0
        : Math.floor(target.hp * effect.amountBps / BASIS_POINTS)) + (effect.fixedDamageScaling ? foeStats.fixedDamage ?? 0 : 0)))
      : Math.max(0, Math.floor((target.attributePoints?.[effect.targetAttribute] ?? 0) * (effect.attributeMultiplier ?? 1))),
    perSourceLevel === undefined ? Infinity : Math.floor(sourceLevel * perSourceLevel),
    effect.maximumPerTargetLevel === undefined ? Infinity : (target.level ?? 1) * effect.maximumPerTargetLevel,
  );
  if (effect.chanceBps === undefined) return amount(effect.maximumPerSourceLevel);
  const chance = Math.min(BASIS_POINTS, Math.max(0, effect.chanceBps)) / BASIS_POINTS;
  return chance * amount(effect.maximumPerSourceLevel)
    + (1 - chance) * (effect.failureMaximumPerSourceLevel === undefined ? 0 : amount(effect.failureMaximumPerSourceLevel));
}

/** Resolver default attack increase from equipment frenzy. */
const BERSERK_ATTACK_BONUS_BPS = 5_000;

// ---------- Skill and target checks ----------

function damage(option: Option): boolean {
  return option.use === "damage";
}

function physicalDamage(option: Option): boolean {
  return option.use === "damage" && option.ability.tags.includes("physical") && !option.ability.tags.includes("spell");
}

function spellDamage(option: Option): boolean {
  return option.use === "damage" && option.ability.tags.includes("spell") && !option.ability.tags.includes("physical");
}

function single(option: Option): boolean {
  return option.ability.maximumTargets === 1;
}

function seal(option: Option): boolean {
  return option.use === "seal";
}

/** This seal blocks the top threat's move, judged by the physical, magic and skill scope the seal restricts. */
function sealsThreat(context: Context): (option: Option) => boolean {
  const top = topThreat(context);
  return (option) => top !== undefined && option.use === "seal" && flattenEffects(option.ability.effect).some((effect) => {
    if (effect.kind !== "status" || effect.statusId !== "sealed") return false;
    switch (effect.restriction) {
      case "all": case "physicalAndSpell": return true;
      case "physical": return top.kind === "physical";
      case "spell": return top.kind === "magic";
      case "skills": return top.abilityId !== "basicAttack";
      default: return false;
    }
  });
}

function unseal(command: MonsterCommand): (option: Option) => boolean {
  return (option) => option.use === "cleanse" && option.unseals === true && option.command === command;
}

function usedAs(use: Use, ...commands: MonsterCommand[]): (option: Option) => boolean {
  return (option) => option.use === use && commands.includes(option.command);
}

/** Nearly dead: lowest HP ratio among these targets and below half. */
function dying(unit: UnitState, pool: UnitState[]): boolean {
  const ratio = healthRatio(unit);
  return ratio < DYING_THRESHOLD && pool.every((other) => healthRatio(other) >= ratio);
}

function heroOfRole(role: NonNullable<UnitState["role"]>): (unit: UnitState) => boolean {
  return (unit) => unit.kind === "hero" && unit.role === role;
}

function isHero(unit: UnitState): boolean {
  return unit.kind === "hero";
}

/** Damage dealers on our side: the boss and monsters with a physical or magic role. */
function isOutputAlly(unit: UnitState): boolean {
  return unit.isBoss === true || unit.role === "physical" || unit.role === "spell";
}

// ---------- Role trees (chances and weights are initial values, unconfirmed) ----------

/** Berserker: with a nearly dead foe, 60% chance to finish it single-target; otherwise mostly physical damage with occasional other sect skills. */
const PHYSICAL_TREE = select(
  chance(PRIORITY_FINISH_DYING, act({ skill: (o) => physicalDamage(o) && single(o), targets: dying, order: "weakest", reason: "对面有人残血，单体收掉" })),
  weighted(
    [WEIGHT_PHYSICAL_GROUP_SINGLE_OTHER[0], act({ skill: (o) => physicalDamage(o) && !single(o), reason: "物理群攻" })],
    [WEIGHT_PHYSICAL_GROUP_SINGLE_OTHER[1], select(
      chance(PRIORITY_FINISH_DYING, act({ skill: (o) => physicalDamage(o) && single(o), order: "weakest", reason: "物理单体，打最残的" })),
      act({ skill: (o) => physicalDamage(o) && single(o), reason: "物理单体" }),
    )],
    [WEIGHT_PHYSICAL_GROUP_SINGLE_OTHER[2], act({ skill: (o) => !physicalDamage(o), reason: "本门派其他技能" })],
  ),
);

/** Trickster: with a nearly dead foe, 50% chance to hit it with a single-target spell; otherwise mostly group spells. */
const SPELL_TREE = select(
  chance(PRIORITY_SPELL_FINISH_DYING, act({ skill: (o) => spellDamage(o) && single(o), targets: dying, order: "weakest", reason: "对面有人残血，单体法术收掉" })),
  weighted(
    [WEIGHT_SPELL_GROUP_SINGLE_OTHER[0], act({ skill: (o) => spellDamage(o) && !single(o), reason: "群体法术" })],
    [WEIGHT_SPELL_GROUP_SINGLE_OTHER[1], act({ skill: (o) => spellDamage(o) && single(o), reason: "单体法术" })],
    [WEIGHT_SPELL_GROUP_SINGLE_OTHER[2], act({ skill: (o) => !spellDamage(o) && o.ability.id !== "basicAttack", reason: "本门派其他技能" })],
  ),
);

/** Seals the opposing unit with the highest threat this round, using only seals that block its move. */
const SEAL_TOP_THREAT: Node = (context) => chance(PRIORITY_SEAL_TOP_THREAT, act({
  skill: sealsThreat(context), targets: (unit) => unit.id === topThreat(context)?.unit.id, reason: "封对面这回合威胁最大的",
}))(context);

/** Divine sealer: seals the top opposing threat first, then supports and sealers; once three or more are sealed it switches mostly to damage. */
const CONTROL_TREE = select(
  SEAL_TOP_THREAT,
  chance(PRIORITY_SEAL_SUPPORT, act({ skill: seal, targets: heroOfRole("support"), reason: "先封对面辅助" })),
  chance(PRIORITY_SEAL_CONTROL, act({ skill: seal, targets: heroOfRole("control"), reason: "封对面封系" })),
  when((context) => sealedFoes(context).length >= SEALED_FOES_THRESHOLD, weighted(
    [WEIGHT_SEAL_OUTPUT_SEAL[0], act({ skill: damage, reason: "已封住三人以上，转为输出" })],
    [WEIGHT_SEAL_OUTPUT_SEAL[1], act({ skill: seal, targets: isHero, reason: "已封住三人以上，补封" })],
  )),
  weighted(
    [WEIGHT_SEAL_NORMAL[0], act({ skill: seal, targets: isHero, reason: "封印未受控的人物" })],
    [WEIGHT_SEAL_NORMAL[1], act({ skill: damage, reason: "输出" })],
  ),
);

/** Offensive buffs: attack up, damage up. */
const OFFENSE_BUFF_STATUS_IDS = new Set(["attackUp", "danceFormation", "setDamageBoost", "setCriticalBoost"]);
/** Defensive buffs: defense up, damage reduction, dodge up. */
const DEFENSE_BUFF_STATUS_IDS = new Set(["defenseUp", "damageReduction", "dodgeBoost"]);

function buffOf(kinds: Set<string>): (option: Option) => boolean {
  return (option) => option.use === "buff" && flattenEffects(option.ability.effect)
    .some((effect) => effect.kind === "status" && kinds.has(effect.statusId));
}

/**
 * Buff choice depends on both sides: if at least two opposing damage dealers can deal damage this round or next,
 * or our side is under pressure, defensive buffs come first.
 * When most opposing damage dealers cannot act (resting, sealed, frozen) and our side is stable, buff our damage
 * dealers offensively, more eagerly when a foe is nearly dead.
 */
const offenseBuffAct = act({ skill: buffOf(OFFENSE_BUFF_STATUS_IDS), targets: isOutputAlly, order: "worth", reason: "对面输出打不出来，给己方输出上状态" });
const SITUATIONAL_BUFF = select(
  when((context) => underPressure(context) || foeThreat(context) >= FOE_THREAT_THRESHOLD,
    chance(PRIORITY_DEFENSE_BUFF, act({ skill: buffOf(DEFENSE_BUFF_STATUS_IDS), order: "worth", reason: "对面要打输出或己方吃紧，上防御类状态" }))),
  when((context) => !underPressure(context) && foeThreat(context) < FOE_THREAT_THRESHOLD, select(
    when((context) => context.foes.some((unit) => dying(unit, context.foes)), chance(PRIORITY_OFFENSE_BUFF_WITH_DYING, offenseBuffAct)),
    when((context) => !context.foes.some((unit) => dying(unit, context.foes)), chance(PRIORITY_OFFENSE_BUFF_NO_DYING, offenseBuffAct)),
  )),
);

const SUPPORT_EMERGENCY: Node[] = [
  when((context) => downedAllies(context).length > 0, chance(PRIORITY_REVIVE, weighted(
    [WEIGHT_HEAL_VS_MEDICINE[0], act({ skill: usedAs("revive", "skill", "special"), order: "worth", reason: "复活倒地队友" })],
    [WEIGHT_HEAL_VS_MEDICINE[1], act({ skill: usedAs("revive", "item"), order: "worth", reason: "给倒地队友吃复活药" })],
  ))),
  when((context) => hurtAllies(context, ALLY_CRITICAL_THRESHOLD).length > 0, chance(PRIORITY_HEAL_CRITICAL, weighted(
    [WEIGHT_HEAL_VS_MEDICINE[0], act({ skill: usedAs("heal", "skill", "special"), targets: (unit) => healthRatio(unit) <= ALLY_CRITICAL_THRESHOLD, order: "weakest", reason: "队友危急，治疗" })],
    [WEIGHT_HEAL_VS_MEDICINE[1], act({ skill: usedAs("heal", "item"), targets: (unit) => healthRatio(unit) <= ALLY_CRITICAL_THRESHOLD, order: "weakest", reason: "队友危急，喂药" })],
  ))),
  // A monster already cast the group cleanse this round, which frees every sealed ally, so no separate unseal is needed.
  when((context) => !context.board.adversityCast && sealedAllies(context).length > 0, chance(PRIORITY_CLEANSE_SEAL, weighted(
    [WEIGHT_UNSEAL_SKILL_SPECIAL_ITEM[0], act({ skill: unseal("skill"), targets: isSealed, order: "worth", reason: "队友被封，用技能解封" })],
    [WEIGHT_UNSEAL_SKILL_SPECIAL_ITEM[1], act({ skill: unseal("special"), targets: isSealed, order: "worth", reason: "队友被封，用特技解封" })],
    [WEIGHT_UNSEAL_SKILL_SPECIAL_ITEM[2], act({ skill: unseal("item"), targets: isSealed, order: "worth", reason: "队友被封，喂解封药" })],
  ))),
];

/**
 * Means of guarding against physical or magic damage: immunity (bodhi-protection), reflection (mirror-flower,
 * spellGuard), the matching defense up, damage reduction, and xianyi yunshang.
 * Medicine does not count; guarding another unit is listed separately.
 */
function guards(kind: "physical" | "magic"): (option: Option) => boolean {
  return (option) => option.use === "buff" && flattenEffects(option.ability.effect).some((effect) => {
    if (effect.kind === "soulFormula") return GUARD_FORMULAS[effect.formula]?.kind === kind;
    if (effect.kind !== "status") return false;
    if (effect.statusId === "defenseUp") return effect.defenseScope === kind || effect.defenseScope === "both";
    if (effect.statusId === "damageReduction") return effect.damageKind === undefined || effect.damageKind === kind;
    return kind === "physical" ? effect.statusId === "physicalImmune"
      : effect.statusId === "spellGuard" || effect.statusId === "mirrorFlower" || effect.statusId === "magicImmune";
  });
}

/** Immunity and reflection, more complete than defense up. */
function immunizes(kind: "physical" | "magic"): (option: Option) => boolean {
  return (option) => guards(kind)(option) && flattenEffects(option.ability.effect).some((effect) =>
    effect.kind === "soulFormula" ? GUARD_FORMULAS[effect.formula]?.kind === kind
      : effect.kind === "status" && (kind === "physical" ? effect.statusId === "physicalImmune" : effect.statusId === "mirrorFlower"));
}

/** Status each formula-type guard skill applies, used to skip targets that already have it. */
const GUARD_FORMULAS: Record<string, { kind: "physical" | "magic"; statusId: string }> = {
  "bodhi-protection": { kind: "physical", statusId: "physicalImmune" },
  "mirror-flower": { kind: "magic", statusId: "mirrorFlower" },
};

/**
 * Guards the allies the top threat's move could kill; if there are none, guards allies by worth.
 * Self-only guards (spellGuard) are cast only when the caster itself is the one that would die.
 */
function guardAct(skill: (option: Option) => boolean, reason: string): Node {
  return (context) => {
    const atRisk = endangered(context);
    const top = topThreat(context)!;
    return select(
      act({ skill, targets: atRisk, order: "weakest", reason: `${top.unit.label}这回合能打死他，${reason}` }),
      act({ skill: (option) => skill(option) && option.ability.targetSide !== "none", order: "worth", reason: `防${top.unit.label}，${reason}` }),
    )(context);
  };
}

/**
 * Response: checks whether the top opposing threat this round deals physical or magic damage and gives allies the matching guard.
 * Physical: bodhi-protection physical immunity, physical defense up or damage reduction, taking a single-target
 * physical hit for an ally (guard). Magic: mirror-flower reflection, spellGuard (self only), magic defense up or
 * damage reduction.
 */
const SUPPORT_GUARD: Node = (context) => {
  const top = topThreat(context);
  if (!top) return undefined;
  const protect = act({
    skill: (option) => option.ability.id === "protect", targets: (unit) => unit.id !== context.actor.id && endangered(context)(unit),
    order: "weakest", reason: `${top.unit.label}这回合能打死他，替他挨`,
  });
  return chance(PRIORITY_COUNTER_THREAT, top.kind === "physical"
    ? weighted(
      [WEIGHT_GUARD_PHYSICAL[0], guardAct(immunizes("physical"), "上物理免疫")],
      [WEIGHT_GUARD_PHYSICAL[1], guardAct((option) => guards("physical")(option) && !immunizes("physical")(option), "加物防或减伤")],
      [WEIGHT_GUARD_PHYSICAL[2], protect],
    )
    : weighted(
      [WEIGHT_GUARD_MAGIC[0], guardAct(immunizes("magic"), "上法术反射")],
      [WEIGHT_GUARD_MAGIC[1], guardAct((option) => guards("magic")(option) && !immunizes("magic")(option), "加法防或减伤")],
    ))(context);
};

const SUPPORT_TACTICS: Node[] = [
  when((context) => hurtAllies(context, ALLY_HURT_THRESHOLD).length >= 2,
    chance(PRIORITY_GROUP_HEAL, act({ skill: (o) => o.use === "heal" && o.command !== "item" && !single(o), order: "weakest", reason: "多名队友受伤，群体治疗" }))),
  when((context) => debuffedAllies(context).length > 0,
    chance(PRIORITY_CLEANSE_DEBUFF, act({ skill: usedAs("cleanse", "skill", "special"), targets: (unit) => !isSealed(unit), order: "worth", reason: "驱散队友身上的减益" }))),
];

const SUPPORT_ROUTINE = weighted(
  [WEIGHT_SUPPORT_ROUTINE[0], act({ skill: (o) => o.use === "buff", reason: "给队友上增益" })],
  [WEIGHT_SUPPORT_ROUTINE[1], act({ skill: damage, reason: "输出" })],
  [WEIGHT_SUPPORT_ROUTINE[2], act({ skill: seal, reason: "封印" })],
);

/**
 * Healer, in five stages: emergency, response, tactics, situational buffs, default.
 * Emergency: revive downed allies, save critical allies, unseal sealed allies. Each can use a skill, a special
 * skill or medicine; ways missing from the permissions or unusable are replaced by the next weighted draw.
 * Response: based on whether the top opposing threat is physical or magic, give the matching guard to allies
 * that would die or matter most.
 * Tactics: group heal when several allies are hurt, dispel statuses the other side put on allies.
 * Heal-leaning supports (wuliang, putuo, etc.) run tactics before buffs; buff-leaning supports (lingyue) run
 * buffs before tactics.
 */
const HEAL_SUPPORT_TREE = select(...SUPPORT_EMERGENCY, SUPPORT_GUARD, ...SUPPORT_TACTICS, SITUATIONAL_BUFF, SUPPORT_ROUTINE);
const BUFF_SUPPORT_TREE = select(...SUPPORT_EMERGENCY, SUPPORT_GUARD, SITUATIONAL_BUFF, ...SUPPORT_TACTICS, SUPPORT_ROUTINE);
const BUFF_FIRST_SECTS = new Set(["lingyue"]);
const SUPPORT_TREE: Node = (context) => (BUFF_FIRST_SECTS.has(context.actor.sectId ?? "") ? BUFF_SUPPORT_TREE : HEAL_SUPPORT_TREE)(context);

const ROLE_TREES: Record<NonNullable<UnitState["role"]>, Node> = {
  physical: PHYSICAL_TREE,
  spell: SPELL_TREE,
  control: CONTROL_TREE,
  support: SUPPORT_TREE,
};

// ---------- Dedicated trees ----------

/**
 * Star-general bosses (six-star tiangang and disha bosses, and otherworld escaped stars): once sealed, use the
 * strongest damage still available; when the opposing support can be controlled, control it first;
 * every third round cast the widest-coverage damage; at or below half HP use only the highest-power damage.
 * When none of these apply, the role tree takes over.
 */
const STAR_CAPTAIN_TREE = select(
  when((context) => isSealed(context.actor), act({ skill: damage, choose: "strongest", reason: "被封后改用仍可用的伤害技能" })),
  act({ skill: seal, targets: heroOfRole("support"), reason: "先控制对面辅助" }),
  when((context) => context.state.round % STAR_CAPTAIN_ROUND_MODULO === 0, act({ skill: damage, choose: "widest", reason: "每三回合放一次范围伤害" })),
  when((context) => healthRatio(context.actor) <= BOSS_LOW_HP_THRESHOLD, act({ skill: damage, choose: "strongest", reason: "气血过半后狂暴输出" })),
);

/**
 * Zhenmo bosses: fixed move per round counted from entry; the rhythm comes from observed native Zhenmo offline
 * battles (see zhenmo-boss-abilities.ts).
 * Frost demon: xikan freeze on even rounds, jifeng zhouyu on odd rounds. Wind god: enters with the xunfeng
 * formation, casts it in round 1, fengjuan canyun in rounds 2 and 3, then feihua zhuyue.
 * Flame demon: tianhuo contract in rounds 1, 4, 7, ..., honglian yehuo otherwise. Earth god: odd rounds houtu
 * zhenjie on the weakest hero, even rounds shanbeng diqing.
 * Thunder god: odd rounds jiuxiao leidong, even rounds suoshen jue. Tianpeng: odd rounds tianhe jingshui, even
 * rounds fanjiang daohai or nupo jiuxiao at 50% each.
 * When sealed and the round's move cannot be cast, the role tree takes over; confusion is handled by the resolver as usual.
 */
const ZHENMO_BOSS_TREE: Node = (context) => {
  const { actor, state, foes, random } = context;
  const stage = Number(/^zhenmo-s(\d)-/.exec(actor.id)?.[1]);
  const turn = state.round - (actor.aiProfile?.anchorRound ?? 1) + 1;
  const odd = turn % 2 === 1;
  if (foes.length === 0) return undefined;
  const randomFoe = () => foes[Math.floor(random() * foes.length)]!;
  const randomFoes = (count: number) => foes.map((unit) => ({ unit, order: random() }))
    .sort((left, right) => left.order - right.order).slice(0, count).map((entry) => entry.unit);
  // When sealed and the round's dedicated skill cannot be cast, the role tree takes over, the same as the sect skill on odd rounds.
  const cast = (abilityId: string, reason: string, targets: UnitState[] = foes): MonsterDecision | undefined =>
    canChoose(actor, getAbility(abilityId)) ? {
      order: { actorId: actor.id, abilityId, ...(targets.length > 0 ? { targetIds: targets.map((unit) => unit.id) } : {}) },
      reason: `${getAbility(abilityId).label}：${reason}`,
    } : undefined;
  const named = (label: string, reason: string) => act({ skill: (option) => option.ability.label === label, reason })(context);
  
  const config = getZhenmoConfig().bossAI;
  
  switch (stage) {
    case 1: {
      const cfg = config.stage1;
      return odd ? named(cfg.oddRoundAbility, "单数回合放疾风骤雨") : cast(cfg.evenRoundAbilityId, "双数回合放习坎冰结");
    }
    case 2: {
      const cfg = config.stage2;
      return turn === 1 ? cast(cfg.turn1AbilityId, "入场展开巽风魔阵", [])
        : turn <= cfg.turn2to3Threshold ? cast(cfg.turn2to3AbilityId, "第2、3回合放风卷残云", randomFoes(cfg.turn2to3TargetCount))
          : cast(cfg.laterAbilityId, "此后放飞花逐月", [randomFoe()]);
    }
    case 3: {
      const cfg = config.stage3;
      return turn % cfg.specialTurnModulo === cfg.specialTurnRemainder
        ? cast(cfg.specialAbilityId, "每3回合放天火契约")
        : cast(cfg.normalAbilityId, "其余回合放红莲业火", randomFoes(cfg.normalTargetCount));
    }
    case 4: {
      const cfg = config.stage4;
      if (!odd) return cast(cfg.evenRoundAbilityId, "双数回合放山崩地倾", randomFoes(cfg.evenTargetCount));
      const heroes = foes.filter(isHero);
      const weakest = (heroes.length > 0 ? heroes : foes)
        .sort((left, right) => healthRatio(left) - healthRatio(right) || left.id.localeCompare(right.id))[0]!;
      return cast(cfg.oddRoundAbilityId, "单数回合后土箴诫，点残血人物", [weakest]);
    }
    case 5: {
      const cfg = config.stage5;
      return odd ? cast(cfg.oddRoundAbilityId, "单数回合放九霄雷动") : cast(cfg.evenRoundAbilityId, "双数回合放锁神诀", [randomFoe()]);
    }
    case 6: {
      const cfg = config.stage6;
      return odd ? cast(cfg.oddRoundAbilityId, "单数回合放天河净水")
        : random() < cfg.evenChoiceProbability
          ? cast(cfg.evenChoice1AbilityId, "双数回合放翻江倒海", randomFoes(cfg.evenChoice1TargetCount))
          : cast(cfg.evenChoice2AbilityId, "双数回合放怒破九霄", [randomFoe()]);
    }
    default: return undefined;
  }
};

/**
 * Skill weight table: draws a move by the cast shares in `aiProfile.skillWeights` (Zhenmo minion shares are
 * observed from native battles).
 * If the drawn move is unusable right now (a heal when nobody is hurt, a seal when every target is already
 * controlled, a sealed skill), redraw from the rest; if all are unusable, the role tree takes over.
 */
const SKILL_TABLE_TREE: Node = (context) => weighted(...Object.entries(context.actor.aiProfile?.skillWeights ?? {})
  .map(([label, share]): [number, Node] => [share, act({ skill: (option) => option.ability.label === label, reason: `技能表抽中（占${share}%）` })]))(context);

// ---------- Boss phases ----------

/**
 * Telegraphed ultimate: when the boss shouted last round (or the interval comes around again after a shout), it
 * casts that phase's ultimate this round at the target named in the shout.
 * If the named target can no longer be chosen, it hits a random foe. If the boss is sealed and cannot cast, the
 * ultimate is missed (phases marked retry retry every round until cast); like the Zhenmo bosses, this is a
 * legitimate counterplay.
 */
const BOSS_BIG_MOVE: Node = (context) => {
  const { actor, state, foes, random } = context;
  const script = actor.aiProfile?.bossScript;
  if (!script || foes.length === 0) return undefined;
  const latest = new Map<string, BossShoutRecord>();
  for (const record of state.bossShouts?.[actor.id] ?? []) latest.set(record.phaseId, record);
  const due = [...latest.values()].filter((record) => {
    const phase = bossPhase(script, record.phaseId);
    if (!phase?.abilityId || state.round <= record.round) return false;
    if (phase.retryUntilCast) return record.castRound === undefined;
    return phase.repeatEvery ? (state.round - record.round - 1) % phase.repeatEvery === 0 : state.round === record.round + 1;
  }).sort((left, right) => right.round - left.round)[0];
  const phase = due ? bossPhase(script, due.phaseId) : undefined;
  if (!due || !phase?.abilityId) return undefined;
  const ability = getAbility(phase.abilityId);
  if (!canChoose(actor, ability)) return undefined;
  const marked = foes.filter((unit) => due.targetIds?.includes(unit.id));
  const targets = ability.targetSide === "none" ? []
    : ability.maximumTargets === 1 ? [marked[0] ?? foes[Math.floor(random() * foes.length)]!] : foes;
  return {
    order: { actorId: actor.id, abilityId: ability.id, ...(targets.length > 0 ? { targetIds: targets.map((unit) => unit.id) } : {}) },
    reason: `${ability.label}：第${due.round}回合喊话后放出预警大招`,
  };
};

/**
 * Boss behavior around the shout: tianjian xing only defends before its shout (leave it alone and it does nothing);
 * tianshang and tiansu use only the highest-power damage after their shout.
 */
const BOSS_STANCE: Node = (context) => {
  const { actor, state } = context;
  const script = actor.aiProfile?.bossScript;
  if (!script) return undefined;
  const shouted = (phaseId: string) => (state.bossShouts?.[actor.id] ?? []).some((record) => record.phaseId === phaseId);
  const phases = BOSS_SCRIPTS[script] ?? [];
  if (phases.some((phase) => phase.idleBefore && !shouted(phase.id))) {
    return { order: { actorId: actor.id, abilityId: "defend" }, reason: "还没被惹怒，只防御不出手" };
  }
  return phases.some((phase) => phase.berserk && shouted(phase.id))
    ? act({ skill: damage, choose: "strongest", reason: "转阶段后只用最强伤害" })(context) : undefined;
};

/**
 * The shout due this round: HP thresholds, fixed rounds, all our heroes down, and first ally down each shout once;
 * round-interval triggers shout whenever due; per-death triggers shout per downed count; sealed-foe-count
 * triggers shout again after their cooldown. At most one shout per round. Phases that name a target also pick
 * next round's target now.
 */
function dueBossShout(context: Context): RoundOrder["bossShout"] {
  const { actor, state, foes, random } = context;
  const script = actor.aiProfile?.bossScript;
  if (!script) return undefined;
  const records = state.bossShouts?.[actor.id] ?? [];
  const shouts = (phaseId: string) => records.filter((record) => record.phaseId === phaseId);
  // In non-player battles, enemy heroes leave the field when defeated: heroes knocked away (HP reaches zero and they leave) still count as down; those who fled do not.
  const heroAllies = Object.values(state.units).filter((unit) => unit.side === actor.side && unit.id !== actor.id && unit.kind === "hero"
    && (unit.condition === "active" || unit.condition === "downed" || unit.condition === "exited" && unit.hp === 0));
  const downedAllies = heroAllies.filter((unit) => unit.condition !== "active").length;
  const phase = (BOSS_SCRIPTS[script] ?? []).find(({ id, trigger }) => {
    const once = shouts(id).length === 0;
    if ("hpAtMost" in trigger) return once && healthRatio(actor) <= trigger.hpAtMost;
    if ("round" in trigger) return once && state.round === trigger.round;
    if ("alliesDown" in trigger) return once && heroAllies.length > 0 && downedAllies === heroAllies.length;
    if ("allyDown" in trigger) return trigger.allyDown === "first" ? once && downedAllies > 0 : downedAllies > shouts(id).length;
    if ("foesSealedAtLeast" in trigger) {
      const last = shouts(id).at(-1);
      return foes.filter(isSealed).length >= trigger.foesSealedAtLeast && (!last || state.round - last.round >= trigger.cooldown);
    }
    return state.round % trigger.every === trigger.offset;
  });
  if (!phase) return undefined;
  const heroes = foes.filter(isHero);
  const pool = heroes.length > 0 ? heroes : foes;
  const marked = phase.mark && pool.length > 0 ? pool[Math.floor(random() * pool.length)] : undefined;
  return { phaseId: phase.id, ...(marked ? { targetIds: [marked.id] } : {}) };
}

/** A boss shout does not use the action: the boss still acts this round, the command carries the shout, and the shout plays at round start. */
function withBossShout(node: Node): Node {
  return (context) => {
    const shout = dueBossShout(context);
    const decision = node(context);
    if (!decision || !shout) return decision;
    return { order: { ...decision.order, bossShout: shout }, reason: `喊话进入「${shout.phaseId}」阶段；${decision.reason}` };
  };
}

const TREES: Record<MonsterTreeId, Node> = {
  "star-captain": STAR_CAPTAIN_TREE,
  "zhenmo-boss": ZHENMO_BOSS_TREE,
  "skill-table": SKILL_TABLE_TREE,
};

// ---------- Whole tree ----------

/**
 * Adversity: only monsters with the group cleanse take this layer (support and sealer roles, and bosses); others skip it.
 * When three or more units on our side are sealed (following the Fantasy Westward Journey guixu rule "adversity:
 * sealed units >= 3"), the first monster in unit-id order that can cast it uses the group cleanse (jingqing jue)
 * when commands are issued, at most once per team per round.
 * Monster rage is locked at full, so it never fails for lack of rage.
 */
/** Adversity trigger: number of sealed units on our side. */
export const ADVERSITY_SEALED_THRESHOLD = 3;

const ADVERSITY: Node = (context) => {
  const { actor, allies, board } = context;
  if (board.adversityCast || actor.kind === "system" || !actor.abilityIds?.includes(ADVERSITY_ABILITY_ID)) return undefined;
  const sealed = sealedAllies(context);
  if (sealed.length < ADVERSITY_SEALED_THRESHOLD) return undefined;
  const ability = getAbility(ADVERSITY_ABILITY_ID);
  if (!canChoose(actor, ability) || !canPayAbilityCost(actor, ability, context.state)) return undefined;
  board.adversityCast = true;
  const others = allies.filter((unit) => unit.condition === "active" && !isSealed(unit));
  return {
    order: { actorId: actor.id, abilityId: ability.id, targetIds: [...sealed, ...others].slice(0, ability.maximumTargets).map((unit) => unit.id) },
    reason: `${ability.label}：己方${sealed.length}人被封，触发逆境`,
  };
};

/**
 * Minions with a dedicated tree (bosses excluded) first respond to the opposing threat, then walk the dedicated
 * tree: sealers seal the top threat first; supports first guard allies that would die or matter most.
 * Monsters without a dedicated tree already have these two branches in the role tree, so they are not repeated here.
 */
const MINION_THREAT_RESPONSE: Node = (context) => {
  const { actor } = context;
  if (!actor.aiProfile?.tree || actor.isBoss) return undefined;
  return actor.role === "control" ? SEAL_TOP_THREAT(context) : actor.role === "support" ? SUPPORT_GUARD(context) : undefined;
};

const MONSTER_TREE = withBossShout(select(
  BOSS_BIG_MOVE,
  BOSS_STANCE,
  ADVERSITY,
  MINION_THREAT_RESPONSE,
  (context) => context.actor.aiProfile?.tree ? TREES[context.actor.aiProfile.tree](context) : undefined,
  // Monsters do not distinguish hero and summon kinds; all go by battle role. Those with no sect and no role count as physical.
  (context) => ROLE_TREES[context.actor.role ?? "physical"](context),
  // Basic attack when no skill is usable (e.g. magic-sealed); defend only when basic attack is also unusable (fully sealed, resting).
  act({ skill: (option) => option.ability.id === "basicAttack", reason: "没有可用的技能，普通攻击" }),
  (context) => ({ order: { actorId: context.actor.id, abilityId: "defend" }, reason: "没有可用的有效行动，采取防御" }),
));

/** Same signature as the battle service's `npcPlanner`: the same snapshot and seed always produce the same commands. */
export function planMonsterOrders(state: BattleState, side: SideId, seed: number): RoundOrders {
  return planMonsterDecisions(state, side, seed).map((decision) => decision.order);
}

export function planMonsterDecisions(state: BattleState, side: SideId, seed: number): MonsterDecision[] {
  const random = seededRandom(seed);
  const board = { adversityCast: false };
  const allies = Object.values(state.units)
    .filter((unit) => unit.side === side && (unit.condition === "active" || unit.condition === "downed"));
  // Clones and mirror images act automatically through the resolver; no commands here.
  return Object.values(state.units)
    .filter((unit) => unit.side === side && unit.condition === "active"
      && !unit.id.includes("-soul-clone-") && !unit.id.includes("-corpse-mirror-"))
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((actor) => {
      const foes = visibleFoes(state, actor);
      return MONSTER_TREE({ state, actor, allies, foes, random, board, options: enumerateOptions(state, actor) })!;
    });
}

// ---------- Candidates ----------

/** Commands ignored when picking moves: defend is only a fallback; flee, summon and sect interference need extra parameters; the adversity special skill is used only by the adversity node; medicine is listed by the medicine bar. */
const EXCLUDED_ABILITY_IDS = new Set(["defend", "useItem", ADVERSITY_ABILITY_ID]);
const EXCLUDED_EFFECT_KINDS = new Set(["escape", "summon", "energyDisruption", "swapCombatSlices"]);

/** Lists this round's permitted and usable skills, special skills and medicine, each classified by use; one skill can serve several uses (jingxin shu both cleanses and heals). */
function enumerateOptions(state: BattleState, actor: UnitState): Option[] {
  const commands = actor.aiProfile?.commands ?? DEFAULT_COMMANDS;
  const options: Option[] = [];
  for (const ability of ownedAbilities(actor)) {
    if (EXCLUDED_ABILITY_IDS.has(ability.id)) continue;
    if (!commands.includes(commandOf(ability))) continue;
    if (flattenEffects(ability.effect).some((effect) => EXCLUDED_EFFECT_KINDS.has(effect.kind))) continue;
    if (!canChoose(actor, ability) || !canPayAbilityCost(actor, ability, state)) continue;
    options.push(...classify(state, actor, ability, legalTargets(state, actor, ability)).filter((option) => option.useful.length > 0));
  }
  // Guard is only for supports: when responding to a physical threat they take hits for allies that would die; other role trees do not use it.
  if (actor.role === "support" && commands.includes("skill") && canChoose(actor, getAbility("protect"))) {
    const protect = getAbility("protect");
    options.push({ ability: protect, command: "skill", use: "other",
      useful: legalTargets(state, actor, protect).filter((unit) => unit.id !== actor.id && unit.condition === "active") });
  }
  if (commands.includes("item")) options.push(...itemOptions(state, actor));
  return options;
}

/** Special skills are rage skills outside any sect; everything else (sect skills, monster-only skills, basic attack) counts as a skill. */
function commandOf(ability: AbilityDefinition): MonsterCommand {
  return ability.tags.includes("rage") && ability.sectId === undefined ? "special" : "skill";
}

/** Usable medicine from the unit's own medicine bar: revive, status-removal and HP medicine, keeping only targets it actually helps; mana-only medicine and wine are not considered by monsters. */
function itemOptions(state: BattleState, actor: UnitState): Option[] {
  const ability = getAbility("useItem");
  const owner = actor.combatItemOwnerId ? state.units[actor.combatItemOwnerId] : actor;
  if (!owner?.combatItemSlots || !canChoose(actor, ability)) return [];
  const allies = Object.values(state.units).filter((unit) => unit.side === actor.side && !unit.untargetable);
  return owner.combatItemSlots.flatMap((slot, index): Option[] => {
    if (!slot || slot.quantity <= 0) return [];
    const definition = getInventoryItem(slot.itemId);
    const entry = actor.kind === "hero" ? definition.interactions.battleCharacterUse : definition.interactions.battleSummonUse;
    const effect = definition.combatEffect;
    if (entry.function !== "useCombatItem" || effect?.kind !== "medicine") return [];
    const option = (use: Use, useful: UnitState[], unseals?: boolean): Option[] =>
      useful.length > 0 ? [{ ability, command: "item", use, ...(unseals ? { unseals } : {}), item: { slot: index, label: definition.label }, useful }] : [];
    if (effect.revive) return option("revive", allies.filter((unit) => unit.condition === "downed" && unit.revivable !== false));
    const active = allies.filter((unit) => unit.condition === "active");
    if (effect.cleanse) {
      const removable = medicineCleanseStatusIds(effect.cleanse);
      return option("cleanse", active.filter((unit) => unit.statuses.some((status) => removable.has(status.statusId))), removable.has("sealed"));
    }
    return effect.hp ? option("heal", active.filter((unit) => healthRatio(unit) < 1)) : [];
  });
}

function ownedAbilities(actor: UnitState): AbilityDefinition[] {
  const ids = actor.kind === "summon"
    ? ["basicAttack", ...(actor.abilityIds ?? [])]
    : [...(actor.kind === "hero" ? actor.abilityIds ?? [] : []), "basicAttack"];
  // Unified lookup: besides the base skill table there are hero-dungeon and Zhenmo monster-only skills, which must also reach the candidates.
  return [...new Set(ids)].map((id) => getAbility(id)).filter((ability): ability is AbilityDefinition => Boolean(ability));
}

function legalTargets(state: BattleState, actor: UnitState, ability: AbilityDefinition): UnitState[] {
  if (ability.targetSide === "none") return [actor];
  const offensive = ability.targetSide === "enemy" || ability.targetSide === "any" && isDamaging(ability);
  const conditions = ability.targetConditions ?? ["active"];
  const candidates = offensive
    ? visibleFoes(state, actor, ability)
    : Object.values(state.units).filter((unit) => unit.side === actor.side && !unit.untargetable
      && conditions.includes(unit.condition as "active" | "downed")
      && !(ability.excludesSelf && unit.id === actor.id));
  const pool = candidates.filter((unit) => ability.targetKind === undefined || unit.kind === ability.targetKind);
  if (!offensive || !isDamaging(ability)) return pool;
  const kind = ability.tags.includes("physical") && !ability.tags.includes("spell") ? "physical"
    : ability.tags.includes("spell") && !ability.tags.includes("physical") ? "magic" : undefined;
  if (!kind) return pool;
  const immunity = kind === "physical" ? "physical-immune" : "magic-immune";
  return pool.filter((unit) => !unit.towerMechanics?.includes(immunity));
}

/**
 * Classifies by use and keeps only targets the option actually helps: no reapplying a status already present or
 * to seal-immune units, no healing full-HP units, only reviving revivable units, and no cleansing when our unit
 * carries no status from the other side. Skills that both cleanse and heal are listed under both uses.
 */
function classify(state: BattleState, actor: UnitState, ability: AbilityDefinition, targets: UnitState[]): Option[] {
  const effects = flattenEffects(ability.effect);
  const command = commandOf(ability);
  const option = (use: Use, useful: UnitState[], unseals?: boolean): Option => ({ ability, command, use, ...(unseals ? { unseals } : {}), useful });
  if (effects.some((effect) => effect.kind === "revive")) {
    return [option("revive", targets.filter((unit) => unit.condition === "downed" && unit.revivable !== false))];
  }
  const options: Option[] = [];
  const cleanse = effects.find((effect): effect is Extract<AbilityEffect, { kind: "cleanse" }> => effect.kind === "cleanse");
  if (cleanse && targets.every((unit) => unit.side === actor.side)) {
    const removable = (status: StatusInstance) => !(cleanse.excludeStatusIds ?? []).includes(status.statusId)
      && fromSide(state, status) === oppositeSide(actor.side);
    options.push(option("cleanse", cleanse.mode === "positive" ? [] : targets.filter((unit) => unit.statuses.some(removable)),
      cleanse.mode !== "positive" && !(cleanse.excludeStatusIds ?? []).includes("sealed")));
  } else if (cleanse) {
    return [option("other", targets.filter((unit) => cleanse.mode !== "negative" && unit.statuses.some((status) => fromSide(state, status) === unit.side)))];
  }
  const statusIds = effects.filter((effect): effect is Extract<AbilityEffect, { kind: "status" }> => effect.kind === "status")
    .map((effect) => effect.statusId as string);
  const fresh = targets.filter((unit) => !unit.statuses.some((status) => statusIds.includes(status.statusId))
    && !(statusIds.includes("sealed") && unit.statuses.some((status) => status.statusId === "sealImmune")));
  if (effects.some((effect) => effect.kind === "heal")) {
    // Heal plus buff (luohan jinshen, linggua sanjie): if the target already has this skill's status, the whole skill does nothing to it, so healing and buffing count only targets without it.
    const statusParts = effects.filter((effect): effect is Extract<AbilityEffect, { kind: "status" }> => effect.kind === "status");
    const open = targets.filter((unit) => !statusParts.some((part) => skillStatusAlreadyPresent(unit, part, ability.id, ability)));
    options.push(option("heal", open.filter((unit) => unit.condition === "active" && healthRatio(unit) < 1)));
    if (statusIds.length > 0) options.push(option("buff", fresh.filter((unit) => open.includes(unit))));
  }
  if (options.length > 0) return options;
  if (isDamaging(ability)) return [option("damage", targets)];
  const guard = effects.map((effect) => effect.kind === "soulFormula" ? GUARD_FORMULAS[effect.formula] : undefined).find(Boolean);
  if (guard) return [option("buff", targets.filter((unit) => unit.side === actor.side && !unit.statuses.some((status) => status.statusId === guard.statusId)))];
  if (statusIds.length > 0) return [option(targets.some((unit) => unit.side !== actor.side) ? "seal" : "buff", fresh)];
  return [option("other", targets)];
}

// ---------- Utilities ----------

/** Frozen units (xikan freeze, hanfeng xiying) cannot be attacked at all and are not targets. */
function visibleFoes(state: BattleState, actor: UnitState, ability = getAbility("basicAttack")): UnitState[] {
  return Object.values(state.units).filter(unit => unit.side !== actor.side && unit.condition === "active"
    && !unit.statuses.some(status => status.statusId === "formationFrozen")
    && orderTargetMode(state, actor, unit, ability) === "direct");
}

function clickPriority(unit: UnitState, pool: UnitState[]): number {
  return (unit.statuses.some(status => status.statusId === "stealthed") ? 2 : 0) + (dying(unit, pool) ? 1 : 0);
}

/** Threat from the monster's view: support 3, sealer 2, other heroes 1, summons 0. */
function threat(unit: UnitState): number {
  if (unit.kind !== "hero") return 0;
  return unit.role === "support" ? 3 : unit.role === "control" ? 2 : 1;
}

/** How much a unit on our side matters: boss 3, damage-dealer role 2, others 1; monsters do not distinguish hero and summon kinds. */
function worth(unit: UnitState): number {
  if (unit.isBoss) return 3;
  return unit.role === "physical" || unit.role === "spell" ? 2 : 1;
}

function isSealed(unit: UnitState): boolean {
  return unit.statuses.some((status) => status.statusId === "sealed");
}

function fromSide(state: BattleState, status: StatusInstance): SideId | undefined {
  const sourceId = "sourceId" in status ? status.sourceId : undefined;
  return sourceId ? state.units[sourceId]?.side : undefined;
}

function power(option: Option): number {
  return estimatedPower(option.ability.effect);
}

function reach(option: Option): number {
  return Math.min(option.useful.length, option.ability.maximumTargets);
}

function weightedPick<T>(items: T[], weight: (item: T) => number, random: () => number): T {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  let roll = random() * total;
  for (const item of items) {
    roll -= weight(item);
    if (roll < 0) return item;
  }
  return items[items.length - 1] as T;
}

function maxBy<T>(items: T[], score: (item: T) => number): T {
  let chosen = items[0] as T;
  let chosenScore = score(chosen);
  for (const item of items.slice(1)) {
    const value = score(item);
    if (value > chosenScore) { chosen = item; chosenScore = value; }
  }
  return chosen;
}

function shuffle<T>(items: T[], random: () => number): void {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [items[index], items[swapIndex]] = [items[swapIndex] as T, items[index] as T];
  }
}

function seededRandom(seed: number): () => number {
  let value = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    value = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
    value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
    value ^= value >>> 15;
    return (value >>> 0) / 0x100000000;
  };
}

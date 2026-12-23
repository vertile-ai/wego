import { unitSkillLevel } from "./skill-level";
import { canPayAbilityCost } from "./ability-availability";
import { abilities, getAbility } from "./abilities";
import { canChoose, estimateStrikes, flattenEffects, healthRatio, oppositeSide } from "./ai-core";
import { createBattleUnit } from "./unit";
import { calculateDamage, type StrikeScale } from "./rules";
import { isGhostCreature } from "./summon-skills";
import { isTowerCommonerCloneId } from "./tower-mechanics";
import type { AbilityDefinition, BattleState, SideId, UnitId, UnitState } from "./types";

/** Chained battle (all six Zhenmo stage-one fights in one battle): when another stage follows this one, top up fully before clearing this stage. */
export interface ContinuousBattle {
  moreStagesAhead: boolean;
  /** Rounds of this stage that have already started with only the kept monster left; top-up lasts at most REFILL_ROUND_LIMIT rounds. */
  refillRoundsUsed?: number;
  /** The next stage opens with tiandi hufa: during this stage's top-up, fill the rage (by wine) of the support carrying tiandi hufa, who spends no rage this stage. */
  chargeWard?: boolean;
  /** This round is the first round of the stage where tiandi hufa should be cast. */
  castWard?: boolean;
  /** During top-up, heroes take large one-per-slot medicine such as xuehuan dan and huanling san; otherwise use only opened slots and medicine that stacks several per slot, saving the ten-slot allowance for harder stages later. */
  generousMedicine?: boolean;
}

/** Top-up lasts at most three rounds; after the third round, finish the kept monster whether or not top-up is complete. */
export const REFILL_ROUND_LIMIT = 3;
/** Tiandi hufa: halves magic damage taken by our whole side for three rounds; needs full rage of 150. */
export const WORLD_WARD_ID = "rage_world_ward";

/** This round's team plan, rederived from the current situation every round and not kept across rounds. */
export interface TeamPlan {
  linked?: boolean;
  /** Focus target: single-target damage and summons all hit it, switching only after it dies. */
  focusId?: UnitId;
  /** Chained battle: the monster kept to the end; do not hit it, and seal it for top-up after the other enemies are cleared. */
  keeperId?: UnitId;
  /** Chained battle: only the kept monster is left; stop all damage, seal it, refill HP and mana, revive downed heroes, and resummon summons. */
  refill: boolean;
}

/** Top-up target line: hero HP and mana and summon HP count as full at this level. */
export const REFILL_HERO_HP = 0.95;
export const REFILL_HERO_MP = 0.9;
export const REFILL_SUMMON_HP = 0.9;

/** When an enemy ghost is this many rounds from reviving, the kept monster must be finished; ghost status counts as knocked out, so clearing the last enemy before the revive clears the stage. */
const GHOST_DEADLINE_ROUNDS = 2;

type SummonState = Extract<UnitState, { kind: "summon" }>;

export function planTeam(
  state: BattleState,
  side: SideId,
  continuous: ContinuousBattle | undefined,
  summonReserves: Partial<Record<UnitId, SummonState[]>> | undefined,
): TeamPlan {
  const enemies = Object.values(state.units).filter((unit) => unit.side === oppositeSide(side) && unit.condition === "active");
  const defenders = Object.values(state.units).filter((unit) => unit.side === side && unit.kind === "hero" && unit.condition === "active");
  // Shared damage makes it impossible to spare one linked enemy by skipping its slot.
  const linked = enemies.filter(unit => unit.guixuAffixes?.includes("tongtiao")).length > 1;
  const keeper = continuous?.moreStagesAhead && !linked ? chooseKeeper(enemies, defenders) : undefined;
  // Yijie keeps its guard until the other stars fall and the boss casts its revival.
  const guarded = enemies.find(unit => unit.aiProfile?.bossScript === "yijie-shen"
    && !state.bossShouts?.[unit.id]?.some(record => record.phaseId === "guiwei" && record.castRound !== undefined));
  const stars = guarded && enemies.filter(unit => unit.kind === "hero" && !unit.isBoss);
  const focus = (stars?.length ? stars : enemies)
    .filter((unit) => unit.id !== keeper?.id)
    // An uncleared commoner body keeps copying itself, so focus fire hits the commoner body first, then clones, ahead of the boss.
    .sort((left, right) => commonerRank(right) - commonerRank(left)
      || focusScore(right, defenders) - focusScore(left, defenders) || left.id.localeCompare(right.id))[0];
  const refill = keeper !== undefined && enemies.length === 1
    && (continuous?.refillRoundsUsed ?? 0) < REFILL_ROUND_LIMIT
    && beforeEnemyGhostsRevive(state, side)
    && !refilled(state, side, summonReserves, continuous?.chargeWard === true);
  // When only the kept monster is left and no top-up is needed (already full, enemy ghost about to revive), finish it instead of keeping it.
  // Top up even when the mana-draining seal cannot hold it: other units defend, one minion deals little damage, and the sealer recovers mana meanwhile.
  const keep = keeper !== undefined && (enemies.length > 1 || refill);
  return {
    ...(focus === undefined ? {} : { focusId: focus.id }),
    ...(keep ? { keeperId: keeper.id } : {}),
    refill,
    linked,
  };
}

/**
 * The kept monster: not a ghost monster (ghost monsters revive at full HP five rounds after falling, so keeping
 * one is pointless); minions first, the boss only if no minion can be kept;
 * among those, the lowest ratio of threat to max HP: hits lightly and has a thick HP pool, so it is unlikely to
 * fall to counterattacks when a seal misses.
 * Chosen only from the monster's own stats, not current HP, so the same monster is picked every round of a stage
 * and the choice does not change mid-fight.
 */
function chooseKeeper(enemies: UnitState[], defenders: UnitState[]): UnitState | undefined {
  return enemies
    .filter((unit) => !isGhostMonster(unit))
    .sort((left, right) => Number(isBoss(left)) - Number(isBoss(right))
      || keeperRisk(left, defenders) - keeperRisk(right, defenders) || left.id.localeCompare(right.id))[0];
}

function keeperRisk(unit: UnitState, defenders: UnitState[]): number {
  return threat(unit, defenders, false) / Math.max(1, unit.baseStats.maxHp);
}

/**
 * Focus target score: threat divided by remaining HP, so the same damage removes the most threat first.
 * Ghost monsters revive at full HP five rounds after falling, so they go last: when the last enemy falls, ghosts
 * also count as knocked out and the stage clears.
 */
function focusScore(unit: UnitState, defenders: UnitState[]): number {
  return threat(unit, defenders) / Math.max(1, unit.hp) * (isGhostMonster(unit) ? 0.3 : 1);
}

/** Base power of an ordinary single-target spell, for estimating magic threat. */
const STANDARD_SPELL_POWER = 220;

/**
 * Threat: total damage it would deal to our heroes in one round (using average physical and magic defense) by the
 * official damage formulas, with extra weight for support and sealer heroes.
 * Units with skills use their harshest damage skill: per-target damage x segments x maximum targets; skills that
 * need a state such as beast form use the physical attack added by the skill that grants that state (feihai
 * dirin first casts shoushen futi, then flying strike hits five next round).
 * Enemy spells whose power cannot be read are estimated as an ordinary single-target spell; at minimum, the larger
 * of basic attack and ordinary single-target spell.
 */
export function threat(unit: UnitState, defenders: UnitState[], byAbilities = true): number {
  const average = (pick: (entry: UnitState) => number) => defenders.length === 0 ? 0
    : defenders.reduce((sum, entry) => sum + pick(entry), 0) / defenders.length;
  const defense = { physical: average((entry) => entry.baseStats.physicalDefense), magic: average((entry) => entry.baseStats.magicDefense) };
  const hit = (kind: "physical" | "magic", basePower: number, attackBonusBps = 0, scale?: StrikeScale, ability?: AbilityDefinition) => calculateDamage({
    strike: scale, kind, abilityId: ability?.id, panelPhysicalAttack: unit.baseStats.physicalAttack,
    skillLevel: unitSkillLevel(unit, ability?.id),
    targetCount: ability && kind === "magic" && !ability.ignoresGroupAttackRule
      ? Math.min(ability.maximumTargets, defenders.length) : 1,
    attack: Math.floor((kind === "physical" ? unit.baseStats.physicalAttack : unit.baseStats.magicAttack) * (10_000 + attackBonusBps) / 10_000),
    defense: defense[kind], basePower, level: unit.level,
  }).damageForce;
  const owned = (unit.kind === "system" ? [] : unit.abilityIds ?? [])
    .map((id) => getAbility(id)).filter((ability): ability is AbilityDefinition => Boolean(ability));
  const statusAttackBonus = (statusId: string) => Math.max(0, ...owned.flatMap((ability) => flattenEffects(ability.effect))
    .map((effect) => effect.kind === "status" && effect.statusId === statusId ? effect.physicalAttackBonusBps ?? 0 : 0));
  const best = Math.max(hit("physical", 0), hit("magic", STANDARD_SPELL_POWER), ...(byAbilities ? owned : []).map((ability) => {
    const bonus = ability.requiresStatus === undefined ? 0 : statusAttackBonus(ability.requiresStatus);
    const perTarget = flattenEffects(ability.effect).reduce((sum, effect) => {
      if (effect.kind === "damage" && (effect.damageKind === "physical" || effect.damageKind === "magic")) {
        return sum + hit(effect.damageKind, effect.basePower ?? 0, bonus, undefined, ability);
      }
      if (effect.kind === "multiDamage" && (effect.damageKind === "physical" || effect.damageKind === "magic")) {
        return sum + estimateStrikes(unit, ability, effect, (kind, power, scale) => hit(kind, power, bonus, scale, ability));
      }
      return sum;
    }, 0)
      // Enemy spells whose power cannot be read, such as yuhun fajue, Zhenmo boss ultimates and fixed damage, are estimated at ordinary single-target spell power.
      || (ability.targetSide === "enemy" && ability.tags.includes("spell") && flattenEffects(ability.effect)
        .some((effect) => effect.kind === "soulFormula" || effect.kind === "zhenmoBossSkill" || effect.kind === "fixedDamage")
        ? hit("magic", STANDARD_SPELL_POWER) : 0);
    return perTarget * Math.max(1, Math.min(ability.maximumTargets, defenders.length || 1));
  }));
  const role = unit.kind === "hero" ? unit.role : undefined;
  return best * (role === "support" ? 1.6 : role === "control" ? 1.3 : 1);
}

/** Ghost monster: carries the ghost skill or enters with the ghost revive trait; same check as the resolver. */
export function isGhostMonster(unit: UnitState): boolean {
  // Ghost monsters are system monsters and only appear in non-player battles.
  return unit.kind === "summon" && isGhostCreature(createBattleUnit(unit, "pve"));
}

/** Shenmo tower commoner: the body copies a full-HP clone at round end when a slot is free; clones do not copy, but count as commoners and are still cleared first by single-target damage. */
export function isCommoner(unit: UnitState): boolean {
  return commonerRank(unit) > 0;
}

/** Commoner focus order: body 2 (cloning stops only when it falls), clone 1, others 0. */
export function commonerRank(unit: UnitState): number {
  if (unit.towerMechanics?.includes("commoner-clone") === true) return 2;
  return unit.cloneSourceId !== undefined && isTowerCommonerCloneId(unit.id) ? 1 : 0;
}

export function isBoss(unit: UnitState): boolean {
  return unit.id.includes("boss") || unit.id.includes("leader");
}

/** Both physical and magic are sealed: confusion (luanshen) is not a seal, and skill-only seals (zhuihun pojia) still allow basic attacks, so neither counts as fully sealed. */
export function isFullySealed(unit: UnitState): boolean {
  return unit.statuses.some((status) => status.statusId === "sealed"
    && (status.restriction === "all" || status.restriction === "physicalAndSpell"));
}

/** How fully a seal skill seals: 2 for both physical and magic, 1 for partial, 0 for no seal. */
export function sealStrength(ability: AbilityDefinition): number {
  return Math.max(0, ...flattenEffects(ability.effect).map((effect) => effect.kind !== "status" || effect.statusId !== "sealed" ? 0
    : effect.restriction === "all" || effect.restriction === "physicalAndSpell" ? 2 : 1));
}

/** Stall for top-up only while enemy ghosts are far from reviving; when one is about to revive, finish the last enemy first. */
function beforeEnemyGhostsRevive(state: BattleState, side: SideId): boolean {
  return Object.values(state.units)
    .filter((unit) => unit.side !== side && unit.condition === "ghost")
    .every((unit) => unit.kind !== "summon" || (unit.reviveRoundsRemaining ?? 0) > GHOST_DEADLINE_ROUNDS);
}

/** Skills that add attack to our side (such as qielan zhanqi); during top-up, once HP and mana are full, supports apply them to damage dealers. */
export function attackBuffAbilities(unit: UnitState): AbilityDefinition[] {
  const ids = unit.kind === "system" ? [] : unit.abilityIds ?? [];
  return ids.map((id) => abilities[id]).filter((ability): ability is AbilityDefinition => Boolean(ability))
    .filter((ability) => ability.targetSide === "ally" && !ability.tags.includes("rage")
      && flattenEffects(ability.effect).some((effect) => effect.kind === "status" && effect.statusId === "attackUp"));
}

/** Heroes to receive attack buffs during top-up: physical and magic damage dealers. */
export function wantsAttackBuff(unit: UnitState): boolean {
  return unit.kind === "hero" && unit.condition === "active" && (unit.role === "physical" || unit.role === "spell")
    && !unit.statuses.some((status) => status.statusId === "attackUp");
}

/**
 * Whether top-up is complete: all heroes standing with HP and mana at the line; each hero's summon on the field
 * with HP at the line;
 * a dead summon with a reserve still summonable, or our own ghost summon still counting down, means not complete.
 * After HP and mana, damage dealers also need an attack buff (when a support can give it); when the next stage
 * opens with tiandi hufa, the support carrying it also needs full rage.
 */
function refilled(state: BattleState, side: SideId, summonReserves: Partial<Record<UnitId, SummonState[]>> | undefined, chargeWard: boolean): boolean {
  const ours = Object.values(state.units).filter((unit) => unit.side === side);
  const buffers = ours.filter((unit) => unit.condition === "active" && attackBuffAbilities(unit).some((ability) => canChoose(unit, ability)
    && canPayAbilityCost(unit, ability, state)));
  if (buffers.length > 0 && ours.some(wantsAttackBuff)) return false;
  const ward = abilities[WORLD_WARD_ID];
  if (chargeWard && ward && ours.some((unit) => unit.kind === "hero" && unit.role === "support" && unit.condition === "active"
    && unit.abilityIds?.includes(WORLD_WARD_ID) && unit.rage < (ward.rageCost ?? 150))) return false;
  for (const unit of ours) {
    if (unit.kind === "hero") {
      if (unit.condition === "downed") return false;
      if (unit.condition !== "active") continue;
      if (healthRatio(unit) < REFILL_HERO_HP) return false;
      if (unit.mpLocked !== true && unit.baseStats.maxMp > 0 && unit.mp / unit.baseStats.maxMp < REFILL_HERO_MP) return false;
      const summons = ours.filter((entry) => entry.kind === "summon" && entry.summonOwnerId === unit.id);
      const activeSummon = summons.find((entry) => entry.condition === "active");
      if (!activeSummon && summons.some((entry) => entry.condition === "ghost")) return false;
      if (!activeSummon && (summonReserves?.[unit.id]?.length ?? 0) > 0) return false;
    } else if (unit.kind === "summon" && unit.condition === "active" && healthRatio(unit) < REFILL_SUMMON_HP) {
      return false;
    }
  }
  return true;
}

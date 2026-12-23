import { abilities, getAbility } from "./abilities";
import { petJob, reserveJobs, spellPressure, type PetJob } from "./summon-plan";
import { isOrderAccepted } from "./order-validation";
import { orderTargetMode } from "./round/targets";
import { medicineCleanseStatusIds } from "./medicine-cleanse";
import { canPayAbilityCost } from "./ability-availability";
import { abilityMpCost, meetsAbilitySkillLevel } from "./skill-level";
import type { AbilityDefinition, AbilityEffect, BattleEvent, BattleState, RoundOrder, SideId, StatusInstance, UnitId, UnitState } from "./types";
import { combatItemSlotBlocked, getInventoryItem, itemAmount, type CombatItemEffect, type ItemQuality } from "./inventory";
import { abilityDamageKind, activeOwnerPet, bypassesMagicImmunity, canChoose, DAMAGE_EFFECT_KINDS, estimatedPower, flattenEffects, healthRatio, immuneTo, isDamaging, oppositeSide, petDamageKinds } from "./ai-core";
import { createBattleRandom } from "./battle-random";
import { calculateDamage } from "./rules";
import { immunityBlocksStatus, isSealTypeStatusId, skillStatusAlreadyPresent } from "./round/status";
import { resolveRound } from "./resolve-round";
import { expectedDamagePerTarget, forgoneOutput, supportContext, supportPriority, supportValue, valuedSupport, type SupportContext, type SupportEffects } from "./support-value";
import { planMonsterOrders } from "./monster-ai";
import { attackBuffAbilities, commonerRank, isBoss, isCommoner, isFullySealed, isGhostMonster, planTeam, REFILL_HERO_HP, sealStrength, REFILL_HERO_MP, REFILL_SUMMON_HP, threat, wantsAttackBuff, WORLD_WARD_ID, type ContinuousBattle, type TeamPlan } from "./team-plan";

export interface TacticalOrderDecision {
  order: RoundOrder;
  priority: number;
  reason: string;
  /** Team coordination claim key: seals use "seal:target", statuses "status:target"; only one unit executes it per round. */
  claim?: string;
  /** An order that actually refills during the continuous-battle refill phase (heal, medicine, revive, summon, seal the kept monster). */
  refill?: true;
  /** Re-summon when the unit has no summon on the field: the behavior tree ranks it above everything else. */
  summonCall?: true;
  /** When the boss is physically immune and this physical-attack summon cannot hurt any remaining enemy, swap it for a magic pet (the only exception to never swapping an active summon). */
  summonSwap?: true;
  /** Effect kinds read from the resolution simulation (soulFormula, etc.): the behavior tree treats them as revive, unseal, dispel or heal. */
  effects?: SupportEffects;
}

type RankResult = { priority: number; reason: string; effects?: SupportEffects };

export interface TacticalAiOptions {
  /** Keeps a fixed default order for downed characters; temporary conditions are checked when they act after being revived. */
  includeDownedHeroes?: boolean;
  preferredAbilityIds?: Partial<Record<UnitId, string>>;
  configuredAbilityIds?: Partial<Record<UnitId, string>>;
  /** When false, medicines and wine are not considered; allowed by default. */
  allowItems?: boolean;
  /** When false, divine skills tagged `rage` are not considered; allowed by default. */
  allowRage?: boolean;
  /** Continuous battle (Zhenmo, etc.): while more stages follow, keep one monster sealed before clearing and refill first. */
  continuous?: ContinuousBattle;
  /** Total HP this side actually lost over the last two rounds (computed by the caller from battle events, see `recentDamageTaken`); when absent, threat is judged by enemy count only. */
  recentDamageTaken?: number;
  /** Recent battle events (at least the last two rounds), used to estimate physical and magic damage each ally takes per round; when absent, estimated from enemy threat. */
  recentEvents?: readonly BattleEvent[];
  /** Reserve summons each character can call in now; when given, a fallen summon is replaced. */
  summonReserves?: Partial<Record<UnitId, Array<Extract<UnitState, { kind: "summon" }>>>>;
  /** Character behavior tree: reorders each unit's candidates before team coordination (claims, medicine bar, kept monster); the first item is the unit's top choice. */
  reorder?: (actor: UnitState, candidates: TacticalOrderDecision[]) => TacticalOrderDecision[];
}

type TacticalActor = Extract<UnitState, { kind: "hero" | "summon" | "nascent-spirit" }>;

/** Re-evaluates every active unit from the current server snapshot; it stores no turn plan. */
export function planTacticalOrders(
  state: BattleState,
  side: SideId,
  options: TacticalAiOptions = {},
): TacticalOrderDecision[] {
  const actors = Object.values(state.units)
    .filter((unit) => unit.side === side && (unit.condition === "active"
      || options.includeDownedHeroes === true && unit.kind === "hero" && unit.condition === "downed")
      && (unit.kind === "hero" || unit.kind === "summon" || unit.kind === "nascent-spirit"))
    .filter(isTacticalActor)
    .sort((left, right) => left.id.localeCompare(right.id));
  return rankTeam(state, side, actors, options).map((decisions) => decisions[0]);
}

/** All candidate orders of each acting unit, by tactical priority from high to low; the first item is what `planTacticalOrders` picks. */
export function rankTacticalOrders(
  state: BattleState,
  side: SideId,
  options: TacticalAiOptions = {},
): TacticalOrderDecision[][] {
  const actors = Object.values(state.units)
    .filter((unit) => unit.side === side && (unit.condition === "active"
      || options.includeDownedHeroes === true && unit.kind === "hero" && unit.condition === "downed"))
    .filter(isTacticalActor)
    .sort((left, right) => left.id.localeCompare(right.id));
  return rankTeam(state, side, actors, options);
}

/**
 * Sets the team plan first (focus target, the monster kept in continuous battles, whether to refill), then ranks and coordinates each unit.
 * If no unit has a refill order left during the refill phase (medicine used up, cannot refill), stalling is abandoned and the last monster is finished normally.
 */
function rankTeam(state: BattleState, side: SideId, actors: TacticalActor[], options: TacticalAiOptions): TacticalOrderDecision[][] {
  const plan = options.configuredAbilityIds ? { refill: false } : planTeam(state, side, options.continuous, options.summonReserves);
  const jobs = options.summonReserves && reserveJobs(state, side, options.summonReserves);
  const reorder = options.reorder ?? ((_actor: UnitState, candidates: TacticalOrderDecision[]) => candidates);
  const support = options.configuredAbilityIds ? undefined : supportContext(state, side, plan.focusId, options.recentEvents);
  // The player tree can add orders while re-ranking. Check before claiming team targets.
  const rank = (plan: TeamPlan) => coordinateTeam(state, actors.map(actor => {
    const choices = reorder(actor, rankActor(state, actor, options, plan, support, jobs?.get(actor.id)))
      .filter(({ order }) => isOrderAccepted(state, side, order));
    return choices.length ? choices : [decision(actor, "defend", [], -500, "没有合法候选，防御")];
  }));
  const ranked = rank(plan);
  if (plan.refill && !ranked.some((decisions) => decisions[0]?.refill === true && !decisions[0].claim?.startsWith("seal:"))) {
    return rank({ ...plan, refill: false, keeperId: undefined });
  }
  return plan.keeperId !== undefined && !plan.refill ? spareKeeper(state, ranked, plan.keeperId) : ranked;
}

/** At most this many acting units are changed to protect the kept monster; beyond that, no more blocking and the original orders stand. */
const SPARE_KEEPER_ATTEMPTS = 6;
/** Random samples for the simulation: damage has variance and crits, so block if the kept monster falls in any sample. */
const SPARE_KEEPER_SAMPLES = 3;

/**
 * In continuous battles, when the focus target falls mid-round, later single-target attacks retarget remaining enemies and
 * often kill the kept monster too. This simulates one round with this round's orders (enemies do not act); if the kept
 * monster falls, it finds the unit that dealt the last hit and switches it to its next choice that deals no damage
 * (heal, medicine, defend), then simulates again until the monster survives.
 */
function spareKeeper(state: BattleState, ranked: TacticalOrderDecision[][], keeperId: UnitId): TacticalOrderDecision[][] {
  const result = ranked.map((decisions) => [...decisions]);
  const keeperSide = state.units[keeperId]!.side;
  for (let attempt = 0; attempt < SPARE_KEEPER_ATTEMPTS; attempt += 1) {
    const orders = result.flatMap((decisions) => decisions[0] ? [decisions[0].order] : []);
    let index = -1;
    let died = false;
    for (let sample = 0; sample < SPARE_KEEPER_SAMPLES && !died; sample += 1) {
      // Enemies resolve with the real monster behavior tree, so deaths from counters and recoil are included.
      const enemyOrders = planMonsterOrders(state, keeperSide, state.round * 31 + sample);
      const events = resolveRound(state, [...orders, ...enemyOrders],
        { random: createBattleRandom(`spare-keeper-${state.round}-${sample}`) }).events;
      const hits = events.filter((entry): entry is Extract<BattleEvent, { type: "DamageApplied" }> =>
        entry.type === "DamageApplied" && entry.targetId === keeperId);
      const fatal = hits.findIndex((entry) => entry.hpAfter <= 0);
      if (fatal < 0) continue;
      died = true;
      // Search back from the fatal hit for the nearest unit that actively hit it; counters and recoil are not orders and cannot be changed.
      for (let hit = fatal; hit >= 0 && index < 0; hit -= 1) {
        index = result.findIndex((decisions) => decisions[0]?.order.actorId === hits[hit]!.sourceId
          && isDamaging(getAbility(decisions[0].order.abilityId)));
      }
    }
    if (!died || index < 0) return result;
    const decisions = result[index]!;
    const safe = decisions.findIndex((entry) => !isDamaging(getAbility(entry.order.abilityId)) || entry.order.abilityId === "useItem");
    const fallback = safe >= 0 ? decisions[safe]! : decision(state.units[decisions[0]!.order.actorId]!, "defend", [], 0, "留下最后一只怪，不再出手");
    result[index] = [{ ...fallback, reason: `${fallback.reason}（留下最后一只怪，这一下不打）` },
      ...decisions.filter((entry) => entry !== fallback)];
  }
  return result;
}

/**
 * Team coordination: units whose top choice has higher priority claim first; in one round, two units never seal the same
 * enemy or apply the same status to the same target.
 * The medicine bar comes from the shared bag; when a slot is not yet activated by this group, or only one item is left, only
 * one unit may use it in a round, and later users would miss.
 * Units claiming later skip claimed choices and use their next candidate; units are returned in their original order.
 */
function coordinateTeam(state: BattleState, ranked: TacticalOrderDecision[][]): TacticalOrderDecision[][] {
  const claimed = new Set<string>();
  const result = [...ranked];
  const order = ranked.map((decisions, index) => ({ decisions, index }))
    .sort((left, right) => (right.decisions[0]?.priority ?? 0) - (left.decisions[0]?.priority ?? 0) || left.index - right.index);
  const claimsOf = (entry: TacticalOrderDecision) => [entry.claim, itemSlotClaim(state, entry)].filter((key): key is string => key !== undefined);
  for (const { decisions, index } of order) {
    const open = decisions.filter((entry) => claimsOf(entry).every((key) => !claimed.has(key)));
    const chosen = open.length > 0 ? open : decisions;
    if (chosen[0]) for (const key of claimsOf(chosen[0])) claimed.add(key);
    result[index] = chosen;
  }
  return result;
}

function itemSlotClaim(state: BattleState, entry: TacticalOrderDecision): string | undefined {
  const itemSlot = entry.order.abilityId === "useItem" ? entry.order.itemSlot : undefined;
  if (itemSlot === undefined) return undefined;
  const actor = state.units[entry.order.actorId];
  const owner = state.units[actor?.combatItemOwnerId ?? entry.order.actorId];
  const quantity = actor?.combatItemSlots?.[itemSlot]?.quantity ?? 0;
  return owner?.combatItemActivated?.includes(itemSlot) && quantity > 1 ? undefined : `slot:${itemSlot}`;
}

function rankActor(state: BattleState, actor: TacticalActor, options: TacticalAiOptions, plan: TeamPlan, support?: SupportContext, job?: PetJob): TacticalOrderDecision[] {
  const preferredAbilityId = options.configuredAbilityIds?.[actor.id] ?? options.preferredAbilityIds?.[actor.id];
  const enemies = activeUnits(state, oppositeSide(actor.side));
  if (options.configuredAbilityIds) {
    // Fixed player auto orders do not take part in tactical ranking and use no items or other resource skills.
    for (const abilityId of [...new Set([preferredAbilityId ?? "basicAttack", "basicAttack"])]) {
      const ability = ownedAbilities(actor).find((entry) => entry.id === abilityId);
      const awaitingRevival = actor.kind === "hero" && actor.condition === "downed";
      if (!ability || !meetsAbilitySkillLevel(ability, actor)
        || !awaitingRevival && (!canChoose(actor, ability)
          || !canPayAbilityCost(actor, ability, state))) continue;
      const targets = selectTargets(state, actor, ability, enemies, plan);
      if (ability.targetSide !== "none" && targets.length === 0) continue;
      return [decision(actor, ability.id, targets, 0, "执行玩家默认指令")];
    }
    // Defend when neither the default order nor a normal attack is available.
    return [decision(actor, "defend", [], -500, "默认指令与普通攻击均不可用，采取防御")];
  }
  const allies = Object.values(state.units).filter((unit) => unit.side === actor.side
    && (unit.condition === "active" || unit.condition === "downed"));
  const candidates: TacticalOrderDecision[] = [];

  const owned = ownedAbilities(actor);
  const wardCaster = actor.kind === "hero" && actor.role === "support" && owned.some((ability) => ability.id === WORLD_WARD_ID);
  for (const ability of owned) {
    if (options.allowRage === false && ability.tags.includes("rage")) continue;
    // Tiandi Hufa is cast at the start of the next stage: the support carrying it spends no rage this stage and saves it full.
    if (wardCaster && options.continuous?.chargeWard && ability.tags.includes("rage")) continue;
    if (ability.id === WORLD_WARD_ID && wardCaster && options.continuous?.castWard) {
      if (canChoose(actor, ability) && canPayAbilityCost(actor, ability, state)) {
        candidates.push(decision(actor, ability.id, selectTargets(state, actor, ability, enemies, plan), 20_000,
          "进高法伤关第一回合，满怒放天地护法，全队法伤减半"));
      }
      continue;
    }
    // When untransformed, the resolver turns beast-form skills into Shoushen Futi, same as choosing it directly, so it is not listed twice.
    if (ability.missingStatusFallbackAbilityId !== undefined && !hasStatus(actor, ability.requiresStatus)
      && owned.some((entry) => entry.id === ability.missingStatusFallbackAbilityId)) continue;
    if (!canChoose(actor, ability) || !canPayAbilityCost(actor, ability, state)) continue;
    if (ability.id === "protect") {
      const protect = protectDecision(actor, allies, enemies);
      if (protect && !plan.refill) candidates.push(protect);
      continue;
    }
    const targets = selectTargets(state, actor, ability, enemies, plan);
    if (ability.targetSide !== "none" && targets.length === 0) continue;
    if (isSealAbility(actor, ability)) {
      // Seals list candidates per target so team coordination avoids target collisions in one round.
      for (const targetId of targets) {
        const target = enemies.find((unit) => unit.id === targetId);
        if (!target) continue;
        if (plan.refill) {
          // During refill, only seal the kept monster, only with real seals, full seals first; reseal if not fully sealed or the seal is about to expire.
          const seal = target.statuses.find((status) => status.statusId === "sealed");
          const strength = sealStrength(ability);
          if (targetId === plan.keeperId && strength > 0 && (!isFullySealed(target) || (seal?.remainingRounds ?? 0) <= 1)) {
            candidates.push({ ...decision(actor, ability.id, [targetId], 9_500 + strength * 100, "只剩最后一只怪，封住它再补状态"),
              claim: `seal:${targetId}`, refill: true });
          }
          continue;
        }
        // The kept monster only gets full seals: confusion makes it attack wildly and skill-only seals still allow normal attacks, both drawing counters that kill it.
        if (targetId === plan.keeperId && sealStrength(ability) < 2) continue;
        const ranked = rankAbility(actor, ability, [targetId], allies, enemies, owned, plan, preferredAbilityId);
        if (ranked.priority > -1_000) {
          candidates.push({ ...decision(actor, ability.id, [targetId], ranked.priority, ranked.reason), claim: `seal:${targetId}` });
        }
      }
      continue;
    }
    if (plan.refill) {
      const refill = refillAbility(actor, ability, targets, allies);
      if (refill) candidates.push(refill);
      // HP and MP first, then attack buffs on damage dealers; other buffs are ignored. Attack buffs rank after HP and MP refills.
      if (attackBuffAbilities(actor).includes(ability)) {
        const buffTargets = targets.filter((id) => wantsAttackBuff(state.units[id]!));
        if (buffTargets.length > 0) {
          candidates.push({ ...decision(actor, ability.id, targets, 3_000, "血蓝补满后给输出加攻击"), claim: "refill:attack", refill: true });
        }
      }
      // Units with nothing to refill defend: if the seal missed, the kept monster acts, and defending lowers the counter chance to 6% so it is not killed in return.
      if (ability.id === "defend") candidates.push(decision(actor, "defend", [], 100, "补状态期间防御，免得反击打死留下的怪"));
      continue;
    }
    const effects = flattenEffects(ability.effect);
    const healing = effects.some((effect) => effect.kind === "heal") && !effects.some((effect) => effect.kind === "revive");
    if (support && ability.targetSide === "ally" && valuedSupport(ability) && (ability.maximumTargets <= 1 || ability.targetsBySkillLevel !== undefined
      || ability.targetSelection === "selected-plus-lowest-hp-ratio")) {
      // Allied buffs and formulas whose first target the player picks: estimate the gain with each ally as first target and take the best (ties by id).
      const downedOk = ability.targetConditions?.includes("downed") === true;
      const primaries = selectTargets(state, actor, { ...ability, maximumTargets: allies.length }, enemies, plan)
        .filter((id) => state.units[id]?.condition === "active" || downedOk && state.units[id]?.condition === "downed");
      let best: { targets: UnitId[]; ranked: RankResult } | undefined;
      for (const id of [...primaries].sort()) {
        const chosen = [id, ...targets.filter((entry) => entry !== id)].slice(0, Math.max(1, targets.length));
        const ranked = rankAbility(actor, ability, chosen, allies, enemies, owned, plan, preferredAbilityId, state, support);
        if (!best || ranked.priority > best.ranked.priority) best = { targets: chosen, ranked };
      }
      if (best && best.ranked.priority > -1_000) {
        const statuses = appliedStatusIds(ability);
        const claim = statuses.length > 0 ? `status:${statuses.join("+")}:${best.targets.length === 1 ? best.targets[0] : "group"}`
          : `formula:${ability.id}:${best.targets[0]}`;
        candidates.push({ ...decision(actor, ability.id, best.targets, best.ranked.priority, best.ranked.reason), claim,
          ...(best.ranked.effects ? { effects: best.ranked.effects } : {}) });
      }
      continue;
    }
    if (healing && ability.maximumTargets === 1) {
      // Single heals list and claim a candidate per wounded target: two supports heal one each in a round; critical targets are not claimed, so both may save them.
      for (const targetId of selectTargets(state, actor, { ...ability, maximumTargets: SINGLE_HEAL_CANDIDATES }, enemies, plan)) {
        const target = state.units[targetId]!;
        const ranked = rankAbility(actor, ability, [targetId], allies, enemies, owned, plan, preferredAbilityId, state, support);
        if (ranked.priority > -1_000) {
          candidates.push({ ...decision(actor, ability.id, [targetId], ranked.priority, ranked.reason),
            ...(healthRatio(target) > LOW_HP ? { claim: `heal:${targetId}` } : {}) });
        }
      }
      continue;
    }
    const ranked = rankAbility(actor, ability, targets, allies, enemies, owned, plan, preferredAbilityId, state, support);
    if (ranked.priority > -1_000 || ability.id === options.configuredAbilityIds?.[actor.id]) {
      const effectsTag = ranked.effects ? { effects: ranked.effects } : {};
      const configuredFallback = ranked.priority <= -1_000;
      // Claims: group heals once per round; for the same status, single-target claims by target and group claims once for the team.
      const statuses = appliedStatusIds(ability);
      const claim = healing && targets.length > 1 ? "heal:group"
        : ability.targetSide === "ally" && statuses.length > 0
          ? `status:${statuses.join("+")}:${targets.length === 1 ? targets[0] : "group"}` : undefined;
      candidates.push({
        ...decision(
          actor,
          ability.id,
          targets,
          configuredFallback ? 500 : ranked.priority,
          configuredFallback ? "执行已配置技能" : ranked.reason,
        ),
        ...(claim === undefined ? {} : { claim }),
        ...effectsTag,
      });
    }
  }

  if (options.allowItems !== false) {
    const owners = Object.values(state.units).filter((unit) => unit.side === actor.side && unit.combatItemOwnerId === undefined);
    candidates.push(...(plan.refill ? refillItemCandidates(state, actor, allies, owners, options.continuous?.chargeWard === true && wardCaster,
      options.continuous?.generousMedicine === true)
      : itemCandidates(state, actor, allies, owners, plan.linked)));
  }
  const call = callSummonDecision(state, actor, enemies, plan, options.summonReserves, job);
  if (call) candidates.push(call);
  if (physicalStrikerPet(actor) && enemies.some((unit) => !immuneTo(unit, "physical"))) {
    // Physical-attack summons against a physically immune boss: while killable minions remain, only hit minions; never use output that includes the boss (group spells included).
    const walledBoss = (id: UnitId) => { const unit = state.units[id]; return unit !== undefined && unit.side !== actor.side && isBoss(unit) && immuneTo(unit, "physical"); };
    for (let index = candidates.length - 1; index >= 0; index -= 1) {
      const entry = candidates[index]!;
      const definition = abilities[entry.order.abilityId];
      if (definition && isDamaging(definition) && (entry.order.targetIds ?? []).some(walledBoss)) candidates.splice(index, 1);
    }
  }
  const hasOtherAction = candidates.some((candidate) => !["basicAttack", "defend"].includes(candidate.order.abilityId));
  const mayUseHeroBasicAttack = actor.kind !== "hero"
    || actor.statuses.some((status) => status.statusId === "sealed") && !hasOtherAction;
  if (!mayUseHeroBasicAttack) {
    for (let index = candidates.length - 1; index >= 0; index -= 1) {
      if (candidates[index].order.abilityId === "basicAttack") candidates.splice(index, 1);
    }
  }

  candidates.sort((left, right) => right.priority - left.priority
    || left.order.abilityId.localeCompare(right.order.abilityId)
    || (left.order.targetIds?.[0] ?? "").localeCompare(right.order.targetIds?.[0] ?? ""));
  return candidates.length > 0 ? candidates : [decision(actor, "defend", [], -500, "没有可执行的有效行动")];
}

function ownedAbilities(actor: TacticalActor): AbilityDefinition[] {
  const loadoutIds = actor.abilityIds ?? [];
  const baselineIds = ["basicAttack", "defend", "protect"];
  const ids = [...new Set([...loadoutIds, ...baselineIds])];
  return ids.map((id) => abilities[id])
    .filter((ability): ability is AbilityDefinition => Boolean(ability))
    .filter((ability) => actor.kind !== "nascent-spirit"
      || !ability.tags.includes("item") && !ability.tags.includes("rage"));
}

function selectTargets(
  state: BattleState,
  actor: UnitState,
  ability: AbilityDefinition,
  enemies: UnitState[],
  plan: TeamPlan,
): UnitId[] {
  if (ability.targetSide === "none") return [];
  const requiredSide = ability.targetSide === "ally" ? actor.side
    : ability.targetSide === "enemy" ? oppositeSide(actor.side) : undefined;
  const conditions = ability.targetConditions ?? ["active"];
  const candidates = Object.values(state.units)
    .filter((unit) => (requiredSide === undefined || unit.side === requiredSide)
      && (ability.targetKind === undefined || unit.kind === ability.targetKind)
      && conditions.includes(unit.condition as "active" | "downed")
      && orderTargetMode(state, actor, unit, ability) === "direct");
  if (candidates.length === 0) return [];

  const effects = flattenEffects(ability.effect);
  const revive = effects.some((effect) => effect.kind === "revive");
  const heal = effects.some((effect) => effect.kind === "heal");
  const statusIds = new Set<string>(effects
    .filter((effect): effect is Extract<AbilityEffect, { kind: "status" }> => effect.kind === "status")
    .map((effect) => effect.statusId));
  if (ability.tags.includes("control") && statusIds.size > 0) {
    const sealSourceSectId = ability.sectId ?? (actor.kind === "hero" ? actor.sectId : undefined);
    for (let index = candidates.length - 1; index >= 0; index -= 1) {
      const target = candidates[index];
      // Do not reseal what is already sealed; bosses with seal or debuff immunity block every status in resolution, so no round is wasted on them.
      // Thief reprisal: once sealed it does not act, so nobody gets permission and it can never be killed; so thieves are never sealed.
      if (target.side !== actor.side && (target.towerMechanics?.includes("thief-reprisal") || target.statuses.some((status) => statusIds.has(status.statusId))
        || [...statusIds].every((statusId) => immunityBlocksStatus(target.statuses, statusId as StatusInstance["statusId"], sealSourceSectId)))) {
        candidates.splice(index, 1);
      }
    }
  }
  const damaging = effects.some((effect) => (
    ["damage", "multiDamage", "twoStageDamage", "fixedDamage", "drain", "poisonDetonate"].includes(effect.kind)
  ));
  const damageKind = damaging ? abilityDamageKind(ability) : undefined;
  if (damageKind !== undefined && ability.targetSide === "enemy") {
    // Physical does not hit physically immune units, magic does not hit magically immune ones (tower mechanics and immunity statuses both count); with no valid target this move is not listed and the unit does something else or defends.
    // Siling Jue ignores magic immunity and still hits magically immune units.
    const bypass = damageKind === "magic" && bypassesMagicImmunity(ability);
    const hittable = candidates.filter((unit) => bypass || !immuneTo(unit, damageKind));
    if (hittable.length === 0) return [];
    candidates.splice(0, candidates.length, ...hittable);
  }
  if (damaging && ability.targetSide === "enemy" && !ability.tags.includes("control")) {
    // Thief reprisal: units this thief has not actively attacked cannot damage it, so it is not an output target.
    const permitted = candidates.filter((unit) => !unit.towerMechanics?.includes("thief-reprisal")
      || actor.statuses.some((status) => status.statusId === "towerThiefPermit" && status.sourceId === unit.id));
    if (permitted.length === 0) return [];
    candidates.splice(0, candidates.length, ...permitted);
    // Commoner clones: while there is a free slot, the original copies itself at full HP each round; single-target output hits only commoners (original before clones) to clear them first.
    const commoners = candidates.filter(isCommoner);
    if (ability.maximumTargets <= 1 && commoners.length > 0) candidates.splice(0, candidates.length, ...commoners);
  }
  if (revive) {
    candidates.sort((left, right) => (left.condition === "downed" ? -1 : 1) - (right.condition === "downed" ? -1 : 1)
      || left.id.localeCompare(right.id));
  } else if (heal) {
    candidates.sort((left, right) => healthRatio(left) - healthRatio(right) || left.id.localeCompare(right.id));
  } else if (ability.targetSide === "ally") {
    // Applying statuses: first to allies without it (or on its last round), characters before summons, then by HP from low to high.
    const fresh = (unit: UnitState) => alliedCleanse(ability) ? Number(sealedUnit(unit))
      : Number(statusIds.size > 0 && needsStatus(unit, statusIds));
    candidates.sort((left, right) => fresh(right) - fresh(left)
      || Number(right.kind === "hero") - Number(left.kind === "hero")
      || healthRatio(left) - healthRatio(right) || left.id.localeCompare(right.id));
  } else {
    const visibleEnemies = enemies.filter((unit) => candidates.some((candidate) => candidate.id === unit.id));
    const targetWeight = ability.tags.includes("control") ? targetThreatWeight : focusWeight;
    // Enemy units immune to the other damage kind can only be hurt by this kind, so give them priority.
    const vulnerabilityWeight = (unit: UnitState): number => damageKind === "physical"
      ? Number(immuneTo(unit, "magic"))
      : damageKind === "magic"
        ? Number(immuneTo(unit, "physical")) + (bypassesMagicImmunity(ability) ? Number(immuneTo(unit, "magic")) : 0)
        : 0;
    // Output hits the focus target first and the monster kept in continuous battles last; seals still pick by threat.
    // Summons with exorcism (Qingshe) focus ghost monsters: killing them knocks them off the field with no revive.
    const exorcist = actor.kind === "summon" && (actor.skillIds?.includes("exorcism") || actor.skillIds?.includes("advanced-exorcism")) === true;
    const planWeight = (unit: UnitState): number => damaging && !ability.tags.includes("control")
      ? (exorcist && isGhostMonster(unit) && unit.id !== plan.keeperId ? 2 : 0)
        + (unit.id === plan.focusId ? 1 : 0) - (unit.id === plan.keeperId ? 1 : 0) : 0;
    // Within the same role tier, seal first the one that hurts most per round; without this, monsters are sealed in id order.
    const defenders = Object.values(state.units).filter((unit) => unit.side === actor.side && unit.kind === "hero" && unit.condition === "active");
    const threats = new Map(ability.tags.includes("control") ? visibleEnemies.map((unit) => [unit.id, threat(unit, defenders)]) : []);
    // Group output also puts commoners first, the original before clones; seals are unaffected.
    const commonerWeight = (unit: UnitState): number => damaging && !ability.tags.includes("control") ? commonerRank(unit) : 0;
    // Linked enemies share the result after the original target's defense is applied.
    const linkDefense = (unit: UnitState) => !plan.linked || ability.tags.includes("control") || !unit.guixuAffixes?.includes("tongtiao")
      ? 0 : damageKind === "physical" ? unit.baseStats.physicalDefense : damageKind === "magic" ? unit.baseStats.magicDefense : 0;
    visibleEnemies.sort((left, right) => linkDefense(left) - linkDefense(right)
      || commonerWeight(right) - commonerWeight(left)
      || vulnerabilityWeight(right) - vulnerabilityWeight(left)
      || planWeight(right) - planWeight(left)
      || targetWeight(right) - targetWeight(left)
      || (threats.get(right.id) ?? 0) - (threats.get(left.id) ?? 0)
      || healthRatio(left) - healthRatio(right) || left.hp - right.hp || left.id.localeCompare(right.id));
    candidates.sort((left, right) => visibleEnemies.findIndex((unit) => unit.id === left.id)
      - visibleEnemies.findIndex((unit) => unit.id === right.id) || left.id.localeCompare(right.id));
  }

  if (heal) {
    const line = plan.refill ? REFILL_HERO_HP : HEAL_LINE;
    const wounded = candidates.filter((unit) => unit.condition === "downed" || healthRatio(unit) < line);
    return wounded.slice(0, ability.maximumTargets).map((unit) => unit.id);
  }
  return candidates.slice(0, ability.maximumTargets).map((unit) => unit.id);
}

function rankAbility(
  actor: UnitState,
  ability: AbilityDefinition,
  targetIds: UnitId[],
  allies: UnitState[],
  enemies: UnitState[],
  owned: AbilityDefinition[],
  plan: TeamPlan,
  preferredAbilityId?: string,
  state?: BattleState,
  support?: SupportContext,
): RankResult {
  if (ability.id === "defend") return defendRank(actor, enemies);
  const effects = flattenEffects(ability.effect);
  const targets = targetIds.map((id) => [...allies, ...enemies].find((unit) => unit.id === id)).filter(isUnit);
  const downedTarget = targets.some((unit) => unit.condition === "downed");
  if (effects.some((effect) => effect.kind === "revive") && downedTarget) {
    return { priority: 10_000, reason: "复活倒地队友" };
  }
  if (state && support && valuedSupport(ability)) {
    const valued = rankSupport(state, support, actor, ability, targetIds, preferredAbilityId);
    if (valued) return valued;
  }
  if (effects.some((effect) => effect.kind === "heal")) {
    // Heal-plus-status skills: if the target already has this skill's status the whole skill has no effect on it, so only count targets without it.
    const wounded = targets.filter((unit) => unit.condition === "active" && !skillStatusBlocks(unit, ability)).sort((left, right) => healthRatio(left) - healthRatio(right));
    const lowest = wounded[0];
    if (!lowest) return { priority: -1_000, reason: "没有需要治疗的队友" };
    const ratio = healthRatio(lowest);
    const hurtCount = wounded.filter((unit) => healthRatio(unit) <= 0.75).length;
    if (actor.kind !== "hero" || actor.role !== "support") {
      // Non-support roles only use their own healing skills when an ally is critical.
      return ratio <= 0.3 ? { priority: 7_000, reason: "队友危急，用治疗技能救急" }
        : { priority: -1_000, reason: "治疗技能由辅助角色负责" };
    }
    const groupBonus = targets.length > 1 && hurtCount > 1 ? 350 : 0;
    if (ratio >= HEAL_LINE && groupBonus === 0) return { priority: -1_000, reason: "队友血量充足" };
    const healed = state && support ? supportValue(support, state, actor, ability, targetIds) : undefined;
    if (healed) {
      // Direct heals and heal-plus-status use the same scale: effective healing (no overflow, times urgency) becomes priority, not below the old floor when critical.
      const floor = ratio <= 0.32 ? 9_000 : ratio <= 0.48 ? 8_000 : 0;
      const priority = Math.max(floor, supportPriority(support!, healed.value, true) - Math.min(300, ability.mpCost));
      return { priority, reason: ratio <= 0.32 ? "危急治疗" : `治疗受伤队友（有效治疗约 ${Math.round(healed.heal)}）` };
    }
    return {
      priority: (ratio <= 0.32 ? 9_000 : ratio <= 0.48 ? 8_000 : ratio <= 0.6 ? 6_500 : 6_000) + groupBonus,
      reason: ratio <= 0.32 ? "危急治疗" : groupBonus > 0 ? "群体治疗多名受伤队友" : "治疗受伤队友",
    };
  }

  const statusIds = new Set(appliedStatusIds(ability));
  if (isSealAbility(actor, ability)) {
    const freshTargets = targets.filter((unit) => !unit.statuses.some((status) => statusIds.has(status.statusId)));
    if (freshTargets.length > 0) {
      const weight = Math.max(...freshTargets.map(targetThreatWeight));
      // Within the same role tier, seal first the one that hurts most: Zhenmo monsters are mostly summons with no role, so this alone decides order.
      // Threat is total damage per round, usually 4000 to 8000, so it is divided by 100 to separate units.
      const defenders = allies.filter((unit) => unit.kind === "hero" && unit.condition === "active");
      const damageBonus = Math.min(90, Math.floor(Math.max(...freshTargets.map((unit) => threat(unit, defenders))) / 100));
      const preferenceBonus = ability.id === preferredAbilityId ? 100 : 0;
      return { priority: 5_800 + weight * 100 + damageBonus + preferenceBonus, reason: "封控尚未受控的高威胁敌人" };
    }
  }

  // Harvest chance: the focus target is low on HP, or two or more enemies are low, and can be finished at once; then attack first instead of setting up statuses.
  const lowEnemies = enemies.filter((unit) => unit.id !== plan.keeperId && healthRatio(unit) <= LOW_HP);
  const finishing = lowEnemies.some((unit) => unit.id === plan.focusId) || lowEnemies.length >= 2;
  const chain = chainRank(actor, ability, owned, finishing);
  const damaging = effects.some((effect) => DAMAGE_EFFECT_KINDS.includes(effect.kind));
  if (damaging && targetIds.length > 0) {
    const roleBonus = actor.kind === "hero" && (actor.role === "physical" && ability.tags.includes("physical")
      || actor.role === "spell" && ability.tags.includes("spell")) ? 250 : 0;
    // Focus fire: single-target hits on the focus target get a bonus; group attacks get a bonus per low-HP enemy they can finish, and against a full-HP group they are no better than single target.
    const inFight = state?.mode === "pvp" && state.round > 1;
    const pressure = inFight && actor.kind === "hero" && actor.role === "spell" && spellPressure(state, actor.side);
    const focusBonus = targets.length === 1 && targets[0]!.id === plan.focusId ? (inFight && !pressure ? 700 : 350) : 0;
    const sweep = targets.length > 1 ? targets.filter((unit) => lowEnemies.includes(unit)).length * 150 : 0;
    const pressureBonus = pressure && !finishing && targets.length > 1 ? 350 : 0;
    const targetBonus = Math.min(150, (targetIds.length - 1) * 40) + focusBonus + sweep + pressureBonus;
    // Continuous battle: when a group attack would include the kept monster (not enough other enemies to fill the targets), use single target instead so it is not killed by accident.
    const keeperPenalty = targets.length > 1 && targets.some((unit) => unit.id === plan.keeperId) ? 1_500 : 0;
    // Estimate damage per target from the actor's panel and target defense, not just the base power in the skill table: a physical divine beast with low magic attack does single-digit spell damage.
    const perTarget = expectedDamagePerTarget(actor, ability, targets);
    const powerBonus = Math.min(300, Math.floor(perTarget / 20));
    const preferenceBonus = ability.id === preferredAbilityId ? 650 : 0;
    // Summon output relies on special skills, so no MP penalty; with it, group special skills scored below the 3800 normal attack and summons would only attack normally even with MP.
    const mpPenalty = actor.kind === "summon" ? 0 : Math.min(500, ability.mpCost * 2);
    if (ability.id === "basicAttack" && actor.kind === "hero") {
      return { priority: 100, reason: "受到封印且没有其他可用指令，普攻兜底" };
    }
    if (ability.id === "basicAttack" && actor.kind === "summon") {
      return { priority: 3_800 + (focusBonus > 0 ? 100 : 0), reason: focusBonus > 0 ? "召唤兽跟着点杀" : "召唤兽常规攻击" };
    }
    // A summon special skill estimated to do less than a normal attack (e.g. from equipment, or a spell that does not suit it) ranks after the normal attack.
    if (actor.kind === "summon" && perTarget * targets.length < expectedDamagePerTarget(actor, abilities.basicAttack, targets.slice(0, 1))) {
      return { priority: 3_700, reason: "特技伤害不如普攻" };
    }
    // Support roles mainly heal and apply statuses; output ranks after those.
    const supportPenalty = actor.kind === "hero" && actor.role === "support" ? 1_500 : 0;
    if (plan.linked && targets[0]?.guixuAffixes?.includes("tongtiao")) {
      // Rank damage across the entire link without single-target focus or finisher bonuses.
      const total = perTarget * targets.length;
      return { priority: 4_000 + roleBonus + Math.min(1_000, Math.floor(total / 10)) - supportPenalty,
        reason: "同调敌人平摊伤害，优先选择总伤害高的技能" };
    }
    return {
      priority: 4_000 + roleBonus + targetBonus + powerBonus + preferenceBonus + chain.bonus - mpPenalty - supportPenalty - keeperPenalty,
      reason: chain.reason ?? (ability.mpCost > 0 ? "职业输出技能，兼顾魔法消耗" : "使用可用的职业输出技能"),
    };
  }

  const isBuff = effects.some((effect) => effect.kind === "status" || effect.kind === "cleanse");
  if (isBuff && (targetIds.length > 0 || ability.targetSide === "none")) {
    // Dispels on allies (Qingxin Shu, Baijie, group Qingxin) are used only when an ally is actually sealed.
    const fresh = alliedCleanse(ability) ? targets.filter(sealedUnit).length
      : statusIds.size === 0 ? targets.length
      : targets.filter((unit) => needsStatus(unit, statusIds)).length;
    const selfFresh = ability.targetSide === "none" && chain.bonus > 0;
    // Do not reapply a status a target already has.
    if (fresh === 0 && !selfFresh) return { priority: -1_000, reason: "目标身上已有该状态" };
    const preferenceBonus = ability.id === preferredAbilityId ? 250 : 0;
    const mpPenalty = Math.min(500, ability.mpCost * 2);
    const base = actor.kind === "hero" && actor.role === "support" ? 5_200 : 3_400 + Math.min(600, (fresh - 1) * 150);
    return { priority: base + preferenceBonus + chain.bonus - mpPenalty, reason: chain.reason ?? "为缺少状态的目标上状态" };
  }
  return { priority: -1_000, reason: "技能没有当前有效目标" };
}

/** Not used when the gain is too small (under one thousandth of this side's total character HP). */
const MIN_SUPPORT_SCALE = 20;
/** Buffs not worth giving up output for: rank after role output (4000 and up) and before defend. */
const FORGONE_OUTPUT_PRIORITY = 3_000;

/**
 * Allied buffs, heal-plus-status, Shengsheng Buxi and Dahai Wuliang: priority from the support-value gain (HP equivalent).
 * The heal part has a floor of 9000 / 8000 when the first target is critical, same as direct heals; non-support roles only
 * use it to save a critical first target. Returns undefined for skills it cannot interpret.
 */
function rankSupport(state: BattleState, support: SupportContext, actor: UnitState, ability: AbilityDefinition,
  targetIds: UnitId[], preferredAbilityId?: string): RankResult | undefined {
  const value = supportValue(support, state, actor, ability, targetIds);
  if (!value) return undefined;
  if (value.value * 20_000 / Math.max(1, support.teamHp) < MIN_SUPPORT_SCALE) {
    return { priority: -1_000, reason: value.note ?? "增益收益太小" };
  }
  const isSupport = actor.kind === "hero" && actor.role === "support";
  const primary = state.units[targetIds[0] ?? actor.id];
  const ratio = primary ? healthRatio(primary) : 1;
  const floor = value.heal <= 0 ? 0 : isSupport ? (ratio <= 0.32 ? 9_000 : ratio <= 0.48 ? 8_000 : 0) : ratio <= 0.3 ? 7_000 : 0;
  const preferenceBonus = ability.id === preferredAbilityId ? 250 : 0;
  // A damage-dealer role casting a buff loses one round of attacks: when the gain is below the cost of that lost hit (see forgoneOutput), it ranks after output.
  const forgone = isSupport ? 0 : forgoneOutput(support, actor);
  const ranked = value.value > forgone ? supportPriority(support, value.value, isSupport) : FORGONE_OUTPUT_PRIORITY;
  // The resolution simulation shows this move revives a downed ally: same tier as a normal revive.
  const revive = value.effects?.revive === true ? 10_000 : 0;
  const priority = Math.max(floor, revive, ranked + preferenceBonus - Math.min(300, ability.mpCost));
  return {
    priority,
    reason: revive > 0 ? "复活倒地队友" : floor >= 9_000 ? "危急治疗" : `辅助收益约 ${Math.round(value.value)}（治疗 ${Math.round(value.heal)}，增益 ${Math.round(value.buff)}）`,
    ...(value.effects ? { effects: value.effects } : {}),
  };
}

/**
 * Sect skill chaining, all read from skill data, never hardcoded per sect:
 * - Setup: if a status this skill puts on the user is exactly the prerequisite or follow-up condition of another of its
 *   skills (beast form from Shoushen Futi, Chiyue from Chiyue Poji), apply it first when missing; do not refresh it when present.
 * - Cash-in: with the prerequisite status, use the skill that depends on it. For a skill that consumes the status, if the
 *   status still supports other skills that do not consume it, wait for the status's last round (Siyao first in beast form,
 *   Fengkuang Lianji when beast form is ending); otherwise cash in at once (Gushen under Chiyue).
 * - Self-buff: bonus when it also gives the user an attack buff (Shoushen Kuangnu) the user lacks; small penalty for skills
 *   after which the user can only defend or use medicine next round.
 */
function chainRank(actor: UnitState, ability: AbilityDefinition, owned: AbilityDefinition[], finishing: boolean): { bonus: number; reason?: string } {
  const effects = flattenEffects(ability.effect);
  const enablers = new Map<string, AbilityDefinition[]>();
  for (const entry of owned) {
    for (const statusId of prerequisiteStatusIds(entry)) enablers.set(statusId, [...enablers.get(statusId) ?? [], entry]);
  }
  const selfStatuses = effects
    .filter((effect): effect is Extract<AbilityEffect, { kind: "status" }> => effect.kind === "status" && effect.applyTo === "source")
    .map((effect) => effect.statusId as string);
  let bonus = 0;
  let reason: string | undefined;
  let selfBuffed = false;
  const required = prerequisiteStatusIds(ability);
  for (const statusId of required) {
    const status = actor.statuses.find((entry) => entry.statusId === statusId);
    if (!status) continue;
    const consumes = ability.consumesStatus === statusId || !ability.requiresStatus;
    const sustainsOthers = (enablers.get(statusId) ?? []).some((entry) => entry.consumesStatus !== statusId
      && entry.requiresStatus === statusId && entry.id !== ability.id);
    const expiring = status.remainingRounds <= 1;
    bonus += !consumes ? 600 : expiring || !sustainsOthers ? 900 : 200;
    reason = `${statusLabel(statusId)}下使用后续技能`;
  }
  for (const statusId of selfStatuses) {
    if (required.includes(statusId)) continue;
    const current = actor.statuses.find((entry) => entry.statusId === statusId);
    if (enablers.has(statusId)) {
      if (!current) {
        // Setup is not unconditionally first: with a harvest chance attack first, otherwise add the setup bonus.
        if (!finishing) {
          bonus += 600;
          reason = `先挂上${statusLabel(statusId)}，接后续技能`;
        }
      } else if (current.remainingRounds <= 1) {
        // On the status's last round, use it up first (Fengkuang Lianji); better than reapplying.
        bonus += 300;
        reason = `${statusLabel(statusId)}将尽，重新挂上`;
      } else {
        bonus -= 600;
      }
    } else if (OFFENSIVE_SELF_STATUSES.has(statusId) && !current && !selfBuffed) {
      selfBuffed = true;
      // Multi-round attack buffs rank after setup prerequisite statuses; no bonus when there is a harvest chance.
      if (!finishing) bonus += 400;
      reason ??= "为自己挂上增益再输出";
    } else if (statusId === "fatigued" || statusId === "skillLocked") {
      bonus -= 150;
    }
  }
  return { bonus, ...(reason === undefined ? {} : { reason }) };
}

/** The skill's prerequisite statuses, plus statuses required by its follow-up attack (Chiyue for Gushen). */
function prerequisiteStatusIds(ability: AbilityDefinition): string[] {
  const ids: string[] = ability.requiresStatus ? [ability.requiresStatus] : [];
  for (const effect of flattenEffects(ability.effect)) {
    if (effect.kind === "twoStageDamage" && effect.followUpRequiresStatus) ids.push(effect.followUpRequiresStatus);
  }
  return ids;
}

const OFFENSIVE_SELF_STATUSES = new Set(["attackUp", "beastRage"]);
/** Heal line: heal allies below 80% HP. */
const HEAL_LINE = 0.8;
/** Single heals list a candidate for at most this many wounded allies; a claim collision moves to the next. */
const SINGLE_HEAL_CANDIDATES = 3;
/** Low-HP line: enemies below this HP ratio count as finishable. */
const LOW_HP = 0.35;
/** Own HP at this line triggers early medicine; also the line for feeding allied characters. */
const SELF_MEDICINE_LINE = 0.55;
const FEED_MEDICINE_LINE = 0.45;
/** Support and seal units restore MP at this line. */
const CASTER_MANA_LINE = 0.4;
/** Only below this MP line are single-per-slot MP medicines used. */
const MANA_EMERGENCY_LINE = 0.15;
/** A drink restoring at least this share of max MP counts as a big drink, preferred when MP is nearly empty. */
const BIG_MANA_DRINK = 0.3;

function itemOwnerActivated(itemOwners: UnitState[], ownerId: UnitId, itemSlot: number): boolean {
  return itemOwners.find((unit) => unit.id === ownerId)?.combatItemActivated?.includes(itemSlot) === true;
}

/**
 * Each group can activate only ten medicine bar slots per battle, shared across the six Zhenmo stages. Slots this group
 * already opened that still have items use no new quota and get the largest bonus; stackable medicines (Jinchuang Yao,
 * Songjie) get many uses from one slot and come next; single-per-slot medicines spend a quota slot and get no bonus.
 */
function slotEconomyBonus(itemOwners: UnitState[], ownerId: UnitId, itemSlot: number, quantity: number): number {
  return itemOwnerActivated(itemOwners, ownerId, itemSlot) ? 200 : quantity > 1 ? 100 : 0;
}

/** Medicine resistance: triggers on two uses in one round or three over two consecutive rounds. A target fed twice last round is not fed this round; team coordination prevents feeding twice in one round. */
function medicineResisted(state: BattleState, unitId: UnitId): boolean {
  return (state.medicineUseRounds?.[unitId] ?? []).filter((round) => round === state.round - 1).length >= 2;
}

function statusLabel(statusId: string): string {
  return statusId === "beastForm" ? "兽形" : statusId === "moonEcho" ? "迟月" : statusId;
}

/** Defend is chosen only in two cases: HP is critical and the enemy has multi-target output, or there is no other usable order (priority 0 fallback). */
function defendRank(actor: UnitState, enemies: UnitState[]): { priority: number; reason: string } {
  if (healthRatio(actor) <= 0.3 && enemies.some(hasAreaDamage)) {
    return { priority: actor.kind === "hero" ? 4_600 : 3_900, reason: "气血危急且敌方有群体输出，防御减伤" };
  }
  return { priority: 0, reason: "没有更高优先级的可用指令，采取防御" };
}

/** Summon or character protect: when the owner (or support) is critical, the protector has enough HP, and the enemy has single-target physical output, take the attack for them. */
function protectDecision(actor: TacticalActor, allies: UnitState[], enemies: UnitState[]): TacticalOrderDecision | undefined {
  if (healthRatio(actor) < 0.5) return undefined;
  if (!enemies.some(hasPhysicalDamage)) return undefined;
  const ownerId = actor.kind === "summon" ? actor.summonOwnerId ?? actor.combatItemOwnerId : undefined;
  const target = allies
    .filter((unit) => unit.id !== actor.id && unit.condition === "active" && unit.kind === "hero"
      && healthRatio(unit) <= 0.3 && (unit.id === ownerId || unit.role === "support"))
    .sort((left, right) => Number(right.id === ownerId) - Number(left.id === ownerId)
      || healthRatio(left) - healthRatio(right) || left.id.localeCompare(right.id))[0];
  if (!target) return undefined;
  return { ...decision(actor, "protect", [target.id], 5_000, target.id === ownerId ? "主人气血危急，保护主人" : "辅助气血危急，保护辅助"),
    claim: `protect:${target.id}` };
}

function enemyAbilities(unit: UnitState): AbilityDefinition[] {
  const ids = unit.kind === "system" ? [] : unit.abilityIds ?? [];
  return ids.map((id) => abilities[id]).filter((ability): ability is AbilityDefinition => Boolean(ability));
}

function hasAreaDamage(unit: UnitState): boolean {
  return unit.condition === "active" && enemyAbilities(unit).some((ability) => ability.maximumTargets >= 3
    && isDamaging(ability) && canChoose(unit, ability));
}

function hasPhysicalDamage(unit: UnitState): boolean {
  return unit.condition === "active" && (unit.kind === "summon" || unit.kind === "system"
    || enemyAbilities(unit).some((ability) => ability.tags.includes("physical") && isDamaging(ability)));
}

function isSealAbility(actor: UnitState, ability: AbilityDefinition): boolean {
  return actor.kind === "hero" && actor.role === "control" && ability.targetSide === "enemy"
    && ability.tags.includes("control") && appliedStatusIds(ability).length > 0;
}

function appliedStatusIds(ability: AbilityDefinition): string[] {
  return flattenEffects(ability.effect)
    .filter((effect): effect is Extract<AbilityEffect, { kind: "status" }> => effect.kind === "status" && effect.applyTo !== "source")
    .map((effect) => effect.statusId);
}

/** The target has none of these statuses, or they are on their last round. */
function needsStatus(unit: UnitState, statusIds: ReadonlySet<string>): boolean {
  return [...statusIds].some((statusId) => {
    const status = unit.statuses.find((entry) => entry.statusId === statusId);
    return !status || status.remainingRounds <= 1;
  });
}

/** Heal-plus-status skills: if the target already has this skill's status, the whole skill has no effect on it in resolution. */
function skillStatusBlocks(unit: UnitState, ability: AbilityDefinition): boolean {
  return flattenEffects(ability.effect).some((effect) => effect.kind === "status" && effect.applyTo !== "source"
    && skillStatusAlreadyPresent(unit, effect, ability.id, ability));
}

/** Skills that remove debuffs from allies (Qingxin Shu, Jingxin Shu, Baijie, group Qingxin). */
function alliedCleanse(ability: AbilityDefinition): boolean {
  return ability.targetSide === "ally" && flattenEffects(ability.effect).some((effect) => effect.kind === "cleanse" && effect.mode !== "positive");
}

/** Has a seal-type status (seal, confusion, skill-only seal, etc.). */
export function sealedUnit(unit: UnitState): boolean {
  return unit.statuses.some((status) => isSealTypeStatusId(status.statusId));
}

function hasStatus(unit: UnitState, statusId: string | undefined): boolean {
  return statusId !== undefined && unit.statuses.some((status) => status.statusId === statusId);
}

function itemCandidates(state: BattleState, actor: UnitState, allies: UnitState[], itemOwners: UnitState[], linked = false): TacticalOrderDecision[] {
  if (actor.kind === "nascent-spirit") return [];
  if (!actor.combatItemSlots || !canChoose(actor, getAbility("useItem"))) return [];
  const candidates: TacticalOrderDecision[] = [];
  const ownerId = actor.combatItemOwnerId ?? actor.id;
  actor.combatItemSlots.forEach((slot, itemSlot) => {
    if (!slot || slot.quantity <= 0 || combatItemSlotBlocked(ownerId, itemOwners, itemSlot)) return;
    const effect = getInventoryItem(slot.itemId).combatEffect;
    if (!effect) return;
    if (effect.kind !== "medicine") return;
    if (effect.revive) {
      // One candidate per downed character, so team coordination can split up when several are down at once.
      for (const target of allies.filter((unit) => unit.condition === "downed" && unit.kind === "hero")) {
        candidates.push({ ...decision(actor, "useItem", [target.id], 6_800, "使用复活药救起倒地队友", itemSlot), claim: `item:${target.id}` });
      }
      return;
    }
    if (effect.cleanse !== undefined) {
      const statusIds = medicineCleanseStatusIds(effect.cleanse);
      // Debuff-removing medicines are one per slot and spent only on characters.
      const target = allies.filter((unit) => unit.condition === "active" && unit.kind === "hero"
        && unit.statuses.some((status) => statusIds.has(status.statusId)))
        .sort((left, right) => left.id.localeCompare(right.id))[0];
      if (target) {
        candidates.push(decision(actor, "useItem", [target.id], effect.cleanse === "seal" ? 6_200 : 4_600,
          effect.cleanse === "seal" ? "使用解封药解除队友封印" : "使用解除异常药解除队友的异常状态", itemSlot));
        return;
      }
    }
    if (effect.hp !== undefined) {
      // Luhuo Chunqing: when the summon uses a tier-3 medicine it also heals the three allies with the lowest HP ratio, so it drinks whenever anyone on the team is hurt.
      const furnace = actor.kind === "summon" && effect.tier === 3 && actor.skillIds?.includes("furnace-mastery") === true;
      // Each tier-3 medicine uses one of the group's ten slot quota; summons without Luhuo Chunqing do not use it to heal themselves.
      if (actor.kind === "summon" && effect.tier === 3 && !furnace) return;
      // When the support is sealed, down or absent, other characters take over feeding critical allied characters.
      const supportCanHeal = allies.some((unit) => unit.kind === "hero" && unit.role === "support" && unit.condition === "active"
        && !hasStatus(unit, "sealed") && !hasStatus(unit, "fatigued"));
      const feedsTeammates = actor.kind === "hero" && (actor.role === "support" || !supportCanHeal);
      // Early medicine: the enemy can take 20-30% HP in one hit, so waiting until just over 30% is too late; drink at half own HP, feed allies at 45%.
      const target = allies.filter((unit) => unit.condition === "active" && !medicineResisted(state, unit.id)
        && (unit.id === actor.id && healthRatio(unit) <= SELF_MEDICINE_LINE
          || feedsTeammates && unit.kind === "hero" && healthRatio(unit) <= FEED_MEDICINE_LINE
          || furnace && healthRatio(unit) <= 0.7))
        .sort((left, right) => healthRatio(left) - healthRatio(right) || left.id.localeCompare(right.id))[0];
      if (!target) return;
      const gain = medicineHpGain(target, effect, slot.quality);
      if (gain <= 0 && !furnace) return;
      // Within the same priority tier, pick medicine by the HP it can actually restore: when injury lowers the cap, only medicines that treat injury can restore it.
      const gainBonus = Math.min(90, Math.floor(gain / 100));
      const ratio = healthRatio(target);
      candidates.push({ ...decision(actor, "useItem", [target.id],
        (ratio <= 0.22 ? 7_500 : furnace ? 6_000 : ratio <= 0.38 ? 5_900 : 5_700) + gainBonus,
        ratio <= 0.22 ? "没有更高优先级技能可救急，使用治疗药"
          : furnace ? "炉火纯青召唤兽用三级药，同时为低血队友回血"
            : ratio <= 0.38 ? "使用治疗药补充低血量" : "气血过半就提前吃药，免得被一下打穿", itemSlot), claim: `item:${target.id}` });
      return;
    }
    if (effect.mp !== undefined && actor.baseStats.maxMp > 0 && actor.kind !== "system" && actor.mpLocked !== true) {
      // Main skill: the most expensive castable skill that costs MP (divine skills excluded).
      const costs = ownedAbilities(actor)
        .filter((ability) => ability.id !== "basicAttack" && !ability.tags.includes("rage") && canChoose(actor, ability))
        .map((ability) => ({ ability, cost: abilityMpCost(ability, actor.level, actor.skillLevel) }))
        .filter((entry) => entry.cost > 0)
        .sort((left, right) => right.cost - left.cost);
      const main = costs[0];
      if (!main) return;
      // Single-per-slot MP medicine (Huanling San) uses a whole slot of quota: summons never drink it, characters only when MP is nearly empty; normally drink Songjie, which stacks twenty per slot.
      const single = slot.quantity <= 1 && !itemOwnerActivated(itemOwners, ownerId, itemSlot);
      if (single && (actor.kind !== "hero" || actor.mp / actor.baseStats.maxMp > MANA_EMERGENCY_LINE)) return;
      const manaAmount = itemAmount(effect.mp, slot.quality, actor.level);
      const caster = actor.kind === "hero" && (actor.role === "support" || actor.role === "control");
      const locked = costs.find((entry) => entry.cost > actor.mp && entry.cost <= actor.mp + manaAmount);
      const slotBonus = slotEconomyBonus(itemOwners, ownerId, itemSlot, slot.quantity);
      if ((caster || linked && actor.role === "spell") && actor.mp / actor.baseStats.maxMp <= MANA_EMERGENCY_LINE && manaAmount >= actor.baseStats.maxMp * BIG_MANA_DRINK) {
        // When nearly empty, Songjie only allows one more cast, so the unit keeps hovering at the empty line; drink a big drink that restores 30%+ first, ranked before seals and normal heals.
        candidates.push(decision(actor, "useItem", [actor.id], 6_900 + Math.min(90, Math.floor(manaAmount / 100)),
          "魔法见底，先喝一大口回蓝", itemSlot));
      } else if (locked) {
        // Support and seal units out of MP cut the team's healing and control, so refill them first.
        candidates.push(decision(actor, "useItem", [actor.id], (caster ? 5_600 : 4_300) + slotBonus,
          `当前蓝量不足 ${locked.ability.label}，使用回蓝药`, itemSlot));
      } else if (caster && (actor.mp < main.cost * 2 || actor.mp / actor.baseStats.maxMp <= CASTER_MANA_LINE)
        && actor.mp + manaAmount * 0.7 <= actor.baseStats.maxMp) {
        candidates.push(decision(actor, "useItem", [actor.id], 5_400 + slotBonus,
          `魔法不到四成或只够再放一次${main.ability.label}，提前回蓝`, itemSlot));
      }
    }
  });
  return candidates;
}

/**
 * Skills during the continuous-battle refill phase: only heals and revives, bringing allies below the refill line up; no output or statuses.
 */
function refillAbility(actor: UnitState, ability: AbilityDefinition, targetIds: UnitId[], allies: UnitState[]): TacticalOrderDecision | undefined {
  const effects = flattenEffects(ability.effect);
  const targets = targetIds.map((id) => allies.find((unit) => unit.id === id)).filter(isUnit);
  if (effects.some((effect) => effect.kind === "revive") && targets.some((unit) => unit.condition === "downed")) {
    return { ...decision(actor, ability.id, targetIds, 10_000, "清关前救起倒地队友"), refill: true };
  }
  if (!effects.some((effect) => effect.kind === "heal")) return undefined;
  const short = targets.filter((unit) => unit.condition === "active" && healthRatio(unit) < refillHpLine(unit));
  if (short.length === 0) return undefined;
  const missing = short.reduce((sum, unit) => sum + unit.baseStats.maxHp - unit.hp, 0);
  return { ...decision(actor, ability.id, targetIds, 6_500 + Math.min(400, Math.floor(missing / 100)), "清关前用治疗补满气血"), refill: true };
}

/**
 * Medicine during the continuous-battle refill phase: refill HP and MP below the refill line, picking medicine by the amount
 * it can actually restore so nothing is wasted. Each group can activate only ten medicine bar slots per battle, so prefer
 * slots this group already activated and stackable medicines (Jinchuang Yao, Songjie), opening few new slots.
 */
function refillItemCandidates(state: BattleState, actor: UnitState, allies: UnitState[], itemOwners: UnitState[], chargeWard: boolean,
  generous: boolean): TacticalOrderDecision[] {
  if (actor.kind === "nascent-spirit" || !actor.combatItemSlots || !canChoose(actor, getAbility("useItem"))) return [];
  const ownerId = actor.combatItemOwnerId ?? actor.id;
  const candidates: TacticalOrderDecision[] = [];
  actor.combatItemSlots.forEach((slot, itemSlot) => {
    if (!slot || slot.quantity <= 0 || combatItemSlotBlocked(ownerId, itemOwners, itemSlot)) return;
    const effect = getInventoryItem(slot.itemId).combatEffect;
    // Tiandi Hufa is cast at the start of the next stage: the support carrying it drinks wine without side effects to fill rage.
    if (effect?.kind === "wine" && chargeWard && !effect.defenseDown && !effect.frenzy
      && actor.rage < (getAbility(WORLD_WARD_ID).rageCost ?? 150)) {
      candidates.push({ ...decision(actor, "useItem", [actor.id], 6_800, "下一关开局放天地护法，喝酒补满怒气", itemSlot),
        claim: `item:${actor.id}`, refill: true });
      return;
    }
    if (effect?.kind !== "medicine") return;
    const slotBonus = slotEconomyBonus(itemOwners, ownerId, itemSlot, slot.quantity);
    // On stages that are not generous: do not open unopened single-per-slot slots (Xuehuan Dan, Huanling San), saving quota; reviving downed characters is exempt.
    const sparing = !generous && slot.quantity <= 1 && !itemOwnerActivated(itemOwners, ownerId, itemSlot);
    if (effect.revive) {
      for (const target of allies.filter((unit) => unit.condition === "downed" && unit.kind === "hero")) {
        candidates.push({ ...decision(actor, "useItem", [target.id], 9_000, "清关前用复活药救起倒地队友", itemSlot),
          claim: `item:${target.id}`, refill: true });
      }
      return;
    }
    if (effect.hp !== undefined) {
      // Summons only take non-tier-3 medicine themselves; characters feed any ally not yet full.
      if (actor.kind === "summon" && effect.tier === 3) return;
      for (const target of allies) {
        if (target.condition !== "active" || actor.kind === "summon" && target.id !== actor.id) continue;
        if (healthRatio(target) >= refillHpLine(target) || medicineResisted(state, target.id)) continue;
        const gain = medicineHpGain(target, effect, slot.quality);
        if (gain <= 0) continue;
        if (target.kind === "hero") {
          if (sparing) continue;
          // Refill is limited to three rounds: characters missing HP take the medicine that restores most (Xuehuan Dan) without saving slots; one bottle per person per round (more triggers medicine resistance),
          // HP and MP compare by the share this drink restores, so the one missing more goes first.
          // HP before MP: HP medicines rank above MP medicines as a whole.
          candidates.push({ ...decision(actor, "useItem", [target.id], 6_500 + refillRatioBonus(gain, target.baseStats.maxHp) + (generous ? 0 : slotBonus),
            "清关前直接吃大药补满气血", itemSlot), claim: `item:${target.id}`, refill: true });
          continue;
        }
        // For summons at least 70% of the amount must be useful; otherwise use a smaller medicine or refill next round.
        if (gain < itemAmount(effect.hp, slot.quality, target.level) * 0.7) continue;
        candidates.push({ ...decision(actor, "useItem", [target.id], 6_000 + slotBonus + Math.min(90, Math.floor(gain / 100)),
          "清关前用药补满气血", itemSlot), claim: `item:${target.id}`, refill: true });
      }
      return;
    }
    if (effect.mp !== undefined && actor.kind === "hero") {
      for (const target of allies) {
        if (target.condition !== "active" || target.kind !== "hero" || target.baseStats.maxMp <= 0 || target.mpLocked === true) continue;
        if (target.mp / target.baseStats.maxMp >= REFILL_HERO_MP || medicineResisted(state, target.id)) continue;
        if (sparing) continue;
        const amount = itemAmount(effect.mp, slot.quality, target.level);
        const missing = target.baseStats.maxMp - target.mp;
        candidates.push({ ...decision(actor, "useItem", [target.id], 6_000 + refillRatioBonus(Math.min(amount, missing), target.baseStats.maxMp)
          + (generous ? 0 : slotBonus),
          "清关前直接喝大药补满魔法", itemSlot), claim: `item:${target.id}`, refill: true });
      }
    }
  });
  return candidates;
}

/** Refill medicine bonus: the share of max actually restored by this drink, +100 per 10%. */
function refillRatioBonus(gain: number, maximum: number): number {
  return Math.min(1_000, Math.floor(gain / Math.max(1, maximum) * 1_000));
}

function refillHpLine(unit: UnitState): number {
  return unit.kind === "summon" ? REFILL_SUMMON_HP : REFILL_HERO_HP;
}

function callSummonDecision(
  state: BattleState,
  actor: TacticalActor,
  enemies: UnitState[],
  plan: TeamPlan,
  reserves: TacticalAiOptions["summonReserves"],
  job?: PetJob,
): TacticalOrderDecision | undefined {
  if (actor.kind !== "hero" || !canChoose(actor, getAbility("callSummon"))) return undefined;
  const active = activeOwnerPet(Object.values(state.units), actor.id);
  if (active) return plan.refill ? undefined : swapSummonDecision(actor, active, enemies, reserves);
  const pool = reserves?.[actor.id] ?? [];
  const ghosts = enemies.some(isGhostMonster);
  const exorcist = ghosts ? pool.find((unit) => unit.skillIds?.includes("exorcism") || unit.skillIds?.includes("advanced-exorcism")) : undefined;
  const physicalWalled = physicalWall(enemies, plan);
  const magicWalled = !physicalWalled && magicWall(state, actor.side, enemies);
  const counterPick = physicalWalled ? spellLeadReserve(pool) : magicWalled ? pool.find(physicalOnlyPet) : undefined;
  const reserve = exorcist ?? counterPick ?? pool.find(pet => petJob(pet) === job) ?? pool[0];
  if (!reserve?.collectionSummonId) return undefined;
  const why = reserve === counterPick
    ? physicalWalled ? `，敌方物理免疫，召法宠${reserve.label}` : `，敌方法术免疫，召物理宠${reserve.label}`
    : "";
  return {
    order: { actorId: actor.id, abilityId: "callSummon", summonId: reserve.collectionSummonId },
    priority: SUMMON_CALL_PRIORITY,
    reason: plan.refill ? "清关前补上阵亡的召唤兽" : `召唤兽不在场，召入后备${why}`,
    summonCall: true, ...(plan.refill ? { refill: true as const } : {}),
  };
}

/**
 * The only exception to never swapping an active summon: the boss is physically immune and this physical-attack summon cannot
 * hurt any remaining enemy (only the boss is left, or the rest are also physically immune); swap it for a magic pet in
 * reserve, divine beast Longma first. Priority is below revive and critical heals (guarded separately in the behavior tree).
 */
function swapSummonDecision(actor: TacticalActor, active: UnitState, enemies: UnitState[],
  reserves: TacticalAiOptions["summonReserves"]): TacticalOrderDecision | undefined {
  if (!physicalStrikerPet(active) || enemies.length === 0) return undefined;
  if (!enemies.every((unit) => immuneTo(unit, "physical")) || !enemies.some((unit) => isBoss(unit))) return undefined;
  const reserve = spellLeadReserve(reserves?.[actor.id] ?? []);
  if (!reserve?.collectionSummonId) return undefined;
  return {
    order: { actorId: actor.id, abilityId: "callSummon", summonId: reserve.collectionSummonId },
    priority: SUMMON_SWAP_PRIORITY,
    reason: `首领物理免疫，${active.label}打不动剩下的敌人，换法宠${reserve.label}`,
    summonSwap: true,
  };
}

/** Physical-attack summon: not a shield pet, physical attack above magic attack. */
export function physicalStrikerPet(unit: UnitState): boolean {
  return unit.kind === "summon" && !(unit.skillIds ?? []).includes("furnace-mastery")
    && unit.baseStats.physicalAttack > unit.baseStats.magicAttack;
}

/** Swapping in a magic pet ranks above output and buffs, but below critical heals (9000) and revive (10000). */
const SUMMON_SWAP_PRIORITY = 6_500;

/** With no summon on the field, re-summoning ranks above every regular order. */
const SUMMON_CALL_PRIORITY = 12_000;

/** Physical wall: more than half of the enemies are physically immune, or the focus target is a physically immune boss. */
function physicalWall(enemies: UnitState[], plan: TeamPlan): boolean {
  if (enemies.length === 0) return false;
  if (enemies.filter((unit) => immuneTo(unit, "physical")).length * 2 > enemies.length) return true;
  const focus = enemies.find((unit) => unit.id === plan.focusId);
  return focus !== undefined && isBoss(focus) && immuneTo(focus, "physical");
}

/** Magic wall: more than half of the enemies are magically immune, and this side's active output is mainly magic (magic characters and magic pets outnumber physical characters and physical pets). */
function magicWall(state: BattleState, side: SideId, enemies: UnitState[]): boolean {
  if (enemies.length === 0 || enemies.filter((unit) => immuneTo(unit, "magic")).length * 2 <= enemies.length) return false;
  let spell = 0;
  let physical = 0;
  for (const unit of Object.values(state.units)) {
    if (unit.side !== side || unit.condition !== "active") continue;
    if (unit.kind === "hero") {
      if (unit.role === "spell") spell += 1;
      if (unit.role === "physical") physical += 1;
    } else if (unit.kind === "summon" && !(unit.skillIds ?? []).includes("furnace-mastery")) {
      const kinds = petDamageKinds(unit, (id) => abilities[id]);
      if (kinds.has("magic") && !kinds.has("physical")) spell += 1;
      if (kinds.has("physical") && !kinds.has("magic")) physical += 1;
    }
  }
  return spell > physical;
}

/** Output pet that only deals physical damage (shield pets excluded). */
function physicalOnlyPet(unit: UnitState): boolean {
  if (unit.kind !== "summon" || (unit.skillIds ?? []).includes("furnace-mastery")) return false;
  const kinds = petDamageKinds(unit, (id) => abilities[id]);
  return kinds.has("physical") && !kinds.has("magic");
}

/** Magic output pet in reserve: divine beast Longma leads as the single-target magic starter (WEGO setting), then by carry order a pet that only deals magic and is not a shield pet. */
function spellLeadReserve(pool: Array<Extract<UnitState, { kind: "summon" }>>): Extract<UnitState, { kind: "summon" }> | undefined {
  const spellPet = (unit: UnitState) => {
    if ((unit.skillIds ?? []).includes("furnace-mastery")) return false;
    const kinds = petDamageKinds(unit, (id) => abilities[id]);
    return kinds.has("magic") && !kinds.has("physical");
  };
  return pool.find((unit) => unit.label === "神兽龙马" && spellPet(unit)) ?? pool.find(spellPet);
}

/** HP this medicine can actually add: healing is capped by "max HP - injury", and the medicine's injury recovery raises the cap first. */
export function medicineHpGain(
  unit: Pick<UnitState, "hp" | "injury" | "baseStats" | "level">,
  effect: Extract<CombatItemEffect, { kind: "medicine" }>,
  quality: ItemQuality | undefined,
): number {
  const hp = effect.hp === undefined ? 0 : itemAmount(effect.hp, quality, unit.level);
  const injury = effect.injury === undefined ? 0 : itemAmount(effect.injury, quality, unit.level);
  const cap = Math.min(unit.baseStats.maxHp, unit.baseStats.maxHp - (unit.injury ?? 0) + injury);
  return Math.max(0, Math.min(unit.hp + hp, cap) - unit.hp);
}

function decision(actor: UnitState, abilityId: string, targetIds: UnitId[], priority: number, reason: string, itemSlot?: number): TacticalOrderDecision {
  return {
    order: {
      actorId: actor.id,
      abilityId,
      ...(targetIds.length > 0 ? { targetIds } : {}),
      ...(itemSlot === undefined ? {} : { itemSlot }),
    },
    priority,
    reason,
  };
}

function activeUnits(state: BattleState, side: SideId): UnitState[] {
  return Object.values(state.units).filter((unit) => unit.side === side && unit.condition === "active");
}

/**
 * Seal the boss first, then the enemy healers, damage dealers and sealers. Bosses with seal immunity are already excluded
 * when picking targets (see selectTargets); remaining bosses can be sealed, so they are the main seal target.
 */
function targetThreatWeight(unit: UnitState): number {
  const role = unit.kind === "hero" ? unit.role : undefined;
  const roleWeight = role === "support" ? 3 : role === "physical" || role === "spell" ? 2 : role === "control" ? 1 : 0;
  return bossWeight(unit) * 7 + roleWeight * 2;
}

/**
 * Focus fire by sect: enemy sects are visible from the start, so hit fragile characters such as heavy physical and magic
 * damage dealers first, then sealers, then supports; summons rank after characters. Bosses still come first.
 */
function focusWeight(unit: UnitState): number {
  const roleWeight = unit.kind !== "hero" ? 0
    : unit.role === "control" ? 2 : unit.role === "support" ? 1 : 3;
  return bossWeight(unit) * 10 + roleWeight;
}

function bossWeight(unit: UnitState): number {
  return unit.id.includes("boss") || unit.id.includes("leader") ? 1 : 0;
}

function isUnit(unit: UnitState | undefined): unit is UnitState {
  return unit !== undefined;
}

function isTacticalActor(unit: UnitState): unit is TacticalActor {
  return unit.kind === "hero" || unit.kind === "summon" || unit.kind === "nascent-spirit";
}

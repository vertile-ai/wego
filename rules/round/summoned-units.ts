import { canSelectEnemy } from "./targets";
import { getAbility } from "../abilities";
import { unitSkillLevel } from "../skill-level";
import { Battle } from "../battle";
import { evaluateStarTalentSupport } from "../star-talent-support";
import { BASIS_POINTS } from "../rules";
import { BattleUnit, createBattleUnit } from "../unit";
import type { AbilityDefinition, RoundOrder, StatusInstance, UnitId, UnitState } from "../types";
import { type EventCollector, type PendingAction, type RandomSource, WALKING_CORPSE_DEFENSE_CAP_BPS, WALKING_CORPSE_DEFENSE_STEP_BPS, oppositeSide, readRoll } from "./shared";
import { starTalentRoll } from "./star-talent-physical";
import { hasSealNativeStarTalent } from "./star-talent-seal";
import { soulTurningEnergyCost } from "../star-talent-seal";
import { hasFreeCloneCell } from "./tower";
import { getSummonedTemplates } from "../config-loader";
import { applySummonFormation } from "../team-modifiers";
import { applyFormationStats, getFormation } from "../formations";

/** The native text of Xingying Xiangsui only gives "higher / lower chance"; 70% / 30% is used as a replayable WEGO setting. */
const SOUL_CLONE_MAJOR_SKILL_CHANCE_BPS = 7_000;
const WALKING_CORPSE_DEFENSE_STATUS_SOURCE = "soul_youming_difu_walking-corpse";
/** Status duration is deducted once at round end and refreshed from this battle's count at round start, so no separate permanent status timer is needed. */
const WALKING_CORPSE_DEFENSE_STATUS_ROUNDS = 2;

/** Units summoned by system monsters also have MP locked; rage is decided by battle mode and side. */
function monsterLocks(source: BattleUnit): Pick<UnitState, "mpLocked"> {
  const { mpLocked } = source.toState();
  return mpLocked ? { mpLocked } : {};
}

export function summonNinjaHound(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  random: RandomSource,
): void {
  const source = battle.getUnit(sourceId);
  if (battle.units.some((unit) => unit.id.startsWith(`${sourceId}-ninja-hound-`) && unit.isActive())) return;
  const config = getSummonedTemplates().ninjaHound;
  const labels = config.labels ?? [config.label ?? "忍犬"];
  const rollBps = readRoll(random, { round: battle.round, actionId, sourceId, targetId: sourceId, checkId: "sect-status" });
  const label = labels[Math.min(labels.length - 1, Math.floor(rollBps * labels.length / BASIS_POINTS))];
  let index = 1;
  let id = `${sourceId}-ninja-hound-${index}`;
  while (battle.findUnit(id)) {
    index += 1;
    id = `${sourceId}-ninja-hound-${index}`;
  }
  const state: UnitState = {
    id,
    label,
    modelId: "1025",
    side: source.side,
    kind: "summon",
    condition: "active",
    level: source.level,
    baseStats: config.baseStats,
    hp: config.baseStats.maxHp,
    mp: config.baseStats.maxMp,
    rage: 0,
    ...monsterLocks(source),
    statuses: [],
    traits: ["summon.conjured"],
    ghostReviveHp: config.ghostReviveHp ?? 0,
  };
  applySummonFormation(state, source);
  battle.addUnit(createBattleUnit(state, battle.mode));
  collector.emit({ type: "SummonCreated", actionId, sourceId, targetId: id, label });
}

function isSoulCloneId(id: UnitId): boolean {
  return id.includes("-soul-clone-");
}

function isCorpseMirrorId(id: UnitId): boolean {
  return id.includes("-corpse-mirror-");
}

/**
 * Clones only borrow this round's pending array; no extra orders are stored, and the order protocol submitted by players is unchanged.
 * This lets player-side clones act automatically next round, and lets a just-summoned clone act once this round.
 */
export function queueAutomaticCloneOrders(
  battle: Battle,
  collector: EventCollector,
  pending: PendingAction[],
  scheduledCloneIds: Set<UnitId>,
  random: RandomSource,
  forcedNext: boolean,
): void {
  for (const clone of battle.units) {
    if (!clone.isActive() || (!isSoulCloneId(clone.id) && !isCorpseMirrorId(clone.id))
      || scheduledCloneIds.has(clone.id)) {
      continue;
    }
    scheduledCloneIds.add(clone.id);
    const order = automaticCloneOrder(battle, collector, clone, random);
    if (order === undefined) continue;
    pending.push({
      order,
      index: pending.length,
      ...(forcedNext ? { forcedNext: true } : {}),
    });
  }
}

function automaticCloneOrder(
  battle: Battle,
  collector: EventCollector,
  clone: BattleUnit,
  random: RandomSource,
): RoundOrder | undefined {
  const state = clone.toState();
  const abilityIds = state.kind === "hero" || state.kind === "summon" ? state.abilityIds ?? [] : [];
  const owned = abilityIds
    .map((id) => getAbility(id))
    .filter((ability): ability is AbilityDefinition => ability !== undefined);
  const enemyTargets = battle.unitsOn(oppositeSide(clone.side)).filter(unit => canSelectEnemy(clone, unit));

  if (isSoulCloneId(clone.id)) {
    const cloneOwner = state.cloneSourceId === undefined ? undefined : battle.findUnit(state.cloneSourceId);
    const soulConfusion = owned.find((ability) => ability.label === "神魂颠倒");
    const cloneSoulConfusionTalent = cloneOwner !== undefined && hasSealNativeStarTalent(cloneOwner, 9659);
    // With insufficient energy, no roll is made and Qingyi Mianmian or Qianzhushou is used as usual, so the action is not wasted.
    if (cloneSoulConfusionTalent && soulConfusion !== undefined && clone.energyOf(soulConfusion.id)
      >= soulTurningEnergyCost(soulConfusion.energyCost ?? 0, clone.side, battle.unitsOn(clone.side).map(unit => unit.toState()))) {
      const actionId = `r${battle.round}-clone-select-${clone.id}`;
      if (starTalentRoll(battle, collector, random, actionId, cloneOwner.id, clone.id, 9659, "soul-confusion", 3_000)) {
        const heroTargets = enemyTargets.filter((unit) => unit.kind === "hero");
        const selectedTargets = (heroTargets.length > 0 ? heroTargets : enemyTargets)
          .slice(0, soulConfusion.maximumTargets)
          .map((unit) => unit.id);
        return { actorId: clone.id, abilityId: soulConfusion.id, targetIds: selectedTargets };
      }
    }
    const pansiAbilities = owned.filter((ability) => ability.label === "情意绵绵" || ability.label === "千蛛手");
    if (pansiAbilities.length === 0 || enemyTargets.length === 0) return undefined;
    let selected = pansiAbilities[0];
    const major = pansiAbilities.find((ability) => ability.label === "情意绵绵");
    const minor = pansiAbilities.find((ability) => ability.label === "千蛛手");
    if (major !== undefined && minor !== undefined) {
      const actionId = `r${battle.round}-clone-select-${clone.id}`;
      const rollBps = readRoll(random, {
        round: battle.round,
        actionId,
        sourceId: clone.id,
        targetId: clone.id,
        checkId: "sect-status",
      });
      const majorSelected = rollBps < SOUL_CLONE_MAJOR_SKILL_CHANCE_BPS;
      collector.emit({
        type: "ChanceRolled",
        actionId,
        sourceId: clone.id,
        targetId: clone.id,
        checkId: "sect-status",
        probabilityBps: SOUL_CLONE_MAJOR_SKILL_CHANCE_BPS,
        rollBps,
        success: majorSelected,
      });
      selected = majorSelected ? major : minor;
    }
    return {
      actorId: clone.id,
      abilityId: selected.id,
      targetIds: enemyTargets.slice(0, selected.maximumTargets).map((unit) => unit.id),
    };
  }

  // The mirror reuses the usable skills of the copied summon; without an attack skill it falls back to basic attack, so the mirror always acts automatically.
  const selected = owned.find((ability) => ability.targetSide === "enemy")
    ?? owned.find((ability) => ability.targetSide === "any")
    ?? getAbility("basicAttack");
  if (selected === undefined) return undefined;
  if (selected.targetSide === "none") {
    return { actorId: clone.id, abilityId: selected.id };
  }
  if (enemyTargets.length === 0) return undefined;
  return {
    actorId: clone.id,
    abilityId: selected.id,
    targetIds: enemyTargets.slice(0, selected.maximumTargets).map((unit) => unit.id),
  };
}

/** The caster's Xingshi Zourou defense down is rebuilt from this battle's successful use count, with no separate fixed cap on status duration. */
export function applyWalkingCorpseCasterDefensePenalty(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  caster: BattleUnit,
): void {
  const uses = battle.walkingCorpseCasterUses[caster.id] ?? 0;
  if (uses <= 0 || !caster.isActive()) return;
  const amountBps = Math.min(WALKING_CORPSE_DEFENSE_CAP_BPS, uses * WALKING_CORPSE_DEFENSE_STEP_BPS);
  const status: StatusInstance = {
    statusId: "defenseDown",
    sourceId: caster.id,
    sourceSkillId: WALKING_CORPSE_DEFENSE_STATUS_SOURCE,
    remainingRounds: WALKING_CORPSE_DEFENSE_STATUS_ROUNDS,
    amount: 0,
    amountBps,
    defenseScope: "both",
  };
  caster.applyStatusInstance(status);
  collector.emit({
    type: "StatusApplied",
    actionId,
    sourceId: caster.id,
    targetId: caster.id,
    statusId: status.statusId,
    sourceSkillId: status.sourceSkillId,
    remainingRounds: status.remainingRounds,
    amountBps: status.amountBps,
  });
}

export function refreshWalkingCorpseCasterDefense(
  battle: Battle,
  collector: EventCollector,
): void {
  const actionId = `r${battle.round}-walking-corpse-refresh`;
  for (const caster of battle.units) {
    if ((battle.walkingCorpseCasterUses[caster.id] ?? 0) > 0) {
      applyWalkingCorpseCasterDefensePenalty(battle, collector, actionId, caster);
    }
  }
}

export function summonSoulClone(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
): void {
  const source = battle.getUnit(sourceId);
  if (!source.isActive() || !hasFreeCloneCell(battle, source.side)
    || battle.units.some((unit) => unit.id.startsWith(`${sourceId}-soul-clone-`) && unit.isActive())) return;
  const sourceState = source.toState();
  let index = 1;
  let id = `${sourceId}-soul-clone-${index}`;
  while (battle.findUnit(id)) {
    index += 1;
    id = `${sourceId}-soul-clone-${index}`;
  }
  const cloneState: UnitState = {
    ...sourceState,
    id,
    label: source.label,
    cloneSourceId: sourceId,
    condition: "active",
    hp: source.baseStats.maxHp,
    mp: source.baseStats.maxMp,
    rage: 0,
    statuses: [],
    ...(sourceState.kind === "summon" ? { reviveRoundsRemaining: undefined } : {}),
  } as UnitState;
  battle.addUnit(createBattleUnit(cloneState, battle.mode));
  collector.emit({ type: "SummonCreated", actionId, sourceId, targetId: id, label: cloneState.label });
}

export function summonCorpseMirror(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  ghost: BattleUnit,
): boolean {
  const source = battle.getUnit(sourceId);
  if (!source.isActive() || !hasFreeCloneCell(battle, source.side, true)
    || battle.units.some((unit) => isCorpseMirrorId(unit.id) && unit.toState().cloneSourceId === ghost.id)) return false;
  const ghostState = ghost.toState();
  if (ghostState.kind !== "summon") return false;
  const previous = ghostState.teamModifiers;
  const previousSeat = previous?.monsterSlot ? getFormation(previous.formationId).positions[previous.monsterSlot - 1] : undefined;
  let index = 1;
  let id = `${ghost.id}-corpse-mirror-${index}`;
  while (battle.findUnit(id)) {
    index += 1;
    id = `${ghost.id}-corpse-mirror-${index}`;
  }
  const mirrorState: typeof ghostState = {
    ...ghostState,
    teamModifiers: undefined,
    speedRollBps: undefined,
    baseStats: applyFormationStats({ ...ghostState.baseStats, speed: previous?.speedBeforeFormation ?? ghostState.baseStats.speed },
      {}, previousSeat?.effect),
    id,
    label: `${ghost.label}·镜像`,
    side: source.side,
    cloneSourceId: ghost.id,
    traits: [...ghostState.traits, "summon.conjured"],
    condition: "active",
    // The mirror is a newly entered unit and does not inherit the corpse's injury; otherwise its HP cap would be pushed to zero.
    injury: 0,
    hp: ghost.baseStats.maxHp,
    mp: ghost.baseStats.maxMp,
    rage: 0,
    // The mirror switches to the caster's side, so MP lock follows the caster instead of the corpse's original side.
    mpLocked: undefined,
    ...monsterLocks(source),
    statuses: [],
    // The native mirror duration is not published; it reuses the existing aid summon lifecycle of leaving on the tenth round.
    summonAidExpiresRound: battle.round + 9,
    // The mirror keeps the source summon's skills but accepts no player commands.
    ...(ghostState.abilityIds !== undefined
      ? { abilityIds: [...ghostState.abilityIds] }
      : {}),
    reviveRoundsRemaining: undefined,
    // After switching to the caster's side the mirror no longer belongs to its original owner: it cannot use the other side's medicine bar, and owner-related skill books cannot affect the other side's heroes.
    summonOwnerId: undefined,
    combatItemOwnerId: undefined,
    combatItemSlots: undefined,
    combatItemActivated: undefined,
  };
  applySummonFormation(mirrorState, source);
  battle.addUnit(createBattleUnit(mirrorState, battle.mode));
  collector.emit({ type: "SummonCreated", actionId, sourceId, targetId: id, label: mirrorState.label });
  return true;
}

export function summonXiaotianDog(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
): void {
  const source = battle.getUnit(sourceId);
  if (battle.units.some((unit) => unit.id.startsWith(`${sourceId}-xiaotian-dog-`) && unit.isActive())) {
    return;
  }
  let index = 1;
  let id = `${sourceId}-xiaotian-dog-${index}`;
  while (battle.findUnit(id)) {
    index += 1;
    id = `${sourceId}-xiaotian-dog-${index}`;
  }

  const state: UnitState = {
    id,
    label: getSummonedTemplates().xiaotianDog.label!,
    modelId: "1025",
    side: source.side,
    kind: "summon",
    condition: "active",
    level: 1,
    baseStats: getSummonedTemplates().xiaotianDog.baseStats,
    hp: getSummonedTemplates().xiaotianDog.baseStats.maxHp, mp: getSummonedTemplates().xiaotianDog.baseStats.maxMp,
    rage: 0,
    ...monsterLocks(source),
    statuses: [],
    traits: ["summon.conjured"],
    ghostReviveHp: 1,
  };
  applySummonFormation(state, source);
  battle.addUnit(createBattleUnit(state, battle.mode));
  collector.emit({
    type: "SummonCreated",
    actionId,
    sourceId,
    targetId: id,
    label: state.label,
  });
}

export function summonSwordGuardian(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  label: string,
  protectionStatus: "swordGuardian" | "swordSpirit" = "swordGuardian",
): void {
  const source = battle.getUnit(sourceId);
  if (battle.units.some((unit) => (
    unit.kind === "summon"
      && unit.isActive()
      && unit.statuses.some((status) => status.statusId === "swordGuardian" && status.sourceId === sourceId)
  ))) {
    return;
  }

  let index = 1;
  const idPrefix = protectionStatus === "swordSpirit" ? "sword-spirit" : "sword-guardian";
  let id = `${sourceId}-${idPrefix}-${index}`;
  while (battle.findUnit(id)) {
    index += 1;
    id = `${sourceId}-${idPrefix}-${index}`;
  }

  const protectionStatusInstance: StatusInstance = {
    statusId: "swordGuardian",
    sourceId,
    remainingRounds: 99,
    triggeredThisRound: false,
    ...(protectionStatus === "swordSpirit" ? { availableOnRound: battle.round } : {}),
  };

  const state: UnitState = {
    id,
    label,
    modelId: "1003",
    side: source.side,
    kind: "summon",
    condition: "active",
    level: 1,
    baseStats: {
      maxHp: 360,
      maxMp: 0,
      physicalAttack: 0,
      physicalDefense: 60,
      magicAttack: 0,
      magicDefense: 54,
      speed: 1,
    },
    hp: 360,
    mp: 0,
    rage: 0,
    ...monsterLocks(source),
    statuses: [protectionStatusInstance],
    traits: ["summon.conjured"],
    ghostReviveHp: 1,
  };
  applySummonFormation(state, source);
  battle.addUnit(createBattleUnit(state, battle.mode));
  collector.emit({
    type: "SummonCreated",
    actionId,
    sourceId,
    targetId: id,
    label,
  });
}

export function summonSwordSpirit(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  label: string,
): void {
  summonSwordGuardian(battle, collector, actionId, sourceId, label, "swordSpirit");
}

export function summonUnderworldCompanions(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  random: RandomSource,
  summonCount?: 1 | 2,
): void {
  const source = battle.getUnit(sourceId);

  const { oxHead, horseFace } = getSummonedTemplates().underworldCompanions;
  const companionOptions = [
    { idSuffix: "ox-head", modelId: "npc-1195", ...oxHead },
    { idSuffix: "horse-face", modelId: "npc-1200", ...horseFace },
  ] as const;
  // Summoning ox-head and horse-face belongs to the main skill of "Tongling" (Tongling Jue).
  const state = source.toState();
  const skillLevel = unitSkillLevel(source, state.kind === "hero" && state.abilityIds?.includes("sect_youming_difu_spirit_link_3322")
    ? "sect_youming_difu_spirit_link_3322" : "sect_youming_difu_spirit_link_spirit_call");
  const companions = summonCount === 2 || summonCount === undefined && skillLevel >= 70
    ? companionOptions
    : [companionOptions[Math.floor(readRoll(random, {
        round: battle.round,
        actionId,
        sourceId,
        targetId: sourceId,
        checkId: "sect-status",
      }) / 5_000)]];

  const supportRules = evaluateStarTalentSupport({ actor: source.toState(), abilityId: "" }).rules;
  const hasSkill = (id: number) => supportRules.some(rule => rule.nativeSkillId === id);
  for (const companion of companions) {
    if (battle.units.some(unit => unit.isActive() && unit.id.startsWith(`${sourceId}-underworld-companion-${companion.idSuffix}-`))) continue;
    const strongHp = hasSkill(9534) ? source.level * 4 + 50 : 0;
    const statAt = (perLevel: number): number => Math.floor(source.level * perLevel);
    const maxHp = statAt(companion.statsPerLevel.maxHp) + strongHp;
    const skillIds = [
      ...companion.skillIds,
      ...(companion.idSuffix === "horse-face" && hasSkill(9533) ? ["advanced-combo", "life-saving"] : []),
      ...(companion.idSuffix === "ox-head" && hasSkill(9535) ? ["advanced-terror", "perception"] : []),
      ...(hasSkill(9534) ? ["advanced-sturdiness"] : []),
    ];
    let index = 1;
    let id = `${sourceId}-underworld-companion-${companion.idSuffix}-${index}`;
    while (battle.findUnit(id)) {
      index += 1;
      id = `${sourceId}-underworld-companion-${companion.idSuffix}-${index}`;
    }

    const state: UnitState = {
      id,
      label: companion.label,
      modelId: companion.modelId,
      side: source.side,
      kind: "summon",
      condition: "active",
      level: source.level,
      summonOwnerId: source.id,
      skillIds,
      baseStats: {
        maxHp,
        maxMp: 0,
        physicalAttack: statAt(companion.statsPerLevel.physicalAttack),
        physicalDefense: statAt(companion.statsPerLevel.physicalDefense),
        magicAttack: 0,
        magicDefense: statAt(companion.statsPerLevel.magicDefense),
        speed: statAt(companion.statsPerLevel.speed),
        // Advanced critical applies on the panel, with the same values as the summon skill book.
        ...(skillIds.includes("advanced-critical")
          ? { physicalCriticalChanceBps: 2_000, physicalCriticalMultiplierBps: 20_000 } : {}),
      },
      hp: maxHp,
      // Cultivation inherits the owner's hero cultivation at entry.
      cultivation: { ...source.cultivation },
      mp: 0,
      rage: 0,
      ...monsterLocks(source),
      statuses: [],
      traits: ["summon.conjured"],
      ghostReviveHp: 1,
    };
    applySummonFormation(state, source);
    battle.addUnit(createBattleUnit(state, battle.mode));
    collector.emit({
      type: "SummonCreated",
      actionId,
      sourceId,
      targetId: id,
      label: state.label,
    });
  }
}

export function summonMountainSpirit(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
): void {
  const source = battle.getUnit(sourceId);
  if (battle.units.some((unit) => (
    unit.kind === "summon"
      && unit.isActive()
      && unit.id.startsWith(`${sourceId}-mountain-spirit-`)
  ))) {
    return;
  }

  let index = 1;
  let id = `${sourceId}-mountain-spirit-${index}`;
  while (battle.findUnit(id)) {
    index += 1;
    id = `${sourceId}-mountain-spirit-${index}`;
  }

  const state: UnitState = {
    id,
    label: "巡山灵卫",
    modelId: "1140",
    side: source.side,
    kind: "summon",
    condition: "active",
    level: 1,
    baseStats: getSummonedTemplates().mountainSpirit.baseStats,
    hp: getSummonedTemplates().mountainSpirit.baseStats.maxHp,
    mp: 0,
    rage: 0,
    ...monsterLocks(source),
    statuses: [],
    traits: ["summon.conjured"],
    ghostReviveHp: 1,
  };
  applySummonFormation(state, source);
  battle.addUnit(createBattleUnit(state, battle.mode));
  collector.emit({
    type: "SummonCreated",
    actionId,
    sourceId,
    targetId: id,
    label: state.label,
  });
}

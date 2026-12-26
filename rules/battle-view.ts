import { abilityEnergyCost } from "./ability-availability";
import { oppositeSide } from "./ai-core";
import { getAbility } from "./abilities";
import { autoAbilityOptionsFor, createAutoBattleOrders, type AutoBattleRules } from "./auto-battle";
import { Battle } from "./battle";
import { applyOpponentEventVisibility, applyOpponentVisibility } from "./battle-visibility";
import { isCorpseMirrorUnit } from "./battle-orders";
import type { QuestBattleRules } from "./battle-outcome";
import { carriedSummonsFor, nascentSpiritCallBlocked, nascentSpiritCallsUsed, nascentSpiritsFor, NASCENT_SPIRIT_SLOTS, SUMMON_SLOTS, type ReserveBattle } from "./battle-reserves";
import type { CombatItemSettlement } from "./battle-settlement";
import type { CompositionId } from "./compositions";
import type { EncounterBattleOptions } from "./encounter-battle";
import { equipmentPassiveRuntime } from "./equipment-passives";
import { canUnitFlee, lowHpFleeChanceBps } from "./flee";
import { formationSkillOverview } from "./formation-skills";
import { getInventoryItem, type InventoryItemDefinition } from "./inventory";
import { MONSTER_SQUAD_TEMPLATES } from "./monster-templates";
import { nascentSpiritUnitId } from "./nascent-spirit-battle";
import { NASCENT_SPIRIT_CALL_LIMIT } from "./nascent-spirits";
import { nativeTraitEffects } from "./native-character-traits";
import { canPlanBattleAction, SUMMON_LIMIT } from "./order-validation";
import { abilityWithPhoenixReturnRage, effectiveMpCost, effectiveRageCost } from "./rage-cost";
import { isSwallowed } from "./round/mhxy-divine-star-effects";
import { canSelectEnemy, starTalentTargetsHidden } from "./round/targets";
import { getSetEnergyCost } from "./sets";
import { isSoulFormulaAbilityId } from "./soul-formulas";
import { getStarBurst } from "./star-burst";
import { sealStarRageCost } from "./star-talent-seal";
import { abilityWithSupportStarRage } from "./star-talent-support";
import { statusIsDispellable, statusPolarity, type StatusPolarity } from "./status-classes";
import type { SummonCaptureForm } from "./summons";
import { ghostSealTarget, isGhostSeal, summonManaCost } from "./summon-skills";
import { treasureBySkill, treasureDescription, unavailableTreasure } from "./treasures";
import { PARTY_SLOTS } from "./world/roster";
import type { AbilityId, BaseStats, BattleEvent, BattleOutcome, BattleState, RoundOrders, SideId, StatusInstance, UnitState } from "./types";
import { isAiOnly, isWaitingForPvpOpponent, type BattlePhase } from "../battle/session";
import type { BattleMode } from "../battle/side";
import { PlayerError } from "../player-error";

/**
 * What one side of a battle may see: the battle state filtered by visibility (opponent details in pvp, unrevealed soul skills,
 * hidden bosses), and the options of the viewing side. The game adds its own activity fields on top.
 */

export interface EffectiveAbilityCost {
  treasure?: { description: string; rank: number; power: number; cost: number; blocked: boolean };
  mpCost: number;
  rageCost: number;
  energyCost: number;
}

export type EffectiveAbilityCosts = Record<string, Record<string, EffectiveAbilityCost>>;

export interface BattleView {
  /** Special win, loss and acting rules of a story battle. */
  questRules?: QuestBattleRules;
  /** PvP spectators see both sides' HP. A single item inspection never changes this. */
  opponentHpRevealed?: boolean;
  /** Only in the reply to an order submission: units whose orders were ignored because they cannot act now (departed, downed non-heroes and so on). */
  ignoredOrderActorIds?: string[];
  availableSummons: Array<{ id: string; label: string; level: number; modelId: string; actorId: string; available: boolean; deployed?: boolean }>;
  /** Nascent spirits this account can call with the nascent spirit order; `unavailableReason` says why one cannot be called. */
  availableNascentSpirits: Array<{
    id: string; label: string; level: number; modelId: string; sectId?: string; position: string;
    combatStats: BaseStats; abilityIds: string[]; available: boolean; unavailableReason?: string;
  }>;
  /** Nascent spirit calls of this side (the default spirit's entry does not count) and the spirit save ids that entered this battle. */
  nascentSpiritCalls: { used: number; limit: number; enteredSpiritIds: string[] };
  /** Flee eligibility and current low-HP trigger chance of this side's units; the action itself is judged when it happens. */
  fleeOptions: Array<{ actorId: string; canFlee: boolean; automaticProbabilityBps: number }>;
  /** Star bursts of this side's heroes: cost, description and whether an order can start one now. */
  starBurstOptions: Array<{ actorId: string; cost: number; current: number; canActivate: boolean; description: string }>;
  /** Formation skills and morale of both sides, relative to the viewer; at full morale any of our hero orders may carry formationSkill. */
  formationSkills: Record<"ally" | "enemy", ReturnType<typeof formationSkillOverview>>;
  /** Live targets the player can capture; their identity is fixed at battle start. */
  capturableTargets: Array<{
    targetId: string;
    speciesId: string;
    isVariant: boolean;
    captureForm: SummonCaptureForm;
    startingLevel: number;
  }>;
  formations: Record<SideId, string>;
  battleId: string;
  mode: BattleMode;
  compositionId: CompositionId;
  enemyCompositionId: CompositionId;
  state: BattleState;
  /** The viewer's heroes, summons and nascent spirits by speed after status modifiers; skill speed modifiers apply at resolution. */
  allySpeedOrder: string[];
  /** Whether each status on the field is a buff, a debuff or internal; clients group by it and hide internal ones. */
  statusPolarities: Record<string, StatusPolarity>;
  /** Summons fielded by each of the viewer's heroes this battle, the starting summon included. */
  summonUses: Record<string, number>;
  /** Public energy skills, summon counts and star burst costs of both sides' heroes; no action permissions. */
  battleEnergyOverview: Record<string, {
    summonUses: number;
    starBurstCost?: number;
    starBurstIcon?: string;
    energySkills: Array<{ id: string; cost: number; resource: "energy" | "setEnergy"; hidden?: true }>;
  }>;
  /** Bag slot behind each combat item bar slot of the viewer's heroes; empty for battles without a bag. */
  combatItemSources: Record<string, number[]>;
  combatItemDefinitions: Record<string, InventoryItemDefinition>;
  /** Server-side effective costs of the skills the viewer's units carry. */
  effectiveAbilityCosts: EffectiveAbilityCosts;
  hiddenTargetAbilityIds: Record<string, AbilityId[]>;
  /** Skills each of the viewer's units may save as its default automatic order. */
  autoAbilityOptions: Record<string, AbilityId[]>;
  /** The viewer's default orders with their chosen targets, the same automatic decision used at submission. */
  autoBattleOrders: RoundOrders;
  events: BattleEvent[];
  /** Neither pve nor pvp has a round limit. */
  maximumRounds: number | null;
  outcome: BattleOutcome | null;
  phase: BattlePhase;
  playerSide: SideId;
  playerFinished: boolean;
  opponentFinished: boolean;
  playerPresented: boolean;
  opponentPresented: boolean;
  planningSecondsRemaining: number;
  planningDeadlineMs: number;
  presentationDeadlineMs: number;
  /** AI-controlled pve and AI-only pvp skip the presentation wait and go straight to the next round. */
  aiMode: boolean;
  /** Server planning window of the current round, in seconds. */
  planningDurationSeconds: number;
  /** True while a real-account pvp battle waits for the guest; no round time is spent meanwhile. */
  waitingForOpponent?: boolean;
}

/** Battle status for read-only checks, without building a full view. */
export type BattleStatus = Pick<BattleView,
  "battleId" | "mode" | "phase" | "playerSide" | "playerFinished" | "opponentFinished" | "planningDeadlineMs"
  | "planningSecondsRemaining" | "planningDurationSeconds" | "presentationDeadlineMs" | "aiMode" | "waitingForOpponent" | "outcome"
> & { round: number };

/** Battle fields a view reads. */
export interface BattleViewSession extends Pick<ReserveBattle, "mode" | "state" | "playerSide" | "formations" | "summonUses"
  | "reservesBySide" | "nascentSpiritEntries" | "deployedPets"> {
  battleId: string;
  opponentSide: SideId;
  events: BattleEvent[];
  outcome: BattleOutcome | null;
  playerFinished: boolean;
  opponentFinished: boolean;
  planningDeadlineMs: number;
  planningDurationSeconds: number;
  presentationDeadlineMs: number;
  awaitingPresentation: boolean;
  accountIds: Partial<Record<SideId, string>>;
  aiSides: Partial<Record<SideId, boolean>>;
  presentedSides: Set<SideId>;
  /** Soul skills already shown in action (`unit:skill`); only those are visible to the opponent. */
  revealedSoulSkills: Set<string>;
  combatItemSettlements: CombatItemSettlement[];
  questRules?: QuestBattleRules;
  autoBattleRules: AutoBattleRules;
  scenario: { compositionId: CompositionId; enemyCompositionId: CompositionId; maximumRounds: number | null };
  encounter?: Pick<EncounterBattleOptions, "summon" | "squadTemplateId">;
}

/** Project rule: Dongming herb reads a single enemy once, without changing either side's view. */
export function inspectDongmingHp(state: BattleState, side: SideId, actorId: string, targetId: string) {
  const battle = Battle.fromState(state);
  const actor = battle.findUnit(actorId);
  const item = getAbility("useItem");
  if (!actor || actor.side !== side || (actor.kind !== "hero" && actor.kind !== "summon") || isCorpseMirrorUnit(state.units[actorId])) {
    throw new PlayerError("请指定己方人物或召唤兽使用洞冥草。");
  }
  if (!actor.isActive() || actor.actionSkipReason(item, battle.round) || isSwallowed(battle, actor)
    || actor.hasStatus("confused") || actor.hasStatus("frenzy") || actor.kind === "summon" && actor.hasStatus("towerConfused")
    || actor.statuses.some(s => s.statusId === "feared" && (s.activeFromRound ?? 0) <= battle.round)) {
    throw new PlayerError("该单位当前不能使用物品。");
  }
  const target = battle.findUnit(targetId);
  if (!target || !canSelectEnemy(actor, target, item)) throw new PlayerError("请选择一名可选中的存活敌人。");
  const unit = state.units[targetId];
  return { targetId, label: unit.label, hp: unit.hp, maxHp: unit.baseStats.maxHp };
}

/** Automatic rules of the units of `side`. */
export function autoRulesForSide(session: { autoBattleRules: AutoBattleRules; state: BattleState }, side: SideId): AutoBattleRules {
  return Object.fromEntries(Object.entries(session.autoBattleRules).filter(([id]) => session.state.units[id]?.side === side));
}

/** Buff, debuff or internal for each status id, in first-seen order. */
export function statusPolaritiesOf(statusIds: Iterable<string>): Record<string, StatusPolarity> {
  return Object.fromEntries([...statusIds].map(statusId => [statusId, statusPolarity(statusId as StatusInstance["statusId"])]));
}

export function battleStatusOf(
  session: Pick<BattleViewSession, "battleId" | "mode" | "state" | "playerSide" | "opponentSide" | "awaitingPresentation" | "outcome"
    | "playerFinished" | "opponentFinished" | "planningDeadlineMs" | "planningDurationSeconds" | "presentationDeadlineMs" | "aiSides" | "accountIds">,
  currentTime: number, viewerSide: SideId = session.playerSide,
): BattleStatus {
  const phase: BattlePhase = session.awaitingPresentation
    ? "presenting"
    : session.outcome
      ? "finished"
      : "planning";
  return {
    battleId: session.battleId,
    mode: session.mode,
    phase,
    round: session.state.round,
    playerSide: viewerSide,
    playerFinished: viewerSide === session.playerSide ? session.playerFinished : session.opponentFinished,
    opponentFinished: viewerSide === session.playerSide ? session.opponentFinished : session.playerFinished,
    planningDeadlineMs: phase === "planning" ? session.planningDeadlineMs : 0,
    planningSecondsRemaining: phase === "planning"
      ? Math.max(0, Math.ceil((session.planningDeadlineMs - currentTime) / 1000))
      : 0,
    planningDurationSeconds: session.planningDurationSeconds,
    presentationDeadlineMs: phase === "presenting" ? session.presentationDeadlineMs : 0,
    aiMode: isAiOnly(session),
    waitingForOpponent: isWaitingForPvpOpponent(session),
    outcome: structuredClone(session.outcome) as BattleOutcome | null,
  };
}

/**
 * The view of `viewerSide`. A spectator follows that side's visibility but also sees opponent HP in pvp. `starBurstIcon` gives
 * the presentation icon of a hero's star burst, if the game has one.
 */
export function battleViewOf(
  session: BattleViewSession, currentTime: number, viewerSide: SideId,
  view: { spectator: boolean; starBurstIcon: (unit: UnitState) => string | null | undefined },
): BattleView {
  const { spectator } = view;
  const status = battleStatusOf(session, currentTime, viewerSide);
  const { phase } = status;
  const speedById = new Map(Battle.fromState(session.state).units.map(unit => [unit.id, unit.effectiveStats().speed]));
  const allyUnitIds = [
    ...PARTY_SLOTS.map(slot => `${viewerSide}-${slot}`),
    ...SUMMON_SLOTS.map(slot => `${viewerSide}-${slot}`),
    ...NASCENT_SPIRIT_SLOTS.map(slot => nascentSpiritUnitId(viewerSide, slot)),
  ];
  const allySpeedOrder = allyUnitIds
    .filter(id => session.state.units[id]?.condition === "active")
    .sort((a, b) => speedById.get(b)! - speedById.get(a)! || a.localeCompare(b));
  const visibleState = structuredClone(session.state) as BattleState;
  const { revealedSoulSkills } = session;
  const hiddenTargetAbilityIds: Record<string, AbilityId[]> = {};
  for (const unit of Object.values(visibleState.units)) {
    for (const status of unit.statuses) status.dispellable = statusIsDispellable(status);
    if (unit.kind !== "hero") continue;
    const copied = unit.starTalentBattle?.wumingStarShiftCopiedAbility;
    if (copied && copied.untilRound >= visibleState.round) {
      unit.abilityIds = [...new Set([...(unit.abilityIds ?? []), copied.abilityId])];
    }
    if (unit.side === viewerSide) {
      const ids = unit.abilityIds?.filter(id => starTalentTargetsHidden(unit, getAbility(id)));
      if (ids?.length) hiddenTargetAbilityIds[unit.id] = ids;
    } else {
      unit.abilityIds = unit.abilityIds?.filter(id => !isSoulFormulaAbilityId(id)
        || revealedSoulSkills.has(`${unit.id}:${id}`));
    }
  }
  // Skill energy is keyed by skill, so a key alone would reveal an unshown soul skill of the opponent; drop those keys too.
  const hiddenSoulSkill = (unitId: string, abilityId: string | undefined) => abilityId !== undefined
    && session.state.units[unitId] !== undefined && session.state.units[unitId]!.side !== viewerSide
    && isSoulFormulaAbilityId(abilityId) && !revealedSoulSkills.has(`${unitId}:${abilityId}`);
  for (const unit of Object.values(visibleState.units)) {
    if (!unit.skillEnergy) continue;
    unit.skillEnergy = Object.fromEntries(Object.entries(unit.skillEnergy).filter(([abilityId]) => !hiddenSoulSkill(unit.id, abilityId)));
  }
  // Spectators of pvp see both sides' HP; everything else follows the visibility of the side they follow.
  const visibility = { viewerSide, opponentHpRevealed: spectator };
  if (session.mode === "pvp") applyOpponentVisibility(visibleState, visibility);
  const bossHidden = hidesBoss(session.encounter);
  if (bossHidden) hideOpponentDetails(visibleState, viewerSide);
  if (!spectator && Object.values(visibleState.units).some(unit => unit.side === viewerSide
    && "abilityIds" in unit && unit.abilityIds?.some(id => isGhostSeal(getAbility(id))))) {
    for (const unit of Object.values(session.state.units)) {
      if (unit.side !== viewerSide && ghostSealTarget(session.state.mode, unit)) visibleState.units[unit.id].ghostSealTarget = true;
    }
  }
  return {
    battleId: status.battleId,
    ...(session.questRules ? { questRules: structuredClone(session.questRules) } : {}),
    allySpeedOrder,
    statusPolarities: statusPolaritiesOf([
      ...Object.values(session.state.units).flatMap(unit => unit.statuses.map(status => status.statusId)),
      // Statuses applied and gone within a round appear only in events; playback still needs to group them.
      ...session.events.flatMap(event => "statusId" in event && typeof event.statusId === "string" ? [event.statusId] : []),
    ]),
    summonUses: Object.fromEntries(Object.entries(session.summonUses).filter(([id]) => id.startsWith(`${viewerSide}-`))),
    battleEnergyOverview: Object.fromEntries(Object.values(session.state.units)
      .filter(unit => unit.kind === "hero")
      .map(unit => {
        const definition = getStarBurst(unit);
        const starBurstIcon = view.starBurstIcon(unit);
        // The energy pool is also keyed by energy skills that star talents bring (not in the skill list); list them too.
        const energySkills: Array<{ id: string; cost: number; resource: "energy" | "setEnergy"; hidden?: true }> = [...new Set([
          ...(unit.abilityIds ?? []), ...Object.keys(unit.skillEnergy ?? {}) as AbilityId[],
        ])]
          .flatMap(abilityId => {
            const energyCost = abilityEnergyCost(unit, getAbility(abilityId), session.state);
            if (unit.side !== viewerSide && isSoulFormulaAbilityId(abilityId)
              && !revealedSoulSkills.has(`${unit.id}:${abilityId}`)) {
              return [{ id: "", cost: 0, resource: "energy" as const, hidden: true as const }];
            }
            return energyCost > 0 ? [{
              id: abilityId,
              cost: energyCost,
              resource: abilityId.startsWith("set_") ? "setEnergy" as const : "energy" as const,
            }] : [];
          });
        const setEnergyCost = getSetEnergyCost(unit.setLoadout);
        const setAbilityId = unit.setLoadout ? `set_${unit.setLoadout.setId}` : undefined;
        if (setEnergyCost !== undefined && setEnergyCost > 0 && setAbilityId !== undefined
          && !energySkills.some(skill => skill.id === setAbilityId)) {
          energySkills.push({ id: setAbilityId, cost: setEnergyCost, resource: "setEnergy" });
        }
        return [unit.id, {
          summonUses: session.summonUses[unit.id] ?? 0,
          ...(definition ? { starBurstCost: definition.cost } : {}),
          ...(starBurstIcon ? { starBurstIcon } : {}),
          energySkills,
        }];
      })),
    combatItemDefinitions: Object.fromEntries(Object.values(visibleState.units)
      .filter(unit => unit.side === viewerSide)
      .flatMap(unit => (unit.combatItemSlots ?? []).flatMap(slot => slot ? [[slot.itemId, getInventoryItem(slot.itemId)]] : []))),
    combatItemSources: Object.fromEntries(session.combatItemSettlements
      .filter(entry => entry.side === viewerSide).map(entry => [entry.unitId, [...entry.sourceIndices]])),
    fleeOptions: Object.values(session.state.units).filter(unit => unit.side === viewerSide).map(unit => ({
      actorId: unit.id,
      canFlee: canPlanBattleAction(unit) && canUnitFlee(unit),
      automaticProbabilityBps: unit.kind === "summon" && unit.condition === "active" && canUnitFlee(unit)
        && !unit.statuses.some(status => status.statusId === "unyielding") ? lowHpFleeChanceBps(unit.hp, unit.baseStats.maxHp) : 0,
    })),
    formationSkills: {
      ally: formationSkillOverview(session.state, viewerSide),
      enemy: formationSkillOverview(session.state, viewerSide === "ours" ? "enemy" : "ours"),
    },
    starBurstOptions: Object.values(session.state.units).filter(unit => unit.side === viewerSide).flatMap(unit => {
      const definition = getStarBurst(unit);
      return definition ? [{
        actorId: unit.id, cost: definition.cost, current: unit.starBurst ?? 0, description: definition.description,
        canActivate: unit.condition === "active" && (unit.starBurst ?? 0) >= definition.cost,
      }] : [];
    }),
    availableSummons: carriedSummonsFor(session, viewerSide).map(entry => ({
      id: entry.id!, label: entry.label, level: entry.level, modelId: entry.modelId,
      actorId: `${viewerSide}-${PARTY_SLOTS[entry.partyIndex ?? -1]}`,
      ...(session.deployedPets ? { deployed: session.deployedPets.has(viewerSide + ":" + entry.id) } : {}),
      available: (session.summonUses[`${viewerSide}-${PARTY_SLOTS[entry.partyIndex ?? -1]}`] ?? 0) < SUMMON_LIMIT
        && !Object.values(session.state.units).some(unit => unit.side === viewerSide && unit.kind === "summon"
        && unit.condition !== "exited" && unit.collectionSummonId === entry.id),
    })),
    availableNascentSpirits: nascentSpiritsFor(session, viewerSide).map(entry => ({
      id: entry.id, label: entry.label, level: entry.level, modelId: entry.modelId,
      ...(entry.sectId === undefined ? {} : { sectId: entry.sectId }), position: entry.position,
      combatStats: { ...entry.combatStats }, abilityIds: [...entry.abilityIds],
      ...((reason) => reason ? { available: false, unavailableReason: reason } : { available: true })(nascentSpiritCallBlocked(session, viewerSide, entry)),
    })),
    nascentSpiritCalls: {
      used: nascentSpiritCallsUsed(session, viewerSide), limit: NASCENT_SPIRIT_CALL_LIMIT,
      enteredSpiritIds: [...new Set((session.nascentSpiritEntries[viewerSide] ?? []).map(entry => entry.spiritId))],
    },
    capturableTargets: !session.outcome && viewerSide === session.playerSide && session.encounter?.summon
      ? Object.values(session.state.units).filter((unit) => unit.side === session.opponentSide
        && unit.kind === "summon" && unit.condition === "active"
        && unit.modelId === session.encounter!.summon!.modelId).map((unit) => ({
        targetId: unit.id,
        speciesId: session.encounter!.summon!.speciesId,
        isVariant: session.encounter!.summon!.isVariant ?? false,
        captureForm: session.encounter!.summon!.captureForm
          ?? (session.encounter!.summon!.isVariant ? "variant" : "baby"),
        startingLevel: session.encounter!.summon!.startingLevel ?? (unit.level ?? 0),
      })) : [],
    formations: { ...session.formations },
    mode: status.mode,
    compositionId: session.scenario.compositionId,
    enemyCompositionId: session.scenario.enemyCompositionId,
    state: visibleState,
    effectiveAbilityCosts: effectiveAbilityCostsFor(session, viewerSide, visibleState),
    hiddenTargetAbilityIds,
    autoAbilityOptions: Object.fromEntries(Object.values(visibleState.units)
      .filter(unit => unit.side === viewerSide
        && (unit.kind === "hero" || unit.kind === "summon" || unit.kind === "nascent-spirit"))
      .map(unit => [unit.id, autoAbilityOptionsFor(unit)])),
    autoBattleOrders: phase === "planning" ? createAutoBattleOrders(bossHidden ? visibleState : session.state, viewerSide, autoRulesForSide(session, viewerSide))
      .filter(order => !isCorpseMirrorUnit(session.state.units[order.actorId])) : [],
    events: (events => session.mode === "pvp" ? applyOpponentEventVisibility(events, session.state.units, visibility) : events)(
      structuredClone(session.events.filter(event => (event.type !== "ActionSkipped"
        || session.state.units[event.actorId]?.side === viewerSide || !isSoulFormulaAbilityId(event.abilityId)
        || revealedSoulSkills.has(`${event.actorId}:${event.abilityId}`))
        && !((event.type === "EnergyRegenerated" || event.type === "EnergyRegenerationBlocked" || event.type === "EnergyDrained")
          && hiddenSoulSkill(event.targetId, event.abilityId)))) as BattleEvent[]),
    ...(session.mode === "pvp" ? { opponentHpRevealed: visibility.opponentHpRevealed } : {}),
    maximumRounds: session.scenario.maximumRounds,
    outcome: status.outcome,
    phase,
    playerSide: status.playerSide,
    playerFinished: status.playerFinished,
    opponentFinished: status.opponentFinished,
    playerPresented: session.presentedSides.has(viewerSide),
    opponentPresented: session.presentedSides.has(oppositeSide(viewerSide)),
    planningSecondsRemaining: status.planningSecondsRemaining,
    planningDeadlineMs: status.planningDeadlineMs,
    presentationDeadlineMs: status.presentationDeadlineMs,
    aiMode: status.aiMode,
    planningDurationSeconds: status.planningDurationSeconds,
    waitingForOpponent: status.waitingForOpponent,
  };
}

/** A battle whose monster template hides the true boss (Wuxing Dazhen, Sheji). */
export function hidesBoss(encounter: Pick<EncounterBattleOptions, "squadTemplateId"> | undefined): boolean {
  const templateId = encounter?.squadTemplateId;
  return templateId !== undefined && MONSTER_SQUAD_TEMPLATES[templateId].some(seat => seat.hiddenBoss);
}

/**
 * A battle hiding its true boss: the monster side sends no tower mechanics or AI profile, every panel value except HP and MP is
 * the average of the side's opening units (fixed for the battle), and the pre-formation speed is dropped. Names, looks, sects and
 * skills are assigned by the template at random, unrelated to which one is the boss. Players, the AI interface and the automatic
 * order suggestions in the view cannot tell the boss before it acts first. HP is sent as it is.
 */
export function hideOpponentDetails(state: BattleState, viewerSide: SideId): void {
  const opponents = Object.values(state.units).filter(unit => unit.side !== viewerSide);
  const originals = opponents.filter(unit => unit.cloneSourceId === undefined);
  // Computed once before any unit changes; averaging inside the loop would let the boss's own values stand out.
  const keys = new Set(originals.flatMap(unit => Object.keys(unit.baseStats) as Array<keyof BaseStats>));
  keys.delete("maxHp");
  keys.delete("maxMp");
  const shared = Object.fromEntries([...keys].map(key =>
    [key, Math.round(originals.reduce((total, unit) => total + (unit.baseStats[key] ?? 0), 0) / originals.length)]));
  for (const unit of opponents) {
    delete unit.towerMechanics;
    delete unit.aiProfile;
    if (unit.teamModifiers) delete unit.teamModifiers.speedBeforeFormation;
    unit.baseStats = { ...unit.baseStats, ...shared };
  }
}

/** Effective MP, rage and energy costs of the skills the viewer's units carry, with treasure details. */
export function effectiveAbilityCostsFor(session: { state: BattleState }, viewerSide: SideId, visibleState: BattleState): EffectiveAbilityCosts {
  const costs: EffectiveAbilityCosts = {};
  for (const unit of Object.values(visibleState.units)) {
    if (unit.side !== viewerSide
      || (unit.kind !== "hero" && unit.kind !== "summon" && unit.kind !== "nascent-spirit")) continue;
    const unitCosts: Record<string, EffectiveAbilityCost> = {};
    for (const abilityId of unit.abilityIds ?? []) {
      const ability = getAbility(abilityId);
      const energyCost = abilityEnergyCost(unit, ability, session.state);
      const rageAbility = abilityWithPhoenixReturnRage(abilityWithSupportStarRage(unit, ability, session.state.round), session.state.phoenixReturnUses?.[unit.id] ?? 0);
      const rawRageCost = rageAbility.rageCost ?? 0;
      const mpCost = effectiveMpCost(summonManaCost({
        level: unit.level ?? 0, hasSummonSkill: id => unit.skillIds?.includes(id) ?? false,
      }, ability), unit.statuses);
      if (rawRageCost === 0 && energyCost === 0 && mpCost === 0) continue;
      const item = abilityId.startsWith("treasure_") && treasureBySkill.get(ability.nativeSkillId!);
      const rank = item && unit.starTalentBattle?.treasureRanks?.[item.id] || 1;
      unitCosts[abilityId] = {
        ...(item && { treasure: { description: treasureDescription(item, rank), rank, cost: item.cost,
          power: unit.starTalentBattle?.treasurePower ?? 0, blocked: unavailableTreasure(unit, ability, visibleState.round) } }),
        mpCost,
        rageCost: sealStarRageCost(unit, ability, effectiveRageCost(rageAbility, {
          statuses: unit.statuses,
          rageCostMultiplierBps: unit.kind === "hero"
            ? equipmentPassiveRuntime(unit.equipmentPassiveIds).rageCostMultiplierBps
            : undefined,
          traitEffects: unit.kind === "hero" ? nativeTraitEffects(unit.characterId, unit.characterTier) : undefined,
        })),
        energyCost,
      };
    }
    if (Object.keys(unitCosts).length > 0) costs[unit.id] = unitCosts;
  }
  return costs;
}

/** A spectator's view: read-only, so orders, item bar, automatic battle and every other action field are cleared. */
export function spectatorViewOf<View extends BattleView & { autoBattleRules: AutoBattleRules }>(view: View): View & { spectator: true } {
  return {
    ...view,
    spectator: true,
    availableSummons: [],
    availableNascentSpirits: [],
    fleeOptions: [],
    starBurstOptions: [],
    capturableTargets: [],
    combatItemSources: {},
    combatItemDefinitions: {},
    effectiveAbilityCosts: {},
    hiddenTargetAbilityIds: {},
    autoAbilityOptions: {},
    autoBattleOrders: [],
    autoBattleRules: {},
  };
}

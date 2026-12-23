import { getAbility, isAbilityId } from "./abilities";
import { validateOrders as validateSharedOrders } from "./order-validation";
import { MAX_LEVEL } from "./world/experience-curve";
import { Battle, type BattleLifecycleHooks } from "./battle";
import { createBattleRandom } from "./battle-random";
import { assignEntrySpeedRolls } from "./character-skills";
import { assignEntryInvisibilityRolls } from "./scenario";
import { createAutoBattleOrders, createDefaultAutoBattleRules } from "./auto-battle";
import { createBattleUnit, skillEnergyCaps, type BattleUnit } from "./unit";
import { resolveRound, type RandomSource } from "./resolve-round";
import { buildHeroDungeonEnemies, buildHeroDungeonPen, buildHeroDungeonUnit, getHeroDungeonStage } from "./hero-dungeon-catalog";
import { DEFAULT_FORMATION_ID } from "./formations";
import { arrangeMonsterFormation, withMonsterPetFormation } from "./monster-formation";
import { chooseHeroDungeonOrder, createHeroDungeonAiOrders, heroDungeonSeatFor, type HeroDungeonAiContext } from "./hero-dungeon-ai";
import { applyLingyueRoundStart, ensureLingyueBattleState } from "./star-talent-lingyue";
import { battleTimeFromTimestamp } from "./time";
import type { BattleEvent, BattleEventInput, BattleState, BattleTime, RoundOrders, UnitState } from "./types";
import { PlayerError } from "../player-error";

export const HERO_DUNGEON_RULESET = "hero-dungeon-2026-09-v1";
export const HERO_DUNGEON_ALLY_CAPACITY = 12;
export const HERO_DUNGEON_ORDINARY_ALLY_CAPACITY = 13;
export interface HeroDungeonScore { rounds: number; heroDowns: number; cleanupActions: number }
export interface HeroDungeonCleanup { round: number; wave: number; phase: number; actions: number }
export interface HeroDungeonStageScore extends HeroDungeonScore {
  stage: number;
  cleanupWindows: HeroDungeonCleanup[];
}
export type HeroDungeonMode = "undecided" | "ordinary" | "competitive";
export type HeroDungeonStatus = "active" | "awaiting-branch" | "completed" | "failed" | "abandoned";
export interface HeroDungeonRun {
  ruleset: typeof HERO_DUNGEON_RULESET;
  runId: string;
  accountId: string;
  seed: string;
  level: number;
  partySectCount: number;
  playerUnitIds: string[];
  playerHeroIds: string[];
  party: UnitState[];
  status: HeroDungeonStatus;
  mode: HeroDungeonMode;
  stage: number;
  wave: number;
  phase: number;
  planningRound: number;
  battle: BattleState;
  /** Formation randomly drawn for this wave of monsters. */
  enemyFormation?: string;
  penUses: number;
  penExposed: boolean;
  exposureDamage: number;
  blessing: boolean;
  banditDeaths: number;
  damageByActor: Record<string, number>;
  defeatedEnemyIds: string[];
  ordinaryRescueUsed: boolean;
  stages: HeroDungeonStageScore[];
  currentStage: HeroDungeonStageScore;
  score?: HeroDungeonScore;
}
export interface HeroDungeonEvent {
  type: "PenExposed" | "SoulRewritten" | "BanditWeakness" | "GuardsCleared" | "WaveStarted" | "PhaseStarted"
    | "StageCleared" | "RunFailed" | "RunCompleted" | "RunAbandoned" | "BranchSelected" | "SoulBlessing" | "OrdinaryRescued";
  stage: number;
  wave: number;
  phase: number;
  sourceId?: string;
  targetId?: string;
  effect?: string;
  amount?: number;
}
export interface HeroDungeonCommand { accountId: string; expectedRound: number }
export interface HeroDungeonRoundCommand extends HeroDungeonCommand { orders: RoundOrders }
export interface HeroDungeonRoundResult { run: HeroDungeonRun; battleEvents: BattleEvent[]; dungeonEvents: HeroDungeonEvent[] }
export interface HeroDungeonSnapshot {
  ruleset: string; runId: string; status: HeroDungeonStatus; mode: HeroDungeonMode;
  stage: number; wave: number; phase: number; expectedRound: number; battle: BattleState; enemyFormation: string;
  currentStage: HeroDungeonStageScore; stages: HeroDungeonStageScore[]; totals: HeroDungeonScore; score?: HeroDungeonScore;
}

function zero(stage: number): HeroDungeonStageScore { return { stage, rounds: 0, heroDowns: 0, cleanupActions: 0, cleanupWindows: [] }; }
function total(stages: HeroDungeonStageScore[]): HeroDungeonScore {
  return stages.reduce((sum, stage) => ({ rounds: sum.rounds + stage.rounds, heroDowns: sum.heroDowns + stage.heroDowns,
    cleanupActions: sum.cleanupActions + stage.cleanupActions }), { rounds: 0, heroDowns: 0, cleanupActions: 0 });
}
function unitDictionary(units: UnitState[]): Record<string, UnitState> { return Object.fromEntries(units.map(unit => [unit.id, unit])); }
function event(run: HeroDungeonRun, type: HeroDungeonEvent["type"], extra: Partial<HeroDungeonEvent> = {}): HeroDungeonEvent {
  return { type, stage: run.stage, wave: run.wave, phase: run.phase, ...extra };
}

export function startHeroDungeonRun(input: { runId: string; accountId: string; seed: string; party: UnitState[]; level: number; nowMs: number }): HeroDungeonRun {
  const party = structuredClone(input.party);
  const heroes = party.filter(unit => unit.kind === "hero");
  if (!input.runId || !input.accountId || !input.seed || !Number.isInteger(input.level) || input.level < 1 || input.level > MAX_LEVEL
    || heroes.length !== 5 || party.length > 12 || party.some(unit => unit.side !== "ours" || unit.kind === "system")
    || new Set(party.map(unit => unit.id)).size !== party.length) throw new Error("副本必须使用服务端提供的五人物队伍与有效身份、种子和等级。");
  const run: HeroDungeonRun = { ruleset: HERO_DUNGEON_RULESET, runId: input.runId, accountId: input.accountId, seed: input.seed,
    level: input.level, partySectCount: new Set(heroes.map(unit => unit.sectId ?? "unspecified")).size,
    playerUnitIds: party.map(unit => unit.id), playerHeroIds: heroes.map(unit => unit.id), party, status: "active", mode: "undecided",
    stage: 1, wave: 1, phase: 1, planningRound: 1, battle: { mode: "pve", round: 1, units: {} }, penUses: 0,
    penExposed: false, exposureDamage: 0, blessing: false, banditDeaths: 0, damageByActor: {}, defeatedEnemyIds: [], ordinaryRescueUsed: false, stages: [], currentStage: zero(1) };
  enterStage(run, 1, battleTimeFromTimestamp(input.nowMs));
  return run;
}

function assertCommand(run: HeroDungeonRun, command: HeroDungeonCommand): void {
  if (command.accountId !== run.accountId) throw new PlayerError("不能操作其他账号的副本。");
  if (!Number.isInteger(command.expectedRound) || command.expectedRound !== run.planningRound) throw new Error("副本计划回合已经变化，请重新读取状态。");
}

export function chooseHeroDungeonBranch(state: HeroDungeonRun, command: HeroDungeonCommand & { mode: "ordinary" | "competitive" }, nowMs: number): HeroDungeonRun {
  assertCommand(state, command);
  if (state.status !== "awaiting-branch" || !["ordinary", "competitive"].includes(command.mode)) throw new Error("当前不能选择副本分支。");
  const run = structuredClone(state);
  run.mode = command.mode;
  run.status = "active";
  run.planningRound += 1;
  enterStage(run, command.mode === "competitive" ? 8 : 9, battleTimeFromTimestamp(nowMs));
  return run;
}

export function abandonHeroDungeonRun(state: HeroDungeonRun, command: HeroDungeonCommand): HeroDungeonRun {
  assertCommand(state, command);
  if (state.status !== "active" && state.status !== "awaiting-branch") throw new PlayerError("本次副本已经结束。");
  return { ...structuredClone(state), status: "abandoned", planningRound: state.planningRound + 1 };
}

export function heroDungeonSnapshot(run: HeroDungeonRun): HeroDungeonSnapshot {
  const currentUncommitted = run.stages.some(stage => stage.stage === run.currentStage.stage) ? [] : [run.currentStage];
  return structuredClone({ ruleset: run.ruleset, runId: run.runId, status: run.status, mode: run.mode, stage: run.stage,
    wave: run.wave, phase: run.phase, expectedRound: run.planningRound, battle: run.battle, enemyFormation: run.enemyFormation ?? DEFAULT_FORMATION_ID,
    currentStage: run.currentStage, stages: run.stages, totals: total([...run.stages, ...currentUncommitted]), score: run.score });
}

function refillForStage(unit: UnitState): UnitState {
  return { ...structuredClone(unit), condition: "active", hp: unit.baseStats.maxHp, injury: 0, mp: unit.baseStats.maxMp, speedRollBps: undefined,
    rage: 0, skillEnergy: skillEnergyCaps("abilityIds" in unit ? unit.abilityIds : undefined, "starTalentIds" in unit ? unit.starTalentIds : undefined), statuses: [], unyieldingTriggers: 0,
    ...(unit.kind === "summon" ? { reviveRoundsRemaining: undefined, gourdMedicineTriggers: 0 } : {}),
    ...(unit.kind === "hero" ? { characterSkillReadyRound: undefined, characterPassiveReadyRound: undefined, recalledAbilities: undefined } : {}) };
}

/** Each dungeon battle entry only initializes the entry spirit marks of lingyue heroes; other schools keep their existing entry. */
function initializeLingyueBattleEntry(unit: UnitState): UnitState {
  if (unit.kind !== "hero" || unit.sectId !== "lingyue") return unit;
  const starTalentBattle = unit.starTalentBattle ?? (unit.starTalentBattle = {});
  // Each stage entry is a new battle with round=1; only the lingyue substate resets, keeping other star talent records in the same container.
  starTalentBattle.lingyue = undefined;
  const state = ensureLingyueBattleState(starTalentBattle);
  applyLingyueRoundStart(state, unit, {
    roundNumber: 1,
    pageId: unit.starTalentPageId,
    talentIds: unit.starTalentIds,
    markId: state.automaticMarkId,
  });
  return unit;
}

/** Each wave of monsters rerolls its formation and positions; see monster-formation.ts. */
function arrangeWave(run: HeroDungeonRun): UnitState[] {
  const arranged = arrangeMonsterFormation(buildHeroDungeonEnemies(run.stage, run.wave, run.level, run.runId),
    `${run.seed}|monster-formation|stage:${run.stage}|wave:${run.wave}`);
  run.enemyFormation = arranged.formationId;
  return arranged.units;
}

/** Each stage is a new battle, and its start time is the moment the stage is entered. */
function enterStage(run: HeroDungeonRun, stage: number, time: BattleTime): void {
  run.stage = stage; run.wave = 1; run.phase = 1; run.currentStage = zero(stage);
  run.penUses = 0; run.exposureDamage = 0; run.blessing = false; run.banditDeaths = 0; run.damageByActor = {}; run.defeatedEnemyIds = [];
  const enemies = arrangeWave(run);
  run.penExposed = enemies.some(unit => unit.dungeonSeatId === "rewrite-pen");
  const party = run.party.map(unit => initializeLingyueBattleEntry(refillForStage(unit)));
  if (run.mode === "ordinary" && stage >= 9) {
    const helper = buildHeroDungeonUnit({ id: "old-monk", name: "引魂长者", referenceName: "老和尚", policy: "healer", role: "support",
      bands: { maxHp: 1, speed: 1 }, certainty: "reference-role-project-seat" }, stage, 1, run.level, run.runId);
    // The yinhun elder stands on our side and can still be revived; enemy seats leave the field once defeated.
    const formationId = party.find(unit => unit.kind === "hero")?.teamModifiers?.formationId;
    if (formationId) helper.teamModifiers = { formationId };
    helper.side = "ours"; helper.revivable = true; party.push(helper);
  }
  run.battle = { mode: "pve", round: 1, time, units: unitDictionary([...party, ...enemies].map(unit => ({ ...unit, entryTime: { ...time } }))) };
  const random = createBattleRandom(`${run.seed}|stage:${run.stage}|wave:${run.wave}`);
  assignEntryInvisibilityRolls(run.battle, random);
  assignEntrySpeedRolls(run.battle, random);
}

/** The dungeon API takes raw orders: it first rejects malformed orders and dungeon-specific violations, then runs the same validation as normal battles. */
function validateOrders(run: HeroDungeonRun, orders: RoundOrders): RoundOrders {
  for (const order of orders) {
    const actor = run.battle.units[order.actorId];
    if (!actor || !run.playerUnitIds.includes(order.actorId) || actor.side !== "ours") throw new Error("副本指令只能来自本账号出战单位，且每单位只有一个指令。");
    if (!isAbilityId(order.abilityId)) throw new Error("副本指令技能无效。");
    if (order.targetIds !== undefined && (!Array.isArray(order.targetIds) || order.targetIds.some(id => typeof id !== "string"))) throw new Error("指令目标必须为单位标识列表。");
    if (order.targetAbilityId !== undefined && !isAbilityId(order.targetAbilityId)) throw new Error("目标技能无效。");
    if (order.abilityId === "escape") throw new Error("副本逃跑必须使用 flee 指令。");
    // Dungeons only allow the four common orders normal attack, defend, flee, and medicine; protect and summon (summons and nascent spirits) are not allowed, and dungeons carry no summon roster.
    const learned = actor.kind === "hero" || actor.kind === "summon" || actor.kind === "nascent-spirit" ? actor.abilityIds ?? [] : [];
    if (["protect", "callSummon", "callNascentSpirit"].includes(order.abilityId) && !learned.includes(order.abilityId)) throw new PlayerError("出战单位未学习此技能。");
  }
  return validateSharedOrders(run.battle, "ours", orders).orders;
}

export function resolveHeroDungeonRound(state: HeroDungeonRun, command: HeroDungeonRoundCommand,
  options: { nowMs: number; random?: RandomSource }): HeroDungeonRoundResult {
  assertCommand(state, command);
  if (state.status !== "active") throw new Error("当前副本不在战斗计划阶段。");
  const orders = validateOrders(state, command.orders);
  const run = structuredClone(state);
  const random = options.random ?? createBattleRandom(`${run.seed}|stage:${run.stage}|wave:${run.wave}|phase:${run.phase}`);
  const context: HeroDungeonAiContext = { stage: run.stage, wave: run.wave, phase: run.phase,
    mode: run.mode, ordinaryRescueUsed: run.ordinaryRescueUsed, damageByActor: run.damageByActor, random };
  const dungeonEvents: HeroDungeonEvent[] = [];
  const lifecycle = createLifecycle(run, context, dungeonEvents);
  const ai = createHeroDungeonAiOrders(run.battle, context);
  // Player units left without an order get the auto-battle default order; the dungeon's system allies take orders from the dungeon AI.
  const ordered = new Set(command.orders.map(order => order.actorId));
  const missing = createAutoBattleOrders(run.battle, "ours", createDefaultAutoBattleRules(run.battle, "ours"))
    .filter(order => run.playerUnitIds.includes(order.actorId) && !ordered.has(order.actorId));
  const roundTime = battleTimeFromTimestamp(options.nowMs);
  const result = resolveRound(run.battle, [...orders, ...missing, ...ai], { random, lifecycle, roundTime });
  run.battle = result.nextState; run.planningRound += 1; run.currentStage.rounds += 1;
  assignEntryInvisibilityRolls(run.battle, random);
  assignEntrySpeedRolls(run.battle, random);
  run.party = run.playerUnitIds.map(id => structuredClone(run.battle.units[id]));

  if (result.outcome?.reason === "escape" && result.outcome.escapedSide === "ours") {
    run.status = "abandoned";
    dungeonEvents.push(event(run, "RunAbandoned"));
    return { run, battleEvents: result.events, dungeonEvents };
  }

  if (!run.playerHeroIds.some(id => run.battle.units[id]?.condition === "active")) {
    run.status = "failed"; dungeonEvents.push(event(run, "RunFailed"));
  } else if (lifecycle.shouldStop?.(Battle.fromState(run.battle))) {
    if (run.stage === 9 && run.wave < 3) {
      run.wave += 1; run.penUses = 0; run.exposureDamage = 0;
      run.defeatedEnemyIds = [];
      const allies = Object.values(run.battle.units).filter(unit => unit.side === "ours");
      // A new wave enters during this round's resolution and records this round's resolution time as its entry time.
      const enemies = arrangeWave(run).map(unit => ({ ...unit, entryTime: { ...roundTime } }));
      run.penExposed = enemies.some(unit => unit.dungeonSeatId === "rewrite-pen");
      run.battle.units = unitDictionary([...allies, ...enemies]);
      assignEntrySpeedRolls(run.battle, createBattleRandom(`${run.seed}|stage:${run.stage}|wave:${run.wave}`));
      dungeonEvents.push(event(run, "WaveStarted"));
    } else if (run.stage === 10 && run.phase === 1) {
      run.phase = 2; run.penUses = 0; run.penExposed = false; run.exposureDamage = 0;
      const battle = Battle.fromState(run.battle);
      for (const unit of battle.unitsOn("enemy")) {
        if (unit.toState().dungeonSeatId === "rewrite-pen") continue;
        unit.setUntargetable(false);
        reviveDungeonEnemy(run, unit, unit.baseStats.maxHp);
      }
      const ledger = battle.unitsOn("enemy").find(unit => unit.toState().dungeonSeatId === "ledger");
      if (ledger) {
        for (const player of battle.unitsOn("ours").filter(unit => run.playerUnitIds.includes(unit.id) && unit.isActive())) {
          player.applyStatusInstance({ statusId: "dungeonConfused", sourceId: ledger.id, remainingRounds: 2 });
        }
        if (run.mode === "ordinary") ledger.applyStatus({ kind: "status", statusId: "speedUp", amount: 1_000_000, remainingRounds: 1 }, ledger.id);
      }
      run.battle = battle.toState(); dungeonEvents.push(event(run, "PhaseStarted"));
    } else {
      run.stages.push(structuredClone(run.currentStage));
      dungeonEvents.push(event(run, "StageCleared"));
      if (run.stage === 7) run.status = "awaiting-branch";
      else if (run.stage === 10) {
        run.status = "completed";
        if (run.mode === "competitive") run.score = total(run.stages);
        dungeonEvents.push(event(run, "RunCompleted"));
      } else enterStage(run, run.stage + 1, roundTime);
    }
  }
  return { run, battleEvents: result.events, dungeonEvents };
}

function reviveDungeonEnemy(run: HeroDungeonRun, unit: BattleUnit, hp: number): number | null {
  if (unit.side !== "enemy" || (unit.condition !== "downed"
    && !(unit.condition === "exited" && run.defeatedEnemyIds.includes(unit.id)))) return null;
  const restored = unit.reviveForDungeonScript(hp);
  if (restored !== null) run.defeatedEnemyIds = run.defeatedEnemyIds.filter(id => id !== unit.id);
  return restored;
}

function createLifecycle(run: HeroDungeonRun, context: HeroDungeonAiContext, events: HeroDungeonEvent[]): BattleLifecycleHooks {
  const playerIds = new Set(run.playerUnitIds);
  const heroIds = new Set(run.playerHeroIds);
  let actions = 0;
  let closed = false;
  const definition = getHeroDungeonStage(run.stage);
  const rootActions = new Set<string>();
  const lethalDamageEvents = new Map<string, string>();
  const downedEvents = new Set<string>();
  const enemyDeathEvents = new Set<string>();
  const noGuards = (battle: Battle) => !battle.unitsOn("enemy").some(unit => unit.isActive()
    && unit.toState().dungeonSeatId !== definition.controller);
  const isCleanup = (battle: Battle) => run.stage === 9 || run.stage === 10 && run.phase === 1
    ? noGuards(battle) : !battle.unitsOn("enemy").some(unit => unit.isActive());
  const exposePen = (battle: Battle, emit: (input: BattleEventInput) => BattleEvent, causeId: string) => {
    if (run.penExposed || definition.exposureDamageBps === undefined || run.stage === 10 && run.phase === 1) return;
    const boss = battle.unitsOn("enemy").find(unit => unit.toState().dungeonSeatId === (run.stage === 6 ? "judge" : "ledger"));
    if (!boss || run.exposureDamage < boss.baseStats.maxHp * definition.exposureDamageBps / 10_000
      || battle.unitsOn("enemy").filter(unit => unit.isActive()).length >= 10) return;
    const pen = withMonsterPetFormation(buildHeroDungeonPen(run.stage, run.wave, run.level, run.runId), run.enemyFormation ?? DEFAULT_FORMATION_ID);
    battle.addUnit(createBattleUnit(pen, battle.mode)); run.penExposed = true;
    emit({ type: "SummonCreated", actionId: causeId, sourceId: boss.id, targetId: pen.id, label: pen.label });
    events.push(event(run, "PenExposed", { sourceId: boss.id, targetId: pen.id }));
  };
  const retireUselessPen = (battle: Battle, emit: (input: BattleEventInput) => BattleEvent, causeId: string) => {
    const pen = battle.unitsOn("enemy").find(unit => unit.toState().dungeonSeatId === "rewrite-pen" && unit.isActive());
    if (pen && !battle.unitsOn("enemy").some(unit => unit.id !== pen.id && unit.isTargetable())) {
      pen.forceExit(); emit({ type: "UnitExited", targetId: pen.id, causeEventId: causeId });
    }
  };
  return {
    orderForActor(battle, order) {
      const actor = battle.getUnit(order.actorId);
      if (actor.kind === "system") return chooseHeroDungeonOrder(battle.toState(), actor.toState(), context);
      if (actor.hasStatus("dungeonConfused") && getAbility(order.abilityId).targetSide === "enemy") {
        return { actorId: actor.id, abilityId: "basicAttack", targetIds: [] };
      }
      return order;
    },
    shouldStop: battle => closed || !battle.unitsOn("ours").some(unit => heroIds.has(unit.id) && unit.isActive()),
    damageMultiplierBps(battle, sourceId, targetId, kind) {
      const source = battle.findUnit(sourceId), target = battle.findUnit(targetId);
      if (!source || !target) return 10_000;
      let value = 10_000;
      if (playerIds.has(source.id) && target.side === "enemy") value = run.partySectCount === 5 ? 10_500 : run.partySectCount <= 3 ? 8_000 : 10_000;
      if (source.side === "enemy" && playerIds.has(target.id) && run.partySectCount === 5) value = 9_500;
      if (kind === "magic" && heroIds.has(source.id) && run.blessing) value = Math.floor(value * 1.15);
      if (kind === "magic" && run.stage === 9 && run.wave === 3 && target.side === "enemy") value = Math.floor(value * 1.3);
      if ((kind === "magic" || kind === "physical") && source.toState().sectId === "qixing_fangcun" && target.isDungeonGhost) value = Math.floor(value * 2.5);
      return value;
    },
    onEvent(battle, combatEvent, emit) {
      if (combatEvent.type === "RoundStarted") {
        const healers = battle.unitsOn("ours").filter(unit => unit.isActive() && unit.toState().dungeonSeatId === "healer");
        const fastest = Math.max(1, ...battle.units.filter(unit => unit.isActive() && !healers.includes(unit)).map(unit => unit.effectiveStats().speed));
        for (const healer of healers) {
          healer.removeStatuses(status => status.statusId === "speedUp" && status.sourceId === healer.id);
          const amount = Math.max(0, fastest + 1 - healer.effectiveStats().speed);
          healer.applyStatus({ kind: "status", statusId: "speedUp", amount, remainingRounds: 2 }, healer.id);
          emit({ type: "StatusApplied", actionId: combatEvent.eventId, sourceId: healer.id, targetId: healer.id,
            statusId: "speedUp", amount, remainingRounds: 2 });
        }
        if (run.banditDeaths > 0) for (const enemy of battle.unitsOn("enemy").filter(unit => unit.isActive())) {
          const amount = Math.floor(Math.min(enemy.baseStats.physicalDefense, enemy.baseStats.magicDefense) * 0.15) * run.banditDeaths;
          enemy.applyStatus({ kind: "status", statusId: "defenseDown", amount, defenseScope: "both", remainingRounds: 99 }, enemy.id);
        }
      }
      if (combatEvent.type === "ActionStarted" && combatEvent.rootAction === true && playerIds.has(combatEvent.actorId) && !closed && !rootActions.has(combatEvent.actionId)) {
        rootActions.add(combatEvent.actionId); actions += 1;
      }
      if ((combatEvent.type === "HeroDowned" || combatEvent.type === "UnitExited" && lethalDamageEvents.get(combatEvent.causeEventId) === combatEvent.targetId) && heroIds.has(combatEvent.targetId)
        && !downedEvents.has(`${combatEvent.targetId}|${combatEvent.causeEventId}`)) {
        downedEvents.add(`${combatEvent.targetId}|${combatEvent.causeEventId}`); run.currentStage.heroDowns += 1;
      }
      if (combatEvent.type === "DamageApplied") {
        if (combatEvent.hpAfter === 0 && combatEvent.hpBefore > 0) lethalDamageEvents.set(combatEvent.eventId, combatEvent.targetId);
        const source = battle.findUnit(combatEvent.sourceId), target = battle.findUnit(combatEvent.targetId);
        if (source && target && playerIds.has(source.id) && target.side === "enemy") {
          run.damageByActor[source.id] = (run.damageByActor[source.id] ?? 0) + Math.max(0, combatEvent.hpBefore - combatEvent.hpAfter);
          if (target.toState().dungeonSeatId === "judge" || target.toState().dungeonSeatId === "ledger") {
            run.exposureDamage += Math.max(0, combatEvent.hpBefore - combatEvent.hpAfter);
            exposePen(battle, emit, combatEvent.actionId ?? combatEvent.eventId);
          }
        }
      }
      if ((combatEvent.type === "SystemDowned" || combatEvent.type === "UnitExited" && lethalDamageEvents.get(combatEvent.causeEventId) === combatEvent.targetId)
        && !enemyDeathEvents.has(`${combatEvent.targetId}|${combatEvent.causeEventId}`) && battle.getUnit(combatEvent.targetId).kind === "system"
        && battle.getUnit(combatEvent.targetId).side === "enemy") {
        enemyDeathEvents.add(`${combatEvent.targetId}|${combatEvent.causeEventId}`);
        const target = battle.getUnit(combatEvent.targetId);
        if (!run.defeatedEnemyIds.includes(target.id)) run.defeatedEnemyIds.push(target.id);
        const spec = heroDungeonSeatFor(target.toState(), context);
        if (spec?.bandit) {
          run.banditDeaths += 1;
          for (const enemy of battle.unitsOn("enemy").filter(unit => unit.isActive())) {
            const amount = Math.floor(Math.min(enemy.baseStats.physicalDefense, enemy.baseStats.magicDefense) * 0.15) * run.banditDeaths;
            enemy.applyStatus({ kind: "status", statusId: "defenseDown", amount, defenseScope: "both", remainingRounds: 99 }, target.id);
            emit({ type: "StatusApplied", actionId: combatEvent.causeEventId, sourceId: target.id, targetId: enemy.id,
              statusId: "defenseDown", remainingRounds: 99 });
          }
          events.push(event(run, "BanditWeakness", { sourceId: target.id }));
        }
        if (target.toState().dungeonSeatId === "rewrite-pen") {
          run.penUses += 1;
          const eligible = battle.unitsOn("enemy").filter(unit => unit.isActive()
            && heroDungeonSeatFor(unit.toState(), context)?.rewrite).sort((a, b) => {
              const priority = (id: string) => ["scribe", "flame-priest", "monk-1", "monk-2"].indexOf(id);
              const aPriority = priority(a.toState().dungeonSeatId ?? ""), bPriority = priority(b.toState().dungeonSeatId ?? "");
              return (aPriority < 0 ? 99 : aPriority) - (bPriority < 0 ? 99 : bPriority) || a.id.localeCompare(b.id);
            });
          const rewritten = eligible[0];
          if (rewritten && run.penUses <= definition.penQuota) {
            const effect = heroDungeonSeatFor(rewritten.toState(), context)?.rewrite;
            if (effect === "escape") {
              rewritten.forceExit(); emit({ type: "UnitExited", targetId: rewritten.id, causeEventId: combatEvent.eventId });
            } else if (battle.unitsOn("ours").filter(unit => unit.isActive()).length
              < (run.mode === "ordinary" ? HERO_DUNGEON_ORDINARY_ALLY_CAPACITY : HERO_DUNGEON_ALLY_CAPACITY)) {
              rewritten.changeSide("ours"); rewritten.removeStatuses(() => true);
              if (effect === "convert-healer") {
                const fastest = Math.max(...battle.units.filter(unit => unit.isActive()).map(unit => unit.effectiveStats().speed));
                const amount = Math.max(0, fastest + 1 - rewritten.effectiveStats().speed);
                rewritten.applyStatus({ kind: "status", statusId: "speedUp", amount, remainingRounds: 2 }, rewritten.id);
                emit({ type: "StatusApplied", actionId: combatEvent.eventId, sourceId: rewritten.id, targetId: rewritten.id,
                  statusId: "speedUp", amount, remainingRounds: 2 });
              }
              if (effect === "convert-blessing") {
                run.blessing = true; events.push(event(run, "SoulBlessing", { sourceId: rewritten.id, amount: 1_500 }));
              }
            } else throw new Error("转换援军超过副本容量。");
            events.push(event(run, "SoulRewritten", { sourceId: target.id, targetId: rewritten.id, effect }));
          }
          if (run.penUses < definition.penQuota && rewritten) {
            const restored = reviveDungeonEnemy(run, target, target.baseStats.maxHp);
            if (restored !== null) emit({ type: "SummonDivineRevived", targetId: target.id, causeEventId: combatEvent.eventId, hpAfter: restored });
          }
        }
        exposePen(battle, emit, combatEvent.eventId);
      }
      if (combatEvent.type === "ActionFinished" || combatEvent.type === "RoundEnded") {
        const actor = combatEvent.type === "ActionFinished" ? battle.getUnit(combatEvent.actorId) : undefined;
        if (run.stage === 10 && run.phase === 2 && actor?.toState().dungeonSeatId === "ledger" && actor.isActive()
          && combatEvent.type === "ActionFinished" && combatEvent.abilityId === "dungeon_scripted_defeat") {
          run.ordinaryRescueUsed = true; context.ordinaryRescueUsed = true;
          const helper = battle.unitsOn("ours").find(unit => unit.toState().dungeonSeatId === "old-monk");
          for (const player of battle.unitsOn("ours").filter(unit => heroIds.has(unit.id))) {
            player.removeStatuses(status => status.statusId === "reviveBlocked" || status.statusId === "dungeonConfused");
            const restored = player.reviveFromDowned(player.baseStats.maxHp);
            player.spendRage(player.rage);
            if (restored !== null) emit({ type: "HeroRevived", actionId: combatEvent.actionId,
              sourceId: helper?.id ?? actor.id, targetId: player.id, hpAfter: restored });
          }
          events.push(event(run, "OrdinaryRescued", { sourceId: helper?.id }));
        } else if (run.stage === 10 && run.phase === 2 && actor?.toState().dungeonSeatId === "ledger" && actor.isActive()) {
          const party = battle.unitsOn("ours").filter(unit => playerIds.has(unit.id) && unit.isActive()).sort((a, b) => a.id.localeCompare(b.id));
          const countRoll = context.random({ round: battle.round, actionId: combatEvent.eventId, sourceId: actor.id,
            targetId: actor.id, checkId: "dungeon-confusion-count" });
          const count = Math.min(party.length, countRoll < 5_000 ? 2 : 3);
          for (let index = 0; index < count; index += 1) {
            const pickRoll = context.random({ round: battle.round, actionId: combatEvent.eventId, sourceId: actor.id,
              targetId: `${actor.id}-${index}`, checkId: "dungeon-confusion-target" });
            const chosen = party.splice(Math.floor(pickRoll * party.length / 10_000), 1)[0];
            chosen.removeStatuses(status => status.statusId === "dungeonConfused");
            chosen.applyStatusInstance({ statusId: "dungeonConfused", sourceId: actor.id, remainingRounds: 2 });
            emit({ type: "StatusApplied", actionId: combatEvent.type === "ActionFinished" ? combatEvent.actionId : combatEvent.eventId, sourceId: actor.id,
              targetId: chosen.id, statusId: "dungeonConfused", remainingRounds: 2 });
          }
        }
        retireUselessPen(battle, emit, combatEvent.eventId);
        if (!closed && isCleanup(battle)) {
          closed = true;
          run.currentStage.cleanupActions += actions;
          run.currentStage.cleanupWindows.push({ round: battle.round, wave: run.wave, phase: run.phase, actions });
          if (run.stage === 9) {
            const controller = battle.unitsOn("enemy").find(unit => unit.toState().dungeonSeatId === "commander");
            if (controller?.isActive()) { controller.forceExit(); emit({ type: "UnitExited", targetId: controller.id, causeEventId: combatEvent.eventId }); }
          }
          events.push(event(run, "GuardsCleared", { amount: actions }));
        }
        if (!closed && run.stage === 10 && combatEvent.type === "RoundEnded") {
          const ledger = battle.unitsOn("enemy").find(unit => unit.toState().dungeonSeatId === "ledger" && unit.isActive());
          const fallen = battle.unitsOn("enemy").filter(unit => (unit.condition === "downed"
            || unit.condition === "exited" && run.defeatedEnemyIds.includes(unit.id))
            && unit.toState().dungeonSeatId !== "rewrite-pen" && unit.toState().dungeonSeatId !== "ledger")
            .sort((a, b) => a.id.localeCompare(b.id))[0];
          if (ledger && fallen) {
            const restored = reviveDungeonEnemy(run, fallen, Math.max(1, Math.floor(fallen.baseStats.maxHp * 0.4)));
            if (restored !== null) emit({ type: "SummonDivineRevived", targetId: fallen.id, causeEventId: combatEvent.eventId, hpAfter: restored });
          }
        }
      }
    },
  };
}

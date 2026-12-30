import { MHXY_SUMMON_SKILLS_ENABLED } from "./mhxy-summon-skills";
import { createBattleUnit, type BattleUnit } from "./unit";
import { DEFAULT_BATTLE_TIME } from "./time";
import type { BattleEvent, BattleEventInput, BattleState, BattleTime, BossShoutRecord, DamageKind, RoundOrder, SideId, StatusInstance, UnitId, UnitState } from "./types";

interface StatusReplacement {
  random: (unit: BattleUnit, incoming: StatusInstance) => number;
  replaced: (unit: BattleUnit, incoming: StatusInstance, removed: StatusInstance[]) => void;
}

/** Exists only during one resolution; dungeon mechanisms need to update between an atomic damage step and the actions after it. */
export interface BattleLifecycleHooks {
  onEvent?: (battle: Battle, event: BattleEvent, emit: (input: BattleEventInput) => BattleEvent) => void;
  /** Returning null skips this unit's scheduled action. */
  orderForActor?: (battle: Battle, order: RoundOrder) => RoundOrder | null;
  shouldStop?: (battle: Battle) => boolean;
  damageMultiplierBps?: (battle: Battle, sourceId: UnitId, targetId: UnitId, kind: DamageKind) => number;
}

export class Battle {
  lifecycle?: BattleLifecycleHooks;
  /** Sides that had a downed hero at the start of this round, so the pojun star talent can check at the timing its skill text specifies. */
  readonly roundStartDownedHeroSides: ReadonlySet<SideId>;
  private readonly unitMap: Map<UnitId, BattleUnit>;
  private statusReplacement?: StatusReplacement;
  /**
   * "action|target" pairs that triggered guomubuwang in this resolution; lives only within one resolveRound and is not snapshotted.
   */
  readonly recallPenalties = new Set<string>();
  // Map insertion order is execution order. A replacement summon inherits the slot, never the guard duty.
  readonly protections = new Map<BattleUnit, { targetId: UnitId; singleUse?: boolean }>();
  readonly gourdMedicineUses: Record<string, number>;
  /** Consecutive same-target casts of the dream seal, saved across rounds with the battle snapshot. */
  readonly dreamSealUses: Record<string, { lastRound: number; consecutiveUses: number }>;
  /** Rounds in which each target received medicine, used to decide medicine resistance. */
  readonly medicineUseRounds: Record<UnitId, number[]>;
  /** Number of phoenix return casts this battle; the status snapshot is saved across rounds. */
  readonly phoenixReturnUses: Record<UnitId, number>;
  /** Non-own summon targets already handled by walking corpse this battle. */
  readonly walkingCorpseUsedTargetIds: Record<UnitId, true>;
  /** Effective uses of walking corpse per caster this battle. */
  readonly walkingCorpseCasterUses: Record<UnitId, number>;
  /** Formation morale per side, saved across rounds with the battle snapshot. */
  formationMorale: Partial<Record<SideId, number>> = {};
  /** Lines each boss has shouted this battle, saved across rounds with the battle snapshot. */
  bossShouts: Record<UnitId, BossShoutRecord[]> = {};

  private constructor(
    readonly mode: BattleState["mode"],
    readonly ordinaryPvePlayerSide: SideId | undefined,
    private currentRound: number,
    units: Iterable<BattleUnit>,
    private readonly battleTime?: BattleTime,
    private readonly roundTime: BattleTime = battleTime ?? DEFAULT_BATTLE_TIME,
    gourdMedicineUses: Record<string, number> = {},
    dreamSealUses: Record<string, { lastRound: number; consecutiveUses: number }> = {},
    medicineUseRounds: Record<UnitId, number[]> = {},
    phoenixReturnUses: Record<UnitId, number> = {},
    walkingCorpseUsedTargetIds: Record<UnitId, true> = {},
    walkingCorpseCasterUses: Record<UnitId, number> = {},
  ) {
    this.unitMap = new Map(Array.from(units, (unit) => [unit.id, unit]));
    // Units on the field at the start enter at the battle start time; units called in later record the resolution time when they are called in.
    for (const unit of this.unitMap.values()) unit.entryTime ??= { ...(battleTime ?? DEFAULT_BATTLE_TIME) };
    if (MHXY_SUMMON_SKILLS_ENABLED) for (const owner of this.unitMap.values()) if (owner.kind === "hero") {
      owner.sharedSuperBook = skill => this.unitsOn(owner.side).some(pet => pet.summonOwnerId === owner.id
        && pet.isActive() && this.round - pet.entryRound < 5 && pet.hasSummonSkill(skill));
    }
    this.roundStartDownedHeroSides = new Set(this.units.filter(unit => unit.kind === "hero" && unit.hp === 0).map(unit => unit.side));
    this.gourdMedicineUses = { ...gourdMedicineUses };
    this.dreamSealUses = Object.fromEntries(Object.entries(dreamSealUses).map(([key, value]) => [key, { ...value }]));
    this.medicineUseRounds = Object.fromEntries(Object.entries(medicineUseRounds).map(([id, rounds]) => [id, [...rounds]]));
    this.phoenixReturnUses = { ...phoenixReturnUses };
    this.walkingCorpseUsedTargetIds = { ...walkingCorpseUsedTargetIds };
    this.walkingCorpseCasterUses = { ...walkingCorpseCasterUses };
  }

  static fromState(state: BattleState, roundTime?: BattleTime): Battle {
    const battle = new Battle(
      state.mode,
      state.ordinaryPvePlayerSide,
      state.round,
      Object.values(state.units).map(unit => createBattleUnit(unit, state.mode)),
      state.time,
      roundTime,
      state.gourdMedicineUses,
      state.dreamSealUses,
      state.medicineUseRounds,
      state.phoenixReturnUses,
      state.walkingCorpseUsedTargetIds,
      state.walkingCorpseCasterUses,
    );
    battle.formationMorale = { ...state.formationMorale };
    battle.bossShouts = Object.fromEntries(Object.entries(state.bossShouts ?? {}).map(([id, records]) => [id, records.map((record) => ({ ...record }))]));
    return battle;
  }

  get round(): number {
    return this.currentRound;
  }

  get time(): BattleTime {
    return this.battleTime ?? DEFAULT_BATTLE_TIME;
  }

  recordDreamSealUse(sourceId: UnitId, targetId: UnitId): number {
    const key = `${sourceId}|${targetId}`;
    const previous = this.dreamSealUses[key];
    const consecutiveUses = previous !== undefined
      && previous.lastRound >= this.currentRound - 1
      ? previous.consecutiveUses + 1
      : 1;
    this.dreamSealUses[key] = { lastRound: this.currentRound, consecutiveUses };
    return consecutiveUses;
  }

  get units(): readonly BattleUnit[] {
    return [...this.unitMap.values()];
  }

  getUnit(unitId: UnitId): BattleUnit {
    const unit = this.unitMap.get(unitId);
    if (!unit) {
      throw new Error(`未知单位 ${unitId}。`);
    }
    return unit;
  }

  findUnit(unitId: UnitId): BattleUnit | undefined {
    return this.unitMap.get(unitId);
  }

  configureStatusReplacement(replacement: StatusReplacement): void {
    this.statusReplacement = replacement;
    for (const unit of this.units) this.attachStatusReplacement(unit);
  }

  private attachStatusReplacement(unit: BattleUnit): void {
    const replacement = this.statusReplacement;
    if (!replacement) return;
    unit.statusReplacementRandom = incoming => replacement.random(unit, incoming);
    unit.onStatusReplaced = (incoming, removed) => replacement.replaced(unit, incoming, removed);
  }

  addUnit(unit: BattleUnit): void {
    if (this.unitMap.has(unit.id)) {
      throw new Error(`单位 ${unit.id} 已存在。`);
    }
    // Clones or helper units spawned during battle must not inherit the account hero identity.
    unit.playerControlled = false;
    // Nascent spirits, clones, helpers, and scripted units also enter at this round's resolution time instead of keeping the entry time of their copy source.
    unit.entryTime = { ...this.roundTime };
    unit.entryRound = this.round;
    unit.initializeSkillEnergy();
    this.attachStatusReplacement(unit);
    this.unitMap.set(unit.id, unit);
  }

  /** Removes a unit that has left and will not return (a downed commoner clone), so it no longer appears in snapshots. */
  removeUnit(unitId: UnitId): void {
    this.unitMap.delete(unitId);
  }

  replaceSummon(unit: BattleUnit): void {
    if (unit.hasSummonSkill("mhxy-super-shield-qi") && this.round > 1) {
      unit.superBooks.shieldQi = !unit.hasStatus("stealthed") && !unit.hasSummonSkill("mhxy-super-invisibility")
        && !unit.hasSummonSkill("invisibility") && !unit.hasSummonSkill("advanced-invisibility") && !unit.hasSummonSkill("phantom-entry");
    }
    this.attachStatusReplacement(unit);
    unit.entryTime = { ...this.roundTime };
    unit.entryRound = this.round;
    unit.initializeSkillEnergy();
    // A unit called in mid-battle does not use up entry momentum or zhenshe duration in the round it arrives.
    for (const status of unit.statuses) {
      if (status.statusId === "momentum" || status.statusId === "intimidation") {
        unit.applyStatusInstance({ ...status, remainingRounds: status.remainingRounds + 1 });
      }
    }
    if (unit.hasSummonSkill("stone-skin") || unit.hasSummonSkill("advanced-stone-skin")) {
      unit.applyStatusInstance({ statusId: "stoneSkinOpening", sourceId: unit.id,
        remainingRounds: 4, activeFromRound: this.round + 1 });
    }
    this.unitMap.set(unit.id, unit);
  }

  /** Evolution of an underworld companion after it attacks only swaps this unit's stats, keeping its entry time and existing statuses. */
  /** Returns HP before and after evolution so the caller can emit events; undefined when nothing evolves. */
  /** Each evolution raises attack by 15% and max HP by hpBpsPerStack of the pre-evolution base, at most 4 times. */
  evolveUnderworldCompanion(id: UnitId, hpBpsPerStack: number): { hpBefore: number; hpAfter: number } | undefined {
    const current = this.getUnit(id);
    const state = current.toState();
    if (state.kind !== "summon" || !current.isActive()) return undefined;
    const stacks = state.starTalentBattle?.underworldCompanionEvolutionStacks ?? 0;
    if (stacks >= 4) return undefined;
    const base = state.starTalentBattle?.underworldCompanionEvolutionBase ?? {
      maxHp: state.baseStats.maxHp,
      physicalAttack: state.baseStats.physicalAttack,
      magicAttack: state.baseStats.magicAttack,
    };
    const nextStacks = stacks + 1;
    const maxHp = Math.floor(base.maxHp * (10_000 + nextStacks * hpBpsPerStack) / 10_000);
    const next = createBattleUnit({ ...state,
      baseStats: { ...state.baseStats, maxHp,
        physicalAttack: Math.floor(base.physicalAttack * (10_000 + nextStacks * 1_500) / 10_000),
        magicAttack: Math.floor(base.magicAttack * (10_000 + nextStacks * 1_500) / 10_000) },
      hp: Math.min(maxHp - (state.injury ?? 0), state.hp + maxHp - state.baseStats.maxHp),
      starTalentBattle: { ...state.starTalentBattle, underworldCompanionEvolutionStacks: nextStacks,
        underworldCompanionEvolutionBase: base },
    }, this.mode);
    this.attachStatusReplacement(next);
    this.unitMap.set(id, next);
    return { hpBefore: state.hp, hpAfter: next.hp };
  }

  unitsOn(side: SideId): BattleUnit[] {
    return this.units.filter((unit) => unit.side === side);
  }

  isSideFullyDefeated(side: SideId): boolean {
    const units = this.unitsOn(side);
    // A side that has heroes but all of them downed: the player's summons with ghost spirit only survive by ghost revival and get knocked back on revival, so this side no longer counts as alive;
    // summons without ghost spirit can still use medicine to save others and still count as alive. Ownerless monster ghosts (such as zhenmo ghost monsters) are not affected.
    const heroes = units.filter((unit) => unit.kind === "hero");
    const heroesDown = heroes.length > 0 && heroes.every((unit) => !unit.isActive());
    return units.length > 0 && units.every((unit) => unit.countsAsDefeated()
      || heroesDown && unit.kind === "summon" && unit.summonOwnerId !== undefined && unit.hasTrait("summon.delayedRevive"));
  }

  advanceRound(): void {
    this.currentRound += 1;
  }

  toState(): BattleState {
    const units = Object.fromEntries(
      this.units.map((unit) => [unit.id, unit.toState()]),
    ) as Record<UnitId, UnitState>;
    for (const unit of Object.values(units)) {
      if (!unit.combatItemOwnerId) continue;
      const owner = units[unit.combatItemOwnerId];
      if (owner?.side === unit.side) {
        unit.combatItemSlots = owner.combatItemSlots?.map(slot => slot ? { ...slot } : null);
        unit.consumablesUsed = owner.consumablesUsed;
        unit.combatItemActivated = owner.combatItemActivated ? [...owner.combatItemActivated] : undefined;
      }
    }

    return {
      round: this.currentRound,
      mode: this.mode,
      ...(this.ordinaryPvePlayerSide ? { ordinaryPvePlayerSide: this.ordinaryPvePlayerSide } : {}),
      ...(this.battleTime ? { time: this.battleTime } : {}),
      units,
      ...(Object.keys(this.gourdMedicineUses).length ? { gourdMedicineUses: { ...this.gourdMedicineUses } } : {}),
      ...(Object.keys(this.dreamSealUses).length ? { dreamSealUses: Object.fromEntries(Object.entries(this.dreamSealUses).map(([key, value]) => [key, { ...value }])) } : {}),
      ...(Object.keys(this.medicineUseRounds).length ? { medicineUseRounds: Object.fromEntries(Object.entries(this.medicineUseRounds).map(([id, rounds]) => [id, [...rounds]])) } : {}),
      ...(Object.keys(this.phoenixReturnUses).length ? { phoenixReturnUses: { ...this.phoenixReturnUses } } : {}),
      ...(Object.keys(this.walkingCorpseUsedTargetIds).length ? { walkingCorpseUsedTargetIds: { ...this.walkingCorpseUsedTargetIds } } : {}),
      ...(Object.keys(this.walkingCorpseCasterUses).length ? { walkingCorpseCasterUses: { ...this.walkingCorpseCasterUses } } : {}),
      ...(Object.keys(this.formationMorale).length ? { formationMorale: { ...this.formationMorale } } : {}),
      ...(Object.keys(this.bossShouts).length
        ? { bossShouts: Object.fromEntries(Object.entries(this.bossShouts).map(([id, records]) => [id, records.map((record) => ({ ...record }))])) }
        : {}),
    };
  }
}

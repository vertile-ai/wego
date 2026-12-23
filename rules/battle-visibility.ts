import type { BattleEvent, BattleState, SideId, UnitState } from "./types";

/**
 * PvP visibility: a side sees only the opponent units' appearance, sect, level, alive state and status icons, star-burst value and energy,
 * not their HP, MP, rage, stats, summon skills or inventory. A side that has used Dongming Cao also sees the opponent's HP.
 * Server snapshots and training observations share this rule, so humans, AI accounts and training see the same information.
 */

/** Fields kept on opponent units; everything else is withheld. */
const OPPONENT_UNIT_FIELDS = new Set<string>([
  "id", "side", "kind", "label", "condition", "statuses", "level", "sectId", "pathId", "role",
  "modelId", "nativeDyeColors", "adornment", "nativeWeaponAppearanceId", "wearingJinyi", "nativeWeaponDyeColorId", "nativeAdorned", "transformationBaseModelId",
  "characterId", "characterTier", "starBurst", "starBurstRound", "skillEnergy", "setEnergy",
  "summonOwnerId", "summonAidExpiresRound", "collectionSummonId", "cloneSourceId", "revivable", "reviveRoundsRemaining",
  "slot", "position", "quality", "untargetable", "playerControlled", "isBoss", "dungeonSeatId", "entryTime",
  "combatItemOwnerId", "combatItemActivated", "consumablesUsed",
]);

/** Resource values in events that belong to opponent units and are withheld. */
const OPPONENT_EVENT_FIELDS = ["mpBefore", "mpAfter", "rageBefore", "rageAfter", "injuryBefore", "injuryAfter", "injuryApplied"];
const HP_EVENT_FIELDS = ["hpBefore", "hpAfter"];
/** Resolver internal values derived from the actor's stats: withheld when the actor is an opponent. */
const ACTOR_INTERNAL_FIELDS = [
  "effectiveSpeed", "attackerPower", "basePower", "healingPowerBps", "skillResult", "skillResultBonusBps",
  "temporaryAttackBonusBps", "probabilityBps", "equipmentSurgeBonusBps", "setDamageBonusBps",
  "summonDamageBonusBps", "runeDamageBonusBps", "runeDamageBonusFlat", "summonRuneDamageBonusFlat", "characterDamageModifierBps",
];
/** Resolver internal values derived from the target's stats: withheld when the target is an opponent. */
const TARGET_INTERNAL_FIELDS = ["defenderGuard", "shieldAbsorbed", "equipmentReductionBps", "runeReductionBps", "summonRuneReductionBps"];
/** Check chances depending on both sides (for example seal hit versus seal resistance): withheld when either side is an opponent. */
const SHARED_INTERNAL_FIELDS = ["chanceBps", "rollBps", "probabilityBps", "sourceBefore", "targetBefore"];

export interface OpponentVisibility {
  viewerSide: SideId;
  /** This side has used Dongming Cao: opponent HP and max HP are visible. */
  opponentHpRevealed: boolean;
}

function opponentUnit(unit: UnitState, hpRevealed: boolean): UnitState {
  const visible: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(unit)) {
    if (OPPONENT_UNIT_FIELDS.has(key)) visible[key] = value;
  }
  // Summon skills are guessed from appearance; only characters' and nascent spirits' sect skill lists are visible (the caller already filters soul skills by whether they were used).
  if (unit.kind !== "summon" && "abilityIds" in unit) visible.abilityIds = unit.abilityIds;
  if (hpRevealed) {
    visible.hp = unit.hp;
    visible.baseStats = { maxHp: unit.baseStats.maxHp };
  }
  return visible as unknown as UnitState;
}

/** Trims opponent units to visible fields; own units stay as they are. Mutates the passed copy in place. */
export function applyOpponentVisibility(state: BattleState, visibility: OpponentVisibility): BattleState {
  for (const [id, unit] of Object.entries(state.units)) {
    if (unit.side !== visibility.viewerSide) {
      const visible = opponentUnit(unit, visibility.opponentHpRevealed || unit.superBooks?.revealedTo === visibility.viewerSide);
      if (unit.kind === "summon" && unit.traits?.includes("summon.delayedRevive") && Object.values(state.units)
        .some(u => u.side === visibility.viewerSide && u.condition === "active" && u.skillIds?.includes("mhxy-super-exorcism"))) {
        visible.skillIds = ["ghost"];
      }
      if (unit.superBooks?.revealedTo === visibility.viewerSide) Object.assign(visible, { nightHpVisible: true });
      state.units[id] = visible;
    }
  }
  return state;
}

function isOpponent(event: Record<string, unknown>, fields: string[], units: BattleState["units"], viewerSide: SideId): boolean {
  return fields.some(field => {
    const id = event[field];
    if (typeof id !== "string") return false;
    const unit = units[id];
    return unit ? unit.side !== viewerSide : !id.startsWith(viewerSide + "-");
  });
}

function eventOwnerId(event: Record<string, unknown>): string | undefined {
  for (const field of ["unitId", "targetId", "actorId", "sourceId"]) {
    if (typeof event[field] === "string") return event[field] as string;
  }
  return undefined;
}

/**
 * Removes opponent units' HP, MP and rage values and resolver internals derived from opponent stats; damage and healing numbers stay.
 * Any rage gain by an opponent unit (being hit, drinking, passives or any other source) is withheld entirely, so this side cannot see how much rage it gained. Mutates the passed copy in place.
 */
export function applyOpponentEventVisibility(events: BattleEvent[], units: BattleState["units"], visibility: OpponentVisibility): BattleEvent[] {
  const side = visibility.viewerSide;
  events = events.filter(event => event.type !== "RageGained" || units[event.targetId]?.side === side);
  for (const event of events as unknown as Array<Record<string, unknown>>) {
    const actorHidden = isOpponent(event, ["actorId", "sourceId", "unitId"], units, side);
    const targetHidden = isOpponent(event, ["targetId"], units, side);
    if (actorHidden) for (const field of ACTOR_INTERNAL_FIELDS) delete event[field];
    if (event.type === "DamageApplied" && (actorHidden || targetHidden)) {
      delete event.cultivationDelta;
      delete event.cultivationMultiplierBps;
      delete event.cultivationFlatBonus;
      if (Array.isArray(event.damageSteps)) {
        for (const step of event.damageSteps) {
          if (actorHidden && ["合纵", "驭兽增伤", "法术波动", "魂印与星穹", "业报与符石增伤", "召唤兽符石增伤"].includes(step.stage)) step.stage = "出手方修正";
          if (targetHidden && ["符石减伤", "召唤兽符石减伤"].includes(step.stage)) step.stage = "未公开减伤";
        }
      }
    }
    if (targetHidden) {
      for (const field of TARGET_INTERNAL_FIELDS) delete event[field];
      delete event.absorbSources;
      if (event.type === "DamageApplied" && Array.isArray(event.damageSteps)) {
        event.damageSteps = event.damageSteps.filter(step => step.stage !== "保命或不屈");
      }
      if (event.type === "DamageApplied" && Array.isArray(event.reductionSources)) {
        const sources = event.reductionSources as { source: string; amount: number; private?: boolean }[];
        const visible = sources.filter(entry => !entry.private);
        const hidden = sources.reduce((sum, entry) => sum + (entry.private ? entry.amount : 0), 0);
        if (hidden) visible.push({ source: "未公开减伤", amount: hidden });
        event.reductionSources = visible;
      }
    }
    if (actorHidden || targetHidden) for (const field of SHARED_INTERNAL_FIELDS) delete event[field];
    const ownerId = eventOwnerId(event);
    const owner = ownerId ? units[ownerId] : undefined;
    if (!ownerId || (owner ? owner.side === side : ownerId.startsWith(side + "-"))) continue;
    for (const field of OPPONENT_EVENT_FIELDS) delete event[field];
    if (!visibility.opponentHpRevealed) for (const field of HP_EVENT_FIELDS) delete event[field];
  }
  return events;
}

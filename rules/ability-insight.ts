import { createBattleRandom } from "./battle-random";
import { resolveRound } from "./resolve-round";
import type { AbilityDefinition, BattleEvent, BattleState, RoundOrder, StatusInstance, UnitId, UnitState } from "./types";

/**
 * Reads what a skill actually does from the resolver: simulate one round from the current position "with this skill" and "without it"
 * (no other unit acts, same random seed), then compare every unit's HP, MP, rage, knockdown and statuses. Effects written in resolver code,
 * such as soulFormula, have no readable data description; from this diff the AI learns how much it healed, which statuses it applied or removed,
 * whom it revived and whom it hit, and new formulas work automatically.
 *
 * HP, MP, rage and knockdown use the difference at round end (round-end ticks such as the first heal-over-time tick cancel out on both sides);
 * applied and removed statuses come from this skill's own resolution events, so statuses that last one round and expire at round end (Jinghua Yuan, Yueyou) are still seen.
 * A few chance-based effects are averaged over SAMPLES fixed seeds to stay deterministic.
 */
export interface UnitChange {
  unitId: UnitId;
  hp: number;
  mp: number;
  rage: number;
  revived: boolean;
  downed: boolean;
  added: StatusInstance[];
  removed: StatusInstance[];
}

export interface AbilityInsight {
  changes: UnitChange[];
  /** Own-side units newly summoned by this skill (ninja hounds, Xingying Xiangsui clones, and so on). */
  summoned: UnitState[];
}

const SAMPLES = 2;

const baselines = new WeakMap<BattleState, BattleState[]>();
const outcomes = new WeakMap<BattleState, Map<string, AbilityInsight>>();

function simulate(state: BattleState, orders: RoundOrder[], sample: number): { nextState: BattleState; events: BattleEvent[] } {
  return resolveRound(state, orders, { random: createBattleRandom(`ability-insight-${state.round}-${sample}`) });
}

function baseline(state: BattleState): BattleState[] {
  let cached = baselines.get(state);
  if (!cached) {
    cached = Array.from({ length: SAMPLES }, (_, sample) => simulate(state, [], sample).nextState);
    baselines.set(state, cached);
  }
  return cached;
}

export function statusKey(status: StatusInstance): string {
  return `${status.statusId}|${status.sourceId}|${(status as { sourceSkillId?: string }).sourceSkillId ?? ""}`;
}

function diffUnit(before: UnitState | undefined, after: UnitState | undefined, original: UnitState, events: readonly BattleEvent[]): UnitChange {
  const hp = (after?.hp ?? 0) - (before?.hp ?? 0);
  const mp = ((after as { mp?: number } | undefined)?.mp ?? 0) - ((before as { mp?: number } | undefined)?.mp ?? 0);
  const rage = ((after as { rage?: number } | undefined)?.rage ?? 0) - ((before as { rage?: number } | undefined)?.rage ?? 0);
  const added: StatusInstance[] = [];
  const removed: StatusInstance[] = [];
  let healed = 0;
  for (const event of events) {
    if (event.type === "HealApplied" && event.targetId === original.id) {
      healed += event.amount;
    } else if (event.type === "StatusApplied" && event.targetId === original.id) {
      // Statuses still present at round end use the full status; expired ones are rebuilt from the event values (remaining rounds as applied).
      const kept = after?.statuses.find((status) => status.statusId === event.statusId && status.sourceId === event.sourceId);
      const { type: _type, actionId: _action, targetId: _target, ...fields } = event;
      added.push({ ...(kept ?? {}), ...fields, remainingRounds: event.remainingRounds } as unknown as StatusInstance);
    } else if (event.type === "StatusRemoved" && event.targetId === original.id) {
      const old = original.statuses.find((status) => status.statusId === event.statusId
        && (event.statusSourceId === undefined || status.sourceId === event.statusSourceId));
      if (old) removed.push(old);
    }
  }
  // Poison removal is valued over its full remaining duration, including this turn.
  // Only actual healing can also count as HP gained when the tick was prevented.
  const netHp = removed.some(status => status.statusId === "poison") ? Math.min(hp, healed) : hp;
  return {
    unitId: original.id, hp: netHp, mp, rage, added, removed,
    revived: original.condition !== "active" && before?.condition !== "active" && after?.condition === "active",
    downed: before?.condition === "active" && after?.condition !== "active",
  };
}

/** Resolution events of this unit's own action this round (including chained follow-up actions). */
function actionEvents(events: readonly BattleEvent[], actorId: UnitId): BattleEvent[] {
  const ids = new Set(events.flatMap((event) => event.type === "ActionStarted" && event.actorId === actorId ? [event.actionId] : []));
  return events.filter((event) => "actionId" in event && ids.has((event as { actionId: string }).actionId));
}

/** Per-unit difference between using this skill and not; all zero when the resolver rejects the order (unmet conditions and so on). */
export function abilityInsight(state: BattleState, actor: UnitState, ability: AbilityDefinition, targetIds: readonly UnitId[]): AbilityInsight {
  let key = `${actor.id}|${ability.id}|${targetIds.join(",")}`;
  if (ability.effect?.kind === "soulFormula" && ability.effect.formula === "difu-death-contract" && targetIds.length === 1) {
    const target = state.units[targetIds[0]!];
    if (target?.kind === "summon" && target.summonOwnerId !== actor.id) {
      // Death Contract can only use the caster's own summon. Other owners' summons share one failed trial.
      key = `${actor.id}|${ability.id}`;
    }
  }
  let cache = outcomes.get(state);
  if (!cache) {
    cache = new Map();
    outcomes.set(state, cache);
  }
  const hit = cache.get(key);
  if (hit) return hit;
  const order: RoundOrder = targetIds.length > 0 ? { actorId: actor.id, abilityId: ability.id, targetIds: [...targetIds] }
    : { actorId: actor.id, abilityId: ability.id };
  const bases = baseline(state);
  const totals = new Map<UnitId, UnitChange>();
  const summoned = new Map<UnitId, UnitState>();
  for (let sample = 0; sample < SAMPLES; sample += 1) {
    let next: BattleState;
    let events: BattleEvent[] = [];
    try {
      const result = simulate(state, [order], sample);
      next = result.nextState;
      events = actionEvents(result.events, actor.id);
    } catch {
      next = bases[sample]!;
    }
    for (const unit of Object.values(next.units)) {
      if (!state.units[unit.id] && !bases[sample]!.units[unit.id] && unit.side === actor.side && unit.condition === "active") summoned.set(unit.id, unit);
    }
    for (const unit of Object.values(state.units)) {
      const change = diffUnit(bases[sample]!.units[unit.id], next.units[unit.id], unit, events);
      const total = totals.get(unit.id);
      if (!total) {
        totals.set(unit.id, { ...change, hp: change.hp / SAMPLES, mp: change.mp / SAMPLES, rage: change.rage / SAMPLES });
      } else {
        total.hp += change.hp / SAMPLES;
        total.mp += change.mp / SAMPLES;
        total.rage += change.rage / SAMPLES;
        total.revived ||= change.revived;
        total.downed ||= change.downed;
        for (const status of change.added) if (!total.added.some((entry) => statusKey(entry) === statusKey(status))) total.added.push(status);
        for (const status of change.removed) if (!total.removed.some((entry) => statusKey(entry) === statusKey(status))) total.removed.push(status);
      }
    }
  }
  const insight = { changes: [...totals.values()].filter((change) => Math.abs(change.hp) >= 1 || Math.abs(change.mp) >= 1
    || Math.abs(change.rage) >= 1 || change.revived || change.downed || change.added.length > 0 || change.removed.length > 0),
  summoned: [...summoned.values()] };
  cache.set(key, insight);
  return insight;
}

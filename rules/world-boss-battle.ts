import type { BattleLifecycleHooks } from "./battle";
import { worldBossDamageScaleBps } from "./world-boss";
import type { BattleOutcome, BattleState, SideId, UnitState } from "./types";

/**
 * Round mechanics of a boss whose HP is one pool shared by many battles (the world boss). At the start of every round the boss's
 * HP and max HP follow the pool; at the end of the round the HP the boss lost is committed to the pool. The game owns the pool.
 */

/** The shared HP pool as a battle sees it. `commit` takes the HP lost this round and returns the amount credited to this battle. */
export interface SharedHpPool {
  remainingHp(): number;
  totalHp(): number;
  commit(lost: number): number;
}

/** Per-battle record of the shared boss. */
export interface SharedHpBossProgress {
  bossId: string;
  /** Total HP this battle has taken from the pool. */
  dealt: number;
  totalHp: number;
  /** Pool HP at the last sync. */
  remainingHp: number;
  maxRounds: number;
}

/** Sets the boss's HP and max HP to the pool's current values; other battles joining make both grow proportionally. */
function applyPoolHp(progress: SharedHpBossProgress, boss: UnitState | undefined, pool: SharedHpPool): void {
  progress.remainingHp = pool.remainingHp();
  progress.totalHp = pool.totalHp();
  if (!boss) return;
  boss.hp = progress.remainingHp;
  boss.baseStats.maxHp = progress.totalHp;
  if (boss.hp === 0 && boss.condition === "active") boss.condition = "exited";
}

/** Round start: the boss's HP follows the pool; a boss already defeated leaves the battle. Returns the synced HP. */
export function syncSharedBossHp(progress: SharedHpBossProgress, state: BattleState, pool: SharedHpPool): number {
  const boss = state.units[progress.bossId];
  applyPoolHp(progress, boss, pool);
  return boss?.hp ?? 0;
}

/**
 * Round end: the HP the boss lost this round (already scaled) is committed to the pool and credited to this battle, then the
 * boss's HP follows the pool again. An empty pool is our win; otherwise the battle ends at the round limit. Returns undefined
 * when the resolver's outcome stands.
 */
export function settleSharedBossRound(
  progress: SharedHpBossProgress, nextState: BattleState, hpBefore: number, resolved: BattleOutcome | null,
  sides: { playerSide: SideId; opponentSide: SideId }, pool: SharedHpPool,
): BattleOutcome | undefined {
  const boss = nextState.units[progress.bossId];
  const lost = Math.max(0, hpBefore - (boss?.hp ?? 0));
  if (lost > 0) progress.dealt += pool.commit(lost);
  applyPoolHp(progress, boss, pool);
  if (progress.remainingHp === 0) return { winner: sides.playerSide, defeatedSides: [sides.opponentSide], reason: "complete-defeat" };
  if (resolved || nextState.round - 1 < progress.maxRounds) return undefined;
  return { winner: sides.opponentSide, defeatedSides: [], reason: "round-limit" };
}

/** World boss: our units' damage to the boss is multiplied by the attacker's own level scale; the shown numbers include it. */
export function worldBossLifecycle(bossId: string, playerSide: SideId): BattleLifecycleHooks {
  return {
    damageMultiplierBps: (battle, sourceId, targetId) => {
      const source = battle.findUnit(sourceId);
      return targetId === bossId && source?.side === playerSide ? worldBossDamageScaleBps(source.level) : 10_000;
    },
  };
}

/** Damage scale (basis points) of each of our units by its own level. */
export function worldBossDamageScales(state: BattleState, playerSide: SideId): Record<string, number> {
  return Object.fromEntries(Object.values(state.units)
    .filter(unit => unit.side === playerSide)
    .map(unit => [unit.id, worldBossDamageScaleBps(unit.level ?? 0)]));
}

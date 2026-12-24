/**
 * One day of a boss whose HP is shared by every account that fights it: the daily HP pool, who took part, each account's
 * score, deaths and revive wait, and the day's ranking. It lives in memory; the caller passes the day key and the clock,
 * and saves the entries these functions return. Plugs into `SharedHpPool` in `world-boss-battle`.
 */

/** The numbers are the game's to choose. */
export interface SharedBossRules {
  /** HP each taking-part account adds to the pool. */
  hpPerPlayer: number;
  /** The pool never counts fewer accounts than this. */
  minPlayers: number;
  /** Score an account gets for joining the day, without taking any HP. */
  participationScore: number;
  /** Revive wait per death: after the n-th death of the day the account waits n steps. */
  reviveStepMs: number;
}

export interface SharedBossScore {
  playerName: string;
  /** Participation score plus all the HP this account took from the pool today. */
  score: number;
  /** Deaths today. */
  deaths: number;
  /** Server time at which the account may enter again. */
  reviveAtMs: number;
}

export interface SharedBossDay {
  /** Accounts that entered today, in the order they joined. */
  scores: Map<string, SharedBossScore>;
  /** Kept on its own: it scales up when an account joins, so it cannot be derived from the scores. */
  remainingHp: number;
}

export interface SharedBossRank {
  rank: number;
  playerName: string;
  score: number;
  /** Score as a percentage of the total HP, two decimals. */
  sharePercent: number;
}

export function createSharedBossPool(rules: SharedBossRules, dayKey: string, initial: Partial<SharedBossDay> = {}) {
  let currentDay = dayKey;
  let scores = new Map(initial.scores);
  let remaining = initial.remainingHp ?? totalHpFor(scores.size);

  function totalHpFor(participants: number): number {
    return rules.hpPerPlayer * Math.max(rules.minPlayers, participants);
  }

  /** A new day key starts a fresh pool with nobody registered. */
  function rollover(today: string): void {
    if (today === currentDay) return;
    currentDay = today;
    scores = new Map();
    remaining = totalHpFor(0);
  }

  /**
   * Registers an account the first time it enters today: participation score, one more share of HP, and the remaining HP
   * scaled by the same ratio (rounded). Returns the new entry, or undefined when the account is already in or the boss is dead.
   */
  function engage(accountId: string, playerName: string): SharedBossScore | undefined {
    if (scores.has(accountId) || remaining === 0) return undefined;
    const before = totalHpFor(scores.size);
    const entry = { playerName, score: rules.participationScore, deaths: 0, reviveAtMs: 0 };
    scores.set(accountId, entry);
    remaining = Math.round(remaining * totalHpFor(scores.size) / before);
    return entry;
  }

  /** Takes HP from the pool, floored and capped at what is left, and adds it to the account's score. Returns the HP taken. */
  function commit(accountId: string, playerName: string, amount: number): number {
    const deducted = Math.min(Math.max(0, Math.floor(amount)), remaining);
    if (deducted === 0) return 0;
    const entry = scores.get(accountId) ?? { playerName, score: 0, deaths: 0, reviveAtMs: 0 };
    entry.playerName = playerName;
    entry.score += deducted;
    scores.set(accountId, entry);
    remaining -= deducted;
    return deducted;
  }

  /** One more death and a longer revive wait. The clock is read only for a registered account. Returns the changed entry. */
  function recordDeath(accountId: string, now: () => number): SharedBossScore | undefined {
    const entry = scores.get(accountId);
    if (!entry) return undefined;
    entry.deaths += 1;
    entry.reviveAtMs = now() + entry.deaths * rules.reviveStepMs;
    return entry;
  }

  function reviveInMs(accountId: string, nowMs: number): number {
    return Math.max(0, (scores.get(accountId)?.reviveAtMs ?? 0) - nowMs);
  }

  /** Highest score first; equal scores keep the order the accounts joined. The top `limit`, and this account's place. */
  function ranking(accountId: string, limit: number) {
    const total = totalHpFor(scores.size);
    const ranked = [...scores.entries()].sort((a, b) => b[1].score - a[1].score);
    const myIndex = ranked.findIndex(([id]) => id === accountId);
    const share = (score: number) => Number((score * 100 / total).toFixed(2));
    return {
      myScore: myIndex < 0 ? 0 : ranked[myIndex]![1].score,
      myRank: myIndex < 0 ? null : myIndex + 1,
      ranks: ranked.slice(0, limit).map(([, entry], index): SharedBossRank => ({
        rank: index + 1, playerName: entry.playerName, score: entry.score, sharePercent: share(entry.score),
      })),
    };
  }

  return {
    dayKey: () => currentDay,
    totalHp: () => totalHpFor(scores.size),
    remainingHp: () => remaining,
    participants: () => scores.size,
    entry: (accountId: string) => scores.get(accountId),
    rollover, engage, commit, recordDeath, reviveInMs, ranking,
  };
}

export type SharedBossPool = ReturnType<typeof createSharedBossPool>;

import { determinePvpOutcome, updatePvpScores, type PvpScores } from "./pvp-scoring";
import type { BattleOutcome, BattleState, RoundOrders, RoundResult, SideId, UnitState } from "./types";

/**
 * Battle outcome rules applied after the resolver: story battle rules, pvp scoring, the pve winner when both sides fall, and the
 * one authoritative BattleEnded event.
 */

/** Story battle rules; seats count in the order the enemy units were built (0 is the leader). */
export interface EncounterQuestRules {
  /** We win once this round has ended. */
  surviveRounds?: number;
  /** We win when this seat falls; the other enemies need not be defeated. */
  winWhenDefeatedSeat?: number;
  /** We lose when this seat is knocked out. */
  loseWhenDefeatedSeat?: number;
  /** Only these seats act; the other enemies do nothing. */
  actingSeats?: readonly number[];
  /** Our summons stay out of the battle and cannot be called. */
  noPlayerSummons?: boolean;
  /** Enemy names by seat. */
  seatLabels?: readonly string[];
}

/** Story battle rules with seats replaced by this battle's unit ids at battle start. */
export interface QuestBattleRules {
  surviveRounds?: number;
  winWhenDefeatedId?: string;
  loseWhenDefeatedId?: string;
  actingIds?: string[];
}

export function resolveQuestRules(rules: EncounterQuestRules | undefined, units: readonly UnitState[]): QuestBattleRules | undefined {
  if (!rules) return undefined;
  const id = (seat: number | undefined) => seat === undefined ? undefined : units[seat]?.id;
  const winWhenDefeatedId = id(rules.winWhenDefeatedSeat);
  const loseWhenDefeatedId = id(rules.loseWhenDefeatedSeat);
  return {
    ...(rules.surviveRounds === undefined ? {} : { surviveRounds: rules.surviveRounds }),
    ...(winWhenDefeatedId ? { winWhenDefeatedId } : {}),
    ...(loseWhenDefeatedId ? { loseWhenDefeatedId } : {}),
    ...(rules.actingSeats ? { actingIds: rules.actingSeats.flatMap(seat => units[seat] ? [units[seat]!.id] : []) } : {}),
  };
}

/** Orders of the monster side that may act under the story rules. */
export function questActingOrders(rules: QuestBattleRules | undefined, orders: RoundOrders): RoundOrders {
  return orders.filter(order => !rules?.actingIds || rules.actingIds.includes(order.actorId));
}

/**
 * Story battle outcome after a round: the given enemy knocked out (HP at zero) is a loss, checked first; the given enemy down is
 * a win; surviving to the given round is a win. Otherwise the resolver's outcome stands.
 */
export function settleQuestRound(
  rules: QuestBattleRules, sides: { playerSide: SideId; opponentSide: SideId }, nextState: BattleState, resolved: BattleOutcome | null,
): BattleOutcome | null {
  const down = (unitId: string | undefined) => unitId !== undefined
    && (nextState.units[unitId]?.condition === "downed" || nextState.units[unitId]?.condition === "exited");
  // Knocked out means HP at zero: minions withdrawing after their leader falls do not count.
  const knockedOut = (unitId: string | undefined) => unitId !== undefined && down(unitId) && (nextState.units[unitId]?.hp ?? 0) <= 0;
  const playerLost = resolved !== null && resolved.winner !== sides.playerSide;
  if (knockedOut(rules.loseWhenDefeatedId)) return { winner: sides.opponentSide, defeatedSides: [sides.opponentSide], reason: "complete-defeat" };
  if (playerLost) return resolved;
  if (down(rules.winWhenDefeatedId)) return { winner: sides.playerSide, defeatedSides: [sides.opponentSide], reason: "complete-defeat" };
  if (rules.surviveRounds !== undefined && nextState.round - 1 >= rules.surviveRounds) {
    return { winner: sides.playerSide, defeatedSides: [], reason: "round-limit" };
  }
  return resolved;
}

/**
 * Final outcome of a resolved round. Pvp is decided by `determinePvpOutcome` after updating the scores; in pve, when both sides
 * fall the opponent side wins (pve follows the controlled player side, including enemy-side sessions). An outcome is published
 * as one authoritative BattleEnded event, replacing the resolver's pve default.
 */
export function finishRoundOutcome(
  battle: { pvpScores?: PvpScores; seed: string; opponentSide: SideId; summonUses: Record<string, number> },
  result: RoundResult,
): void {
  if (battle.pvpScores) {
    updatePvpScores(battle.pvpScores, result.nextState, result.events, battle.summonUses);
    result.outcome = determinePvpOutcome(
      battle.pvpScores, result.nextState.round - 1, result.outcome, battle.seed,
    );
  } else if (result.outcome?.defeatedSides.length === 2) {
    result.outcome.winner = battle.opponentSide;
  }
  if (result.outcome) {
    result.events = result.events.filter((event) => event.type !== "BattleEnded");
    result.events.push({
      type: "BattleEnded", eventId: `r${result.nextState.round - 1}-e${result.events.length + 1}`,
      round: result.nextState.round - 1, ...result.outcome,
    });
  }
}

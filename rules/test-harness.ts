import { createFiveVFiveScenario } from "./scenario";
import { resolveRound, type ResolveRoundOptions } from "./resolve-round";
import type {
  AbilityId,
  BattleState,
  RoundOrder,
  RoundOrders,
  RoundResult,
  UnitId,
} from "./types";

export interface BattleRoundRecord {
  readonly orders: RoundOrders;
  readonly result: RoundResult;
}

export class BattleTestHarness {
  private currentState: BattleState;
  private readonly options: ResolveRoundOptions;

  readonly initialState: BattleState;
  readonly rounds: BattleRoundRecord[] = [];

  constructor(initialState: BattleState, options: ResolveRoundOptions = {}) {
    this.initialState = structuredClone(initialState);
    this.currentState = structuredClone(initialState);
    this.options = options;
  }

  get state(): BattleState {
    return this.currentState;
  }

  runRound(orders: readonly RoundOrder[], options: ResolveRoundOptions = this.options): RoundResult {
    const roundOrders = orders.map(copyOrder);
    const result = resolveRound(this.currentState, roundOrders, options);
    this.currentState = result.nextState;
    this.rounds.push({ orders: roundOrders, result });
    return result;
  }

  runRounds(rounds: readonly (readonly RoundOrder[])[]): RoundResult[] {
    return rounds.map((orders) => this.runRound(orders));
  }
}

export function createBattleTestHarness(
  initialState: BattleState = createFiveVFiveScenario("balanced", "pve").initialState,
  options: ResolveRoundOptions = {},
): BattleTestHarness {
  return new BattleTestHarness(initialState, options);
}

export function createFiveVFiveTestHarness(options: ResolveRoundOptions = {}): BattleTestHarness {
  return createBattleTestHarness(createFiveVFiveScenario("balanced", "pve").initialState, options);
}

export function order(
  actorId: UnitId,
  abilityId: AbilityId,
  targetIds: readonly UnitId[] = [],
): RoundOrder {
  return targetIds.length > 0
    ? { actorId, abilityId, targetIds: [...targetIds] }
    : { actorId, abilityId };
}

export function attack(
  actorId: UnitId,
  targetId: UnitId,
  abilityId: AbilityId = "physicalStrike",
): RoundOrder {
  return order(actorId, abilityId, [targetId]);
}

export function round(...orders: RoundOrder[]): RoundOrders {
  return orders;
}

function copyOrder(input: RoundOrder): RoundOrder {
  return {
    ...input,
    ...(input.targetIds ? { targetIds: [...input.targetIds] } : {}),
  };
}

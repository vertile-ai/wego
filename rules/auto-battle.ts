import { abilities } from "./abilities";
import { canPlanBattleAction } from "./order-validation";
import { rankTacticalOrders } from "./tactical-ai";
import { mhxyAbilityIds } from "./mhxy-summon-skills";
import type { AbilityId, BattleState, RoundOrder, SideId, UnitId, UnitState } from "./types";

export interface AutoBattleRule {
  enabled: boolean;
  abilityId: AbilityId;
}

export type AutoBattleRules = Record<UnitId, AutoBattleRule>;

/**
 * Returns the abilities that can serve as fixed auto-battle orders.
 * V1 keeps item orders manual because an item also needs an inventory slot choice.
 */
export function autoAbilityOptionsFor(unit: UnitState): AbilityId[] {
  const ids = unit.kind === "hero" || unit.kind === "summon" || unit.kind === "nascent-spirit"
    ? [...(unit.abilityIds ?? []), "basicAttack", "defend"]
    : Object.keys(abilities);
  const seen = new Set<AbilityId>();

  return ids.filter((abilityId): abilityId is AbilityId => {
    if (seen.has(abilityId)) {
      return false;
    }
    seen.add(abilityId);
    const ability = abilities[abilityId];
    if (!ability || mhxyAbilityIds.includes(abilityId)) return false;
    if (abilityId === "basicAttack" || abilityId === "defend") return true;
    if (unit.kind === "nascent-spirit" && (ability.tags.includes("item") || ability.tags.includes("rage"))) {
      return false;
    }
    return (unit.kind === "nascent-spirit" || ability.sectId !== undefined || ability.summonOnly === true)
      && ability.characterId === undefined && !ability.soulFormula
      && (ability.energyCost ?? 0) === 0 && (ability.rageCost ?? 0) === 0
      && !ability.tags.includes("item") && !ability.tags.includes("rage");
  });
}

export function createDefaultAutoBattleRules(state: BattleState, side: SideId): AutoBattleRules {
  return playerUnits(state, side).reduce<AutoBattleRules>((rules, unit) => {
    rules[unit.id] = {
      enabled: true,
      abilityId: "basicAttack",
    };
    return rules;
  }, {});
}

/**
 * Validates the client configuration against the current battle snapshot and fills gaps.
 * Missing units use the server defaults; units outside the player's control and unavailable
 * abilities are rejected at the authoritative boundary.
 */
export function normalizeAutoBattleRules(
  state: BattleState,
  side: SideId,
  input: unknown,
): AutoBattleRules {
  const defaults = createDefaultAutoBattleRules(state, side);
  if (input === undefined) {
    return defaults;
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("autoBattleRules 必须是对象。");
  }

  const controlled = new Map(playerUnits(state, side).map((unit) => [unit.id, unit]));
  for (const [unitId, value] of Object.entries(input)) {
    const unit = controlled.get(unitId);
    if (!unit) {
      throw new Error(`单位 ${unitId} 不归该玩家操控。`);
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`${unitId} 的自动战斗规则必须是对象。`);
    }
    const raw = value as { enabled?: unknown; abilityId?: unknown };
    if (typeof raw.enabled !== "boolean" || typeof raw.abilityId !== "string") {
      throw new Error(`${unitId} 的自动战斗规则需要 enabled 和 abilityId。`);
    }
    if (!autoAbilityOptionsFor(unit).includes(raw.abilityId)) {
      throw new Error(`技能 ${raw.abilityId} 不能用于 ${unitId} 的自动战斗。`);
    }
    defaults[unitId] = { enabled: raw.enabled, abilityId: raw.abilityId };
  }

  return defaults;
}

export function createAutoBattleOrders(
  state: BattleState,
  side: SideId,
  rules: AutoBattleRules,
): RoundOrder[] {
  const units = controlledUnits(state, side);
  const preferredAbilityIds = Object.fromEntries(units.map((unit) => [unit.id, autoAbilityOptionsFor(unit).includes(rules[unit.id]?.abilityId) ? rules[unit.id].abilityId : "basicAttack"]));
  return rankTacticalOrders(state, side, {
    preferredAbilityIds, configuredAbilityIds: preferredAbilityIds, includeDownedHeroes: true,
  }).map(([first]) => first!.order);
}

/**
 * Manual orders win; units still without an order get their auto-battle default order.
 */
export function mergeAutoBattleOrders(
  state: BattleState,
  side: SideId,
  manualOrders: RoundOrder[],
  rules: AutoBattleRules,
): RoundOrder[] {
  const autoOrders = new Map(createAutoBattleOrders(state, side, rules).map((order) => [order.actorId, order]));
  const manualOrdersByActor = new Map(manualOrders.map((order) => [order.actorId, order]));

  return controlledUnits(state, side).map((unit) => {
    const manual = manualOrdersByActor.get(unit.id);
    if (manual) {
      return manual;
    }
    return autoOrders.get(unit.id) ?? { actorId: unit.id, abilityId: "defend" };
  });
}

/**
 * Auto battle only runs the configured order; if it is unavailable it falls back to a normal
 * attack, and if nothing is available the unit stands by. Normal attacks cost nothing, so auto
 * battle normally never ends up with a unit that could act but did nothing.
 */
function controlledUnits(state: BattleState, side: SideId): UnitState[] {
  return playerUnits(state, side).filter(canPlanBattleAction);
}

function playerUnits(state: BattleState, side: SideId): UnitState[] {
  return Object.values(state.units)
    .filter((unit) => unit.side === side
      && (unit.kind === "hero" || unit.kind === "summon" || unit.kind === "nascent-spirit"))
    .sort((left, right) => left.id.localeCompare(right.id));
}


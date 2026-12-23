import { orderTargetMode } from "./round/targets";
import { getAbility } from "./abilities";
import { canChoose } from "./ai-core";
import { deriveEffectiveStats, type RandomSource } from "./resolve-round";
import { getHeroDungeonStage, type HeroDungeonSeat } from "./hero-dungeon-catalog";
import { getHeroDungeonConfig } from "./config-loader";
import type { BattleState, RoundOrder, RoundOrders, UnitState } from "./types";

export interface HeroDungeonAiContext {
  stage: number;
  wave: number;
  phase: number;
  mode?: "undecided" | "ordinary" | "competitive";
  ordinaryRescueUsed?: boolean;
  damageByActor: Record<string, number>;
  random: RandomSource;
}

export function heroDungeonSeatFor(unit: UnitState, context: HeroDungeonAiContext): HeroDungeonSeat | undefined {
  return getHeroDungeonStage(context.stage).waves[Math.min(context.wave - 1, getHeroDungeonStage(context.stage).waves.length - 1)]
    .find(seat => seat.id === unit.dungeonSeatId);
}

export function createHeroDungeonAiOrders(state: BattleState, context: HeroDungeonAiContext): RoundOrders {
  const params = getHeroDungeonConfig().policyParams;
  return Object.values(state.units).filter(unit => unit.kind === "system" && unit.condition === "active"
    && unit.dungeonSeatId !== "rewrite-pen" && !(context.stage === params.commanderInactiveStage && unit.dungeonSeatId === "commander"))
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(unit => chooseHeroDungeonOrder(state, unit, context))
    .filter(order => order !== null);
}

function candidates(state: BattleState, actor: UnitState, sameSide: boolean): UnitState[] {
  return Object.values(state.units).filter(unit => (unit.side === actor.side) === sameSide
    && unit.condition === "active" && !unit.untargetable
    && (sameSide || orderTargetMode(state, actor, unit, getAbility("basicAttack")) === "direct"))
    .sort((a, b) => a.id.localeCompare(b.id));
}

function strongest(units: UnitState[], context: HeroDungeonAiContext): UnitState | undefined {
  return [...units].sort((a, b) => (context.damageByActor[b.id] ?? 0) - (context.damageByActor[a.id] ?? 0)
    || Math.max(deriveEffectiveStats(b, "pve").physicalAttack, deriveEffectiveStats(b, "pve").magicAttack)
      - Math.max(deriveEffectiveStats(a, "pve").physicalAttack, deriveEffectiveStats(a, "pve").magicAttack)
    || a.id.localeCompare(b.id))[0];
}

export function chooseHeroDungeonOrder(state: BattleState, actor: UnitState, context: HeroDungeonAiContext): RoundOrder | null {
  const order = dungeonPolicyOrder(state, actor, context);
  if (order === null) return null;
  return canChoose(actor, getAbility(order.abilityId)) ? order : { actorId: actor.id, abilityId: "defend" };
}

function dungeonPolicyOrder(state: BattleState, actor: UnitState, context: HeroDungeonAiContext): RoundOrder | null {
  const params = getHeroDungeonConfig().policyParams;
  const spec = heroDungeonSeatFor(actor, context);
  const foes = candidates(state, actor, false);
  const allies = candidates(state, actor, true);
  const lowest = [...allies].sort((a, b) => a.hp / a.baseStats.maxHp - b.hp / b.baseStats.maxHp || a.id.localeCompare(b.id));
  const weakFoes = [...foes].sort((a, b) => a.hp / a.baseStats.maxHp - b.hp / b.baseStats.maxHp || a.id.localeCompare(b.id));
  const roll = (targetId: string) => context.random({ round: state.round, sourceId: actor.id, targetId,
    actionId: `dungeon-ai-${context.phase}-${actor.id}`, checkId: "dungeon-ai-target" });
  const randomFoe = foes.length ? foes[Math.floor(roll(foes[0].id) * foes.length / 10_000)] : undefined;
  const one = (abilityId: string, target?: UnitState): RoundOrder | null => target
    ? { actorId: actor.id, abilityId, targetIds: [target.id] } : null;
  const many = (abilityId: string, targets: UnitState[]) => ({ actorId: actor.id, abilityId,
    targetIds: targets.slice(0, getAbility(abilityId).maximumTargets).map(unit => unit.id) });

  if (actor.side === "ours" && actor.dungeonSeatId === "healer") return many("dungeon_party_mend", allies);
  if (actor.dungeonSeatId === "old-monk") {
    const controlled = allies.find(unit => unit.statuses.some(status => ["sealed", "dungeonConfused", "poison", "reviveBlocked"].includes(status.statusId)));
    return controlled ? one("dungeon_cleanse", controlled) : many("dungeon_party_mend", allies);
  }
  switch (spec?.policy ?? "spell") {
    case "inert": return null;
    case "controller": {
      if (context.stage === params.controllerInactiveStage && context.phase === params.controllerInactivePhase) {
        return null;
      }
      if (context.mode === "ordinary" && !context.ordinaryRescueUsed) return many("dungeon_scripted_defeat", foes.filter(unit => unit.kind === "hero"));
      const controllerAbilities = params.controller.randomAbilities;
      const abilityId = controllerAbilities[Math.floor(roll(actor.id) * controllerAbilities.length / 10_000)];
      const randomFoes = [...foes];
      for (let index = randomFoes.length - 1; index > 0; index -= 1) {
        const pick = Math.floor(roll(`${actor.id}-target-${index}`) * (index + 1) / 10_000);
        [randomFoes[index], randomFoes[pick]] = [randomFoes[pick], randomFoes[index]];
      }
      return many(abilityId, randomFoes);
    }
    case "king": {
      const threshold = params.king.hpThreshold;
      return actor.hp > actor.baseStats.maxHp * threshold
        ? many("dungeon_soul_sweep", weakFoes) : one("dungeon_king_burst", weakFoes[0]);
    }
    case "output-lock": {
      const target = strongest(foes.filter(unit => unit.kind === "hero"), context) ?? strongest(foes, context);
      return one(target?.statuses.some(status => status.statusId === "sealed")
        ? "dungeon_flower_rain" : "dungeon_seal", target);
    }
    case "pet-breaker": return one("dungeon_pet_breaker", weakFoes.find(unit => unit.kind === "summon") ?? weakFoes[0]);
    case "charged-spell": return !actor.statuses.some(status => status.statusId === "attackUp")
      ? one("dungeon_magic_charge", actor) : many("dungeon_soul_spell", weakFoes);
    case "healer": {
      const threshold = params.healer.healThreshold;
      return lowest[0] && lowest[0].hp < lowest[0].baseStats.maxHp * threshold
        ? one("dungeon_mend", lowest[0]) : one("dungeon_soul_strike", randomFoe);
    }
    case "swordsman": return one("dungeon_sword_double", weakFoes.find(unit => unit.kind === "hero") ?? weakFoes[0]);
    case "seal": return one("dungeon_seal", strongest(foes.filter(unit => !unit.statuses.some(status => status.statusId === "sealed")), context) ?? randomFoe);
    case "poison": return many("dungeon_poison", weakFoes.filter(unit => !unit.statuses.some(status => status.statusId === "poison")));
    case "spell": return many("dungeon_soul_spell", weakFoes);
    case "underworld": return state.round % params.underworldPoisonModulo === params.underworldPoisonPhase && weakFoes.some(unit => !unit.statuses.some(status => status.statusId === "poison"))
      ? many("dungeon_poison", weakFoes.filter(unit => !unit.statuses.some(status => status.statusId === "poison")))
      : one("dungeon_soul_spell", weakFoes.find(unit => unit.kind === "hero") ?? weakFoes[0]);
    case "basic-physical": return one("basicAttack", randomFoe);
    case "physical": return one("dungeon_soul_strike", randomFoe);
  }
}

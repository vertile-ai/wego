import type { Battle } from "../battle";
import { WAR_SOUL_TRUE_BODY_ABILITY, WAR_SOUL_TRUE_BODY_HP_PERCENT } from "../spirits";
import type { StatusInstance } from "../types";
import type { BattleUnit } from "../unit";
import { getAbility } from "../abilities";
import { applyResolvedHeal } from "./healing";
import type { EventCollector } from "./shared";
import { emitStarTalentStatusApplied } from "./star-talent-seal";

type TrueBodyStatus = Extract<StatusInstance, { statusId: "warSoulTrueBody" }>;

function trueBodyOf(unit: BattleUnit): TrueBodyStatus | undefined {
  return unit.statuses.find((status): status is TrueBodyStatus => status.statusId === "warSoulTrueBody");
}

/** The Jingang true body adds to physical damage results; the Chimo true body adds to magic damage results. */
export function warSoulDamageBonusBps(source: BattleUnit, damageKind: string): number {
  const body = trueBodyOf(source);
  return body && (body.attribute === "strength" && damageKind === "physical"
    || body.attribute === "intellect" && damageKind === "magic") ? body.amountBps : 0;
}

/** The Xuanyan true body reduces damage taken. */
export function warSoulDamageReductionBps(target: BattleUnit): number {
  const body = trueBodyOf(target);
  return body?.attribute === "guard" ? body.amountBps : 0;
}

/** The Jifeng true body raises seal resistance. */
export function warSoulSealResistanceBps(target: BattleUnit): number {
  const body = trueBodyOf(target);
  return body?.attribute === "agility" ? body.amountBps : 0;
}

/**
 * War-soul true body: appears automatically when HP falls below the trigger line after taking damage, including
 * damage that crosses the line and a single hit that knocks the unit out to 0.
 * Counts as an energy skill: it spends all ten points of the true body's energy, can be used only once, then regains one point per round.
 */
export function triggerWarSoulTrueBody(battle: Battle, collector: EventCollector, actionId: string, target: BattleUnit): void {
  const body = target.spirit?.trueBody;
  if (!body || target.hp * 100 >= target.baseStats.maxHp * WAR_SOUL_TRUE_BODY_HP_PERCENT) return;
  const cost = getAbility(WAR_SOUL_TRUE_BODY_ABILITY).energyCost!;
  if (target.energyOf(WAR_SOUL_TRUE_BODY_ABILITY) < cost || trueBodyOf(target)) return;
  target.spendEnergy(WAR_SOUL_TRUE_BODY_ABILITY, cost);
  const status: TrueBodyStatus = { statusId: "warSoulTrueBody", sourceId: target.id, remainingRounds: body.rounds,
    attribute: body.attribute, amountBps: body.amountBps };
  target.applyStatusInstance(status);
  emitStarTalentStatusApplied(collector, actionId, target.id, target, status);
  if (body.attribute === "vitality" && target.isActive()) {
    // The Qingmu true body heals once when it appears; the later healing-received bonus comes from its status. If the unit is already knocked out, only the true-body status is kept and the unit is not revived.
    applyResolvedHeal(collector, actionId, target.id, target, Math.floor(target.baseStats.maxHp * body.amountBps / 10_000), 0);
  }
}

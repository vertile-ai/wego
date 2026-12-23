import { getAbility } from "../abilities";
import { flattenEffects } from "../ai-core";
import type { Battle } from "../battle";
import { BASIS_POINTS } from "../rules";
import type { AbilityDefinition, BattleEvent } from "../types";
import type { BattleUnit } from "../unit";
import { rollRuneDestiny } from "./equipment";
import { applyResolvedHeal } from "./healing";
import { type EventCollector, type RandomSource, oppositeSide, readRoll } from "./shared";
import { emitStarTalentStatusApplied } from "./star-talent-seal";
import { immunityBlocksStatus } from "./status";

export function applyGhostChildShield(
  battle: Battle, collector: EventCollector, actionId: string,
  source: BattleUnit, target: BattleUnit, random: RandomSource,
): void {
  if (source.runeDestinyId !== "ghost-child-yang"
    || !rollRuneDestiny(battle, collector, random, actionId, source, target, 1_000)) return;
  const shield = { statusId: "shield", sourceId: source.id, remainingRounds: 2, amount: target.level * 5 + 500 } as const;
  target.applyStatusInstance(shield);
  emitStarTalentStatusApplied(collector, actionId, source.id, target, shield);
}

export function canReceiveCelestialHealing(target: BattleUnit, round: number): boolean {
  return target.condition === "downed" && target.runeBattle.celestialReviveRound === round
    && !target.hasStatus("reviveBlocked") && !target.hasStatus("reviveCooldown")
    && !target.hasStatus("soulSevered") && !target.hasStatus("banishedYin");
}

export function isCelestialHealingAbility(ability: AbilityDefinition): boolean {
  return ability.targetSide === "ally" && !ability.tags.includes("item")
    && flattenEffects(ability.effect).some(effect => effect.kind === "heal"
      || effect.kind === "soulFormula" && effect.formula === "lingyue-jade-branch-heal");
}

export function applyRuneAfterHeroDowned(
  battle: Battle, collector: EventCollector, event: Extract<BattleEvent, { type: "HeroDowned" }>,
  random: RandomSource,
): void {
  const unit = battle.getUnit(event.targetId);
  if (unit.runeDestinyId !== "celestial-yin" && unit.runeDestinyId !== "monk-yin") return;
  delete unit.runeBattle.celestialReviveRound;
  const cause = collector.events.find(entry => entry.eventId === event.causeEventId);
  const actionId = cause && "actionId" in cause && cause.actionId ? cause.actionId : event.eventId;
  if (!rollRuneDestiny(battle, collector, random, actionId, unit, unit, 500)) return;
  if (unit.runeDestinyId === "celestial-yin") {
    unit.runeBattle.celestialReviveRound = battle.round;
    return;
  }
  for (const ally of battle.unitsOn(unit.side)) {
    if (!ally.isActive() || ally.kind === "system" || ally.hasStatus("healingBlocked")) continue;
    applyResolvedHeal(collector, actionId, unit.id, ally, Math.floor(ally.baseStats.maxHp / 5), 0);
  }
}

export function settleNightWitchSeals(battle: Battle, collector: EventCollector, random: RandomSource): void {
  const dispels = collector.dispelledSeals;
  if (!dispels?.length) return;
  collector.dispelledSeals = [];
  for (const [index, { actionId, targetId, status }] of dispels.entries()) {
    const source = battle.findUnit(status.sourceId);
    if (source?.runeDestinyId !== "night-witch-yin") continue;
    const ability = status.sourceSkillId && getAbility(status.sourceSkillId);
    if (!ability || !(ability.sealSpell || ability.tags.includes("control") || ability.tags.includes("spell"))) continue;
    const previous = battle.findUnit(targetId);
    if (!previous || previous.side === source.side) continue;
    const candidates = battle.unitsOn(oppositeSide(source.side))
      .filter(unit => unit.isTargetable() && !immunityBlocksStatus(unit.statuses, status.statusId, ability.sectId)
        && !unit.statuses.some(current => current.statusId === status.statusId && current.sourceSkillId === status.sourceSkillId))
      .sort((a, b) => a.id.localeCompare(b.id));
    if (candidates.length === 0 || !rollRuneDestiny(battle, collector, random, actionId, source, previous, 1_000, index || undefined)) continue;
    const roll = readRoll(random, {
      round: battle.round, actionId, sourceId: source.id, targetId, checkId: "cleanse-selection", hitIndex: index,
    });
    const recipient = candidates[Math.floor(roll * candidates.length / BASIS_POINTS)]!;
    recipient.applyStatusInstance({ ...status });
    emitStarTalentStatusApplied(collector, actionId, source.id, recipient, status);
  }
}

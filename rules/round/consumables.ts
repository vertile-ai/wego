import { treasureWine } from "./treasures";
import { combatItemSlotBlocked, itemAmount, type CombatItemEffect } from "../inventory";
import { PlayerError } from "../../player-error";
import { Battle } from "../battle";
import { SUMMON_SKILL } from "../summon-skills";
import { medicineCleanseStatusIds } from "../medicine-cleanse";
import { statusIsDispellable } from "../status-classes";
import { BASIS_POINTS, type CombatRulesConfig } from "../rules";
import { BattleUnit, HeroUnit, SummonUnit } from "../unit";
import type { StatusInstance, UnitId } from "../types";
import { gainRage } from "./character-skills";
import { applyDamage } from "./damage";
import { equipmentPassivesOf } from "./equipment";
import { applyHeal, applyRevive } from "./healing";
import { type EventCollector, type RandomSource, readRoll, traitOf } from "./shared";
import { emitStatusRemovals } from "./status";

/** Drinking wine: first reduce the rage gain by wine resistance, then apply wine resistance to self, and finally add Shedan defense down or frenzy by wine type. */
function applyWine(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  effect: Extract<CombatItemEffect, { kind: "wine" }>,
  quality: number | undefined,
  random: RandomSource,
): boolean {
  const drinker = battle.findUnit(sourceId);
  if (!drinker || !drinker.isActive()) return false;

  const resistance = drinker.statuses.find((status) => status.statusId === "wineResistance");
  const reductionBps = resistance === undefined ? 0 : WINE_RESISTANCE_REDUCTION_BPS[resistance.remainingRounds] ?? 0;
  const baseRage = itemAmount(effect.rage, quality);
  // The hero trait wine bonus multiplies with the wine resistance reduction.
  const traitWineBps = traitOf(drinker).wineRageBps ?? 0;
  const rageBefore = drinker.rage;
  gainRage(collector, drinker, sourceId, Math.floor(
    Math.floor(baseRage * (BASIS_POINTS + traitWineBps) / BASIS_POINTS) * (BASIS_POINTS - reductionBps) / BASIS_POINTS,
  ), actionId);

  if (drinker.rage <= rageBefore) return false;
  treasureWine(battle, collector, actionId, drinker, random);
  const apply = (status: StatusInstance, amount?: number): void => {
    drinker.applyStatusInstance(status);
    collector.emit({
      type: "StatusApplied", actionId, sourceId, targetId: drinker.id,
      statusId: status.statusId, remainingRounds: status.remainingRounds, ...(amount === undefined ? {} : { amount }),
    });
  };
  apply({ statusId: "wineResistance", sourceId, remainingRounds: WINE_RESISTANCE_ROUNDS });
  if (effect.defenseDown !== undefined) {
    const amount = itemAmount(effect.defenseDown, quality);
    apply({ statusId: "wineDefenseDown", sourceId, remainingRounds: WINE_DEFENSE_DOWN_ROUNDS, amount }, amount);
  }
  if (effect.frenzy) {
    const rollBps = readRoll(random, {
      round: battle.round, actionId, sourceId, targetId: drinker.id, checkId: "wine-frenzy-duration",
    });
    // The drinking round ends by deducting 1 round, so writing 3 or 4 makes frenzy apply over the following 2 or 3 rounds.
    apply({ statusId: "frenzy", sourceId, remainingRounds: rollBps < BASIS_POINTS / 2 ? 3 : 4 });
  }
  return true;
}

export function selectConsumable(battle: Battle, actor: BattleUnit, itemSlot: number) {
  const ownerId = actor.toState().combatItemOwnerId;
  const owner = ownerId ? battle.getUnit(ownerId) : actor;
  if (owner.side !== actor.side) throw new PlayerError("药栏必须属于同一队伍。");
  const blocked = combatItemSlotBlocked(owner.id, battle.units.filter(unit => unit.side === actor.side)
    .map(unit => ({ id: unit.id, combatItemActivated: unit.combatItemActivatedSlots,
      combatItemsFromBackpack: unit.toState().combatItemsFromBackpack })), itemSlot);
  const selected = !blocked && Number.isInteger(itemSlot) && owner.getConsumable(itemSlot, actor.kind);
  return selected ? { ...selected, owner, actor, itemSlot } : null;
}

type SelectedConsumable = NonNullable<ReturnType<typeof selectConsumable>>;

/** Project rule: only an effective item action spends inventory. Secondary procs cannot make a failed use succeed. */
export function applyConsumableEffect(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  selected: SelectedConsumable,
  target: BattleUnit,
  rules: CombatRulesConfig,
  random: RandomSource,
): boolean {
  const { item, actor: source, slot: { quality } } = selected;
  const { combatEffect: effect, id: itemId } = item;
  const sourceId = source.id;
  if (!effect) return false;
  if (effect.kind === "wine") {
    return applyWine(battle, collector, actionId, sourceId, effect, quality, random);
  }
  if (effect.kind === "hidden-weapon") {
    // Project rule: releasing the weapon spends durability even if the target negates the damage.
    applyDamage(battle, collector, {
      actionId, sourceId, targetId: target.id, abilityId: "useItem", damageKind: "direct", basePower: effect.baseDamage,
    }, random, rules);
    return true;
  }

  const sourcePassives = equipmentPassivesOf(source);
  const lingdanBps = source instanceof HeroUnit ? LINGDAN_MIAOYAO_BPS : 0;
  // Native algorithm: potency is first multiplied by max(20%, 100% + feeder bonus + receiver bonus), then HP decays by medicine resistance; injury does not decay.
  // Feeder bonuses are Lingdan Miaoyao, Apothecary and hero traits; the receiver bonus is Medicine King; all apply only to consumables.
  const targetPassives = equipmentPassivesOf(target);
  const ratioBps = Math.max(MIN_MEDICINE_RATIO_BPS, BASIS_POINTS + lingdanBps
    + (sourcePassives.consumableHealingOutBps ?? 0)
    + (targetPassives.consumableHealingInBps ?? 0)
    + (traitOf(source).medicineBps ?? 0));
  const scaled = (amount: NonNullable<typeof effect.hp>): number =>
    Math.floor(itemAmount(amount, quality, target.level) * ratioBps / BASIS_POINTS);
  if (effect.revive !== undefined) {
    return applyRevive(battle, collector, actionId, sourceId, target, {
      kind: "revive",
      hpAmount: effect.hp === undefined ? 1 : scaled(effect.hp),
      ...(effect.injury === undefined ? {} : { injuryAmount: scaled(effect.injury) }),
    }, random, rules, selected.itemSlot);
  }
  let applied = false;
  if (effect.cleanse !== undefined) {
    const cleansed = medicineCleanseStatusIds(effect.cleanse);
    const removed = target.removeStatuses((status) => cleansed.has(status.statusId)
      && (effect.cleanse === "alcohol" || statusIsDispellable(status) || status.sourceSkillId?.startsWith("formation_skill_") === true));
    applied = removed.length > 0;
    emitStatusRemovals(collector, actionId, sourceId, target.id, removed, "dispel");
    const applyMedicineStatus = (status: StatusInstance): void => {
      target.applyStatusInstance(status);
      const event = collector.emit({ type: "StatusApplied", actionId, sourceId, targetId: target.id, statusId: status.statusId, remainingRounds: status.remainingRounds });
      if (event.type === "StatusApplied") applied = true;
    };
    if (effect.cleanse === "seal") {
      // Lingxin Pill: raises seal resistance for the next 2 rounds; if the target had no seal-type abnormal status, it is stunned (cannot act) next round.
      // The medicine round ends by deducting 1 round first, so every duration is written 1 higher.
      // Lingxiao Doufa adjustment: statuses added by Lingxin Pill and Qiankun Pill are special statuses that cannot be dispelled and do not take normal slots.
      applyMedicineStatus({ statusId: "sealGuard", sourceId, remainingRounds: 3, special: true });
      if (removed.length === 0) applyMedicineStatus({ statusId: "dizzy", sourceId, remainingRounds: 2, activeFromRound: battle.round + 1 });
    }
    if (effect.cleanse === "poison") {
      // Exorcism Pill: poison resistance for the next 1 round.
      applyMedicineStatus({ statusId: "poisonGuard", sourceId, remainingRounds: 2 });
    }
    if (effect.cleanse === "attribute") {
      // Qiankun Pill: after removing stat-type abnormal statuses, adds the qiankun status for 2 rounds.
      applyMedicineStatus({ statusId: "qiankun", sourceId, remainingRounds: 2, special: true });
    }
  }
  if (effect.hp !== undefined || effect.injury !== undefined) {
    const amount = effect.hp === undefined ? 0 : reduceByMedicineDigestion(target, scaled(effect.hp));
    const injuryAmount = effect.injury === undefined ? 0 : scaled(effect.injury);
    const hpBefore = target.hp;
    const injuryBefore = target.injury;
    const heal = applyHeal(battle, collector, actionId, sourceId, target, amount, rules, 0, random, injuryAmount);
    // A blocked, reversed or redirected heal did not restore the intended recipient.
    const restoredHp = heal.restoredAmount > 0 && target.hp > hpBefore;
    if (restoredHp || target.injury < injuryBefore) applied = true;
    if (effect.tier === 3 && itemId !== "golden_wound_medicine"
      && effect.hp !== undefined && effect.injury === undefined && effect.mp === undefined && restoredHp) {
      recordMedicineUse(battle, collector, actionId, sourceId, target);
    }
  }
  if (effect.mp !== undefined) {
    // MP restore only takes the Lingdan Miaoyao bonus (native story skill description: increases HP and MP restore effects).
    const manaChange = target.restoreMp(Math.floor(itemAmount(effect.mp, quality, target.level) * (BASIS_POINTS + lingdanBps) / BASIS_POINTS));
    if (manaChange.after > manaChange.before) {
      applied = true;
      collector.emit({
        type: "ManaRestored",
        actionId,
        sourceId,
        targetId: target.id,
        itemId,
        amount: manaChange.after - manaChange.before,
        mpBefore: manaChange.before,
        mpAfter: manaChange.after,
      });
    }
  }
  return applied;
}

/** Called only after the primary effect succeeded, including for revives resolved at round end. */
export function commitConsumable(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  selected: SelectedConsumable,
  target: BattleUnit,
  rules: CombatRulesConfig,
  random: RandomSource,
): void {
  const { owner, actor: source, item, slot, itemSlot } = selected;
  const sourceId = source.id;
  const effect = item.combatEffect;
  // Medicine Spirit pays for a successful tier-3 use by the hero or its pet.
  const ownerId = source instanceof SummonUnit ? source.summonOwnerId : source.id;
  const spiritHolder = ownerId === undefined ? undefined : battle.findUnit(ownerId);
  const spirit = effect?.kind === "medicine" && effect.tier === 3
    ? spiritHolder?.removeStatuses(status => status.statusId === "lingyueMedicineSpirit") ?? [] : [];
  if (spiritHolder && spirit.length > 0) emitStatusRemovals(collector, actionId, sourceId, spiritHolder.id, spirit);
  const consumed = spirit.length > 0 ? { remainingQuantity: slot.quantity } : owner.consumeConsumable(itemSlot);
  if (!consumed) throw new Error("Resolved item is no longer available in the selected slot");
  collector.emit({
    type: "ConsumableUsed", actionId, actorId: sourceId, itemId: item.id, slotIndex: itemSlot,
    ...(slot.quality === undefined ? {} : { quality: slot.quality }),
    remainingQuantity: consumed.remainingQuantity, consumablesUsed: owner.consumablesUsed,
    ...(spirit.length === 0 ? {} : { free: true }),
  });
  if (effect?.kind !== "medicine") return;
  const gourdId = source instanceof SummonUnit ? `${source.side}:${source.toState().collectionSummonId ?? source.id}` : "";
  if (source instanceof SummonUnit
    && source.hasSummonSkill("gourd-immortal-art") && (battle.gourdMedicineUses[gourdId] ?? 0) < SUMMON_SKILL.gourdMedicineTriggerLimit) {
    battle.gourdMedicineUses[gourdId] = (battle.gourdMedicineUses[gourdId] ?? 0) + 1;
    const amountBps = (source.baseStats.summonAgilityPoints ?? 0) < source.level * SUMMON_SKILL.pointsPerLevel
      ? SUMMON_SKILL.gourdMedicineReductionBps / 2 : SUMMON_SKILL.gourdMedicineReductionBps;
    const status = source.applyStatus({ kind: "status", statusId: "damageReduction", remainingRounds: 1,
      damageKind: "physical", amountBps }, sourceId, false, false, "gourd-immortal-art");
    collector.emit({ type: "StatusApplied", actionId, sourceId, targetId: sourceId,
      statusId: status.statusId, sourceSkillId: status.sourceSkillId, remainingRounds: 1, amount: amountBps, damageKind: "physical" });
  }
  // Medicine Aroma absorption: the medicine user also restores a small amount of HP.
  const selfHealBps = equipmentPassivesOf(source).consumableSelfHealBps ?? 0;
  if (!effect.revive && (effect.hp || effect.injury) && selfHealBps > 0 && source !== target && source.isActive()) {
    applyHeal(
      battle,
      collector,
      actionId,
      sourceId,
      source,
      Math.floor(source.baseStats.maxHp * selfHealBps / BASIS_POINTS),
      rules,
      0,
      random,
    );
  }
  if (effect.tier === 3 && source.hasSummonSkill("furnace-mastery")) {
    // The speed decay curve is not published natively; WEGO setting: level x 2 is the full-effect speed cap, decaying proportionally beyond it.
    const speedFactor = Math.min(1, source.level * 2 / Math.max(1, source.effectiveStats().speed));
    const amount = Math.floor(source.level * 2 * speedFactor * (source.hasSummonSkill("sluggish") ? 1.5 : 1));
    const allies = battle.unitsOn(source.side).filter(unit => unit.id !== sourceId && unit.isActive())
      .sort((a, b) => a.hp / Math.max(1, a.baseStats.maxHp) - b.hp / Math.max(1, b.baseStats.maxHp) || a.id.localeCompare(b.id));
    for (const ally of allies.slice(0, 3)) applyHeal(battle, collector, actionId, sourceId, ally, amount, rules, 0, random);
  }
}
/**
 * Story skill Lingdan Miaoyao (native skill 5002): +5% medicine restore per level. WEGO has no story skills, so every hero counts as max level 5
 * (the native script does not state the max level; 5 is a WEGO setting).
 */
export const LINGDAN_MIAOYAO_BPS = 5 * 500;
/** Native lower bound of the medicine multiplier: however low the summed bonuses, potency stays at least 20%. */
const MIN_MEDICINE_RATIO_BPS = 2_000;
/** Medicine resistance: effects of medicine and divine skill healing received drop by 30% (not published natively; WEGO setting). */
const MEDICINE_DIGESTION_HEALING_REDUCTION_BPS = 3_000;
/** Duration of medicine resistance in rounds (not published natively; WEGO setting). */
const MEDICINE_DIGESTION_ROUNDS = 2;
/** Wine resistance reduces the rage of the next drink: 20% with 2 rounds left, 15% with 1 round left. */
const WINE_RESISTANCE_REDUCTION_BPS: Record<number, number> = { 2: 2_000, 1: 1_500 };
/** Wine resistance marker lasts 3 rounds: drink this round, 2 left next round, 1 the round after, then gone. */
const WINE_RESISTANCE_ROUNDS = 3;
/** Shedan wine defense down lasts until the battle ends. */
const WINE_DEFENSE_DOWN_ROUNDS = 999;

/** Records one qualifying medicine or Ganlin heal received by the target; 2 in the same round or 3 across two rounds causes medicine resistance. */
export function recordMedicineUse(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  target: BattleUnit,
): void {
  const rounds = (battle.medicineUseRounds[target.id] ??= []);
  const before = target.hasStatus("medicineDigestion");
  rounds.push(battle.round);
  const thisRound = rounds.filter((round) => round === battle.round).length;
  const twoRounds = rounds.filter((round) => round >= battle.round - 1).length;
  if (before || (thisRound < 2 && twoRounds < 3)) {
    return;
  }
  target.applyStatusInstance({ statusId: "medicineDigestion", sourceId, remainingRounds: MEDICINE_DIGESTION_ROUNDS });
  collector.emit({
    type: "StatusApplied", actionId, sourceId, targetId: target.id,
    statusId: "medicineDigestion", remainingRounds: MEDICINE_DIGESTION_ROUNDS,
  });
}

export function reduceByMedicineDigestion(target: BattleUnit, amount: number): number {
  return target.hasStatus("medicineDigestion")
    ? Math.floor(amount * (BASIS_POINTS - MEDICINE_DIGESTION_HEALING_REDUCTION_BPS) / BASIS_POINTS)
    : amount;
}

import { treasureWine } from "./treasures";
import { itemAmount, type InventoryItemDefinition } from "../inventory";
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
  effect: Extract<InventoryItemDefinition["combatEffect"] & object, { kind: "wine" }>,
  quality: number | undefined,
  random: RandomSource,
): void {
  const drinker = battle.findUnit(sourceId);
  if (!drinker || !drinker.isActive()) return;

  treasureWine(battle, collector, actionId, drinker, random);
  const resistance = drinker.statuses.find((status) => status.statusId === "wineResistance");
  const reductionBps = resistance === undefined ? 0 : WINE_RESISTANCE_REDUCTION_BPS[resistance.remainingRounds] ?? 0;
  const baseRage = itemAmount(effect.rage, quality);
  // The hero trait wine bonus multiplies with the wine resistance reduction.
  const traitWineBps = traitOf(drinker).wineRageBps ?? 0;
  gainRage(collector, drinker, sourceId, Math.floor(
    Math.floor(baseRage * (BASIS_POINTS + traitWineBps) / BASIS_POINTS) * (BASIS_POINTS - reductionBps) / BASIS_POINTS,
  ), actionId);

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
}

export function applyConsumableEffect(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  sourceId: UnitId,
  itemId: string,
  item: Pick<InventoryItemDefinition, "combatEffect">,
  quality: number | undefined,
  targets: BattleUnit[],
  rules: CombatRulesConfig,
  random: RandomSource,
): void {
  const effect = item.combatEffect;
  if (!effect) {
    return;
  }
  if (effect.kind === "wine") {
    applyWine(battle, collector, actionId, sourceId, effect, quality, random);
    return;
  }

  if (effect.kind === "hidden-weapon") {
    for (const target of targets) applyDamage(battle, collector, {
      actionId, sourceId, targetId: target.id, abilityId: "useItem", damageKind: "direct", basePower: effect.baseDamage,
    }, random, rules);
    return;
  }

  const source = battle.findUnit(sourceId);
  const sourcePassives = source ? equipmentPassivesOf(source) : {};
  const gourdId = source instanceof SummonUnit ? `${source.side}:${source.toState().collectionSummonId ?? source.id}` : "";
  if (effect.kind === "medicine" && source instanceof SummonUnit
    && source.hasSummonSkill("gourd-immortal-art") && (battle.gourdMedicineUses[gourdId] ?? 0) < SUMMON_SKILL.gourdMedicineTriggerLimit) {
    battle.gourdMedicineUses[gourdId] = (battle.gourdMedicineUses[gourdId] ?? 0) + 1;
    const amountBps = (source.baseStats.summonAgilityPoints ?? 0) < source.level * SUMMON_SKILL.pointsPerLevel
      ? SUMMON_SKILL.gourdMedicineReductionBps / 2 : SUMMON_SKILL.gourdMedicineReductionBps;
    const status = source.applyStatus({ kind: "status", statusId: "damageReduction", remainingRounds: 1,
      damageKind: "physical", amountBps }, sourceId, false, false, "gourd-immortal-art");
    collector.emit({ type: "StatusApplied", actionId, sourceId, targetId: sourceId,
      statusId: status.statusId, sourceSkillId: status.sourceSkillId, remainingRounds: 1, amount: amountBps, damageKind: "physical" });
  }
  // Lingdan Miaoyao: the hero using medicine counts as max level, and medicine given to self or others is amplified by it.
  const lingdanBps = source instanceof HeroUnit ? LINGDAN_MIAOYAO_BPS : 0;
  for (const target of targets) {
    if (effect.kind === "medicine") {
      // Revival medicine works only on downed targets; other medicines only on targets still on the field.
      if ((effect.revive !== undefined) !== (target.condition === "downed")) {
        continue;
      }
      // Native algorithm: potency is first multiplied by max(20%, 100% + feeder bonus + receiver bonus), then HP decays by medicine resistance; injury does not decay.
      // Feeder bonuses are Lingdan Miaoyao, Apothecary and hero traits; the receiver bonus is Medicine King; all apply only to consumables.
      const targetPassives = equipmentPassivesOf(target);
      const ratioBps = Math.max(MIN_MEDICINE_RATIO_BPS, BASIS_POINTS + lingdanBps
        + (sourcePassives.consumableHealingOutBps ?? 0)
        + (targetPassives.consumableHealingInBps ?? 0)
        + (source === undefined ? 0 : traitOf(source).medicineBps ?? 0));
      const scaled = (amount: NonNullable<typeof effect.hp>): number =>
        Math.floor(itemAmount(amount, quality, target.level) * ratioBps / BASIS_POINTS);
      if (effect.revive !== undefined) {
        applyRevive(battle, collector, actionId, sourceId, target, {
          kind: "revive",
          hpAmount: effect.hp === undefined ? 1 : scaled(effect.hp),
          ...(effect.injury === undefined ? {} : { injuryAmount: scaled(effect.injury) }),
        }, random, rules);
        continue;
      }
      if (effect.cleanse !== undefined) {
        const cleansed = medicineCleanseStatusIds(effect.cleanse);
        const removed = target.removeStatuses((status) => cleansed.has(status.statusId)
          && (effect.cleanse === "alcohol" || statusIsDispellable(status) || status.sourceSkillId?.startsWith("formation_skill_") === true));
        emitStatusRemovals(collector, actionId, sourceId, target.id, removed, "dispel");
        const applyMedicineStatus = (status: StatusInstance): void => {
          target.applyStatusInstance(status);
          collector.emit({ type: "StatusApplied", actionId, sourceId, targetId: target.id, statusId: status.statusId, remainingRounds: status.remainingRounds });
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
          target.applyStatusInstance({ statusId: "qiankun", sourceId, remainingRounds: 2, special: true });
          collector.emit({ type: "StatusApplied", actionId, sourceId, targetId: target.id, statusId: "qiankun", remainingRounds: 2 });
        }
      }
      let restoredHp = 0;
      if (effect.hp !== undefined || effect.injury !== undefined) {
        const amount = effect.hp === undefined ? 0 : reduceByMedicineDigestion(target, scaled(effect.hp));
        const injuryAmount = effect.injury === undefined ? 0 : scaled(effect.injury);
        restoredHp = applyHeal(battle, collector, actionId, sourceId, target, amount, rules, 0, random, injuryAmount).restoredAmount;
        // Medicine Aroma absorption: the medicine user also restores a small amount of HP.
        const selfHealBps = sourcePassives.consumableSelfHealBps ?? 0;
        if (selfHealBps > 0 && source !== undefined && source.id !== target.id && source.isActive()) {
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
      }
      if (effect.mp !== undefined) {
        const manaBefore = target.mp;
        // MP restore only takes the Lingdan Miaoyao bonus (native story skill description: increases HP and MP restore effects).
        const manaChange = target.restoreMp(Math.floor(itemAmount(effect.mp, quality, target.level) * (BASIS_POINTS + lingdanBps) / BASIS_POINTS));
        if (manaChange.after !== manaBefore) {
          collector.emit({
            type: "ManaRestored",
            actionId,
            sourceId,
            targetId: target.id,
            itemId,
            amount: manaChange.after - manaBefore,
            mpBefore: manaBefore,
            mpAfter: manaChange.after,
          });
        }
      }
      if (effect.tier === 3 && itemId !== "golden_wound_medicine"
        && effect.hp !== undefined && effect.injury === undefined && effect.mp === undefined && restoredHp > 0) {
        // Only tier-3 pure HP medicines trigger medicine resistance; tier-2 medicines, MP medicines, medicines with injury and Jinchuang medicine do not count.
        recordMedicineUse(battle, collector, actionId, sourceId, target);
      }
      continue;
    }

  }
  if (effect.kind === "medicine" && effect.tier === 3 && source?.hasSummonSkill("furnace-mastery")) {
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

import type { EquipmentDefinition } from "./build";
import { AFFIX_COUNT_POOL } from "./equipment-affixes";
import type { EquipmentAffix, EquipmentAffixGrade, EquipmentAffixId } from "./equipment-affixes";
import {
  assertProbabilityBps,
  assertWeightedOptions,
  chooseWeighted,
  PROBABILITY_BPS,
  rollChance,
  type ProbabilityBps,
  type Uint32Source,
  type WeightedOption,
} from "./probability";

export const MAX_RAGE_ABILITIES_PER_EQUIPMENT = 1;

export interface EquipmentForgeProfile {
  rageAbilityChanceBps: ProbabilityBps;
  firstPassiveChanceBps: ProbabilityBps;
  secondPassiveChanceBps: ProbabilityBps;
  /** The third passive chance; later passives decay from it while unused candidates remain, and the first failure stops. */
  thirdPassiveChanceBps: ProbabilityBps;
  /** Factor multiplied for each passive from the third on: passive k = passive 3 x (factor)^(k-3), k >= 3. */
  laterPassiveDecayBps: ProbabilityBps;
  /** Chance of an affix (blue text). */
  affixChanceBps: ProbabilityBps;
}

/** At most one charm per forge: the passive charm guarantees the first divine power, and the divine skill charm guarantees a divine skill and folds the divine skill chance into the first divine power. */
export type EquipmentForgeCharm = "passive" | "rageAbility";

/** A divine power rolled separately on each forge; once drawn it also counts toward the divine power count, and conflicting entries are excluded by the conflict table. */
export interface IndependentPassive {
  value: string;
  chanceBps: ProbabilityBps;
}

export interface EquipmentForgeRequest {
  baseEquipment: EquipmentDefinition;
  charm?: EquipmentForgeCharm;
  profile: EquipmentForgeProfile;
  passivePool: readonly WeightedOption<string>[];
  independentPassives?: readonly IndependentPassive[];
  /** After the divine power of a key is drawn, the divine powers in its value no longer take part in later draws. */
  passiveConflicts?: Readonly<Record<string, readonly string[]>>;
  rageAbilityPool: readonly WeightedOption<string>[];
  affixGradePool: readonly WeightedOption<EquipmentAffixGrade>[];
  affixPool: readonly WeightedOption<EquipmentAffixId>[];
}

export type EquipmentForgeTrace =
  | {
      type: "ChanceRolled";
      checkId: "forge.rage-ability" | `forge.passive-${number}` | `forge.independent-${string}` | "forge.affix";
      probabilityBps: ProbabilityBps;
      rollBps: number;
      success: boolean;
    }
  | {
      type: "OptionSelected";
      checkId: "forge.rage-ability" | `forge.passive-${number}`
        | "forge.affix-grade" | "forge.affix-id" | "forge.affix-count";
      selectedId: string;
      roll: number;
      totalWeight: number;
    };

export interface EquipmentForgeResult {
  equipment: EquipmentDefinition;
  trace: EquipmentForgeTrace[];
}

/**
 * Creates one item from supplied, replayable RNG draws. The forge deliberately
 * owns only special-effect rolling; its caller supplies the already-generated
 * base item stats and any level/slot restrictions.
 */
export function forgeEquipment(
  request: EquipmentForgeRequest,
  source: Uint32Source,
): EquipmentForgeResult {
  assertBlankBaseEquipment(request.baseEquipment);
  validateProfile(request.profile);
  validatePool("被动", request.passivePool, request.profile.firstPassiveChanceBps > 0);
  validatePool("怒气技能", request.rageAbilityPool, request.profile.rageAbilityChanceBps > 0);
  validatePool("词条", request.affixPool, request.profile.affixChanceBps > 0);
  if (request.profile.affixChanceBps > 0) {
    assertWeightedOptions(request.affixGradePool);
  }

  const trace: EquipmentForgeTrace[] = [];
  const passiveIds: string[] = [];
  let rageAbilityId: string | undefined;

  const charm = request.charm;
  if (charm === "passive" && request.passivePool.length === 0) throw new Error("该部位没有可供神通符使用的被动。");
  if (charm === "rageAbility" && request.rageAbilityPool.length === 0) throw new Error("没有可供怒气符使用的怒气技能。");

  let rageSuccess = charm === "rageAbility";
  if (!rageSuccess) {
    const rageRoll = rollChance(source, request.profile.rageAbilityChanceBps);
    trace.push({ type: "ChanceRolled", checkId: "forge.rage-ability", ...rageRoll });
    rageSuccess = rageRoll.success;
  }
  if (rageSuccess) {
    const choice = chooseWeighted(source, request.rageAbilityPool);
    rageAbilityId = choice.value;
    trace.push({
      type: "OptionSelected",
      checkId: "forge.rage-ability",
      selectedId: choice.value,
      roll: choice.roll,
      totalWeight: choice.totalWeight,
    });
  }

  let firstPassiveSuccess = charm === "passive";
  if (!firstPassiveSuccess) {
    const firstPassiveChanceBps = charm === "rageAbility"
      ? Math.min(PROBABILITY_BPS, request.profile.firstPassiveChanceBps + request.profile.rageAbilityChanceBps)
      : request.profile.firstPassiveChanceBps;
    const firstPassiveRoll = rollChance(source, firstPassiveChanceBps);
    trace.push({ type: "ChanceRolled", checkId: "forge.passive-1", ...firstPassiveRoll });
    firstPassiveSuccess = firstPassiveRoll.success;
  }
  if (firstPassiveSuccess) {
    const choice = chooseWeighted(source, request.passivePool);
    passiveIds.push(choice.value);
    trace.push({
      type: "OptionSelected",
      checkId: "forge.passive-1",
      selectedId: choice.value,
      roll: choice.roll,
      totalWeight: choice.totalWeight,
    });
  }

  let remainingPassives = remainingPassivePool(request, passiveIds);
  if (passiveIds.length === 1 && remainingPassives.length > 0) {
    const secondPassiveRoll = rollChance(source, request.profile.secondPassiveChanceBps);
    trace.push({ type: "ChanceRolled", checkId: "forge.passive-2", ...secondPassiveRoll });
    if (secondPassiveRoll.success) {
      const choice = chooseWeighted(source, remainingPassives);
      passiveIds.push(choice.value);
      trace.push({
        type: "OptionSelected",
        checkId: "forge.passive-2",
        selectedId: choice.value,
        roll: choice.roll,
        totalWeight: choice.totalWeight,
      });
    }
  }

  remainingPassives = remainingPassivePool(request, passiveIds);
  while (passiveIds.length >= 2 && remainingPassives.length > 0) {
    const checkId = `forge.passive-${passiveIds.length + 1}` as const;
    const laterPassiveRoll = rollChance(source, laterPassiveChanceBps(request.profile, passiveIds.length + 1));
    trace.push({ type: "ChanceRolled", checkId, ...laterPassiveRoll });
    if (!laterPassiveRoll.success) break;
    const choice = chooseWeighted(source, remainingPassives);
    passiveIds.push(choice.value);
    trace.push({
      type: "OptionSelected",
      checkId,
      selectedId: choice.value,
      roll: choice.roll,
      totalWeight: choice.totalWeight,
    });
    remainingPassives = remainingPassivePool(request, passiveIds);
  }

  // Separately rolled divine powers each roll once after the candidate pool; ones that conflict with or duplicate existing divine powers are skipped.
  for (const passive of request.independentPassives ?? []) {
    const blocked = passiveIds.some(id => id === passive.value || (request.passiveConflicts?.[id] ?? []).includes(passive.value));
    if (blocked) continue;
    const roll = rollChance(source, passive.chanceBps);
    trace.push({ type: "ChanceRolled", checkId: `forge.independent-${passive.value}`, ...roll });
    if (roll.success) passiveIds.push(passive.value);
  }

  // Affixes (blue text) are rolled after red text: first whether one appears, then its tier, then its kind.
  let affix: EquipmentAffix | undefined;
  const affixRoll = rollChance(source, request.profile.affixChanceBps);
  trace.push({ type: "ChanceRolled", checkId: "forge.affix", ...affixRoll });
  if (affixRoll.success) {
    const grade = chooseWeighted(source, request.affixGradePool);
    trace.push({
      type: "OptionSelected",
      checkId: "forge.affix-grade",
      selectedId: String(grade.value),
      roll: grade.roll,
      totalWeight: grade.totalWeight,
    });
    const id = chooseWeighted(source, request.affixPool);
    trace.push({
      type: "OptionSelected",
      checkId: "forge.affix-id",
      selectedId: id.value,
      roll: id.roll,
      totalWeight: id.totalWeight,
    });
    const count = chooseWeighted(source, AFFIX_COUNT_POOL);
    trace.push({ type: "OptionSelected", checkId: "forge.affix-count", selectedId: String(count.value), roll: count.roll, totalWeight: count.totalWeight });
    affix = { id: id.value, grade: grade.value, starStoneLevel: 0, extraLines: [] };
    for (let index = 1; index < count.value; index++) {
      const nextGrade = chooseWeighted(source, request.affixGradePool);
      const nextId = chooseWeighted(source, request.affixPool);
      affix.extraLines!.push({ id: nextId.value, grade: nextGrade.value });
      trace.push({ type: "OptionSelected", checkId: "forge.affix-grade", selectedId: String(nextGrade.value), roll: nextGrade.roll, totalWeight: nextGrade.totalWeight });
      trace.push({ type: "OptionSelected", checkId: "forge.affix-id", selectedId: nextId.value, roll: nextId.roll, totalWeight: nextId.totalWeight });
    }
  }

  return {
    equipment: {
      ...request.baseEquipment,
      statModifiers: { ...request.baseEquipment.statModifiers },
      passiveIds,
      rageAbilityId,
      ...(affix === undefined ? {} : { affix }),
    },
    trace,
  };
}

function remainingPassivePool(request: EquipmentForgeRequest, chosen: readonly string[]): WeightedOption<string>[] {
  const blocked = new Set(chosen.flatMap((id) => [id, ...(request.passiveConflicts?.[id] ?? [])]));
  return request.passivePool.filter((option) => !blocked.has(option.value));
}

/** Chance of divine power k (k >= 3): decreases geometrically by a fixed factor from the third on, rounded down to basis points. */
export function laterPassiveChanceBps(profile: EquipmentForgeProfile, passiveNumber: number): ProbabilityBps {
  const decay = profile.laterPassiveDecayBps / PROBABILITY_BPS;
  return Math.floor(profile.thirdPassiveChanceBps * decay ** (passiveNumber - 3));
}

function validateProfile(profile: EquipmentForgeProfile): void {
  assertProbabilityBps(profile.rageAbilityChanceBps);
  assertProbabilityBps(profile.firstPassiveChanceBps);
  assertProbabilityBps(profile.secondPassiveChanceBps);
  assertProbabilityBps(profile.thirdPassiveChanceBps);
  assertProbabilityBps(profile.laterPassiveDecayBps);
  assertProbabilityBps(profile.affixChanceBps);
}

function validatePool(
  label: string,
  pool: readonly WeightedOption<string>[],
  required: boolean,
): void {
  if (pool.length === 0) {
    if (required) {
      throw new Error(`装备锻造的${label}概率大于零时必须提供${label}池。`);
    }
    return;
  }

  assertWeightedOptions(pool);
  if (new Set(pool.map((option) => option.value)).size !== pool.length) {
    throw new Error(`装备锻造的${label}池不能包含重复 ID。`);
  }
}

function assertBlankBaseEquipment(equipment: EquipmentDefinition): void {
  if ((equipment.passiveIds?.length ?? 0) > 0 || equipment.rageAbilityId !== undefined || equipment.affix !== undefined) {
    throw new Error("装备锻造要求物品尚无被动、怒气技能或词条。");
  }
}

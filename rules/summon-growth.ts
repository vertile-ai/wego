import { drawUniformInt, type Uint32Source } from "../battle/probability";

/**
 * Summon growth: every battle-level band has five fixed values (green, blue, orange, purple and red heart), grades 1 to 5.
 * Bands from 65 up use CLASSIC_GROWTH_TIERS. Lower bands are a linear placeholder that has not been calibrated.
 * Breeding can exceed the red heart of a band but never `SUMMON_GROWTH_CAP`.
 */
export const SUMMON_GROWTH_CAP = 1.3;
/** The cap before it was lowered; growth stored under the old cap is scaled by 1.3 / 1.5. */
const PREVIOUS_SUMMON_GROWTH_CAP = 1.5;
export const SUMMON_GROWTH_TOP_LEVEL = 145;
const BOTTOM_MIDDLE_GROWTH = 0.9;
const TIER_RATIOS = [0.98, 0.99, 1, 1.01, 1.02] as const;
/**
 * Bands from 65 up, green to red. Observed in the reference games; the 115 and 125 red heart (1.269) is a direct
 * observation. The complete table has not been confirmed by an official source.
 */
const CLASSIC_GROWTH_TIERS: Readonly<Record<number, readonly [number, number, number, number, number]>> = {
  65: [1.185, 1.197, 1.210, 1.222, 1.234],
  75: [1.195, 1.207, 1.220, 1.232, 1.244],
  85: [1.205, 1.217, 1.230, 1.242, 1.254],
  95: [1.215, 1.227, 1.240, 1.252, 1.264],
  105: [1.215, 1.227, 1.240, 1.252, 1.264],
  115: [1.220, 1.232, 1.245, 1.257, 1.269],
  125: [1.220, 1.232, 1.245, 1.257, 1.269],
  135: [1.229, 1.242, 1.255, 1.267, 1.280],
  145: [1.234, 1.247, 1.260, 1.272, 1.285],
};

/** Growth as stored: three decimals, capped. */
export function clampSummonGrowth(growth: number): number {
  return Math.min(SUMMON_GROWTH_CAP, Math.round(growth * 1_000) / 1_000);
}

/** Scales growth from the previous cap to the current one, then caps it. */
export function scaleSummonGrowthFromPrevious(growth: number): number {
  return clampSummonGrowth(growth * SUMMON_GROWTH_CAP / PREVIOUS_SUMMON_GROWTH_CAP);
}

/** The band of a battle level: 0, 5, 15, 25 ... 145. */
export function summonGrowthBandLevel(battleLevel: number): number {
  if (battleLevel <= 0) return 0;
  return Math.min(SUMMON_GROWTH_TOP_LEVEL, 5 + 10 * Math.ceil((battleLevel - 5) / 10));
}

/** Placeholder below 65: the middle value rises linearly from 0.90 at level 0, on a line where red reaches the cap at 145. */
function linearGrowthTiers(band: number): number[] {
  const topMiddle = SUMMON_GROWTH_CAP / TIER_RATIOS[TIER_RATIOS.length - 1]!;
  const middle = BOTTOM_MIDDLE_GROWTH
    + (topMiddle - BOTTOM_MIDDLE_GROWTH) * band / SUMMON_GROWTH_TOP_LEVEL;
  return TIER_RATIOS.map(ratio => Math.floor(middle * ratio * 1_000 + 1e-6) / 1_000);
}

/** The five growth values of a battle level, lowest first. */
export function summonGrowthTiers(battleLevel: number): number[] {
  const band = summonGrowthBandLevel(battleLevel);
  const classic = CLASSIC_GROWTH_TIERS[band];
  if (classic) return [...classic];
  return linearGrowthTiers(band);
}

/** Grade 1 to 5: the highest tier reached. Below green counts as 1, above red as 5. */
export function summonGrowthGradeOf(growth: number, battleLevel: number): number {
  const tiers = summonGrowthTiers(battleLevel);
  let grade = 1;
  tiers.forEach((value, index) => { if (growth >= value - 1e-9) grade = index + 1; });
  return grade;
}

/** Washing and capturing: each of the five tiers has a 20% chance. */
export function rollSummonGrowth(source: Uint32Source, battleLevel: number): number {
  const tiers = summonGrowthTiers(battleLevel);
  return tiers[drawUniformInt(source, tiers.length)]!;
}

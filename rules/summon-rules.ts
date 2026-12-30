import { BASIS_POINTS } from "../battle/rolls";

export interface SummonAptitudes {
  attack: number;
  defense: number;
  speed: number;
  magic?: number;
  health?: number;
}

/** Order used by every aptitude list and report shown to players. */
export const SUMMON_APTITUDE_ORDER = ["attack", "defense", "health", "magic", "speed"] as const;

/** Minimum and maximum of each aptitude when it is generated, both inclusive. */
export type SummonAptitudeRanges = {
  readonly [Key in keyof SummonAptitudes]-?: readonly [number, number];
};

export interface SummonAttributePoints {
  strength: number;
  constitution: number;
  endurance: number;
  agility: number;
  magic: number;
}

/**
 * Default aptitude: the lowest value in the reference game's summon catalog, normal and variant ranges included.
 * Aptitudes have no global cap. Each species has its own range, and feeding has its own cap.
 */
export const SUMMON_APTITUDE_MIN = 700;
export const SUMMON_INITIAL_ATTRIBUTE = 10;
export const SUMMON_INITIAL_FREE_POINTS = 50;
export const SUMMON_FREE_POINTS_PER_LEVEL = 5;

/** Stored points are freely allocated points; automatic points are derived from level. */
export const DEFAULT_SUMMON_ATTRIBUTE_POINTS: SummonAttributePoints = {
  strength: 0, constitution: 0, endurance: 0, agility: 0, magic: 0,
};

/** Soul fruit limit = 12 + level / 5 + 2. */
export const SOUL_FRUIT_BASE_LIMIT = 12;

export function soulFruitLimitAtLevel(level: number): number {
  return SOUL_FRUIT_BASE_LIMIT + Math.floor(level / 5) + 2;
}

export function summonFreeAttributePointsAtLevel(level: number): number {
  return SUMMON_INITIAL_FREE_POINTS + level * SUMMON_FREE_POINTS_PER_LEVEL;
}

export function summonAttributesAtLevel(
  level: number,
  freePoints: SummonAttributePoints = DEFAULT_SUMMON_ATTRIBUTE_POINTS,
): SummonAttributePoints {
  return {
    strength: SUMMON_INITIAL_ATTRIBUTE + level + freePoints.strength,
    constitution: SUMMON_INITIAL_ATTRIBUTE + level + freePoints.constitution,
    endurance: SUMMON_INITIAL_ATTRIBUTE + level + freePoints.endurance,
    agility: SUMMON_INITIAL_ATTRIBUTE + level + freePoints.agility,
    magic: SUMMON_INITIAL_ATTRIBUTE + level + freePoints.magic,
  };
}

export interface SummonPanelStats {
  hp: number;
  mp: number;
  attack: number;
  defense: number;
  spirit: number;
  speed: number;
  /** Physical hit uses the same effective attack aptitude as physical attack. */
  hit: number;
  /** Physical dodge value = agility + 10 + 12 * level. */
  dodge: number;
}

export type SummonPanelBonuses = Partial<SummonPanelStats>;

export interface SummonPanelFormulaConfig {
  hp: { baseConstant: number; aptitudeLevelCoefficient: number; aptitudeLevelSquaredCoefficient: number; constitutionGrowthMultiplier: number };
  mp: { baseConstant: number; perLevel: number };
  attack: { baseConstant: number; aptitudeLevelCoefficient: number; aptitudeGrowthCoefficient: number; strengthGrowthMultiplier: number };
  defense: { aptitudeLevelCoefficient: number; aptitudeGrowthCoefficient: number; enduranceGrowthMultiplier: number };
  spirit: { aptitudeLevelCoefficient: number; magicWeight: number; strengthWeight: number; constitutionWeight: number; enduranceWeight: number };
  speed: { agilityWeight: number; otherAttributeWeight: number };
}

/**
 * Estimates from historical desktop panels, not confirmed current server formulas.
 * https://sw.17173.com/content/2017-01-26/20170126184503241.shtml
 * https://www.cnblogs.com/dewxin/p/19466102 (screenshots and calculation sheets)
 * The HP sheet uses 0.01008, not the text's 0.0108. It reproduces both worked results.
 * Level-only MP is a separate WEGO setting.
 */
export const DEFAULT_SUMMON_PANEL_FORMULA: SummonPanelFormulaConfig = {
  hp: { baseConstant: 51.1, aptitudeLevelCoefficient: 6.98, aptitudeLevelSquaredCoefficient: 0.01008, constitutionGrowthMultiplier: 5 },
  mp: { baseConstant: 60, perLevel: 24 },
  attack: { baseConstant: 65.5, aptitudeLevelCoefficient: 7 / 3750, aptitudeGrowthCoefficient: 1 / 750, strengthGrowthMultiplier: 1 },
  defense: { aptitudeLevelCoefficient: 1128 / 900, aptitudeGrowthCoefficient: 760 / 900, enduranceGrowthMultiplier: 4 / 3 },
  spirit: { aptitudeLevelCoefficient: 1, magicWeight: 0.7, strengthWeight: 0.4, constitutionWeight: 0.1, enduranceWeight: 0.1 },
  speed: { agilityWeight: 7, otherAttributeWeight: 1 },
};

/** Effective aptitude in thousands, including any adornment already on the snapshot. */
export function summonAptitudeFactor(aptitude: number): number {
  return aptitude / 1_000;
}

export interface SummonPanelInput {
  level: number;
  growth: number;
  aptitudes: SummonAptitudes;
  /** Total attributes, including birth, automatic and freely allocated points. */
  attributePoints: SummonAttributePoints;
  bonuses?: SummonPanelBonuses;
}

/** WEGO settings: physical hit and dodge gained per level. Raised by 10 each together with the sect passives of characters. */
export const SUMMON_PHYSICAL_HIT_PER_LEVEL = 24;
export const SUMMON_PHYSICAL_DODGE_PER_LEVEL = 22;

export function calculateSummonPanel(
  input: SummonPanelInput,
  formula: SummonPanelFormulaConfig = DEFAULT_SUMMON_PANEL_FORMULA,
): SummonPanelStats {
  validatePanelInput(input);
  const { level, growth, attributePoints: points } = input;
  const bonuses = input.bonuses ?? {};
  const aptitude = (key: keyof SummonAptitudes): number => summonAptitudeFactor(input.aptitudes[key] ?? SUMMON_APTITUDE_MIN);
  const raw: SummonPanelStats = {
    hp: formula.hp.baseConstant + level * aptitude("health")
      * (formula.hp.aptitudeLevelCoefficient + level * formula.hp.aptitudeLevelSquaredCoefficient)
      + growth * points.constitution * formula.hp.constitutionGrowthMultiplier,
    mp: formula.mp.baseConstant + level * formula.mp.perLevel,
    attack: formula.attack.baseConstant + level * input.aptitudes.attack
      * (formula.attack.aptitudeLevelCoefficient + growth * formula.attack.aptitudeGrowthCoefficient)
      + growth * points.strength * formula.attack.strengthGrowthMultiplier,
    defense: level * aptitude("defense")
      * (formula.defense.aptitudeLevelCoefficient + growth * formula.defense.aptitudeGrowthCoefficient)
      + growth * points.endurance * formula.defense.enduranceGrowthMultiplier,
    spirit: level * aptitude("magic") * formula.spirit.aptitudeLevelCoefficient + (1 + growth) / 2 * (
      points.magic * formula.spirit.magicWeight + points.strength * formula.spirit.strengthWeight
      + points.constitution * formula.spirit.constitutionWeight + points.endurance * formula.spirit.enduranceWeight
    ),
    speed: (
      points.agility * formula.speed.agilityWeight
      + (points.strength + points.constitution + points.endurance + points.magic) * formula.speed.otherAttributeWeight
    ) * input.aptitudes.speed * (1 + growth) / 20_000,
    hit: points.strength * input.aptitudes.attack * 2 / 1_000 + 30 + level * SUMMON_PHYSICAL_HIT_PER_LEVEL,
    dodge: points.agility + 10 + level * SUMMON_PHYSICAL_DODGE_PER_LEVEL,
  };
  const rounded = (key: keyof SummonPanelStats): number => Math.floor(raw[key] + (bonuses[key] ?? 0));
  return {
    hp: rounded("hp"), mp: rounded("mp"), attack: rounded("attack"),
    defense: rounded("defense"), spirit: rounded("spirit"), speed: rounded("speed"),
    hit: rounded("hit"), dodge: rounded("dodge"),
  };
}

function validatePanelInput(input: SummonPanelInput): void {
  if (!Number.isInteger(input.level) || input.level < 0) throw new Error("召唤兽等级必须是非负整数。");
  if (!Number.isFinite(input.growth) || input.growth <= 0) throw new Error("召唤兽成长必须是正数。");
  for (const [name, value] of Object.entries(input.aptitudes)) {
    if (value !== undefined && (!Number.isFinite(value) || value <= 0)) {
      throw new Error(`召唤兽资质 ${name} 必须是正数。`);
    }
  }
  for (const [name, value] of Object.entries(input.attributePoints)) {
    if (!Number.isInteger(value) || value < 0) throw new Error(`召唤兽属性 ${name} 必须是非负整数。`);
  }
}

export function assertSummonProbabilityBps(value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > BASIS_POINTS) {
    throw new Error(`召唤兽概率必须是 0 到 ${BASIS_POINTS} 基点之间的整数。`);
  }
}

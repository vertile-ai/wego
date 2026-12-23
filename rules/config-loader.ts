import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type { AbilityId, SummonTrait } from "./types";

/** Root directory of the YAML config files */
const CONFIG_ROOT = join(import.meta.dirname, "../config/units");

/** World boss config */
export interface WorldBossConfig {
  displayName: string;
  panlongFloor: number;
  panlongStar: number;
  damageScale: {
    lowBandMaxLevel: number;
    lowBandScaleBps: number;
    defaultScaleBps: number;
  };
}

/** Yijie Taoxing pet archetype config */
export interface YijiePetArchetype {
  role: "physical" | "spell";
  traits: SummonTrait[];
  abilityIds: AbilityId[];
  skillIds: string[];
}

/** Yijie Taoxing config */
export interface YijieConfig {
  tianNames: string[];
  diNames: string[];
  petModels: string[];
  petArchetypes: YijiePetArchetype[];
  reservePerHero: Record<number, number>;
  leaderSuffix: {
    default: string;
    magic: string;
    god: string;
  };
}

/** Zhenmo Weidao config */
export interface ZhenmoStageConfigMonster {
  key: string;
  label: string;
  count?: number;
  sect: string | null;
  path?: string;
  preset: string;
  model: string;
  traits?: string[];
  skills?: Record<string, number>;
}

export interface ZhenmoStageConfig {
  index: number;
  name: string;
  subtitle: string;
  hidden: boolean;
  reward: {
    silver: number;
    experience: number;
  };
  boss: Omit<ZhenmoStageConfigMonster, "count" | "preset">;
  minions: ZhenmoStageConfigMonster[];
  extraMinion?: ZhenmoStageConfigMonster;
}

export interface ZhenmoStage1AI {
  oddRoundAbility: string;
  evenRoundAbilityId: string;
}

export interface ZhenmoStage2AI {
  turn1AbilityId: string;
  turn2to3AbilityId: string;
  turn2to3Threshold: number;
  turn2to3TargetCount: number;
  laterAbilityId: string;
}

export interface ZhenmoStage3AI {
  specialTurnModulo: number;
  specialTurnRemainder: number;
  specialAbilityId: string;
  normalAbilityId: string;
  normalTargetCount: number;
}

export interface ZhenmoStage4AI {
  oddRoundAbilityId: string;
  evenRoundAbilityId: string;
  evenTargetCount: number;
}

export interface ZhenmoStage5AI {
  oddRoundAbilityId: string;
  evenRoundAbilityId: string;
}

export interface ZhenmoStage6AI {
  oddRoundAbilityId: string;
  evenChoice1AbilityId: string;
  evenChoice1TargetCount: number;
  evenChoice2AbilityId: string;
  evenChoiceProbability: number;
}

export interface ZhenmoBossAIConfig {
  stage1: ZhenmoStage1AI;
  stage2: ZhenmoStage2AI;
  stage3: ZhenmoStage3AI;
  stage4: ZhenmoStage4AI;
  stage5: ZhenmoStage5AI;
  stage6: ZhenmoStage6AI;
}

export interface ZhenmoConfig {
  minTier: number;
  maxTier: number;
  hiddenStageTier: number;
  extraMinionTier: number;
  visibleStages: number;
  rewardTierStep: number;
  stageHpStep: number;
  stageStatStep: number;
  monsterSkillLevel: number;
  bossSpellPower: number;
  bossSinglePower: number;
  frontRow: number;
  bossAI: ZhenmoBossAIConfig;
  stages: ZhenmoStageConfig[];
}

/** In-battle summoned unit template config */
export interface SummonedUnitTemplate {
  label?: string;
  labels?: readonly string[];
  baseStats: {
    maxHp: number;
    maxMp: number;
    physicalAttack: number;
    physicalDefense: number;
    magicAttack: number;
    magicDefense: number;
    speed: number;
  };
  ghostReviveHp?: number;
  hasProtectionStatus?: boolean;
  availableOnRound?: "current";
  note?: string;
}

export interface UnderworldCompanion {
  label: string;
  /** Each base stat = owner level x coefficient, rounded down. */
  statsPerLevel: {
    maxHp: number;
    physicalAttack: number;
    physicalDefense: number;
    magicDefense: number;
    speed: number;
  };
  /** Innate skill books; star talents add more on top. */
  skillIds: readonly string[];
}

export interface SummonedTemplatesConfig {
  ninjaHound: SummonedUnitTemplate;
  xiaotianDog: SummonedUnitTemplate;
  swordGuardian: SummonedUnitTemplate;
  swordSpirit: SummonedUnitTemplate;
  underworldCompanions: {
    oxHead: UnderworldCompanion;
    horseFace: UnderworldCompanion;
    note: string;
  };
  mountainSpirit: SummonedUnitTemplate;
}

/** Hero dungeon AI policy parameters */
export interface HeroDungeonPolicyParams {
  commanderInactiveStage: number;
  controllerInactiveStage: number;
  controllerInactivePhase: number;
  underworldPoisonModulo: number;
  underworldPoisonPhase: number;
  king: {
    hpThreshold: number;
  };
  healer: {
    healThreshold: number;
  };
  controller: {
    randomAbilities: string[];
  };
}

/** Hero dungeon seat config */
export interface HeroDungeonSeatConfig {
  id: string;
  name: string;
  referenceName: string;
  policy: string;
  role: "physical" | "spell" | "control" | "support";
  bands?: Record<string, number | string>;
  fragileHpScale?: number;
  ghost?: boolean;
  bandit?: boolean;
  rewrite?: string;
  certainty: string;
}

/** Hero dungeon stage config */
export interface HeroDungeonStageConfig {
  stage: number;
  id: string;
  name: string;
  referenceName: string;
  penQuota: number;
  penHpScale: number;
  exposureDamageBps?: number;
  controller?: string;
  waves: readonly (readonly HeroDungeonSeatConfig[])[];
}

/** Hero dungeon ability effect config */
export interface HeroDungeonAbilityEffectConfig {
  kind: string;
  [key: string]: unknown;
}

/** Hero dungeon ability config */
export interface HeroDungeonAbilityConfig {
  id: string;
  label: string;
  tags: readonly string[];
  mpCost: number;
  targetSide: string;
  maximumTargets: number;
  targetSelection?: string;
  effect: HeroDungeonAbilityEffectConfig;
}

/** Hero dungeon config */
export interface HeroDungeonConfig {
  firstStageTier: number;
  stageCount: number;
  bossSeatIds: readonly string[];
  policyParams: HeroDungeonPolicyParams;
  abilities: Readonly<Record<string, HeroDungeonAbilityConfig>>;
  stages: readonly HeroDungeonStageConfig[];
}

/** Config caches */
let worldBossConfigCache: WorldBossConfig | null = null;
let yijieConfigCache: YijieConfig | null = null;
let zhenmoConfigCache: ZhenmoConfig | null = null;
let summonedTemplatesCache: SummonedTemplatesConfig | null = null;
let heroDungeonConfigCache: HeroDungeonConfig | null = null;

/**
 * Loads and validates a YAML config file
 */
function loadConfig<T>(filename: string, validator: (data: unknown) => T): T {
  const path = join(CONFIG_ROOT, filename);
  try {
    const content = readFileSync(path, "utf-8");
    const data = parse(content);
    return validator(data);
  } catch (error) {
    throw new Error(`加载配置文件 ${filename} 失败: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Validates the world boss config
 */
function validateWorldBossConfig(data: unknown): WorldBossConfig {
  if (typeof data !== "object" || data === null) {
    throw new Error("配置必须是对象");
  }
  const config = data as Record<string, unknown>;
  
  if (typeof config.displayName !== "string") {
    throw new Error("displayName 必须是字符串");
  }
  if (typeof config.panlongFloor !== "number") {
    throw new Error("panlongFloor 必须是数字");
  }
  if (typeof config.panlongStar !== "number") {
    throw new Error("panlongStar 必须是数字");
  }
  if (typeof config.damageScale !== "object" || config.damageScale === null) {
    throw new Error("damageScale 必须是对象");
  }
  
  const damageScale = config.damageScale as Record<string, unknown>;
  if (typeof damageScale.lowBandMaxLevel !== "number") {
    throw new Error("damageScale.lowBandMaxLevel 必须是数字");
  }
  if (typeof damageScale.lowBandScaleBps !== "number") {
    throw new Error("damageScale.lowBandScaleBps 必须是数字");
  }
  if (typeof damageScale.defaultScaleBps !== "number") {
    throw new Error("damageScale.defaultScaleBps 必须是数字");
  }
  
  return {
    displayName: config.displayName,
    panlongFloor: config.panlongFloor,
    panlongStar: config.panlongStar,
    damageScale: {
      lowBandMaxLevel: damageScale.lowBandMaxLevel,
      lowBandScaleBps: damageScale.lowBandScaleBps,
      defaultScaleBps: damageScale.defaultScaleBps,
    },
  };
}

/**
 * Validates the Yijie Taoxing config
 */
function validateYijieConfig(data: unknown): YijieConfig {
  if (typeof data !== "object" || data === null) {
    throw new Error("配置必须是对象");
  }
  const config = data as Record<string, unknown>;
  
  if (!Array.isArray(config.tianNames)) {
    throw new Error("tianNames 必须是数组");
  }
  if (!Array.isArray(config.diNames)) {
    throw new Error("diNames 必须是数组");
  }
  if (!Array.isArray(config.petModels)) {
    throw new Error("petModels 必须是数组");
  }
  if (!Array.isArray(config.petArchetypes)) {
    throw new Error("petArchetypes 必须是数组");
  }
  if (typeof config.reservePerHero !== "object" || config.reservePerHero === null) {
    throw new Error("reservePerHero 必须是对象");
  }
  if (typeof config.leaderSuffix !== "object" || config.leaderSuffix === null) {
    throw new Error("leaderSuffix 必须是对象");
  }
  
  // Validate the petArchetypes structure
  for (const archetype of config.petArchetypes as unknown[]) {
    if (typeof archetype !== "object" || archetype === null) {
      throw new Error("petArchetypes 中的每项必须是对象");
    }
    const a = archetype as Record<string, unknown>;
    if (a.role !== "physical" && a.role !== "spell") {
      throw new Error("petArchetype.role 必须是 'physical' 或 'spell'");
    }
    if (!Array.isArray(a.traits)) {
      throw new Error("petArchetype.traits 必须是数组");
    }
    if (!Array.isArray(a.abilityIds)) {
      throw new Error("petArchetype.abilityIds 必须是数组");
    }
    if (!Array.isArray(a.skillIds)) {
      throw new Error("petArchetype.skillIds 必须是数组");
    }
  }
  
  const leaderSuffix = config.leaderSuffix as Record<string, unknown>;
  if (typeof leaderSuffix.default !== "string") {
    throw new Error("leaderSuffix.default 必须是字符串");
  }
  if (typeof leaderSuffix.magic !== "string") {
    throw new Error("leaderSuffix.magic 必须是字符串");
  }
  if (typeof leaderSuffix.god !== "string") {
    throw new Error("leaderSuffix.god 必须是字符串");
  }
  
  return {
    tianNames: config.tianNames as string[],
    diNames: config.diNames as string[],
    petModels: config.petModels as string[],
    petArchetypes: config.petArchetypes as YijiePetArchetype[],
    reservePerHero: config.reservePerHero as Record<number, number>,
    leaderSuffix: {
      default: leaderSuffix.default,
      magic: leaderSuffix.magic,
      god: leaderSuffix.god,
    },
  };
}

/**
 * Gets the world boss config
 */
export function getWorldBossConfig(): WorldBossConfig {
  if (!worldBossConfigCache) {
    worldBossConfigCache = loadConfig("world-boss.yaml", validateWorldBossConfig);
  }
  return worldBossConfigCache;
}

/**
 * Gets the Yijie Taoxing config
 */
export function getYijieConfig(): YijieConfig {
  if (!yijieConfigCache) {
    yijieConfigCache = loadConfig("yijie.yaml", validateYijieConfig);
  }
  return yijieConfigCache;
}

/**
 * Validates the Zhenmo Weidao config
 */
function validateZhenmoConfig(data: unknown): ZhenmoConfig {
  if (typeof data !== "object" || data === null) {
    throw new Error("配置必须是对象");
  }
  const config = data as Record<string, unknown>;
  
  if (typeof config.minTier !== "number") throw new Error("minTier 必须是数字");
  if (typeof config.maxTier !== "number") throw new Error("maxTier 必须是数字");
  if (typeof config.hiddenStageTier !== "number") throw new Error("hiddenStageTier 必须是数字");
  if (typeof config.extraMinionTier !== "number") throw new Error("extraMinionTier 必须是数字");
  if (typeof config.visibleStages !== "number") throw new Error("visibleStages 必须是数字");
  if (typeof config.rewardTierStep !== "number") throw new Error("rewardTierStep 必须是数字");
  if (typeof config.stageHpStep !== "number") throw new Error("stageHpStep 必须是数字");
  if (typeof config.stageStatStep !== "number") throw new Error("stageStatStep 必须是数字");
  if (typeof config.monsterSkillLevel !== "number") throw new Error("monsterSkillLevel 必须是数字");
  if (typeof config.bossSpellPower !== "number") throw new Error("bossSpellPower 必须是数字");
  if (typeof config.bossSinglePower !== "number") throw new Error("bossSinglePower 必须是数字");
  if (typeof config.frontRow !== "number") throw new Error("frontRow 必须是数字");
  if (typeof config.bossAI !== "object" || config.bossAI === null) throw new Error("bossAI 必须是对象");
  
  const bossAI = config.bossAI as Record<string, unknown>;
  
  // Validate stage1
  if (typeof bossAI.stage1 !== "object" || bossAI.stage1 === null) throw new Error("bossAI.stage1 必须是对象");
  const stage1 = bossAI.stage1 as Record<string, unknown>;
  if (typeof stage1.oddRoundAbility !== "string") throw new Error("bossAI.stage1.oddRoundAbility 必须是字符串");
  if (typeof stage1.evenRoundAbilityId !== "string") throw new Error("bossAI.stage1.evenRoundAbilityId 必须是字符串");
  
  // Validate stage2
  if (typeof bossAI.stage2 !== "object" || bossAI.stage2 === null) throw new Error("bossAI.stage2 必须是对象");
  const stage2 = bossAI.stage2 as Record<string, unknown>;
  if (typeof stage2.turn1AbilityId !== "string") throw new Error("bossAI.stage2.turn1AbilityId 必须是字符串");
  if (typeof stage2.turn2to3AbilityId !== "string") throw new Error("bossAI.stage2.turn2to3AbilityId 必须是字符串");
  if (typeof stage2.turn2to3Threshold !== "number") throw new Error("bossAI.stage2.turn2to3Threshold 必须是数字");
  if (typeof stage2.turn2to3TargetCount !== "number") throw new Error("bossAI.stage2.turn2to3TargetCount 必须是数字");
  if (typeof stage2.laterAbilityId !== "string") throw new Error("bossAI.stage2.laterAbilityId 必须是字符串");
  
  // Validate stage3
  if (typeof bossAI.stage3 !== "object" || bossAI.stage3 === null) throw new Error("bossAI.stage3 必须是对象");
  const stage3 = bossAI.stage3 as Record<string, unknown>;
  if (typeof stage3.specialTurnModulo !== "number") throw new Error("bossAI.stage3.specialTurnModulo 必须是数字");
  if (typeof stage3.specialTurnRemainder !== "number") throw new Error("bossAI.stage3.specialTurnRemainder 必须是数字");
  if (typeof stage3.specialAbilityId !== "string") throw new Error("bossAI.stage3.specialAbilityId 必须是字符串");
  if (typeof stage3.normalAbilityId !== "string") throw new Error("bossAI.stage3.normalAbilityId 必须是字符串");
  if (typeof stage3.normalTargetCount !== "number") throw new Error("bossAI.stage3.normalTargetCount 必须是数字");
  
  // Validate stage4
  if (typeof bossAI.stage4 !== "object" || bossAI.stage4 === null) throw new Error("bossAI.stage4 必须是对象");
  const stage4 = bossAI.stage4 as Record<string, unknown>;
  if (typeof stage4.oddRoundAbilityId !== "string") throw new Error("bossAI.stage4.oddRoundAbilityId 必须是字符串");
  if (typeof stage4.evenRoundAbilityId !== "string") throw new Error("bossAI.stage4.evenRoundAbilityId 必须是字符串");
  if (typeof stage4.evenTargetCount !== "number") throw new Error("bossAI.stage4.evenTargetCount 必须是数字");
  
  // Validate stage5
  if (typeof bossAI.stage5 !== "object" || bossAI.stage5 === null) throw new Error("bossAI.stage5 必须是对象");
  const stage5 = bossAI.stage5 as Record<string, unknown>;
  if (typeof stage5.oddRoundAbilityId !== "string") throw new Error("bossAI.stage5.oddRoundAbilityId 必须是字符串");
  if (typeof stage5.evenRoundAbilityId !== "string") throw new Error("bossAI.stage5.evenRoundAbilityId 必须是字符串");
  
  // Validate stage6
  if (typeof bossAI.stage6 !== "object" || bossAI.stage6 === null) throw new Error("bossAI.stage6 必须是对象");
  const stage6 = bossAI.stage6 as Record<string, unknown>;
  if (typeof stage6.oddRoundAbilityId !== "string") throw new Error("bossAI.stage6.oddRoundAbilityId 必须是字符串");
  if (typeof stage6.evenChoice1AbilityId !== "string") throw new Error("bossAI.stage6.evenChoice1AbilityId 必须是字符串");
  if (typeof stage6.evenChoice1TargetCount !== "number") throw new Error("bossAI.stage6.evenChoice1TargetCount 必须是数字");
  if (typeof stage6.evenChoice2AbilityId !== "string") throw new Error("bossAI.stage6.evenChoice2AbilityId 必须是字符串");
  if (typeof stage6.evenChoiceProbability !== "number") throw new Error("bossAI.stage6.evenChoiceProbability 必须是数字");
  
  if (!Array.isArray(config.stages)) throw new Error("stages 必须是数组");
  
  return config as unknown as ZhenmoConfig;
}

/**
 * Gets the Zhenmo Weidao config
 */
export function getZhenmoConfig(): ZhenmoConfig {
  if (!zhenmoConfigCache) {
    zhenmoConfigCache = loadConfig("zhenmo.yaml", validateZhenmoConfig);
  }
  return zhenmoConfigCache;
}

/**
 * Validates the in-battle summoned unit template config
 */
function validateSummonedTemplates(data: unknown): SummonedTemplatesConfig {
  if (typeof data !== "object" || data === null) {
    throw new Error("配置必须是对象");
  }
  const config = data as Record<string, unknown>;
  
  const required = ["ninjaHound", "xiaotianDog", "swordGuardian", "swordSpirit", "underworldCompanions", "mountainSpirit"];
  for (const key of required) {
    if (!(key in config)) {
      throw new Error(`战中召唤物模板配置缺少 ${key}`);
    }
  }
  
  return config as unknown as SummonedTemplatesConfig;
}

/**
 * Gets the in-battle summoned unit template config
 */
export function getSummonedTemplates(): SummonedTemplatesConfig {
  if (!summonedTemplatesCache) {
    summonedTemplatesCache = loadConfig("summoned-templates.yaml", validateSummonedTemplates);
  }
  return summonedTemplatesCache;
}

/** Panlong Zhenzhu config */
interface PanlongConfig {
  displayName: string;
  floorCount: number;
  minLevel: number;
  maxStar: number;
  starRewardMultipliers: readonly number[];
  bossSoulPacks: readonly number[];
  firstStarTopTier: number;
  topTierStar: number;
  chapterFirstFloorShare: number;
  chapterFloors: Array<Array<[string, string, readonly string[]]>>;
  finalChapterFloors: Array<[string, string]>;
  chapters: Array<{
    index: number;
    theme: string;
    scene: string;
    preferredRole: string;
    minionLabel: string;
    summonLabel: string;
    minions: Array<[string, string]>;
    themeMechanics: readonly string[];
    dodgeBps?: number;
    speedBand?: number;
  }>;
}

function validatePanlongConfig(data: any): PanlongConfig {
  if (!data || typeof data !== "object") throw new Error("Invalid panlong config");
  if (typeof data.displayName !== "string") throw new Error("Missing displayName");
  if (typeof data.floorCount !== "number") throw new Error("Missing floorCount");
  if (!Array.isArray(data.chapters) || data.chapters.length !== 10) {
    throw new Error("Must have exactly 10 chapters");
  }
  if (!Array.isArray(data.chapterFloors) || data.chapterFloors.length !== 9) {
    throw new Error("Must have exactly 9 chapter floor definitions");
  }
  if (!Array.isArray(data.finalChapterFloors) || data.finalChapterFloors.length !== 9) {
    throw new Error("Must have exactly 9 final chapter floors");
  }
  return data as PanlongConfig;
}

let panlongConfigCache: PanlongConfig | null = null;

/**
 * Gets the Panlong Zhenzhu config
 */
export function getPanlongConfig(): PanlongConfig {
  if (!panlongConfigCache) {
    panlongConfigCache = loadConfig("panlong.yaml", validatePanlongConfig);
  }
  return panlongConfigCache;
}

/** Shenmo tower special floor config */
export interface TowerSpecialFloor {
  name: string;
  monsterFamilies: readonly string[];
  monsterFamilyLabel: string;
  mechanicTags: readonly string[];
  referenceFacts: readonly string[];
  unitLabels: readonly string[];
  source: "verified-reference" | "reference-adapted" | "project-authored";
  lineupIndex: number;
}

/** Shenmo tower first appearance record */
export interface TowerFirstAppearance {
  floor: number;
  familyId?: string;
  familyLabel?: string;
  affixIds: readonly string[];
  mechanicTags: readonly string[];
}

/** Shenmo tower summon curriculum */
export interface TowerSummonCurriculum {
  skillIds: readonly string[];
  abilityIds: readonly string[];
  traits: readonly string[];
}

/** Shenmo tower config */
export interface TowerConfig {
  displayName: string;
  floorCount: number;
  minFloor: number;
  bossFloorInterval: number;
  tierInterval: number;
  dailyAttempts: number;
  tiers: Array<{
    maxFloor: number;
    name: string;
    bossLabel: string;
    minionLabel: string;
    boss: readonly [string, string];
    minions: ReadonlyArray<readonly [string, string]>;
  }>;
  lineupVariants: Array<{
    boss: readonly [string, string];
    minions: ReadonlyArray<readonly [string, string]>;
  }>;
  groupMechanicSequences: ReadonlyArray<readonly string[]>;
  summonCurriculum: readonly TowerSummonCurriculum[];
  firstAppearances: readonly TowerFirstAppearance[];
  specialFloors: Readonly<Record<number, TowerSpecialFloor>>;
  mechanicAssignments: Readonly<Record<number, Readonly<Record<number, readonly string[]>>>>;
}

function validateTowerConfig(data: unknown): TowerConfig {
  if (typeof data !== "object" || data === null) {
    throw new Error("配置必须是对象");
  }
  const config = data as Record<string, unknown>;
  
  if (typeof config.displayName !== "string") throw new Error("displayName 必须是字符串");
  if (typeof config.floorCount !== "number") throw new Error("floorCount 必须是数字");
  if (typeof config.minFloor !== "number") throw new Error("minFloor 必须是数字");
  if (typeof config.bossFloorInterval !== "number") throw new Error("bossFloorInterval 必须是数字");
  if (typeof config.tierInterval !== "number") throw new Error("tierInterval 必须是数字");
  if (typeof config.dailyAttempts !== "number") throw new Error("dailyAttempts 必须是数字");
  if (!Array.isArray(config.tiers)) throw new Error("tiers 必须是数组");
  if (!Array.isArray(config.lineupVariants)) throw new Error("lineupVariants 必须是数组");
  if (!Array.isArray(config.groupMechanicSequences)) throw new Error("groupMechanicSequences 必须是数组");
  if (!Array.isArray(config.summonCurriculum)) throw new Error("summonCurriculum 必须是数组");
  if (!Array.isArray(config.firstAppearances)) throw new Error("firstAppearances 必须是数组");
  if (typeof config.specialFloors !== "object" || config.specialFloors === null) {
    throw new Error("specialFloors 必须是对象");
  }
  if (typeof config.mechanicAssignments !== "object" || config.mechanicAssignments === null) {
    throw new Error("mechanicAssignments 必须是对象");
  }
  
  return config as unknown as TowerConfig;
}

let towerConfigCache: TowerConfig | null = null;

/**
 * Gets the Shenmo tower config
 */
export function getTowerConfig(): TowerConfig {
  if (!towerConfigCache) {
    towerConfigCache = loadConfig("tower.yaml", validateTowerConfig);
  }
  return towerConfigCache;
}

/**
 * Validates the hero dungeon config
 */
function validateHeroDungeonConfig(data: unknown): HeroDungeonConfig {
  if (typeof data !== "object" || data === null) {
    throw new Error("配置必须是对象");
  }
  const config = data as Record<string, unknown>;
  
  if (typeof config.firstStageTier !== "number") throw new Error("firstStageTier 必须是数字");
  if (typeof config.stageCount !== "number") throw new Error("stageCount 必须是数字");
  if (!Array.isArray(config.bossSeatIds)) throw new Error("bossSeatIds 必须是数组");
  
  if (typeof config.policyParams !== "object" || config.policyParams === null) {
    throw new Error("policyParams 必须是对象");
  }
  const params = config.policyParams as Record<string, unknown>;
  if (typeof params.commanderInactiveStage !== "number") throw new Error("policyParams.commanderInactiveStage 必须是数字");
  if (typeof params.controllerInactiveStage !== "number") throw new Error("policyParams.controllerInactiveStage 必须是数字");
  if (typeof params.controllerInactivePhase !== "number") throw new Error("policyParams.controllerInactivePhase 必须是数字");
  if (typeof params.underworldPoisonModulo !== "number") throw new Error("policyParams.underworldPoisonModulo 必须是数字");
  if (typeof params.underworldPoisonPhase !== "number") throw new Error("policyParams.underworldPoisonPhase 必须是数字");
  
  if (typeof params.king !== "object" || params.king === null) throw new Error("policyParams.king 必须是对象");
  const king = params.king as Record<string, unknown>;
  if (typeof king.hpThreshold !== "number") throw new Error("policyParams.king.hpThreshold 必须是数字");
  
  if (typeof params.healer !== "object" || params.healer === null) throw new Error("policyParams.healer 必须是对象");
  const healer = params.healer as Record<string, unknown>;
  if (typeof healer.healThreshold !== "number") throw new Error("policyParams.healer.healThreshold 必须是数字");
  
  if (typeof params.controller !== "object" || params.controller === null) throw new Error("policyParams.controller 必须是对象");
  const controller = params.controller as Record<string, unknown>;
  if (!Array.isArray(controller.randomAbilities)) throw new Error("policyParams.controller.randomAbilities 必须是数组");
  
  if (typeof config.abilities !== "object" || config.abilities === null) {
    throw new Error("abilities 必须是对象");
  }
  if (!Array.isArray(config.stages)) throw new Error("stages 必须是数组");
  
  return config as unknown as HeroDungeonConfig;
}

/**
 * Gets the hero dungeon config
 */
export function getHeroDungeonConfig(): HeroDungeonConfig {
  if (!heroDungeonConfigCache) {
    heroDungeonConfigCache = loadConfig("hero-dungeon.yaml", validateHeroDungeonConfig);
  }
  return heroDungeonConfigCache;
}

/** Wild species config (nativeSpecies + mhxySpecies) */
export interface WildSpeciesConfig {
  nativeSpecies: Record<string, unknown>;
  mhxySpecies: Record<string, unknown>;
}

let wildSpeciesConfigCache: WildSpeciesConfig | null = null;

/**
 * Validates the wild species config
 */
function validateWildSpeciesConfig(data: unknown): WildSpeciesConfig {
  if (typeof data !== "object" || data === null) {
    throw new Error("配置必须是对象");
  }
  const config = data as Record<string, unknown>;
  
  if (typeof config.nativeSpecies !== "object" || config.nativeSpecies === null) {
    throw new Error("nativeSpecies 必须是对象");
  }
  if (typeof config.mhxySpecies !== "object" || config.mhxySpecies === null) {
    throw new Error("mhxySpecies 必须是对象");
  }
  
  return config as unknown as WildSpeciesConfig;
}

/**
 * Gets the wild species config
 */
export function getWildSpeciesConfig(): WildSpeciesConfig {
  if (!wildSpeciesConfigCache) {
    wildSpeciesConfigCache = loadConfig("wild-species.yaml", validateWildSpeciesConfig);
  }
  return wildSpeciesConfigCache;
}

/** NPC unit config */
export interface NpcConfig {
  npcCultivationAtMaxLevel: number;
  monsterRage: number;
  adversityAbilityId: string;
  supportUnsealAbilityId: string;
}

let npcConfigCache: NpcConfig | null = null;

/**
 * Validates the NPC config
 */
function validateNpcConfig(data: unknown): NpcConfig {
  if (typeof data !== "object" || data === null) {
    throw new Error("配置必须是对象");
  }
  const config = data as Record<string, unknown>;
  
  if (typeof config.npcCultivationAtMaxLevel !== "number") {
    throw new Error("npcCultivationAtMaxLevel 必须是数字");
  }
  if (typeof config.monsterRage !== "number") {
    throw new Error("monsterRage 必须是数字");
  }
  if (typeof config.adversityAbilityId !== "string") {
    throw new Error("adversityAbilityId 必须是字符串");
  }
  if (typeof config.supportUnsealAbilityId !== "string") {
    throw new Error("supportUnsealAbilityId 必须是字符串");
  }
  
  return config as unknown as NpcConfig;
}

/**
 * Gets the NPC config
 */
export function getNpcConfig(): NpcConfig {
  if (!npcConfigCache) {
    npcConfigCache = loadConfig("npc.yaml", validateNpcConfig);
  }
  return npcConfigCache;
}

/** Encounter config */
export interface EncountersConfig {
  encounterHeroModels: string[];
  encounterSummonModels: string[];
  zodiacChiefDyeColors: Record<string, [number, number, number]>;
}

let encountersConfigCache: EncountersConfig | null = null;

/**
 * Validates the encounter config
 */
function validateEncountersConfig(data: unknown): EncountersConfig {
  if (typeof data !== "object" || data === null) {
    throw new Error("配置必须是对象");
  }
  const config = data as Record<string, unknown>;
  
  if (!Array.isArray(config.encounterHeroModels)) {
    throw new Error("encounterHeroModels 必须是数组");
  }
  if (!Array.isArray(config.encounterSummonModels)) {
    throw new Error("encounterSummonModels 必须是数组");
  }
  if (typeof config.zodiacChiefDyeColors !== "object" || config.zodiacChiefDyeColors === null) {
    throw new Error("zodiacChiefDyeColors 必须是对象");
  }
  
  return config as unknown as EncountersConfig;
}

/**
 * Gets the encounter config
 */
export function getEncountersConfig(): EncountersConfig {
  if (!encountersConfigCache) {
    encountersConfigCache = loadConfig("encounters.yaml", validateEncountersConfig);
  }
  return encountersConfigCache;
}

/**
 * Clears the config caches (mainly for tests)
 */
export function clearConfigCache(): void {
  worldBossConfigCache = null;
  yijieConfigCache = null;
  zhenmoConfigCache = null;
  summonedTemplatesCache = null;
  panlongConfigCache = null;
  towerConfigCache = null;
  heroDungeonConfigCache = null;
  wildSpeciesConfigCache = null;
  npcConfigCache = null;
  encountersConfigCache = null;
}

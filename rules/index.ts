export { formatBattleChannelEvent, formatBattleLog } from "./format-log";
export { planMonsterOrders, planMonsterDecisions } from "./monster-ai";
export type { MonsterDecision } from "./monster-ai";
export { planPlayerDecisions } from "./player-ai";
export type { PlayerDecision } from "./player-ai";
export type { TacticalAiOptions, TacticalOrderDecision } from "./tactical-ai";
export {
  autoAbilityOptionsFor,
  createAutoBattleOrders,
  createDefaultAutoBattleRules,
  mergeAutoBattleOrders,
  normalizeAutoBattleRules,
} from "./auto-battle";
export type { AutoBattleRule, AutoBattleRules } from "./auto-battle";
export { Battle } from "./battle";
export { aiSeedFor, createBattleRandom } from "./battle-random";
export type { BattleSeed } from "./battle-random";
export { deriveBuildStats, heroBaseStatsForLevel, heroStatsForRoleAtLevel, freeAttributePointsAtLevel, FREE_ATTRIBUTE_POINTS_PER_LEVEL } from "./build";
export {
  equipmentCatalog,
  createCatalogEquipment,
  getEquipmentCatalogEntry,
  highestEquipmentTierForLevel,
  highestEquipmentLevelForLevel,
  EQUIPMENT_LEVELS,
  EQUIPMENT_TIERS,
} from "./equipment-catalog";
export type { EquipmentCatalogEntry, EquipmentTier, EquipmentLevelDefinition, EquipmentStatRange } from "./equipment-catalog";
export {
  gemDefinitions,
  gemCap,
  gemDefinition,
  gemItemId,
} from "./equipment-gems";
export type { EquipmentGem, GemDefinition, GemKind } from "./equipment-gems";
export {
  equipmentPassiveList,
  equipmentPassiveRuntime,
  equipmentPassivePanelContribution,
  equipmentPassiveEntries,
  getEquipmentPassive,
  isEquipmentPassiveId,
  passiveFitsSlot,
} from "./equipment-passives";
export type { EquipmentPassiveDefinition, EquipmentPassiveId, EquipmentPassiveRuntime } from "./equipment-passives";
export { rageAbilityDefinitions, rageAbilityIds, rageAbilitySpecs, rageAbilityIdOf, isRageAbilityId } from "./rage-abilities";
export {
  assignEntrySpeedRolls,
  CHARACTER_ABILITY_IDS,
  CHARACTER_IDENTITIES,
  CHARACTER_IDS,
  getCharacterIdentity,
  isCharacterId,
  JINXUAN_STRATEGY_ABILITY_ID,
} from "./character-skills";
export {
  DEFAULT_EQUIPMENT_FORGE_PROFILE,
  passivePoolForSlot,
  rageAbilityPool,
} from "./equipment-forge-pools";
export {
  craftEquipment,
  craftingMaterials,
  equipmentCraftRecipe,
  equipmentForgeProfileForFortune,
} from "./equipment-crafting";
export type { CraftingMaterialDefinition, EquipmentCraftMaterial, EquipmentCraftRecipe } from "./equipment-crafting";
export {
  forgeEquipment,
  MAX_RAGE_ABILITIES_PER_EQUIPMENT,
} from "./forge";
export type { EquipmentForgeProfile, EquipmentForgeRequest, EquipmentForgeResult, EquipmentForgeTrace } from "./forge";
export type {
  AttributeId,
  CharacterBuild,
  EquipmentAttributeBonuses,
  EquipmentAttributeId,
  EquipmentDefinition,
  EquipmentSlot,
} from "./build";
export {
  SUMMON_EQUIPMENT_HIGH_SKILLS,
  SUMMON_EQUIPMENT_ITEM_IDS,
  SUMMON_EQUIPMENT_LOW_SKILLS,
  SUMMON_TALISMAN_REFERENCE_SOURCE,
  assertSummonEquipmentSkill,
  createSummonEquipment,
  isSummonEquipmentSlot,
  isSummonEquipmentTier,
  rollSummonEquipment,
} from "./summon-equipment";
export type {
  RollSummonEquipmentOptions,
  SummonEquipment,
  SummonEquipmentSkill,
  SummonEquipmentSkillKind,
  SummonEquipmentSlot,
  SummonEquipmentStats,
  SummonEquipmentTier,
} from "./summon-equipment";
export { compositionList, compositions, getComposition } from "./compositions";
export type { CompositionId, CompositionMember, CompositionSlot, TeamComposition } from "./compositions";
export { determineBattleOutcome, deriveEffectiveStats, initializeBattleSets, resolveRound } from "./resolve-round";
export type { RandomContext, RandomSource, ResolveRoundOptions } from "./resolve-round";
export {
  calculateDamage,
  calculateHealing,
  calculateSealChance,
  DEFAULT_CRITICAL_MULTIPLIER_BPS,
  DEFAULT_DIVINE_BLESSING_CHANCE_BPS,
  DEFAULT_COMBAT_RULES,
} from "./rules";
export type { CombatRulesConfig } from "./rules";
export {
  getSet,
  getSetEffect,
  getSetEnergyCost,
  getSetEnergyCap,
  getSetEntryEnergy,
  getSetAbilityId,
  isActiveSet,
  getSetTriggerChanceBps,
  setList,
  sets,
  SET_TRIGGER_CHANCE_BPS,
  applyPersistentSetBonus,
  getSetStatBonus,
  isPersistentSet,
  BEAST_GOD_FORM_ROUNDS,
  PERSISTENT_SET_BONUS_BPS,
  WARD_SET_REDUCTION_BPS,
} from "./sets";
export type { SetDefinition, SetEffect, SetKind, SetCategory, SetStatBonus, SetStatSlot } from "./sets";
export { buildEncounterEnemyUnits, buildEncounterSummonEnemyUnits } from "./encounters";
export type { EncounterSquadOptions, EncounterSummonOptions } from "./encounters";
export { buildNpcHero, buildNpcSquad, buildNpcSummon } from "./npc-units";
export type { NpcBuildContext, NpcHeroSpec, NpcRole, NpcSquadSpec, NpcSummonSpec } from "./npc-units";
export { createFiveVFiveScenario } from "./scenario";
export type { FiveVFiveScenarioOptions, ScenarioHeroLoadout, ScenarioSummonLoadout } from "./scenario";
export {
  buildTowerEnemyUnits,
  clampTowerFloor,
  createTowerScenario,
  getTowerTier,
  isTowerBossFloor,
  towerFloorLevel,
  towerFloorTier,
  towerFloorReward,
  TOWER_BOSS_FLOOR_INTERVAL,
  TOWER_DAILY_ATTEMPTS,
  TOWER_FLOOR_COUNT,
  TOWER_MIN_FLOOR,
  TOWER_TIERS,
} from "./tower";
export type { TowerFloorReward, TowerScenario, TowerTierDefinition } from "./tower";
export {
  buildZhenmoEnemyUnits,
  clampZhenmoTier,
  createZhenmoScenario,
  getZhenmoStage,
  isHiddenStageTier,
  unlocksHiddenStage,
  zhenmoMonsterLevel,
  ZHENMO_PRESETS,
  ZHENMO_HIDDEN_STAGE_TIER,
  ZHENMO_MAX_TIER,
  ZHENMO_MIN_TIER,
  zhenmoStageReward,
  ZHENMO_REWARD_TIER_STEP,
  ZHENMO_STAGES,
  ZHENMO_VISIBLE_STAGES,
} from "./zhenmo";
export type { ZhenmoScenario, ZhenmoStageDefinition, ZhenmoStageReward } from "./zhenmo";
export {
  clampPveTier,
  pveMonsterStats,
  pveTierValue,
  pveRoleStats,
  PVE_PRESETS,
  pveHitDodgeLevelRatio,
  PVE_MAX_TIER,
  PVE_MIN_TIER,
  PVE_REFERENCE_LEVEL,
  PVE_SLOW_SPEED,
  PVE_BOSS_HP,
  PVE_TIER_CURVES,
} from "./pve-tier-curves";
export type { PveBand, PveCurveAttribute, PveHpBand, PveMonsterBands, PvePresetId, PveRoleBands, PveSpeedBand, PveTierCurve } from "./pve-tier-curves";
export { createSeededUint32Source } from "./probability";
export type { Uint32Source } from "./probability";
export {
  canUnitFlee,
  lowHpFleeChanceBps,
  fleeSuccessRateBps,
  FLEE_SUCCESS_RATE_MAX_BPS,
  FLEE_SUCCESS_RATE_MIN_BPS,
  LOW_HP_FLEE_THRESHOLD_BPS,
  MAX_LOW_HP_FLEE_CHANCE_BPS,
} from "./flee";
export {
  battleTimeFromTimestamp,
  DEFAULT_BATTLE_TIME,
  defenseAt,
  NIGHT_ATTRIBUTE_MULTIPLIER_BPS,
  physicalDamageMultiplierAt,
  physicalDodgeAt,
  physicalHitAt,
} from "./time";
export {
  breedSummons,
  calculateSummonBreedingPreview,
  DEFAULT_SUMMON_BREEDING_PROFILE,
  DEFAULT_SUMMON_SKILL_INHERITANCE_CHANCE_BPS,
  SUMMON_BREEDING_MIN_LEVEL,
  SUMMON_GROWTH_PRECISION,
  SUMMON_SPECIES_SELECTION_CHANCE_BPS,
  skillsConflict,
} from "./summon-breeding";
export type {
  SummonBreedingBranchPreview,
  SummonBreedingOffspring,
  SummonBreedingParent,
  SummonBreedingPreview,
  SummonBreedingProfile,
  SummonBreedingResult,
  SummonBreedingTrace,
  SummonSkillCountProbability,
} from "./summon-breeding";
export type {
  SummonCategory,
  SummonCollectionSnapshot,
  SummonCaptureForm,
  SummonRarity,
  SummonRecord,
  SummonTone,
} from "./summons";
export {
  decodeSummonRuneEffects,
  encodeSummonRuneEffects,
  emptySummonRuneEffects,
  emptySummonRuneState,
  getSummonRuneEffects,
  rollSummonRuneCandidates,
  selectSummonRunes,
  SUMMON_RUNE_ELEMENTS,
  SUMMON_RUNE_ELEMENT_LABELS,
  SUMMON_RUNE_TRIGRAMS,
  SUMMON_RUNE_TRIGRAM_DIGITS,
  SUMMON_RUNE_TRIGRAM_LABELS,
  SUMMON_RUNE_WASH_ITEM_ID,
  SUMMON_RUNE_WASH_PRICE,
} from "./summon-runes";
export type {
  SummonRuneBattleCarrier,
  SummonRune,
  SummonRuneAttributePoints,
  SummonRuneBaguaEffect,
  SummonRuneEffects,
  SummonRuneElement,
  SummonRuneElementEffect,
  SummonRunePanelBonuses,
  SummonRuneState,
  SummonRuneTrigram,
} from "./summon-runes";
export {
  emptyCultivationExperience,
} from "./summons";
export {
  CULTIVATION_TRACKS,
  MAX_CULTIVATION_LEVEL,
  ZERO_CULTIVATION,
  cultivationExperienceForNextLevel,
  cultivationProgressFromExperience,
  isCultivationTrack,
  normalizeCultivationLevels,
  summonCultivationExperienceForNextLevel,
  totalCultivationExperience,
  type CultivationExperience,
  type CultivationLevels,
  type CultivationProgress,
  type CultivationTrack,
} from "./world/cultivation";
export {
  applyCultivationDamage,
  cultivationAdjustmentFor,
  type CultivationDamageAdjustment,
} from "./rules";
export {
  calculateSummonPanel,
  DEFAULT_SUMMON_ATTRIBUTE_POINTS,
  DEFAULT_SUMMON_PANEL_FORMULA,
  summonAttributesAtLevel,
  summonFreeAttributePointsAtLevel,
  SUMMON_FREE_POINTS_PER_LEVEL,
} from "./summon-rules";
export type {
  SummonAptitudes,
  SummonAttributePoints,
  SummonPanelBonuses,
  SummonPanelFormulaConfig,
  SummonPanelInput,
  SummonPanelStats,
} from "./summon-rules";
export {
  DEFAULT_SUMMON_PROGRESSION_RULES,
  feedSummonYuanxiao,
  washSummon,
} from "./summon-progression";
export type {
  SummonAptitudeKey,
  SummonProgressionRules,
  SummonProgressionTrace,
  SummonWashInput,
  SummonWashResult,
  SummonYuanxiaoBand,
  YuanxiaoInput,
  YuanxiaoResult,
} from "./summon-progression";
export {
  allSectAbilityIds,
  getSect,
  getSectPath,
  getUnitLoadout,
  isSectAbilityId,
  sectAbilityDefinitions,
  sectList,
  sects,
} from "./sects";
export type { SectDefinition, SectId, SectPathDefinition, SectRole, SectSkillDefinition } from "./sects";
export {
  BattleUnit,
  DIVINE_BLESSING_CHANCE_BPS,
  HeroUnit,
  SummonUnit,
  SystemUnit,
  createBattleUnit,
} from "./unit";
export type * from "./types";
export {
  startHeroDungeonRun, chooseHeroDungeonBranch, abandonHeroDungeonRun, resolveHeroDungeonRound, heroDungeonSnapshot,
  HERO_DUNGEON_RULESET, HERO_DUNGEON_ALLY_CAPACITY, HERO_DUNGEON_ORDINARY_ALLY_CAPACITY,
} from "./hero-dungeon";
export type { HeroDungeonRun, HeroDungeonScore, HeroDungeonStageScore, HeroDungeonMode, HeroDungeonStatus,
  HeroDungeonCommand, HeroDungeonRoundCommand, HeroDungeonRoundResult, HeroDungeonSnapshot, HeroDungeonEvent } from "./hero-dungeon";
export { HERO_DUNGEON_STAGES, getHeroDungeonStage, buildHeroDungeonEnemies } from "./hero-dungeon-catalog";
export { createHeroDungeonAiOrders } from "./hero-dungeon-ai";
export type * from "./build";
export type {
  DamageResolution,
  DefeatContext,
  DefeatPolicy,
  DefeatTransition,
  HealResolution,
  LifeState,
  LifecycleTransition,
} from "./unit";

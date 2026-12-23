import { createFiveVFiveScenario, type FiveVFiveScenarioOptions } from "./scenario";
import { ADVERSITY_ABILITY_ID, buildNpcSquad, type NpcHeroSpec, type NpcRole, type NpcSummonSpec } from "./npc-units";
import { getSectPath, type SectId, type SectRole } from "./sects";
import { pveRoleStats, PVE_PRESETS, PVE_REFERENCE_LEVEL, type PveRoleBands } from "./pve-tier-curves";
import type { CompositionId } from "./compositions";
import type { BaseStats, BattleState, SummonTrait, UnitState } from "./types";
import { zhenmoBossAbilities } from "./zhenmo-boss-abilities";
import { getAbility } from "./abilities";
import { rageAbilityDefinitions } from "./rage-abilities";
import { unitSkillLevel } from "./skill-level";
import { getZhenmoConfig } from "./config-loader";

const zhenmoConfig = getZhenmoConfig();

/** Floor for Zhenmo monster sect skill level: the post-ascension sect skill level. */
const ZHENMO_MONSTER_SKILL_LEVEL = zhenmoConfig.monsterSkillLevel;

/** Zhenmo Weidao has 99 tiers, all open. */
export const ZHENMO_MIN_TIER = zhenmoConfig.minTier;
export const ZHENMO_MAX_TIER = zhenmoConfig.maxTier;
/** Tier threshold of hidden stage seven: can only trigger from tier 81. */
export const ZHENMO_HIDDEN_STAGE_TIER = zhenmoConfig.hiddenStageTier;
/**
 * Tier from which high tiers add one minion: from tier 32 stages one, two and four each get one more (WEGO setting).
 */
export const ZHENMO_EXTRA_MINION_TIER = zhenmoConfig.extraMinionTier;
/** Number of public stages; stage seven is hidden and not counted. */
export const ZHENMO_VISIBLE_STAGES = zhenmoConfig.visibleStages;
/** Rewards grow faster with tier than monster strength, so high tiers are worth it: tier 99 is about 5.9 times tier one. */
export const ZHENMO_REWARD_TIER_STEP = zhenmoConfig.rewardTierStep;

/**
 * Zhenmo monster panels come from the shared monster tier stat curves (pve-tier-curves.ts): each monster picks a tier band per stat,
 * and the tier is the Zhenmo tier. Zhenmo then multiplies the curve panel by a stage bonus:
 * each stage deeper adds +2% HP, attack, defense and speed; hidden stage seven counts as stage seven.
 */
export const ZHENMO_STAGE_HP_STEP = zhenmoConfig.stageHpStep;
export const ZHENMO_STAGE_STAT_STEP = zhenmoConfig.stageStatStep;

/** Zhenmo reuses the role band presets shared by all modes; a single monster may set its own; the main monster's HP uses the special boss band. */
export const ZHENMO_PRESETS = {
  boss: { ...PVE_PRESETS.boss, maxHp: "boss" },
  spellDamage: PVE_PRESETS.spell,
  physicalDamage: PVE_PRESETS.physical,
  tank: PVE_PRESETS.tank,
  seal: PVE_PRESETS.control,
  support: PVE_PRESETS.support,
  slowSpellDamage: PVE_PRESETS.slowSpell,
} as const satisfies Record<string, PveRoleBands>;

/** Monster level: the highest level among the challenging team's fielded characters, or max level if none. */
export function zhenmoMonsterLevel(heroes: readonly { level: number }[]): number {
  return heroes.length === 0 ? PVE_REFERENCE_LEVEL : Math.max(...heroes.map((hero) => hero.level));
}

type ZhenmoPresetId = keyof typeof ZHENMO_PRESETS;

/**
 * Zhenmo is all monsters, no summons. Monsters carry all sect skills of their sect, stats follow band presets; monsters without a sect only use normal attacks.
 * The field has 5 front and 5 back slots: monsters with a sect that are not ghosts stand in front first, the rest in back (ghost revival only works on back-row units).
 */
interface ZhenmoMonsterSpec {
  /** Stable suffix of the unit id. */
  key: string;
  label: string;
  /** Team position, used only for unit ids and boss detection. */
  role: NpcRole;
  /** Monsters without a sect only use normal attacks (such as the stage four boulder golem). */
  sectId?: SectId;
  pathId?: string;
  bands: PveRoleBands;
  /** Native model id; monsters whose native model is not wired up yet use a similar existing appearance, see each stage's comments. */
  modelId: string;
  traits?: SummonTrait[];
  /**
   * Skills this monster actually used and their share (percent; observed over 5 battles, counting the first action each round); generation keeps only these skills,
   * plus normal attack, defend and Nijing, and the shares become the skill weight table. Bosses are driven by the Zhenmo boss tree and leave it unset.
   */
  skills?: Readonly<Record<string, number>>;
}

/** Number of front-row slots. */
const ZHENMO_FRONT_ROW = 5;

const PRESET_ROLES: Readonly<Record<ZhenmoPresetId, NpcRole>> = {
  boss: "boss", spellDamage: "output", physicalDamage: "output", tank: "support",
  seal: "seal", support: "support", slowSpellDamage: "output",
};

/** Repeats one monster count times; with several, keys get -1, -2 suffixes in turn. `sect` null means no sect, normal attacks only. */
function combatRoleOf(spec: ZhenmoMonsterSpec): SectRole {
  return spec.sectId ? getSectPath(spec.sectId, spec.pathId)!.role : "physical";
}

/** Rewards for one stage: silver and character experience scale with tier; the server draws items from the pool by tier. */
export interface ZhenmoStageReward {
  silver: number;
  experience: number;
}

export interface ZhenmoStageDefinition {
  index: number;
  name: string;
  subtitle: string;
  /** Hidden stages are not listed and only follow when the condition is met. */
  hidden: boolean;
  /** All monsters of the stage; those with a sect that are not ghosts stand in front first. */
  monsters: ZhenmoMonsterSpec[];
  /** The extra minion from tier `ZHENMO_EXTRA_MINION_TIER` (one more each in stages one, two and four). */
  extraMinion?: ZhenmoMonsterSpec;
  /** Base stage reward at tier one. */
  reward: ZhenmoStageReward;
}

/** Builds a ZhenmoMonsterSpec array from one YAML monster definition (supports count). */
function convertMonsterSpec(
  m: (typeof zhenmoConfig.stages[0]["boss"]) | (typeof zhenmoConfig.stages[0]["minions"][0]),
  defaultPreset: ZhenmoPresetId
): ZhenmoMonsterSpec[] {
  const count = "count" in m && m.count ? m.count : 1;
  const preset = ("preset" in m && m.preset ? m.preset : defaultPreset) as ZhenmoPresetId;
  
  return Array.from({ length: count }, (_, i) => ({
    key: count === 1 ? m.key : `${m.key}-${i + 1}`,
    label: m.label,
    role: PRESET_ROLES[preset],
    ...(m.sect ? { sectId: m.sect as SectId, ...("path" in m && m.path ? { pathId: m.path } : {}) } : {}),
    bands: ZHENMO_PRESETS[preset],
    modelId: m.model,
    ...("traits" in m && m.traits ? { traits: m.traits as SummonTrait[] } : {}),
    ...("skills" in m && m.skills ? { skills: m.skills as Record<string, number> } : {}),
  }));
}

/**
 * Bosses, minion lists, counts and models of the first six stages are observed from native offline Zhenmo battles (one tier 38 battle; higher tiers may add a minion);
 * minion sects map the sect skills observed in use to WEGO sects. Hidden stage seven is not documented for the reference game and follows WEGO's design.
 * Now read from YAML config.
 */
export const ZHENMO_STAGES: readonly ZhenmoStageDefinition[] = zhenmoConfig.stages.map(stage => ({
  index: stage.index,
  name: stage.name,
  subtitle: stage.subtitle,
  hidden: stage.hidden,
  monsters: [
    ...convertMonsterSpec(stage.boss, "boss"),
    ...stage.minions.flatMap(m => convertMonsterSpec(m, (m.preset as ZhenmoPresetId) ?? "physicalDamage")),
  ],
  ...(stage.extraMinion ? { extraMinion: convertMonsterSpec(stage.extraMinion, (stage.extraMinion.preset as ZhenmoPresetId) ?? "physicalDamage")[0] } : {}),
  reward: stage.reward,
}));


export function getZhenmoStage(stageIndex: number): ZhenmoStageDefinition {
  const stage = ZHENMO_STAGES.find((candidate) => candidate.index === stageIndex);
  if (!stage) {
    throw new Error(`未知的镇魔关卡 ${stageIndex}。`);
  }
  return stage;
}

export function clampZhenmoTier(tier: number): number {
  if (!Number.isFinite(tier)) {
    return ZHENMO_MIN_TIER;
  }
  return Math.min(ZHENMO_MAX_TIER, Math.max(ZHENMO_MIN_TIER, Math.floor(tier)));
}

export function isHiddenStageTier(tier: number): boolean {
  return clampZhenmoTier(tier) >= ZHENMO_HIDDEN_STAGE_TIER;
}

/**
 * Trigger for hidden stage seven: clearing stage six at tier 81 or above with all five heroes alive.
 * Same origin as the reference game's "everyone alive at the end of each stage" requirement.
 */
export function unlocksHiddenStage(state: BattleState, playerSide: UnitState["side"], tier: number): boolean {
  if (!isHiddenStageTier(tier)) {
    return false;
  }
  const heroes = Object.values(state.units).filter((unit) => unit.side === playerSide && unit.kind === "hero");
  return heroes.length > 0 && heroes.every((unit) => unit.condition === "active");
}

/**
 * Stage rewards: silver and character experience scale linearly with tier.
 * Rewards are granted the moment each stage is cleared, without leaving the battle.
 */
export function zhenmoStageReward(stageIndex: number, tier: number): ZhenmoStageReward {
  const stage = getZhenmoStage(stageIndex);
  const multiplier = 1 + (clampZhenmoTier(tier) - 1) * ZHENMO_REWARD_TIER_STEP;
  return {
    silver: Math.round(stage.reward.silver * multiplier),
    experience: Math.round(stage.reward.experience * multiplier),
  };
}

/** One monster's panel: shared tier curve panel times the stage bonus. Speed of the slow special band does not take the stage bonus. */
function zhenmoStats(stageIndex: number, tier: number, level: number, role: SectRole, bands: PveRoleBands): BaseStats {
  const base = pveRoleStats(bands, tier, level, role);
  const stageHp = 1 + (stageIndex - 1) * ZHENMO_STAGE_HP_STEP;
  const stageStat = 1 + (stageIndex - 1) * ZHENMO_STAGE_STAT_STEP;
  return {
    maxHp: Math.round(base.maxHp * stageHp),
    maxMp: base.maxMp,
    physicalAttack: Math.round(base.physicalAttack * stageStat),
    physicalDefense: Math.round(base.physicalDefense * stageStat),
    magicAttack: Math.round(base.magicAttack * stageStat),
    magicDefense: Math.round(base.magicDefense * stageStat),
    speed: Math.round(base.speed * (bands.speed === "slow" ? 1 : stageStat)),
    // Hit and dodge follow only the tier curve, without the stage bonus.
    physicalHit: Math.round(base.physicalHit ?? 0),
    physicalDodge: Math.round(base.physicalDodge ?? 0),
  };
}

/**
 * Limits a minion's skills to those observed in use, with the observed shares as the skill weight table: first search own sect skills by name, then Zhenmo monster-only skills (generic spells, soul formulas),
 * then divine skills. Throws if not found, with no substitute skill. Normal attack and defend stay, and those generated with Nijing (support and seal roles) keep it.
 */
function withNativeSkills(unit: UnitState, spec: ZhenmoMonsterSpec): UnitState {
  if (unit.label !== spec.label) throw new Error(`镇魔怪物顺序错位：${unit.label} 对应到 ${spec.label}`);
  if (spec.skills === undefined || unit.kind === "system") return unit;
  const own = unit.abilityIds ?? [];
  const catalogs = [own.map(id => getAbility(id)), Object.values(zhenmoBossAbilities), Object.values(rageAbilityDefinitions)];
  const abilityIds = Object.keys(spec.skills).map(label => {
    const ability = catalogs.map(list => list.find(entry => entry.label === label)).find(entry => entry !== undefined);
    if (!ability) throw new Error(`镇魔怪物 ${spec.label} 的技能 ${label} 没有对应实现`);
    return ability.id;
  });
  return {
    ...unit,
    abilityIds: [...new Set([...abilityIds, "basicAttack", "defend", ...own.filter(id => id === ADVERSITY_ABILITY_ID)])],
    ...(abilityIds.length > 0 ? { aiProfile: { tree: "skill-table" as const, skillWeights: spec.skills } } : {}),
  };
}

/**
 * First six stage bosses: attach the Zhenmo boss action script and record the entry round. Jiuli Fengshen deploys the Xunfeng demon formation on entry (native text: "scrambles the speed of all units on entering battle").
 */
function withZhenmoBoss(rawUnit: UnitState, stageIndex: number, tier: number, startRound: number): UnitState {
  // Native Zhenmo monsters have full sect skills: tier 32 minions were observed casting the ascension skills Shengsi Pan and Youdu zhi Shu, so sect skill level is at least the post-ascension 130.
  // Energy is limited as usual, like monsters in other modes (WEGO setting).
  const unit = rawUnit.kind === "system" ? rawUnit
    : { ...rawUnit, skillLevel: Math.max(unitSkillLevel(rawUnit), ZHENMO_MONSTER_SKILL_LEVEL) };
  // Native hint: ghost monsters revive at full HP five rounds after falling.
  if (unit.kind === "summon" && unit.traits.includes("summon.delayedRevive")) return { ...unit, ghostReviveHp: unit.baseStats.maxHp };
  if (!unit.id.includes("-boss") || stageIndex > ZHENMO_VISIBLE_STAGES || unit.kind === "system") return unit;
  return {
    ...unit,
    aiProfile: { tree: "zhenmo-boss", anchorRound: startRound },
    statuses: [
      ...unit.statuses,
      ...(stageIndex === 2 ? [{ statusId: "xunfengDomain" as const, sourceId: unit.id, remainingRounds: 99 }] : []),
    ],
  };
}

export function buildZhenmoEnemyUnits(
  stageIndex: number,
  tier: number,
  level: number,
  side: UnitState["side"] = "enemy",
  /** Battle round when this stage's monsters enter; when Zhenmo chains stages, the current round after the switch. */
  startRound = 1,
): UnitState[] {
  const stage = getZhenmoStage(stageIndex);
  const roster = stage.extraMinion && clampZhenmoTier(tier) >= ZHENMO_EXTRA_MINION_TIER
    ? [...stage.monsters, stage.extraMinion] : stage.monsters;
  const front = roster.filter(spec => spec.sectId !== undefined && !spec.traits).slice(0, ZHENMO_FRONT_ROW);
  const back = roster.filter(spec => !front.includes(spec));

  return buildNpcSquad(
    {
      idPrefix: `zhenmo-s${stage.index}`,
      side,
      level,
      tier,
    },
    {
      heroes: front.map((spec): NpcHeroSpec => {
        const combatRole = combatRoleOf(spec);
        return {
          role: spec.role,
          label: spec.label,
          sectId: spec.sectId!,
          combatRole,
          modelId: spec.modelId,
          baseStats: zhenmoStats(stage.index, tier, level, combatRole, spec.bands),
        };
      }),
      summons: back.map((spec): NpcSummonSpec => {
        const combatRole = combatRoleOf(spec);
        return {
          key: spec.key,
          label: spec.label,
          role: combatRole,
          ...(spec.sectId ? { sectId: spec.sectId } : { abilityIds: ["basicAttack"] }),
          modelId: spec.modelId,
          baseStats: zhenmoStats(stage.index, tier, level, combatRole, spec.bands),
          ...(spec.traits ? { traits: spec.traits } : {}),
        };
      }),
    },
  ).map((unit, index) => withZhenmoBoss(withNativeSkills(unit, [...front, ...back][index]!), stage.index, tier, startRound));
}

export interface ZhenmoScenario {
  compositionId: CompositionId;
  enemyCompositionId: CompositionId;
  initialState: BattleState;
  /** Neither PvE nor PvP has a round limit. */
  maximumRounds: number | null;
  tier: number;
  stageIndex: number;
  /** Monster level: highest level among the challenging team's fielded characters. */
  level: number;
}

/**
 * Reuses the 5v5 scenario to build our team, then replaces the whole enemy side with the Zhenmo monsters of the given stage.
 */
export function createZhenmoScenario(
  compositionId: CompositionId,
  stageIndex: number,
  tier: number,
  level: number,
  options: FiveVFiveScenarioOptions = {},
): ZhenmoScenario {
  const base = createFiveVFiveScenario(compositionId, "pve", options);
  const units: Record<string, UnitState> = {};
  for (const unit of Object.values(base.initialState.units)) {
    if (unit.side !== "enemy") {
      units[unit.id] = unit;
    }
  }
  for (const unit of buildZhenmoEnemyUnits(stageIndex, tier, level)) {
    units[unit.id] = unit;
  }

  return {
    compositionId: base.compositionId,
    enemyCompositionId: base.enemyCompositionId,
    initialState: {
      mode: "pve",
      round: 1,
      ...(base.initialState.time ? { time: base.initialState.time } : {}),
      units,
    },
    maximumRounds: null,
    tier: clampZhenmoTier(tier),
    stageIndex,
    level,
  };
}


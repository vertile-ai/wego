import { PVE_PRESETS, pveRoleStats, type PvePresetId, type PveRoleBands } from "./pve-tier-curves";
import { BALANCE_REFERENCE_LEVEL, MAX_LEVEL } from "./world/experience-curve";
import { MAX_CULTIVATION_LEVEL, type CultivationLevels } from "./world/cultivation";
import { getAbility } from "./abilities";
import { getSect, type SectId, type SectRole } from "./sects";
import { HeroUnit, skillEnergyCaps, SummonUnit } from "./unit";
import { createCombatConsumableSlots } from "./inventory";
import { getNpcConfig } from "./config-loader";
import type { AbilityId, BaseStats, HeroUnitState, MonsterAiProfile, SideId, SummonTrait, SummonUnitState } from "./types";

/**
 * System character table: every battle unit the server places is built from here.
 *
 * All panels come from the monster tier curves (pve-tier-curves.ts): the mode gives a tier, and each monster
 * takes values from its role profile mix, with no strength multiplier on top of the curve panel.
 */

/**
 * Presentation fields (dye, adornment, weapon look) a host adds to each monster from its model id and tier.
 * Rules never read them. Without a host function monsters carry no presentation fields.
 */
export type MonsterAppearanceFn = (modelId: string, tier: number, options: { boss: boolean; fixedDye?: readonly number[] }) => MonsterAppearanceFields;
export interface MonsterAppearanceFields {
  nativeDyeColors?: number[];
  adornment?: 0 | 1 | 2;
  nativeWeaponAppearanceId?: string;
  nativeAdorned?: boolean;
}
let monsterAppearance: MonsterAppearanceFn = () => ({});
export function setMonsterAppearance(fn: MonsterAppearanceFn): void {
  monsterAppearance = fn;
}

/** The position a system character holds in its team; used only for unit id numbering. */
export type { NpcRole } from "../config/units/common.schema";
import type { NpcRole } from "../config/units/common.schema";

/**
 * Sect monster: belongs to one sect only and has all of that sect's sect skills, with no build split.
 * The battle role (physical, magic, sealer, support) decides the panel curve and move preference; skill
 * strength shows through attributes.
 */
export interface NpcHeroSpec {
  role: NpcRole;
  label: string;
  sectId: SectId;
  combatRole: SectRole;
  /** Profile mix; when omitted, bosses use boss and others follow their battle role. */
  preset?: PvePresetId;
  /** Overrides a few profiles on top of the mix. */
  bands?: Partial<PveRoleBands>;
  modelId: string;
  nativeDyeColors?: number[];
  /** Move configuration for this unit only (dedicated tree and command permissions). */
  aiProfile?: MonsterAiProfile;
  /** Panel the mode has already computed from the curves (Zhenmo also applies a per-stage bonus); when set, profiles are not used. */
  baseStats?: BaseStats;
  /** Weapon look that replaces the one the host appearance gives (a story boss holding a named weapon); drops the light-weapon flag. */
  nativeWeaponAppearanceId?: string;
}

export interface NpcSummonSpec {
  role?: SectRole;
  /** Sect of a back-row monster in the shenmo tower; with a sect it has all that sect's sect skills; ordinary summons leave it empty. */
  sectId?: SectId;
  key: string;
  label: string;
  /** Profile mix; beast when omitted. */
  preset?: PvePresetId;
  bands?: Partial<PveRoleBands>;
  modelId: string;
  nativeDyeColors?: number[];
  traits?: SummonTrait[];
  /** Existing summon book skills carried into the immutable battle snapshot. */
  skillIds?: string[];
  /** Existing summon-only active abilities carried into the immutable battle snapshot. */
  abilityIds?: AbilityId[];
  /** Panel the mode has already computed from the curves; when set, profiles are not used. */
  baseStats?: BaseStats;
}

export interface NpcBuildContext {
  /** Unit id prefix, e.g. `zhenmo-s3` or `encounter-18`. */
  idPrefix: string;
  side: SideId;
  level: number;
  /** Monster tier (1-99); the whole group takes curve panels at this tier. */
  tier: number;
  /** Move configuration shared by the whole group (dedicated tree and command permissions); without a dedicated tree, units walk the role tree by battle role. */
  aiProfile?: MonsterAiProfile;
}

/** Takes the panel from the profile mix at this group's tier, rounded. */
function curveStats(context: NpcBuildContext, role: SectRole, preset: PvePresetId, bands: Partial<PveRoleBands> | undefined): BaseStats {
  const stats = pveRoleStats({ ...PVE_PRESETS[preset], ...bands }, context.tier, context.level, role);
  return Object.fromEntries(Object.entries(stats).map(([key, value]) => [key, Math.round(value as number)])) as unknown as BaseStats;
}

/**
 * Cultivation level of system characters at max level.
 *
 * System characters carry three cultivations, keeping the existing max-level difficulty of 20; same-level players
 * who max theirs gain a positive difference, and those who train none take a negative one. Defense and magic
 * resistance cultivation both apply in player-vs-environment battles.
 */
/** The three cultivations of system characters scale linearly with level, from the same level source as the panel. */
export function npcCultivationForLevel(level: number): CultivationLevels {
  const config = getNpcConfig();
  const clamped = Math.min(MAX_LEVEL, Math.max(0, Math.floor(level)));
  const value = Math.min(
    MAX_CULTIVATION_LEVEL,
    Math.floor(clamped * config.npcCultivationAtMaxLevel / BALANCE_REFERENCE_LEVEL),
  );
  return { attack: value, defense: value, magicDefense: value };
}

/**
 * Adversity special skill: group cleanse, the Fantasy Westward Journey jingqing jue. Only support and sealer role
 * monsters and bosses carry it; the move logic uses it only when three or more units on its side are sealed, and
 * ordinary move choice never touches it.
 */
export const ADVERSITY_ABILITY_ID: AbilityId = getNpcConfig().adversityAbilityId;

function carriesAdversity(combatRole: SectRole | undefined, boss: boolean): AbilityId[] {
  return boss || combatRole === "support" || combatRole === "control" ? [ADVERSITY_ABILITY_ID] : [];
}
/** Hero monsters with the support role carry the special skill jingxin shu to unseal a single sealed ally; whether it can be used is decided by the special skills in the command permissions. */
export const SUPPORT_UNSEAL_ABILITY_ID: AbilityId = getNpcConfig().supportUnsealAbilityId;

/**
 * Sect skills of a sect monster: the skills of every build of that sect, keeping one per name.
 * Same-named skills differ only in strength across builds; the version from the build matching the battle role is preferred.
 */
export function monsterSectAbilityIds(sectId: SectId, combatRole: SectRole): AbilityId[] {
  const sect = getSect(sectId);
  if (!sect) throw new Error(`未知门派 ${sectId}。`);
  const paths = [...sect.paths].sort((left, right) => Number(right.role === combatRole) - Number(left.role === combatRole));
  const byLabel = new Map<string, AbilityId>();
  for (const abilityId of paths.flatMap((path) => path.abilityIds)) {
    const label = getAbility(abilityId).label;
    if (!byLabel.has(label)) byLabel.set(label, abilityId);
  }
  return [...byLabel.values()];
}

/** Monsters never use skills across sects: a sect skill from another sect throws an error. */
function assertSingleSect(label: string, sectId: string | undefined, abilityIds: AbilityId[]): AbilityId[] {
  for (const abilityId of abilityIds) {
    const owner = getAbility(abilityId).sectId;
    if (owner !== undefined && owner !== sectId) {
      throw new Error(`${label}（${sectId ?? "无门派"}）不能使用门派 ${owner} 的技能 ${abilityId}。`);
    }
  }
  return abilityIds;
}

export function buildNpcHero(
  context: NpcBuildContext,
  spec: NpcHeroSpec,
  ordinal: number,
): HeroUnitState {
  const sectAbilityIds = monsterSectAbilityIds(spec.sectId, spec.combatRole);
  const baseStats = spec.baseStats
    ?? curveStats(context, spec.combatRole, spec.preset ?? (spec.role === "boss" ? "boss" : spec.combatRole), spec.bands);

  const abilityIds = assertSingleSect(spec.label, spec.sectId, [
    ...sectAbilityIds, "basicAttack", "defend", ...carriesAdversity(spec.combatRole, spec.role === "boss"),
    ...(spec.combatRole === "support" ? [SUPPORT_UNSEAL_ABILITY_ID] : []),
  ]);
  const config = getNpcConfig();
  return new HeroUnit({
    id: `${context.idPrefix}-${spec.role}-${ordinal}`,
    label: spec.label,
    side: context.side,
    kind: "hero",
    ...(spec.role === "boss" ? { isBoss: true } : {}),
    condition: "active",
    baseStats,
    hp: baseStats.maxHp,
    mp: baseStats.maxMp,
    rage: config.monsterRage,
    mpLocked: true,
    level: context.level,
    // Monsters appear only in PVE: every energy-cost skill starts at full energy, including monsters that enter mid-battle.
    skillEnergy: skillEnergyCaps(abilityIds),
    combatItemSlots: createCombatConsumableSlots(),
    consumablesUsed: 0,
    statuses: [],
    cultivation: npcCultivationForLevel(context.level),
    // Enemy monsters in non-player battles are always knocked away when killed: defeated units leave the field instead of lying downed.
    revivable: false,
    sectId: spec.sectId,
    role: spec.combatRole,
    abilityIds,
    modelId: spec.modelId,
    ...heroAppearance(spec, context.tier),
    ...aiProfileFor(spec.aiProfile ?? context.aiProfile),
  }, "pve").toState();
}

/** Monsters in summon slots take curve panels by profile mix, keeping the summon lifecycle and real skill snapshot. */
export function buildNpcSummon(context: NpcBuildContext, spec: NpcSummonSpec): SummonUnitState {
  const role = spec.role ?? "physical";
  const sectAbilityIds = spec.sectId ? monsterSectAbilityIds(spec.sectId, role) : undefined;
  const sect = sectAbilityIds !== undefined;
  const curve = spec.baseStats ? undefined : curveStats(context, role, spec.preset ?? "beast", spec.bands);
  // Summons without a sect: no magic attack if they know no spells, no mana if they have no active skills.
  const baseStats: BaseStats = spec.baseStats ?? {
    ...curve!,
    maxMp: sect || spec.abilityIds?.length ? curve!.maxMp : 0,
    magicAttack: sect || spec.role === "spell" ? curve!.magicAttack : 0,
  };

  // Summon monsters with neither a sect nor active skills only use the basic attack; support and sealer roles also carry the adversity special skill.
  const abilityIds = assertSingleSect(spec.label, spec.sectId, [...new Set([
    ...(sectAbilityIds ?? []), ...(spec.abilityIds ?? []), ...carriesAdversity(spec.role, false),
  ])]);
  const config = getNpcConfig();
  return new SummonUnit({
    id: `${context.idPrefix}-summon-${spec.key}`,
    label: spec.label,
    side: context.side,
    kind: "summon",
    condition: "active",
    baseStats,
    hp: baseStats.maxHp,
    mp: baseStats.maxMp,
    rage: config.monsterRage,
    mpLocked: true,
    level: context.level,
    ...(sect ? { sectId: spec.sectId, role } : {}),
    skillEnergy: skillEnergyCaps(abilityIds),
    statuses: [],
    cultivation: npcCultivationForLevel(context.level),
    traits: [...(spec.traits ?? [])],
    ghostReviveHp: Math.round(baseStats.maxHp * 0.3),
    abilityIds,
    ...(spec.skillIds === undefined ? {} : { skillIds: [...spec.skillIds] }),
    modelId: spec.modelId,
    ...monsterAppearance(spec.modelId, context.tier, { boss: false, fixedDye: spec.nativeDyeColors }),
    ...aiProfileFor(context.aiProfile),
  }, "pve").toState();
}

/** Host appearance of a hero monster; an explicit weapon look replaces the host weapon and its light-weapon flag. */
function heroAppearance(spec: NpcHeroSpec, tier: number): MonsterAppearanceFields {
  const appearance = { ...monsterAppearance(spec.modelId, tier, { boss: spec.role === "boss", fixedDye: spec.nativeDyeColors }) };
  if (spec.nativeWeaponAppearanceId === undefined) return appearance;
  delete appearance.nativeAdorned;
  return { ...appearance, nativeWeaponAppearanceId: spec.nativeWeaponAppearanceId };
}

function aiProfileFor(profile: MonsterAiProfile | undefined): { aiProfile?: MonsterAiProfile } {
  return profile === undefined ? {} : { aiProfile: { ...profile } };
}

export interface NpcSquadSpec {
  heroes: readonly NpcHeroSpec[];
  summons: readonly NpcSummonSpec[];
}

/** Places a whole group of system characters. Heroes are numbered by role, summons by key; ids are unique across the battle. */
export function buildNpcSquad(
  context: NpcBuildContext,
  squad: NpcSquadSpec,
): Array<HeroUnitState | SummonUnitState> {
  const seenRoles = new Map<NpcRole, number>();
  const units: Array<HeroUnitState | SummonUnitState> = [];

  for (const spec of squad.heroes) {
    const ordinal = (seenRoles.get(spec.role) ?? 0) + 1;
    seenRoles.set(spec.role, ordinal);
    units.push(buildNpcHero(context, spec, ordinal));
  }
  for (const spec of squad.summons) {
    units.push(buildNpcSummon(context, spec));
  }

  return units;
}

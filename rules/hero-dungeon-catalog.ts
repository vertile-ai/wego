import { clampPveTier, PVE_MAX_TIER, PVE_PRESETS, pveRoleStats, type PveRoleBands } from "./pve-tier-curves";
import { npcCultivationForLevel } from "./npc-units";
import type { SystemUnitState, UnitStateBase } from "./types";
import { getHeroDungeonConfig, type HeroDungeonSeatConfig, type HeroDungeonStageConfig } from "./config-loader";
import type { HERO_DUNGEON_CERTAINTIES, HERO_DUNGEON_POLICIES, HERO_DUNGEON_REWRITES } from "../config/units/hero-dungeon.schema";

export type HeroDungeonPolicy = (typeof HERO_DUNGEON_POLICIES)[number];
export type RewriteEffect = (typeof HERO_DUNGEON_REWRITES)[number];
export interface HeroDungeonSeat {
  id: string;
  name: string;
  referenceName: string;
  policy: HeroDungeonPolicy;
  role: NonNullable<UnitStateBase["role"]>;
  /** Profiles overridden on top of the role profile mix (boss HP, blockers that grab the first move, slow beast hunters, etc.). */
  bands?: Partial<PveRoleBands>;
  /** Mechanism units (gaiming lingbi, jiehun) break at a touch: their HP is only this share of the curve HP. Ordinary monsters leave it empty. */
  fragileHpScale?: number;
  ghost?: boolean;
  bandit?: boolean;
  rewrite?: RewriteEffect;
  certainty: (typeof HERO_DUNGEON_CERTAINTIES)[number];
}
export interface HeroDungeonStageDefinition {
  stage: number;
  id: string;
  name: string;
  referenceName: string;
  waves: readonly (readonly HeroDungeonSeat[])[];
  penQuota: number;
  penHpScale: number;
  exposureDamageBps?: number;
  controller?: string;
}

function convertSeatConfig(config: Omit<HeroDungeonSeatConfig, "id"> & { id: string }): HeroDungeonSeat {
  return {
    id: config.id,
    name: config.name,
    referenceName: config.referenceName,
    policy: config.policy,
    role: config.role,
    ...(config.bands && Object.keys(config.bands).length > 0 ? { bands: { ...config.bands } } : {}),
    ...(config.fragileHpScale !== undefined ? { fragileHpScale: config.fragileHpScale } : {}),
    ...(config.ghost ? { ghost: config.ghost } : {}),
    ...(config.bandit ? { bandit: config.bandit } : {}),
    ...(config.rewrite ? { rewrite: config.rewrite } : {}),
    certainty: config.certainty,
  };
}

/** The stage's rewrite pen: the shared pen seat with this stage's HP share. */
function penSeat(penHpScale: number): HeroDungeonSeat {
  return convertSeatConfig({ ...getHeroDungeonConfig().rewritePenSeat, fragileHpScale: penHpScale });
}

function convertStageConfig(config: HeroDungeonStageConfig): HeroDungeonStageDefinition {
  return {
    stage: config.stage,
    id: config.id,
    name: config.name,
    referenceName: config.referenceName,
    waves: config.waves.map((wave) => wave.map((seat) => seat === "rewrite-pen" ? penSeat(config.penHpScale) : convertSeatConfig(seat))),
    penQuota: config.penQuota,
    penHpScale: config.penHpScale,
    ...(config.exposureDamageBps !== undefined ? { exposureDamageBps: config.exposureDamageBps } : {}),
    ...(config.controller !== undefined ? { controller: config.controller } : {}),
  };
}

/** Follows the reference for explicit roles and mechanisms; unpublished slot assignment, panels and thresholds are all WEGO calibration. */
export const HERO_DUNGEON_STAGES: readonly HeroDungeonStageDefinition[] = (() => {
  const config = getHeroDungeonConfig();
  return config.stages.map(convertStageConfig);
})();

export function getHeroDungeonStage(stage: number): HeroDungeonStageDefinition {
  const found = HERO_DUNGEON_STAGES.find(definition => definition.stage === stage);
  if (!found) throw new Error("副本关卡编号无效。");
  return found;
}

export function buildHeroDungeonEnemies(stage: number, wave: number, level: number, runId: string): SystemUnitState[] {
  const definition = getHeroDungeonStage(stage);
  const seats = definition.waves[wave - 1];
  if (!seats) throw new Error("副本波次编号无效。");
  return seats.map(spec => buildHeroDungeonUnit(spec, stage, wave, level, runId));
}

/** Hero dungeons are max-level content: monsters start at tier 48 and reach tier 99 by stage ten. */
const HERO_DUNGEON_FIRST_STAGE_TIER = getHeroDungeonConfig().firstStageTier;
const HERO_DUNGEON_STAGE_COUNT = getHeroDungeonConfig().stageCount;
const HERO_DUNGEON_BOSS_SEAT_IDS = getHeroDungeonConfig().bossSeatIds;

export function heroDungeonTier(stage: number): number {
  const step = Math.min(HERO_DUNGEON_STAGE_COUNT, Math.max(1, Math.floor(stage))) - 1;
  return clampPveTier(Math.round(HERO_DUNGEON_FIRST_STAGE_TIER
    + step * (PVE_MAX_TIER - HERO_DUNGEON_FIRST_STAGE_TIER) / (HERO_DUNGEON_STAGE_COUNT - 1)));
}

export function buildHeroDungeonUnit(spec: HeroDungeonSeat, stage: number, wave: number, level: number, runId: string): SystemUnitState {
  const isBoss = HERO_DUNGEON_BOSS_SEAT_IDS.includes(spec.id);
  const curve = pveRoleStats({ ...PVE_PRESETS[isBoss ? "boss" : spec.role], ...spec.bands }, heroDungeonTier(stage), level, spec.role);
  const rounded = Object.fromEntries(Object.entries(curve).map(([key, value]) => [key, Math.round(value as number)])) as unknown as typeof curve;
  const baseStats = { ...rounded, maxHp: Math.max(1, Math.floor(rounded.maxHp * (spec.fragileHpScale ?? 1))), maxMp: Math.max(1, rounded.maxMp) };
  return { id: `${runId}-s${stage}-w${wave}-${spec.id}`, dungeonSeatId: spec.id, dungeonGhost: spec.ghost === true,
    label: spec.name, kind: "system", side: "enemy", condition: "active", level, role: spec.role,
    baseStats, hp: baseStats.maxHp, mp: baseStats.maxMp, rage: 0, statuses: [], cultivation: npcCultivationForLevel(level),
    isBoss,
    untargetable: spec.id === definitionController(stage), revivable: false };
}

function definitionController(stage: number): string | undefined {
  const definition = HERO_DUNGEON_STAGES.find((def) => def.stage === stage);
  return definition?.controller;
}

export function buildHeroDungeonPen(stage: number, wave: number, level: number, runId: string): SystemUnitState {
  return buildHeroDungeonUnit(penSeat(getHeroDungeonStage(stage).penHpScale), stage, wave, level, runId);
}

/** The allied helper seat (old monk) of the ordinary branch. */
export function heroDungeonHelperSeat(): HeroDungeonSeat {
  return convertSeatConfig(getHeroDungeonConfig().helperSeat);
}

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type { z } from "zod";
import { bossScriptsSchema } from "../config/units/boss-scripts.schema";
import { encountersSchema } from "../config/units/encounters.schema";
import { heroDungeonSchema } from "../config/units/hero-dungeon.schema";
import { npcSchema } from "../config/units/npc.schema";
import { panlongSchema } from "../config/units/panlong.schema";
import { pveTierCurvesSchema } from "../config/units/pve-tier-curves.schema";
import { squadsSchema } from "../config/units/squads.schema";
import { summonedTemplatesSchema } from "../config/units/summoned-templates.schema";
import { towerSchema } from "../config/units/tower.schema";
import { wildSpeciesSchema } from "../config/units/wild-species.schema";
import { worldBossSchema } from "../config/units/world-boss.schema";
import { yijieSchema } from "../config/units/yijie.schema";
import { zhenmoSchema } from "../config/units/zhenmo.schema";

export type { BossPhaseConfig, BossScriptsConfig } from "../config/units/boss-scripts.schema";
export type { EncountersConfig } from "../config/units/encounters.schema";
export type {
  HeroDungeonAbilityConfig, HeroDungeonAbilityEffectConfig, HeroDungeonConfig, HeroDungeonPolicyParams,
  HeroDungeonSeatConfig, HeroDungeonStageConfig,
} from "../config/units/hero-dungeon.schema";
export type { NpcConfig } from "../config/units/npc.schema";
export type { PanlongConfig } from "../config/units/panlong.schema";
export type { PveTierCurvesConfig } from "../config/units/pve-tier-curves.schema";
export type { MonsterSeatConfig, SquadsConfig } from "../config/units/squads.schema";
export type { SummonedTemplatesConfig, SummonedUnitTemplate, UnderworldCompanion } from "../config/units/summoned-templates.schema";
export type {
  TowerConfig, TowerFirstAppearance, TowerSpecialFloor, TowerSummonCurriculum,
} from "../config/units/tower.schema";
export type { WildSpeciesConfig } from "../config/units/wild-species.schema";
export type { WorldBossConfig } from "../config/units/world-boss.schema";
export type { YijieConfig, YijiePetArchetype } from "../config/units/yijie.schema";
export type {
  ZhenmoBossAIConfig, ZhenmoConfig, ZhenmoStage1AI, ZhenmoStage2AI, ZhenmoStage3AI, ZhenmoStage4AI, ZhenmoStage5AI,
  ZhenmoStage6AI, ZhenmoStageConfig, ZhenmoStageConfigMonster,
} from "../config/units/zhenmo.schema";

/** Root directory of the YAML config files */
export const CONFIG_ROOT = join(import.meta.dirname, "../config/units");

/** Every YAML file in config/units and the schema that defines it. */
export const CONFIG_SCHEMAS = {
  "boss-scripts.yaml": bossScriptsSchema,
  "encounters.yaml": encountersSchema,
  "hero-dungeon.yaml": heroDungeonSchema,
  "npc.yaml": npcSchema,
  "panlong.yaml": panlongSchema,
  "pve-tier-curves.yaml": pveTierCurvesSchema,
  "squads.yaml": squadsSchema,
  "summoned-templates.yaml": summonedTemplatesSchema,
  "tower.yaml": towerSchema,
  "wild-species.yaml": wildSpeciesSchema,
  "world-boss.yaml": worldBossSchema,
  "yijie.yaml": yijieSchema,
  "zhenmo.yaml": zhenmoSchema,
} as const;

export type ConfigFileName = keyof typeof CONFIG_SCHEMAS;
export type ConfigOf<F extends ConfigFileName> = z.infer<(typeof CONFIG_SCHEMAS)[F]>;
export type AllConfigs = { [F in ConfigFileName]: ConfigOf<F> };
export const CONFIG_FILE_NAMES = Object.keys(CONFIG_SCHEMAS) as ConfigFileName[];

/** Reads and parses one YAML file without validating it. */
export function readConfigYaml(file: ConfigFileName): unknown {
  return parse(readFileSync(join(CONFIG_ROOT, file), "utf-8"));
}

/**
 * Validates parsed data against the file's schema and returns one line per problem, `file: path: message`.
 * Validation does not transform: on success the caller keeps the parsed data as is, key order included.
 */
export function validateConfigData(file: ConfigFileName, data: unknown): string[] {
  const schema: z.ZodType = CONFIG_SCHEMAS[file];
  const result = schema.safeParse(data);
  return result.success ? [] : result.error.issues.map((issue) => formatIssue(file, schema, issue));
}

const cache = new Map<ConfigFileName, unknown>();

/** Loads, validates and caches one file; throws with every problem listed. */
function load<F extends ConfigFileName>(file: F): ConfigOf<F> {
  if (!cache.has(file)) {
    const data = readConfigYaml(file);
    const problems = validateConfigData(file, data);
    if (problems.length > 0) throw new Error(`Invalid config ${file}:\n${problems.join("\n")}`);
    cache.set(file, data);
  }
  return cache.get(file) as ConfigOf<F>;
}

export const getBossScriptsConfig = () => load("boss-scripts.yaml");
export const getEncountersConfig = () => load("encounters.yaml");
export const getHeroDungeonConfig = () => load("hero-dungeon.yaml");
export const getNpcConfig = () => load("npc.yaml");
export const getPanlongConfig = () => load("panlong.yaml");
export const getPveTierCurvesConfig = () => load("pve-tier-curves.yaml");
export const getSquadsConfig = () => load("squads.yaml");
export const getSummonedTemplates = () => load("summoned-templates.yaml");
export const getTowerConfig = () => load("tower.yaml");
export const getWildSpeciesConfig = () => load("wild-species.yaml");
export const getWorldBossConfig = () => load("world-boss.yaml");
export const getYijieConfig = () => load("yijie.yaml");
export const getZhenmoConfig = () => load("zhenmo.yaml");

/** Clears every config cache (mainly for tests); the next getter call reads the file again. */
export function clearConfigCache(): void {
  cache.clear();
}

type Issue = z.core.$ZodIssue;

function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((text, key) => typeof key === "number" ? `${text}[${key}]` : text ? `${text}.${String(key)}` : String(key), "");
}

function formatIssue(file: string, schema: z.ZodType, issue: Issue, prefix: readonly PropertyKey[] = []): string {
  const path = [...prefix, ...issue.path];
  if (issue.code === "unrecognized_keys") {
    const allowed = objectKeysAt(schema, path);
    return issue.keys.map((key) => `${file}: ${formatPath([...path, key])}: unknown field "${key}"`
      + (allowed ? `; allowed fields: ${allowed.join(", ")}` : "")).join("\n");
  }
  if (issue.code === "invalid_union") {
    // A branch whose problems are all inside the value matched its shape: report those problems with full paths.
    const matched = issue.errors.find((branch) => branch.length > 0 && branch.every((inner) => inner.path.length > 0));
    if (matched) return matched.map((inner) => formatIssue(file, schema, inner as Issue, path)).join("\n");
    const options = issue.errors.map((branch) => branch.map((inner) => inner.message).join(", "));
    return `${file}: ${formatPath(path) || "(root)"}: matches no allowed form: ${options.join(" | or | ")}`;
  }
  return `${file}: ${formatPath(path) || "(root)"}: ${issue.message}`;
}

/** Field names of the object schema found at a data path, for "allowed fields" hints. */
function objectKeysAt(schema: z.ZodType, path: readonly PropertyKey[]): string[] | undefined {
  let current: unknown = schema;
  for (const key of [...path, undefined]) {
    current = unwrap(current);
    const def = (current as { _zod: { def: Record<string, unknown> } })._zod.def;
    if (key === undefined) return def.type === "object" ? Object.keys(def.shape as object) : undefined;
    if (def.type === "object") current = (def.shape as Record<string, unknown>)[String(key)];
    else if (def.type === "array") current = def.element;
    else if (def.type === "record") current = def.valueType;
    else if (def.type === "tuple") current = (def.items as unknown[])[Number(key)];
    else return undefined;
    if (current === undefined) return undefined;
  }
  return undefined;
}

function unwrap(schema: unknown): unknown {
  let current = schema as { _zod: { def: Record<string, unknown> } };
  while (["optional", "nullable", "default", "readonly", "lazy"].includes(current._zod.def.type as string)) {
    current = (current._zod.def.type === "lazy" ? (current._zod.def.getter as () => unknown)() : current._zod.def.innerType) as typeof current;
  }
  return current;
}

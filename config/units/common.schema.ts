/**
 * Schema pieces shared by the files in config/units. Every YAML file there has a sibling `<name>.schema.ts` that is the
 * single source of truth for that file: its TypeScript type (z.infer), its validation and the meaning of every field.
 *
 * Rules for all schemas in this folder:
 * - Objects are strict: an unknown or misspelled field is an error, never silently ignored.
 * - Every field carries `.describe()`: what it controls, unit and range, and the default when it may be omitted.
 * - Schemas import only modules that import nothing at load time (sect-ids.ts, types.ts, experience-curve.ts), because
 *   rule modules read config while they load. Checks that need large registries (ability ids, skill ids, sect paths,
 *   boss scripts) live in `references.ts` and run in `npm run check:config` and the config test.
 * - Validation never transforms data: the loader returns the YAML as parsed, so key order in YAML is the order code sees.
 */
import { z } from "zod";
import { SECT_IDS, SECT_ROLES } from "../../rules/sect-ids";
import { MONSTER_COMMANDS, MONSTER_TREE_IDS, SUMMON_TRAITS, TOWER_MECHANIC_IDS } from "../../rules/types";
import { PLAYER_REALMS } from "../../rules/world/experience-curve";

/** Team position of a system unit; used for unit id numbering and boss detection (`-boss` ids). */
export const NPC_ROLES = ["boss", "output", "seal", "support"] as const;
export type NpcRole = (typeof NPC_ROLES)[number];

/** Ids of the shared PVE band presets in pve-tier-curves.yaml; the file must define exactly these. */
export const PVE_PRESET_IDS = ["boss", "physical", "spell", "control", "support", "tank", "slowSpell", "beast"] as const;
export type PvePresetId = (typeof PVE_PRESET_IDS)[number];

export const sectIdSchema = z.enum(SECT_IDS).describe("Sect id, one of the sects in rules/sect-ids.ts.");
export const sectRoleSchema = z.enum(SECT_ROLES)
  .describe("Combat role: physical, spell, control (sealer) or support. Picks the main attack band and move preference.");
export const npcRoleSchema = z.enum(NPC_ROLES)
  .describe("Team position: boss, output, seal or support. Only used for unit ids (`<prefix>-boss`, `-output-1` ...).");
export const towerMechanicIdSchema = z.enum(TOWER_MECHANIC_IDS)
  .describe("Unit mechanic id (rules/types.ts TOWER_MECHANIC_IDS); effects are resolved in resolve-round.ts and tower.ts.");
export const summonTraitSchema = z.enum(SUMMON_TRAITS).describe("Summon trait id (rules/types.ts SUMMON_TRAITS).");
export const playerRealmSchema = z.enum(PLAYER_REALMS).describe("Player realm: mortal, ascended or tribulated.");
export const pvePresetIdSchema = z.enum(PVE_PRESET_IDS).describe("Shared PVE band preset id from pve-tier-curves.yaml.");
export const monsterTreeIdSchema = z.enum(MONSTER_TREE_IDS).describe("Monster-only decision tree registered in monster-ai.ts.");

/** Native model ids are strings; quote numeric ones in YAML ("1180"), or YAML reads them as numbers and validation fails. */
export const modelIdSchema = z.string().min(1)
  .describe("Native model (appearance) id, a string; quote numeric ids in YAML. Appearance only: no effect on skills or values.");

/** Integer band of the PVE tier curves: 1 is highest and 5 lowest; values outside 1-5 extrapolate evenly. */
export const pveBandSchema = z.number().int()
  .describe("Integer band: 1 highest to 5 lowest; 0, -1 ... and 6, 7 ... extrapolate evenly (pve-tier-curves.ts).");
export const pveHpBandSchema = z.union([pveBandSchema, z.literal("boss")])
  .describe("HP band: an integer band, or \"boss\" for the special boss HP band (bossHp in pve-tier-curves.yaml).");
export const pveSpeedBandSchema = z.union([pveBandSchema, z.literal("slow")])
  .describe("Speed band: an integer band, or \"slow\" for the special slow band (slowSpeed in pve-tier-curves.yaml).");

/** The band set of one monster; mirrors PveRoleBands in pve-tier-curves.ts. */
export const pveRoleBandsSchema = z.strictObject({
  maxHp: pveHpBandSchema.describe("HP band (integer, or \"boss\")."),
  attack: pveBandSchema.describe("Main attack band: physical attack for the physical role, magic attack for the others."),
  physicalDefense: pveBandSchema.describe("Physical defense band."),
  magicDefense: pveBandSchema.describe("Magic defense band."),
  speed: pveSpeedBandSchema.describe("Speed band (integer, or \"slow\")."),
  physicalHit: pveBandSchema.optional().describe("Physical hit band. Default when omitted: band 3."),
  physicalDodge: pveBandSchema.optional().describe("Physical dodge band. Default when omitted: band 3."),
}).describe("Band set of one monster: each stat gets a band, the mode supplies the tier (pve-tier-curves.ts).");
export type PveRoleBandsConfig = z.infer<typeof pveRoleBandsSchema>;

/** Overrides of some bands on top of a preset; omitted stats keep the preset's band. */
export const pveBandOverridesSchema = pveRoleBandsSchema.partial()
  .describe("Band overrides applied on top of the preset; every stat is optional and keeps the preset band when omitted.");

/** Skill label -> action share in percent, drawn by the `skill-table` tree. */
export const skillWeightsSchema = z.record(z.string().min(1), z.number().positive())
  .describe("Skill weight table: ability label (the Chinese name, e.g. 普通攻击) -> action share in percent. Labels must "
    + "match an ability the unit carries; the `skill-table` tree draws by weight and redraws if the move cannot be used.");

export const monsterAiProfileSchema = z.strictObject({
  tree: monsterTreeIdSchema.optional()
    .describe("Monster-only decision tree. Default when omitted: the generic monster AI (or the encounter leader profile)."),
  commands: z.array(z.enum(MONSTER_COMMANDS)).min(1).optional()
    .describe("Allowed order categories: skill, special (rage skills), item. Default when omitted: skill and special."),
  skillWeights: skillWeightsSchema.optional()
    .describe("Skill weight table for the `skill-table` tree (label -> percent). Only read when tree is skill-table."),
  bossScript: z.string().min(1).optional()
    .describe("Boss phase script id, a key of boss-scripts.yaml scripts (e.g. tribulation:riyan). Default: no script."),
}).superRefine((profile, ctx) => {
  if (profile.skillWeights && profile.tree !== "skill-table") {
    ctx.addIssue({ code: "custom", path: ["skillWeights"], message: "skillWeights is only read by tree: skill-table; set tree: skill-table" });
  }
}).describe("Move configuration of one monster (rules/types.ts MonsterAiProfile).");

/** [sect id, path id] pair; the path must belong to the sect (checked in references.ts). */
export const sectPathPairSchema = z.tuple([
  sectIdSchema.describe("Sect id."),
  z.string().min(1).describe("Path (school) id inside that sect, see rules/sects.ts; it only sets the monster's combat role."),
]).describe("[sect id, path id] pair; the path must belong to the sect (checked by npm run check:config).");

/** [minimum, maximum] aptitude, both inclusive. */
export const aptitudeRangeSchema = z.tuple([
  z.number().int().positive().describe("Lowest generated aptitude, inclusive."),
  z.number().int().positive().describe("Highest generated aptitude, inclusive."),
]).refine(([low, high]) => low <= high, { message: "aptitude range must be [low, high] with low <= high" })
  .describe("[low, high] aptitude range, both inclusive.");

export const aptitudeRangesSchema = z.strictObject({
  attack: aptitudeRangeSchema.describe("Attack aptitude range."),
  defense: aptitudeRangeSchema.describe("Defense aptitude range."),
  health: aptitudeRangeSchema.describe("Health (stamina) aptitude range."),
  magic: aptitudeRangeSchema.describe("Magic (mana) aptitude range."),
  speed: aptitudeRangeSchema.describe("Speed aptitude range."),
}).describe("Aptitude ranges of one form (normal or variant), rules/summon-rules.ts SummonAptitudeRanges.");

/** Adds an issue for every repeated value in a list. */
export function refineUnique<T>(values: readonly T[], ctx: z.RefinementCtx, path: (string | number)[] = []): void {
  const seen = new Set<T>();
  values.forEach((value, index) => {
    if (seen.has(value)) ctx.addIssue({ code: "custom", path: [...path, index], message: `duplicate value ${JSON.stringify(value)}; values must be unique` });
    seen.add(value);
  });
}

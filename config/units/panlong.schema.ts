/**
 * panlong.yaml: Panlong Zhenzhu (盘龙镇柱), the weekly solo tower climb of 99 floors in 10 chapters, read by
 * rules/panlong.ts (and borrowed by world-boss.yaml for the world boss lineup).
 *
 * Belongs here: floor tables (boss name, sect, mechanic names), chapter themes and followers, how each mechanic name
 * is applied, boss move tables, boss/follower/summon looks, star-level reward and tier parameters.
 * Does NOT belong here: tier math, star 7-9 extras, the two-immunity split, reward formulas and rune drops
 * (rules/panlong.ts), mechanic effects (rules/tower.ts withTowerMechanics, resolve-round.ts), ability definitions
 * (rules/panlong-boss-abilities.ts), band presets (pve-tier-curves.yaml).
 * To add a mechanic name: add it under `mechanics`, then use it in a floor row or a chapter's themeMechanics.
 * Floor counts are fixed by the code: chapters 1-9 have 10 floors (floor 10 is the chapter boss), chapter 10 has 9.
 */
import { z } from "zod";
import {
  modelIdSchema, refineUnique, sectIdSchema, sectRoleSchema, skillWeightsSchema, towerMechanicIdSchema,
} from "./common.schema";

const mechanicNameSchema = z.string().min(1).describe("Mechanic name, a key of `mechanics`.");

const floorRowSchema = z.tuple([
  z.string().min(1).describe("Boss name (label); must have a look in bossModels and may have a bossSkillTables entry."),
  sectIdSchema.describe("Boss sect; the boss takes the sect path matching the chapter's preferredRole, else the first path."),
  z.array(mechanicNameSchema).describe("Mechanic names of this floor (keys of `mechanics`). Must be unique."),
]).describe("[boss name, sect id, mechanic names] of one floor.");

const modelPoolsSchema = z.partialRecord(sectRoleSchema, z.array(modelIdSchema).min(1).describe("Looks for seats of this role."))
  .refine((pools) => Object.keys(pools).length > 0, { message: "a pool needs at least one role" })
  .describe("Combat role -> looks; a seat picks pool[(floor + seat index) % length]. A role without a pool uses the "
    + "first listed pool.");

const chapterSchema = z.strictObject({
  index: z.number().int().min(1).max(10).describe("Chapter number 1-10; must equal the entry's position + 1."),
  theme: z.string().min(1).describe("Theme name shown to players."),
  scene: z.string().min(1).describe("Scene name shown to players."),
  preferredRole: sectRoleSchema
    .describe("The boss picks its sect path by this role; if the boss sect has no such role, its first path is used."),
  minionLabel: z.string().min(1).describe("Label of the four follower characters."),
  summonLabel: z.string().min(1).describe("Label of the five summon-type units."),
  minions: z.array(z.tuple([
    sectIdSchema.describe("Follower sect."),
    sectRoleSchema.describe("Follower combat role; control maps to the seal position, support to support, others to output."),
  ]).describe("[sect id, combat role] of one follower.")).length(4)
    .describe("Exactly four followers (seats 1-4); summon-type units 1-5 rotate through the same list."),
  themeMechanics: z.array(mechanicNameSchema)
    .describe("Mechanic names active on every floor themed by this chapter (chapter 10 floors use chapters 1-9 themes)."),
  dodgeBps: z.number().int().min(1).max(10_000).optional()
    .describe("Physical and magic dodge rate bonus (basis points) for the whole enemy side. Default: none."),
  speedBand: z.union([z.number().int(), z.literal("slow")]).optional()
    .describe("Speed band for the whole enemy side (integer band or \"slow\"). Default: each seat's preset speed."),
});

export const panlongSchema = z.strictObject({
  displayName: z.string().min(1).describe("Display name of the mode (PANLONG_DISPLAY_NAME)."),
  floorCount: z.number().int().describe("Total floors (PANLONG_FLOOR_COUNT); must equal 9 x 10 + 9 = 99."),
  minLevel: z.number().int().min(1)
    .describe("Minimum hero level to enter (PANLONG_MIN_LEVEL); the game server also uses it as the monster level when no hero is fielded."),
  maxStar: z.number().int().min(1).describe("Highest star level (PANLONG_MAX_STAR); stars run 1..maxStar."),
  starRewardMultipliers: z.array(z.number().positive())
    .describe("Silver and experience multiplier per star, index 0 = star 1; length must equal maxStar."),
  bossSoulPacks: z.array(z.number().int().min(1))
    .describe("Dragon soul packs on chapter boss floors per star, index 0 = star 1; length must equal maxStar."),
  firstStarTopTier: z.number().int().min(1).describe("Tier-curve segment end at star 1."),
  topTierStar: z.number().int().min(2).describe("Star whose segment ends at tier 99; higher stars stay at 99."),
  chapterFirstFloorShare: z.number().gt(0).lte(1)
    .describe("Share (0-1] of the segment end taken by a chapter's first floor; later floors rise evenly to the end."),
  chapterFloors: z.array(z.array(floorRowSchema).length(10).describe("Ten floors of one chapter; floor 10 is the chapter boss."))
    .length(9).describe("Chapters 1-9, floors 1-90."),
  finalChapterFloors: z.array(z.tuple([
    z.string().min(1).describe("Boss name; must have a look in bossModels."),
    sectIdSchema.describe("Boss sect."),
  ]).describe("[boss name, sect id]; floor 90 + n replays chapter n's boss mechanics and theme."))
    .length(9).describe("Chapter 10, floors 91-99."),
  chapters: z.array(chapterSchema).length(10).describe("Theme of each chapter, in chapter order."),
  mechanics: z.record(mechanicNameSchema, z.strictObject({
    seat: z.enum(["boss", "minion1", "minion3", "minions", "summons"])
      .describe("Where it hangs: boss, follower 1, follower 3, all four followers, or all five summon-type units."),
    id: towerMechanicIdSchema.optional().describe("Unit mechanic applied (exactly one of id / skillId)."),
    skillId: z.string().min(1).optional().describe("Summon skill book added (exactly one of id / skillId)."),
  }).refine((entry) => (entry.id === undefined) !== (entry.skillId === undefined), { message: "set exactly one of id or skillId" })
    .describe("How one mechanic name is applied."))
    .describe("Mechanic name -> seat and effect. Names are what floor rows and themes use."),
  finalBossExtraMechanics: z.array(mechanicNameSchema)
    .describe("Mechanic names added on floor 99 on top of the replayed chapter-9 boss mechanics."),
  bossSkillTables: z.record(z.string().min(1), z.strictObject({
    abilityIds: z.array(z.string().min(1)).min(1).describe("Ability ids added to the boss (checked by npm run check:config)."),
    skillWeights: skillWeightsSchema,
  }).describe("Extra abilities and skill weights; the boss switches to the skill-table tree."))
    .describe("Boss name -> boss-only move table. Bosses without an entry use their sect skills and the generic AI."),
  bossModels: z.record(z.string().min(1), modelIdSchema).describe("Boss name -> look. Every floor boss needs one."),
  minionModels: z.array(modelPoolsSchema).length(10).describe("Follower look pools per chapter, index = chapter - 1."),
  summonModels: z.array(modelPoolsSchema).length(10).describe("Summon-type unit look pools per chapter, index = chapter - 1."),
}).superRefine((config, ctx) => {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
  if (config.floorCount !== config.chapterFloors.length * 10 + config.finalChapterFloors.length) {
    issue(["floorCount"], `floorCount must be ${config.chapterFloors.length * 10 + config.finalChapterFloors.length} (chapter floors + final floors)`);
  }
  if (config.starRewardMultipliers.length !== config.maxStar) issue(["starRewardMultipliers"], `needs exactly maxStar (${config.maxStar}) entries`);
  if (config.bossSoulPacks.length !== config.maxStar) issue(["bossSoulPacks"], `needs exactly maxStar (${config.maxStar}) entries`);
  if (config.topTierStar > config.maxStar) issue(["topTierStar"], "must not exceed maxStar");
  const known = (name: string, path: (string | number)[]) => {
    if (!config.mechanics[name]) issue(path, `unknown mechanic "${name}"; define it under mechanics (known: ${Object.keys(config.mechanics).join(", ")})`);
  };
  const bosses = new Set<string>();
  config.chapterFloors.forEach((rows, chapter) => rows.forEach(([boss, , names], floor) => {
    bosses.add(boss);
    refineUnique(names, ctx, ["chapterFloors", chapter, floor, 2]);
    names.forEach((name, index) => known(name, ["chapterFloors", chapter, floor, 2, index]));
  }));
  config.finalChapterFloors.forEach(([boss]) => bosses.add(boss));
  config.chapters.forEach((chapter, index) => {
    if (chapter.index !== index + 1) issue(["chapters", index, "index"], `must be ${index + 1} (entries are in chapter order)`);
    chapter.themeMechanics.forEach((name, at) => known(name, ["chapters", index, "themeMechanics", at]));
  });
  config.finalBossExtraMechanics.forEach((name, index) => known(name, ["finalBossExtraMechanics", index]));
  for (const boss of bosses) if (!config.bossModels[boss]) issue(["bossModels"], `missing look for boss "${boss}"`);
  for (const name of Object.keys(config.bossModels)) if (!bosses.has(name)) issue(["bossModels", name], "no floor uses this boss name");
  for (const name of Object.keys(config.bossSkillTables)) if (!bosses.has(name)) issue(["bossSkillTables", name], "no floor uses this boss name");
});

export type PanlongConfig = z.infer<typeof panlongSchema>;

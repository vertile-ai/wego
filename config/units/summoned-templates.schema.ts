/**
 * summoned-templates.yaml: units created by skills during any battle (PVE and PVP): ninja hounds, the Xiaotian dog,
 * sword guardians and spirits, ox-head and horse-face, the mountain spirit guard.
 *
 * Belongs here: their labels, fixed panels, per-level stat coefficients, innate skill books and ghost revive HP.
 * Does not belong here: when and how they are summoned, model ids, traits, protection statuses, star-talent extra
 * skills and clone-type summons that copy another unit (all in rules/round/summoned-units.ts); sword guardian and
 * spirit labels come from the casting ability.
 * Add a template: only together with the summon function that reads it; an unread entry is rejected as unknown.
 */
import { z } from "zod";

const statSchema = z.number().int().min(0);
export const summonedBaseStatsSchema = z.strictObject({
  maxHp: z.number().int().min(1).describe("Max HP; the unit enters at full HP."),
  maxMp: statSchema.describe("Max MP; the unit enters at full MP."),
  physicalAttack: statSchema.describe("Physical attack."),
  physicalDefense: statSchema.describe("Physical defense."),
  magicAttack: statSchema.describe("Magic attack."),
  magicDefense: statSchema.describe("Magic defense."),
  speed: statSchema.describe("Speed."),
}).describe("Fixed panel of the summoned unit, independent of the caster's level.");

const ghostReviveHpSchema = z.number().int().min(0)
  .describe("HP the unit returns with if it revives from the ghost state (only units with a ghost-revive effect do).");

export const summonedUnitTemplateSchema = z.strictObject({
  label: z.string().min(1).describe("Display name of the summoned unit."),
  baseStats: summonedBaseStatsSchema,
  ghostReviveHp: ghostReviveHpSchema,
}).describe("Template of a unit with a fixed panel.");
export type SummonedUnitTemplate = z.infer<typeof summonedUnitTemplateSchema>;

const unlabeledTemplateSchema = z.strictObject({
  baseStats: summonedBaseStatsSchema,
  ghostReviveHp: ghostReviveHpSchema,
}).describe("Template of a unit whose label comes from the casting ability.");

export const underworldCompanionSchema = z.strictObject({
  label: z.string().min(1).describe("Display name."),
  statsPerLevel: z.strictObject({
    maxHp: z.number().positive().describe("Max HP per owner level; stat = floor(owner level x coefficient)."),
    physicalAttack: z.number().positive().describe("Physical attack per owner level."),
    physicalDefense: z.number().positive().describe("Physical defense per owner level."),
    magicDefense: z.number().positive().describe("Magic defense per owner level."),
    speed: z.number().positive().describe("Speed per owner level."),
  }).describe("Stat coefficients; MP and magic attack are always 0."),
  skillIds: z.array(z.string().min(1)).describe("Innate summon skill book ids (checked by npm run check:config); star talents add more on top."),
}).describe("Ox-head or horse-face summoned by Tongling Jue.");
export type UnderworldCompanion = z.infer<typeof underworldCompanionSchema>;

export const summonedTemplatesSchema = z.strictObject({
  ninjaHound: z.strictObject({
    labels: z.array(z.string().min(1)).min(1).describe("Possible names; one is drawn per summon."),
    baseStats: summonedBaseStatsSchema,
    ghostReviveHp: ghostReviveHpSchema,
  }).describe("Ninja hound summoned by the ninja soul formula."),
  xiaotianDog: summonedUnitTemplateSchema.describe("Hound summoned by the Tianshu Xiaotian dog set effect."),
  swordGuardian: unlabeledTemplateSchema.describe("Sword guardian (剑影守护); protects allies from the next round."),
  swordSpirit: unlabeledTemplateSchema.describe("Sword spirit (剑灵守护); like the guardian but can protect in the round it appears."),
  underworldCompanions: z.strictObject({
    oxHead: underworldCompanionSchema,
    horseFace: underworldCompanionSchema,
  }).describe("Ox-head and horse-face: two at Tongling level 70, otherwise one at random; cultivation copies the owner."),
  mountainSpirit: summonedUnitTemplateSchema.describe("Mountain spirit guard summoned by Xunshan Ling."),
}).describe("In-battle summoned unit templates.");
export type SummonedTemplatesConfig = z.infer<typeof summonedTemplatesSchema>;

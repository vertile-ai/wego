/**
 * pve-tier-curves.yaml: tier stat curves and band presets for every PVE mode (Zhenmo, Panlong, tower, encounters,
 * hero dungeon, stars ...). A monster designer picks one band per stat; the mode supplies the tier (1-99, no cap) and
 * level, and rules/pve-tier-curves.ts turns them into a panel.
 *
 * Belongs here: curve anchors (tau and [tier-1, tier-99] values per band), the special slow/boss bands, default bands
 * and the shared role presets. Does NOT belong here: the curve formula, tier clamping and level conversion
 * (rules/pve-tier-curves.ts, rules/level-curve.ts); mode-specific progression such as stage or floor bonuses (each mode's
 * own YAML/TS); per-monster band overrides (the mode's YAML, e.g. squads.yaml `bands`).
 * To add a preset: add its id to PVE_PRESET_IDS in common.schema.ts and an entry under `presets`.
 */
import { z } from "zod";
import { pveBandSchema, pvePresetIdSchema, pveRoleBandsSchema } from "./common.schema";

const anchorsSchema = z.tuple([
  z.number().nonnegative().describe("Value at tier 1 (level-119 panel)."),
  z.number().nonnegative().describe("Value at tier 99 (level-119 panel)."),
]).describe("[tier-1 value, tier-99 value] of one band, as level-119 panels.");

const curveSchema = z.strictObject({
  tau: z.number().positive()
    .describe("Curve steepness: S(t) = (1 - e^(-(t-1)/tau)) / (1 - e^(-98/tau)). Smaller tau rises faster early. Must be > 0."),
  bands: z.tuple([
    anchorsSchema.describe("Band 1 (highest)."),
    anchorsSchema.describe("Band 2."),
    anchorsSchema.describe("Band 3."),
    anchorsSchema.describe("Band 4."),
    anchorsSchema.describe("Band 5 (lowest)."),
  ]).superRefine((bands, ctx) => {
    for (let index = 1; index < bands.length; index += 1) {
      for (const column of [0, 1] as const) {
        if (bands[index]![column] > bands[index - 1]![column]) {
          ctx.addIssue({ code: "custom", path: [index, column], message: `band ${index + 1} must not exceed band ${index} (band 1 is highest, band 5 lowest)` });
        }
      }
    }
  }).describe("Anchors of bands 1 to 5, band 1 highest; bands outside 1-5 extrapolate from the 1-2 and 4-5 gaps."),
}).describe("Tier curve of one stat.");

export const pveTierCurvesSchema = z.strictObject({
  curves: z.strictObject({
    maxHp: curveSchema.describe("Max HP curve."),
    magicAttack: curveSchema.describe("Magic attack curve (main attack of spell, control and support monsters)."),
    physicalAttack: curveSchema.describe("Physical attack curve (main attack of physical monsters)."),
    physicalDefense: curveSchema.describe("Physical defense curve."),
    magicDefense: curveSchema.describe("Magic defense curve."),
    speed: curveSchema.describe("Speed curve."),
    physicalHit: curveSchema.describe("Physical hit curve; other levels scale with the reference hero's dodge growth."),
    physicalDodge: curveSchema.describe("Physical dodge curve; other levels scale with the reference hero's hit growth."),
  }).describe("One curve per stat; keys are fixed (PveCurveAttribute)."),
  slowSpeed: anchorsSchema
    .describe("[tier-1, tier-99] speed of the \"slow\" band; stays at the tier-99 value past tier 99. Uses the speed tau."),
  bossHp: anchorsSchema.describe("[tier-1, tier-99] HP of the \"boss\" HP band (level 119). Uses the maxHp tau."),
  defaultHitDodgeBand: pveBandSchema.describe("Band used for physicalHit / physicalDodge when a band set omits them."),
  offAttackBand: pveBandSchema
    .describe("Band of the attack type other than the main attack (only used by basic attacks), for every monster."),
  presets: z.record(pvePresetIdSchema, pveRoleBandsSchema.describe("Band set of this preset."))
    .describe("Shared role band presets, exactly the ids in PVE_PRESET_IDS. Modes pick one per seat and may override some bands."),
});

export type PveTierCurvesConfig = z.infer<typeof pveTierCurvesSchema>;

/**
 * wild-species.yaml: wild summon species for all modes (wild battles, Fengyao/Xiangyao encounters, transformation
 * cards, summon generation), read by rules/world/wild-encounters.ts, rules/native-wild-species.ts,
 * rules/mhxy-wild-species.ts and rules/celestial-general.ts.
 *
 * Belongs here: species identity, look, carry level and realm, innate/guaranteed/variant skills, aptitude ranges, and
 * the celestial general's skill pools and aptitudes. Does NOT belong here: map placement, encounter counts, level rolls
 * (rules/world/wild-encounters.ts), skill definitions (rules/summon-skill-catalog.ts, rules/mhxy-summon-skills.ts),
 * aptitude and panel formulas (rules/summon-rules.ts).
 * To add a species: append it at the end of nativeSpecies, mhxySpecies or species (order is iteration order) with
 * `id` equal to its key; skill ids are checked by npm run check:config.
 */
import { z } from "zod";
import { aptitudeRangesSchema, modelIdSchema, playerRealmSchema, refineUnique } from "./common.schema";

const skillIdSchema = z.string().min(1).describe("Summon skill id (checked by npm run check:config).");
const skillListSchema = z.array(skillIdSchema).superRefine((ids, ctx) => refineUnique(ids, ctx));

const speciesSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9-]+$/).describe("Species id; must equal the entry key."),
  name: z.string().min(1).describe("Species name shown in game."),
  modelId: modelIdSchema,
  carryLevel: z.number().int().min(0).describe("Carry level: the player level needed to field it; also centers the wild level roll."),
  requiredRealm: playerRealmSchema.optional()
    .describe("Realm needed to carry it (ascended tiers; tribulated also counts). Default: none."),
  role: z.enum(["spell"]).optional().describe("spell: wild monsters of this species fight with magic attack (NpcSummonSpec role). Default: physical."),
  skillIds: skillListSchema.min(1).describe("Innate skill pool; wild summons roll from it."),
  guaranteedSkillIds: skillListSchema.optional()
    .describe("Skills every wild summon of this species has and bred offspring keep. Default: capture guarantees the first innate skill; breeding keeps none."),
  variantSkillIds: skillListSchema.optional()
    .describe("Extra skill candidates of the variant form. Default: the generic variant skill pool."),
  aptitudeRanges: z.strictObject({
    normal: aptitudeRangesSchema,
    variant: aptitudeRangesSchema.optional().describe("Aptitude ranges of the variant form. Default: the generic variant aptitude 1404."),
  }).optional().describe("Aptitude ranges by form. Default: the generic wild aptitudes (normal 1300, variant 1404)."),
}).describe("One wild species.");

const speciesMapSchema = z.record(z.string().min(1), speciesSchema).superRefine((species, ctx) => {
  for (const [key, entry] of Object.entries(species)) {
    if (entry.id !== key) ctx.addIssue({ code: "custom", path: [key, "id"], message: `id must equal its key "${key}"` });
  }
});

export const wildSpeciesSchema = z.strictObject({
  nativeSpecies: speciesMapSchema.describe("Native species from the reference client bestiary (table 01320), id -> species."),
  mhxySpecies: speciesMapSchema
    .describe("Fantasy Westward Journey species from public material, id -> species; disabled skills are filtered at load time."),
  celestialGeneral: z.strictObject({
    level: z.number().int().min(0).describe("Carry level of the celestial general (CELESTIAL_GENERAL_LEVEL)."),
    guaranteedSkillIds: skillListSchema.min(1).describe("Innate skills every celestial general has."),
    optionalSkillIds: skillListSchema.describe("The other native skills; native skills = guaranteed + optional."),
    variantSkillIds: skillListSchema.describe("Skills a variant gains on top of its native skills."),
    aptitudeRanges: z.strictObject({
      normal: aptitudeRangesSchema,
      variant: aptitudeRangesSchema.describe("Aptitude ranges of the variant form."),
    }).describe("Celestial general aptitude ranges by form."),
  }).describe("Celestial general (天将) skill pools and aptitudes, rules/celestial-general.ts."),
  species: z.record(z.string().min(1), z.union([z.literal("nativeSpecies"), speciesSchema]))
    .describe("Species placed first in WILD_SPECIES, in this order; the string nativeSpecies reserves the position of a species defined in nativeSpecies."),
}).superRefine((config, ctx) => {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
  for (const id of Object.keys(config.mhxySpecies)) {
    if (config.nativeSpecies[id]) issue(["mhxySpecies", id], `species "${id}" is already defined in nativeSpecies`);
  }
  for (const [id, entry] of Object.entries(config.species)) {
    if (entry === "nativeSpecies") {
      if (!config.nativeSpecies[id]) issue(["species", id], `"${id}" is not defined in nativeSpecies`);
      continue;
    }
    if (entry.id !== id) issue(["species", id, "id"], `id must equal its key "${id}"`);
    if (config.nativeSpecies[id] || config.mhxySpecies[id]) issue(["species", id], `species "${id}" is already defined in nativeSpecies or mhxySpecies; use the string nativeSpecies to keep its position`);
  }
  const general = config.species["celestial-general"];
  if (!general || general === "nativeSpecies") {
    issue(["species"], "species must define celestial-general");
  } else {
    const native = [...config.celestialGeneral.guaranteedSkillIds, ...config.celestialGeneral.optionalSkillIds];
    if (JSON.stringify(general.skillIds) !== JSON.stringify(native)) issue(["species", "celestial-general", "skillIds"], `must equal celestialGeneral guaranteedSkillIds + optionalSkillIds: [${native.join(", ")}]`);
    if (general.carryLevel !== config.celestialGeneral.level) issue(["species", "celestial-general", "carryLevel"], `must equal celestialGeneral.level (${config.celestialGeneral.level})`);
  }
});

export type WildSpeciesConfig = z.infer<typeof wildSpeciesSchema>;

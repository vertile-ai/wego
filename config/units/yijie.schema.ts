/**
 * yijie.yaml: Yijie Taoxing (异界逃星) squads built by rules/yijie-squad.ts: five Tianxing heroes, each with a Dixing pet
 * and reserve pets.
 *
 * Belongs here: name pools, pet models and archetypes, reserves per star and the leader name suffixes.
 * Does not belong here: seat roles and sects (squads.yaml `yijie-squad`), boss phase scripts (boss-scripts.yaml),
 * star-general hero models (squads.yaml starHeroModelIds), panels (pve-tier-curves.yaml).
 * Add a pet archetype: append to petArchetypes; each pet draws one archetype uniformly.
 */
import { z } from "zod";
import { modelIdSchema, refineUnique, summonTraitSchema } from "./common.schema";

export const yijiePetArchetypeSchema = z.strictObject({
  role: z.enum(["physical", "spell"]).describe("Combat role of the pet: physical or spell (sets its main attack band)."),
  traits: z.array(summonTraitSchema).describe("Summon traits, e.g. summon.entryStrike / summon.entrySpell (entry attack)."),
  abilityIds: z.array(z.string().min(1)).min(1).describe("Summon ability ids the pet can use (checked by npm run check:config)."),
  skillIds: z.array(z.string().min(1)).describe("Summon skill book ids (passives); may be empty (checked by npm run check:config)."),
}).describe("One Dixing pet archetype.");
export type YijiePetArchetype = z.infer<typeof yijiePetArchetypeSchema>;

export const yijieSchema = z.strictObject({
  tianNames: z.array(z.string().min(1)).min(5)
    .describe("Tianxing names; shuffled per battle and the first five are used (label = name + 星 + leader suffix)."),
  diNames: z.array(z.string().min(1)).min(1).describe("Dixing names; each pet draws one (label = name + 星)."),
  petModels: z.array(modelIdSchema).min(1).describe("Pet models; each pet draws one."),
  petArchetypes: z.array(yijiePetArchetypeSchema).min(1).describe("Pet archetypes; each pet draws one uniformly."),
  reservePerHero: z.record(z.string().regex(/^[1-9]\d*$/), z.number().int().min(0))
    .describe("Star level -> reserve pets per Tianxing hero. Default for a star not listed: 1."),
  leaderSuffix: z.strictObject({
    default: z.string().describe("Leader suffix below 4 stars (may be empty)."),
    magic: z.string().describe("Leader suffix at 4 and 5 stars (·魔)."),
    god: z.string().describe("Leader suffix from 6 stars (·神)."),
  }).describe("Suffix appended to the leader's name by star level."),
}).superRefine((config, ctx) => {
  refineUnique(config.tianNames, ctx, ["tianNames"]);
  refineUnique(config.diNames, ctx, ["diNames"]);
}).describe("Yijie Taoxing config.");
export type YijieConfig = z.infer<typeof yijieSchema>;

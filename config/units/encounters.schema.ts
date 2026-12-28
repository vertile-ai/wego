/**
 * encounters.yaml: appearance defaults of field and story encounter squads built by rules/encounters.ts
 * (wild, zodiac, Tiangang, story battles).
 *
 * Belongs here: fallback hero and summon models and the zodiac chief dye colors.
 * Does not belong here: squad seats, roles and sects (squads.yaml), panels (pve-tier-curves.yaml), wild species (wild-species.yaml).
 * Add a zodiac dye: key = text contained in the encounter label (the zodiac name), value = three dye indexes.
 */
import { z } from "zod";
import { modelIdSchema } from "./common.schema";

export const encountersSchema = z.strictObject({
  encounterHeroModels: z.array(modelIdSchema).min(1)
    .describe("Hero models used in turn for hero seats that have no own model and no star-general pool."),
  encounterSummonModels: z.array(modelIdSchema).min(1)
    .describe("Summon models used in turn for summon seats without a model; template-free encounters add one generic beast per entry."),
  zodiacChiefDyeColors: z.record(z.string().min(1),
    z.tuple([
      z.number().int().min(0).describe("First dye index."),
      z.number().int().min(0).describe("Second dye index."),
      z.number().int().min(0).describe("Third dye index."),
    ]).describe("Three native dye indexes (observed in recorded zodiac battles)."))
    .describe("Zodiac name -> dye of the chief (model 1180); the first name contained in the encounter label wins."),
}).describe("Encounter appearance defaults.");
export type EncountersConfig = z.infer<typeof encountersSchema>;

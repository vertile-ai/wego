/**
 * npc.yaml: values shared by every system (monster) unit built through rules/npc-units.ts, in all PVE modes.
 *
 * Belongs here: monster cultivation, starting rage and the ids of the two rage skills monsters carry.
 * Does not belong here: panels (pve-tier-curves.yaml bands), sect skills (rules/sects.ts), mode line-ups (their own files).
 * Add a field: only together with the npc-units.ts code that reads it.
 */
import { z } from "zod";

export const npcSchema = z.strictObject({
  npcCultivationAtMaxLevel: z.number().int().min(0).max(30)
    .describe("Attack, defense and magic-defense cultivation of a level-99 (balance reference) monster; scales linearly with level, capped at 30."),
  monsterRage: z.number().int().min(0).describe("Rage every system unit and summoned monster enters battle with."),
  adversityAbilityId: z.string().min(1)
    .describe("Group cleanse rage skill (Nijing) carried by bosses and support/control monsters; must be an ability id."),
  supportUnsealAbilityId: z.string().min(1)
    .describe("Single-target unseal rage skill carried by support-role hero monsters; must be an ability id."),
}).describe("Shared system unit values.");
export type NpcConfig = z.infer<typeof npcSchema>;

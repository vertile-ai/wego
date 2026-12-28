/**
 * world-boss.yaml: the server-wide world boss (罗睺) built by rules/world-boss.ts.
 *
 * Belongs here: display name, which Panlong floor and star the line-up is borrowed from, and the damage scale by level.
 * Does not belong here: the line-up itself (panlong.yaml floor), HP pool and reward logic (world-boss.ts, server).
 */
import { z } from "zod";

export const worldBossSchema = z.strictObject({
  displayName: z.string().min(1).describe("Display name of the world boss."),
  panlongFloor: z.number().int().min(1)
    .describe("Panlong floor whose boss and minions are borrowed; must exist in panlong.yaml (checked by npm run check:config)."),
  panlongStar: z.number().int().min(1).describe("Panlong star level of the borrowed line-up (1 to panlong.yaml maxStar)."),
  damageScale: z.strictObject({
    lowBandMaxLevel: z.number().int().min(1).describe("Attacker levels up to this use lowBandScaleBps, higher levels defaultScaleBps."),
    lowBandScaleBps: z.number().int().positive().describe("Damage multiplier in basis points for low-level attackers (measured calibration)."),
    defaultScaleBps: z.number().int().positive().describe("Damage multiplier in basis points for other attackers (10000 = unchanged)."),
  }).describe("Damage players deal to the boss, scaled per hit by the attacker's own level."),
}).describe("World boss config.");
export type WorldBossConfig = z.infer<typeof worldBossSchema>;

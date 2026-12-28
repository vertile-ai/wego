/**
 * boss-scripts.yaml: boss phase scripts (shout lines, triggers, announced ultimates) for Tiangang stars, stargazers,
 * the tribulation finale and Yijie Taoxing, read by rules/star-boss-scripts.ts, monster-ai.ts and round/star-boss.ts.
 *
 * Belongs here: per script the phases (id, speaker, line, trigger, ultimate ability id, mark/repeat/retry/guard/idle/
 * berserk flags) and the shared numbers of announced ultimates. Does NOT belong here: ultimate ability definitions and
 * their parameters (starBossAbilities in rules/star-boss-scripts.ts), how they resolve (rules/round/star-boss.ts),
 * which star level activates a script (tiangangBossScript / yijieBossScript in rules/star-boss-scripts.ts).
 * To add a script: add phases under `tiangang` (keyed by star name, id becomes "tiangang:<name>") or under `scripts`
 * (keyed by the full id), then point a seat or mode at that id.
 */
import { z } from "zod";
import { refineUnique } from "./common.schema";

const triggerSchema = z.union([
  z.strictObject({
    hpAtMost: z.number().gt(0).lte(1).describe("Shout once when own HP ratio is at most this (0 < x <= 1)."),
  }).describe("HP threshold trigger."),
  z.strictObject({
    every: z.number().int().min(1).describe("Round interval (>= 1)."),
    offset: z.number().int().min(0).describe("Shout whenever round % every === offset; 0 <= offset < every."),
  }).refine((trigger) => trigger.offset < trigger.every, { message: "offset must be smaller than every", path: ["offset"] })
    .describe("Round interval trigger, shouts every time it comes around."),
  z.strictObject({
    round: z.number().int().min(1).describe("Shout once on this battle round (>= 1)."),
  }).describe("Fixed round trigger."),
  z.strictObject({
    alliesDown: z.literal(true).describe("true: shout once when every allied character other than itself is down."),
  }).describe("All allies down trigger."),
  z.strictObject({
    allyDown: z.enum(["each", "first"])
      .describe("each: shout for every fallen allied character; first: shout once for the first one."),
  }).describe("Ally down trigger."),
  z.strictObject({
    foesSealedAtLeast: z.number().int().min(1).describe("Shout when at least this many opposing units are sealed."),
    cooldown: z.number().int().min(0).describe("Minimum rounds between two shouts of this phase."),
  }).describe("Sealed foes trigger."),
]).describe("When to shout; exactly one of the trigger shapes.");

const phaseSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/).describe("Phase id, unique inside its script; shout records refer to it."),
  speaker: z.string().min(1)
    .describe("Speaker name shown with the line; voice lines are looked up by speaker + line, so keep it fixed per boss."),
  line: z.string().min(1).describe("Shout line (Chinese). Reuse a line with a YAML anchor when two phases share it."),
  trigger: triggerSchema,
  abilityId: z.string().min(1).optional()
    .describe("Ultimate cast the round after the shout (an id in starBossAbilities or any ability). Default: shout only."),
  mark: z.literal(true).optional()
    .describe("true: the shout names one enemy character; next round's single-target ultimate hits them. Needs abilityId."),
  repeatEvery: z.number().int().min(1).optional()
    .describe("After the shout, cast the ultimate every this many rounds (first in the round after the shout). "
      + "Default: cast once. Needs abilityId; not with retryUntilCast."),
  retryUntilCast: z.literal(true).optional()
    .describe("true: if a seal blocks the ultimate, retry every round until it is cast. Needs abilityId."),
  guardBps: z.number().int().min(1).max(10_000).optional()
    .describe("Damage reduction on the boss in basis points (1-10000) before the phase change: with an ultimate until it "
      + "is cast, without one until the shout. Default: none."),
  idleBefore: z.literal(true).optional().describe("true: before the shout the boss only defends and does not act."),
  berserk: z.literal(true).optional().describe("true: after the shout the boss only uses its highest-power damage skill."),
}).superRefine((phase, ctx) => {
  for (const key of ["mark", "repeatEvery", "retryUntilCast"] as const) {
    if (phase[key] !== undefined && !phase.abilityId) {
      ctx.addIssue({ code: "custom", path: [key], message: `${key} only applies to an ultimate; set abilityId or remove ${key}` });
    }
  }
  if (phase.repeatEvery !== undefined && phase.retryUntilCast) {
    ctx.addIssue({ code: "custom", path: ["repeatEvery"], message: "repeatEvery is ignored when retryUntilCast is set; keep one" });
  }
}).describe("One phase of a boss script.");
export type BossPhaseConfig = z.infer<typeof phaseSchema>;

const phasesSchema = z.array(phaseSchema).min(1).superRefine((phases, ctx) => {
  refineUnique(phases.map((phase) => phase.id), ctx);
}).describe("Phases of one script, checked in order each round (the first due phase shouts).");

export const bossScriptsSchema = z.strictObject({
  constants: z.strictObject({
    spellPower: z.number().positive().describe("Power of announced group spells (and the base of stepped/guxing spells)."),
    singlePower: z.number().positive().describe("Power of announced single-target spells (chengtian)."),
    reviveHpBps: z.number().int().min(1).max(10_000).describe("Share of max HP (basis points) restored by boss revives."),
    guardBps: z.number().int().min(1).max(10_000)
      .describe("Standard pre-phase damage reduction (basis points); phases reuse it with the YAML alias *guardBps."),
  }).describe("Numbers shared by the announced ultimates."),
  tiangang: z.record(z.string().regex(/^[^:]+(:六星)?$/), phasesSchema)
    .describe("Tiangang star name -> phases; the script id is \"tiangang:<key>\". A \"<name>:六星\" key replaces <name> at six stars."),
  scripts: z.record(z.string().min(1), phasesSchema)
    .describe("Other scripts keyed by their full script id (e.g. stargazer:huntian, yijie-mo)."),
}).superRefine((config, ctx) => {
  for (const id of Object.keys(config.scripts)) {
    if (id.startsWith("tiangang:")) ctx.addIssue({ code: "custom", path: ["scripts", id], message: "tiangang:* scripts belong under tiangang, keyed by star name" });
  }
});

export type BossScriptsConfig = z.infer<typeof bossScriptsSchema>;

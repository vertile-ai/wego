/**
 * zhenmo.yaml: Zhenmo Weidao (镇魔卫道), six stages chained in one battle plus hidden stage seven, read by rules/zhenmo.ts,
 * rules/zhenmo-boss-abilities.ts and rules/monster-ai.ts.
 *
 * Belongs here: tier range and thresholds, stage bonuses, boss skill power, front-row size, Zhenmo band presets,
 * boss round timelines (which ability on which round), stage rosters with looks, observed minion skill shares and
 * reward bases. Does NOT belong here: boss ability definitions (rules/zhenmo-boss-abilities.ts), the stage bonus and
 * reward formulas, skill matching and the hidden-stage condition (rules/zhenmo.ts), curve values (pve-tier-curves.yaml).
 * To add a minion: add an entry under its stage's `minions` with a unique key; give `count` for identical copies.
 */
import { z } from "zod";
import { modelIdSchema, npcRoleSchema, pveBandOverridesSchema, pvePresetIdSchema, sectIdSchema, summonTraitSchema } from "./common.schema";

const presetKeySchema = z.string().min(1).describe("Zhenmo preset key, a key of `presets`.");

const monsterFields = {
  key: z.string().regex(/^[a-z0-9-]+$/).describe("Stable unit id suffix; with count > 1 the copies get -1, -2 ... suffixes."),
  label: z.string().min(1).describe("Monster name shown in battle."),
  sect: sectIdSchema.nullable()
    .describe("Sect; the monster owns all its sect skills. null: no sect, normal attacks only (and it stands in the back row)."),
  path: z.string().min(1).optional()
    .describe("Sect path that sets the combat role; required when sect is set, absent when sect is null (role physical). "
      + "Must belong to the sect (checked by npm run check:config)."),
  model: modelIdSchema,
  traits: z.array(summonTraitSchema).min(1).optional()
    .describe("Summon traits; a monster with traits stands in the back row as a summon-type unit (e.g. summon.delayedRevive "
      + "ghosts revive at full HP). Default: none."),
  skills: z.record(z.string().min(1), z.number().positive()).optional()
    .describe("Observed skills and their share in percent: generation keeps only these (plus normal attack, defend and "
      + "Nijing) and uses the shares as the skill-table weights. Labels are matched against own sect skills, then Zhenmo "
      + "boss skills, then rage skills (checked by npm run check:config). Default: all sect skills, generic AI."),
};

function refinePath(monster: { sect: string | null; path?: string }, ctx: z.RefinementCtx): void {
  if (monster.sect !== null && monster.path === undefined) ctx.addIssue({ code: "custom", path: ["path"], message: "path is required when sect is set" });
  if (monster.sect === null && monster.path !== undefined) ctx.addIssue({ code: "custom", path: ["path"], message: "a monster without a sect has no path; remove it" });
}

const minionSchema = z.strictObject({
  ...monsterFields,
  count: z.number().int().min(2).optional().describe("Number of identical copies. Default: 1."),
  preset: presetKeySchema.optional().describe("Zhenmo preset key (bands and team position). Default: physicalDamage."),
}).superRefine(refinePath).describe("One minion entry.");

const bossSchema = z.strictObject(monsterFields).superRefine(refinePath)
  .describe("Stage boss: always uses the boss preset; stages 1-6 bosses follow the bossAI timeline.");

const stageSchema = z.strictObject({
  index: z.number().int().min(1).describe("Stage number; entries are in order, index = position + 1."),
  name: z.string().min(1).describe("Stage name shown to players."),
  subtitle: z.string().min(1).describe("Stage subtitle shown to players."),
  hidden: z.boolean().describe("true: hidden stage, not listed, follows only when unlocked (see hiddenStageTier)."),
  reward: z.strictObject({
    silver: z.number().int().nonnegative().describe("Silver at tier 1; scaled by 1 + (tier - 1) x rewardTierStep."),
    experience: z.number().int().nonnegative().describe("Character experience at tier 1; scaled the same way."),
  }).describe("Base stage reward at tier 1, granted when the stage is cleared."),
  boss: bossSchema,
  minions: z.array(minionSchema).min(1).describe("Minions in roster order after the boss."),
  extraMinion: minionSchema.optional()
    .describe("Extra minion from extraMinionTier on (no count). Default: none."),
});

export const zhenmoSchema = z.strictObject({
  minTier: z.number().int().min(1).describe("Lowest tier."),
  maxTier: z.number().int().min(1).describe("Highest tier; tiers are clamped to [minTier, maxTier]."),
  hiddenStageTier: z.number().int().describe("Tier from which clearing stage six with all heroes alive unlocks hidden stage seven."),
  extraMinionTier: z.number().int().describe("Tier from which stages with an extraMinion field it (WEGO setting)."),
  visibleStages: z.number().int().min(1)
    .describe("Number of public stages; stages above it are hidden and their bosses get no bossAI timeline."),
  rewardTierStep: z.number().nonnegative().describe("Reward growth per tier above 1 (0.05 = +5% per tier)."),
  stageHpStep: z.number().nonnegative().describe("HP bonus per stage deeper (0.02 = +2%); hidden stage seven counts as stage seven."),
  stageStatStep: z.number().nonnegative()
    .describe("Attack, defense and speed bonus per stage deeper; slow-band speed, hit and dodge get no bonus."),
  monsterSkillLevel: z.number().int().min(1).describe("Minimum sect skill level of Zhenmo monsters (post-ascension level)."),
  bossSpellPower: z.number().positive().describe("Power of Zhenmo boss group spells (ZHENMO_BOSS_SPELL_POWER)."),
  bossSinglePower: z.number().positive().describe("Power of Zhenmo boss single-target spells (ZHENMO_BOSS_SINGLE_POWER)."),
  frontRow: z.number().int().min(1).max(5).describe("Front-row slots (1-5) for monsters with a sect and no traits."),
  presets: z.record(z.string().min(1), z.strictObject({
    base: pvePresetIdSchema.describe("Shared preset from pve-tier-curves.yaml whose bands this preset starts from."),
    bands: pveBandOverridesSchema.optional().describe("Bands replacing the base preset's. Default: none."),
    role: npcRoleSchema.describe("Team position of monsters using this preset (unit ids, boss detection)."),
  }).describe("One Zhenmo preset."))
    .describe("Zhenmo preset key -> base preset, overrides and team position. Must contain boss and physicalDamage."),
  bossAI: z.strictObject({
    stage1: z.strictObject({
      oddRoundAbility: z.string().min(1).describe("Label of the boss's own skill cast on odd rounds."),
      evenRoundAbilityId: z.string().min(1).describe("Ability id cast on even rounds."),
    }).describe("Stage 1: odd rounds own skill by label, even rounds the given ability."),
    stage2: z.strictObject({
      turn1AbilityId: z.string().min(1).describe("Ability id cast on the entry round (no targets)."),
      turn2to3AbilityId: z.string().min(1).describe("Ability id cast from round 2 through turn2to3Threshold."),
      turn2to3Threshold: z.number().int().min(2).describe("Last round (since entry) of the turn2to3 ability."),
      turn2to3TargetCount: z.number().int().min(1).describe("Random targets of the turn2to3 ability."),
      laterAbilityId: z.string().min(1).describe("Ability id cast afterwards on one random target."),
    }).describe("Stage 2 timeline, by rounds since the boss entered."),
    stage3: z.strictObject({
      specialTurnModulo: z.number().int().min(1).describe("Special round cadence: turn % modulo === remainder."),
      specialTurnRemainder: z.number().int().min(0).describe("Remainder that marks a special round (< modulo)."),
      specialAbilityId: z.string().min(1).describe("Ability id cast on special rounds (all foes)."),
      normalAbilityId: z.string().min(1).describe("Ability id cast on other rounds."),
      normalTargetCount: z.number().int().min(1).describe("Random targets of the normal ability."),
    }).refine((stage) => stage.specialTurnRemainder < stage.specialTurnModulo, { message: "specialTurnRemainder must be smaller than specialTurnModulo", path: ["specialTurnRemainder"] })
      .describe("Stage 3 timeline."),
    stage4: z.strictObject({
      oddRoundAbilityId: z.string().min(1).describe("Ability id cast on odd rounds at the lowest-HP-ratio hero."),
      evenRoundAbilityId: z.string().min(1).describe("Ability id cast on even rounds."),
      evenTargetCount: z.number().int().min(1).describe("Random targets of the even-round ability."),
    }).describe("Stage 4 timeline."),
    stage5: z.strictObject({
      oddRoundAbilityId: z.string().min(1).describe("Ability id cast on odd rounds (all foes)."),
      evenRoundAbilityId: z.string().min(1).describe("Ability id cast on even rounds at one random foe."),
    }).describe("Stage 5 timeline."),
    stage6: z.strictObject({
      oddRoundAbilityId: z.string().min(1).describe("Ability id cast on odd rounds (all foes)."),
      evenChoice1AbilityId: z.string().min(1).describe("Even-round option 1, chosen with evenChoiceProbability."),
      evenChoice1TargetCount: z.number().int().min(1).describe("Random targets of option 1."),
      evenChoice2AbilityId: z.string().min(1).describe("Even-round option 2 (otherwise), at one random foe."),
      evenChoiceProbability: z.number().min(0).max(1).describe("Chance (0-1) of option 1 on even rounds."),
    }).describe("Stage 6 timeline."),
  }).describe("Round timelines of the stage 1-6 bosses (the zhenmo-boss tree in rules/monster-ai.ts). Ability ids are "
    + "checked by npm run check:config. When sealed, the boss falls back to its role tree."),
  stages: z.array(stageSchema).min(1).describe("Stages in order; hidden stages come after the visible ones."),
}).superRefine((config, ctx) => {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
  if (config.minTier > config.maxTier) issue(["minTier"], "minTier must not exceed maxTier");
  for (const key of ["hiddenStageTier", "extraMinionTier"] as const) {
    if (config[key] < config.minTier || config[key] > config.maxTier) issue([key], `must be within [minTier, maxTier] = [${config.minTier}, ${config.maxTier}]`);
  }
  for (const key of ["boss", "physicalDamage"]) if (!config.presets[key]) issue(["presets"], `preset "${key}" is required (used as default)`);
  if (config.visibleStages !== 6) issue(["visibleStages"], "bossAI defines exactly stages 1-6, so visibleStages must be 6");
  config.stages.forEach((stage, index) => {
    const path = ["stages", index];
    if (stage.index !== index + 1) issue([...path, "index"], `must be ${index + 1} (stages are in order)`);
    if (stage.hidden !== (stage.index > config.visibleStages)) issue([...path, "hidden"], `stages above visibleStages (${config.visibleStages}) are hidden, the others are not`);
    const keys = new Set<string>([stage.boss.key]);
    const minions = [...stage.minions.map((minion, at) => [minion, ["minions", at]] as const),
      ...(stage.extraMinion ? [[stage.extraMinion, ["extraMinion"]] as const] : [])];
    for (const [minion, at] of minions) {
      if (minion.preset !== undefined && !config.presets[minion.preset]) issue([...path, ...at, "preset"], `unknown preset "${minion.preset}"; known: ${Object.keys(config.presets).join(", ")}`);
      const expanded = (minion.count ?? 1) === 1 ? [minion.key] : Array.from({ length: minion.count! }, (_, n) => `${minion.key}-${n + 1}`);
      for (const key of expanded) {
        if (keys.has(key)) issue([...path, ...at, "key"], `unit key "${key}" is already used in this stage`);
        keys.add(key);
      }
    }
    if (stage.extraMinion?.count !== undefined) issue([...path, "extraMinion", "count"], "extraMinion is a single monster; remove count");
  });
});

export type ZhenmoConfig = z.infer<typeof zhenmoSchema>;
export type ZhenmoStageConfig = ZhenmoConfig["stages"][number];
export type ZhenmoStageConfigMonster = z.infer<typeof minionSchema>;
export type ZhenmoBossAIConfig = ZhenmoConfig["bossAI"];
export type ZhenmoStage1AI = ZhenmoBossAIConfig["stage1"];
export type ZhenmoStage2AI = ZhenmoBossAIConfig["stage2"];
export type ZhenmoStage3AI = ZhenmoBossAIConfig["stage3"];
export type ZhenmoStage4AI = ZhenmoBossAIConfig["stage4"];
export type ZhenmoStage5AI = ZhenmoBossAIConfig["stage5"];
export type ZhenmoStage6AI = ZhenmoBossAIConfig["stage6"];

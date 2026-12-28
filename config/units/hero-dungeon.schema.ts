/**
 * hero-dungeon.yaml: the ten-stage hero dungeon (英雄副本) PVE mode.
 *
 * Belongs here: stage and wave line-ups (seats), the shared rewrite-pen and helper seat templates, dungeon-only
 * abilities (plain AbilityDefinition objects using existing effect kinds) and the numeric thresholds of the dungeon AI.
 * Does not belong here: AI decision logic and which ability each policy casts (hero-dungeon-ai.ts), run flow, pen
 * rewrites, bandit weakness and rescue scripts (hero-dungeon.ts), the shared band presets and tier curves
 * (pve-tier-curves.yaml), seat panels (computed from bands, never written here).
 * Add a seat: append an object to a wave (or the string `rewrite-pen` for the stage's pen); give it a policy and role,
 * and only the bands it changes. Add an ability: add an entry under `abilities` whose key equals its `id`.
 */
import { z } from "zod";
import { ABILITY_TAGS, ACTION_RESTRICTIONS, CLEANSE_MODES, TARGET_SELECTIONS, TARGET_SIDES } from "../../rules/types";
import { pveBandOverridesSchema, refineUnique, sectRoleSchema } from "./common.schema";

/** Seat AI policies handled by the switch in hero-dungeon-ai.ts. */
export const HERO_DUNGEON_POLICIES = [
  "inert", "physical", "basic-physical", "underworld", "spell", "poison", "seal", "healer",
  "swordsman", "king", "output-lock", "pet-breaker", "charged-spell", "controller",
] as const;
/** What happens to a seat when the rewrite pen is broken (hero-dungeon.ts). */
export const HERO_DUNGEON_REWRITES = ["escape", "convert-healer", "convert-caster", "convert-blessing"] as const;
/** Basis of a seat: whether its role follows the reference game; seat placement is always a project setting. */
export const HERO_DUNGEON_CERTAINTIES = ["reference-role-project-seat", "project-role-project-seat"] as const;

const seatFields = {
  name: z.string().min(1).describe("Display name of the unit (label in battle)."),
  referenceName: z.string().min(1).describe("Name of the matching unit in the reference game, provenance only (shown in the catalog)."),
  policy: z.enum(HERO_DUNGEON_POLICIES)
    .describe("AI policy: which dungeon abilities the unit uses and how it targets (hero-dungeon-ai.ts dungeonPolicyOrder)."),
  role: sectRoleSchema.describe("Combat role: picks the role band preset (pve-tier-curves.yaml presets) and which attack is the main one."),
  bands: pveBandOverridesSchema.optional()
    .describe("Band overrides on top of the role preset (or the boss preset for bossSeatIds). Default when omitted: the preset unchanged."),
  certainty: z.enum(HERO_DUNGEON_CERTAINTIES)
    .describe("Basis: reference-role-project-seat = role follows the reference game; project-role-project-seat = WEGO setting."),
};

export const heroDungeonSeatSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/).refine((id) => id !== "rewrite-pen" && id !== "old-monk", {
    message: "ids rewrite-pen and old-monk are reserved; write the string `rewrite-pen` in a wave for the stage's pen",
  }).describe("Seat id, unique in its wave; becomes part of the unit id and is matched by bossSeatIds, controller and AI code."),
  ...seatFields,
  fragileHpScale: z.number().positive().max(1).optional()
    .describe("Mechanism units only: HP is this share of the curve HP (0-1]. Default when omitted: 1 (full curve HP)."),
  ghost: z.literal(true).optional()
    .describe("Ghost unit (dungeonGhost): Qixing Fangcun deals 2.5x damage to it and ghost seals can target it. Default: not a ghost."),
  bandit: z.literal(true).optional()
    .describe("Bandit: each bandit death lowers every enemy's defenses by 15% of the lower defense, stacking. Default: not a bandit."),
  rewrite: z.enum(HERO_DUNGEON_REWRITES).optional()
    .describe("Effect when the rewrite pen breaks and this seat is chosen: escape (leaves) or convert-* (joins our side; "
      + "convert-healer also gets first move, convert-blessing gives our heroes +15% spell damage). Default: cannot be rewritten."),
}).describe("One enemy seat of a wave.");
export type HeroDungeonSeatConfig = z.infer<typeof heroDungeonSeatSchema>;

const waveEntrySchema = z.union([z.literal("rewrite-pen"), heroDungeonSeatSchema])
  .describe("A seat object, or the string `rewrite-pen` for the stage's rewrite pen (rewritePenSeat with fragileHpScale = penHpScale).");

export const heroDungeonStageSchema = z.strictObject({
  stage: z.number().int().min(1).describe("Stage number, 1 to stageCount; stages must be listed in order."),
  id: z.string().regex(/^[a-z0-9-]+$/).describe("Stable stage id (kebab-case)."),
  name: z.string().min(1).describe("Display name of the stage."),
  referenceName: z.string().min(1).describe("Name of the matching battle in the reference game, provenance only."),
  penQuota: z.number().int().min(0)
    .describe("How many times breaking the rewrite pen rewrites an enemy seat; the pen revives while uses stay below the quota."),
  penHpScale: z.number().min(0).max(1)
    .describe("HP share of this stage's rewrite pen, for `rewrite-pen` wave entries and the pen exposed by exposureDamageBps."),
  exposureDamageBps: z.number().int().min(1).max(10_000).optional()
    .describe("Basis points of the boss's (judge on stage 6, ledger otherwise) max HP that players must deal before the rewrite "
      + "pen appears mid-battle. Default when omitted: the pen is never exposed this way."),
  controller: z.string().min(1).optional()
    .describe("Seat id of the untargetable controller of this stage; it must be a seat in one of the stage's waves. Default: none."),
  waves: z.array(z.array(waveEntrySchema).min(1).max(10).describe("Seats of one wave, in build order (at most 10)."))
    .min(1).describe("Waves of the stage in order; the next wave enters when the previous one is cleared."),
}).superRefine((stage, ctx) => {
  stage.waves.forEach((wave, index) => refineUnique(wave.map((seat) => typeof seat === "string" ? seat : seat.id), ctx, ["waves", index]));
  const ids = stage.waves.flat().map((seat) => typeof seat === "string" ? seat : seat.id);
  if (stage.controller !== undefined && !ids.includes(stage.controller)) {
    ctx.addIssue({ code: "custom", path: ["controller"], message: `controller "${stage.controller}" is not a seat id of this stage` });
  }
  if (ids.includes("rewrite-pen") && stage.penHpScale <= 0) {
    ctx.addIssue({ code: "custom", path: ["penHpScale"], message: "a stage with a rewrite-pen seat needs penHpScale > 0" });
  }
}).describe("One dungeon stage.");
export type HeroDungeonStageConfig = z.infer<typeof heroDungeonStageSchema>;

/** Seat templates whose ids the code matches literally. */
const templateSeatSchema = <Id extends string>(id: Id, description: string) => z.strictObject({
  id: z.literal(id).describe(`Seat id; code matches "${id}" literally.`),
  ...seatFields,
}).describe(description);

const damageKindSchema = z.enum(["physical", "magic"]).describe("Damage type: physical or magic.");
const basePowerSchema = z.number().int().positive().describe("Base power of the hit (the skill power term of the damage formula).");
const remainingRoundsSchema = z.number().int().min(1).describe("Rounds the status lasts.");

const damageEffectSchema = z.strictObject({
  kind: z.literal("damage").describe("Single damage roll on each target (round/damage.ts)."),
  damageKind: damageKindSchema,
  basePower: basePowerSchema,
}).describe("Damage effect.");
const multiDamageEffectSchema = z.strictObject({
  kind: z.literal("multiDamage").describe("Several hits on each target."),
  accuracyCheck: z.literal("per-hit").describe("Hit is checked per hit; a dodged hit does not cancel later hits."),
  damageKind: damageKindSchema,
  basePower: basePowerSchema,
  hits: z.number().int().min(2).describe("Number of hits on each target."),
}).describe("Multi-hit damage effect.");
const healEffectSchema = z.strictObject({
  kind: z.literal("heal").describe("Heals each target."),
  amount: z.number().int().positive().describe("Fixed HP healed per target."),
}).describe("Heal effect.");
const cleanseEffectSchema = z.strictObject({
  kind: z.literal("cleanse").describe("Removes statuses from each target."),
  mode: z.enum(CLEANSE_MODES).describe("Which statuses: positive, negative or all."),
  maximumStatuses: z.number().int().min(1).describe("Most statuses removed per target."),
}).describe("Cleanse effect.");
const statusEffectSchema = z.discriminatedUnion("statusId", [
  z.strictObject({
    kind: z.literal("status").describe("Applies a status to each target."),
    statusId: z.literal("sealed").describe("Seal: the target cannot use the restricted actions."),
    restriction: z.enum(ACTION_RESTRICTIONS).describe("Which actions the seal blocks (rules/types.ts ACTION_RESTRICTIONS)."),
    remainingRounds: remainingRoundsSchema,
    chanceBps: z.number().int().min(1).max(10_000)
      .describe("Base seal hit chance in basis points when the caster's skill level equals the target level."),
  }).describe("Seal status."),
  z.strictObject({
    kind: z.literal("status").describe("Applies a status to each target."),
    statusId: z.literal("poison").describe("Poison: loses HP every round."),
    remainingRounds: remainingRoundsSchema,
    amount: z.number().int().positive().describe("HP lost per round."),
  }).describe("Poison status."),
  z.strictObject({
    kind: z.literal("status").describe("Applies a status to each target."),
    statusId: z.literal("attackUp").describe("Attack up: raises attack of the given scope."),
    attackScope: z.enum(["physical", "magic", "both"]).describe("Which attack is raised."),
    amount: z.number().int().positive().describe("Flat attack added."),
    remainingRounds: remainingRoundsSchema,
  }).describe("Attack up status."),
  z.strictObject({
    kind: z.literal("status").describe("Applies a status to each target."),
    statusId: z.literal("reviveBlocked").describe("Revive blocked: a downed summon exits instead of staying revivable."),
    remainingRounds: remainingRoundsSchema,
  }).describe("Revive blocked status."),
]).describe("Status effect; statusId picks which parameters are required.");

const simpleEffectSchema = z.union([damageEffectSchema, multiDamageEffectSchema, healEffectSchema, cleanseEffectSchema, statusEffectSchema]);
const sequenceEffectSchema = z.strictObject({
  kind: z.literal("sequence").describe("Applies the listed effects in order to each target."),
  effects: z.array(simpleEffectSchema.describe("One effect of the sequence (no nested sequence)."))
    .min(2).describe("Effects in resolution order."),
}).describe("Sequence of effects.");

export const heroDungeonAbilityEffectSchema = z.union([simpleEffectSchema, sequenceEffectSchema])
  .describe("Effect of a dungeon ability: damage, multiDamage, heal, cleanse, status or sequence (existing resolution only).");
export type HeroDungeonAbilityEffectConfig = z.infer<typeof heroDungeonAbilityEffectSchema>;

export const heroDungeonAbilitySchema = z.strictObject({
  id: z.string().regex(/^dungeon_[a-z0-9_]+$/).describe("Ability id, must equal its key and start with dungeon_."),
  label: z.string().min(1).describe("Display name in battle and logs."),
  tags: z.array(z.enum(ABILITY_TAGS)).min(1).describe("Ability tags (physical, spell, support, control ...); decide seal and immunity checks."),
  mpCost: z.number().int().min(0).describe("MP cost per cast; dungeon units use 0."),
  targetSide: z.enum(TARGET_SIDES).describe("Which side the ability targets: enemy, ally, any or none."),
  maximumTargets: z.number().int().min(1).describe("Most targets per cast; the AI passes at most this many."),
  targetSelection: z.enum(TARGET_SELECTIONS).optional()
    .describe("Target rule at execution, e.g. selected-plus-lowest-hp-ratio. Default when omitted: the chosen targets."),
  effect: heroDungeonAbilityEffectSchema,
}).superRefine((ability, ctx) => refineUnique(ability.tags, ctx, ["tags"])).describe("One dungeon-only ability (AbilityDefinition).");
export type HeroDungeonAbilityConfig = z.infer<typeof heroDungeonAbilitySchema>;

export const heroDungeonPolicyParamsSchema = z.strictObject({
  commanderInactiveStage: z.number().int().min(1).describe("Stage on which the `commander` seat never acts."),
  controllerInactiveStage: z.number().int().min(1).describe("Stage on which controller-policy seats skip phase controllerInactivePhase."),
  controllerInactivePhase: z.number().int().min(1).describe("Phase of controllerInactiveStage in which controllers do not act."),
  underworldPoisonModulo: z.number().int().min(1).describe("Underworld seats poison when round % modulo === underworldPoisonPhase."),
  underworldPoisonPhase: z.number().int().min(0).describe("Remainder that triggers the underworld poison round (< modulo)."),
  king: z.strictObject({
    hpThreshold: z.number().gt(0).lt(1).describe("Above this HP ratio the king sweeps (dungeon_soul_sweep), at or below it bursts one target."),
  }).describe("King policy thresholds."),
  healer: z.strictObject({
    healThreshold: z.number().gt(0).lt(1).describe("Healer heals the lowest ally when its HP ratio is below this, otherwise attacks."),
  }).describe("Healer policy thresholds."),
  controller: z.strictObject({
    randomAbilities: z.array(z.string().min(1)).min(1)
      .describe("Ability ids the controller draws from uniformly each round; must exist (checked by npm run check:config)."),
  }).describe("Controller policy settings."),
}).superRefine((params, ctx) => {
  if (params.underworldPoisonPhase >= params.underworldPoisonModulo) {
    ctx.addIssue({ code: "custom", path: ["underworldPoisonPhase"], message: "underworldPoisonPhase must be smaller than underworldPoisonModulo" });
  }
}).describe("Numbers used by the dungeon AI policies.");
export type HeroDungeonPolicyParams = z.infer<typeof heroDungeonPolicyParamsSchema>;

export const heroDungeonSchema = z.strictObject({
  firstStageTier: z.number().int().min(1).max(99)
    .describe("Monster tier of stage 1; later stages rise evenly to tier 99 at stageCount (heroDungeonTier)."),
  stageCount: z.number().int().min(2).describe("Number of stages; `stages` must list exactly this many, numbered 1..stageCount."),
  bossSeatIds: z.array(z.string().min(1)).min(1)
    .describe("Seat ids that use the boss band preset and count as bosses (isBoss); each must be a seat id in some stage."),
  rewritePenSeat: templateSeatSchema("rewrite-pen",
    "The rewrite pen seat (改命灵笔), used for `rewrite-pen` wave entries and the mid-battle exposed pen; its HP share is the stage's penHpScale."),
  helperSeat: templateSeatSchema("old-monk",
    "Allied helper seat (引魂长者) that joins our side on ordinary-branch stages 9 and 10 (hero-dungeon.ts)."),
  policyParams: heroDungeonPolicyParamsSchema,
  abilities: z.record(z.string(), heroDungeonAbilitySchema).describe("Dungeon-only abilities by id; registered in the ability registry."),
  stages: z.array(heroDungeonStageSchema).min(1).describe("Stages in order."),
}).superRefine((config, ctx) => {
  for (const [key, ability] of Object.entries(config.abilities)) {
    if (ability.id !== key) ctx.addIssue({ code: "custom", path: ["abilities", key, "id"], message: `id must equal its key "${key}"` });
  }
  if (config.stages.length !== config.stageCount) {
    ctx.addIssue({ code: "custom", path: ["stages"], message: `expected ${config.stageCount} stages (stageCount), found ${config.stages.length}` });
  }
  config.stages.forEach((stage, index) => {
    if (stage.stage !== index + 1) ctx.addIssue({ code: "custom", path: ["stages", index, "stage"], message: `expected stage ${index + 1}` });
  });
  const seatIds = new Set(config.stages.flatMap((stage) => stage.waves.flat().map((seat) => typeof seat === "string" ? seat : seat.id)));
  config.bossSeatIds.forEach((id, index) => {
    if (!seatIds.has(id)) ctx.addIssue({ code: "custom", path: ["bossSeatIds", index], message: `"${id}" is not a seat id of any stage` });
  });
  refineUnique(config.bossSeatIds, ctx, ["bossSeatIds"]);
}).describe("Hero dungeon config.");
export type HeroDungeonConfig = z.infer<typeof heroDungeonSchema>;

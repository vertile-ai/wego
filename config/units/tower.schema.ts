/**
 * tower.yaml: the Mingta underground palace / Shenmo tower (神魔之塔), a 150-floor solo climb with one battle per floor,
 * read by rules/tower.ts (guixu also borrows tower floor lineups).
 *
 * Belongs here: base constants, ten-floor tiers, lineup variants, five-floor mechanic sequences, summon skill curriculum,
 * first appearances, verified special floors, seat mechanic assignments, fallback looks, boss skin looks, looks and sects
 * by label keyword. Does NOT belong here: floor materialization (names, affix rotation, preview floors), levels, tiers,
 * rewards, floor-specific exceptions such as floor-130 gamblers and the floor-101+ miracle cleanse (rules/tower.ts), and
 * mechanic effects (withTowerMechanics in rules/tower.ts, resolve-round.ts).
 * To add a special floor: add an entry under specialFloors keyed by floor, and optionally its seats under
 * mechanicAssignments.
 */
import { z } from "zod";
import { modelIdSchema, refineUnique, sectPathPairSchema, summonTraitSchema, towerMechanicIdSchema } from "./common.schema";

const floorKeySchema = z.string().regex(/^[1-9][0-9]*$/).describe("Floor number (YAML integer key).");
const lineupSchema = {
  boss: sectPathPairSchema.describe("[sect, path] of the boss seat when its label matches no labelSects keyword."),
  minions: z.array(sectPathPairSchema).min(1)
    .describe("[sect, path] of follower and summon seats, used in rotation when a label matches no labelSects keyword."),
};

export const towerSchema = z.strictObject({
  displayName: z.string().min(1).describe("Display name (TOWER_DISPLAY_NAME); internal ids are tower-floor-###."),
  floorCount: z.number().int().min(1).describe("Number of floors (TOWER_FLOOR_COUNT); floors 1..floorCount spread over tiers 1-99."),
  minFloor: z.number().int().min(1).describe("First floor (TOWER_MIN_FLOOR); floors are clamped to [minFloor, floorCount]."),
  bossFloorInterval: z.number().int().min(1)
    .describe("Boss floor every N floors (TOWER_BOSS_FLOOR_INTERVAL); also the size of the five-floor mechanic groups."),
  tierInterval: z.number().int().min(1)
    .describe("Floors per tier (TOWER_TIER_INTERVAL, exported for readers); every tier's maxFloor must be a multiple of it."),
  dailyAttempts: z.number().int().min(1).describe("Daily attempts, wins and losses alike (TOWER_DAILY_ATTEMPTS, exported for the game)."),
  tiers: z.array(z.strictObject({
    maxFloor: z.number().int().min(1).describe("Highest floor covered by this tier; tiers are in ascending order."),
    name: z.string().min(1).describe("Tier name, used in generated floor names and shown by the game."),
    bossLabel: z.string().min(1).describe("Tier boss label; only exposed through TOWER_TIERS, no rule reads it."),
    minionLabel: z.string().min(1).describe("Tier follower label; only exposed through TOWER_TIERS, no rule reads it."),
    boss: sectPathPairSchema.describe("Tier boss [sect, path]; only exposed through TOWER_TIERS, floors use lineupVariants."),
    minions: z.array(sectPathPairSchema).min(1)
      .describe("Tier follower [sect, path] list; only exposed through TOWER_TIERS, floors use lineupVariants."),
  }).describe("One ten-floor tier.")).min(1)
    .describe("Ten-floor tiers covering floors 1..floorCount; the last maxFloor must equal floorCount."),
  lineupVariants: z.array(z.strictObject(lineupSchema).describe("One lineup template.")).min(1)
    .describe("Lineup templates; each five-floor group uses variant (group % count) unless its boss floor is special."),
  groupMechanicSequences: z.array(z.array(towerMechanicIdSchema).length(4).describe("Four mechanic steps of one group."))
    .min(1).describe("Five-floor groups cycle these: floors 1-4 add one step each, floor 5 combines all four."),
  summonCurriculum: z.array(z.strictObject({
    skillIds: z.array(z.string().min(1)).min(1)
      .describe("Summon skill books unlocked progressively over the group (all on the boss floor); checked by npm run check:config."),
    abilityIds: z.array(z.string().min(1))
      .describe("Summon-only active abilities unlocked with the books; a seat keeps those matching its damage type."),
    traits: z.array(summonTraitSchema).describe("Summon traits added on boss floors only."),
  }).describe("Summon progression of one cycle of groupMechanicSequences.")).min(1)
    .describe("Summon progression per full cycle of groupMechanicSequences; the last entry repeats."),
  firstAppearances: z.array(z.strictObject({
    floor: z.number().int().min(1).describe("Floor of the first appearance."),
    familyId: z.string().min(1).optional().describe("Monster family id first seen here. Default: no new family."),
    familyLabel: z.string().min(1).optional().describe("Display label of that family; set together with familyId."),
    affixIds: z.array(z.string().min(1)).describe("Affix ids first seen here (catalog labels only)."),
    mechanicTags: z.array(z.string().min(1)).describe("Catalog mechanic tags of this appearance."),
  }).refine((entry) => (entry.familyId === undefined) === (entry.familyLabel === undefined), { message: "set familyId and familyLabel together" })
    .describe("One verified first appearance.")).describe("First appearances in floor order; drive family and affix rotation of ordinary floors."),
  specialFloors: z.record(floorKeySchema, z.strictObject({
    name: z.string().min(1).describe("Floor name."),
    monsterFamilies: z.array(z.string().min(1)).min(1).describe("Monster family ids; the first is the floor's main family."),
    monsterFamilyLabel: z.string().min(1).describe("Display label of the main family."),
    mechanicTags: z.array(z.string().min(1)).describe("Catalog mechanic tags added to the floor."),
    referenceFacts: z.array(z.string().min(1)).describe("Verifiable facts from the sources (Chinese)."),
    unitLabels: z.array(z.string().min(1)).min(1).max(10)
      .describe("Seat labels (1-10): up to five hero seats first, the rest summon seats. Labels drive looks, sects and some mechanics."),
    source: z.enum(["verified-reference", "reference-adapted", "project-authored"])
      .describe("Basis of this lineup: verified-reference, reference-adapted or project-authored."),
    lineupIndex: z.number().int().min(0).describe("Index into lineupVariants used by this floor's five-floor group."),
  }).describe("One verified special floor; the other floors of its group become project previews."))
    .describe("Floor -> verified lineup."),
  mechanicAssignments: z.record(floorKeySchema, z.record(z.string().regex(/^[0-9]$/), z.array(towerMechanicIdSchema).min(1)
    .describe("Mechanics of this seat."))
    .describe("Seat index (0-9: heroes 0-4, summons 5-9) -> mechanics."))
    .describe("Floor -> seat mechanics. On special boss floors the seats unlock over the preview floors; elsewhere they accumulate within the group."),
  heroModels: z.array(modelIdSchema).min(1).describe("Fallback hero seat looks: boss takes the first, followers rotate."),
  summonModels: z.array(modelIdSchema).min(1)
    .describe("Fallback summon seat looks in seat order; also caps the number of summon seats built."),
  bossSkinModels: z.record(floorKeySchema, modelIdSchema).describe("Boss floor -> summon skin look of the boss seat."),
  labelModels: z.array(z.tuple([
    z.string().min(1).describe("Keyword searched in the seat label."),
    modelIdSchema,
  ]).describe("[keyword, look]")).describe("Looks by label keyword, first match wins."),
  labelSects: z.array(z.strictObject({
    keywords: z.array(z.string().min(1)).min(1).describe("Keywords searched in the seat label; any match selects this entry."),
    seat: sectPathPairSchema,
  }).describe("One keyword rule.")).describe("Sect and path by label keyword, first match wins; otherwise the floor lineup."),
}).superRefine((config, ctx) => {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
  let previous = 0;
  config.tiers.forEach((tier, index) => {
    if (tier.maxFloor <= previous) issue(["tiers", index, "maxFloor"], "tiers must be in ascending maxFloor order");
    if (tier.maxFloor % config.tierInterval !== 0) issue(["tiers", index, "maxFloor"], `must be a multiple of tierInterval (${config.tierInterval})`);
    previous = tier.maxFloor;
  });
  if (previous !== config.floorCount) issue(["tiers"], `the last tier must end at floorCount (${config.floorCount})`);
  for (const [floor, special] of Object.entries(config.specialFloors)) {
    if (Number(floor) > config.floorCount) issue(["specialFloors", floor], "floor is above floorCount");
    if (special.lineupIndex >= config.lineupVariants.length) issue(["specialFloors", floor, "lineupIndex"], `must be below ${config.lineupVariants.length} (lineupVariants length)`);
  }
  for (const [floor, seats] of Object.entries(config.mechanicAssignments)) {
    if (Number(floor) > config.floorCount) issue(["mechanicAssignments", floor], "floor is above floorCount");
    for (const [seat, mechanics] of Object.entries(seats)) refineUnique(mechanics, ctx, ["mechanicAssignments", floor, seat]);
  }
  for (const floor of Object.keys(config.bossSkinModels)) {
    if (Number(floor) % config.bossFloorInterval !== 0) issue(["bossSkinModels", floor], "only boss floors (multiples of bossFloorInterval) have a boss seat skin");
  }
  let lastFloor = 0;
  config.firstAppearances.forEach((entry, index) => {
    if (entry.floor <= lastFloor) issue(["firstAppearances", index, "floor"], "first appearances must be in ascending floor order");
    lastFloor = entry.floor;
  });
});

export type TowerConfig = z.infer<typeof towerSchema>;
export type TowerFirstAppearance = TowerConfig["firstAppearances"][number];
export type TowerSpecialFloor = TowerConfig["specialFloors"][string];
export type TowerSummonCurriculum = TowerConfig["summonCurriculum"][number];

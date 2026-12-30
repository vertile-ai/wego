/**
 * squads.yaml: monster squad templates for PVE encounters built by rules/encounters.ts and rules/yijie-squad.ts
 * (zodiac, Tiangang/Disha stars, stargazers, Wanxiang Trial, ascension Wuxing array, tribulation finale, Yijie Taoxing).
 *
 * Belongs here: per seat the team position, title, possible combat roles and sects, look, band preset and overrides,
 * built-in unit mechanics, seal immunity, per-seat move config; the role -> sect candidate table; the star-general look
 * pool. Does NOT belong here: the seeded draw itself and hidden-boss swapping (rules/monster-templates.ts), stat curves
 * and presets (pve-tier-curves.yaml), mechanic effects (resolve-round.ts / tower.ts), boss phase lines and ultimates
 * (boss-scripts.yaml, rules/star-boss-scripts.ts), Yijie summons and reserves (yijie.yaml).
 * To add a squad: add its id to MONSTER_SQUAD_TEMPLATE_IDS below, then list its seats under `squads` in battle order.
 */
import { z } from "zod";
import {
  modelIdSchema, monsterAiProfileSchema, npcRoleSchema, pveBandOverridesSchema, pvePresetIdSchema, refineUnique,
  sectIdSchema, sectRoleSchema, towerMechanicIdSchema,
} from "./common.schema";
import { SECT_ROLES } from "../../rules/sect-ids";

export const MONSTER_SQUAD_TEMPLATE_IDS = [
  "wanxiang-metal", "wanxiang-wood", "wanxiang-water", "wanxiang-fire", "wanxiang-earth", "wanxiang-chaos",
  "wuxing-tiance", "wuxing-lingxiao", "wuxing-mowang", "wuxing-longgong", "wuxing-sheji", "tribulation-finale",
  "star-squad", "star-squad-entry", "star-squad-light", "stargazer-physical-squad", "stargazer-spell-squad", "zodiac-squad", "zodiac-elite-squad", "yijie-squad",
] as const;
export type MonsterSquadTemplateId = (typeof MONSTER_SQUAD_TEMPLATE_IDS)[number];

const seatSchema = z.strictObject({
  position: npcRoleSchema.describe("Team position: boss, output, seal or support. Used for unit ids; the boss seat gets the "
    + "encounter's leader move profile when it has no aiProfile."),
  title: z.string().min(1).optional()
    .describe("Seat title appended after the encounter name (\"<name>·<title>\"). Default when omitted: no title (character "
      + "seats show the encounter name alone; summon seats show \"<name>·灵兽\")."),
  roles: z.array(sectRoleSchema).min(1)
    .describe("Possible combat roles; with more than one, one is drawn by the battle seed. Must be unique."),
  summon: z.literal(true).optional()
    .describe("true: enters as a summon-type unit (back row, summon seat tier, beast preset by default). Default: a character."),
  modelId: modelIdSchema.optional()
    .describe("Confirmed native look of this seat. Default when omitted: the encounter's hero/summon look pool "
      + "(encounters.yaml) or, for stars, the star-general pool. Appearance only."),
  nativeDyeColors: z.array(z.number().int().nonnegative()).length(3).optional()
    .describe("Three native dye indices of the offline battle look. Default: none (the zodiac chief model 1180 takes the "
      + "per-zodiac dye from encounters.yaml)."),
  mechanics: z.array(towerMechanicIdSchema).min(1).optional()
    .describe("Unit mechanics built into this seat, resolved as in Shenmo Tower and Panlong. Default: none. Must be unique."),
  sealImmune: z.literal(true).optional()
    .describe("true: immune to seals for the whole battle (not to other debuffs such as healing reduction or poison)."),
  preset: pvePresetIdSchema.optional()
    .describe("Band preset. Default when omitted: character seats use boss (boss position) or their drawn combat role; "
      + "summon seats use beast."),
  bands: z.partialRecord(sectRoleSchema, pveBandOverridesSchema.describe("Band overrides when this role is drawn."))
    .optional()
    .describe("Per drawn combat role, bands overriding the preset. Keys must be among `roles`. Default: preset bands only."),
  sects: z.array(sectIdSchema).min(1).optional()
    .describe("Possible sects, replacing roleSectCandidates for the drawn role when the story fixes them. Each sect must "
      + "have a school for every role in `roles` (checked by npm run check:config). Must be unique."),
  aiProfile: monsterAiProfileSchema.optional()
    .describe("Move configuration for this character seat only. Not read for summon seats. Default: the boss seat uses "
      + "the encounter's leader profile, other seats the generic monster AI."),
  hiddenBoss: z.literal(true).optional()
    .describe("true: true boss hidden among look-alike peers. It swaps title, look, dye, role, sect and preset with a "
      + "random seat (keeping its own bands and mechanics) and the rolled squad is shuffled by seed. Use a non-boss "
      + "position; at most one per squad."),
  count: z.number().int().min(2).optional()
    .describe("Repeat this identical seat count times in place (YAML shorthand, removed when loading). Default: 1."),
}).superRefine((seat, ctx) => {
  refineUnique(seat.roles, ctx, ["roles"]);
  if (seat.mechanics) refineUnique(seat.mechanics, ctx, ["mechanics"]);
  if (seat.sects) refineUnique(seat.sects, ctx, ["sects"]);
  for (const role of Object.keys(seat.bands ?? {})) {
    if (!seat.roles.includes(role as (typeof SECT_ROLES)[number])) {
      ctx.addIssue({ code: "custom", path: ["bands", role], message: `bands for role ${role} are never used: the seat's roles are ${seat.roles.join(", ")}` });
    }
  }
  if (seat.hiddenBoss && seat.position === "boss") {
    ctx.addIssue({ code: "custom", path: ["hiddenBoss"], message: "hiddenBoss needs a non-boss position (output, seal or support)" });
  }
  if (seat.aiProfile && seat.summon) {
    ctx.addIssue({ code: "custom", path: ["aiProfile"], message: "aiProfile is only read for character seats; remove it or drop summon: true" });
  }
}).describe("One seat of a squad template.");
export type MonsterSeatConfig = z.infer<typeof seatSchema>;

export const squadsSchema = z.strictObject({
  roleSectCandidates: z.record(sectRoleSchema, z.array(sectIdSchema).min(1).describe("Sects drawn from for this role."))
    .superRefine((table, ctx) => {
      for (const [role, sects] of Object.entries(table)) refineUnique(sects, ctx, [role]);
    })
    .describe("Combat role -> sects a seat may draw when it has no `sects`. Every sect must have a school with that role "
      + "(checked by npm run check:config). All four roles are required."),
  starHeroModelIds: z.array(modelIdSchema).min(1)
    .superRefine((ids, ctx) => refineUnique(ids, ctx))
    .describe("Star-general look pool for Tiangang, Yijie Taoxing and Disha characters, drawn without repeats per battle "
      + "(the encounter leader's look comes first). Must be unique."),
  squads: z.record(z.enum(MONSTER_SQUAD_TEMPLATE_IDS), z.array(seatSchema).min(1).superRefine((seats, ctx) => {
    if (seats.filter((seat) => seat.hiddenBoss).length > 1) {
      ctx.addIssue({ code: "custom", message: "at most one seat per squad may set hiddenBoss" });
    }
  }).describe("Seats in battle order."))
    .describe("Squad template id -> seats. Exactly the ids in MONSTER_SQUAD_TEMPLATE_IDS (squads.schema.ts)."),
});

export type SquadsConfig = z.infer<typeof squadsSchema>;

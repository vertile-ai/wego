import type { NpcRole } from "./npc-units";
import type { PvePresetId, PveRoleBands } from "./pve-tier-curves";
import type { SectId, SectRole } from "./sects";
import type { MonsterAiProfile, TowerMechanicId } from "./types";
import { getSquadsConfig, type MonsterSeatConfig } from "./config-loader";
import type { MonsterSquadTemplateId } from "../config/units/squads.schema";

/**
 * Monster templates: a template only sets each seat's combat role and possible sects;
 * at battle start each seat draws one sect from the battle seed, fixed for the whole battle.
 * Monsters have no school; they own all sect skills of the drawn sect, and strength comes from stats.
 * The templates, the role -> sect table and the star-general look pool live in config/units/squads.yaml.
 */

const squadsConfig = getSquadsConfig();

/** Sects possible for each combat role: only sects that have a school with that role. */
export const ROLE_SECT_CANDIDATES: Readonly<Record<SectRole, readonly SectId[]>> = squadsConfig.roleSectCandidates;

/** One seat of a squad template; fields are described in config/units/squads.schema.ts. */
export type MonsterSeatTemplate = Omit<MonsterSeatConfig, "count">;

/** Star-general character appearance pool for Tiangang, Yijie Taoxing and Disha, random per unit (basis in squads.yaml). */
export const STAR_HERO_MODEL_IDS: readonly string[] = squadsConfig.starHeroModelIds;

/** Draws count distinct appearances from the star-general pool by seed; a given leader appearance comes first. */
export function rollStarHeroModels(seed: string, count: number, leaderModelId?: string): string[] {
  const random = seededRandom(`${seed}:star-models`);
  const pool = STAR_HERO_MODEL_IDS.filter((id) => id !== leaderModelId).sort(() => random() - 0.5);
  return (leaderModelId ? [leaderModelId, ...pool] : pool).slice(0, count);
}

export type { MonsterSquadTemplateId };

/** Expands `count` shorthand into repeated identical seats, keeping seat order. */
function expandSeats(seats: readonly MonsterSeatConfig[]): MonsterSeatTemplate[] {
  return seats.flatMap(({ count, ...seat }) => Array.from({ length: count ?? 1 }, () => ({ ...seat })));
}

export const MONSTER_SQUAD_TEMPLATES: Readonly<Record<MonsterSquadTemplateId, readonly MonsterSeatTemplate[]>> = Object.fromEntries(
  Object.entries(squadsConfig.squads).map(([id, seats]) => [id, expandSeats(seats)]),
) as Record<MonsterSquadTemplateId, MonsterSeatTemplate[]>;

export interface RolledMonsterSeat {
  position: NpcRole;
  title?: string;
  combatRole: SectRole;
  sectId: SectId;
  summon?: true;
  /** Confirmed native appearance of this seat; does not affect skills or values. */
  modelId?: string;
  nativeDyeColors?: number[];
  mechanics?: TowerMechanicId[];
  sealImmune?: true;
  preset?: PvePresetId;
  bands?: Partial<PveRoleBands>;
  aiProfile?: MonsterAiProfile;
}

/** Draws the whole group's roles and sects by seed; the same seed always gives the same group. */
export function rollMonsterSquad(templateId: MonsterSquadTemplateId, seed: string): RolledMonsterSeat[] {
  const random = seededRandom(seed);
  const template = MONSTER_SQUAD_TEMPLATES[templateId];
  const rolled = template.map((seat): RolledMonsterSeat => {
    const combatRole = pick(seat.roles, random);
    return {
      position: seat.position,
      ...(seat.title === undefined ? {} : { title: seat.title }),
      combatRole,
      sectId: pick(seat.sects ?? ROLE_SECT_CANDIDATES[combatRole], random),
      ...(seat.summon ? { summon: true as const } : {}),
      ...(seat.modelId ? { modelId: seat.modelId } : {}),
      ...(seat.nativeDyeColors ? { nativeDyeColors: [...seat.nativeDyeColors] } : {}),
      ...(seat.mechanics ? { mechanics: [...seat.mechanics] } : {}),
      ...(seat.sealImmune ? { sealImmune: true as const } : {}),
      ...(seat.preset ? { preset: seat.preset } : {}),
      ...(seat.bands?.[combatRole] ? { bands: seat.bands[combatRole] } : {}),
      ...(seat.aiProfile ? { aiProfile: { ...seat.aiProfile } } : {}),
    };
  });
  const hidden = template.findIndex((seat) => seat.hiddenBoss);
  if (hidden < 0) return rolled;
  // The hidden boss takes a random seat's identity (that seat gets the boss's), then the whole squad is shuffled.
  const boss = rolled[hidden]!;
  const twin = rolled[Math.floor(random() * rolled.length)]!;
  for (const key of ["title", "modelId", "nativeDyeColors", "combatRole", "sectId", "preset"] as const) swapField(boss, twin, key);
  for (let index = rolled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [rolled[index], rolled[swap]] = [rolled[swap]!, rolled[index]!];
  }
  return rolled;
}

function swapField<K extends keyof RolledMonsterSeat>(left: RolledMonsterSeat, right: RolledMonsterSeat, key: K): void {
  const value = left[key];
  left[key] = right[key];
  right[key] = value;
}

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)];
}

export function seededRandom(seed: string): () => number {
  let value = 2_166_136_261;
  for (let index = 0; index < seed.length; index += 1) value = Math.imul(value ^ seed.charCodeAt(index), 16_777_619);
  return () => {
    value = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
    value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
    value ^= value >>> 15;
    return (value >>> 0) / 0x100000000;
  };
}

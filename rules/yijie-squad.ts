import { buildNpcHero, buildNpcSummon, type NpcBuildContext, type NpcSummonSpec } from "./npc-units";
import { rollMonsterSquad, rollStarHeroModels, seededRandom } from "./monster-templates";
import type { MonsterAiProfile, SideId, SummonUnitState, UnitState } from "./types";
import { yijieBossScript } from "./star-boss-scripts";
import { getYijieConfig } from "./config-loader";

/**
 * Yijie Taoxing: lays out the formation following observed play of the reference game's "36 Tiangang" encounter.
 *
 * Each observed battle has five Tianxing characters (player character models, one sect each) plus five Dixing summons.
 * Each Dixing stands in slots six to ten behind its owner; when a Dixing falls, the owner uses Summon to bring in a reserve Dixing, one to three reserves each.
 * Dixing carry entry talents: Shunji (physical attack on entry) and Shunfa (single-target spell on entry), plus passives such as counterattack.
 * This rebuilds that structure with WEGO's sects, summon skills and system character panels; skill identities do not pose as the native ones.
 */

const config = getYijieConfig();

/** Higher leader star means stronger: four and five stars are "Mo", six stars is "Shen", matching the names of the boosted stars observed in the reference game. */
function leaderSuffix(star: number): string {
  return star >= 6 ? config.leaderSuffix.god : star >= 4 ? config.leaderSuffix.magic : config.leaderSuffix.default;
}

/** Reserve Dixing per Tianxing: one at one or two stars, two from three stars. */
export function yijieReservePerHero(star: number): number {
  return config.reservePerHero[star] ?? 1;
}

export interface YijieSquadOptions {
  idPrefix: string;
  side: SideId;
  level: number;
  star: number;
  /** Monster tier, supplied by the game mode from the star level. */
  tier: number;
  aiProfile?: MonsterAiProfile;
  seed: string;
  /** Leader appearance, same as the visible map encounter; the other Tianxing pick randomly from the star-general appearance pool. */
  leaderModelId?: string;
}

export interface YijieSquad {
  units: UnitState[];
  /** Reserve Dixing keyed by Tianxing character id, first in first out. */
  summonReserves: Record<string, SummonUnitState[]>;
}

export function buildYijieSquad(options: YijieSquadOptions): YijieSquad {
  const random = seededRandom(`${options.seed}:yijie`);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  const context: NpcBuildContext = {
    idPrefix: options.idPrefix,
    side: options.side,
    level: options.level,
    tier: options.tier,
    ...(options.aiProfile === undefined ? {} : { aiProfile: options.aiProfile }),
  };
  const tianNames = [...config.tianNames].sort(() => random() - 0.5);
  // Phase-change lines of the five-star "Mo" and six-star "Shen" leaders, see star-boss-scripts.ts.
  const bossScript = yijieBossScript(options.star);
  const heroModels = rollStarHeroModels(options.seed, 5, options.leaderModelId);
  const heroes: UnitState[] = [];
  const pets: UnitState[] = [];
  const summonReserves: Record<string, SummonUnitState[]> = {};
  const roleCounts = new Map<string, number>();

  rollMonsterSquad("yijie-squad", options.seed).forEach((seat, index) => {
    const ordinal = (roleCounts.get(seat.position) ?? 0) + 1;
    roleCounts.set(seat.position, ordinal);
    const label = `${tianNames[index]}星${seat.position === "boss" ? leaderSuffix(options.star) : ""}`;
    const hero = buildNpcHero(context, {
      role: seat.position, label, sectId: seat.sectId, combatRole: seat.combatRole,
      modelId: heroModels[index % heroModels.length]!,
      ...(seat.position === "boss" && bossScript ? { aiProfile: { ...options.aiProfile, bossScript } } : {}),
    }, ordinal);
    heroes.push(hero);

    const pet = (): SummonUnitState => {
      const archetype = pick(config.petArchetypes);
      const spec: NpcSummonSpec = {
        key: `p${index + 1}`,
        label: `${pick(config.diNames)}星`,
        role: archetype.role,
        modelId: pick(config.petModels),
        traits: [...archetype.traits],
        abilityIds: [...archetype.abilityIds],
        skillIds: [...archetype.skillIds],
      };
      return { ...buildNpcSummon(context, spec), revivable: false, summonOwnerId: hero.id };
    };
    pets.push(pet());
    summonReserves[hero.id] = Array.from({ length: yijieReservePerHero(options.star) }, pet);
  });
  return { units: [...heroes, ...pets], summonReserves };
}

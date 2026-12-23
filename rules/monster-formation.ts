import { createBattleRandom } from "./battle-random";
import { applyFormationStats, DEFAULT_FORMATION_ID, FORMATION_REQUIRED_HEROES, formations, getFormation, type FormationEffect } from "./formations";
import { formationCombatModifiers } from "./team-modifiers";
import type { UnitState } from "./types";

/** Random formation choices for squads with enough monsters. */
const MONSTER_FORMATION_IDS = formations.map(formation => formation.id).filter(id => id !== DEFAULT_FORMATION_ID);

function withEffect<T extends UnitState>(unit: T, formationId: string, effect: FormationEffect, monsterSlot?: number): T {
  return {
    ...unit,
    baseStats: applyFormationStats(unit.baseStats, effect),
    teamModifiers: { formationId, ...formationCombatModifiers(effect), ...(monsterSlot ? { monsterSlot } : {}),
      ...(effect.speedBps ? { speedBeforeFormation: unit.baseStats.speed } : {}) },
  };
}

/** The boss takes the center, then the shuffled squad fills the back row before the front row. */
export function arrangeMonsterFormation<T extends UnitState>(units: readonly T[], seed: string): { formationId: string; units: T[] } {
  const random = createBattleRandom(seed);
  const pick = (count: number, targetId: string) =>
    Math.floor(random({ round: 0, sourceId: "monster-formation", targetId, checkId: "formation.monster" }) * count / 10_000);
  const boss = units.find(unit => unit.isBoss);
  const others = units.filter(unit => unit !== boss);
  for (let index = others.length - 1; index > 0; index -= 1) {
    const swap = pick(index + 1, `seat-${index}`);
    [others[index], others[swap]] = [others[swap]!, others[index]!];
  }
  const ordered = boss ? [boss, ...others] : others;
  // Even a lone monster needs a slot, or the client places it by unit kind.
  const formation = getFormation(ordered.length < FORMATION_REQUIRED_HEROES
    ? DEFAULT_FORMATION_ID
    : MONSTER_FORMATION_IDS[pick(MONSTER_FORMATION_IDS.length, "formation")]!);
  return {
    formationId: formation.id,
    units: ordered.map((unit, index) => withEffect(unit, formation.id, formation.positions[index]?.effect ?? formation.pet.effect, index + 1)),
  };
}

/** A monster summon added mid-battle (reserve summon) also gets this battle's formation pet bonus. */
export function withMonsterPetFormation<T extends UnitState>(unit: T, formationId: string): T {
  return formationId === DEFAULT_FORMATION_ID ? unit : withEffect(unit, formationId, getFormation(formationId).pet.effect);
}

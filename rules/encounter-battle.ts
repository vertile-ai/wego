import { buildEncounterEnemyUnits, buildEncounterSummonEnemyUnits } from "./encounters";
import { buildYijieSquad } from "./yijie-squad";
import { withGuixuEnemyAffixes, withGuixuPlayerAffixes } from "./guixu";
import type { CompositionId } from "./compositions";
import type { MonsterSquadTemplateId } from "./monster-templates";
import type { NpcSummonSpec } from "./npc-units";
import type { ScenarioSummonLoadout } from "./scenario";
import type { SummonCaptureForm } from "./summons";
import type { EncounterQuestRules } from "./battle-outcome";
import type { BattleState, GuixuAffixId, MonsterAiProfile, SideId, UnitState } from "./types";

/**
 * Encounter battles: the enemy squad of a wild encounter or dungeon stage, built from the system character tables at the
 * encounter's level, and the stage affixes written onto both sides.
 */

/** A wild encounter or dungeon stage: the system character tables place the whole enemy squad by level. */
export interface EncounterBattleOptions {
  level: number;
  /** Monster tier (1-99), converted by each mode from its own progress; the whole squad takes curve panels at this tier. */
  tier: number;
  label: string;
  idPrefix?: string;
  unitCount?: number;
  modelIds?: readonly string[];
  wildMonsters?: NpcSummonSpec[];
  /** Wild monsters of the same map escorting a capture target; they fight by the summon formula and cannot be captured. */
  escorts?: ScenarioSummonLoadout[];
  leaderModelId?: string;
  /** Skill set of the whole enemy squad (its own tree and order permissions); use `leaderAiProfile` for the leader only. */
  aiProfile?: MonsterAiProfile;
  leaderAiProfile?: MonsterAiProfile;
  /** Rolls the enemy sects from a monster template with this battle's seed (Tiangang Disha). */
  squadTemplateId?: MonsterSquadTemplateId;
  /** Star of Yijie Taoxing: five Tianxing and their Dixing summons after the Tiangang lineup; owners call reserves when a Dixing falls. */
  yijieStar?: number;
  /** Optional single summon target for a catchable wild encounter. */
  summon?: {
    speciesId: string;
    isVariant?: boolean;
    captureForm?: SummonCaptureForm;
    startingLevel?: number;
    modelId: string;
    key?: string;
    /** The summon loadout generated at battle start; it fights by the summon formula. */
    loadout: ScenarioSummonLoadout;
  };
  /** Special rules of a story battle; seats follow the order the enemies are built (0 is the leader). */
  questRules?: EncounterQuestRules;
  /** Weapon look of the leader only (a story boss holding a named weapon). */
  leaderWeaponAppearanceId?: string;
}

/** Builds the enemy squad of an encounter; Yijie Taoxing also brings reserve Dixing. Shared by battle start and later stages. */
export function buildEncounterOpponents(
  encounter: EncounterBattleOptions,
  opposingSide: SideId,
  enemyCompositionId: CompositionId,
  seed: string,
): { units: UnitState[]; reserves?: Record<string, UnitState[]> } {
  if (encounter.yijieStar !== undefined) {
    const squad = buildYijieSquad({
      idPrefix: encounter.idPrefix ?? "encounter",
      side: opposingSide,
      level: encounter.level,
      star: encounter.yijieStar,
      tier: encounter.tier,
      seed,
      ...(encounter.leaderModelId === undefined ? {} : { leaderModelId: encounter.leaderModelId }),
      ...(encounter.aiProfile === undefined ? {} : { aiProfile: encounter.aiProfile }),
    });
    return { units: squad.units, reserves: squad.summonReserves };
  }
  const encounterUnits = encounter.summon
    ? buildEncounterSummonEnemyUnits({
      loadout: encounter.summon.loadout,
      label: encounter.label,
      side: opposingSide,
      ...(encounter.idPrefix === undefined ? {} : { idPrefix: encounter.idPrefix }),
      ...(encounter.summon.key === undefined ? {} : { key: encounter.summon.key }),
      ...(encounter.aiProfile === undefined ? {} : { aiProfile: encounter.aiProfile }),
    })
    : buildEncounterEnemyUnits({
      level: encounter.level,
      tier: encounter.tier,
      label: encounter.label,
      side: opposingSide,
      compositionId: enemyCompositionId,
      ...(encounter.idPrefix === undefined ? {} : { idPrefix: encounter.idPrefix }),
      ...(encounter.unitCount === undefined ? {} : { unitCount: encounter.unitCount }),
      ...(encounter.modelIds === undefined ? {} : { modelIds: encounter.modelIds }),
      ...(encounter.wildMonsters === undefined ? {} : { wildMonsters: encounter.wildMonsters }),
      ...(encounter.leaderModelId === undefined ? {} : { leaderModelId: encounter.leaderModelId }),
      ...(encounter.aiProfile === undefined ? {} : { aiProfile: encounter.aiProfile }),
      ...(encounter.leaderAiProfile === undefined ? {} : { leaderAiProfile: encounter.leaderAiProfile }),
      ...(encounter.leaderWeaponAppearanceId === undefined ? {} : { leaderWeaponAppearanceId: encounter.leaderWeaponAppearanceId }),
      ...(encounter.squadTemplateId === undefined ? {} : { squadTemplateId: encounter.squadTemplateId, templateSeed: seed }),
    });
  const escortUnits = (encounter.escorts ?? []).flatMap((loadout, index) => buildEncounterSummonEnemyUnits({
    loadout,
    label: loadout.label,
    side: opposingSide,
    idPrefix: `${encounter.idPrefix ?? "encounter"}-escort`,
    key: `escort${index}`,
  }));
  return { units: [...encounterUnits, ...escortUnits] };
}

/** Writes Guixu affixes onto both sides at battle start: every affix on the opponents, only the ones acting on our side on our heroes. */
export function applyGuixuAffixes(state: BattleState, affixes: readonly GuixuAffixId[], playerSide: SideId, opponentSide: SideId, clearedStages: number): void {
  for (const unit of Object.values(state.units)) {
    if (unit.side === opponentSide) state.units[unit.id] = withGuixuEnemyAffixes(unit, affixes, clearedStages);
    else if (unit.side === playerSide && unit.kind === "hero") state.units[unit.id] = withGuixuPlayerAffixes(unit, affixes);
  }
}

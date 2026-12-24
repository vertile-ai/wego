/**
 * Hidden (touch-triggered) wild encounters: the checks after each step onto a new cell, the roll that sets up the
 * battle, and the capture roll in that battle. The game owns the maps, species lists, special species, durations and
 * the shared monster populations; it takes a hidden monster or a variant slot between the first two calls. Random draws
 * happen in a fixed order, so a seeded game replays the same encounters.
 */

import { PlayerError } from "../../player-error";
import type { SummonCaptureForm } from "../summons";
import { boostedChance } from "../leader-traits";
import { rollWildEnemyCount, rollWildLevel, WILD_SPECIES, type WildMapDefinition, type WildSpecies } from "./wild-encounters";

export type WildEncounterBlock = { status: "none" } | { status: "cooldown"; remainingSeconds: number };

export interface WildEncounterGate {
  nowMs: number;
  enteredMapAtMs: number;
  /** No encounter for this long after entering a map. */
  entryProtectionMs: number;
  /** The map is populated by hidden monsters met by touch, so there is no chance roll. */
  spatial: boolean;
  /** Encounter chance of the cell; 0 near entrances. */
  chance: number;
  /** Relative bonus to `chance`, in basis points. */
  chanceBonusBps: number;
  lastEncounterEndedAtMs: number | null;
  /** Calm period after the last encounter ended. */
  cooldownMs: number;
  /** Repellent incense is lit and every monster of the scene is below the player, so monsters scatter. */
  repelled: boolean;
}

/**
 * Checks after the player stepped onto a new cell, in order: entry protection, a zero-chance cell, the cooldown, the
 * chance roll and repellent incense. Draws one number, and only on a chance map past protection and cooldown.
 * Returns undefined when the encounter goes ahead.
 */
export function checkWildEncounter(gate: WildEncounterGate, random: () => number): WildEncounterBlock | undefined {
  if (gate.nowMs - gate.enteredMapAtMs < gate.entryProtectionMs || (!gate.spatial && gate.chance === 0)) {
    return { status: "none" };
  }
  if (gate.lastEncounterEndedAtMs !== null) {
    const remainingMs = gate.cooldownMs - (gate.nowMs - gate.lastEncounterEndedAtMs);
    if (remainingMs > 0) return { status: "cooldown", remainingSeconds: Math.ceil(remainingMs / 1000) };
  }
  if (!gate.spatial && random() >= boostedChance(gate.chance, gate.chanceBonusBps)) return { status: "none" };
  // Scattered monsters take no cooldown and no variant slot.
  if (gate.repelled) return { status: "none" };
  return undefined;
}

export interface WildCaptureRules {
  /** Species capturable as a normal encounter on every map. */
  capturableSpeciesIds: ReadonlySet<string>;
  /** The current map opens normal capture for every species. */
  mapCapturable: boolean;
  /** Species met in wild form at their rolled level, except that `babyChance` of them come as babies. Other species come as babies. */
  wildFormSpeciesIds: ReadonlySet<string>;
  babyChance: number;
  /** Species never drawn as escorts. The target's own species is never an escort either, so the two are not confused. */
  escortExcludedIds: ReadonlySet<string>;
}

export interface WildEncounterInput {
  definition: WildMapDefinition;
  speciesId: string;
  /** Form of the hidden monster touched; undefined on a chance map. */
  hiddenForm?: SummonCaptureForm;
  isVariant: boolean;
  /** Fielded heroes; sets the number of monsters. */
  partySize: number;
}

/** The summon generator of the game: the record to capture and its battle loadout, or an escort's loadout. */
export type RollWildSummon<T> = (speciesId: string, isVariant: boolean, captureForm: SummonCaptureForm, level: number) => T;

export interface WildEncounterRoll<T> {
  species: WildSpecies;
  captureForm: SummonCaptureForm;
  /** Level of the target in battle and once captured: the rolled individual level in wild form, otherwise 0. */
  startingLevel: number;
  enemyCount: number;
  target: T;
  escorts: T[];
}

/**
 * Sets up a hidden encounter once it goes ahead. Draws in order: the individual level, the baby chance of a wild-form
 * species, the target summon (through `rollSummon`), the enemy count, then per escort its species, level and summon.
 * Every monster fights as a summon, so only a capturable encounter can start.
 */
export function rollWildEncounter<T>(
  input: WildEncounterInput, rules: WildCaptureRules, random: () => number, rollSummon: RollWildSummon<T>,
): WildEncounterRoll<T> {
  const { definition, hiddenForm, isVariant } = input;
  const species = WILD_SPECIES[input.speciesId]!;
  const wildForm = rules.wildFormSpeciesIds.has(species.id);
  const level = rollWildLevel(definition, species.carryLevel, random);
  const capturable = hiddenForm !== undefined || isVariant || rules.capturableSpeciesIds.has(species.id) || rules.mapCapturable;
  if (!capturable) throw new Error("野外暗雷只由隐藏怪物或捕捉目标触发。");
  const captureForm: SummonCaptureForm = hiddenForm !== undefined ? hiddenForm : isVariant
    ? "variant"
    : wildForm && random() < rules.babyChance ? "baby" : wildForm ? "wild" : "baby";
  // Babies and variants only appear at level 0.
  const startingLevel = captureForm === "wild" ? level : 0;
  const target = rollSummon(species.id, isVariant, captureForm, startingLevel);
  const enemyCount = rollWildEnemyCount(input.partySize, random);
  const fieldSpeciesIds = definition.speciesIds.filter((id) => !rules.escortExcludedIds.has(id) && id !== species.id);
  const escorts = Array.from({ length: enemyCount - 1 }, () => {
    const escort = WILD_SPECIES[fieldSpeciesIds[Math.floor(random() * fieldSpeciesIds.length)]!]!;
    return rollSummon(escort.id, false, "wild", rollWildLevel(definition, escort.carryLevel, random));
  });
  return { species, captureForm, startingLevel, enemyCount, target, escorts };
}

export interface CaptureChanceRules {
  baseChance: number;
  /** Added in proportion to the HP the target has lost. */
  lowHpBonus: number;
}

/** One capture attempt: the battle and its round. */
export interface CaptureAttempt {
  battleId: string;
  round: number;
}

/**
 * Capture roll: chance = base + (1 - current HP share) x low-HP bonus. One attempt per battle round; a failed attempt
 * leaves the target in battle. The game records `attempt` as the last one after the roll.
 */
export function rollCapture(
  target: { hp: number; maxHp: number }, attempt: CaptureAttempt, lastAttempt: CaptureAttempt | null,
  rules: CaptureChanceRules, random: () => number,
): { success: boolean; chance: number; hpPercent: number } {
  if (lastAttempt?.battleId === attempt.battleId && lastAttempt.round === attempt.round) {
    throw new PlayerError("本回合已经尝试过捕捉，请下回合再试。");
  }
  const hpRatio = target.maxHp > 0 ? Math.min(1, target.hp / target.maxHp) : 1;
  const chance = rules.baseChance + (1 - hpRatio) * rules.lowHpBonus;
  return { success: random() < chance, chance, hpPercent: Math.round(hpRatio * 100) };
}

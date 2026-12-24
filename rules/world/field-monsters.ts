/**
 * Monsters standing on shared field maps that every player can see and challenge: where they spawn, how a challenge
 * claims one, how the battle's end frees or removes it, which maps a drop picks, and the squad that fights for it.
 * The game owns the monster records, kinds, names, maps, rewards, texts and numbers; these functions take them as input.
 * Random draws happen in a fixed order, so a seeded game replays the same drops.
 */

import { PlayerError } from "../../player-error";
import { isReachable, isWalkable, type Cell, type MapGrid } from "wego-engine/world/grid";
import type { NpcSummonSpec } from "../npc-units";
import { SUMMON_SKILL_CATALOG } from "../summon-skill-catalog";
import { rollWildEnemyCount, WILD_SPECIES } from "./wild-encounters";

export interface FieldCellRules {
  /** Cells kept free at each edge, so the monster's head and name stay inside the map picture. */
  margin: { left: number; top: number; right: number; bottom: number };
  /** Minimum Chebyshev distance to every portal; 1 only keeps the monster off the portal cell itself. */
  portalClearance: number;
}

/**
 * A random cell inside the margins, clear of portals, walkable and reachable from the map's spawn (players must walk up
 * to the monster). Draws two numbers (column, row) per try until one fits.
 */
export function randomFieldCell(map: MapGrid, rules: FieldCellRules, random: () => number): Cell {
  const { margin, portalClearance } = rules;
  for (;;) {
    const cell: Cell = [Math.floor(random() * map.columns), Math.floor(random() * map.rows)];
    if (cell[0] < margin.left || cell[1] < margin.top || cell[0] >= map.columns - margin.right || cell[1] >= map.rows - margin.bottom) continue;
    if (map.portals.some(portal => Math.max(Math.abs(portal.cell[0] - cell[0]), Math.abs(portal.cell[1] - cell[1])) < portalClearance)) continue;
    if (isWalkable(map, cell) && isReachable(map, map.spawn, cell)) return cell;
  }
}

/** Whether `cell` is within `radius` cells (straight-line distance) of `target`. */
export function withinChallengeRange(target: Cell, cell: Cell, radius: number): boolean {
  return Math.hypot(target[0] - cell[0], target[1] - cell[1]) <= radius;
}

/** The shared part of a field monster record. */
export interface FieldMonsterSlot {
  id: string;
  mapId: string;
  cell: Cell;
  status: "idle" | "fighting";
  battleId: string | null;
}

/** Player-facing refusals of a challenge, in the order they are checked. */
export interface FieldChallengeMessages {
  gone: string;
  fighting: string;
  otherMap: string;
  tooFar: string;
}

/** Checks a challenge before the game's own conditions: the monster still exists, is free, on the challenger's map and in range. */
export function checkFieldChallenge<M extends FieldMonsterSlot>(
  monster: M | undefined, challenger: { mapId: string; cell: Cell }, radius: number, messages: FieldChallengeMessages,
): M {
  if (!monster) throw new PlayerError(messages.gone);
  if (monster.status === "fighting") throw new PlayerError(messages.fighting);
  if (monster.mapId !== challenger.mapId) throw new PlayerError(messages.otherMap);
  if (!withinChallengeRange(monster.cell, challenger.cell, radius)) throw new PlayerError(messages.tooFar);
  return monster;
}

/** Subscription to a battle's snapshots; returns the function that stops it. */
export type BattleSubscribe<S> = (battleId: string, listener: (snapshot: S) => void) => () => void;

/**
 * Marks the monster as fought in `battleId` and calls `settle` once when that battle finishes. A later notice, or one
 * for a battle the monster no longer belongs to, is ignored.
 */
export function occupyFieldMonster<S extends { phase: string }>(
  monster: FieldMonsterSlot, battleId: string, subscribe: BattleSubscribe<S>, settle: (snapshot: S) => void,
): void {
  monster.status = "fighting";
  monster.battleId = battleId;
  const stop = subscribe(battleId, (snapshot) => {
    if (snapshot.phase !== "finished" || monster.battleId !== battleId) return;
    stop();
    settle(snapshot);
  });
}

/** Puts a monster back after a lost or abandoned battle, for the next player. */
export function freeFieldMonster(monster: FieldMonsterSlot): void {
  monster.status = "idle";
  monster.battleId = null;
}

/** Removes idle monsters whose time is up, telling `changed` each map; monsters in battle wait for the battle to end. */
export function expireFieldMonsters<M extends FieldMonsterSlot & { expiresAtMs: number }>(
  monsters: Map<string, M>, now: () => number, changed: (mapId: string) => void,
): void {
  for (const monster of monsters.values()) {
    if (monster.status === "idle" && monster.expiresAtMs <= now()) {
      monsters.delete(monster.id);
      changed(monster.mapId);
    }
  }
}

/**
 * One drop over level bands: in each band, pick up to `mapsPerBand` different maps, and for each map draw a count in
 * `perMap` and `place` that many monsters there before the next draw. Returns the picked maps in order.
 */
export function dropAcrossBands(
  bands: readonly (readonly string[])[], mapsPerBand: number, perMap: { min: number; max: number }, random: () => number,
  place: (mapId: string, count: number) => void,
): string[] {
  const picked: string[] = [];
  for (const band of bands) {
    const pool = [...band];
    for (let index = 0; index < mapsPerBand && pool.length > 0; index += 1) {
      const [mapId] = pool.splice(Math.floor(random() * pool.length), 1);
      place(mapId!, perMap.min + Math.floor(random() * (perMap.max - perMap.min + 1)));
      picked.push(mapId!);
    }
  }
  return picked;
}

/**
 * After a win against the highest choosable star of a kind, the kind's unique top-star monster appears with `chance`,
 * when none is alive. Draws one number, and only when every other condition holds.
 */
export function rollsTopMonster(
  input: { won: boolean; star: number; maxStar: number; topAlive: boolean; chance: number }, random: () => number,
): boolean {
  return input.won && input.star === input.maxStar && !input.topAlive && random() < input.chance;
}

/**
 * A field monster's squad: the leader plus escorts drawn from `escortSpeciesIds`, the total rolled by the number of
 * fielded heroes. The leader fights with the boss profile, escorts as beasts.
 */
export function fieldMonsterSquad(
  leaderSpeciesId: string, leaderName: string, escortSpeciesIds: readonly string[], partySize: number, random: () => number,
): NpcSummonSpec[] {
  return [leaderSpeciesId, ...Array.from({ length: rollWildEnemyCount(partySize, random) - 1 }, () => escortSpeciesIds[Math.floor(random() * escortSpeciesIds.length)]!)].map((speciesId, index) => {
    const species = WILD_SPECIES[speciesId]!;
    return {
      key: String(index),
      label: index === 0 ? leaderName : species.name,
      modelId: species.modelId,
      preset: index === 0 ? "boss" as const : "beast" as const,
      role: species.role,
      skillIds: [...species.skillIds],
      abilityIds: species.skillIds.flatMap(id => SUMMON_SKILL_CATALOG[id].abilityId ? [SUMMON_SKILL_CATALOG[id].abilityId!] : []),
    };
  });
}

/** The first fixed slot (every `intervalMs` since the epoch) after `nowMs`. */
export function nextFixedSlot(nowMs: number, intervalMs: number): number {
  return (Math.floor(nowMs / intervalMs) + 1) * intervalMs;
}

/** A random moment inside window `windowIndex` of `windowMs` (windows counted from the epoch). */
export function randomTimeInWindow(windowIndex: number, windowMs: number, random: () => number): number {
  return windowIndex * windowMs + Math.floor(random() * windowMs);
}

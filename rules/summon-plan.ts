import { abilities } from "./abilities";
import { activeOwnerPet, canChoose, isDamaging } from "./ai-core";
import type { ScenarioSummonLoadout } from "./scenario";
import type { SummonReserves } from "./round-sim";
import type { BattleState, SideId, SummonUnitState, UnitState } from "./types";

export const PET_JOB = { shield: "盾宠", speed: "千速", focus: "点杀", area: "群攻" } as const;
export type PetJob = keyof typeof PET_JOB;

// The same model can be built for fast rescues or for damage. Inspect its actual build.
export function petJob(pet: SummonUnitState | ScenarioSummonLoadout): PetJob {
  const skills = pet.skillIds ?? [];
  const stats = "baseStats" in pet ? pet.baseStats : pet.combatStats;
  const attacks = (pet.abilityIds ?? []).map(id => abilities[id]).filter(a => a && isDamaging(a));
  if (attacks.some(a => a.maximumTargets === 1)) return "focus";
  if (attacks.some(a => a.maximumTargets > 1)) return "area";
  if (skills.includes("furnace-mastery") || skills.includes("advanced-reflection")
    || skills.includes("advanced-defense") && (skills.includes("gourd-immortal-art") || skills.includes("advanced-sturdiness"))) return "shield";
  if (skills.includes("advanced-combo") || skills.includes("combo")) return "focus";
  if (skills.includes("advanced-flight") && (skills.includes("first-strike") || skills.includes("advanced-agility"))
    || stats && (stats.speed ?? 0) > (stats.physicalAttack ?? 0)) return "speed";
  return stats && (stats.physicalDefense ?? 0) >= (stats.physicalAttack ?? 0) ? "shield" : "focus";
}

export function isRescuePet(unit: UnitState): boolean {
  if (unit.kind !== "summon" || !unit.collectionSummonId || unit.cloneSourceId) return false;
  const job = petJob(unit);
  return job === "speed" || job === "shield";
}

export function needsPetSupport(state: BattleState, actor: UnitState): boolean {
  if (!isRescuePet(actor)) return false;
  const units = Object.values(state.units);
  const heroes = units.filter(u => u.side === actor.side && u.kind === "hero");
  return heroes.some(u => u.condition === "active")
    && heroes.some(u => u.condition === "downed" || u.condition === "active" && u.hp * 2 < u.baseStats.maxHp)
    && units.filter(u => u.side !== actor.side && u.kind !== "system" && u.condition === "active").length > 1;
}

export function spellPressure(state: BattleState, side: SideId): boolean {
  return Object.values(state.units).filter(u => u.side === side && u.kind === "hero" && u.role === "spell").length >= 2;
}

// Fill gaps across the team in one pass. A queued action by a downed owner cannot cover a standing owner's need.
export function planReplacements(state: BattleState, side: SideId, offers: Map<string, Set<PetJob>>) {
  const units = Object.values(state.units);
  const owners = units.filter(u => u.side === side && u.kind === "hero");
  const counts = { shield: 0, speed: 0, focus: 0, area: 0 };
  const open = owners.filter(owner => {
    const pet = activeOwnerPet(units, owner.id);
    if (pet?.kind === "summon") {
      counts[petJob(pet)]++;
      return false;
    }
    return offers.get(owner.id)?.size && canChoose(owner, abilities.callSummon);
  });
  const pressure = owners.some(u => u.condition === "downed" || u.hp * 2 < u.baseStats.maxHp) || open.length >= 2;
  const needs: PetJob[] = pressure ? ["shield", "speed", "focus"] : ["focus", "speed", "shield"];
  const doubleSpell = spellPressure(state, side);
  const plan = new Map<string, PetJob>();
  for (const condition of ["active", "downed"]) {
    const pending = open.filter(u => u.condition === condition).sort((a, b) => offers.get(a.id)!.size - offers.get(b.id)!.size);
    for (const job of needs) {
      if (counts[job]) continue;
      const owner = pending.find(u => !plan.has(u.id) && offers.get(u.id)!.has(job));
      if (!owner) continue;
      plan.set(owner.id, job);
      counts[job]++;
    }
    for (const owner of pending) {
      if (plan.has(owner.id)) continue;
      const choices = offers.get(owner.id)!;
      const extra: PetJob[] = doubleSpell && counts.area < counts.focus ? ["area", "focus"] : ["focus", "area"];
      const job = extra.find(j => choices.has(j)) ?? [...choices].sort((a, b) => counts[a] - counts[b])[0]!;
      plan.set(owner.id, job);
      counts[job]++;
    }
  }
  return plan;
}

export function reserveJobs(state: BattleState, side: SideId, reserves: SummonReserves) {
  const offers = new Map<string, Set<PetJob>>();
  for (const [id, pets] of Object.entries(reserves)) {
    if (pets?.length) offers.set(id, new Set(pets.map(petJob)));
  }
  return planReplacements(state, side, offers);
}

import { starEffectSkillId, nativeStarTalentDefinition, STAR_TALENT_DATA, targetIsNonPlayer } from "./star-talents";
import type { AbilityDefinition, UnitState } from "./types";

/** guigu nodes bind only by the native skill id on the current page; rules are never inferred from the Chinese effect text. */
export function hasGuiguTalent(actor: UnitState, skillId: number): boolean {
  return actor.kind === "hero" && actor.sectId === "guigu"
    && (actor.starTalentIds ?? []).some(id => starEffectSkillId(nativeStarTalentDefinition(id, actor.starTalentPageId)?.sourceSkillId ?? 0) === skillId);
}

export const GUIGU_SIGN_STATUS_IDS = ["guiguTanlang", "guiguPojun", "guiguQisha"] as const;
export type GuiguSign = typeof GUIGU_SIGN_STATUS_IDS[number];

export function guiguSignCount(actor: UnitState): number {
  return GUIGU_SIGN_STATUS_IDS.filter(id => actor.statuses.some(status => status.statusId === id)).length;
}

/** With guiguStarEnergy, or with all three star signs present during guiguStargazing, spells cost no energy. */
export function guiguCastsFree(actor: UnitState): boolean {
  return actor.statuses.some(status => status.statusId === "guiguStarEnergy") || guiguKeepsSigns(actor);
}

/** With all three star signs present during guiguStargazing, spells also do not consume star signs. */
export function guiguKeepsSigns(actor: UnitState): boolean {
  return guiguSignCount(actor) === 3 && actor.statuses.some(status => status.statusId === "guiguStargazing");
}

/** Whether a held tanlang or pojun sign applies to this skill; guiguStargazing widens the set of spells that can trigger it. */
export function guiguSignAffects(actor: UnitState, sign: "guiguTanlang" | "guiguPojun", key: string | undefined): boolean {
  if (key === undefined || !actor.statuses.some(status => status.statusId === sign)) return false;
  const gazing = actor.statuses.some(status => status.statusId === "guiguStargazing");
  return sign === "guiguTanlang"
    ? key === "rock_strike" || gazing && (key === "slow_rock" || key === "1712")
    : key === "star_thunder" || gazing && (key === "thunder_crossbow" || key === "heart_lock");
}

/** Talent 9812 (guanxing zidian 2): +1% seal resistance per star sign. */
export function guiguSealResistanceBps(actor: UnitState): number {
  return hasGuiguTalent(actor, 9812) ? guiguSignCount(actor) * 100 : 0;
}

/** Talent 9863 (zongheng lanyu 1): star_thunder deals extra damage equal to level x 0.8 + 30. */
export function guiguDamageFlat(actor: UnitState, abilityId: string): number {
  return guiguSkillKey(abilityId) === "star_thunder" && hasGuiguTalent(actor, 9863) ? (actor.level ?? 0) * 0.8 + 30 : 0;
}

export function guiguSkillKey(abilityId: string, effect?: AbilityDefinition["effect"]): string | undefined {
  if (effect?.kind === "soulFormula" && effect.formula.startsWith("guigu-")) return effect.formula.slice(6);
  if (abilityId.startsWith("soul_guigu_")) return abilityId.slice("soul_guigu_".length);
  return abilityId.match(/^sect_guigu_(?:crossfire|stargazing)_(.+)$/)?.[1];
}

export function isGuiguSpell(ability: Pick<AbilityDefinition, "id" | "sectId" | "tags">): boolean {
  return ability.sectId === "guigu" && ability.tags.includes("spell");
}

export function guiguHasStarForce(actor: UnitState): boolean {
  return hasGuiguTalent(actor, 8401) || hasGuiguTalent(actor, 9832);
}

export function guiguComboChance(actor: UnitState, ability: AbilityDefinition, target: UnitState | undefined, actionId?: string, isMonsterBattle = false): number {
  if (!guiguHasStarForce(actor) || !isGuiguSpell(ability)) return 0;
  const key = guiguSkillKey(ability.id, ability.effect);
  const signs = guiguSignCount(actor);
  let chance = Math.min(500, 200 + (actor.starTalentBattle?.guiguDefeatCount ?? 0) * 100);
  // Star force: star_thunder gets 5 more percentage points, outside the 5% cap.
  if (key === "star_thunder") chance += 500;
  if (key === "star_thunder" && hasGuiguTalent(actor, 9820)) chance += 500;
  if (key === "rock_strike" && targetIsNonPlayer(target, isMonsterBattle) && hasGuiguTalent(actor, 9821)) chance += 2_000;
  if (actor.statuses.some(status => status.statusId === "guiguStarChart")
    || actionId !== undefined && actor.starTalentBattle?.guiguHadChartActionId === actionId) {
    if (ability.maximumTargets > 1 && hasGuiguTalent(actor, 9822)) chance += 500;
    if (key === "1712" && hasGuiguTalent(actor, 9845)) chance += 1_500;
    if (hasGuiguTalent(actor, 12312)) chance += 2_000;
  }
  chance += actor.starTalentBattle?.guiguSoulComboBonusBps ?? 0;
  const morning = actor.statuses.find(status => status.statusId === "guiguMorningLight");
  if (morning?.statusId === "guiguMorningLight") chance += morning.comboChanceBonusBps ?? 2_500;
  if (guiguSignAffects(actor, "guiguPojun", key)) chance += hasGuiguTalent(actor, 9813) ? 4_000 : 3_000;
  if (hasGuiguTalent(actor, 9806) && (key === "star_thunder" || key === "rock_strike")) chance += signs * 200;
  if (key === "slow_rock") chance += 2_000;
  if (hasGuiguTalent(actor, 9859)) chance *= 2;
  return Math.min(10_000, chance);
}

export function guiguDamageBonusBps(actor: UnitState, abilityId: string, target: UnitState,
  isMonsterBattle: boolean, actionId?: string, friendlyStargazerCount = 0): number {
  if (actor.kind !== "hero" || actor.sectId !== "guigu") return 0;
  const key = guiguSkillKey(abilityId);
  if (key === undefined) return 0;
  let bonus = 0;
  const signs = guiguSignCount(actor);
  const hadChart = actor.statuses.some(status => status.statusId === "guiguStarChart")
    || (actionId !== undefined && actor.starTalentBattle?.guiguHadChartActionId === actionId);
  if (isMonsterBattle && key === "star_thunder" && hasGuiguTalent(actor, 9800)) bonus += 1_500;
  if (hadChart && hasGuiguTalent(actor, 9818)) bonus += 1_000;
  if (key === "thunder_crossbow" && target.kind === "summon" && hasGuiguTalent(actor, 9839)) bonus += 1_500;
  // 9827: +10% against non-heroes; with the star chart another +10%, which also applies to heroes.
  if (key === "star_thunder" && hasGuiguTalent(actor, 9827)) bonus += (target.kind !== "hero" ? 1_000 : 0) + (hadChart ? 1_000 : 0);
  if (key === "star_thunder" && actor.starTalentBattle?.guiguThunderReady && hasGuiguTalent(actor, 9825)) bonus += 2_500;
  if (key === "star_thunder" && hasGuiguTalent(actor, 9826) && target.statuses.some(status =>
    status.statusId === "healingBlocked" && status.sourceSkillId?.includes("guigu"))) bonus += 2_500;
  if (guiguSignAffects(actor, "guiguTanlang", key)) bonus += 3_000;
  const pojun = actor.statuses.some(status => status.statusId === "guiguPojun");
  const pojunAffects = guiguSignAffects(actor, "guiguPojun", key);
  if (pojunAffects) bonus += 1_000;
  if (key === "rock_strike" && target.kind === "summon" && (hasGuiguTalent(actor, 9804) || hasGuiguTalent(actor, 9878))) bonus += 3_000;
  if (hasGuiguTalent(actor, 9811) && (key === "star_thunder" || key === "rock_strike")) bonus += signs * 1_000;
  if (key === "thunder_crossbow" && hasGuiguTalent(actor, 9883) && friendlyStargazerCount === 1) {
    // thunder_crossbow gets both the chaining and the damage parts of pojun; the bonus against summons still requires actually holding pojun.
    if (!pojunAffects) bonus += 1_000;
    if (pojun && target.kind === "summon") bonus += 1_500;
  }
  return bonus;
}

export const GUIGU_EXECUTED_SKILL_IDS = new Set([
  8401, 9800, 9817, 9819, 9818, 9820, 9821, 9839, 9822, 9823, 9824, 8402, 9859, 9860, 9827,
  9832, 9801, 9802, 9803, 9806, 9805, 9804, 9807, 9808, 9809, 8452, 9811, 9883, 9810,
  9825, 9826, 9828, 9830, 9845, 9848, 12311, 12312, 9863, 9864,
  9812, 9813, 9814, 9815, 9816, 9878, 9879, 9886,
]);

export function guiguStarTalentRulesFor(ids: readonly number[], pageId: number) {
  return ids.flatMap(id => {
    const definition = nativeStarTalentDefinition(id, pageId);
    return definition?.nativeMenpaiId === 14 && GUIGU_EXECUTED_SKILL_IDS.has(starEffectSkillId(definition.sourceSkillId))
      ? [{ nativeTalentId: id, nativeSkillId: definition.sourceSkillId, pageId,
        name: definition.name, handling: definition.type === 2 ? "star-burst" : "event-hook" }]
      : [];
  });
}

export function guiguUnhandledNodes(pageId: number, talentIds: readonly number[]): number[] {
  const page = STAR_TALENT_DATA.pages.find(candidate => candidate.pageId === pageId);
  if (page?.nativeMenpaiId !== 14) return [];
  return talentIds.filter(id => {
    const definition = nativeStarTalentDefinition(id, pageId);
    return definition !== undefined && definition.learnLevel <= 119 && !GUIGU_EXECUTED_SKILL_IDS.has(starEffectSkillId(definition.sourceSkillId));
  });
}

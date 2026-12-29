import { Battle } from "../battle";
import { isRageAbilityId } from "../rage-abilities";
import type { CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition } from "../types";
import { applyEffect } from "./effects";
import type { EventCollector, RandomSource, StarTalentDamageEvent } from "./shared";
import { hasNativeStarTalent, starTalentRoll } from "./star-talent-physical";
import { applyStatus } from "./status";

export function applyTiangongThunderProgression(
  battle: Battle,
  actor: BattleUnit,
  ability: AbilityDefinition,
  hasTalent8977: boolean,
  hasTalent8987: boolean,
): void {
  if ((!hasTalent8977 && !hasTalent8987)
    || ability.id !== "sect_lingxiao_tiangong_thunder_guard_thunder_cut") return;

  const state = actor.starTalentBattle;
  if (hasTalent8977) {
    const active = (state.tiangongThunderStrikeDamageUntilRound ?? 0) >= battle.round;
    const previousStacks = active ? state.tiangongThunderStrikeDamageStacks ?? 0 : 0;
    state.tiangongThunderStrikeDamageStacks = Math.min(3, Math.max(0, previousStacks) + 1);
    // Stacks gained on use last for the next three rounds; this round's damage is already done, so this attack does not count them again.
    state.tiangongThunderStrikeDamageUntilRound = battle.round + 3;
  }
  if (hasTalent8987) {
    state.tiangongThunderStrikeUseCount = Math.min(3,
      Math.max(0, state.tiangongThunderStrikeUseCount ?? 0) + 1);
  }
}

/** Tianwei Chixiao III and the brown crystal: Nulei boosts the next Leiting Zhan, and the divine skill puts the caster into [Tianwei]. */
export function applyTiangongTianweiAfterAction(
  battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, ability: AbilityDefinition, random: RandomSource,
): void {
  const state = actor.starTalentBattle;
  if (hasNativeStarTalent(actor, 8966)) {
    if (ability.id === "sect_lingxiao_tiangong_thunder_guard_thunder_cut") state.tiangongThunderCutCharged = undefined;
    // Kuangnu Leizhan reuses the Nulei effect, doubled.
    const chance = ability.id === "sect_lingxiao_tiangong_thunder_guard_thunder_shock" ? 2_500
      : ability.id === "star_tianwei_rage_thunder_slash" ? 5_000 : 0;
    if (chance > 0 && starTalentRoll(battle, collector, random, actionId, actor.id, actor.id, 8966, "thunder-cut-charge", chance)) {
      state.tiangongThunderCutCharged = true;
    }
  }
  if (hasNativeStarTalent(actor, 8916) && isRageAbilityId(ability.id)) state.tiangongTianweiUntilRound = battle.round + 4;
}

export function applyTiangongRageThunderCombo(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: readonly BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
  nativeTalentId: number | undefined,
): void {
  if (nativeTalentId === undefined
    || (ability.id !== "sect_lingxiao_tiangong_thunder_guard_thunder_shock"
      && ability.id !== "star_tianwei_rage_thunder_slash")
    || ability.effect === undefined
    // The first hit already rolled; with nobody left to hit, the combo does not happen and its cooldown does not start.
    || !targets.some(target => target.isTargetable())
    || (actor.starTalentBattle.tiangongThunderSpellComboCooldownUntilRound ?? 0) >= battle.round) {
    return;
  }

  const primaryTarget = targets.find(target => target.side !== actor.side) ?? targets[0];
  if (!primaryTarget) return;
  const chanceBps = ability.id === "star_tianwei_rage_thunder_slash" ? 2_400 : 1_200;
  const checkId = `star-talent.${nativeTalentId}.spell-combo`;
  // applyDamage already rolled this chance with the same checkId before the first hit; a full round must consume
  // that result so post-processing does not roll again. Only a pure post-action call (no first-hit event) rolls on its own.
  const existingRoll = collector.events.find((event) => (
    event.type === "ChanceRolled"
      && event.actionId === actionId
      && event.sourceId === actor.id
      && event.checkId === checkId
  ));
  const triggered = existingRoll?.type === "ChanceRolled"
    ? existingRoll.success
    : starTalentRoll(
      battle,
      collector,
      random,
      actionId,
      actor.id,
      primaryTarget.id,
      nativeTalentId,
      "spell-combo",
      chanceBps,
    );
  if (!triggered) {
    return;
  }

  actor.starTalentBattle.tiangongThunderSpellComboCooldownUntilRound = battle.round + 5;
  applyEffect(
    battle,
    collector,
    actionId,
    actor.id,
    ability.effect,
    [...targets],
    random,
    rules,
    ability,
    undefined,
    undefined,
    targets.length,
  );
}

export function applyTiangongThunderShock(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  damageEvents: readonly StarTalentDamageEvent[],
  random: RandomSource,
  rules: CombatRulesConfig,
): void {
  const targetIds = [...new Set(damageEvents.map((event) => event.targetId))];
  for (const targetId of targetIds) {
    const target = battle.findUnit(targetId);
    if (target === undefined || !target.isActive()) continue;
    if (!starTalentRoll(battle, collector, random, actionId, actor.id, target.id, 8978, "thunder-shock", 3_500)) {
      continue;
    }
    applyStatus(
      battle,
      collector,
      actionId,
      actor.id,
      target,
      { kind: "status", statusId: "thunderShock", remainingRounds: 2, amount: 20, defenseScope: "physical" },
      random,
      rules,
      ability,
    );
  }
}

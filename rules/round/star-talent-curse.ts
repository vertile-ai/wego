import { getAbility } from "../abilities";
import type { Battle } from "../battle";
import { hasSealStarSkill } from "../star-talent-seal";
import type { CombatRulesConfig } from "../rules";
import type { AbilityDefinition, StatusInstance, UnitId } from "../types";
import type { BattleUnit } from "../unit";
import { applyDamage } from "./damage";
import { type EventCollector, type RandomSource, oppositeSide, readRoll } from "./shared";
import { starTalentRoll } from "./star-talent-physical";
import { canSelectEnemy, isFangcunSpellMarkFrom } from "./targets";

const STAR_BOLT = "sect_qixing_fangcun_curse_script_star_bolt";
const CURSE_MARK = "sect_qixing_fangcun_curse_script_curse_mark";
type SpellMark = Extract<StatusInstance, { statusId: "spellMarked" }>;

export const isAnyFangcunSpellMark = (status: StatusInstance): status is SpellMark => isFangcunSpellMarkFrom(status, status.sourceId);
const ownMarkOf = (unit: BattleUnit, sourceId: UnitId) =>
  unit.statuses.find((status): status is SpellMark => isFangcunSpellMarkFrom(status, sourceId));
const markCount = (unit: BattleUnit) => unit.statuses.filter(isAnyFangcunSpellMark).reduce((sum, status) => sum + (status.stacks ?? 1), 0);

function writeMark(collector: EventCollector, actionId: string, target: BattleUnit, mark: SpellMark): void {
  target.applyStatusInstance(mark);
  collector.emit({ type: "StatusApplied", actionId, sourceId: mark.sourceId, targetId: target.id, statusId: mark.statusId,
    sourceSkillId: mark.sourceSkillId, remainingRounds: mark.remainingRounds, amount: mark.damage, stacks: ownMarkOf(target, mark.sourceId)?.stacks });
}

/** Chixiao I: after knocking out a marked target, pass the caster's marks one by one to the enemy unit that has the fewest marks at that moment. */
export function transferFangcunMarks(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit, downed: BattleUnit,
  removed: readonly StatusInstance[]): void {
  if (!hasSealStarSkill(actor, 8737)) return;
  for (const mark of removed) {
    if (!isFangcunSpellMarkFrom(mark, actor.id)) continue;
    for (let index = 0; index < (mark.stacks ?? 1); index += 1) {
      const target = battle.unitsOn(downed.side).filter(unit => unit !== downed && unit.isActive())
        .sort((left, right) => markCount(left) - markCount(right) || left.id.localeCompare(right.id))[0];
      if (target === undefined) return;
      writeMark(collector, actionId, target, { ...mark, stacks: 1, damageTakenThisRound: 0,
        remainingRounds: Math.max(mark.remainingRounds, ownMarkOf(target, actor.id)?.remainingRounds ?? 0) });
    }
  }
}

/** Brown crystal Leifa Zhengdao: after Shenxiao Leifa, extend the caster's marks on each target; if a target was knocked out meanwhile, each Leifa Zhengdao grows at most once. */
export function applyThunderOathAfterAction(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit,
  ability: AbilityDefinition, random: RandomSource): void {
  if (!actor.hasStatus("thunderOath")) return;
  const state = actor.starTalentBattle;
  const events = collector.events.filter(event => event.type === "DamageApplied" && event.actionId === actionId
    && event.sourceId === actor.id && battle.findUnit(event.targetId)?.side !== actor.side);
  if (ability.id === STAR_BOLT) {
    for (const targetId of new Set(events.flatMap(event => event.type === "DamageApplied" ? [event.targetId] : []))) {
      const target = battle.getUnit(targetId);
      const mark = ownMarkOf(target, actor.id);
      if (mark === undefined || !starTalentRoll(battle, collector, random, actionId, actor.id, targetId, 8733, "extend-mark",
        5_000 + (state.fangcunThunderOathGrowth ?? 0) * 1_000)) continue;
      target.removeStatusInstance(mark);
      writeMark(collector, actionId, target, { ...mark, remainingRounds: mark.remainingRounds + 1 });
    }
  }
  if (!state.fangcunThunderOathGrown && events.some(event => event.type === "DamageApplied" && event.hpAfter === 0)) {
    state.fangcunThunderOathGrown = true;
    state.fangcunThunderOathGrowth = Math.min(3, (state.fangcunThunderOathGrowth ?? 0) + 1);
  }
}

/** At round end, each target bearing the caster's marks rolls a 20% Shenxiao Leifa; the count cap is shared across the caster's side. */
export function resolveFangcunRoundEndBolts(battle: Battle, collector: EventCollector, random: RandomSource, rules: CombatRulesConfig,
  units: readonly BattleUnit[]): void {
  const bolt = getAbility(STAR_BOLT);
  const used = { ours: 0, enemy: 0 };
  for (const actor of units) {
    const weaker = hasSealStarSkill(actor, 8794);
    if (!actor.isActive() || !weaker && !hasSealStarSkill(actor, 8731)) continue;
    const limit = weaker ? 2 : 1;
    const talentId = weaker ? 8787 : 11200;
    const actionId = `r${battle.round}-star-talent-${talentId}-${actor.id}`;
    const marked = battle.unitsOn(oppositeSide(actor.side))
      .filter(target => canSelectEnemy(actor, target, bolt) && ownMarkOf(target, actor.id) !== undefined)
      .sort((left, right) => left.id.localeCompare(right.id));
    for (const target of marked) {
      if (used[actor.side] >= limit) break;
      if (!starTalentRoll(battle, collector, random, actionId, actor.id, target.id, talentId, "round-end-shenxiao", 2_000)) continue;
      used[actor.side] += 1;
      applyDamage(battle, collector, {
        actionId,
        sourceId: actor.id,
        targetId: target.id,
        damageKind: "magic",
        element: "thunder",
        basePower: 340,
        ...(weaker ? { damageMultiplierBps: 7_000 } : {}),
        abilityId: bolt.id,
        // Round-end Shenxiao Leifa carries an actionId but has no action of its own, so it is passive damage.
        damageOrigin: "passive",
        isQixingCurseSpell: true,
        isPrimaryTarget: true,
        targetCount: 1,
        recordSpellMark: false,
      }, random, rules);
    }
  }
}

/** Chixiao III: if no enemy has any mark at round end, put 4-round marks on two random targets. */
export function seedFangcunMarksAtRoundEnd(battle: Battle, collector: EventCollector, random: RandomSource): void {
  const bolt = getAbility(STAR_BOLT);
  for (const actor of battle.units) {
    if (!actor.isActive() || !hasSealStarSkill(actor, 8738)) continue;
    const enemies = battle.unitsOn(oppositeSide(actor.side));
    if (enemies.some(unit => unit.statuses.some(isAnyFangcunSpellMark))) continue;
    const actionId = `r${battle.round}-star-talent-8738-${actor.id}`;
    const candidates = enemies.filter(unit => canSelectEnemy(actor, unit, bolt));
    for (let index = 0; index < 2 && candidates.length > 0; index += 1) {
      const roll = readRoll(random, { round: battle.round, actionId, sourceId: actor.id, targetId: actor.id,
        checkId: "star-talent.8738.seed-mark", hitIndex: index });
      const [target] = candidates.splice(Math.min(candidates.length - 1, Math.floor(roll * candidates.length / 10_000)), 1);
      writeMark(collector, actionId, target!, { statusId: "spellMarked", sourceId: actor.id, sourceSkillId: CURSE_MARK,
        remainingRounds: 4, damage: 24, damageRatioBps: 2_400, damageTakenThisRound: 0, onlyWhileSealed: false, stacks: 1 });
    }
  }
}

import { canSelectEnemy } from "./targets";
import { Battle } from "../battle";
import { statusIsDispellable, statusIsNegative } from "../status-classes";
import { GUIGU_SIGN_STATUS_IDS, guiguCastsFree, guiguComboChance, guiguHasStarForce, guiguKeepsSigns, guiguSignAffects, guiguSignCount, guiguSkillKey, hasGuiguTalent, isGuiguSpell, type GuiguSign } from "../star-talent-guigu";
import type { CombatRulesConfig } from "../rules";
import { BattleUnit } from "../unit";
import type { AbilityDefinition, BattleEvent, SideId } from "../types";
import { applyDamage } from "./damage";
import { give } from "./native-helpers";
import { type EventCollector, type RandomSource, readRoll } from "./shared";
import { applyStatus } from "./status";

function guiguRoll(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit,
  random: RandomSource, suffix: string, chance: number): boolean {
  const checkId = `star-talent.guigu.${suffix}` as const;
  const probabilityBps = Math.min(10_000, chance);
  const rollBps = readRoll(random, { round: battle.round, actionId, sourceId: actor.id, targetId: actor.id, checkId });
  const success = rollBps < probabilityBps;
  collector.emit({ type: "ChanceRolled", actionId, sourceId: actor.id, targetId: actor.id,
    checkId, probabilityBps, rollBps, success });
  return success;
}

/** Star signs and star energy last the whole battle unless consumed; stored as 99 rounds, which the UI shows as permanent. */
const GUIGU_PERSISTENT_ROUNDS = 99;

function applyGuiguMarker(collector: EventCollector, actionId: string, actor: BattleUnit,
  statusId: "guiguStarChart" | "guiguMorningLight" | "guiguStarEnergy" | "guiguStargazing" | GuiguSign, rounds: number): void {
  actor.applyStatusInstance({ statusId, sourceId: actor.id, remainingRounds: rounds });
  collector.emit({ type: "StatusApplied", actionId, sourceId: actor.id, targetId: actor.id,
    statusId, remainingRounds: rounds });
}

function grantGuiguSign(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit,
  random: RandomSource, requested?: GuiguSign, preferMissing = false): void {
  const missing = GUIGU_SIGN_STATUS_IDS.filter(id => !actor.hasStatus(id));
  const candidates = preferMissing && missing.length ? missing : GUIGU_SIGN_STATUS_IDS;
  const roll = requested ? 0 : readRoll(random, { round: battle.round, actionId, sourceId: actor.id,
    targetId: actor.id, checkId: "star-talent.guigu.sign-pick" });
  const id = requested ?? candidates[Math.min(candidates.length - 1, Math.floor(roll * candidates.length / 10_000))]!;
  if (actor.hasStatus(id)) return;
  applyGuiguMarker(collector, actionId, actor, id, GUIGU_PERSISTENT_ROUNDS);
  if (hasGuiguTalent(actor.toState(), 9805) && guiguSignCount(actor.toState()) === 3 && !actor.hasStatus("guiguStarEnergy")) {
    applyGuiguMarker(collector, actionId, actor, "guiguStarEnergy", GUIGU_PERSISTENT_ROUNDS);
  }
}

/** Grants between minimum and maximum distinct random star signs; a sign already held does not stack. */
function grantRandomGuiguSigns(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit,
  random: RandomSource, minimum: number, maximum: number): void {
  const pick = (checkId: "star-talent.guigu.sign-count" | "star-talent.guigu.sign-pick", size: number, hitIndex: number) =>
    Math.min(size - 1, Math.floor(readRoll(random, { round: battle.round, actionId, sourceId: actor.id, targetId: actor.id,
      checkId, hitIndex }) * size / 10_000));
  const count = minimum + pick("star-talent.guigu.sign-count", maximum - minimum + 1, 0);
  const pool = [...GUIGU_SIGN_STATUS_IDS];
  for (let index = 0; index < count; index += 1) {
    grantGuiguSign(battle, collector, actionId, actor, random, pool.splice(pick("star-talent.guigu.sign-pick", pool.length, index), 1)[0]);
  }
}

/** guiguStargazing grants 1 to 3 star signs at each round end; the chixiao 2 talent grants 1 to 2 at each round end under guiguMorningLight. */
export function resolveGuiguRoundEnd(battle: Battle, collector: EventCollector, random: RandomSource): void {
  for (const actor of battle.units) {
    if (!actor.isActive() || actor.toState().sectId !== "guigu") continue;
    if (actor.hasStatus("guiguStargazing")) {
      grantRandomGuiguSigns(battle, collector, `r${battle.round}-guigu-stargazing-${actor.id}`, actor, random, 1, 3);
    }
    if (actor.hasStatus("guiguMorningLight") && hasGuiguTalent(actor.toState(), 9886)) {
      grantRandomGuiguSigns(battle, collector, `r${battle.round}-guigu-morning-${actor.id}`, actor, random, 1, 2);
    }
  }
}

function grantGuiguChart(battle: Battle, collector: EventCollector, actionId: string,
  actor: BattleUnit, rounds: number): void {
  if (!actor.hasStatus("guiguStarChart") && actor.starTalentBattle.guiguChartBlockedRound !== battle.round) {
    applyGuiguMarker(collector, actionId, actor, "guiguStarChart", rounds);
    actor.starTalentBattle.guiguChartBlockedRound = battle.round;
    actor.starTalentBattle.guiguChartKept = undefined;
    actor.starTalentBattle.guiguChartFreeUsed = undefined;
  }
}

export function resolveGuiguRoundStart(battle: Battle, collector: EventCollector, random: RandomSource, side?: SideId): void {
  for (const actor of battle.units) {
    if (!actor.isActive() || actor.toState().sectId !== "guigu" || side !== undefined && actor.side !== side) continue;
    const actionId = `r${battle.round}-guigu-start-${actor.id}`;
    if (actor.hasStatus("guiguStarChart")) actor.starTalentBattle.guiguChartBlockedRound = battle.round;
    if (hasGuiguTalent(actor.toState(), 9832) && battle.round === 1 && !actor.starTalentBattle.guiguEntryGranted) {
      actor.starTalentBattle.guiguEntryGranted = true;
      const guaranteed = hasGuiguTalent(actor.toState(), 9807);
      grantGuiguSign(battle, collector, actionId, actor, random, guaranteed ? "guiguTanlang" : undefined);
      if (guaranteed && guiguRoll(battle, collector, actionId, actor, random, "entry-extra-sign", 3_000)) {
        grantGuiguSign(battle, collector, actionId, actor, random, undefined, true);
      }
    }
    // Talent 12311 (crossfire chixiao 2): if this side has exactly one crossfire guigu, it starts the battle with a star chart.
    if (hasGuiguTalent(actor.toState(), 12311) && battle.round === 1 && !actor.starTalentBattle.guiguEntryGranted) {
      actor.starTalentBattle.guiguEntryGranted = true;
      if (battle.unitsOn(actor.side).filter(unit => unit.kind === "hero" && unit.toState().sectId === "guigu"
        && unit.toState().pathId === "crossfire").length === 1) grantGuiguChart(battle, collector, actionId, actor, 3);
    }
    if (hasGuiguTalent(actor.toState(), 9803) && battle.round % 3 === 0) {
      grantGuiguSign(battle, collector, actionId, actor, random, undefined, true);
    }
    if (actor.activeStarBurst(battle.round) === "guigu/stargazing") {
      for (const id of GUIGU_SIGN_STATUS_IDS) grantGuiguSign(battle, collector, actionId, actor, random, id);
    }
  }
}

interface GuiguActionPlan {
  chartEffect: boolean;
  hadChart: boolean;
  consumeChart: boolean;
  /** A spirit formula cast under the star chart without consuming it (9828). */
  freeChartUse: boolean;
  gainChart: boolean;
  freeEnergy: boolean;
  /** Star signs that took effect in this action and disappear when it ends. */
  spentSigns: GuiguSign[];
  additionalTargets: number;
}

export function prepareGuiguAction(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit,
  ability: AbilityDefinition, random: RandomSource): GuiguActionPlan {
  const plan: GuiguActionPlan = { chartEffect: false, hadChart: false, consumeChart: false,
    freeChartUse: false, gainChart: false, freeEnergy: false, spentSigns: [], additionalTargets: 0 };
  if (!isGuiguSpell(ability)) return plan;
  const key = guiguSkillKey(ability.id, ability.effect);
  const chartSkill = [1712,1713,1714,1715].includes(ability.nativeSkillId ?? 0) || ["star_eclipse", "cleansing_dust", "morning_shield", "firefly", "slow_rock", "thunder_crossbow", "heart_lock"].includes(key ?? "");
  const state = actor.toState();
  plan.hadChart = actor.hasStatus("guiguStarChart");
  if (chartSkill && plan.hadChart) {
    plan.chartEffect = true;
    plan.freeChartUse = [1712, 1713, 1714].includes(ability.nativeSkillId ?? 0) && hasGuiguTalent(state, 9828)
      && !actor.starTalentBattle.guiguChartFreeUsed;
    plan.consumeChart = !plan.freeChartUse && !(ability.soulFormula && hasGuiguTalent(state, 9823)
      && guiguRoll(battle, collector, actionId, actor, random, "retain-chart", 3_000));
  } else if (chartSkill && ability.soulFormula && hasGuiguTalent(state, 9823)) {
    plan.chartEffect = guiguRoll(battle, collector, actionId, actor, random, "soul-chart", 3_000);
    if (!plan.chartEffect) plan.gainChart = guiguRoll(battle, collector, actionId, actor, random, "soul-gain-chart", 3_000);
  }
  if ([1712, 1713, 1714].includes(ability.nativeSkillId ?? 0) && !plan.hadChart && hasGuiguTalent(state, 9828)) {
    plan.gainChart = guiguRoll(battle, collector, actionId, actor, random, "native-gain-chart", 3_000);
  }
  if (chartSkill && !plan.chartEffect && actor.hasStatus("guiguQisha")) {
    // qisha only affects firefly with talent 9810 (zidian 3), and native skills 1713 / 1714 only during guiguStargazing.
    const allowed = key === "firefly" ? hasGuiguTalent(state, 9810)
      : key !== "1713" && key !== "1714" || actor.hasStatus("guiguStargazing");
    if (allowed && (key === "star_eclipse" || guiguRoll(battle, collector, actionId, actor, random,
      "qisha-chart", 3_000 + (hasGuiguTalent(state, 9810) ? guiguSignCount(state) * 1_000 : 0)
        + (hasGuiguTalent(state, 9814) ? 1_500 : 0)))) {
      plan.chartEffect = true;
      plan.spentSigns.push("guiguQisha");
    }
  }
  if (guiguSignAffects(state, "guiguTanlang", key)) plan.spentSigns.push("guiguTanlang");
  if (guiguSignAffects(state, "guiguPojun", key)) plan.spentSigns.push("guiguPojun");
  if (guiguKeepsSigns(state)) plan.spentSigns = [];
  plan.freeEnergy = guiguCastsFree(state) && (ability.energyCost ?? 0) > 0;
  if (key === "heart_lock" && plan.chartEffect) plan.additionalTargets = 1;
  return plan;
}

export function commitGuiguAction(battle: Battle, collector: EventCollector, actionId: string,
  actor: BattleUnit, plan: GuiguActionPlan): void {
  if (plan.hadChart) {
    actor.starTalentBattle.guiguHadChartActionId = actionId;
    actor.starTalentBattle.guiguChartRounds = actor.statuses.find(status => status.statusId === "guiguStarChart")?.remainingRounds;
  }
  if (plan.freeChartUse) actor.starTalentBattle.guiguChartFreeUsed = true;
  actor.starTalentBattle.guiguSpentSigns = plan.spentSigns.length ? { actionId, signs: plan.spentSigns } : undefined;
  if (plan.chartEffect) actor.starTalentBattle.guiguChartEffectActionId = actionId;
  const consume = (statusId: "guiguStarChart" | "guiguStarEnergy") => {
    for (const status of actor.removeStatuses(status => status.statusId === statusId)) {
      collector.emit({ type: "StatusRemoved", actionId, sourceId: actor.id, targetId: actor.id, statusId: status.statusId });
    }
  };
  if (plan.consumeChart) consume("guiguStarChart");
  if (plan.freeEnergy && !guiguKeepsSigns(actor.toState())) consume("guiguStarEnergy");
  if (plan.gainChart) grantGuiguChart(battle, collector, actionId, actor, 3);
}

/** The base attack coefficient, the unpublished healing boost and the morning light / star chart extensions are WEGO settings. */
export function resolveGuiguSpell(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit,
  ability: AbilityDefinition, targets: BattleUnit[], random: RandomSource, rules: CombatRulesConfig): void {
  const key = guiguSkillKey(ability.id, ability.effect);
  const chart = actor.starTalentBattle.guiguChartEffectActionId === actionId;
  const power = guiguBasePower(ability);
  const reduction = key === "star_eclipse" || key === "cleansing_dust" ? 7_000 : 10_000;
  const damage = (victims: BattleUnit[], multiplier: number, trigger?: "magic-combo") => {
    for (const target of victims) {
      if (!target.isTargetable()) continue;
      applyDamage(battle, collector, { actionId, sourceId: actor.id, targetId: target.id,
        abilityId: ability.id, damageKind: "magic", element: ability.element ?? "earth", basePower: power,
        damageMultiplierBps: multiplier, targetCount: targets.length, isPrimaryTarget: target === targets[0],
        ...(trigger ? { trigger } : {}),
      }, random, rules);
    }
  };
  const before = collector.events.length;
  damage(targets, reduction);
  if (key === "thunder_crossbow") {
    const secondMultiplier = chart ? 12_000 : 6_000;
    damage(targets, secondMultiplier * (battle.mode === "pvp" ? 0.5 : 1));
    if (chart && hasGuiguTalent(actor.toState(), 9860)) {
      const defeated = collector.events.slice(before).filter(event => event.type === "DamageApplied"
        && event.sourceId === actor.id && event.hpAfter === 0).map(event => "targetId" in event ? event.targetId : "");
      let extraCount = new Set(defeated).size;
      const extras = battle.units.filter(unit => canSelectEnemy(actor, unit, ability) && !targets.includes(unit));
      for (const extra of extras) {
        if (extraCount-- <= 0) break;
        // The added targets were not hit by the first segment, so the PVP halving for repeated hits on the same target does not apply.
        const damageBefore = collector.events.length;
        damage([extra], secondMultiplier);
        if (collector.events.slice(damageBefore).some(event => event.type === "DamageApplied"
          && event.targetId === extra.id && event.hpAfter === 0)) extraCount += 1;
      }
    }
    // Both segments and the follow-up share this action id, so the later chain (lianxing) is rolled only once.
  }
  if (key === "star_eclipse" || key === "heart_lock") {
    for (const target of targets.filter(unit => unit.isActive())) applyStatus(battle, collector, actionId, actor.id, target,
      { kind: "status", statusId: "healingBlocked", remainingRounds: 3 }, random, rules, ability);
  }
  if ((key === "star_eclipse" || key === "slow_rock") && chart
    && collector.events.slice(before).some(event => event.type === "DamageApplied" && event.sourceId === actor.id && event.hpAfter === 0)) {
    const candidates = battle.units.filter(unit => canSelectEnemy(actor, unit, ability) && !targets.includes(unit));
    const pick = candidates.length ? readRoll(random, { round: battle.round, actionId, sourceId: actor.id,
      targetId: actor.id, checkId: "star-talent.guigu.chart-follow-up-target" }) : 0;
    const extra = candidates[Math.min(candidates.length - 1, Math.floor(pick * candidates.length / 10_000))];
    if (extra) {
      damage([extra], reduction);
      if (key === "star_eclipse" && extra.isActive()) applyStatus(battle, collector, actionId, actor.id, extra,
        { kind: "status", statusId: "healingBlocked", remainingRounds: 3 }, random, rules, ability);
    }
  }
  if (key === "morning_shield") {
    const enhanced = hasGuiguTalent(actor.toState(), 9830);
    const morningRounds = (chart ? 5 : 3) + (enhanced ? 2 : 0);
    applyGuiguMarker(collector, actionId, actor, "guiguMorningLight", morningRounds);
    // The native text only confirms that the star chart raises the chance further, without an amount; the extra ten percentage points are a WEGO setting.
    actor.applyStatusInstance({ statusId: "guiguMorningLight", sourceId: actor.id,
      remainingRounds: morningRounds, comboChanceBonusBps: (chart ? 3_500 : 2_500) + (enhanced ? 1_000 : 0) });
    if (hasGuiguTalent(actor.toState(), 9816)) applyGuiguMarker(collector, actionId, actor, "guiguStargazing", 5);
  }
  if (key === "cleansing_dust" || key === "firefly") {
    if (key === "cleansing_dust") {
      for (const status of actor.removeStatuses(status => statusIsNegative(status) && statusIsDispellable(status))) {
        collector.emit({ type: "StatusRemoved", actionId, sourceId: actor.id, targetId: actor.id, statusId: status.statusId });
      }
    }
    const remainingRounds = key === "cleansing_dust" && chart ? 5 : 3;
    actor.applyStatusInstance({ statusId: "guiguRecovery", sourceId: actor.id, remainingRounds, healingReceivedBps: 2_000 });
    collector.emit({ type: "StatusApplied", actionId, sourceId: actor.id, targetId: actor.id,
      statusId: "guiguRecovery", remainingRounds });
  }
}

export function applyGuiguAfterAction(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit,
  ability: AbilityDefinition, targets: BattleUnit[], random: RandomSource, rules: CombatRulesConfig): void {
  const state = actor.toState();
  if (!guiguHasStarForce(state)) return;
  const key = guiguSkillKey(ability.id, ability.effect);
  const actionDamage = () => collector.events.filter((event): event is Extract<BattleEvent, { type: "DamageApplied" }> =>
    event.type === "DamageApplied" && event.actionId === actionId && event.sourceId === actor.id);
  const defeatsBeforeCombo = new Set(actionDamage().filter(event => event.hpAfter === 0).map(event => event.targetId)).size;
  actor.starTalentBattle.guiguDefeatCount = Math.min(3, (actor.starTalentBattle.guiguDefeatCount ?? 0) + defeatsBeforeCombo);
  if (ability.soulFormula && hasGuiguTalent(state, 9824)) {
    actor.starTalentBattle.guiguSoulComboBonusBps = Math.min(1_000, (actor.starTalentBattle.guiguSoulComboBonusBps ?? 0) + 200);
  }
  // Talent 9815 (tanlang chixiao 3): when rock_strike damages a summon while tanlang is held, the summon is dizzied for two rounds.
  if (key === "rock_strike" && hasGuiguTalent(state, 9815) && actor.hasStatus("guiguTanlang")) {
    for (const target of targets) {
      if (target.kind === "summon" && target.isActive() && !target.hasStatus("abnormalImmune")
        && actionDamage().some(event => event.targetId === target.id && event.amount > 0)) {
        give(collector, actionId, target, { statusId: "dizzy", sourceId: actor.id, sourceSkillId: ability.id, remainingRounds: 2 });
      }
    }
  }
  let comboTriggered = false;
  if (isGuiguSpell(ability) && actor.isActive()) {
    const chart = actor.starTalentBattle.guiguChartEffectActionId === actionId;
    const crossfireBurst = actor.activeStarBurst(battle.round) === "guigu/crossfire"
      && !collector.events.some(event => event.type === "ChanceRolled" && event.sourceId === actor.id
        && event.checkId === "star-talent.guigu.burst-combo" && event.success);
    const chance = guiguComboChance(actor.toState(), ability, targets[0]?.toState(), actionId, battle.mode === "pve")
      + (key === "thunder_crossbow" && hasGuiguTalent(state, 9883) && !guiguSignAffects(state, "guiguPojun", key)
        && battle.unitsOn(actor.side).filter(unit => unit.toState().sectId === "guigu" && unit.toState().pathId === "stargazing").length === 1 ? 3_000 : 0);
    // With no original target left to hit, the chain is not rolled: the built-up chance stays and no chart or sign is granted.
    const combo = targets.some(target => target.isTargetable()) && guiguRoll(battle, collector, actionId, actor, random,
      crossfireBurst ? "burst-combo" : "combo", crossfireBurst || key === "firefly" && chart ? 10_000 : chance);
    comboTriggered = combo;
    if (combo) {
      actor.starTalentBattle.guiguDefeatCount = 0;
      actor.starTalentBattle.guiguSoulComboBonusBps = 0;
      const multiplier = Math.floor(5_000 * (hasGuiguTalent(state, 9819) ? 1.1 : hasGuiguTalent(state, 9864) ? 1.15 : 1)
        * (actor.hasStatus("guiguMorningLight") ? 1.1 : 1));
      const hits = actionDamage().filter(event => event.damageKind === "magic" && event.amount > 0);
      for (const target of targets) {
        if (!target.isTargetable() || !hits.some(event => event.targetId === target.id)) continue;
        applyDamage(battle, collector, { actionId, sourceId: actor.id, targetId: target.id,
          abilityId: ability.id, damageKind: "magic", element: ability.element ?? "earth",
          basePower: guiguBasePower(ability),
          damageMultiplierBps: multiplier, targetCount: targets.length, trigger: "magic-combo" }, random, rules);
      }
    }
    if (key === "star_thunder") actor.starTalentBattle.guiguThunderReady = undefined;
    if (combo && hasGuiguTalent(state, 9825)) actor.starTalentBattle.guiguThunderReady = true;
    // Enhanced star chart (12312): if this spell knocks out a target, the star chart is kept and extended by 1 round, once per chart.
    if (hasGuiguTalent(state, 12312) && actor.starTalentBattle.guiguHadChartActionId === actionId
      && !actor.starTalentBattle.guiguChartKept && actionDamage().some(event => event.hpAfter === 0)) {
      actor.starTalentBattle.guiguChartKept = true;
      applyGuiguMarker(collector, actionId, actor, "guiguStarChart", (actor.starTalentBattle.guiguChartRounds ?? 0) + 1);
    }
  }
  // Signs that took effect disappear after the whole action (including chains) ends; then signs gained in this action are settled.
  const spent = actor.starTalentBattle.guiguSpentSigns;
  if (spent?.actionId === actionId) {
    for (const sign of spent.signs) {
      if (sign === "guiguPojun" && hasGuiguTalent(state, 9879)
        && guiguRoll(battle, collector, actionId, actor, random, "retain-pojun", 3_000)) continue;
      for (const status of actor.removeStatuses(status => status.statusId === sign)) {
        collector.emit({ type: "StatusRemoved", actionId, sourceId: actor.id, targetId: actor.id, statusId: status.statusId });
      }
    }
    actor.starTalentBattle.guiguSpentSigns = undefined;
  }
  if (isGuiguSpell(ability) && actor.isActive()) {
    if (comboTriggered && hasGuiguTalent(state, 8401)) grantGuiguChart(battle, collector, actionId, actor, 4);
    if (comboTriggered && hasGuiguTalent(state, 9832)) grantGuiguSign(battle, collector, actionId, actor, random);
    if (hasGuiguTalent(state, 9817) && !ability.soulFormula && ability.maximumTargets > 1
      && guiguRoll(battle, collector, actionId, actor, random, "group-chart", 1_500)) {
      grantGuiguChart(battle, collector, actionId, actor, 3);
    }
  }
  if (hasGuiguTalent(state, 9848)) {
    const attacked = new Set(actor.starTalentBattle.guiguAttackedTargetIds);
    for (const event of actionDamage()) if (battle.findUnit(event.targetId)?.side !== actor.side) attacked.add(event.targetId);
    const ready = attacked.size >= 6 && !actor.hasStatus("guiguStarChart") && actor.starTalentBattle.guiguChartBlockedRound !== battle.round;
    if (ready) grantGuiguChart(battle, collector, actionId, actor, 3);
    actor.starTalentBattle.guiguAttackedTargetIds = ready ? [] : [...attacked];
  }
  if (key === "star_thunder" && hasGuiguTalent(state, 9801)
    && guiguRoll(battle, collector, actionId, actor, random, "thunder-pojun", 3_000)) {
    grantGuiguSign(battle, collector, actionId, actor, random, "guiguPojun");
  }
  if (key === "rock_strike" && (hasGuiguTalent(state, 9802) || hasGuiguTalent(state, 9878))) grantGuiguSign(battle, collector, actionId, actor, random, "guiguTanlang");
  if (key === "rock_strike" && hasGuiguTalent(state, 9804)) grantGuiguSign(battle, collector, actionId, actor, random, "guiguQisha");
  if (ability.soulFormula && hasGuiguTalent(state, 9808)) grantGuiguSign(battle, collector, actionId, actor, random);
  if (ability.tags.includes("rage") && hasGuiguTalent(state, 9809)) {
    grantGuiguSign(battle, collector, actionId, actor, random, undefined, true);
    grantGuiguSign(battle, collector, actionId, actor, random, undefined, true);
    if (guiguRoll(battle, collector, actionId, actor, random, "rage-extra-sign", 5_000)) grantGuiguSign(battle, collector, actionId, actor, random, undefined, true);
  }
}

function guiguBasePower(ability: AbilityDefinition): number {
  const effect = ability.effect;
  if (effect?.kind === "damage") return effect.basePower;
  if (effect?.kind === "sequence") {
    const damage = effect.effects.find(effect => effect.kind === "damage");
    if (damage?.kind === "damage") return damage.basePower;
  }
  return 300;
}

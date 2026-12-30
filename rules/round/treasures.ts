import { remove, give, randomUnit } from "./native-helpers";
import { featherRevivalHp } from "../skill-level";
import { isWholeBattleRageStatus } from "../rage-abilities";
import { passive, treasureBySkill, treasureById } from "../treasures";
import type { Battle } from "../battle";
import type { CombatRulesConfig } from "../rules";
import type { AbilityDefinition, AbilityEffect, BattleEvent, StatusInstance } from "../types";
import type { BattleUnit } from "../unit";
import { statusIsDispellable, statusIsNegative, statusIsPositive } from "../status-classes";
import { applyEffect } from "./effects";
import { applyDamage } from "./damage";
import { isSealTypeStatusId } from "./status";
import { gainRage } from "./character-skills";
import { rollSummonChance } from "./summon-skill-effects";
import { type EventCollector, type RandomSource } from "./shared";

type StatusId = StatusInstance["statusId"];
type Marker = Extract<StatusInstance, { appliedRound?: number }>;
const relicDebuffs: StatusId[] = ["relicMute", "passiveMute", "relicLamp", "petHammer", "enchanted"];
const relicBuffs: StatusId[] = [
  "clearMind", "lotusLamp", "heavenTally", "overlord", "ironCup",
  "bell",
  "goldBell",
  "clearJade",
  "riverBook",
  "taiqing",
  "warDrum",
  "umbrella",
  "bottleWard",
  "wakeWhip",
];

export function castTreasure(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  ability: AbilityDefinition,
  targets: BattleUnit[],
  random: RandomSource,
  rules: CombatRulesConfig,
  targetAbilityId?: string,
) {
  const n = ability.nativeSkillId!;
  const item = treasureBySkill.get(n)!;
  const rank = actor.starTalentBattle.treasureRanks?.[item.id] ?? 1;
  const [a, b, c] = item.levels[rank - 1];
  const main = targets[0] ?? actor;
  const allies = battle.unitsOn(actor.side).filter((u) => u.isActive());
  const enemies = battle.units.filter((u) => u.side !== actor.side && u.isTargetable());
  const hit = (effect: AbilityEffect = ability.effect!, units = targets) =>
    applyEffect(battle, collector, actionId, actor.id, effect, units, random, rules, ability, targetAbilityId);
  const strip = (unit: BattleUnit, id: StatusId) => remove(collector, actionId, actor, unit, (s) => s.statusId === id);
  const roll = (target: BattleUnit, chance: number, index = 0) =>
    rollSummonChance(battle, collector, random, actionId, actor.id, target.id, "sect-status", chance, index);
  const put = (target: BattleUnit, statusId: Marker["statusId"], rounds: number, extra: Partial<Marker> = {}) => {
    if (relicDebuffs.includes(statusId) && target.hasStatus("bottleWard")) return;
    if (statusIsNegative({ statusId }) && target.hasStatus("abnormalImmune") && actor.side !== target.side) return;
    give(collector, actionId, target, {
      statusId,
      sourceId: actor.id,
      sourceSkillId: ability.id,
      remainingRounds: rounds,
      initialRounds: rounds,
      appliedRound: battle.round,
      special: true,
      ...(rank > 1 && { treasureRank: rank }),
      ...extra,
    });
  };
  const damage = (target: BattleUnit, amount: number, injury = false) =>
    applyDamage(
      battle,
      collector,
      {
        actionId,
        sourceId: actor.id,
        targetId: target.id,
        abilityId: ability.id,
        damageKind: "direct",
        element: ability.element,
        basePower: Math.floor(amount),
        injuryBps: injury ? 10000 : undefined,
      },
      random,
      rules,
    );
  const strongest = (stat: "physicalAttack" | "magicAttack") =>
    allies.filter((u) => u.kind === "hero" && u !== actor).sort((a, b) => b.effectiveStats()[stat] - a.effectiveStats()[stat])[0];

  switch (n) {
    case 29004:
      hit({ ...ability.effect as Extract<AbilityEffect, {kind:"damage"}>, damageMultiplierBps: a });
      put(actor, "wakeWhip", 1);
      break;
    case 29050:
      damage(main, main.level * a, true);
      break;
    case 29051:
      put(actor, "bell", a);
      break;
    case 29052:
      if (roll(main, a)) put(main, "passiveMute", b);
      break;
    case 29053:
    case 29054: {
      const ids = n === 29053 ? relicDebuffs : relicBuffs;
      let removed = 0;
      for (const [index, s] of [...main.statuses].entries())
        if (ids.includes(s.statusId) && roll(main, a, index)) {
          remove(collector, actionId, actor, main, effect => effect.statusId === s.statusId, true);
          if (++removed >= b) break;
        }
      if (n === 29053) put(main, "bottleWard", 1);
      break;
    }
    case 29055:
      if (roll(main, a)) put(main, "relicMute", b);
      break;
    case 29056:
    case 29057:
      (actor.starTalentBattle.barrierUsed ??= []).push(n);
      for (const u of battle.unitsOn(actor.side)) {
        (u.starTalentBattle.barrierReadyRound ??= {})[n] = battle.round + 5;
        if (u.isActive()) put(u, n === 29056 ? "warDrum" : "umbrella", 1);
      }
      break;
    case 29058:
    case 29060: {
      const jade = n === 29058;
      if (jade) hit();
      const other = strongest(jade ? "physicalAttack" : "magicAttack");
      put(actor, jade ? "clearJade" : "riverBook", jade ? 5 : b);
      if (other) put(other, jade ? "clearJade" : "riverBook", jade ? 3 : c);
      break;
    }
    case 29061:
      if (main.hasStatus("bottleWard")) break;
      for (const [i, s] of main.statuses.entries())
        if (statusIsNegative(s) && s.initialRounds && s.remainingRounds < s.initialRounds && roll(main, a, i)) {
          give(collector, actionId, main, { ...s, remainingRounds: Math.min(s.initialRounds, s.remainingRounds + b) });
        }
      put(main, "relicLamp", c);
      break;
    case 29062:
      for (const u of allies) strip(u, "taiqing");
      put(actor, "taiqing", a);
      break;
    case 29064:
      put(actor, "goldBell", a);
      break;
    case 29065:
      put(main, "enchanted", a, { chance: b });
      break;
    case 29066:
      for (const u of enemies) if (u.kind === "summon") put(u, "petHammer", 1);
      break;
  }
}

export function treasureBlocked(
  actor: BattleUnit, n: number | undefined, battle: Battle, collector: EventCollector, actionId: string, random: RandomSource,
) {
  if (actor.hasStatus("enchanted") && actor.isActive()) {
    const charm = actor.statuses.find((s) => s.statusId === "enchanted");
    if (
      charm?.statusId === "enchanted" &&
      rollSummonChance(battle, collector, random, actionId, charm.sourceId, actor.id, "sect-status", charm.chance ?? 600)
    ) {
      actor.applyStatusInstance({ ...charm, chance: Math.floor((charm.chance ?? 600) / 2) });
      return true;
    }
  }
  if (n && n >= 29000) {
    const mute = actor.statuses.find((s) => s.statusId === "relicMute");
    if (mute?.statusId === "relicMute" && mute.appliedRound === battle.round)
      actor.spendEnergy("treasure_" + n, actor.energyOf("treasure_" + n));
    if (mute) return true;
  }
  return false;
}

function grant(unit: BattleUnit, collector: EventCollector, actionId: string, id: number, statusId: Marker["statusId"], rounds: number) {
  const item = treasureById.get(id)!;
  give(collector, actionId, unit, {
    sourceId: unit.id, sourceSkillId: "treasure_" + item.skill, statusId, remainingRounds: rounds, initialRounds: rounds,
    special: true, treasureRank: unit.starTalentBattle.treasureRanks![id],
  });
}

export function treasureWine(battle: Battle, collector: EventCollector, actionId: string, unit: BattleUnit, random: RandomSource) {
  const cup = passive(unit, 2201);
  if (cup && rollSummonChance(battle, collector, random, actionId, unit.id, unit.id, "sect-status", cup[0])) {
    grant(unit, collector, actionId, 2201, "ironCup", 1);
  }
}

export function finishTreasureTurn(battle: Battle, collector: EventCollector, actionId: string, unit: BattleUnit, random: RandomSource, rules: CombatRulesConfig) {
  if (unit.kind !== "hero") return;
  const chance = (bps: number, index = 0) => rollSummonChance(battle, collector, random, actionId, unit.id, unit.id, "sect-status", bps, index);
  const data = unit.starTalentBattle;
  const tally = passive(unit, 2402);
  if (tally && (unit.condition === "downed" || unit.isActive() && chance(tally[0]))) {
    grant(unit, collector, actionId, 2402, "heavenTally", 4);
  }
  const feather = passive(unit, 24001);
  if (unit.condition === "downed" && feather && (data.featherRevives ?? 0) < feather[1] && chance(feather[0])) {
    applyEffect(battle, collector, actionId, unit.id, { kind: "revive", hpAmount: featherRevivalHp(unit.level), injuryHpBps: 13_000 }, [unit], random, rules);
    if (unit.isActive()) data.featherRevives = (data.featherRevives ?? 0) + 1;
  }
  if (!unit.isActive()) return;
  const heroes = () => battle.unitsOn(unit.side).filter(u => u.kind === "hero" && u.isActive());
  const fastest = (matches: (s: StatusInstance) => boolean) => heroes().filter(u => u.statuses.some(matches))
    .sort((a, b) => b.effectiveStats().speed - a.effectiveStats().speed)[0];
  const cleanse = (target: BattleUnit, predicate: (s: StatusInstance) => boolean) =>
    remove(collector, actionId, unit, target, s => statusIsDispellable(s) && predicate(s), true);
  const root = passive(unit, 2301);
  if (root) {
    let index = 0;
    cleanse(unit, s => (s.statusId === "poison" || s.statusId === "poisonedCup") && chance(root[0], index++));
  }
  const wind = passive(unit, 2202);
  if (wind) {
    const slow = (s: StatusInstance) => s.statusId === "speedDown" || s.statusId === "tideVortex";
    const target = fastest(slow);
    if (target && chance(wind[1])) cleanse(target, slow);
  }
  const fan = passive(unit, 2305);
  if (fan && (data.fanReadyRound ?? 0) <= battle.round) {
    const matches = (s: StatusInstance) => relicDebuffs.includes(s.statusId);
    const target = fastest(matches);
    if (target && chance(fan[0])) {
      remove(collector, actionId, unit, target, matches, true);
      for (const hero of battle.unitsOn(unit.side)) if (hero.kind === "hero") hero.starTalentBattle.fanReadyRound = battle.round + 4;
    }
  }
  if (unit.hasStatus("relicLamp")) return;
  for (const status of unit.statuses) {
    const row = (id: number) => treasureById.get(id)!.levels[(status.treasureRank ?? 1) - 1];
    if (status.statusId === "bell") gainRage(collector, unit, status.sourceId, row(1301)[1], actionId);
    if (status.statusId === "taiqing") {
      const choices = heroes().filter(u => u.statuses.some(s => statusIsNegative(s) && statusIsDispellable(s)));
      if (choices.length && chance(row(14001)[1])) cleanse(randomUnit(choices, unit, battle, actionId, random, 0)!, statusIsNegative);
    }
    if (status.statusId === "wakeWhip" && chance(row(2401)[1])) cleanse(unit, s => isSealTypeStatusId(s.statusId));
  }
}

export function treasureCleanses(battle: Battle, collector: EventCollector, events: BattleEvent[], random: RandomSource) {
  for (const event of events) {
    if (event.type !== "StatusRemoved" || event.removalReason !== "dispel" || !statusIsNegative(event)) continue;
    const target = battle.findUnit(event.targetId);
    if (!target) continue;
    const mind = passive(target, 2101);
    if (mind && isSealTypeStatusId(event.statusId) && rollSummonChance(battle, collector, random, event.actionId,
        target.id, target.id, "sect-status", mind[0])) grant(target, collector, event.actionId, 2101, "clearMind", 2);
    const source = event.statusSourceId && battle.findUnit(event.statusSourceId);
    if (!source || source.starTalentBattle.reverseRound === battle.round) continue;
    const reverse = passive(source, 23001);
    const buffs = target.statuses.filter(s => statusIsPositive(s) && s.remainingRounds > 1
      && !isWholeBattleRageStatus(s.sourceSkillId, s.remainingRounds));
    if (reverse && buffs.length && rollSummonChance(battle, collector, random, event.actionId, source.id, target.id, "sect-status", reverse[0])) {
      const buff = buffs[0];
      give(collector, event.actionId, target, { ...buff, remainingRounds: buff.remainingRounds - 1 });
      source.starTalentBattle.reverseRound = battle.round;
    }
  }
}

export function afterTreasureAction(battle: Battle, collector: EventCollector, actionId: string, actor: BattleUnit,
  ability: AbilityDefinition, start: number, random: RandomSource, rules: CombatRulesConfig) {
  const events = collector.events.slice(start);
  treasureCleanses(battle, collector, events, random);
  if (!actor.isActive() || !actor.starTalentBattle.treasureRanks) return;
  const lamp = passive(actor, 2302);
  if (lamp && ability.id !== "useItem" && events.some(e => e.type === "HealApplied" && e.sourceId === actor.id)
      && rollSummonChance(battle, collector, random, actionId, actor.id, actor.id, "sect-status", lamp[0])) {
    grant(actor, collector, actionId, 2302, "lotusLamp", 2);
  }
  const hits = events.filter((e): e is Extract<BattleEvent, {type:"DamageApplied"}> =>
    e.type === "DamageApplied" && e.sourceId === actor.id && e.damageOrigin !== "passive" &&
    battle.findUnit(e.targetId)?.side !== actor.side && (e.damageKind === "magic" || e.damageKind === "physical"));
  const data = actor.starTalentBattle;
  const cauldron = passive(actor, 21001);
  if (cauldron && (hits.length || ability.tags.includes("physical") || ability.tags.includes("spell"))) {
    const killed = hits.some(e => e.hpAfter === 0 && e.hpBefore > 0) && data.cauldronKillRound !== battle.round;
    if (killed) data.cauldronKillRound = battle.round;
    data.cauldronCharge = (data.cauldronCharge ?? 0) + (killed ? 40 : 20);
    if (data.cauldronCharge >= 100) {
      data.cauldronCharge -= 100;
      grant(actor, collector, actionId, 21001, "overlord", cauldron[1] + 1);
    }
  }
  const dragon = passive(actor, 22001);
  const spell = hits.find(e => e.damageKind === "magic" && e.amount > 0 && battle.findUnit(e.targetId)?.isActive());
  if (!dragon || !spell) return;
  const count = battle.unitsOn(actor.side).reduce((total, u) => total +
    (u.starTalentBattle.dragonProcs?.round === battle.round ? u.starTalentBattle.dragonProcs.count : 0), 0);
  if (count >= 2 || !rollSummonChance(battle, collector, random, actionId, actor.id, spell.targetId, "sect-status", dragon[0])) return;
  data.dragonProcs = { round: battle.round, count: 1 + (data.dragonProcs?.round === battle.round ? data.dragonProcs.count : 0) };
  applyDamage(battle, collector, { sourceId: actor.id, targetId: spell.targetId, actionId, trigger: "treasure-follow-up",
    damageKind: "magic", basePower: Math.floor(spell.amount * dragon[1] / 10000) }, random, rules);
}

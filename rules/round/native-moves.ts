import { remove, give, giveBuff, randomUnit } from "./native-helpers";
import { finishTreasureTurn, treasureBlocked } from "./treasures";
import { createBattleUnit } from "../unit";
import { unavailableNative } from "../native-moves";
import { hasMagicStarTalent } from "../star-talent-magic";
import type { Battle } from "../battle";
import type { CombatRulesConfig } from "../rules";
import type { AbilityDefinition, AbilityEffect, StatusInstance } from "../types";
import type { BattleUnit } from "../unit";
import { getAbility } from "../abilities";
import { statusIsDispellable, statusIsNegative, statusIsPositive } from "../status-classes";
import { birthBlessingHeal, unitSkillLevel } from "../skill-level";
import { applyEffect } from "./effects";
import { applyDamage } from "./damage";
import { applyManaDamage } from "./damage-reactions";
import { applyHeal, applyResolvedHeal } from "./healing";
import { applyStatus, isSealTypeStatusId } from "./status";
import { gainRage } from "./character-skills";
import { hasLingyueStarSkill } from "../star-talent-lingyue";
import { lingyueBattleStateOf } from "./lingyue";
import { summonXiaotianDog } from "./summoned-units";
import { canSelectEnemy } from "./targets";
import { rollSummonChance } from "./summon-skill-effects";
import { friendlyOutputSectCountFor, readRoll, type EventCollector, type RandomSource } from "./shared";
import { isGhostCreature } from "../summon-skills";
import { isWuliangGalan, isWuliangLuohan } from "../star-talent-support";
import { hasSupportStarTalentSkill } from "./star-talent-support";
import { hasSealStarSkill } from "../star-talent-seal";
import { starTalentRoll } from "./star-talent-physical";

type StatusId = StatusInstance["statusId"];
/** WEGO setting: the Jifeng Zhouyu damage result of Qianlong Naohai is 120%; the native text only says "increases damage result". */
const DRAGON_SEA_WAVE_DAMAGE_BPS = 12_000;
/** WEGO setting: Longwei Zhenshe lasts 4 rounds, as long as the own status of star Feilong Zhenhai. */
const DRAGON_AWE_ROUNDS = 4;
type Marker = Extract<StatusInstance, { appliedRound?: number }>;
export function castNativeMove(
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
  const main = targets[0] ?? actor;
  const allies = battle.unitsOn(actor.side).filter((u) => u.isActive());
  const enemies = battle.units.filter((u) => u.side !== actor.side && u.isTargetable());
  const level = unitSkillLevel(actor, ability.id);
  const chart = actor.starTalentBattle.guiguChartEffectActionId === actionId;
  const hit = (effect: AbilityEffect = ability.effect!, units = targets) =>
    applyEffect(battle, collector, actionId, actor.id, effect, units, random, rules, ability, targetAbilityId);
  const purge = (unit: BattleUnit, predicate: (s: StatusInstance) => boolean) =>
    remove(collector, actionId, actor, unit, (s) => statusIsDispellable(s) && predicate(s), true);
  const strip = (unit: BattleUnit, id: StatusId) => remove(collector, actionId, actor, unit, (s) => s.statusId === id);
  const roll = (target: BattleUnit, chance: number, index = 0) =>
    rollSummonChance(battle, collector, random, actionId, actor.id, target.id, "sect-status", chance, index);
  const put = (target: BattleUnit, statusId: Marker["statusId"], rounds: number, extra: Partial<Marker> = {}) => {
    if (statusIsNegative({ statusId }) && target.hasStatus("abnormalImmune") && actor.side !== target.side) return;
    // Nuhai Chixiao I: sect buffs gained by self and sect debuffs applied by self last two more rounds.
    if (ability.sectId && hasMagicStarTalent(statusIsPositive({ statusId }) ? target : actor, 9123)) rounds += 2;
    giveBuff(collector, actionId, target, {
      statusId,
      sourceId: actor.id,
      sourceSkillId: ability.id,
      remainingRounds: rounds,
      initialRounds: rounds,
      appliedRound: battle.round,
      special: ([1223, 1421, 1527, 2315, 3215, 3216].includes(n) && statusId !== "sealMirror"),
      ...extra,
    });
  };
  const buff = (unit: BattleUnit, effect: Extract<AbilityEffect, { kind: "status" }>) =>
    applyStatus(battle, collector, actionId, actor.id, unit, effect, random, rules, ability);
  const seal = (target: BattleUnit, restriction: "skills" | "physicalAndSpell", chanceBps: number) => {
    buff(target, {
      kind: "status",
      statusId: "sealed",
      restriction,
      remainingRounds: 3,
      sealRoundsBySkillLevel: true,
      chanceBps,
    });
    return target.statuses.some((s) => s.statusId === "sealed" && s.sourceSkillId === ability.id && s.sourceId === actor.id);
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
  switch (n) {
    case 516:
    case 517:
    case 519:
    case 1105:
    case 3113:
    case 3322:
    case 3409:
    // Star talent skills: Xiaoyao Jianyi, Siwei Tonggui against enemies, Yunlong Sanxian.
    case 9216:
    case 11717:
    case 9724:
      hit();
      break;
    case 518:
      hit();
      actor.starTalentBattle.soulReturns = (actor.starTalentBattle.soulReturns ?? 0) + 1;
      break;
    case 1108:
    case 1109:
      hit({ kind: "selfDamage", hpBps: 300, basis: "current" }, [actor]);
      hit();
      if (n === 1109) put(actor, "calmMind", 3);
      else
        for (const ally of [
          actor,
          allies
            .filter((u) => u.kind === "hero" && u !== actor)
            .sort((a, b) => (b.toState().attributePoints?.strength ?? 0) - (a.toState().attributePoints?.strength ?? 0))[0],
        ]) {
          if (ally)
            giveBuff(collector, actionId, ally, {
              statusId: "dodgeBoost",
              sourceId: actor.id,
              sourceSkillId: ability.id,
              amountBps: 0,
              hitRateBonusBps: 1500,
              remainingRounds: 3,
            });
        }
      break;
    case 1116: {
      const high = actor.hp * 10 > actor.baseStats.maxHp * 6;
      hit({ kind: "selfDamage", hpBps: 1000, basis: "maximum" }, [actor]);
      for (let i = 0; i < 3 && actor.isActive() && main.isTargetable(); ++i) hit();
      if (high && !main.isActive()) buff(main, { kind: "status", statusId: "soulSevered", remainingRounds: 3 });
      buff(actor, { kind: "status", statusId: "fatigued", remainingRounds: 2, allowItems: false });
      break;
    }
    // Cien Hejing, Hefeng Fuchen: Duanhun and banish cannot be dispelled, and are cleared from downed targets too.
    case 9024:
      for (const ally of battle.unitsOn(actor.side)) {
        remove(collector, actionId, actor, ally, status => status.statusId === "soulSevered" || status.statusId === "banishedYin");
      }
      break;
    // Mingwang Hejing, Wangchuan Guifeng: pets that already have a ghost effect restore 30% HP (downed ghosts revive directly); others temporarily gain advanced ghost skill.
    case 9531:
      for (const pet of battle.unitsOn(actor.side)) {
        if (pet.kind !== "summon" || !pet.isActive() && pet.condition !== "ghost") continue;
        const amount = Math.floor(pet.baseStats.maxHp * 3 / 10);
        if (pet.condition === "ghost") {
          const hpAfter = pet.reviveFromGhost(amount);
          if (hpAfter !== null) collector.emit({ type: "SummonRevived", targetId: pet.id, hpAfter });
        } else if (isGhostCreature(pet)) hit({ kind: "heal", amount }, [pet]);
        else giveBuff(collector, actionId, pet, { statusId: "borrowedGhost", sourceId: actor.id, sourceSkillId: ability.id, remainingRounds: 4 });
      }
      break;
    // Tongling Hejing, Mingfu Shengxi: enemy pets temporarily get advanced ghost skill, allied pets temporarily get ghost banishing.
    case 9548:
      for (const pet of battle.units) {
        if (pet.kind !== "summon" || !pet.isActive()) continue;
        giveBuff(collector, actionId, pet, { statusId: pet.side === actor.side ? "borrowedExorcism" : "borrowedGhost",
          sourceId: actor.id, sourceSkillId: ability.id, remainingRounds: 1 });
      }
      break;
    case 1201: {
      const spent = main.spendRage(50);
      collector.emit({
        type: "RageDrained",
        actionId,
        sourceId: actor.id,
        targetId: main.id,
        amount: spent.before - spent.after,
        rageBefore: spent.before,
        rageAfter: spent.after,
      });
      hit();
      break;
    }
    case 1202: {
      const before = main.hp;
      hit({ kind: "damage", damageKind: "magic", basePower: 320, defenseIgnoreBps: 0 });
      const loss = Math.floor((before - main.hp) / 2);
      if (loss > 0) hit({ kind: "selfDamage", hpBps: 0, amount: loss }, [actor]);
      break;
    }
    case 1221:
      put(main, "tripleBlessing", 2);
      // Chanxin Zidian I: with at least 3 allied damage sects, also affects one physical sect hero; after triggering, it cannot trigger again for five rounds.
      if (hasSupportStarTalentSkill(actor, 8623) && friendlyOutputSectCountFor(battle, actor.side) >= 3
        && (actor.starTalentBattle.wuliangThreeWorldCooldownUntilRound ?? 0) < battle.round) {
        const extra = allies
          .filter((u) => u !== main && u.kind === "hero" && u.toState().role === "physical" && !u.hasStatus("tripleBlessing"))
          .sort((a, b) => b.effectiveStats().physicalAttack - a.effectiveStats().physicalAttack || a.id.localeCompare(b.id))[0];
        if (extra) {
          put(extra, "tripleBlessing", 2);
          actor.starTalentBattle.wuliangThreeWorldCooldownUntilRound = battle.round + 5;
        }
      }
      break;
    case 11112:
      for (const ally of allies) {
        const galan = remove(collector, actionId, actor, ally, isWuliangGalan);
        const luohan = remove(collector, actionId, actor, ally, isWuliangLuohan);
        const held = [...galan, ...luohan];
        if (held.length === 0) continue;
        put(ally, "vajraWrath", Math.min(5, Math.max(...held.map((s) => s.remainingRounds))), {
          special: true,
          ...(galan.length ? { physicalPowerBps: 2_000 } : {}),
          ...(luohan.length ? { damageReductionBps: 2_000 } : {}),
        });
      }
      break;
    case 1222:
      damage(main, level * 6);
      break;
    case 1223:
      applyHeal(battle, collector, actionId, actor.id, main, birthBlessingHeal(level), rules, 0, random, 0, undefined, { activeSkillHeal: true });
      put(main, "birthBlessing", 2);
      break;
    case 1224:
      hit();
      if (hasSupportStarTalentSkill(actor, 11121)) {
        // Chanxin Chixiao III: consumes Qielan Zhanqi or Luohan Jinshen and turns it into a damage bonus or reduction that lasts as long as Yinzhen Zhike.
        const galan = remove(collector, actionId, actor, main, isWuliangGalan).length > 0;
        const luohan = remove(collector, actionId, actor, main, isWuliangLuohan).length > 0;
        put(main, "poisonedCup", 3, {
          ...(galan ? { physicalPowerBps: 5_000 } : {}), ...(luohan ? { damageReductionBps: 5_000 } : {}),
        });
      } else put(main, "poisonedCup", 3);
      break;
    case 1226:
    case 3420:
    case 3614:
    case 9129: {
      if (n === 9129) {
        const wave = getAbility("sect_donghai_longgong_tidal_wave_rising_tide");
        if (wave.effect?.kind === "damage") {
          applyEffect(battle, collector, actionId, actor.id, { ...wave.effect, damageMultiplierBps: DRAGON_SEA_WAVE_DAMAGE_BPS },
            targets, random, rules, wave);
        }
        if (!actor.isActive()) break;
      }
      for (const u of battle.units)
        remove(
          collector,
          actionId,
          actor,
          u,
          (s) => s.statusId === "moonDomain" || s.statusId === "boundlessDomain" || s.statusId === "heartlessDomain" || s.statusId === "xunfengDomain" || s.statusId === "dragonSeaDomain",
        );
      if (n === 9129) {
        put(actor, "dragonSeaDomain", 3, { special: true });
        break;
      }
      if (n === 3420) {
        put(actor, "heartlessDomain", 3, { special: true });
        break;
      }
      put(actor, n === 1226 ? "boundlessDomain" : "moonDomain", 3, { special: true });
      if (n === 3614) {
        for (const unit of allies) buff(unit, { kind: "status", statusId: "abnormalImmune", remainingRounds: 1 });
      } else
        for (const unit of allies
          .sort((a, b) => b.effectiveStats().physicalAttack - a.effectiveStats().physicalAttack)
          .slice(0, 2)) {
          giveBuff(collector, actionId, unit, {
            statusId: "dodgeBoost",
            sourceId: actor.id,
            sourceSkillId: ability.id,
            amountBps: 1500,
            hitRateBonusBps: 1500,
            physicalOnly: true,
            remainingRounds: 3,
          });
        }
      break;
    }
    case 1228:
      purge(main, (s) => statusIsNegative(s) && !isSealTypeStatusId(s.statusId));
      if (main.isActive()) hit({ kind: "heal", amount: 600, injuryAmount: 600 }, [main]);
      put(main, "tabooWard", 3);
      break;
    case 1401:
      for (const u of battle.units) purge(u, (s) => statusIsPositive(s) || statusIsNegative(s));
      break;
    case 1405: {
      const repeat = actor.starTalentBattle.dreamTarget === main.id && actor.starTalentBattle.dreamRound === battle.round - 1;
      buff(main, {
        kind: "status",
        statusId: "lightSleep",
        chanceBps: repeat ? 3000 : 6000,
        remainingRounds: 3,
        sealRoundsBySkillLevel: true,
      });
      actor.starTalentBattle.dreamRound = battle.round;
      actor.starTalentBattle.dreamTarget = main.id;
      break;
    }
    case 1420:
      if (seal(main, "skills", 8000)) {
        buff(main, { kind: "status", statusId: "defenseDown", amountBps: 1500, defenseScope: "physical", remainingRounds: 3 });
        giveBuff(collector, actionId, actor, {
          statusId: "sealed",
          restriction: "skills",
          sourceId: actor.id,
          sourceSkillId: ability.id,
          remainingRounds: 3,
        });
      }
      break;
    case 1421:
      for (const target of targets) put(target, "sealMirror", 1);
      put(actor, "graveWound", 2);
      break;
    case 1508:
    case 3310:
      buff(n === 1508 ? actor : main, { kind: "status", statusId: "stealthed", remainingRounds: 3 });
      break;
    case 1527:
      seal(main, "skills", 6000);
      put(actor, "deception", 2, { uses: 2 });
      break;
    case 1533:
      put(actor, "venomArmor", 3, { special: true });
      break;
    case 1604:
    case 2308:
      hit();
      giveBuff(collector, actionId, actor, {
        statusId: "dodgeBoost",
        sourceId: actor.id,
        sourceSkillId: ability.id,
        remainingRounds: hasMagicStarTalent(actor, 9123) ? 5 : 3,
        amountBps: 1500,
      });
      break;
    case 1607:
      hit();
      buff(actor, { kind: "status", statusId: "firstAttackImmune", remainingRounds: 3 });
      break;
    case 1609:
      hit();
      buff(actor, { kind: "status", statusId: "soulErasure", remainingRounds: main.isActive() ? 2 : 3 });
      break;
    case 1613:
      if (purge(actor, (s) => isSealTypeStatusId(s.statusId)).length)
        giveBuff(collector, actionId, actor, {
          statusId: "windLin",
          sourceId: actor.id,
          sourceSkillId: ability.id,
          remainingRounds: 2,
          sealResistanceBps: 1500,
        });
      break;
    case 1712:
      hit();
      break;
    case 1713: {
      hit();
      let count = 0;
      for (const u of targets)
        if (u.isActive() && (u === main || chart || (count < 3 && roll(u, 5000)))) {
          buff(u, { kind: "status", statusId: "healingBlocked", remainingRounds: 3 });
          count++;
        }
      break;
    }
    case 1714:
      if (chart)
        for (const u of targets)
          purge(u, (s) => s.statusId === "magicImmune" || (s.statusId === "damageReduction" && s.damageKind !== "physical"));
      for (const u of targets)
        applyDamage(
          battle,
          collector,
          {
            actionId,
            abilityId: ability.id,
            sourceId: actor.id,
            targetId: u.id,
            damageKind: "magic",
            element: "thunder",
            basePower: 320,
            damageMultiplierBps: chart ? 12000 : 10000,
            bypassMagicMitigation: true,
            targetCount: targets.length,
            isPrimaryTarget: u === main,
          },
          random,
          rules,
        );
      break;
    case 1715: {
      if (main.kind === "summon" || main.isPlayerCharacter()) {
        const mine = purge(actor, (s) => !chart || statusIsNegative(s));
        const theirs = purge(main, (s) => !chart || statusIsPositive(s));
        for (const s of mine) give(collector, actionId, main, s);
        for (const s of theirs) give(collector, actionId, actor, s);
      }
      hit();
      break;
    }
    case 1716: {
      hit();
      if (allies.some((u) => u.hasStatus("soulReinforcement"))) break;
      const victim = targets.find((u) => u.kind === "summon" && u.isExited() && (u === main || roll(u, 7000)));
      if (victim) recruitDefeatedSummon(battle, collector, actionId, actor, victim, ability);
      break;
    }
    case 2104:
      battle.protections.set(actor, { targetId: main.id });
      put(main, "spiritGuard", 1);
      buff(main, { kind: "status", statusId: "defenseUp", defenseScope: "physical", amountBps: 2000, remainingRounds: 1 });
      break;
    case 2209:
    case 2211:
      for (const u of targets) put(u, n === 2209 ? "elementFireWard" : "elementEarthWard", 3);
      break;
    case 2216:
      hit();
      if (main.isActive()) buff(main, { kind: "status", statusId: "magicImmune", remainingRounds: 1 });
      break;
    case 3602:
      giveBuff(collector, actionId, main, { statusId: "lingyueMoonWind", sourceId: actor.id, sourceSkillId: ability.id, remainingRounds: 2,
        ...(hasLingyueStarSkill(actor.toState(), 13033) ? { ignoresCooldown: true } : {}) });
      break;
    case 3612: {
      hit();
      const lingyue = lingyueBattleStateOf(actor);
      const pending = main.starTalentBattle.pendingStarRevive;
      if (!main.isActive() && pending?.sourceId !== actor.id) break;
      let rage = 40;
      // Qinghui Chixiao III: restores 75 rage, 20 less for each consecutive use on the same target, at least 40.
      if (lingyue && hasLingyueStarSkill(actor.toState(), 13035)) {
        const count = lingyue.springReviveStreak?.targetId === main.id ? lingyue.springReviveStreak.count + 1 : 0;
        lingyue.springReviveStreak = { targetId: main.id, count };
        rage = Math.max(40, 75 - 20 * count);
      }
      if (!main.isActive()) {
        main.starTalentBattle = { ...main.starTalentBattle, pendingStarRevive: { ...pending!, rage } };
        break;
      }
      gainRage(collector, main, actor.id, rage, actionId);
      // Liuguang Chixiao I: adds 1 round of Yueyou, after which it cannot trigger for 5 rounds; ghost-type skills cancel Yueyou.
      if (lingyue && hasLingyueStarSkill(actor.toState(), 13114) && !isGhostCreature(main)
        && (lingyue.moonBlessingCooldownUntilRound ?? 0) < battle.round) {
        lingyue.moonBlessingCooldownUntilRound = battle.round + 5;
        applyStatus(battle, collector, actionId, actor.id, main, { kind: "status", statusId: "lifeGuard", remainingRounds: 1, amount: 0 },
          random, rules, undefined, `sect_lingyue_${actor.toState().pathId}_moon-blessing`);
      }
      break;
    }
    case 2217: {
      const skill = targetAbilityId ?? main.energySkillIds.find((k) => main.energyOf(k) < main.energyCapOf(k));
      if (skill && main.energySkillIds.includes(skill)) main.restoreEnergy(skill, 1);
      put(main, "rainBalm", 4, { linkedSkill: skill });
      break;
    }
    case 2222:
      put(main, "lotusSanctuary", 2);
      applyResolvedHeal(collector, actionId, actor.id, main, main.level, 0);
      break;
    case 2302:
      purge(main, (s) => s.statusId === "poison");
      put(main, "dragonVenomWard", 3);
      break;
    case 2307:
      hit();
      put(actor, "spiritClaw", 3);
      break;
    case 2315:
      hit();
      put(actor, "dragonAscend", 4);
      break;
    case 2316:
      for (let i = 0; i < 8 && actor.isActive(); i++) {
        const chosen = randomUnit(
          enemies.filter((u) => u.isTargetable() && canSelectEnemy(actor, u, ability)),
          actor,
          battle,
          actionId,
          random,
          i,
        );
        if (!chosen) break;
        hit(ability.effect, [chosen]);
      }
      break;
    case 2317:
      hit();
      for (const u of targets) if (u.isActive() && (u === main || roll(u, 5000))) put(u, "tideVortex", 3);
      break;
    case 9126: {
      const before = collector.events.length;
      hit();
      const dealt = collector.events.slice(before).reduce((sum, event) => event.type === "DamageApplied"
        && event.actionId === actionId && event.sourceId === actor.id && event.targetId === main.id ? sum + event.amount : sum, 0);
      applyManaDamage(collector, actionId, actor.id, main, Math.floor(dealt * 0.7));
      if (main.isActive()) put(main, "dragonAwe", DRAGON_AWE_ROUNDS);
      if (actor.isActive()) put(actor, "dragonSeaGuard", 4);
      break;
    }
    case 8733:
      put(actor, "thunderOath", 3 + (actor.starTalentBattle.fangcunThunderOathGrowth ?? 0));
      actor.starTalentBattle.fangcunThunderOathGrown = undefined;
      break;
    case 11482:
      hit();
      if (actor.isActive()) put(actor, "starGale", 5);
      break;
    case 2514:
      summonXiaotianDog(battle, collector, actionId, actor.id);
      break;
    case 2516:
      hit();
      if (!main.isActive()) buff(main, { kind: "status", statusId: "soulSevered", remainingRounds: 3 });
      break;
    case 3104:
      seal(main, "physicalAndSpell", 6500);
      break;
    case 3107:
      hit();
      put(actor, "focusSpirit", 3);
      break;
    case 3114: {
      hit();
      const form = actor.statuses.find((s) => s.statusId === "beastForm");
      if (form) actor.applyStatusInstance({ ...form, remainingRounds: form.remainingRounds + 2 });
      const pet = allies
        .filter((u) => u.kind === "summon" && u.isActive())
        .sort((a, b) => (b.toState().attributePoints?.strength ?? 0) - (a.toState().attributePoints?.strength ?? 0))[0];
      if (!pet || !main.isTargetable()) break;
      const state = pet.toState();
      if (state.kind !== "summon") break;
      const options = (state.abilityIds ?? [])
        .map(getAbility)
        .filter(
          (a) =>
            a.summonOnly && a.targetSide === "enemy" && a.effect?.kind === "damage" && !pet.actionSkipReason(a, battle.round),
        );
      const chosen =
        options.length && roll(pet, 3000)
          ? options[
              Math.floor(
                (readRoll(random, {
                  round: battle.round,
                  actionId,
                  sourceId: actor.id,
                  targetId: pet.id,
                  checkId: "sect-target-count",
                }) *
                  options.length) /
                  10000,
              )
            ]
          : undefined;
      const follow = chosen ?? getAbility("basicAttack");
      if (follow.effect) applyEffect(battle, collector, actionId, pet.id, follow.effect, [main], random, rules, follow);
      break;
    }
    case 3209:
      if (actor.hasStatus("spellCharge")) {
        strip(actor, "spellCharge");
        hit({ kind: "damage", damageKind: "magic", basePower: 320, damageMultiplierBps: 13000 });
      } else put(actor, "spellCharge", 2, { linkedTarget: main.id });
      break;
    case 3215:
      hit();
      strip(actor, "mowangWill");
      put(actor, "fiendForm", 4);
      break;
    case 3216:
      hit();
      put(actor, "flameHeart", 3);
      break;
    case 3402:
      if (roll(main, 6500)) {
        const drained = main.spendMp(Math.min(main.mp, level * 3));
        const restored = actor.restoreMp(drained.before - drained.after);
        collector.emit({
          type: "ManaDrained",
          actionId,
          sourceId: actor.id,
          targetId: main.id,
          amount: drained.before - drained.after,
          mpBefore: drained.before,
          mpAfter: drained.after,
        });
        collector.emit({
          type: "ManaRestored",
          actionId,
          sourceId: actor.id,
          targetId: actor.id,
          amount: restored.after - restored.before,
          mpBefore: restored.before,
          mpAfter: restored.after,
        });
      }
      break;
    case 3407:
      if (seal(main, "physicalAndSpell", 6000)) {
        damage(main, level * 3);
        const duration = main.statuses.find((s) => s.statusId === "sealed" && s.sourceSkillId === ability.id)?.remainingRounds;
        if (main.isActive() && duration) put(main, "heartLock", duration);
      }
      break;
    case 3408:
      giveBuff(collector, actionId, actor, {
        statusId: "setSilkwormCocoon",
        sourceId: actor.id,
        sourceSkillId: ability.id,
        setId: ability.id,
        physicalDefenseBonusBps: 1500,
        sealResistanceBps: 1500,
        remainingRounds: 3,
      });
      break;
    case 3414:
      for (const target of targets) buff(target, { kind: "status", statusId: "disoriented", remainingRounds: 3 });
      break;
    case 3417:
      for (const target of targets) {
        put(target, "sharedDrunk", 3);
        // Wange Chixiao III: 50% chance to add 3 rounds of animal poison, with per-round damage equal to Qingdu Raohun.
        if (target.isActive() && hasSealStarSkill(actor, 9609)
          && starTalentRoll(battle, collector, random, actionId, actor.id, target.id, 9609, "shared-drunk-poison", 5_000)) {
          buff(target, { kind: "status", statusId: "poison", poisonKind: "animal", amount: level * 2, remainingRounds: 3 });
        }
      }
      break;
    case 3418:
      purge(main, (s) => s.statusId === "speedDown" || s.statusId === "tideVortex");
      buff(main, { kind: "status", statusId: "sealImmune", remainingRounds: 1 });
      put(main, "winterWard", 1);
      break;
    case 3419:
      buff(main, { kind: "status", statusId: "poison", poisonKind: "animal", amount: level * 2, remainingRounds: 3 });
      seal(main, "physicalAndSpell", 8000);
      break;
    case 3615:
      for (const u of allies) {
        purge(u, statusIsNegative);
        giveBuff(collector, actionId, u, {
          statusId: "lingyueMoonStrike",
          remainingRounds: 2,
          sourceId: actor.id,
          sourceSkillId: ability.id,
          criticalChanceBonusBps: 2000,
          criticalDamageBonusBps: 3000,
          physicalDamageBonusBps: 0,
          ambushDamageBonusBps: 0,
          ignoresRebound: false,
        });
      }
      break;
  }
}

function recruitDefeatedSummon(
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  actor: BattleUnit,
  victim: BattleUnit,
  ability: AbilityDefinition,
) {
  const state = victim.toState();
  if (state.kind !== "summon") return;
  const id = actor.id + "-reinforcement-" + battle.round;
  const summoned = createBattleUnit(
    {
      ...state,
      id,
      side: actor.side,
      condition: "active",
      summonOwnerId: undefined,
      collectionSummonId: undefined,
      combatItemOwnerId: undefined,
      hp: state.baseStats.maxHp,
      mp: state.baseStats.maxMp,
      summonAidExpiresRound: battle.round + 5,
      statuses: [
        { statusId: "soulReinforcement", sourceId: actor.id, sourceSkillId: ability.id, remainingRounds: 6, special: true },
      ],
    },
    battle.mode,
  );
  battle.addUnit(summoned);
  collector.emit({ type: "SummonCreated", actionId, sourceId: actor.id, targetId: id, label: state.label });
}

export function finishNativeRound(battle: Battle, collector: EventCollector, random: RandomSource, rules: CombatRulesConfig) {
  for (const unit of battle.units) {
    const actionId = "r" + battle.round + "-skill-" + unit.id;
    if (unit.condition === "downed" && unit.hasStatus("tabooWard") && !unit.hasStatus("soulSevered")) {
      remove(collector, actionId, unit, unit, (s) => s.statusId === "tabooWard");
      applyEffect(
        battle,
        collector,
        actionId,
        unit.id,
        { kind: "revive", hpPercentBps: 3000, injuryHpBps: 13000 },
        [unit],
        random,
        rules,
      );
    }
    finishTreasureTurn(battle, collector, actionId, unit, random, rules);
    if (!unit.isActive()) continue;
    for (const status of unit.statuses) {
      if (!unit.isActive()) break;
      switch (status.statusId) {
        case "rainBalm": {
          const source = battle.findUnit(status.sourceId);
          if (source)
            applyEffect(
              battle,
              collector,
              actionId,
              source.id,
              { kind: "heal", amount: 450, injuryAmount: 450 },
              [unit],
              random,
              rules,
            );
          if (status.linkedSkill) unit.restoreEnergy(status.linkedSkill, 1);
          break;
        }
        case "poisonedCup":
          applyDamage(
            battle,
            collector,
            {
              actionId,
              sourceId: status.sourceId,
              targetId: unit.id,
              damageKind: "direct",
              basePower: unit.level * 3,
              damageOrigin: "passive",
            },
            random,
            rules,
          );
          break;
      }
    }
  }
}

export function nativeMoveBlocked(
  actor: BattleUnit,
  ability: AbilityDefinition,
  battle: Battle,
  collector: EventCollector,
  actionId: string,
  random: RandomSource,
): boolean {
  const n = ability.nativeSkillId;
  if (treasureBlocked(actor, n, battle, collector, actionId, random)) return true;
  if (
    actor.statuses.some((s) => s.statusId === "stealthed" && s.sourceSkillId?.endsWith("_3310")) &&
    !["basicAttack", "defend", "protect", "useItem", "callSummon", "callNascentSpirit", "flee"].includes(ability.id)
  )
    return true;
  if (!n) return false;
  return (
    unavailableNative(actor.toState(), ability, battle.round, battle.time.isNight, battle.mode) ||
    ((n === 1226 || n === 3420 || n === 3614 || n === 9129) &&
      battle.units.some(
        (u) => u.isActive() && u.statuses.some((s) => (s.statusId === "moonDomain" || s.statusId === "heartlessDomain" || s.statusId === "dragonSeaDomain") && s.appliedRound === battle.round),
      ))
  );
}

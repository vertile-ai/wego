import { taiyiTargetCap } from "./round/targets";
import { abilities } from "./abilities";
import { flattenEffects } from "./ai-core";
import { RUNE_DESTINIES } from "./character-runes";
import { equipmentPassiveRuntime, getEquipmentPassive } from "./equipment-passives";
import { allDefaultStatusLabels, defaultBattleLogMessages } from "./format-log";
import { GUAXIANG } from "./guaxiang";
import { unavailableNative } from "./native-moves";
import { WULIANG_GROUP_HEAL_BPS } from "./round/healing";
import { lingyueActionSkipReason } from "./round/lingyue";
import { isSealTypeStatusId, SEAL_FOURTH_ROUND_SKILL_LEVEL } from "./round/status";
import { calculateDamage, calculateHealing, fixedDamageSkillTerm, multiHitCount, strikeScale } from "./rules";
import { getSet, getSetTriggerChanceBps } from "./sets";
import { outputSectCount } from "./round/shared";
import { evaluateStarTalentPhysical } from "./star-talent-physical";
import { evaluateStarTalentMagic } from "./star-talent-magic";
import { evaluateStarTalentSeal, xiuxinManaCost } from "./star-talent-seal";
import { evaluateStarTalentLingyue, lingyueAbilityKey, lingyuePathForPage } from "./star-talent-lingyue";
import { abilityMpCost, birthBlessingHeal, deceptionRevivalHp, LINGJUE_LEVEL, hasStarMoonHpBypass, reviveHpAtSkillLevel, skillCurveScale, statusRoundsAtSkillLevel, unitSkillLevel, wuliangGroupHealPower, type SkillLevelSource } from "./skill-level";
import { starTalentEffectId, starTalentDefinitionByNativeTalentId, starTalentResonanceStats } from "./star-talents";
import { evaluateStarTalentSupport, WULIANG_GROUP_HEALS } from "./star-talent-support";
import type { AbilityDefinition, AbilityEffect, BattleState, UnitState } from "./types";
import { createBattleUnit, type BattleUnit } from "./unit";
import type { BattleView, EffectiveAbilityCost } from "./battle-view";
import { WHOLE_BATTLE_ROUNDS } from "./rage-abilities";

/** Skill text with this unit's real numbers: conditions, costs, targets and effects at its level and build. */

const percent = (bps: number) => bps / 100 + "%";
const statusName = (id: string) => allDefaultStatusLabels()[id] ?? id;
const clean = (text: string) => text.replace(/#r/g, " ").replace(/#[A-Za-z]/g, "").replace(/\s+/g, " ").trim();
const join = (...values: (string | false | undefined)[]) => values.filter(Boolean).join(" · ");
const selection: Record<string, string> = {
  "all-enemies": "敌方全体", "all-allies": "己方全体", "selected-plus-random": "点选后随机补足",
  "selected-plus-lowest-hp-ratio": "点选后优先气血比例最低者", "highest-physical-attack": "优先物攻最高",
  "lowest-defense": "优先防御最低", "highest-attack": "优先攻击最高", "highest-speed": "优先速度最快",
};
const restriction: Record<string, string> = {
  spell: "禁法术", physical: "禁物理", physicalAndSpell: "禁物理及法术", skills: "禁技能", all: "全封", rage: "禁特技",
};
const statNames: Record<string, string> = {
  physicalAttack: "物攻", physicalDefense: "物防", maxHp: "气血上限", spiritualPower: "灵力", speed: "速度",
  physicalCriticalChanceBps: "物暴率", magicCriticalChanceBps: "法暴率", berserkChanceBps: "狂暴率",
  sealHitBps: "封印命中", sealResistanceBps: "抗封", magicAttack: "法攻", magicDefense: "法防", maxMp: "魔法上限",
};

export interface SkillBuild extends SkillLevelSource {
  starTalentIds?: readonly number[];
  starTalentPageId?: number;
  starTalentResonanceEffectId?: number;
  starTalentResonanceLevel?: number;
  equipmentPassiveIds?: readonly string[];
  weaponPhysicalAttack?: number;
  runeDestinyId?: string;
  setLoadout?: UnitState["setLoadout"];
}

// Keep conditional effects separate from the numbers already in the character panel.
export function skillBuildText(build: SkillBuild) {
  const stars = (build.starTalentIds ?? []).flatMap(id => {
    const node = starTalentDefinitionByNativeTalentId(id, build.starTalentPageId);
    // Type 3 is the awakening node; its bonus is the resonance line below.
    return node && node.type !== 3 ? [node.name + "  " + clean(node.displayDescription || node.description || node.brief)] : [];
  });
  const resonance = starTalentResonanceStats(build.starTalentResonanceEffectId, build.starTalentResonanceLevel);
  const stats = Object.entries(resonance).map(([key, v]) => (statNames[key] ?? key) + "+" + (key.endsWith("Bps") ? percent(v) : v));
  const gear = [...new Set(build.equipmentPassiveIds)].flatMap(id => {
    const passive = getEquipmentPassive(id);
    const gua = GUAXIANG.find(g => g.passiveId === id || g.statPassiveId === id);
    const count = passive?.stacks ? build.equipmentPassiveIds!.filter(value => value === id).length : 1;
    const text = passive?.description ?? (gua?.statPassiveId === id ? gua.statText : gua?.effect);
    return text && passive ? [passive.referenceName + (count > 1 ? "×" + count : "") + "  " + clean(text)] : [];
  });
  const rune = RUNE_DESTINIES.find(r => r.id === build.runeDestinyId);
  if (rune) gear.push(rune.label + "  " + rune.effect);
  const set = getSet(build.setLoadout?.setId);
  if (set && build.setLoadout) {
    const chance = getSetTriggerChanceBps(build.setLoadout);
    gear.push(join(set.referenceName + " " + build.setLoadout.pieceCount + "件", chance !== undefined && "触发" + percent(chance), set.description));
  }
  return [
    stats.length && "【共鸣·已计入面板】" + stats.join("、"),
    stars.length && "【本流派星穹·按条件触发】\n" + stars.join("\n"),
    gear.length && "【本人物装备与符石·按条件生效】\n" + gear.join("\n"),
  ].filter(Boolean).join("\n");
}

function nativeDetail(id: number, level: number) {
  const rounds = level >= SEAL_FOURTH_ROUND_SKILL_LEVEL ? 4 : 3;
  const extra: Record<number, string> = {
    1221: "三世加持持续2回合", 1226: "领域3回合，己方物攻最高两人获得15%物理闪避及命中加成",
    1223: "施放时基础回血" + birthBlessingHeal(level) + "，降生触发时回复气血" + reviveHpAtSkillLevel(5, level),
    1228: "存活目标基础恢复气血和伤势各" + skillCurveScale(600, level) + "，禁忌防护3回合",
    1401: "同时影响双方，清除可移除的正负状态", 1405: "基础命中60%，连续两回合点同一目标降到30%，浅眠" + rounds + "回合，受伤会醒",
    1420: "禁技能基础命中80%，持续" + rounds + "回合，命中后物防降低15%持续3回合",
    1421: "反封1回合，自身重伤2回合", 1508: "潜行3回合，仍可用门派技能，出手破隐，受到伤害结果提高20%",
    1527: "禁技能基础命中60%，持续" + rounds + "回合，自身获得2回合欺瞒，触发时回复气血" + deceptionRevivalHp(level) + "（推算）",
    1613: "被封时仍可出手。仅成功解封才获得风临，未被封时空放无收益",
    2104: "本回合保护点选目标", 2209: "防护3回合", 2211: "防护3回合",
    2217: "恢复1点技能能量，未指定时按技能顺序找未满项，关联4回合",
    2302: "驱毒后获得3回合防护", 2514: "本人已有存活哮天犬时不能重复召唤，召出后受阵法影响",
    3104: "物法双封基础命中65%，持续" + rounds + "回合",
    3310: "白天可用，隐身3回合，隐身期间限制技能", 3402: "基础概率65%，扣魔法最多" + level * 3,
    3407: "物法双封基础命中60%，持续" + rounds + "回合，命中后附加伤害基础值" + level * 3,
    3409: "只有学了挽歌蓝玉三才能对倒地目标使用，效果改为使驱逐·阴在回合末必定解除",
    3414: "意乱持续3回合，受技能和药物治疗降低30%", 3417: "同醉持续3回合",
    3408: "物防和抗封各提高15%，持续3回合", 3418: "解除减速和漩涡，免封1回合",
    3419: "动物毒每回合基础伤害" + level * 2 + "，持续3回合。物法双封基础命中80%，持续" + rounds + "回合",
    3602: "乘风持续2回合，能量不足的技能仍不能用；学了清辉赤霄一（120级页）时可直接使用",
    3614: "领域持续3回合，己方在场单位异常免疫1回合",
    3615: "月咒奇袭持续2回合，暴击率加20个百分点，暴击伤害加30%。清毒仅免去后续毒伤，不回血",
  };
  return extra[id];
}

function effectText(a: AbilityDefinition, e: AbilityEffect, level: number, build: SkillBuild, talents?: ReturnType<typeof activeTalents>) {
  const heroLevel = build.level ?? level;
  switch (e.kind) {
    case "damage":
    case "multiDamage": {
      const physical = e.damageKind === "physical";
      const numbers = (targetCount: number) => calculateDamage({ abilityId: a.id, attack: 0, defense: 0, level: heroLevel,
        kind: physical ? "physical" : "magic", basePower: e.basePower, skillLevel: level, targetCount });
      const count = Math.max(a.maximumTargets, ...a.targetsBySkillLevel?.map(row => row.targets) ?? []);
      const hits = e.kind === "multiDamage" ? multiHitCount(e, level) : 1;
      const strikes = e.kind === "multiDamage" ? Array.from({ length: hits }, (_, i) => strikeScale(e, i)) : [];
      const split = Array.from({ length: count }, (_, i) => percent(numbers(i + 1).splitBps));
      return join(physical ? "物攻对物防" : "法攻对法防", numbers(1).skillTerm !== 0 && "技能项 " + +numbers(1).skillTerm.toFixed(2),
        e.damageMultiplierBps !== undefined && "伤害倍率" + percent(e.damageMultiplierBps),
        e.kind === "damage" && !!e.defenseIgnoreBps && "忽略防御" + percent(e.defenseIgnoreBps),
        e.kind === "damage" && !!e.attackPowerBonusBps && "攻击加成" + percent(e.attackPowerBonusBps),
        e.kind === "damage" && !!e.primaryTargetBonusBps && "首目标加成" + percent(e.primaryTargetBonusBps),
        hits > 1 && hits + "段", strikes[0] && "逐段攻击/结果倍率 " + strikes.map(s => percent(s!.attackBps) + "/" + percent(s!.resultBps)).join("、"),
        e.kind === "multiDamage" && !!e.hitChanceBps && "首段概率" + percent(e.hitChanceBps),
        e.kind === "multiDamage" && !!e.hitChanceDecayBps && "逐段递减" + percent(e.hitChanceDecayBps),
        count > 1 && (a.ignoresGroupAttackRule ? "不衰减" : "命中1至" + count + "人时基础系数 " + split.join("/")));
    }
    case "status":
      return join((e.applyTo === "source" ? "自身" : e.primaryOnly ? "仅首目标" : e.secondaryOnly ? "仅副目标" : "") + statusName(e.statusId),
        e.restriction && restriction[e.restriction], e.remainingRounds >= WHOLE_BATTLE_ROUNDS ? "持续到战斗结束"
          : (statusRoundsAtSkillLevel(e, level) + (e.sealRoundsBySkillLevel && level >= SEAL_FOURTH_ROUND_SKILL_LEVEL ? 1 : 0)) + "回合",
        e.sealAlwaysHits ? "必定命中" : e.chanceBps !== undefined && "基础概率" + percent(e.chanceBps),
        e.secondaryChanceBps !== undefined && "副目标" + percent(e.secondaryChanceBps),
        !!e.amountBps && "幅度" + percent(e.amountBps), !!e.amount && "数值" + e.amount,
        !!e.healingReceivedReductionRatio && "受到的治疗效果降低" + percent(Math.round(e.healingReceivedReductionRatio * 10_000)),
        e.requiresStatus && "要求" + statusName(e.requiresStatus));
    case "heal": {
      const scale = (value: number) => a.sectId && !a.rageCost && !a.divineSkill ? skillCurveScale(value, level) : value;
      if (!WULIANG_GROUP_HEALS.has(a.id)) return join("基础回血" + scale(e.amount),
        !!e.injuryAmount && "基础治伤" + scale(e.injuryAmount), !!e.healingPowerBps && "治疗加成" + percent(e.healingPowerBps));
      const base = wuliangGroupHealPower(e.amount, level);
      const gear = equipmentPassiveRuntime(build.equipmentPassiveIds);
      const ratios = WULIANG_GROUP_HEAL_BPS.map(percent).join("/");
      const weapon = Math.floor((build.weaponPhysicalAttack ?? 0) * (talents?.support.healingWeaponAttackBps ?? 0) / 10000);
      const flat = gear.healingFlatBonus ?? 0;
      const bonus = (gear.guaHealBoostBps ?? 0) + (talents?.support.healingPowerBonusBps ?? 0);
      const values = WULIANG_GROUP_HEAL_BPS.map(bps => calculateHealing({
        basePower: Math.round((base + weapon + flat) * bps / 10000), healingPowerBps: bonus, healingReceivedBps: 0,
      }) + (talents?.support.healingFlatBonus ?? 0));
      return join("基础回血" + base, !!e.injuryAmount && "另治伤" + skillCurveScale(e.injuryAmount, level),
        "1至4人系数" + ratios + "，第5人沿用第4档", talents && "武器转化+" + weapon + "，回春+" + flat + "，首目标常规加成" + percent(bonus),
        talents && "首目标参考" + values.join("/") + "，未计临时状态、受疗、暴击和溢出");
    }
    case "fixedDamage": return "固定伤害技能项 " + fixedDamageSkillTerm(e, heroLevel, undefined, level);
    case "selfDamage": return "自身消耗" + (e.amount ? e.amount + "气血" : (e.basis === "maximum" ? "气血上限" : "当前气血") + percent(e.hpBps));
    case "twoStageDamage": return join("两段基础威力" + e.firstBasePower + "/" + e.secondBasePower, "同目标概率" + percent(e.sameTargetChanceBps),
      e.followUpRequiresStatus && "追击要求" + statusName(e.followUpRequiresStatus));
    case "revive": return join("复活", !!e.hpPercentBps && "气血" + percent(e.hpPercentBps), !!e.hpAmount && "基础值" + e.hpAmount,
      e.hpLevelFactor !== undefined && "基础气血" + reviveHpAtSkillLevel(e.hpLevelFactor, level));
    case "cleanse": return join("解除异常", !!e.maximumStatuses && "最多" + e.maximumStatuses + "个", !!e.chanceBps && "概率" + percent(e.chanceBps));
    case "drain": return join("吸取资源", !!e.amount && String(e.amount), !!e.amountBps && percent(e.amountBps), !!e.chanceBps && "概率" + percent(e.chanceBps));
    case "manaRestore": return "恢复魔法" + e.amount;
    case "summon": return "召唤" + e.label;
    case "nativeSkill": return nativeDetail(a.nativeSkillId!, level);
    case "statusTransfer": return (e.mode === "negativeToTarget" ? "将自己" : "将目标") + "身上可驱散的负面状态转给" + (e.mode === "negativeToTarget" ? "目标" : "自己") + "，排除只能用酒解除的状态";
    case "poisonDetonate": return "最多引爆" + e.maximumRounds + "回合，伤害上限为目标等级×" + e.capPerTargetLevel;
    case "energyDisruption": return "需指定目标技能，削减能量" + e.energyAmount + "，持续" + e.remainingRounds + "回合，基础概率" + percent(e.chanceBps ?? 9500);
    case "soulFormula":
      switch (e.formula) {
        case "tiangong-thunder-shock": return "临时物攻+20%，按力量÷等级×4%降低目标物防，上限20%。目标持续4回合，自身等量降低3回合";
        case "tiangong-chaos-slash": return "按魔力÷等级×4%降低目标法防，上限20%。目标持续4回合，自身等量降低3回合";
        case "tiangong-thunder-wrath": return "各目标独立判定80%，成功扣当前气血与魔法各25%并孤立3回合，失败仅扣当前气血5%";
        case "lingxiao-thunder-tribulation": return "成功率50%，扣当前气血与魔法各25%，分别上限" + level * 50 + "。失败仅扣当前气血5%，上限" + level * 15;
        case "tiangong-purify-tianmo": return "仅解天魔里封印，不附加后续免封";
        case "break-fangcun-seal": return "仅解七星方寸施加的可驱散封印，不附加后续免封";
        case "break-pansi-seal": return "仅解盘丝岭施加的可驱散封印，不附加后续免封";
        case "lingxiao-tiangong-mind-guard":
        case "pansi-ling-silken-gaze":
        case "youming-difu-break-pansi-seal":
        case "nanhai-putuo-purify-qiankun":
        case "zhenyuan-wuzhuang-rune-break": return "对应门派免封1回合，成功解封时延至2回合";
        case "bodhi-protection": return "本回合免疫" + (4 + (talents?.bodhiHits ?? 0)) + "次物理伤害，法防降低20%";
        case "putuo-cashout-lotus": return "仅结算普陀的持续恢复，按剩余回合计算，至少计2次。回血另加200，治伤按同样次数结算，随后清除该状态";
        case "pansi-lament": return "禁复活基础概率80%，连续点同一目标每次减半。持续回合按当前气血比例×4向上取整，至少1回合";
        case "ninja-hound": return "本人已有存活忍犬时无法重复召唤。随机选择类型，等级跟随施法者";
        case "sect-regeneration": return "生息持续3回合，按目标气血上限每回合回血5%、治伤1%";
        case "purify-poison": return "解毒后附加3回合毒类防护";
        case "fangcun-chase-seal": return "禁技能基础命中60%，持续" + (level >= SEAL_FOURTH_ROUND_SKILL_LEVEL ? 4 : 3) + "回合。命中后目标双防降低20%持续3回合，施法者自己也被禁技能3回合";
        case "fangcun-ghost-seal": return "仅鬼魂类目标，基础概率95%禁复活3回合，禁复活的倒地鬼魂直接离场";
        case "fangcun-dream-sleep": return "浅眠2回合，基础30%，首目标加10个百分点，连续使用、敌方存活不足4个各减20个百分点。自身减速20%持续2回合";
        case "wind-blessing": return "物理伤害倍率70%，自身灭魂2回合，另给力或魔加点占比最高的两名存活队友灭魂1回合";
        case "wuming-cloud-triple": return "攻击3次，首击点选，后两击优先未命中者。候选有宠物时各有75%概率收窄至宠物";
        case "wuming-soul-slash": return "攻击带驱鬼和灭魂效果，每击倒一个不同目标，自身获得1回合灭魂";
        case "lingyue-moon-blessing": return "存活且非鬼魂的目标本回合可挡一次致命伤，触发后转虚护。主动击倒才进入护佑";
        case "difu-corpse-blast": return "消耗鬼魂尸体，攻击敌方速度最高的3个可选目标。基础伤害" + level * 8 + "，用敌方尸体只取30%";
        case "life-siphon": return "持续3回合，每回合扣目标气血上限7%，最多目标等级×15。自身每次最多恢复" + heroLevel * 3;
        case "tiance-golden-iron-warhorse": return "击倒可追加攻击。未免除代价时扣当前气血5%，随后金戈铁马3回合，伤害转回血20%，免技能气血代价";
        case "tiance-thousand-mile-charge": return "未免除代价时扣当前气血5%。奔袭4回合，每次击倒增加6%物理伤害结果，上限" + (talents ? percent(talents.rushingCap) : "30%，对应星穹提高至40%");
        case "lingxiao-tiangong-seal-demon-slash":
        case "lingxiao-tiangong-lock-spirit-tactic": return "攻击后若目标仍存活，基础概率60%禁技能2回合";
        case "lingxiao-tiangong-soul-chaser":
        case "lingxiao-tiangong-soul-seizing-curse": return "击倒或触发保命时随机追击未打过的可选目标，最多追加2次，施法者倒地则停止";
        case "lingxiao-tiangong-heaven-eye": return "魔力高于力量时用雷法，否则用物攻，伤害倍率70%。显形6回合，封印弱点20%持续3回合，相关星穹各延长1回合";
        case "wanshou-ling-blood-devour": return "血噬3回合，无视减伤，攻击附带20%吸血";
        case "wanshou-ling-war-eight-directions": return "攻击后获得反击3回合，基础触发概率100%，反击倍率100%";
        case "wanshou-ling-lion-king-roar": return "攻击后基础概率50%附加混乱1回合";
        case "wanshou-ling-sky-flash": return "物理攻击后若仍有变身状态，延长1回合";
        case "wuliang-pharmacist-chant": return "用前有毒时防毒3回合，无毒时防毒1回合";
        case "nanhai-putuo-paradise-return": return "倒地者复活基础气血" + reviveHpAtSkillLevel(4, level) + "，存活者基础回血" + skillCurveScale(1000, level) + "、治伤" + skillCurveScale(240, level);
        case "pansi-ling-blood-sacrifice": return "复活基础气血" + reviveHpAtSkillLevel(6, level) + "加目标最大气血的15%（推算）。自身气血和可恢复上限降到1，玩家对战另扣魔法上限50%，获得复活冷却3回合";
        case "pansi-ling-shape-shadow-follow": return "场上须有空余分身位，自己已有存活分身时无法重复召唤";
        case "tianmo-li-swallow-return": return "禁技能基础命中60%，持续3回合。自身本回合进入空蝉，物防降低30%";
        case "tianmo-li-shadow-flash": return "先物理攻击，再进入2回合潜行";
        case "qixing-fangcun-seventy-two-transformations": return "变身3回合，覆盖原变身和显形。未指定卡片则从可用卡中随机选择";
        case "qixing-fangcun-dream-seal": return "浅眠基础命中50%，连续对同一目标每次减10个百分点，持续" + (level >= SEAL_FOURTH_ROUND_SKILL_LEVEL ? 4 : 3) + "回合";
        case "qixing-fangcun-cloud-somersault": return "成功率50%。玩家对战点敌方召唤兽时只令其退场，其他情况成功后己方存活单位撤退";
        case "wuming-gu-relocation-blade": return "从可驱散的攻击、防御、速度和闪避增益中随机转移1个，其余各有40%概率一并转移";
        case "wuming-gu-wind-blade": return "物攻后自己获得灭魂2回合，另给力或魔加点占比最高的两名存活队友灭魂1回合";
        case "guigu-firefly": return "法术攻击后自身受到的治疗提高20%，持续3回合";
        case "guigu-slow_rock": return "星图生效且击倒时，随机追加攻击一个尚未命中的可选目标";
        case "guigu-thunder_crossbow": return "首段100%，第二段60%，星图生效时第二段120%。玩家对战第二段重复命中同一目标再减半";
        case "guigu-heart_lock": return "攻击后存活目标禁疗3回合，星图生效时多选1个目标";
        case "lingyue-mysterious-shield": return "存活目标获得玄盾3回合，减伤30%";
        case "lingyue-fox-heart": return "存活目标获得狐心2回合，伤害结果提高20%，忽略防御5%";
        case "youming-difu-walking-corpse": return "只选鬼魂状态的召唤兽，己方满血复起，敌方召出镜像。非本人宠每只限1次，成功后自身防御每次降低5%，上限30%";
        case "youming-difu-soul-binding-art": return "存活目标双攻及双防降低10%，持续2回合";
        case "youming-difu-death-withering": return "首目标蛊毒3回合，基础毒伤300并等量致伤，其余存活目标各有50%基础概率传染";
        case "nascent-front-blade": return "临时物攻+20%，吸血20%，非鬼魂目标另按实际气血损失的20%回魔";
        case "empty-cicada": return "本回合免疫法术与特技，物防降低30%";
        case "mirror-flower": return "法术免疫与反射持续1回合";
        case "lingyue-jade-branch-heal": return "基础回血" + skillCurveScale(560, level) + "、治伤" + skillCurveScale(96, level) + "，治疗加成10%，清除负面状态";
        case "difu-death-contract": return "本场同一只己方召唤兽只可献祭一次，按献祭前气血恢复，自身气血与伤势各不超过" + level * 35;
        case "difu-life-death-judgment": return "基础固定伤害技能项" + fixedDamageSkillTerm({ perSkillLevel: 7 }, heroLevel, undefined, level) + "，50%概率双倍，未触发时自身也受伤";
        case "wuming-gu-void-shadow": return "临时物攻提高30%，出手后隐身1回合";
        case "wuming-gu-annihilation": {
          const extra = build.starTalentIds?.some(id => starTalentEffectId(id) === 9796 || starTalentEffectId(id) === 12209) ? 10 : 0;
          return "临时物攻提高30%，按实际伤害的" + (60 + extra) + "%恢复，击倒时提高到" + (70 + extra) + "%";
        }
      }
      return;
    case "sunMoonHarmony": return "对敌基础威力" + e.enemyBasePower + "，法术免疫" + e.magicImmuneRounds + "回合，友方减防" + e.allyDefenseDownAmount + "持续" + e.allyDefenseDownRounds + "回合";
  }
}

interface CombatContext {
  actor: UnitState;
  unit: BattleUnit;
  state: BattleState;
  cost?: EffectiveAbilityCost;
  allies: UnitState[];
  friendlyOutputSectCount: number;
}

// No target or random rolls here. Target-specific and triggered effects stay in the node text.
function activeTalents(a: AbilityDefinition, c: CombatContext) {
  const { actor, state, allies, friendlyOutputSectCount } = c;
  const book = actor.starTalentBattle;
  const round = state.round;
  const input = {
    actor, abilityId: a.id, ability: a, allies, friendlyOutputSectCount, roundNumber: round,
    talentIds: actor.starTalentIds, pageId: actor.starTalentPageId,
    isMonsterBattle: state.mode === "pve", isPlayerBattle: state.mode === "pvp", isFirstRound: round === 1,
    isNight: (actor.entryTime ?? state.time)?.isNight ?? false, isSelectedTarget: true,
    skillLevel: unitSkillLevel(actor, a.id), actorSpeed: c.unit.effectiveStats().speed,
    isHealingAction: flattenEffects(a.effect).some(e => e.kind === "heal"),
    abilityCategory: a.soulFormula ? "soulFormula" as const : "sect" as const,
    actorHasDragonHeart: (book?.dragonHeartUntilRound ?? 0) >= round,
    wuliangSharedBreathLuohanOnCooldown: (book?.wuliangSharedBreathLuohanCooldownUntilRound ?? 0) >= round,
    isSingleTargetSeal: !!a.sealSpell && a.maximumTargets === 1,
  };
  const support = evaluateStarTalentSupport(input);
  const seal = evaluateStarTalentSeal(input);
  const ling = evaluateStarTalentLingyue({ ...input, state: book?.lingyue, guwuActive: (book?.lingyue?.guwuUntilRound ?? 0) >= round });
  const magic = a.tags.includes("spell");
  const physical = a.tags.includes("physical");
  const attack = magic ? evaluateStarTalentMagic(input) : physical ? evaluateStarTalentPhysical(input) : undefined;
  const fields: string[] = [];
  const bonus = (name: string, amount = 0, bps = true) => {
    if (amount) fields.push(name + (amount > 0 ? "+" : "") + (bps ? percent(amount) : amount));
  };
  if (attack) {
    bonus("临时攻击", attack.damage.attackPowerBonusFlat, false);
    bonus("伤害结果", attack.damage.damageBonusBps);
    bonus("暴击率", attack.damage.criticalChanceBonusBps);
    bonus("忽略防御", attack.damage.defenseIgnoreBonusBps);
    if ("magicHitRateBonusBps" in attack.stats) bonus("法术命中", attack.stats.magicHitRateBonusBps);
    if ("additionalTargetChanceBps" in attack.ability) bonus("追加目标概率", attack.ability.additionalTargetChanceBps);
  }
  if (a.sealSpell) bonus("封印命中", seal.stats.sealHitBonusBps - seal.stats.sealHitPenaltyBps);
  if (input.isHealingAction) {
    bonus("治疗暴击率", support.stats.healingCriticalChanceBonusBps);
    bonus("首目标治疗", support.stats.healingPowerBonusBps + ling.healingPowerBonusBps);
    bonus("武器转治疗", support.stats.healingWeaponAttackBps + ling.healingWeaponAttackBps);
  }
  bonus("状态施加概率", support.stats.statusApplicationChanceBonusBps);
  bonus("额外目标", (attack?.ability.additionalTargetCount ?? 0) + support.ability.additionalTargetCount + ling.additionalTargetCount, false);
  const hpOverride = attack && "minimumHpBpsOverride" in attack.ability ? attack.ability.minimumHpBpsOverride : undefined;
  const bodhiHits = support.hooks.find(h => h.event === "wuliang-bodhi-protection-physical-count-plus-two")?.amountFlat;
  return { text: fields.length ? "【星穹·施法前】" + fields.join("、") : "", support: support.stats, hpOverride, bodhiHits,
    rushingCap: c.unit.rushingDamageCapBps };
}

export const reasonNames: Record<string, string> = {
  downed: "须先复活", ghost: "鬼魂状态", exited: "已离场", sealed: "封印限制", asleep: "浅眠中",
  "exorcism-tower": "降魔塔限制", "skill-locked": "技能锁定", resting: "休息中", fatigued: "精疲力竭",
  "rage-skill-cooldown": "冷却中", "unavailable-ability": "技能前提未满足", stealthed: "隐身限制",
};

function conditions(a: AbilityDefinition, combat: CombatContext, cost: EffectiveAbilityCost) {
  const { actor, state, unit } = combat;
  const reason = unit.actionSkipReason(a, state.round) ?? lingyueActionSkipReason(unit, a, state.round);
  const notes = [];
  if (reason) notes.push(reasonNames[reason] ?? defaultBattleLogMessages.skipReasonLabel(reason));
  if (unavailableNative(actor, a, state.round, state.time?.isNight ?? false, state.mode)) {
    notes.push(a.nativeSkillId === 1508 ? "仅夜间" : a.nativeSkillId === 3310 ? "仅白天" : a.nativeSkillId === 3615 ? "未进入古巫" : "当前不可用");
  }
  if (a.nativeSkillId === 1613 && !actor.statuses.some(s => isSealTypeStatusId(s.statusId))) notes.push("自身无封印，当前无收益");
  if (a.requiresStatus && !unit.hasStatus(a.requiresStatus) && a.missingStatusFallbackAbilityId) {
    notes.push("将改用" + abilities[a.missingStatusFallbackAbilityId]!.label);
  }
  if (actor.statuses.some(s => s.statusId === "chaosSeal")) notes.push("乱神可能改写本次行动");
  if (actor.statuses.some(s => s.statusId === "confused")) notes.push("混乱可能改写指令");
  if (unit.mp < cost.mpCost) notes.push("魔法不足");
  if (unit.rage < cost.rageCost) {
    const substitute = xiuxinManaCost(actor, a, cost.rageCost, cost.mpCost);
    notes.push(substitute ? "修心可用" + substitute + "魔法替代愤怒，本场一次" : "愤怒不足");
  }
  if (cost.energyCost) {
    const balance = actor.skillEnergy?.[a.id] ?? 0;
    notes.push("当前能量" + balance + (balance < cost.energyCost ? "，不足" : ""));
  }
  if (a.minimumHpBps && (hasStarMoonHpBypass(a, actor.statuses) ||
    (a.id === "sect_zhenyuan_wuzhuang_sword_intent_sword_point" && unit.activeStarBurst(state.round) === "zhenyuan_wuzhuang/sword_intent"))) {
    notes.push("本次可无视气血下限");
  } else if (a.minimumHpBps && actor.hp * 10000 < actor.baseStats.maxHp * a.minimumHpBps) notes.push("低于气血要求");
  if (a.maximumHpBps && actor.hp * 10000 > actor.baseStats.maxHp * a.maximumHpBps) notes.push("高于常规气血要求");
  return notes.join("，");
}

/** Who a skill can be used on and how many targets it reaches at this level. */
export function skillTargetText(a: AbilityDefinition, build: SkillBuild): string {
  const level = unitSkillLevel(build, a.id);
  const tiers = a.targetsBySkillLevel;
  const cap = taiyiTargetCap(build, a);
  if (cap) a = { ...a, maximumTargets: cap };
  const count = tiers && !a.targetsBySkillLevelVsSystemOnly && !a.targetsBySkillLevelVsPveOnly
    ? tiers.reduce((n, row) => row.skillLevel <= level ? Math.max(n, row.targets) : n, 1) : a.maximumTargets;
  return join(a.targetSide === "none" ? "无需点选" : a.targetSide === "ally" ? "己方" : a.targetSide === "enemy" ? "敌方" : "双方",
    cap ? "咒魂星穹最多" + cap + "个，点选不足时自动补齐可用目标" : count > 0 && "基础" + count + "个", a.targetSelection && selection[a.targetSelection], a.excludesSelf && "排除自己",
    a.targetConditions?.includes("downed") && "可选倒地单位", a.targetKind === "hero" && "仅人物",
    a.targetKind === "summon" && "仅召唤兽", a.canTargetHidden && "可选隐身",
    tiers && (a.targetsBySkillLevelVsSystemOnly ? "仅系统目标 " : a.targetsBySkillLevelVsPveOnly ? "仅非玩家对战 " : "")
      + tiers.map(row => row.skillLevel + "级起" + row.targets + "个").join("、"));
}

function effectTexts(a: AbilityDefinition, build: SkillBuild, talents?: ReturnType<typeof activeTalents>): string[] {
  if (!a.effect) return [];
  return flattenEffects(a.effect).flatMap(e => effectText(a, e, unitSkillLevel(build, a.id), build, talents) || []);
}

/** What a skill does at this level, in words. Empty when its description already says everything. */
export function skillEffectText(a: AbilityDefinition, build: SkillBuild): string {
  return effectTexts(a, build).join("；");
}

export function skillText(a: AbilityDefinition, build: SkillBuild, combat?: CombatContext) {
  const talents = combat && activeTalents(a, combat);
  if (talents?.hpOverride !== undefined) a = { ...a, minimumHpBps: talents.hpOverride };
  const level = unitSkillLevel(build, a.id);
  const cost = combat?.cost ?? { mpCost: abilityMpCost(a, build.level, level), rageCost: a.rageCost ?? 0, energyCost: a.energyCost ?? 0 };
  const notes = combat && conditions(a, combat, cost);
  const gates = join("师门" + level + "级", !!a.minimumSkillLevel && "需" + a.minimumSkillLevel + "级",
    a.requiresLingjue && `人物${LINGJUE_LEVEL}级完成灵觉任务`,
    a.requiredRealm === "tribulated" && "需渡劫", a.requiredRealm === "ascended" && "需飞升",
    !!a.minimumHpBps && "气血≥" + percent(a.minimumHpBps), !!a.maximumHpBps && "气血≤" + percent(a.maximumHpBps),
    a.requiresStatus && "要求" + statusName(a.requiresStatus), a.consumesStatus && "消耗" + statusName(a.consumesStatus),
    a.prepareIfMissingStatus && "缺少前置状态时先准备");
  const resources = join(cost.mpCost > 0 && "魔法" + cost.mpCost, cost.rageCost > 0 && "愤怒" + cost.rageCost,
    cost.energyCost > 0 && "能量" + cost.energyCost);
  const targeting = skillTargetText(a, build);
  const effects = effectTexts(a, build, talents);
  // These actions update the mark ledger after the action and have no direct effects.
  if (a.sectId === "lingyue") {
    const path = lingyuePathForPage(build.starTalentPageId);
    const key = lingyueAbilityKey(a.id);
    if (key === "marks") effects.push("古巫期间不可用，获得1枚灵印" +
      (path === "qinghui" || a.pathId === "clear_radiance" ? "。清辉上限4枚，溢出每枚转1或2次注灵，各50%" : ""));
    if (key === "markInfusion") effects.push("古巫期间不可用，获得4枚灵印，最多保留4枚。2次基础注灵加每枚溢出1次，" +
      (path === "liuguang" ? "流光直接折算为已消耗的灵印" : path === "qinghui" ? "清辉保留为注灵次数" : "流光计作消耗，清辉保留次数"));
  }
  return [
    notes && "【本回合】" + notes,
    "【条件】" + gates,
    "【消耗】" + (resources || "无魔法、愤怒或能量消耗") + " · 基础速率" + percent(a.actionSpeedMultiplierBps ?? 10000),
    "【目标】" + targeting,
    talents?.text,
    effects.length && "【结算】" + effects.join("\n"),
  ].filter(Boolean).join("\n");
}

function currentState(actor: UnitState, state: BattleState) {
  const book = actor.starTalentBattle;
  const lingyue = book?.lingyue;
  const remaining = (until?: number) => Math.max(0, (until ?? 0) - state.round + 1);
  const statuses = actor.statuses.map(s => join(statusName(s.statusId) + " " + (s.remainingRounds >= WHOLE_BATTLE_ROUNDS ? "持续到战斗结束" : s.remainingRounds + "回合"),
    s.statusId === "sealed" && restriction[s.restriction ?? "spell"],
    "stacks" in s && !!s.stacks && s.stacks + "层",
    "amountBps" in s && typeof s.amountBps === "number" && percent(s.amountBps),
    "amount" in s && typeof s.amount === "number" && "数值" + s.amount,
    s.statusId === "healingDown" && "受到的治疗效果降低" + percent(Math.round(s.healingReceivedReductionRatio * 10_000)),
    "activeFromRound" in s && !!s.activeFromRound && s.activeFromRound > state.round && "第" + s.activeFromRound + "回合开始"));
  const time = state.time?.isNight ? "夜间" : "白天";
  return "【当前】" + join(time, state.mode === "pvp" ? "玩家对战" : "怪物对战",
    actor.sectId === "lingyue" && "古巫剩余" + remaining(lingyue?.guwuUntilRound) + "回合，灵印" + (lingyue?.marks.length ?? 0) + "枚，注灵" + (lingyue?.infusionUses ?? 0) + "次",
    !!remaining(book?.wuliangSharedBreathLuohanCooldownUntilRound) && "泽被附加罗汉冷却" + remaining(book?.wuliangSharedBreathLuohanCooldownUntilRound) + "回合",
    book?.dreamRound === state.round - 1 && !!book.dreamTarget && "上回合入梦目标 " + state.units[book.dreamTarget]?.label,
    statuses.join("、"));
}

export interface SkillGuide {
  context: string;
  skills: Record<string, string>;
  targetCaps?: Record<string, number>;
}

export function battleSkillGuides(snapshot: BattleView & { spectator?: true }): Record<string, SkillGuide> {
  const result: Record<string, SkillGuide> = {};
  if (snapshot.spectator) return result;
  const allies = Object.values(snapshot.state.units).filter(u => u.side === snapshot.playerSide);
  const friendlyOutputSectCount = outputSectCount(allies);
  for (const actor of allies) {
    if (actor.kind === "system") continue;
    const learned = (actor.abilityIds ?? []).map(id => abilities[id]).filter(a => a?.sectId);
    if (!learned.length) continue;
    const unit = createBattleUnit(actor, snapshot.state.mode);
    const context = [currentState(actor, snapshot.state), skillBuildText(actor)].filter(Boolean).join("\n");
    const skills: Record<string, string> = {};
    const targetCaps: Record<string, number> = {};
    for (const a of learned) {
      const cap = taiyiTargetCap(actor, a);
      if (cap) targetCaps[a.id] = cap;
      const cost = snapshot.effectiveAbilityCosts[actor.id]?.[a.id];
      skills[a.id] = skillText(a, actor, { state: snapshot.state, actor, unit, cost, allies, friendlyOutputSectCount });
    }
    result[actor.id] = { context, skills, ...(Object.keys(targetCaps).length && { targetCaps }) };
  }
  return result;
}


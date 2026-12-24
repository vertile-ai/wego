import { treasureMoves, unavailableTreasure } from "./treasures";
import type { AbilityDefinition, AbilityEffect, UnitState } from "./types";
import type { SectId, SectSkillDefinition } from "./sects";
import { referenceMpCost, LINGJUE_REQUIREMENTS } from "./skill-level";

// Ordinary school and spirit tables. Codes are the offline cast IDs.
type Move = Pick<AbilityDefinition, "label" | "description" | "targetSide" | "tags" | "maximumTargets" | "mpCost"> & Partial<AbilityDefinition> & { description: string };
// Default power 180 is an unconfirmed WEGO setting. Skills described only as a reduced result pass 0:
// earlier Shenwu tests put them at about 70% of a normal attack. Wild Claw at three targets tests at about 60%, hence 85% * 0.7.
const physical = (damageMultiplierBps = 10_000, basePower = 180): AbilityEffect => ({ kind: "damage", damageKind: "physical", basePower, damageMultiplierBps });
const spell = (damageMultiplierBps = 10_000): AbilityEffect => ({ kind: "damage", damageKind: "magic", basePower: 320, damageMultiplierBps });
const revive: AbilityEffect = { kind: "revive", hpAmount: 1600, hpSkillLevelCurve: true, injuryHpBps: 13_000 };
const moves: Record<number, Move> = {
  516: { nativeSkillId: 516, label: "火云诀", targetSide: "enemy",
    tags: ["spell"], maximumTargets: 1, mpCost: referenceMpCost(2.5), mpCostMultiplier: 2.5, element: "fire",
    effect: { kind: "damage", damageKind: "magic", basePower: 320, defenseIgnoreBps: 3000 }, description: "使用火系法术忽视目标30%的灵力进行攻击" },
  517: { nativeSkillId: 517, label: "愈伤术", targetSide: "ally",
    tags: ["support"], maximumTargets: 1, mpCost: referenceMpCost(2.2), mpCostMultiplier: 2.2,
    effect: { kind: "heal", amount: 1450, injuryAmount: 1450 }, description: "可恢复自己或队友的气血和伤势" },
  518: { nativeSkillId: 518, label: "归魂术", targetSide: "ally",
    tags: ["support"], maximumTargets: 1, targetConditions: ["downed"], mpCost: referenceMpCost(4), mpCostMultiplier: 4,
    effect: revive, description: "使用可复活已经倒地的队友，并恢复一定气血和伤势（在玩家对战中，每场战斗最多使用10次）" },
  519: { nativeSkillId: 519, label: "破壁怒击", targetSide: "enemy",
    tags: ["physical"], maximumTargets: 1, mpCost: referenceMpCost(2), mpCostMultiplier: 2,
    effect: { kind: "damage", damageKind: "physical", basePower: 180, defenseIgnoreBps: 3000, attackPowerBonusBps: 2000 }, description: "临时提高攻击力并忽视目标30%物理防御力进行攻击" },
  1105: { nativeSkillId: 1105, sectId: "tiance", minimumSkillLevel: 30,
    label: "抛砖引玉", targetSide: "enemy", tags: ["physical"], maximumTargets: 1, mpCost: 0,
    effect: { kind: "sequence", effects: [
      { kind: "damage", damageKind: "physical", basePower: 0 },
      { kind: "status", statusId: "counterAttack", remainingRounds: 2, chanceBps: 10_000, amountBps: 10_000, applyTo: "source" },
      { kind: "selfDamage", hpBps: 500, basis: "current" },
    ] }, description: "物理攻击单个敌人，消耗当前气血的5%。本回合及下回合受到主动攻击时反击一次，暗器和偷袭除外。" },
  1108: { nativeSkillId: 1108, sectId: "tiance", minimumSkillLevel: 15,
    label: "鹰眼", targetSide: "enemy", tags: ["physical"], maximumTargets: 1, mpCost: 0,
    effect: { kind: "damage", damageKind: "physical", basePower: 180, damageMultiplierBps: 9000, hitRateBonusBps: 2000 }, description: "以较高命中率攻击目标，伤害结果降低10%，同时在一定回合内提高自己和一名力量点数较高的队友的命中率，消耗当前气血的3%。" },
  1109: { nativeSkillId: 1109, sectId: "tiance", minimumSkillLevel: 35,
    label: "定神诀", targetSide: "enemy", tags: ["physical"], maximumTargets: 1, mpCost: 0,
    effect: physical(7000, 0), description: "攻击目标，伤害结果降低30%，同时在一定回合内临时提高自身法术防御，消耗当前气血的3%。" },
  1116: { nativeSkillId: 1116, sectId: "tiance", ...LINGJUE_REQUIREMENTS,
    label: "势不可挡", targetSide: "enemy", tags: ["physical"], maximumTargets: 1, minimumHpBps: 4_000, mpCost: 0, energyCost: 8,
    effect: physical(), description: "连续攻击3次，攻击时自身气血高于60%，则击倒目标后令其进入3回合“断魂”，该状态下无法被复活，使用后虚弱2回合，降低一定防御和灵力，只能执行召唤指令，须有四成气血，消耗气血上限的10%。" },
  1201: { nativeSkillId: 1201, sectId: "wuliang", minimumSkillLevel: 35,
    label: "慈悲为怀", targetSide: "any", tags: ["support"], maximumTargets: 1, mpCost: referenceMpCost(3.5), mpCostMultiplier: 3.5, energyCost: 4,
    effect: { kind: "heal", amount: 3000, injuryAmount: 0 }, description: "为目标恢复大量气血，额外消耗目标50点愤怒值，且可对敌方目标使用" },
  1202: { nativeSkillId: 1202, sectId: "wuliang", minimumSkillLevel: 70,
    label: "四大皆空", targetSide: "enemy", tags: ["spell"], maximumTargets: 1, mpCost: referenceMpCost(2.5), mpCostMultiplier: 2.5,
    effect: spell(), description: "攻击敌方单个目标，伤害受目标防御力影响，只能对玩家和宠物使用，自身损失对方所受伤害一半的气血" },
  1221: { nativeSkillId: 1221, sectId: "wuliang", minimumSkillLevel: 40,
    label: "三世加持", targetSide: "ally", tags: ["support"], maximumTargets: 1, mpCost: referenceMpCost(3), mpCostMultiplier: 3,
    effect: { kind: "nativeSkill" }, description: "令队友使用非能量、单体单段的攻击技能时有75%的几率出现连续2次攻击，持续2回合，触发三世加持的效果后状态消失" },
  1222: { nativeSkillId: 1222, sectId: "wuliang", minimumSkillLevel: 25,
    label: "伏魔咒", targetSide: "enemy", tags: ["spell"], maximumTargets: 1, mpCost: referenceMpCost(2), mpCostMultiplier: 2, element: "thunder",
    effect: spell(), description: "使用雷系法术固定伤害敌人" },
  1223: { nativeSkillId: 1223, sectId: "wuliang", minimumSkillLevel: 40,
    label: "降生咒", targetSide: "ally", tags: ["support"], maximumTargets: 1, actionSpeedMultiplierBps: 16000, mpCost: referenceMpCost(3.5), mpCostMultiplier: 3.5, energyCost: 5,
    effect: { kind: "heal", amount: 600, injuryAmount: 0 }, description: "为自己或队友附加“降生”状态2回合并恢复少量气血，该状态下倒地必然复活并恢复一定气血，复活后状态消失" },
  1224: { nativeSkillId: 1224, sectId: "wuliang", minimumSkillLevel: 130,
    requiredRealm: "ascended", label: "饮鸩止渴", targetSide: "ally", tags: ["support"], maximumTargets: 1, mpCost: referenceMpCost(3.5), mpCostMultiplier: 3.5, energyCost: 5,
    effect: { kind: "heal", amount: 3000, injuryAmount: 0 }, description: "为自身或队友恢复大量气血，但之后每回合会损失一定气血。需飞升" },
  1226: { nativeSkillId: 1226, sectId: "wuliang", minimumSkillLevel: 140,
    requiredRealm: "ascended", label: "无量乾坤", targetSide: "none", tags: ["support"], maximumTargets: 0, mpCost: referenceMpCost(6), mpCostMultiplier: 6, energyCost: 8,
    effect: { kind: "nativeSkill" }, description: "在场上创造一个持续3回合的领域，己方进行物理攻击时无视目标的防御操作且无法被保护，领域开启时为己方2个攻击最高的目标附加“明王镇狱”状态3回合，领域施放者退场或倒地，直接结束领域效果。需飞升" },
  1228: { nativeSkillId: 1228, sectId: "wuliang", ...LINGJUE_REQUIREMENTS,
    label: "百无禁忌", targetSide: "ally", tags: ["support"], maximumTargets: 1, targetConditions: ["active", "downed"], mpCost: referenceMpCost(5), mpCostMultiplier: 5, energyCost: 8,
    effect: { kind: "nativeSkill" }, description: "清除指定目标身上的非封印异常状态（倒地状态下也能清除），并使其进入百无禁忌3回合，该状态下倒地后会在回合结束时自动复活，但本回合无法出手，对未倒地的目标使用时额外为其恢复少量气血和伤势。" },
  1401: { nativeSkillId: 1401, sectId: "qixing_fangcun", minimumSkillLevel: 40,
    label: "返璞归真", targetSide: "none", tags: ["support"], maximumTargets: 0, mpCost: 0, rageCost: 110,
    effect: { kind: "nativeSkill" }, description: "驱散全场异常、辅助、临时状态" },
  1405: { nativeSkillId: 1405, sectId: "qixing_fangcun", minimumSkillLevel: 15,
    label: "入梦符", targetSide: "enemy", tags: ["control"], maximumTargets: 1, sealSpell: true, mpCost: referenceMpCost(3), mpCostMultiplier: 3,
    effect: { kind: "nativeSkill" }, description: "将对手催眠，令其一定回合内无法进行任何行动，但受到伤害即解除，连续对同一目标使用，将额外降低成功率" },
  1420: { nativeSkillId: 1420, sectId: "qixing_fangcun", minimumSkillLevel: 130,
    requiredRealm: "ascended", label: "同缚符", targetSide: "enemy", tags: ["control"], maximumTargets: 1, sealSpell: true, mpCost: referenceMpCost(3), mpCostMultiplier: 3, energyCost: 4,
    effect: { kind: "nativeSkill" }, description: "有较高几率令对手在一定回合内无法使用技能，并降低物理防御力，封印成功则自身也进入封印状态。需飞升" },
  1421: { nativeSkillId: 1421, sectId: "qixing_fangcun", minimumSkillLevel: 125,
    requiredRealm: "ascended", label: "灵台清明", targetSide: "ally", tags: ["support"], maximumTargets: 1, actionSpeedMultiplierBps: 11000, mpCost: referenceMpCost(5), mpCostMultiplier: 5, energyCost: 4,
    effect: { kind: "nativeSkill" }, description: "临时提高速度为自己或队友附加反射状态1回合，可将受到的封印效果转移给敌方施法目标。使用后进入“重创”状态2回合，该状态下受到的伤害结果增加20%。需飞升" },
  1508: { nativeSkillId: 1508, sectId: "tianmo_li", minimumSkillLevel: 40,
    label: "潜行术", targetSide: "none", tags: ["support"], maximumTargets: 0, mpCost: referenceMpCost(3.5), mpCostMultiplier: 3.5,
    effect: { kind: "nativeSkill" }, description: "只能在夜间使用，令自己进入潜行状态，潜行状态下可以使用门派技能且受到伤害结果提高20%，使用后潜行状态消失" },
  1527: { nativeSkillId: 1527, sectId: "tianmo_li", minimumSkillLevel: 125,
    requiredRealm: "ascended", label: "瞒天过海", targetSide: "enemy", tags: ["control"], maximumTargets: 1, sealSpell: true, mpCost: referenceMpCost(3.5), mpCostMultiplier: 3.5, energyCost: 5,
    effect: { kind: "nativeSkill" }, description: "一定几率将敌人封印，令其一定回合内无法使用技能，同时令自己进入“瞒天过海”状态2回合，此状态下倒地则会立刻复活同时令自己进入潜行状态，最多复活2次。需飞升" },
  1604: { nativeSkillId: 1604, sectId: "wuming_gu", minimumSkillLevel: 15,
    label: "云隐", targetSide: "enemy", tags: ["physical"], maximumTargets: 1, mpCost: referenceMpCost(2), mpCostMultiplier: 2,
    effect: physical(), description: "物理攻击目标，同时在一定回合内增加自身的躲避率" },
  1607: { nativeSkillId: 1607, sectId: "wuming_gu", minimumSkillLevel: 80,
    label: "斗转星移", targetSide: "enemy", tags: ["physical"], maximumTargets: 1, mpCost: referenceMpCost(2.5), mpCostMultiplier: 2.5, energyCost: 5,
    effect: physical(), description: "物理攻击目标，并且会免疫接下来受到的首次任何攻击或技能，并在接下来2回合获得该技能的使用权（只会获得人物技能、宠物技能、特技），使用复制的伤害技能时，将根据双方攻击力、灵力的最大值来计算伤害，最大值拥有上限，受人物等级影响" },
  1609: { nativeSkillId: 1609, sectId: "wuming_gu", minimumSkillLevel: 125,
    requiredRealm: "ascended", label: "登云之跃", targetSide: "enemy", tags: ["physical"], maximumTargets: 1, actionSpeedMultiplierBps: 18000, mpCost: referenceMpCost(2.5), mpCostMultiplier: 2.5,
    effect: physical(7000, 0), description: "临时提高速度攻击敌人，伤害结果降低30%，令自己进入“灭魂”状态2回合（若击倒目标则回合数+1），该状态下可以无视选中目标的复活、保命、不屈类效果。需飞升" },
  1533: { nativeSkillId: 1533, sectId: "tianmo_li", pathId: "shadow_strike", ...LINGJUE_REQUIREMENTS,
    label: "御毒躯", targetSide: "none", tags: ["support"], maximumTargets: 0, mpCost: referenceMpCost(4), mpCostMultiplier: 4, energyCost: 8,
    effect: { kind: "nativeSkill" }, description: "自身进入御毒状态3回合，受伤时令攻击者中植物毒，被击倒时御毒消失并获得2回合潜行。" },
  1613: { nativeSkillId: 1613, sectId: "wuming_gu", minimumSkillLevel: 60,
    label: "风临", targetSide: "none", tags: ["support"], maximumTargets: 0, mpCost: referenceMpCost(2), mpCostMultiplier: 2,
    effect: { kind: "nativeSkill" }, description: "解除自身所有封印状态，成功解除后可获得2回合“风临”状态，该状态下提高抗封率15%" },
  1712: { nativeSkillId: 1712, sectId: "guigu", minimumSkillLevel: 130,
    requiredRealm: "ascended", label: "星河箭雨", targetSide: "enemy", tags: ["spell"], maximumTargets: 4, targetSelection: "selected-plus-lowest-hp-ratio", mpCost: referenceMpCost(3), mpCostMultiplier: 3, energyCost: 5, element: "water",
    effect: spell(), description: "使用水系法术攻击对方4个目标，优先攻击气血较少的目标。需飞升" },
  1713: { nativeSkillId: 1713, sectId: "guigu", ...LINGJUE_REQUIREMENTS,
    label: "玉枢玄雷", targetSide: "enemy", tags: ["spell"], maximumTargets: 5, targetSelection: "selected-plus-random", mpCost: referenceMpCost(6), mpCostMultiplier: 6, energyCost: 8, element: "thunder",
    effect: spell(), description: "使用雷属性法术攻击5个目标，有一定几率令最多3个目标进入3回合星蚀状态，主目标必定进入。" },
  1714: { nativeSkillId: 1714, sectId: "guigu", minimumSkillLevel: 140,
    requiredRealm: "ascended", label: "雷光戟阵", targetSide: "enemy", tags: ["spell"], maximumTargets: 5, targetSelection: "highest-speed", mpCost: referenceMpCost(6), mpCostMultiplier: 6, energyCost: 7, element: "thunder",
    effect: spell(), description: "使用雷系法术攻击对方5个目标，优先攻击速度较高的目标，无视法术伤害减免和法术伤害免疫。需飞升" },
  1715: { nativeSkillId: 1715, sectId: "guigu", minimumSkillLevel: 55,
    label: "星蔓", targetSide: "enemy", tags: ["spell"], maximumTargets: 1, mpCost: referenceMpCost(2.5), mpCostMultiplier: 2.5, energyCost: 5, element: "wood",
    effect: spell(7000), description: "交换自身和目标的所有正面、负面状态后使用木系法术攻击单个目标，降低30%的伤害结果（交换效果对怪物无效）" },
  1716: { nativeSkillId: 1716, sectId: "guigu", minimumSkillLevel: 75,
    label: "星曜夺灵", targetSide: "enemy", tags: ["spell"], maximumTargets: 2, targetSelection: "selected-plus-random", mpCost: referenceMpCost(2.5), mpCostMultiplier: 2.5, element: "thunder",
    effect: spell(), description: "使用雷系法术攻击两个目标，若击倒的目标为宠物，则目标成为己方援军6回合，主目标必定成为援军，非主目标有较高概率成为援军，最多同时存在一个星曜夺灵的援军" },
  2104: { nativeSkillId: 2104, sectId: "lingxiao_tiangong", minimumSkillLevel: 60,
    label: "天灵护佑", targetSide: "ally", tags: ["support"], maximumTargets: 1, excludesSelf: true, mpCost: referenceMpCost(2), mpCostMultiplier: 2,
    effect: { kind: "nativeSkill" }, description: "战斗中保护指定的队友，并为目标临时增加物理防御力" },
  2209: { nativeSkillId: 2209, sectId: "nanhai_putuo", minimumSkillLevel: 35,
    label: "雷火不入", targetSide: "ally", tags: ["support"], maximumTargets: 4, targetSelection: "selected-plus-random", targetsBySkillLevel: [{ skillLevel: 1, targets: 2 }, { skillLevel: 40, targets: 3 }, { skillLevel: 80, targets: 4 }], mpCost: referenceMpCost(2.5), mpCostMultiplier: 2.5,
    effect: { kind: "nativeSkill" }, description: "为自己或队友附加雷火不入效果（技能40级以上作用3个目标，技能80级以上作用4个目标），受雷系或火系法术攻击时有一定几率不受伤害，并且不会受到物理必杀、法术暴击或暗器暴击" },
  2211: { nativeSkillId: 2211, sectId: "nanhai_putuo", minimumSkillLevel: 35,
    label: "水土不侵", targetSide: "ally", tags: ["support"], maximumTargets: 4, targetSelection: "selected-plus-random", targetsBySkillLevel: [{ skillLevel: 1, targets: 2 }, { skillLevel: 40, targets: 3 }, { skillLevel: 80, targets: 4 }], mpCost: referenceMpCost(2.5), mpCostMultiplier: 2.5,
    effect: { kind: "nativeSkill" }, description: "为自己或队友附加水土不侵效果（技能40级以上作用3个目标，技能80级以上作用4个目标），受水系或土系法术攻击时有一定几率不受伤害，并且不会受到物理必杀、法术暴击或暗器暴击" },
  2216: { nativeSkillId: 2216, sectId: "nanhai_putuo", minimumSkillLevel: 125,
    requiredRealm: "ascended", label: "神怜苍生", targetSide: "ally", tags: ["support"], maximumTargets: 1, targetConditions: ["downed"], mpCost: referenceMpCost(3.5), mpCostMultiplier: 3.5, energyCost: 5,
    effect: revive, description: "复活倒地队友并恢复一定气血和伤势，同时附加“慈渡莲生”状态1回合，该状态下免疫所有法术攻击和法术特技伤害。需飞升" },
  2217: { nativeSkillId: 2217, sectId: "nanhai_putuo", minimumSkillLevel: 130,
    requiredRealm: "ascended", label: "如沐春风", targetSide: "ally", tags: ["support"], maximumTargets: 1, excludesSelf: true, mpCost: referenceMpCost(3), mpCostMultiplier: 3, energyCost: 5,
    effect: { kind: "nativeSkill" }, description: "令队友进入“沐雨”状态4回合，该状态下每回合恢复一定气血和伤势，同时让指定技能恢复1点能量，每回合结束时额外恢复1点能量。需飞升" },
  2222: { nativeSkillId: 2222, sectId: "nanhai_putuo", ...LINGJUE_REQUIREMENTS,
    label: "慈渡莲生", targetSide: "ally", tags: ["support"], maximumTargets: 1, mpCost: referenceMpCost(5), mpCostMultiplier: 5, energyCost: 8,
    effect: { kind: "nativeSkill" }, description: "为队友恢复等于其等级的气血，2回合内免疫法术攻击和法系神技伤害，受到的物理伤害提高20%。" },
  2302: { nativeSkillId: 2302, sectId: "donghai_longgong", minimumSkillLevel: 15,
    label: "龙涎", targetSide: "ally", tags: ["support"], maximumTargets: 1, mpCost: referenceMpCost(2.5), mpCostMultiplier: 2.5,
    effect: { kind: "nativeSkill" }, description: "解除自己或队友所中的毒状态，同时附加”抗毒”状态3回合" },
  2307: { nativeSkillId: 2307, sectId: "donghai_longgong", minimumSkillLevel: 30,
    label: "蛟龙出海", targetSide: "enemy", tags: ["spell"], maximumTargets: 1, mpCost: referenceMpCost(2.2), mpCostMultiplier: 2.2, element: "water",
    effect: spell(7000), description: "使用水系法术攻击单个目标，减少30%的伤害结果，同时在一定回合内增加自己武器攻击力和少量法术攻击力" },
  2308: { nativeSkillId: 2308, sectId: "donghai_longgong", minimumSkillLevel: 20,
    label: "游龙步", targetSide: "enemy", tags: ["spell"], maximumTargets: 1, mpCost: referenceMpCost(2.2), mpCostMultiplier: 2.2, element: "water",
    effect: spell(7000), description: "使用水系法术攻击单个目标，减少30%的伤害结果，同时在一定回合内增加自身的躲避率" },
  2315: { nativeSkillId: 2315, sectId: "donghai_longgong", minimumSkillLevel: 125,
    requiredRealm: "ascended", label: "飞龙镇海", targetSide: "enemy", tags: ["spell"], maximumTargets: 1, mpCost: referenceMpCost(2.6), mpCostMultiplier: 2.6, energyCost: 6, element: "water",
    effect: { kind: "damage", damageKind: "magic", basePower: 320, defenseIgnoreBps: 3000 }, description: "使用水系法术忽视目标30%灵力进行攻击，攻击后自身获得“飞龙镇海”状态4回合，该状态下使用门派法术攻击时可忽视所有目标一定灵力，但自身物理躲避率降低。需飞升" },
  2316: { nativeSkillId: 2316, sectId: "donghai_longgong", minimumSkillLevel: 130,
    requiredRealm: "ascended", label: "龙行八荒", targetSide: "enemy", tags: ["spell"], maximumTargets: 1, mpCost: referenceMpCost(3), mpCostMultiplier: 3, energyCost: 6, element: "fire",
    effect: spell(), description: "使用火系法术随机攻击敌方八次。需飞升" },
  2317: { nativeSkillId: 2317, sectId: "donghai_longgong", minimumSkillLevel: 140,
    requiredRealm: "ascended", label: "潮浪之漩", targetSide: "enemy", tags: ["spell"], maximumTargets: 5, targetSelection: "selected-plus-random", mpCost: referenceMpCost(6), mpCostMultiplier: 6, energyCost: 6, element: "water",
    effect: spell(), description: "使用水系法术攻击对方5个目标，选中的目标必定进入“潮漩”状态，速度减少20%，其余目标有50%几率进入。需飞升" },
  2514: { nativeSkillId: 2514, sectId: "lingxiao_tiangong", minimumSkillLevel: 125,
    requiredRealm: "ascended", label: "哮天犬", targetSide: "none", tags: ["support"], maximumTargets: 0, mpCost: referenceMpCost(3), mpCostMultiplier: 3, energyCost: 5,
    effect: { kind: "nativeSkill" }, description: "召唤哮天犬参与战斗，哮天犬会优先攻击处于隐身、潜行状态下的目标，并有较高几率将其隐身、潜行状态吞噬。需飞升" },
  2516: { nativeSkillId: 2516, sectId: "lingxiao_tiangong", minimumSkillLevel: 130,
    requiredRealm: "ascended", label: "夺命斩", targetSide: "enemy", tags: ["physical"], maximumTargets: 1, mpCost: referenceMpCost(3), mpCostMultiplier: 3, energyCost: 5,
    effect: physical(), description: "物理攻击敌人，若对手因此倒地，则进入“断魂”状态3回合，该状态下无法被复活。需飞升" },
  3104: { nativeSkillId: 3104, sectId: "wanshou_ling", minimumSkillLevel: 15,
    label: "兽威", targetSide: "enemy", tags: ["control"], maximumTargets: 1, sealSpell: true, mpCost: referenceMpCost(2), mpCostMultiplier: 2,
    effect: { kind: "nativeSkill" }, description: "有几率令怪物或宠物一定回合内无法使用技能和物理攻击，对玩家无效" },
  3107: { nativeSkillId: 3107, sectId: "wanshou_ling", minimumSkillLevel: 60,
    label: "聚灵术", targetSide: "enemy", tags: ["physical"], maximumTargets: 1, mpCost: referenceMpCost(2.5), mpCostMultiplier: 2.5,
    effect: physical(7000, 0), description: "攻击目标，伤害结果降低30%，同时在一定回合内临时提高自身灵力" },
  3113: { nativeSkillId: 3113, sectId: "wanshou_ling", minimumSkillLevel: 1,
    label: "狂爪", targetSide: "enemy", tags: ["physical"], maximumTargets: 3, targetSelection: "selected-plus-random", targetsBySkillLevel: [{ skillLevel: 1, targets: 2 }, { skillLevel: 30, targets: 3 }], mpCost: referenceMpCost(2), mpCostMultiplier: 2,
    effect: physical(8500, 0), description: "物理攻击对方多个目标（造成的伤害结果降低），技能30级以上作用3个目标" },
  3114: { nativeSkillId: 3114, sectId: "wanshou_ling", minimumSkillLevel: 130,
    requiredRealm: "ascended", label: "万兽统领", targetSide: "enemy", tags: ["physical"], maximumTargets: 1, requiresStatus: "beastForm", mpCost: referenceMpCost(4), mpCostMultiplier: 4, energyCost: 4,
    effect: physical(), description: "兽神附体后使用，攻击对方单个目标同时命令己方力量点最高的宠物跟随攻击1次，同时提高兽神附体状态2回合，拥有主动技能的宠物有几率使用随机主动技能。需飞升" },
  3209: { nativeSkillId: 3209, sectId: "mowang_shan", minimumSkillLevel: 35,
    label: "蓄势待发", targetSide: "enemy", tags: ["spell"], maximumTargets: 2, targetSelection: "selected-plus-random", mpCost: referenceMpCost(3), mpCostMultiplier: 3, element: "fire",
    effect: spell(), description: "使用后第一回合物理攻击躲避率提升10%，第二回合临时提高伤害结果和速度以火系法术攻击2个目标" },
  3215: { nativeSkillId: 3215, sectId: "mowang_shan", minimumSkillLevel: 125,
    requiredRealm: "ascended", label: "魔神附体", targetSide: "enemy", tags: ["spell"], maximumTargets: 1, mpCost: referenceMpCost(5), mpCostMultiplier: 5, energyCost: 6, element: "fire",
    effect: spell(), description: "使用火系法术攻击目标，同时使自己进入“魔神附体”状态4回合，该状态下使用门派法术对敌方造成的攻击不会增加愤怒值，同时增加伤害结果与暴击率，但自身受到伤害结果和被封印成功率提高（与“元神怒意”状态会相互顶替）。需飞升" },
  3216: { nativeSkillId: 3216, sectId: "mowang_shan", minimumSkillLevel: 140,
    requiredRealm: "ascended", label: "焚世魔焰", targetSide: "enemy", tags: ["spell"], maximumTargets: 4, targetSelection: "selected-plus-random", mpCost: referenceMpCost(6), mpCostMultiplier: 6, energyCost: 8, element: "fire",
    effect: spell(), description: "使用火属性法术攻击4个目标，同时使自身一定回合内附加“魔心”状态，该状态下法术属性转换为无属性且失去星穹的闪避效果。需飞升" },
  3310: { nativeSkillId: 3310, sectId: "youming_difu", minimumSkillLevel: 30,
    label: "鬼隐术", targetSide: "ally", tags: ["support"], maximumTargets: 1, mpCost: referenceMpCost(3), mpCostMultiplier: 3,
    effect: { kind: "nativeSkill" }, description: "只能在白天使用，隐藏自己或队友的身形，隐身状态下不能使用技能" },
  3322: { nativeSkillId: 3322, sectId: "youming_difu", minimumSkillLevel: 1,
    label: "星穹·通灵", targetSide: "none", tags: ["support"], maximumTargets: 0, mpCost: referenceMpCost(3), mpCostMultiplier: 3,
    effect: {kind:"summon",summonId:"underworldCompanions",label:"牛头马面"}, description: "70级以下随机召唤牵魂牛头或拘魂马面，70级及以上同时召唤两者。" },
  3402: { nativeSkillId: 3402, sectId: "pansi_ling", minimumSkillLevel: 35,
    label: "迷魂", targetSide: "enemy", tags: ["control"], maximumTargets: 1, mpCost: referenceMpCost(1.5), mpCostMultiplier: 1.5,
    effect: { kind: "nativeSkill" }, description: "有几率吸取对方的魔法值来补充自己的魔法值" },
  3407: { nativeSkillId: 3407, sectId: "pansi_ling", minimumSkillLevel: 35,
    label: "封心靡音", targetSide: "enemy", tags: ["control"], maximumTargets: 1, sealSpell: true, mpCost: referenceMpCost(3.5), mpCostMultiplier: 3.5, energyCost: 4,
    effect: { kind: "nativeSkill" }, description: "有几率对目标造成固定伤害并令其一定回合内无法使用技能、物理攻击，同时无法接受除灵心丸之外的物品，该状态会在目标倒地时消失" },
  3408: { nativeSkillId: 3408, sectId: "pansi_ling", minimumSkillLevel: 18,
    label: "天蚕茧", targetSide: "none", tags: ["support"], maximumTargets: 0, mpCost: referenceMpCost(2), mpCostMultiplier: 2,
    effect: { kind: "nativeSkill" }, description: "一定回合内增加自身的物理防御力并且抗封几率提高" },
  // Without the star-sky node, Awaken only helps living allies; knocked-out targets are allowed by the star-sky node at resolution.
  3409: { nativeSkillId: 3409, sectId: "pansi_ling", minimumSkillLevel: 20,
    label: "唤醒", targetSide: "ally", tags: ["support"], maximumTargets: 1, targetConditions: ["active", "downed"], actionSpeedMultiplierBps: 13000, mpCost: referenceMpCost(2.5), mpCostMultiplier: 2.5,
    effect: { kind: "soulFormula", formula: "set-wake-tiangong" }, description: "以较高的出手速率解除凌霄天宫封印技能的影响" },
  // 01343 gives target counts only for levels 70/105/140; 2 targets at levels 60-69 and 3 rounds each for Yiluan and Tongzui are WEGO settings.
  3414: { nativeSkillId: 3414, sectId: "pansi_ling", minimumSkillLevel: 60,
    label: "意乱", targetSide: "enemy", tags: ["control"], maximumTargets: 5, targetSelection: "selected-plus-random",
    targetsBySkillLevel: [{ skillLevel: 60, targets: 2 }, { skillLevel: 70, targets: 3 }, { skillLevel: 105, targets: 4 }, { skillLevel: 140, targets: 5 }],
    mpCost: referenceMpCost(3.5), mpCostMultiplier: 3.5,
    effect: { kind: "nativeSkill" }, description: "令对手一定回合内接受治疗恢复效果降低；技能70级以上作用3个目标、105级以上4个、140级以上5个" },
  3417: { nativeSkillId: 3417, sectId: "pansi_ling", minimumSkillLevel: 130,
    requiredRealm: "ascended", label: "与君同醉", targetSide: "enemy", tags: ["control"], maximumTargets: 2, targetSelection: "selected-plus-random", mpCost: referenceMpCost(3.5), mpCostMultiplier: 3.5,
    effect: { kind: "nativeSkill" }, description: "对两个目标施加“同醉”状态，除选中的目标外优先作用于玩家。目标增加愤怒时，施法者将获得等量的愤怒。需飞升" },
  3418: { nativeSkillId: 3418, sectId: "pansi_ling", minimumSkillLevel: 125,
    requiredRealm: "ascended", label: "冷若冰霜", targetSide: "ally", tags: ["support"], maximumTargets: 1, actionSpeedMultiplierBps: 11000, mpCost: referenceMpCost(2), mpCostMultiplier: 2,
    effect: { kind: "nativeSkill" }, description: "临时提高速度，对自己或队友使用，本回合免疫封印并解除目标的减速效果，该状态下被攻击时会使对方在一定回合内降低速度。需飞升" },
  3419: { nativeSkillId: 3419, sectId: "pansi_ling", minimumSkillLevel: 140,
    requiredRealm: "ascended", label: "情毒绕魂", targetSide: "enemy", tags: ["control"], maximumTargets: 1, sealSpell: true, mpCost: referenceMpCost(4), mpCostMultiplier: 4, energyCost: 7,
    effect: { kind: "nativeSkill" }, description: "令目标进入动物毒状态一定回合，同时有较高几率令其一定回合内无法使用技能、物理攻击。需飞升" },
  3420: { nativeSkillId: 3420, sectId: "pansi_ling", ...LINGJUE_REQUIREMENTS,
    label: "绝情迷阵", targetSide: "none", tags: ["control"], maximumTargets: 0, mpCost: referenceMpCost(6), mpCostMultiplier: 6, energyCost: 9,
    effect: { kind: "nativeSkill" }, description: "开启3回合领域，敌方接受技能、药物或神技治疗后获得3回合意乱。开启当回合敌方受疗降低30%，不可被其他领域替换，施法者倒地时领域结束。" },
  // The native text gives no MP, energy or duration: like the other moon curses, 2.5x MP, 4 energy and 2 rounds, all WEGO settings.
  3602: { nativeSkillId: 3602, sectId: "lingyue", minimumSkillLevel: 130,
    requiredRealm: "ascended", label: "月咒乘风", targetSide: "ally", tags: ["support"], maximumTargets: 1, mpCost: referenceMpCost(2.5), mpCostMultiplier: 2.5, energyCost: 4,
    effect: { kind: "status", statusId: "lingyueMoonWind", remainingRounds: 2 }, description: "古巫状态下才可使用，对自己或队友使用，令其2回合内使用能量法术时不消耗使用次数。需飞升" },
  3612: { nativeSkillId: 3612, sectId: "lingyue", minimumSkillLevel: 125,
    requiredRealm: "ascended", label: "枯木逢春", targetSide: "ally", tags: ["support"], maximumTargets: 1, targetConditions: ["downed"], mpCost: referenceMpCost(4), mpCostMultiplier: 4, energyCost: 5,
    effect: revive, description: "复活已经倒地的队友，并恢复一定气血、伤势和40点愤怒。需飞升" },
  3614: { nativeSkillId: 3614, sectId: "lingyue", minimumSkillLevel: 140,
    requiredRealm: "ascended", label: "月盈巫峡", targetSide: "none", tags: ["support"], maximumTargets: 0, mpCost: referenceMpCost(6), mpCostMultiplier: 6, energyCost: 8,
    effect: { kind: "nativeSkill" }, description: "场上创造一个持续3回合的领域，领域存在期间己方攻击忽视目标10%防御力和法术防御力，领域开启当回合己方免疫一切异常状态，领域施放者退场或倒地，直接结束领域效果，领域开启当回合无法被其他领域顶替。需飞升" },
  3615: { nativeSkillId: 3615, sectId: "lingyue", ...LINGJUE_REQUIREMENTS,
    label: "月咒真武", targetSide: "none", tags: ["support"], maximumTargets: 0, mpCost: referenceMpCost(6), mpCostMultiplier: 6, rageCost: 70,
    effect: { kind: "nativeSkill" }, description: "古巫状态下才可使用，解除己方所有队友的异常状态，并使其进入月咒奇袭状态2回合。" },
};

export function schoolMoves(sectId: SectId, pathId: string): SectSkillDefinition[] {
  return Object.values(moves).filter(move => move.sectId === sectId && (!move.pathId || move.pathId === pathId) && (move.nativeSkillId !== 3322 || pathId === "spirit_link")).map(move => ({
    ...move, id: `sect_${sectId}_${pathId}_${move.nativeSkillId}`, sectId, pathId,
  }));
}

type StarMove = Omit<Move, "mpCost" | "description"> & {
  sectId: SectId; pathId: string; energyCost: number; description: string;
  /** Other star-sky skillIds that grant the same skill. */
  alsoGrantedBy?: readonly number[];
};
/** Active skills granted by star-sky nodes, keyed by star-sky skillId; resolution branches on the same id in round/native-moves.ts. The native text gives no MP cost, so it is 0. */
const starMoves: Record<number, StarMove> = {
  11112: { sectId: "wuliang", pathId: "benediction", label: "金刚一怒", targetSide: "none", tags: ["support"], maximumTargets: 0, energyCost: 8,
    effect: { kind: "nativeSkill" }, description: "强化己方所有目标身上的伽蓝战气（物理暴击率和物理伤害结果各20%）和罗汉金身（减免20%物理伤害结果），持续回合最多5回合，强化后无法被驱散" },
  9531: { sectId: "youming_difu", pathId: "nether_king", label: "忘川鬼风", targetSide: "none", tags: ["support"], maximumTargets: 0, energyCost: 8,
    effect: { kind: "nativeSkill" }, description: "为己方宠物附加高级鬼魂术4回合；已有鬼魂效果的宠物改为恢复30%气血，可复活倒地的鬼魂宠物" },
  9548: { sectId: "youming_difu", pathId: "spirit_link", label: "冥府生息", targetSide: "none", tags: ["support"], maximumTargets: 0, energyCost: 8,
    effect: { kind: "nativeSkill" }, description: "为敌方宠物附加高级鬼魂术1回合，为己方宠物附加驱鬼1回合" },
  8733: { sectId: "qixing_fangcun", pathId: "curse_script", label: "雷法正道", targetSide: "none", tags: ["support"], maximumTargets: 0, energyCost: 8,
    effect: { kind: "nativeSkill" }, description: "获得3回合雷法正道：神霄雷法攻击场上所有带符印的目标，有50%几率使自己附加的符印持续回合+1；期间击倒过目标，则下次雷法正道持续回合+1（最高6回合），延长符印的几率+10%" },
  11482: { sectId: "lingxiao_tiangong", pathId: "wind_lightning", label: "天罡法障", targetSide: "enemy", tags: ["spell"], maximumTargets: 1, energyCost: 8, element: "thunder",
    effect: spell(), description: "使用雷系法术攻击单个目标，自身进入星穹·天罡法障5回合：灵力提高，疾风雷溅射2个目标，造成100%伤害" },
  9024: { sectId: "nanhai_putuo", pathId: "compassion", label: "和风拂尘", targetSide: "none", tags: ["support"], maximumTargets: 0, energyCost: 9,
    effect: { kind: "nativeSkill" }, description: "清除己方所有目标（包括倒地）的断魂、驱逐状态" },
  9126: { sectId: "donghai_longgong", pathId: "deep_current", label: "飞龙镇海", targetSide: "enemy", tags: ["spell"], maximumTargets: 1, energyCost: 7, element: "water",
    effect: { kind: "damage", damageKind: "magic", basePower: 320, defenseIgnoreBps: 3_000 }, description: "使用水系法术忽视目标30%灵力进行攻击，扣除伤害结果70%的魔法并使其进入龙威震慑；攻击后自身获得星穹·飞龙镇海4回合：疾风骤雨伤害提高10%，攻击龙威震慑目标时忽视其30%灵力" },
  9129: { sectId: "donghai_longgong", pathId: "tidal_wave", label: "潜龙闹海", targetSide: "enemy", tags: ["spell"], maximumTargets: 5, energyCost: 8, element: "water", targetSelection: "selected-plus-random",
    effect: spell(), description: "使用疾风骤雨并增加伤害结果攻击敌方5个目标，令场上进入潜龙闹海领域：己方龙宫触发星穹之力的几率翻倍" },
  9216: { sectId: "zhenyuan_wuzhuang", pathId: "sword_intent", label: "逍遥剑意", targetSide: "enemy", tags: ["physical"], maximumTargets: 5, energyCost: 8, targetSelection: "selected-plus-random",
    effect: physical(10_000, 0), description: "使用天罡剑气攻击敌方5个目标；自身生生不息时伤害结果增加40%，且有50%几率忽视目标30%伤害减免；己方其他每个生生不息使伤害结果再增加20%，且有50%几率忽视目标15%×数量的伤害减免" },
  // Qiankun's Sixiang Tonggui targets allies; Jianyi Chixiao III grants the enemy-target version, with cost and learn level taken from the original skill.
  11717: { sectId: "zhenyuan_wuzhuang", pathId: "sword_intent", label: "四象同归", targetSide: "enemy", tags: ["physical"], maximumTargets: 1,
    minimumSkillLevel: 130, mpCostMultiplier: 3.5, energyCost: 4,
    effect: { kind: "sequence", effects: [physical(15_000), { kind: "statusTransfer", mode: "negativeToTarget" }] },
    description: "对敌方目标造成150%物理伤害，并将自身异常状态全部转移给目标" },
  // Both wind_guard nodes require Yunlong Sanxian, but WEGO only gives that skill to duocui; it is granted when the node is learned, with the same parameters as duocui.
  9724: { sectId: "wuming_gu", pathId: "wind_guard", label: "云龙三现", targetSide: "enemy", tags: ["physical"], maximumTargets: 1,
    minimumSkillLevel: 130, mpCostMultiplier: 2.5, energyCost: 5, alsoGrantedBy: [9725],
    effect: { kind: "soulFormula", formula: "wuming-cloud-triple" }, description: "连续发动三次物理攻击，除选中目标外优先攻击敌方宠物。" },
};

export const starMoveAbilities: Record<string, AbilityDefinition> = Object.fromEntries(Object.entries(starMoves).map(([skillId, move]) => {
  const id = `star_${move.pathId}_${skillId}`;
  const { alsoGrantedBy: _alsoGrantedBy, ...definition } = move;
  return [id, { ...definition, id, mpCost: 0, nativeSkillId: Number(skillId), starTalentSkillId: Number(skillId) }];
}));

/** Active skills from star-sky nodes the character has lit. */
export function starMoveIdsFor(sectId: string | undefined, pathId: string | undefined, learned: (skillId: number) => boolean): string[] {
  return Object.values(starMoveAbilities)
    .filter(move => move.sectId === sectId && move.pathId === pathId
      && [move.starTalentSkillId!, ...(starMoves[move.starTalentSkillId!].alsoGrantedBy ?? [])].some(learned)).map(move => move.id);
}

export const specialMoves: Record<string, AbilityDefinition> = {
  ...starMoveAbilities,
  ...Object.fromEntries(Object.values(moves).filter(move => !move.sectId).map(move => {
    const id = "nascent_" + move.nativeSkillId;
    return [id, { ...move, id }];
  })),
  ...treasureMoves,
};

export function unavailableNative(actor: UnitState, ability: AbilityDefinition, round: number, night: boolean, mode: "pve"|"pvp") {
  const n = ability.nativeSkillId;
  const data = actor.starTalentBattle;
  if (n === 518) return mode === "pvp" && (data?.soulReturns ?? 0) >= 10;
  if (n === 1508) return !night;
  if (n === 3310) return night;
  if (n === 3602 || n === 3615) return (data?.lingyue?.guwuUntilRound ?? 0) < round;
  return n && n >= 29000 ? unavailableTreasure(actor, ability, round) : false;
}

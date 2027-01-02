import { schoolMoves } from "./native-moves";
import { referenceMpCost, LINGJUE_REQUIREMENTS } from "./skill-level";
import type {
  AbilityDefinition,
  AbilityEffect,
  AbilityId,
  AbilityTag,
  SpellElement,
  StatusInstance,
  TargetCondition,
  TargetSide,
  UnitState,
} from "./types";

export type { SectId, SectRole } from "./sect-ids";
import type { SectId, SectRole } from "./sect-ids";

export interface SectSkillDefinition extends AbilityDefinition {
  id: AbilityId;
  sectId: SectId;
  pathId: string;
  description: string;
}

export interface SectPathDefinition {
  id: string;
  name: string;
  nameEn: string;
  role: SectRole;
  summary: string;
  summaryEn: string;
  abilities: SectSkillDefinition[];
  abilityIds: AbilityId[];
}

/** A hero without a sect has only basic commands, and stats use physical growth. */
export const UNAFFILIATED_PATH: SectPathDefinition = {
  id: "", name: "未拜师", nameEn: "", role: "physical", summary: "十五级后前往门派导师处拜师。", summaryEn: "",
  abilities: [], abilityIds: [],
};

export interface SectDefinition {
  id: SectId;
  name: string;
  referenceName: string;
  nameEn: string;
  role: SectRole;
  roleLabel: string;
  roleLabelEn: string;
  summary: string;
  summaryEn: string;
  combatProfile?: {
    /** Ratio of own HP restored after a sect skill deals actual damage. */
    damageRecoveryBps?: number;
    /** Passive Dragon Abyss (longyuan) enhancement of the East Sea Dragon Palace: only while Dragon Abyss is active, adds temporary magic attack to sect group spells. */
    dragonAbyssEnhancementBps?: number;
    /** Qixing Tianshi seal hit bonus for this cast when no enemy is sealed. */
    sealChanceBonusWhenNoEnemySealedBps?: number;
    /** Damage result boost of thunder sect spells on the Qixing Zhouhun path. */
    qixingCurseDamageBonusBps?: number;
    /** Damage result bonus per own abnormal status on the Sword Intent (jianyi) path. */
    swordIntentAbnormalDamagePerStatusBps?: number;
    /** Healing bonus of the Qiankun path on targets with lifeBreath. */
    lifeBreathHealingBonusBps?: number;
    /** Damage result bonus of Tianmo Ambush (anxi) sect attacks while stealthed. */
    tianmoStealthDamageBonusBps?: number;
    magicCriticalChanceBps?: number;
  };
  paths: SectPathDefinition[];
}

type SkillShape =
  | "singlePhysical"
  | "doublePhysical"
  | "areaPhysical"
  | "singleMagic"
  | "areaMagic"
  | "singleHeal"
  | "groupHeal"
  | "attackBuff"
  | "attackDebuff"
  | "speedBuff"
  | "seal"
  | "slow"
  | "poison"
  | "ghostBane";

interface SkillSpec {
  key: string;
  label: string;
  minimumSkillLevel?: number;
  requiresLingjue?: true;
  shape: SkillShape;
  /** MP cost multiplier: MP cost = skill level x multiplier. */
  mpMultiplier?: number;
  /** Sect energy required; the generic resolver handles resolution. */
  energyCost?: number;
  /** Element of the four-element spells; targets may absorb by element. */
  element?: SpellElement;
  rageCost?: number;
  maximumTargets?: number;
  targetsBySkillLevel?: AbilityDefinition["targetsBySkillLevel"];
  targetsBySkillLevelVsSystemOnly?: boolean;
  targetsBySkillLevelVsPveOnly?: boolean;
  minimumTargets?: number;
  randomTargetCount?: {
    minimum: number;
    maximum: number;
  };
  targetSide?: TargetSide;
  /** Ranged physical skills do not trigger melee-only summon counters. */
  physicalRange?: AbilityDefinition["physicalRange"];
  /** Used when the native text requires choosing only other teammates. */
  excludesSelf?: AbilityDefinition["excludesSelf"];
  targetSelection?: AbilityDefinition["targetSelection"];
  targetKind?: AbilityDefinition["targetKind"];
  canTargetHidden?: boolean;
  targetConditions?: TargetCondition[];
  requiresStatus?: StatusInstance["statusId"];
  consumesStatus?: StatusInstance["statusId"];
  /** When the required status is missing, first enter the minimal charge lifecycle this skill declares. */
  prepareIfMissingStatus?: boolean;
  /** When the required status is missing, cast this skill of the same path instead this round. */
  missingStatusFallbackKey?: string;
  minimumHpBps?: number;
  maximumHpBps?: number;
  /** Action speed multiplier applied only when this skill is used. */
  actionSpeedMultiplierBps?: number;
  effect?: AbilityEffect;
  defenseIgnoreBps?: number;
  healingPowerBps?: number;
  additionalTargetCount?: number;
  ignoresGroupAttackRule?: boolean;
  damageDelivery?: AbilityDefinition["damageDelivery"];
  description?: string;
  tags?: AbilityTag[];
}

interface PathSpec {
  id: string;
  name: string;
  nameEn: string;
  role: SectRole;
  summary: string;
  summaryEn: string;
  skills: SkillSpec[];
}

interface SectSpec {
  id: SectId;
  name: string;
  nameEn: string;
  role: SectRole;
  roleLabel: string;
  roleLabelEn: string;
  summary: string;
  summaryEn: string;
  combatProfile?: SectDefinition["combatProfile"];
  paths: PathSpec[];
}

interface ShapeConfig {
  tags: AbilityTag[];
  mpMultiplier: number;
  targetSide: TargetSide;
  maximumTargets: number;
  description: string;
}

const shapeConfigs: Record<SkillShape, ShapeConfig> = {
  singlePhysical: {
    tags: ["physical"],
    mpMultiplier: 0,
    targetSide: "enemy",
    maximumTargets: 1,
    description: "对单个敌方单位造成物理伤害。",
  },
  doublePhysical: {
    tags: ["physical"],
    mpMultiplier: 1,
    targetSide: "enemy",
    maximumTargets: 2,
    description: "对最多两个敌方单位造成物理伤害。",
  },
  areaPhysical: {
    tags: ["physical"],
    mpMultiplier: 1.5,
    targetSide: "enemy",
    maximumTargets: 3,
    description: "对最多三个敌方单位造成物理伤害。",
  },
  singleMagic: {
    tags: ["spell"],
    mpMultiplier: 1.5,
    targetSide: "enemy",
    maximumTargets: 1,
    description: "对单个敌方单位造成法术伤害。",
  },
  areaMagic: {
    tags: ["spell"],
    mpMultiplier: 2.5,
    targetSide: "enemy",
    maximumTargets: 3,
    description: "对最多三个敌方单位造成法术伤害。",
  },
  singleHeal: {
    tags: ["support"],
    mpMultiplier: 2,
    targetSide: "ally",
    maximumTargets: 1,
    description: "恢复一名己方单位的气血，可选择自己。",
  },
  groupHeal: {
    tags: ["support"],
    mpMultiplier: 3,
    targetSide: "ally",
    maximumTargets: 3,
    description: "恢复最多三名己方单位的气血。",
  },
  attackBuff: {
    tags: ["support"],
    mpMultiplier: 1.5,
    targetSide: "ally",
    maximumTargets: 1,
    description: "提高一名己方单位的物理和法术攻击。",
  },
  attackDebuff: {
    tags: ["control"],
    mpMultiplier: 1.5,
    targetSide: "enemy",
    maximumTargets: 1,
    description: "降低一个敌方单位的物理和法术攻击。",
  },
  speedBuff: {
    tags: ["support"],
    mpMultiplier: 1.5,
    targetSide: "ally",
    maximumTargets: 1,
    description: "提高一名己方单位的速度，可选择自己。",
  },
  seal: {
    tags: ["control"],
    mpMultiplier: 1.5,
    targetSide: "enemy",
    maximumTargets: 1,
    description: "封印一个敌方单位的法术行动。",
  },
  slow: {
    tags: ["control"],
    mpMultiplier: 1.5,
    targetSide: "enemy",
    maximumTargets: 1,
    description: "降低一个敌方单位的速度。",
  },
  poison: {
    tags: ["spell", "control"],
    mpMultiplier: 1.5,
    targetSide: "enemy",
    maximumTargets: 1,
    description: "使一个敌方单位中毒，回合末持续受伤。",
  },
  ghostBane: {
    tags: ["physical"],
    mpMultiplier: 0,
    targetSide: "enemy",
    maximumTargets: 1,
    description: "对敌方单位造成物理伤害，并克制鬼魂召唤兽。",
  },
};

function buildAbility(sectId: SectId, pathId: string, spec: SkillSpec): SectSkillDefinition {
  const config = shapeConfigs[spec.shape];
  const mpMultiplier = spec.mpMultiplier ?? config.mpMultiplier;
  const id = `sect_${sectId}_${pathId}_${spec.key}`;
  if (spec.effect === undefined) {
    throw new Error(`门派技能 ${id} 必须明确定义战斗效果。`);
  }
  const baseEffect = spec.effect;
  const effectWithHealing = spec.healingPowerBps === undefined
    ? baseEffect
    : addHealingPower(baseEffect, spec.healingPowerBps);
  const effect = spec.defenseIgnoreBps === undefined
    ? effectWithHealing
    : addDefenseIgnore(effectWithHealing, spec.defenseIgnoreBps);
  return {
    id,
    label: spec.label,
    description: spec.description ?? config.description,
    sectId,
    pathId,
    tags: [...(spec.tags ?? config.tags), ...(sectId === "tianmo_li" && spec.key === "thousand_needles" ? ["hidden-weapon" as const] : [])],
    ...(spec.shape === "seal" ? { sealSpell: true } : {}),
    mpCost: referenceMpCost(mpMultiplier),
    ...(spec.requiresLingjue && LINGJUE_REQUIREMENTS),
    ...(spec.minimumSkillLevel === undefined ? {} : { minimumSkillLevel: spec.minimumSkillLevel }),
    ...(mpMultiplier > 0 ? { mpCostMultiplier: mpMultiplier } : {}),
    ...(spec.energyCost === undefined ? {} : { energyCost: spec.energyCost }),
    ...(spec.element === undefined ? {} : { element: spec.element }),
    ...(spec.rageCost === undefined ? {} : { rageCost: spec.rageCost }),
    targetSide: spec.targetSide ?? config.targetSide,
    ...(spec.excludesSelf === undefined ? {} : { excludesSelf: spec.excludesSelf }),
    ...(spec.physicalRange === undefined ? {} : { physicalRange: spec.physicalRange }),
    ...(spec.targetSelection === undefined ? {} : { targetSelection: spec.targetSelection }),
    ...(spec.targetKind === undefined ? {} : { targetKind: spec.targetKind }),
    ...(spec.canTargetHidden ? { canTargetHidden: true } : {}),
    maximumTargets: spec.maximumTargets ?? config.maximumTargets,
    ...(spec.targetsBySkillLevel === undefined ? {} : { targetsBySkillLevel: spec.targetsBySkillLevel }),
    ...(spec.targetsBySkillLevelVsSystemOnly ? { targetsBySkillLevelVsSystemOnly: true } : {}),
    ...(spec.targetsBySkillLevelVsPveOnly ? { targetsBySkillLevelVsPveOnly: true } : {}),
    ...(spec.minimumTargets === undefined ? {} : { minimumTargets: spec.minimumTargets }),
    ...(spec.randomTargetCount === undefined ? {} : { randomTargetCount: { ...spec.randomTargetCount } }),
    ...(spec.additionalTargetCount === undefined ? {} : { additionalTargetCount: spec.additionalTargetCount }),
    ...(spec.ignoresGroupAttackRule === true ? { ignoresGroupAttackRule: true } : {}),
    ...(spec.damageDelivery === undefined ? {} : { damageDelivery: spec.damageDelivery }),
    ...(spec.targetConditions === undefined ? {} : { targetConditions: [...spec.targetConditions] }),
    ...(spec.requiresStatus === undefined ? {} : { requiresStatus: spec.requiresStatus }),
    ...(spec.consumesStatus === undefined ? {} : { consumesStatus: spec.consumesStatus }),
    ...(spec.prepareIfMissingStatus === undefined ? {} : { prepareIfMissingStatus: spec.prepareIfMissingStatus }),
    ...(spec.missingStatusFallbackKey === undefined ? {} : { missingStatusFallbackAbilityId: `sect_${sectId}_${pathId}_${spec.missingStatusFallbackKey}` }),
    ...(spec.minimumHpBps === undefined ? {} : { minimumHpBps: spec.minimumHpBps }),
    ...(spec.maximumHpBps === undefined ? {} : { maximumHpBps: spec.maximumHpBps }),
    ...(spec.actionSpeedMultiplierBps === undefined
      ? {}
      : { actionSpeedMultiplierBps: spec.actionSpeedMultiplierBps }),
    effect,
  };
}

function addDefenseIgnore(effect: AbilityEffect | undefined, defenseIgnoreBps: number): AbilityEffect | undefined {
  if (!effect) {
    return effect;
  }
  switch (effect.kind) {
    case "damage":
      return { ...effect, defenseIgnoreBps };
    case "multiDamage":
      return { ...effect, defenseIgnoreBps };
    case "sequence":
      return {
        ...effect,
        effects: effect.effects.map((nestedEffect) => addDefenseIgnore(nestedEffect, defenseIgnoreBps) ?? nestedEffect),
      };
    default:
      return effect;
  }
}

function addHealingPower(effect: AbilityEffect | undefined, healingPowerBps: number): AbilityEffect | undefined {
  if (!effect) {
    return effect;
  }
  switch (effect.kind) {
    case "heal":
      return { ...effect, healingPowerBps };
    case "sequence":
      return {
        ...effect,
        effects: effect.effects.map((nestedEffect) => addHealingPower(nestedEffect, healingPowerBps) ?? nestedEffect),
      };
    default:
      return effect;
  }
}

// 01398 only restricts the path-specific variants. These four are shared by their entire school.
const sharedLingjue: Partial<Record<SectId, SkillSpec>> = {
  wanshou_ling: {
    mpMultiplier: 6, requiresLingjue: true, energyCost: 8,
    key: "beast_dominion",
    label: "无尽统驭",
    damageDelivery: "sequential",
    shape: "areaPhysical",
    maximumTargets: 6,
    ignoresGroupAttackRule: true,
    requiresStatus: "beastForm",
    effect: {
      kind: "damage",
      damageKind: "physical",
      basePower: 200,
      damageTags: ["summon-bane"],
    },
    description: "兽神附体后攻击最多六个敌方单位；本技能的六目标上限不受其他群攻目标规则影响，并享受飞击的星级加成。",
  },
  donghai_longgong: {
    requiresLingjue: true,
    key: "tide_dragon",
    label: "水龙涤",
    element: "water",
    shape: "areaMagic",
    mpMultiplier: 6,
    energyCost: 9,
    maximumTargets: 7,
    defenseIgnoreBps: 1_500,
    effect: {
      kind: "damage",
      damageKind: "magic",
      basePower: 300,
      primaryTargetBonusBps: 2_000,
      defenseIgnoreBps: 1_500,
    },
    description: "消耗9点能量，以水系法术攻击最多七个敌方单位，主目标伤害结果提高。",
  },
  wuming_gu: {
    mpMultiplier: 6, requiresLingjue: true,
    key: "finishing_wind", physicalRange: "ranged", label: "魂飞斩", shape: "areaPhysical", energyCost: 8, maximumTargets: 4,
    effect: { kind: "soulFormula", formula: "wuming-soul-slash" },
    description: "物理攻击四个敌人，主目标随机驱散一个正面或负面状态，其余状态有50%概率驱散；击倒目标后自身获得等同击倒人数的灭魂回合。",
  },
  youming_difu: {
    mpMultiplier: 5, requiresLingjue: true, energyCost: 8,
    key: "soul_journey", label: "幽冥同旅", shape: "singleMagic",
    effect: { kind: "sequence", effects: [
      { kind: "cleanse", mode: "positive", applyTo: "source" },
      { kind: "cleanse", mode: "positive" },
      { kind: "status", statusId: "soulJourney", remainingRounds: 2 },
    ] }, description: "清除自身及一个敌方目标的正面状态，并为目标附加同旅状态。",
  },
};

function buildPath(sectId: SectId, spec: PathSpec): SectPathDefinition {
  const abilities = spec.skills.map((skill) => buildAbility(sectId, spec.id, skill));
  const shared = sharedLingjue[sectId];
  if (shared) abilities.push(buildAbility(sectId, spec.id, shared));
  abilities.push(...schoolMoves(sectId, spec.id));
  return {
    id: spec.id,
    name: spec.name,
    nameEn: spec.nameEn,
    role: spec.role,
    summary: spec.summary,
    summaryEn: spec.summaryEn,
    abilities,
    abilityIds: abilities.map((ability) => ability.id),
  };
}


/** Lianxin Liuli and Lingyao Jiuzhou: both Putuo paths can cast them, and many Cien star talents depend on them. */
const putuoSharedSkills: SkillSpec[] = [
  {
    mpMultiplier: 3.5, minimumSkillLevel: 40, rageCost: 30, actionSpeedMultiplierBps: 16000,
    key: "lotus_guard",
    label: "莲心琉璃",
    shape: "attackBuff",
    effect: { kind: "status", statusId: "damageReduction", remainingRounds: 1, amountBps: 8_000, hitsRemaining: 4 },
    description: "以160%出手速率使一名己方单位本回合受到的所有伤害结果降低80%。",
  },
  {
maximumTargets: 4, targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 90, targets: 4 }], targetSelection: "highest-magic-attack",
    mpMultiplier: 3, minimumSkillLevel: 30,
    key: "flowing_step",
    label: "灵耀九州",
    shape: "attackBuff",
    effect: { kind: "status", statusId: "setDamageBoost", remainingRounds: 2, setId: "putuo-spirit-radiance", damageKind: "magic", damageBonusBps: 1_000 },
    description: "提高多名己方单位两回合的法术伤害结果，除点选目标外优先作用于法术攻击较高者；技能30/90级作用3/4个目标。",
  },
];

// Both Pansi star talent paths share the base sect skills; path differences must not remove the shared skills.
/** Taiyi Shenlei (Tiandao Shenlei): the sect skill of Quleizhou, usable by both Zhouhun and Tianshi. */
/**
 * Taiyi Thunder, the sect's level-1 basic damage skill, shared by both Qixing paths.
 * Native 1419 (01343 PERFORM_DATA): skid 1036, min_sklv 1, MP lv*2, thunder fixed damage on several enemies,
 * 3 targets from skill level 30 and 4 from 90. The power reuses the group fixed-damage setting of Pure Chant (project setting).
 */
const taiyiThunderSkill: SkillSpec = {
  mpMultiplier: 2, minimumSkillLevel: 1,
  key: "taiyi_thunder", label: "太乙神雷", shape: "areaMagic", element: "thunder",
  maximumTargets: 4, targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 90, targets: 4 }],
  effect: { kind: "fixedDamage", basePower: 420 },
  description: "以雷系固定法术伤害攻击敌人，技能30/90级作用3/4个目标。",
};

/** Heavenly Thunder, native 1426: one Taiyi Thunder on 4 to 7 enemies, sharing Taiyi Thunder's star effects. */
const heavenlyThunderSkill: SkillSpec = {
  minimumSkillLevel: 140,
  key: "dream_dominion",
  label: "天道神雷",
  element: "thunder",
  shape: "areaMagic",
  mpMultiplier: 6,
  energyCost: 9,
  rageCost: 50,
  maximumTargets: 7,
  randomTargetCount: { minimum: 4, maximum: 7 },
  effect: { kind: "damage", damageKind: "magic", basePower: 300 },
  description: "消耗 50 点愤怒与 9 点能量，随机对四至七个敌方单位施放强力雷法，敌方不足四个时攻击全部。咒魂星穹之力生效时最多攻击三个目标。",
};

/** Lure Poison (youdu zhi shu), shared by both Tianmo paths. */
const lurePoisonSkill: SkillSpec = {
  // Native 1528: requires post-ascension mental training level 130, MP lv*3, energy 4, skill speed 80%.
  mpMultiplier: 3, minimumSkillLevel: 130, energyCost: 4, actionSpeedMultiplierBps: 8_000,
  key: "lure_poison", label: "诱毒之术", shape: "areaMagic", maximumTargets: 10, targetSelection: "all-enemies",
  effect: { kind: "poisonDetonate", maximumRounds: 5, capPerTargetLevel: 10 },
  description: "降低自身出手速度，当回合结算全体敌人身上的毒伤害：每个目标最多结算5回合，且不超过目标等级×10，结算后清除该毒。",
};

const pansiSkills: SkillSpec[] = [
  {
    mpMultiplier: 2.5, minimumSkillLevel: 20,
    key: "heaven_net",
    label: "蛛网缠绕", shape: "seal",
    effect: { kind: "sequence", effects: [
      { kind: "status", statusId: "sealed", restriction: "physical", remainingRounds: 3, sealRoundsBySkillLevel: true, chanceBps: 6_000 },
      { kind: "status", statusId: "speedDown", remainingRounds: 2, amount: 35, requiresStatus: "sealed" },
    ] },
    description: "封印物理行动并降低速度。" ,
  },
  {
    mpMultiplier: 3, minimumSkillLevel: 30,
    key: "silk_seal", label: "情意绵绵", shape: "seal",
    effect: { kind: "sequence", effects: [
      { kind: "status", statusId: "sealed", restriction: "physicalAndSpell", remainingRounds: 3, sealRoundsBySkillLevel: true, chanceBps: 5_000 },
      { kind: "status", statusId: "healingDown", remainingRounds: 2, healingReceivedReductionRatio: 0.3, requiresStatus: "sealed" },
    ] }, description: "同时封印物理和法术行动，并降低受疗效果。",
  },
  {
    mpMultiplier: 3, minimumSkillLevel: 35,
    key: "web_slow", label: "柔情蜜意", shape: "seal",
    effect: { kind: "status", statusId: "sealed", restriction: "physicalAndSpell", remainingRounds: 3, sealRoundsBySkillLevel: true, chanceBps: 5_000 },
    description: "同时封印一个目标的物理和法术行动。",
  },
  {
    mpMultiplier: 2, minimumSkillLevel: 1,
    key: "venom_thread", label: "千蛛手", shape: "areaMagic", element: "earth",
    maximumTargets: 4, targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 90, targets: 4 }],
    effect: { kind: "sequence", effects: [
      { kind: "fixedDamage", basePower: 420 },
      { kind: "status", statusId: "poison", remainingRounds: 3, amount: 200, chanceBps: 3_000 },
    ] }, description: "以土系固定伤害攻击敌人，技能30/90级作用3/4个目标，有概率附加动物毒。",
  },
  {
    key: "silk_step", label: "守护", shape: "attackBuff",
    rageCost: 10, tags: ["support", "rage"],
    effect: { kind: "status", statusId: "damageReduction", remainingRounds: 1, amountBps: 2_000 },
    description: "本回合保护一个友方目标，降低其受到的伤害。",
  },
  {
    mpMultiplier: 2.4, minimumSkillLevel: 25,
    key: "soul_thread", label: "魅心", shape: "singleMagic",
    effect: { kind: "drain", resource: "hp", amountBps: 1_000, maximumPerSourceLevel: 30, restoreToSource: true, restoreBps: 5_000, chanceBps: 8_000, failureMaximumPerSourceLevel: 10 },
    description: "成功时吸取目标当前气血，最多为自身等级×30，并恢复实际吸取量的一半；失败时仍扣除目标当前气血，最多为自身等级×10。",
  },
  {
actionSpeedMultiplierBps: 8000,
    mpMultiplier: 3.5, minimumSkillLevel: 40,
    key: "lament", label: "红颜薄命", shape: "seal",
    effect: { kind: "soulFormula", formula: "pansi-lament" },
    description: "以80%出手速率施放，使目标无法复活；目标气血越低，持续越短，连续对同一目标使用时成功率降低。",
  },
  {
    mpMultiplier: 3, minimumSkillLevel: 40, energyCost: 5,
    key: "threaded_fate", label: "镜花缘", shape: "attackBuff",
    effect: { kind: "soulFormula", formula: "mirror-flower" },
    description: "为一个友方附加反射状态，遇到法术攻击时免疫并将伤害转给敌方。",
  },
  {
    key: "dragging_web", label: "群体守护", shape: "attackBuff", maximumTargets: 5,
    rageCost: 30, tags: ["support", "rage"],
    effect: { kind: "status", statusId: "damageReduction", remainingRounds: 1, amountBps: 2_000 },
    description: "本回合降低多个友方受到的伤害。",
  }
];

/**
 * Base skill catalog shared by both Guigu star talent paths.
 *
 * The native base skill ids 1703-1716 are confirmed in reference client data; this keeps stable
 * WEGO skill keys, star talent nodes attach by actual skill key, and performType=2 mount variants
 * are not mixed into the hero skill table. Base power is a WEGO V1 setting; the reference data gives no damage formula.
 */
const guiguSkills: SkillSpec[] = [
  {
    minimumSkillLevel: 1,
    key: "star_thunder",
    label: "星雷贯日",
    shape: "areaMagic",
    element: "thunder",
    mpMultiplier: 2,
    maximumTargets: 4,
    targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 100, targets: 4 }],
    effect: { kind: "damage", damageKind: "magic", basePower: 320 },
    description: "雷系法术攻击多个敌方目标；技能30/100级作用3/4个目标。",
  },
  {
    minimumSkillLevel: 18,
    key: "rock_strike",
    label: "纵岩",
    shape: "singleMagic",
    element: "earth",
    mpMultiplier: 2,
    effect: { kind: "damage", damageKind: "magic", basePower: 340 },
    description: "土系法术攻击一个敌方目标。",
  },
  {
    minimumSkillLevel: 35,
    key: "star_eclipse",
    label: "星蚀",
    shape: "singleMagic",
    element: "earth",
    mpMultiplier: 3,
    energyCost: 5,
    effect: { kind: "damage", damageKind: "magic", basePower: 320, damageMultiplierBps: 7_000 },
    description: "土系法术攻击一个敌方目标，伤害结果降低30%，并使目标3回合无法接受治疗；击倒目标时可追击另一名敌人。",
  },
  {
    minimumSkillLevel: 25,
    key: "cleansing_dust",
    label: "涤尘",
    shape: "singleMagic",
    element: "earth",
    mpMultiplier: 2.2,
    energyCost: 4,
    effect: {
      kind: "sequence",
      effects: [
        { kind: "damage", damageKind: "magic", basePower: 300, damageMultiplierBps: 7_000 },
        { kind: "cleanse", mode: "all", applyTo: "source" },
      ],
    },
    description: "土系法术攻击并清除自身可驱散负面状态，获得3回合受疗提升；星图状态下效果延长。",
  },
  {
    minimumSkillLevel: 125,
    key: "morning_shield",
    label: "辰光盾陨",
    shape: "singleMagic",
    element: "earth",
    mpMultiplier: 4,
    energyCost: 6,
    effect: { kind: "damage", damageKind: "magic", basePower: 360 },
    description: "土系法术攻击一个敌方目标，攻击后获得3回合辰光状态；星图状态下延长至5回合。技能达到125级后才可使用。",
  },
];

/** Native 1115, min_sklv 1: the Tiance level-1 group attack, shared by both paths. */
const hundredBattlesSkill: SkillSpec = {
  minimumSkillLevel: 1,
  key: "chasing_edge",
  label: "百战",
  shape: "areaPhysical",
  mpMultiplier: 0,
  maximumTargets: 3,
  targetsBySkillLevel: [{ skillLevel: 0, targets: 2 }, { skillLevel: 30, targets: 3 }],
  effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 160 }, { kind: "selfDamage", hpBps: 500, basis: "current" }] },
  description: "物理攻击多个敌方单位；技能30级以上作用3个目标，未达到时作用2个目标。玩家对战中伤害结果按群攻规则结算，并消耗自身当前气血。施放消耗当前气血的5%。",
};

/** Native 2108, min_sklv 1: the Lingxiao level-1 group attack, shared by all three paths. */
const thunderCutSkill: SkillSpec = {
  mpMultiplier: 2, minimumSkillLevel: 1,
  key: "thunder_cut",
  label: "雷霆斩",
  shape: "areaPhysical",
  maximumTargets: 4,
  minimumTargets: 1,
  targetSelection: "selected-plus-random",
  targetsBySkillLevel: [{ skillLevel: 0, targets: 2 }, { skillLevel: 30, targets: 3 }, { skillLevel: 100, targets: 4 }],
  effect: { kind: "damage", damageKind: "physical", basePower: 0 },
  description: "对敌方多个单位造成物理伤害；技能30/100级作用3/4个目标。雷魂由哮天犬被动产生。",
};

/** Native 2205, min_sklv 1: the Putuo level-1 group spell, shared by both paths. */
const thunderSpiritSkill: SkillSpec = {
  mpMultiplier: 2, minimumSkillLevel: 1,
  key: "thunder_spirit",
  label: "雷灵诀",
  shape: "areaMagic",
  element: "thunder",
  maximumTargets: 4,
  targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 90, targets: 4 }],
  effect: { kind: "fixedDamage", basePower: 420, injuryBps: 10_000, injuryChanceBps: 2_500 },
  description: "以雷系固定法术伤害攻击敌人，25%几率造成伤势；技能30/90级作用3/4个目标。",
};

// Use the same group fixed-damage power as Pure Chant and Fire Spirit.
const shuraHunt: SkillSpec = {
  minimumSkillLevel: 1,
  key: "shura_hunt", label: "修罗追魂", shape: "areaMagic", element: "fire", mpMultiplier: 2,
  maximumTargets: 7, targetsBySkillLevel: [
    { skillLevel: 30, targets: 3 }, { skillLevel: 75, targets: 4 }, { skillLevel: 100, targets: 5 },
    { skillLevel: 110, targets: 6 }, { skillLevel: 125, targets: 7 },
  ],
  effect: { kind: "fixedDamage", basePower: 420, injuryBps: 2_500 },
  description: "火系固定伤害攻击多个敌人，伤势为实际气血损失的25%，向下取整。技能30/75/100/110/125级作用3/4/5/6/7个目标，技能项按实际目标数衰减，再加自身固定伤害。",
};

const auraTaunt: AbilityEffect = { kind: "status", statusId: "taunted", remainingRounds: 2 };
export const DARK_AURA_PVE_EFFECTS: AbilityEffect[] = [
  auraTaunt,
  { kind: "status", statusId: "shield", remainingRounds: 2, amount: 1_200, applyTo: "source" },
  { kind: "status", statusId: "tauntGuard", remainingRounds: 2, damageReductionBps: 5_000, applyTo: "source" },
];

function darkAura(maximumTargets: 2 | 5): SkillSpec {
  const count = maximumTargets === 5 ? "技能35/60/90级分别作用2/4/5个目标" : "作用2个目标";
  return {
    minimumSkillLevel: 35,
    key: "dark_aura", label: "黑暗光环", shape: "areaMagic", mpMultiplier: 2.8, maximumTargets,
    targetSelection: "selected-plus-random",
    targetsBySkillLevel: maximumTargets === 5
      ? [{ skillLevel: 35, targets: 2 }, { skillLevel: 60, targets: 4 }, { skillLevel: 90, targets: 5 }]
      : undefined,
    effect: { kind: "sequence", effects: [
      auraTaunt,
      { kind: "status", statusId: "tauntGuard", remainingRounds: 1, damageReductionBps: 2_500, applyTo: "source" },
    ] },
    description: `${count}，点选一个敌人并随机补选副目标，逐个判定嘲讽。嘲讽成功后，单体和群体敌对招式的主目标必定转向自己，群攻仍可波及其他目标。主副目标基础成功率为60%和40%，嘲讽持续2回合。玩家对战中执行敌对指令后解除，本回合仅对自己嘲讽到的敌人减伤25%，不另加吸收盾。怪物对战沿用两回合减伤50%与1200点吸收盾。`,
  };
}

const lifeDeathJudgment: SkillSpec = {
  // Native 3317: requires post-ascension Shengsibu level 125, MP lv*3, energy 5.
  mpMultiplier: 3, minimumSkillLevel: 130, energyCost: 5,
  key: "life_death_judgment", label: "生死判", shape: "singleMagic", element: "earth",
  effect: { kind: "soulFormula", formula: "difu-life-death-judgment" },
  description: "土系法术固定伤害一个敌人，造成较高的伤害；一定概率出现双倍伤害，若未造成双倍伤害，则双方会分别受到伤害。",
};

/** Nether King (mingwang) reuses the existing base skill effects of the Underworld (youming difu) and only adds the star talent path identity. */
const netherKingSkills: SkillSpec[] = [
  {
    // Native 3303 (01343 PERFORM_DATA): Juhunyin level 18, MP lv*2, single enemy; fixed damage coefficient, MP drain and banish chance, and rounds are WEGO settings.
    mpMultiplier: 2, minimumSkillLevel: 18,
    key: "impermanence_call", label: "无常索命", shape: "singleMagic", element: "earth",
    effect: { kind: "sequence", effects: [
      { kind: "fixedDamage", perSkillLevel: 5 },
      { kind: "fixedDamage", perSkillLevel: 5, resource: "mp" },
      { kind: "status", statusId: "banishedYin", remainingRounds: 2, chanceBps: 3_000 },
    ] },
    description: "土系法术固定伤害一个敌人的气血和魔法，并可能使其进入驱逐状态，一定回合内无法被复活。",
  },
  lifeDeathJudgment,
  {
    minimumSkillLevel: 30,
    key: "death_contract", label: "死亡契约", shape: "singleHeal", targetSide: "ally", targetKind: "summon", mpMultiplier: 3,
    effect: { kind: "soulFormula", formula: "difu-death-contract" },
    description: "牺牲自己的鬼魂宠物恢复自身气血与伤势，并保留鬼魂相关战斗收益。",
  },
  {
    minimumSkillLevel: 25,
    key: "corpse_blast", label: "尸爆", shape: "singleMagic", targetSide: "any", targetKind: "summon", targetConditions: ["ghost"], mpMultiplier: 3,
    effect: { kind: "soulFormula", formula: "difu-corpse-blast" },
    description: "引爆一个鬼魂尸体攻击敌方目标；尸爆的目标和伤害由战斗结算器处理。",
  },
  {
energyCost: 5,
    mpMultiplier: 3.5, minimumSkillLevel: 50,
    key: "underworld_mark", label: "蚀心蛊", shape: "poison",
    effect: { kind: "status", statusId: "poison", remainingRounds: 3, amount: 300, injuryBps: 10_000 },
    description: "使敌方目标中蚀心蛊，持续造成气血与伤势伤害；自身获得剧毒附化，并在每回合末清除己方一个目标的毒类异常。",
  },
  {
energyCost: 4,
    mpMultiplier: 3.5, minimumSkillLevel: 35,
    key: "nether_strike", label: "死亡缠绕", shape: "attackBuff", targetSide: "ally", maximumTargets: 1,
    effect: { kind: "status", statusId: "deathTether", remainingRounds: 2, sealResistanceBps: 2_500, nativeCurse: true },
    description: "为自己或一名友方附加2回合诅咒：抗封率提高25%，受击时35%几率令攻击者恐怖2回合（每回合最多3次，非人物几率提高三成）；受到单体伤害减免30%、群体伤害减免15%；受到敌方主动攻击并实际掉血后，有概率附加一种随机常规负面2回合，攻击者气血低于30%时概率提高。",
  },
  darkAura(2),
  {
    mpMultiplier: 2.3, minimumSkillLevel: 55, energyCost: 4,
    key: "death_tether", label: "阴魂不散", shape: "singleMagic", element: "water",
    effect: { kind: "sequence", effects: [
      { kind: "fixedDamage", basePower: 500 },
      { kind: "cleanse", mode: "positive", maximumStatuses: 1, randomSingle: true },
      { kind: "cleanse", mode: "positive", chanceBps: 5_000 },
    ] },
    description: "水系固定伤害并驱散敌方增益状态。",
  },
  {
    mpMultiplier: 4, minimumSkillLevel: 80,
    key: "soul_reap", label: "阳寿未尽", shape: "singleHeal", targetConditions: ["downed"],
    effect: { kind: "sequence", effects: [
      // Revival HP factor 4 on reviveHpAtSkillLevel, measured from match videos (491/546/602/660 at skill 109/119/129/139).
      { kind: "revive", hpLevelFactor: 4, injuryHpBps: 13_000 },
      { kind: "status", statusId: "attackUp", remainingRounds: 3, amountBps: 500, attackScope: "both" },
      { kind: "status", statusId: "defenseDown", remainingRounds: 3, amountBps: 1_000, defenseScope: "both" },
    ] },
    description: "复活一个倒地友方，并暂时提高物理和法术攻击5%、降低物理和法术防御10%。",
  },
  shuraHunt,
  {
    mpMultiplier: 2.2, minimumSkillLevel: 40,
    key: "underworld_bolt", label: "生命虹吸", shape: "singleMagic",
    effect: { kind: "soulFormula", formula: "life-siphon" },
    description: "每回合减少目标最大气血7%，最多不超过目标等级×15，并恢复施法者及己方气血比例最低者，恢复最多为施法者等级×3；鬼魂宠物可以参与生命虹吸联动。",
  },
];

const wuliangSharedBreath: SkillSpec = {
  key: "shared_breath", label: "泽被苍生", shape: "groupHeal", mpMultiplier: 3, minimumSkillLevel: 18,
  maximumTargets: 4, targetsBySkillLevel: [{ skillLevel: 18, targets: 2 }, { skillLevel: 50, targets: 3 }, { skillLevel: 90, targets: 4 }],
  effect: { kind: "heal", amount: 781 },
  description: "群体恢复气血，不恢复伤势。基础回血高于固本培元，人数越多每人回复越少。技能18/50/90级作用2/3/4个目标。",
};

const wuliangSteadyPulse: SkillSpec = {
  key: "steady_pulse", label: "固本培元", shape: "groupHeal", mpMultiplier: 4, minimumSkillLevel: 35,
  maximumTargets: 4, targetsBySkillLevel: [{ skillLevel: 35, targets: 2 }, { skillLevel: 60, targets: 3 }, { skillLevel: 90, targets: 4 }],
  effect: { kind: "heal", amount: 658, injuryAmount: 360 },
  description: "群体恢复气血和伤势。基础回血低于泽被苍生，人数越多每人回复气血越少。技能35/60/90级作用2/3/4个目标。",
};

/** The Xuanhu and Chanxin star talents enhance each other's original Luohan Jinshen and Puti Huyou, so both paths need both. */
const wuliangLifeGuard: SkillSpec = {
  key: "life_guard", label: "菩提护佑", shape: "singleHeal", mpMultiplier: 2, minimumSkillLevel: 35, energyCost: 4,
  effect: { kind: "soulFormula", formula: "bodhi-protection" },
  description: "使一名己方单位免疫物理伤害，并使其法术防御降低20%。",
};

/*
 * Target counts by skill level follow the current client skill table (01343), not the outdated 02537.
 * Inferred, because the client text only lists the higher levels: two targets below the first listed level of the
 * Wuliang buffs and heals, and three targets below level 90 for Lingguan Sanjie, Lingyao Jiuzhou, Leihuo Buru and
 * Shuitu Buqin. The client limits the Putuo Lingjue spells to one target in PvP; WEGO keeps several there.
 */

/**
 * Qielan Zhanqi targets: the current client skill table (01343) gives 3 from level 60 and 4 from level 90.
 * Two targets below level 60 is inferred.
 */
const wuliangBattleChantTargets = [{ skillLevel: 35, targets: 2 }, { skillLevel: 60, targets: 3 }, { skillLevel: 90, targets: 4 }];
/**
 * Qielan Zhanqi rounds: original recordings show a base of 5 for casters at character levels 114 to 150.
 * The client has no duration table, so the steps below that are inferred and not confirmed.
 */
const wuliangBattleChantRounds = [{ skillLevel: 35, rounds: 3 }, { skillLevel: 60, rounds: 4 }, { skillLevel: 90, rounds: 5 }];

const wuliangCircleOfCare: SkillSpec = {
  key: "circle_of_care", label: "罗汉金身", shape: "attackBuff", mpMultiplier: 2, minimumSkillLevel: 30,
  maximumTargets: 4, targetsBySkillLevel: [{ skillLevel: 30, targets: 2 }, { skillLevel: 60, targets: 3 }, { skillLevel: 90, targets: 4 }],
  effect: { kind: "sequence", effects: [{ kind: "status", statusId: "defenseUp", remainingRounds: 2, amount: 300, defenseScope: "physical" }, { kind: "status", statusId: "damageReduction", remainingRounds: 2, amountBps: 2_500, damageKind: "physical" }, { kind: "heal", amount: 200 }] },
  description: "提高己方单位的物理防御，降低受到的物理伤害并恢复少量气血；技能30/60/90级作用2/3/4个目标。",
};

/**
 * Base skill keys shared by both Lingyue paths. The keys match the alias table of the star talent battle module;
 * spirit seal (lingyin) consumption, target extension and round-end effects are decided by the current path page.
 */
const lingyueSkills: SkillSpec[] = [
  {
    minimumSkillLevel: 1,
    key: "butterfly-dance", label: "蝶舞", shape: "areaMagic", element: "earth", mpMultiplier: 2,
    maximumTargets: 4, targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 90, targets: 4 }],
    effect: { kind: "fixedDamage", perSkillLevel: 2 },
    description: "使用土系法术固定伤害多个敌方目标；技能30级和90级以上分别作用3个和4个目标，对普通怪物伤害增加。",
  },
  {
    minimumSkillLevel: 18,
    key: "wulin-spring-dawn", label: "巫林春晓", shape: "groupHeal", mpMultiplier: 3.5, maximumTargets: 4,
    targetsBySkillLevel: [{ skillLevel: 50, targets: 3 }, { skillLevel: 90, targets: 4 }],
    healingPowerBps: 1_000,
    effect: { kind: "heal", amount: 700, injuryAmount: 360 },
    description: "恢复己方单位的气血和伤势；技能50级和90级以上分别作用3个和4个目标，对选中的目标恢复效果提高。",
  },
  {
    minimumSkillLevel: 30,
    key: "revive", label: "复苏", shape: "singleHeal", mpMultiplier: 4, targetConditions: ["downed"],
    effect: { kind: "revive", hpLevelFactor: "lingyue", injuryHpBps: 13_000 },
    description: "复活一名倒地己方单位；清辉、流光可消耗灵印使复活延迟到回合末。",
  },
  {
    minimumSkillLevel: 35,
    key: "dance-formation", label: "舞阵", shape: "attackBuff", mpMultiplier: 2.5, maximumTargets: 4,
    targetsBySkillLevel: [{ skillLevel: 60, targets: 3 }, { skillLevel: 90, targets: 4 }],
    effect: { kind: "status", statusId: "danceFormation", remainingRounds: 3, damageBonusBps: 1_000 },
    description: "为己方单位施加舞阵；技能60级和90级以上分别作用3个和4个目标，优先作用于力量或魔力较高的单位。",
  },
  {
    minimumSkillLevel: 35,
    key: "draw-moon-mark", label: "祈灵", shape: "speedBuff", mpMultiplier: 3, targetSide: "none", maximumTargets: 0,
    // Spirit seals are registered by applyLingyueActionState under this stable skill key; no fake "spirituality" status is created here.
    effect: { kind: "sequence", effects: [] },
    description: "不处于古巫状态时可用，获得一枚灵印；灵印的保存与消费写入灵月战斗快照。",
  },
  {
    minimumSkillLevel: 55,
    energyCost: 4, key: "moon-curse-assault", label: "月咒奇袭", shape: "attackBuff", mpMultiplier: 2.5, targetSide: "ally",
    maximumTargets: 5, targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 75, targets: 4 }, { skillLevel: 100, targets: 5 }],
    // Observed: all 56 recorded casts "enter status 462 for 3 rounds"; round/status.ts turns the base 20% critical chance and 30% critical damage into the dedicated 462 status.
    effect: { kind: "status", statusId: "attackUp", remainingRounds: 3, amount: 300, attackScope: "both" },
    description: "古巫状态下可用，为自己或己方单位附加月咒奇袭；技能30/75/100级以上作用3/4/5个目标，优先作用于输出门派。",
  },
  {
    minimumSkillLevel: 15,
    energyCost: 4, key: "moon-curse-guard", label: "月咒守御", shape: "attackBuff", mpMultiplier: 2.5, targetSide: "ally",
    maximumTargets: 5, targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 75, targets: 4 }, { skillLevel: 100, targets: 5 }],
    effect: { kind: "status", statusId: "damageReduction", remainingRounds: 2, amountBps: 2_000 },
    description: "古巫状态下可用，为自己或己方单位附加月咒守御；技能30/75/100级以上作用3/4/5个目标，优先作用于速度较高的队友。",
  },
  {
    minimumSkillLevel: 65,
    energyCost: 4, key: "moon-curse-chain", label: "月咒连诀", shape: "singleHeal", mpMultiplier: 4, targetSide: "ally",
    effect: { kind: "sequence", effects: [
      { kind: "heal", amount: 300 },
      { kind: "manaRestore", amount: 100 },
    ] },
    description: "古巫状态下可用，恢复自己或己方单位少量气血和魔法，并使其进入月咒连诀状态3回合；施放后施法者的古巫状态结束。消耗4点能量。",
  },
  {
    minimumSkillLevel: 70,
    key: "moon-blessing", label: "月佑", shape: "singleHeal", mpMultiplier: 2.5, energyCost: 4, targetSide: "ally",
    effect: { kind: "soulFormula", formula: "lingyue-moon-blessing" },
    description: "技能达到70级后可用，为自己或一名己方单位附加一回合月佑状态，消耗4点能量。",
  },
  {
    minimumSkillLevel: 85,
    key: "bai-jie", label: "百解", shape: "attackBuff", mpMultiplier: 2.5, targetSide: "ally", rageCost: 30,
    effect: { kind: "cleanse", mode: "negative" },
    description: "解除自己或己方单位的异常状态，并使其本回合暴击率提高10%；消耗30点愤怒和1枚灵印。暴击加成由灵月战斗状态处理。",
  },
];

const fangcunDoubleSealChanceBps = 5_000;

const sectSpecs: SectSpec[] = [
  {
    id: "tiance",
    name: "天策",
    nameEn: "Tiance",
    role: "physical",
    roleLabel: "单点物理",
    roleLabelEn: "Single physical",
    summary: "把行动窗口集中到一个关键敌人身上。",
    summaryEn: "Concentrate the action window on one key enemy.",
    combatProfile: {
      damageRecoveryBps: 2_000,
    },
    paths: [
      {
        id: "breakthrough",
        name: "破军",
        nameEn: "Breakthrough",
        role: "physical",
        summary: "单点爆发和收割。",
        summaryEn: "Single-target burst and finishing pressure.",
        skills: [
          {
minimumHpBps: 1000,
            mpMultiplier: 0, minimumSkillLevel: 125, energyCost: 6,
            key: "linebreaker",
            label: "突袭",
            shape: "singlePhysical",
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 300 }, { kind: "status", statusId: "attackUp", remainingRounds: 4, amount: 300, attackScope: "physical", applyTo: "source" }, { kind: "selfDamage", hpBps: 500, basis: "current" }] },

            description: "攻击一个敌方单位并进入四回合突袭，提高自身物理攻击；期间不受反震、反击和挣扎影响，攻击与自身均无法接受保护。消耗当前气血的5%。",
          },
          {
            mpMultiplier: 0, minimumSkillLevel: 25,
            key: "first_strike",
            label: "先发制人",
            shape: "singlePhysical",
            actionSpeedMultiplierBps: 18000,
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 0, damageMultiplierBps: 7_000 }, { kind: "selfDamage", hpBps: 500, basis: "current" }] },
            description: "以180%出手速率攻击一个敌方单位，伤害结果降低30%，消耗当前气血的5%。",
          },
          {
            minimumSkillLevel: 95, energyCost: 5,
            key: "tactical_plan",
            label: "运筹帷幄",
            shape: "singlePhysical",
            targetSide: "enemy",
            maximumTargets: 1,
            mpMultiplier: 0,
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 300 }, { kind: "status", statusId: "battlePlanning", remainingRounds: 2, applyTo: "source" }, { kind: "status", statusId: "attackUp", remainingRounds: 2, amount: 300, attackScope: "physical", applyTo: "source" }, { kind: "selfDamage", hpBps: 500, basis: "current" }] },
            description: "攻击一个敌方单位，提高自身物理攻击并进入两回合谋势，期间以守为攻无需蓄力。消耗当前气血的5%。",
          },
          {
            mpMultiplier: 0, minimumSkillLevel: 15,
            key: "guard_rush",
            label: "以守为攻",
            shape: "singlePhysical",
            requiresStatus: "battlePlanning",
            consumesStatus: "battlePlanning",
            prepareIfMissingStatus: true,
            actionSpeedMultiplierBps: 18000,
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 280 }, { kind: "selfDamage", hpBps: 500, basis: "maximum" }] },
            description: "有谋势时以180%出手速率立即攻击并消耗谋势；没有谋势时本回合蓄力，下一回合攻击锁定目标。消耗气血上限的5%。",
          },
          {
            mpMultiplier: 0, minimumSkillLevel: 18,
            key: "war_march",
            label: "横扫天下",
            shape: "singlePhysical",
            minimumHpBps: 5000,
            effect: {
              kind: "sequence",
              effects: [
                {
                  kind: "multiDamage", accuracyCheck: "per-hit",
                  damageKind: "physical",
                  basePower: 0,
                  hits: 4,
                  strikeProfile: "warMarch",
                },
                { kind: "selfDamage", hpBps: 1_000, basis: "maximum" },
                { kind: "status", statusId: "fatigued", remainingRounds: 2, applyTo: "source" },
              ],
            },
            description: "气血达到上限 50% 后连续攻击一个敌方单位四次，逐刀增强；额外扣除自身最大气血 10%，并进入两回合精疲力竭。",
          },
          {
            minimumSkillLevel: 40,
            key: "last_stand",
            label: "背水一战",
            shape: "areaPhysical",
            maximumHpBps: 5000,
            ignoresGroupAttackRule: true,
            mpMultiplier: 0,
            effect: { kind: "sequence", effects: [{
              kind: "sequence",
              effects: [
                { kind: "damage", damageKind: "physical", basePower: 180 },
                { kind: "status", statusId: "fatigued", remainingRounds: 2, applyTo: "source", allowItems: false },
                {
                  kind: "status",
                  statusId: "defenseDown",
                  remainingRounds: 2,
                  amount: 200,
                  defenseScope: "both",
                  applyTo: "source",
                },
              ],
            }, { kind: "selfDamage", hpBps: 1000, basis: "maximum" }] },
            description: "当前气血不高于上限 50% 时对最多三个敌方单位造成物理伤害；不计群攻规则，行动后两回合精疲力竭且不能使用物品，物理与法术防御各降低200。施放消耗气血上限的10%。",
          },
          {
            minimumSkillLevel: 130, energyCost: 7,
            key: "relentless_strike",
            label: "一鼓作气",
            shape: "singlePhysical",
            mpMultiplier: 0,
            minimumHpBps: 5000,
            effect: {
              kind: "sequence",
              effects: [
                {
                  kind: "multiDamage", accuracyCheck: "per-hit",
                  damageKind: "physical",
                  basePower: 220,
                  hits: 6,
                  hitMultiplierBps: 9_000,
                  hitChanceBps: 10_000,
                  hitChanceDecayBps: 1_000,
                },
                { kind: "status", statusId: "fatigued", remainingRounds: 2, allowItems: false, applyTo: "source" },
                {
                  kind: "status",
                  statusId: "defenseDown",
                  remainingRounds: 2,
                  amount: 200,
                  defenseScope: "both",
                  applyTo: "source",
                },
              ],
            },
            description: "气血达到上限 50% 后连续攻击一个敌方单位；每段命中率逐步下降，首次未命中即停止，每次攻击消耗气血上限的1%，行动后虚弱两回合，只能等待或召唤，并降低自身双防。",
          },
          hundredBattlesSkill,
          {
            mpMultiplier: 0, minimumSkillLevel: 140, energyCost: 5,
            key: "final_push",
            label: "舍我其谁",
            shape: "singlePhysical",
            defenseIgnoreBps: 1000,
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 160, attackPowerBonusBps: 2_000 }, { kind: "status", statusId: "healingDown", remainingRounds: 3, healingReceivedReductionRatio: 0.5 }, { kind: "selfDamage", hpBps: 500, basis: "current" }] },
            description: "提高攻击力并忽略目标10%物理防御进行攻击，使其三回合内受疗效果降低50%。消耗当前气血的5%。",
          },
        ],
      },
      {
        id: "hidden_edge",
        name: "藏锋",
        nameEn: "Hidden Edge",
        role: "physical",
        summary: "持续压制和快速补刀。",
        summaryEn: "Sustained pressure and fast follow-through.",
        skills: [
          hundredBattlesSkill,
          {
targetSide: "enemy", maximumTargets: 1,
            mpMultiplier: 0, minimumSkillLevel: 95, energyCost: 5,
            key: "stored_force",
            label: "运筹帷幄",
            shape: "singlePhysical",
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 300 }, { kind: "status", statusId: "battlePlanning", remainingRounds: 2, applyTo: "source" }, { kind: "status", statusId: "attackUp", remainingRounds: 2, amount: 300, attackScope: "physical", applyTo: "source" }, { kind: "selfDamage", hpBps: 500, basis: "current" }] },
            description: "攻击一个敌方单位，提高自身物理攻击并进入两回合谋势，期间以守为攻无需蓄力。消耗当前气血的5%。",
          },
          {
minimumHpBps: 1000,
            mpMultiplier: 0, minimumSkillLevel: 125, energyCost: 6,
            key: "pursuit",
            label: "突袭",
            shape: "singlePhysical",

            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 300 }, { kind: "status", statusId: "attackUp", remainingRounds: 4, amount: 300, attackScope: "physical", applyTo: "source" }, { kind: "selfDamage", hpBps: 500, basis: "current" }] },
            description: "攻击一个敌方单位并进入四回合突袭，提高自身物理攻击；期间不受反震、反击和挣扎影响，攻击与自身均无法接受保护。消耗当前气血的5%。",
          },
          {
requiresStatus: "battlePlanning", consumesStatus: "battlePlanning", prepareIfMissingStatus: true,
            mpMultiplier: 0, minimumSkillLevel: 15, actionSpeedMultiplierBps: 18000,
            key: "steady_step",
            label: "以守为攻",
            shape: "singlePhysical",
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 280 }, { kind: "selfDamage", hpBps: 500, basis: "maximum" }] },
            description: "有谋势时以180%出手速率立即攻击并消耗谋势；没有谋势时本回合蓄力，下一回合攻击锁定目标。消耗气血上限的5%。",
          },
          {
            mpMultiplier: 0, minimumSkillLevel: 18,
            key: "war_march",
            label: "横扫天下",
            shape: "singlePhysical",
            minimumHpBps: 5000,
            effect: {
              kind: "sequence",
              effects: [
                {
                  kind: "multiDamage", accuracyCheck: "per-hit",
                  damageKind: "physical",
                  basePower: 0,
                  hits: 4,
                  strikeProfile: "warMarch",
                },
                { kind: "selfDamage", hpBps: 1_000, basis: "maximum" },
                { kind: "status", statusId: "fatigued", remainingRounds: 2, applyTo: "source" },
              ],
            },
            description: "气血达到上限 50% 后连续攻击一个敌方单位四次，逐刀增强；额外扣除自身最大气血 10%，并进入两回合精疲力竭。",
          },
          {
            mpMultiplier: 0, minimumSkillLevel: 25,
            key: "first_strike",
            label: "先发制人",
            shape: "singlePhysical",
            actionSpeedMultiplierBps: 18000,
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 0, damageMultiplierBps: 7_000 }, { kind: "selfDamage", hpBps: 500, basis: "current" }] },
            description: "以180%出手速率攻击一个敌方单位，伤害结果降低30%，消耗当前气血的5%。",
          },
        ],
      },
    ],
  },
  {
    id: "lingxiao_tiangong",
    name: "凌霄天宫",
    nameEn: "Lingxiao Court",
    role: "control",
    roleLabel: "物法控混合",
    roleLabelEn: "Physical / spell / control",
    summary: "同一门派里切换输出与干扰节奏。",
    summaryEn: "Shift between output and tempo control.",
    paths: [
      {
        id: "thunder_guard",
        name: "天威",
        nameEn: "Thunder Guard",
        role: "physical",
        summary: "物理面伤和压防节奏。",
        summaryEn: "Physical area pressure and tempo.",
        skills: [
          thunderCutSkill,
          {
            mpMultiplier: 2.6, minimumSkillLevel: 70,
            key: "thunder_shock",
            label: "怒雷",
            shape: "singlePhysical",
            effect: {
              kind: "damage",
              damageKind: "physical",
              basePower: 240,
            },
            description: "天威专属的单体物理攻击。",
          },
          {
            mpMultiplier: 3, minimumSkillLevel: 18,
            key: "earth_shock",
            label: "惊雷斩",
            shape: "singlePhysical",
            effect: { kind: "soulFormula", formula: "tiangong-thunder-shock" },
            description: "临时提高攻击进行物理攻击，按力量降低目标物理防御，最多20%；自身降低等量物理防御。敌方持续4回合，自身持续3回合。",
          },
          {
            key: "thunder_wrath",
            label: "天怒诀",
            shape: "areaPhysical",
            mpMultiplier: 6,
            requiresLingjue: true,
            energyCost: 9,
            maximumTargets: 4,
            minimumTargets: 1,
            targetSelection: "selected-plus-random",
            effect: {
              kind: "damage",
              damageKind: "physical",
              basePower: 0,
              primaryTargetBonusBps: 2_000,
            },
            description: "消耗 9 点门派能量，使用雷霆斩攻击四个敌方单位；主目标伤害结果提高。",
          },
          {
            minimumSkillLevel: 80, minimumHpBps: 3000,
            key: "heaven_drop",
            label: "毁天灭地",
            shape: "singlePhysical",
            mpMultiplier: 3,
            effect: {
              kind: "sequence",
              effects: [
                {
                  kind: "damage",
                  damageKind: "physical",
                  basePower: 280,
                  attackPowerBonusBps: 2_000,
                },
                {
                  kind: "status",
                  statusId: "fatigued",
                  remainingRounds: 2,
                  allowItems: true,
                  applyTo: "source",
                },
              ],
            },
            description: "临时提高自身攻击力重创敌人，使用后进入两回合筋疲力竭，只能召唤或使用药品。",
          },
          {
targetSelection: "all-enemies",
            mpMultiplier: 6, minimumSkillLevel: 140, energyCost: 8,
            key: "thunder_armor",
            label: "雷神之怒",

            shape: "areaMagic",
            effect: { kind: "soulFormula", formula: "tiangong-thunder-wrath" },
            description: "对敌方全体逐个判定：成功扣除当前气血和魔法的25%并附加隔离，失败扣除当前气血的5%。",
          },
        ],
      },
      {
        id: "wind_lightning",
        name: "风雷",
        nameEn: "Wind Lightning",
        role: "spell",
        summary: "稳定法术面伤和单点法击。",
        summaryEn: "Reliable area spells with a single-target finisher.",
        skills: [
          thunderCutSkill,
          {
            mpMultiplier: 2, minimumSkillLevel: 35,
            key: "wind_call",
            label: "疾风雷",
            element: "thunder",
            shape: "singleMagic",
            effect: { kind: "damage", damageKind: "magic", basePower: 340 },
            description: "对一个敌方单位造成雷系法术伤害；炎魄由天火配合哮天犬被动产生。",
          },
          {
            mpMultiplier: 3, minimumSkillLevel: 50,
            key: "chaos_mark",
            label: "乱神斩",
            element: "thunder",
            shape: "singleMagic",
            effect: { kind: "soulFormula", formula: "tiangong-chaos-slash" },
            description: "雷系法术攻击，按魔力降低目标最多20%法术防御，自身降低等量法防；目标持续4回合，自身3回合。",
          },
          {
            mpMultiplier: 2, minimumSkillLevel: 15,
            key: "sky_arc",
            label: "天火",
            element: "fire",
            shape: "areaMagic",
            maximumTargets: 2,
            targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 100, targets: 4 }],
            effect: { kind: "damage", damageKind: "magic", basePower: 240 },
            description: "使用火系法术攻击多个敌人；技能30/100级作用3/4个目标。",
          },
          {
            key: "flame_wrath",
            label: "天炎诀",
            element: "fire",
            shape: "areaMagic",
            mpMultiplier: 6,
            requiresLingjue: true,
            energyCost: 9,
            maximumTargets: 4,
            minimumTargets: 1,
            targetSelection: "selected-plus-random",
            effect: {
              kind: "damage",
              damageKind: "magic",
              basePower: 240,
              primaryTargetBonusBps: 2_000,
            },
            description: "消耗 9 点门派能量，使用天火攻击四个敌方单位；主目标伤害结果提高。",
          },
          {
targetSelection: "all-enemies",
            minimumSkillLevel: 140, energyCost: 8,
            key: "arc_flash",
            label: "雷神之怒",

            shape: "areaMagic",
            mpMultiplier: 6,
            effect: { kind: "soulFormula", formula: "tiangong-thunder-wrath" },
            description: "对敌方全体逐个判定：成功扣除当前气血和魔法的25%并附加隔离，失败扣除当前气血的5%。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 30,
            key: "borrowed_momentum",
            label: "天罡法障",
            shape: "singlePhysical",
            effect: {
              kind: "sequence",
              effects: [
                { kind: "damage", damageKind: "physical", basePower: 0, damageMultiplierBps: 7_000 },
                { kind: "status", statusId: "defenseUp", remainingRounds: 3, amount: 300, defenseScope: "magic", applyTo: "source" },
                { kind: "status", statusId: "sealWard", remainingRounds: 3, amountBps: 1_500, applyTo: "source" },
              ],
            },
            description: "物理攻击目标，伤害结果降低30%；同时临时提高自身法术防御力和抗封几率。",
          },
        ],
      },
      {
        id: "exorcist_seal",
        name: "镇邪",
        nameEn: "Exorcist Seal",
        role: "control",
        summary: "封印优先，兼顾速度干扰。",
        summaryEn: "Prioritise seals with speed interference.",
        skills: [
          thunderCutSkill,
          {
            // Native 2106 (01343 PERFORM_DATA): Qiankun Zhanqi level 35, MP lv*2.7, single enemy; success rate is not given natively and is a WEGO setting.
            mpMultiplier: 2.7, minimumSkillLevel: 35,
            key: "thunder_tribulation", label: "雷劫天降", shape: "singleMagic",
            effect: { kind: "soulFormula", formula: "lingxiao-thunder-tribulation" },
            description: "无系别法术攻击：减少敌人25%当前气血及魔法（最高不超过技能等级×50），失败则只减少5%的当前气血（最高不超过技能等级×15）。",
          },
          {
            mpMultiplier: 2, minimumSkillLevel: 15,
            key: "exorcist_thunder",
            label: "天火",
            element: "fire",
            shape: "areaMagic",
            maximumTargets: 4,
            targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 100, targets: 4 }],
            effect: { kind: "damage", damageKind: "magic", basePower: 240 },
            description: "对多个敌方单位造成火系法术伤害。",
          },
          {
            mpMultiplier: 3, minimumSkillLevel: 30,
            key: "suppress",
            label: "降魔塔",
            shape: "seal",
            effect: { kind: "status", statusId: "exorcismTower", remainingRounds: 2, chanceBps: 8_000 },
            description: "限制一个敌方单位使用技能两回合，但仍可普通攻击、防御、观望或使用物品。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 20, actionSpeedMultiplierBps: 13000,
            key: "pressure_ray",
            label: "凝神诀",
            shape: "speedBuff",
            targetSide: "ally",
            maximumTargets: 1,
            effect: { kind: "soulFormula", formula: "tiangong-purify-tianmo" },
            description: "以130%出手速率解除自己或一名队友所中的天魔里封印。",
          },
          {
            mpMultiplier: 3.5, minimumSkillLevel: 100, energyCost: 5,
            key: "land_prison",
            label: "画地为牢",
            shape: "singlePhysical",
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 240 }, { kind: "status", statusId: "isolated", remainingRounds: 3 }] },
            description: "攻击一个敌方单位并附加三回合隔离，期间无法接受保护，每回合首次受伤提高；若首回合被击倒，返还1点能量。",
          },
          {
            mpMultiplier: 2.8, minimumSkillLevel: 50,
            key: "confusion",
            label: "迷乱",
            shape: "seal",
            effect: { kind: "status", statusId: "confused", remainingRounds: 1, chanceBps: 8_000 },
            description: "有几率令目标进入一回合迷乱：指令（含使用物品）改为对敌方随机目标进行普通攻击。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 70,
            key: "contract_bind",
            label: "契约束缚",
            shape: "seal",
            effect: {
              kind: "sequence",
              effects: [
                { kind: "status", statusId: "sealed", restriction: "physicalAndSpell", remainingRounds: 3, sealRoundsBySkillLevel: true, chanceBps: 5_000 },
                { kind: "status", statusId: "bound", remainingRounds: 1, amount: 30, requiresStatus: "sealed" },
              ],
            },
            description: "封锁目标的物理和法术行动；目标强行行动时承受固定气血损失。",
          },
          {
            key: "tower_wrath",
            label: "镇邪诀",
            element: "fire",
            shape: "areaMagic",
            mpMultiplier: 6,
            requiresLingjue: true,
            energyCost: 9,
            maximumTargets: 4,
            minimumTargets: 1,
            targetSelection: "selected-plus-random",
            effect: {
              kind: "sequence",
              effects: [
                { kind: "fixedDamage", basePower: 220 },
                {
                  kind: "status",
                  statusId: "exorcismTower",
                  remainingRounds: 2,
                  chanceBps: 7_000,
                  primaryOnly: true,
                },
                {
                  kind: "status",
                  statusId: "bound",
                  remainingRounds: 1,
                  amount: 30,
                  secondaryChanceBps: 5_000,
                  secondaryOnly: true,
                },
              ],
            },
            description: "消耗 9 点门派能量，对四个敌方单位造成火系固定伤害；主目标有概率受到降魔塔限制，其他目标有概率受到束缚。",
          },
        ],
      },
    ],
  },
  {
    id: "wanshou_ling",
    name: "万兽岭",
    nameEn: "Wanshou Ridge",
    role: "physical",
    roleLabel: "物理面伤",
    roleLabelEn: "Physical area",
    summary: "用多目标物理压力撕开阵型。",
    summaryEn: "Break formations with multi-target physical pressure.",
    paths: [
      {
        id: "cleave",
        name: "长空",
        nameEn: "Cleave",
        role: "physical",
        summary: "稳定三目标物理打击。",
        summaryEn: "Reliable three-target physical pressure.",
        skills: [
          {
requiresStatus: "beastForm", missingStatusFallbackKey: "predator_roar",
            mpMultiplier: 2.3, minimumSkillLevel: 30, energyCost: 5,
            key: "beast_cleave",
            label: "破胆怒吼",
            shape: "singlePhysical",
            maximumTargets: 1,
            effect: {
              kind: "sequence",
              effects: [
                { kind: "damage", damageKind: "physical", basePower: 180, damageTags: ["summon-bane"], injuryBps: 10_000 },
              ],
            },
            description: "兽神附体后攻击单个敌人，同时对目标造成伤势；使用后不进入飞击的休息状态。",
          },
          {
ignoresGroupAttackRule: true, targetsBySkillLevel: [{ skillLevel: 35, targets: 3 }, { skillLevel: 75, targets: 4 }, { skillLevel: 135, targets: 5 }], targetSelection: "selected-plus-random",
            mpMultiplier: 4, minimumSkillLevel: 35,
            key: "sky_hunt",
            label: "飞击",
            damageDelivery: "sequential",
            shape: "areaPhysical",
            maximumTargets: 5,
            minimumTargets: 1,
            requiresStatus: "beastForm", missingStatusFallbackKey: "predator_roar",
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 180 }, { kind: "status", statusId: "fatigued", remainingRounds: 2, allowDefensiveCommands: true, applyTo: "source" }] },
            description: "兽形下攻击多个目标，不受群攻规则影响；技能35/75/135级起攻击3/4/5个目标，下一回合只能防御、保护、召唤宠物或使用物品。",
          },
          {
            mpMultiplier: 4, minimumSkillLevel: 35,
            key: "claw_mark",
            label: "疯狂连击",
            shape: "singlePhysical",
            requiresStatus: "beastForm", missingStatusFallbackKey: "predator_roar",
            consumesStatus: "beastForm",
            effect: { kind: "sequence", effects: [{ kind: "multiDamage", accuracyCheck: "per-hit", damageKind: "physical", basePower: 0, strikeProfile: "frenzy", hits: 2, hitsBySkillLevel: [{ skillLevel: 60, hits: 3 }, { skillLevel: 90, hits: 4 }, { skillLevel: 120, hits: 5 }] }, { kind: "status", statusId: "fatigued", remainingRounds: 2, allowItems: false, applyTo: "source" }] },
            description: "兽形下连续攻击一个目标2次，技能60、90、120级起分别为3、4、5次，逐击衰减。玩家对战中兽形剩余3回合起伤害进一步降低；结束兽形，下一回合只能召唤宠物。",
          },
          {
            mpMultiplier: 3, minimumSkillLevel: 125, energyCost: 4,
            key: "mountain_call",
            label: "狩猎",
            shape: "doublePhysical",
            maximumTargets: 2,
            minimumTargets: 1,
            requiresStatus: "beastForm", missingStatusFallbackKey: "predator_roar",
            targetSelection: "selected-plus-random",
            effect: { kind: "damage", damageKind: "physical", basePower: 240 },
            description: "兽形下攻击最多两个敌方目标，优先选择宠物；攻击处于防御状态的目标时无视其防御状态。",
          },
          {
targetConditions: ["active", "ghost"],
            mpMultiplier: 2.2, minimumSkillLevel: 25,
            key: "pack_hunt",
            label: "践踏",
            shape: "singlePhysical",
            maximumTargets: 1,
            requiresStatus: "beastForm", missingStatusFallbackKey: "predator_roar",
            consumesStatus: "beastForm",
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 200 }, { kind: "status", statusId: "sealed", restriction: "all", remainingRounds: 2, sealAlwaysHits: true }, { kind: "status", statusId: "skillLocked", remainingRounds: 2, applyTo: "source" }] },
            description: "兽形下攻击一个目标（可选鬼魂），限制其物理、技能和特技行动两回合；使用后结束兽形，下一回合不能使用技能。",
          },
          {
            mpMultiplier: 1.5, minimumSkillLevel: 10,
            key: "predator_roar",
            label: "兽神附体",
            shape: "singlePhysical",
            maximumTargets: 1,
            minimumTargets: 0,
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 220 }, { kind: "status", statusId: "beastForm", remainingRounds: 3, physicalAttackBonusBps: 2_000, applyTo: "source" }] },
            description: "攻击一个敌方单位并获得三回合兽形，提高物理攻击；没有可攻击目标时仍可进入兽形。",
          },
        ],
      },
      {
        id: "rampage",
        name: "怒兽",
        nameEn: "Rampage",
        role: "physical",
        summary: "以速度和单点收割为核心。",
        summaryEn: "Speed-led pressure with single-target finishing.",
        skills: [
          {
ignoresGroupAttackRule: true, targetsBySkillLevel: [{ skillLevel: 35, targets: 3 }, { skillLevel: 75, targets: 4 }, { skillLevel: 135, targets: 5 }], targetSelection: "selected-plus-random",
            mpMultiplier: 4, minimumSkillLevel: 35,
            // The Nushou star talent text also requires Flying Strike (feiji); it reuses the actual effect of Changkong Feiji, but the path generates its own skill id.
            key: "sky_hunt",
            label: "飞击",
            damageDelivery: "sequential",
            shape: "areaPhysical",
            maximumTargets: 5,
            minimumTargets: 1,
            requiresStatus: "beastForm", missingStatusFallbackKey: "blood_scent",
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 180 }, { kind: "status", statusId: "fatigued", remainingRounds: 2, allowDefensiveCommands: true, applyTo: "source" }] },
            description: "兽形下攻击多个目标，不受群攻规则影响；技能35/75/135级起攻击3/4/5个目标，下一回合只能防御、保护、召唤宠物或使用物品。",
          },
          {
            mpMultiplier: 2.7, minimumSkillLevel: 40,
            key: "beast_rage",
            label: "兽神狂怒",
            shape: "singlePhysical",
            maximumTargets: 1,
            minimumTargets: 1,
            effect: {
              kind: "sequence",
              effects: [
                {
                  kind: "damage",
                  damageKind: "physical",
                  basePower: 0,
                  damageMultiplierBps: 7_000,
                  damageTags: ["summon-bane"],
                },
                {
                  kind: "status",
                  statusId: "beastRage",
                  remainingRounds: 3,
                  // Public values for berserk and seal vulnerability are unconfirmed; current WEGO settings are used.
                  criticalChanceBonusBps: 1_000,
                  sealVulnerabilityBps: 1_000,
                  incomingDamageBonusBps: 1_500,
                  applyTo: "source",
                },
                {
                  kind: "status",
                  statusId: "attackUp",
                  remainingRounds: 3,
                  amount: 300,
                  attackScope: "physical",
                  applyTo: "source",
                },
              ],
            },
            description: "攻击一个敌方单位，伤害结果降低 30%；随后自身获得兽神狂怒，提升攻击力和狂暴几率，但受到的伤害结果和被封印成功率提高。",
          },
          {
            mpMultiplier: 2, minimumSkillLevel: 18,
            key: "beast_surge",
            label: "撕咬",
            shape: "singlePhysical",
            actionSpeedMultiplierBps: 16_000,
            requiresStatus: "beastForm", missingStatusFallbackKey: "blood_scent",
            effect: {
              kind: "sequence",
              effects: [
                { kind: "damage", damageKind: "physical", basePower: 300 },
                { kind: "status", statusId: "beastForm", remainingRounds: 4, applyTo: "source" },
              ],
            },
            description: "兽形下攻击一个敌方单位；攻击宠物时无视其防御指令。",
          },
          {
            mpMultiplier: 4, minimumSkillLevel: 35,
            key: "rushdown",
            label: "疯狂连击",
            shape: "singlePhysical",
            requiresStatus: "beastForm", missingStatusFallbackKey: "blood_scent",
            consumesStatus: "beastForm",
            effect: { kind: "sequence", effects: [{ kind: "multiDamage", accuracyCheck: "per-hit", damageKind: "physical", basePower: 0, strikeProfile: "frenzy", hits: 2, hitsBySkillLevel: [{ skillLevel: 60, hits: 3 }, { skillLevel: 90, hits: 4 }, { skillLevel: 120, hits: 5 }] }, { kind: "status", statusId: "fatigued", remainingRounds: 2, allowItems: false, applyTo: "source" }] },
            description: "兽形下连续攻击一个目标2次，技能60、90、120级起分别为3、4、5次，逐击衰减。玩家对战中兽形剩余3回合起伤害进一步降低；结束兽形，下一回合只能召唤宠物。",
          },
          {
maximumTargets: 1, targetConditions: ["active", "ghost"],
            minimumSkillLevel: 25,
            key: "stampede",
            label: "践踏",
            shape: "singlePhysical",
            mpMultiplier: 2.2,
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 200 }, { kind: "status", statusId: "sealed", restriction: "all", remainingRounds: 2, sealAlwaysHits: true }, { kind: "status", statusId: "skillLocked", remainingRounds: 2, applyTo: "source" }] },
            requiresStatus: "beastForm", missingStatusFallbackKey: "blood_scent",
            consumesStatus: "beastForm",
            description: "兽形下攻击一个目标（可选鬼魂），限制其物理、技能和特技行动两回合；使用后结束兽形，下一回合不能使用技能。",
          },
          {
            mpMultiplier: 1.5, minimumSkillLevel: 10,
            key: "blood_scent",
            label: "兽神附体",
            shape: "singlePhysical",
            maximumTargets: 1,
            minimumTargets: 0,
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "physical", basePower: 220 }, { kind: "status", statusId: "beastForm", remainingRounds: 3, physicalAttackBonusBps: 2_000, applyTo: "source" }] },
            description: "攻击一个敌方单位并获得三回合兽形，提高物理攻击；没有可攻击目标时仍可进入兽形。",
          },
        ],
      },
    ],
  },
  {
    id: "donghai_longgong",
    name: "东海龙宫",
    nameEn: "Eastern Dragon Court",
    role: "spell",
    roleLabel: "法术面伤",
    roleLabelEn: "Spell area",
    summary: "稳定覆盖多个敌人的法术核心。",
    summaryEn: "A reliable spell core that covers multiple enemies.",
    // Star power (spell hit +30%, sect group spells get 15% extra targets with no extra damage falloff)
    // is resolved by node 7701 in star-talent-magic.ts and not written into the profile, to avoid stacking twice with the talent.
    combatProfile: {
      dragonAbyssEnhancementBps: 500,
    },
    paths: [
      {
        id: "tidal_wave",
        name: "潜龙",
        nameEn: "Tidal Wave",
        role: "spell",
        summary: "高覆盖率的多目标法术。",
        summaryEn: "High-coverage multi-target spells.",
        skills: [
          {
            key: "dragon_chant",
            label: "龙吟",
            shape: "areaMagic",
            mpMultiplier: 2,
            maximumTargets: 5,
            effect: { kind: "fixedDamage", basePower: 300, resource: "mp" },
            description: "对最多五个敌方单位造成固定魔法伤害（伤蓝），不返还给自己；每个目标都加上施法者的固定伤害属性。",
          },
          {
            mpMultiplier: 2, minimumSkillLevel: 1,
            key: "rising_tide",
            label: "疾风骤雨",
            element: "water",
            shape: "areaMagic",
            maximumTargets: 5,
            targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 75, targets: 4 }, { skillLevel: 100, targets: 5 }],
            effect: { kind: "damage", damageKind: "magic", basePower: 240 },
            description: "按技能等级使用水系法术攻击多个敌方单位。",
          },
          {
            minimumSkillLevel: 30,
            key: "dragon_abyss",
            label: "龙渊",
            shape: "speedBuff",
            targetSide: "none",
            maximumTargets: 0,
            mpMultiplier: 2.2,
            effect: {
              kind: "status",
              statusId: "dragonAbyss",
              remainingRounds: 9,
              magicAttackBonusBps: 1_000,
              applyTo: "source",
            },
            description: "获得九回合不可驱散的龙渊状态；使用疾风骤雨时提高法术攻击。",
          },
          {
            minimumSkillLevel: 40,
            key: "piercing_wave",
            label: "双龙戏珠",
            element: "fire",
            shape: "singleMagic",
            mpMultiplier: 2.7,
            maximumTargets: 2,
            effect: { kind: "damage", damageKind: "magic", basePower: 340 },
            description: "对最多两个敌方单位造成火系法术伤害。",
          },
          {
            minimumSkillLevel: 18,
            key: "stormfront",
            label: "升龙",
            element: "water",
            shape: "singleMagic",
            mpMultiplier: 2,
            maximumTargets: 1,
            effect: { kind: "damage", damageKind: "magic", basePower: 240 },
            description: "使用水系法术攻击一个敌方单位。",
          },
        ],
      },
      {
        id: "deep_current",
        name: "怒海",
        nameEn: "Deep Current",
        role: "spell",
        summary: "单点法击与中毒控场。",
        summaryEn: "Single-target spell pressure with poison control.",
        skills: [
          {
targetSelection: "all-enemies",
            minimumSkillLevel: 35,
            key: "dragon_howl",
            label: "龙啸",
            shape: "areaMagic",
            mpMultiplier: 2.5,
            effect: { kind: "fixedDamage", basePower: 450 },
            description: "减少敌方全体的气血和魔法，同回合连续承受龙啸时效果递减。",
          },
          {
            minimumSkillLevel: 18,
            key: "swift_dragon",
            label: "升龙",
            element: "water",
            shape: "singleMagic",
            mpMultiplier: 2,
            effect: {
              kind: "damage",
              damageKind: "magic",
              basePower: 360,
            },
            description: "使用水系法术攻击一个敌方单位。",
          },
          {
            mpMultiplier: 2, minimumSkillLevel: 1,
            key: "tidal_barrage",
            label: "疾风骤雨",
            element: "water",
            shape: "areaMagic",
            maximumTargets: 5,
            targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 75, targets: 4 }, { skillLevel: 100, targets: 5 }],
            effect: { kind: "damage", damageKind: "magic", basePower: 240 },
            description: "按技能等级使用水系法术攻击多个敌方单位。",
          },
          {
            minimumSkillLevel: 40,
            key: "piercing_wave",
            label: "双龙戏珠",
            element: "fire",
            shape: "singleMagic",
            mpMultiplier: 2.7,
            maximumTargets: 2,
            effect: { kind: "damage", damageKind: "magic", basePower: 340 },
            description: "对最多两个敌方单位造成火系法术伤害。",
          },
          {
            minimumSkillLevel: 40,
            key: "tidal_ascension",
            canTargetHidden: true,
            label: "飞龙在天",
            element: "thunder",
            shape: "singleMagic",
            mpMultiplier: 2.6,
            effect: { kind: "damage", damageKind: "magic", basePower: 300 },
            description: "对一个敌方单位造成雷系法术伤害，可攻击隐身或潜行目标，并有几率清除其隐身。",
          },
        ],
      },
    ],
  },
  {
    id: "mowang_shan",
    name: "魔王山",
    nameEn: "Demon Peak",
    role: "spell",
    roleLabel: "法术爆发",
    roleLabelEn: "Spell burst",
    summary: "高爆发法术，牺牲部分持续性换取压制。",
    summaryEn: "High-burst spells that trade continuity for pressure.",
    // The sect has 15% built-in spell critical; star power's 10% physical dodge and +2% spell critical on cast are resolved by the star talent.
    combatProfile: {
      magicCriticalChanceBps: 1_500,
    },
    paths: [
      {
        id: "eruption",
        name: "怒炎",
        nameEn: "Eruption",
        role: "spell",
        summary: "面伤与单点爆发并重。",
        summaryEn: "Balances area damage and single-target burst.",
        skills: [
          {
targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 100, targets: 4 }],
            minimumSkillLevel: 1,
            key: "flying_sand",
            label: "漫天狂沙",
            element: "earth",
            shape: "areaMagic",
            mpMultiplier: 2,
            maximumTargets: 4,
            effect: {
              kind: "damage",
              damageKind: "magic",
              basePower: 300,
              onSpellAbsorb: {
                statusId: "poison",
                remainingRounds: 4,
                amount: 240,
                chanceBps: 2_000,
              },
            },
            description: "使用土系法术攻击敌方多个目标；技能30/100级以上作用3/4个目标，攻击选中的目标触发吸收时有20%几率令其进入四回合魔法毒。",
          },
          {
            mpMultiplier: 2, minimumSkillLevel: 18,
            key: "ember_lance",
            label: "魔王真火",
            element: "fire",
            shape: "singleMagic",
            effect: {
              kind: "sequence",
              effects: [
                {
                  kind: "damage",
                  damageKind: "magic",
                  basePower: 340,
                  extraTarget: {
                    chanceBps: 1_000,
                    defeatedTargetChanceBps: 3_000,
                  },
                },
              ],
            },
            description: "使用火系法术攻击单个敌人，并有概率额外攻击一个目标。",
          },
          {
            mpMultiplier: 2.3, minimumSkillLevel: 25,
            key: "mountain_imp",
            label: "巡山小妖",
            element: "fire",
            shape: "singleMagic",
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "magic", basePower: 280, damageMultiplierBps: 7_000 }, { kind: "summon", summonId: "mountainSpirit", label: "巡山灵卫" }] },
            description: "攻击一个敌方单位，伤害结果降低30%，并召唤山精；没有可攻击目标时仍可召唤。",
          },
          {
            mpMultiplier: 6, requiresLingjue: true,
            key: "ashfall",
            label: "狂沙飞星",
            element: "earth",
            shape: "areaMagic",
            energyCost: 8,
            maximumTargets: 5,
            effect: { kind: "damage", damageKind: "magic", basePower: 240 },
            description: "怒炎流派专用：消耗8点能量，使用漫天狂沙强化攻击五个敌方单位。",
          },
        ],
      },
      {
        id: "red_flame",
        name: "赤火",
        nameEn: "Red Flame",
        role: "spell",
        summary: "持续灼压和节奏加速。",
        summaryEn: "Sustained burn pressure and tempo acceleration.",
        skills: [
          {
targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 100, targets: 4 }],
            minimumSkillLevel: 1,
            key: "flying_sand",
            label: "漫天狂沙",
            element: "earth",
            shape: "areaMagic",
            mpMultiplier: 2,
            maximumTargets: 4,
            effect: {
              kind: "damage",
              damageKind: "magic",
              basePower: 300,
              onSpellAbsorb: {
                statusId: "poison",
                remainingRounds: 4,
                amount: 240,
                chanceBps: 2_000,
              },
            },
            description: "使用土系法术攻击敌方多个目标；技能30/100级以上作用3/4个目标，攻击选中的目标触发吸收时有20%几率令其进入四回合魔法毒。",
          },
          {
            mpMultiplier: 6, requiresLingjue: true, energyCost: 8,
            key: "red_surge",
            label: "狂沙毒噬",
            element: "earth",
            shape: "areaMagic",
            maximumTargets: 4,
            effect: {
              kind: "sequence",
              effects: [
                {
                  kind: "damage",
                  damageKind: "magic",
                  basePower: 240,
                },
                { kind: "status", statusId: "poison", remainingRounds: 4, amount: 240 },
              ],
            },
            description: "赤火流派专用：攻击四个敌方单位，并使其进入四回合魔法毒。",
          },
          {
            mpMultiplier: 2, minimumSkillLevel: 18,
            key: "flame_pierce",
            label: "魔王真火",
            element: "fire",
            shape: "singleMagic",
            maximumTargets: 1,
            effect: {
              kind: "damage",
              damageKind: "magic",
              basePower: 340,
              extraTarget: {
                chanceBps: 1_000,
                defeatedTargetChanceBps: 3_000,
              },
            },
            description: "使用火系法术攻击单个敌人，并有概率额外攻击一个目标。",
          },
          {
            mpMultiplier: 2.3, minimumSkillLevel: 25,
            key: "mountain_imp",
            label: "巡山小妖",
            element: "fire",
            shape: "singleMagic",
            effect: { kind: "sequence", effects: [{ kind: "damage", damageKind: "magic", basePower: 280, damageMultiplierBps: 7_000 }, { kind: "summon", summonId: "mountainSpirit", label: "巡山灵卫" }] },
            description: "攻击一个敌方单位，伤害结果降低30%，并召唤山精；没有可攻击目标时仍可召唤。",
          },
          {
            key: "searing_curse",
            label: "赤炎咒",
            element: "fire",
            shape: "singleMagic",
            mpMultiplier: 2.5, minimumSkillLevel: 40, rageCost: 20,
            effect: {
              kind: "sequence",
              effects: [
                { kind: "drain", resource: "rage", amount: 30 },
                {
                  kind: "status",
                  statusId: "rageSuppressed",
                  remainingRounds: 3,
                  rageGainMultiplierBps: 5_000,
                },
              ],
            },
            description: "减少目标30点愤怒，三回合内持续减少气血并使其愤怒获得减半，命中当回合末额外造成法术伤害。消耗20点愤怒。",
          },
        ],
      },
    ],
  },
  {
    id: "wuliang",
    name: "无量",
    nameEn: "Boundless Mercy",
    role: "support",
    roleLabel: "团队恢复",
    roleLabelEn: "Team recovery",
    summary: "治疗、增益和回合稳定性。",
    summaryEn: "Healing, buffs, and round stability.",
    paths: [
      {
        id: "recovery",
        name: "悬壶",
        nameEn: "Recovery",
        role: "support",
        summary: "扩大治疗覆盖，保证队伍续航。",
        summaryEn: "Expand healing coverage and sustain the team.",
        skills: [
          {
element: "water", maximumTargets: 4, targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 90, targets: 4 }],
            mpMultiplier: 2, minimumSkillLevel: 1,
            key: "pure_chant",
            label: "净世梵音",
            shape: "areaMagic",
            effect: { kind: "fixedDamage", basePower: 420 },
            description: "以水系固定法术伤害攻击敌人，技能30/90级作用3/4个目标。",
          },
          {
            mpMultiplier: 3, minimumSkillLevel: 40,
            key: "spring_dew",
            label: "治愈",
            shape: "singleHeal",
            healingPowerBps: 1_000,
            // 700 at max level (skill 129), growing on the shared quadratic curve, 100 at skill 0; WEGO setting.
            effect: { kind: "heal", amount: 700, injuryAmount: 120, selfMultiplierBps: 5_000 },
            description: "恢复一名己方单位的气血与伤势。",
          },
          {
            minimumSkillLevel: 125, energyCost: 5,
            key: "fury_control",
            label: "慈悲渡世",
            shape: "singleHeal",
            mpMultiplier: 3.5,
            targetConditions: ["downed"],
            // Revival HP factor 5 on reviveHpAtSkillLevel; partial video evidence: 894 for a level 129 hero (skill 139) reads as 794 plus an unidentified flat 100.
            effect: { kind: "sequence", effects: [{ kind: "revive", hpLevelFactor: 5, injuryHpBps: 13_000 }, { kind: "soulFormula", formula: "bodhi-protection" }] },
            description: "复活一名倒地队友，恢复气血和伤势并附加渡世：免疫四次物理攻击，法术防御降低20%。",
          },
          wuliangSharedBreath,
          {
            minimumSkillLevel: 30,
            key: "revive_blessing",
            label: "往生咒",
            shape: "singleHeal",
            mpMultiplier: 4,
            targetConditions: ["downed"],
            // Revival HP factor 5 on reviveHpAtSkillLevel, measured from match videos (595/660/794 at skill 109/119/139), then the caster's healing power.
            effect: { kind: "revive", hpLevelFactor: 5, injuryHpBps: 13_000 },
            description: "复活一名倒地的己方人物，恢复部分伤势，并按治疗能力提高复活气血。",
          },
          {
            minimumSkillLevel: 25,
            key: "clear_mind",
            label: "止血",
            shape: "singleHeal",
            mpMultiplier: 2,
            effect: { kind: "heal", amount: 800, selfMultiplierBps: 5_000, overflowShieldBps: 5_000 },
            description: "恢复一名己方单位的气血，治疗溢出部分的50%转为一回合护盾。",
          },
          {
            minimumSkillLevel: 100,
            key: "pure_bodhi",
            label: "清净菩提",
            shape: "singleHeal",
            mpMultiplier: 4.5,
            energyCost: 5,
            effect: {
              kind: "sequence",
              effects: [
                { kind: "cleanse", mode: "negative", includeAlcohol: true, excludeStatusIds: ["sealed", "exorcismTower", "lightSleep", "itemSealed", "chaosSeal"] },
                { kind: "status", statusId: "qiankun", remainingRounds: 2 },
                { kind: "heal", amount: 300 },
              ],
            },
            description: "【增益辅助】解除自己或队友的非封系异常状态、属性异常状态以及酒抗和药抗，同时附加乾坤状态2回合，并恢复一定的气血。消耗魔法值（技能等级的2.5倍）与5点能量。",
          },
          wuliangLifeGuard,
          wuliangSteadyPulse,
          {
maximumTargets: 4, targetsBySkillLevel: wuliangBattleChantTargets, targetSelection: "highest-physical-attack",
            mpMultiplier: 2.5, minimumSkillLevel: 35,
            key: "mercy_mark",
            label: "伽蓝战气",
            shape: "attackBuff",
            effect: {
              kind: "status",
              statusId: "attackUp",
              remainingRounds: 5,
              roundsBySkillLevel: wuliangBattleChantRounds,
              amount: 400,
              attackScope: "physical",
            },
            description: "提高多名己方单位的物理攻击，除点选目标外优先作用于物理攻击较高者；技能35/60/90级作用2/3/4个目标，持续3/4/5回合。",
          },
          wuliangCircleOfCare,
        ],
      },
      {
        id: "benediction",
        name: "禅心",
        nameEn: "Benediction",
        role: "support",
        summary: "以团队增益换取更高回合效率。",
        summaryEn: "Trade direct recovery for stronger team tempo.",
        skills: [
          {
element: "water", maximumTargets: 4, targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 90, targets: 4 }],
            mpMultiplier: 2, minimumSkillLevel: 1,
            key: "pure_chant",
            label: "净世梵音",
            shape: "areaMagic",
            effect: { kind: "fixedDamage", basePower: 420 },
            description: "以水系固定法术伤害攻击敌人，技能30/90级作用3/4个目标。",
          },
          {
            mpMultiplier: 3, minimumSkillLevel: 40,
            key: "spring_dew",
            label: "治愈",
            shape: "singleHeal",
            healingPowerBps: 1_000,
            // 700 at max level (skill 129), growing on the shared quadratic curve, 100 at skill 0; WEGO setting.
            effect: { kind: "heal", amount: 700, injuryAmount: 120, selfMultiplierBps: 5_000 },
            description: "恢复一名己方单位的气血与伤势。",
          },
          {
            minimumSkillLevel: 125, energyCost: 5,
            key: "fury_control",
            label: "慈悲渡世",
            shape: "singleHeal",
            mpMultiplier: 3.5,
            targetConditions: ["downed"],
            // Revival HP factor 5 on reviveHpAtSkillLevel; partial video evidence: 894 for a level 129 hero (skill 139) reads as 794 plus an unidentified flat 100.
            effect: { kind: "sequence", effects: [{ kind: "revive", hpLevelFactor: 5, injuryHpBps: 13_000 }, { kind: "soulFormula", formula: "bodhi-protection" }] },
            description: "复活一名倒地队友，恢复气血和伤势并附加渡世：免疫四次物理攻击，法术防御降低20%。",
          },
          wuliangSharedBreath,
          {
            minimumSkillLevel: 30,
            key: "revive_blessing",
            label: "往生咒",
            shape: "singleHeal",
            mpMultiplier: 4,
            targetConditions: ["downed"],
            // Revival HP factor 5 on reviveHpAtSkillLevel, measured from match videos (595/660/794 at skill 109/119/139), then the caster's healing power.
            effect: { kind: "revive", hpLevelFactor: 5, injuryHpBps: 13_000 },
            description: "复活一名倒地的己方人物，恢复部分伤势，并按治疗能力提高复活气血。",
          },
          wuliangSteadyPulse,
          {
            minimumSkillLevel: 25,
            key: "clear_mind",
            label: "止血",
            shape: "singleHeal",
            mpMultiplier: 2,
            effect: { kind: "heal", amount: 800, selfMultiplierBps: 5_000, overflowShieldBps: 5_000 },
            description: "恢复一名己方单位的气血，治疗溢出部分的50%转为一回合护盾。",
          },
          {
            minimumSkillLevel: 100,
            key: "pure_bodhi",
            label: "清净菩提",
            shape: "singleHeal",
            mpMultiplier: 4.5,
            energyCost: 5,
            effect: {
              kind: "sequence",
              effects: [
                { kind: "cleanse", mode: "negative", includeAlcohol: true, excludeStatusIds: ["sealed", "exorcismTower", "lightSleep", "itemSealed", "chaosSeal"] },
                { kind: "status", statusId: "qiankun", remainingRounds: 2 },
                { kind: "heal", amount: 300 },
              ],
            },
            description: "【增益辅助】解除自己或队友的非封系异常状态、属性异常状态以及酒抗和药抗，同时附加乾坤状态2回合，并恢复一定的气血。消耗魔法值（技能等级的2.5倍）与5点能量。",
          },
          {
maximumTargets: 4, targetsBySkillLevel: wuliangBattleChantTargets, targetSelection: "highest-physical-attack",
            mpMultiplier: 2.5, minimumSkillLevel: 35,
            key: "golden_chant",
            label: "伽蓝战气",
            shape: "attackBuff",
            effect: {
              kind: "status",
              statusId: "attackUp",
              remainingRounds: 5,
              roundsBySkillLevel: wuliangBattleChantRounds,
              amount: 400,
              attackScope: "physical",
            },
            description: "提高多名己方单位的物理攻击，除点选目标外优先作用于物理攻击较高者；技能35/60/90级作用2/3/4个目标，持续3/4/5回合。",
          },
          wuliangCircleOfCare,
          {
maximumTargets: 4, targetsBySkillLevel: [{ skillLevel: 35, targets: 2 }, { skillLevel: 60, targets: 3 }, { skillLevel: 90, targets: 4 }],
            mpMultiplier: 2.5, minimumSkillLevel: 35,
            key: "quiet_step",
            label: "明王镇狱",
            shape: "speedBuff",
            effect: { kind: "sequence", effects: [{ kind: "status", statusId: "dodgeBoost", remainingRounds: 2, amountBps: 1_500, physicalOnly: true, hitRateBonusBps: 1_000 }, { kind: "heal", amount: 200 }] },
            description: "提高己方单位的物理命中与物理躲避，并恢复少量气血；技能35/60/90级作用2/3/4个目标。",
          },
          wuliangLifeGuard,
        ],
      },
    ],
  },
  {
    id: "nanhai_putuo",
    name: "南海普陀",
    nameEn: "South Sea Sanctuary",
    role: "support",
    roleLabel: "持续辅助",
    roleLabelEn: "Sustained support",
    summary: "持续治疗与友方强化。",
    summaryEn: "Sustained healing and ally reinforcement.",
    paths: [
      {
        id: "spring_rain",
        name: "春雨",
        nameEn: "Spring Rain",
        role: "support",
        summary: "稳定单点和小范围恢复。",
        summaryEn: "Reliable single-target and small-group recovery.",
        skills: [
          thunderSpiritSkill,
          {
            mpMultiplier: 2.5, minimumSkillLevel: 30,
            key: "demon_circle",
            label: "伏魔圈",
            shape: "singleMagic",
            effect: { kind: "status", statusId: "demonCircle", remainingRounds: 3, amountPerSkillLevel: 2 },
            description: "三回合内每回合末减少一个敌方单位气血（技能等级 × 2 + 固伤），并对其造成同等伤势。",
          },
          {
            mpMultiplier: 2, minimumSkillLevel: 18,
            key: "rain_touch",
            label: "莲华度世",
            shape: "singleHeal",
            effect: {
              kind: "sequence",
              effects: [
                { kind: "heal", amount: 1_000, injuryAmount: 240 },
                { kind: "status", statusId: "regeneration", remainingRounds: 3, amount: 350 },
              ],
            },
            description: "为一名己方单位恢复气血和伤势，并附加持续数回合的莲华度世恢复状态。",
          },
          {
            mpMultiplier: 4.5, minimumSkillLevel: 35, energyCost: 3,
            key: "compassion_wave",
            label: "大海无量",
            shape: "singleHeal",
            maximumTargets: 1,
            effect: { kind: "soulFormula", formula: "putuo-cashout-lotus" },
            description: "结算目标尚未生效的莲华度世持续恢复，并移除该目标的莲华度世状态。",
          },
          {
            minimumSkillLevel: 25,
            key: "kindle_life",
            label: "回魂甘露",
            shape: "singleHeal",
            mpMultiplier: 4,
            targetConditions: ["downed"],
            effect: {
              kind: "revive",
              // Revival HP factor 6 on reviveHpAtSkillLevel, measured from match videos (699/774/928 at skill 109/119/139).
              // The 950 often seen at level 119 is 850 plus an unidentified flat 100, which is not modelled here.
              hpLevelFactor: 6,
              injuryHpBps: 13_000,
            },
            description: "复活一名倒地的己方人物并恢复部分气血与伤势。",
          },
          {
targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 90, targets: 4 }],
            mpMultiplier: 3, minimumSkillLevel: 30,
            key: "rain_field",
            label: "灵贯三界",
            shape: "attackBuff",
            energyCost: 0,
            maximumTargets: 4,

            effect: { kind: "sequence", effects: [{ kind: "status", statusId: "defenseUp", remainingRounds: 2, amount: 300, defenseScope: "magic" }, { kind: "status", statusId: "damageReduction", remainingRounds: 2, amountBps: 1_500, damageKind: "magic" }, { kind: "heal", amount: 200 }] },
            description: "提高多名己方单位的法术防御、降低所受法术伤害并恢复少量气血，技能30/90级作用3/4个目标。",
          },
          ...putuoSharedSkills,
        ],
      },
      {
        id: "compassion",
        name: "慈恩",
        nameEn: "Compassion",
        role: "support",
        summary: "强化团队前排和恢复节奏。",
        summaryEn: "Reinforce the front line and recovery tempo.",
        skills: [
          {
element: "fire", maximumTargets: 4, targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 90, targets: 4 }],
            mpMultiplier: 2, minimumSkillLevel: 25,
            key: "sun_radiance",
            label: "火灵诀",
            shape: "areaMagic",
            effect: { kind: "fixedDamage", basePower: 420, injuryBps: 10_000, injuryChanceBps: 2_500 },
            description: "以火系固定法术伤害攻击敌人，25%几率造成伤势；技能30/90级作用3/4个目标。",
          },
          {
            // Native 2206 (01343 PERFORM_DATA): natural spell level 15, MP lv*2.
            // All three elemental attacks share Fire Spirit's base power.
            mpMultiplier: 2, minimumSkillLevel: 15,
            key: "water_spirit",
            label: "水灵诀",
            shape: "areaMagic",
            element: "water",
            maximumTargets: 4,
            targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 90, targets: 4 }],
            effect: { kind: "fixedDamage", basePower: 420, injuryBps: 10_000, injuryChanceBps: 2_500 },
            description: "以水系固定法术伤害攻击敌人，对普通怪物伤害增加，25%几率造成伤势；技能30/90级作用3/4个目标。",
          },
          thunderSpiritSkill,
          {
            mpMultiplier: 2, minimumSkillLevel: 18,
            key: "rain_touch",
            label: "莲华度世",
            shape: "singleHeal",
            effect: {
              kind: "sequence",
              effects: [
                { kind: "heal", amount: 1_000, injuryAmount: 240 },
                { kind: "status", statusId: "regeneration", remainingRounds: 3, amount: 350 },
              ],
            },
            description: "为一名己方单位恢复气血和伤势，并附加持续数回合的莲华度世恢复状态。",
          },
          {
targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }, { skillLevel: 90, targets: 4 }],
            mpMultiplier: 3, minimumSkillLevel: 30,
            key: "rain_field",
            label: "灵贯三界",
            shape: "attackBuff",
            energyCost: 0,
            maximumTargets: 4,

            effect: { kind: "sequence", effects: [{ kind: "status", statusId: "defenseUp", remainingRounds: 2, amount: 300, defenseScope: "magic" }, { kind: "status", statusId: "damageReduction", remainingRounds: 2, amountBps: 1_500, damageKind: "magic" }, { kind: "heal", amount: 200 }] },
            description: "提高多名己方单位的法术防御、降低所受法术伤害并恢复少量气血，技能30/90级作用3/4个目标。",
          },
          {
            minimumSkillLevel: 25,
            key: "kindle_life",
            label: "回魂甘露",
            shape: "singleHeal",
            mpMultiplier: 4,
            targetConditions: ["downed"],
            effect: {
              kind: "revive",
              // Revival HP factor 6 on reviveHpAtSkillLevel, measured from match videos (699/774/928 at skill 109/119/139).
              // The 950 often seen at level 119 is 850 plus an unidentified flat 100, which is not modelled here.
              hpLevelFactor: 6,
              injuryHpBps: 13_000,
            },
            description: "复活一名倒地的己方人物并恢复部分气血与伤势。",
          },
          {
            mpMultiplier: 4.5, minimumSkillLevel: 35, energyCost: 3,
            key: "compassion_wave",
            label: "大海无量",
            shape: "singleHeal",
            maximumTargets: 1,
            effect: { kind: "soulFormula", formula: "putuo-cashout-lotus" },
            description: "结算目标尚未生效的莲华度世持续恢复，并移除该目标的莲华度世状态。",
          },
          ...putuoSharedSkills,
        ],
      },
    ],
  },
  {
    id: "pansi_ling",
    name: "盘丝岭",
    nameEn: "Silkweb Ridge",
    role: "control",
    roleLabel: "封控干扰",
    roleLabelEn: "Seal and interference",
    summary: "用封印、减速和持续伤害拆解敌方行动。",
    summaryEn: "Disrupt enemy action with seals, slows, and damage over time.",
    paths: [
      {
        id: "silk_bind",
        name: "曼舞",
        nameEn: "Silk Bind",
        role: "control",
        summary: "稳定封印与速度控制。",
        summaryEn: "Reliable seals and speed control.",
        skills: pansiSkills,
      },
      {
        id: "mourning_song",
        name: "挽歌",
        nameEn: "Mourning Song",
        role: "control",
        summary: "以中毒和封锁拖慢战局。",
        summaryEn: "Slow the battle through poison and lockdown.",
        skills: pansiSkills,
      },
    ],
  },
  {
    id: "tianmo_li",
    name: "天魔里",
    nameEn: "Shadow Hamlet",
    role: "control",
    roleLabel: "高速物控",
    roleLabelEn: "Swift physical control",
    summary: "用速度换取先手、物理压力和封印。",
    summaryEn: "Convert speed into initiative, physical pressure, and seals.",
    combatProfile: {
      tianmoStealthDamageBonusBps: 1_000,
    },
    paths: [
      {
        id: "shadow_strike",
        name: "暗袭",
        nameEn: "Shadow Strike",
        role: "physical",
        summary: "高速单点与双目标打击。",
        summaryEn: "Fast single-target and two-target strikes.",
        skills: [
          {
            // Native 1523 (01343 PERFORM_DATA): assassination level 30, MP lv*2; damage coefficient and status chance are WEGO settings; observed in recordings: fire and thunder weakness last 2 rounds and land on about half of hits.
            mpMultiplier: 2, minimumSkillLevel: 30,
            key: "fire_thunder_slash", label: "火雷斩", shape: "singlePhysical",
            effect: { kind: "sequence", effects: [
              { kind: "damage", damageKind: "physical", basePower: 300 },
              { kind: "status", statusId: "fireThunderWeak", remainingRounds: 2, amountBps: 3_000, chanceBps: 5_000 },
            ] },
            description: "近战物理攻击一个敌人，并可能使其进入火雷虚弱2回合：受到的火系和雷系法术伤害结果增加30%。",
          },
          {
            // Native 1524: same table and conditions as Huolei Zhan, with weakness changed to water and earth.
            mpMultiplier: 2, minimumSkillLevel: 30,
            key: "water_earth_slash", label: "水土斩", shape: "singlePhysical",
            effect: { kind: "sequence", effects: [
              { kind: "damage", damageKind: "physical", basePower: 300 },
              { kind: "status", statusId: "waterEarthWeak", remainingRounds: 2, amountBps: 3_000, chanceBps: 5_000 },
            ] },
            description: "近战物理攻击一个敌人，并可能使其进入水土虚弱2回合：受到的水系和土系法术伤害结果增加30%。",
          },
          lurePoisonSkill,
          {
            mpMultiplier: 2, minimumSkillLevel: 15, minimumHpBps: 5000,
            key: "night_blade",
            label: "镰鼬斩",
            shape: "singlePhysical",
            effect: {
              kind: "sequence",
              effects: [
                { kind: "multiDamage", accuracyCheck: "per-hit", damageKind: "physical", basePower: 150, hits: 2 },
                { kind: "status", statusId: "poison", remainingRounds: 2, amount: 200, chanceBps: 3_000 },
              ],
            },
            description: "连续两次物理攻击同一目标，并有机会附加植物毒。",
          },
          {
            minimumSkillLevel: 60,
            key: "shadow_backstab",
            label: "背刺",
            shape: "singlePhysical",
            requiresStatus: "stealthed",
            mpMultiplier: 2.5,
            effect: { kind: "damage", damageKind: "physical", basePower: 300 },
            description: "潜行下对一个敌方单位造成近战物理伤害；使用后有40%概率获得非潜行使用影风车、吹矢、背刺的窗口。",
          },
          {
            mpMultiplier: 1.5, minimumSkillLevel: 50,
            key: "shadow_fan", physicalRange: "ranged",
            label: "影风车",
            shape: "singlePhysical",
            requiresStatus: "stealthed",
            tags: ["physical", "hidden-weapon"],
            effect: {
              kind: "sequence",
              effects: [
                // Per-hit base damage of hidden weapons still uses the current WEGO setting; the native text only publishes hit count and durability cost.
                { kind: "multiDamage", accuracyCheck: "per-hit", damageKind: "physical", basePower: 200, hits: 3, hitsBySkillLevel: [{ skillLevel: 75, hits: 4 }, { skillLevel: 100, hits: 5 }] },
              ],
            },
            description: "潜行下使用暗器连续攻击同一目标；技能75级以上攻击4次、100级以上攻击5次。使用后有30%概率获得非潜行使用影风车、吹矢、背刺的窗口。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 70,
            key: "vanish_step", label: "空蝉之术", shape: "speedBuff", targetSide: "none", maximumTargets: 0,
            effect: { kind: "soulFormula", formula: "empty-cicada" },
            description: "自身获得法术及特技免疫，但降低物理防御。",
          },
          {
            mpMultiplier: 2, minimumSkillLevel: 1,
            key: "silent_kill", label: "纲切", shape: "areaPhysical", physicalRange: "ranged",
            maximumTargets: 2, targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }],
            tags: ["physical"],
            effect: { kind: "damage", damageKind: "physical", basePower: 340 },
            description: "以远程物理攻击多个敌方目标；技能30级以上作用3个目标，玩家对战中的伤害结果减半。",
          },
          {
            // Native 1522 illusion seal and shadow bind share skid 1045; level 20 and MP level x 2 come from the shadow bind record, lasting 3 rounds.
            mpMultiplier: 2, minimumSkillLevel: 20,
            key: "illusion_seal", label: "幻术封印", shape: "seal",
            effect: { kind: "status", statusId: "itemSealed", remainingRounds: 3, sealRoundsBySkillLevel: true, chanceBps: 6_000 },
            description: "封印一个敌方目标，令其无法使用物品；不影响其他行动，可与其他封印同时存在。",
          },
        ],
      },
      {
        id: "swift_seal",
        name: "影缚",
        nameEn: "Swift Seal",
        role: "control",
        summary: "先手封印和速度扰动。",
        summaryEn: "First-turn seals and speed disruption.",
        skills: [
          lurePoisonSkill,
          {
            minimumSkillLevel: 1,
            key: "thousand_needles",
            label: "雨露千本",
            shape: "areaPhysical",
            physicalRange: "ranged",
            mpMultiplier: 2,
            maximumTargets: 7,
            targetsBySkillLevel: [
              { skillLevel: 30, targets: 3 }, { skillLevel: 75, targets: 4 }, { skillLevel: 100, targets: 5 },
              { skillLevel: 110, targets: 6 }, { skillLevel: 125, targets: 7 },
            ],
            // Physical hidden weapons are not automatically treated as "selected first target plus random fill"; target count follows the skill level table only when declared explicitly.
            targetSelection: "selected-plus-random",
            effect: { kind: "sequence", effects: [
              // The native text only confirms hidden weapon attack and target count; fixed damage uses the current WEGO setting.
              { kind: "fixedDamage", basePower: 500 },
              { kind: "status", statusId: "poison", remainingRounds: 3, amount: 200, chanceBps: 3_000 },
            ] },
            description: "使用暗器攻击并可能附加植物毒；技能30/75/100/110/125级作用3/4/5/6/7个目标，普通怪物伤害结果加倍。",
          },
          {
            mpMultiplier: 3, minimumSkillLevel: 30,
            key: "shadow_bind",
            label: "魔笛",
            shape: "seal",
            effect: {
              kind: "status",
              statusId: "sealed",
              remainingRounds: 3, sealRoundsBySkillLevel: true,
              chanceBps: 5_000,
              restriction: "physicalAndSpell",
            },
            description: "同时封印一个敌方目标的物理和法术行动。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 18,
            key: "darting_slow", label: "乱心术", shape: "seal",
            effect: { kind: "status", statusId: "sealed", restriction: "skills", remainingRounds: 3, sealRoundsBySkillLevel: true, chanceBps: 6_000 },
            description: "封印一个敌方目标的技能行动，仍可普通攻击、使用愤怒特技或物品。",
          },
          {
            mpMultiplier: 1, minimumSkillLevel: 80,
            key: "dark_cut", physicalRange: "ranged", label: "吹矢", shape: "singlePhysical", tags: ["physical", "hidden-weapon"], requiresStatus: "stealthed",
            // The native text confirms each hit may stack magic poison; per-hit poisoning is handled by the resolver by skill id.
            effect: { kind: "multiDamage", accuracyCheck: "per-hit", damageKind: "physical", basePower: 200, hits: 3 },
            description: "潜行下使用暗器连续攻击目标3次，每次可能附加可叠加的魔法毒；使用后有50%概率获得非潜行使用影风车、吹矢、背刺的窗口。",
          },
          {
            mpMultiplier: 4, requiresLingjue: true, energyCost: 8, actionSpeedMultiplierBps: 13000,
            key: "venom_ward", label: "毒心术", shape: "seal",
            effect: { kind: "sequence", effects: [
              { kind: "status", statusId: "sealed", restriction: "skills", remainingRounds: 3, sealRoundsBySkillLevel: true, chanceBps: 6_000 },
              { kind: "status", statusId: "venomWard", remainingRounds: 3, applyTo: "source" },
            ] },
            description: "封印一个敌方目标的技能行动；命中后自身获得3回合毒心，受攻击时令攻击者中植物毒。",
          },
          {
            // Native 1522 illusion seal and shadow bind share skid 1045; level 20 and MP level x 2 come from the shadow bind record, lasting 3 rounds.
            mpMultiplier: 2, minimumSkillLevel: 20,
            key: "illusion_seal", label: "幻术封印", shape: "seal",
            effect: { kind: "status", statusId: "itemSealed", remainingRounds: 3, sealRoundsBySkillLevel: true, chanceBps: 6_000 },
            description: "封印一个敌方目标，令其无法使用物品；不影响其他行动，可与其他封印同时存在。",
          },
          {
            mpMultiplier: 3, minimumSkillLevel: 35,
            key: "haste_of_night", label: "忍犬", shape: "speedBuff", targetSide: "none", maximumTargets: 0,
            effect: { kind: "soulFormula", formula: "ninja-hound" },
            description: "召唤一只忍犬：吸蓝、驱鬼攻击或嘲讽保护三种类型随机其一。",
          },
        ],
      },
    ],
  },
  {
    id: "zhenyuan_wuzhuang",
    name: "镇元五庄",
    nameEn: "Zhenyuan Grove",
    role: "physical",
    roleLabel: "剑意多面",
    roleLabelEn: "Flexible swordplay",
    summary: "在物理输出、辅助和封控之间切换。",
    summaryEn: "Shift between physical output, support, and control.",
    combatProfile: {
      swordIntentAbnormalDamagePerStatusBps: 500,
      lifeBreathHealingBonusBps: 1_000,
    },
    paths: [
      {
        id: "sword_intent",
        name: "剑意",
        nameEn: "Sword Intent",
        role: "physical",
        summary: "兼具单点和面伤的物理方案。",
        summaryEn: "A physical kit with single-target and area pressure.",
        skills: [
          {
            mpMultiplier: 2.3, minimumSkillLevel: 18,
            key: "sword_point",
            label: "穿云斩",
            shape: "singlePhysical",
            minimumHpBps: 5000,
            effect: { kind: "multiDamage", accuracyCheck: "per-hit", damageKind: "physical", basePower: 0, hits: 2 },
            description: "当前气血至少为上限的50%时，对同一个敌方目标连续进行两次物理攻击。",
          },
          {
            mpMultiplier: 4, minimumSkillLevel: 140, energyCost: 5,
            key: "moonlit_break",
            label: "星月破云",
            shape: "singlePhysical",
            actionSpeedMultiplierBps: 18000,
            effect: { kind: "sequence", effects: [
              { kind: "damage", damageKind: "physical", basePower: 320 },
              // The native text only confirms attack increased; amount and rounds use current WEGO settings.
              { kind: "status", statusId: "attackUp", remainingRounds: 3, amountBps: 2_000, attackScope: "physical", applyTo: "source" },
            ] },
            description: "以180%出手速率攻击一个敌方单位，攻击后自身获得3回合星月状态并提高20%物理攻击；星月状态的气血限制豁免由后续结算处理。",
          },
          {
actionSpeedMultiplierBps: 18000,
            mpMultiplier: 3, minimumSkillLevel: 100,
            key: "smoke_reversal",
            label: "御烟破",
            shape: "singlePhysical",
            energyCost: 4,
            rageCost: 0,
            tags: ["physical"],
            effect: {
              kind: "damage",
              damageKind: "physical",
              basePower: 300,
              sourceHealTarget: "lowestAlly",
              sourceHealBps: 5_000,
              sourceHealInjuryBps: 5_000,
            },
            description: "消耗4点能量攻击一个敌方单位，将实际伤害的50%转为己方当前气血最低目标的气血与伤势恢复，不消耗愤怒。",
          },
          {
            mpMultiplier: 2, minimumSkillLevel: 1,
            key: "sword_rain",
            label: "天罡剑气",
            shape: "areaPhysical",
            maximumTargets: 2,
            targetsBySkillLevel: [{ skillLevel: 30, targets: 3 }],
            effect: { kind: "damage", damageKind: "physical", basePower: 0 },
            description: "物理攻击多个敌方目标；技能30级以上作用3个目标，没有气血限制。",
          },
          {
            mpMultiplier: 4, requiresLingjue: true,
            key: "rooted_edge", label: "太极剑法", shape: "singlePhysical", minimumHpBps: 5000, energyCost: 8,
            effect: { kind: "sequence", effects: [
              { kind: "multiDamage", accuracyCheck: "per-hit", damageKind: "physical", basePower: 0, hits: 4, damageMultiplierBps: 13_000 },
              { kind: "status", statusId: "skillLocked", remainingRounds: 2, applyTo: "source" },
            ] }, description: "以两次穿云斩连续攻击，伤害结果增加30%；要求自身气血至少50%，下回合不能使用技能。",
          },
          {
            minimumSkillLevel: 30,
            key: "life_breath", label: "生生不息", shape: "groupHeal", mpMultiplier: 3, maximumTargets: 3,
            targetsBySkillLevel: [{ skillLevel: 60, targets: 3 }, { skillLevel: 90, targets: 4 }, { skillLevel: 120, targets: 5 }],
            effect: { kind: "soulFormula", formula: "sect-regeneration" },
            description: "使多个友方在接下来的回合持续恢复气血；技能60/90/120级作用3/4/5个目标。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 25,
            key: "break_seal", label: "解咒术", shape: "attackBuff", actionSpeedMultiplierBps: 13000,
            effect: { kind: "soulFormula", formula: "break-fangcun-seal" },
            description: "高速解除一个友方携带的七星方寸封印。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 20,
            key: "purify_poison", label: "驱毒术", shape: "attackBuff", actionSpeedMultiplierBps: 13000,
            effect: { kind: "soulFormula", formula: "purify-poison" },
            description: "以130%出手速率解除一个友方携带的毒类状态，并附加3回合免疫毒类异常的抗毒状态。",
          },
        ],
      },
      {
        id: "heavenly_seal",
        name: "乾坤",
        nameEn: "Heavenly Seal",
        role: "control",
        summary: "用封印和辅助保护关键回合。",
        summaryEn: "Protect key rounds with seals and support.",
        skills: [
          {
            minimumSkillLevel: 1,
            // Reference client data PERFORM_DATA 2412/skid1085; amounts reuse existing WEGO settings for fixed damage and hit reduction.
            key: "illusion_spell", label: "迷幻术", shape: "areaMagic", element: "fire", maximumTargets: 3, mpMultiplier: 2.5,
            effect: { kind: "sequence", effects: [
              { kind: "fixedDamage", basePower: 420 },
              { kind: "status", statusId: "accuracyDown", remainingRounds: 2, amountBps: 1_000 },
            ] }, description: "火系固定伤害并使目标物理命中率降低10%，持续两回合。PvE 额外作用一个目标，只有普通非挑战 PvE 中玩家方对敌方的固定伤害翻倍。",
          },
          {
            minimumSkillLevel: 30,
            key: "life_breath", label: "生生不息", shape: "groupHeal", mpMultiplier: 3, maximumTargets: 3,
            targetsBySkillLevel: [{ skillLevel: 60, targets: 3 }, { skillLevel: 90, targets: 4 }, { skillLevel: 120, targets: 5 }],
            effect: { kind: "soulFormula", formula: "sect-regeneration" },
            description: "使多个友方在接下来的回合持续恢复气血；技能60/90/120级作用3/4/5个目标。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 25,
            key: "break_seal", label: "解咒术", shape: "attackBuff", actionSpeedMultiplierBps: 13000,
            effect: { kind: "soulFormula", formula: "break-fangcun-seal" },
            description: "高速解除一个友方携带的七星方寸封印。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 20,
            key: "purify_poison", label: "驱毒术", shape: "attackBuff", actionSpeedMultiplierBps: 13000,
            effect: { kind: "soulFormula", formula: "purify-poison" },
            description: "以130%出手速率解除一个友方携带的毒类状态，并附加3回合免疫毒类异常的抗毒状态。",
          },
          {
            minimumSkillLevel: 20, minimumHpBps: 2000,
            key: "mana_focus",
            label: "凝神聚气",
            shape: "singleHeal",
            mpMultiplier: 0,
            effect: { kind: "sequence", effects: [{ kind: "manaRestore", amount: 500 }, { kind: "selfDamage", amount: 30, hpBps: 0, basis: "current" }] },
            description: "恢复一名己方单位的魔法。施放消耗30点气血。",
          },
          {
            minimumSkillLevel: 140, energyCost: 9,
            key: "star_dust_return",
            label: "星尘归神",
            shape: "groupHeal",
            mpMultiplier: 0,
            maximumTargets: 5,
            targetSelection: "all-allies",
            effect: { kind: "sequence", effects: [{ kind: "manaRestore", amount: 400 }, { kind: "selfDamage", hpBps: 1000, basis: "current" }] },
            description: "恢复所有己方单位的魔法。施放消耗当前气血的10%；处于生生不息状态的目标额外恢复20%。",
          },
          {
            minimumSkillLevel: 60, energyCost: 5,
            key: "sun_moon_harmony",
            label: "日月同辉",
            shape: "attackBuff",
            targetSide: "any",
            tags: ["physical", "support", "control"],
            mpMultiplier: 3,
            effect: {
              kind: "sunMoonHarmony",
              enemyBasePower: 26,
              magicImmuneRounds: 1,
              allyDefenseDownRounds: 1,
              allyDefenseDownAmount: 30,
            },
            description: "对敌方造成物理伤害并使自身一回合免疫敌方法术，同时降低自身物理防御30%；对友方施加一回合法术护罩并降低其物理防御30%。",
          },
          {
            minimumSkillLevel: 70, energyCost: 5, actionSpeedMultiplierBps: 11000,
            key: "seven_star_revival",
            label: "七星还魂",
            shape: "attackBuff",
            targetKind: "hero",
            excludesSelf: true,
            mpMultiplier: 3,
            effect: { kind: "status", statusId: "divineBlessing", remainingRounds: 2, hpPercentBps: 4_000 },
            description: "使另一名存活的己方人物获得两回合神佑。受到致命伤害时自动复活一次，并消耗神佑。",
          },
          {
            mpMultiplier: 3, minimumSkillLevel: 35,
            key: "heaven_lock",
            label: "袖里乾坤",
            shape: "seal",
            effect: {
              kind: "status",
              statusId: "sealed",
              remainingRounds: 3, sealRoundsBySkillLevel: true,
              chanceBps: 4_000,
              restriction: "all",
            },
            description: "令对手一定回合内无法使用技能、特技和物理攻击，仍可防御或使用物品。",
          },
          {
            minimumSkillLevel: 130, energyCost: 4,
            key: "four_symbols_return",
            label: "四象同归",
            shape: "speedBuff",
            mpMultiplier: 3.5,
            effect: {
              kind: "statusTransfer",
              mode: "negativeToSource",
            },
            description: "将一名己方单位的普通负面状态转移到自己身上，包含封印并保留状态来源与剩余回合。",
          },
          {
            mpMultiplier: 5, minimumSkillLevel: 125,
            key: "sword_spirit",
            label: "化气为剑",
            shape: "speedBuff",
            targetSide: "none",
            maximumTargets: 0,
            energyCost: 5,
            tags: ["support"],
            effect: {
              kind: "summon",
              summonId: "swordSpirit",
              label: "剑灵",
            },
            description: "消耗能量召唤剑灵；剑灵每两回合可在队友受到致命伤害时保护一次。",
          },
          {
            mpMultiplier: 4, requiresLingjue: true,
            key: "sword_guardian",
            label: "剑引乾坤",
            shape: "speedBuff",
            targetSide: "none",
            maximumTargets: 0,
            energyCost: 10,
            rageCost: 70,
            tags: ["support", "rage"],
            effect: {
              kind: "summon",
              summonId: "swordGuardian",
              label: "仙剑",
            },
            description: "消耗能量与愤怒召唤仙剑；仙剑每回合可为一名己方队友拦截一次致命伤害。",
          },
        ],
      },
    ],
  },
  {
    id: "qixing_fangcun",
    name: "七星方寸",
    nameEn: "Seven-Star Talisman",
    role: "control",
    roleLabel: "咒控封印",
    roleLabelEn: "Curse control",
    summary: "以封印、减速和咒伤让敌方失去行动质量。",
    summaryEn: "Take away enemy action quality with seals, slows, and curses.",
    combatProfile: {
      sealChanceBonusWhenNoEnemySealedBps: 1_000,
      qixingCurseDamageBonusBps: 1_000,
    },
    paths: [
      {
        id: "curse_script",
        name: "咒魂",
        nameEn: "Curse Script",
        role: "spell",
        summary: "法术输出与持续咒伤。",
        summaryEn: "Spell damage with persistent curses.",
        skills: [
          {
            mpMultiplier: 2.5, minimumSkillLevel: 18,
            key: "armor_break",
            label: "追魂破甲",
            shape: "seal",
            effect: {
              kind: "sequence",
              effects: [
                { kind: "status", statusId: "sealed", remainingRounds: 3, sealRoundsBySkillLevel: true, chanceBps: 6_000, restriction: "skills" },
                {
                  kind: "status",
                  statusId: "defenseDown",
                  // Native 1410 only says "lowers physical defense", with no amount or duration; 200 points and 2 rounds are a WEGO setting, unconfirmed.
                  remainingRounds: 2,
                  amount: 200,
                  defenseScope: "physical",
                  requiresStatus: "sealed",
                },
              ],
            },
            description: "封印一个敌方目标的技能行动，并降低其物理防御。目标仍可普通攻击、使用愤怒特技或物品。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 35,
            key: "soul_seal",
            label: "离魂失心",
            shape: "seal",
            effect: {
              kind: "sequence",
              effects: [
                { kind: "status", statusId: "sealed", remainingRounds: 3, sealRoundsBySkillLevel: true, chanceBps: 6_000, restriction: "skills" },
                {
                  kind: "status",
                  statusId: "attackDown",
                  remainingRounds: 2,
                  amount: 200,
                  attackScope: "magic",
                  requiresStatus: "sealed",
                },
              ],
            },
            description: "封印一个敌方单位的技能行动，并降低其法术攻击。",
          },
          {
            mpMultiplier: 4, requiresLingjue: true,
            key: "curse_mark",
            label: "雷法符",
            shape: "poison",
            energyCost: 8,
            effect: { kind: "status", statusId: "spellMarked", remainingRounds: 3, amount: 24, damageRatioBps: 2_400 },
            description: "消耗 8 点能量，使一个敌方单位进入三回合雷法符；本回合受到过法术伤害时，回合末追加一次神霄雷法，倒地后状态消失。",
          },
          heavenlyThunderSkill,
          taiyiThunderSkill,
          {
            // Native 1402: min_sklv 10.
            mpMultiplier: 2, minimumSkillLevel: 10,
            key: "star_bolt",
            label: "神霄雷法",
            element: "thunder",
            shape: "singleMagic",
            effect: { kind: "damage", damageKind: "magic", basePower: 340 },
            description: "对一个敌方单位造成雷系法术伤害；雷法符由咒魂的独立异常干扰技能施加。",
          },
        ],
      },
      {
        id: "talisman_guard",
        name: "天师",
        nameEn: "Talisman Guard",
        role: "control",
        summary: "以咒控为主，也能补充法术伤害。",
        summaryEn: "Control first, with supplemental spell damage.",
        skills: [
          {
            mpMultiplier: 2.5, minimumSkillLevel: 18,
            key: "armor_break",
            label: "追魂破甲",
            shape: "seal",
            effect: {
              kind: "sequence",
              effects: [
                { kind: "status", statusId: "sealed", remainingRounds: 3, sealRoundsBySkillLevel: true, chanceBps: 6_000, restriction: "skills" },
                {
                  kind: "status",
                  statusId: "defenseDown",
                  // Native 1410 only says "lowers physical defense", with no amount or duration; 200 points and 2 rounds are a WEGO setting, unconfirmed.
                  remainingRounds: 2,
                  amount: 200,
                  defenseScope: "physical",
                  requiresStatus: "sealed",
                },
              ],
            },
            description: "封印一个敌方目标的技能行动，并降低其物理防御。目标仍可普通攻击、使用愤怒特技或物品。",
          },
          {
            mpMultiplier: 4, minimumSkillLevel: 30, energyCost: 4,
            key: "heavenly_seal",
            label: "缥缈符",
            shape: "speedBuff",
            targetSide: "none",
            maximumTargets: 0,
            effect: {
              kind: "status",
              statusId: "firstAttackImmune",
              remainingRounds: 2,
              applyTo: "source",
            },
            description: "为自身施加两回合缥缈符；每回合首次受到敌方攻击或诅咒时免疫。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 35,
            key: "returning_seal",
            label: "离魂失心",
            shape: "seal",
            effect: {
              kind: "sequence",
              effects: [
                { kind: "status", statusId: "sealed", remainingRounds: 3, sealRoundsBySkillLevel: true, chanceBps: 6_000, restriction: "skills" },
                {
                  kind: "status",
                  statusId: "attackDown",
                  remainingRounds: 2,
                  amount: 200,
                  attackScope: "magic",
                  requiresStatus: "sealed",
                },
              ],
            },
            description: "封印一个敌方单位的技能行动，并降低其法术攻击。",
          },
          {
            mpMultiplier: 2.8, minimumSkillLevel: 25,
            key: "binding_light",
            label: "失魂落魄",
            shape: "seal",
            effect: { kind: "status", statusId: "sealed", remainingRounds: 3, sealRoundsBySkillLevel: true, chanceBps: fangcunDoubleSealChanceBps, restriction: "physicalAndSpell" },
            description: "封印一个敌方单位的普通攻击、物理技能和法术（含治疗与封印），仍可使用愤怒特技或物品。",
          },
          {
            mpMultiplier: 4, requiresLingjue: true, energyCost: 8,
            key: "talisman_focus",
            label: "追命符",
            shape: "seal",
            effect: { kind: "soulFormula", formula: "fangcun-chase-seal" },
            description: "封印目标技能并降低双防20%，自身也被封印技能；目标当回合倒地时，自身封印缩短两回合。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 35,
            key: "divine_seal",
            label: "特技封印",
            shape: "seal",
            effect: {
              kind: "status",
              statusId: "sealed",
              restriction: "rage",
              remainingRounds: 3, sealRoundsBySkillLevel: true,
              chanceBps: 6_000,
            },
            description: "天师专属封印，限制目标使用愤怒特技，不限制消耗愤怒的门派技能。",
          },
          heavenlyThunderSkill,
          taiyiThunderSkill,
          {
            mpMultiplier: 2.5, minimumSkillLevel: 20,
            key: "chaos_seal",
            label: "乱神",
            shape: "seal",
            effect: { kind: "status", statusId: "chaosSeal", remainingRounds: 1, chanceBps: fangcunDoubleSealChanceBps },
            description: "按双封命中判定，仅当回合生效。技能和物理攻击改为对随机敌人普攻。用药、召唤、保护、防御、逃跑和装备愤怒特技仍可执行。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 40,
            key: "soul_lock",
            label: "镇魂符",
            shape: "seal",
            targetConditions: ["active", "downed", "ghost"],
            effect: { kind: "soulFormula", formula: "fangcun-ghost-seal" },
            description: "天师专属镇魂封印，只作用于鬼魂召唤兽；鬼魂目标倒地或之后倒地时直接离场。",
          },
          {
            mpMultiplier: 6, minimumSkillLevel: 140, energyCost: 9,
            key: "dream_sleep",
            label: "梦境主宰",
            shape: "areaMagic",
            maximumTargets: 7,
            minimumTargets: 1,
            targetSelection: "selected-plus-random",
            effect: { kind: "soulFormula", formula: "fangcun-dream-sleep" },
            description: "以选中目标为首，随机选满7个敌方单位（不足7个时全部选中），逐个独立判定是否睡眠2回合；选中目标命中率提高，连续使用或敌方不足4人时成功率降低，自身速度降低20%两回合。",
          },
        ],
      },
    ],
  },
  {
    id: "wuming_gu",
    name: "无名谷",
    nameEn: "Nameless Vale",
    role: "physical",
    roleLabel: "风行物理",
    roleLabelEn: "Wind physical",
    summary: "以机动和灵活增益完成物理支援。",
    summaryEn: "Use mobility and flexible buffs to support physical pressure.",
    paths: [
      {
        id: "wind_guard",
        name: "风护",
        nameEn: "Wind Guard",
        role: "physical",
        summary: "以基础物理攻击与灭魂支援全队。",
        summaryEn: "Support the team with physical attacks and soul erasure.",
        skills: [
          {
            mpMultiplier: 2, minimumSkillLevel: 1,
            key: "wind_cut", physicalRange: "ranged", label: "天刀破阵", shape: "areaPhysical", maximumTargets: 2,
            targetsBySkillLevel: [{ skillLevel: 0, targets: 3 }], targetsBySkillLevelVsSystemOnly: true,
            effect: { kind: "damage", damageKind: "physical", basePower: 230 },
            description: "物理攻击两个目标；对系统敌人时额外作用一个目标。",
          },
          {
            mpMultiplier: 3, minimumSkillLevel: 65, energyCost: 4,
            key: "wind_blessing", label: "灭魂印", shape: "singlePhysical", targetSide: "enemy",
            maximumTargets: 1, minimumTargets: 0,
            effect: { kind: "soulFormula", formula: "wind-blessing" },
            description: "物理攻击敌方目标，伤害结果降低30%；自身获得两回合灭魂，并令两名力量或魔力比例较高的友方玩家获得一回合灭魂；无目标时直接给自身使用灭魂印。",
          },
          {
            key: "dance_formation", label: "舞阵", shape: "attackBuff", targetSide: "ally",
            maximumTargets: 4, minimumTargets: 1, mpMultiplier: 2.5,
            targetsBySkillLevel: [{ skillLevel: 60, targets: 3 }, { skillLevel: 90, targets: 4 }],
            effect: { kind: "status", statusId: "danceFormation", remainingRounds: 3, damageBonusBps: 1_000 },
            description: "为己方目标施加舞阵；技能60级作用三个目标，90级作用四个目标，基础持续三回合，造成伤害提高10%。",
          },
          {
            mpMultiplier: 2, minimumSkillLevel: 18,
            key: "harvest", label: "锢神", shape: "singlePhysical",
            effect: { kind: "twoStageDamage", damageKind: "physical", firstBasePower: 300, secondBasePower: 300,
              sameTargetChanceBps: 10_000, blockedSameTargetChanceBps: 10_000,
              damageTags: ["revive-ignored"], followUpRequiresStatus: "moonEcho" },
            description: "强力物理攻击，无视复活和保命；携带迟月状态时追加攻击并消耗状态，攻击玩家时追加伤害为70%。",
          },
          {
            mpMultiplier: 2, minimumSkillLevel: 40, energyCost: 4,
            key: "soul_rush", label: "归原", shape: "singlePhysical",
            effect: { kind: "sequence", effects: [
              { kind: "damage", damageKind: "physical", basePower: 300 },
              { kind: "cleanse", mode: "positive", maximumStatuses: 1, randomSingle: true },
              { kind: "cleanse", mode: "negative", maximumStatuses: 1, randomSingle: true },
              { kind: "cleanse", mode: "all", chanceBps: 5_000 },
            ] }, description: "物理攻击后必驱散一个正面和一个负面状态，其余可驱散状态各有50%概率驱散。",
          },
        ],
      },
      {
        id: "soul_harvest",
        name: "夺萃",
        nameEn: "Soul Harvest",
        role: "physical",
        summary: "强化单点收割与持续物理压制。",
        summaryEn: "Strengthen single-target finishing and sustained pressure.",
        skills: [
          {
            mpMultiplier: 2, minimumSkillLevel: 18,
            key: "harvest", label: "锢神", shape: "singlePhysical",
            effect: { kind: "twoStageDamage", damageKind: "physical", firstBasePower: 300, secondBasePower: 300,
              sameTargetChanceBps: 10_000, blockedSameTargetChanceBps: 10_000,
              damageTags: ["revive-ignored"], followUpRequiresStatus: "moonEcho" },
            description: "强力物理攻击，无视复活和保命；携带迟月状态时追加攻击并消耗状态，攻击玩家时追加伤害为70%。",
          },
          {
            key: "dance_formation", label: "舞阵", shape: "attackBuff", targetSide: "ally",
            maximumTargets: 4, minimumTargets: 1, mpMultiplier: 2.5,
            targetsBySkillLevel: [{ skillLevel: 60, targets: 3 }, { skillLevel: 90, targets: 4 }],
            effect: { kind: "status", statusId: "danceFormation", remainingRounds: 3, damageBonusBps: 1_000 },
            description: "为己方目标施加舞阵；技能60级作用三个目标，90级作用四个目标，基础持续三回合，造成伤害提高10%。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 95,
            key: "moon_preparation", label: "迟月破击", shape: "singlePhysical", energyCost: 5,
            effect: { kind: "sequence", effects: [
              { kind: "damage", damageKind: "physical", basePower: 160 },
              { kind: "status", statusId: "moonEcho", remainingRounds: 3, applyTo: "source" },
            ] }, description: "物理攻击并获得三回合迟月；下一次锢神追加一次攻击。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 140,
            key: "moon_strike", label: "千刃袭魂", shape: "singlePhysical", energyCost: 6,
            effect: { kind: "sequence", effects: [
              { kind: "damage", damageKind: "physical", basePower: 360 },
              { kind: "status", statusId: "reviveBlocked", remainingRounds: 3 },
            ] }, description: "物理攻击并附加三回合晦命；晦命期间目标不能触发复活、保命和不屈，攻击后随机追加一次攻击。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 130,
            key: "void_dash", physicalRange: "ranged", label: "云龙三现", shape: "singlePhysical", energyCost: 5,
            effect: { kind: "soulFormula", formula: "wuming-cloud-triple" },
            description: "连续发动三次物理攻击，除选中目标外优先攻击敌方宠物。",
          },
          {
            mpMultiplier: 2, minimumSkillLevel: 1,
            key: "falling_edge", physicalRange: "ranged", label: "天刀破阵", shape: "areaPhysical", maximumTargets: 2,
            targetsBySkillLevel: [{ skillLevel: 0, targets: 3 }], targetsBySkillLevelVsSystemOnly: true,
            effect: { kind: "damage", damageKind: "physical", basePower: 230 },
            description: "物理攻击两个目标；对系统敌人时额外作用一个目标。",
          },
          {
            mpMultiplier: 2, minimumSkillLevel: 40, energyCost: 4,
            key: "soul_rush", label: "归原", shape: "singlePhysical",
            effect: { kind: "sequence", effects: [
              { kind: "damage", damageKind: "physical", basePower: 300 },
              { kind: "cleanse", mode: "positive", maximumStatuses: 1, randomSingle: true },
              { kind: "cleanse", mode: "negative", maximumStatuses: 1, randomSingle: true },
              { kind: "cleanse", mode: "all", chanceBps: 5_000 },
            ] }, description: "物理攻击后必驱散一个正面和一个负面状态，其余可驱散状态各有50%概率驱散。",
          },
        ],
      },
    ],
  },
  {
    id: "lingyue",
    name: "灵月",
    nameEn: "Lingyue",
    role: "support",
    roleLabel: "灵印辅助",
    roleLabelEn: "Spirit-mark support",
    summary: "以灵印、月咒和治疗支援队伍。",
    summaryEn: "Support the party with spirit marks, moon curses and healing.",
    paths: [
      {
        id: "flowing_light",
        name: "流光",
        nameEn: "Flowing Light",
        role: "support",
        summary: "消耗灵印强化治疗、玄盾和月咒连诀。",
        summaryEn: "Spend spirit marks to strengthen healing, shields and moon chains.",
        skills: lingyueSkills,
      },
      {
        id: "clear_radiance",
        name: "清辉",
        nameEn: "Clear Radiance",
        role: "support",
        summary: "以灵印强化月咒、舞阵和复苏。",
        summaryEn: "Use spirit marks to strengthen moon curses, dance formation and revival.",
        skills: lingyueSkills,
      },
    ],
  },
  {
    id: "guigu",
    name: "鬼谷",
    nameEn: "Guigu",
    role: "spell",
    roleLabel: "星图法术",
    roleLabelEn: "Star-chart spell",
    summary: "以星雷、纵岩和星蚀组成星图法术核心。",
    summaryEn: "Build a star-chart spell core around thunder, earth and eclipse attacks.",
    paths: [
      {
        id: "crossfire",
        name: "纵横",
        nameEn: "Crossfire",
        role: "spell",
        summary: "以连星和星图强化门派法术及御魂。",
        summaryEn: "Strengthen sect spells and soul formulas with combo stars and star charts.",
        skills: guiguSkills,
      },
      {
        id: "stargazing",
        name: "观星",
        nameEn: "Stargazing",
        role: "spell",
        summary: "以星象状态强化星雷、纵岩和御魂效果。",
        summaryEn: "Use astral signs to strengthen star thunder, rock strike and soul formulas.",
        skills: guiguSkills,
      },
    ],
  },
  {
    id: "youming_difu",
    name: "幽冥地府",
    nameEn: "Nether Court",
    role: "support",
    roleLabel: "干扰辅助",
    roleLabelEn: "Interference support",
    summary: "以持续伤害、降攻和控场拆解敌方。",
    summaryEn: "Break enemies down with damage over time, debuffs, and control.",
    paths: [
      {
        id: "dominion",
        name: "主宰",
        nameEn: "Dominion",
        role: "support",
        summary: "降攻与中毒持续压制。",
        summaryEn: "Sustain pressure with attack reduction and poison.",
        skills: [
          {
            // Native 3303 (01343 PERFORM_DATA): Juhunyin level 18, MP lv*2, single enemy; fixed damage coefficient, MP drain and banish chance, and rounds are WEGO settings.
            mpMultiplier: 2, minimumSkillLevel: 18,
            key: "impermanence_call", label: "无常索命", shape: "singleMagic", element: "earth",
            effect: { kind: "sequence", effects: [
              { kind: "fixedDamage", perSkillLevel: 5 },
              { kind: "fixedDamage", perSkillLevel: 5, resource: "mp" },
              { kind: "status", statusId: "banishedYin", remainingRounds: 2, chanceBps: 3_000 },
            ] },
            description: "土系法术固定伤害一个敌人的气血和魔法，并可能使其进入驱逐状态，一定回合内无法被复活。",
          },
          lifeDeathJudgment,
          {
            minimumSkillLevel: 30,
            key: "death_contract", label: "死亡契约", shape: "singleHeal", targetSide: "ally", targetKind: "summon", mpMultiplier: 3,
            effect: { kind: "soulFormula", formula: "difu-death-contract" },
            description: "牺牲自己的宠物恢复自身气血与伤势，恢复分别不超过技能等级×35；当回合减伤20%。同一宠物只可使用一次。",
          },
          {
            minimumSkillLevel: 25,
            key: "corpse_blast", label: "尸爆", shape: "singleMagic", targetSide: "any", targetKind: "summon", targetConditions: ["ghost"], mpMultiplier: 3,
            effect: { kind: "soulFormula", formula: "difu-corpse-blast" },
            description: "引爆一个鬼魂尸体攻击三个敌人；基础伤害为技能等级×8，对敌方鬼魂尸体施放时伤害为30%。",
          },
          {
energyCost: 5,
            mpMultiplier: 3.5, minimumSkillLevel: 50,
            key: "underworld_mark", label: "蚀心蛊", shape: "poison",
            effect: { kind: "status", statusId: "poison", remainingRounds: 3, amount: 300, injuryBps: 10_000 },
            description: "直接使敌方目标中蛊，持续减少气血并造成伤势；自身获得剧毒附化，并在每回合末清除己方一个目标的毒类异常。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 30,
            key: "weakening_call", label: "清心寡欲", shape: "attackBuff", actionSpeedMultiplierBps: 13000,
            effect: { kind: "soulFormula", formula: "break-pansi-seal" },
            description: "高速解除一个友方携带的盘丝岭封印。",
          },
          {
energyCost: 4,
            mpMultiplier: 3.5, minimumSkillLevel: 35,
            key: "nether_strike", label: "死亡缠绕", shape: "attackBuff", targetSide: "ally", maximumTargets: 1,
            effect: { kind: "status", statusId: "deathTether", remainingRounds: 2, sealResistanceBps: 0, nativeCurse: true },
            description: "为自己或一名友方附加2回合死亡缠绕：受到单体伤害减免30%、群体伤害减免15%；受到敌方主动攻击并实际掉血后，有概率附加一种随机常规负面2回合，攻击者气血低于30%时概率提高。",
          },
          {
            mpMultiplier: 3.5, minimumSkillLevel: 130, energyCost: 5,
            key: "dark_tether", label: "鬼影缠身", shape: "seal", actionSpeedMultiplierBps: 16000,
            effect: { kind: "energyDisruption", energyAmount: 3, remainingRounds: 2, chanceBps: 9_500 },
            description: "以极高命中率扣除敌方指定技能3点能量，并使其两回合无法获得愤怒。",
          },
          darkAura(5),
          {
            mpMultiplier: 2.3, minimumSkillLevel: 55, energyCost: 4,
            key: "death_tether", label: "阴魂不散", shape: "singleMagic", element: "water",
            effect: { kind: "sequence", effects: [
              { kind: "fixedDamage", basePower: 500 },
              { kind: "cleanse", mode: "positive", maximumStatuses: 1, randomSingle: true },
              { kind: "cleanse", mode: "positive", chanceBps: 5_000 },
            ] }, description: "水系固定伤害并必定驱散一个正面状态，其余正面状态逐个概率驱散。",
          },
          {
            mpMultiplier: 4, minimumSkillLevel: 80,
            key: "soul_reap", label: "阳寿未尽", shape: "singleHeal", targetConditions: ["downed"],
            effect: { kind: "sequence", effects: [
              // Revival HP factor 4 on reviveHpAtSkillLevel, measured from match videos (491/546/602/660 at skill 109/119/129/139).
              { kind: "revive", hpLevelFactor: 4, injuryHpBps: 13_000 },
              { kind: "status", statusId: "attackUp", remainingRounds: 3, amountBps: 500, attackScope: "both" },
              { kind: "status", statusId: "defenseDown", remainingRounds: 3, amountBps: 1_000, defenseScope: "both" },
            ] }, description: "复活一个友方，暂时提高物理和法术攻击5%、降低物理和法术防御10%。",
          },
          shuraHunt,
        ],
      },
      {
        id: "spirit_link",
        name: "通灵",
        nameEn: "Spirit Link",
        role: "support",
        summary: "以友方增益和敌方干扰调节战局。",
        summaryEn: "Balance the field with ally buffs and enemy disruption.",
        skills: [
          shuraHunt,
          lifeDeathJudgment,
          {
            minimumSkillLevel: 30,
            key: "death_contract", label: "死亡契约", shape: "singleHeal", targetSide: "ally", targetKind: "summon", mpMultiplier: 3,
            effect: { kind: "soulFormula", formula: "difu-death-contract" },
            description: "牺牲自己的宠物恢复自身气血与伤势，恢复分别不超过技能等级×35；当回合减伤20%。同一宠物只可使用一次。",
          },
          {
            minimumSkillLevel: 25,
            key: "corpse_blast", label: "尸爆", shape: "singleMagic", targetSide: "any", targetKind: "summon", targetConditions: ["ghost"], mpMultiplier: 3,
            effect: { kind: "soulFormula", formula: "difu-corpse-blast" },
            description: "引爆一个鬼魂尸体攻击三个敌人；基础伤害为技能等级×8，对敌方鬼魂尸体施放时伤害为30%。",
          },
          {
            mpMultiplier: 2.3, minimumSkillLevel: 55, energyCost: 4,
            key: "death_tether", label: "阴魂不散", shape: "singleMagic", element: "water",
            effect: { kind: "sequence", effects: [
              { kind: "fixedDamage", basePower: 500 },
              { kind: "cleanse", mode: "positive", maximumStatuses: 1, randomSingle: true },
              { kind: "cleanse", mode: "positive", chanceBps: 5_000 },
            ] }, description: "水系固定伤害并必定驱散一个正面状态，其余正面状态逐个概率驱散。",
          },
          {
            key: "spirit_call",
            label: "通灵",
            shape: "speedBuff",
            targetSide: "none",
            maximumTargets: 0,
            mpMultiplier: 2,
            effect: {
              kind: "summon",
              summonId: "underworldCompanions",
              label: "牛头马面",
            },
            description: "召唤牛头和马面参与战斗。",
          },
          {
            mpMultiplier: 4, minimumSkillLevel: 80,
            key: "soul_exorcism", label: "阳寿未尽", shape: "singleHeal", targetConditions: ["downed"],
            effect: { kind: "sequence", effects: [
              // Revival HP factor 4 on reviveHpAtSkillLevel, measured from match videos (491/546/602/660 at skill 109/119/129/139).
              { kind: "revive", hpLevelFactor: 4, injuryHpBps: 13_000 },
              { kind: "status", statusId: "attackUp", remainingRounds: 3, amountBps: 500, attackScope: "both" },
              { kind: "status", statusId: "defenseDown", remainingRounds: 3, amountBps: 1_000, defenseScope: "both" },
            ] }, description: "复活一个友方，暂时提高物理和法术攻击5%、降低物理和法术防御10%。",
          },
          {
            mpMultiplier: 2.5, minimumSkillLevel: 45,
            key: "ghost_step", label: "阴阳眼", shape: "attackBuff", maximumTargets: 5,
            targetsBySkillLevel: [{ skillLevel: 60, targets: 3 }, { skillLevel: 90, targets: 4 }, { skillLevel: 120, targets: 5 }],
            effect: { kind: "status", statusId: "perception", remainingRounds: 3 },
            description: "为自己或友方附加感知；技能60/90/120级以上分别作用3/4/5个目标。PVP中对隐身、潜行玩家及宠物伤害结果提高20%，PVE不增加。",
          },
          {
energyCost: 5,
            mpMultiplier: 3.5, minimumSkillLevel: 50,
            key: "soul_fade", label: "蚀心蛊", shape: "poison",
            effect: { kind: "status", statusId: "poison", remainingRounds: 3, amount: 300, injuryBps: 10_000 },
            description: "直接使敌方目标中蛊，持续减少气血并造成伤势；自身获得剧毒附化，并在每回合末清除己方一个目标的毒类异常。",
          },
          {
            mpMultiplier: 2.2, minimumSkillLevel: 40,
            key: "underworld_bolt", label: "生命虹吸", shape: "singleMagic",
            effect: { kind: "soulFormula", formula: "life-siphon" },
            description: "每回合减少目标最大气血7%，最多不超过目标等级×15，并恢复施法者及己方气血比例最低者，恢复最多为施法者等级×3；不造成一次性法术攻击伤害。",
          },
          darkAura(2),
        ],
      },
      {
        id: "nether_king",
        name: "冥王",
        nameEn: "Nether King",
        role: "support",
        summary: "强化死亡缠绕、鬼魂宠物与生命虹吸。",
        summaryEn: "Strengthen death tether, ghost summons and life siphon.",
        skills: netherKingSkills,
      },
    ],
  },
];

export const sects: Record<SectId, SectDefinition> = Object.fromEntries(
  sectSpecs.map((spec) => [
    spec.id,
    {
      id: spec.id,
      name: spec.name,
      referenceName: spec.name,
      nameEn: spec.nameEn,
      role: spec.role,
      roleLabel: spec.roleLabel,
      roleLabelEn: spec.roleLabelEn,
      summary: spec.summary,
      summaryEn: spec.summaryEn,
      ...(spec.combatProfile ? { combatProfile: { ...spec.combatProfile } } : {}),
      paths: spec.paths.map((path) => buildPath(spec.id, path)),
    },
  ]),
) as Record<SectId, SectDefinition>;

export const sectList = sectSpecs.map((spec) => sects[spec.id]);

export const sectAbilityDefinitions: Record<AbilityId, AbilityDefinition> = Object.fromEntries(
  sectList.flatMap((sect) => sect.paths.flatMap((path) => path.abilities.map((ability) => [ability.id, ability]))),
) as Record<AbilityId, AbilityDefinition>;

export const allSectAbilityIds = new Set<AbilityId>(Object.keys(sectAbilityDefinitions));

export function getSect(sectId: string | undefined): SectDefinition | undefined {
  return sectId && sectId in sects ? sects[sectId as SectId] : undefined;
}

export function getSectPath(sectId: string | undefined, pathId: string | undefined): SectPathDefinition | undefined {
  return getSect(sectId)?.paths.find((path) => path.id === pathId);
}

export function isSectAbilityId(abilityId: AbilityId): boolean {
  return allSectAbilityIds.has(abilityId);
}

export function getUnitLoadout(unit: UnitState): { sect?: SectDefinition; path?: SectPathDefinition } {
  if (unit.kind !== "hero") {
    return {};
  }
  return {
    sect: getSect(unit.sectId),
    path: getSectPath(unit.sectId, unit.pathId),
  };
}

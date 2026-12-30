import type { EquipmentSlot } from "./build";
import type { BaseStats, SpellElement } from "./types";
import { DIVINE_WEAPON_MAX_RANK, DIVINE_WEAPONS, divineWeaponPassiveId, divineWeaponRuntime } from "./divine-weapons";

/**
 * Equipment passive (special effect) registry. The list follows the reference catalog, behavior
 * follows the reference game's semantics, and values are a WEGO setting table: the reference game
 * publishes no values, and they should not be copied anyway.
 *
 * Each passive uses exactly one of the implementations below; this boundary extends the rule that
 * equipment is computed outside battle:
 *
 * 1. `panelStats` / `panelMultipliersBps`: pure stats folded into the out-of-battle panel; battle never knows they exist.
 * 2. `entry`: the behavior already has a status implementation; the status is given to the unit on entry and the existing status machine takes over.
 * 3. `runtime`: needs a check at a specific resolution point; the resolver reads the aggregate at that seam.
 * 4. `gemContribution`: changes the contribution of installed gems in the build panel.
 *
 * `inert` means there is no matching system yet (socketing, fleeing, durability, trade value);
 * in V1 it has no effect and does not pretend to.
 */

export type EquipmentPassiveId =
  | "socket_craft" | "gem_growth" | "everlasting" | "valuable_find" | "no_level" | "easy_wear"
  | "lucky_digit_4" | "lucky_digit_5" | "lucky_digit_6"
  | "lucky_digit_7" | "lucky_digit_8" | "lucky_digit_9"
  | "berserk_strike" | "lethal_strike" | "follow_up_attack" | "field_knockback"
  | "splash_damage" | "spell_critical" | "healing_bloom" | "seal_after_rage"
  | "energy_preservation" | "precision" | "armor_penetration" | "seal_mastery"
  | "guarded_stance" | "vitality" | "evasion" | "spell_surge" | "block"
  | "medicine_mastery" | "divine_rescue" | "medicine_reception" | "meditation"
  | "fragrant_absorption" | "last_stand"
  | "companion_command" | "rage_cost_discount" | "rage_gain_surge"
  | "escape_art" | "pursuit" | "swiftness"
  | "gua_rage_discount" | "gua_spirit_bonus" | "gua_chase" | "gua_buff_extend" | "gua_mana_free" | "gua_rage_bonus"
  | "gua_abnormal_shorten" | "gua_heal_boost"
  | `divine_${string}`;

/** Passive statuses given on entry; behavior is left to the existing status machine. */
export type EquipmentPassiveEntry =
  /** Command: our summons enter with a stretch of attack bonus. */
  | { kind: "summonAttackUp"; amount: number; remainingRounds: number };

/** Passive parameters the resolver reads at resolution points. */
export interface EquipmentPassiveRuntime {
  /** Berserk: increase temporary physical attack before subtracting defense. */
  berserkChanceBps?: number;
  berserkBonusBps?: number;
  /** Spell surge: increase temporary spell attack before subtracting defense; two slots can stack. */
  spellSurgeChanceBps?: number;
  spellSurgeBonusBps?: number;
  /** Armor break: share of defense ignored by physical attacks. */
  armorPenetrationBps?: number;
  /** Combo: one extra normal attack. */
  followUpChanceBps?: number;
  followUpBasePower?: number;
  /** Knockback: base trigger chance when the target condition holds; the current value is a WEGO setting. */
  knockbackChanceBps?: number;
  /** Damage splash: hits another enemy for a share of the primary target's damage. */
  splashChanceBps?: number;
  splashBps?: number;
  /** Block: chance to reduce damage taken. */
  blockChanceBps?: number;
  blockReductionBps?: number;
  /** Fortified defense: extra damage reduction while defending. */
  guardedStanceBps?: number;
  /** Lucky digits: when the damage's last digit matches, reduces damage and heals. */
  luckyDigits?: number[];
  luckyDigitReductionBps?: number;
  luckyDigitHealBps?: number;
  /** Precision / evasion: hit rate and dodge rate bonuses, for both physical attacks and spells. */
  hitRateBonusBps?: number;
  dodgeRateBonusBps?: number;
  /** Meditation: chance for a spell to cost no mana. */
  manaFreeChanceBps?: number;
  /** Rapid cooldown: chance to use no energy. */
  energyRetainChanceBps?: number;
  /** Rejuvenation: a flat healing increase plus one healing crit roll. */
  healingFlatBonus?: number;
  healCriticalChanceBps?: number;
  healCriticalMultiplierBps?: number;
  /** Pharmacist / medicine king / medicine scent absorption: apply only to consumable healing. */
  consumableHealingOutBps?: number;
  consumableHealingInBps?: number;
  consumableSelfHealBps?: number;
  /** Anger: rage cost multiplier of rage abilities. */
  rageCostMultiplierBps?: number;
  /** Fury: multiplier for converting damage into rage. */
  rageGainMultiplierBps?: number;
  /** Lockdown: after a rage ability resolves, gives the unit a stretch of seal hit bonus. */
  sealAfterRageBonusBps?: number;
  sealAfterRageRounds?: number;
  /** Fortitude: chance to keep 1 HP on each lethal hit; the chance is amplified by luck. */
  lastStandChanceBps?: number;
  /** Divine protection: chance to revive with a share of HP on each lethal hit; the chance is amplified by luck. */
  divineRescueChanceBps?: number;
  /** Guaxiang: spell damage bonus against enemy non-hero units (level / 2 + 20). */
  guaSpellBonusVsNonCharacter?: number;
  /** Guaxiang: chance to chase the next target after a normal attack knocks down its target. */
  guaChaseChanceBps?: number;
  /** Guaxiang: chance for a normal buff to gain 1 extra round. */
  guaBuffExtendChanceBps?: number;
  /** Guaxiang: chance for a skill to cost no mana, rolled independently of meditation. */
  guaManaFreeChanceBps?: number;
  /** Guaxiang: extra share added on the first three rage gains each round (plus 1 point). */
  guaRageBonusBps?: number;
  /** Guaxiang: chance for a seal-type debuff to lose 1 round; each counted guaxiang stacks. */
  guaAbnormalShortenChanceBps?: number;
  /** Guaxiang: healing increase in basis points for sect skills (including soul formulas). */
  guaHealBoostBps?: number;
  /** Divine weapon: share of HP actually removed by the hero's physical damage on an enemy that heals the hero. */
  divinePhysicalLifestealBps?: number;
  /** Divine weapon: share of HP actually removed by the hero's magic damage on an enemy that heals the hero. */
  divineMagicLifestealBps?: number;
  /** Divine weapon: percentage bonus on the hero's magic damage result. */
  divineMagicDamageBonusBps?: number;
  /** Divine weapon: extra percentage bonus on the hero's magic damage result, by spell element. */
  divineElementMagicDamageBonusBps?: Partial<Record<SpellElement, number>>;
}

export interface EquipmentPassiveDefinition {
  id: EquipmentPassiveId;
  referenceName: string;
  description?: string;
  slots: readonly EquipmentSlot[];
  /** Flat stats folded into the out-of-battle panel. */
  panelStats?: Partial<BaseStats>;
  /** Percentage stats folded into the out-of-battle panel; applied after flat stats. */
  panelMultipliersBps?: Partial<Record<"maxHp" | "speed", number>>;
  entry?: EquipmentPassiveEntry;
  runtime?: EquipmentPassiveRuntime;
  /** Project-owned numeric adjustment applied by the equipment gem rules. */
  gemContribution?: { multiplierBps?: number };
  /** Whether the same passive stacks when it appears in two slots; by default it counts once. */
  stacks?: boolean;
  /** States why, when there is no system to carry the effect yet. */
  inert?: string;
  /** Effect carried by equipment rules (wear level, gem cap); see build.ts and equipment-gems.ts. */
  equipmentRule?: string;
  /** Chance rolled separately at forging (basis points): rolled once per forge and not weighted in the passive candidate pool. */
  forgeChanceBps?: number;
  /** Passives mutually exclusive on the same item; once this one is drawn at forging, these leave the remaining candidates. */
  conflictsWith?: readonly EquipmentPassiveId[];
}

const ALL_SLOTS: readonly EquipmentSlot[] = [
  "weapon", "headwear", "armor", "necklace", "belt", "boots",
];

/** Lucky digits 4-9 share one magnitude and differ only in the last digit checked. */
const LUCKY_DIGIT_REDUCTION_BPS = 2_000;
const LUCKY_DIGIT_HEAL_BPS = 200;

function luckyDigit(digit: number): EquipmentPassiveDefinition {
  return {
    id: `lucky_digit_${digit}` as EquipmentPassiveId,
    description: `受到攻击的基础伤害个位数为${digit}时，减伤20%。`,
    referenceName: `幸运数字${digit}`,
    slots: ALL_SLOTS,
    runtime: {
      luckyDigits: [digit],
      luckyDigitReductionBps: LUCKY_DIGIT_REDUCTION_BPS,
      luckyDigitHealBps: LUCKY_DIGIT_HEAL_BPS,
    },
  };
}

export const equipmentPassiveList: readonly EquipmentPassiveDefinition[] = [
  // ---- All slots ----
  {
    id: "socket_craft",
    description: "宝石最大镶嵌段数增加2段，需实际镶嵌才获得属性；与简易、无级别互斥。",
    referenceName: "匠心",
    slots: ALL_SLOTS,
    equipmentRule: "宝石最大镶嵌段数增加2段。",
    forgeChanceBps: 200,
    conflictsWith: ["easy_wear", "no_level"],
  },
  {
    id: "gem_growth",
    description: "非黑宝石的属性收益提高20%，向下取整；黑宝石不受影响。",
    referenceName: "易成长",
    slots: ALL_SLOTS,
    gemContribution: { multiplierBps: 2_000 },
    forgeChanceBps: 333,
  },
  {
    id: "everlasting",
    description: "当前不提供额外战斗效果。",
    referenceName: "永固",
    slots: ALL_SLOTS,
    inert: "只影响耐久，没有战斗效果。",
  },
  {
    id: "valuable_find",
    description: "当前不提供额外战斗效果。",
    referenceName: "奇珍",
    slots: ALL_SLOTS,
    inert: "只影响售价与声望，没有战斗效果。",
  },
  {
    id: "no_level",
    referenceName: "无级别",
    slots: ALL_SLOTS,
    equipmentRule: "任何等级都能穿戴，宝石段数不设上限；与简易、匠心互斥。",
    forgeChanceBps: 50,
    conflictsWith: ["easy_wear", "socket_craft"],
  },
  {
    id: "easy_wear",
    referenceName: "简易",
    slots: ALL_SLOTS,
    equipmentRule: "穿戴等级比装备等级低五级；与匠心、无级别互斥。",
    forgeChanceBps: 100,
    conflictsWith: ["no_level", "socket_craft"],
  },
  ...[4, 5, 6, 7, 8, 9].map(luckyDigit),

  // ---- Weapon ----
  {
    id: "berserk_strike",
    description: "物理攻击有15%基础几率触发狂暴，伤害提高50%。",
    referenceName: "狂暴",
    slots: ["weapon"],
    runtime: { berserkChanceBps: 1_500, berserkBonusBps: 5_000 },
  },
  {
    id: "lethal_strike",
    description: "物理暴击率提高8个百分点。",
    referenceName: "必杀",
    slots: ["weapon"],
    panelStats: { physicalCriticalChanceBps: 800 },
  },
  {
    id: "follow_up_attack",
    description: "单体物理普通攻击后有20%基础几率追加一次基础威力80的追击，追击不再触发追击。",
    referenceName: "连击",
    slots: ["weapon"],
    // A chase does not trigger another chase; the resolver ensures only one.
    runtime: { followUpChanceBps: 2_000, followUpBasePower: 80 },
  },
  {
    id: "field_knockback",
    description: "造成伤害后有10%基础几率触发击退，物理、法术伤害都能触发。",
    referenceName: "击退",
    slots: ["weapon"],
    // The source gives no base chance; WEGO setting reuses the 10% normal-target tier of advanced fright for now.
    runtime: { knockbackChanceBps: 1_000 },
  },
  {
    id: "splash_damage",
    description: "造成伤害后附带30%的溅射伤害，物理、法术伤害都能触发。",
    referenceName: "伤害溅射",
    slots: ["weapon"],
    runtime: { splashChanceBps: 10_000, splashBps: 3_000 },
  },
  {
    id: "spell_critical",
    description: "法术暴击率提高8个百分点。",
    referenceName: "法术暴击",
    slots: ["weapon"],
    panelStats: { magicCriticalChanceBps: 800 },
  },
  {
    id: "healing_bloom",
    description: "治疗量增加40点，治疗暴击率提高8%，非选中目标减半。治疗暴击为1.5倍。",
    referenceName: "回春",
    slots: ["weapon"],
    // Rejuvenation adds a flat healing amount, not a healing bonus percentage, plus one healing crit roll.
    runtime: { healingFlatBonus: 40, healCriticalChanceBps: 800, healCriticalMultiplierBps: 15_000 },
  },
  {
    id: "seal_after_rage",
    description: "使用特技后，提高8个百分点封印成功率，持续2回合。",
    referenceName: "封锁",
    slots: ["weapon"],
    runtime: { sealAfterRageBonusBps: 800, sealAfterRageRounds: 2 },
  },

  // ---- Headwear ----
  {
    id: "energy_preservation",
    description: "使用技能时有25%基础几率保留能量。",
    referenceName: "急速冷却",
    slots: ["headwear"],
    runtime: { energyRetainChanceBps: 2_500 },
  },
  {
    id: "precision",
    description: "物理与法术命中率提高3%。",
    referenceName: "精准",
    slots: ["headwear"],
    // 3% for both kinds: official forum list https://htz.bbs.duoyi.com/posts/26576880 and http://sw.yzz.cn/fb/202001-1599825.shtml
    runtime: { hitRateBonusBps: 300 },
  },
  {
    id: "armor_penetration",
    description: "物理攻击忽视目标2.5%的防御，多个破甲最多叠加至5%。",
    referenceName: "破甲",
    // The reference catalog states that armor break can appear on both headwear and boots and stacks as defined.
    slots: ["headwear", "boots"],
    stacks: true,
    runtime: { armorPenetrationBps: 250 },
  },
  {
    id: "seal_mastery",
    description: "封印成功率提高5个百分点。",
    referenceName: "封印精通",
    slots: ["headwear"],
    // sealHitBps is added directly to the seal success chance (base + sealHit - sealResist in
    // calculateSealChance); there is no step converting a stat value into a success chance,
    // so +500 is +5% success chance.
    panelStats: { sealHitBps: 500 },
  },

  // ---- Armor ----
  {
    id: "guarded_stance",
    description: "防御动作的减伤效果额外提高10个百分点。",
    referenceName: "强化防御",
    slots: ["armor"],
    runtime: { guardedStanceBps: 1_000 },
  },
  {
    id: "vitality",
    description: "气血上限提高5%。",
    referenceName: "强壮",
    slots: ["armor"],
    panelMultipliersBps: { maxHp: 500 },
  },
  {
    id: "evasion",
    description: "物理与法术躲避率提高3%。",
    referenceName: "躲避",
    slots: ["armor"],
    // Same sources as precision.
    runtime: { dodgeRateBonusBps: 300 },
  },
  {
    id: "spell_surge",
    description: "每次施法有25%几率提高本次法术攻击力10%，多个法术缭乱叠加至20%，几率不变。",
    referenceName: "法术缭乱",
    slots: ["armor", "boots"],
    stacks: true,
    runtime: { spellSurgeChanceBps: 2_500, spellSurgeBonusBps: 1_000 },
  },
  {
    id: "block",
    description: "受到攻击时有20%基础几率格挡，降低30%伤害。",
    referenceName: "格挡",
    slots: ["armor"],
    runtime: { blockChanceBps: 2_000, blockReductionBps: 3_000 },
  },

  // ---- Necklace ----
  {
    id: "medicine_mastery",
    description: "使用药品时，治疗效果提高20%。",
    referenceName: "药师",
    slots: ["necklace"],
    runtime: { consumableHealingOutBps: 2_000 },
  },
  {
    id: "divine_rescue",
    description: "受到致命伤害时有20%基础几率神佑，恢复自身等级×4＋100点气血；实际几率受气运影响。",
    referenceName: "神佑",
    slots: ["necklace"],
    conflictsWith: ["last_stand"],
    runtime: { divineRescueChanceBps: 2_000 },
  },
  {
    id: "medicine_reception",
    description: "受到药品治疗时，效果提高20%。",
    referenceName: "药王",
    slots: ["necklace"],
    runtime: { consumableHealingInBps: 2_000 },
  },
  {
    id: "meditation",
    description: "使用技能时有20%基础几率不消耗魔法。",
    referenceName: "冥想",
    slots: ["necklace"],
    runtime: { manaFreeChanceBps: 2_000 },
  },
  {
    id: "fragrant_absorption",
    description: "使用药品时额外为自己恢复气血。",
    referenceName: "药香吸收",
    slots: ["necklace"],
    runtime: { consumableSelfHealBps: 500 },
  },
  {
    id: "last_stand",
    description: "受到致命伤害时有30%基础几率坚毅，保留1点气血；实际几率受气运影响。",
    referenceName: "坚毅",
    slots: ["necklace"],
    conflictsWith: ["divine_rescue"],
    runtime: { lastStandChanceBps: 3_000 },
  },

  // ---- Belt ----
  {
    id: "companion_command",
    description: "进场后为召唤兽增加150点攻击，持续3回合。",
    referenceName: "指挥",
    slots: ["belt"],
    entry: { kind: "summonAttackUp", amount: 150, remainingRounds: 3 },
  },
  {
    id: "rage_cost_discount",
    description: "特技的愤怒消耗降至80%，向上取整。",
    referenceName: "愤怒",
    slots: ["belt"],
    // The 0.80 and rounding up are fixed by the equipment and rage design.
    runtime: { rageCostMultiplierBps: 8_000 },
  },
  {
    id: "rage_gain_surge",
    description: "获得的愤怒提高25%。",
    referenceName: "震怒",
    slots: ["belt"],
    runtime: { rageGainMultiplierBps: 12_500 },
  },

  // ---- Boots ----
  {
    id: "escape_art",
    description: "逃跑玩法尚未开放，当前不产生效果。",
    referenceName: "遁甲",
    slots: ["boots"],
    inert: "暂无战斗效果。",
  },
  {
    id: "pursuit",
    description: "逃跑玩法尚未开放，当前不产生效果。",
    referenceName: "追捕",
    slots: ["boots"],
    inert: "暂无战斗效果。",
  },
  {
    id: "swiftness",
    description: "速度提高3%。",
    referenceName: "迅捷",
    slots: ["boots"],
    panelMultipliersBps: { speed: 300 },
  },

];

/** Guaxiang effects are injected by the hero's guaxiang slots; they are not in the equipment passive catalog and cannot go on equipment. */
const guaxiangPassiveList: readonly EquipmentPassiveDefinition[] = [

  { id: "gua_rage_discount", referenceName: "气血卦象", slots: [], runtime: { rageCostMultiplierBps: 9_000 } },
  { id: "gua_spirit_bonus", referenceName: "灵力卦象", slots: [], runtime: { guaSpellBonusVsNonCharacter: 1 } },
  { id: "gua_chase", referenceName: "攻击卦象", slots: [], runtime: { guaChaseChanceBps: 2_500 } },
  { id: "gua_buff_extend", referenceName: "速度卦象", slots: [], runtime: { guaBuffExtendChanceBps: 500 } },
  { id: "gua_mana_free", referenceName: "魔法卦象", slots: [], runtime: { guaManaFreeChanceBps: 2_000 } },
  { id: "gua_rage_bonus", referenceName: "受疗卦象", slots: [], runtime: { guaRageBonusBps: 700 } },
  { id: "gua_abnormal_shorten", referenceName: "异常卦象", slots: [], stacks: true, runtime: { guaAbnormalShortenChanceBps: 1_000 } },
  { id: "gua_heal_boost", referenceName: "异常卦象", slots: [], runtime: { guaHealBoostBps: 2_000 } },
];

/**
 * Divine weapon passives are generated from the divine weapon trait table, one per weapon and rank; they are injected
 * by the worn weapon and cannot go on equipment.
 */
const divineWeaponPassiveList: readonly EquipmentPassiveDefinition[] = DIVINE_WEAPONS.flatMap((weapon) => Array.from({ length: DIVINE_WEAPON_MAX_RANK }, (_, index) => index + 1).flatMap((rank) => {
  const runtime = divineWeaponRuntime(weapon, rank);
  return runtime ? [{
    id: divineWeaponPassiveId(weapon.id, rank),
    referenceName: weapon.label,
    slots: [],
    runtime: {
      ...(runtime.physicalLifestealBps ? { divinePhysicalLifestealBps: runtime.physicalLifestealBps } : {}),
      ...(runtime.magicLifestealBps ? { divineMagicLifestealBps: runtime.magicLifestealBps } : {}),
      ...(runtime.magicDamageBonusBps ? { divineMagicDamageBonusBps: runtime.magicDamageBonusBps } : {}),
      ...(runtime.elementMagicDamageBonusBps ? { divineElementMagicDamageBonusBps: runtime.elementMagicDamageBonusBps } : {}),
    },
  }] : [];
}));

const passiveById = new Map([...equipmentPassiveList, ...guaxiangPassiveList, ...divineWeaponPassiveList].map((passive) => [passive.id, passive]));

export function getEquipmentPassive(passiveId: string): EquipmentPassiveDefinition | undefined {
  return passiveById.get(passiveId as EquipmentPassiveId);
}

export function isEquipmentPassiveId(value: unknown): value is EquipmentPassiveId {
  return typeof value === "string" && passiveById.has(value as EquipmentPassiveId);
}

/** Whether this passive can go in this slot. */
export function passiveFitsSlot(passiveId: string, slot: EquipmentSlot): boolean {
  return getEquipmentPassive(passiveId)?.slots.includes(slot) ?? false;
}

/**
 * Collapses a list of passive ids by the reference catalog's stacking rule:
 * passives declaring `stacks` accumulate per occurrence; others count once per name.
 */
function countPassives(passiveIds: readonly string[]): Array<[EquipmentPassiveDefinition, number]> {
  const counts = new Map<EquipmentPassiveId, number>();
  for (const passiveId of passiveIds) {
    const passive = getEquipmentPassive(passiveId);
    if (!passive || passive.inert !== undefined) continue;
    const previous = counts.get(passive.id) ?? 0;
    counts.set(passive.id, passive.stacks ? previous + 1 : 1);
  }
  return [...counts].map(([id, count]) => [passiveById.get(id)!, count]);
}

/** The part of passives folded into the out-of-battle panel. Battle never sees this step. */
export function equipmentPassivePanelContribution(passiveIds: readonly string[]): {
  stats: Partial<BaseStats>;
  multipliersBps: Partial<Record<"maxHp" | "speed", number>>;
} {
  const stats: Record<string, number> = {};
  const multipliersBps: Record<string, number> = {};
  for (const [passive, count] of countPassives(passiveIds)) {
    for (const [stat, amount] of Object.entries(passive.panelStats ?? {})) {
      if (amount === undefined) continue;
      stats[stat] = (stats[stat] ?? 0) + amount * count;
    }
    for (const [stat, amount] of Object.entries(passive.panelMultipliersBps ?? {})) {
      if (amount === undefined) continue;
      multipliersBps[stat] = (multipliersBps[stat] ?? 0) + amount * count;
    }
  }
  return {
    stats: stats as Partial<BaseStats>,
    multipliersBps: multipliersBps as Partial<Record<"maxHp" | "speed", number>>,
  };
}

/** Passive statuses to give on entry. */
export function equipmentPassiveEntries(passiveIds: readonly string[]): EquipmentPassiveEntry[] {
  return countPassives(passiveIds)
    .map(([passive]) => passive.entry)
    .filter((entry): entry is EquipmentPassiveEntry => entry !== undefined);
}

const ADDITIVE_RUNTIME_KEYS = [
  "armorPenetrationBps", "splashBps", "hitRateBonusBps", "dodgeRateBonusBps",
  "consumableHealingOutBps", "consumableHealingInBps", "consumableSelfHealBps",
  "guardedStanceBps", "spellSurgeBonusBps", "berserkBonusBps", "blockReductionBps",
  "healingFlatBonus", "guaAbnormalShortenChanceBps",
] as const;

/**
 * Collapses one unit's passives into a set of resolution parameters. Stacking passives add up per
 * occurrence, others count once; chances and multipliers take the strongest entry, with no
 * multiplying of chances.
 */
export function equipmentPassiveRuntime(passiveIds: readonly string[] | undefined): EquipmentPassiveRuntime {
  if (!passiveIds || passiveIds.length === 0) {
    return {};
  }

  const runtime: Record<string, number | number[] | Record<string, number>> = {};
  for (const [passive, count] of countPassives(passiveIds)) {
    for (const [key, value] of Object.entries(passive.runtime ?? {})) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        runtime[key] = [...((runtime[key] as number[] | undefined) ?? []), ...value];
        continue;
      }
      if (typeof value === "object") {
        // Per-element bonuses add up key by key.
        const merged = { ...(runtime[key] as Record<string, number> | undefined) };
        for (const [entry, amount] of Object.entries(value as Record<string, number>)) merged[entry] = (merged[entry] ?? 0) + amount * count;
        runtime[key] = merged;
        continue;
      }
      const previous = runtime[key] as number | undefined;
      if (key === "spellSurgeChanceBps") {
        runtime[key] = value;
        continue;
      }
      if (previous === undefined) {
        runtime[key] = value * count;
        continue;
      }
      runtime[key] = (ADDITIVE_RUNTIME_KEYS as readonly string[]).includes(key)
        ? previous + value * count
        : Math.max(previous, value);
    }
  }
  if (typeof runtime.armorPenetrationBps === "number") {
    runtime.armorPenetrationBps = Math.min(500, runtime.armorPenetrationBps);
  }
  if (typeof runtime.spellSurgeBonusBps === "number") {
    runtime.spellSurgeBonusBps = Math.min(2_000, runtime.spellSurgeBonusBps);
  }
  return runtime as EquipmentPassiveRuntime;
}

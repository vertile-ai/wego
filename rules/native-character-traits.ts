/**
 * Character traits of the 26 native heroes, 19 Three Realms generals and 72 Fantasy Westward Journey partners: part of the character identity, growing over five tiers, unaffected by sect, path or team leader.
 * All percentages are basis points.
 */

import { MHXY_EFFECT_UNITS, MHXY_PARTNERS, mhxyPartnerId, type MhxyPartner } from "./mhxy-partners";

export interface NativeTraitEffects {
  /** Raises battle speed by a ratio. */
  speedBps?: number;
  sealHitBps?: number;
  sealResistanceBps?: number;
  /** Raises physical and spell critical rate together. */
  criticalBps?: number;
  /** Raises physical and spell dodge together. */
  dodgeBps?: number;
  healingReceivedBps?: number;
  /** Fixed increase to damage dealt. */
  damageDealtBps?: number;
  /** Lowers damage taken. */
  damageReductionBps?: number;
  /** Raises damage dealt per 10 rage held. */
  damagePerTenRageBps?: number;
  /** Raises the berserk chance of physical attacks per 10 rage held. */
  berserkPerTenRageBps?: number;
  /** Raises physical critical chance per 10 rage held. */
  physicalCriticalPerTenRageBps?: number;
  /** Raises damage dealt by the lost HP ratio, reaching this value at 0 HP. */
  lowHpDamageMaxBps?: number;
  /** Lowers damage taken by the lost HP ratio, reaching this value at 0 HP. */
  lowHpReductionMaxBps?: number;
  /** Raises damage dealt while HP is at least 70%. */
  highHpDamageBps?: number;
  /** Raises rage gained from taking damage by a ratio. */
  hitRageBps?: number;
  initialRage?: number;
  /** Rage gained after knocking down or knocking back an enemy unit. */
  knockdownRage?: number;
  /** Raises rage gained from drinking wine oneself by a ratio. */
  wineRageBps?: number;
  /** Raises HP restored by medicine by a ratio. */
  medicineBps?: number;
  /** Ratio of max HP restored at the end of each round. */
  roundRegenBps?: number;
  /** Specialty divine skill cast by this hero; appears only together with the fields below. */
  specialtySkill?: SpecialtySkillId;
  /** Raises the effect of the specialty divine skill by a ratio; what it scales is in SPECIALTY_SKILLS. */
  specialtySkillEffectBps?: number;
  /** Basis points added to the drain ratio of a drain-type specialty divine skill. */
  specialtySkillDrainBps?: number;
  /** Increase to the per-level cap of a drain-type specialty divine skill. */
  specialtySkillDrainCapPerLevel?: number;
  /** Statuses applied by the specialty divine skill last until the battle ends. */
  specialtySkillPersistent?: boolean;
  /** Raises or lowers the rage cost of the specialty divine skill by a ratio (negative lowers it), multiplied with equipment divine powers or hexagram multipliers. */
  specialtySkillRageCostBps?: number;
}

/**
 * What the boost scales: amount is the stat change; rounds is duration, with the fraction below one round becoming a proportional chance of one more round;
 * chance is the effect chance; restore is the restore ratio and per-level cap; extraCost is extra cost beyond one times;
 * extraActions is the extra action count (remainder also by chance). Drain-type divine skills are not scaled by the multiplier but by their own drain ratio and cap increases.
 */
export type SpecialtySkillBoost = "amount" | "rounds" | "chance" | "drain" | "restore" | "extraCost" | "extraActions";

/** Divine skills a character trait can specialize in: six group stat up/down divine skills and thirteen rarely used divine skills. */
export const SPECIALTY_SKILLS = {
  rage_group_incite: { name: "群体激励", boost: "amount" },
  rage_group_guard: { name: "群体守护", boost: "amount" },
  rage_group_haste: { name: "群体疾速", boost: "amount" },
  rage_group_ceasefire: { name: "群体止戈", boost: "amount" },
  rage_group_armor_break: { name: "群体卸甲", boost: "amount" },
  rage_group_slow: { name: "群体迟滞", boost: "amount" },
  rage_group_calm_spirit: { name: "群体安神", boost: "rounds" },
  rage_spell_reversal: { name: "法术反制", boost: "rounds" },
  rage_spell_ward: { name: "真元护法", boost: "rounds" },
  rage_hazard_evasion: { name: "化险为夷", boost: "rounds" },
  rage_clear_mirror: { name: "明镜非台", boost: "amount", label: "法术攻击加成" },
  rage_cloud_robe: { name: "仙衣云裳", boost: "chance" },
  rage_blood_drain: { name: "吸血", boost: "drain" },
  rage_mana_drain: { name: "噬魔", boost: "drain" },
  rage_life_wound: { name: "生命之伤", boost: "drain" },
  rage_mana_wound: { name: "魔法之伤", boost: "drain" },
  rage_mind_unity: { name: "心神合一", boost: "restore" },
  rage_rage_tax: { name: "魔音摄心", boost: "extraCost" },
  rage_beast_command: { name: "驭兽诀", boost: "extraActions" },
} as const satisfies Record<string, { name: string; boost: SpecialtySkillBoost; label?: string }>;
export type SpecialtySkillId = keyof typeof SPECIALTY_SKILLS;

const SPECIALTY_BOOST_LABELS: Readonly<Record<SpecialtySkillBoost, string>> = {
  amount: "效果", rounds: "持续回合", chance: "免疫几率", drain: "扣除量",
  restore: "回复比例与上限", extraCost: "额外消耗", extraActions: "追加出手次数",
};

export interface NativeTrait {
  name: string;
  /** Effects newly added at each of tiers 1 to 5; the active effect is the sum from tier 1 to the current tier. */
  tiers: readonly [NativeTraitEffects, NativeTraitEffects, NativeTraitEffects, NativeTraitEffects, NativeTraitEffects];
}

export const NATIVE_TRAIT_MAX_TIER = 5;
/** Number of the hero's own exclusive tokens needed to go from the current tier to the next; index is current tier minus one. */
export const NATIVE_TRAIT_TIER_TOKEN_COSTS = [2, 4, 8, 16] as const;
/** A locked hero is unlocked directly with one of its own exclusive tokens, starting at tier 1. */
export const NATIVE_IDENTITY_UNLOCK_TOKEN_COST = 1;
/** The three leader traits unlock at tiers 3, 4 and 5 in turn: out of battle, dungeon, battle. */
export const LEADER_FIELD_TIER = 3;
export const LEADER_DUNGEON_TIER = 4;
export const LEADER_BATTLE_TIER = 5;

export const HIGH_HP_DAMAGE_THRESHOLD_BPS = 7_000;

type Tiers = NativeTrait["tiers"];
const trait = (name: string, ...tiers: Tiers): NativeTrait => ({ name, tiers });
type SpecialtyStage = Omit<NativeTraitEffects, "specialtySkill">;
const SPECIALTY_DEFAULT_STAGES: readonly [SpecialtyStage, SpecialtyStage, SpecialtyStage] = [
  { specialtySkillEffectBps: 5_000 }, { specialtySkillEffectBps: 5_000 }, { specialtySkillRageCostBps: -2_500 },
];
/**
 * Three-step specialty divine skill progression on top of the original five-tier effects; by default tier 1 effect +50%, tier 3 another +50%, tier 5 rage cost -25%;
 * divine skills with individual WEGO adjustments pass their own tier 1, 3 and 5 contents.
 */
const withSpecialtySkill = (
  specialtySkill: SpecialtySkillId,
  base: NativeTrait,
  stages: readonly [SpecialtyStage, SpecialtyStage, SpecialtyStage] = SPECIALTY_DEFAULT_STAGES,
): NativeTrait => {
  const [t1, t2, t3, t4, t5] = base.tiers;
  const add = (tier: NativeTraitEffects, stage: SpecialtyStage) =>
    Object.keys(stage).length === 0 ? tier : { ...tier, specialtySkill, ...stage };
  return { name: base.name, tiers: [add(t1, stages[0]), t2, add(t3, stages[1]), t4, add(t5, stages[2])] };
};

export const NATIVE_TRAITS: Record<string, NativeTrait> = {
  // 26 native heroes: easy to obtain, small growth per tier.
  "htz-0121": trait("云天之志",
    { damageDealtBps: 100 }, { damageDealtBps: 100 }, { speedBps: 100 }, { damageDealtBps: 100 }, { damageDealtBps: 100, speedBps: 100 }),
  "htz-0122": trait("龙吟",
    { initialRage: 8 }, { initialRage: 6 }, { damagePerTenRageBps: 20 }, { initialRage: 6 }, { damagePerTenRageBps: 20 }),
  "htz-0111": trait("青锋",
    { criticalBps: 100 }, { criticalBps: 50 }, { highHpDamageBps: 200 }, { criticalBps: 50 }, { criticalBps: 100, highHpDamageBps: 200 }),
  "htz-0112": trait("书卷清心",
    { sealResistanceBps: 150 }, { sealHitBps: 100 }, { sealResistanceBps: 100 }, { sealHitBps: 100 }, { sealResistanceBps: 150 }),
  "htz-0113": trait("飞扬",
    { speedBps: 150 }, { dodgeBps: 100 }, { speedBps: 100 }, { dodgeBps: 100 }, { speedBps: 150 }),
  "htz-0114": trait("风餐露宿",
    { roundRegenBps: 50 }, { healingReceivedBps: 200 }, { roundRegenBps: 30 }, { damageReductionBps: 100 }, { roundRegenBps: 40 }),
  "htz-0123": trait("凌风",
    { dodgeBps: 100 }, { speedBps: 100 }, { dodgeBps: 100 }, { speedBps: 100 }, { dodgeBps: 100, hitRageBps: 1_000 }),
  "htz-0124": trait("温润",
    { healingReceivedBps: 250 }, { damageReductionBps: 100 }, { healingReceivedBps: 200 }, { roundRegenBps: 30 }, { healingReceivedBps: 250 }),
  "htz-0131": trait("九幽",
    { lowHpDamageMaxBps: 300 }, { hitRageBps: 1_000 }, { lowHpDamageMaxBps: 200 }, { hitRageBps: 1_000 }, { lowHpDamageMaxBps: 300 }),
  "htz-0132": trait("问天之怒",
    { hitRageBps: 1_500 }, { hitRageBps: 1_000 }, { damagePerTenRageBps: 20 }, { hitRageBps: 1_000 }, { damagePerTenRageBps: 20 }),
  "htz-0133": trait("无忧",
    { damageReductionBps: 100 }, { sealResistanceBps: 150 }, { damageReductionBps: 100 }, { sealResistanceBps: 100 }, { damageReductionBps: 100 }),
  "htz-0134": trait("轻涂",
    { sealHitBps: 150 }, { speedBps: 100 }, { sealHitBps: 100 }, { speedBps: 100 }, { sealHitBps: 150 }),
  "htz-0135": trait("夜枭",
    { knockdownRage: 5 }, { criticalBps: 50 }, { knockdownRage: 4 }, { criticalBps: 50 }, { knockdownRage: 5, criticalBps: 100 }),
  "htz-0211": trait("燕回",
    { speedBps: 100 }, { dodgeBps: 100 }, { initialRage: 5 }, { speedBps: 100 }, { dodgeBps: 100, initialRage: 5 }),
  "htz-0212": trait("妙手回春",
    { medicineBps: 500 }, { healingReceivedBps: 200 }, { medicineBps: 500 }, { healingReceivedBps: 200 }, { medicineBps: 500 }),
  "htz-0213": trait("烟然",
    { highHpDamageBps: 200 }, { dodgeBps: 100 }, { highHpDamageBps: 150 }, { dodgeBps: 100 }, { highHpDamageBps: 200 }),
  "htz-0217": trait("御景",
    { initialRage: 5 }, { sealResistanceBps: 100 }, { initialRage: 5 }, { sealResistanceBps: 150 }, { initialRage: 5 }),
  "htz-0221": trait("桂花酿",
    { wineRageBps: 1_500 }, { roundRegenBps: 30 }, { wineRageBps: 1_000 }, { roundRegenBps: 30 }, { wineRageBps: 1_500 }),
  "htz-0222": trait("霜月",
    { sealResistanceBps: 150 }, { healingReceivedBps: 200 }, { sealResistanceBps: 100 }, { healingReceivedBps: 200 }, { sealResistanceBps: 150, damageReductionBps: 100 }),
  "htz-0223": trait("解语",
    { sealHitBps: 100 }, { medicineBps: 500 }, { sealHitBps: 100 }, { medicineBps: 500 }, { sealHitBps: 150 }),
  "htz-0224": trait("寒江",
    { damagePerTenRageBps: 15 }, { criticalBps: 50 }, { damagePerTenRageBps: 15 }, { criticalBps: 50 }, { damagePerTenRageBps: 20 }),
  "htz-0231": trait("千寻",
    { criticalBps: 50 }, { speedBps: 100 }, { criticalBps: 50 }, { speedBps: 100 }, { criticalBps: 100 }),
  "htz-0232": trait("星遥",
    { initialRage: 5 }, { hitRageBps: 1_000 }, { initialRage: 3 }, { hitRageBps: 1_000 }, { initialRage: 4, hitRageBps: 1_000 }),
  "htz-0233": trait("云舒",
    { healingReceivedBps: 200 }, { dodgeBps: 100 }, { healingReceivedBps: 200 }, { dodgeBps: 100 }, { healingReceivedBps: 200, dodgeBps: 100 }),
  "htz-0234": trait("无殇",
    { lowHpDamageMaxBps: 200 }, { damageReductionBps: 50 }, { lowHpDamageMaxBps: 200 }, { damageReductionBps: 50 }, { lowHpDamageMaxBps: 200, damageReductionBps: 50 }),
  "htz-0235": trait("清晚",
    { damageDealtBps: 50, damageReductionBps: 50 }, { damageDealtBps: 50 }, { damageReductionBps: 50 }, { damageDealtBps: 50 }, { damageDealtBps: 50, damageReductionBps: 50 }),
  // 19 Three Realms generals: hard to obtain, higher growth per tier.
  "htz-1580": withSpecialtySkill("rage_spell_ward", trait("天河元帅",
    { damageReductionBps: 200 }, { healingReceivedBps: 400 }, { lowHpReductionMaxBps: 600 }, { damageReductionBps: 200 }, { lowHpReductionMaxBps: 600, healingReceivedBps: 400 })),
  "htz-1615": withSpecialtySkill("rage_blood_drain", trait("紫金红葫芦",
    { medicineBps: 800 }, { sealHitBps: 200 }, { medicineBps: 600 }, { sealHitBps: 200 }, { medicineBps: 600, sealHitBps: 200 }),
  [{ specialtySkillDrainBps: 500, specialtySkillDrainCapPerLevel: 7 }, { specialtySkillDrainBps: 500, specialtySkillDrainCapPerLevel: 8 },
    { specialtySkillRageCostBps: -2_500 }]),
  "htz-1685": withSpecialtySkill("rage_hazard_evasion", trait("潜龙暗影",
    { speedBps: 200 }, { dodgeBps: 150 }, { speedBps: 150 }, { dodgeBps: 150 }, { speedBps: 150, dodgeBps: 100 })),
  "htz-1710": withSpecialtySkill("rage_cloud_robe", trait("建木生息",
    { roundRegenBps: 100 }, { healingReceivedBps: 300 }, { roundRegenBps: 100 }, { healingReceivedBps: 300 }, { roundRegenBps: 150, healingReceivedBps: 300 })),
  "htz-1745": withSpecialtySkill("rage_group_guard", trait("磐石不移",
    { damageReductionBps: 200 }, { sealResistanceBps: 200 }, { damageReductionBps: 200 }, { sealResistanceBps: 200 }, { damageReductionBps: 300, sealResistanceBps: 200 })),
  "htz-2066": withSpecialtySkill("rage_rage_tax", trait("纵横捭阖",
    { sealHitBps: 200 }, { sealResistanceBps: 150 }, { sealHitBps: 200 }, { sealResistanceBps: 150 }, { sealHitBps: 300, speedBps: 200 })),
  "htz-2074": withSpecialtySkill("rage_group_armor_break", trait("三板斧",
    { damagePerTenRageBps: 40 }, { wineRageBps: 2_000 }, { damagePerTenRageBps: 30 }, { wineRageBps: 2_000 }, { damagePerTenRageBps: 40, wineRageBps: 2_000 })),
  "htz-2076": withSpecialtySkill("rage_group_haste", trait("疾袭",
    { speedBps: 200 }, { knockdownRage: 6 }, { speedBps: 150 }, { knockdownRage: 6 }, { speedBps: 150, knockdownRage: 8 })),
  "htz-2077": withSpecialtySkill("rage_clear_mirror", trait("大觉",
    { sealResistanceBps: 300 }, { dodgeBps: 100 }, { sealResistanceBps: 200 }, { dodgeBps: 100 }, { sealResistanceBps: 300, dodgeBps: 200 }),
  [{ specialtySkillEffectBps: 5_000 }, { specialtySkillPersistent: true }, { specialtySkillRageCostBps: -2_500 }]),
  "htz-2078": withSpecialtySkill("rage_spell_reversal", trait("天眼",
    { criticalBps: 200 }, { sealHitBps: 100 }, { criticalBps: 150 }, { sealHitBps: 100 }, { criticalBps: 200, sealHitBps: 200 })),
  "htz-2079": withSpecialtySkill("rage_mind_unity", trait("人参果",
    { roundRegenBps: 80 }, { damageReductionBps: 100 }, { roundRegenBps: 60 }, { damageReductionBps: 100 }, { roundRegenBps: 80, damageReductionBps: 150 })),
  "htz-2080": withSpecialtySkill("rage_mana_drain", trait("四海龙威",
    { initialRage: 10 }, { criticalBps: 100 }, { initialRage: 8 }, { criticalBps: 100 }, { initialRage: 10, criticalBps: 150 }),
  [{ specialtySkillDrainBps: 1_500, specialtySkillDrainCapPerLevel: 5 }, { specialtySkillDrainBps: 1_500, specialtySkillDrainCapPerLevel: 5 },
    { specialtySkillRageCostBps: -2_500 }]),
  "htz-2081": withSpecialtySkill("rage_group_calm_spirit", trait("慈航普度",
    { healingReceivedBps: 400 }, { sealResistanceBps: 200 }, { healingReceivedBps: 400 }, { sealResistanceBps: 200 }, { healingReceivedBps: 500, roundRegenBps: 50 })),
  "htz-2082": withSpecialtySkill("rage_beast_command", trait("兽王之怒",
    { hitRageBps: 2_000 }, { lowHpDamageMaxBps: 300 }, { hitRageBps: 2_000 }, { lowHpDamageMaxBps: 300 },
    { hitRageBps: 2_500, lowHpDamageMaxBps: 400, berserkPerTenRageBps: 100 })),
  "htz-2083": withSpecialtySkill("rage_group_incite", trait("平天",
    { highHpDamageBps: 300 }, { damageReductionBps: 100 }, { highHpDamageBps: 300 }, { damageReductionBps: 100 }, { highHpDamageBps: 300, damageReductionBps: 150 })),
  "htz-2084": withSpecialtySkill("rage_group_ceasefire", trait("大愿",
    { damageReductionBps: 150 }, { roundRegenBps: 40 }, { damageReductionBps: 150 }, { roundRegenBps: 40 }, { damageReductionBps: 200, sealResistanceBps: 300 })),
  "htz-2085": withSpecialtySkill("rage_group_slow", trait("盘丝缚",
    { sealHitBps: 300 }, { speedBps: 100 }, { sealHitBps: 200 }, { speedBps: 100 }, { sealHitBps: 300, dodgeBps: 150 })),
  "htz-2086": withSpecialtySkill("rage_life_wound", trait("巫祝",
    { damageDealtBps: 150 }, { damagePerTenRageBps: 20 }, { damageDealtBps: 100 }, { damagePerTenRageBps: 20 }, { damageDealtBps: 150, damagePerTenRageBps: 20 }),
  [{ specialtySkillDrainBps: 1_000, specialtySkillDrainCapPerLevel: 7 }, { specialtySkillDrainBps: 1_000, specialtySkillDrainCapPerLevel: 8 },
    { specialtySkillRageCostBps: -2_500 }]),
  "htz-2060": withSpecialtySkill("rage_mana_wound", trait("长歌",
    { physicalCriticalPerTenRageBps: 30 }, { initialRage: 10 }, { physicalCriticalPerTenRageBps: 30 }, { initialRage: 8 },
    { physicalCriticalPerTenRageBps: 40, initialRage: 10 }),
  // WEGO setting: Mofa Zhishang is too strong, so the boost also raises rage cost (40 -> 50 -> 60), with nothing added at tier 5.
  [{ specialtySkillDrainBps: 1_500, specialtySkillDrainCapPerLevel: 5, specialtySkillRageCostBps: 2_500 },
    { specialtySkillDrainBps: 500, specialtySkillDrainCapPerLevel: 5, specialtySkillRageCostBps: 2_500 }, {}]),
};

/** Fantasy Westward Journey partners expand five tiers at a fixed pace of a core and a support effect; red quality is 1.25 times purple per tier. */
function mhxyTrait(entry: MhxyPartner): NativeTrait {
  const scale = entry.quality === "red" ? 1.25 : 1;
  const amount = (effect: MhxyPartner["core"], factor: number) => {
    const raw = MHXY_EFFECT_UNITS[effect] * scale * factor;
    // Rage points round to integers; basis points round to tens.
    return effect === "initialRage" || effect === "knockdownRage" ? Math.round(raw) : Math.round(raw / 10) * 10;
  };
  const core = (factor: number) => ({ [entry.core]: amount(entry.core, factor) });
  const secondary = (factor: number) => ({ [entry.secondary]: amount(entry.secondary, factor) });
  return trait(entry.traitName, core(1), secondary(1), core(0.75), secondary(1), { ...core(1), ...secondary(0.75) });
}

for (const entry of MHXY_PARTNERS) NATIVE_TRAITS[mhxyPartnerId(entry)] = mhxyTrait(entry);

const NO_EFFECTS: NativeTraitEffects = {};

export function clampTraitTier(tier: number | undefined): number {
  return Math.min(NATIVE_TRAIT_MAX_TIER, Math.max(1, Math.floor(tier ?? 1)));
}

const traitEffectsById = new Map(Object.entries(NATIVE_TRAITS).map(([id, trait]) => {
  const total: Record<string, number | string> = {};
  const byTier = trait.tiers.map(step => {
    for (const [key, value] of Object.entries(step)) {
      total[key] = typeof value === "number" ? (total[key] as number ?? 0) + value : value;
    }
    return Object.freeze({ ...total }) as NativeTraitEffects;
  });
  return [id, byTier];
}));

export function nativeTraitEffects(characterId: string | undefined, tier?: number): NativeTraitEffects {
  return characterId === undefined ? NO_EFFECTS : traitEffectsById.get(characterId)?.[clampTraitTier(tier) - 1] ?? NO_EFFECTS;
}

export function hasNativeTrait(effects: NativeTraitEffects): boolean {
  return effects !== NO_EFFECTS;
}

/** Damage reduction from traits: fixed reduction plus reduction by lost HP ratio. */
export function nativeTraitDamageReductionBps(effects: NativeTraitEffects, unit: { hp: number; maxHp: number }): number {
  const lostBps = Math.max(0, 10_000 - Math.floor(unit.hp * 10_000 / Math.max(1, unit.maxHp)));
  return (effects.damageReductionBps ?? 0) + Math.floor((effects.lowHpReductionMaxBps ?? 0) * lostBps / 10_000);
}

/** Damage bonus from traits: the sum of fixed, rage held and HP ratio parts. */
export function nativeTraitDamageDealtBps(
  effects: NativeTraitEffects,
  unit: { rage: number; hp: number; maxHp: number },
): number {
  const hpBps = Math.floor(unit.hp * 10_000 / Math.max(1, unit.maxHp));
  return (effects.damageDealtBps ?? 0)
    + Math.floor(unit.rage / 10) * (effects.damagePerTenRageBps ?? 0)
    + Math.floor((effects.lowHpDamageMaxBps ?? 0) * Math.max(0, 10_000 - hpBps) / 10_000)
    + (hpBps >= HIGH_HP_DAMAGE_THRESHOLD_BPS ? effects.highHpDamageBps ?? 0 : 0);
}

const pct = (bps: number) => `${bps / 100}%`;

export interface SpecialtySkillBonus {
  boost: SpecialtySkillBoost;
  multiplierBps: number;
  drainBps: number;
  drainCapPerLevel: number;
  persistent: boolean;
}

/** Boost content when this hero casts its specialty divine skill; undefined for other skills or without the trait. */
export function traitSpecialtySkillBonus(effects: NativeTraitEffects, abilityId: string | undefined): SpecialtySkillBonus | undefined {
  if (effects.specialtySkill === undefined || effects.specialtySkill !== abilityId) return undefined;
  return {
    boost: SPECIALTY_SKILLS[effects.specialtySkill].boost,
    multiplierBps: 10_000 + (effects.specialtySkillEffectBps ?? 0),
    drainBps: effects.specialtySkillDrainBps ?? 0,
    drainCapPerLevel: effects.specialtySkillDrainCapPerLevel ?? 0,
    persistent: effects.specialtySkillPersistent === true,
  };
}

/** Rage cost multiplier when this hero casts its specialty divine skill; one times for other skills or without the trait. */
export function traitSpecialtySkillRageCostMultiplierBps(effects: NativeTraitEffects, abilityId: string): number {
  return effects.specialtySkill === abilityId ? 10_000 + (effects.specialtySkillRageCostBps ?? 0) : 10_000;
}

/** Generates the Chinese description from effects, so display and actual rules share one source. */
export function nativeTraitDescription(effects: NativeTraitEffects): string {
  const parts: string[] = [];
  if (effects.speedBps) parts.push(`速度+${pct(effects.speedBps)}`);
  if (effects.sealHitBps) parts.push(`封印命中+${pct(effects.sealHitBps)}`);
  if (effects.sealResistanceBps) parts.push(`抗封印+${pct(effects.sealResistanceBps)}`);
  if (effects.criticalBps) parts.push(`物理与法术暴击率+${pct(effects.criticalBps)}`);
  if (effects.dodgeBps) parts.push(`物理与法术躲避+${pct(effects.dodgeBps)}`);
  if (effects.healingReceivedBps) parts.push(`受到的治疗+${pct(effects.healingReceivedBps)}`);
  if (effects.damageDealtBps) parts.push(`造成的伤害+${pct(effects.damageDealtBps)}`);
  if (effects.damageReductionBps) parts.push(`受到的伤害-${pct(effects.damageReductionBps)}`);
  if (effects.damagePerTenRageBps) {
    parts.push(`每持有10点愤怒，造成的伤害+${pct(effects.damagePerTenRageBps)}（最多+${pct(effects.damagePerTenRageBps * 15)}）`);
  }
  if (effects.berserkPerTenRageBps) {
    parts.push(`每持有10点愤怒，狂暴几率+${pct(effects.berserkPerTenRageBps)}（最多+${pct(effects.berserkPerTenRageBps * 15)}）`);
  }
  if (effects.physicalCriticalPerTenRageBps) {
    parts.push(`每持有10点愤怒，必杀几率+${pct(effects.physicalCriticalPerTenRageBps)}（最多+${pct(effects.physicalCriticalPerTenRageBps * 15)}）`);
  }
  if (effects.lowHpDamageMaxBps) parts.push(`气血越低造成的伤害越高，最多+${pct(effects.lowHpDamageMaxBps)}`);
  if (effects.lowHpReductionMaxBps) parts.push(`气血越低受到的伤害越少，最多-${pct(effects.lowHpReductionMaxBps)}`);
  if (effects.highHpDamageBps) parts.push(`气血不低于70%时造成的伤害+${pct(effects.highHpDamageBps)}`);
  if (effects.hitRageBps) parts.push(`受到伤害获得的愤怒+${pct(effects.hitRageBps)}`);
  if (effects.initialRage) parts.push(`开场愤怒+${effects.initialRage}`);
  if (effects.knockdownRage) parts.push(`击倒敌方单位后获得${effects.knockdownRage}点愤怒`);
  if (effects.wineRageBps) parts.push(`喝酒获得的愤怒+${pct(effects.wineRageBps)}`);
  if (effects.medicineBps) parts.push(`使用药品的气血回复量+${pct(effects.medicineBps)}`);
  if (effects.roundRegenBps) parts.push(`每回合结束回复${pct(effects.roundRegenBps)}最大气血`);
  if (effects.specialtySkill) {
    const skill: { name: string; boost: SpecialtySkillBoost; label?: string } = SPECIALTY_SKILLS[effects.specialtySkill];
    const own = `本人施放的${skill.name}`;
    if (effects.specialtySkillEffectBps) {
      parts.push(`${own}${skill.label ?? SPECIALTY_BOOST_LABELS[skill.boost]}+${pct(effects.specialtySkillEffectBps)}`);
    }
    if (effects.specialtySkillDrainBps) parts.push(`${own}扣除比例+${effects.specialtySkillDrainBps / 100}个百分点`);
    if (effects.specialtySkillDrainCapPerLevel) parts.push(`${own}扣除上限+等级×${effects.specialtySkillDrainCapPerLevel}`);
    if (effects.specialtySkillPersistent) parts.push(`${own}持续到战斗结束`);
    if (effects.specialtySkillRageCostBps) {
      const cost = effects.specialtySkillRageCostBps;
      parts.push(`${own}愤怒消耗${cost < 0 ? "-" : "+"}${pct(Math.abs(cost))}`);
    }
  }
  return `${parts.join("；")}。`;
}

/** Descriptions of the effects added at each of the five tiers, and the cumulative description at a given tier. */
export function nativeTraitTierDescriptions(characterId: string): string[] {
  return NATIVE_TRAITS[characterId]!.tiers.map(nativeTraitDescription);
}

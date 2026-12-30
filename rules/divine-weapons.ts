import type { WeaponKind } from "./character-weapons";
import type { ItemQualityName } from "./item-quality";
import type { BaseStats, SpellElement } from "./types";

/**
 * Divine weapons: one per hero, separate from the six equipment slots. A hero may only wear a divine
 * weapon of a class the hero's identity can wield (13 classes x 4 weapons; bows, zithers and ruyi have none).
 * Only heroes carry them; summons, nascent spirits and monsters never do.
 *
 * Every value here is a WEGO project setting, not taken from any reference game.
 * Two pure data tables: traits (panel values or battle runtime parameters) and weapons (which traits each has).
 * The panel folds trait `stats` / `multipliersBps`; the battle passive of each weapon is generated from the
 * trait `runtime` values (see the divine part of equipment-passives.ts). No weapon has its own code.
 *
 * Ranks: a weapon is tempered from rank 1 to rank 9. Every trait value is the table value (100%) times the rank
 * strength (60% at rank 1, +5% per rank, 100% at rank 9); all table values are multiples of 100 bps, so every
 * scaled value is a whole bps. When no rank is given the engine uses rank 9 (event lineups, AI training);
 * player paths always pass the account's rank. Points: every won tale fight pays by star, doubled the first time.
 */

export const DIVINE_WEAPON_MAX_RANK = 9;
/** Points to redeem a weapon whose tale is cleared; it arrives at rank 1. */
export const DIVINE_REDEEM_COST = 600;
/** Replayed fights per Beijing day that still pay points; first wins never count. */
export const DIVINE_DAILY_FIGHTS = 10;
/** Points to temper from rank r to rank r + 1, indexed by r - 1. */
const TEMPER_COSTS = [200, 300, 500, 600, 700, 900, 1_000, 1_200] as const;

/** Trait strength of a rank in bps of the table value: 6000 at rank 1, 10000 at rank 9. */
export function divineRankBps(rank: number): number {
  return 6_000 + 500 * (rank - 1);
}

/** Points to temper from `rank` to `rank + 1`; undefined at the top rank. */
export function divineTemperCost(rank: number): number | undefined {
  return TEMPER_COSTS[rank - 1];
}

/** Points for winning one tale fight at stars 1 to 6: exponential, about x1.6 per star and rounded (WEGO setting). */
const FIGHT_POINTS = [20, 32, 50, 80, 125, 200] as const;

/** Points for winning one tale fight at a star (1-6), doubled the first time that fight is won. */
export function divineFightPoints(star: number, first: boolean): number {
  const points = FIGHT_POINTS[star - 1]!;
  return first ? points * 2 : points;
}

/** Quality shown for a rank: 1-3 精良, 4-6 史诗, 7-9 传说. */
export function divineRankQuality(rank: number): ItemQualityName {
  return rank >= 7 ? "传说" : rank >= 4 ? "史诗" : "精良";
}

/** A table value (bps) at a rank; exact integer division because table values are multiples of 100. */
function atRank(bps: number, rank: number): number {
  return bps * divineRankBps(rank) / 10_000;
}

export interface DivineWeaponRuntime {
  /** Share of HP actually removed by the wearer's physical damage on an enemy that heals the wearer. */
  physicalLifestealBps?: number;
  /** Share of HP actually removed by the wearer's magic damage on an enemy that heals the wearer. */
  magicLifestealBps?: number;
  /** Percentage bonus on the wearer's magic damage result. */
  magicDamageBonusBps?: number;
  /** Extra percentage bonus on the wearer's magic damage result for spells of these elements. */
  elementMagicDamageBonusBps?: Partial<Record<SpellElement, number>>;
}

export interface DivineTraitDefinition {
  label: string;
  /** Player-facing text; `{v}` becomes the trait value at the weapon's rank, as a percentage. */
  text: string;
  /** Flat panel stats; bps stats keep the zero point of the hero base panel (hit rate 10_000, others 0). */
  stats?: Partial<BaseStats>;
  /** Panel percentages, added to the equipment passive percentages ("swiftness", "vitality") on the same base. */
  multipliersBps?: Partial<Record<"maxHp" | "speed", number>>;
  runtime?: DivineWeaponRuntime;
}

export const DIVINE_TRAITS = {
  speed: { label: "先至", text: "速度提高{v}", multipliersBps: { speed: 300 } },
  seal: { label: "夺目", text: "封印命中率提高{v}", stats: { sealHitBps: 300 } },
  resist: { label: "定心", text: "封印抵抗提高{v}", stats: { sealResistanceBps: 400 } },
  dodge: { label: "流云", text: "物理与法术闪避率各提高{v}", stats: { physicalDodgeRateBps: 300, magicDodgeRateBps: 300 } },
  drain: { label: "饮血", text: "物理攻击实际扣除气血的{v}转为自身气血", runtime: { physicalLifestealBps: 800 } },
  pierce: { label: "破甲", text: "物理攻击无视目标{v}防御", stats: { physicalDefenseIgnoreBps: 400 } },
  crit: { label: "会心", text: "物理暴击率提高{v}", stats: { physicalCriticalChanceBps: 400 } },
  frenzy: { label: "狂意", text: "狂暴触发率提高{v}", stats: { berserkChanceBps: 500 } },
  hit: { label: "凝锋", text: "物理命中率提高{v}", stats: { physicalHitRateBps: 400 } },
  magic: { label: "通玄", text: "法术伤害提高{v}", runtime: { magicDamageBonusBps: 500 } },
  thunder: { label: "天罚", text: "雷系法术伤害再提高{v}", runtime: { elementMagicDamageBonusBps: { thunder: 500 } } },
  fire: { label: "炽焰", text: "火系法术伤害再提高{v}", runtime: { elementMagicDamageBonusBps: { fire: 500 } } },
  water: { label: "沧溟", text: "水系法术伤害再提高{v}", runtime: { elementMagicDamageBonusBps: { water: 500 } } },
  earth: { label: "坤舆", text: "土系法术伤害再提高{v}", runtime: { elementMagicDamageBonusBps: { earth: 500 } } },
  // Half of drain: a spell heals from every target it hits.
  siphon: { label: "汲灵", text: "法术攻击实际扣除气血的{v}转为自身气血", runtime: { magicLifestealBps: 400 } },
  heal: { label: "回春", text: "治疗效果提高{v}", stats: { healingPowerBps: 600 } },
  ward: { label: "护体", text: "受到的治疗提高{v}", stats: { healingReceivedBps: 600 } },
  life: { label: "长生", text: "气血上限提高{v}", multipliersBps: { maxHp: 400 } },
} as const satisfies Record<string, DivineTraitDefinition>;

export type DivineTraitId = keyof typeof DIVINE_TRAITS;

interface DivineWeaponRow {
  label: string;
  kind: WeaponKind;
  /** Chinese role label shown to players. */
  role: string;
  traits: readonly DivineTraitId[];
}

/** Keyed by id, so a duplicate id is a compile error; trait keys and classes are checked by the types. */
const DIVINE_WEAPON_TABLE = {
  jinghong: { label: "惊鸿刀", kind: "dao", role: "封印", traits: ["speed", "dodge"] },
  fenxiao: { label: "焚霄刀", kind: "dao", role: "法术", traits: ["magic", "fire", "siphon"] },
  zhanyue: { label: "斩岳刀", kind: "dao", role: "物理", traits: ["pierce", "crit"] },
  qingluan: { label: "青鸾刀", kind: "dao", role: "治疗", traits: ["heal", "speed"] },
  guanhong: { label: "贯虹剑", kind: "sword", role: "封印", traits: ["speed", "seal"] },
  xuanxiao: { label: "玄霄剑", kind: "sword", role: "法术", traits: ["magic", "thunder", "siphon"] },
  yinsha: { label: "饮煞剑", kind: "sword", role: "物理", traits: ["drain", "crit"] },
  canglong: { label: "苍龙剑", kind: "sword", role: "治疗", traits: ["heal", "ward"] },
  zhuixing: { label: "追星枪", kind: "spear", role: "封印", traits: ["speed", "seal"] },
  canglang: { label: "沧浪枪", kind: "spear", role: "法术", traits: ["magic", "water", "siphon"] },
  pojun: { label: "破军枪", kind: "spear", role: "物理", traits: ["pierce", "hit"] },
  fusang: { label: "扶桑枪", kind: "spear", role: "治疗", traits: ["heal", "life"] },
  midie: { label: "迷蝶扇", kind: "fan", role: "封印", traits: ["seal", "dodge"] },
  chihuang: { label: "赤凰扇", kind: "fan", role: "法术", traits: ["magic", "fire", "siphon"] },
  liefeng: { label: "裂风扇", kind: "fan", role: "物理", traits: ["crit", "frenzy"] },
  chunlin: { label: "春霖扇", kind: "fan", role: "治疗", traits: ["heal", "ward"] },
  fuyue: { label: "缚月鞭", kind: "whip", role: "封印", traits: ["seal", "resist"] },
  chedian: { label: "掣电鞭", kind: "whip", role: "法术", traits: ["magic", "thunder", "siphon"] },
  chilian: { label: "赤练鞭", kind: "whip", role: "物理", traits: ["drain", "hit"] },
  qingluo: { label: "青萝鞭", kind: "whip", role: "治疗", traits: ["heal", "speed"] },
  zhenhun: { label: "镇魂杖", kind: "staff", role: "封印", traits: ["seal", "resist"] },
  xuanbing: { label: "玄冰杖", kind: "staff", role: "法术", traits: ["magic", "water", "siphon"] },
  xiangmo: { label: "降魔杖", kind: "staff", role: "物理", traits: ["frenzy", "hit"] },
  puti: { label: "菩提杖", kind: "staff", role: "治疗", traits: ["heal", "life"] },
  huanxing: { label: "幻星珠", kind: "orb", role: "封印", traits: ["speed", "seal"] },
  kunyuan: { label: "坤元珠", kind: "orb", role: "法术", traits: ["magic", "earth", "siphon"] },
  xuepo: { label: "血魄珠", kind: "orb", role: "物理", traits: ["drain", "frenzy"] },
  jiaolei: { label: "鲛泪珠", kind: "orb", role: "治疗", traits: ["heal", "ward"] },
  liuguang: { label: "流光环", kind: "rings", role: "封印", traits: ["speed", "dodge"] },
  riyao: { label: "日曜环", kind: "rings", role: "法术", traits: ["magic", "fire", "siphon"] },
  shiyue: { label: "噬月环", kind: "rings", role: "物理", traits: ["crit", "hit"] },
  tongxin: { label: "同心环", kind: "rings", role: "治疗", traits: ["heal", "ward"] },
  yanyu: { label: "烟雨伞", kind: "umbrella", role: "封印", traits: ["seal", "dodge"] },
  leize: { label: "雷泽伞", kind: "umbrella", role: "法术", traits: ["magic", "thunder", "siphon"] },
  xiuluo: { label: "修罗伞", kind: "umbrella", role: "物理", traits: ["drain", "crit"] },
  huazhao: { label: "花朝伞", kind: "umbrella", role: "治疗", traits: ["heal", "life"] },
  dinghai: { label: "定海斧", kind: "axe", role: "封印", traits: ["seal", "resist"] },
  rongyan: { label: "熔岩斧", kind: "axe", role: "法术", traits: ["magic", "earth", "siphon"] },
  kaitian: { label: "开天斧", kind: "axe", role: "物理", traits: ["pierce", "frenzy"] },
  xuangui: { label: "玄龟斧", kind: "axe", role: "治疗", traits: ["heal", "life"] },
  zhenpo: { label: "震魄锤", kind: "hammer", role: "封印", traits: ["seal", "resist"] },
  benlei: { label: "奔雷锤", kind: "hammer", role: "法术", traits: ["magic", "thunder", "siphon"] },
  yunxing: { label: "陨星锤", kind: "hammer", role: "物理", traits: ["pierce", "crit"] },
  jinlian: { label: "金莲锤", kind: "hammer", role: "治疗", traits: ["heal", "ward"] },
  youying: { label: "幽影爪", kind: "claw", role: "封印", traits: ["speed", "dodge"] },
  hanpo: { label: "寒魄爪", kind: "claw", role: "法术", traits: ["magic", "water", "siphon"] },
  xuelang: { label: "血狼爪", kind: "claw", role: "物理", traits: ["drain", "crit"] },
  linghu: { label: "灵狐爪", kind: "claw", role: "治疗", traits: ["heal", "speed"] },
  shexin: { label: "摄心绫", kind: "ribbon", role: "封印", traits: ["seal", "speed"] },
  liuhuo: { label: "流火绫", kind: "ribbon", role: "法术", traits: ["magic", "fire", "siphon"] },
  feiren: { label: "绯刃绫", kind: "ribbon", role: "物理", traits: ["crit", "hit"] },
  yunshui: { label: "云水绫", kind: "ribbon", role: "治疗", traits: ["heal", "ward"] },
} as const satisfies Record<string, DivineWeaponRow>;

export type DivineWeaponId = keyof typeof DIVINE_WEAPON_TABLE;

export interface DivineWeaponDefinition extends DivineWeaponRow {
  id: DivineWeaponId;
}

export const DIVINE_WEAPONS: readonly DivineWeaponDefinition[] = (Object.entries(DIVINE_WEAPON_TABLE) as Array<[DivineWeaponId, DivineWeaponRow]>)
  .map(([id, row]) => ({ id, ...row }));

const byId = new Map<string, DivineWeaponDefinition>(DIVINE_WEAPONS.map(weapon => [weapon.id, weapon]));

export function divineWeaponDefinition(id: unknown): DivineWeaponDefinition | undefined {
  return typeof id === "string" ? byId.get(id) : undefined;
}

/** Weapon classes that have divine weapons. */
export const DIVINE_WEAPON_KINDS: readonly WeaponKind[] = [...new Set(DIVINE_WEAPONS.map(weapon => weapon.kind))];

/** Battle passive id generated for a divine weapon at a rank; it goes in the hero's passive list, never on equipment. */
export function divineWeaponPassiveId(id: string, rank = DIVINE_WEAPON_MAX_RANK): `divine_${string}` {
  return `divine_${id}_${rank}`;
}

/** Folded runtime parameters of one weapon's traits at a rank. */
export function divineWeaponRuntime(weapon: DivineWeaponDefinition, rank = DIVINE_WEAPON_MAX_RANK): DivineWeaponRuntime | undefined {
  let runtime: DivineWeaponRuntime | undefined;
  for (const traitId of weapon.traits) {
    const trait: DivineTraitDefinition = DIVINE_TRAITS[traitId];
    if (!trait.runtime) continue;
    runtime ??= {};
    if (trait.runtime.physicalLifestealBps) runtime.physicalLifestealBps = (runtime.physicalLifestealBps ?? 0) + atRank(trait.runtime.physicalLifestealBps, rank);
    if (trait.runtime.magicLifestealBps) runtime.magicLifestealBps = (runtime.magicLifestealBps ?? 0) + atRank(trait.runtime.magicLifestealBps, rank);
    if (trait.runtime.magicDamageBonusBps) runtime.magicDamageBonusBps = (runtime.magicDamageBonusBps ?? 0) + atRank(trait.runtime.magicDamageBonusBps, rank);
    for (const [element, bps] of Object.entries(trait.runtime.elementMagicDamageBonusBps ?? {}) as Array<[SpellElement, number]>) {
      runtime.elementMagicDamageBonusBps = { ...runtime.elementMagicDamageBonusBps, [element]: (runtime.elementMagicDamageBonusBps?.[element] ?? 0) + atRank(bps, rank) };
    }
  }
  return runtime;
}

/** Passive ids a worn divine weapon adds to the hero (none when no trait has a battle runtime part). */
export function divineWeaponPassiveIds(id: unknown, rank = DIVINE_WEAPON_MAX_RANK): string[] {
  const weapon = divineWeaponDefinition(id);
  return weapon && divineWeaponRuntime(weapon, rank) ? [divineWeaponPassiveId(weapon.id, rank)] : [];
}

/** Panel part of a worn divine weapon at a rank: flat stats plus percentages. */
export function divineWeaponPanelContribution(id: unknown, rank = DIVINE_WEAPON_MAX_RANK): { stats: Partial<BaseStats>; multipliersBps: Partial<Record<"maxHp" | "speed", number>> } {
  const stats: Record<string, number> = {};
  const multipliersBps: Record<string, number> = {};
  for (const traitId of divineWeaponDefinition(id)?.traits ?? []) {
    const trait: DivineTraitDefinition = DIVINE_TRAITS[traitId];
    for (const [key, amount] of Object.entries(trait.stats ?? {})) stats[key] = (stats[key] ?? 0) + atRank(amount as number, rank);
    for (const [key, amount] of Object.entries(trait.multipliersBps ?? {})) multipliersBps[key] = (multipliersBps[key] ?? 0) + atRank(amount as number, rank);
  }
  return { stats: stats as Partial<BaseStats>, multipliersBps };
}

/** The single table value (bps) a trait's text shows; traits with two values (dodge) use the same value for both. */
function traitValueBps(trait: DivineTraitDefinition): number {
  const values = [
    ...Object.values(trait.stats ?? {}), ...Object.values(trait.multipliersBps ?? {}),
    trait.runtime?.physicalLifestealBps, trait.runtime?.magicLifestealBps, trait.runtime?.magicDamageBonusBps, ...Object.values(trait.runtime?.elementMagicDamageBonusBps ?? {}),
  ];
  return values.find((value): value is number => typeof value === "number")!;
}

/** Player-facing trait lines of a weapon at a rank, e.g. drain at rank 1 reads 4.8%. */
export function divineWeaponTraits(weapon: DivineWeaponDefinition, rank = DIVINE_WEAPON_MAX_RANK): Array<{ label: string; text: string }> {
  return weapon.traits.map(traitId => {
    const trait: DivineTraitDefinition = DIVINE_TRAITS[traitId];
    return { label: trait.label, text: trait.text.replace("{v}", `${atRank(traitValueBps(trait), rank) / 100}%`) };
  });
}

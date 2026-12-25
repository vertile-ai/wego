import type { SectId } from "./sects";
import { SECT_ATTACK_SLOT, SECT_DEFENSE_SLOT, SECT_HIT_DODGE_SLOT, SECT_SPIRIT_SLOT, sectSpeedSlot } from "./sect-skill-tree";
import type { BaseStats } from "./types";

/**
 * Passive bonuses from sect skills. In the reference game every sect has a passive that raises attack, defense, spiritual power,
 * physical hit and dodge with level, and tianmo_li also has a speed passive. The native coefficients live on the server and the
 * client does not give them; every value below is a WEGO setting, granted per level of the matching main skill: attack reads the
 * attack slot, defense the defense slot, spiritual power the spirit slot, hit and dodge the hit/dodge slot, and speed reads
 * tianmo_li's "wenjin" skill. Slots are defined in sect-skill-tree.ts.
 */
export interface SectPassiveRates {
  physicalAttack: number;
  physicalDefense: number;
  spiritualPower: number;
  speed?: number;
}

/**
 * Every sect gains 10 physical hit and 10 physical dodge (values) per sect skill level. Hit was 14 before weapons carried hit;
 * the difference is what a top weapon now gives (level 119: 129 x 4 = 516 against at most 538), so total hit stays about the same.
 */
export const SECT_PASSIVE_PHYSICAL_HIT_PER_LEVEL = 10;
export const SECT_PASSIVE_PHYSICAL_DODGE_PER_LEVEL = 10;

// Physical sect attack rates are derived from player reports (public material). A reference-game guide says tiance shows the
// highest attack bonus in the sect skill panel, and an ascended level-135 tiance has ninety-odd more attack than wanshou_ling;
// at a sect skill level of about 145 that is a 0.6 difference per level. A Yezizhu guide to Shenwu 4 stat allocation for all
// levels and sects (February 2023, self-described estimates) ranks zhenyuan_wuzhuang, lingxiao_tiangong and wuming_gu below
// wanshou_ling, by a further 18/14/16/11 points at levels 99/109/129/150; taking sect skill level as character level + 10, a
// linear fit through the origin gives about 0.1 per level. tiance at 3 per level is the baseline.
// tianmo_li "wenjin" speed of 0.4 per level comes from a measurement in a Shenwu 3 tianmo_li guide on the same site (another
// source says 0.3). No player figures were found for the other coefficients, which stay WEGO settings. Hit and dodge from the
// sect passive are the same for every sect (consistent with the native description).
const PHYSICAL = { physicalDefense: 1.2, spiritualPower: 0.6 };
const SPELL = { physicalAttack: 0.6, physicalDefense: 1, spiritualPower: 1.2 };
const CONTROL = { physicalAttack: 0.6, physicalDefense: 1, spiritualPower: 0.6 };
const SUPPORT = { physicalAttack: 0.6, physicalDefense: 1, spiritualPower: 0.6 };

export const SECT_PASSIVE_RATES: Record<SectId, SectPassiveRates> = {
  tiance: { ...PHYSICAL, physicalAttack: 3 },
  wanshou_ling: { ...PHYSICAL, physicalAttack: 2.4 },
  lingxiao_tiangong: { ...PHYSICAL, physicalAttack: 2.3 },
  zhenyuan_wuzhuang: { ...PHYSICAL, physicalAttack: 2.3 },
  wuming_gu: { ...PHYSICAL, physicalAttack: 2.3 },
  tianmo_li: { ...CONTROL, physicalAttack: 2.4, speed: 0.4 },
  donghai_longgong: SPELL,
  mowang_shan: SPELL,
  guigu: SPELL,
  qixing_fangcun: CONTROL,
  pansi_ling: CONTROL,
  wuliang: SUPPORT,
  nanhai_putuo: SUPPORT,
  youming_difu: SUPPORT,
  lingyue: SUPPORT,
};

export function sectPassiveStats(sectId: string | undefined, levels: readonly number[]): Partial<BaseStats> {
  const rates = sectId ? SECT_PASSIVE_RATES[sectId as SectId] : undefined;
  if (rates === undefined) return {};
  const level = (slot: number | undefined) => slot === undefined ? 0 : levels[slot] ?? 0;
  return {
    physicalAttack: rates.physicalAttack * level(SECT_ATTACK_SLOT),
    physicalDefense: rates.physicalDefense * level(SECT_DEFENSE_SLOT),
    spiritualPower: rates.spiritualPower * level(SECT_SPIRIT_SLOT),
    ...(rates.speed === undefined ? {} : { speed: rates.speed * level(sectSpeedSlot(sectId)) }),
    physicalHit: SECT_PASSIVE_PHYSICAL_HIT_PER_LEVEL * level(SECT_HIT_DODGE_SLOT),
    physicalDodge: SECT_PASSIVE_PHYSICAL_DODGE_PER_LEVEL * level(SECT_HIT_DODGE_SLOT),
  };
}

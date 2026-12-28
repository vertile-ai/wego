/**
 * Sect ids and combat roles as runtime lists. This module imports nothing, so config schemas can use it while
 * rule modules that read config are still loading; `sects.ts` holds the sect definitions themselves.
 */
export const SECT_IDS = [
  "tiance",
  "lingxiao_tiangong",
  "wanshou_ling",
  "donghai_longgong",
  "mowang_shan",
  "wuliang",
  "nanhai_putuo",
  "pansi_ling",
  "tianmo_li",
  "zhenyuan_wuzhuang",
  "qixing_fangcun",
  "wuming_gu",
  "youming_difu",
  "guigu",
  "lingyue",
] as const;
export type SectId = (typeof SECT_IDS)[number];

export const SECT_ROLES = ["physical", "spell", "control", "support"] as const;
export type SectRole = (typeof SECT_ROLES)[number];

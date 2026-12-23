import type { NpcRole } from "./npc-units";
import type { PvePresetId, PveRoleBands } from "./pve-tier-curves";
import type { SectId, SectRole } from "./sects";
import type { TowerMechanicId } from "./types";

/**
 * Monster templates: a template only sets each seat's combat role and possible sects;
 * at battle start each seat draws one sect from the battle seed, fixed for the whole battle.
 * Monsters have no school; they own all sect skills of the drawn sect, and strength comes from stats.
 */

/** Sects possible for each combat role: only sects that have a school with that role. */
export const ROLE_SECT_CANDIDATES: Readonly<Record<SectRole, readonly SectId[]>> = {
  physical: ["tiance", "lingxiao_tiangong", "wanshou_ling", "tianmo_li", "zhenyuan_wuzhuang", "wuming_gu"],
  spell: ["lingxiao_tiangong", "donghai_longgong", "mowang_shan"],
  control: ["lingxiao_tiangong", "pansi_ling", "tianmo_li", "zhenyuan_wuzhuang", "qixing_fangcun"],
  support: ["wuliang", "nanhai_putuo", "youming_difu"],
};

export interface MonsterSeatTemplate {
  position: NpcRole;
  /** Seat title, appended after the encounter name; boss seats get none. */
  title?: string;
  /** Possible combat roles; with more than one, one is drawn at battle start. */
  roles: readonly SectRole[];
  /** Enters as a summon-type unit (back row, summon seat tier); default is a character. */
  summon?: true;
  /** Confirmed native appearance of this seat; does not affect skills or values. */
  modelId?: string;
  /** Three native dye indices in the offline battle appearance description. */
  nativeDyeColors?: number[];
  /** Unit mechanics built into this seat, resolved the same way as in Shenmo Tower and Panlong. */
  mechanics?: TowerMechanicId[];
  /** Immune to seals for the whole battle (not to other debuffs such as healing reduction or poison). */
  sealImmune?: true;
  /** Tier preset; if unset, character seats use boss or combat role, summon-type seats use beast. */
  preset?: PvePresetId;
  /** Overrides a few tiers on the preset per drawn combat role. */
  bands?: Partial<Record<SectRole, Partial<PveRoleBands>>>;
}

/**
 * Star-general character appearance pool for Tiangang, Yijie Taoxing and Disha, random per unit:
 * the twelve player character models observed on Tiangang star units in the reference game (111, 112, 121, 122, 131, 132, 211, 212, 221, 222, 231, 232;
 * the same star name also switches models), plus player characters 1 to 12 and new characters 201 to 212 from Fantasy Westward Journey (reference client data; all with six native animation types).
 */
export const STAR_HERO_MODEL_IDS: readonly string[] = [
  "htz-0111", "htz-0112", "htz-0121", "htz-0122", "htz-0131", "htz-0132",
  "htz-0211", "htz-0212", "htz-0221", "htz-0222", "htz-0231", "htz-0232",
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 201, 203, 205, 207, 208, 209, 211, 212].map((id) => `htz-mhxy-${id}`),
];

/** Draws count distinct appearances from the star-general pool by seed; a given leader appearance comes first. */
export function rollStarHeroModels(seed: string, count: number, leaderModelId?: string): string[] {
  const random = seededRandom(`${seed}:star-models`);
  const pool = STAR_HERO_MODEL_IDS.filter((id) => id !== leaderModelId).sort(() => random() - 0.5);
  return (leaderModelId ? [leaderModelId, ...pool] : pool).slice(0, count);
}

export type MonsterSquadTemplateId = "star-squad" | "zodiac-squad" | "zodiac-elite-squad" | "yijie-squad"
  | "stargazer-physical-squad" | "stargazer-spell-squad"
  | "wanxiang-metal" | "wanxiang-wood" | "wanxiang-water" | "wanxiang-fire" | "wanxiang-earth" | "wanxiang-chaos";

/** Twelve zodiac: main monster plus guards, guardians, maids and protectors; seats follow the units observed together in zodiac battles of the reference game. */
const ZODIAC_SEATS: readonly MonsterSeatTemplate[] = [
  { position: "boss", roles: ["physical", "spell", "control", "support"], modelId: "1180" },
  { position: "output", title: "护卫", roles: ["physical"], modelId: "1185", nativeDyeColors: [3, 3, 3] },
  { position: "output", title: "护法", roles: ["spell"], modelId: "1185", nativeDyeColors: [2, 2, 2] },
  { position: "support", title: "侍女", roles: ["support"], modelId: "1170", nativeDyeColors: [1, 1, 1] },
  { position: "output", title: "守护", roles: ["physical"], modelId: "1175", nativeDyeColors: [5, 3, 0] },
];

/** One follower seat for Tiangang and Disha: take the role's tier preset and change a few tiers; back-row seats enter as summon-type units. */
function starFollower(
  title: string, position: NpcRole, role: SectRole, bands: Partial<PveRoleBands>, modelId?: string, backRow?: true,
): MonsterSeatTemplate {
  return { position, title, roles: [role], preset: role, bands: { [role]: bands },
    ...(modelId ? { modelId } : {}), ...(backRow ? { summon: true as const } : {}) };
}

/** Shorthand for summon-type seats: repeat seats with the same title, appearance and role. */
function beasts(title: string, modelId: string, role: SectRole, count: number, mechanics?: TowerMechanicId[]): MonsterSeatTemplate[] {
  return Array.from({ length: count }, () => ({ position: "output" as const, title, roles: [role], summon: true as const, modelId,
    ...(mechanics ? { mechanics } : {}) }));
}

/**
 * Wanxiang Trial: the six xiang from "Wanxiang Tu", five xiang spirits plus five xiang beasts, every title appended after the xiang name (for example "Ruijin zhi Xiang - Gengjin Jianpo").
 * Each xiang has its own play style and mechanics (the unit mechanics shared with Shenmo Tower and Panlong); the boss is immune to seals for the whole battle but not to other debuffs; appearances use native summon models of the same element.
 */
const WANXIANG_SQUADS = {
  // Ruijin: the boss marks one unit whose next hit doubles, sword attendants' physical hits cause bleeding, the golden-armored strongman blocks single-target physical for allies.
  "wanxiang-metal": [
    { position: "boss", title: "庚金剑魄", roles: ["physical"], modelId: "1575", mechanics: ["catcher-mark"], sealImmune: true },
    { position: "output", title: "剑侍", roles: ["physical"], modelId: "1445", mechanics: ["bleeding-strike"] },
    { position: "output", title: "金甲力士", roles: ["physical"], modelId: "1185", mechanics: ["guard-protect"] },
    { position: "seal", title: "锁金卫", roles: ["control"], modelId: "1745" },
    { position: "support", title: "养锋童子", roles: ["support"], modelId: "1370" },
    ...beasts("金刚狼", "1235", "physical", 3),
    ...beasts("金翎鹰", "1065", "physical", 2),
  ],
  // Qingmu: the boss and Guipo each heal 20% HP at round end, the flower soul has a 30% chance to survive a lethal hit with 1 HP.
  "wanxiang-wood": [
    { position: "boss", title: "建木古灵", roles: ["support"], modelId: "1710", mechanics: ["self-heal"], sealImmune: true },
    { position: "output", title: "桃夭", roles: ["spell"], modelId: "1410" },
    { position: "output", title: "林卫", roles: ["physical"], modelId: "1690" },
    { position: "seal", title: "鹿灵", roles: ["control"], modelId: "1430" },
    { position: "support", title: "桂魄", roles: ["support"], modelId: "1365", mechanics: ["self-heal"] },
    ...beasts("蝶灵", "1170", "spell", 3),
    ...beasts("花魂", "1015", "support", 2, ["devout-revive"]),
  ],
  // Xuanshui: from round three the rain master unseals the whole team each round, tide guards are immune to physical.
  "wanxiang-water": [
    { position: "boss", title: "玄冥水君", roles: ["control"], modelId: "1515", sealImmune: true },
    { position: "output", title: "蛟影", roles: ["spell"], modelId: "1225" },
    { position: "output", title: "潮卫", roles: ["physical"], modelId: "1350", mechanics: ["physical-immune"] },
    { position: "seal", title: "渊海妖", roles: ["control"], modelId: "1345" },
    { position: "support", title: "雨师", roles: ["support"], modelId: "1565", mechanics: ["watchman-cleanse"] },
    ...beasts("水灵", "1355", "spell", 3),
    ...beasts("巡海章鱼", "1360", "control", 2),
  ],
  // Lihuo: fire spells have 20% crit at double damage, spell damage +50% on odd rounds; the flame war soul self-destructs at low HP, hitting all of our side.
  "wanxiang-fire": [
    { position: "boss", title: "离火朱雀", roles: ["spell"], modelId: "1330", mechanics: ["spell-critical", "odd-round-spell"], sealImmune: true },
    { position: "output", title: "炎童", roles: ["spell"], modelId: "4005", mechanics: ["spell-critical", "odd-round-spell"] },
    { position: "output", title: "火羽", roles: ["spell"], modelId: "1420", mechanics: ["spell-critical", "odd-round-spell"] },
    { position: "seal", title: "缚焰骑", roles: ["control"], modelId: "1705" },
    { position: "support", title: "涅槃凤", roles: ["support"], modelId: "1220" },
    ...beasts("九头鸟", "1335", "spell", 3, ["odd-round-spell"]),
    ...beasts("烈焰战魂", "1320", "physical", 2, ["dead-man"]),
  ],
  // Houtu: the mountain-piercing strongman is immune to spells, the spirit-stone guard blocks hits for allies, the mountain lion gains 10% damage per fallen ally.
  "wanxiang-earth": [
    { position: "boss", title: "镇岳山君", roles: ["physical"], modelId: "4008", sealImmune: true },
    { position: "output", title: "撼山", roles: ["physical"], modelId: "1788" },
    { position: "output", title: "穿山力士", roles: ["physical"], modelId: "1385", mechanics: ["magic-immune"] },
    { position: "seal", title: "灵石卫", roles: ["control"], modelId: "4010", mechanics: ["guard-protect"] },
    { position: "support", title: "息壤童子", roles: ["support"], modelId: "1680" },
    ...beasts("神石", "1745", "physical", 3),
    ...beasts("镇山狮", "1665", "control", 2, ["soldier-ramp"]),
  ],
  // Hundun: one seat per element with its mechanic, all belligerent, damage +5% per round up to 30%.
  "wanxiang-chaos": [
    { position: "boss", title: "万象之主", roles: ["physical", "spell"], modelId: "1560", mechanics: ["warlike", "catcher-mark"], sealImmune: true },
    { position: "output", title: "金魄", roles: ["physical"], modelId: "1575", mechanics: ["warlike", "bleeding-strike"] },
    { position: "output", title: "火魂", roles: ["spell"], modelId: "1330", mechanics: ["warlike", "spell-critical"] },
    { position: "seal", title: "水魄", roles: ["control"], modelId: "1515", mechanics: ["warlike", "watchman-cleanse"] },
    { position: "support", title: "木灵", roles: ["support"], modelId: "1710", mechanics: ["warlike", "self-heal"] },
    ...beasts("金刚狼", "1235", "physical", 1, ["warlike"]),
    ...beasts("蝶灵", "1170", "spell", 1, ["warlike"]),
    ...beasts("水灵", "1355", "spell", 1, ["warlike"]),
    ...beasts("九头鸟", "1335", "spell", 1, ["warlike"]),
    ...beasts("神石", "1745", "physical", 1, ["warlike"]),
  ],
} satisfies Record<string, readonly MonsterSeatTemplate[]>;

export const MONSTER_SQUAD_TEMPLATES: Readonly<Record<MonsterSquadTemplateId, readonly MonsterSeatTemplate[]>> = {
  ...WANXIANG_SQUADS,
  /**
   * Tiangang and Disha stars: following Fantasy Westward Journey, all ten seats are the boss and four follower types (Kuanggong, Guifa, Shenfeng, Changsheng), no generic spirit beasts.
   * Front row: the boss plus one of each type; back row: two more Kuanggong and one each of Guifa, Shenfeng, Changsheng (the Fantasy Westward Journey Tianyi star mix).
   * Kuanggong uses the cat spirit and wild leopard models as in Fantasy Westward Journey; Fantasy Westward Journey models for Guifa, Shenfeng and Changsheng are not wired up yet, so existing appearances stand in.
   */
  "star-squad": [
    /** Boss HP and main attack are a notch above minions; physical bosses have more HP, spell bosses higher physical defense, the highest spell defense on the field, and speed lowered to tier 5. */
    { position: "boss", roles: ["physical", "spell"], bands: {
      physical: { maxHp: 0, attack: 0, speed: 3 },
      spell: { maxHp: 1, attack: 0, physicalDefense: 2, magicDefense: 0, speed: 5 },
    } },
    starFollower("狂攻", "output", "physical", { maxHp: 2 }, "mhxy-2126"),
    starFollower("诡法", "output", "spell", { maxHp: 2, speed: 7 }),
    starFollower("神封", "seal", "control", { maxHp: 3, speed: -2 }),
    starFollower("长生", "support", "support", { maxHp: 2, speed: 2 }),
    starFollower("狂攻", "output", "physical", { maxHp: 2 }, "mhxy-2128", true),
    starFollower("狂攻", "output", "physical", { maxHp: 2 }, "mhxy-2126", true),
    starFollower("诡法", "output", "spell", { maxHp: 2, speed: 7 }, undefined, true),
    starFollower("神封", "seal", "control", { maxHp: 3, speed: -2 }, undefined, true),
    starFollower("长生", "support", "support", { maxHp: 2, speed: 2 }, undefined, true),
  ],
  /** Stargazer: reuses the four Tiangang follower types; the boss role is fixed by kind to physical or spell. */
  "stargazer-physical-squad": [
    { position: "boss", roles: ["physical"] },
    { position: "output", title: "狂攻", roles: ["physical"] },
    { position: "output", title: "诡法", roles: ["spell"] },
    { position: "seal", title: "神封", roles: ["control"] },
    { position: "support", title: "长生", roles: ["support"] },
  ],
  "stargazer-spell-squad": [
    { position: "boss", roles: ["spell"] },
    { position: "output", title: "狂攻", roles: ["physical"] },
    { position: "output", title: "诡法", roles: ["spell"] },
    { position: "seal", title: "神封", roles: ["control"] },
    { position: "support", title: "长生", roles: ["support"] },
  ],
  "zodiac-squad": ZODIAC_SEATS,
  /** From eleven stars, two more summon unit types, Xuanbing and Chiyan, enter with the main monster, as observed in the reference game. */
  "zodiac-elite-squad": [
    ...ZODIAC_SEATS,
    { position: "output", title: "玄冰", roles: ["control"], summon: true, modelId: "1290", nativeDyeColors: [2, 8, 5] },
    { position: "output", title: "炽炎", roles: ["spell"], summon: true, modelId: "1720", nativeDyeColors: [3, 3, 3] },
  ],
  /**
   * Yijie Taoxing: following observed Tiangang battles of the reference game, five Tianxing characters with sects form a PvP-style team:
   * the leader (the boosted star observed with "Shen" or "Mo") plus physical, spell, seal and support.
   * Each also brings Dixing summons and reserves, see `yijie-squad.ts`.
   */
  "yijie-squad": [
    { position: "boss", roles: ["physical", "spell"] },
    { position: "output", roles: ["physical"] },
    { position: "output", roles: ["spell"] },
    { position: "seal", roles: ["control"] },
    { position: "support", roles: ["support"] },
  ],
};

export interface RolledMonsterSeat {
  position: NpcRole;
  title?: string;
  combatRole: SectRole;
  sectId: SectId;
  summon?: true;
  /** Confirmed native appearance of this seat; does not affect skills or values. */
  modelId?: string;
  nativeDyeColors?: number[];
  mechanics?: TowerMechanicId[];
  sealImmune?: true;
  preset?: PvePresetId;
  bands?: Partial<PveRoleBands>;
}

/** Draws the whole group's roles and sects by seed; the same seed always gives the same group. */
export function rollMonsterSquad(templateId: MonsterSquadTemplateId, seed: string): RolledMonsterSeat[] {
  const random = seededRandom(seed);
  return MONSTER_SQUAD_TEMPLATES[templateId].map((seat) => {
    const combatRole = pick(seat.roles, random);
    return {
      position: seat.position,
      ...(seat.title === undefined ? {} : { title: seat.title }),
      combatRole,
      sectId: pick(ROLE_SECT_CANDIDATES[combatRole], random),
      ...(seat.summon ? { summon: true as const } : {}),
      ...(seat.modelId ? { modelId: seat.modelId } : {}),
      ...(seat.nativeDyeColors ? { nativeDyeColors: [...seat.nativeDyeColors] } : {}),
      ...(seat.mechanics ? { mechanics: [...seat.mechanics] } : {}),
      ...(seat.sealImmune ? { sealImmune: true as const } : {}),
      ...(seat.preset ? { preset: seat.preset } : {}),
      ...(seat.bands?.[combatRole] ? { bands: seat.bands[combatRole] } : {}),
    };
  });
}

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)];
}

export function seededRandom(seed: string): () => number {
  let value = 2_166_136_261;
  for (let index = 0; index < seed.length; index += 1) value = Math.imul(value ^ seed.charCodeAt(index), 16_777_619);
  return () => {
    value = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
    value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
    value ^= value >>> 15;
    return (value >>> 0) / 0x100000000;
  };
}

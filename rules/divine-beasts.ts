import type { SummonSkillId } from "./summon-skill-catalog";
import { TAOTIE_BEASTS } from "./mhxy-divine-star";

/**
 * Divine beast envoy exchange pool: the nineteen divine beasts in native bestiary 01320.MONSTER whose names start with
 * "Shenshou", plus Xiaoyao Shenniu (3006, renamed Shenshou Niuniu as a WEGO setting) and Qingtian (3027).
 * Aptitudes use the bestiary's fixed values (normal min and max are equal); skills come from the four slots sk1..sk4, all fixed.
 * The native bestiary has no growth field, so divine beast growth matches a fully trained beast in the reference game:
 * 1.25 on exchange, +0.01 each from advancement and accessory, up to 1.27.
 */
export interface DivineBeastDefinition {
  nativeId: number;
  speciesId: string;
  name: string;
  /** Model id for the summon loader: for 2D, the npc-<id> directory; for 3D, the baked directory id. */
  modelId: string;
  type: "输出" | "辅助";
  innateSkillIds: readonly SummonSkillId[];
  aptitudes: { attack: number; defense: number; speed: number; magic: number; health: number };
  /** Defaults to the fixed divine beast growth; immortal beasts use the growth from the native species master table. */
  growth?: number;
}

export const DIVINE_BEAST_GROWTH = 1.25;
export const QINGTIAN_SPECIES_ID = "native-special-3027";

const STANDARD = { attack: 1_400, defense: 1_400, speed: 1_300, magic: 1_350, health: 1_350 } as const;

const entry = (nativeId: number, name: string, type: DivineBeastDefinition["type"], innateSkillIds: readonly SummonSkillId[],
  speciesId = `native-special-${nativeId}`, aptitudes: DivineBeastDefinition["aptitudes"] = STANDARD): DivineBeastDefinition =>
  ({ nativeId, speciesId, name, modelId: String(nativeId), type, innateSkillIds, aptitudes });

export const DIVINE_BEASTS: readonly DivineBeastDefinition[] = [
  entry(3006, "神兽牛牛", "输出", ["advanced-strength", "advanced-pursuit", "advanced-regeneration", "sturdiness"]),
  entry(3007, "神兽雪精灵", "输出", ["advanced-critical", "divine-blessing", "advanced-perception", "night-combat"]),
  entry(3008, "神兽大葫芦", "输出", ["advanced-spirit-resonance", "advanced-frost", "surging-waves", "advanced-miracle"]),
  entry(3009, "神兽玉兔", "输出", ["advanced-combo", "advanced-agility", "advanced-judgment", "perception"]),
  entry(3010, "神兽小龙人", "输出", ["karmic-cycle", "advanced-agility", "advanced-bravery", "exorcism"]),
  entry(3011, "神兽大熊猫", "输出", ["advanced-combo", "divine-blessing", "advanced-defense", "luck"]),
  entry(3014, "神兽小马", "输出", ["advanced-critical", "advanced-pursuit", "advanced-impact", "judgment"]),
  entry(3015, "神兽百灵羊", "输出", ["advanced-spirit-resonance", "advanced-luck", "landslide", "advanced-nimble"]),
  entry(3016, "神兽孙小圣", "输出", ["advanced-sneak-attack", "advanced-wit", "advanced-nimble", "agility"]),
  entry(3017, "神兽雷吉斯", "输出", ["advanced-combo", "advanced-strength", "advanced-life-saving", "agility"]),
  entry(3018, "神兽时光叽", "输出", ["advanced-pursuit", "divine-blessing", "advanced-flight", "impact"]),
  entry(3019, "神兽招财旺", "输出", ["advanced-critical", "advanced-luck", "advanced-bravery", "pursuit"]),
  entry(3020, "神兽冲天猪", "输出", ["sword-qi-burst", "advanced-luck", "advanced-sneak-attack", "bravery"]),
  entry(3021, "神兽鼠剑仙", "输出", ["qingshuang-sword-dance", "advanced-night-combat", "advanced-agility", "basic-divine-blessing"]),
  entry(3022, "神兽牛云长", "输出", ["advanced-strength", "advanced-regeneration", "shattering-hammer", "sturdiness"]),
  entry(3023, "神兽虎翼德", "输出", ["tiger-might", "exorcism", "advanced-strength", "advanced-sneak-attack"]),
  entry(3024, "神兽兔无双", "输出", ["brave-charge", "advanced-agility", "advanced-judgment", "perception"]),
  // The three below keep their existing species ids so existing saves stay valid.
  entry(3025, "神兽玉龙将", "输出", ["dragon-spear", "advanced-agility", "advanced-bravery", "exorcism"], "divine-dragon"),
  entry(3026, "神兽青蛇", "输出", ["serpent-shadow-assault", "advanced-critical", "advanced-perception", "poison"], "biying-sheji"),
  entry(3028, "神兽龙马", "辅助", ["horse-treads-clouds", "advanced-spell-fluctuation", "advanced-focus-qi", "red-lotus-fire"], "yaoyun-tianju"),
  entry(3027, "擎天", "输出", ["holy-sword", "advanced-agility", "advanced-imposing-presence", "reprisal"], QINGTIAN_SPECIES_ID,
    { ...STANDARD, magic: 1_300 }),
];

/**
 * Immortal beasts: fixed skills and aptitudes, same rules as divine beasts, but not in the divine beast envoy pool. They are
 * exchanged with immortal beast spirits and can only take immortal beast inner cores.
 * Immortal Wyvern uses native species master table entry 3101: attack/defense aptitude 1600, stamina 1550, mana and speed 1500, skills sk1..sk4.
 * Immortal beast growth is 1.27 (matching a fully trained / immortal tier beast in the reference game; the native master table says 1.26).
 * Advancement raises only aptitudes; growth does not change.
 */
export const IMMORTAL_BEASTS: readonly DivineBeastDefinition[] = [
  { ...entry(3101, "仙兽翼龙", "输出", ["thunder-swift", "advanced-magic-critical", "advanced-judgment", "divine-blessing"], undefined,
    { attack: 1_600, defense: 1_600, speed: 1_500, magic: 1_500, health: 1_550 }), growth: 1.27 },
];

export function isImmortalBeastSpecies(speciesId: string): boolean {
  return IMMORTAL_BEASTS.some(beast => beast.speciesId === speciesId);
}

/** Ordinary candidates of the exchange pool: Qingtian only appears in a separate rare roll. */
export const ORDINARY_DIVINE_BEASTS = DIVINE_BEASTS.filter(beast => beast.speciesId !== QINGTIAN_SPECIES_ID);

const bySpecies = new Map(DIVINE_BEASTS.map(beast => [beast.speciesId, beast]));

export function divineBeastDefinition(speciesId: string): DivineBeastDefinition | undefined {
  return bySpecies.get(speciesId);
}

/**
 * Divine and immortal beast advancement: a WEGO setting merges the original three steps into one that costs ten divine beast
 * spirits. Tier 0 is the fixed value from exchange; after advancement all five aptitudes are 1600 and growth rises one step
 * by species (see divineBeastAdvanceGrowthStep).
 */
export const DIVINE_BEAST_ADVANCE_COSTS = [10] as const;
export const DIVINE_BEAST_MAX_TIER = DIVINE_BEAST_ADVANCE_COSTS.length;
const MAX_TIER_APTITUDE = 1_600;

/**
 * Growth steps (matching 1.27 for a fully trained beast in the reference game): divine beast 1.25 -> advanced 1.26 -> special accessory 1.27;
 * Qingtian 1.25 -> 1.265 -> 1.280 (close to the 1.28 ascension tier); immortal beasts are already at 1.27 and gain nothing from advancement or accessory.
 */
export const DIVINE_BEAST_ADVANCE_GROWTH = 0.01;
export const QINGTIAN_ADVANCE_GROWTH = 0.015;

export function divineBeastAdvanceGrowthStep(beast: DivineBeastDefinition): number {
  if (IMMORTAL_BEASTS.includes(beast)) return 0;
  return beast.speciesId === QINGTIAN_SPECIES_ID ? QINGTIAN_ADVANCE_GROWTH : DIVINE_BEAST_ADVANCE_GROWTH;
}

/**
 * Tianpeng Jiuxiao fragment (WEGO setting): usable once per Tianpeng, adds 0.005 growth (matching the training step;
 * level 105 red heart 1.264 -> 1.269, 1.274 with a special accessory). In the reference game, Jiuxiao fragment 28998 adds
 * aptitude and growth comes from the Liuhe Linglong pearl; WEGO does not model that many steps.
 */
export const JIUXIAO_FRAGMENT_ITEM_ID = "jiuxiao_fragment";
export const TIANPENG_SPECIES_ID = "tianpeng";
export const JIUXIAO_FRAGMENT_GROWTH = 0.005;
/** Native Jiuxiao fragment use level: character level 95. */
export const JIUXIAO_FRAGMENT_MIN_LEVEL = 95;
export const JIUXIAO_FRAGMENT_PRICE = 500_000;

/**
 * Tianpeng (WEGO setting): after clearing stage six of Zhenmo Weidao at any tier, the Zhenmo shop unlocks Tianpeng. Buying and
 * training both cost Zhenmo points, each about the points of one tier-32 clear (3 per stage at tier 32, doubled on stage six,
 * 21 for the first six stages). Tianpengs bought per account never exceed the character count.
 * A bought Tianpeng has pre-training aptitudes; training three times moves all five aptitudes a third of the way to the
 * trained values each time, completing on the third.
 */
export const TIANPENG_POINT_COST = 21;
export const TIANPENG_TRAINING_STEPS = 3;
export const TIANPENG_TRAINING_POINT_COST = 7;

export function divineOrImmortalDefinition(speciesId: string): DivineBeastDefinition | undefined {
  return bySpecies.get(speciesId) ?? [...IMMORTAL_BEASTS, ...TAOTIE_BEASTS].find(beast => beast.speciesId === speciesId);
}

/** Aptitudes and growth at a given tier, without accessory. */
export function divineBeastTierStats(beast: DivineBeastDefinition, tier: number): { aptitudes: DivineBeastDefinition["aptitudes"]; growth: number } {
  const base = beast.aptitudes;
  const aptitude = (value: number) => Math.round(value + (MAX_TIER_APTITUDE - value) * tier / DIVINE_BEAST_MAX_TIER);
  return {
    aptitudes: { attack: aptitude(base.attack), defense: aptitude(base.defense), speed: aptitude(base.speed), magic: aptitude(base.magic), health: aptitude(base.health) },
    growth: Math.round(((beast.growth ?? DIVINE_BEAST_GROWTH) + divineBeastAdvanceGrowthStep(beast) * tier) * 1_000) / 1_000,
  };
}

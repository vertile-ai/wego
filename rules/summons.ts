import { TAOTIE_BEASTS } from "./mhxy-divine-star";
import { MHXY_SUMMON_SKILLS_ENABLED } from "./mhxy-summon-skills";
import { MHXY_WILD_SPECIES } from "./mhxy-wild-species";
import { NATIVE_WILD_SPECIES } from "./native-wild-species";
import type { SummonBreedingParent } from "./summon-breeding";
import type { SummonAptitudeKey, SummonWashResult } from "./summon-progression";
import type { SummonAptitudes, SummonAttributePoints, SummonPanelStats } from "./summon-rules";
import type { AbilityId, SummonTrait, UnitSkill } from "./types";
import type { SummonEquipment, SummonEquipmentSlot } from "./summon-equipment";
import { DIVINE_BEASTS, IMMORTAL_BEASTS } from "./divine-beasts";
import type { SummonSkillDefinition, SummonSkillView } from "./summon-skill-catalog";
import type { SummonRuneState } from "./summon-runes";
import type { SummonRating } from "./summon-rating";
import {
  emptyCultivationExperience,
  type CultivationExperience,
  type CultivationLevels,
  type CultivationProgress,
  type CultivationTrack,
} from "./world/cultivation";

export type { CultivationExperience, CultivationLevels, CultivationTrack };

export type { SummonAptitudes, SummonAttributePoints } from "./summon-rules";

export type SummonCategory = "输出" | "辅助" | "坐骑";
export type SummonRarity = "灵" | "玄" | "天";
export type SummonTone = "ice" | "stone" | "ember" | "jade";
export type SummonCaptureForm = "wild" | "baby" | "variant";

/**
 * Server-owned collection record. The combat fields intentionally extend the
 * breeding parent contract so the resolver can consume a record directly.
 */
export interface SummonRecord extends SummonBreedingParent {
  /** Owning character; each summon in a player account belongs to exactly one character and only that character can summon it. */
  ownerCharacterId?: string;
  mhxyBlessing?: { slots: string[]; pending?: string[] };
  /** Divine beast star-up from the PC game: star level and temperament, see mhxy-divine-star.ts. */
  divineStar?: import("./mhxy-divine-star").DivineStar;
  beastTamingSkillIds?: import("./beast-taming").BeastTamingSkillId[];
  name: string;
  type: SummonCategory;
  rarity: SummonRarity;
  portrait: string;
  /** Stable resource id the client uses to pick the summon animation. */
  modelId: string;
  /** Display model of the worn skin (model id - skin slot); changes appearance only. */
  skinId?: string;
  /** Three native color ids dyed with Linglong flowers; without them, a variant summon shows the bestiary variant color. */
  dyeColors?: number[];
  /** Classic models may have only one other non-original color. */
  pendingDyeColors?: number[][];
  /** Current color ids for the snapshot and battle display; omitted for the original color and not stored. */
  nativeDyeColors?: number[];
  /** Worn accessory tier: 1 normal accessory, 2 special accessory (stacked on the normal one); omitted when none. Once worn it cannot be removed; washing clears it.
   * The aptitude bonus is computed from the tier and not written into aptitudes (see summon-adornments.ts). */
  adornment?: 1 | 2;
  /** Battle level band. */
  battleLevel: number;
  /** Name in the reference game; currently also the player-visible name. */
  referenceName?: string;
  /** Divine beasts use fixed growth and take no part in fusion or washing. */
  isDivineBeast?: boolean;
  /** Advancement tier 0-3 for divine and immortal beasts; defaults to 0. Aptitudes and growth are rewritten directly on advancement. */
  divineTier?: number;
  /** Has taken a divine or immortal beast inner core: the core adds one skill slot (four skills become five), once per summon, regardless of skill books. */
  beastCoreUsed?: boolean;
  /** Tianpeng training count 0-3; aptitudes sit between pre- and post-training values by count; kept on wash. */
  tianpengTraining?: number;
  /** Full skills before the first skill book (innate skills); Mo Shou Yao Jue Qianneng restores replaced skills from this. Cleared on wash and recorded again at the next skill book. */
  originalSkillIds?: string[];
  tone: SummonTone;
  experience: number;
  experienceToNextLevel: number;
  stats: [number, number, number];
  aptitudes: SummonAptitudes;
  /** Dodge aptitude in the aptitude panel, not used by the current five point-allocation formulas. */
  dodgeAptitude?: number;
  /** Lifespan cap in the aptitude panel. */
  lifespan?: number;
  growth: number;
  /** Freely allocated points only; each attribute also receives 10 + level automatically. */
  attributePoints?: SummonAttributePoints;
  yuanxiaoUsed?: Partial<Record<SummonAptitudeKey, number>>;
  /** Soul fruit points: eaten is the count within the normal cap; points are the total points from normal and breakthrough fruits, added randomly to attributes. */
  soulFruit?: { eaten: number; points: SummonAttributePoints };
  /** Battle commands the summon can submit; divine-beast-only commands are validated by the server against the snapshot. */
  abilityIds?: AbilityId[];
  /** Battle passives mapped from existing skill book combinations; no separate platform per skill book. */
  traits?: SummonTrait[];
  /** Resolver skill tags mapped from existing skill book combinations. */
  combatSkills?: UnitSkill[];
  /** Server-side form of a new capture record; older records lack this field. */
  captureForm?: SummonCaptureForm;
  /** Server-owned four-slot summon equipment; omitted slots are unequipped. */
  equipment?: Partial<Record<SummonEquipmentSlot, SummonEquipment>>;
  /** Six-slot rune wash snapshot for the summon; wash candidates are saved separately by the server as pending. */
  runes?: SummonRuneState;
  /** Account-wide pet cultivation levels (three kinds); filled on inventory queries and read on battle entry. */
  cultivation?: CultivationLevels;
  isVariant: boolean;
}

export { emptyCultivationExperience };

/** Summons currently open with native models, plus the WEGO-made Xianlong cub, Yegui and Tianjiang (WEGO setting); other disabled species stay in place. */
const PLAYABLE_SUMMON_SPECIES = new Set([
  ...Object.keys(NATIVE_WILD_SPECIES),
  "golden-turtle", "big-ear-rabbit", "wild-boar",
  "biying-sheji", "plume-gale-spirit", "ember-fox",
  "flying-thief", "cat-woman", "pinecone", "yiling", "miaoyin", "lingmo",
  "immortal-dragon-cub", "wild-ghost", "celestial-general",
  // Reopened after switching to the native model of the same name.
  "dragon-girl", "frost-fox", "mist-fox", "void-plate-knight", "mountain-piercer", "jade-qilin",
  "pyre-warlord", "fire-boar-rider", "thunder-chant-drake", "heavenly-soldier", "frost-silk-dancer", "flood-dragon",
  "flying-winged-fairy", "mountain-spirit", "night-rakshasa",
  // Fantasy Westward Journey summons; disabled species with the same name are opened together using the official FWJ data.
  ...Object.keys(MHXY_WILD_SPECIES),
  "sea-turtle", "giant-frog", "sea-caterpillar", "white-bear", "vampire",
  // Jianhun capture at Jiumingzhong is open (WEGO setting).
  "jianhun",
  // Divine beast envoy pool: all native divine beasts and Qingtian use native models.
  ...DIVINE_BEASTS.map(beast => beast.speciesId),
  ...IMMORTAL_BEASTS.map(beast => beast.speciesId),
  ...(MHXY_SUMMON_SKILLS_ENABLED ? TAOTIE_BEASTS.map(beast => beast.speciesId) : []),
]);

export function isPlayableSummonSpecies(speciesId: string): boolean {
  return PLAYABLE_SUMMON_SPECIES.has(speciesId);
}

export interface SummonCollectionSnapshot {
  pendingWashes?: Record<string, { summon: SummonRecord; skills: SummonSkillView[]; result: SummonWashResult }>;
  beastTaming?: { learnedSkillIds: import("./beast-taming").BeastTamingSkillId[]; level: number };
  cultivation: CultivationLevels;
  cultivationProgress: Record<CultivationTrack, CultivationProgress>;
  cultivationMaximumLevel: number;
  summons: SummonRecord[];
  /** Summon slots each character can hold, the same for all characters in the account. */
  slotLimit: number;
  /** Silver for the next slot; null once at the cap. */
  slotExpansionCost: number | null;
  skillLabels: Record<string, string>;
  skills: Record<string, SummonSkillView[]>;
  blessingChains?: Record<string, string[]>;
  blessingCosts?: readonly number[];
  skillCatalog: SummonSkillDefinition[];
  skillBookRules: { expansionLimit: number; growthChanceBps: number };
  panels: Record<string, SummonPanelStats>;
  /** Per-round HP and MP recovery secondary stats (regeneration, meditation and dragon runes). */
  roundRecovery: Record<string, { hp: number; mp: number }>;
  /** Overall talent rating and breakdown, rules in summon-rating.ts. */
  ratings: Record<string, SummonRating>;
  growthDisplay: Record<string, { grade: number; rates: number[] }>;
  /** Soul fruit progress: normal fruits eaten, the normal cap at the current level, and breakthrough count. */
  soulFruit: Record<string, { eaten: number; limit: number; breakthroughs: number }>;
  attributes: Record<string, SummonAttributePoints>;
  unallocatedPoints: Record<string, number>;
  rules: { minimumParentLevel: number; variantChanceBps: number; washPityLimit: number; levelCap: number };
  /** Variant pity progress per battle level, tracked per player. */
  washPityByLevel: Record<string, number>;
  /** Linglong flower and count needed by summons that can be dyed; summons that cannot be dyed are not listed. */
  linglongRules: Record<string, { itemId: string; cost: number }>;
  /** Accessory item and aptitude bonus for each summon that can wear one (see summon-adornments.ts). */
  adornmentRules: Record<string, import("./summon-adornments").SummonAdornmentRule>;
  /** Skins available to each summon; summons without skins are not listed. */
  skinOptions: Record<string, { nativeId: number; name: string; modelId: string }[]>;
}

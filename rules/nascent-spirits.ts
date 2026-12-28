import type { AbilityId, BaseStats, NascentSpiritSlot } from "./types";
import type { ScenarioNascentSpiritLoadout } from "./scenario";
import catalog from "./data/nascent-spirit-catalog.json";
import { nascentSpiritAbilityDefinitions } from "./nascent-spirit-skills";
import { SUMMON_SKILL_CATALOG, type SummonSkillId } from "./summon-skill-catalog";
import { calculateSummonPanel, summonAttributesAtLevel, SUMMON_APTITUDE_ORDER, type SummonAptitudes, type SummonAttributePoints } from "./summon-rules";
import { DEFAULT_SUMMON_PROGRESSION_RULES, type SummonAptitudeKey, type SummonProgressionRules } from "./summon-progression";
import { nascentSpiritLayerTraitIds, nascentSpiritTraitView, type NascentSpiritCoreFamily, type NascentSpiritMasteryId } from "./nascent-spirit-traits";

/** A nascent spirit belongs to the player; switching recruited heroes on the same account does not change its owner. */
export interface NascentSpiritRecord {
  secret?: number;
  id: string;
  name: string;
  nativeModelId: string;
  level: number;
  /** Experience within the current level; the level-up curve is the same as for summons. */
  experience?: number;
  /** A nascent spirit is the native "child"; its panel converts from summon aptitude, growth and points (WEGO setting), see nascentSpiritCombatStats. */
  aptitudes: SummonAptitudes;
  growth: number;
  /** Freely assigned potential points; automatic per-level attributes derive from level. Yuanling fruit adds to one of them at random after growth is maxed. */
  attributePoints: SummonAttributePoints;
  /** Number of yuanxiao eaten per aptitude. */
  yuanxiaoUsed?: Partial<Record<SummonAptitudeKey, number>>;
  /** Wearing the nascent spirit adornment boosts the five aptitudes and the yuanxiao cap together; once worn it is permanent. */
  adornment?: boolean;
  skillLevel: number;
  sectId?: string;
  /** Four summon skill book slots storing summon skill ids; learning a book consumes it and may overwrite an occupied slot. */
  learnedSkillSlots: [string | null, string | null, string | null, string | null];
  /** Beast taming skills configured by the player, at most two, same as summons; taming granted by enhanced skill books is extra. */
  beastTamingSkillIds?: import("./beast-taming").BeastTamingSkillId[];
  /** Worn summon equipment, same slots as summons. */
  equipment?: Partial<Record<import("./summon-equipment").SummonEquipmentSlot, import("./summon-equipment").SummonEquipment>>;
  /** Hero dungeons bring it in by the "deployed" setting, at most two; battles outside normal player battles use the default nascent spirit instead. */
  deployed: boolean;
  /** Down policy input of the current game; server-side evidence of the native rule is still missing. */
  revivable: boolean;
}

export interface NascentSpiritState {
  spirits: NascentSpiritRecord[];
  /** Nascent spirit that enters directly at the start of non-player battles; none enters when unset. */
  defaultSpiritId?: string;
  /** Nascent spirit sect task in progress; only one at a time. */
  sectTask?: NascentSectTask;
  /** Beijing calendar day and the number of sect tasks completed that day. */
  sectTaskDaily?: { day: string; done: number };
}

/**
 * Task from the sect master; on completion, the nascent spirit that took it gains experience:
 * hunt is a troublemaker monster on a field map that belongs only to this account, which must be reached and fought; deliver is one medicine, wine or ring equipment of a given level;
 * patrol is walking in the sect scene until a randomly chosen walking time is reached, then meeting a troublemaker (hidden encounter);
 * letter is delivering the master's letter to an NPC in Chang'an; catch is handing the master a summon of a given species; spar is a fight with the sect guardian next to the master.
 */
export type NascentSectTask =
  | { spiritId: string; kind: "fight"; monster: { mapId: string; cell: [number, number]; speciesId: string; name: string; modelId: string; level: number } }
  | { spiritId: string; kind: "items"; request: { type: "medicine" | "wine"; itemId: string } | { type: "ring"; requiredLevel: number } }
  | { spiritId: string; kind: "patrol"; mapId: string; targetMs: number; walkedMs: number; lastCell?: [number, number] }
  | { spiritId: string; kind: "letter"; npcId: string }
  | { spiritId: string; kind: "summon"; speciesId: string }
  | { spiritId: string; kind: "spar" };

/** No cap on nascent spirit count; unlocks at player level 90 (WEGO setting). */
export const NASCENT_SPIRIT_UNLOCK_LEVEL = 90;
/** Uses per battle of the in-battle "nascent spirit" command; the default nascent spirit entering in non-player battles does not count. */
export const NASCENT_SPIRIT_CALL_LIMIT = 2;
/** Hero dungeons field at most two nascent spirits, matching the number of nascent spirit cells on the field. */
export const NASCENT_SPIRIT_DEPLOY_LIMIT = 2;
export const NASCENT_SPIRIT_SKILL_RULES = { learnedSlotCount: 4, sectSkillsUseSlots: false } as const;

/** Nascent spirit yuanxiao: at most 100 per aptitude (twice the summon limit), stored aptitude up to 1650; tiers same as summons. */
export const NASCENT_SPIRIT_PROGRESSION_RULES: SummonProgressionRules = {
  ...DEFAULT_SUMMON_PROGRESSION_RULES,
  yuanxiao: { ...DEFAULT_SUMMON_PROGRESSION_RULES.yuanxiao, maximumUses: 100, aptitudeCap: 1_650 },
};
export const NASCENT_SPIRIT_YUANXIAO_PRICE = 3_500;
/** Each of the five aptitudes uses its own yuanxiao; names are WEGO settings. */
export const NASCENT_SPIRIT_YUANXIAO_ITEMS: readonly { itemId: string; label: string; aptitude: SummonAptitudeKey }[] = [
  { itemId: "nascent_spirit_yuanxiao_attack", label: "攻击资质元宵", aptitude: "attack" },
  { itemId: "nascent_spirit_yuanxiao_defense", label: "防御资质元宵", aptitude: "defense" },
  { itemId: "nascent_spirit_yuanxiao_health", label: "体力资质元宵", aptitude: "health" },
  { itemId: "nascent_spirit_yuanxiao_magic", label: "法力资质元宵", aptitude: "magic" },
  { itemId: "nascent_spirit_yuanxiao_speed", label: "速度资质元宵", aptitude: "speed" },
];
export const NASCENT_SPIRIT_ADORNMENT_ITEM_ID = "nascent_spirit_adornment";
export const NASCENT_SPIRIT_ADORNMENT_BONUS = 50;
export const NASCENT_SPIRIT_ADORNMENT_PRICE = 400_000;
/** Yuanling fruit: each first raises growth by 0.01 up to 1.5, after that each adds 1 random potential point, uncapped; obtained only from event reward pools. */
export const NASCENT_SPIRIT_FRUIT_ITEM_ID = "nascent_spirit_fruit";
export const NASCENT_SPIRIT_GROWTH_CAP = 1.5;
export const NASCENT_SPIRIT_FRUIT_GROWTH_STEP = 0.01;
/** Nascent spirit essence: right-click to claim a new nascent spirit with the gift spirit's stats and a random appearance; only from the points shop. */
export const NASCENT_SPIRIT_ESSENCE_ITEM_ID = "nascent_spirit_essence";
/** Nascent spirit gifted when the system first opens: level 0, all five aptitudes 1450, growth 1.25. */
export const NASCENT_SPIRIT_GIFT = {
  nativeModelId: "6008", name: "小瑶仙", level: 0, growth: 1.25,
  aptitudes: { attack: 1_450, defense: 1_450, health: 1_450, magic: 1_450, speed: 1_450 },
} as const;

/** Nascent spirit quality from low to high: blue, purple, red, gold. Quality is fixed by appearance and cannot be raised (WEGO setting). */
export type NascentSpiritQuality = "blue" | "purple" | "red" | "gold";
export const NASCENT_SPIRIT_QUALITIES: readonly NascentSpiritQuality[] = ["blue", "purple", "red", "gold"];
export const NASCENT_SPIRIT_QUALITY_LABELS: Readonly<Record<NascentSpiritQuality, string>> = { blue: "优秀", purple: "精良", red: "史诗", gold: "传说" };
/** Quality bonus to the five actual aptitudes, entering the same panel formula as the nascent spirit adornment. */
export const NASCENT_SPIRIT_QUALITY_APTITUDE_BONUS: Readonly<Record<NascentSpiritQuality, number>> = { blue: 0, purple: 30, red: 60, gold: 100 };
/** Trait count unlocked by quality: blue 1, purple 2, red 3, gold 4. */
export const NASCENT_SPIRIT_QUALITY_TRAIT_COUNTS: Readonly<Record<NascentSpiritQuality, number>> = { blue: 1, purple: 2, red: 3, gold: 4 };
/** On claiming nascent spirit essence, quality is drawn by weight (percent) first, then one appearance of that quality is drawn uniformly. */
export const NASCENT_SPIRIT_QUALITY_WEIGHTS: Readonly<Record<NascentSpiritQuality, number>> = { blue: 60, purple: 30, red: 9, gold: 1 };

export interface NascentSpiritModel {
  nativeModelId: string;
  name: string;
  sex: "male" | "female";
  quality: NascentSpiritQuality;
  /** Four trait layers ordered as innate skill book, enhanced skill book, super skill book, exclusive mastery; quality unlocks the first few (see nascent-spirit-traits.ts). */
  traitIds: readonly string[];
  /** Cloud form: the version of the same model with an auspicious cloud underfoot and a halo, one quality above the base form. */
  cloudForm?: boolean;
}

const NEXT_QUALITY: Readonly<Record<NascentSpiritQuality, NascentSpiritQuality>> = { blue: "purple", purple: "red", red: "gold", gold: "gold" };

/**
 * Fantasy Westward Journey chibi figures: male and female base forms and cloud forms of each model, named by WEGO after appearance; near-duplicate second form sets are not included.
 * Base forms take the model quality, starting at purple; cloud forms are one tier higher (cloud forms of gold models stay gold); male and female of the same model share traits.
 * Only models that can reach gold have exclusive mastery.
 * All native child appearances of the reference game are blue (WEGO setting).
 */
const QBAN_THEMES: readonly {
  name: string; quality: NascentSpiritQuality; core: NascentSpiritCoreFamily; mastery?: NascentSpiritMasteryId;
  male?: [number, number]; female: [number, number];
}[] = [
  { name: "暖帽", quality: "purple", core: "regeneration", male: [7120, 7124], female: [7121, 7125] },
  { name: "熊宝", quality: "purple", core: "reflection", male: [7090, 7094], female: [7091, 7095] },
  { name: "青苗", quality: "purple", core: "meditation", male: [5888, 5892], female: [5889, 5893] },
  { name: "墨髻", quality: "purple", core: "sneak-attack", male: [7138, 7142], female: [7139, 7143] },
  { name: "斗笠", quality: "red", core: "pursuit", mastery: "soul-sever", male: [7108, 7112], female: [7109, 7113] },
  { name: "紫鬟", quality: "red", core: "spell-fluctuation", mastery: "tide", female: [7144, 7146] },
  { name: "玉兔", quality: "red", core: "counterattack", mastery: "moon-shadow", male: [7126, 7130], female: [7127, 7131] },
  { name: "青绫", quality: "red", core: "magic-combo", mastery: "backwash", male: [7132, 7136], female: [7133, 7137] },
  { name: "冰蝶", quality: "gold", core: "perception", mastery: "frost-sight", male: [7114, 7118], female: [7115, 7119] },
  { name: "狐面", quality: "gold", core: "combo", mastery: "thousand-blades", male: [5873, 5877], female: [5874, 5878] },
  { name: "灵狐", quality: "gold", core: "exorcism", mastery: "soul-suppress", male: [7096, 7100], female: [7097, 7101] },
  { name: "火灵童", quality: "gold", core: "magic-critical", mastery: "sky-burn", male: [7084, 7088], female: [7085, 7089] },
  { name: "夜魅", quality: "gold", core: "critical", mastery: "blood-feast", male: [7102, 7106], female: [7103, 7107] },
  { name: "醒狮", quality: "gold", core: "luck", mastery: "house-guard", male: [7026, 7030], female: [7027, 7032] },
];

export const NASCENT_SPIRIT_MODELS: readonly NascentSpiritModel[] = [
  { nativeModelId: "6001", name: "双儿", sex: "female", quality: "blue", traitIds: ["advanced-luck"] },
  { nativeModelId: "6002", name: "虎子", sex: "male", quality: "blue", traitIds: ["advanced-counterattack"] },
  { nativeModelId: "6003", name: "小神灵", sex: "male", quality: "blue", traitIds: ["advanced-perception"] },
  { nativeModelId: "6004", name: "小灵儿", sex: "female", quality: "blue", traitIds: ["advanced-meditation"] },
  { nativeModelId: "6005", name: "小魔头", sex: "male", quality: "blue", traitIds: ["advanced-sneak-attack"] },
  { nativeModelId: "6006", name: "小白狐", sex: "female", quality: "blue", traitIds: ["advanced-magic-critical"] },
  { nativeModelId: "6007", name: "兰兰", sex: "female", quality: "blue", traitIds: ["advanced-regeneration"] },
  { nativeModelId: "6008", name: "小瑶仙", sex: "female", quality: "blue", traitIds: ["advanced-spell-fluctuation"] },
  { nativeModelId: "6009", name: "小霸王", sex: "male", quality: "blue", traitIds: ["advanced-critical"] },
  ...QBAN_THEMES.flatMap(theme => (["male", "female"] as const).flatMap(sex => {
    const pair = theme[sex];
    if (!pair) return [];
    const [base, cloud] = pair;
    const traitIds = nascentSpiritLayerTraitIds(theme.core, theme.mastery);
    return [
      { nativeModelId: `mhxy-${base}`, name: theme.name, sex, quality: theme.quality, traitIds },
      { nativeModelId: `mhxy-${cloud}`, name: `祥云${theme.name}`, sex, quality: NEXT_QUALITY[theme.quality], traitIds, cloudForm: true },
    ];
  })),
];

function modelOf(nativeModelId: string): NascentSpiritModel | undefined {
  return NASCENT_SPIRIT_MODELS.find(entry => entry.nativeModelId === nativeModelId);
}

/** Nascent spirit quality is decided by appearance; appearances not in the catalog count as blue. */
export function nascentSpiritQuality(spirit: Pick<NascentSpiritRecord, "nativeModelId">): NascentSpiritQuality {
  return modelOf(spirit.nativeModelId)?.quality ?? "blue";
}

/** Trait ids unlocked by quality, i.e. the summon passives brought in on entry. */
export function nascentSpiritTraitIds(spirit: Pick<NascentSpiritRecord, "nativeModelId">): string[] {
  const model = modelOf(spirit.nativeModelId);
  return model ? model.traitIds.slice(0, NASCENT_SPIRIT_QUALITY_TRAIT_COUNTS[model.quality]) : [];
}

const traitView = nascentSpiritTraitView;

export function initialNascentSpiritState(): NascentSpiritState {
  return { spirits: [] };
}

/** Gifts one at level 90 and above when the player owns no nascent spirit yet; returns whether it was granted. */
export function grantNascentSpiritGift(state: NascentSpiritState, playerLevel: number, id: string): boolean {
  if (playerLevel < NASCENT_SPIRIT_UNLOCK_LEVEL || state.spirits.length > 0) return false;
  addNascentSpirit(state, id, NASCENT_SPIRIT_GIFT);
  return true;
}

/** Adds a nascent spirit with the gift spirit's level, aptitudes and growth, taking appearance and name from the given model. */
export function addNascentSpirit(state: NascentSpiritState, id: string, model: { nativeModelId: string; name: string }): NascentSpiritRecord {
  const spirit: NascentSpiritRecord = {
    id, name: model.name, nativeModelId: model.nativeModelId,
    level: NASCENT_SPIRIT_GIFT.level, experience: 0, aptitudes: { ...NASCENT_SPIRIT_GIFT.aptitudes }, growth: NASCENT_SPIRIT_GIFT.growth,
    attributePoints: { strength: 0, constitution: 0, endurance: 0, agility: 0, magic: 0 },
    skillLevel: NASCENT_SPIRIT_GIFT.level, learnedSkillSlots: [null, null, null, null],
    deployed: false, revivable: true,
  };
  state.spirits.push(spirit);
  return spirit;
}

/** Nascent spirits have no position choice: they take the left summon position first (cell 1), and the right one (cell 2) if a nascent spirit is already there. */
export function nascentSpiritPositionOf(slot: NascentSpiritSlot) {
  return slot === 2 ? "summon-right" as const : "summon-left" as const;
}

/** Entry panel and passives of a nascent spirit are computed by the server with the same deployment assembly as summons. */
export interface NascentSpiritBattleProfile {
  combatStats: BaseStats;
  skillIds: string[];
  /** Active skills from summon skill books. */
  abilityIds: AbilityId[];
  beastTaming?: import("./beast-taming").BeastTamingBattleState;
  attributePoints?: ScenarioNascentSpiritLoadout["attributePoints"];
}

export function nascentSpiritSnapshot(state: NascentSpiritState, playerLevel: number, battleOf: (spirit: NascentSpiritRecord) => NascentSpiritBattleProfile) {
  return {
    playerLevel,
    models: NASCENT_SPIRIT_MODELS.map(model => ({ ...model, traits: model.traitIds.map(traitView) })),
    schools: catalog.schools.map(school => ({ ...school,
      admissionDescription: "已开放的本人元神可免费首次拜师，不使用幼年属性门槛。",
      signatureAvailable: true,
      skills: school.skills.map(skill => ({ ...skill,
      abilityId: `nascent_${skill.nativeId}`, description: nascentSpiritAbilityDefinitions[`nascent_${skill.nativeId}`]!.description })) })),
    skillRules: NASCENT_SPIRIT_SKILL_RULES,
    unlockLevel: NASCENT_SPIRIT_UNLOCK_LEVEL,
    unlocked: playerLevel >= NASCENT_SPIRIT_UNLOCK_LEVEL,
    defaultSpiritId: state.defaultSpiritId ?? null,
    callLimit: NASCENT_SPIRIT_CALL_LIMIT,
    deployLimit: NASCENT_SPIRIT_DEPLOY_LIMIT,
    cultivationRules: {
      yuanxiaoMaximumUses: NASCENT_SPIRIT_PROGRESSION_RULES.yuanxiao.maximumUses,
      yuanxiaoAptitudeCap: NASCENT_SPIRIT_PROGRESSION_RULES.yuanxiao.aptitudeCap,
      adornmentBonus: NASCENT_SPIRIT_ADORNMENT_BONUS,
      growthCap: NASCENT_SPIRIT_GROWTH_CAP,
      qualities: NASCENT_SPIRIT_QUALITIES.map(quality => ({
        id: quality, label: NASCENT_SPIRIT_QUALITY_LABELS[quality], aptitudeBonus: NASCENT_SPIRIT_QUALITY_APTITUDE_BONUS[quality],
        claimWeight: NASCENT_SPIRIT_QUALITY_WEIGHTS[quality], traitCount: NASCENT_SPIRIT_QUALITY_TRAIT_COUNTS[quality],
      })),
      fruitGrowthStep: NASCENT_SPIRIT_FRUIT_GROWTH_STEP,
      levelLead: 5,
    },
    spirits: state.spirits.map(spirit => ({ spirit, battle: battleOf(spirit) })).map(({ spirit, battle }) => ({
      ...structuredClone(spirit),
      experience: spirit.experience ?? 0,
      quality: nascentSpiritQuality(spirit),
      traits: nascentSpiritTraitIds(spirit).map(traitView),
      isDefault: spirit.id === state.defaultSpiritId,
      effectiveAptitudes: nascentSpiritAptitudes(spirit),
      yuanxiaoUsed: Object.fromEntries(SUMMON_APTITUDE_ORDER.map(key => [key, spirit.yuanxiaoUsed?.[key] ?? 0])),
      combatStats: battle.combatStats,
      learnedSkills: spirit.learnedSkillSlots.map(id => nascentSpiritLearnedSkill(id) ?? null),
      abilityIds: [...nascentSpiritSectAbilities(spirit), ...battle.abilityIds],
      sectSkills: catalog.schools.find(school => school.id === spirit.sectId)?.skills
        .map(skill => ({ ...skill, abilityId: `nascent_${skill.nativeId}`, description: nascentSpiritAbilityDefinitions[`nascent_${skill.nativeId}`]!.description,
          unlocked: spirit.level >= skill.minimumLevel })) ?? [],
    })),
  };
}

export function nascentSpiritLoadouts(
  state: NascentSpiritState, playerLevel: number, battleOf: (spirit: NascentSpiritRecord) => NascentSpiritBattleProfile,
): ScenarioNascentSpiritLoadout[] {
  if (playerLevel < NASCENT_SPIRIT_UNLOCK_LEVEL) return [];
  return state.spirits.map(spirit => ({ spirit, battle: battleOf(spirit) })).map(({ spirit, battle }) => ({
    id: spirit.id, label: spirit.name, level: spirit.level, quality: nascentSpiritQuality(spirit),
    modelId: spirit.nativeModelId.startsWith("mhxy-") ? spirit.nativeModelId : `htz-${spirit.nativeModelId}`,
    ...battle, abilityIds: [...nascentSpiritSectAbilities(spirit), ...battle.abilityIds],
    skillLevel: spirit.skillLevel, ...(spirit.sectId === undefined ? {} : { sectId: spirit.sectId }),
    slot: 1, position: nascentSpiritPositionOf(1), revivable: spirit.revivable,
  }));
}

/** Stored aptitudes plus nascent spirit adornment and quality bonuses; shared by panel, snapshot and battle. */
export function nascentSpiritAptitudes(spirit: Pick<NascentSpiritRecord, "aptitudes" | "adornment" | "nativeModelId">): SummonAptitudes {
  const bonus = (spirit.adornment ? NASCENT_SPIRIT_ADORNMENT_BONUS : 0) + NASCENT_SPIRIT_QUALITY_APTITUDE_BONUS[nascentSpiritQuality(spirit)];
  return Object.fromEntries(SUMMON_APTITUDE_ORDER.map(key => [key, (spirit.aptitudes[key] ?? 0) + bonus])) as unknown as SummonAptitudes;
}

/** Unlocked sect skills; active summon skill book skills come from the deployment assembly. */
export function nascentSpiritSectAbilities(spirit: NascentSpiritRecord): AbilityId[] {
  const spells = catalog.schools.find(school => school.id === spirit.sectId)?.skills
    .filter(skill => spirit.level >= skill.minimumLevel).map(skill => `nascent_${skill.nativeId}`) ?? [];
  if (spirit.secret && [516, 517, 518, 519].includes(spirit.secret)) spells.push(`nascent_${spirit.secret}`);
  return spells;
}

/** Summon skill book in a slot; old values that are not skill book ids count as empty slots. */
export function nascentSpiritLearnedSkill(skillId: string | null) {
  if (skillId === null || !Object.hasOwn(SUMMON_SKILL_CATALOG, skillId)) return undefined;
  const skill = SUMMON_SKILL_CATALOG[skillId as SummonSkillId];
  return { id: skill.id, label: skill.label, description: skill.description, tier: skill.tier, iconIndex: skill.iconIndex };
}

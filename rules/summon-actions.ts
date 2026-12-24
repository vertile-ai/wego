import { PlayerError } from "../player-error";
import { drawUniformInt, rollChance, type Uint32Source } from "./probability";
import {
  DIVINE_BEASTS, DIVINE_BEAST_MAX_TIER, JIUXIAO_FRAGMENT_GROWTH, TIANPENG_SPECIES_ID, TIANPENG_TRAINING_STEPS,
  divineBeastAdvanceGrowthStep, divineBeastTierStats, divineOrImmortalDefinition, isImmortalBeastSpecies, type DivineBeastDefinition,
} from "./divine-beasts";
import {
  CELESTIAL_GENERAL_APTITUDE_RANGES, CELESTIAL_GENERAL_GUARANTEED_SKILLS, CELESTIAL_GENERAL_NATIVE_SKILLS,
  CELESTIAL_GENERAL_OPTIONAL_SKILLS, CELESTIAL_GENERAL_VARIANT_SKILLS,
} from "./celestial-general";
import { isDivineNature } from "./mhxy-divine-star";
import { blessingPool, isFaith, isSuperBook, SUPER_BOOK_DROP_BPS } from "./mhxy-blessing";
import { isDisabledMhxySkill, isDivineBeastOnlyMhxySkill, MHXY_SUMMON_SKILLS_ENABLED } from "./mhxy-summon-skills";
import { SUMMON_SKILL_BOOK_RULES, SUMMON_SKILL_CATALOG, SUMMON_SKILL_NAMES, type SummonSkillId } from "./summon-skill-catalog";
import { SUMMON_NEGATIVE_SKILL_IDS } from "./summon-rating";
import { skillsConflict } from "./summon-breeding";
import { DEFAULT_VARIANT_SKILL_IDS, rollCapturedSkills, washSummon, type SummonProgressionRules, type SummonWashResult } from "./summon-progression";
import { WASH_VARIANT_CHANCE_BPS, WASH_VARIANT_PITY_LIMIT } from "./summon-wash-cost";
import { clampSummonGrowth, rollSummonGrowth, summonGrowthTiers } from "./summon-growth";
import { DEFAULT_SUMMON_ATTRIBUTE_POINTS, type SummonAttributePoints } from "./summon-rules";
import { summonAdornmentItem, summonAdornmentRuleOf } from "./summon-adornments";
import { emptySummonRuneState, rollSummonRuneCandidates, selectSummonRunes, type SummonRuneState } from "./summon-runes";
import { NON_WILD_APTITUDE_RANGES, speciesBaseAptitudes, speciesInnateSkillIds, speciesWashPool, tianpengAptitudes } from "./summon-species";
import { soulFruitProgressOf, summonGrowthDisplayOf } from "./summon-panel";
import { WILD_SPECIES } from "./world/wild-encounters";
import { PLAYER_REALM_LABELS, realmSatisfies, summonExperienceForNextLevel, type PlayerRealm } from "./world/experience-curve";
import type { SummonCaptureForm, SummonRecord } from "./summons";

/**
 * State changes of one summon record: skill books, potential, beast cores, soul fruit, washing, wild records,
 * divine beast advancement and stars, adornments, runes and experience. Each takes the record and an explicit random source;
 * storage, inventory and silver stay with the game.
 */

/** Growth plus one step, rounded to three decimals and capped. */
const addGrowth = (growth: number, step: number): number => clampSummonGrowth(growth + step);

const byDisplayOrder = (a: string, b: string) =>
  (SUMMON_SKILL_CATALOG[a as SummonSkillId]?.displayOrder ?? Infinity) - (SUMMON_SKILL_CATALOG[b as SummonSkillId]?.displayOrder ?? Infinity);

export interface SummonSkillBookResult {
  learnedSkillId: SummonSkillId;
  removedSkillId?: SummonSkillId;
  expanded: boolean;
}

/**
 * Learn a skill book. `protectSkillId` is guarded by one guardian pill, so the book never replaces it;
 * `superProtectSkillId` is a second skill guarded by a super guardian pill and needs `protectSkillId` too.
 */
export function learnSummonSkillBook(
  summon: SummonRecord, skillId: SummonSkillId, protectSkillId: string | undefined, superProtectSkillId: string | undefined,
  randomSourceFactory: () => Uint32Source,
): SummonSkillBookResult {
  if (!Object.hasOwn(SUMMON_SKILL_CATALOG, skillId)) throw new Error("这本兽诀对应的技能不存在。");
  const current = ([...new Set([...summon.innateSkillIds, ...summon.skillIds])] as SummonSkillId[])
    .filter(id => !isDisabledMhxySkill(id))
    .sort((a, b) => SUMMON_SKILL_CATALOG[a].displayOrder - SUMMON_SKILL_CATALOG[b].displayOrder);
  if (current.includes(skillId)) throw new PlayerError("这只召唤兽已经拥有这个技能，不能重复打书。");
  if (isDivineBeastOnlyMhxySkill(skillId)) throw new PlayerError("该技能为神兽专属技能，只能由对应神兽升星或超级饕餮进化获得，不能打书学习。");
  if (isSuperBook(skillId)) {
    if (summon.mhxyBlessing?.pending) throw new PlayerError("请先选择是否保留上次的赐福。");
    const limit = current.length >= 21 ? 4 : current.length >= 17 ? 3 : current.length >= 12 ? 2 : 1;
    if (current.filter(isSuperBook).length >= limit) throw new PlayerError("当前技能数最多可打" + limit + "本超级兽诀。");
  }
  if (MHXY_SUMMON_SKILLS_ENABLED && current.some(id => (isSuperBook(id) || isSuperBook(skillId))
    && ((id.endsWith("faith-denial") && isFaith(skillId)) || (skillId.endsWith("faith-denial") && isFaith(id))))) {
    throw new PlayerError("否定信仰与信仰类技能互斥。");
  }
  const conflictingSkillId = current.find((owned) => skillsConflict(owned, skillId));
  if (conflictingSkillId) {
    throw new PlayerError(`${SUMMON_SKILL_NAMES[skillId]}与已有的${SUMMON_SKILL_NAMES[conflictingSkillId]}冲突，不能同时存在。`);
  }
  if (protectSkillId !== undefined) {
    if (!current.includes(protectSkillId as SummonSkillId)) throw new PlayerError("固神丹要保护的技能不在这只召唤兽身上。");
    if (current.length === 1) throw new PlayerError("召唤兽只剩一个技能时无需固神丹保护。");
  }
  if (superProtectSkillId !== undefined) {
    if (protectSkillId === undefined) throw new PlayerError("超级固神丹要和固神丹一起使用：先用固神丹保护一个技能，再选第二个技能。");
    if (superProtectSkillId === protectSkillId) throw new PlayerError("超级固神丹要保护的技能不能与固神丹相同。");
    if (!current.includes(superProtectSkillId as SummonSkillId)) throw new PlayerError("超级固神丹要保护的技能不在这只召唤兽身上。");
    if (current.length <= 2) throw new PlayerError("召唤兽只有两个技能时不能同时锁住两个。");
  }
  // Record the full innate skills before the first book, for the potential book to restore.
  summon.originalSkillIds ??= [...current];
  const random = randomSourceFactory();
  // Divine and immortal beasts replace a random skill like any summon (guardian pills protect up to two),
  // but never gain a slot: four fixed skills plus the beast core slot make five. WEGO setting.
  const expanded = !summon.isDivineBeast && (current.length === 0 || (!isSuperBook(skillId) && current.length < SUMMON_SKILL_BOOK_RULES.expansionLimit
    && drawUniformInt(random, 10_000) < SUMMON_SKILL_BOOK_RULES.growthChanceBps));
  const replaceable = current.filter((id) => id !== protectSkillId && id !== superProtectSkillId);
  const removedSkillId = expanded ? undefined : replaceable[drawUniformInt(random, replaceable.length)];
  summon.innateSkillIds = summon.innateSkillIds.filter((id) => id !== removedSkillId);
  summon.skillIds = [...summon.skillIds.filter((id) => id !== removedSkillId), skillId].sort(byDisplayOrder);
  const slots = summon.mhxyBlessing?.slots;
  if (isSuperBook(skillId) && slots?.includes(skillId)) {
    const pool = blessingPool.filter(id => !slots.includes(id) && !current.includes(id));
    slots[slots.indexOf(skillId)] = pool[drawUniformInt(random, pool.length)]!;
  }
  return { learnedSkillId: skillId, ...(removedSkillId ? { removedSkillId } : {}), expanded };
}

export interface SummonPotentialResult {
  restoredSkillId: SummonSkillId;
  removedSkillId?: SummonSkillId;
}

/** Potential book: restore one random innate skill lost to books, replacing one random learned skill if there is any. */
export function restoreSummonPotentialSkill(summon: SummonRecord, randomSourceFactory: () => Uint32Source): SummonPotentialResult {
  if (summon.isDivineBeast) return restoreDivineLookSkill(summon, randomSourceFactory);
  const current = [...new Set([...summon.innateSkillIds, ...summon.skillIds])].filter(id => !isDisabledMhxySkill(id)) as SummonSkillId[];
  const original = (summon.originalSkillIds ?? []) as SummonSkillId[];
  const missing = original.filter((id) => !isDisabledMhxySkill(id) && !current.includes(id));
  if (missing.length === 0) throw new PlayerError("这只召唤兽没有被顶掉的天生技能，不需要使用潜能。");
  const random = randomSourceFactory();
  const restoredSkillId = missing[drawUniformInt(random, missing.length)]!;
  const learned = current.filter((id) => !original.includes(id));
  const removedSkillId = learned.length === 0 ? undefined : learned[drawUniformInt(random, learned.length)];
  const remaining = current.filter((id) => id !== removedSkillId);
  const conflicting = remaining.find((owned) => skillsConflict(owned, restoredSkillId));
  if (conflicting) {
    throw new PlayerError(`补回的${SUMMON_SKILL_NAMES[restoredSkillId]}与已有的${SUMMON_SKILL_NAMES[conflicting]}冲突，不能使用潜能。`);
  }
  summon.innateSkillIds = summon.innateSkillIds.filter((id) => id !== removedSkillId);
  const guaranteed = speciesInnateSkillIds(summon.speciesId).includes(restoredSkillId);
  if (guaranteed) summon.innateSkillIds = [...summon.innateSkillIds, restoredSkillId];
  summon.skillIds = [...summon.skillIds.filter((id) => id !== removedSkillId), ...(guaranteed ? [] : [restoredSkillId])].sort(byDisplayOrder);
  return { restoredSkillId, ...(removedSkillId ? { removedSkillId } : {}) };
}

/**
 * Potential book on a divine beast (WEGO setting): changing the look changes only the model, and the potential book teaches
 * the innate skills of the beast whose look it wears. Each use adds one missing look skill and replaces one skill that is not
 * a look skill; it never adds a slot.
 */
function restoreDivineLookSkill(summon: SummonRecord, randomSourceFactory: () => Uint32Source): SummonPotentialResult {
  const look = DIVINE_BEASTS.find(beast => beast.modelId === summon.modelId) ?? divineOrImmortalDefinition(summon.speciesId);
  if (!look) throw new PlayerError("这只神兽的外观没有对应的天生技能。");
  const lookSkills = look.innateSkillIds as SummonSkillId[];
  const current = [...new Set([...summon.innateSkillIds, ...summon.skillIds])].filter(id => !isDisabledMhxySkill(id)) as SummonSkillId[];
  const missing = lookSkills.filter(id => !current.includes(id));
  if (missing.length === 0) throw new PlayerError(`${summon.name}已经有${look.name}外观的全部天生技能，不需要使用潜能。`);
  const random = randomSourceFactory();
  const restoredSkillId = missing[drawUniformInt(random, missing.length)]!;
  const replaceable = current.filter(id => !lookSkills.includes(id));
  const removedSkillId = replaceable.length === 0 ? undefined : replaceable[drawUniformInt(random, replaceable.length)];
  const remaining = current.filter(id => id !== removedSkillId);
  const conflicting = remaining.find(owned => skillsConflict(owned, restoredSkillId));
  if (conflicting) {
    throw new PlayerError(`补回的${SUMMON_SKILL_NAMES[restoredSkillId]}与已有的${SUMMON_SKILL_NAMES[conflicting]}冲突，不能使用潜能。`);
  }
  summon.innateSkillIds = [...summon.innateSkillIds.filter(id => id !== removedSkillId), restoredSkillId];
  summon.skillIds = summon.skillIds.filter(id => id !== removedSkillId);
  return { restoredSkillId, ...(removedSkillId ? { removedSkillId } : {}) };
}

/**
 * Divine and immortal beast cores open a fifth skill slot and teach one random ordinary low-tier skill without replacing any;
 * once per beast. The slot can later be replaced by books; `beastCoreUsed` records the core separately.
 */
export function learnBeastCoreSkill(summon: SummonRecord, kind: "divine" | "immortal", randomSourceFactory: () => Uint32Source): SummonSkillId {
  const immortal = isImmortalBeastSpecies(summon.speciesId);
  const label = kind === "immortal" ? "仙兽" : "神兽";
  if (!summon.isDivineBeast || immortal !== (kind === "immortal")) throw new PlayerError(`${label}内丹只能给${label}使用。`);
  // The core adds a slot, so it works after books too; once per beast. WEGO setting.
  if (summon.beastCoreUsed) throw new PlayerError(`这只${label}已经用过${label}内丹，每只${label}只能额外学会一个技能。`);
  const owned = [...summon.innateSkillIds, ...summon.skillIds] as SummonSkillId[];
  const candidates = (Object.keys(SUMMON_SKILL_CATALOG) as SummonSkillId[]).filter(id => {
    const skill = SUMMON_SKILL_CATALOG[id];
    return skill.tier === "normal" && !skill.special && !SUMMON_NEGATIVE_SKILL_IDS.includes(id)
      && !owned.includes(id) && !owned.some(ownedId => skillsConflict(ownedId, id));
  });
  const learnedSkillId = candidates[drawUniformInt(randomSourceFactory(), candidates.length)]!;
  summon.skillIds = [...summon.skillIds, learnedSkillId];
  summon.beastCoreUsed = true;
  return learnedSkillId;
}

/** Super growth fruit: raise growth to the top tier. */
export function maximizeSummonGrowth(summon: SummonRecord): void {
  const display = summonGrowthDisplayOf(summon);
  if (display.grade === 5) throw new PlayerError("这只宠物已经达到红心成长，不需要使用超级灵能果。");
  summon.growth = display.rates[4]!;
}

/** Soul fruit fills up to the level limit and the rice cake breaks through after it; each adds one point to a random attribute. */
export function feedSummonSoulFruit(summon: SummonRecord, item: "fruit" | "cake", randomSourceFactory: () => Uint32Source): { breakthrough: boolean; attribute: keyof SummonAttributePoints } {
  const progress = soulFruitProgressOf(summon);
  const breakthrough = progress.eaten >= progress.limit;
  if (item === "cake" && !breakthrough) {
    throw new PlayerError(`${summon.name}的兽魂果还没吃满（${progress.eaten}/${progress.limit}），糯米凉糕只能用于突破，未消耗。`);
  }
  if (item === "fruit" && breakthrough) {
    throw new PlayerError(`${summon.name}的兽魂果已吃满（${progress.eaten}/${progress.limit}），继续加点请使用糯米凉糕突破，未消耗。`);
  }
  const keys = Object.keys(DEFAULT_SUMMON_ATTRIBUTE_POINTS) as (keyof SummonAttributePoints)[];
  const attribute = keys[drawUniformInt(randomSourceFactory(), keys.length)]!;
  const points = { ...(summon.soulFruit?.points ?? DEFAULT_SUMMON_ATTRIBUTE_POINTS) };
  points[attribute] += 1;
  summon.soulFruit = { eaten: progress.eaten + (breakthrough ? 0 : 1), points };
  return { breakthrough, attribute };
}

/**
 * Wash a summon in place into a new baby. `washPityByLevel` is the owner's pity counter per carry level:
 * summons of the same carry level share one count of washes in a row without a variant.
 */
export function washSummonRecord(
  summon: SummonRecord, washPityByLevel: Record<string, number>, progressionRules: SummonProgressionRules,
  randomSourceFactory: () => Uint32Source,
): SummonWashResult {
  if (summon.isDivineBeast) {
    throw new Error(`神兽 ${summon.id} 不能洗练。`);
  }
  if (summon.isRare) {
    throw new Error("稀有召唤兽不能洗练。");
  }
  const nativeRanges = WILD_SPECIES[summon.speciesId]?.aptitudeRanges ?? NON_WILD_APTITUDE_RANGES[summon.speciesId];
  const celestialGeneral = summon.speciesId === "celestial-general";
  const jianhun = summon.speciesId === "jianhun";
  const dragon = summon.speciesId === "immortal-dragon-cub" ? WILD_SPECIES["immortal-dragon-cub"] : undefined;
  const feiyuGuaranteed = summon.speciesId === "plume-gale-spirit" ? speciesInnateSkillIds(summon.speciesId) : undefined;
  const pityKey = String(summon.battleLevel);
  const pity = washPityByLevel[pityKey] ?? 0;
  const pityTriggered = !summon.isVariant && pity + 1 >= WASH_VARIANT_PITY_LIMIT;
  const washRules: SummonProgressionRules = {
    ...progressionRules,
    // A variant stays a variant when washed again; a normal baby turns variant by the fixed chance and the pity.
    wash: { ...progressionRules.wash, variantChanceBps: summon.isVariant || pityTriggered ? 10_000 : Math.min(progressionRules.wash.variantChanceBps, WASH_VARIANT_CHANCE_BPS) },
  };
  const result = washSummon(
    {
      innateSkillIds: feiyuGuaranteed ?? dragon?.guaranteedSkillIds ?? (celestialGeneral ? CELESTIAL_GENERAL_GUARANTEED_SKILLS : summon.innateSkillIds),
      skillIds: dragon?.skillIds ?? (celestialGeneral ? CELESTIAL_GENERAL_NATIVE_SKILLS : speciesWashPool(summon)),
      ...(dragon ? { variantSkillIds: dragon.variantSkillIds } : {}),
      ...(celestialGeneral ? {
        nativeSkillPoolOnly: true, aptitudeRanges: CELESTIAL_GENERAL_APTITUDE_RANGES,
        variantSkillIds: CELESTIAL_GENERAL_VARIANT_SKILLS,
      } : {}),
      ...(nativeRanges ? { aptitudeRanges: nativeRanges } : {}),
      aptitudes: speciesBaseAptitudes(summon),
      growthTiers: summonGrowthTiers(summon.battleLevel),
    },
    randomSourceFactory(),
    washRules,
  );
  // A normal baby that turns variant (by chance or by pity) resets the pity for its level; washing a variant does not count.
  if (!summon.isVariant) washPityByLevel[pityKey] = result.isVariant ? 0 : pity + 1;
  summon.level = 0;
  summon.attributePoints = { ...DEFAULT_SUMMON_ATTRIBUTE_POINTS };
  summon.experience = 0;
  summon.experienceToNextLevel = summonExperienceForNextLevel(0);
  if (jianhun) summon.modelId = result.isVariant ? "JianHunVariant" : "JianHun";
  summon.aptitudes = { ...result.aptitudes };
  summon.growth = result.growth;
  if (celestialGeneral) summon.innateSkillIds = [...CELESTIAL_GENERAL_GUARANTEED_SKILLS];
  if (dragon) summon.innateSkillIds = [...dragon.guaranteedSkillIds!];
  if (feiyuGuaranteed) summon.innateSkillIds = [...feiyuGuaranteed];
  // Innate skills are kept apart and not repeated in the ordinary skill list.
  summon.skillIds = result.skillIds.filter((skillId) => !summon.innateSkillIds.includes(skillId));
  summon.isVariant = result.isVariant;
  if (summon.captureForm !== undefined) summon.captureForm = result.isVariant ? "variant" : "baby";
  summon.yuanxiaoUsed = {};
  delete summon.soulFruit;
  // A washed summon is a new baby: dye and adornment are not kept.
  delete summon.dyeColors;
  delete summon.pendingDyeColors;
  delete summon.adornment;
  // Tianpeng's jiuxiao fragment record is washed with its growth; its aptitudes come only from training.
  delete summon.divineTier;
  if (summon.speciesId === TIANPENG_SPECIES_ID) summon.aptitudes = tianpengAptitudes(summon.tianpengTraining ?? 0);
  // The washed skills are the new innate skills; the next book records them again.
  delete summon.originalSkillIds;
  return result;
}

/** Species data a wild summon record is rolled from: a wild species or a market catalog entry. */
export interface WildSummonSpecies {
  name?: string;
  speciesName?: string;
  modelId: string;
  carryLevel: number;
  skillIds: readonly SummonSkillId[];
  guaranteedSkillIds?: readonly SummonSkillId[];
  variantSkillIds?: readonly SummonSkillId[];
  aptitudes?: (typeof WILD_SPECIES)[string]["aptitudes"];
  aptitudeRanges?: (typeof WILD_SPECIES)[string]["aptitudeRanges"];
}

/** Roll a wild summon record: aptitudes, growth and skills. `makeId` gives the record id. */
export function rollWildSummonRecord(
  species: WildSummonSpecies, speciesId: string, isVariant: boolean, level: number, captureForm: SummonCaptureForm | undefined,
  randomSourceFactory: () => Uint32Source, makeId: () => string,
): SummonRecord {
  const speciesName = species.speciesName ?? species.name;
  if (!speciesName) throw new Error("野生召唤兽缺少名称。");
  const aptitude = isVariant ? 1_404 : 1_300;
  const celestialGeneral = speciesId === "celestial-general";
  const guaranteedSkills = species.guaranteedSkillIds ?? [species.skillIds[0]!];
  let celestialSkills: SummonSkillId[] = [];
  let generatedAptitudes: SummonRecord["aptitudes"] | undefined;
  let extraVariantSkills: SummonSkillId[] = [];
  if (celestialGeneral) {
    const random = randomSourceFactory();
    celestialSkills = CELESTIAL_GENERAL_OPTIONAL_SKILLS.filter(() => rollChance(random, 5_000).success);
    const ranges = CELESTIAL_GENERAL_APTITUDE_RANGES[isVariant ? "variant" : "normal"];
    const drawAptitude = (key: keyof typeof ranges): number => {
      const [minimum, maximum] = ranges[key];
      return minimum + drawUniformInt(random, maximum - minimum + 1);
    };
    generatedAptitudes = {
      attack: drawAptitude("attack"), defense: drawAptitude("defense"), speed: drawAptitude("speed"),
      magic: drawAptitude("magic"), health: drawAptitude("health"),
    };
    if (isVariant) extraVariantSkills = [...CELESTIAL_GENERAL_VARIANT_SKILLS];
  } else if (isVariant) {
    const candidates = (species.variantSkillIds ?? DEFAULT_VARIANT_SKILL_IDS).filter(id => !species.skillIds.includes(id));
    if (candidates.length > 0) extraVariantSkills = [candidates[drawUniformInt(randomSourceFactory(), candidates.length)]];
  }
  const ranges = species.aptitudeRanges?.[isVariant ? "variant" : "normal"];
  if (ranges) {
    const random = randomSourceFactory();
    const draw = (key: keyof typeof ranges): number => ranges[key][0] + drawUniformInt(random, ranges[key][1] - ranges[key][0] + 1);
    generatedAptitudes = { attack: draw("attack"), defense: draw("defense"), health: draw("health"), magic: draw("magic"), speed: draw("speed") };
  }
  const summon: SummonRecord = {
    id: makeId(),
    speciesId, speciesName, name: speciesName, referenceName: speciesName,
    type: "输出", rarity: "灵", portrait: "",
    modelId: speciesId === "jianhun" && isVariant ? "JianHunVariant" : species.modelId,
    battleLevel: species.carryLevel, tone: "jade", level, experience: 0,
    experienceToNextLevel: summonExperienceForNextLevel(level), stats: [80, 75, 80],
    aptitudes: generatedAptitudes ?? (species.aptitudes ? { ...species.aptitudes[isVariant ? "variant" : "normal"] }
      : { attack: aptitude, defense: aptitude, speed: aptitude, magic: aptitude, health: aptitude }),
    growth: rollSummonGrowth(randomSourceFactory(), species.carryLevel),
    attributePoints: { ...DEFAULT_SUMMON_ATTRIBUTE_POINTS },
    innateSkillIds: celestialGeneral ? [...CELESTIAL_GENERAL_GUARANTEED_SKILLS] : [...guaranteedSkills],
    // Wild babies roll their skill count with the same weights as washing; a full skill set is the hardest to catch.
    skillIds: [...(celestialGeneral ? celestialSkills
      : rollCapturedSkills(randomSourceFactory(), guaranteedSkills, species.skillIds) as SummonSkillId[]), ...extraVariantSkills], isVariant,
    ...(captureForm === undefined ? {} : { captureForm }),
  };
  return summon;
}

/** Split a wild summon's free points completely at random into five parts: four cut points on [0, total]. */
export function randomWildAttributePoints(total: number, random: Uint32Source): SummonAttributePoints {
  const cuts = [0, total, ...Array.from({ length: 4 }, () => drawUniformInt(random, total + 1))].sort((a, b) => a - b);
  const [strength, constitution, endurance, agility, magic] = cuts.slice(1).map((cut, index) => cut - cuts[index]!);
  return { strength: strength!, constitution: constitution!, endurance: endurance!, agility: agility!, magic: magic! };
}

/** Tianpeng from the zhenmo shop: untrained aptitudes, all native skills, top growth for carry level 105. */
export function tianpengShopRecord(randomSourceFactory: () => Uint32Source, makeId: () => string): SummonRecord {
  const species = WILD_SPECIES[TIANPENG_SPECIES_ID]!;
  const summon = rollWildSummonRecord(species, TIANPENG_SPECIES_ID, false, 0, undefined, randomSourceFactory, makeId);
  summon.innateSkillIds = [species.skillIds[0]!];
  summon.skillIds = species.skillIds.slice(1);
  summon.growth = Math.max(...summonGrowthTiers(species.carryLevel));
  summon.tianpengTraining = 0;
  return summon;
}

/** One Tianpeng training: the five aptitudes advance by training count. */
export function trainTianpeng(summon: SummonRecord): void {
  if (summon.speciesId !== TIANPENG_SPECIES_ID) throw new PlayerError("只有天蓬可以进修。");
  const training = summon.tianpengTraining ?? 0;
  if (training >= TIANPENG_TRAINING_STEPS) throw new PlayerError(`${summon.name}已经进修圆满。`);
  summon.tianpengTraining = training + 1;
  summon.aptitudes = { ...summon.aptitudes, ...tianpengAptitudes(training + 1) };
}

/** Tianpeng eats a jiuxiao fragment: once per summon, growth up one step; recorded as divineTier 1 and cleared by washing. */
export function useJiuxiaoFragment(summon: SummonRecord): void {
  if (summon.speciesId !== TIANPENG_SPECIES_ID) throw new PlayerError("九霄碎片只能给天蓬使用，物品未消耗。");
  if (summon.divineTier) throw new PlayerError(`${summon.name}已经用过九霄碎片，物品未消耗。`);
  summon.divineTier = 1;
  summon.growth = addGrowth(summon.growth, JIUXIAO_FRAGMENT_GROWTH);
}

/** Advancement: aptitudes become the advanced tier's values and growth rises by one step (a special adornment's step is kept). */
export function advanceDivineBeast(summon: SummonRecord, beast: DivineBeastDefinition): void {
  const tier = summon.divineTier ?? 0;
  if (tier >= DIVINE_BEAST_MAX_TIER) throw new PlayerError(`${summon.name}已经进阶过了。`);
  summon.divineTier = tier + 1;
  summon.aptitudes = { ...summon.aptitudes, ...divineBeastTierStats(beast, tier + 1).aptitudes };
  summon.growth = addGrowth(summon.growth, divineBeastAdvanceGrowthStep(beast));
}

/** Open the first star: the reference game requires a divine beast's second rebirth, which is WEGO's advancement; the first nature is free. */
export function openDivineStar(summon: SummonRecord, nature: unknown): void {
  if (summon.divineStar) throw new PlayerError(`${summon.name}已经开启星级。`);
  if ((summon.divineTier ?? 0) < DIVINE_BEAST_MAX_TIER) throw new PlayerError("神兽先完成进阶，才能开启星级。");
  if (!isDivineNature(nature, 1)) throw new PlayerError("请选择一星可用的秉性。");
  summon.divineStar = { level: 1, nature };
}

export function setDivineNature(summon: SummonRecord, nature: unknown): void {
  if (!summon.divineStar) throw new PlayerError("请先开启星级。");
  if (!isDivineNature(nature, summon.divineStar.level)) throw new PlayerError("这只神兽的星级不能选择该秉性。");
  if (summon.divineStar.nature === nature) throw new PlayerError("当前就是这个秉性。");
  summon.divineStar = { ...summon.divineStar, nature };
}

/**
 * Star merge after `assertStarMerge`: the main beast keeps level, points and gear, and takes the skills and core of whichever
 * beast `skillsFrom` names. The caller removes the material.
 */
export function mergeDivineStar(summon: SummonRecord, material: SummonRecord, skillsFrom: string): void {
  if (skillsFrom !== summon.id && skillsFrom !== material.id) throw new PlayerError("请选择保留哪一只的技能。");
  if (skillsFrom === material.id) {
    summon.innateSkillIds = [...material.innateSkillIds];
    summon.skillIds = [...material.skillIds];
    summon.abilityIds = material.abilityIds ? [...material.abilityIds] : undefined;
    summon.originalSkillIds = material.originalSkillIds ? [...material.originalSkillIds] : undefined;
    summon.beastCoreUsed = material.beastCoreUsed;
  }
  summon.divineStar = { ...summon.divineStar!, level: summon.divineStar!.level + 1 as 2 | 3 };
}

/**
 * Wear an adornment: a normal adornment must match the summon's model; a special adornment needs the normal one first and
 * the character level. `adornmentModelId` is the native model id the adornment rule is keyed by.
 */
export function wearSummonAdornment(
  summon: SummonRecord, itemId: string, characterLevel: number, realm: PlayerRealm, adornmentModelId = summon.modelId,
): 1 | 2 {
  const rule = summonAdornmentRuleOf(adornmentModelId);
  const item = summonAdornmentItem(itemId);
  if (!rule || !item) throw new PlayerError(`${summon.name}不能佩戴饰物。`);
  if (!item.special) {
    if (summon.adornment) throw new PlayerError(`${summon.name}已经戴着饰物，饰物戴上后不能更换。`);
    if (rule.normalItemId !== itemId) throw new PlayerError(`${summon.name}需要${summonAdornmentItem(rule.normalItemId)!.label}，${item.label}未消耗。`);
    summon.adornment = 1;
    return 1;
  }
  if (!rule.special) throw new PlayerError(`${summon.name}没有特殊饰物。`);
  if (rule.special.itemId !== itemId) throw new PlayerError(`${summon.name}需要${summonAdornmentItem(rule.special.itemId)!.label}，${item.label}未消耗。`);
  if (summon.adornment === 2) throw new PlayerError(`${summon.name}已经戴着特殊饰物。`);
  if (summon.adornment !== 1) throw new PlayerError(`${summon.name}须先戴上普通饰物，才能佩戴特殊饰物。`);
  if (characterLevel < rule.special.minimumCharacterLevel) throw new PlayerError(`人物达到${rule.special.minimumCharacterLevel}级后才能给${summon.name}佩戴特殊饰物。`);
  if (!realmSatisfies(realm, rule.special.requiredRealm)) {
    throw new PlayerError(`人物${PLAYER_REALM_LABELS[rule.special.requiredRealm!]}后才能给${summon.name}佩戴特殊饰物。`);
  }
  summon.adornment = 2;
  summon.growth = addGrowth(summon.growth, rule.special.growthBonus);
  return 2;
}

/** Roll blessing candidates: locked blessings stay and the rest fill four slots; a super book may drop. */
export function rollSummonBlessing(summon: SummonRecord, lockIds: readonly string[], random: Uint32Source): { pending: string[]; book?: SummonSkillId } {
  const permanent = new Set([...summon.innateSkillIds, ...summon.skillIds]);
  const pool = blessingPool.filter(id => !lockIds.includes(id) && !permanent.has(id));
  const pending: string[] = [...lockIds];
  while (pending.length < 4) pending.push(pool.splice(drawUniformInt(random, pool.length), 1)[0]!);
  const book = drawUniformInt(random, 10_000) < SUPER_BOOK_DROP_BPS
    ? blessingPool[drawUniformInt(random, blessingPool.length)] : undefined;
  return { pending, ...(book ? { book } : {}) };
}

/** Wash one rune column: the candidates wait until two are picked or the wash is discarded. */
export function washSummonRunes(runes: SummonRuneState | undefined, column: unknown, randomSourceFactory: () => Uint32Source): SummonRuneState {
  if (!Number.isInteger(column) || (column as number) < 0 || (column as number) > 2) {
    throw new Error("请选择左、中、右其中一组符石。");
  }
  const state = structuredClone(runes ?? emptySummonRuneState());
  state.pending = { column: column as number, candidates: rollSummonRuneCandidates(randomSourceFactory()) };
  return state;
}

export function confirmSummonRunes(runes: SummonRuneState | undefined, candidateIndexes: unknown): SummonRuneState {
  const state = runes ?? emptySummonRuneState();
  return { slots: selectSummonRunes(state, candidateIndexes) };
}

export function discardSummonRunes(runes: SummonRuneState | undefined): SummonRuneState {
  const state = structuredClone(runes ?? emptySummonRuneState());
  delete state.pending;
  return state;
}

/** Equipped runes can swap the upper and lower slot of the same column, never across columns. */
export function swapSummonRunes(runes: SummonRuneState | undefined, fromSlot: unknown, toSlot: unknown): SummonRuneState {
  const from = fromSlot as number;
  const to = toSlot as number;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from > 5 || to < 0 || to > 5) {
    throw new Error("符石位置必须为六槽中的有效位置。");
  }
  if (from === to || from % 3 !== to % 3) {
    throw new PlayerError("只能交换同一列的上、下符石，不能跨列交换。");
  }
  const state = structuredClone(runes ?? emptySummonRuneState());
  if (!state.slots[from]) throw new PlayerError("请拖动已装备的符石。");
  [state.slots[from], state.slots[to]] = [state.slots[to]!, state.slots[from]!];
  return state;
}

/** Add experience along the summon curve up to `levelCap`; at the cap no remainder is kept. Returns the levels gained. */
export function addSummonExperience(summon: Pick<SummonRecord, "level" | "experience" | "experienceToNextLevel">, experience: number, levelCap: number): number {
  const previousLevel = summon.level;
  let remainingExperience = summon.experience + experience;
  let nextLevel = summon.level;
  let step = summonExperienceForNextLevel(nextLevel, levelCap);
  while (step > 0 && remainingExperience >= step) {
    remainingExperience -= step;
    nextLevel += 1;
    step = summonExperienceForNextLevel(nextLevel, levelCap);
  }
  summon.level = nextLevel;
  summon.experience = step === 0 ? 0 : remainingExperience;
  summon.experienceToNextLevel = step;
  return nextLevel - previousLevel;
}

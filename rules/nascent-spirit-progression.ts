import { PlayerError } from "../player-error";
import { drawUniformInt, type Uint32Source } from "./probability";
import type { BaseStats } from "./types";
import type { SummonRecord } from "./summons";
import { summonRecordLoadout } from "./summon-panel";
import { splitNascentSpiritTraits } from "./nascent-spirit-traits";
import { npcCultivationForLevel } from "./npc-units";
import { feedSummonYuanxiao } from "./summon-progression";
import { MAX_SUMMON_LEVEL, SUMMON_LEVEL_LEAD, summonExperienceForNextLevel } from "./world/experience-curve";
import {
  NASCENT_SPIRIT_FRUIT_GROWTH_STEP, NASCENT_SPIRIT_GROWTH_CAP, NASCENT_SPIRIT_MODELS, NASCENT_SPIRIT_PROGRESSION_RULES,
  NASCENT_SPIRIT_QUALITIES, NASCENT_SPIRIT_QUALITY_WEIGHTS, NASCENT_SPIRIT_YUANXIAO_ITEMS,
  nascentSpiritAptitudes, nascentSpiritLearnedSkill, nascentSpiritLoadouts, nascentSpiritTraitIds,
  type NascentSpiritBattleProfile, type NascentSpiritModel, type NascentSpiritQuality, type NascentSpiritRecord, type NascentSpiritState,
} from "./nascent-spirits";

/** Nascent spirit battle profile, quality draw, yuanxiao and fruit, and experience. */

/** A nascent spirit borrows a summon record to use the summon battle loadout: skill passives, hit and dodge, criticals and the like match summons. */
export function nascentSpiritSummonRecord(spirit: NascentSpiritRecord): SummonRecord {
  const tamingSkillIds = [...new Set([...splitNascentSpiritTraits(nascentSpiritTraitIds(spirit)).tamingSkillIds, ...spirit.beastTamingSkillIds ?? []])];
  return {
    id: spirit.id, speciesId: "nascent-spirit", speciesName: spirit.name, name: spirit.name, level: spirit.level,
    innateSkillIds: splitNascentSpiritTraits(nascentSpiritTraitIds(spirit)).summonSkillIds,
    skillIds: spirit.learnedSkillSlots.flatMap(id => nascentSpiritLearnedSkill(id) ? [id!] : []),
    // Aptitudes already include the nascent spirit adornment and quality bonus; the summon adornment does not apply.
    aptitudes: nascentSpiritAptitudes(spirit), growth: spirit.growth, attributePoints: spirit.attributePoints,
    modelId: spirit.nativeModelId, type: "输出", rarity: "灵", portrait: "", tone: "jade",
    battleLevel: 0, experience: 0, experienceToNextLevel: 0, stats: [0, 0, 0], isVariant: false,
    // The taming layer of upgraded skill books counts as built-in taming, merged with the taming the player configured.
    beastTamingSkillIds: tamingSkillIds,
    ...(spirit.equipment === undefined ? {} : { equipment: structuredClone(spirit.equipment) }),
  };
}

/** The part of each sect's innate passive that changes the panel (dodge, hit, critical, healing received); the rest resolves in battle as `sect-<sect id>`. */
export const NASCENT_SPIRIT_SECT_PANEL_BONUSES: Readonly<Record<string, Partial<Record<"physicalDodgeRateBps" | "magicDodgeRateBps" | "magicHitRateBps" | "magicCriticalChanceBps" | "healingReceivedBps", number>>>> = {
  lingxiao_tiangong: { physicalDodgeRateBps: 500, magicDodgeRateBps: 1_000 },
  donghai_longgong: { magicHitRateBps: 3_000 },
  mowang_shan: { physicalDodgeRateBps: 1_000, magicCriticalChanceBps: 500 },
  lingyue: { healingReceivedBps: 1_000 },
};

/** Soul skills and beast taming level come from the owner's dragon tripod and beast taming state. */
export interface NascentSpiritGearContext {
  soulSkillsFor: (spiritId: string) => readonly number[];
  beastTamingLevel?: number;
}

export function nascentSpiritBattleProfile(spirit: NascentSpiritRecord, gear: NascentSpiritGearContext): NascentSpiritBattleProfile {
  const sectSkillIds = spirit.sectId === undefined ? [] : [`sect-${spirit.sectId}`];
  const loadout = summonRecordLoadout(nascentSpiritSummonRecord(spirit), 0, {
    cultivation: npcCultivationForLevel(0),
    ...(gear.beastTamingLevel === undefined ? {} : { beastTaming: { learnedSkillIds: [], level: gear.beastTamingLevel } }),
  }, undefined, gear.soulSkillsFor(spirit.id),
    [...splitNascentSpiritTraits(nascentSpiritTraitIds(spirit)).extraSkillIds, ...sectSkillIds]);
  const { hp: _hp, ...stats } = loadout.combatStats!;
  const combatStats = { ...stats } as BaseStats & Record<string, number | undefined>;
  for (const [key, amount] of Object.entries(NASCENT_SPIRIT_SECT_PANEL_BONUSES[spirit.sectId ?? ""] ?? {})) {
    // Hit rates count from a 100% base; the other chances add up from zero.
    combatStats[key] = (combatStats[key] ?? (key === "magicHitRateBps" ? 10_000 : 0)) + amount;
  }
  return { combatStats, skillIds: loadout.skillIds ?? [], abilityIds: loadout.abilityIds ?? [],
    ...(loadout.attributePoints === undefined ? {} : { attributePoints: loadout.attributePoints }),
    ...(loadout.beastTaming === undefined ? {} : { beastTaming: loadout.beastTaming }) };
}

export function nascentSpiritBattleLoadouts(state: NascentSpiritState, playerLevel: number, gear: NascentSpiritGearContext) {
  return nascentSpiritLoadouts(state, playerLevel, spirit => nascentSpiritBattleProfile(spirit, gear));
}

/** Draw the quality by weight. */
export function drawNascentSpiritQuality(random: Uint32Source): NascentSpiritQuality {
  const total = NASCENT_SPIRIT_QUALITIES.reduce((sum, quality) => sum + NASCENT_SPIRIT_QUALITY_WEIGHTS[quality], 0);
  let roll = drawUniformInt(random, total);
  for (const quality of NASCENT_SPIRIT_QUALITIES) {
    roll -= NASCENT_SPIRIT_QUALITY_WEIGHTS[quality];
    if (roll < 0) return quality;
  }
  return "blue";
}

/** A new nascent spirit from an essence: quality by weight first, then one appearance of that quality with equal odds. */
export function drawNascentSpiritModel(randomSourceFactory: () => Uint32Source): NascentSpiritModel {
  const quality = drawNascentSpiritQuality(randomSourceFactory());
  const models = NASCENT_SPIRIT_MODELS.filter(model => model.quality === quality);
  return models[drawUniformInt(randomSourceFactory(), models.length)]!;
}

export type NascentSpiritYuanxiaoItem = (typeof NASCENT_SPIRIT_YUANXIAO_ITEMS)[number];

/** A yuanxiao can be eaten while the aptitude is under both the use limit and the aptitude cap. */
export function assertNascentSpiritYuanxiao(spirit: NascentSpiritRecord, item: NascentSpiritYuanxiaoItem): void {
  const rules = NASCENT_SPIRIT_PROGRESSION_RULES.yuanxiao;
  const usedCount = spirit.yuanxiaoUsed?.[item.aptitude] ?? 0;
  const current = spirit.aptitudes[item.aptitude] ?? 0;
  if (usedCount >= rules.maximumUses) throw new PlayerError(`${spirit.name}的这项资质已吃满${rules.maximumUses}个元宵，未消耗。`);
  if (current >= rules.aptitudeCap) throw new PlayerError(`${spirit.name}的这项资质已达元宵上限${rules.aptitudeCap}，未消耗。`);
}

/** Eat one yuanxiao of the item's aptitude; returns the aptitude increase. */
export function feedNascentSpiritYuanxiao(spirit: NascentSpiritRecord, item: NascentSpiritYuanxiaoItem, random: Uint32Source): number {
  const usedCount = spirit.yuanxiaoUsed?.[item.aptitude] ?? 0;
  const current = spirit.aptitudes[item.aptitude] ?? 0;
  const result = feedSummonYuanxiao({ aptitude: item.aptitude, currentAptitude: current, usedCount }, random, NASCENT_SPIRIT_PROGRESSION_RULES);
  spirit.aptitudes = { ...spirit.aptitudes, [item.aptitude]: result.nextAptitude };
  spirit.yuanxiaoUsed = { ...spirit.yuanxiaoUsed, [item.aptitude]: result.usedCount };
  return result.increase;
}

export type NascentSpiritFruitEffect =
  | { kind: "growth"; growth: number }
  | { kind: "attribute"; attribute: keyof NascentSpiritRecord["attributePoints"] };

/** The yuanling fruit raises growth up to the cap, then adds one point to a random attribute; no use limit. */
export function feedNascentSpiritFruit(spirit: NascentSpiritRecord, randomSourceFactory: () => Uint32Source): NascentSpiritFruitEffect {
  if (spirit.growth < NASCENT_SPIRIT_GROWTH_CAP) {
    const growth = Math.min(NASCENT_SPIRIT_GROWTH_CAP, Math.round((spirit.growth + NASCENT_SPIRIT_FRUIT_GROWTH_STEP) * 1000) / 1000);
    spirit.growth = growth;
    return { kind: "growth", growth };
  }
  const keys = Object.keys(spirit.attributePoints) as (keyof NascentSpiritRecord["attributePoints"])[];
  const attribute = keys[drawUniformInt(randomSourceFactory(), keys.length)]!;
  spirit.attributePoints = { ...spirit.attributePoints, [attribute]: spirit.attributePoints[attribute] + 1 };
  return { kind: "attribute", attribute };
}

/** A nascent spirit may lead the player by at most five levels, like summons. */
export function nascentSpiritLevelCap(playerLevel: number): number {
  return Math.min(MAX_SUMMON_LEVEL, playerLevel + SUMMON_LEVEL_LEAD);
}

/** Lower spirits above the cap to the cap (after an ascension downgrade); skill levels stay. Returns the names lowered. */
export function clampNascentSpiritLevels(spirits: readonly NascentSpiritRecord[], cap: number): string[] {
  const lowered = spirits.filter(spirit => spirit.level > cap);
  for (const spirit of lowered) {
    spirit.level = cap;
    spirit.experience = 0;
  }
  return lowered.map(spirit => spirit.name);
}

/** Add experience along the summon curve; spirits at the cap are skipped. Returns whether the spirit gained experience. */
export function addNascentSpiritExperience(spirit: NascentSpiritRecord, experience: number, levelCap: number): boolean {
  if (spirit.level >= levelCap) return false;
  let remaining = (spirit.experience ?? 0) + experience;
  let step = summonExperienceForNextLevel(spirit.level, levelCap);
  while (step > 0 && remaining >= step) {
    remaining -= step;
    spirit.level += 1;
    step = summonExperienceForNextLevel(spirit.level, levelCap);
  }
  spirit.experience = step === 0 ? 0 : remaining;
  spirit.skillLevel = Math.max(spirit.skillLevel, spirit.level);
  return true;
}

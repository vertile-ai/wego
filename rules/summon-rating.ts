import { getSummonRuneEffects, type SummonRune } from "./summon-runes";
import type { SummonEquipment } from "./summon-equipment";

/**
 * Summon talent: a combined score defined by WEGO. Grades from high to low are SSS, SS, S, A, B, C, D.
 * There is also a hidden grade X above SSS that ignores the score and is decided by the conditions
 * below; reaching it grants fifty extra assignable potential points.
 * Skill slots and advanced and special skills weigh most; growth, aptitudes, the hualongding,
 * runes, total attribute points, and equipment stats add to it in that order.
 */
export const SUMMON_RATING_GRADES = [
  { label: "SSS", minimum: 20_000 },
  { label: "SS", minimum: 17_000 },
  { label: "S", minimum: 14_000 },
  { label: "A", minimum: 11_000 },
  { label: "B", minimum: 8_500 },
  { label: "C", minimum: 6_000 },
  { label: "D", minimum: 0 },
] as const;
/**
 * Hidden grade: at least twelve own skills (innate and learned, excluding the talisman), all
 * advanced, at least two of them special; a phase-twelve hualongding attached; six runes of the
 * same color and the same trigram; collar, armor, and talisman all equipped.
 */
export const SUMMON_RATING_HIDDEN = {
  label: "X", ownSkills: 12, specialSkills: 2, dragonPhase: 12, equipmentCount: 3, bonusAttributePoints: 50,
} as const;

/** Special skills score twice as much as advanced skills. */
export const SUMMON_RATING_SKILL_POINTS = { normal: 500, advanced: 900, special: 1_800, negative: 0 } as const;
/** The four element weaknesses and sluggishness only take a slot and score nothing. */
export const SUMMON_NEGATIVE_SKILL_IDS: readonly string[] = [
  "earth-weakness", "fire-weakness", "thunder-weakness", "water-weakness", "sluggish",
];
export const SUMMON_RATING_DRAGON_PHASE_POINTS = 150;
export const SUMMON_RATING_RUNE_POINTS = { perfect: 1_500, sixElement: 600, sixTrigram: 600, partialTrigram: 300, row: 100 } as const;

export interface SummonRatingInput {
  growth: number;
  aptitudes: Partial<Record<"attack" | "defense" | "health" | "magic" | "speed", number>>;
  /** Innate, learned, and talisman skills merged and deduplicated. */
  skills: readonly {
    id: string; label: string; tier: "normal" | "advanced"; special: boolean;
    /** Sources; a skill whose only source is the talisman does not count as the summon's own skill. */
    sources?: readonly { kind: string }[];
  }[];
  /** Current total attribute points (birth, level-up, free assignment, rune, and beast-soul fruit points). */
  attributes: Record<string, number>;
  equipment: readonly SummonEquipment[];
  runes?: readonly (SummonRune | null)[];
  /** Hualongding phase when a dragon-vein page is attached, otherwise 0. */
  dragonPhase: number;
}

export interface SummonRatingPart {
  key: "skills" | "growth" | "aptitudes" | "dragon" | "runes" | "attributes" | "equipment";
  label: string;
  score: number;
  detail: string;
}

export interface SummonRating {
  score: number;
  grade: string;
  /** Whether hidden grade X is reached; when it is, grade is X. */
  hidden: boolean;
  parts: SummonRatingPart[];
}

/** Whether hidden grade X is reached; independent of the score, and the summon storage also uses it to decide the extra potential. */
export function summonHiddenRatingMet(input: Pick<SummonRatingInput, "skills" | "equipment" | "runes" | "dragonPhase">): boolean {
  const own = input.skills.filter(skill => !skill.sources || skill.sources.some(source => source.kind !== "equipment"));
  const runes = getSummonRuneEffects(input.runes);
  return own.length >= SUMMON_RATING_HIDDEN.ownSkills
    && own.every(skill => skill.tier === "advanced" && !SUMMON_NEGATIVE_SKILL_IDS.includes(skill.id))
    && own.filter(skill => skill.special).length >= SUMMON_RATING_HIDDEN.specialSkills
    && input.dragonPhase >= SUMMON_RATING_HIDDEN.dragonPhase
    && runes.elementEffect !== null && runes.bagua?.count === 6
    && input.equipment.length >= SUMMON_RATING_HIDDEN.equipmentCount;
}

export function summonRatingOf(input: SummonRatingInput): SummonRating {
  const parts: SummonRatingPart[] = [];
  const counts = { normal: 0, advanced: 0, special: 0, negative: 0 };
  for (const skill of input.skills) {
    if (SUMMON_NEGATIVE_SKILL_IDS.includes(skill.id)) counts.negative += 1;
    else if (skill.special) counts.special += 1;
    else counts[skill.tier] += 1;
  }
  const skillScore = counts.normal * SUMMON_RATING_SKILL_POINTS.normal
    + counts.advanced * SUMMON_RATING_SKILL_POINTS.advanced + counts.special * SUMMON_RATING_SKILL_POINTS.special;
  parts.push({ key: "skills", label: "技能", score: skillScore,
    detail: `${input.skills.length}格：特殊${counts.special}、高级${counts.advanced}、普通${counts.normal}、负面${counts.negative}` });

  parts.push({ key: "growth", label: "成长", score: Math.max(0, Math.floor((input.growth - 0.8) * 5_000)),
    detail: `成长${input.growth.toFixed(3)}` });

  const aptitudeSum = Object.values(input.aptitudes).reduce((sum: number, value) => sum + (value ?? 0), 0);
  parts.push({ key: "aptitudes", label: "资质", score: Math.max(0, Math.floor((aptitudeSum - 4_000) * 0.8)),
    detail: `五项资质合计${aptitudeSum}` });

  parts.push({ key: "dragon", label: "化龙鼎", score: Math.max(0, input.dragonPhase) * SUMMON_RATING_DRAGON_PHASE_POINTS,
    detail: input.dragonPhase > 0 ? `附体龙脉页，化龙鼎${input.dragonPhase}阶` : "未附体龙脉页" });

  const runes = getSummonRuneEffects(input.runes);
  const sixElement = runes.elementEffect !== null;
  const sixTrigram = runes.bagua?.count === 6;
  const rows = runes.rowPanelBonuses.filter(row => Object.values(row).some(value => value > 0)).length;
  const runeScore = sixElement && sixTrigram ? SUMMON_RATING_RUNE_POINTS.perfect
    : (sixElement ? SUMMON_RATING_RUNE_POINTS.sixElement : 0)
      + (sixTrigram ? SUMMON_RATING_RUNE_POINTS.sixTrigram : runes.bagua ? SUMMON_RATING_RUNE_POINTS.partialTrigram : 0)
      + (sixElement ? 0 : rows * SUMMON_RATING_RUNE_POINTS.row);
  parts.push({ key: "runes", label: "符石", score: runeScore,
    detail: sixElement && sixTrigram ? "六石同色且六石同卦（满分）"
      : [sixElement ? "六石同色" : `${rows}排三石同色`, runes.bagua ? `${runes.bagua.count}石同卦` : "无八卦特效"].join("，") });

  const attributeTotal = Object.values(input.attributes).reduce((sum, value) => sum + value, 0);
  parts.push({ key: "attributes", label: "属性点", score: attributeTotal, detail: `属性点总数${attributeTotal}` });

  let equipmentScore = 0;
  for (const item of input.equipment) {
    for (const value of Object.values(item.baseStats)) equipmentScore += value ?? 0;
  }
  parts.push({ key: "equipment", label: "装备", score: Math.floor(equipmentScore), detail: `${input.equipment.length}件装备属性` });

  const score = parts.reduce((sum, part) => sum + part.score, 0);
  const hidden = summonHiddenRatingMet(input);
  const grade = hidden ? SUMMON_RATING_HIDDEN.label : SUMMON_RATING_GRADES.find(entry => score >= entry.minimum)!.label;
  return { score, grade, hidden, parts };
}

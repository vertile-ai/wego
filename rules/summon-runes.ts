import { drawUniformInt, type Uint32Source } from "./probability";
import { PlayerError } from "../player-error";

/** The five elements of summon rune stones; the balance stone still uses one of these colors. */
export const SUMMON_RUNE_ELEMENTS = ["metal", "wood", "water", "fire", "earth"] as const;
export type SummonRuneElement = (typeof SUMMON_RUNE_ELEMENTS)[number];

/** Trigram order matches the game's numbering; the balance stone uses the ninth kind. */
export const SUMMON_RUNE_TRIGRAMS = [
  "qian", "kun", "zhen", "xun", "gen", "dui", "kan", "li", "neutral",
] as const;
export type SummonRuneTrigram = (typeof SUMMON_RUNE_TRIGRAMS)[number];

export const SUMMON_RUNE_ELEMENT_LABELS: Record<SummonRuneElement, string> = {
  metal: "金",
  wood: "木",
  water: "水",
  fire: "火",
  earth: "土",
};

export const SUMMON_RUNE_TRIGRAM_LABELS: Record<SummonRuneTrigram, string> = {
  qian: "乾",
  kun: "坤",
  zhen: "震",
  xun: "巽",
  gen: "艮",
  dui: "兑",
  kan: "坎",
  li: "离",
  neutral: "中庸",
};

export const SUMMON_RUNE_TRIGRAM_DIGITS: Record<SummonRuneTrigram, number> = {
  qian: 1,
  kun: 2,
  zhen: 3,
  xun: 4,
  gen: 5,
  dui: 6,
  kan: 7,
  li: 8,
  neutral: 9,
};

/** Wash material and its current WEGO shop price. The server inventory handles deducting materials. */
export const SUMMON_RUNE_WASH_ITEM_ID = "summon_rune_wash_stone" as const;
export const SUMMON_RUNE_WASH_PRICE = 5_000;

export interface SummonRune {
  element: SummonRuneElement;
  trigram: SummonRuneTrigram;
}

export interface SummonRuneState {
  /** Fixed six slots: 0..2 are the top row, 3..5 the bottom row. */
  slots: Array<SummonRune | null>;
  /** Server-side wash preview; each summon keeps only one candidate set at a time. */
  pending?: {
    /** Server input is validated at runtime as 0, 1 or 2; this stays a number so it can take HTTP query values. */
    column: number;
    candidates: SummonRune[];
  };
}

export interface SummonRunePanelBonuses {
  hp: number;
  attack: number;
  defense: number;
  spirit: number;
  speed: number;
}

export interface SummonRuneAttributePoints {
  constitution: number;
  strength: number;
  magic: number;
  endurance: number;
  agility: number;
}

export type SummonRuneElementEffect =
  | {
      element: "metal";
      physicalCriticalChanceBps: number;
    }
  | {
      element: "wood";
      directDamageBy: "hp";
      directDamageDivisor: number;
      directDamageFlat: number;
    }
  | {
      element: "water";
      directDamageBy: "speed";
      directDamageDivisor: number;
      directDamageFlat: number;
    }
  | {
      element: "fire";
      magicDefenseIgnoreChanceBps: number;
      magicDefenseIgnoreBps: number;
    }
  | {
      element: "earth";
      killHealChanceBps: number;
      killHealMultiplierBps: number;
      killHealCapPerLevel: number;
    };

export interface SummonRuneBaguaEffect {
  trigram: SummonRuneTrigram;
  digit: number;
  count: 4 | 5 | 6;
  damageBonusFlat: number;
  reductionBps: number;
}

export interface SummonRuneEffects {
  attributePoints: SummonRuneAttributePoints;
  panelBonuses: SummonRunePanelBonuses;
  rowPanelBonuses: [SummonRunePanelBonuses, SummonRunePanelBonuses];
  elementEffect: SummonRuneElementEffect | null;
  bagua: SummonRuneBaguaEffect | null;
}

/**
 * The battle snapshot encodes only the behavior part of runes as numbers, so no object is attached to BaseStats numeric math.
 * elementCode is the element array index plus one; 0 or missing means no six-stone element effect.
 */
export interface SummonRuneBattleCarrier {
  summonRuneElementCode?: number;
  summonRuneBaguaDigit?: number;
  summonRuneBaguaCount?: number;
  summonRuneBaguaDamageBonusFlat?: number;
  summonRuneBaguaReductionBps?: number;
}

/** Packs the panel snapshot into plain numeric fields that BaseStats can carry safely. */
export function encodeSummonRuneEffects(effects: SummonRuneEffects): SummonRuneBattleCarrier {
  const carrier: SummonRuneBattleCarrier = {};
  if (effects.elementEffect !== null) {
    carrier.summonRuneElementCode = SUMMON_RUNE_ELEMENTS.indexOf(effects.elementEffect.element) + 1;
  }
  if (effects.bagua !== null) {
    carrier.summonRuneBaguaDigit = effects.bagua.digit;
    carrier.summonRuneBaguaCount = effects.bagua.count;
    carrier.summonRuneBaguaDamageBonusFlat = effects.bagua.damageBonusFlat;
    carrier.summonRuneBaguaReductionBps = effects.bagua.reductionBps;
  }
  return carrier;
}

/** Restores the minimal effect object the resolver needs from the snapshot's numeric fields. */
export function decodeSummonRuneEffects(carrier: SummonRuneBattleCarrier): SummonRuneEffects | undefined {
  const hasCarrier = carrier.summonRuneElementCode !== undefined
    || carrier.summonRuneBaguaDigit !== undefined
    || carrier.summonRuneBaguaCount !== undefined
    || carrier.summonRuneBaguaDamageBonusFlat !== undefined
    || carrier.summonRuneBaguaReductionBps !== undefined;
  if (!hasCarrier) return undefined;

  const effects = emptySummonRuneEffects();
  const element = carrier.summonRuneElementCode === undefined
    ? undefined
    : SUMMON_RUNE_ELEMENTS[carrier.summonRuneElementCode - 1];
  switch (element) {
    case "metal":
      effects.elementEffect = { element, physicalCriticalChanceBps: 500 };
      break;
    case "wood":
      effects.elementEffect = { element, directDamageBy: "hp", directDamageDivisor: 150, directDamageFlat: 10 };
      break;
    case "water":
      effects.elementEffect = { element, directDamageBy: "speed", directDamageDivisor: 15, directDamageFlat: 10 };
      break;
    case "fire":
      effects.elementEffect = { element, magicDefenseIgnoreChanceBps: 5_000, magicDefenseIgnoreBps: 1_000 };
      break;
    case "earth":
      effects.elementEffect = {
        element,
        killHealChanceBps: 2_500,
        killHealMultiplierBps: 5_000,
        killHealCapPerLevel: 10,
      };
      break;
  }

  const digit = carrier.summonRuneBaguaDigit;
  const count = carrier.summonRuneBaguaCount;
  if (digit !== undefined && count !== undefined && (count === 4 || count === 5 || count === 6)
    && Number.isInteger(digit) && digit >= 1 && digit <= 9) {
    const trigram = SUMMON_RUNE_TRIGRAMS[digit - 1]!;
    effects.bagua = {
      trigram,
      digit,
      count,
      damageBonusFlat: carrier.summonRuneBaguaDamageBonusFlat ?? (count === 6 ? 400 : 210),
      reductionBps: carrier.summonRuneBaguaReductionBps ?? (count === 6 ? 2_500 : 1_000),
    };
  }
  return effects;
}

const ZERO_ATTRIBUTES: SummonRuneAttributePoints = {
  constitution: 0,
  strength: 0,
  magic: 0,
  endurance: 0,
  agility: 0,
};

const ZERO_PANEL_BONUSES: SummonRunePanelBonuses = {
  hp: 0,
  attack: 0,
  defense: 0,
  spirit: 0,
  speed: 0,
};

export function emptySummonRuneEffects(): SummonRuneEffects {
  return {
    attributePoints: { ...ZERO_ATTRIBUTES },
    panelBonuses: { ...ZERO_PANEL_BONUSES },
    rowPanelBonuses: [{ ...ZERO_PANEL_BONUSES }, { ...ZERO_PANEL_BONUSES }],
    elementEffect: null,
    bagua: null,
  };
}

export function emptySummonRuneState(): SummonRuneState {
  return { slots: Array<SummonRune | null>(6).fill(null) };
}

/**
 * Computes WEGO panel values and active effects from a full set of six rune slots.
 *
 * The three-stone panel bonus is a WEGO setting: when a row's three stones share a color and all carry trigrams, gold attack is
 * floor(8 + 4 x average trigram number of the three), giving 12 for three Qian and 40 for three Li; other elements scale the
 * row's cap by the average trigram number relative to the full value, at 80%. Balance stones do not count toward three-stone /
 * six-stone element checks; their element field decides the balance attribute points.
 */
export function getSummonRuneEffects(
  slots?: readonly (SummonRune | null)[],
): SummonRuneEffects {
  const effects = emptySummonRuneEffects();
  const normalized = Array.from({ length: 6 }, (_unused, index) => slots?.[index] ?? null);

  for (const rune of normalized) {
    if (rune?.trigram !== "neutral") continue;
    switch (rune.element) {
      case "metal":
        effects.attributePoints.strength += 4;
        break;
      case "wood":
        effects.attributePoints.constitution += 5;
        break;
      case "water":
        effects.attributePoints.agility += 3;
        break;
      case "fire":
        effects.attributePoints.magic += 3;
        break;
      case "earth":
        effects.attributePoints.endurance += 4;
        break;
    }
  }

  const panelMaximum: Record<SummonRuneElement, keyof SummonRunePanelBonuses> = {
    metal: "attack",
    wood: "hp",
    water: "speed",
    fire: "spirit",
    earth: "defense",
  };
  const panelLimit: Record<SummonRuneElement, number> = {
    metal: 40,
    wood: 100,
    water: 20,
    fire: 20,
    earth: 30,
  };
  for (const start of [0, 3]) {
    const row = normalized.slice(start, start + 3);
    if (row.length !== 3 || row.some((rune) => rune === null || rune.trigram === "neutral")) continue;
    const element = row[0]!.element;
    if (row.some((rune) => rune!.element !== element)) continue;
    const averageDigit = row.reduce((sum, rune) => sum + SUMMON_RUNE_TRIGRAM_DIGITS[rune!.trigram], 0) / 3;
    const key = panelMaximum[element];
    const bonus = element === "metal"
      ? Math.floor(8 + 4 * averageDigit)
      : Math.floor(panelLimit[element] * averageDigit / 8);
    effects.rowPanelBonuses[start === 0 ? 0 : 1][key] = bonus;
    effects.panelBonuses[key] += bonus;
  }

  const allSameElement = normalized.every((rune) => rune !== null
    && rune.trigram !== "neutral" && rune.element === normalized[0]?.element);
  if (allSameElement) {
    const element = normalized[0]!.element;
    switch (element) {
      case "metal":
        effects.elementEffect = { element, physicalCriticalChanceBps: 500 };
        break;
      case "wood":
        effects.elementEffect = { element, directDamageBy: "hp", directDamageDivisor: 150, directDamageFlat: 10 };
        break;
      case "water":
        effects.elementEffect = { element, directDamageBy: "speed", directDamageDivisor: 15, directDamageFlat: 10 };
        break;
      case "fire":
        effects.elementEffect = { element, magicDefenseIgnoreChanceBps: 5_000, magicDefenseIgnoreBps: 1_000 };
        break;
      case "earth":
        effects.elementEffect = {
          element,
          killHealChanceBps: 2_500,
          killHealMultiplierBps: 5_000,
          killHealCapPerLevel: 10,
        };
        break;
    }
  }

  const trigramCounts = new Map<SummonRuneTrigram, number>();
  for (const rune of normalized) {
    if (rune === null) continue;
    trigramCounts.set(rune.trigram, (trigramCounts.get(rune.trigram) ?? 0) + 1);
  }
  const matching = [...trigramCounts.entries()]
    .filter((entry): entry is [SummonRuneTrigram, 4 | 5 | 6] => entry[1] >= 4)
    .sort((left, right) => right[1] - left[1]);
  const matchingTrigram = matching[0];
  if (matchingTrigram !== undefined) {
    const [trigram, count] = matchingTrigram;
    effects.bagua = {
      trigram,
      digit: SUMMON_RUNE_TRIGRAM_DIGITS[trigram],
      count,
      damageBonusFlat: count === 6 ? 400 : 210,
      reductionBps: count === 6 ? 2_500 : 1_000,
    };
  }

  return effects;
}

/** Rolls a candidate set using the contract odds: 2/3/4/5 candidates at 30/30/20/20%. */
export function rollSummonRuneCandidates(source: Uint32Source): SummonRune[] {
  const roll = drawUniformInt(source, 10_000);
  const count = roll < 3_000 ? 2 : roll < 6_000 ? 3 : roll < 8_000 ? 4 : 5;
  return Array.from({ length: count }, () => ({
    element: SUMMON_RUNE_ELEMENTS[drawUniformInt(source, SUMMON_RUNE_ELEMENTS.length)]!,
    trigram: SUMMON_RUNE_TRIGRAMS[drawUniformInt(source, SUMMON_RUNE_TRIGRAMS.length)]!,
  }));
}

/**
 * Pure function that confirms a wash choice. Two distinct candidates are written, by ascending index, into the top and bottom
 * slots of the current column; the caller clears pending after confirmation.
 */
export function selectSummonRunes(
  state: SummonRuneState,
  candidateIndexes: number[],
): Array<SummonRune | null>;
export function selectSummonRunes(
  state: SummonRuneState,
  candidateIndexes: unknown,
): Array<SummonRune | null>;
export function selectSummonRunes(
  state: SummonRuneState,
  candidateIndexes: unknown,
): Array<SummonRune | null> {
  if (state.slots.length !== 6) throw new PlayerError("召唤兽符石必须固定为六个位置。");
  const pending = state.pending;
  if (pending === undefined) throw new PlayerError("当前没有待确认的符石洗炼候选。");
  if (!Number.isInteger(pending.column) || pending.column < 0 || pending.column > 2) {
    throw new Error("符石洗炼列无效。");
  }
  if (!Array.isArray(candidateIndexes) || candidateIndexes.length !== 2) {
    throw new PlayerError("符石洗炼必须选择两枚不同候选，同时替换当前列的上、下槽。");
  }
  const candidates = candidateIndexes as unknown[];
  if (new Set(candidates).size !== candidates.length) {
    throw new PlayerError("符石候选不能重复。");
  }
  for (const rawIndex of candidates) {
    const index = rawIndex as number;
    if (!Number.isInteger(index) || index < 0 || index >= pending.candidates.length) {
      throw new Error("符石候选索引无效。");
    }
  }
  const selected = (candidates as number[]).slice().sort((left, right) => left - right);
  const slots = state.slots.map((rune) => rune ? { ...rune } : null);
  slots[pending.column] = { ...pending.candidates[selected[0]!]! };
  slots[pending.column + 3] = { ...pending.candidates[selected[1]!]! };
  return slots;
}

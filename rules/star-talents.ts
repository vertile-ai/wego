import rawStarTalentData from "./star-talents-data.json";
import { getSect, getSectPath, sectList, type SectId } from "./sects";
import type { AttributeId } from "./build";
import type { BaseStats, UnitState } from "./types";

export const STAR_TALENT_MAX_RESONANCE_LEVEL = 8;
export const STAR_TALENT_PAGE_QIONG_JADE_COST = 50;
export const STAR_TALENT_ATTRIBUTE_IDS = [
  // Native TALENT_ATTR offers only five choices: vitality, strength, intellect, guard, agility;
  // fortune is a separate WEGO stat and not a native star resonance stat.
  "vitality", "strength", "intellect", "guard", "agility",
] as const satisfies readonly AttributeId[];
export type StarTalentAttributeId = typeof STAR_TALENT_ATTRIBUTE_IDS[number];

export interface StarTalentState {
  /** Star points available to spend now; earned from dailies or point exchange, with no holding cap. */
  availablePoints: number;
  /** Stable native:sect:school:layer:slot keys; the native talentId, which changes with the level page, is not stored directly. */
  learnedNodeIds: string[];
  /** Currently active WEGO school id; for old saves without it, derived from the character's current school. */
  activePathId?: string;
  /** Sect pages this character has unlocked; the default page is free, extra pages are unlocked with Qiongyu. */
  unlockedPathIds: string[];
  resonanceByPath: Record<string, number>;
  attributeChoicesByPath: Record<string, StarTalentAttributeId>;
}

export interface StarTalentSourceParams {
  magicId: number;
  addCannotUseTips: number;
  effects: unknown[];
  relatedSkills: unknown[];
}

export interface StarTalentDefinition {
  nodeId: string;
  sourceTalentId: number;
  sourceSkillId: number;
  name: string;
  title: string;
  brief: string;
  description: string;
  /** For player display only; known buffreplace expanded from the offline 01220.DATA literal table. */
  displayDescription: string;
  description2: string;
  description3: string;
  sourceParams: StarTalentSourceParams;
  pageId: number;
  nativeMenpaiId: number;
  pathName: string;
  sourceBlockId: number;
  floor: number;
  slot: number;
  learnLevel: number;
  maxGrade: number;
  type: number;
  pointCost: number;
  qiongJadeCost: number;
  empty: boolean;
}

export interface StarTalentPage {
  pageId: number;
  nativeMenpaiId: number;
  pathName: string;
  tier: string;
  minLevel: number;
  maxLevel: number;
  sourcePathSkillId: number;
  talentType: number;
  commonName: string;
  description: string;
  blocks: StarTalentBlock[];
}

export interface StarTalentBlock {
  sourceBlockId: number;
  floor: number;
  learnLevel: number;
  maxGrade: number;
  type: number;
  pointCost: number;
  qiongJadeCost: number;
  sourceTalentIds: number[];
  nodes: StarTalentDefinition[];
}

export interface StarTalentPathSummary {
  nativeMenpaiId: number;
  pathName: string;
  pageIds: number[];
  supportedByWego: boolean;
  wegoSectId?: SectId;
  wegoPathId?: string;
}

export interface StarTalentResonanceDefinition {
  level: number;
  attribute: number;
  totalAttribute: number;
  pointCost: number;
  qiongJadeCost: number;
}

/**
 * Resonance levels 5 and 8 take two tiers of panel effects from the native talentId of block 10.
 * Values come from lEffect of offline TALENT_SKILL 9900 to 9911 (reference client data): levels 5 to 7 use tier 0,
 * level 8 uses tier 1; levels 1 to 4 only have cumulative five-stat points and do not enable these special values.
 */
export const STAR_TALENT_RESONANCE_EFFECTS = {
  9900: { stat: "physicalAttack", values: [25, 50] },
  9901: { stat: "physicalDefense", values: [25, 50] },
  9902: { stat: "maxHp", values: [150, 300] },
  9903: { stat: "spiritualPower", values: [25, 50] },
  9904: { stat: "speed", values: [25, 50] },
  9905: { stat: "physicalCriticalChanceBps", values: [200, 400] },
  9906: { stat: "magicCriticalChanceBps", values: [200, 400] },
  9907: { stat: "berserkChanceBps", values: [200, 400] },
  9908: { stat: "sealHitBps", values: [100, 200] },
  9909: { stat: "sealResistanceBps", values: [100, 200] },
  9910: { stat: "magicDefense", values: [50, 100] },
  // The 9911 text is "seal hit chance received is reduced", an incoming
  // resistance input on the target taking a seal; it keeps its native effectId separate from 9909's panel seal resistance, and both resolve into
  // sealResistanceBps, the authoritative target-side input.
  9911: { stat: "sealResistanceBps", values: [1_000, 2_000] },
} as const satisfies Record<number, { stat: keyof BaseStats; values: readonly [number, number] }>;

export type StarTalentResonanceEffectId = keyof typeof STAR_TALENT_RESONANCE_EFFECTS;

export interface StarTalentResonanceLoadout {
  starTalentResonanceEffectId?: StarTalentResonanceEffectId;
  starTalentResonanceLevel: number;
}

interface RawNode {
  nodeId: string;
  slot: number;
  sourceTalentId: number;
  sourceSkillId: number;
  empty: boolean;
  name: string;
  title: string;
  brief: string;
  description: string;
  displayDescription: string;
  description2: string;
  description3: string;
  sourceParams: StarTalentSourceParams;
}

interface RawBlock {
  sourceBlockId: number;
  floor: number;
  learnLevel: number;
  maxGrade: number;
  type: number;
  pointCost: number;
  qiongJadeCost: number;
  sourceTalentIds: number[];
  nodes: RawNode[];
}

interface RawPage {
  pageId: number;
  nativeMenpaiId: number;
  pathName: string;
  tier: string;
  minLevel: number;
  maxLevel: number;
  sourcePathSkillId: number;
  talentType: number;
  commonName: string;
  description: string;
  blocks: RawBlock[];
}

interface RawData {
  resonance: StarTalentResonanceDefinition[];
  paths: Array<Omit<StarTalentPathSummary, "supportedByWego" | "wegoSectId" | "wegoPathId">>;
  pages: RawPage[];
}

export const STAR_TALENT_DATA = rawStarTalentData as RawData;

/**
 * Nodes changed by WEGO, overriding native names and descriptions by stable node key on all four level pages; native ids and costs stay.
 * WEGO setting: orange light III of the Wuzhuang Qiankun and Jianyi schools becomes "Xiuxin" from Fantasy Westward Journey's Wuzhuang Guan Qijing Bamai; resolution is xiuxinManaCost in star-talent-seal.ts.
 */
const XIUXIN_DESCRIPTION = "愤怒不足时使用特技（涅槃重生除外），改为消耗所需愤怒×20点魔法，每场战斗限一次";
const PROJECT_NODE_OVERRIDES: Record<string, Pick<RawNode, "name" | "title" | "description" | "displayDescription">> = {
  "native:8:乾坤:3:2": { name: "修心", title: "五庄修心", description: XIUXIN_DESCRIPTION, displayDescription: XIUXIN_DESCRIPTION },
  "native:8:剑意:3:2": { name: "修心", title: "五庄修心", description: XIUXIN_DESCRIPTION, displayDescription: XIUXIN_DESCRIPTION },
};

const pages = STAR_TALENT_DATA.pages.map(page => ({
  ...page,
  blocks: page.blocks.map(block => ({
    ...block,
    nodes: block.nodes.map(node => ({
      ...node,
      ...PROJECT_NODE_OVERRIDES[node.nodeId],
      pageId: page.pageId,
      nativeMenpaiId: page.nativeMenpaiId,
      pathName: page.pathName,
      sourceBlockId: block.sourceBlockId,
      floor: block.floor,
      learnLevel: block.learnLevel,
      maxGrade: block.maxGrade,
      type: block.type,
      pointCost: block.pointCost,
      qiongJadeCost: block.qiongJadeCost,
    })),
  })),
}));

const definitions = pages.flatMap(page => page.blocks.flatMap(block => block.nodes));
const definitionsByNodeId = new Map<string, StarTalentDefinition[]>();
for (const node of definitions) {
  const entries = definitionsByNodeId.get(node.nodeId) ?? [];
  entries.push(node as StarTalentDefinition);
  definitionsByNodeId.set(node.nodeId, entries);
}

// Reviewed cross-tier aliases. Never dispatch by localized name or tooltip.
const equivalentStarSkills: Readonly<Record<number, number>> = {
  // The 8708 text gives no magnitude; it uses the 20% of the same-named node on the lower level page (WEGO setting).
  8708: 8765,
  8587: 11003, 8589: 11005, 8747: 8763, 8808: 8843, 8822: 11308, 8875: 8891,
  8876: 8892, 8877: 8893, 8879: 8895, 8953: 8969, 8958: 8974, 8961: 8977,
  9110: 9165, 9121: 9100, 9130: 9103, 9148: 9161, 9178: 9194, 9181: 9197,
  9182: 9198, 9184: 11603, 9343: 9359, 9344: 9360, 9350: 9366, 9439: 9455,
  9306: 9339, 9597: 9554, 9834: 9817, 9836: 9818, 9842: 9830, 9847: 12311, 9874: 9807, 9877: 9805, 11018: 11005, 11219: 8763,
  11320: 8891, 11469: 8969, 11472: 8974, 11620: 9161, 11621: 9165, 11622: 9194,
  11623: 9197, 11624: 9198, 11626: 11603, 11822: 9359, 11823: 9360, 11824: 9366,
  11913: 9455, 13020: 13036, 13022: 13038, 13023: 13039, 13024: 13040, 13025: 13041,
  13027: 13042, 13028: 13044, 13029: 13045, 13049: 13036, 13051: 13038, 13052: 13039,
  13053: 13040, 13054: 13041, 13058: 13045, 13059: 13036, 13061: 13039, 13062: 13040,
  13063: 13041, 13064: 13042, 13065: 13044, 13060: 13038, 13066: 13045, 13070: 13034, 13071: 13035, 8819: 8892, 9314: 9368, 11017: 11003, 11475: 8977,
};

export function starEffectSkillId(id: number): number {
  return equivalentStarSkills[id] ?? id;
}

// The original handlers use the 0–99 and 100–119 talent IDs. Other pages
// can reuse a handler only for the same school, path and effect.
const pageLevels = new Map(pages.map(page => [page.pageId, page.minLevel]));
const effectNodes = new Map<number, StarTalentDefinition>();
const effectKey = (node: StarTalentDefinition, skill = node.sourceSkillId) =>
  `${node.nativeMenpaiId}:${node.pathName}:${skill}`;
const baseNodes = new Map<string, StarTalentDefinition>();
for (const min of [0, 100]) {
  for (const page of pages.filter(page => page.minLevel === min)) {
    for (const block of page.blocks) {
      for (const node of block.nodes) {
        if (!node.empty && node.floor < 9) baseNodes.set(effectKey(node), node);
      }
    }
  }
}
for (const node of definitions) {
  if (node.empty || node.floor >= 9) continue;
  const base = baseNodes.get(effectKey(node, starEffectSkillId(node.sourceSkillId))) ?? baseNodes.get(effectKey(node));
  if (!base || base.sourceTalentId === node.sourceTalentId) continue;
  if (node.pageId === 1144 || node.pageId === 1148 || pageLevels.get(node.pageId)! >= 120) {
    effectNodes.set(node.sourceTalentId, base);
  }
}

export function starTalentEffectId(id: number): number {
  return effectNodes.get(id)?.sourceTalentId ?? id;
}

export function indexStarRules<T extends { nativeTalentId: number; nativeSkillId: number; pageId: number; name: string }>(
  rules: readonly T[],
): Map<number, T[]> {
  const index = new Map<number, T[]>();
  for (const rule of rules) {
    const entries = index.get(rule.nativeTalentId) ?? [];
    entries.push(rule);
    index.set(rule.nativeTalentId, entries);
  }
  for (const node of definitions) {
    const base = effectNodes.get(node.sourceTalentId);
    if (!base || index.has(node.sourceTalentId)) continue;
    const inherited = index.get(base.sourceTalentId)?.filter(rule => rule.pageId === base.pageId);
    if (!inherited?.length) continue;
    const tier = pageLevels.get(node.pageId)!;
    index.set(node.sourceTalentId, inherited.map(rule => ({
      ...rule, nativeTalentId: node.sourceTalentId, nativeSkillId: node.sourceSkillId,
      name: node.name, pageId: node.pageId,
      ...("tier" in rule && { tier: tier === 150 ? "150+" : tier === 120 ? "120-149" : "0-99" }),
    })));
  }
  return index;
}

function currentWegoPaths(): Array<{ sectId: SectId; pathId: string; pathName: string }> {
  return sectList.flatMap(sect => sect.paths.map(path => ({ sectId: sect.id, pathId: path.id, pathName: path.name })));
}

function nativePathForWego(sectId: string, pathId: string): { nativeMenpaiId: number; pathName: string } | undefined {
  const path = getSectPath(sectId, pathId);
  if (!path) return undefined;
  const matches = STAR_TALENT_DATA.paths.filter(candidate => candidate.pathName === path.name);
  if (matches.length !== 1) return undefined;
  return { nativeMenpaiId: matches[0]!.nativeMenpaiId, pathName: path.name };
}

function pathKey(nativeMenpaiId: number, pathName: string): string {
  return `native:${nativeMenpaiId}:${pathName}`;
}

function pathKeyForWego(sectId: string, pathId: string): string | undefined {
  const native = nativePathForWego(sectId, pathId);
  return native ? pathKey(native.nativeMenpaiId, native.pathName) : undefined;
}

export function emptyStarTalentState(activePathId?: string): StarTalentState {
  return {
    availablePoints: 0,
    learnedNodeIds: [],
    unlockedPathIds: activePathId ? [activePathId] : [],
    ...(activePathId === undefined ? {} : { activePathId }),
    resonanceByPath: {},
    attributeChoicesByPath: {},
  };
}

export function normalizeStarTalentState(value: unknown, defaultPathId?: string): StarTalentState {
  const candidate = value && typeof value === "object" ? value as Partial<StarTalentState> : {};
  const availablePoints = typeof candidate.availablePoints === "number"
    && Number.isSafeInteger(candidate.availablePoints) && candidate.availablePoints >= 0
    ? candidate.availablePoints : 0;
  const learnedNodeIds = Array.isArray(candidate.learnedNodeIds)
    ? [...new Set(candidate.learnedNodeIds.filter((id): id is string => typeof id === "string" && id.length > 0))]
    : [];
  const resonanceByPath: Record<string, number> = {};
  for (const [key, level] of Object.entries(candidate.resonanceByPath ?? {})) {
    if (Number.isSafeInteger(level) && level >= 0 && level <= STAR_TALENT_MAX_RESONANCE_LEVEL) resonanceByPath[key] = level;
  }
  const attributeChoicesByPath: Record<string, StarTalentAttributeId> = {};
  for (const [key, attribute] of Object.entries(candidate.attributeChoicesByPath ?? {})) {
    if (isStarTalentAttributeId(attribute)) attributeChoicesByPath[key] = attribute;
  }
  const activePathId = typeof candidate.activePathId === "string" && candidate.activePathId.length > 0
    ? candidate.activePathId : defaultPathId;
  const unlockedPathIds = [...new Set([
    ...(Array.isArray(candidate.unlockedPathIds) ? candidate.unlockedPathIds : [activePathId]),
    defaultPathId,
  ].filter((id): id is string => typeof id === "string" && id.length > 0))];
  return {
    availablePoints,
    learnedNodeIds,
    unlockedPathIds,
    ...(activePathId === undefined ? {} : { activePathId }),
    resonanceByPath,
    attributeChoicesByPath,
  };
}

export function isStarTalentAttributeId(value: unknown): value is StarTalentAttributeId {
  return typeof value === "string" && STAR_TALENT_ATTRIBUTE_IDS.includes(value as StarTalentAttributeId);
}

export function starTalentPathSummaries(): StarTalentPathSummary[] {
  const wegoPaths = currentWegoPaths();
  return STAR_TALENT_DATA.paths.map(path => {
    const match = wegoPaths.find(candidate => candidate.pathName === path.pathName);
    return {
      ...path,
      supportedByWego: match !== undefined,
      ...(match === undefined ? {} : { wegoSectId: match.sectId, wegoPathId: match.pathId }),
    };
  });
}

export function starTalentResonanceCatalog(): StarTalentResonanceDefinition[] {
  return STAR_TALENT_DATA.resonance.map(entry => ({ ...entry }));
}

export function starTalentResonanceEffectValue(effectId: number | undefined, level: number | undefined): number {
  if (effectId === undefined || level === undefined || level < 5) return 0;
  const effect = STAR_TALENT_RESONANCE_EFFECTS[effectId as StarTalentResonanceEffectId];
  if (effect === undefined) return 0;
  return effect.values[level >= STAR_TALENT_MAX_RESONANCE_LEVEL ? 1 : 0];
}

/** Returns the native special stat chosen in block 10 for the current sect/school; does not require level 130. */
export function starTalentResonanceLoadoutFor(
  sectId: string,
  currentPathId: string,
  level: number,
  state: StarTalentState,
): StarTalentResonanceLoadout {
  const pathId = starTalentPathIdForState(sectId, currentPathId, state);
  const resonanceLevel = state.resonanceByPath[pathId] ?? 0;
  const page = starTalentPageFor(sectId, pathId, level);
  const awakeningBlock = page?.blocks.find(block => block.sourceBlockId === 10);
  const effectId = awakeningBlock?.nodes.find(node => !node.empty)?.sourceTalentId;
  return {
    ...(effectId !== undefined && effectId in STAR_TALENT_RESONANCE_EFFECTS
      ? { starTalentResonanceEffectId: effectId as StarTalentResonanceEffectId }
      : {}),
    starTalentResonanceLevel: resonanceLevel,
  };
}

/** Converts resonance special effects into battle-entry panel increments; 9911 uses the target-side seal resistance input. */
export function starTalentResonanceStats(
  effectId: number | undefined,
  level: number | undefined,
): Partial<BaseStats> {
  if (effectId === undefined || level === undefined || level < 5) return {};
  const effect = STAR_TALENT_RESONANCE_EFFECTS[effectId as StarTalentResonanceEffectId];
  if (effect === undefined) return {};
  const value = starTalentResonanceEffectValue(effectId, level);
  if (value === 0) return {};
  // Spirit power keeps its shared meaning from character growth: it counts toward both spell attack and spell defense, with no second conversion after entry.
  return effect.stat === "spiritualPower"
    ? { spiritualPower: value, magicAttack: value, magicDefense: value }
    : { [effect.stat]: value };
}

/**
 * Shows the native description of the block 10 awakening node as the description for the current resonance level.
 * Levels 1 to 4 only have cumulative five-stat values and do not show these level 5/8 special descriptions.
 * In native descriptions, {value} for percentage fields uses basis points / 100; other stats keep the raw value.
 */
export function starTalentResonanceEffectDescription(
  effectId: number | undefined,
  level: number | undefined,
  description: string | undefined,
): string | undefined {
  if (effectId === undefined || level === undefined || level < 5 || !description) return undefined;
  const effect = STAR_TALENT_RESONANCE_EFFECTS[effectId as StarTalentResonanceEffectId];
  if (effect === undefined) return undefined;
  const value = starTalentResonanceEffectValue(effectId, level);
  if (value === 0) return undefined;
  const displayValue = effect.stat.endsWith("Bps") ? value / 100 : value;
  return description.replaceAll("{value}", effect.stat.endsWith("Bps") ? `${displayValue}%` : String(displayValue));
}

export function starTalentPageFor(sectId: string, pathId: string, level: number): StarTalentPage | undefined {
  const native = nativePathForWego(sectId, pathId);
  if (!native) return undefined;
  const candidates = pages.filter(page => page.nativeMenpaiId === native.nativeMenpaiId && page.pathName === native.pathName);
  return candidates.find(page => level >= page.minLevel && level <= page.maxLevel) ?? candidates.at(-1);
}

export function starTalentPagesFor(sectId: string, pathId: string): StarTalentPage[] {
  const native = nativePathForWego(sectId, pathId);
  if (!native) return [];
  return pages.filter(page => page.nativeMenpaiId === native.nativeMenpaiId && page.pathName === native.pathName);
}

export function starTalentDefinitionByNativeTalentId(nativeTalentId: number, pageId?: number): StarTalentDefinition | undefined {
  const matches = definitions.filter(node => node.sourceTalentId === nativeTalentId && !node.empty);
  return (pageId === undefined ? matches[0] : matches.find(node => node.pageId === pageId)) as StarTalentDefinition | undefined;
}

export function starTalentDefinitionsByNativeTalentId(nativeTalentId: number): StarTalentDefinition[] {
  return definitions.filter(node => node.sourceTalentId === nativeTalentId && !node.empty) as StarTalentDefinition[];
}

/** Looks up nodes by the native linked skill; the same skill may have several definitions on different level pages. */
export function starTalentDefinitionsByNativeSkillId(nativeSkillId: number, pageId?: number): StarTalentDefinition[] {
  return definitions.filter(node => node.sourceSkillId === nativeSkillId
    && !node.empty
    && (pageId === undefined || node.pageId === pageId)) as StarTalentDefinition[];
}

export function starTalentDefinitionByNodeId(nodeId: string, pageId?: number): StarTalentDefinition | undefined {
  const matches = definitionsByNodeId.get(nodeId) ?? [];
  return pageId === undefined ? matches[0] : matches.find(node => node.pageId === pageId);
}

/** Returns the node definition for the native talentId of the current battle page, keeping native skill parameters. */
export function nativeStarTalentDefinition(talentId: number, pageId?: number): StarTalentDefinition | undefined {
  return starTalentDefinitionByNativeTalentId(talentId, pageId);
}

export function starTalentNodeFor(sectId: string, pathId: string, level: number, nodeId: string): StarTalentDefinition | undefined {
  const page = starTalentPageFor(sectId, pathId, level);
  const node = page?.blocks.flatMap(block => block.nodes).find(candidate => candidate.nodeId === nodeId);
  return node as StarTalentDefinition | undefined;
}

export function starTalentPathKeyFor(sectId: string, pathId: string): string | undefined {
  return pathKeyForWego(sectId, pathId);
}

export function starTalentPathIdForState(
  sectId: string,
  currentPathId: string,
  state: StarTalentState,
): string {
  if (state.activePathId && getSectPath(sectId, state.activePathId) && pathKeyForWego(sectId, state.activePathId)) {
    return state.activePathId;
  }
  return currentPathId;
}

/** Node of a school's first layer (star power); all level pages share the same node key, native cost zero. */
export function starTalentFirstNodeId(sectId: string, pathId: string): string | undefined {
  const block = starTalentPagesFor(sectId, pathId)[0]?.blocks.find(candidate => candidate.floor === 0);
  return block?.nodes.find(node => !node.empty)?.nodeId;
}

/** After joining a sect or switching school, the first layer of the active school is learned automatically, costing no star points or Qiongyu. */
export function withFirstStarTalentLearned(state: StarTalentState, sectId: string, currentPathId: string): StarTalentState {
  const nodeId = sectId ? starTalentFirstNodeId(sectId, starTalentPathIdForState(sectId, currentPathId, state)) : undefined;
  if (nodeId === undefined || state.learnedNodeIds.includes(nodeId)) return state;
  return { ...state, learnedNodeIds: [...state.learnedNodeIds, nodeId] };
}

export function starTalentLoadoutFor(
  sectId: string,
  currentPathId: string,
  level: number,
  state: StarTalentState,
): { pageId?: number; talentIds: number[]; pathId: string } {
  const pathId = starTalentPathIdForState(sectId, currentPathId, state);
  const page = starTalentPageFor(sectId, pathId, level);
  if (!page) return { talentIds: [], pathId };
  const learned = new Set(state.learnedNodeIds);
  return {
    pageId: page.pageId,
    talentIds: page.blocks.flatMap(block => block.nodes)
      .filter(node => !node.empty && learned.has(node.nodeId))
      .map(node => node.sourceTalentId),
    pathId,
  };
}

/** Skill energy cost rewritten by star talents; undefined when not rewritten. Xuanhu level 150 orange light II makes Zhiyu need 8 energy; Guanxing brown crystal makes Chenguang Dunyun need 10. */
export function starTalentEnergyCost(abilityId: string, talentIds: readonly number[] | undefined): number | undefined {
  if (abilityId === "sect_guigu_stargazing_morning_shield") {
    return talentIds?.some(id => nativeStarTalentDefinition(id)?.sourceSkillId === 9816) ? 10 : undefined;
  }
  // Qiankun Biyou III (page 100): removes the energy requirement of Riyue Tonghui.
  if (abilityId === "sect_zhenyuan_wuzhuang_heavenly_seal_sun_moon_harmony") {
    return talentIds?.some(id => nativeStarTalentDefinition(id)?.sourceSkillId === 11725) ? 0 : undefined;
  }
  if (abilityId !== "sect_wuliang_recovery_spring_dew") return undefined;
  return talentIds?.some(id => nativeStarTalentDefinition(id)?.sourceSkillId === 11120) ? 8 : undefined;
}

export function starTalentAttributeContributionFor(
  sectId: string,
  currentPathId: string,
  state: StarTalentState,
  characterLevel: number,
): Partial<Record<AttributeId, number>> {
  const { pathId, talentIds } = starTalentLoadoutFor(sectId, currentPathId, characterLevel, state);
  const result: Partial<Record<AttributeId, number>> = {};
  // Chanxin level 150 Chixiao III: -20 to each of the five stats.
  if (talentIds.some(id => nativeStarTalentDefinition(id)?.sourceSkillId === 8631)) {
    for (const id of STAR_TALENT_ATTRIBUTE_IDS) result[id] = -20;
  }
  const level = state.resonanceByPath[pathId] ?? 0;
  const attribute = state.attributeChoicesByPath[pathId];
  const definition = level > 0 && attribute ? STAR_TALENT_DATA.resonance.find(entry => entry.level === level) : undefined;
  if (definition && attribute) result[attribute] = (result[attribute] ?? 0) + definition.totalAttribute;
  return result;
}

export function starTalentNodeCountInBlock(block: StarTalentBlock, state: StarTalentState): number {
  return block.nodes.filter(node => !node.empty && state.learnedNodeIds.includes(node.nodeId)).length;
}

export function starTalentBlockMaximum(block: StarTalentBlock): number {
  const available = block.nodes.filter(node => !node.empty).length;
  // The current maintained table keeps one choice per layer; the old panel's "second on the same layer" text
  // does not apply to this star talent data, so old module rules must not carry into the current TALENT_BLOCK.
  return Math.min(1, available);
}

export function starTalentBlockHasLearned(block: StarTalentBlock, state: StarTalentState): boolean {
  return starTalentNodeCountInBlock(block, state) > 0;
}

/**
 * A normal node requires the previous normal layer; standalone star bursts are not on the main route.
 * Candidate nodes are still checked against the chosen slot of the previous normal layer, not just whether that layer was learned.
 */
export function starTalentPreviousBlockFor(
  blocks: readonly StarTalentBlock[], block: StarTalentBlock,
): StarTalentBlock | undefined {
  return blocks.filter(candidate => candidate.type !== 2 && candidate.floor < block.floor).at(-1);
}

export function starTalentPreviousLearnedNodeFor(
  page: StarTalentPage,
  block: StarTalentBlock,
  state: StarTalentState,
): StarTalentDefinition | undefined {
  if (block.floor <= 0) return undefined;
  const previousBlock = starTalentPreviousBlockFor(page.blocks, block);
  if (!previousBlock) return undefined;
  // The native state has only one m_iLastLearnPos. If a save holds old invalid duplicates, read by the most recent
  // learning order, so several nodes are not merged into "any one of them connects".
  for (let index = state.learnedNodeIds.length - 1; index >= 0; index -= 1) {
    const learnedNodeId = state.learnedNodeIds[index];
    const node = previousBlock.nodes.find(candidate => !candidate.empty && candidate.nodeId === learnedNodeId);
    if (node) return node;
  }
  return undefined;
}

/** A single point handles fork/merge; between three slots, adjacent branches and the special layer cross-branch rule are kept. */
export function starTalentSlotsConnected(
  previous: StarTalentBlock, next: StarTalentBlock, fromSlot: number, toSlot: number,
): boolean {
  if (previous.type === 2 || next.type === 2) return false;
  if (previous.nodes.filter(node => !node.empty).length === 1
    || next.nodes.filter(node => !node.empty).length === 1) return true;
  return next.floor === 3 || next.floor === 9 || Math.abs(fromSlot - toSlot) <= 1;
}

export function starTalentPrerequisiteSatisfied(
  page: StarTalentPage,
  block: StarTalentBlock,
  state: StarTalentState,
  node?: StarTalentDefinition,
): boolean {
  if (block.floor <= 0 || block.type === 2) return true;
  const previous = starTalentPreviousLearnedNodeFor(page, block, state);
  // Native IsLineTalent returns false directly when m_iLastLearnPos == -1.
  if (!previous) return false;
  if (!node) {
    return block.nodes.some(candidate => !candidate.empty
      && starTalentPrerequisiteSatisfied(page, block, state, candidate));
  }
  const previousBlock = starTalentPreviousBlockFor(page.blocks, block)!;
  return starTalentSlotsConnected(previousBlock, block, previous.slot, node.slot);
}

export function allUnlockedStarTalentsLearned(page: StarTalentPage, level: number, state: StarTalentState): boolean {
  return page.blocks
    .filter(block => block.learnLevel <= level && block.nodes.some(node => !node.empty))
    .every(block => starTalentBlockHasLearned(block, state));
}

export function starTalentRefundForPath(
  state: StarTalentState,
  sectId: string,
  pathId: string,
  level: number,
): { pointCount: number; qiongJadeCount: number } {
  const nativePathKey = starTalentPathKeyFor(sectId, pathId);
  const prefix = nativePathKey === undefined ? "native:invalid:" : `${nativePathKey}:`;
  const learned = new Set(state.learnedNodeIds.filter(nodeId => nodeId.startsWith(prefix)));
  const page = starTalentPageFor(sectId, pathId, level);
  const currentPageDefinitions = new Map(
    page?.blocks.flatMap(block => block.nodes).map(node => [node.nodeId, node] as const) ?? [],
  );
  let pointCount = 0;
  let qiongJadeCount = 0;
  for (const nodeId of learned) {
    // Native talentId changes with the level page; forgetting must read this layer's cost from the current character level page.
    const node = currentPageDefinitions.get(nodeId);
    if (!node) continue;
    pointCount += node.pointCost;
    qiongJadeCount += node.qiongJadeCost;
  }
  const resonanceLevel = state.resonanceByPath[pathId] ?? 0;
  for (const entry of STAR_TALENT_DATA.resonance) {
    if (entry.level <= resonanceLevel) {
      pointCount += entry.pointCost;
      qiongJadeCount += entry.qiongJadeCost;
    }
  }
  return { pointCount, qiongJadeCount };
}

export function activePathHasLearnedNodes(state: StarTalentState, sectId: string, pathId: string): boolean {
  const nativeKey = pathKeyForWego(sectId, pathId);
  return nativeKey !== undefined && state.learnedNodeIds.some(nodeId => nodeId.startsWith(`${nativeKey}:`));
}

export function characterStarTalentPathCatalog(sectId: string, currentPathId: string, state: StarTalentState, level: number) {
  const sect = getSect(sectId);
  return (sect?.paths ?? []).map(path => {
    const page = starTalentPageFor(sectId, path.id, level);
    const pathKeyValue = pathKeyForWego(sectId, path.id);
    const learnedNodeCount = page && pathKeyValue
      ? page.blocks.flatMap(block => block.nodes).filter(node => !node.empty && state.learnedNodeIds.includes(node.nodeId)).length
      : 0;
    return {
      pathId: path.id,
      name: path.name,
      role: path.role,
      pageId: page?.pageId,
      learnedNodeCount,
      active: starTalentPathIdForState(sectId, currentPathId, state) === path.id,
      learned: activePathHasLearnedNodes(state, sectId, path.id),
      unlocked: state.unlockedPathIds.includes(path.id),
      unlockQiongJadeCost: state.unlockedPathIds.includes(path.id) ? 0 : STAR_TALENT_PAGE_QIONG_JADE_COST,
      supportedByWego: page !== undefined,
    };
  });
}

/** "Non-player target": summons and nascent spirits everywhere, and in monster battles also the character monsters, whose kind is "hero" too. */
export function targetIsNonPlayer(target: Pick<UnitState, "kind" | "playerControlled"> | undefined, isMonsterBattle = false): boolean {
  return target !== undefined && (target.kind !== "hero" || isMonsterBattle && target.playerControlled !== true);
}

import { BEAST_TAMING_CATALOG, type BeastTamingSkillId } from "./beast-taming";
import { SUMMON_SKILL_CATALOG, type SummonSkillId } from "./summon-skill-catalog";

/**
 * Four trait layers of a nascent spirit, unlocked layer by layer by quality around one innate skill book (WEGO setting):
 * blue innate skill book (advanced skill book), purple enhanced skill book, red super skill book, gold exclusive mastery. Enhance and mastery effects and super tier values are WEGO settings.
 */
export type NascentSpiritTraitLayer = "core" | "enhance" | "super" | "mastery";

export const NASCENT_SPIRIT_TRAIT_LAYER_LABELS: Readonly<Record<NascentSpiritTraitLayer, string>> = {
  core: "本命兽诀", enhance: "兽诀强化", super: "超级兽诀", mastery: "专属掌控",
};

/** When an enhance has an existing beast taming effect of the same kind, it reuses that taming skill directly (id `taming:<taming id>`); others are nascent-spirit-only effects (`enhance-<skill book family>`). */
type Enhance = { taming: BeastTamingSkillId } | { name: string; description: string };

const CORE_FAMILIES = {
  critical: {
    enhance: { taming: "precision" },
    superDescription: "物理必杀几率提高 30%，触发必杀时造成 2.5 倍伤害。",
  },
  "magic-critical": {
    enhance: { taming: "magic-heart" },
    superDescription: "法术暴击几率提高 30%，触发时造成 2.5 倍法术伤害。",
  },
  combo: {
    enhance: { taming: "chain" },
    superDescription: "普通攻击追加一次完整攻击的几率提高到 65%。",
  },
  "magic-combo": {
    enhance: { taming: "agility" },
    superDescription: "法术攻击追加一次法术攻击的几率提高到 45%。",
  },
  pursuit: {
    enhance: { taming: "victory" },
    superDescription: "追击造成 150% 普通攻击伤害。",
  },
  counterattack: {
    enhance: { taming: "counter" },
    superDescription: "受到近身物理攻击时反击的几率提高到 40%。",
  },
  "spell-fluctuation": {
    enhance: { taming: "focus" },
    superDescription: "法术伤害的波动上限提高到原结果的 140%。",
  },
  regeneration: {
    enhance: { name: "回春", description: "气血低于一半时，回合开始的再生回血翻倍。" },
    superDescription: "每回合开始时恢复自身等级 × 3 的气血。",
  },
  reflection: {
    enhance: { name: "震岳", description: "反震的伤害结果提高 50%。" },
    superDescription: "受近战物理攻击时反震的几率提高到 40%。",
  },
  meditation: {
    enhance: { name: "澄心", description: "魔法低于一半时，回合结束的冥思回魔翻倍。" },
    superDescription: "每回合结束时恢复自身等级 × 1.5 的魔法。",
  },
  "sneak-attack": {
    enhance: { name: "潜锋", description: "攻击召唤兽时，偷袭的物理伤害结果加成翻倍。" },
    superDescription: "物理伤害结果提高 15%，隐身时再翻倍。",
  },
  perception: {
    enhance: { name: "洞明", description: "攻击隐身或带隐身、隐匿类技能的目标时，感知的伤害结果加成翻倍。" },
    superDescription: "物理命中提高 10%。",
  },
  exorcism: {
    enhance: { name: "破魂", description: "攻击带神佑类复活技能的目标时，同样享受驱鬼的伤害加成。" },
    superDescription: "对鬼魂生物的伤害提高 150%。",
  },
  luck: {
    enhance: { name: "福缘", description: "受到的伤害结果降低 8%。" },
    superDescription: "躲避封印、控制与干扰的几率由 5% 提高到 10%。",
  },
} as const satisfies Record<string, { enhance: Enhance; superDescription: string }>;

export type NascentSpiritCoreFamily = keyof typeof CORE_FAMILIES;

export const NASCENT_SPIRIT_MASTERIES = {
  "soul-sever": { core: "pursuit", name: "断魂", description: "追击伤害提高 30%；追击再击倒目标时，必定再追击一个敌人（每次追击最多一次）。" },
  tide: { core: "spell-fluctuation", name: "潮汐", description: "对气血低于一半的目标，法术波动总是取上限。" },
  "moon-shadow": { core: "counterattack", name: "月影", description: "反击之后有 30% 几率再反击一次。" },
  backwash: { core: "magic-combo", name: "回澜", description: "法术连击的追加一击改为打敌方全体，伤害按 50% 计算。" },
  "frost-sight": { core: "perception", name: "凝霜", description: "法术命中隐身目标时，移除其隐身。" },
  "thousand-blades": { core: "combo", name: "千刃", description: "连击触发后有 30% 几率再连击一次。" },
  "soul-suppress": { core: "exorcism", name: "镇魂", description: "攻击命中敌方后，目标 2 回合内禁复活，鬼魂、神佑等复活不能触发。" },
  "sky-burn": { core: "magic-critical", name: "焚天", description: "法术暴击后，对目标追加一次火系法术伤害，伤害按原法术的 30% 计算。" },
  "blood-feast": { core: "critical", name: "血宴", description: "普通攻击必杀击倒目标后，立刻普通攻击另一个敌人（每次行动最多一次）。" },
  "house-guard": { core: "luck", name: "镇宅", description: "受到近身物理攻击后，有 25% 几率把本次伤害的 50% 反震给攻击者。" },
} as const satisfies Record<string, { core: NascentSpiritCoreFamily; name: string; description: string }>;

export type NascentSpiritMasteryId = keyof typeof NASCENT_SPIRIT_MASTERIES;

/** Ids of the four trait layers: the innate layer is a summon advanced skill book id, other layers carry a layer prefix; battle checks them through the unit's skillIds. */
export function nascentSpiritLayerTraitIds(core: NascentSpiritCoreFamily, mastery?: NascentSpiritMasteryId): string[] {
  const enhance: Enhance = CORE_FAMILIES[core].enhance;
  return [
    `advanced-${core}`,
    "taming" in enhance ? `taming:${enhance.taming}` : `enhance-${core}`,
    `super-${core}`,
    ...(mastery === undefined ? [] : [`mastery-${mastery}`]),
  ];
}

export function nascentSpiritTraitView(traitId: string) {
  if (traitId.startsWith("advanced-")) {
    const skill = SUMMON_SKILL_CATALOG[traitId as SummonSkillId];
    return { id: traitId, layer: "core" as const, name: skill.label, description: skill.description, iconIndex: skill.iconIndex };
  }
  if (traitId.startsWith("taming:")) {
    const taming = BEAST_TAMING_CATALOG.find(entry => entry.id === traitId.slice("taming:".length))!;
    return { id: traitId, layer: "enhance" as const, name: taming.name, description: taming.description, tamingSkillId: taming.id };
  }
  if (traitId.startsWith("enhance-")) {
    const enhance = CORE_FAMILIES[traitId.slice("enhance-".length) as NascentSpiritCoreFamily].enhance as { name: string; description: string };
    return { id: traitId, layer: "enhance" as const, name: enhance.name, description: enhance.description };
  }
  if (traitId.startsWith("super-")) {
    const core = traitId.slice("super-".length) as NascentSpiritCoreFamily;
    const label = SUMMON_SKILL_CATALOG[`advanced-${core}` as SummonSkillId].label.replace(/^高级/, "");
    return { id: traitId, layer: "super" as const, name: `超级${label}`, description: CORE_FAMILIES[core].superDescription };
  }
  const mastery = NASCENT_SPIRIT_MASTERIES[traitId.slice("mastery-".length) as NascentSpiritMasteryId];
  return { id: traitId, layer: "mastery" as const, name: mastery.name, description: mastery.description };
}

/** Traits in the summon skill book catalog (innate) go to the summon record; taming enhances go to beast taming; other layers enter the unit as nascent-spirit-only passives. */
export function splitNascentSpiritTraits(traitIds: readonly string[]) {
  return {
    summonSkillIds: traitIds.filter(id => id.startsWith("advanced-")),
    tamingSkillIds: traitIds.filter(id => id.startsWith("taming:")).map(id => id.slice("taming:".length) as BeastTamingSkillId),
    extraSkillIds: traitIds.filter(id => !id.startsWith("advanced-") && !id.startsWith("taming:")),
  };
}

export function hasNascentMastery(unit: { hasSummonSkill: (id: string) => boolean }, mastery: NascentSpiritMasteryId): boolean {
  return unit.hasSummonSkill(`mastery-${mastery}`);
}

export function hasNascentEnhance(unit: { hasSummonSkill: (id: string) => boolean }, core: NascentSpiritCoreFamily): boolean {
  return unit.hasSummonSkill(`enhance-${core}`);
}

import type { BattleUnit } from "./unit";
import { DRAGON_GUARD_PROTECT_BPS } from "./damage-rules";
import { pointsRatioBps } from "./summon-skills";

/**
 * Soul jade skills of the dragon tripod: ids 6500 to 6526 in reference client data table 04252. A summon wearing a soul jade
 * gets `soul-<slug>` added to skillIds on entry and shares hasSummonSkill with beast skill books. Values the native text does
 * not give are WEGO settings, collected in SOUL_SKILL.
 */
export const SOUL_SKILL_SLUGS: Record<number, string> = {
  6500: "break-magic", 6501: "break-shield", 6502: "fearless", 6503: "instant-strike",
  6504: "instant-spell", 6505: "swan-feather", 6506: "heaven-punish", 6507: "revenge",
  6508: "overawe", 6509: "soul-lock", 6510: "spirit-slash", 6511: "force-break",
  6512: "burning-spirit", 6513: "reverse-scale", 6514: "tile-split", 6515: "stealth-raid",
  6516: "dragon-grudge", 6517: "venom-silence", 6518: "instant-hide", 6519: "echo",
  6520: "dragon-breath", 6521: "dragon-guard", 6522: "silence-spirit", 6523: "sturdy-soul",
  6524: "steal-spirit", 6525: "spell-punish", 6526: "valiant",
};

export type SoulSkillSlug = typeof SOUL_SKILL_SLUGS[keyof typeof SOUL_SKILL_SLUGS];

export function soulSkillId(nativeId: number): string {
  const slug = SOUL_SKILL_SLUGS[nativeId];
  if (slug === undefined) throw new Error(`未知魂技 ${nativeId}。`);
  return `soul-${slug}`;
}

export const SOUL_SKILL = {
  /** break-magic / break-shield: native text gives 35%, 20%, 2 / 3 rounds; the chance scales with strength / intellect points (WEGO setting: full at level x 5). */
  breakChanceBps: 3_500,
  breakDefenseBps: 2_000,
  breakMagicRounds: 2,
  breakShieldRounds: 3,
  /** fearless: up to 20%, or up to 15% while a shield is also present. */
  fearlessMaxBps: 2_000,
  fearlessShieldMaxBps: 1_500,
  /** instant-strike / instant-spell: 80% damage. */
  instantDamageBps: 8_000,
  /** swan-feather (WEGO setting): +20% speed at full agility points; damage reduced by 50%. */
  swanFeatherSpeedBps: 2_000,
  selfDamagePenaltyBps: 5_000,
  /** heaven-punish: 30% chance that non-selected targets gain no rage. */
  heavenPunishChanceBps: 3_000,
  /** 2026 anniversary patch: 10% per pet, up to three. */
  revengePerStackBps: 1_000,
  revengeMaxStacks: 3,
  /** WEGO estimate for the fixed overawe and soul-lock chance. */
  suppressChanceBps: 3_500,
  suppressRounds: 2,
  /** spirit-slash / force-break (WEGO setting): -10% magic attack / attack for 3 rounds, +1 round if the target has already acted. */
  weakenBps: 1_000,
  weakenRounds: 3,
  weakenMaxChanceBps: 3_500,
  spiritSlashThresholdBps: 4_000,
  forceBreakThresholdBps: 1_500,
  burningSpiritAbnormalUnits: 4,
  burningSpiritRestRounds: 2,
  burningSpiritHpCostBps: 7_000,
  reverseScalePerPointBps: 10,
  reverseScaleMaxBps: 5_000,
  tileSplitChanceBps: 3_500,
  tileSplitIgnoreReductionBps: 3_000,
  /** stealth-raid: fixed damage of 35% of attack; own defense and magic defense -10%. */
  stealthRaidAttackBps: 3_500,
  stealthRaidDefensePenaltyBps: 1_000,
  dragonGrudgeDamagePenaltyBps: 5_000,
  /** venom-silence: +15%. */
  venomSilenceBps: 1_500,
  /** instant-hide: stealth for 1 round. */
  instantHideRounds: 1,
  /** echo: +15% spell damage next round. */
  echoBps: 1_500,
  /** dragon-breath: 20% per non-selected target. */
  dragonBreathChanceBps: 2_000,
  dragonGuardProtectBps: DRAGON_GUARD_PROTECT_BPS,
  silenceSpiritChanceBps: 3_500,
  silenceSpiritIgnoreReductionBps: 5_000,
  sturdySoulHpPerLevel: 1.5,
  stealSpiritChanceBps: 1_000,
  /** spell-punish: up to 35%. */
  spellPunishChanceBps: 3_500,
  /** The replay display treats 99 rounds as lasting for the battle. */
  wholeBattleRounds: 99,
  /** valiant: does not flee when using items at >= 20%, or when acting at >= 10%. */
  valiantItemHpBps: 2_000,
  valiantActionHpBps: 1_000,
} as const;

/** Whether a soul skill is active: under soulLocked all in-battle soul skills stop working (stats settled on entry are unaffected). */
export function hasSoulSkill(unit: Pick<BattleUnit, "hasSummonSkill" | "hasStatus">, slug: string): boolean {
  return unit.hasSummonSkill(`soul-${slug}`) && !unit.hasStatus("soulLocked");
}

interface SoulLoadoutStats { maxHp: number; hp: number; speed: number; physicalDefense: number; magicDefense: number }

type Points = Partial<Record<"vitality" | "strength" | "intellect" | "guard" | "agility", number>>;

/** Chance scaled by the share of attribute points: full value at full points (level x 5). */
export function soulPointsChanceBps(maxBps: number, points: number | undefined, level: number): number {
  return Math.floor(maxBps * pointsRatioBps(points, level) / 10_000);
}

export function higherPoints(points: Points | undefined): number {
  return Math.max(points?.strength ?? 0, points?.intellect ?? 0);
}

/** Soul skill stats fixed on entry (swan-feather speed, sturdy-soul HP, stealth-raid defense penalty) apply directly to actual stats. */
export function applySoulSkillLoadoutStats<T extends SoulLoadoutStats>(
  stats: T,
  skillIds: readonly string[],
  points: Points,
  level: number,
): T {
  const has = (slug: string) => skillIds.includes(`soul-${slug}`);
  const next = { ...stats };
  if (has("swan-feather")) {
    next.speed += Math.floor(next.speed * SOUL_SKILL.swanFeatherSpeedBps / 10_000
      * pointsRatioBps(points.agility, level) / 10_000);
  }
  if (has("sturdy-soul")) {
    const bonus = Math.floor(level * SOUL_SKILL.sturdySoulHpPerLevel);
    next.maxHp += bonus;
    next.hp += bonus;
  }
  if (has("stealth-raid")) {
    next.physicalDefense = Math.floor(next.physicalDefense * (10_000 - SOUL_SKILL.stealthRaidDefensePenaltyBps) / 10_000);
    next.magicDefense = Math.floor(next.magicDefense * (10_000 - SOUL_SKILL.stealthRaidDefensePenaltyBps) / 10_000);
  }
  return next;
}

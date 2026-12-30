import { RAGE_ABILITY_ID_PREFIX } from "./rage-abilities";
import type { AbilityId, PoisonKind, StatusInstance } from "./types";

type StatusId = StatusInstance["statusId"];

/** Battle statuses are buffs, debuffs or internal mechanics; internal mechanics are not shown and take no slot. */
export type StatusPolarity = "buff" | "debuff" | "internal";

/** Maximum number of kinds that normal buffs and normal debuffs may each have at once. */
export const NORMAL_STATUS_KIND_LIMIT = 4;

/** Positive statuses. A status in neither this list nor the internal list is negative. */
const POSITIVE_STATUS_IDS: ReadonlySet<StatusId> = new Set<StatusId>([
  "tripleBlessing", "birthBlessing", "boundlessDomain", "tabooWard", "sealMirror", "deception", "elementFireWard", "elementEarthWard", "rainBalm", "dragonAscend", "spellCharge", "fiendForm", "flameHeart", "winterWard", "moonDomain", "spiritGuard", "focusSpirit", "calmMind", "dragonVenomWard", "spiritClaw", "bell", "warDrum", "umbrella", "clearJade", "riverBook", "taiqing", "goldBell", "bottleWard", "wakeWhip", "soulReinforcement",
  "clearMind", "lotusLamp", "heavenTally", "overlord", "ironCup",
  "xunfengDomain",
  "guixuMutant",
  "soulRevenge", "soulEcho",
  "guiguStarChart", "guiguTanlang", "guiguPojun", "guiguQisha", "guiguStarEnergy", "guiguMorningLight", "guiguStargazing",
  "attackUp",
  "speedUp",
  "defenseUp",
  "damageReduction",
  "danceFormation",
  "lingyueMoonWind",
  "lingyueMedicineSpirit",
  "lingyueMoonStrike",
  "lingyueMoonChain",
  "lingyueBaiJie",
  "lingyueVoidGuard",
  "lingyueProtection",
  "lingyueFoxHeart",
  "lingyueShieldGuard",
  "guiguRecovery",
  "firstAttackImmune",
  "shield",
  "magicImmune",
  "stealthed",
  "nightShadow",
  "senluo",
  "breakAir",
  "shadowAssault",
  "poisonErosion",
  "dragonGaze",
  "qiankun",
  "sealGuard",
  "poisonGuard",
  "towerCloneUsed",
  "towerThiefPermit",
  "venomWard",
  "venomArmor", "lotusSanctuary", "heartlessDomain",
  "fearOnFirstHit",
  "deathTether",
  "poisonInfusion",
  "beastForm",
  "beastRage",
  "petCommand",
  "rushing",
  "dragonAbyss",
  "dodgeBoost",
  "mowangWill",
  "boneFlame",
  "tauntGuard",
  "moonEcho",
  "battlePlanning",
  "guardedRushCharge",
  "warSoulTrueBody",
  "borrowedGhost",
  "borrowedExorcism",
  "setDamageBoost",
  "setCriticalBoost",
  "setRecoveryBoost",
  "setResilience",
  "setSpiritGathering",
  "setCelestialBarrier",
  "setSilkwormCocoon",
  "setDragonEmergence",
  "setLotusSalvation",
  "setManaConcentration",
  "setLifeContinuance",
  "setImmortality",
  "setImmortalityPhase",
  "lifeGuard",
  "counterAttack",
  "bloodDevour",
  "goldenIron",
  "sealImmune",
  "sealWard",
  "windLin",
  "abnormalImmune",
  "rageImmune",
  "physicalImmune",
  "greatCompassion",
  "lingXing",
  "lotusIntent",
  "regeneration",
  "reviveCooldown",
  "transformation",
  "mirrorFlower",
  "soulErasure",
  "divineBlessing",
  "swordGuardian",
  "lifeBreath",
  "swordIntent",
  "setRageDiscount",
  "perception",
  "dragonBlessingCooldown",
  "swordArray",
  "righteousFury",
  "intimidation",
  "unyielding",
  "stoneSkinOpening",
  "concealmentStealth",
  "concealmentCooldown",
  "distantStrikeUsed",
  "momentum",
  "shieldQi",
  "sacredTree",
  "rainAbundance",
  "unloadForce",
  "thickHide",
  "thornWard",
  "spellGuard",
  "clearMirror",
  "sealFocus",
  "setSealFocus",
  "setRegeneration",
  "setEnergyFlow",
  "formationSkill",
  "vajraWrath", "sandWill", "thunderOath", "starGale", "dragonSeaGuard", "dragonSeaDomain",
]);

/** Internal mechanics: cooldowns, one-off trigger markers and tower-guard mode markers; neither buff nor debuff. */
const INTERNAL_STATUS_IDS: ReadonlySet<StatusId> = new Set<StatusId>([
  "reviveCooldown",
  "dragonBlessingCooldown",
  "concealmentCooldown",
  "distantStrikeUsed",
  "towerCloneUsed",
  "riverUpheavalCast",
  "towerThiefPermit",
  "towerMarked",
]);

/** Statuses that are special regardless of source. */
const SPECIAL_STATUS_IDS: ReadonlySet<StatusId> = new Set<StatusId>([
  "thickHide",
  "soulRevenge", "soulEcho", "soulGrudge",
  "guiguStarChart", "guiguTanlang", "guiguPojun", "guiguQisha", "guiguStarEnergy", "guiguMorningLight", "guiguStargazing",
  "clearMirror",
  "rageTaxed",
  "beastForm",
  "wineResistance",
  "medicineDigestion",
  "wineDefenseDown",
  "guardedRushCharge",
  "battlePlanning",
  "moonEcho",
  "weakened",
  "unyielding",
  "setImmortalityPhase",
  "setRegeneration",
  "sealFocus",
  "formationSkill",
  "formationColdCamp",
  "formationEclipse",
  "formationFrozen",
  // bloodDevour: changed to special and unremovable by an official 2025 balance change (public material).
  "bloodDevour",
  // warSoulTrueBody: special buff that takes none of the four normal slots and cannot be removed by dispel, transfer or purify.
  "warSoulTrueBody",
  // Summon skills granted temporarily by star talents take no normal slot.
  "borrowedGhost",
  "borrowedExorcism",
  // Lingyue: the native status table states that Yuezhou Chengfeng, Qixi, Lianjue, Xuhu, Huyou and Yaoling are all special statuses.
  "lingyueMoonWind", "lingyueMoonStrike", "lingyueMoonChain", "lingyueVoidGuard", "lingyueProtection", "lingyueMedicineSpirit",
  // vajraWrath: the native text states it cannot be dispelled.
  "vajraWrath",
]);

/** Additional exclusions for ordinary effects. Special and internal statuses are always protected. */
const UNDISPELLABLE_STATUS_IDS: ReadonlySet<StatusId> = new Set<StatusId>([
  "dragonAbyss",
  "banishedYin",
  "xunfengDomain",
  "guixuMutant",
]);

/** Debuffs applied by these skills are special: the divine skill Zhige. Buffs applied by divine skills are always special and need no entry. */
const SPECIAL_DEBUFF_SOURCE_ABILITY_IDS: ReadonlySet<AbilityId> = new Set<AbilityId>([
  "rage_ceasefire",
  "rage_group_ceasefire",
]);

/** Statuses applied by berserk-type sets (Kuanghua Qiangxi, Lingfa, Shengxi, Jianren, Bumie and Bumie Yuwei, Nuyi) are all special. */
const SPECIAL_SET_ID_PREFIX = "berserk_";

export function statusIsPositive(status: { statusId: StatusId }): boolean {
  return statusPolarity(status.statusId) === "buff";
}

export function statusIsNegative(status: { statusId: StatusId }): boolean {
  return statusPolarity(status.statusId) === "debuff";
}

/** Statuses that dispel, transfer and purify can act on: all except internal mechanics and unremovable statuses. */
export function statusIsDispellable(status: { statusId: StatusId; special?: boolean; setId?: string; dispellable?: boolean }): boolean {
  return status.dispellable !== false && statusPolarity(status.statusId) !== "internal"
    && !UNDISPELLABLE_STATUS_IDS.has(status.statusId)
    && !statusIsSpecial(status);
}

export function statusPolarity(statusId: StatusId): StatusPolarity {
  if (INTERNAL_STATUS_IDS.has(statusId)) return "internal";
  return POSITIVE_STATUS_IDS.has(statusId) ? "buff" : "debuff";
}

export function statusIsSpecial(status: { statusId: StatusId; special?: boolean; setId?: string }): boolean {
  return status.special === true
    || SPECIAL_STATUS_IDS.has(status.statusId)
    || status.setId?.startsWith(SPECIAL_SET_ID_PREFIX) === true;
}

/** Special identity decided by the source skill: buffs from divine skills, and the attack down from Zhige. */
export function statusIsSpecialFromSource(abilityId: AbilityId, statusId: StatusId): boolean {
  const polarity = statusPolarity(statusId);
  return polarity === "buff" && abilityId.startsWith(RAGE_ABILITY_ID_PREFIX)
    || polarity === "debuff" && SPECIAL_DEBUFF_SOURCE_ABILITY_IDS.has(abilityId);
}

/**
 * Kind key of a normal status: distinguished by the applying skill, so same-type effects from different skills count as separate kinds and can stack; each poison counts as its own kind.
 * Special statuses and internal mechanics take no slot and return undefined.
 */
export function normalStatusKind(
  status: { statusId: StatusId; special?: boolean; setId?: string; poisonKind?: PoisonKind; sourceSkillId?: string },
): { polarity: "buff" | "debuff"; key: string } | undefined {
  const polarity = statusPolarity(status.statusId);
  if (polarity === "internal" || statusIsSpecial(status)) return undefined;
  const key = status.statusId === "poison"
    ? `poison:${status.poisonKind ?? "summon"}`
    : `${status.statusId}|${statusScope(status as { attackScope?: string })}|${status.sourceSkillId ?? ""}`;
  return { polarity, key };
}

/** Scope of a status: physical, magic or both; empty for statuses without a scope. */
export function statusScope(status: { attackScope?: string; defenseScope?: string; damageKind?: string }): string {
  return status.attackScope ?? status.defenseScope ?? status.damageKind ?? "";
}

/** Family key of a special status: only one of the same effect (including its physical or magic scope) is kept, and the stronger overwrites the weaker. */
export function specialStatusFamily(status: StatusInstance): string {
  return `${status.statusId}|${statusScope(status as { attackScope?: string })}`;
}

const STRENGTH_FIELDS = [
  "amountBps", "amount", "damageBonusBps", "damageReductionBps", "healingReceivedBps",
  "sealResistanceBps", "criticalChanceBonusBps", "incomingDamageReductionBps",
] as const;

/** Strength of a special status: its main value; statuses without a value have equal strength, so a later one cannot overwrite. */
export function specialStatusStrength(status: StatusInstance): number {
  const record = status as unknown as Record<string, unknown>;
  for (const field of STRENGTH_FIELDS) {
    const value = record[field];
    if (typeof value === "number" && value !== 0) return value;
  }
  return 0;
}

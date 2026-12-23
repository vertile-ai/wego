/**
 * Experience curves for characters and summons. The shape follows public material for Fantasy Westward Journey; only the scale shrinks to fit the season length.
 *
 * Summons: public material gives `300·L + 900` per level (cumulative `150·L² + 750·L`), born at level 0.
 * The original is too flat late on, 103->104 needs only 32k, so a quadratic term
 * SUMMON_CURVE_QUADRATIC·L² is added: the low range barely changes, 103->104 becomes about 45k.
 *
 * Characters: no public formula; `1.6·L²·(3L+10)` is derived by fitting public per-level values. Checked against
 * 60->61, 88->89, the 69->89 sum and the 0->40 segment sums, the error is within 0.3% above level 30.
 * The original 0->119 needs about 245 million, so everything is divided by CHARACTER_CURVE_DIVISOR: 119->120 is about 1.28 million,
 * and 0->119 sums to about 37.8 million (WEGO setting for the scale).
 * Low levels drop below one digit after division, so CHARACTER_MINIMUM_STEP sets a floor.
 *
 * Each of the seven sect skills costs per Fantasy Westward Journey's per-level learning experience table for one sect skill, divided by the same CHARACTER_CURVE_DIVISOR,
 * keeping the original ratio to character levels.
 *
 * Tuning only changes these constants; resolution code stays as is.
 */

export const MIN_LEVEL = 0;
/** Absolute character max level: the cap after tribulation. Unascended and ascended have their own caps, see levelCapForRealm. */
export const MAX_LEVEL = 159;
/**
 * Balance reference level: formulas scaled by level ratio (skill entries, system character cultivation, MP cap,
 * fortune curve, trial tower) treat level 99 as full value. With the level cap raised to 119, values up to 99 are unchanged,
 * and past 99 they extend along the original slope.
 */
export const BALANCE_REFERENCE_LEVEL = 99;
/**
 * Curve full-value level: the monster level curve, tier curve and skill entry tier values are all scaled to 1 at level 119.
 * With max level opened to 159 these values are unchanged and extend along the same curve past 119.
 */
export const CURVE_REFERENCE_LEVEL = 119;

/**
 * Realm, following Fantasy Westward Journey: unascended max level 144; ascend at 135, dropping 15 levels with cap 150;
 * tribulation at 150 (Fantasy Westward Journey: 155), level kept, cap 159 (Fantasy Westward Journey: 175, no sainthood).
 */
export type PlayerRealm = "mortal" | "ascended" | "tribulated";
export const PLAYER_REALMS: readonly PlayerRealm[] = ["mortal", "ascended", "tribulated"];
export const PLAYER_REALM_LABELS: Readonly<Record<PlayerRealm, string>> = { mortal: "未飞升", ascended: "已飞升", tribulated: "已渡劫" };
const REALM_LEVEL_CAPS: Readonly<Record<PlayerRealm, number>> = { mortal: 144, ascended: 150, tribulated: MAX_LEVEL };
export const ASCENSION_LEVEL = 135;
export const ASCENSION_SECT_SKILL_LEVEL = 130;
/** Number of sect skills that must reach the sect threshold to ascend, following Fantasy Westward Journey's "any six". */
export const ASCENSION_SECT_SKILL_COUNT = 6;
export const ASCENSION_LEVEL_DROP = 15;
export const TRIBULATION_LEVEL = 150;
export const TRIBULATION_SECT_SKILL_LEVEL = 150;
/** Number of sect skills that must reach the sect threshold for tribulation, following Fantasy Westward Journey's "any five". */
export const TRIBULATION_SECT_SKILL_COUNT = 5;

export function levelCapForRealm(realm: PlayerRealm): number {
  return REALM_LEVEL_CAPS[realm];
}

/** Whether the carry realm of a summon or nascent spirit is satisfied: tribulated also counts as ascended. */
export function realmSatisfies(realm: PlayerRealm, required: PlayerRealm | undefined): boolean {
  return PLAYER_REALMS.indexOf(realm) >= PLAYER_REALMS.indexOf(required ?? "mortal");
}

/**
 * How many levels a summon may lead the character's level.
 * So the absolute summon cap is 164 rather than the character's 159.
 */
export const SUMMON_LEVEL_LEAD = 5;
export const MAX_SUMMON_LEVEL = MAX_LEVEL + SUMMON_LEVEL_LEAD;

const CHARACTER_CURVE_DIVISOR = 6.5;
const CHARACTER_MINIMUM_STEP = 50;
const SUMMON_CURVE_QUADRATIC = 1.25;

/** Standard battle experience: this fraction of the player's current level-up requirement. Each mode rewards "N times standard experience". */
const STANDARD_BATTLE_SHARE = 10;
/** Random encounters: full reward while the player is at most this many levels above the scene level. */
const WILD_FULL_REWARD_GAP = 5;
/** Random encounters: past the full-reward range, experience halves for every this many more levels. */
const WILD_HALVING_LEVELS = 7;
/** Random encounters: minimum share kept however large the level gap. */
const WILD_MINIMUM_SHARE = 0.02;
/** Summon experience relative to player experience, about the ratio of the two curves' 0->99 totals (1.94 million to 18.16 million). */
const SUMMON_EXPERIENCE_RATIO = 0.107;

export interface LevelProgress {
  level: number;
  /** Experience accumulated within the current level, the progress bar numerator. */
  experienceIntoLevel: number;
  /** Total needed from this level to the next, the progress bar denominator; 0 at max level. */
  experienceForNextLevel: number;
}

function sanitizeLevel(level: number, maximumLevel: number = MAX_LEVEL): number {
  if (!Number.isFinite(level) || level <= MIN_LEVEL) {
    return MIN_LEVEL;
  }
  return Math.min(maximumLevel, Math.floor(level));
}

/**
 * The level cap a summon can reach now: character level + 5, and no more than 124.
 * While the character has not leveled up, the summon cannot run ahead without limit.
 */
export function summonLevelCapFor(characterLevel: number): number {
  const owner = sanitizeLevel(characterLevel);
  return Math.min(MAX_SUMMON_LEVEL, owner + SUMMON_LEVEL_LEAD);
}

function sanitizeExperience(experience: number): number {
  return Number.isFinite(experience) && experience > 0 ? Math.floor(experience) : 0;
}

/** Experience for a character from level to level+1; 0 at max level. */
export function characterExperienceForNextLevel(level: number): number {
  const current = sanitizeLevel(level);
  if (current >= MAX_LEVEL) {
    return 0;
  }
  const raw = 1.6 * current * current * (3 * current + 10);
  return Math.max(CHARACTER_MINIMUM_STEP, Math.round(raw / CHARACTER_CURVE_DIVISOR));
}

/** Experience for a summon from level to level+1; 0 at the cap. */
export function summonExperienceForNextLevel(
  level: number,
  maximumLevel: number = MAX_SUMMON_LEVEL,
): number {
  const cap = Math.min(MAX_SUMMON_LEVEL, Math.max(MIN_LEVEL, Math.floor(maximumLevel)));
  const current = sanitizeLevel(level, MAX_SUMMON_LEVEL);
  if (current >= cap) {
    return 0;
  }
  return Math.round(SUMMON_CURVE_QUADRATIC * current * current + 300 * current + 900);
}

function progressFromExperience(
  experience: number,
  stepAt: (level: number) => number,
  maximumLevel: number = MAX_LEVEL,
): LevelProgress {
  let remaining = sanitizeExperience(experience);
  let level = MIN_LEVEL;

  while (level < maximumLevel) {
    const step = stepAt(level);
    if (remaining < step) {
      break;
    }
    remaining -= step;
    level += 1;
  }

  return {
    level,
    experienceIntoLevel: level >= maximumLevel ? 0 : remaining,
    experienceForNextLevel: level >= maximumLevel ? 0 : stepAt(level),
  };
}

export function summonProgressFromExperience(experience: number): LevelProgress {
  return progressFromExperience(experience, summonExperienceForNextLevel, MAX_SUMMON_LEVEL);
}

/** Total experience to max out one unit, used to calibrate output. Pass MAX_SUMMON_LEVEL for summons. */
export function totalExperienceToMaxLevel(
  stepAt: (level: number) => number,
  maximumLevel: number = MAX_LEVEL,
): number {
  let total = 0;
  for (let level = MIN_LEVEL; level < maximumLevel; level += 1) {
    total += stepAt(level);
  }
  return total;
}

/**
 * Pet experience book: experience per book rises linearly with summon level, `227 × (L + 45)`.
 * The per-level requirement rises too, so book counts grow smoothly: level 0 to 30 takes about 12 books (the Lianyao parent threshold),
 * to 90 about 71 books, to 119 about 110 books.
 */
const SUMMON_EXPERIENCE_BOOK_RATE = 227;
const SUMMON_EXPERIENCE_BOOK_LEVEL_OFFSET = 45;

/** Experience a summon at its current level gains from one pet experience book. */
export function summonExperienceBookExperience(level: number): number {
  const current = sanitizeLevel(level, MAX_SUMMON_LEVEL);
  return SUMMON_EXPERIENCE_BOOK_RATE * (current + SUMMON_EXPERIENCE_BOOK_LEVEL_OFFSET);
}

export interface BattleExperienceReward {
  /** Experience gained by the player (the level shared by all characters). */
  playerExperience: number;
  /** Experience each fielded summon gains, a fixed amount per summon, not split by count. */
  summonExperience: number;
}

/** Given player experience, the matching experience for each summon. Events, Zhenmo and main story rewards go through here. */
export function summonExperienceFrom(playerExperience: number): number {
  const amount = Number.isFinite(playerExperience) && playerExperience > 0 ? Math.floor(playerExperience) : 0;
  return Math.round(amount * SUMMON_EXPERIENCE_RATIO);
}

/** Experience for one standard battle at that player level: one tenth of the current level-up requirement. */
export function standardBattleExperience(level: number): number {
  const current = sanitizeLevel(level);
  return Math.round(characterExperienceForNextLevel(Math.min(current, MAX_LEVEL - 1)) / STANDARD_BATTLE_SHARE);
}

/** Events, visible encounters and story battles: standard experience at the player's current level times the mode multiplier. */
export function battleExperienceReward(playerLevel: number, multiplier = 1): BattleExperienceReward {
  const playerExperience = Math.round(standardBattleExperience(playerLevel) * Math.max(0, multiplier));
  return { playerExperience, summonExperience: summonExperienceFrom(playerExperience) };
}

/** Level gap factor for random encounters: 1 within 5 levels above the scene, then halves every 7 levels, minimum 2%. */
export function wildLevelGapShare(playerLevel: number, sceneLevel: number): number {
  const gap = playerLevel - sceneLevel;
  if (gap <= WILD_FULL_REWARD_GAP) return 1;
  return Math.max(WILD_MINIMUM_SHARE, 0.5 ** ((gap - WILD_FULL_REWARD_GAP) / WILD_HALVING_LEVELS));
}

/** Field experience by scene: standard experience at scene level, times the mode multiplier, times the level gap factor. */
export function wildBattleExperienceReward(sceneLevel: number, playerLevel: number, multiplier = 1): BattleExperienceReward {
  const playerExperience = Math.round(
    standardBattleExperience(sceneLevel) * Math.max(0, multiplier) * wildLevelGapShare(playerLevel, sceneLevel),
  );
  return { playerExperience, summonExperience: summonExperienceFrom(playerExperience) };
}

/**
 * Experience to learn one Fantasy Westward Journey sect skill from the previous level to this one; index n means learning level n+1.
 * Public material: the 17173 list of Fantasy Westward Journey sect skill learning costs, up to level 160 (the post-ascension sect cap).
 */
const REFERENCE_SECT_SKILL_STEPS = [
  16, 32, 52, 75, 103, 136, 179, 231, 295, 372, 466, 578, 711, 867, 1049, 1260, 1503, 1780, 2096, 2452,
  2854, 3304, 3807, 4364, 4983, 5664, 6415, 7238, 8138, 9120, 10188, 11347, 12602, 13959, 15423, 16998, 18692, 20508, 22452, 24532,
  26753, 29121, 31642, 34323, 37169, 40188, 43388, 46773, 50352, 54132, 58120, 62324, 66750, 71407, 76303, 81444, 86840, 92500, 98430, 104640,
  111136, 117931, 125031, 132444, 140183, 148253, 156666, 165430, 174556, 184052, 193930, 204198, 214868, 225948, 237449, 249383, 261760, 274589, 287884, 301652,
  315908, 330662, 345924, 361708, 378023, 394882, 412297, 430280, 448844, 468000, 487760, 508137, 529145, 550796, 573103, 596078, 619735, 644088, 669149, 694932,
  721452, 748722, 776755, 805566, 835169, 865579, 896809, 928876, 961792, 995572, 1030234, 1065190, 1102256, 1139649, 1177983, 1217273, 1256104, 1298787, 1341043, 1384320,
  1428632, 1473999, 1520435, 1567957, 1616583, 1666328, 1717211, 1769248, 1822456, 1876852,
  1932456, 1989284, 2047353, 2106682, 2167289, 2229192, 2292410, 2356960, 2422861, 2490132,
  2558792, 2628860, 2700356, 2773296, 2847703, 2923593, 3000989, 3079908, 3160372, 3242400,
  6652022, 6822452, 6996132, 7173104, 7353406, 11305620, 11586254, 11872072, 12163140, 12459518,
] as const;
/** Sect skill level may exceed the player level by at most this much. */
export const SECT_SKILL_LEVEL_LEAD = 10;
/** Before the player levels up, none of the seven sect skills may be below "player level - this value". */
export const SECT_SKILL_LEVEL_UP_GAP = 20;

/** Unascended sect skill level cap; also the cap after ascension below level 140. */
const MORTAL_SECT_SKILL_LEVEL_CAP = 150;
/** Sect cap after ascension from level 140; the post-tribulation cap is undecided and uses the same value for now. */
const ASCENDED_SECT_SKILL_LEVEL_CAP = 160;
const ASCENDED_FULL_SECT_CAP_LEVEL = 140;

/** Sect skill level cap, following Fantasy Westward Journey: unascended player level + 10, max 150; ascended 160, or 150 while below level 140 after ascension. */
export function sectSkillLevelCap(playerLevel: number, realm: PlayerRealm = "mortal"): number {
  const level = sanitizeLevel(playerLevel);
  if (realm === "mortal") return Math.min(MORTAL_SECT_SKILL_LEVEL_CAP, level + SECT_SKILL_LEVEL_LEAD);
  return level < ASCENDED_FULL_SECT_CAP_LEVEL ? MORTAL_SECT_SKILL_LEVEL_CAP : ASCENDED_SECT_SKILL_LEVEL_CAP;
}

/** Player experience for one sect skill from level to level+1. */
export function sectSkillExperienceForNextLevel(level: number): number {
  const step = REFERENCE_SECT_SKILL_STEPS[Math.max(0, Math.floor(level))];
  if (step === undefined) throw new Error(`师门等级 ${level} 已超出经验表。`);
  return Math.max(1, Math.round(step / CHARACTER_CURVE_DIVISOR));
}

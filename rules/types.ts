import type { BeastTamingBattleState, BeastTamingCheckId } from "./beast-taming";
import type { InventorySlot } from "./inventory";
import type { CultivationLevels } from "./world/cultivation";

export type { CultivationLevels, CultivationTrack } from "./world/cultivation";

export type SideId = "ours" | "enemy";
export type UnitId = string;
export type AttackScope = "physical" | "magic" | "both";
/** Scope of a seal restriction; rage seals only divine skills, and neither physical nor spell seals should block divine skills. */
export const ACTION_RESTRICTIONS = ["spell", "physical", "skills", "physicalAndSpell", "all", "rage"] as const;
export type ActionRestriction = (typeof ACTION_RESTRICTIONS)[number];
export const CLEANSE_MODES = ["positive", "negative", "all"] as const;
export type CleanseMode = (typeof CLEANSE_MODES)[number];
export type TargetCondition = "active" | "downed" | "ghost";
export type NascentSpiritSlot = 1 | 2;
export type NascentSpiritPosition = "summon-left" | "summon-right";
export type UnitKind = "system" | "hero" | "summon" | "nascent-spirit";

/**
 * Guixu affixes: Lunhui, Jibian, Nijing, Zhiming, Juedou, Ansha, Jizhan, Yingbian, Tongtiao.
 * Values and descriptions live in `guixu.ts`; resolution is in `round/guixu.ts` and the matching hooks in damage resolution.
 */
export type GuixuAffixId =
  | "lunhui"
  | "jibian"
  | "nijing"
  | "zhiming"
  | "juedou"
  | "ansha"
  | "jizhan"
  | "yingbian"
  | "tongtiao";

/**
 * Narrow tower mechanic tags assigned to exact catalog seats. These are not a
 * general scripting system; resolve-round.ts owns their values and events.
 */
export const TOWER_MECHANIC_IDS = [
  "assassin-stealth",
  "devout-revive",
  "blood-sweat",
  "bleeding-strike",
  "miracle-cleanse",
  "spell-critical",
  "warlike",
  "drunk-ramp",
  "drunk-sleep",
  "even-round-burst",
  "odd-round-spell",
  "soldier-ramp",
  "dead-man",
  "commoner-clone",
  "puppet-owner",
  "puppet",
  "guard-protect",
  "catcher-mark",
  "watchman-sleep",
  "watchman-cleanse",
  "self-heal",
  "physical-immune",
  "magic-immune",
  "thief-reprisal",
  "rich-counterplot",
  "bell-summon-flee",
  "guardian-blessing",
  "altar-summon",
  "life-link",
] as const;
export type TowerMechanicId = (typeof TOWER_MECHANIC_IDS)[number];
export interface SetLoadout {
  /** Stable WEGO set id; research names stay only in the set catalog. */
  setId: string;
  pieceCount: 3 | 4 | 5;
}
export const SUMMON_TRAITS = [
  /** Created by a battle skill, distinct from a player's fielded pet. */
  "summon.conjured",
  /** Shunji: when summoned onto the field, immediately makes one physical attack on a random enemy. */
  "summon.entryStrike",
  /** Shunfa: when summoned onto the field, immediately casts its own single-target spell on a random enemy. */
  "summon.entrySpell",
  "summon.delayedRevive",
  "summon.divineBlessing",
  /** Innate fear immunity does not count as a bravery skill for counters. */
  "summon.fearImmunity",
  "summon.divineBeast",
  "survival.preventDeath",
] as const;
export type SummonTrait = (typeof SUMMON_TRAITS)[number];
/** Stable identity of a recruitable character, independent of sect route. */
export type CharacterId =
  | import("./native-player-characters").NativeCharacterId
  | "yun-tianhe"
  | "murong-ziying"
  | "xiahou-jinxuan"
  | "li-xiaoyao"
  | "zhao-linger"
  | "han-lingsha"
  | "liu-mengli"
  | "xia";
export type UnitSkill = "advancedJudgment";
/** Spell elements. */
export type SpellElement = "water" | "fire" | "thunder" | "earth" | "wood";
/** revive-ignored: this Mata Xiangyun ignores the target's revival, life-saving and Buqu effects. */
/** Chance checks of summon skills. */
export type SoulStatusId =
  | "soulBreakMagic" | "soulBreakShield" | "soulSpiritSlash" | "soulForceBreak" | "soulRevenge" | "soulEcho" | "soulGrudge";

export interface SoulBattleState {
  /** Action id of the entry follow-up of Shunji or Shunfa this time, resolved at 80% damage. */
  entryActionId?: string;
  /** Wuwei was used up on the first hit taken this battle. */
  fearlessUsed?: boolean;
  /** This unit has been knocked away and counts toward its side's revenge stacks. */
  knockedOut?: boolean;
  /** Revenge stops working after Shenyou, life-saving or ghost triggers. */
  revengeLost?: boolean;
  /** Has entered a stealth-type status; the next physical attack after it ends triggers Qianxi. */
  stealthSeen?: boolean;
  /** Round in which Qieling last triggered. */
  stealRound?: number;
}

export type SummonSkillCheckId =
  | "summon.yaoguang-chase"
  | "summon.roaring-wind-follow-up"
  | "summon.roaring-wind-target"
  | "summon.mountain-shaker-entry-target"
  | "summon.moonlight-judgment-scope"
  | "summon.blazing-heart"
  | "summon.binding-curse"
  | "summon.rock-soul-direct"
  | "summon.double-thunder-combo"
  | "summon.primal-break-roll"
  | "summon.shadow-raid"
  | "summon.life-shelter"
  | "summon.rain-ward"
  | "summon.puppet-chase-pick"
  | "summon.puppet-chase"
  | "summon.thunder-shadows"
  | "summon.spell-buildup"
  | "summon.thunder-calamity"
  | "summon.cloud-climb-execute"
  | "summon.brave-charge-extra"
  | "summon.brave-charge-same-target"
  | "summon.brave-charge-target"
  | "soul.break-magic"
  | "soul.break-shield"
  | "soul.heaven-punish"
  | "soul.overawe"
  | "soul.soul-lock"
  | "soul.spirit-slash"
  | "soul.force-break"
  | "soul.tile-split"
  | "soul.dragon-breath"
  | "soul.silence-spirit"
  | "soul.steal-spirit"
  | "soul.steal-spirit-pick"
  | "soul.spell-punish"
  | "soul.instant-spell-pick"
  | BeastTamingCheckId
  | "summon.poison"
  | "summon.poison-immunity"
  | "summon.frost"
  | "summon.lingering-melody"
  | "summon.ancient-charm"
  | "summon.ancient-charm-branch"
  | "summon.death-summon"
  | "summon.perception-reveal"
  | "summon.misfortune"
  | "summon.misfortune-pick"
  | "summon.counterattack"
  | "summon.shield-qi"
  | "summon.momentum"
  | "summon.intimidation"
  | "summon.peach-feast"
  | "summon.righteous-fury"
  | "summon.pomelo-rebirth"
  | "summon.super-combo" | "summon.super-regeneration" | "summon.super-agility"
  | "summon.super-critical" | "summon.super-strength" | "summon.super-wisdom" | "summon.super-poison-stat"
  | "star.evolve" | "star.jungle" | "star.raid" | "star.raid-target" | "star.conceal" | "star.conceal-target"
  | "star.mastery" | "star.riposte" | "star.relief" | "star.cheer"
  | "summon.super-luck" | "summon.super-focus" | "summon.element-weakness" | "summon.azure-luan"
  | "summon.spell-reflection"
  | "summon.radiant-shield"
  | "summon.combo"
  | "summon.magic-combo"
  | "summon.reflection"
  | "summon.miracle"
  | "summon.life-saving"
  | "summon.imposing-presence"
  | "summon.magic-counterattack"
  | "summon.self-healing"
  | "summon.impact"
  | "summon.pursuit-pick"
  | "summon.aid"
  | "summon.shield-conversion"
  | "summon.concealment"
  | "summon.cleansing"
  | "summon.terror"
  | "summon.fright"
  | "summon.distant-strike"
  | "summon.distant-strike-pick"
  | "summon.flame-slash"
  | "summon.first-strike"
  | "summon.karmic-cycle"
  | "summon.spell-fluctuation"
  | "summon.horse-treads-clouds"
  | "summon.execute"
  | "summon.berserk"
  | "summon.focus-qi"
  | "summon.luck-dodge"
  | "summon.composure"
  | "summon.qiankun"
  | "summon.poison-guard"
  | "nascent.moon-shadow"
  | "nascent.thousand-blades"
  | "nascent.house-guard"
  | "nascent.sect-tiance"
  | "nascent.sect-tianmo"
  | "nascent.sect-donghai"
  | "nascent.sect-blessing"
  | "nascent.sect-pansi"
  | "nascent.sect-wuming";

export type DamageTag = "ghost-bane" | "judgment" | "summon-bane" | "revive-ignored"
  | "perception" | "spell-fluctuation";

export interface BaseStats {
  maxHp: number;
  /** Hero max HP before percentage bonuses (body strengthening, the "strong" passive, divine weapon); transformation card HP percentages use it. Unset for units without a build. */
  baseMaxHp?: number;
  maxMp: number;
  physicalAttack: number;
  physicalDefense: number;
  magicAttack: number;
  magicDefense: number;
  speed: number;
  /** Actual contribution of normal flight to panel speed; removed under specific controls. */
  flightSpeedBonus?: number;
  /** Equipment spirit contributes equally to spell attack and spell defense. */
  spiritualPower?: number;
  /** Physical hit (value): characters from strength and sect passives, summons from strength, attack aptitude and level. */
  physicalHit?: number;
  /** Physical dodge (value): characters from agility and sect passives, summons from agility and level. */
  physicalDodge?: number;
  /** Physical hit percentage bonus, default 10_000 as the zero point; 12_000 adds 20 percentage points to the hit rate converted from the value. */
  physicalHitRateBps?: number;
  /** Physical dodge percentage bonus in basis points; default 0, added directly as percentage points to the dodge rate converted from the value. */
  physicalDodgeRateBps?: number;
  magicHitRateBps?: number;
  magicDodgeRateBps?: number;
  /** Caster healing bonus in basis points; 1_000 means +10%. */
  healingPowerBps?: number;
  /** Target healing received in basis points; 1_000 means +10%. */
  healingReceivedBps?: number;
  /** Healing power (value): added directly to each heal result, not multiplied by the healing bonus. */
  healingFlat?: number;
  /** Fixed damage (value): fixed-damage skills, poison, Hunyin flat damage and MP damage all add this directly. */
  fixedDamage?: number;
  /** Piercing: basis points of target physical defense ignored by physical attacks, added to the skill's own defense ignore. */
  physicalDefenseIgnoreBps?: number;
  /**
   * Absorption chance for the four spell elements (basis points), from equipment absorption gems and summon absorption skills.
   * On trigger, absorbs this spell damage of the matching element and restores HP up to target level x 3.
   */
  waterAbsorbChanceBps?: number;
  fireAbsorbChanceBps?: number;
  thunderAbsorbChanceBps?: number;
  earthAbsorbChanceBps?: number;
  /** Seal hit bonus in basis points. */
  sealHitBps?: number;
  /** Seal resistance bonus in basis points. */
  sealResistanceBps?: number;
  /** Physical crit rate and crit multiplier; if unset, crit rate is 0 and the multiplier uses the rule default. */
  physicalCriticalChanceBps?: number;
  physicalCriticalMultiplierBps?: number;
  /** Physical crit resistance, offsetting the attacker's final physical crit rate. */
  physicalCriticalResistanceBps?: number;
  /** Spell crit rate and crit multiplier; sect battle config may still provide defaults. */
  magicCriticalChanceBps?: number;
  magicCriticalMultiplierBps?: number;
  /** Spell crit resistance, offsetting the attacker's final spell crit rate. */
  magicCriticalResistanceBps?: number;
  /** Block: basis points taken off the final damage of each enemy physical hit, crit included. */
  physicalBlockBps?: number;
  /** Character berserk chance from star resonance awakening power, stored in basis points. */
  berserkChanceBps?: number;
  /** Summon magic and agility points: Advanced Bingshuang, Mata Xiangyun and Hulu Xianfa scale their effects by allocated points. */
  deniedSuperBooks?: number;
  summonMagicPoints?: number;
  summonMagicAptitude?: number;
  summonAgilityPoints?: number;
  /** WEGO divine blessing multiplier: higher constitution share lowers the base chance. */
  summonDivineBlessingChanceMultiplierBps?: number;
  /** Xiansheng Duoren: damage result bonus against units that have not acted this round (growth x 5%). */
  summonFirstStrikeDamageBonusBps?: number;
  /** Yaoguang Zhuiying: chance for spell attacks to prefer the lowest-HP target, growth level x 25%. */
  summonYaoguangChaseChanceBps?: number;
  /**
   * Effective fortune (fortune - 10, i.e. the free points added to fortune); defaults to 0.
   * Summons copy their owner's value on entry and add no fortune points themselves.
   */
  fortune?: number;
  /** Numeric code of the summon rune element effect; written by the scenario, decoded by the resolver. */
  summonRuneElementCode?: number;
  /** Digit, count and fixed value of the summon rune bagua effect; all numeric so panel arithmetic works. */
  summonRuneBaguaDigit?: number;
  summonRuneBaguaCount?: number;
  summonRuneBaguaDamageBonusFlat?: number;
  summonRuneBaguaReductionBps?: number;
  /** World boss: HP is a server-wide shared pool, so effects based on max HP ratio and execute thresholds use this same-level reference HP instead. */
  hpPercentBasis?: number;
  /** Hualong Ding Longmai Futi: fixed damage result bonus and fixed damage taken reduction, using the configured value directly. */
  dragonDamageFlat?: number;
  dragonIncomingFlatReduction?: number;
  /** Hualong Ding Hundun Longwen: HP regen per round, using the configured value directly. */
  dragonRoundHpRegen?: number;
  dragonProtectionChanceBps?: number;
  /** Hualong Ding: damage result bonus split by single/group and physical/spell, in basis points. */
  dragonSinglePhysicalBonusBps?: number;
  dragonGroupPhysicalBonusBps?: number;
  dragonSingleMagicBonusBps?: number;
  dragonGroupMagicBonusBps?: number;
  /** Hualong Ding: damage taken result reduction, in basis points. */
  dragonPhysicalReductionBps?: number;
  dragonMagicReductionBps?: number;
  dragonGroupPhysicalReductionBps?: number;
  dragonSingleMagicReductionBps?: number;
  dragonGroupReductionBps?: number;
  dragonSingleReductionBps?: number;
  /** Hualong Ding: crit multiplier reduction when crit, and own crit multiplier bonus, in basis points. */
  dragonCriticalDamageReductionBps?: number;
  dragonCriticalBerserkReductionBps?: number;
  dragonPhysicalCriticalDamageBonusBps?: number;
  dragonMagicCriticalDamageBonusBps?: number;
}

export type EarthlyBranch = "zi" | "chou" | "yin" | "mao" | "chen" | "si" | "wu" | "wei" | "shen" | "you" | "xu" | "hai";

export interface BattleTime {
  branch: EarthlyBranch;
  isNight: boolean;
}

/** Metadata shared by all statuses. */
export interface StatusMeta {
  treasureRank?: number;
  initialRounds?: number;
  /** Ordinary dispel eligibility for the visible status instance; false on an applied status forbids dispelling it. */
  dispellable?: boolean;
  /** Id of the skill, special skill or set skill that actually applied the status, used for name and skill icon. */
  sourceSkillId?: string;
  /** Xiandi and Zhuwang Chanrao disable normal flight while active. */
  disablesFlight?: boolean;
  /** Normal buffs from sect support skills; special buffs from special skills, equipment, sets, summons and character passives lack this flag. */
  stealable?: boolean;
  /** Special status applied by a special-source skill, taking none of the four normal slots; statuses special by identity are listed in status-classes.ts. */
  special?: boolean;
  /** Physical damage result and crit rate after Yinzhen Zhike consumes Qielan Zhanqi (11121). */
  physicalPowerBps?: number;
  /** Damage reduction carried by the status; also written here after Yinzhen Zhike consumes Luohan Jinshen (11121). */
  damageReductionBps?: number;
  /** A "triggers once per status" star talent effect has triggered; reapplying the status writes a new instance, which resets it naturally. */
  starTriggered?: boolean;
  /** Manwu brown crystal (9630): the first star talent HP loss of this seal is doubled, cleared after triggering. */
  starPowerDoubled?: boolean;
}

/** Summon poison (minor poison), plant poison (Tianmo Li), animal poison (Pansi Ling), magic poison (Mowang Shan), Shixin Gu (Youming Difu). */
export type PoisonKind = "summon" | "plant" | "animal" | "magic" | "gu";

export type StatusInstance = StatusMeta & StatusVariant;

type StatusVariant =
  | {
      statusId: "tripleBlessing" | "birthBlessing" | "boundlessDomain" | "tabooWard" | "sealMirror"
        | "venomArmor" | "lotusSanctuary" | "heartlessDomain" | "disoriented" | "sharedDrunk"
        | "deception" | "elementFireWard" | "elementEarthWard" | "rainBalm" | "dragonAscend"
        | "spellCharge" | "fiendForm" | "flameHeart" | "winterWard" | "moonDomain"
        | "spiritGuard" | "focusSpirit" | "calmMind" | "dragonVenomWard" | "spiritClaw"
        | "bell" | "warDrum" | "umbrella" | "clearJade" | "riverBook"
        | "taiqing" | "goldBell" | "bottleWard" | "wakeWhip" | "soulReinforcement"
        | "vajraWrath" | "manaCorrosion" | "sandWill" | "thunderOath" | "starGale" | "dragonAwe" | "dragonSeaGuard" | "dragonSeaDomain"
        | "poisonedCup" | "graveWound" | "heartLock" | "tideVortex" | "relicMute"
        | "clearMind" | "lotusLamp" | "heavenTally" | "overlord" | "ironCup"
        | "passiveMute" | "relicLamp" | "petHammer" | "enchanted";
      sourceId: UnitId;
      remainingRounds: number;
      linkedSkill?: string;
      linkedTarget?: UnitId;
      uses?: number;
      chance?: number;
      appliedRound?: number;
    }
  | {
      statusId: "guiguRecovery";
      sourceId: UnitId;
      remainingRounds: number;
      healingReceivedBps: number;
    }
  | {
      /** Guigu star chart and star signs; star signs and star energy last until battle end or until consumed. */
      statusId: "guiguStarChart" | "guiguTanlang" | "guiguPojun" | "guiguQisha" | "guiguStarEnergy" | "guiguMorningLight" | "guiguStargazing";
      sourceId: UnitId;
      remainingRounds: number;
      comboChanceBonusBps?: number;
    }
  | {
      statusId: "sealed";
      sourceId: UnitId;
      remainingRounds: number;
      restriction?: ActionRestriction;
    }
  | {
      /** Xiangmo Ta: the target cannot use skills but can still normal attack, defend, wait or use items. */
      statusId: "exorcismTower";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Shufu: the target loses fixed HP when using a skill or making a physical attack. */
      statusId: "bound";
      sourceId: UnitId;
      remainingRounds: number;
      damage: number;
    }
  | {
      /** Jinglei: lowers target physical defense. */
      statusId: "thunderShock";
      sourceId: UnitId;
      remainingRounds: number;
      amount: number;
      defenseScope: "physical";
    }
  | {
      /** Luanshen: lowers target spell defense. */
      statusId: "chaosMark";
      sourceId: UnitId;
      remainingRounds: number;
      amount: number;
      defenseScope: "magic";
    }
  | {
      statusId: "feared";
      sourceId: UnitId;
      remainingRounds: number;
      activeFromRound?: number;
    }
  | {
      /** Miluan: using a skill or physical attack becomes a random normal attack on an enemy target. */
      statusId: "confused" | "chaosSeal";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      statusId: "fearOnFirstHit";
      sourceId: UnitId;
      remainingRounds: number;
      /** Chance to reflect fear when taking a qualifying enemy hit. */
      chanceBps?: number;
      triggeredThisRound: boolean;
      /** Set curses are consumed by the first hit taken each round; normal sect statuses do not set this. */
      oncePerRound?: boolean;
    }
  | {
      /** Curse: raises own seal resistance; the fear-on-hit is carried by fearOnFirstHit applied by the same skill. */
      statusId: "deathTether";
      sourceId: UnitId;
      remainingRounds: number;
      sealResistanceBps: number;
      /** Native death tether of the Mingwang route; kept semantically separate from the old curse/fear-reflect status. */
      nativeCurse?: boolean;
    }
  | {
      /** Youming Difu Huntu Gongdu: when the linked target falls, the marked enemy enters fear. */
      statusId: "soulJourney";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Shixin Gu toxic infusion: at round end, clears all poison debuffs from one own-side target. */
      statusId: "poisonInfusion";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      statusId: "beastForm";
      sourceId: UnitId;
      remainingRounds: number;
      /** Written only by the beast god set; sect and summon beast forms have no physical attack bonus field. */
      physicalAttackBonusBps?: number;
    }
  | {
      /** Beast rage raises later critical chance while increasing incoming damage and seal vulnerability. */
      statusId: "beastRage";
      sourceId: UnitId;
      remainingRounds: number;
      damageBonusBps: number;
      criticalChanceBonusBps: number;
      incomingDamageBonusBps: number;
      sealVulnerabilityBps: number;
    }
  | {
      /** Jiayu Shu: summon damage results against enemies increase; cannot flee while active. */
      statusId: "petCommand";
      sourceId: UnitId;
      remainingRounds: number;
      damageBonusBps: number;
    }
  | {
      /** Tiance Chizhan: knocking out a target stacks physical damage results for this battle. */
      statusId: "rushing";
      sourceId: UnitId;
      remainingRounds: number;
      stacks: number;
      damageBonusBps: number;
    }
  | {
      statusId: "dragonAbyss";
      sourceId: UnitId;
      remainingRounds: number;
      magicAttackBonusBps: number;
    }
  | {
      /** Timed dodge bonus that Longyin keeps after stealth ends. */
      statusId: "dodgeBoost";
      sourceId: UnitId;
      remainingRounds: number;
      amountBps: number;
      physicalOnly?: boolean;
      hitRateBonusBps?: number;
    }
  | {
      /** While Tianyan reveals a transformation, the stat effects of the transformation are paused. */
      statusId: "transformationRevealed";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Seal weakness applied by Tianyan, raising the chance of being sealed. */
      statusId: "sealWeakness";
      sourceId: UnitId;
      remainingRounds: number;
      amountBps: number;
    }
  | {
      /** Mowang Shan Rongyi: sect spell damage and crit up, while damage taken and chance of being sealed also rise. */
      statusId: "mowangWill";
      sourceId: UnitId;
      remainingRounds: number;
      damageBonusBps: number;
      criticalChanceBonusBps: number;
      incomingDamageBonusBps: number;
      sealVulnerabilityBps: number;
    }
  | {
      /** Mowang Shan Fennian: rage gained afterwards is scaled by a multiplier. */
      statusId: "rageSuppressed";
      sourceId: UnitId;
      remainingRounds: number;
      rageGainMultiplierBps: number;
    }
  | {
      /** Mowang Shan Guyan: later sect spells may poison, and hitting a poisoned target adds poison damage. */
      statusId: "boneFlame";
      sourceId: UnitId;
      remainingRounds: number;
      poisonChanceBps: number;
      poisonRemainingRounds: number;
      poisonDamage: number;
    }
  | {
      /** Dark Aura forces the primary enemy target, including for group attacks. */
      statusId: "taunted";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Youming Difu Heian Huchi: reduces damage taken when attacked by a target it taunted. */
      statusId: "tauntGuard";
      sourceId: UnitId;
      remainingRounds: number;
      damageReductionBps: number;
    }
  | {
      /** Wuming Gu Yueying Xushi: the next Yueying pursuit can add a second hit. */
      statusId: "moonEcho";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Tiance Moushi: lets the next Yushi Tuji skip the charge window. */
      statusId: "battlePlanning";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Tiance Yi Shou Wei Gong: charges this round and releases on the locked target next round. */
      statusId: "guardedRushCharge";
      sourceId: UnitId;
      remainingRounds: number;
      targetId: UnitId;
    }
  | {
      /** Lingxiao Tiangong only reads Hunyin it applied itself; at most three stacks per source. */
      statusId: "thunderSoul" | "flameSoul";
      sourceId: UnitId;
      remainingRounds: number;
      stacks: number;
      damagePerLevel: number;
      /** A native node can raise the Yanpo cap to four stacks; default is three. */
      maxStacks?: number;
    }
  | {
      statusId: "energyBlocked";
      sourceId: UnitId;
      remainingRounds: number;
      abilityId: AbilityId;
      /** The two-round rage ban of Guiying Chanshen; not shared with the periodic damage status of Fennian. */
      blocksRage?: boolean;
    }
  | {
      /** Temporarily owned summon skills: Advanced Guihun Shu (9531, 9548), Qugui (9548). */
      statusId: "borrowedGhost" | "borrowedExorcism";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Yaoling: using a tier-three medicine on self or pet does not consume the item slot; disappears after one use. */
      statusId: "lingyueMedicineSpirit";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Yuezhou Chengfeng: energy skills cost no energy; with ignoresCooldown they can be used even without enough energy. */
      statusId: "lingyueMoonWind";
      sourceId: UnitId;
      remainingRounds: number;
      ignoresCooldown?: boolean;
    }
  | {
      /** Zhanhun true body: appears automatically below 30% HP; the effect depends on the true body chosen by the war soul combination. */
      statusId: "warSoulTrueBody";
      sourceId: UnitId;
      remainingRounds: number;
      attribute: import("./spirits").SpiritAttribute;
      amountBps: number;
    }
  | {
      statusId: "setDamageBoost";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      /** When unset, applies to both physical and spell damage. */
      damageKind?: "physical" | "magic";
      damageBonusBps: number;
      criticalChanceBonusBps: number;
    }
  | {
      /** Qianji Bao: physical and spell crit rate up, and crit damage multiplier increased directly. */
      statusId: "setCriticalBoost";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      criticalChanceBonusBps: number;
      criticalDamageBonusBps: number;
    }
  | {
      statusId: "setRecoveryBoost";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      levelMultiplier: number;
      minimumMultiplierBps: number;
      maximumMultiplierBps: number;
    }
  | {
      statusId: "setResilience";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      defenseBonusBps: number;
      incomingDamageReductionBps: number;
      outgoingDamageReductionBps: number;
      /** When unset, reduces all damage types; Jianjia and Kangling each reduce only one. */
      damageKind?: "physical" | "magic";
    }
  | {
      /** Juling Shu: temporarily raises spell attack and spell defense; values are current WEGO settings. */
      statusId: "setSpiritGathering";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      magicStatBonusBps: number;
    }
  | {
      /** Tiangang Fazhang: temporarily raises spell defense and seal resistance; values are current WEGO settings. */
      statusId: "setCelestialBarrier";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      magicDefenseBonusBps: number;
      sealResistanceBps: number;
    }
  | {
      /** Tiancan Jian: temporarily raises physical defense and seal resistance; values are current WEGO settings. */
      statusId: "setSilkwormCocoon";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      physicalDefenseBonusBps: number;
      sealResistanceBps: number;
    }
  | {
      /** Jiaolong Chuhai: temporarily raises physical attack; values are current WEGO settings. */
      statusId: "setDragonEmergence";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      physicalAttackBonusBps: number;
    }
  | {
      /** Lianhua Dushi: extra instant HP recovery, then HP and injury recovery at round end. */
      statusId: "setLotusSalvation";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      hpLevelMultiplier: number;
      injuryLevelMultiplier: number;
    }
  | {
      /** Ningshen Juqi: restores MP by level at round end; values are current WEGO settings. */
      statusId: "setManaConcentration";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      levelMultiplier: number;
    }
  | {
      /** Shengsheng Buxi: restores HP by level at round end; values are current WEGO settings. */
      statusId: "setLifeContinuance";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      levelMultiplier: number;
    }
  | {
      statusId: "setSealFocus";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      sealBonusBps: number;
    }
  | {
      statusId: "setRegeneration";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      levelMultiplier: number;
      /** In the cast round, the next round start has not come yet, so one recovery cannot be deducted. */
      pendingStart: boolean;
    }
  | {
      /** Qianji Ling: gains rage at each round end; the id keeps the old name, which the client uses for its icon. */
      statusId: "setEnergyFlow";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      amount: number;
    }
  | {
      statusId: "setImmortality";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
    }
  | {
      statusId: "setImmortalityPhase";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
    }
  | {
      /** Wuliang Husheng Yuan: the next lethal hit leaves 1 HP and consumes the status. */
      statusId: "lifeGuard";
      sourceId: UnitId;
      remainingRounds: number;
      amount: number;
    }
  | {
      /** Counter scope depends on the granting skill. Counters cannot chain. */
      statusId: "counterAttack";
      sourceId: UnitId;
      remainingRounds: number;
      chanceBps: number;
      damageMultiplierBps: number;
      starTalentRetentionUsed?: boolean;
    }
  | {
      /** Xueshi: later physical attacks ignore the target's damage reduction. */
      statusId: "bloodDevour";
      sourceId: UnitId;
      remainingRounds: number;
      damageIgnoreReductionBps: number;
    }
  | {
      /** Jinge Tiema: later sect attacks heal HP by actual damage and skip sect skill self damage. */
      statusId: "goldenIron";
      sourceId: UnitId;
      remainingRounds: number;
      damageRecoveryBps: number;
      noHpCost: boolean;
    }
  | {
      /** Seal immunity status from soul formulas. */
      statusId: "sealImmune";
      sourceId: UnitId;
      remainingRounds: number;
      /** When set, only seals from this sect are blocked. */
      sealSectId?: string;
    }
  | {
      /** Brief seal resistance bonus from Jingxin Shu. */
      statusId: "sealWard";
      sourceId: UnitId;
      remainingRounds: number;
      sealResistanceBps: number;
    }
  | {
      /** Fenglin of the Wuming Gu Fenghu star talent: raises seal resistance; only star talent nodes apply it. */
      statusId: "windLin";
      sourceId: UnitId;
      remainingRounds: number;
      sealResistanceBps: number;
    }
  | {
      /** Group Anshen: immune to debuffs this round. */
      statusId: "abnormalImmune";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Kongchan: immune to divine skill damage. */
      statusId: "rageImmune";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Puti Huyou: fully immune to physical damage. */
      statusId: "physicalImmune";
      sourceId: UnitId;
      remainingRounds: number;
      /** Number of physical immunity hits from Dushi; when unset, treated as the original round-based status. */
      hitsRemaining?: number;
    }
  | {
      /** Dabei Zhou: skill healing and revival recovery received increase. Values are WEGO settings. */
      statusId: "greatCompassion";
      sourceId: UnitId;
      remainingRounds: number;
      healingReceivedBps: number;
    }
  | {
      /** Lingxing: raises spell defense. Values are WEGO settings. */
      statusId: "lingXing";
      sourceId: UnitId;
      remainingRounds: number;
      magicDefenseBonus: number;
    }
  | {
      /** Lianyi: the next Lianhua Dushi always affects two targets. */
      statusId: "lotusIntent";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Heal-over-time status restoring HP and injury at round end. */
      statusId: "regeneration";
      sourceId: UnitId;
      remainingRounds: number;
      hpAmount: number;
      injuryAmount: number;
      /** Round in which Lianhua Dushi was actually attached to the target, to tell the first tick from later ticks after extension. */
      activeFromRound?: number;
      /** Already spread once at round end (9070). */
      spread?: boolean;
    }
  | {
      /** Shengming Hongxi: deals damage over time by target max HP at round end and transfers the actual damage to the source. */
      statusId: "lifeSiphon";
      sourceId: UnitId;
      remainingRounds: number;
      damageBps: number;
      /** Damage cap per target level of native Shengming Hongxi; unset means another linked status. */
      damageCapPerTargetLevel?: number;
      /** Final healing cap per source level of native Shengming Hongxi; unset means another linked status. */
      healingCapPerSourceLevel?: number;
      starTalentFearTriggered?: boolean;
    }
  | {
      /** Xueji revival cooldown; the target cannot be revived again during it. */
      statusId: "reviveCooldown";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Currently selected battle transformation card of Qishier Bian. */
      statusId: "transformation";
      sourceId: UnitId;
      remainingRounds: number;
      cardItemId: string;
      modelId: string;
      statModifiers: Partial<BaseStats>;
      skillId?: string;
    }
  | {
      /** Jinghua Yuan redirects spell attacks taken while active. */
      statusId: "mirrorFlower";
      sourceId: UnitId;
      remainingRounds: number;
      reflectBps: number;
      /** The set version of Jinghua Yuan redirects normal spells to a random living enemy opposite the target. */
      randomEnemyTarget?: boolean;
      /** Pansi Biyou II: this reflection status only turns the first absorbed damage into HP. */
      starTalentRetentionUsed?: boolean;
    }
  | {
      /** Soul erasure marks attacks from the holder as ignoring revive protection. */
      statusId: "soulErasure";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Moyin Shexin: rage and MP spent by the target are scaled up by a multiplier. */
      statusId: "rageTaxed";
      sourceId: UnitId;
      remainingRounds: number;
      multiplierBps: number;
    }
  | {
      /** Cijia Zhou / spell counter: reflects a share of damage taken back to the source. */
      statusId: "thornWard";
      sourceId: UnitId;
      remainingRounds: number;
      reflectBps: number;
      /** Reflects only this damage type; by default reflects both physical and spell. */
      damageKind?: "physical" | "magic";
      maximumPerAttackerLevel?: number;
    }
  | {
      /** Xianyi Yunshang: chance to fully block one spell hit. */
      statusId: "spellGuard";
      sourceId: UnitId;
      remainingRounds: number;
      chanceBps: number;
    }
  | {
      /** Mingjing Feitai: the holder's spells cannot be absorbed, and spell attack rises. */
      statusId: "clearMirror";
      sourceId: UnitId;
      remainingRounds: number;
      magicAttackBonusBps: number;
    }
  | {
      /** Fengsuo: seal hit bonus gained after a divine skill resolves. */
      statusId: "sealFocus";
      sourceId: UnitId;
      remainingRounds: number;
      sealBonusBps: number;
    }
  | {
      /** Qixing Huanhun: the target revives automatically once on falling, consuming the status. */
      statusId: "divineBlessing";
      sourceId: UnitId;
      remainingRounds: number;
      hpPercentBps: number;
    }
  | {
      /** Xianjian intercepts one lethal hit on an ally per round. */
      statusId: "swordGuardian";
      sourceId: UnitId;
      remainingRounds: number;
      triggeredThisRound: boolean;
      /** In Jianling mode, records the next round it can protect; unset in Xianjian mode. */
      availableOnRound?: number;
    }
  | {
      /** Shengsheng Buxi; with Jianyi star force its layers (5 on gain, at most 7) raise sword attack damage. */
      statusId: "lifeBreath";
      sourceId: UnitId;
      remainingRounds: number;
      stacks: number;
    }
  | {
      /** Wuzhuang 11715: Jianyi gained on knockout, consumed after the first crit. */
      statusId: "swordIntent";
      sourceId: UnitId;
      remainingRounds: number;
      criticalChanceBonusBps: number;
      criticalDamageBonusBps: number;
    }
  | {
      statusId: "setRageDiscount";
      sourceId: UnitId;
      remainingRounds: number;
      setId: string;
      discountBps: number;
      baseCostReduction: number;
      used: boolean;
    }
  | {
      statusId: "attackUp";
      sourceId: UnitId;
      remainingRounds: number;
      amount: number;
      /** Percentage attack bonus: converted from the base attack of physical and spell separately. */
      amountBps?: number;
      attackScope: AttackScope;
    }
  | {
      statusId: "attackDown";
      sourceId: UnitId;
      remainingRounds: number;
      amount: number;
      amountBps?: number;
      /** Fixed reduction that applies after the first round; see the same field on defenseDown. */
      amountAfterFirstRound?: number;
      attackScope: AttackScope;
    }
  | {
      statusId: "defenseUp" | "defenseDown";
      sourceId: UnitId;
      remainingRounds: number;
      amount: number;
      amountBps?: number;
      /** After the extra stat reduction of the first round of a Fangcun hit ends, this fixed reduction applies. */
      amountAfterFirstRound?: number;
      defenseScope: AttackScope;
    }
  | {
      statusId: "speedUp";
      sourceId: UnitId;
      remainingRounds: number;
      amount: number;
    }
  | {
      /** Mihuan Shu lowers physical hit rate; magnitude and duration are explicit WEGO settings. */
      statusId: "accuracyDown";
      sourceId: UnitId;
      remainingRounds: number;
      amountBps: number;
    }
  | {
      statusId: "speedDown";
      sourceId: UnitId;
      remainingRounds: number;
      amount: number;
    }
  | {
      statusId: "healingDown";
      sourceId: UnitId;
      remainingRounds: number;
      /** Share taken off healing received: 0.3 means 30% less. Not a flat healing amount. */
      healingReceivedReductionRatio: number;
    }
  | {
      statusId: "healingReversal";
      sourceId: UnitId;
      remainingRounds: number;
      triggeredThisRound: boolean;
    }
  | {
      /** Yinyang Nizhuan: the target does not recover HP, and a set share of healing goes to a random enemy unit. */
      statusId: "healingBlocked";
      sourceId: UnitId;
      remainingRounds: number;
      healingRedirectBps?: number;
    }
  | {
      /** Tianmo Li Huolei Zhan, Shuitu Zhan: spell damage results taken from the two matching elements rise by amountBps. */
      statusId: "fireThunderWeak" | "waterEarthWeak";
      sourceId: UnitId;
      remainingRounds: number;
      amountBps: number;
    }
  | {
      statusId: "damageReduction";
      sourceId: UnitId;
      remainingRounds: number;
      amountBps: number;
      damageKind?: "physical" | "magic";
      /** Set only by node 13045 of Yuezhou Shouyu; normal Yuezhou Shouyu does not grant crit immunity. */
      targetCannotBeCritical?: boolean;
      hitsRemaining?: number;
    }
  | {
      /** Wuming Gu Wuzhen: the text only gives the skill target and extension rounds; the damage boost is a WEGO setting. */
      statusId: "danceFormation";
      sourceId: UnitId;
      remainingRounds: number;
      damageBonusBps: number;
    }
  | {
      /** Lingyue Yuezhou Qixi: crit, crit damage and sneak attack bonuses of BUFF 462. */
      statusId: "lingyueMoonStrike";
      sourceId: UnitId;
      remainingRounds: number;
      criticalChanceBonusBps: number;
      criticalDamageBonusBps: number;
      physicalDamageBonusBps: number;
      ambushDamageBonusBps: number;
      ignoresRebound: boolean;
    }
  | {
      /** Lingyue Yuezhou Lianjue: second action window of BUFF 463 and the Zidian I damage-taken/seal weakness. */
      statusId: "lingyueMoonChain";
      sourceId: UnitId;
      remainingRounds: number;
      incomingDamageBonusBps: number;
      sealVulnerabilityBps: number;
      secondActionPending: boolean;
      /** Zidian I keeps the Lianjue status; read by the queue consumption logic after the second action. */
      persistentAfterAction?: boolean;
    }
  | {
      /** Lingyue Baijie: crit rate buff this round. */
      statusId: "lingyueBaiJie";
      sourceId: UnitId;
      remainingRounds: number;
      criticalChanceBonusBps: number;
    }
  | {
      /** Lingyue Xuhu: untargetable; own damage result bonus and heal on knockout are consumed by the resolver. */
      statusId: "lingyueVoidGuard";
      sourceId: UnitId;
      remainingRounds: number;
      /** Increase to damage results dealt by self during Xuhu. */
      damageBonusBps: number;
      downedRecoveryDamageBonusBps: number;
      forceDownAtRoundEnd: boolean;
      triggeredDowned?: boolean;
    }
  | {
      /** Lingyue Huyou: during Huyou (475) cannot be actively targeted by enemies, but can still be caught by group hits. */
      statusId: "lingyueProtection";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Lingyue Huxin: damage output and defense/spirit ignore of BUFF 470. */
      statusId: "lingyueFoxHeart";
      sourceId: UnitId;
      remainingRounds: number;
      damageBonusBps: number;
      defenseIgnoreBps: number;
    }
  | {
      /** Lingyue Xuandun: damage reduction of BUFF 469, and Zidian II turning damage dealt into healing for the actor. */
      statusId: "lingyueShieldGuard";
      sourceId: UnitId;
      remainingRounds: number;
      damageReductionBps: number;
      damageToHealingBps: number;
      alsoRecoverInjury: boolean;
    }
  | {
      /** Piaomiao Fu is immune to the first attack or curse each round; the temporary star talent immunity keeps one-shot consumption. */
      statusId: "firstAttackImmune";
      sourceId: UnitId;
      remainingRounds: number;
      consumedRound?: number;
      blockedActionId?: string;
    }
  | {
      statusId: "shield";
      standForwardSpeed?: boolean;
      sourceId: UnitId;
      remainingRounds: number;
      amount: number;
    }
  | {
      statusId: "resting";
      sourceId: UnitId;
      remainingRounds: number;
      activeFromRound?: number;
    }
  | {
      /** Skill lock: next round can only normal attack, defend, wait or use items. */
      statusId: "skillLocked";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      statusId: "fatigued";
      sourceId: UnitId;
      remainingRounds: number;
      allowItems?: boolean;
      allowDefensiveCommands?: boolean;
    }
  | {
      statusId: "poison";
      sourceId: UnitId;
      remainingRounds: number;
      /** Damage per tick per stack. */
      damage: number;
      /** Poisons of different kinds can coexist; reapplying the same kind refreshes it. Defaults to summon poison. */
      poisonKind?: PoisonKind;
      /** Magic poison stacks, at most 3, tick damage multiplied by stacks; other poisons are always 1 stack. */
      stacks?: number;
      /** Shixin Gu: poison damage also erodes injury, writing basis points of actual HP lost into injury. */
      injuryBps?: number;
    }
  | {
      /** Fumo Quan: reduces HP at each round end and writes all HP lost into injury; not a poison, so antidotes cannot remove it. */
      statusId: "demonCircle";
      sourceId: UnitId;
      remainingRounds: number;
      damage: number;
    }
  | {
      statusId: "spellMarked";
      sourceId: UnitId;
      remainingRounds: number;
      damage: number;
      damageRatioBps: number;
      damageTakenThisRound: number;
      onlyWhileSealed: boolean;
      /** Number of Leifa talismans stacked by the same source; old statuses without it count as 1. */
      stacks?: number;
    }
  | {
      statusId: "stealthed";
      sourceId: UnitId;
      remainingRounds: number;
      pendingStart?: boolean;
    }
  | {
      /** Formation skill buff (native 610 to 617); `skillId` sets the name and icon. */
      statusId: "formationSkill";
      sourceId: UnitId;
      remainingRounds: number;
      skillId: number;
      damageDealtBps?: number;
      damageTakenBps?: number;
      statModifiers?: Partial<BaseStats>;
      actionSpeedBps?: number;
      /** Tiger heals the ally with the lowest current HP once per action. */
      damageToLowestHealBps?: number;
      speedGapCapBps?: number;
      firstDamageRecovery?: true;
      /** Consumed on the first lethal hit, independently of first-hit recovery. */
      lethalGuard?: true;
      /** Yingji Changkong: can see and attack stealthed units. */
      seesStealth?: true;
    }
  | {
      statusId: "formationColdCamp";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      statusId: "formationEclipse";
      sourceId: UnitId;
      remainingRounds: number;
      firstHealConverted?: true;
    }
  | {
      /** Freeze of Hanfeng Xiying: cannot be attacked and cannot act. */
      statusId: "formationFrozen";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Yeying: the three Anxi skills can be used without stealth, consumed after the skill resolves. */
      statusId: "nightShadow";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Wanshou Changkong: the next Feiji hits one extra target. */
      statusId: "breakAir";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Anxi Biyou I: gained after using a rage skill; attacks ignore part of the target's defense. */
      statusId: "shadowAssault";
      sourceId: UnitId;
      remainingRounds: number;
      defenseIgnoreBps: number;
    }
  | {
      /** Anxi Zidian I: gained every 5 plant poisons applied; Gangqie deals 30% more damage and consumes it. */
      statusId: "poisonErosion";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      statusId: "waveFear";
      sourceId: UnitId;
      remainingRounds: number;
      damage: number;
    }
  | {
      statusId: "thunderCalamity" | "unloadForce" | "thunderWeakness" | "earthWeakness" | "waterWeakness" | "fireWeakness";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Bleeding is separate from poison and is cleared by generic debuff removal skills. */
      statusId: "towerBleeding";
      sourceId: UnitId;
      remainingRounds: number;
      damage: number;
    }
  | {
      /** Fenxin (Lieyan Fenxin): loses damage HP at each round end; attacks by a Lieyan Fenxin carrying spell crit always spell crit. */
      statusId: "burningHeart";
      sourceId: UnitId;
      remainingRounds: number;
      damage: number;
    }
  | {
      /** Yanhun (Shipo Tianjing): single-target physical damage taken down, single-target spell damage taken up, Shipo Tianjing damage up; Zijin Hulu: Zijin Hulu is usable within one round after Jiandang Heshan. */
      statusId: "rockSoul" | "purpleGourd";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Catcher search mark, consumed only by the next attack from its source. */
      statusId: "towerMarked";
      sourceId: UnitId;
      remainingRounds: number;
      damageMultiplierBps: number;
    }
  | {
      /**
       * Wine resistance: applied to self after drinking; drinking again cuts rage gain by remaining rounds (20% at 2 rounds left, 15% at 1 round left).
       * A separate status class: Qingxin-type special skills cannot clear it, only Qingjing Puti and Xiaoyao San can.
       */
      statusId: "wineResistance";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Medicine resistance: effects of medicine and divine skill healing received are reduced; a wine-resistance-class status that only Qingjing Puti and Xiaoyao San can clear. */
      statusId: "medicineDigestion";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Qiankun: 15% chance to be unaffected by stat-type debuffs. */
      statusId: "qiankun";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Defense down from Shedan Jiu: lowers both physical and spell defense until battle end; an alcohol debuff that Qingxin-type special skills cannot clear. */
      statusId: "wineDefenseDown";
      sourceId: UnitId;
      remainingRounds: number;
      amount: number;
    }
  | {
      /** Frenzy of Zuisheng Mengsi: can only randomly normal attack, possibly allies, and damage taken +20%. Both a normal debuff and an alcohol debuff. */
      statusId: "frenzy";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Lingxin Wan: raises seal resistance. */
      statusId: "sealGuard";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Qumo Dan: poison resistance, chance to avoid poison. */
      statusId: "poisonGuard";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Lingxin Wan used on an unsealed target: dizzy, cannot act from activeFromRound. */
      statusId: "dizzy";
      sourceId: UnitId;
      remainingRounds: number;
      activeFromRound?: number;
    }
  | {
      /** Tower rich unit's Fanjian: the target summon redirects enemy skills onto own-side summons this round. */
      statusId: "towerConfused" | "dungeonConfused";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Records that this commoner already filled one field vacancy. */
      statusId: "towerCloneUsed";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** A unit attacked by this thief may damage that thief. */
      statusId: "towerThiefPermit";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      statusId: "venomWard";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /**
       * momentum (physical damage result +20%); shieldQi (physical damage taken -40%);
       * weakened (damage taken +20%); riverUpheavalCast is the consecutive-cast marker of Fanjiang Daohai.
       */
      statusId: "perception" | "dragonBlessingCooldown" | "momentum" | "intimidation" | "shieldQi" | "weakened" | "riverUpheavalCast" | "unyielding" | "stoneSkinOpening" | "concealmentStealth" | "concealmentCooldown" | "distantStrikeUsed" | "sacredTree" | "rainAbundance" | "thickHide" | "lingeringMelody"
        /** Hualong Ding suppression, Suohun: beast-taming skills and soul skills stop working. */
        | "tamingLocked" | "soulLocked";
      sourceId: UnitId;
      remainingRounds: number;
      /** When Shifu enters mid-round, damage reduction starts next round. */
      activeFromRound?: number;
    }
  | {
      /**
       * Hualong Ding soul skill statuses, matching native battle statuses 898 Pofa, 899 Podun, 911 Zhanling, 912 Lipo (debuffs) and
       * 908 Fuchou, 961 Huixiang, 512 Longyuan (special). amountBps is the defense/attack lowered, damage result raised or defense ignored.
       */
      statusId: SoulStatusId;
      sourceId: UnitId;
      remainingRounds: number;
      amountBps: number;
      /** Huixiang takes effect from next round. */
      activeFromRound?: number;
    }
  | {
      /**
       * soulSevered Duanhun (cannot be revived, except by the Ci'en star burst); isolated (first damage taken each round rises, cannot be protected);
       * dragonGaze Longkan Tiandi (can attack stealthed and sneaking units and clears their stealth).
       */
      statusId: "reviveBlocked" | "magicImmune" | "soulSevered" | "banishedYin" | "isolated" | "dragonGaze" | "senluo"
        /** Domain of the Zhenmo boss Xunfeng demon formation: while the caster is on the field, every unit's action speed becomes random each round. */
        | "xunfengDomain"
        /** Guixu Yingbian: the chosen mutant monster, whose damage rises further each round the mutation lasts. */
        | "guixuMutant";
      sourceId: UnitId;
      remainingRounds: number;
      /** Spell shield only blocks enemy attacks; own-side skills still follow their own rules. */
      enemyOnly?: boolean;
    }
  | {
      /** Yun Tianhe Sheri Suolie: damage taken rises, healing received falls. */
      statusId: "hunterMark";
      sourceId: UnitId;
      remainingRounds: number;
      damageTakenBonusBps: number;
      healingReceivedPenaltyBps: number;
    }
  | {
      /** Murong Ziying Jianxia Huzhen: damage taken falls, and damage-up and healing-down debuffs are blocked. */
      statusId: "swordArray";
      sourceId: UnitId;
      remainingRounds: number;
      damageReductionBps: number;
    }
  | {
      /** Illusion seal: cannot use items, other actions as usual; coexists with other seals. */
      statusId: "itemSealed";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Liu Mengli Rumeng: cannot act, wakes immediately on any HP damage. */
      statusId: "lightSleep";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Han Lingsha Mojin Fu: cannot gain any buff while active. */
      statusId: "buffBlocked";
      sourceId: UnitId;
      remainingRounds: number;
    }
  | {
      /** Xia Tongpao Yifen: damage or healing of the next action rises; consumed when the action ends. */
      statusId: "righteousFury";
      sourceId: UnitId;
      remainingRounds: number;
      bonusBps: number;
    };

/** Monster-exclusive tree id; exclusive trees are registered in `monster-ai.ts`. */
export const MONSTER_TREE_IDS = ["star-captain", "zhenmo-boss", "skill-table"] as const;
export type MonsterTreeId = (typeof MONSTER_TREE_IDS)[number];
/**
 * Order categories monsters may issue: skill (sect skills, monster-only skills and normal attack), special (rage skills not tied to a sect), item (medicine from its own item bar).
 * Group Jingxin from Nijing is only carried by support and seal role monsters and bosses; if carried it can be used, regardless of this limit.
 */
export const MONSTER_COMMANDS = ["skill", "special", "item"] as const;
export type MonsterCommand = (typeof MONSTER_COMMANDS)[number];
/** Monster action config: exclusive tree and order permissions; unset items use defaults in `monster-ai.ts`. */
export interface MonsterAiProfile {
  tree?: MonsterTreeId;
  /** Order permissions; default is skills plus specials, no medicine. */
  commands?: readonly MonsterCommand[];
  /** Battle round when the Zhenmo boss entered; the Zhenmo boss tree acts by rounds since entry. */
  anchorRound?: number;
  /** Skill weight table: skill name -> action share (percent), used by the `skill-table` exclusive tree to draw skills. */
  skillWeights?: Readonly<Record<string, number>>;
  /** Boss phase script: lines at set points, a telegraphed big skill next round; scripts are registered in `star-boss-scripts.ts`. */
  bossScript?: BossScriptId;
}

/** Boss phase script id: the five exclusive stars from five-star Tiangang, generic six-star Tiangang, and Yijie Taoxing five-star "Mo" and six-star "Shen". */
export type BossScriptId = string;

/** How a boss's telegraphed big skill resolves; each star's parameters live in the skill definitions of `star-boss-scripts.ts`. */
export type StarBossSkillKind =
  | "multiHit" | "groupSpell" | "groupPhysical" | "guxing" | "chengtian" | "revive" | "seal" | "groupStatus"
  | "fixedGroup" | "currentHpStrike" | "maxHpStrike" | "groupHeal" | "healLowest" | "manaDrain" | "bianshen" | "weather";

export interface StarBossSkillParams {
  /** Combo hit count, group spell wave count or number of units sealed. */
  count?: number;
  /** Number of units used instead while the boss's own HP is at or below half. */
  countWhenHurt?: number;
  /** Spell power; defaults to group spell 240 if unset. */
  power?: number;
  /** Each additional cast in this phase changes power by these basis points (negative decreases), down to 40% at most. */
  powerStepBps?: number;
  /** Physical damage result multiplier. */
  multiplierBps?: number;
  /** Basis points of target max MP drained per group spell wave. */
  mpDrainBps?: number;
  /** Fixed damage = boss level x this value; with `perAlly`, also times the number of own characters on the field. */
  perLevel?: number;
  perAlly?: true;
  /** Fixed damage is halved while boss HP is at or below half. */
  halveWhenHurt?: true;
  /** Rounds of burn applied to one random target after the fixed damage. */
  burnRounds?: number;
  /** HP loss in basis points of the target's current HP or max HP. */
  hpBps?: number;
  /** Restriction category and targets of the seal. */
  restriction?: ActionRestriction;
  targetKind?: "summon";
  /** Group status: cannot use items, or light sleep. */
  statusId?: "itemSealed" | "lightSleep";
  /** Duration in rounds of the status and damage reduction. */
  rounds?: number;
}

/** Lines the boss has spoken this battle: which phase, which round, and whom it named. The next round's big skill follows it. */
export interface BossShoutRecord {
  phaseId: string;
  round: number;
  targetIds?: UnitId[];
  /** Round in which this phase's big skill was actually cast; the boss's phase damage reduction stays active until then. */
  castRound?: number;
}

/** Resolution-time modifiers from formation slots, pet bonuses and the leader; percentages are basis points, ranges roll per damage instance. */
export interface FormationCombatModifiers {
  skillHealingReceivedBps?: number;
  damageDealtBps?: number;
  damageDealtRangeBps?: [number, number];
  /** "Physical and spell damage +X% + Y": applies only to physical and spell damage. */
  physicalMagicDamageBps?: number;
  physicalDamageBps?: number;
  magicDamageBps?: number;
  fixedDamageBps?: number;
  physicalDamageTakenBps?: number;
  physicalMagicFlatDamage?: number;
  /** "Spell damage variance": spell damage gets an extra random increase. */
  magicDamageRangeBps?: [number, number];
  damageTakenBps?: number;
  damageTakenRangeBps?: [number, number];
  physicalMagicDamageTakenBps?: number;
  physicalMagicFlatDamageTaken?: number;
  /** Skill dodge: the reference game's newer name for spell dodge; physical skills use physical dodge only. */
  skillDodgeRateBps?: number;
  /** Shifts the whole entry speed variance range. */
  speedRollShiftBps?: number;
}

/** Formation id is used for counters between sides; formation skill level comes from the leader; summons get pet bonuses via `summon`. */
export interface TeamModifiers extends FormationCombatModifiers {
  formationId: string;
  /** One-based PvE monster position. Slots 1–5 use seat effects, the rest use pet effects. */
  monsterSlot?: number;
  /** Mirroring a summon across teams must start before speed rounding. */
  speedBeforeFormation?: number;
  formationSkillLevel?: number;
  summon?: FormationCombatModifiers & { speedBps?: number };
}

export interface UnitStateBase {
  spirit?: import("./spirits").SpiritLoadout;
  teamModifiers?: TeamModifiers;
  id: UnitId;
  /** True only for characters the server loads from a real human or AI account lineup; enemies, summons and clones are not player characters. */
  playerControlled?: boolean;
  /** Entry time of day of the unit: units present at the start record the battle start time, units called in mid-battle record the resolution time of that round. */
  entryTime?: BattleTime;
  /** Starting units enter on round one. */
  entryRound?: number;
  /** Server seat id in hero dungeons, special ghost attributes and phase untargetable flag. */
  dungeonSeatId?: string;
  dungeonGhost?: boolean;
  /** Only exposed to a side with Soul Lock after masking the opponent loadout. */
  ghostSealTarget?: true;
  untargetable?: boolean;
  /** Monster action config: exclusive tree and order permissions; monsters without an exclusive tree use the role tree for their combat role. */
  aiProfile?: MonsterAiProfile;
  /** Remaining built-in cooldown rounds for each special skill of rage-locked system monsters; usable when zero or unset. */
  rageSkillCooldowns?: Record<string, number>;
  /** A few system monsters skip the built-in special skill cooldown and can use specials every round; cooldown applies by default. */
  rageSkillCooldownFree?: boolean;
  /** System monster MP is always full: skills cost nothing and MP cannot be lowered. */
  mpLocked?: boolean;
  /** Every monster in the tower may have a sect; player summons leave these fields empty. */
  sectId?: string;
  pathId?: string;
  /** Star talent school and learned native nodes fixed at entry; resolution does not read client choices. */
  starTalentPageId?: number;
  starTalentIds?: number[];
  /** Separate native block 10 stat for resonance levels 5/8; not the same as the nodes learnable at level 130. */
  starTalentResonanceEffectId?: number;
  starTalentResonanceLevel?: number;
  /** Star talent accumulators for this battle, saved across rounds with the battle snapshot. */
  starTalentBattle?: {
    lingyue?: import("./star-talent-lingyue").LingyueBattleState;
    guiguDefeatCount?: number;
    guiguEntryGranted?: boolean;
    guiguSoulComboBonusBps?: number;
    guiguChartBlockedRound?: number;
    guiguHadChartActionId?: string;
    guiguChartEffectActionId?: string;
    /** Remaining rounds of the star chart when cast; when an enhanced star chart knocks out a target it is restored from this plus 1 round. */
    guiguChartRounds?: number;
    /** Whether the current star chart has used "kept on knockout" (12312) and "Lingjue costs nothing" (9828). */
    guiguChartKept?: boolean;
    guiguChartFreeUsed?: boolean;
    /** Zongheng 9825: after Lianxing triggers, the damage bonus of the next Xinglei Guanri is pending. */
    guiguThunderReady?: boolean;
    /** Zongheng 9848: distinct targets attacked since the last star chart was gained. */
    guiguAttackedTargetIds?: UnitId[];
    /** Star signs that triggered an effect in this action and disappear after the action. */
    guiguSpentSigns?: { actionId: string; signs: Array<"guiguTanlang" | "guiguPojun" | "guiguQisha"> };
    /** Cangfeng Lanyu II: one exhaustion from Hengsao Tianxia has been waived this battle. */
    tianceWarMarchFatiguePrevented?: boolean;
    /** After Douzhuan Xingyi blocks a skill it grants two rounds of use; stores only the temporary skill and damage stats this node needs. */
    wumingStarShiftCopiedAbility?: {
      abilityId: AbilityId;
      untilRound: number;
      physicalAttack: number;
      spiritualPower: number;
    };
    difuDeathContractUsedPetIds?: UnitId[];
    difuDeathContractCompanionCooldownUntilRound?: number;
    underworldCompanionEvolutionStacks?: number;
    underworldCompanionEvolutionBase?: { maxHp: number; physicalAttack: number; magicAttack: number };
    consecutiveSealFailureCount?: number;
    /** Zhenxie Biyou III: round of the last Xiangmo Ta use, and the consecutive use count up to that round. */
    tiangongSuppressLastRound?: number;
    tiangongSuppressStreak?: number;
    /** Zhenxie brown crystal: rounds in which own seals were removed from each target. */
    tiangongSealRemovedRounds?: Record<UnitId, number>;
    /** Cooldown end round for round-end unsealing by heavy damage (8947/8950). */
    heavyLossUnsealCooldownUntilRound?: number;
    /** Yingfu Zidian II: after a Modi seal fails, the bonus for the next single-target seal is pending. */
    tianmoFluteBonusPending?: boolean;
    /** Yingfu Biyou I: after revealing, the plant poison roll of the next enemy-targeted order is pending. */
    tianmoStealthPoisonPending?: boolean;
    /** Tianshi Chixiao III: times Rumeng Fu has been used this battle. */
    fangcunDreamSealUses?: number;
    /** Tianshi Chixiao I: main target sealed this round. */
    fangcunSealedPrimary?: { round: number; targetId: UnitId };
    fangcunDamageEchoCooldownUntilRound?: number;
    /** Qiankun Chixiao II: cooldown end round of summoning Jianling. */
    wuzhuangSpiritCooldownUntilRound?: number;
    /** Qiankun Chixiao III: end round of the seal bonus after Sixiang Tonggui. */
    wuzhuangTransferSealUntilRound?: number;
    /** Duocui Chixiao II: round of the last damage taken and hits taken that round, plus hits taken the previous round. */
    wumingHitRound?: number;
    wumingHitCount?: number;
    wumingPreviousHitRound?: number;
    wumingPreviousHitCount?: number;
    fangcunBindingLightUses?: number;
    /** Fangcun Zidian III: skill source marker replaced by Luopo Mifu this round. */
    fangcunBindingLightReplacementRound?: number;
    /** Zhouhun Biyou III: character targets knocked out by Taiyi Shenlei, each recorded once per battle. */
    fangcunTaiyiDefeatedHeroTargetIds?: UnitId[];
    /** Rage gains already made this round by Zhouhun Zidian I (11218). */
    fangcunMarkRage?: { round: number; count: number };
    /** Growth count of Leifa Zhengdao: each adds +1 duration round and +10% mark extension chance; plus whether this one has grown already. */
    fangcunThunderOathGrowth?: number;
    fangcunThunderOathGrown?: boolean;
    /** Pansi Wange Biyou I: Hongyan Boming uses this battle; the first-use bonus is consumed once. */
    pansiWangeLamentUses?: number;
    /** Pansi Wange Biyou III: success bonus for the next Hongyan Boming after a divine skill is pending. */
    pansiWangeNextLamentBonusPending?: boolean;
    /** Pansi guard net triggers this battle; consumed by the lethal damage entry. */
    pansiGuardNetTriggerCount?: number;
    /** Round of the last Pansi guard net trigger; at most once per round without Biyou III. */
    pansiGuardNetLastTriggerRound?: number;
    /** Tianmo orange light II: uses of the first three divine skills. */
    tianmoRageSkillUses?: number;
    /** Wuzhuang Qiankun Xiuxin: MP has replaced rage once this battle. */
    wuzhuangXiuxinUsed?: boolean;
    dragonAbyssTalentAttackBonusFlat?: number;
    dragonTidalStarTalentStacks?: number;
    dragonTidalStarTalentStackRound?: number;
    /** Qianlong Zidian II: star power triggers so far this battle (9170). */
    donghaiStarPowerTriggerCount?: number;
    dragonHeartUntilRound?: number;
    /** One-shot chance bonus for the next star talent trigger after Jifeng Zhouyu knocks out a target (9161/9174). */
    donghaiNextStarTalentTriggerBonusBps?: number;
    /** Cooldown end round of the extra cast after a Shuanglong Xizhu knockout (9166). */
    donghaiDoubleDragonExtraCooldownUntilRound?: number;
    /** Permanent spell damage stacks after Shuanglong Xizhu, at most 5 (11608). */
    donghaiTidalPierceDamageStacks?: number;
    /** Qianlong Biyou III: casts remaining in the Leishen zhi Chui star trigger window after a soul formula (at most 3). */
    donghaiThunderHammerStarTriggerUsesRemaining?: number;
    /** End round of the 15% spell damage bonus Qianlong gains at round end or battle start (9107). */
    donghaiSpellSurgeUntilRound?: number;
    /** End round of the 10% spell damage bonus after Qianlong uses a soul formula (9108). */
    donghaiSoulSurgeUntilRound?: number;
    /** Qianlong Chixiao I Juyu stacks, 5 spell damage result each, at most 30 (9127). */
    donghaiGatheringRainStacks?: number;
    /** One-shot Hualong Dianjing state and the gain interval until the next round end (11609/11619). */
    paintDragonEyeUntilRound?: number;
    paintDragonEyeLastGrantRound?: number;
    paintDragonEyeIntervalRounds?: number;
    tiangongThunderStrikeUseCount?: number;
    tiangongThunderStrikeDamageStacks?: number;
    tiangongThunderStrikeDamageUntilRound?: number;
    /** Five-round cooldown end after the Nulei star talent spell combo triggers (8973/8986). */
    tiangongThunderSpellComboCooldownUntilRound?: number;
    /** Uses of star Kuangnu Leizhan; each use permanently adds 5% to damage results (8979). */
    tiangongRageThunderSlashDamageStacks?: number;
    wanshouSkyHuntDefeatStacks?: number;
    /** Five-round cooldown end after Wanshou Pokong is triggered by berserk (9308/9370). */
    wanshouBreakAirCooldownUntilRound?: number;
    /** Wanshou Changkong: end round of the Feiji damage bonus window against pets after knocking out a pet (9374). */
    wanshouSkyHuntPetDamageUntilRound?: number;
    /** Wanshou Nushou: end round of the damage result buff window after Shoushen Kuangnu ends (9396). */
    wanshouBeastRageAftermathUntilRound?: number;
    /** Wanshou Nushou: times star Lanyu II granted Shoushen Futi this battle (9387/11816). */
    wanshouBeastFormGrantCount?: number;
    /** Pojun: hits taken during Yunchou Weiwo, reset when the status ends (8547). */
    tianceBattlePlanHits?: number;
    /** Pojun: round of the last extra damage trigger after Hengsao Tianxia and similar were protected (8552/8514). */
    tianceProtectedBonusRound?: number;
    /** Cangfeng: knockouts by Hengsao Tianxia, each adding +3% exhaustion avoidance (8531). */
    tianceWarMarchKills?: number;
    /** Tianwei: the next Leiting Zhan deals 20% more damage (8966). */
    tiangongThunderCutCharged?: boolean;
    /** Tianwei: end round of the [Tianwei] status (8916). */
    tiangongTianweiUntilRound?: number;
    /** Changkong: end round of doubled Feiji damage bonus after summoning (9361/9313). */
    wanshouSummonedUntilRound?: number;
    /** Changkong: round of the last Feiji lifesteal trigger (9356/9304). */
    wanshouLifestealRound?: number;
    /** Changkong: falling extends Shoushen Futi, once per Futi (9357/9305). */
    wanshouFormDownExtended?: boolean;
    /** Changkong: cooldown end for not entering Wuli after a Feiji knockout (9316). */
    wanshouNoFatigueCooldownUntilRound?: number;
    /** Nushou: round of increased damage after being unsealed during Kuangnu (11813/9329). */
    wanshouRageUnsealedRound?: number;
    /** Nushou: end round of pet damage reduction after the character falls (11809/9342). */
    wanshouPetGuardUntilRound?: number;
    /** Nushou: end round of pet damage bonus after Kuangnu ends (11810/9328). */
    wanshouPetFuryUntilRound?: number;
    /** Anxi: end round of physical damage bonus after knocking out a plant-poisoned target (8830). */
    tianmoPoisonKillUntilRound?: number;
    /** Anxi: plant poisons this unit has applied this battle, for poisonErosion every 5 (11300). */
    tianmoPlantPoisonCount?: number;
    /** Anxi: targets knocked out by Lianyou Zhan or Beici (8832). */
    tianmoMarkedTargetIds?: UnitId[];
    /** Jianyi: cooldown end round of gaining Xingyue at round end (9247/9213). */
    wuzhuangStarMoonCooldownUntilRound?: number;
    /** Fenghu: end round of the damage bonus after a Gushen knockout (9748/9723). */
    wumingHarvestKillUntilRound?: number;
    /** Spell crit stacks from targets not crit by Nuyan group spells, at most 30 (9461/9474). */
    mowangGroupNonCriticalStacks?: number;
    /** Reset timer after Nuyan group spell stacks are full. */
    mowangGroupNonCriticalCapRound?: number;
    /** Permanent spell damage stacks from magic poison knockouts, at most 4 (11900). */
    mowangPoisonKillDamageStacks?: number;
    /** Per-round limited rage gain records of Chihuo and Nuyan. */
    mowangRageThisRound?: { round: number; poisonApplied?: boolean; poisonedHit?: boolean; revived?: boolean; kills?: number };
    /** Targets of this action that carried magic poison before the hit; after a knockout the poison is gone, so post-action resolution reads this record. */
    mowangPoisonedHits?: { actionId: string; targetIds: UnitId[] };
    windLightningTianhuoUsesThisBattle?: number;
    windLightningTianhuoDamageStacks?: number;
    /** Three-round refresh window of Zidian II; stored separately from the Fenglei state window. */
    windLightningTianhuoDamageUntilRound?: number;
    /** Fenglei state: gained at round end, removed after using Jifeng Lei. */
    windLightningStateActive?: boolean;
    /** Round Fenglei was last gained, and targets knocked out by Tianhuo or Jifeng Lei since; each shortens the five-round interval by one. */
    windLightningLastGrantRound?: number;
    windLightningKillsSinceGrant?: number;
    /** Pili: the next Jifeng Lei splashes two targets (11442). */
    windLightningThunderclap?: boolean;
    /** Marks and Yanpo cleared on falling; recorded only when some node needs to read them. */
    marksOnDown?: { actionId: string; marks: StatusInstance[] };
    /** Five-round cooldown end after Zebei Cangsheng Zidian II triggers (8611). */
    wuliangSharedBreathLuohanCooldownUntilRound?: number;
    /** Round of the last Lianhua Dushi cast; used for the interval healing of Ci'en Lanyu I. */
    putuoLastLotusUseRound?: number;
    /** Consecutive rounds without use before the last Lianhua Dushi cast (9001). */
    putuoLotusIdleRounds?: number;
    /** Round of the last Lianxin Liuli use; consecutive use doubles its rage cost (11513). */
    putuoLotusGuardRound?: number;
    /** Cooldown end round of the all-ally Lianhua added on falling (9016). */
    putuoFallenLotusCooldownUntilRound?: number;
    /** Cooldown end round of the rage gain when each own character falls (9022). */
    putuoDownedRageCooldowns?: Record<UnitId, number>;
    /** Trigger round of the rage gain when the Lingyao Jiuzhou carrier knocks out a target (11514). */
    putuoRadianceRageRound?: number;
    /** Zhuzai Lanyu I and III: round in which the low-HP damage reduction triggered (12076, 12077). */
    difuMagicGuardRound?: number;
    difuPhysicalGuardRound?: number;
    /** Mingwang Chixiao II: trigger round of fearing the attacker when hit at low HP (12083). */
    difuLowHpFearRound?: number;
    /** Mingwang Chixiao III: round used by the once-per-round extra curse trigger (9557). */
    difuExtraCurseRound?: number;
    /** Tongling Chixiao III: cooldown end round of the spirit's sacrifice revival (12086). */
    difuCompanionReviveUntilRound?: number;
    /** The star power Shenyou has triggered, so the first-recovery bonus no longer applies (9029). */
    putuoBlessingTriggered?: boolean;
    /** Consecutive Hongyan Boming casts on the same target lower the success rate; shares the snapshot with normal round state. */
    pansiLastLamentUse?: { round: number; targetId: UnitId; consecutiveUses: number };
    fangcunLastDreamRound?: number;
    fangcunChaseSeal?: { round: number; targetId: UnitId };
    /** Own character targets that already got the extra recovery of Huihun Ganlu Biyou II (11517). */
    putuoSoulReviveBonusTargetIds?: UnitId[];
    /** Times Dahai Wuliang turned damage into healing this round (11500). */
    putuoCashoutDamageConversionsThisRound?: number;
    /** Round the Dahai Wuliang damage-to-healing marker belongs to, so it does not carry across rounds. */
    putuoCashoutDamageConversionRound?: number;
    /** Usable round of the Lianyi gained at round end by Putuo Zidian II. */
    putuoLotusIntentUntilRound?: number;
    /** Record of the at-most-once-per-round mid-battle entry trigger of Putuo orange light I. */
    putuoMidBattleSpiritTriggeredRound?: number;
    jadeFan?: boolean;
    treasureRanks?: Record<number, number>;
    treasurePower?: number;
    soulReturns?: number;
    barrierUsed?: number[];
    cupTriggers?: number;
    featherRevives?: number;
    cauldronCharge?: number;
    cauldronKillRound?: number;
    dragonProcs?: { round: number; count: number };
    reverseRound?: number;
    firstSealAction?: string;
    openingPet?: boolean;
    fanReadyRound?: number;
    barrierReadyRound?: Record<number, number>;
    dreamTarget?: UnitId;
    dreamRound?: number;
    /** Cooldown end round of Sanshi Jiachi additionally affecting physical sects (8623). */
    wuliangThreeWorldCooldownUntilRound?: number;
    /** Uses of Qielan Zhanqi this battle; the first three have extra effects (8617). */
    wuliangGalanUses?: number;
    /** Physical damage result bonus in the round of being revived by Chanxin (8684). */
    wuliangReviveDamage?: { round: number; amount: number };
    /** Physical immunity hits remaining on Dushi; star Zidian II adds two. */
    wuliangBodhiPhysicalImmunityRemaining?: number;
    pendingStarRevive?: {
      sourceId: UnitId;
      item?: { slot: number; actionId: string };
      hpAmount: number;
      injuryAmount: number;
      ghostChildEligible?: boolean;
      /** Rage restored together with revival (Kumu Fengchun). */
      rage?: number;
      /** Delayed revival from Lingyue Zidian II, without Chanxin's cleanse and Jiangsheng. */
      withoutBlessing?: boolean;
    };
  };
  /** Entry weapon attack, used by star talent healing results computed from weapon attack. */
  weaponPhysicalAttack?: number;
  role?: "physical" | "spell" | "control" | "support";
  label: string;
  /** Battle unit id of the clone's original; the display name is the same, the clone has its own id. */
  cloneSourceId?: UnitId;
  side: SideId;
  /** Whether defeat may leave this unit available for revival. */
  revivable?: boolean;
  baseStats: BaseStats;
  /** Untransformed panel and original model used when Tianyan reveals a prepared transformation card. */
  transformationBaseStats?: BaseStats;
  transformationBaseModelId?: string;
  hp: number;
  /** Current unrecovered injury; defaults to 0, and does not replace HP. */
  injury?: number;
  mp: number;
  rage: number;
  /** Immutable character level used by level-scaled set effects. */
  level?: number;
  /** Highest of a player character's seven sect skill levels, for contexts not tied to a skill; system units leave it unset and use level + 10. */
  skillLevel?: number;
  /** Player characters: levels of the account's seven sect skills; each skill reads its own slot. */
  sectSkillLevels?: number[];
  /** Strength and magic allocated points, used by Qianji Baizhuan to choose physical or spell attack. */
  attributePoints?: Partial<Record<"vitality" | "strength" | "intellect" | "guard" | "agility", number>>;
  /** Per-skill energy for energy-cost skills, keyed by skill; each cap equals that skill's energy cost, independent of each other. */
  skillEnergy?: Record<AbilityId, number>;
  /** Separate set energy; sect skill costs do not change it. */
  setEnergy?: number;
  /** Character star burst value: cap 100, +10 at each round end while on the field. */
  starBurst?: number;
  /** Round of the last star burst activation; star burst only applies to that round. */
  starBurstRound?: number;
  /** The rage set's first divine skill discount was used this battle; status retriggers do not reset it. */
  setRageFirstUseConsumed?: boolean;
  runeDestinyId?: string;
  runeBattle?: {
    damageRound: number;
    damageTaken: number;
    burstRound: number;
    burstDamageBonus?: number;
    revivedRound: number;
    sealBonus: boolean;
    demonSoulRound?: number;
    celestialReviveRound?: number;
  };
  /** Per-battle record of Hualong Ding soul skills. */
  soulBattle?: SoulBattleState;
  /** Auto-trigger set and piece count copied at battle start. */
  setLoadout?: SetLoadout;
  /** Battle quick bar, stored by slot. */
  combatItemSlots?: Array<InventorySlot | null>;
  /** In Shenmo Tower a summon shares the item bar with its paired character; actual consumption is recorded on the character only. */
  combatItemOwnerId?: UnitId;
  consumablesUsed?: number;
  /** Item bar slots this group (character plus summons) actually used this battle, at most ten; summons use their owner's record. */
  combatItemActivated?: number[];
  /** The item bar comes from one account inventory: each character's slots on the team map to the same inventory slots, and a slot belongs to the first group that uses it. */
  combatItemsFromBackpack?: boolean;
  /** Narrow tower mechanics assigned by the unit's exact catalog seat. */
  towerMechanics?: TowerMechanicId[];
  /** Guixu affixes: enemy units carry all of this battle's affixes; own units carry only affixes that act on our side (Zhiming). */
  guixuAffixes?: GuixuAffixId[];
  /** Stages cleared before this unit's stage in a Guixu chain; Jibian adds damage by it. */
  guixuClearedStages?: number;
  /** Book passives also used by tower monsters that retain hero sect actions. */
  skillIds?: string[];
  /** Lethal unyielding activations consumed during this battle. */
  superBooks?: {
    parrySpent?: boolean; counterSpent?: boolean; shieldQi?: boolean;
    revealedTo?: SideId; dazedThrough?: number;
  };
  unyieldingTriggers?: number;
  /** Nascent spirit Pansi Ling guard net has triggered this battle. */
  nascentGuardNetUsed?: boolean;
  /** Permanent physical damage result bonus gained by Tiance Qianli Benxi this battle (usually at most 30%, raised to 40% by star talent 8523). */
  rushingDamageBonusBps?: number;
  /** Boss immunity for impact and fright book effects. */
  isBoss?: boolean;
  /** The paired hero whose abnormal states cleansing can remove. */
  summonOwnerId?: UnitId;
  /** Aid summons leave at the end of their tenth round. */
  summonAidExpiresRound?: number;
  statuses: StatusInstance[];
  skills?: UnitSkill[];
  /** Presentation model root node id (GLB root); not used in resolution. */
  modelId?: string;
  /** Native character three-color ids; presentation only, not used in battle resolution. */
  nativeDyeColors?: number[];
  /** Player summon adornment tier: 0 none, 1 normal, 2 special; presentation only, not sent when the model is changed. */
  adornment?: 0 | 1 | 2;
  /** Native weapon presentation id, independent of character model identity and battle stats. */
  nativeWeaponAppearanceId?: string;
  wearingJinyi?: boolean;
  /** Separate native color id of the default native weapon; presentation only, not used in battle resolution. */
  nativeWeaponDyeColorId?: number;
  /** Wears native character ornaments (the three ornament slots of reference game characters); presentation only. */
  nativeAdorned?: boolean;
  /**
   * Entry speed variance (basis points). The server rolls once when the unit enters, fixed for the battle; defaults to 0.
   */
  speedRollBps?: number;
  /**
   * Cultivation levels (control for summons). Copied once in the pre-battle snapshot, unchanged in battle;
   * defaults to all four at 0, so old snapshots keep their original damage.
   */
  cultivation?: CultivationLevels;
}

export interface SystemUnitState extends UnitStateBase {
  kind: "system";
  condition: "active" | "downed" | "exited";
}

export interface HeroUnitState extends UnitStateBase {
  kind: "hero";
  condition: "active" | "downed" | "exited";
  /** Immutable loadout data copied into the battle snapshot. */
  sectId?: string;
  pathId?: string;
  role?: "physical" | "spell" | "control" | "support";
  abilityIds?: AbilityId[];
  /** Snapshot of passive ids brought in by equipment at entry; unchanged during battle. */
  equipmentPassiveIds?: string[];
  /** Snapshot of divine skill ids brought in by equipment at entry; also merged into abilityIds. */
  equipmentRageAbilityIds?: string[];
  /** Character bound at recruitment; determines the character skill. Characters in old saves lack this field. */
  characterId?: CharacterId;
  /** Character trait tier (1 to 5), recorded per character identity in the account; defaults to tier 1. */
  characterTier?: number;
  /** Active character skill is usable from this round; unset means usable from the start. */
  characterSkillReadyRound?: number;
  /** Passive with built-in cooldown can trigger again from this round; unset means it can trigger. */
  characterPassiveReadyRound?: number;
  /** Xiahou Jinxuan Guomu Buwang: skill and round each enemy unit last used on him. */
  recalledAbilities?: Record<UnitId, { round: number; abilityId: AbilityId }>;
  /** Friendship with other own characters, keyed by their unit; copied at entry, unchanged for the battle. */
  friendships?: Record<UnitId, number>;
}

/** Per-battle state of PC-client divine beast star upgrades and Super Taotie. */
export interface DivineStarBattle {
  level: number;
  nature?: import("./mhxy-divine-star").DivineNatureId;
  /** Zhuwei: owner damage bonus rolled at entry. */
  cheerBps?: number;
  /** Evolutions so far of Wujing Tianze. */
  evolution?: number;
  /** Jingtun: the owner in its belly. */
  swallowedOwnerId?: UnitId;
}

export interface SummonUnitState extends UnitStateBase {
  beastTaming?: BeastTamingBattleState;
  collectionSummonId?: string;
  inheritedWillBps?: number[];
  secondWindStacks?: number;
  windLeverageStacks?: number;
  blessingUpgrades?: string[];
  starBattle?: DivineStarBattle;
  volunteerUsed?: boolean;
  victoryHits?: number;
  snareCasts?: number;
  emberHits?: number;
  speciesId?: string;
  kind: "summon";
  condition: "active" | "downed" | "ghost" | "exited";
  traits: SummonTrait[];
  ghostReviveHp: number;
  /** Ghost countdown rounds; defaults to Guihun Shu's 5 rounds, Guixu Lunhui uses 3. */
  ghostReviveRounds?: number;
  reviveRoundsRemaining?: number;
  /** Exclusive battle orders usable by the summon; validated by the server when orders lock. */
  abilityIds?: AbilityId[];
  /** Snapshot of the skill book combination from storage, readable by presentation; behavior maps through skills/traits. */
  skillIds?: string[];
}

/** Account-level nascent spirit: keeps sect skills and battle identity, but has no summon skills, capture or beast control fields. */
export interface NascentSpiritUnitState extends UnitStateBase {
  kind: "nascent-spirit";
  condition: "active" | "downed" | "exited";
  modelId: string;
  level: number;
  abilityIds: AbilityId[];
  /** Battlefield nascent spirit slot: 1 is the left summoned-unit slot, 2 the right one. */
  slot: NascentSpiritSlot;
  position: NascentSpiritPosition;
  /** Save id of this account's nascent spirit; distinguishes a different spirit placed in the same slot. */
  spiritId?: string;
  /** Nascent spirit quality; only sets the presentation quality aura, the aptitude bonus is already in the panel. */
  quality?: "blue" | "purple" | "red" | "gold";
  /** Beast-taming skills built in by skill reinforcement and configured by the player, resolved the same way as summons. */
  beastTaming?: BeastTamingBattleState;
}

export type UnitState = SystemUnitState | HeroUnitState | SummonUnitState | NascentSpiritUnitState;

export interface BattleState {
  mode: "pve" | "pvp";
  /** Only ordinary PvE grants the player's side double fixed damage against monsters. */
  ordinaryPvePlayerSide?: SideId;
  /** Hulu Xianfa counts medicine uses this battle per persistent summon identity; recalling and re-summoning do not reset it. */
  gourdMedicineUses?: Record<string, number>;
  /** Rumeng Mifu records consecutive casts per caster and target; used for the later hit rate decay. */
  dreamSealUses?: Record<string, { lastRound: number; consecutiveUses: number }>;
  /** Rounds in which each target received medicine; 2 in one round or 3 over two consecutive rounds triggers medicine resistance. */
  medicineUseRounds?: Record<UnitId, number[]>;
  /** Niepan Chongsheng uses this battle per caster; the next base rage cost temporarily rises by 20. */
  phoenixReturnUses?: Record<UnitId, number>;
  /** Non-self summon targets already handled by Xingshi Zourou this battle; each target can be handled only once. */
  walkingCorpseUsedTargetIds?: Record<UnitId, true>;
  /** Effective uses of Xingshi Zourou per caster this battle; each lowers both defenses by 5%, at most 30%. */
  walkingCorpseCasterUses?: Record<UnitId, number>;
  round: number;
  /** Formation morale per side; at 250 the formation skill can fire; a side without a formation skill does not accumulate. */
  formationMorale?: Partial<Record<SideId, number>>;
  /** Set by the server at entry; old test states without it are treated as daytime. */
  time?: BattleTime;
  /** Lines each boss has spoken this battle, in order. */
  bossShouts?: Record<UnitId, BossShoutRecord[]>;
  units: Record<UnitId, UnitState>;
}

export interface BattleOutcome {
  winner: SideId;
  defeatedSides: SideId[];
  /** round-limit: each world boss battle ends at the round limit. */
  reason: "complete-defeat" | "mutual-defeat" | "all-defend" | "escape" | "round-limit";
  /** When a character actively flees, the side whose whole team retreats. Not set when a summon withdraws alone. */
  escapedSide?: SideId;
  scores?: Record<SideId, number>;
  scoreTieBreak?: boolean;
}

/**
 * Ability IDs are data-owned so new sect paths do not require a resolver change.
 * The runtime registry remains the authority for whether an ID is valid.
 */
export type AbilityId = string;

export const ABILITY_TAGS = ["physical", "spell", "support", "control", "item", "rage", "character", "hidden-weapon"] as const;
export type AbilityTag = (typeof ABILITY_TAGS)[number];
export const TARGET_SIDES = ["none", "ally", "enemy", "any"] as const;
export type TargetSide = (typeof TARGET_SIDES)[number];
/** Target rule of group skills at actual execution (AbilityDefinition.targetSelection). */
export const TARGET_SELECTIONS = ["all-allies", "all-enemies", "selected-plus-random", "selected-plus-lowest-hp-ratio", "lowest-hp-cap",
  "lowest-physical-defense", "lowest-magic-defense", "lowest-defense",
  "highest-physical-attack", "highest-magic-attack", "highest-attack", "highest-speed"] as const;
export type DamageKind = "physical" | "magic" | "poison" | "direct";

/**
 * Damage origin (from the attacker's view):
 * - active: damage from an action, attack or cast by the source unit itself, including counterattacks, pursuits, combos and equipment splash belonging to that action;
 * - passive: damage with no action of its own, such as round-end status resolution, triggered effects (recoil, poison detonation), sharing, backlash and self damage.
 * Note: this is not the same as "passive skills"; a passive skill that triggers a pursuit with its own action still produces active damage.
 */
export type DamageOrigin = "active" | "passive";

export type ReviveLevelFactor = 4 | 5 | 6 | "soul-return" | "lingyue" | "lingyue-ascended";

export type AbilityEffect =
  | { kind: "nativeSkill" }
  | { kind: "escape" }
  | {
      /** Zhenmo boss exclusive skill; resolution is applyZhenmoBossSkill in round/tower.ts. */
      kind: "zhenmoBossSkill";
      skill: "xikan" | "xunfeng" | "tianhuo" | "houtu" | "jiuxiao" | "tianhe" | "nupo";
    }
  | {
      /** Telegraphed big skill of Tiangang and Yijie Taoxing bosses after a phase change; resolution is in round/star-boss.ts. */
      kind: "starBossSkill";
      skill: StarBossSkillKind;
      params?: StarBossSkillParams;
    }
  | {
      /** Moshou Chenggui: spends a share of max HP and converts the actual loss into a shield on another ally. */
      kind: "sacrificeShield";
      hpBps: number;
      remainingRounds: number;
    }
  | {
      kind: "damage";
      damageKind: "physical" | "magic";
      basePower: number;
      /** Charged strike: raises only this attack's panel physical attack, then resolves with the damage result multiplier. */
      attackPowerBonusBps?: number;
      /** Multiplier affecting only this damage result; 10_000 means unchanged. */
      damageMultiplierBps?: number;
      damageTags?: DamageTag[];
      defenseIgnoreBps?: number;
      /** Defense ignore that applies only when the target is a summon. */
      defenseIgnoreSummonBps?: number;
      /** Crit rate bonus from the skill itself. */
      criticalChanceBonusBps?: number;
      /** Physical crit rate multiplier (multiply before adding); 15_000 means 1.5x crit chance. */
      criticalChanceMultiplierBps?: number;
      /** Physical hit bonus built into the skill. */
      hitRateBonusBps?: number;
      /** Hit value per level for physical skills; if unset uses the shared factor, and a few skills set a smaller one to lower hit. */
      skillHitPerLevel?: number;
      /** Always-hit only skips the normal physical hit contest, not separate damage immunity effects. */
      alwaysHits?: boolean;
      /** Share of actual HP lost that also becomes injury. */
      injuryBps?: number;
      /** Share of the damage result taken as self damage (Sheshen Yibo). */
      selfDamageBps?: number;
      /** Max share of max HP the self damage can take (Nupo Jiuxiao); uncapped if unset. */
      selfDamageMaxHpBps?: number;
      /** A follow-up attack after a crit must itself crit to continue chaining (Sheying Kuangxi). */
      chainCriticalFollowUp?: boolean;
      /** Berserk chance bonus and berserk duration from this skill (Qiangchu Rulong). */
      berserk?: { chanceBonusBps: number; remainingRounds: number };
      /** Without a crit, boosts only the first hit's damage. */
      nonCriticalFirstHitBonusBps?: number;
      /** Raises the damage result only for the first of the explicit targets. */
      primaryTargetBonusBps?: number;
      /** When a four-element absorption hits, chance to apply a status to the target; consumes only DamageAbsorbed, not normal shield absorption. */
      onSpellAbsorb?: {
        statusId: "poison";
        remainingRounds: number;
        amount: number;
        chanceBps: number;
      };
      /** Fixed number of pursuits after a first-hit crit; pursuits do not trigger further pursuits. */
      criticalFollowUp?: {
        damageKind: "physical" | "magic";
        basePower: number;
        maxHits: number;
        damageTags?: DamageTag[];
        defenseIgnoreBps?: number;
        defenseIgnoreSummonBps?: number;
      };
      /** Target of healing converted from actual damage; defaults to the caster. */
      sourceHealTarget?: "source" | "lowestAlly";
      sourceHealBps?: number;
      sourceHealOnDefeatBps?: number;
      /** Share of target injury also restored when damage converts to healing. */
      sourceHealInjuryBps?: number;
      sourceHealInjuryOnDefeatBps?: number;
      /** After knocking out a target, applies the given stacking status to the caster. */
      onDefeat?: {
        statusId: "rushing";
        remainingRounds: number;
        stacks: number;
        damageBonusBps: number;
      };
      followUpOnDefeat?: {
        damageKind: "physical" | "magic";
        basePower: number;
        damageTags?: DamageTag[];
        defenseIgnoreBps?: number;
        defenseIgnoreSummonBps?: number;
        chanceBps: number;
      };
      /** After the first hit, chance to add one other living target; a different chance applies when the target was knocked out. */
      extraTarget?: {
        chanceBps: number;
        defeatedTargetChanceBps: number;
      };
    }
  | {
      kind: "multiDamage";
      /** Multi-hit attacks check hit per hit; a dodged hit does not cancel later hits. */
      accuracyCheck: "per-hit";
      /** Hit value per level for physical skills; uses the shared factor if unset. */
      skillHitPerLevel?: number;
      /** Always-hit only skips the normal physical hit contest. */
      alwaysHits?: boolean;
      damageKind: "physical" | "magic";
      basePower: number;
      hits: number;
      hitsBySkillLevel?: ReadonlyArray<{ skillLevel: number; hits: number }>;
      strikeProfile?: "warMarch" | "frenzy";
      hitMultiplierBps?: number;
      damageMultiplierBps?: number;
      /** Hit chance per hit; if unset keeps the original fixed hit count behavior. */
      hitChanceBps?: number;
      /** Basis points deducted from the hit chance for each additional hit. */
      hitChanceDecayBps?: number;
      /** Distributes all hits across targets in turn instead of each target taking the full hit count. */
      distributeHits?: boolean;
      damageTags?: DamageTag[];
      defenseIgnoreBps?: number;
      /** Injury-causing skills: actual HP lost is written into injury at these basis points; skills without it cause no injury. */
      injuryBps?: number;
    }
  | {
      /** Two damage hits; the second can raise the chance of chasing the original target based on whether the first was fully blocked. */
      kind: "twoStageDamage";
      damageKind: "physical" | "magic";
      firstBasePower: number;
      secondBasePower: number;
      sameTargetChanceBps: number;
      blockedSameTargetChanceBps: number;
      damageTags?: DamageTag[];
      defenseIgnoreBps?: number;
      /** The second hit is added only when the source has this status; the status is consumed by this skill. */
      followUpRequiresStatus?: StatusInstance["statusId"];
    }
  | {
      kind: "heal";
      amount: number;
      /** Share of target max HP in a special skill's healing, added to the fixed healing amount. */
      maxHpBps?: number;
      /** Special skill healing cannot exceed target level times this value. */
      maximumPerTargetLevel?: number;
      healingPowerBps?: number;
      /** Self healing multiplier of Zhixue and Zhiyu; currently a WEGO setting. */
      selfMultiplierBps?: number;
      /** Extra injury restored by the same heal; in WEGO V1 only explicitly declared skills trigger it. */
      injuryAmount?: number;
      /** Converts overheal into a shield using this basis-point ratio. */
      overflowShieldBps?: number;
      /** Self-heal skills (Huiqi Shu, Huitian Shu) pick no target and apply to the caster directly. */
      applyTo?: "targets" | "source";
    }
  | {
      /** Adds rage to the target directly (Jingang Numu); the actual amount replays through RageGained and ignores Zhennu. */
      kind: "rageRestore";
      amount: number;
    }
  | {
      /** Restores target MP directly; the actual amount replays through ManaRestored. */
      kind: "manaRestore";
      amount: number;
      maxMpBps?: number;
      perTargetLevel?: number;
      maximumPerTargetLevel?: number;
      /** Self-only skills such as Guiqi Jue pick no target. */
      applyTo?: "targets" | "source";
    }
  | {
      kind: "cleanse";
      mode: CleanseMode;
      maximumStatuses?: number;
      /** Yinhun Busan first clears one status chosen uniformly at random from the candidates. */
      randomSingle?: boolean;
      /** Chance rolled for each remaining candidate status; clears directly if unset. */
      chanceBps?: number;
      excludeStatusIds?: StatusInstance["statusId"][];
      /** Also clears alcohol statuses such as wine resistance and Shedan defense down; only Qingjing Puti enables it, Qingxin-type special skills cannot clear them by default. */
      includeAlcohol?: boolean;
      /** Clears only the caster; clears the chosen targets if unset. */
      applyTo?: "targets" | "source";
    }
  | {
      kind: "revive";
      hpPercentBps?: number;
      hpAmount?: number;
      /** The skill curve replaces hpAmount. An explicit max HP share is added separately. */
      hpLevelFactor?: ReviveLevelFactor;
      /** Special skill revival: fixed HP plus max HP share, capped by target level. */
      maximumPerTargetLevel?: number;
      healingPowerBps?: number;
      /** Extra injury restored on revival. */
      injuryAmount?: number;
      /** Injury restored on revival in basis points of this revival's HP; native revivals without an injury value use 13000 (WEGO setting). */
      injuryHpBps?: number;
      /** Extra injury restored on revival as a share of target max HP. */
      injuryMaxHpBps?: number;
      /** Extra injury restored on revival does not exceed target level times this value. */
      maximumInjuryPerTargetLevel?: number;
    }
  | {
      /** Niepan Chongsheng: revives an ally; the caster keeps 1 HP and 1 max HP and drains all MP. */
      kind: "phoenixReturn";
    }
  | {
      /** Riyue Tonghui: allies gain a shield and defense down, enemies take a physical attack and the caster gains a shield. */
      kind: "sunMoonHarmony";
      enemyBasePower: number;
      magicImmuneRounds: number;
      allyDefenseDownRounds: number;
      allyDefenseDownAmount: number;
    }
  | {
      kind: "drain";
      resource: "hp" | "mp" | "rage";
      amount?: number;
      amountBps?: number;
      chanceBps?: number;
      maximumAmount?: number;
      /** The five Poshi skills drain HP by the target's matching base attribute points; the multiplier is still a temporary WEGO value. */
      targetAttribute?: "vitality" | "strength" | "intellect" | "guard" | "agility";
      attributeMultiplier?: number;
      /** Shengming zhi Shang, lifesteal and Shimo cap the drain by caster level. */
      maximumPerSourceLevel?: number;
      /** Attribute Poshi is capped by the level of the target losing HP. */
      maximumPerTargetLevel?: number;
      excludesSystem?: boolean;
      excludesBoss?: boolean;
      restoreToSource?: boolean;
      /** Meixin restores half of the actual drain; the failure branch still drains target HP. */
      restoreBps?: number;
      failureMaximumPerSourceLevel?: number;
      /** MP damage counts as fixed damage: the drain also adds the caster's fixed damage stat, then is cut at the cap. */
      fixedDamageScaling?: boolean;
    }
  | {
      /**
       * Fixed damage: ignores attack and defense, no variance, no crit, no cultivation.
       * The skill entry scales with caster level, decays with target count, then adds the caster's fixed damage stat.
       * With resource "mp" it hits target MP (MP damage).
       */
      kind: "fixedDamage";
      /** Old basis: rises linearly by character level from 30% to full value at level 99. Not used when perSkillLevel is set. */
      basePower?: number;
      /** Fantasy Westward Journey style basis: skill entry = per-level factor x sect skill level (character level + 10), then times the group attack factor. */
      perSkillLevel?: number;
      resource?: "hp" | "mp";
      /** Injury-causing skills: actual HP lost is written into injury at these basis points. */
      injuryBps?: number;
      /** When injury is only caused with some chance (Leiling Jue 25%), each target rolls separately. */
      injuryChanceBps?: number;
    }
  | {
      kind: "poisonDetonate";
      /** Youdu zhi Shu: resolves the remaining-round damage of the poison on the target at once (at most this many rounds), then clears that poison. Default resolves one tick and does not clear. */
      maximumRounds?: number;
      /** Cap per target for this resolution = target level x this factor. */
      capPerTargetLevel?: number;
    }
  | {
      /**
       * Yihun Dafa: swaps the allowed battle fields between caster and target wholesale.
       * It is the only divine skill in the reference catalog that scalar modifiers cannot express, so it is an explicit primitive,
       * not a general scripting capability.
       */
      kind: "swapCombatSlices";
      fields: Array<"hp" | "mp">;
      swapStatuses?: boolean;
      chanceBps?: number;
      excludesSystem?: boolean;
      restsNextRound?: boolean;
    }
  | {
      /** Self cost of Niepan Chongsheng: fixed damage to self by current HP share, going through the normal knockdown flow. */
      kind: "selfDamage";
      /** Fixed HP cost; uses HP share if unset. */
      amount?: number;
      hpBps: number;
      basis?: "current" | "maximum";
    }
  | {
      /** Drains energy from the given skill and blocks that skill's round-end energy regen while the status lasts. */
      kind: "energyDisruption";
      energyAmount: number;
      remainingRounds: number;
      chanceBps?: number;
    }
  | {
      kind: "sequence";
      effects: AbilityEffect[];
    }
  | {
      /** Narrow formula behavior; formula must be a stable catalog ID. */
      kind: "soulFormula";
      formula: string;
    }
  | {
      /** Transfers normal debuffs unchanged, keeping source and remaining rounds: from target to caster, or caster to target. */
      kind: "statusTransfer";
      mode: "negativeToSource" | "negativeToTarget";
    }
  | {
      kind: "status";
      statusId:
        | "sealed"
        | "exorcismTower"
        | "bound"
        | "thunderShock"
        | "chaosMark"
        | "feared"
        | "confused"
        | "chaosSeal"
        | "fearOnFirstHit"
        | "deathTether"
        | "soulJourney"
        | "poisonInfusion"
        | "beastForm"
        | "beastRage"
        | "petCommand"
        | "rushing"
        | "dragonAbyss"
        | "dodgeBoost"
        | "transformationRevealed"
        | "sealWeakness"
        | "mowangWill"
        | "rageSuppressed"
        | "poisonGuard"
        | "boneFlame"
        | "taunted"
        | "tauntGuard"
        | "moonEcho"
        | "battlePlanning"
        | "guardedRushCharge"
        | "thunderSoul"
        | "flameSoul"
        | "energyBlocked"
        | "setDamageBoost"
        | "setRecoveryBoost"
        | "setResilience"
        | "setSealFocus"
        | "setRegeneration"
        | "setEnergyFlow"
        | "setImmortality"
        | "setImmortalityPhase"
        | "lifeGuard"
        | "counterAttack"
        | "bloodDevour"
        | "goldenIron"
        | "sealImmune"
        | "sealWard"
        | "windLin"
        | "abnormalImmune"
        | "rageImmune"
        | "physicalImmune"
        | "greatCompassion"
        | "lingXing"
        | "lotusIntent"
        | "regeneration"
        | "lifeSiphon"
        | "reviveCooldown"
        | "transformation"
        | "mirrorFlower"
        | "soulErasure"
        | "divineBlessing"
        | "swordGuardian"
        | "lifeBreath"
        | "swordIntent"
        | "setRageDiscount"
        | "attackUp"
        | "attackDown"
        | "defenseUp"
        | "defenseDown"
        | "speedUp"
        | "speedDown"
        | "accuracyDown"
        | "healingDown"
        | "healingReversal"
        | "healingBlocked"
        | "lingeringMelody"
        | "poison"
        | "demonCircle"
        | "spellMarked"
        | "stealthed"
        | "nightShadow"
        | "senluo"
        | "breakAir"
        | "shadowAssault"
        | "poisonErosion"
        | "venomWard"
        | "damageReduction"
        | "danceFormation"
        | "lingyueMoonWind"
        | "lingyueMoonStrike"
        | "lingyueMoonChain"
        | "lingyueBaiJie"
        | "lingyueVoidGuard"
        | "lingyueProtection"
        | "lingyueFoxHeart"
        | "lingyueShieldGuard"
        | "firstAttackImmune"
        | "shield"
        | "resting"
        | "skillLocked"
        | "fatigued"
        | "perception"
        | "dragonBlessingCooldown"
        | "momentum"
        | "intimidation"
        | "unyielding"
        | "stoneSkinOpening"
        | "concealmentStealth"
        | "concealmentCooldown"
        | "distantStrikeUsed"
        | "tamingLocked"
        | "soulLocked"
        | SoulStatusId
        | "towerConfused"
        | "shieldQi"
        | "weakened"
        | "riverUpheavalCast"
        | "sacredTree"
        | "rainAbundance"
        | "thickHide"
        | "reviveBlocked"
        | "magicImmune"
        | "soulSevered"
        | "banishedYin"
        | "isolated"
        | "disoriented"
        | "xunfengDomain"
        | "guixuMutant"
        | "fireThunderWeak"
        | "waterEarthWeak"
        | "dragonGaze"
        | "rageTaxed"
        | "thornWard"
        | "spellGuard"
        | "clearMirror"
        | "sealFocus"
        | "hunterMark"
        | "swordArray"
        | "lightSleep"
        | "itemSealed"
        | "buffBlocked"
        | "qiankun"
        | "righteousFury";
      remainingRounds: number;
      /** Exhaustion after Hengsao allows items; weakness after Beishui Yizhan does not. */
      allowItems?: boolean;
      allowDefensiveCommands?: boolean;
      /** Spell shield only blocks enemy damage. */
      enemyOnly?: boolean;
      requiresStatus?: StatusInstance["statusId"];
      amount?: number;
      amountBps?: number;
      /** healingDown: share taken off healing received, 0.3 means 30% less. */
      healingReceivedReductionRatio?: number;
      /** Injury restored by regeneration each round. */
      injuryAmount?: number;
      /** Actual application round of the heal-over-time status. */
      activeFromRound?: number;
      /** Share of healing redirected by Yinyang Nizhuan; 10_000 means all of it. */
      healingRedirectBps?: number;
      /** Injury share of poison-type statuses (Shixin Gu). */
      injuryBps?: number;
      /** Poison kind; inferred from the poisoner's source if unset. */
      poisonKind?: PoisonKind;
      /** Damage per tick = per-level factor x caster sect skill level (Fumo Quan); overrides amount when set. */
      amountPerSkillLevel?: number;
      /** Zhige and group Zhige lower attack by the target's level. */
      amountPerTargetLevel?: number;
      maximumPerAttackerLevel?: number;
      /** Share of max HP restored when Qixing Huanhun triggers. */
      hpPercentBps?: number;
      attackScope?: AttackScope;
      defenseScope?: AttackScope;
      /** Seal-type statuses: base hit chance when the caster's sect skill level equals the target level. */
      chanceBps?: number;
      /** Seal-type statuses: the skill's own percentage modifier, added to or subtracted from the hit chance from the level curve. */
      sealChanceBonusBps?: number;
      /** Seal-type statuses: always take effect with the attack, missing only when this physical attack is dodged. */
      sealAlwaysHits?: boolean;
      /** Seal-type statuses: duration varies with caster sect skill level, one more round once the threshold level is reached. */
      sealRoundsBySkillLevel?: boolean;
      /** Duration by caster sect skill level; the highest reached row replaces remainingRounds. */
      roundsBySkillLevel?: ReadonlyArray<{ skillLevel: number; rounds: number }>;
      /** Set curses are consumed by the first hit taken each round; normal sect effects do not set this. */
      oncePerRound?: boolean;
      /** Remaining hits of the Dushi physical immunity status. */
      hitsRemaining?: number;
      /** The main target always gets the status; other chosen targets each roll this chance. */
      secondaryChanceBps?: number;
      /** Group Shoubei: damage reduction rises with the number of living allies missing from the caster's team. */
      missingAllyBonusBps?: number;
      /** After a missed seal, at most one more identical seal roll. */
      retryOnResist?: boolean;
      /** Applies the status only to the first chosen main target. */
      primaryOnly?: boolean;
      /** Applies the status only to chosen targets other than the first. */
      secondaryOnly?: boolean;
      physicalOnly?: boolean;
      hitRateBonusBps?: number;
      damageBonusBps?: number;
      damageRatioBps?: number;
      /** Count of stackable statuses such as Leifa talismans; treated as the existing single-stack status if not given. */
      stacks?: number;
      /** Spell attack share Longyuan adds in the base calculation of sect group spells. */
      magicAttackBonusBps?: number;
      onlyWhileSealed?: boolean;
      damageKind?: "physical" | "magic";
      targetCannotBeCritical?: boolean;
      /** Existing transformation card snapshot selected by transformation. */
      cardItemId?: string;
      modelId?: string;
      statModifiers?: Partial<BaseStats>;
      transformationSkillId?: string;
      setId?: string;
      /** Share of spell damage redirected by Jinghua Yuan. */
      reflectBps?: number;
      /** The Jinghua Yuan set uses a random enemy target; soul formula Jinghua Yuan always returns to the caster. */
      randomEnemyTarget?: boolean;
      /** Used only by the beast god set beast form; normal sect and summon beast forms leave it unset. */
      physicalAttackBonusBps?: number;
      /** Restrict seal immunity to seals cast by one sect when set. */
      sealSectId?: string;
      /** Fraction of incoming damage reduction ignored by bloodDevour. */
      damageIgnoreReductionBps?: number;
      /** Damage recovery and self-damage suppression for goldenIron. */
      damageRecoveryBps?: number;
      noHpCost?: boolean;
      /** Sect spell damage bonus and two-way risk parameters of the Mowang Shan Rongyi status. */
      incomingDamageBonusBps?: number;
      criticalChanceBonusBps?: number;
      criticalDamageBonusBps?: number;
      sealVulnerabilityBps?: number;
      /** Physical sneak attack, defense ignore, healing conversion and lifecycle fields of Lingyue statuses. */
      physicalDamageBonusBps?: number;
      ambushDamageBonusBps?: number;
      defenseIgnoreBps?: number;
      damageToHealingBps?: number;
      alsoRecoverInjury?: boolean;
      downedRecoveryDamageBonusBps?: number;
      forceDownAtRoundEnd?: boolean;
      triggeredDowned?: boolean;
      secondActionPending?: boolean;
      persistentAfterAction?: boolean;
      ignoresRebound?: boolean;
      /** Multiplier on later rage gains of the Mowang Shan Fennian status. */
      rageGainMultiplierBps?: number;
      /** Attached to energyBlocked for the Guiying Chanshen rage ban, so rageSuppressed is not reused. */
      blocksRage?: boolean;
      /** Later poisoning parameters of the Mowang Shan Guyan status. */
      poisonChanceBps?: number;
      poisonRemainingRounds?: number;
      poisonDamage?: number;
      /** Source-limited damage taken reduction of Youming Difu Heian Huchi. */
      damageReductionBps?: number;
      /** Seal resistance bonus of the curse status. */
      sealResistanceBps?: number;
      /** Native death tether marker of the Mingwang route; old sources do not set it. */
      nativeCurse?: boolean;
      /** Native Shengming Hongxi damage cap per target level. */
      damageCapPerTargetLevel?: number;
      /** Native Shengming Hongxi final healing cap per source level. */
      healingCapPerSourceLevel?: number;
      restriction?: ActionRestriction;
      abilityId?: AbilityId;
      /** Flat damage added per stack per level; only for thunderSoul/flameSoul. */
      damagePerLevel?: number;
      /** Hunyin stack cap; only for thunderSoul/flameSoul. */
      maxStacks?: number;
      /** Follow-up target locked by charge-type statuses; read only by explicitly declared skills. */
      targetId?: UnitId;
      applyTo?: "targets" | "source";
    }
  | {
      /** Summons a WEGO built-in battle unit. */
      kind: "summon";
      summonId: "swordGuardian" | "swordSpirit" | "underworldCompanions" | "mountainSpirit";
      label: string;
    }
  | {
      kind: "dragonBlessing";
      shieldBps: number;
      remainingRounds: number;
      cooldownRounds: number;
    }
  | {
      /** Qianji Baizhuan: rolls whether to gain one, two or three Qianji statuses, which ones drawn at random. */
      kind: "setKaleidoscope";
      remainingRounds: number;
      /** Chance of exactly two; the chance of all is separate. */
      twoStateChanceBps: number;
      allStateChanceBps: number;
      damageBonusBps: number;
      criticalChanceBonusBps: number;
      criticalDamageBonusBps: number;
      rageAmount: number;
    };

export interface AbilityDefinition {
  nativeSkillId?: number;
  /** Star talent active skill: only characters who lit the matching star talent node (skillId) get it. */
  starTalentSkillId?: number;
  requiredRealm?: import("./world/experience-curve").PlayerRealm;
  requiresLingjue?: true;
  id: AbilityId;
  label: string;
  /** Usable only on other allies, not self (Jingang Numu). */
  excludesSelf?: boolean;
  description?: string;
  sectId?: string;
  pathId?: string;
  tags: AbilityTag[];
  /** Seal category from the sect skill definition; used for the cast condition of passive sets. */
  sealSpell?: boolean;
  /** Ranged physical does not trigger melee-only summon skills; normal attack defaults to melee. */
  physicalRange?: "melee" | "ranged";
  /** Multi-target damage hits simultaneously or one by one; default simultaneous, and multi-hit damage reads current stats per hit. */
  damageDelivery?: "simultaneous" | "sequential";
  mpCost: number;
  /** MP cost of skills with a multiplier = skill level x multiplier; mpCost is only the max-level reference value. */
  mpCostMultiplier?: number;
  /** Minimum skill level required by a normal sect skill; sect skill level is character level plus ten. */
  minimumSkillLevel?: number;
  energyCost?: number;
  /** Maximum stored uses, independent of entry energy. Defaults to one. */
  energyCharges?: number;
  /** Element of four-element spells; targets can absorb by element. Spells without an element cannot be absorbed. */
  element?: SpellElement;
  rageCost?: number;
  /** Marks the skill affected by the first-use discount of Kuanghua Nuyi. */
  divineSkill?: boolean;
  targetSide: TargetSide;
  /** Normal attack may manually target another living ally, resolving at one tenth damage. */
  canTargetAllies?: boolean;
  /** Orders such as Yushou Jue can only target summons, not characters or system monsters. */
  targetKind?: UnitKind;
  /** This skill can directly target stealthed units; by default the caster's perception rules still apply. */
  canTargetHidden?: boolean;
  /** Normal target cap; the all-allies rule covers every qualifying own unit. */
  maximumTargets: number;
  /** Target rule of group skills at actual execution. */
  targetSelection?: (typeof TARGET_SELECTIONS)[number];
  /** Summon group spells: target cap while the caster is below level 30 (2 targets from level 0, 3 targets from level 30). */
  maximumTargetsBelowLevel30?: number;
  /** Jianqi Sishe hits two targets at levels 30 to 59, and uses the normal cap from level 60. */
  maximumTargetsBelowLevel60?: number;
  /**
   * Number of targets hit automatically by sect skill level (character level + 10); for example Xiuluo Zhuihun hits 2/3/4/5 targets at levels 25/50/75/100.
   * Normal group spells keep the manually chosen main target and fill the rest randomly; other skills keep their own selection rules.
   */
  targetsBySkillLevel?: ReadonlyArray<{ skillLevel: number; targets: number }>;
  /** targetsBySkillLevel applies only when the main target is a system character (Leiling Jue). */
  targetsBySkillLevelVsSystemOnly?: boolean;
  targetsBySkillLevelVsPveOnly?: boolean;
  minimumTargets?: number;
  randomTargetCount?: {
    minimum: number;
    maximum: number;
  };
  /** Number of extra targets; group protection sorts by defense, normal group spells pick randomly, others fill by speed. */
  additionalTargetCount?: number;
  /** Ignores the group attack rule: with several targets each still resolves as single-target, without the group attack factor. */
  ignoresGroupAttackRule?: boolean;
  targetConditions?: TargetCondition[];
  /** Only summons granted this id by the battle snapshot may submit it. */
  summonOnly?: boolean;
  /** Can only be submitted while carrying this status; the server checks again at execution. */
  requiresStatus?: StatusInstance["statusId"];
  /** Consumes one given positive status once the skill starts resolving successfully. */
  consumesStatus?: StatusInstance["statusId"];
  /** When the required status is missing, first enters the minimal charge lifecycle declared by the skill. */
  prepareIfMissingStatus?: boolean;
  /** When the required status is missing, use this skill this round instead (Wanshou Ling beast form skills automatically use Shoushen Futi first when not transformed). */
  missingStatusFallbackAbilityId?: AbilityId;
  /** Required current HP threshold for executing the ability, in basis points. */
  minimumHpBps?: number;
  /** Maximum current HP threshold for executing the ability, in basis points. */
  maximumHpBps?: number;
  /** The skill's own action speed multiplier; defaults to 100%. */
  actionSpeedMultiplierBps?: number;
  /** Action priority; higher goes before all lower-priority actions, ties compare speed. Defaults to 0. */
  actionPriority?: number;
      /** The character skill belongs only to this character; other units cannot use it. */
      characterId?: CharacterId;
  /** Soul formula definitions are dispatched by stable formula ID; ordinary skills omit this. */
  soulFormula?: boolean;
  effect?: AbilityEffect;
}

export interface RoundOrder {
  /** Collection id of the own summon called in battle. */
  summonId?: string;
  /** Id of this account's nascent spirit called in battle. */
  spiritId?: string;
  actorId: UnitId;
  abilityId: AbilityId;
  targetIds?: UnitId[];
  /** Target skill required by sect disruption skills; not a normal action target. */
  targetAbilityId?: AbilityId;
  /** Lingyue Yuezhou Lianjue: the second normal attack or skill order added after the first action succeeds. */
  lingyueSecondOrder?: {
    abilityId: AbilityId;
    targetIds?: UnitId[];
    targetAbilityId?: AbilityId;
  };
  /** Existing transformation card selected for Seven-Two Changes; omitted means battle randomness. */
  transformationCardId?: string;
  itemSlot?: number;
  /** Xiahou Jinxuan Yunchou Weiwo: right after his action this round, this ally acts. */
  planAllyId?: UnitId;
  /** Activates this school's star burst with this order: the cost is deducted at round start, taking no action. */
  starBurst?: true;
  /** Fires this side's formation skill with this order: resolves at round start when morale is full, taking no action. */
  formationSkill?: true;
  /** The boss speaks with this order and enters a new phase: spoken at round start, taking no action; filled only by the monster action program, not accepted from player order parsing. */
  bossShout?: { phaseId: string; targetIds?: UnitId[] };
}

export type RoundOrders = RoundOrder[];

export type ActionSkipReason =
  | "dizzy"
  | "stealthed"
  | "downed"
  | "ghost"
  | "exited"
  | "sealed"
  | "exorcism-tower"
  | "resting"
  | "skill-locked"
  | "fatigued"
  | "insufficient-mp"
  | "insufficient-energy"
  | "insufficient-hp"
  | "excess-hp"
  | "swallowed"
  | "insufficient-rage"
  | "unavailable-ability"
  | "empty-consumable-slot"
  | "no-valid-target"
  | "asleep"
  | "character-skill-cooldown"
  | "rage-skill-cooldown";

export interface RoundResult {
  nextState: BattleState;
  events: BattleEvent[];
  outcome: BattleOutcome | null;
}

interface EventMeta {
  tickId?: string;
  eventId: string;
  round: number;
}

type DamageTrigger = "poison-detonation" | "healing-reversal" | "bound" | "life-guard" | "sword-guardian" | "divine-blessing" | "last-stand"
  | "thorn-ward" | "equipment-splash" | "equipment-follow-up" | "guaxiang-chase" | "self-sacrifice"
  | "taming-chain" | "taming-agility" | "taming-victory" | "taming-counter" | "taming-struggle"
  | "counterattack" | "magic-counterattack" | "reflection" | "combo" | "magic-combo" | "pursuit" | "distant-strike" | "flame-slash" | "first-strike" | "desperate-strike" | "execute" | "rune-destiny"
  | "protect" | "ancient-charm" | "guixu-link" | "treasure-follow-up" | "auto-protect" | "shadow-raid" | "puppet-chase" | "element-mastery" | "azure-luan" | "victory-rush" | "soul-snare" | "falling-embers" | "thunder-calamity";

export type BattleEvent = EventMeta & BattleEventInput;

export type BattleEventInput =
  | { type: "RoundStarted"; orderCount: number }
  /** Boss speaks and enters a new phase; abilityId is the big skill for next round (unset when only speaking without a skill change), targetIds are the named targets. */
  | { type: "BossShouted"; unitId: UnitId; phaseId: string; speaker: string; line: string; abilityId?: AbilityId; targetIds?: UnitId[] }
  | { type: "StarBurstActivated"; unitId: UnitId; cost: number; before: number; after: number }
  | { type: "FormationSkillActivated"; side: SideId; actorId: UnitId; skillId: number; level: number; moraleBefore: number }
  | { type: "FormationMoraleChanged"; side: SideId; before: number; after: number }
  | {
      type: "ActionSelected";
      actionId: string;
      actorId: UnitId;
      abilityId: AbilityId;
      effectiveSpeed: number;
    }
  | {
      type: "ActionSkipped";
      actionId: string;
      actorId: UnitId;
      abilityId: AbilityId;
      reason: ActionSkipReason;
    }
  | {
      type: "ActionForced";
      actionId: string;
      actorId: UnitId;
      requestedAbilityId: AbilityId;
      forcedAbilityId: AbilityId;
    }
  | {
      type: "TargetsSelected";
      actionId: string;
      actorId: UnitId;
      abilityId: AbilityId;
      targetIds: UnitId[];
      selectionRule: "scripted" | "scripted-plus-sect-profile" | NonNullable<AbilityDefinition["targetSelection"]>;
    }
  | {
      type: "TargetRedirected";
      actionId: string;
      actorId: UnitId;
      requestedTargetId: UnitId;
      forcedTargetId: UnitId;
      reason: "taunted" | "tower-guard" | "protect" | "target-defeated" | "target-hidden" | "status-present" | "star-talent-target-priority" | "nature-conceal";
    }
  | {
      type: "TargetCountRolled";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      minimum: number;
      maximum: number;
      rollBps: number;
      targetCount: number;
    }
  | {
      type: "ActionStarted";
      /** True only when a planned order starts; automatic continuations at round start are not extra actions. */
      rootAction?: boolean;
      actionId: string;
      actorId: UnitId;
      abilityId: AbilityId;
      mpCost: number;
      mpBefore: number;
      mpAfter: number;
      energyCost: number;
      /** Energy before and after: set energy when set energy is used, otherwise the energy of skill `energyAbilityId`; 0 when no energy is spent. */
      energyBefore: number;
      energyAfter: number;
      /** Skill whose energy was spent; skills swapped in by star talents are recorded under the original skill. Omitted when no skill energy is spent. */
      energyAbilityId?: AbilityId;
      rageCost?: number;
      rageBefore?: number;
      rageAfter?: number;
      itemSlot?: number;
      itemId?: string;
    }
  | {
      /** Emitted after the item's primary effect succeeds. ActionStarted alone never authorizes a debit. */
      type: "ConsumableUsed";
      actionId: string;
      actorId: UnitId;
      itemId: string;
      slotIndex: number;
      /** Quality of a medicine with quality; its effect is computed from it. */
      quality?: number;
      remainingQuantity: number;
      consumablesUsed: number;
      /** Yaoling: no item slot was consumed this time. */
      free?: boolean;
    }
  | {
      type: "EnergyRestored";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      itemId: string;
      amount: number;
      energyBefore: number;
      energyAfter: number;
    }
  | {
      type: "EnergyRegenerated";
      resource?: "set";
      targetId: UnitId;
      /** Skill whose energy regenerated; omitted for set energy. */
      abilityId?: AbilityId;
      amount: number;
      energyBefore: number;
      energyAfter: number;
      condition: UnitState["condition"];
    }
  | {
      type: "EnergyDrained";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      abilityId: AbilityId;
      amount: number;
      energyBefore: number;
      energyAfter: number;
    }
  | {
      type: "EnergyRegenerationBlocked";
      targetId: UnitId;
      abilityId: AbilityId;
      preventedAmount: number;
      energyBefore: number;
      energyAfter: number;
      condition: UnitState["condition"];
    }
  | {
      type: "SetTriggered";
      actionId: string;
      sourceId: UnitId;
      setId: string;
      pieceCount: number;
      probabilityBps: number;
      rollBps: number;
      energyCost: number;
      energyBefore: number;
      energyAfter: number;
      damageKind?: "physical" | "magic";
      damageBonusBps?: number;
      criticalChanceBonusBps?: number;
    }
  | {
      type: "DamageApplied";
      actionId?: string;
      /** Skill that caused this damage; for skill damage without an action, such as round-end Shenxiao Leifa, the client plays the skill effect from it. */
      abilityId?: AbilityId;
      sourceId: UnitId;
      targetId: UnitId;
      damageKind: DamageKind;
      /** Active or passive damage; healing, Qianli Benxi stacks and similar only count active damage. */
      damageOrigin?: DamageOrigin;
      amount: number;
      hpBefore: number;
      hpAfter: number;
      attackerPower?: number;
      defenderGuard?: number;
      element?: SpellElement;
      absorbedElement?: number;
      damageSteps?: { stage: string; before: number; after: number }[];
      reductionSources?: { source: string; amount: number; private?: boolean }[];
      /** Server-resolved amounts at the cultivation, skill-result and battle stages. */
      damageStages?: {
        base: number;
        skill: number;
        cultivation: number;
        skillResultBonusBps: number;
        spellFluctuationBps?: number;
        spellAdjustedAmount?: number;
        skillResult: number;
        battleBonusBps: number;
        battle: number;
        incomingBonusBps: number;
        incoming: number;
        reductionBps: number;
        reduced: number;
      };
      temporaryAttackBonusBps?: number;
      judgmentDamageBonusBps?: number;
      basePower: number;
      varianceBps?: number;
      preVarianceAmount?: number;
      /** Total damage up/down from character skills and character passives (basis points). */
      characterDamageModifierBps?: number;
      hitIndex?: number;
      injuryApplied?: number;
      injuryBefore?: number;
      injuryAfter?: number;
      /** Damage result multiplier of this skill hit, for replaying one-off penalties or boosts. */
      damageMultiplierBps?: number;
      damageReductionBps?: number;
      damageIgnoreReductionBps?: number;
      outgoingDamageReductionBps?: number;
      damageBonusBps?: number;
      setDamageBonusBps?: number;
      /** Flat damage bonus from Lingxiao Hunyin by caster level and stacks. */
      soulDamageBonus?: number;
      /** Damage result increase from the Jianyi route by the number of own debuffs. */
      swordIntentDamageBonusBps?: number;
      /** Sect attack damage bonus during Tianmo Anxi stealth. */
      tianmoStealthDamageBonusBps?: number;
      /** Damage result increase of Leifa sect spells on the Qixing Zhouhun route. */
      qixingCurseDamageBonusBps?: number;
      /** Physical damage result increase from the Tiance Chizhan status. */
      tianCeRushingDamageBonusBps?: number;
      /** Sect spell damage bonus from the Mowang Shan Rongyi status. */
      mowangWillDamageBonusBps?: number;
      /** Own damage taken increase from the Mowang Shan Rongyi status. */
      mowangWillIncomingDamageBonusBps?: number;
      /** Damage taken reduction of Youming Difu Heian Huchi against the taunt source. */
      tauntGuardDamageReductionBps?: number;
      summonDamageBonusBps?: number;
      /** Damage-result bonus from tower mechanics, separate from gear and sect bonuses. */
      towerDamageBonusBps?: number;
      firstHitDamageBonusBps?: number;
      primaryTargetDamageBonusBps?: number;
      defenseIgnoreBps?: number;
      damageTags?: DamageTag[];
      shieldAbsorbed?: number;
      runeDamageBonusBps?: number;
      runeDamageBonusFlat?: number;
      runeReductionBps?: number;
      /** Fixed result value the summon rune adds to this damage. */
      summonRuneDamageBonusFlat?: number;
      /** Reduction triggered this round by the summon bagua on this damage taken. */
      summonRuneReductionBps?: number;
      trigger?: DamageTrigger;
      /** Temporary attack increase from an equipment surge, before defense. */
      equipmentSurgeBonusBps?: number;
      /** Size of this reduction from block / enhanced defense / lucky number. */
      equipmentReductionBps?: number;
      critical?: boolean;
      criticalMultiplierBps?: number;
      /** Cultivation difference: physical is attack cultivation - defense cultivation, spell is spell cultivation - spell resistance cultivation. */
      cultivationDelta?: number;
      /** Damage result multiplier from the cultivation difference; 10_000 means no difference. */
      cultivationMultiplierBps?: number;
      /** Flat damage bonus from the cultivation difference; may be negative. */
      cultivationFlatBonus?: number;
    }
  | {
      type: "DamageEvaded";
      trigger?: DamageTrigger;
      hitIndex?: number;
      actionId?: string;
      sourceId: UnitId;
      targetId: UnitId;
      damageKind: DamageKind;
      probabilityBps: number;
    }
  | {
      type: "ShieldAbsorbed";
      abilityId?: AbilityId;
      hitIndex?: number;
      shieldSourceId: UnitId;
      sourceSkillId?: string;
      actionId?: string;
      sourceId: UnitId;
      targetId: UnitId;
      amount: number;
      remaining: number;
    }
  | {
      type: "DamagePrevented";
      trigger?: DamageTrigger;
      hitIndex?: number;
      actionId?: string;
      sourceId: UnitId;
      targetId: UnitId;
      damageKind: DamageKind;
      reason: "magic-immune" | "rage-immune" | "physical-immune" | "first-attack-immune" | "thief-restriction" | "clear-mirror" | "ghost" | "void-guard" | "lingyue-protection" | "formation-frozen" | "flower-graft";
    }
  | {
      type: "HealApplied";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      amount: number;
      hpBefore: number;
      hpAfter: number;
      basePower?: number;
      healingPowerBps?: number;
      healingReceivedBps?: number;
      /** Written only for recovery actually converted by lifesteal (physical, or a divine weapon's magic one); normal healing does not set it. */
      healSource?: "lifesteal";
    }
  | {
      /** Absorbed damage and effective healing are distinct. */
      type: "DamageAbsorbed";
      trigger?: DamageTrigger;
      abilityId?: AbilityId;
      hitIndex?: number;
      healed: number;
      absorbSources?: string[];
      actionId?: string;
      sourceId: UnitId;
      targetId: UnitId;
      element: SpellElement;
      amount: number;
      hpBefore: number;
      hpAfter: number;
    }
  | {
      type: "HealPrevented";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      amount: number;
      reason: "healing-blocked";
    }
  | {
      type: "HealRedirected";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      redirectedTargetId: UnitId;
      intendedAmount: number;
      amount: number;
      redirectBps: number;
      rollBps: number;
    }
  | {
      type: "InjuryRestored";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      amount: number;
      injuryBefore: number;
      injuryAfter: number;
    }
  | {
      type: "ManaDrained";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      amount: number;
      mpBefore: number;
      mpAfter: number;
    }
  | {
      type: "ManaRestored";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      itemId?: string;
      amount: number;
      mpBefore: number;
      mpAfter: number;
    }
  | {
      type: "RageGained";
      /** Active actions such as Jingang Numu and drinking carry the action id; hits taken and passive sources do not. */
      actionId?: string;
      sourceId: UnitId;
      targetId: UnitId;
      amount: number;
      rageBefore: number;
      rageAfter: number;
    }
  | {
      /** Super Taotie evolves in battle; stage is the number of evolutions so far. */
      type: "SummonEvolved";
      actionId: string;
      targetId: UnitId;
      stage: number;
      modelId: string;
      reason: "round-end" | "knockout" | "law-of-jungle";
    }
  | {
      /** Jingtun: released means the owner returns to the field after Taotie leaves. */
      type: "OwnerSwallowed";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      released?: true;
    }
  | {
      type: "SummonCreated";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      label: string;
    }
  | {
      type: "RageDrained";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      amount: number;
      rageBefore: number;
      rageAfter: number;
    }
  | {
      type: "StatusApplied";
      dispellable?: boolean;
      poisonKind?: PoisonKind;
      sourceSkillId?: string;
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      statusId: StatusInstance["statusId"];
      remainingRounds: number;
      amount?: number;
      amountBps?: number;
      damageReductionBps?: number;
      damageIgnoreReductionBps?: number;
      sealSectId?: string;
      sealResistanceBps?: number;
      /** Spell shield only blocks enemy attacks; native scope field for event replay. */
      enemyOnly?: boolean;
      attackScope?: AttackScope;
      defenseScope?: AttackScope;
      damageKind?: "physical" | "magic";
      targetCannotBeCritical?: boolean;
      restriction?: ActionRestriction;
      abilityId?: AbilityId;
      /** Semantic marker of the native death tether of the Mingwang route. */
      nativeCurse?: boolean;
      stacks?: number;
      damagePerLevel?: number;
      damageBonusBps?: number;
      chanceBps?: number;
      healingRedirectBps?: number;
      hpPercentBps?: number;
      criticalChanceBonusBps?: number;
      criticalDamageBonusBps?: number;
      incomingDamageBonusBps?: number;
      sealVulnerabilityBps?: number;
      physicalDamageBonusBps?: number;
      ambushDamageBonusBps?: number;
      defenseIgnoreBps?: number;
      damageToHealingBps?: number;
      alsoRecoverInjury?: boolean;
      downedRecoveryDamageBonusBps?: number;
      forceDownAtRoundEnd?: boolean;
      triggeredDowned?: boolean;
      secondActionPending?: boolean;
      persistentAfterAction?: boolean;
      ignoresRebound?: boolean;
      rageGainMultiplierBps?: number;
      damageRecoveryBps?: number;
      noHpCost?: boolean;
      poisonChanceBps?: number;
      poisonRemainingRounds?: number;
      poisonDamage?: number;
    }
  | {
      type: "StatusRemoved";
      /** Only actual dispels set this reason; natural expiry, replacement and consumption do not. */
      removalReason?: "dispel";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      statusId: StatusInstance["statusId"];
      /** Original applier of the removed status; used to trigger passives by status ownership. */
      statusSourceId?: UnitId;
      /** Gives the new status when a normal status is replaced for exceeding the limit; dispel and expiry do not. */
      replacementStatusId?: StatusInstance["statusId"];
      sourceSkillId?: string;
      replacementSourceSkillId?: string;
      poisonKind?: PoisonKind;
      replacementPoisonKind?: PoisonKind;
    }
  | {
      type: "StatusTransferred";
      sourceSkillId?: string;
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      transferredTargetId: UnitId;
      statusId: StatusInstance["statusId"];
      statusSourceId: UnitId;
      remainingRounds: number;
      /** Carries the remaining shield value after a shield transfer; other statuses do not. */
      amount?: number;
    }
  | {
      type: "ChanceRolled";
      actionId?: string;
      sourceId: UnitId;
      targetId: UnitId;
      checkId:
        | `star-talent.${string}`
        | `formation.${string}`
        | "rune-destiny"
        | "seal-hit"
        | "element-absorb"
        | "summon.divine-blessing"
        | "summon.rune.fire-defense-ignore"
        | "summon.rune.earth-kill-heal"
        | "summon-defeat-follow-up"
        | "spell-critical"
        | "physical-evasion"
        | "auto-protect"
        | "spell-evasion"
        | "physical-critical"
        | "set-cloud-pierce"
        | "set-trigger"
        | "set-ward"
        | "sect-secondary-status"
        | "sect-multi-hit"
        | "sect-target-count"
        | "sect-follow-up-target"
        | "sect-extra-target"
        | "sect-status"
        | "skill-injury"
        | "set-healing"
        | "cleanse-status"
        | "equipment.meditation"
        | "guaxiang.mana-free"
        | "guaxiang.abnormal-shorten"
        | "guaxiang.chase"
        | "guaxiang.buff-extend"
        | "equipment.energy-preservation"
        | "equipment.berserk-strike"
        | "equipment.spell-surge"
        | "equipment.block"
        | "equipment.follow-up"
        | "equipment.splash"
        | "equipment.knockback"
        | "equipment.spell-guard"
        | "equipment.healing-bloom"
        | "equipment.last-stand"
        | "equipment.divine-rescue"
        | "character-passive"
        | "star-burst"
        | "tower.devout-revive"
        | "tower.catcher-mark"
        | "tower.bell-summon-flee"
        | "flee-trigger"
        | "flee-success-rate"
        | "flee-success"
        | "tower.rich-counterplot-pick"
        | "guixu.mutant-pick"
        | SummonSkillCheckId;
      probabilityBps: number;
      rollBps: number;
      success: boolean;
      hitIndex?: number;
    }
  | {
      /** Final result of a flee attempt; on success a summon withdraws, and a character ends the whole battle. */
      type: "FleeResolved";
      actionId: string;
      actorId: UnitId;
      automatic: boolean;
      probabilityBps: number;
      success: boolean;
    }
  | {
      /** Yihun Dafa: one battle field was swapped between two units. */
      type: "CombatSliceSwapped";
      actionId?: string;
      sourceId: UnitId;
      targetId: UnitId;
      field: "hp" | "mp";
      sourceBefore: number;
      sourceAfter: number;
      targetBefore: number;
      targetAfter: number;
    }
  | {
      type: "StatusResisted";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      statusId: StatusInstance["statusId"];
      probabilityBps: number;
      rollBps: number;
    }
  | {
      /** The status did not land on the target: buff ban, blocked by the sword array, or a seal shortened to 0 rounds. */
      type: "StatusBlocked";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      statusId: StatusInstance["statusId"];
      reason: "buff-blocked" | "sword-array" | "seal-shortened" | "seal-immune" | "summon-immune" | "star-burst-immune" | "abnormal-immune" | "clear-mirror" | "spell-guard" | "first-attack-immune"
        /** A normal status from the same skill is already present; or a special status of the same kind, no weaker than this one, is already present. */
        | "already-present" | "weaker-special";
    }
  | {
      /** Observable tower trigger; damage, healing, status, and exit keep their own events. */
      type: "TowerMechanicTriggered";
      actionId?: string;
      sourceId: UnitId;
      targetId?: UnitId;
      mechanicId: TowerMechanicId;
      amount?: number;
    }
  | {
      /** Record of a character passive triggering; actual value changes are still carried by the matching damage, healing and status events. */
      type: "CharacterPassiveTriggered";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      characterId: CharacterId;
    }
  | {
      /** Xiahou Jinxuan Yunchou Weiwo: this ally acts right after. */
      type: "ActionPlanned";
      actionId: string;
      actorId: UnitId;
      allyId: UnitId;
    }
  | {
      type: "StatusExpired";
      sourceSkillId?: string;
      actionId?: string;
      targetId: UnitId;
      statusId: StatusInstance["statusId"];
      /** Original applier of the status before expiry; used by star talent nodes that trigger by source. */
      statusSourceId?: UnitId;
    }
  | {
      type: "HeroDowned";
      targetId: UnitId;
      injuryAfter?: number;
      rageAfter?: number;
      causeEventId: string;
    }
  | {
      type: "NascentSpiritDowned";
      targetId: UnitId;
      injuryAfter?: number;
      causeEventId: string;
    }
  | {
      type: "SystemDowned";
      targetId: UnitId;
      injuryAfter?: number;
      causeEventId: string;
    }
  | {
      type: "HeroRevived";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      hpAfter: number;
      healingPowerBps?: number;
      /** Injury remaining after revival and injury healing. */
      injuryAfter?: number;
    }
  | {
      type: "NascentSpiritRevived";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      hpAfter: number;
      healingPowerBps?: number;
      /** Injury remaining after revival and injury healing. */
      injuryAfter?: number;
    }
  | {
      type: "RevivePrevented";
      actionId: string;
      sourceId: UnitId;
      targetId: UnitId;
      reason: "revive-blocked";
    }
  | {
      type: "SummonGhosted";
      targetId: UnitId;
      causeEventId: string;
      reviveRoundsRemaining: number;
    }
  | {
      type: "SummonExited";
      corpseRemoved?: true;
      targetId: UnitId;
      causeEventId: string;
    }
  | {
      type: "UnitExited";
      corpseRemoved?: true;
      targetId: UnitId;
      causeEventId: string;
    }
  | {
      type: "SummonDivineRevived";
      sourceSkillId?: string;
      targetId: UnitId;
      causeEventId: string;
      hpAfter: number;
    }
  | {
      type: "GhostReviveTick";
      targetId: UnitId;
      reviveRoundsRemaining: number;
    }
  | {
      type: "SummonRevived";
      targetId: UnitId;
      hpAfter: number;
    }
  | {
      type: "ActionFinished";
      actionId: string;
      actorId: UnitId;
      abilityId: AbilityId;
    }
  | { type: "RoundEnded" }
  | {
      type: "BattleEnded";
      winner: SideId;
      defeatedSides: SideId[];
      reason: "complete-defeat" | "mutual-defeat" | "all-defend" | "escape" | "round-limit";
      escapedSide?: SideId;
      scores?: Record<SideId, number>;
      scoreTieBreak?: boolean;
    };

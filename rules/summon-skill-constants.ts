/**
 * Summon skill numeric constants. This module imports nothing, so it can be shared by skill effects (`./summon-skills`) and
 * the skill catalog descriptions (`./summon-skill-catalog`) without a circular import through nascent spirit traits
 * (`./nascent-spirit-traits`) making the catalog read constants before initialization.
 */
export const SUMMON_SKILL = {
  elementAbsorbChanceBps: 2_500,
  strengthAttackPerLevel: 0.6,
  advancedStrengthAttackPerLevel: 0.8,
  sneakAttackResultBps: 500,
  advancedSneakAttackResultBps: 1_000,
  /** Lingyun: magic damage results against enemies +10%. */
  spiritResonanceBps: 1_000,
  /** Advanced spell fluctuation: magic damage results vary between 90% and 130% of the original. */
  spellFluctuationMinBps: 9_000,
  spellFluctuationMaxBps: 13_000,
  /** Advanced misfortune: 15% dispel chance and +30% damage against luck (2025 update). */
  misfortuneChanceBps: 1_500,
  misfortuneVersusLuckBps: 3_000,
  /** Advanced wit: +30% damage against bravery (2025 spring update). */
  witVersusBraveryBps: 3_000,
  /** Advanced perception retains +15% damage; the 2025 update removed revealing. */
  perceptionVersusStealthBps: 1_500,
  /** Counterstrike: +10% when attacking a unit with a buff; +10% when attacking a unit that has not acted this round. */
  counterstrikeVersusBuffBps: 1_000,
  counterstrikeVersusWaitingBps: 1_000,
  /** First strike's 2026 follow-up is a separate 80% physical attack. */
  firstStrikeFollowUpChanceBps: 2_500,
  firstStrikeFollowUpMultiplierBps: 8_000,
  /** Momentum: physical damage results +20% in the first 2 rounds after entering; after attacking, 20% chance to gain momentum next round. */
  momentumBonusBps: 2_000,
  momentumOpeningRounds: 2,
  momentumRenewChanceBps: 2_000,
  /** Exorcism: all damage results against ghost creatures +50%. */
  exorcismVersusGhostBps: 5_000,
  /** 03532 ID117/217: night combat / advanced night combat add 5% / 10% to damage results at night. */
  nightCombatBonusBps: 500,
  advancedNightCombatBonusBps: 1_000,
  /** Thunder weakness: damage results from thunder spells taken +50%. */
  thunderWeaknessBps: 5_000,
  /** Focus: 35% immunity to seal-type debuffs, 20% to attribute-type debuffs; own physical damage results -10%. */
  composureSealImmunityBps: 3_500,
  composureAttributeImmunityBps: 2_000,
  composurePhysicalPenaltyBps: 1_000,
  /** 03532 ID126/226: poison / advanced poison give 30% / 50% poison immunity. */
  poisonImmunityBps: 3_000,
  advancedPoisonImmunityBps: 5_000,
  poisonChanceBps: 1_500,
  advancedPoisonChanceBps: 2_500,
  poisonDamageDivisor: 4,
  poisonCapPerLevelTenths: 55,
  poisonRounds: 5,
  /** 03532 ID136/236: precision adds 30% / 50% to damage results against flying / nimble targets. */
  precisionVersusFlightBps: 3_000,
  advancedPrecisionVersusFlightBps: 5_000,
  /** 03532 ID140: reprisal adds an extra 20% / 30% against regeneration-type targets. */
  reprisalVersusRegenerationBps: 2_000,
  advancedReprisalVersusRegenerationBps: 3_000,
  /** 03532 ID157/257: cleansing raises damage taken by 15%. */
  cleansingIncomingDamageBps: 1_500,
  advancedCleansingIncomingDamageBps: 1_500,
  /** 03532 ID111/211: stealth and advanced stealth both reduce all damage results against enemies by 15%. */
  invisibilityOutputPenaltyBps: 1_500,
  /** 03532 ID145/245: frost and advanced frost both last 3 rounds, slow by 10% / 20%, max chance 20% / 35%. */
  frostMaxChanceBps: 3_500,
  frostSpeedDownBps: 2_000,
  frostRounds: 3,
  /** Qinyin Niaoniao: uses the magic-point conversion, up to 35% on normal targets, +10% on summons, healing blocked for 5 rounds. */
  lingeringMelodyMaxChanceBps: 3_500,
  lingeringMelodySummonBonusBps: 1_000,
  lingeringMelodyRounds: 5,
  /** 03532 ID105/205: counterattack and advanced counterattack trigger at 20% / 30% when hit by a melee physical attack. */
  counterattackChanceBps: 3_000,
  /** Advanced shield qi: 35% chance when attacked, halved against character attacks; physical damage taken -40% until round end. */
  shieldQiChanceBps: 3_500,
  shieldQiReductionBps: 4_000,
  /** Flame Slash: normal physical attacks on enemies have a 30% chance of an extra fire spell attack. */
  flameSlashChanceBps: 3_000,
  /** WEGO setting: the extra Flame Slash fire spell has the same power as a single-target summon spell. */
  flameSlashBasePower: 220,
  /** Yebao Lunhui: 80% double damage result, 20% heals the target instead (amount equals this damage). */
  karmicDoubleChanceBps: 8_000,
  /** Mata Xiangyun: single-target spells have 40% to ignore revive, Baoming and Buqu; when target HP is below 10%, up to 25% to knock out directly. */
  horseReviveIgnoreChanceBps: 4_000,
  horseExecuteThresholdBps: 1_000,
  horseExecuteMaxChanceBps: 2_500,
  /** WEGO setting for "single-target spells add much more spell attack" and "group spell damage greatly increased". */
  horseSingleSpellAttackBonusBps: 3_000,
  horseGroupSpellBonusBps: 5_000,
  /** Fanjiang Daohai: consecutive use causes 2 rounds of weakness (damage taken +20%); using it while weakened gives damage results -30%. */
  weakenedRounds: 2,
  weakenedIncomingBps: 2_000,
  riverUpheavalWeakenedPenaltyBps: 3_000,
  /** WEGO setting: Leiguang Shan gives up to +50% against targets with low spiritual power. */
  thunderFlashMaxBonusBps: 5_000,
  /** Qiang Chu Ru Long: berserk raises attack by 30% for this round. */
  berserkAttackBonusBps: 3_000,
  /** Shengdao Zhi Jian (328): shield equal to 60% of this damage result for 2 rounds; entry shield is attack x 40%. */
  holySwordShieldBps: 6_000,
  holySwordShieldRounds: 2,
  holySwordEntryShieldBps: 4_000,
  /** WEGO setting: the native text gives no duration for the entry shield, so it lasts the whole battle until broken. */
  holySwordEntryShieldRounds: 99,
  /** Huhu Shengwei (389): WEGO setting, adds 10% of target current HP at full strength points (level x 5); the native text caps it at level x 5. */
  tigerMightCurrentHpBps: 1_000,
  tigerMightCapPerLevel: 5,
  /** Yongmeng Chongfeng (390): first 2 hits 75%, last 2 hits 50%; chances for hits 3 and 4 and for hitting the same target use the extra parameters 60/30/33 of star-sky version 25006, meaning unconfirmed. */
  braveChargeFirstHitsBps: 7_500,
  braveChargeLaterHitsBps: 5_000,
  braveChargeThirdHitChanceBps: 6_000,
  braveChargeFourthHitChanceBps: 3_000,
  braveChargeSameTargetChanceBps: 3_300,
  /** Xiaofeng Poshi (709): extra attack of 5%-20% mapped linearly from strength point ratio x target lost HP ratio (WEGO setting), halved on non-character targets. */
  roaringWindMinAttackBps: 500,
  roaringWindMaxAttackBps: 2_000,
  /** Xiaofeng Poshi: chance of one extra attack after a knockout, doubled when a character is knocked out (i.e. always). */
  roaringWindFollowUpChanceBps: 5_000,
  /** Hanshan Zhenyue (710): ignores 50%-100% of damage reduction, mapped linearly from strength point ratio (WEGO setting); in monster battles the damage result becomes 135%. */
  mountainShakerMinIgnoreReductionBps: 5_000,
  mountainShakerPveDamageBps: 13_500,
  /** Focus qi / advanced focus qi: active skills cost no MP 10% / 20% of the time. */
  focusQiManaFreeBps: 1_000,
  advancedFocusQiManaFreeBps: 2_000,
  /** 03532 ID114: MP cost of active skills -30%. */
  wisdomRootManaDiscountBps: 3_000,
  /** Hulu Xianfa: raises max HP by agility points x 1, up to 610; halved when agility points are below level x 5. */
  gourdHpCap: 610,
  /** Medicine grants one round of physical protection, at most five times per battle. */
  gourdMedicineReductionBps: 4_000,
  gourdMedicineTriggerLimit: 5,
  /** Full magic / agility points: level x 5. */
  pointsPerLevel: 5,
  // Below are Fantasy Westward Journey-only skill books; values the official FWJ site only describes in direction are WEGO settings.
  /** Parry / advanced parry: the first physical damage result taken each round is reduced by 10% / 20% (official FWJ text). */
  parryReductionBps: 1_000,
  advancedParryReductionBps: 2_000,
  /** Advanced spirit focus: resists seals, physical dodge +10%, physical damage dealt -20% (official FWJ text). */
  spiritFocusDodgeBps: 1_000,
  spiritFocusPhysicalPenaltyBps: 2_000,
  /** Advanced faith denial: magic damage taken -20%, takes 20% more when attacked by units with the ghost skill (official FWJ text). */
  faithDenialMagicReductionBps: 2_000,
  faithDenialVersusGhostBps: 2_000,
  /** Advanced magic resistance: magic defense + level x 0.8, physical damage dealt -10% (official FWJ text). */
  advancedMagicResistancePerLevel: 0.8,
  magicResistancePhysicalPenaltyBps: 1_000,
  /** Yihua Jiemu: restores HP equal to 30% of the avoided hidden-weapon damage (official FWJ text). */
  flowerGraftHealBps: 3_000,
  /** Barrier break: WEGO setting, damage result +10%; another +50% when the target is defending. */
  barrierBreakBonusBps: 1_000,
  barrierBreakVersusDefendBps: 5_000,
  /** Shanggu Lingfu: WEGO setting, 50% chance on hit, four equally likely effects: -10% rage, -5% MP, extra 50% of this damage, or 1 round unable to act. */
  ancientCharmChanceBps: 5_000,
  ancientCharmRageBps: 1_000,
  ancientCharmManaBps: 500,
  ancientCharmExtraDamageBps: 5_000,
  /** Death summon: 10% chance of death binding for 10 rounds, during which the target cannot be revived (official FWJ text); the injury ratio is in the skill definition. */
  deathSummonBindChanceBps: 1_000,
  deathSummonBindRounds: 10,
  /** Yewu Qingcheng: fixed damage = strength x 1.5 + speed / 3, halved against characters (official FWJ text). */
  nightDanceStrengthMultiplier: 1.5,
  nightDanceSpeedDivisor: 3,
  /** Xumi Zhenyan: magic damage increased by magic x 0.4 (official FWJ text). */
  sumeruMantraSpiritPerMagic: 0.4,
  // Signature skills of the reference game, from the native PERFORM_DATA descriptions (module 01343) and the BUFF display table (module 01220) (reference client data).
  // Values marked "native text" come from the skill description; elsewhere the reference game only says "some" or "increase" without numbers, so those are WEGO settings.
  /** Yueguang Shenpan: damage result against non-character targets +20%, physical or magic defense -20% for two rounds; no defense drop if damage is below target level x 3 (native text). */
  moonlightJudgmentNonHeroBonusBps: 2_000,
  moonlightJudgmentDefenseDownBps: 2_000,
  moonlightJudgmentRounds: 2,
  moonlightJudgmentMinimumDamagePerLevel: 3,
  /** Feihua Zhuyue: when attacking a summon with own magic damage > target magic damage x 1.1, raises the damage result by the excess ratio, capped at 50% (the multiple is native text; the cap is a WEGO setting, same as Leiguang Shan). */
  flyingBlossomThresholdBps: 11_000,
  flyingBlossomMaxBonusBps: 5_000,
  /** Lieyan Fenxin: 30% chance of Fenxin for 4 rounds (native text); Fenxin's round-end HP loss follows poison (1/4 of this damage, at most target level x 5.5), a WEGO setting. */
  blazingHeartChanceBps: 3_000,
  blazingHeartRounds: 4,
  /** Jingu Zuzhou: 20% chance to block healing for 5 rounds, +10% if own magic damage is higher than the target's (native text). */
  bindingCurseChanceBps: 2_000,
  bindingCurseStrongerBonusBps: 1_000,
  bindingCurseRounds: 5,
  /** Jiandan Qinxin: group physical damage taken -30%, single-target physical damage taken -15% (native text). */
  swordHeartGroupReductionBps: 3_000,
  swordHeartSingleReductionBps: 1_500,
  /** Liuxing Feishi: 60% damage result per hit (native text). */
  meteorArrowsHitBps: 6_000,
  /** Duotian Yiji: restores HP equal to 25% of this damage result; no effect on ghost types (native text). */
  fallenHeavenHealBps: 2_500,
  /** Shipo Tianjing: 130% damage result (native text); Yanhun for 3 rounds, single-target physical taken -20%, single-target magic taken +20% (native text); Yanhun's bonus to Shipo Tianjing is a WEGO setting. */
  stoneShatterDamageBps: 13_000,
  rockSoulRounds: 3,
  rockSoulStoneShatterBonusBps: 2_000,
  rockSoulSingleReductionBps: 2_000,
  rockSoulSingleMagicVulnerabilityBps: 2_000,
  /** Shipo Tianjing: 20% chance on attack to trigger the Yanhun bonus directly, 15% higher when attacking a summon (native text). */
  rockSoulDirectChanceBps: 2_000,
  rockSoulDirectSummonBonusBps: 1_500,
  /** Shuangchong Leijie: built-in 30% spell combo (+15% against summons), 65% when the target has a buff with combo damage +20%; combo damage is not reduced (native text). */
  doubleThunderComboChanceBps: 3_000,
  doubleThunderComboSummonBonusBps: 1_500,
  doubleThunderComboBlessedChanceBps: 6_500,
  doubleThunderComboBlessedBonusBps: 2_000,
  /** Huanggu Poji: 115%-150% against slower non-player targets, always 140% in non-player battles (native text). */
  primalBreakMinBps: 11_500,
  primalBreakMaxBps: 15_000,
  primalBreakPveBps: 14_000,
  /** Dengyun Poxian: when target HP is below 5% of max, up to 40% chance by strength point ratio to add damage equal to target current HP (native text; the conversion curve is a WEGO setting, same as other strength-scaled skills). */
  cloudClimbExecuteHpBps: 500,
  cloudClimbExecuteMaxChanceBps: 4_000,
  /** Jiandang Heshan: in player battles, gains Zijin Hulu for 1 round after use (native text); when Zijin Hulu hits a summon for at least target level x 3 (WEGO setting; native text says "some damage"), the target cannot act for 2 rounds (native text). */
  purpleGourdMinimumDamagePerLevel: 3,
  purpleGourdRestRounds: 2,
} as const;

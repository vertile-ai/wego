import { withPhysicalAttack } from "./build";
import type { BaseStats, BattleState, SetLoadout } from "./types";
import { PVP_ENTRY_ENERGY } from "./rules";
import nativeSetData from "./equipment-set-native-data.json";
import { nativePassiveSetSkills } from "./native-passive-set-skills";
import { nativeActiveSetSkills } from "./native-active-set-skills";

export const SET_TRIGGER_CHANCE_BPS = {
  threePiece: 200,
  fourPiece: 300,
  fivePiece: 500,
  fixedOther: 1_500,
  beastGod: 2_500,
} as const;

/** Spirit gathering, current WEGO setting; trigger chance, duration, and stat mapping are unconfirmed against the reference game. */
export const SPIRIT_GATHERING_TRIGGER_CHANCE_BPS = 1_500;
export const SPIRIT_GATHERING_MAGIC_STAT_BONUS_BPS = 1_500;
export const SPIRIT_GATHERING_ROUNDS = 3;

/** Celestial barrier, current WEGO setting; chance, duration, and stats are all unconfirmed against the reference game. */
export const CELESTIAL_BARRIER_TRIGGER_CHANCE_BPS = 1_500;
export const CELESTIAL_BARRIER_MAGIC_DEFENSE_BONUS_BPS = 1_500;
export const CELESTIAL_BARRIER_SEAL_RESISTANCE_BPS = 1_500;
export const CELESTIAL_BARRIER_ROUNDS = 3;

/** Silkworm cocoon, current WEGO setting; chance, duration, and stats are all unconfirmed against the reference game. */
export const SILKWORM_COCOON_TRIGGER_CHANCE_BPS = 1_500;
export const SILKWORM_COCOON_PHYSICAL_DEFENSE_BONUS_BPS = 1_500;
export const SILKWORM_COCOON_SEAL_RESISTANCE_BPS = 1_500;
export const SILKWORM_COCOON_ROUNDS = 3;

/** Lotus salvation, current WEGO setting; heal values, timing, the meaning of "first round", and piece-count differences are all unconfirmed against the reference game. */
export const LOTUS_SALVATION_TRIGGER_CHANCE_BPS = 1_500;
export const LOTUS_SALVATION_ROUNDS = 3;
export const LOTUS_SALVATION_HP_LEVEL_MULTIPLIER = 3;
export const LOTUS_SALVATION_INJURY_LEVEL_MULTIPLIER = 1;
export const LOTUS_SALVATION_IMMEDIATE_HP_LEVEL_MULTIPLIER = 3;

/** The reference catalog only confirms that mana concentration is a "mana regeneration status". WEGO currently targets self; the reference target, regen timing, first-round extra effect, formula, duration, chance, 3/4/5-piece differences, and other effects are all unconfirmed. */
export const MANA_CONCENTRATION_TRIGGER_CHANCE_BPS = 1_500;
export const MANA_CONCENTRATION_ROUNDS = 3;
export const MANA_CONCENTRATION_LEVEL_MULTIPLIER = 2;

/** The reference catalog only confirms that life continuance is a "life regeneration status". WEGO currently targets self; the reference target, regen timing, first-round extra effect, formula, duration, chance, 3/4/5-piece differences, and other effects are all unconfirmed. */
export const LIFE_CONTINUANCE_TRIGGER_CHANCE_BPS = 1_500;
export const LIFE_CONTINUANCE_ROUNDS = 3;
export const LIFE_CONTINUANCE_LEVEL_MULTIPLIER = 3;

/**
 * Death entanglement is confirmed to include curse seal resistance and terror reflection when
 * attacked in the reference game; the current self target, hit scope, number and timing of rolls,
 * and the values below are WEGO settings, unconfirmed against the reference game.
 */
export const DEATH_ENTANGLEMENT_TRIGGER_CHANCE_BPS = 1_500;
export const DEATH_ENTANGLEMENT_SEAL_RESISTANCE_BPS = 1_500;
export const DEATH_ENTANGLEMENT_FEAR_CHANCE_BPS = 2_500;
export const DEATH_ENTANGLEMENT_ROUNDS = 3;

/** Stat slots of persistent stat set bonuses. */
export type SetStatSlot = "physicalAttack" | "magicAttack" | "maxHp" | "speed" | "defense";

export interface SetStatBonus {
  stat: SetStatSlot;
  bonusByPieces: Record<3 | 4 | 5, number>;
}

export interface SetEffect {
  damageKind?: "physical" | "magic";
  damageBonusBps?: number;
  criticalChanceBonusBps?: number;
  healingLevelMultiplier?: number;
  healingMinimumBps?: number;
  healingMaximumBps?: number;
  defenseBonusBps?: number;
  incomingDamageReductionBps?: number;
  outgoingDamageReductionBps?: number;
  rageCostReductionBps?: number;
  rageBaseCostReduction?: number;
  immortality?: boolean;
  perception?: boolean;
  summonXiaotianDog?: boolean;
  /** Hard armor and spirit resistance: damage reduction on hit for one damage kind only. */
  wardDamageKind?: "physical" | "magic";
  wardReductionBps?: number;
  /** Beast god possession: enters beast form on trigger; the set can pass an extra physical attack bonus. */
  beastForm?: boolean;
  beastFormRounds?: number;
  /** Beast form physical attack bonus passed only by the beast god set; sect and summon beast forms do not have this field. */
  beastFormPhysicalAttackBonusBps?: number;
  /** Dragon emergence: a separate temporary physical attack status; exact values are unconfirmed against the reference game. */
  dragonEmergence?: {
    physicalAttackBonusBps: number;
    remainingRounds: number;
  };
  /** Spirit gathering: temporarily raises magic attack and magic defense; exact values are unconfirmed against the reference game. */
  magicStatBonusBps?: number;
  magicStatBonusRounds?: number;
  /** Celestial barrier: temporarily raises magic defense and seal resistance; exact values are unconfirmed against the reference game. */
  celestialBarrier?: {
    magicDefenseBonusBps: number;
    sealResistanceBps: number;
    remainingRounds: number;
  };
  /** Silkworm cocoon: temporarily raises physical defense and seal resistance; exact values are unconfirmed against the reference game. */
  silkwormCocoon?: {
    physicalDefenseBonusBps: number;
    sealResistanceBps: number;
    remainingRounds: number;
  };
  /** Lotus salvation: an instant extra HP heal, then HP and injury healing at round end. */
  lotusSalvation?: {
    hpLevelMultiplier: number;
    injuryLevelMultiplier: number;
    immediateHpLevelMultiplier: number;
    remainingRounds: number;
  };
  /** Mana concentration: WEGO currently targets self and restores mana by level at round end; the reference target, regen timing, first-round extra effect, formula, duration, chance, energy, piece-count differences, and other effects are all unconfirmed. */
  manaConcentration?: {
    levelMultiplier: number;
    remainingRounds: number;
  };
  /** Life continuance: WEGO currently targets self and restores HP by level at round end; the reference target, regen timing, first-round extra effect, formula, duration, chance, energy, piece-count differences, and other effects are all unconfirmed. */
  lifeContinuance?: {
    levelMultiplier: number;
    remainingRounds: number;
  };
  /** Death entanglement: reuses the curse seal resistance and terror reflection statuses; exact parameters are current WEGO settings. */
  deathEntanglement?: {
    sealResistanceBps: number;
    fearChanceBps: number;
    remainingRounds: number;
  };
}

export type SetKind = "passive" | "active" | "persistent" | "reactive";
/** The native catalog category differs from how a set executes: the attached status page also includes persistent sets. */
export type SetCategory = "active" | "passive" | "attached";

export interface SetDefinition {
  id: string;
  /** Name in the reference game, also usable as the player-visible name. */
  referenceName: string;
  /** Current effect description returned to the set panel and the AI interface. */
  description: string;
  minimumPieces: number;
  kind: SetKind;
  nativeId?: number;
  category?: SetCategory;
  energyCostByPieces?: Partial<Record<3 | 4 | 5, number>>;
  triggerDescriptionByPieces?: Record<3 | 4 | 5, string>;
  nativeDescription?: string;
  skillLevelOffsetByPieces?: Partial<Record<3 | 4 | 5, number>>;
  triggerChanceBps?: number;
  triggerChanceByPieces?: Partial<Record<3 | 4 | 5, number>>;
  /** Energy required at three pieces; persistent sets do not need this field. */
  energyCost?: number;
  /** Maximum stored uses, independent of entry energy. Defaults to one. */
  energyCharges?: number;
  abilityId?: string;
  /** Follows up after using a hostile spell of the unit's own sect; not shown in the active command bar. */
  reactiveAbilityId?: string;
  requiresSeal?: boolean;
  /** Existing sect skill formula reused for now, for lookup and cross-checking. */
  sourceAbilityId?: string;
  effect?: SetEffect;
  /** Persistent sets only: the stat bonus that stays active after activation. */
  statBonus?: SetStatBonus;
}

/**
 * Stat set bonus sizes have no public values; this is a WEGO setting table:
 * three pieces normal, four good, five best, all in basis points of base stats.
 */
export const PERSISTENT_SET_BONUS_BPS: Record<3 | 4 | 5, number> = {
  3: 400,
  4: 700,
  5: 1_000,
};

/** Published hit damage reduction of hard armor and spirit resistance. */
export const WARD_SET_REDUCTION_BPS = 2_500;
/** Beast form duration of beast god possession, matching the wanshou_ling transformation skill. */
export const BEAST_GOD_FORM_ROUNDS = 3;
/** Beast god possession, current WEGO setting; attack bonus, duration, chance, energy, and piece-count differences are unconfirmed against the reference game. */
export const BEAST_GOD_PHYSICAL_ATTACK_BONUS_BPS = 1_500;
/** Dragon emergence, current WEGO setting; attack bonus, duration, chance, energy, and piece-count differences are unconfirmed against the reference game. */
export const DRAGON_EMERGENCE_TRIGGER_CHANCE_BPS = 1_500;
export const DRAGON_EMERGENCE_PHYSICAL_ATTACK_BONUS_BPS = 2_000;
export const DRAGON_EMERGENCE_ROUNDS = 3;

const berserkChanceByPieces = {
  3: SET_TRIGGER_CHANCE_BPS.threePiece,
  4: SET_TRIGGER_CHANCE_BPS.fourPiece,
  5: SET_TRIGGER_CHANCE_BPS.fivePiece,
} as const;

/** Stat sets have no trigger roll and use no energy; after activation they give a persistent bonus by piece count. */
function persistentSet(id: string, referenceName: string, stat: SetStatSlot, description: string): SetDefinition {
  return {
    id,
    referenceName,
    description,
    minimumPieces: 3,
    kind: "persistent",
    statBonus: { stat, bonusByPieces: { ...PERSISTENT_SET_BONUS_BPS } },
  };
}

/** Implemented execution rules; native category, icon ids, and per-piece-count energy come from the static records. */
const setRules: readonly SetDefinition[] = [
  ...nativeActiveSetSkills.map(({ nativeId, sourceAbilityId, ability }) => ({
    id: `native_${nativeId}`, referenceName: ability.label, description: ability.description!, minimumPieces: 3,
    kind: "active" as const, abilityId: ability.id, sourceAbilityId,
  })),
  ...nativePassiveSetSkills.map(({ nativeId, requiresSeal, sourceAbilityId, ability }) => ({
    id: `native_${nativeId}`, referenceName: ability.label, description: ability.description!, minimumPieces: 3,
    kind: "reactive" as const, reactiveAbilityId: ability.id, requiresSeal, sourceAbilityId,
  })),
  { id: "native_4117", referenceName: "凝神诀", minimumPieces: 3, kind: "active",
    abilityId: "set_native_4117", description: "以130%出手速率解除自己或一名队友的天魔里封印，消耗人物等级×2.5魔法。" },
  { id: "native_4120", referenceName: "唤醒", minimumPieces: 3, kind: "active",
    abilityId: "set_native_4120", description: "以130%出手速率解除自己或一名队友的凌霄天宫封印，消耗人物等级×2.5魔法。" },
  {
    id: "berserk_assault",
    referenceName: "狂化强袭",
    description: "触发后提高20%物理伤害结果和15%物理暴击率。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceByPieces: berserkChanceByPieces,
    effect: { damageKind: "physical", damageBonusBps: 2_000, criticalChanceBonusBps: 1_500 },
  },
  {
    id: "berserk_spell",
    referenceName: "狂化灵法",
    description: "触发后提高20%法术伤害结果和15%法术暴击率。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceByPieces: berserkChanceByPieces,
    effect: { damageKind: "magic", damageBonusBps: 2_000, criticalChanceBonusBps: 1_500 },
  },
  {
    id: "berserk_recovery",
    referenceName: "狂化生息",
    description: "触发后治疗基础值增加自身等级×2，再在100%至130%间波动。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceByPieces: berserkChanceByPieces,
    effect: {
      healingLevelMultiplier: 2,
      healingMinimumBps: 10_000,
      healingMaximumBps: 13_000,
    },
  },
  {
    id: "berserk_resilience",
    referenceName: "狂化坚韧",
    description: "触发后防御与法术防御提高20%、所受伤害降低30%；玩家对战中自身伤害降低50%。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceByPieces: berserkChanceByPieces,
    effect: {
      defenseBonusBps: 2_000,
      incomingDamageReductionBps: 3_000,
      outgoingDamageReductionBps: 5_000,
    },
  },
  {
    id: "berserk_immortality",
    referenceName: "狂化不灭",
    description: "触发后受到致命伤害时保留1点气血，进入无法被敌方选中的虚化状态，回合末倒地。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceByPieces: berserkChanceByPieces,
    effect: { immortality: true },
  },
  {
    id: "berserk_rage",
    referenceName: "狂化怒意",
    // Numeric basis: 首次要求与实际扣费的关系尚待原作校准。
    description: "触发后首次特技愤怒消耗降低40%，每场战斗一次；之后状态内特技基础消耗降低10点。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceByPieces: berserkChanceByPieces,
    effect: { rageCostReductionBps: 4_000, rageBaseCostReduction: 10 },
  },
  {
    id: "beast_god_possession",
    referenceName: "兽神附体",
    description: "触发后进入兽形，物理攻击提高15%，持续3回合。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceBps: SET_TRIGGER_CHANCE_BPS.beastGod,
    effect: {
      beastForm: true,
      beastFormRounds: BEAST_GOD_FORM_ROUNDS,
      beastFormPhysicalAttackBonusBps: BEAST_GOD_PHYSICAL_ATTACK_BONUS_BPS,
    },
  },
  {
    id: "dragon_emergence",
    referenceName: "蛟龙出海",
    description: "触发后提高自身物理攻击20%，持续3回合。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceBps: DRAGON_EMERGENCE_TRIGGER_CHANCE_BPS,
    effect: {
      dragonEmergence: {
        physicalAttackBonusBps: DRAGON_EMERGENCE_PHYSICAL_ATTACK_BONUS_BPS,
        remainingRounds: DRAGON_EMERGENCE_ROUNDS,
      },
    },
  },
  {
    id: "iron_clad",
    referenceName: "坚甲",
    description: "受到物理伤害时有几率降低本次伤害25%，持续生效且不消耗套装能量。",
    minimumPieces: 3,
    kind: "persistent",
    triggerChanceBps: SET_TRIGGER_CHANCE_BPS.fixedOther,
    effect: { wardDamageKind: "physical", wardReductionBps: WARD_SET_REDUCTION_BPS },
  },
  {
    id: "spirit_ward",
    referenceName: "抗灵",
    description: "受到法术伤害时有几率降低本次伤害25%，持续生效且不消耗套装能量。",
    minimumPieces: 3,
    kind: "persistent",
    triggerChanceBps: SET_TRIGGER_CHANCE_BPS.fixedOther,
    effect: { wardDamageKind: "magic", wardReductionBps: WARD_SET_REDUCTION_BPS },
  },
  {
    id: "yin_yang_eye",
    referenceName: "阴阳眼",
    description: "触发后本方存活单位获得感知，可以选择隐身目标。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceBps: SET_TRIGGER_CHANCE_BPS.fixedOther,
    effect: { perception: true },
  },
  {
    id: "xiaotian_dog",
    referenceName: "忍犬",
    description: "触发后召唤一只助战犬，已有助战犬时不重复召唤。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceBps: SET_TRIGGER_CHANCE_BPS.fixedOther,
    effect: { summonXiaotianDog: true },
  },
  {
    id: "dragon_scale_blessing",
    referenceName: "龙鳞庇佑",
    description: "为本方全体附加气血上限15%的护盾一回合，同一目标五回合内不能重复获得。",
    minimumPieces: 3,
    kind: "active",
    abilityId: "set_dragon_scale_blessing",
  },
  {
    id: "calm_focus",
    referenceName: "沉心定气",
    description: "四回合内抗封、封印成功率及上限提高15%，被普通封印时也可使用，全封时不可使用。",
    minimumPieces: 3,
    kind: "active",
    abilityId: "set_calm_focus",
  },
  {
    id: "iron_bastion",
    referenceName: "固若金汤",
    description: "五回合内所受伤害降低20%。",
    minimumPieces: 3,
    kind: "active",
    abilityId: "set_iron_bastion",
  },
  {
    id: "spring_radiance",
    referenceName: "逢春生辉",
    description: "之后三个回合开始各恢复自身等级×3气血，状态结束获得60点愤怒；能量最多攒两次，效果可叠加。",
    minimumPieces: 3,
    kind: "active",
    energyCharges: 2,
    abilityId: "set_spring_radiance",
  },
  {
    id: "kaleidoscope",
    referenceName: "千机百转",
    description: "依力量与魔力造成一次物理或法术伤害，再随机获得千机状态四回合：千机暴暴击率与暴击倍率各加20%、千机伤增伤20%、千机灵每回合末获得5点愤怒；40%三种全得，60%至少两种。只从身上还没有的千机状态里抽，已有的不刷新；能量最多攒两次。",
    minimumPieces: 3,
    kind: "active",
    energyCharges: 2,
    abilityId: "set_kaleidoscope",
  },
  {
    id: "dispel_fangcun",
    referenceName: "解咒术",
    description: "高速解除自身或一名友方携带的七星方寸封印，被普通封印时也可使用，全封时不可使用。",
    minimumPieces: 3,
    kind: "active",
    abilityId: "set_dispel_fangcun",
  },
  {
    id: "clear_desires",
    referenceName: "清心寡欲",
    description: "高速解除自身或一名友方携带的盘丝岭封印。",
    minimumPieces: 3,
    kind: "active",
    abilityId: "set_clear_desires",
  },
  {
    id: "mirror_flower",
    referenceName: "镜花缘",
    description: "为自己或一名友方附加镜花缘两回合，受到的普通法术伤害随机转移给敌方可选目标。",
    minimumPieces: 3,
    kind: "active",
    abilityId: "set_mirror_flower",
  },
  {
    id: "haunting_spirit",
    referenceName: "阴魂不散",
    description: "对一个敌人造成水系固定伤害，必定随机驱散一个增益，其余增益各有50%概率被驱散。",
    minimumPieces: 3,
    kind: "active",
    abilityId: "set_haunting_spirit",
  },
  {
    id: "first_strike",
    referenceName: "先发制人",
    description: "以160%出手速率物理攻击一个敌人，伤害结果降低20%，不附加休息。",
    minimumPieces: 3,
    kind: "active",
    abilityId: "set_first_strike",
  },
  {
    id: "cloud_pierce",
    referenceName: "穿云斩",
    description: "物理攻击一个敌方目标，有25%概率忽略本次目标的百分比伤害减免；普通防御与护盾仍然有效。",
    minimumPieces: 3,
    kind: "active",
    abilityId: "set_cloud_pierce",
  },
  {
    id: "spirit_gathering",
    referenceName: "聚灵术",
    description: "触发后自身法术攻击与法术防御提高15%，持续3回合。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceBps: SPIRIT_GATHERING_TRIGGER_CHANCE_BPS,
    effect: {
      magicStatBonusBps: SPIRIT_GATHERING_MAGIC_STAT_BONUS_BPS,
      magicStatBonusRounds: SPIRIT_GATHERING_ROUNDS,
    },
  },
  {
    id: "celestial_barrier",
    referenceName: "天罡法障",
    description: "触发后自身法术防御提高15%，抗封率增加15个百分点，持续3回合。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceBps: CELESTIAL_BARRIER_TRIGGER_CHANCE_BPS,
    effect: {
      celestialBarrier: {
        magicDefenseBonusBps: CELESTIAL_BARRIER_MAGIC_DEFENSE_BONUS_BPS,
        sealResistanceBps: CELESTIAL_BARRIER_SEAL_RESISTANCE_BPS,
        remainingRounds: CELESTIAL_BARRIER_ROUNDS,
      },
    },
  },
  {
    id: "silkworm_cocoon",
    referenceName: "天蚕茧",
    description: "触发后自身物理防御提高15%，抗封率增加15个百分点，持续3回合。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceBps: SILKWORM_COCOON_TRIGGER_CHANCE_BPS,
    effect: {
      silkwormCocoon: {
        physicalDefenseBonusBps: SILKWORM_COCOON_PHYSICAL_DEFENSE_BONUS_BPS,
        sealResistanceBps: SILKWORM_COCOON_SEAL_RESISTANCE_BPS,
        remainingRounds: SILKWORM_COCOON_ROUNDS,
      },
    },
  },
  {
    id: "lotus_salvation",
    referenceName: "莲华度世",
    description: "触发时立即恢复自身等级×3气血，随后三个回合末各恢复等级×3气血与等级×1伤势。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceBps: LOTUS_SALVATION_TRIGGER_CHANCE_BPS,
    effect: {
      lotusSalvation: {
        hpLevelMultiplier: LOTUS_SALVATION_HP_LEVEL_MULTIPLIER,
        injuryLevelMultiplier: LOTUS_SALVATION_INJURY_LEVEL_MULTIPLIER,
        immediateHpLevelMultiplier: LOTUS_SALVATION_IMMEDIATE_HP_LEVEL_MULTIPLIER,
        remainingRounds: LOTUS_SALVATION_ROUNDS,
      },
    },
  },
  {
    id: "mana_concentration",
    referenceName: "凝神聚气",
    description: "触发后，三个回合末各恢复自身等级×2魔法。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceBps: MANA_CONCENTRATION_TRIGGER_CHANCE_BPS,
    effect: {
      manaConcentration: {
        levelMultiplier: MANA_CONCENTRATION_LEVEL_MULTIPLIER,
        remainingRounds: MANA_CONCENTRATION_ROUNDS,
      },
    },
  },
  {
    id: "life_continuance",
    referenceName: "生生不息",
    description: "触发后，三个回合末各恢复自身等级×3气血，不恢复伤势。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceBps: LIFE_CONTINUANCE_TRIGGER_CHANCE_BPS,
    effect: {
      lifeContinuance: {
        levelMultiplier: LIFE_CONTINUANCE_LEVEL_MULTIPLIER,
        remainingRounds: LIFE_CONTINUANCE_ROUNDS,
      },
    },
  },
  {
    id: "death_entanglement",
    referenceName: "死亡缠绕",
    description: "触发后附加诅咒状态，抗封率增加15个百分点，持续3回合；每回合首次受到敌方普通物理或法术伤害时有25%概率使攻击者恐怖。",
    minimumPieces: 3,
    kind: "passive",
    triggerChanceBps: DEATH_ENTANGLEMENT_TRIGGER_CHANCE_BPS,
    effect: {
      deathEntanglement: {
        sealResistanceBps: DEATH_ENTANGLEMENT_SEAL_RESISTANCE_BPS,
        fearChanceBps: DEATH_ENTANGLEMENT_FEAR_CHANCE_BPS,
        remainingRounds: DEATH_ENTANGLEMENT_ROUNDS,
      },
    },
  },
  persistentSet("white_tiger", "白虎", "physicalAttack", "三、四、五件分别持续提高物理攻击4%、7%、10%。"),
  persistentSet("vermilion_bird", "朱雀", "magicAttack", "三、四、五件分别持续提高法术攻击4%、7%、10%。"),
  persistentSet("azure_dragon", "青龙", "maxHp", "三、四、五件分别持续提高气血上限4%、7%、10%。"),
  persistentSet("black_tortoise", "玄武", "speed", "三、四、五件分别持续提高速度4%、7%、10%。"),
  persistentSet("qilin", "麒麟", "defense", "三、四、五件分别持续提高物理与法术防御4%、7%、10%。"),
];

export const setList: readonly SetDefinition[] = setRules.map(definition => {
  const native = nativeSetData.sets[definition.id as keyof typeof nativeSetData.sets];
  const costs = native.energyCostByPieces as Partial<Record<3 | 4 | 5, number>>;
  return { ...definition, referenceName: native.name, nativeId: native.nativeId,
    category: native.category as SetCategory, energyCost: costs[3], energyCostByPieces: costs,
    skillLevelOffsetByPieces: native.skillLevelOffsetByPieces,
    ...("triggerChanceByPieces" in native ? { triggerChanceBps: undefined, triggerChanceByPieces: native.triggerChanceByPieces } : {}),
    triggerDescriptionByPieces: native.triggerDescriptionByPieces, nativeDescription: native.nativeDescription };
});

export const sets: Readonly<Record<string, SetDefinition>> = Object.fromEntries(
  setList.map((definition) => [definition.id, definition]),
);

export function getSet(setId: string | undefined): SetDefinition | undefined {
  return setId === undefined ? undefined : sets[setId];
}

export function getSetTriggerChanceBps(loadout: SetLoadout): number | undefined {
  const definition = getSet(loadout.setId);
  if (!isValidSetLoadout(loadout, definition)) {
    return undefined;
  }

  const chance = definition.triggerChanceByPieces?.[
    loadout.pieceCount as 3 | 4 | 5
  ] ?? definition.triggerChanceBps;
  return chance === undefined ? undefined : Math.min(10_000, Math.max(0, chance));
}

export function getSetEnergyCost(loadout: SetLoadout | undefined): number | undefined {
  const definition = loadout === undefined ? undefined : getSet(loadout.setId);
  return loadout !== undefined && isValidSetLoadout(loadout, definition)
    ? definition.energyCostByPieces?.[loadout.pieceCount as 3 | 4 | 5] ?? definition.energyCost
    : undefined;
}

/** Native set skill level: hero level plus an offset for the current piece count, not the sect skill level. */
export function getSetSkillLevel(loadout: SetLoadout | undefined, characterLevel: number): number | undefined {
  const definition = loadout === undefined ? undefined : getSet(loadout.setId);
  if (!loadout || !isValidSetLoadout(loadout, definition)) return undefined;
  const offset = definition.skillLevelOffsetByPieces?.[loadout.pieceCount as 3 | 4 | 5];
  return offset === undefined ? undefined : characterLevel + offset;
}

export function isActiveSet(loadout: SetLoadout | undefined): boolean {
  const definition = loadout === undefined ? undefined : getSet(loadout.setId);
  return isValidSetLoadout(loadout, definition) && definition?.kind === "active";
}

export function getSetAbilityId(loadout: SetLoadout | undefined): string | undefined {
  const definition = loadout === undefined ? undefined : getSet(loadout.setId);
  return !isValidSetLoadout(loadout, definition) || definition?.kind !== "active"
    ? undefined
    : definition.abilityId;
}

/** Set energy cap equals the cost of the current active cast or auto trigger times the available uses (default 1). */
export function getSetEnergyCap(loadout: SetLoadout | undefined): number | undefined {
  const cost = getSetEnergyCost(loadout);
  const definition = loadout === undefined ? undefined : getSet(loadout.setId);
  return cost === undefined ? undefined : cost * Math.max(1, definition?.energyCharges ?? 1);
}

/** Automatic buffs enter ready to roll except for berserk sets in PvP. */
export function getSetEntryEnergy(loadout: SetLoadout | undefined, mode: BattleState["mode"]): number | undefined {
  const cost = getSetEnergyCost(loadout);
  if (mode !== "pvp" || cost === undefined) return cost;
  if (loadout?.setId.startsWith("berserk_")) return 5;
  return isActiveSet(loadout) ? PVP_ENTRY_ENERGY : cost;
}

function isValidSetLoadout(
  loadout: SetLoadout | undefined,
  definition: SetDefinition | undefined,
): definition is SetDefinition {
  return loadout !== undefined
    && definition !== undefined
    && Number.isInteger(loadout.pieceCount)
    && [3, 4, 5].includes(loadout.pieceCount)
    && loadout.pieceCount >= definition.minimumPieces;
}

export function getSetEffect(loadout: SetLoadout | undefined): SetEffect | undefined {
  const definition = loadout === undefined ? undefined : getSet(loadout.setId);
  return isValidSetLoadout(loadout, definition) ? definition.effect : undefined;
}

export function isPersistentSet(loadout: SetLoadout | undefined): boolean {
  const definition = loadout === undefined ? undefined : getSet(loadout.setId);
  return isValidSetLoadout(loadout, definition) && definition?.kind === "persistent";
}

/** Persistent bonus of a stat set in basis points; undefined for other sets. */
export function getSetStatBonus(
  loadout: SetLoadout | undefined,
): { stat: SetStatSlot; bonusBps: number } | undefined {
  const definition = loadout === undefined ? undefined : getSet(loadout.setId);
  if (loadout === undefined || !isValidSetLoadout(loadout, definition) || !definition.statBonus) {
    return undefined;
  }
  return {
    stat: definition.statBonus.stat,
    bonusBps: definition.statBonus.bonusByPieces[loadout.pieceCount as 3 | 4 | 5],
  };
}

/**
 * Stat sets write into the base stat snapshot once on entry, and the battle core does not
 * recompute them afterwards. Qilin raises both physical and magic defense; every other set maps
 * to one stat slot.
 */
export function applyPersistentSetBonus(
  baseStats: BaseStats,
  loadout: SetLoadout | undefined,
): BaseStats {
  const bonus = getSetStatBonus(loadout);
  if (!bonus || bonus.bonusBps <= 0) {
    return baseStats;
  }

  const scale = (value: number): number => Math.floor(value * (10_000 + bonus.bonusBps) / 10_000);
  switch (bonus.stat) {
    case "physicalAttack":
      return withPhysicalAttack(baseStats, scale(baseStats.physicalAttack));
    case "magicAttack":
      return { ...baseStats, magicAttack: scale(baseStats.magicAttack) };
    case "maxHp":
      return { ...baseStats, maxHp: scale(baseStats.maxHp) };
    case "speed":
      return { ...baseStats, speed: scale(baseStats.speed) };
    case "defense":
      return {
        ...baseStats,
        physicalDefense: scale(baseStats.physicalDefense),
        magicDefense: scale(baseStats.magicDefense),
      };
  }
}

import { NATIVE_CHARACTERS, type CharacterRace } from "./native-player-characters";
import { BASIS_POINTS } from "./rules";
import type { RandomSource } from "./resolve-round";
import type { AbilityDefinition, AbilityId, BattleState, CharacterId } from "./types";

/**
 * Character skills of the existing eight heroes and the identities of newly added native heroes.
 *
 * Character skill effects never read panel values such as attack or magic damage; they use only fixed ratios,
 * statuses, action order and rage, so they work whatever sect route the hero takes.
 */

export interface CharacterIdentity {
  id: CharacterId;
  name: string;
  gender?: "male" | "female";
  race?: CharacterRace;
  /** Command IDs of active character skills. */
  activeAbilityId?: AbilityId;
  passiveName: string;
  passiveDescription: string;
}

export const CHARACTER_SKILL_COOLDOWN_ROUNDS = 5;

/** Entry speed variance: +/-10%. */
export const SPEED_ROLL_MIN_BPS = -1_000;
export const SPEED_ROLL_MAX_BPS = 1_000;
/** Yun Tianhe's "child of the wilds": shifts the whole variance range up by 3%. */
export const TIANHE_SPEED_ROLL_SHIFT_BPS = 300;

export const HUNTER_MARK_ROUNDS = 2;
export const HUNTER_MARK_DAMAGE_TAKEN_BONUS_BPS = 800;
export const HUNTER_MARK_HEALING_PENALTY_BPS = 2_000;

export const SWORD_ARRAY_ROUNDS = 2;
export const SWORD_ARRAY_DAMAGE_REDUCTION_BPS = 2_000;
export const ZIYING_SEAL_SHORTEN_CHANCE_BPS = 5_000;

export const RECALL_PENALTY_BPS = 1_000;

export const XIAOYAO_RAGE_STEAL = 20;
export const XIAOYAO_DODGE_BONUS_BPS = 400;
export const XIAOYAO_DODGE_RAGE = 3;

export const LINGER_SACRIFICE_HP_BPS = 2_500;
export const LINGER_SACRIFICE_HEAL_MULTIPLIER_BPS = 15_000;
export const LINGER_LOW_HP_THRESHOLD_BPS = 3_000;
export const LINGER_LOW_HP_HEAL_BPS = 1_200;
export const LINGER_PASSIVE_COOLDOWN_ROUNDS = 10;

export const LINGSHA_DAMAGE_BPS = 500;
export const LINGSHA_SUMMON_DAMAGE_BPS = 1_000;
export const BUFF_BLOCK_ROUNDS = 2;
export const LINGSHA_LOW_HP_THRESHOLD_BPS = 5_000;
export const LINGSHA_LOW_HP_OUTPUT_BONUS_BPS = 600;
export const LINGSHA_LOW_HP_SPEED_BONUS_BPS = 500;

export const LIGHT_SLEEP_ROUNDS = 3;
export const MENGLI_SEALED_REGEN_BPS = 300;

export const XIA_TAUNT_ROUNDS = 2;
export const XIA_FURY_RAGE = 15;
export const XIA_FURY_BONUS_BPS = 1_000;
/** Righteous anger lasts until the end of Xia's next action; the round count is only a long-enough cap. */
export const XIA_FURY_ROUNDS = 99;

export const CHARACTER_ABILITY_IDS = {
  "yun-tianhe": "character_yun_tianhe_sun_hunt",
  "murong-ziying": "character_murong_ziying_sword_array",
  "xiahou-jinxuan": "character_xiahou_jinxuan_strategy",
  "li-xiaoyao": "character_li_xiaoyao_cloud_hand",
  "zhao-linger": "character_zhao_linger_sacrifice",
  "han-lingsha": "character_han_lingsha_tomb_charm",
  "liu-mengli": "character_liu_mengli_dream",
  xia: "character_xia_provoke",
} as const satisfies Partial<Record<CharacterId, AbilityId>>;

export const CUSTOM_CHARACTERS: readonly CharacterIdentity[] = [
  {
    id: "yun-tianhe",
    name: "云天河",
    gender: "male",
    activeAbilityId: CHARACTER_ABILITY_IDS["yun-tianhe"],
    passiveName: "山野之子",
    passiveDescription: "进场速度波动区间整体上移 3%。所有攻击都是远程，不会触发敌方的反击、魔法反击、反震与门派反击。",
  },
  {
    id: "murong-ziying",
    name: "慕容紫英",
    gender: "male",
    activeAbilityId: CHARACTER_ABILITY_IDS["murong-ziying"],
    passiveName: "琼华剑心",
    passiveDescription: "每次被封印时，50% 概率使封印回合 -1。",
  },
  {
    id: "xiahou-jinxuan",
    name: "夏侯瑾轩",
    gender: "male",
    activeAbilityId: CHARACTER_ABILITY_IDS["xiahou-jinxuan"],
    passiveName: "过目不忘",
    passiveDescription: "同一敌人连续两回合对他使用同一技能时，第二次伤害与封印命中 -10%。",
  },
  {
    id: "li-xiaoyao",
    name: "李逍遥",
    gender: "male",
    activeAbilityId: CHARACTER_ABILITY_IDS["li-xiaoyao"],
    passiveName: "醉仙望月步",
    passiveDescription: "物理躲避 +4%，每次躲避成功获得 3 点愤怒。",
  },
  {
    id: "zhao-linger",
    name: "赵灵儿",
    gender: "female",
    activeAbilityId: CHARACTER_ABILITY_IDS["zhao-linger"],
    passiveName: "女娲血脉",
    passiveDescription: "受到伤害后气血低于 30% 时，立即回复 12% 最大气血；内置冷却 10 回合。",
  },
  {
    id: "han-lingsha",
    name: "韩菱纱",
    gender: "female",
    activeAbilityId: CHARACTER_ABILITY_IDS["han-lingsha"],
    passiveName: "向死而生",
    passiveDescription: "气血低于 50% 时，造成的伤害与治疗 +6%，速度 +5%。",
  },
  {
    id: "liu-mengli",
    name: "柳梦璃",
    gender: "female",
    activeAbilityId: CHARACTER_ABILITY_IDS["liu-mengli"],
    passiveName: "织梦",
    passiveDescription: "处于封印类状态时，每回合结束回复 3% 最大气血与 3% 最大魔法。",
  },
  {
    id: "xia",
    name: "瑕",
    gender: "female",
    activeAbilityId: CHARACTER_ABILITY_IDS.xia,
    passiveName: "同袍义愤",
    passiveDescription: "有友方人物倒地时获得 15 点愤怒，下一次行动的伤害或治疗 +10%。",
  },
];

export const CHARACTER_IDENTITIES: readonly CharacterIdentity[] = [...CUSTOM_CHARACTERS, ...NATIVE_CHARACTERS];

export const CHARACTER_IDS: readonly CharacterId[] = CHARACTER_IDENTITIES.map((identity) => identity.id);

export function isCharacterId(value: unknown): value is CharacterId {
  return typeof value === "string" && (CHARACTER_IDS as readonly string[]).includes(value);
}

export function getCharacterIdentity(characterId: CharacterId): CharacterIdentity {
  const identity = CHARACTER_IDENTITIES.find((candidate) => candidate.id === characterId);
  if (!identity) {
    throw new Error(`未知的角色身份：${characterId}。`);
  }
  return identity;
}

/** Yunchou weiwo is attached to Jinxuan's sect command and cannot be submitted as a separate action. */
export const JINXUAN_STRATEGY_ABILITY_ID = CHARACTER_ABILITY_IDS["xiahou-jinxuan"];

function characterAbility(
  characterId: keyof typeof CHARACTER_ABILITY_IDS,
  label: string,
  description: string,
  targetSide: AbilityDefinition["targetSide"],
  extra: Partial<AbilityDefinition> = {},
): AbilityDefinition {
  return {
    id: CHARACTER_ABILITY_IDS[characterId],
    label,
    description,
    characterId,
    tags: ["character"],
    mpCost: 0,
    targetSide,
    maximumTargets: 1,
    ...extra,
  };
}

/** Character skills are also registered in the skill table, so command validation, the catalog and battle logs recognize them. */
export const characterAbilityDefinitions: Record<AbilityId, AbilityDefinition> = Object.fromEntries([
  characterAbility(
    "yun-tianhe",
    "射日锁猎",
    "本回合最先出手，给一个敌人挂上猎印 2 回合：受到的伤害 +8%，受到的治疗 -20%。",
    "enemy",
    { actionPriority: 1 },
  ),
  characterAbility(
    "murong-ziying",
    "剑匣护阵",
    "一名友方（可选自己）到下回合结束受到的伤害 -20%，并清除、免疫增伤与降疗类负面状态。",
    "ally",
  ),
  characterAbility(
    "xiahou-jinxuan",
    "运筹帷幄",
    "附在门派指令上：瑾轩行动后，被运筹的友方紧接着行动；如在浅眠则先唤醒。",
    "ally",
  ),
  characterAbility(
    "li-xiaoyao",
    "飞龙探云手",
    "偷走一个敌人最后获得的增益；没有增益时偷 20 点愤怒。",
    "enemy",
  ),
  characterAbility(
    "zhao-linger",
    "舍身祈愿",
    "扣除自身 25% 当前气血，为一名其他友方解除 1 个负面状态，再回复扣除量 ×1.5 的气血。",
    "ally",
  ),
  characterAbility(
    "han-lingsha",
    "摸金符",
    "造成目标 5% 最大气血的伤害（对召唤兽 10%），目标 2 回合内不能获得增益。",
    "enemy",
  ),
  characterAbility(
    "liu-mengli",
    "入梦",
    "让一个敌人浅眠 3 回合，无法行动；受到扣血伤害即醒。命中按封印计算。",
    "enemy",
  ),
  characterAbility(
    "xia",
    "挑衅",
    "2 回合内，一个敌人的单体技能只能以瑕为目标。",
    "enemy",
  ),
].map((ability) => [ability.id, ability]));

export function characterAbilityIdFor(characterId: CharacterId | undefined): AbilityId | undefined {
  return characterId === undefined ? undefined : (CHARACTER_ABILITY_IDS as Partial<Record<CharacterId, AbilityId>>)[characterId];
}

export function speedRollRange(characterId: CharacterId | undefined): { minimumBps: number; maximumBps: number } {
  const shift = characterId === "yun-tianhe" ? TIANHE_SPEED_ROLL_SHIFT_BPS : 0;
  return { minimumBps: SPEED_ROLL_MIN_BPS + shift, maximumBps: SPEED_ROLL_MAX_BPS + shift };
}

/**
 * Entry speed variance: rolls once for each unit that has not rolled yet, fixed for the whole battle.
 * Called by the server when units enter (battle start, wave change, summon units appearing after resolution).
 */
export function assignEntrySpeedRolls(state: BattleState, random: RandomSource): void {
  for (const unit of Object.values(state.units).sort((left, right) => left.id.localeCompare(right.id))) {
    if (unit.speedRollBps !== undefined) {
      continue;
    }
    const range = speedRollRange(unit.kind === "hero" ? unit.characterId : undefined);
    // Formation slot "speed variance bounds": shifts the whole variance range.
    const shift = unit.teamModifiers?.speedRollShiftBps ?? 0;
    const minimumBps = range.minimumBps + shift;
    const maximumBps = range.maximumBps + shift;
    const rollBps = random({
      round: state.round,
      actionId: "entry",
      sourceId: unit.id,
      targetId: unit.id,
      checkId: "speed-roll",
    });
    unit.speedRollBps = minimumBps + Math.floor(rollBps * (maximumBps - minimumBps + 1) / BASIS_POINTS);
  }
}

import type { CharacterId } from "./types";
import type { BaseStats } from "./types";
import { getCharacterIdentity } from "./character-skills";
import { MHXY_PARTNERS, mhxyPartnerId } from "./mhxy-partners";
import { clampTraitTier, LEADER_BATTLE_TIER, LEADER_DUNGEON_TIER, LEADER_FIELD_TIER } from "./native-character-traits";

/** Out-of-battle luck and map-travel bonuses; all percentages are basis points, relative to the original chance or value. */
export type LeaderFieldEffect =
  | { kind: "moveSpeed"; bps: number }
  | { kind: "journalDrop"; bps: number }
  | { kind: "specialSkillToken"; bps: number }
  | { kind: "forgeLuck"; bps: number }
  | { kind: "encounterRate"; bps: number }
  | { kind: "treasureRare"; bps: number };

/** Applies only in battles of the given mode. */
export type LeaderBattleKind = "tower" | "zhenmo" | "yijie" | "wild" | "hero-dungeon" | "pvp";

export interface LeaderDungeonEffect {
  battleKind: LeaderBattleKind;
  damageDealtBps?: number;
  damageTakenBps?: number;
}

/** Applies in battle to every hero on the team; damage modifiers also apply to summons. The battle does not reveal who the leader is. */
export type LeaderBattleEffect =
  | { kind: "damageDealt"; bps: number }
  | { kind: "damageTaken"; bps: number }
  | { kind: "speed"; bps: number }
  | { kind: "sealResistance"; bps: number }
  | { kind: "healingPower"; bps: number }
  | { kind: "physicalCritical"; bps: number }
  | { kind: "magicCritical"; bps: number }
  | { kind: "physicalDodge"; bps: number }
  | { kind: "magicDodge"; bps: number }
  | { kind: "initialRage"; amount: number };

export interface LeaderTrait {
  characterId: CharacterId;
  name: string;
  field: LeaderFieldEffect;
  dungeon: LeaderDungeonEffect;
  battle: LeaderBattleEffect;
}

/** Leader trait by hero tier: the field, dungeon, and battle parts unlock at tiers 3, 4, and 5; locked parts are empty. */
export interface ActiveLeaderTrait {
  characterId: CharacterId;
  name: string;
  field?: LeaderFieldEffect;
  dungeon?: LeaderDungeonEffect;
  battle?: LeaderBattleEffect;
}

type TraitRow = [CharacterId, string, LeaderFieldEffect, LeaderDungeonEffect, LeaderBattleEffect];

const move = (bps: number): LeaderFieldEffect => ({ kind: "moveSpeed", bps });
const journal = (bps: number): LeaderFieldEffect => ({ kind: "journalDrop", bps });
const token = (bps: number): LeaderFieldEffect => ({ kind: "specialSkillToken", bps });
const forge = (bps: number): LeaderFieldEffect => ({ kind: "forgeLuck", bps });
const encounter = (bps: number): LeaderFieldEffect => ({ kind: "encounterRate", bps });
const treasure = (bps: number): LeaderFieldEffect => ({ kind: "treasureRare", bps });
const dealt = (battleKind: LeaderBattleKind, bps: number): LeaderDungeonEffect => ({ battleKind, damageDealtBps: bps });
const taken = (battleKind: LeaderBattleKind, bps: number): LeaderDungeonEffect => ({ battleKind, damageTakenBps: -bps });

/** The twenty-six native heroes and the nineteen sanjie generals; the generals have higher values. Leader traits for Xianjian heroes are not designed yet. */
const ROWS: readonly TraitRow[] = [
  ["htz-0121", "云天之志", move(2000), dealt("tower", 800), { kind: "damageDealt", bps: 300 }],
  ["htz-0122", "龙吟", token(2500), dealt("zhenmo", 800), { kind: "initialRage", amount: 10 }],
  ["htz-0111", "青锋", forge(2000), dealt("wild", 800), { kind: "physicalCritical", bps: 200 }],
  ["htz-0112", "白衣书生", journal(2500), dealt("hero-dungeon", 600), { kind: "healingPower", bps: 500 }],
  ["htz-0113", "飞扬", move(2500), dealt("yijie", 800), { kind: "speed", bps: 300 }],
  ["htz-0114", "归途", encounter(-3000), taken("wild", 800), { kind: "physicalDodge", bps: 300 }],
  ["htz-0123", "凌风", move(1500), dealt("pvp", 300), { kind: "speed", bps: 300 }],
  ["htz-0124", "知尘", treasure(2500), taken("zhenmo", 800), { kind: "magicDodge", bps: 300 }],
  ["htz-0131", "九幽", encounter(3000), dealt("tower", 800), { kind: "magicCritical", bps: 200 }],
  ["htz-0132", "问天", token(2500), taken("pvp", 300), { kind: "damageDealt", bps: 300 }],
  ["htz-0133", "无忧", journal(2500), taken("hero-dungeon", 600), { kind: "damageTaken", bps: -300 }],
  ["htz-0134", "轻涂", forge(2000), dealt("yijie", 800), { kind: "sealResistance", bps: 500 }],
  ["htz-0135", "夜侯", encounter(3000), dealt("wild", 800), { kind: "magicCritical", bps: 200 }],
  ["htz-0211", "飞燕", move(2000), dealt("zhenmo", 800), { kind: "physicalDodge", bps: 300 }],
  ["htz-0212", "碧秋", treasure(2500), taken("tower", 800), { kind: "healingPower", bps: 500 }],
  ["htz-0213", "烟然", journal(2500), dealt("pvp", 300), { kind: "magicDodge", bps: 300 }],
  ["htz-0217", "御景", token(2500), dealt("hero-dungeon", 600), { kind: "sealResistance", bps: 500 }],
  ["htz-0221", "临香", forge(2000), dealt("zhenmo", 800), { kind: "healingPower", bps: 500 }],
  ["htz-0222", "霜月", move(1500), taken("yijie", 800), { kind: "damageTaken", bps: -300 }],
  ["htz-0223", "解语", treasure(2500), dealt("wild", 800), { kind: "sealResistance", bps: 500 }],
  ["htz-0224", "江雪", encounter(-3000), dealt("tower", 800), { kind: "magicCritical", bps: 200 }],
  ["htz-0231", "千寻", token(2500), dealt("tower", 800), { kind: "physicalCritical", bps: 200 }],
  ["htz-0232", "星遥", journal(2500), taken("zhenmo", 800), { kind: "damageTaken", bps: -300 }],
  ["htz-0233", "云舒", forge(2000), dealt("hero-dungeon", 600), { kind: "speed", bps: 300 }],
  ["htz-0234", "无殇", move(2000), dealt("yijie", 800), { kind: "damageDealt", bps: 300 }],
  ["htz-0235", "清晚", treasure(2500), taken("pvp", 300), { kind: "physicalCritical", bps: 200 }],
  ["htz-1580", "天河水师", move(3000), taken("wild", 1000), { kind: "damageTaken", bps: -400 }],
  ["htz-1615", "宝葫芦", treasure(3500), dealt("zhenmo", 1000), { kind: "healingPower", bps: 600 }],
  ["htz-1685", "潜渊", encounter(-4000), dealt("yijie", 1000), { kind: "speed", bps: 400 }],
  ["htz-1710", "建木荫庇", journal(3500), taken("hero-dungeon", 800), { kind: "healingPower", bps: 700 }],
  ["htz-1745", "镇守", forge(3000), taken("tower", 1000), { kind: "damageTaken", bps: -400 }],
  ["htz-2066", "运筹", token(3500), dealt("pvp", 400), { kind: "sealResistance", bps: 700 }],
  ["htz-2074", "开路先锋", move(3000), dealt("wild", 1000), { kind: "initialRage", amount: 15 }],
  ["htz-2076", "疾行", move(3500), dealt("hero-dungeon", 800), { kind: "speed", bps: 400 }],
  ["htz-2077", "金仙点化", token(3500), taken("zhenmo", 1000), { kind: "magicDodge", bps: 400 }],
  ["htz-2078", "天眼神通", treasure(3500), dealt("tower", 1000), { kind: "physicalCritical", bps: 300 }],
  ["htz-2079", "五庄观", forge(3000), taken("yijie", 1000), { kind: "healingPower", bps: 700 }],
  ["htz-2080", "龙宫宝库", treasure(3500), dealt("zhenmo", 1000), { kind: "magicCritical", bps: 300 }],
  ["htz-2081", "普度", journal(3500), taken("pvp", 400), { kind: "damageTaken", bps: -400 }],
  ["htz-2082", "百兽率从", encounter(4000), dealt("wild", 1000), { kind: "physicalCritical", bps: 300 }],
  ["htz-2083", "平天威势", token(3500), dealt("yijie", 1000), { kind: "damageDealt", bps: 400 }],
  ["htz-2084", "幽冥愿力", journal(3500), taken("tower", 1000), { kind: "sealResistance", bps: 700 }],
  ["htz-2085", "盘丝洞府", encounter(4000), dealt("hero-dungeon", 800), { kind: "physicalDodge", bps: 400 }],
  ["htz-2086", "巫蛊", forge(3000), dealt("pvp", 400), { kind: "damageDealt", bps: 400 }],
  ["htz-2060", "无名谷主", token(3500), dealt("hero-dungeon", 800), { kind: "physicalCritical", bps: 300 }],
];

/** Leader traits of Fantasy Westward Journey partners, at the same values as the sanjie generals. */
const MHXY_ROWS: readonly TraitRow[] = MHXY_PARTNERS.map((entry): TraitRow => {
  const { leader } = entry;
  const [fieldKind, fieldBps] = leader.field;
  const [battleKind, mode, dungeonBps] = leader.dungeon;
  const [effectKind, value] = leader.battle;
  const battle: LeaderBattleEffect = effectKind === "initialRage" ? { kind: "initialRage", amount: value }
    : { kind: effectKind, bps: effectKind === "damageTaken" ? -value : value };
  return [mhxyPartnerId(entry), leader.name, { kind: fieldKind, bps: fieldBps },
    mode === "dealt" ? dealt(battleKind, dungeonBps) : taken(battleKind, dungeonBps), battle];
});

export const LEADER_TRAITS: readonly LeaderTrait[] = [...ROWS, ...MHXY_ROWS].map(([characterId, name, field, dungeon, battle]) => ({
  characterId, name, field, dungeon, battle,
}));

export function leaderTraitFor(characterId: CharacterId | undefined): LeaderTrait | undefined {
  return characterId === undefined ? undefined : LEADER_TRAITS.find(trait => trait.characterId === characterId);
}

/** The leader trait actually active for this hero at the given tier; undefined when none of the three parts is unlocked. */
export function activeLeaderTrait(characterId: CharacterId | undefined, tier: number | undefined): ActiveLeaderTrait | undefined {
  const trait = leaderTraitFor(characterId);
  const current = clampTraitTier(tier);
  if (!trait || current < LEADER_FIELD_TIER) return undefined;
  return {
    characterId: trait.characterId,
    name: trait.name,
    field: trait.field,
    ...(current >= LEADER_DUNGEON_TIER ? { dungeon: trait.dungeon } : {}),
    ...(current >= LEADER_BATTLE_TIER ? { battle: trait.battle } : {}),
  };
}

/** One field bonus of the current leader; 0 when there is no such trait or it is still locked. */
export function leaderFieldBps(trait: ActiveLeaderTrait | undefined, kind: LeaderFieldEffect["kind"]): number {
  return trait?.field?.kind === kind ? trait.field.bps : 0;
}

/** Scales a chance by a relative bonus, capped at certain. */
export function boostedChance(chance: number, bps: number): number {
  return Math.min(1, Math.max(0, chance * (10_000 + bps) / 10_000));
}

const percent = (bps: number) => `${bps > 0 ? "+" : ""}${bps / 100}%`;

const FIELD_TEXT: Record<LeaderFieldEffect["kind"], string> = {
  moveSpeed: "场外移动速度",
  journalDrop: "召唤兽图鉴碎片掉落几率",
  specialSkillToken: "特殊兽诀令牌掉落几率",
  forgeLuck: "打造时特效、特技与次级属性的出现几率",
  encounterRate: "野外遇敌几率",
  treasureRare: "藏宝图挖出兽诀的几率",
};

const BATTLE_KIND_TEXT: Record<LeaderBattleKind, string> = {
  tower: "冥塔地宫", zhenmo: "镇魔", yijie: "异界逃星", wild: "野外遭遇", "hero-dungeon": "英雄副本", pvp: "玩家对战",
};

function battleText(effect: LeaderBattleEffect): string {
  switch (effect.kind) {
    case "damageDealt": return `全队造成的伤害${percent(effect.bps)}`;
    case "damageTaken": return `全队受到的伤害${percent(effect.bps)}`;
    case "speed": return `全队人物速度${percent(effect.bps)}`;
    case "sealResistance": return `全队人物抗封印${percent(effect.bps)}`;
    case "healingPower": return `全队人物治疗效果${percent(effect.bps)}`;
    case "physicalCritical": return `全队人物物理暴击率${percent(effect.bps)}`;
    case "magicCritical": return `全队人物法术暴击率${percent(effect.bps)}`;
    case "physicalDodge": return `全队人物物理躲避率${percent(effect.bps)}`;
    case "magicDodge": return `全队人物法术躲避率${percent(effect.bps)}`;
    case "initialRage": return `全队人物开场愤怒+${effect.amount}`;
  }
}

export function leaderTraitDescription(trait: LeaderTrait) {
  const dungeonParts = [
    trait.dungeon.damageDealtBps ? `造成的伤害${percent(trait.dungeon.damageDealtBps)}` : "",
    trait.dungeon.damageTakenBps ? `受到的伤害${percent(trait.dungeon.damageTakenBps)}` : "",
  ].filter(Boolean).join("，");
  return {
    field: `${FIELD_TEXT[trait.field.kind]}${percent(trait.field.bps)}`,
    dungeon: `${BATTLE_KIND_TEXT[trait.dungeon.battleKind]}中全队${dungeonParts}`,
    battle: battleText(trait.battle),
  };
}

/** Trait description sent to the client and the AI, with the unlock tier of each part; when a tier is given, it also marks whether each part is active. Returns null for heroes without a trait. */
export function leaderTraitSnapshot(characterId: CharacterId | undefined, tier?: number) {
  const trait = leaderTraitFor(characterId);
  if (!trait) return null;
  const current = tier === undefined ? undefined : clampTraitTier(tier);
  return {
    name: trait.name,
    identityName: getCharacterIdentity(trait.characterId).name,
    ...leaderTraitDescription(trait),
    unlockTiers: { field: LEADER_FIELD_TIER, dungeon: LEADER_DUNGEON_TIER, battle: LEADER_BATTLE_TIER },
    ...(current === undefined ? {} : {
      active: { field: current >= LEADER_FIELD_TIER, dungeon: current >= LEADER_DUNGEON_TIER, battle: current >= LEADER_BATTLE_TIER },
    }),
  };
}

/** Team-wide modifiers the leader brings to this battle. */
export interface LeaderBattleModifiers {
  damageDealtBps: number;
  damageTakenBps: number;
  stats: (stats: BaseStats) => BaseStats;
  initialRage: number;
}

export function leaderBattleModifiers(trait: ActiveLeaderTrait | undefined, battleKind: LeaderBattleKind | undefined): LeaderBattleModifiers {
  const effect = trait?.battle;
  const dungeon = trait?.dungeon?.battleKind === battleKind ? trait?.dungeon : undefined;
  const add = (stats: BaseStats, key: keyof BaseStats, bps: number): BaseStats => ({ ...stats, [key]: ((stats[key] as number | undefined) ?? 0) + bps });
  return {
    damageDealtBps: (effect?.kind === "damageDealt" ? effect.bps : 0) + (dungeon?.damageDealtBps ?? 0),
    damageTakenBps: (effect?.kind === "damageTaken" ? effect.bps : 0) + (dungeon?.damageTakenBps ?? 0),
    initialRage: effect?.kind === "initialRage" ? effect.amount : 0,
    stats: (stats) => {
      switch (effect?.kind) {
        case "speed": return { ...stats, speed: Math.max(1, Math.floor(stats.speed * (10_000 + effect.bps) / 10_000)) };
        case "sealResistance": return add(stats, "sealResistanceBps", effect.bps);
        case "healingPower": return add(stats, "healingPowerBps", effect.bps);
        case "physicalCritical": return add(stats, "physicalCriticalChanceBps", effect.bps);
        case "magicCritical": return add(stats, "magicCriticalChanceBps", effect.bps);
        case "physicalDodge": return add(stats, "physicalDodgeRateBps", effect.bps);
        case "magicDodge": return add(stats, "magicDodgeRateBps", effect.bps);
        default: return stats;
      }
    },
  };
}

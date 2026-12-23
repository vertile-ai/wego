import type { GuixuAffixId } from "./types";

/**
 * Catalog of Guixu proofs: each proof is "kind x star level", and affixes are fixed by kind (following the Guixu of Fantasy Westward Journey).
 * Pure data, shared by the item catalog, server opening and description text.
 */
export type GuixuKindId =
  | "xiangyao"
  | "tiangang"
  | "disha"
  | "yijie"
  | "shengxiao"
  | "tower_tongtiao"
  | "tower_ansha"
  | "tower_juedou"
  | "tower_juedi";

export interface GuixuKindDefinition {
  id: GuixuKindId;
  /** Kind name used in the proof name and battle title. */
  name: string;
  /** Where to open: open with the proof at this NPC. */
  npcId: string;
  npcName: string;
  /** The WEGO mode it reuses. */
  base: "ring" | "star" | "tower";
  affixes: readonly GuixuAffixId[];
  /** Number of stages fought in one Guixu run. */
  stageCount: number;
}

export const GUIXU_MAX_STAR = 5;
/** The reference game requires level 50. */
export const GUIXU_MIN_LEVEL = 50;
/** Task time limit after opening: within two hours it can be challenged repeatedly at the matching NPC; after that the task is void. No daily limit; any proof can be used. */
export const GUIXU_TASK_DURATION_MS = 2 * 60 * 60 * 1000;

export const GUIXU_AFFIX_DETAILS: Readonly<Record<GuixuAffixId, { name: string; effect: string; counter: string }>> = {
  lunhui: { name: "轮回", effect: "敌方召唤类单位倒地后化为鬼魂，3回合后以三成气血复活，可反复复活。", counter: "驱鬼或在复活前清场。" },
  jibian: { name: "畸变", effect: "每通过一关，之后各关敌人造成的伤害提高10%。", counter: "前几关保留状态，后几关集中爆发。" },
  nijing: { name: "逆境", effect: "敌方全体都带晶清诀；己方被封不少于三人时立即解封。", counter: "封印要一次封够，或优先击倒解封者。" },
  zhiming: { name: "致命", effect: "我方人物倒地后4回合内不能被复活。", counter: "先保命，减少倒地。" },
  juedou: { name: "决斗", effect: "敌人每回合造成与受到的伤害各提高10%，最多各提高100%。", counter: "速战速决，后期注意防御。" },
  ansha: { name: "暗杀", effect: "敌方每倒下一个单位，其余敌人伤害提高10%，最多提高50%。", counter: "先击倒伤害最高的敌人。" },
  jizhan: { name: "激战", effect: "敌人气血越低伤害越高：每损失10%气血，伤害提高5%。", counter: "残血敌人优先补刀，不要压血。" },
  yingbian: { name: "应变", effect: "每回合开始时，若没有变异怪，随机一只敌人变异；变异怪每持续一回合伤害提高15%，最多提高75%。", counter: "随时转火击倒变异怪。" },
  tongtiao: { name: "同调", effect: "敌人生命相连：单位受到的敌方物理或法术伤害由场上全部同调敌人平摊。", counter: "群体攻击更划算，单体集火被平摊。" },
};

const ZHANYAO = { npcId: "changan-zhanyao-bang", npcName: "长安斩妖除魔榜" };
const TOWER = { npcId: "changan-shenmo-tower", npcName: "神魔之塔入口" };

export const GUIXU_KINDS: readonly GuixuKindDefinition[] = [
  { id: "xiangyao", name: "降妖", ...ZHANYAO, base: "ring", affixes: ["lunhui", "jibian", "nijing"], stageCount: 5 },
  { id: "tiangang", name: "天罡", npcId: "nverguo-tiangang-envoy", npcName: "女儿国天罡使者", base: "star", affixes: ["zhiming", "nijing"], stageCount: 1 },
  { id: "disha", name: "地煞", npcId: "nverguo-disha-envoy", npcName: "女儿国地煞使者", base: "star", affixes: ["juedou", "nijing"], stageCount: 1 },
  { id: "yijie", name: "异界逃星", npcId: "nverguo-yijie-envoy", npcName: "女儿国异界逃星使者", base: "star", affixes: ["ansha", "jizhan"], stageCount: 1 },
  { id: "shengxiao", name: "生肖", npcId: "nverguo-zodiac-envoy", npcName: "女儿国生肖使者", base: "star", affixes: ["jibian", "yingbian"], stageCount: 3 },
  { id: "tower_tongtiao", name: "神魔之塔·同调", ...TOWER, base: "tower", affixes: ["tongtiao"], stageCount: 5 },
  { id: "tower_ansha", name: "神魔之塔·暗杀", ...TOWER, base: "tower", affixes: ["ansha"], stageCount: 5 },
  { id: "tower_juedou", name: "神魔之塔·决斗", ...TOWER, base: "tower", affixes: ["juedou"], stageCount: 5 },
  { id: "tower_juedi", name: "神魔之塔·绝地", ...TOWER, base: "tower", affixes: ["zhiming", "nijing"], stageCount: 5 },
];

const STAR_NAMES = ["", "一星", "二星", "三星", "四星", "五星"] as const;

export function guixuStarName(star: number): string {
  return STAR_NAMES[star] ?? `${star}星`;
}

export function guixuKind(id: string): GuixuKindDefinition | undefined {
  return GUIXU_KINDS.find(kind => kind.id === id);
}

export function guixuProofItemId(kind: GuixuKindId, star: number): string {
  return `guixu_proof_${kind}_${star}`;
}

/** Looks up kind and star level from an item id; returns undefined if it is not a Guixu proof. */
export function parseGuixuProofItemId(itemId: string): { kind: GuixuKindDefinition; star: number } | undefined {
  const match = /^guixu_proof_([a-z_]+)_(\d)$/.exec(itemId);
  if (!match) return undefined;
  const kind = guixuKind(match[1]!);
  const star = Number(match[2]);
  return kind && star >= 1 && star <= GUIXU_MAX_STAR ? { kind, star } : undefined;
}

export function guixuProofLabel(kind: GuixuKindDefinition, star: number): string {
  return `挑战令·${kind.name}（${guixuStarName(star)}）`;
}

export function guixuAffixText(kind: GuixuKindDefinition): string {
  return kind.affixes.map(id => `${GUIXU_AFFIX_DETAILS[id].name}：${GUIXU_AFFIX_DETAILS[id].effect}`).join("\n");
}

/** Item ids of all proofs, ordered by kind and star level. */
export const GUIXU_PROOF_ITEM_IDS: readonly string[] = GUIXU_KINDS.flatMap(kind =>
  Array.from({ length: GUIXU_MAX_STAR }, (_, index) => guixuProofItemId(kind.id, index + 1)));

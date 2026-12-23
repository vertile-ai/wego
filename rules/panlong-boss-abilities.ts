import type { AbilityDefinition } from "./types";

/**
 * Dedicated skills of Panlong Zhenzhu bosses. The reference game gives no coefficients, so power is a WEGO setting:
 * Tianxia Wushuang uses 180, the per-hit power of the Wanshouling group flying strike.
 */
export const panlongBossAbilities: Record<string, AbilityDefinition> = {
  panlong_tianxia_wushuang: {
    id: "panlong_tianxia_wushuang",
    label: "天下无双",
    description: "点选一个敌方目标并随机补足共3个，造成物理伤害；每个目标各有50%几率被特殊冲击，尚未出手的本回合无法行动，对人物同样有效。",
    tags: ["physical"],
    mpCost: 0,
    targetSide: "enemy",
    maximumTargets: 3,
    targetSelection: "selected-plus-random",
    effect: {
      kind: "sequence",
      effects: [
        { kind: "damage", damageKind: "physical", basePower: 180 },
        // Special impact: like the summon impact it causes one round of rest, but every target rolls, and heroes can be hit too.
        { kind: "status", statusId: "resting", remainingRounds: 1, chanceBps: 5_000 },
      ],
    },
  },
};

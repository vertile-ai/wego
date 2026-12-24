import { expect, test } from "vitest";
import { heroBaseStatsForLevel } from "wego-engine/rules/build";
import { inventoryItems } from "wego-engine/rules/inventory";
import {
  applyTransformationSkillStats, PLAYABLE_TRANSFORMATION_CARDS, TRANSFORMATION_CARDS,
} from "wego-engine/rules/transformation-cards";

const byItem = (itemId: string) => TRANSFORMATION_CARDS.find(card => card.itemId === itemId)!;

test("every native card of the reference item table is present and playable", () => {
  const native = new Map(TRANSFORMATION_CARDS.filter(card => card.nativeItemId !== undefined).map(card => [card.nativeItemId, card]));
  const variants = [...native.values()].map(card => card.variant);
  expect(native.size).toBe(260);
  expect(variants.filter(variant => variant === "normal")).toHaveLength(155);
  expect(variants.filter(variant => variant === "mutated")).toHaveLength(105);
  expect(TRANSFORMATION_CARDS.filter(card => card.nativeItemId !== undefined && !PLAYABLE_TRANSFORMATION_CARDS.includes(card))).toEqual([]);
  // Some materials are listed twice under the same item ID; count distinct items.
  const entityIds = new Map(inventoryItems.map(item => [item.id, item.entityId]));
  expect(new Set(entityIds.values()).size).toBe(entityIds.size);
});

test("shipped cards with a native counterpart follow the native table", () => {
  const summary = (itemId: string) => {
    const card = byItem(itemId);
    return [card.skillId, card.statModifiers, card.statPercentBps ?? {}];
  };
  expect(summary("transform_emerald_shadow_naga")).toEqual(["advanced-perception", {}, { physicalDefense: -1_000 }]);
  expect(summary("transform_summon_yaoyun_tianju")).toEqual(["advanced-spell-fluctuation", {}, {}]);
  expect(summary("transform_summon_divine_dragon")).toEqual(["exorcism", { speed: 20 }, {}]);
  expect(summary("transform_summon_jianhun")).toEqual(["advanced-poison", {}, { magicAttack: -1_000 }]);
});

test("generated native cards derive their IDs from the native item ID", () => {
  const card = byItem("transform_native_12589_mutated");
  expect(card).toMatchObject({ entityId: 42_171, nativeItemId: 12_171, speciesId: "jianhun", modelId: "JianHun", variant: "mutated", skillId: "advanced-poison" });
  expect(byItem("transform_native_12505_mutated")).toMatchObject({ entityId: 42_105, label: "大蝙蝠变身卡·变异", skillId: "fire-weakness" });
});

test("panel parts of card skills match the summon panel", () => {
  const base = heroBaseStatsForLevel(100);
  const stats = applyTransformationSkillStats(base, ["advanced-precision", "advanced-nimble", "advanced-luck", "advanced-self-healing"], 100);
  expect(stats).toMatchObject({
    physicalHitRateBps: 14_000, magicHitRateBps: 11_500, physicalDodgeRateBps: 1_500, magicDodgeRateBps: 500, healingReceivedBps: 3_000,
  });
  expect(applyTransformationSkillStats({ ...base, speed: 500 }, ["sluggish"], 100).speed).toBe(352);
  expect(applyTransformationSkillStats({ ...base, speed: 500 }, ["advanced-wit"], 100).speed).toBe(525);
});

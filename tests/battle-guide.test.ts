import { expect, test } from "vitest";
import { actionLimits, battleItemText, blockedReason, statusEffectText } from "wego-engine/rules/battle-guide";
import { combatTerms } from "wego-engine/rules/combat-terms";
import { resolveRound } from "wego-engine/rules/resolve-round";
import { createFiveVFiveScenario } from "wego-engine/rules/scenario";

const hero = "ours-physical-a", mage = "enemy-magic-a", pet = "ours-summon-a";
const kinds = [["普通攻击", "basicAttack", mage], ["药品等物品", "useItem", hero], ["保护", "protect", pet], ["防御", "defend", ""], ["逃跑", "flee", ""]] as const;

test("the limits shown to an AI player match what the resolver lets the unit do", () => {
  for (const restriction of ["skills", "physicalAndSpell", "all", "physical", "spell", "rage"] as const) {
    for (const [label, abilityId, target] of kinds) {
      const state = structuredClone(createFiveVFiveScenario("balanced", "pvp").initialState) as any;
      const unit = state.units[hero];
      unit.statuses = [{ statusId: "sealed", sourceId: mage, remainingRounds: 3, restriction }];
      unit.combatItemSlots = [{ itemId: "golden_wound_medicine", quantity: 5 }];
      const text = actionLimits(unit, state);
      const result = resolveRound(state, [{ actorId: hero, abilityId, targetIds: target ? [target] : [], ...(abilityId === "useItem" ? { itemSlot: 0 } : {}) }] as any,
        { random: () => 5_000 } as any);
      const skipped = result.events.some((event: any) => event.type === "ActionSkipped" && event.actorId === hero && event.reason === "sealed");
      const denied = text.split("；")[0]!;
      expect([restriction, label, denied.includes(label)]).toEqual([restriction, label, skipped]);
      expect(blockedReason(unit, abilityId, state) !== undefined).toBe(skipped);
    }
  }
});

test("statuses and medicine are explained with their real numbers", () => {
  expect(statusEffectText({ statusId: "shield", sourceId: hero, remainingRounds: 2, amount: 595 })).toContain("595");
  expect(statusEffectText({ statusId: "sealed", sourceId: hero, remainingRounds: 2, restriction: "all" })).toContain("全封");
  expect(battleItemText("lingxin_pill", 100, 119)).not.toBe(battleItemText("lingxin_pill", 50, 119));
  for (const term of Object.values(combatTerms)) expect(term).toMatch(/[一-龥]/);
});

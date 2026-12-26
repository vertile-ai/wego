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

test("only an effective item use activates a slot and reports consumption", () => {
  const state = createFiveVFiveScenario("balanced", "pvp").initialState;
  const slots = state.units[hero]!.combatItemSlots!;
  for (const itemId of ["nine_turn_revival_pill", "golden_wound_medicine", "jade_toad_pill", "lingxin_pill"]) {
    const itemSlot = slots.findIndex(slot => slot?.itemId === itemId);
    const { nextState, events } = resolveRound(state, [{ actorId: hero, abilityId: "useItem", targetIds: [hero], itemSlot }]);
    const user = nextState.units[hero]!;
    const uses = events.filter(event => event.type === "ConsumableUsed");
    if (itemId === "lingxin_pill") {
      // Even at full HP with no seal, the guard is a real effect.
      const guard = events.find(event => event.type === "StatusApplied" && event.statusId === "sealGuard");
      expect(guard).toBeDefined();
      expect(uses).toHaveLength(1);
      expect(events.indexOf(uses[0]!)).toBeGreaterThan(events.indexOf(guard!));
      expect(user.combatItemActivated).toEqual([itemSlot]);
      expect(user.combatItemSlots![itemSlot]).toBeNull();
    } else {
      expect(uses).toHaveLength(0);
      expect(user.combatItemSlots).toEqual(slots);
      expect(user.combatItemActivated).toEqual([]);
      expect(user.consumablesUsed).toBe(0);
    }
  }
});

test("statuses and medicine are explained with their real numbers", () => {
  expect(statusEffectText({ statusId: "shield", sourceId: hero, remainingRounds: 2, amount: 595 })).toContain("595");
  expect(statusEffectText({ statusId: "sealed", sourceId: hero, remainingRounds: 2, restriction: "all" })).toContain("全封");
  expect(battleItemText("lingxin_pill", 100, 119)).not.toBe(battleItemText("lingxin_pill", 50, 119));
  for (const term of Object.values(combatTerms)) expect(term).toMatch(/[一-龥]/);
});

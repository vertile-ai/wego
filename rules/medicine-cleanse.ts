import type { MedicineCleanse } from "./inventory";
import { ATTRIBUTE_DEBUFF_STATUS_IDS } from "./summon-skills";
import type { StatusInstance } from "./types";

/** Statuses medicine can remove: Lingxin Pill removes seals, Exorcism Pill poisons, Qiankun Pill stat debuffs and taunt, and Xiaoyao powder alcohol effects, also clearing wine resistance. */
export function medicineCleanseStatusIds(cleanse: MedicineCleanse): ReadonlySet<StatusInstance["statusId"]> {
  switch (cleanse) {
    case "seal":
      return new Set(["sealed", "lightSleep", "itemSealed", "chaosSeal", "dungeonConfused", "formationFrozen"]);
    case "poison":
      return new Set(["poison"]);
    case "attribute":
      return new Set([...ATTRIBUTE_DEBUFF_STATUS_IDS, "formationEclipse", "formationColdCamp", "transformationRevealed", "taunted"]);
    case "alcohol":
      return new Set(["frenzy", "wineDefenseDown", "wineResistance", "medicineDigestion"]);
  }
}

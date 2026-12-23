import { createBattleRandom } from "../battle/battle-random";
import { MHXY_SUMMON_SKILLS_ENABLED, mhxySkillIds } from "./mhxy-summon-skills";
import type { SummonRecord } from "./summons";

// WEGO provisional rates. The PC announcements do not give exact probabilities.
export const DOUBLE_BLESSING_BPS = 2_500;
export const SUPER_BOOK_DROP_BPS = 10;
export const BLESSING_COST = [1, 5, 25] as const;

// Only the 55xxx super book families participate, not similarly named beast skills.
const direct: Record<string, string> = {
  thunder: "thunder-nine-heavens", earth: "landslide", water: "surging-waves", fire: "red-lotus-fire",
  "barrier-break": "barrier-break",
};
export const blessingPool = mhxySkillIds.filter(id => id.startsWith("mhxy-super-") || id.startsWith("super-"));
export function blessingChain(superId: string): string[] {
  const family = superId.replace(/^(mhxy-)?super-/, "");
  return direct[family] ? [direct[family], superId] : [family, "advanced-" + family, superId];
}

export interface BlessingEntry { seed: string; round: number; side: string }
export function blessOnEntry(pet: SummonRecord, entry?: BlessingEntry) {
  const slots = pet.mhxyBlessing?.slots;
  if (!entry || !MHXY_SUMMON_SKILLS_ENABLED || slots?.length !== 4) return { pet, upgrades: [] as string[] };
  const owned = new Set([...pet.innateSkillIds, ...pet.skillIds]);
  const matches = slots.map(id => {
    const chain = blessingChain(id);
    if (owned.has(id)) return undefined;
    const from = chain.slice(0, -1).reverse().find(skill => owned.has(skill));
    return from ? { from, to: chain[chain.indexOf(from) + 1]! } : undefined;
  });
  const random = createBattleRandom(entry.seed);
  const roll = (checkId: string) => random({ round: entry.round, sourceId: entry.side, targetId: pet.id, checkId });
  const first = Math.floor(roll("blessing.primary") / 2500);
  const chosen = [matches.splice(first, 1)[0]];
  if (chosen[0] && matches.every(Boolean) && roll("blessing.double") < DOUBLE_BLESSING_BPS) {
    chosen.push(matches[Math.floor(roll("blessing.extra") * 3 / 10000)]);
  }
  const upgrades: string[] = [];
  for (const match of chosen) {
    if (!match) continue;
    owned.delete(match.from);
    owned.add(match.to);
    upgrades.push(match.to);
  }
  return { pet: upgrades.length ? { ...pet, innateSkillIds: [], skillIds: [...owned] } : pet, upgrades };
}

const superBooks = new Set<string>(blessingPool);
export const isSuperBook = (id: string) => superBooks.has(id);
const faithSkills = new Set(["divine-blessing", "basic-divine-blessing", "ghost", "miracle", "perception",
  "invisibility", "exorcism", "pomelo-rebirth", "thunder-absorption", "earth-absorption", "fire-absorption", "water-absorption"]);
export const isFaith = (id: string) => faithSkills.has(id.replace(/^(advanced-|mhxy-super-)/, ""));

// Equipment participates in highest-tier resolution, never in the blessing lottery.
export function suppressedBooks(ids: string[]): Set<string> {
  const blocked = new Set<string>();
  if (!MHXY_SUMMON_SKILLS_ENABLED) return blocked;
  const denial = ids.includes("mhxy-super-faith-denial");
  for (const id of ids) {
    if (denial && id !== "mhxy-super-faith-denial" && (isSuperBook(id) || isFaith(id))) {
      blocked.add(id);
      continue;
    }
    if (isSuperBook(id)) for (const lower of blessingChain(id).slice(0, -1)) blocked.add(lower);
  }
  return blocked;
}

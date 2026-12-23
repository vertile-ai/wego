/** The five hero slots in the scene, in team slot order. */
export const PARTY_SLOTS = ["seal", "support", "physical-a", "physical-b", "magic"] as const;
export type PartySlot = typeof PARTY_SLOTS[number];

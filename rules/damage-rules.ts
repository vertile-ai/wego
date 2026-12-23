/** WEGO settings: the protector's share in basis points, for both ordered and automatic protection. */
export const PROTECT_SHARE_BPS = 8_000;
export const DRAGON_GUARD_PROTECT_BPS = 9_000;

/** Offline PvP observations: a downed hero loses stored rage and earns none from the lethal hit.
 * Instant saves do not count as knockdowns. Explicit revival grants apply afterwards. */
export function clearsRageOnKnockdown(kind: string): boolean {
  return kind === "hero";
}

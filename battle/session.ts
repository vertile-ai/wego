import type { BattleMode, SideId } from "./side";

/** Phase of a battle session: planning orders, presenting a resolved round, or finished. */
export type BattlePhase = "planning" | "presenting" | "finished";

/** AI-only battles skip the presentation wait: pve with an AI player, or pvp with AI on both sides. */
export function isAiOnly(session: { mode: BattleMode; aiSides: Partial<Record<SideId, boolean>> }): boolean {
  if (session.mode === "pve") {
    return session.aiSides.ours === true || session.aiSides.enemy === true;
  }
  return session.aiSides.ours === true && session.aiSides.enemy === true;
}

/** A pvp battle whose host has joined but whose opponent has not. */
export function isWaitingForPvpOpponent(session: {
  mode: BattleMode; playerSide: SideId; opponentSide: SideId; accountIds: Partial<Record<SideId, string>>;
}): boolean {
  return session.mode === "pvp"
    && session.accountIds[session.playerSide] !== undefined
    && session.accountIds[session.opponentSide] === undefined;
}

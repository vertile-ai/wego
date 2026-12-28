import type { Cell } from "wego-engine/world/grid";
import { serverNow, serverSchedule } from "../runtime";

/**
 * Roaming NPCs: an NPC walks a closed path for ever, and stops for everyone while any player is talking to it.
 *
 * The server sends no positions. Each client works out the position from the path, the server clock and the NPC's
 * `NpcMotion`, so all players see it in the same place: the walk has run for `(heldAtMs ?? now) - lagMs` milliseconds,
 * taken modulo the time one lap needs. Time spent stopped is added to the lag instead of being caught up, so after a
 * chat the NPC goes on from where it stood, at its normal speed.
 *
 * Project design. Stopping during a chat and then resuming from the same spot follows TrinityCore, an open-source
 * World of Warcraft server emulator; it is not confirmed against Blizzard's own servers.
 */

/** A closed path: after the last point the NPC walks back to the first. The third number is the rest there in seconds. */
export type RoamingPath = ReadonlyArray<readonly [x: number, y: number, restSeconds?: number]>;

export interface NpcMotion {
  /** Total time spent stopped in finished chats. */
  lagMs: number;
  /** When the current stop began; null while walking. */
  heldAtMs: number | null;
}

/**
 * Distance in cells from `cell` to the nearest point of the path. Interaction range is checked against the whole path,
 * so a player standing next to the NPC is never refused because of clock or network differences.
 */
export function distanceToPath(path: RoamingPath, cell: Cell): number {
  let best = Infinity;
  for (let index = 0; index < path.length; index++) {
    const [ax, ay] = path[index]!;
    const [bx, by] = path[(index + 1) % path.length]!;
    const length = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((cell[0] - ax) * (bx - ax) + (cell[1] - ay) * (by - ay)) / length));
    best = Math.min(best, Math.hypot(cell[0] - (ax + t * (bx - ax)), cell[1] - (ay + t * (by - ay))));
  }
  return best;
}

export interface NpcChatOptions {
  /** One chat of one player holds the NPC at most this long, even if the player leaves the window open. */
  maxChatMs: number;
  /** Called when an NPC stops or walks on; send the motion to the players on its map. */
  changed(npcId: string, motion: NpcMotion): void;
}

/** Tracks who is talking to which roaming NPC. Kept in memory only: after a restart every NPC walks with no lag. */
export function createNpcChats({ maxChatMs, changed }: NpcChatOptions) {
  const motions = new Map<string, NpcMotion>();
  const chats = new Map<string, { npcId: string; cancelTimeout: () => void }>();

  /** Ends the player's chat, if any; call it on disconnect too. The NPC walks on once nobody is talking to it. */
  function stop(playerId: string): void {
    const chat = chats.get(playerId);
    if (!chat) return;
    chat.cancelTimeout();
    chats.delete(playerId);
    if ([...chats.values()].some(other => other.npcId === chat.npcId)) return;
    const motion = motions.get(chat.npcId)!;
    motion.lagMs += serverNow() - motion.heldAtMs!;
    motion.heldAtMs = null;
    changed(chat.npcId, motion);
  }

  /** Starts a chat and ends the player's previous one. Reporting the same chat again does not extend it. */
  function start(playerId: string, npcId: string): void {
    if (chats.get(playerId)?.npcId === npcId) return;
    stop(playerId);
    chats.set(playerId, { npcId, cancelTimeout: serverSchedule(() => stop(playerId), maxChatMs) });
    const motion = motions.get(npcId) ?? { lagMs: 0, heldAtMs: null };
    if (motion.heldAtMs !== null) return;
    motion.heldAtMs = serverNow();
    motions.set(npcId, motion);
    changed(npcId, motion);
  }

  /** The motion of every NPC that has ever stopped, for a client entering a map; the others have no lag. */
  const list = (): Record<string, NpcMotion> => Object.fromEntries(motions);

  return { start, stop, list };
}

export type NpcChats = ReturnType<typeof createNpcChats>;

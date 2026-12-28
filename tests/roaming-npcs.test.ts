import { afterEach, expect, test } from "vitest";
import { useAgentRuntime, useRealRuntime } from "wego-engine/runtime";
import { createNpcChats, distanceToPath } from "wego-engine/server/roaming-npcs";

afterEach(() => { useRealRuntime(); });

test("an NPC stops for everyone until the last chat ends, then walks on with that time as lag", () => {
  const clock = useAgentRuntime({ seed: "npc" });
  const start = clock.now();
  const pushed: unknown[] = [];
  const chats = createNpcChats({ maxChatMs: 90_000, changed: (npcId, motion) => pushed.push([npcId, { ...motion }]) });

  chats.start("ann", "guard");
  clock.advance(5_000);
  chats.start("ben", "guard");
  chats.stop("ann");
  clock.advance(5_000);
  chats.stop("ben");
  chats.stop("ben");
  expect(pushed).toEqual([["guard", { lagMs: 0, heldAtMs: start }], ["guard", { lagMs: 10_000, heldAtMs: null }]]);

  // Talking to someone else ends the first chat.
  chats.start("ann", "guard");
  clock.advance(1_000);
  chats.start("ann", "cook");
  expect(chats.list()).toEqual({ guard: { lagMs: 11_000, heldAtMs: null }, cook: { lagMs: 0, heldAtMs: start + 11_000 } });
});

test("a chat left open lets the NPC go after the limit, and reporting it again does not extend it", () => {
  const clock = useAgentRuntime({ seed: "npc" });
  const chats = createNpcChats({ maxChatMs: 90_000, changed: () => {} });
  chats.start("ann", "guard");
  clock.advance(60_000);
  chats.start("ann", "guard");
  clock.advance(60_000);
  expect(chats.list()).toEqual({ guard: { lagMs: 90_000, heldAtMs: null } });
});

test("distance is measured to the nearest point of the closed path", () => {
  const path = [[0, 0, 3], [10, 0], [10, 10]] as const;
  expect(distanceToPath(path, [5, 0])).toBe(0);
  expect(distanceToPath(path, [13, 14])).toBe(5);
  // The way back from the last point to the first belongs to the path.
  expect(distanceToPath(path, [5, 5])).toBe(0);
});

import { serverSchedule } from "../runtime";
import { nextFixedSlot, randomTimeInWindow } from "../rules/world/field-monsters";

/**
 * Timers for drops of field monsters on the server runtime (real or agent clock). Each returns the function that stops it.
 */

/** Runs `run(atMs)` at every fixed slot of `intervalMs`, starting with the next one. */
export function scheduleFixedSlots(intervalMs: number, now: () => number, run: (atMs: number) => void): () => void {
  let cancel = () => {};
  const arm = () => {
    const atMs = nextFixedSlot(now(), intervalMs);
    cancel = serverSchedule(() => {
      run(atMs);
      arm();
    }, atMs - now());
  };
  arm();
  return () => cancel();
}

/** Runs `run()` once at a random moment of every `windowMs` window, starting with the next window. */
export function scheduleRandomInWindows(windowMs: number, now: () => number, random: () => number, run: () => void): () => void {
  let cancel = () => {};
  const arm = (windowIndex: number) => {
    const atMs = randomTimeInWindow(windowIndex, windowMs, random);
    cancel = serverSchedule(() => {
      run();
      arm(windowIndex + 1);
    }, Math.max(0, atMs - now()));
  };
  arm(Math.floor(now() / windowMs) + 1);
  return () => cancel();
}

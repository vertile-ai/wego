import { randomBytes, randomUUID } from "node:crypto";

/**
 * Server runtime: gameplay reads time, random numbers, entity ids and timers from here.
 *
 * - Real mode: system clock, true randomness, real timers.
 * - Agent mode (shared by AI and tests): gameplay randomness derives from the run seed, so the same seed
 *   and the same request order give the same results; the clock starts at a fixed point and stays still
 *   until the controller calls advance, which fires the timers that come due.
 *
 * Login credentials, password salts and battle access tokens are security uses and always use
 * node:crypto directly, never this module.
 */
export interface Runtime {
  readonly mode: "real" | "agent";
  now(): number;
  /** Uniform random number in [0, 1). */
  random(): number;
  uint32(): number;
  uuid(): string;
  /** Runs once after delayMs; returns a cancel function. */
  schedule(callback: () => void, delayMs: number): () => void;
  /**
   * Periodic recomputation (e.g. visibility sync): real mode runs every intervalMs; agent mode runs once
   * after each clock advance, so advancing a whole day does not repeat a high-frequency task hundreds of
   * thousands of times. Returns a cancel function.
   */
  every(callback: () => void, intervalMs: number): () => void;
}

export interface AgentRuntime extends Runtime {
  readonly mode: "agent";
  readonly seed: string;
  /** Advances the clock by ms; timers due on the way run in due order, each seeing now() equal to its due time. */
  advance(ms: number): number;
}

/** Fixed default start time of the agent clock (2026-01-01 02:15 UTC). */
export const DEFAULT_AGENT_START_MS = Date.UTC(2026, 0, 1, 2, 15, 0);

/** Dev-server clock offset: changed only by shiftDevClock; the real clock keeps running, shifted forward. */
let devClockOffsetMs = 0;

const realRuntime: Runtime = {
  mode: "real",
  now: () => Date.now() + devClockOffsetMs,
  // Read Math.random at call time so tests that replace it still take effect.
  random: () => Math.random(),
  uint32: () => randomBytes(4).readUInt32BE(0),
  uuid: () => randomUUID(),
  schedule: (callback, delayMs) => {
    const timer = setTimeout(callback, Math.max(0, delayMs));
    // Do not keep the process alive.
    timer.unref?.();
    return () => clearTimeout(timer);
  },
  every: (callback, intervalMs) => {
    const timer = setInterval(callback, intervalMs);
    timer.unref?.();
    return () => clearInterval(timer);
  },
};

let current: Runtime = realRuntime;

export function serverRuntime(): Runtime {
  return current;
}

export function serverNow(): number {
  return current.now();
}

export function serverRandom(): number {
  return current.random();
}

/** Same contract as node:crypto randomInt: randomInt(max) is in [0, max), randomInt(min, max) is in [min, max). */
export function serverRandomInt(minOrMax: number, max?: number): number {
  const [low, high] = max === undefined ? [0, minOrMax] : [minOrMax, max];
  return low + Math.floor(current.random() * (high - low));
}

export function serverUint32Source(): { nextUint32: () => number } {
  return { nextUint32: () => current.uint32() };
}

export function serverUuid(): string {
  return current.uuid();
}

export function serverSchedule(callback: () => void, delayMs: number): () => void {
  return current.schedule(callback, delayMs);
}

export function serverEvery(callback: () => void, intervalMs: number): () => void {
  return current.every(callback, intervalMs);
}

/** Dev servers only: shifts the real clock forward by ms and returns the total offset. Callers must expose it only in dev mode. */
export function shiftDevClock(ms: number): number {
  if (!Number.isSafeInteger(ms) || ms < 0) throw new Error("时钟偏移必须是非负整数毫秒。");
  devClockOffsetMs += ms;
  return devClockOffsetMs;
}

export function useRealRuntime(): Runtime {
  current = realRuntime;
  return current;
}

export function useAgentRuntime(options: { seed: string; startTimeMs?: number }): AgentRuntime {
  const next = sfc32(options.seed);
  let nowMs = options.startTimeMs ?? DEFAULT_AGENT_START_MS;
  let sequence = 0;
  const timers: Array<{ dueMs: number; order: number; callback: () => void }> = [];
  const afterAdvance = new Set<() => void>();

  const runtime: AgentRuntime = {
    mode: "agent",
    seed: options.seed,
    now: () => nowMs,
    random: () => next() / 4_294_967_296,
    uint32: () => next(),
    uuid: () => {
      const hex = [next(), next(), next(), next()].map((value) => value.toString(16).padStart(8, "0")).join("");
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
    },
    schedule: (callback, delayMs) => {
      const timer = { dueMs: nowMs + Math.max(0, delayMs), order: sequence++, callback };
      timers.push(timer);
      return () => {
        const index = timers.indexOf(timer);
        if (index >= 0) timers.splice(index, 1);
      };
    },
    every: (callback) => {
      afterAdvance.add(callback);
      return () => afterAdvance.delete(callback);
    },
    advance: (ms) => {
      if (!Number.isInteger(ms) || ms <= 0) throw new Error("推进的毫秒数必须是正整数。");
      const targetMs = nowMs + ms;
      for (;;) {
        timers.sort((left, right) => left.dueMs - right.dueMs || left.order - right.order);
        const due = timers[0];
        if (!due || due.dueMs > targetMs) break;
        timers.shift();
        nowMs = Math.max(nowMs, due.dueMs);
        due.callback();
      }
      nowMs = targetMs;
      for (const callback of [...afterAdvance]) callback();
      return nowMs;
    },
  };
  current = runtime;
  return runtime;
}

/** String seed to sfc32 generator (initial state from a cyrb128 hash). */
function sfc32(seed: string): () => number {
  let h1 = 1_779_033_703;
  let h2 = 3_144_134_277;
  let h3 = 1_013_904_242;
  let h4 = 2_773_480_762;
  for (let index = 0; index < seed.length; index += 1) {
    const code = seed.charCodeAt(index);
    h1 = h2 ^ Math.imul(h1 ^ code, 597_399_067);
    h2 = h3 ^ Math.imul(h2 ^ code, 2_869_860_233);
    h3 = h4 ^ Math.imul(h3 ^ code, 951_274_213);
    h4 = h1 ^ Math.imul(h4 ^ code, 2_716_044_179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597_399_067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2_869_860_233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951_274_213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2_716_044_179);
  let a = (h1 ^ h2 ^ h3 ^ h4) >>> 0;
  let b = (h2 ^ h1) >>> 0;
  let c = (h3 ^ h1) >>> 0;
  let d = (h4 ^ h1) >>> 0;
  return () => {
    const t = (((a + b) >>> 0) + d) >>> 0;
    d = (d + 1) >>> 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) >>> 0;
    c = ((c << 21) | (c >>> 11)) >>> 0;
    c = (c + t) >>> 0;
    return t;
  };
}

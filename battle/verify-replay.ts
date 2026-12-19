import { createHash } from "node:crypto";

/** A reproducibility check over JSON views in a fixed order, using the game's own projection. */
export function replayHash(...views: unknown[]): string {
  const hash = createHash("sha256");
  for (const view of views) hash.update(JSON.stringify(view));
  return hash.digest("hex").slice(0, 16);
}

export type ReplayVerification =
  | { ok: true }
  | { ok: false; round: number; expected: string; actual: string }
  | { ok: false; round: number; error: string };

/** Round zero is the opening. Stop at the first divergence before later orders become invalid. */
export function verifyReplay<Round extends { round: number; hash: string }>(
  recording: { openingHash?: string; rounds: readonly Round[] },
  run: { stateHash(): string; apply(round: Round): void },
): ReplayVerification {
  if (recording.openingHash !== undefined) {
    const actual = run.stateHash();
    if (actual !== recording.openingHash) return { ok: false, round: 0, expected: recording.openingHash, actual };
  }
  for (const record of recording.rounds) {
    try {
      run.apply(record);
    } catch (error) {
      return { ok: false, round: record.round, error: error instanceof Error ? error.message : String(error) };
    }
    const actual = run.stateHash();
    if (record.hash !== actual) return { ok: false, round: record.round, expected: record.hash, actual };
  }
  return { ok: true };
}

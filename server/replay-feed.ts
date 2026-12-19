import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import type { SideId } from "../battle/side";
import { PlayerError } from "../player-error";
import { REPLAY_FORMAT_VERSION, type ReplayRound, type ReplaySide } from "./replay-recorder";

type PublicRound = ReplayRound<unknown, unknown, unknown, unknown> & { presentation?: object };

/** Supply spectator-safe units, settled rounds and presentation fields only. */
export interface ReplayBroadcast {
  replayId: string;
  format: string;
  startedAtMs: number;
  sides: Record<SideId, ReplaySide>;
  initial: { units: Record<string, unknown> };
  rounds: readonly PublicRound[];
  finish?: { atMs: number; result: { winner: string | null } };
  presentation?: { summary?: object; header?: object; initial?: object };
}

export interface BroadcastSummary {
  replayId: string;
  sides: Record<SideId, Omit<ReplaySide, "accountId">>;
  startedAtMs: number;
  rounds: number;
  finishedAtMs?: number;
  winnerSide?: string | null;
}

function publicSide({ name, controller, lineup, figures }: ReplaySide) {
  return { name, controller, lineup, figures };
}

export function formatBroadcast(source: ReplayBroadcast) {
  const { replayId, format, startedAtMs, initial, finish, presentation } = source;
  const sides = { ours: publicSide(source.sides.ours), enemy: publicSide(source.sides.enemy) };
  // Never serialize the producer's match, seed, pending orders, account IDs or decision snapshots.
  const rounds = source.rounds.map(({ round, orders, events, start, end, added, presentation }) =>
    ({ ...presentation, round, orders, events, start, end, added }));
  const replay = {
    ...presentation?.header, format, formatVersion: REPLAY_FORMAT_VERSION, replayId,
    recordedAt: new Date(startedAtMs).toISOString(),
    battle: { battleId: replayId, tournament: true, mode: "pvp", category: "pvp", playerSide: "ours", sides },
    initial: { ...presentation?.initial, units: initial.units }, rounds, result: finish?.result,
  };
  const summary: BroadcastSummary = {
    ...presentation?.summary, replayId, sides, rounds: rounds.length, startedAtMs,
    finishedAtMs: finish?.atMs, winnerSide: finish?.result.winner,
  };
  return { replay, summary };
}

/** One match producer per ID. Readers share a directory containing public broadcasts only. */
export function createReplayFeed(directory: string) {
  function eventPath(id: unknown): string {
    if (typeof id !== "string" || !/^[a-zA-Z0-9][\w.-]{0,180}$/.test(id)) throw new PlayerError("无效的赛事编号。");
    return join(directory, id + ".json");
  }

  function publish(source: ReplayBroadcast): void {
    const path = eventPath(source.replayId);
    const { replay, summary } = formatBroadcast(source);
    mkdirSync(directory, { recursive: true });
    // Make the complete payload available before advertising the new round count.
    writeFileSync(path + ".gz.tmp", gzipSync(JSON.stringify(replay), { level: 1 }));
    renameSync(path + ".gz.tmp", path + ".gz");
    writeFileSync(path + ".tmp", JSON.stringify(summary));
    renameSync(path + ".tmp", path);
  }

  async function summaryAt(path: string): Promise<BroadcastSummary> {
    return JSON.parse(await readFile(path, "utf8"));
  }

  async function list() {
    if (!existsSync(directory)) return { replays: [] };
    const files = new Set(await readdir(directory));
    const summaries = [...files].filter(name => name.endsWith(".json") && files.has(name + ".gz"));
    const replays = await Promise.all(summaries.map(name => summaryAt(join(directory, name))));
    replays.sort((a, b) => Number(a.finishedAtMs !== undefined) - Number(b.finishedAtMs !== undefined) || b.startedAtMs - a.startedAtMs);
    return { replays };
  }

  async function get(id: unknown, afterRound?: unknown, checkDownload?: () => void) {
    const path = eventPath(id);
    if (!existsSync(path) || !existsSync(path + ".gz")) throw new PlayerError("找不到这场赛事。");
    const summary = await summaryAt(path);
    if (summary.finishedAtMs === undefined && afterRound === summary.rounds) return { waiting: true };
    checkDownload?.();
    return { body: (await readFile(path + ".gz")).toString("base64") };
  }

  return { publish, list, get };
}

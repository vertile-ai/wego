import { transaction, type Database, type DatabaseClient } from "./database";

/** One independently written part of an account's persistent state. */
export interface Section<State> {
  name: string;
  /** Tells whether this part changed since it was last written. */
  fingerprint(state: State): string;
  write(client: DatabaseClient, accountId: string, state: State): Promise<void>;
}

export interface SectionWriterOptions<State, Extra> {
  /** A section whose change alone is written as one standalone query instead of a transaction. */
  fastPath?: { section: Section<State>; query(accountId: string, state: State): { text: string; values: unknown[] } };
  /** Shared data written in the same transaction as the changed sections, whenever it is passed to `save`. */
  writeExtra?(client: DatabaseClient, extra: Extra): Promise<void>;
}

/**
 * Per-account writer: rewrites only sections whose fingerprint changed, and serializes writes for the account in call
 * order. State is snapshotted synchronously at call time, so a later write is never overwritten by an older snapshot.
 */
export function createSectionWriter<State, Extra>(
  database: Database,
  accountId: string,
  loaded: State,
  sections: readonly Section<State>[],
  options: SectionWriterOptions<State, Extra> = {},
) {
  // A failed write rejects the entire chain. Compare with the most recently
  // enqueued snapshot, including changes still waiting on an earlier write.
  const queued = new Map(sections.map(section => [section.name, section.fingerprint(loaded)]));
  let queue: Promise<void> = Promise.resolve();

  function save(state: State, extra?: Extra): Promise<void> {
    const changed = sections.filter(section => section.fingerprint(state) !== queued.get(section.name));
    if (changed.length === 0 && extra === undefined) return queue;
    if (options.fastPath && changed.length === 1 && changed[0] === options.fastPath.section && extra === undefined) {
      // Capture just the scalar parameters. A single UPDATE commits atomically.
      const query = options.fastPath.query(accountId, state);
      queue = queue.then(async () => { await database.query(query); });
    } else {
      const snapshot = structuredClone(state);
      const extraSnapshot = extra === undefined ? undefined : structuredClone(extra);
      queue = queue.then(() => transaction(database, async client => {
        for (const section of changed) await section.write(client, accountId, snapshot);
        if (extraSnapshot !== undefined) await options.writeExtra?.(client, extraSnapshot);
      }));
    }
    for (const section of changed) queued.set(section.name, section.fingerprint(state));
    return queue;
  }

  return {
    save,
    flushed: () => queue,
    /** Records a section as written by someone else's committed transaction. */
    committed: (name: string, fingerprint: string) => { queued.set(name, fingerprint); },
  };
}

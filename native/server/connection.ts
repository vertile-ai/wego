import { EventEmitter } from "node:events";
import type { WebSocket } from "ws";
import { binding } from "../binding";

/**
 * Connections of the native transport as JavaScript sees them: a small `ws`-compatible object per connection, fed
 * in order by the I/O thread's events. The process is kept alive exactly while connections are open.
 */

const CONNECTING = 0;
const OPEN = 1;
const CLOSING = 2;
const CLOSED = 3;

const EVENT_MESSAGE = 0;
const EVENT_DRAIN = 1;
const EVENT_CLOSE = 2;

const live = new Map<number, NativeConnection>();
let openCount = 0;
let started = false;

/** Starts the I/O thread once per process. */
export function startTransport(): void {
  if (started) return;
  binding.transportStart(onEvent);
  started = true;
}

type Event = Parameters<typeof deliver>;

/**
 * Node hands over up to 1000 native events in one event-loop turn, with timers and all other I/O (such as database
 * replies) waiting. Once a turn has spent this long on events, the rest are delivered one per turn. Connections take
 * turns, so one that sends a lot does not hold up the others; each connection's own events stay in order.
 */
const TURN_BUDGET_MS = 5;
const waiting = new Map<number, Event[]>();
let turnStartedAt: number | undefined;

function onEvent(...event: Event): void {
  if (waiting.size === 0) {
    if (turnStartedAt === undefined) {
      turnStartedAt = performance.now();
      setImmediate(() => { turnStartedAt = undefined; });
    }
    if (performance.now() - turnStartedAt < TURN_BUDGET_MS) return deliver(...event);
    setImmediate(deliverNext);
  }
  const id = event[1];
  const queue = waiting.get(id);
  if (queue) queue.push(event);
  else waiting.set(id, [event]);
}

function deliverNext(): void {
  const [id, queue] = waiting.entries().next().value!;
  const event = queue.shift()!;
  // Re-inserting moves the connection behind the others.
  waiting.delete(id);
  if (queue.length > 0) waiting.set(id, queue);
  // Scheduled first, so an error thrown by a listener does not stop the queue.
  if (waiting.size > 0) setImmediate(deliverNext);
  deliver(...event);
}

function deliver(kind: number, id: number, value: number, data: Buffer | null): void {
  const connection = live.get(id);
  if (!connection) return;
  if (kind === EVENT_MESSAGE) {
    binding.transportDelivered(id);
    connection.emit("message", data, value === 1);
  } else if (kind === EVENT_DRAIN) {
    connection.missedRouteBatch = value < 0 ? undefined : value;
    connection.emit("drain");
  } else if (kind === EVENT_CLOSE) {
    live.delete(id);
    connection.readyState = CLOSED;
    if (--openCount === 0) binding.transportRef(false);
    connection.emit("close", value, data ?? Buffer.alloc(0));
  }
}

function isValidStatusCode(code: number): boolean {
  return (code >= 1000 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006) || (code >= 3000 && code <= 4999);
}

/** The parts of a `ws` WebSocket that the engine and games use. */
export class NativeConnection extends EventEmitter {
  static readonly CONNECTING = CONNECTING;
  static readonly OPEN = OPEN;
  static readonly CLOSING = CLOSING;
  static readonly CLOSED = CLOSED;
  readonly CONNECTING = CONNECTING;
  readonly OPEN = OPEN;
  readonly CLOSING = CLOSING;
  readonly CLOSED = CLOSED;
  readyState = OPEN;
  /** The missed route batch reported with the last drain, read by the native presence hub. */
  missedRouteBatch: number | undefined;

  constructor(readonly id: number, readonly protocol: string) {
    super();
  }

  send(data: string | Buffer | ArrayBufferView | ArrayBuffer, options?: { binary?: boolean }): void {
    if (this.readyState !== OPEN) return;
    if (typeof data === "string") {
      binding.transportSend(this.id, data, options?.binary === true);
      return;
    }
    const buffer = Buffer.isBuffer(data) ? data
      : ArrayBuffer.isView(data) ? Buffer.from(data.buffer, data.byteOffset, data.byteLength) : Buffer.from(data);
    binding.transportSend(this.id, buffer, options?.binary !== false);
  }

  close(code?: number, reason?: string | Buffer): void {
    if (this.readyState === CLOSED || this.readyState === CLOSING) return;
    if (code !== undefined && (typeof code !== "number" || !isValidStatusCode(code))) {
      throw new TypeError("First argument must be a valid error code number");
    }
    // Like `ws`, a close without a code sends an empty close frame and ignores the reason.
    const text = code === undefined || reason === undefined ? "" : reason.toString();
    if (Buffer.byteLength(text) > 123) throw new RangeError("The message must not be greater than 123 bytes");
    this.readyState = CLOSING;
    binding.transportClose(this.id, code, text);
  }

  terminate(): void {
    if (this.readyState === CLOSED) return;
    this.readyState = CLOSING;
    binding.transportTerminate(this.id);
  }
}

/** The native id of a connection made by this transport. */
export function connectionId(connection: WebSocket): number {
  if (!(connection instanceof NativeConnection)) {
    throw new Error("The native presence hub only works with connections of the native transport.");
  }
  return connection.id;
}

/** The missed route batch reported with the connection's last drain. */
export function missedRouteBatch(connection: WebSocket): number | undefined {
  return (connection as unknown as NativeConnection).missedRouteBatch;
}

/** Registers a connection the I/O thread adopted. */
export function track(connection: NativeConnection): void {
  live.set(connection.id, connection);
  if (openCount++ === 0) binding.transportRef(true);
}

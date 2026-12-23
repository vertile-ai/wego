import { randomBytes } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import { Worker } from "node:worker_threads";
import { afterEach, describe, expect, it } from "vitest";
import type { WebSocket } from "ws";

/** Protocol checks of the native WebSocket transport with a raw TCP client. */

const built = existsSync(new URL("../native/wego_engine.node", import.meta.url));
const native = built ? await import("../native/server/transport") : undefined;

interface Frame { opcode: number; payload: Buffer }
interface Closed { code: number; reason: string }

const servers = new Set<Server>();
afterEach(async () => {
  await Promise.all([...servers].map((server) => new Promise((done) => server.close(done))));
  servers.clear();
});

/** An echo server on the native transport; every connection's close event is recorded. */
async function echoServer() {
  const server = createServer();
  const connections: WebSocket[] = [];
  const closes: Closed[] = [];
  const closeWaiters: (() => void)[] = [];
  const transport = native!.attachTransport(server, { path: "/ws", maxPayload: 64 * 1024 }, ({ connection }) => {
    connections.push(connection);
    connection.on("message", (data: Buffer, binary: boolean) => connection.send(binary ? data : data.toString()));
    connection.on("close", (code: number, reason: Buffer) => {
      closes.push({ code, reason: reason.toString() });
      closeWaiters.splice(0).forEach((wake) => wake());
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  servers.add(server);
  const port = (server.address() as AddressInfo).port;
  const closed = async (count: number) => {
    while (closes.length < count) await new Promise<void>((wake) => closeWaiters.push(wake));
    return closes;
  };
  return { port, connections, closed, transport };
}

/** Frames a client message: masked unless `unmasked`. */
function clientFrame(opcode: number, payload: Buffer, { fin = true, unmasked = false } = {}): Buffer {
  const length = payload.length;
  const header = length < 126 ? Buffer.from([0, length]) : length < 65_536
    ? Buffer.from([0, 126, length >> 8, length & 255]) : Buffer.concat([Buffer.from([0, 127]), Buffer.alloc(8)]);
  if (length >= 65_536) header.writeBigUInt64BE(BigInt(length), 2);
  header[0] = (fin ? 0x80 : 0) | opcode;
  if (unmasked) return Buffer.concat([header, payload]);
  header[1] |= 0x80;
  const mask = randomBytes(4);
  const masked = Buffer.from(payload);
  for (let index = 0; index < masked.length; index++) masked[index] ^= mask[index & 3];
  return Buffer.concat([header, mask, masked]);
}

function closePayload(code: number, reason = ""): Buffer {
  const payload = Buffer.alloc(2 + Buffer.byteLength(reason));
  payload.writeUInt16BE(code);
  payload.write(reason, 2);
  return payload;
}

/** A raw client: does the handshake, then parses server frames as they arrive. */
async function rawClient(port: number, headers = "", after: Buffer = Buffer.alloc(0)) {
  const socket = connect(port, "127.0.0.1");
  await new Promise<void>((done, fail) => { socket.once("connect", done); socket.once("error", fail); });
  socket.on("error", () => undefined);
  let buffer = Buffer.alloc(0);
  let handshake: string | undefined;
  const frames: Frame[] = [];
  let ended = false;
  const waiters = new Set<() => void>();
  const wake = () => waiters.forEach((waiter) => waiter());
  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    if (handshake === undefined) {
      const end = buffer.indexOf("\r\n\r\n");
      if (end < 0) return;
      handshake = buffer.subarray(0, end).toString();
      buffer = buffer.subarray(end + 4);
    }
    for (;;) {
      if (buffer.length < 2) break;
      let length = buffer[1] & 127;
      let offset = 2;
      if (length === 126) { if (buffer.length < 4) break; length = buffer.readUInt16BE(2); offset = 4; }
      else if (length === 127) { if (buffer.length < 10) break; length = Number(buffer.readBigUInt64BE(2)); offset = 10; }
      if (buffer[1] & 0x80) throw new Error("The server masked a frame.");
      if (buffer.length < offset + length) break;
      frames.push({ opcode: buffer[0] & 15, payload: buffer.subarray(offset, offset + length) });
      buffer = buffer.subarray(offset + length);
    }
    wake();
  });
  socket.on("end", () => { ended = true; wake(); });
  socket.on("close", () => { ended = true; wake(); });
  const until = async (ready: () => boolean) => {
    const deadline = Date.now() + 5_000;
    while (!ready()) {
      if (Date.now() > deadline) throw new Error("Timed out waiting for the server.");
      await new Promise<void>((done) => { waiters.add(done); setTimeout(done, 100); });
    }
  };
  const key = randomBytes(16).toString("base64");
  // `after` goes out in the same write, so it reaches the server with the request (Node's `head`).
  socket.write(Buffer.concat([Buffer.from(`GET /ws HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n${headers}\r\n`), after]));
  return {
    socket,
    frames,
    handshake: async () => { await until(() => handshake !== undefined || ended); return handshake ?? ""; },
    send: (frame: Buffer) => socket.write(frame),
    frame: async (index: number) => { await until(() => frames.length > index); return frames[index]; },
    ended: async () => { await until(() => ended); },
  };
}

const closeCode = (frame: Frame) => frame.payload.readUInt16BE(0);

describe.skipIf(!built)("native WebSocket transport (requires npm run build:rust)", () => {
  it("answers the handshake like ws and refuses malformed ones", async () => {
    const { port } = await echoServer();
    const ok = await rawClient(port, "Sec-WebSocket-Protocol: chat, superchat\r\n");
    const response = await ok.handshake();
    expect(response).toMatch(/^HTTP\/1\.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: \S+\r\nSec-WebSocket-Protocol: chat$/);
    ok.socket.destroy();

    const socket = connect(port, "127.0.0.1");
    socket.write("GET /ws HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: short\r\nSec-WebSocket-Version: 13\r\n\r\n");
    const reply = await new Promise<string>((done) => { let text = ""; socket.on("data", (chunk) => { text += chunk; }); socket.on("close", () => done(text)); });
    expect(reply).toMatch(/^HTTP\/1\.1 400 Bad Request\r\n[\s\S]*\r\n\r\nMissing or invalid Sec-WebSocket-Key header$/);
  });

  it("decodes a frame that arrived together with the upgrade request", async () => {
    const { port } = await echoServer();
    const client = await rawClient(port, "", clientFrame(1, Buffer.from("early")));
    expect(await client.frame(0)).toEqual({ opcode: 1, payload: Buffer.from("early") });
  });

  it("joins fragmented messages, answers pings and sends a 1 MB message", async () => {
    const { port, connections } = await echoServer();
    const client = await rawClient(port);
    await client.handshake();
    client.send(clientFrame(1, Buffer.from("hel"), { fin: false }));
    client.send(clientFrame(0, Buffer.from("lo "), { fin: false }));
    client.send(clientFrame(0, Buffer.from("世界")));
    expect(await client.frame(0)).toEqual({ opcode: 1, payload: Buffer.from("hello 世界") });
    client.send(clientFrame(9, Buffer.from("are you there")));
    expect(await client.frame(1)).toEqual({ opcode: 10, payload: Buffer.from("are you there") });
    const big = "x".repeat(1_000_000);
    connections[0].send(big);
    const frame = await client.frame(2);
    expect(frame.opcode).toBe(1);
    expect(frame.payload.toString()).toBe(big);
  });

  it.each([
    ["an oversize message", clientFrame(1, Buffer.alloc(64 * 1024 + 1, 97)), 1009],
    ["invalid UTF-8", clientFrame(1, Buffer.from([0xc3, 0x28])), 1007],
    ["an unmasked frame", clientFrame(1, Buffer.from("hi"), { unmasked: true }), 1002],
  ])("closes the connection on %s with %i and only that connection", async (_, frame, code) => {
    const { port, closed } = await echoServer();
    const bystander = await rawClient(port);
    await bystander.handshake();
    const client = await rawClient(port);
    await client.handshake();
    client.send(frame);
    expect(closeCode(await client.frame(0))).toBe(code);
    await client.ended();
    // Like ws: no close frame came back from the peer, so the close event reports 1006.
    expect(await closed(1)).toEqual([{ code: 1006, reason: "" }]);
    bystander.send(clientFrame(1, Buffer.from("still fine")));
    expect((await bystander.frame(0)).payload.toString()).toBe("still fine");
  });

  it("delivers a burst in order and lets timers run between slow messages", async () => {
    const { port, connections } = await echoServer();
    const client = await rawClient(port);
    await client.handshake();
    connections[0].prependListener("message", (data: Buffer) => {
      if (Number(data) < 40) for (const start = performance.now(); performance.now() - start < 10;);
    });
    let last = performance.now();
    let longest = 0;
    const timer = setInterval(() => { longest = Math.max(longest, performance.now() - last); last = performance.now(); }, 1);
    // Far beyond the point where the I/O thread pauses a connection, so reading must also resume.
    client.send(Buffer.concat(Array.from({ length: 2_000 }, (_, index) => clientFrame(1, Buffer.from(`${index}`)))));
    await client.frame(1_999);
    clearInterval(timer);
    expect(client.frames.map((frame) => frame.payload.toString())).toEqual(Array.from({ length: 2_000 }, (_, index) => `${index}`));
    // 40 slow messages take 400 ms; without turns in between, no timer would run in that time.
    expect(longest).toBeLessThan(200);
  });

  it("answers other connections promptly while some flood it with slow messages", async () => {
    const { port, connections } = await echoServer();
    const flooders = await Promise.all(Array.from({ length: 4 }, () => rawClient(port)));
    await Promise.all(flooders.map((client) => client.handshake()));
    for (const connection of connections) {
      connection.prependListener("message", () => { for (const start = performance.now(); performance.now() - start < 5;); });
    }
    const bystander = await rawClient(port);
    await bystander.handshake();
    for (const client of flooders) client.send(Buffer.concat(Array.from({ length: 60 }, () => clientFrame(1, Buffer.from("slow")))));
    await flooders[0].frame(2);
    const start = performance.now();
    bystander.send(clientFrame(1, Buffer.from("quick")));
    await bystander.frame(0);
    // One message per flooding connection may go first (20 ms), not everything they have queued (over 500 ms).
    expect(performance.now() - start).toBeLessThan(200);
    await Promise.all(flooders.map((client) => client.frame(59)));
  });

  it("stops reading a flooding connection while JavaScript is behind", async () => {
    const { port, connections } = await echoServer();
    // The flood comes from another thread, which keeps sending while this one is blocked.
    const sent = new Int32Array(new SharedArrayBuffer(4));
    const total = 600;
    const flood = new Worker(`
      const { parentPort, workerData: { port, frame, total, sent } } = require("node:worker_threads");
      const socket = require("node:net").connect(port, "127.0.0.1");
      socket.write("GET /ws HTTP/1.1\\r\\nHost: localhost\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Version: 13\\r\\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\\r\\n\\r\\n");
      parentPort.once("message", () => { for (let index = 0; index < total; index++) socket.write(frame, () => Atomics.add(sent, 0, 1)); });
    `, { eval: true, workerData: { port, frame: clientFrame(2, Buffer.alloc(60_000)), total, sent } });
    try {
      while (!connections[0]) await new Promise((done) => setTimeout(done, 1));
      connections[0].removeAllListeners("message");
      let received = 0;
      let sentWhileBlocked = 0;
      connections[0].on("message", () => {
        if (received++ > 0) return;
        for (const start = performance.now(); performance.now() - start < 1_000;);
        sentWhileBlocked = Atomics.load(sent, 0);
      });
      flood.postMessage("start");
      while (received < total) await new Promise((done) => setTimeout(done, 5));
      // 32 undelivered messages plus what the kernel's buffers hold, not all 36 MB.
      expect(sentWhileBlocked).toBeGreaterThan(0);
      expect(sentWhileBlocked).toBeLessThan(total / 2);
    } finally {
      await flood.terminate();
    }
  });

  it("reports an abrupt reset as 1006 and forgets the connection", async () => {
    const { port, closed, transport } = await echoServer();
    const client = await rawClient(port);
    await client.handshake();
    expect(transport.clients.size).toBe(1);
    client.socket.resetAndDestroy();
    expect(await closed(1)).toEqual([{ code: 1006, reason: "" }]);
    expect(transport.clients.size).toBe(0);
  });

  it("completes the close handshake started by the server", async () => {
    const { port, connections, closed } = await echoServer();
    const client = await rawClient(port);
    await client.handshake();
    connections[0].close(4000, "bye");
    expect(connections[0].readyState).toBe(2);
    connections[0].send("dropped after close");
    const frame = await client.frame(0);
    expect([frame.opcode, closeCode(frame), frame.payload.subarray(2).toString()]).toEqual([8, 4000, "bye"]);
    client.send(clientFrame(8, closePayload(4000, "ok")));
    await client.ended();
    expect(await closed(1)).toEqual([{ code: 4000, reason: "ok" }]);
    expect(connections[0].readyState).toBe(3);
    expect(client.frames).toHaveLength(1);
  });

  it("completes the close handshake started by the client", async () => {
    const { port, closed } = await echoServer();
    const client = await rawClient(port);
    await client.handshake();
    client.send(clientFrame(8, closePayload(1000, "done")));
    const frame = await client.frame(0);
    expect([frame.opcode, closeCode(frame), frame.payload.subarray(2).toString()]).toEqual([8, 1000, "done"]);
    await client.ended();
    client.socket.end();
    expect(await closed(1)).toEqual([{ code: 1000, reason: "done" }]);
  });

  it("leaks no file descriptors over 300 connections opened and dropped", async () => {
    const { port, closed, transport } = await echoServer();
    const descriptors = () => readdirSync("/dev/fd").length;
    const before = descriptors();
    const clients = await Promise.all(Array.from({ length: 300 }, () => rawClient(port)));
    await Promise.all(clients.map((client) => client.handshake()));
    await Promise.all(clients.map(async (client, index) => {
      client.send(clientFrame(1, Buffer.from(`ping ${index}`)));
      expect((await client.frame(0)).payload.toString()).toBe(`ping ${index}`);
    }));
    expect(transport.clients.size).toBe(300);
    expect(descriptors()).toBeGreaterThanOrEqual(before + 600);
    clients.forEach((client, index) => (index % 2 ? client.socket.destroy() : client.socket.resetAndDestroy()));
    await closed(300);
    expect(transport.clients.size).toBe(0);
    for (let attempt = 0; attempt < 50 && descriptors() > before; attempt++) await new Promise((done) => setTimeout(done, 20));
    expect(descriptors()).toBe(before);
  });
});

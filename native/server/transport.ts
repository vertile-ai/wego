import { createHash } from "node:crypto";
import { STATUS_CODES, type IncomingMessage, type Server } from "node:http";
import type { Socket } from "node:net";
import type { WebSocket } from "ws";
import type { Transport, TransportConnection, TransportOptions } from "../../server/transport";
import { binding } from "../binding";
import { NativeConnection, startTransport, track } from "./connection";

export type { Transport, TransportConnection, TransportOptions } from "../../server/transport";

/**
 * Native WebSocket transport. The upgrade handshake is checked here exactly as `ws` checks it; the TCP connection
 * then moves to the Rust I/O thread (the descriptor is duplicated and the Node socket destroyed in the same tick),
 * which does all reading, decoding, framing and writing. JavaScript sees a small `ws`-compatible connection object.
 */

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const KEY = /^[+/0-9A-Za-z]{22}==$/;
const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

function abortHandshake(socket: Socket, code: number, message = STATUS_CODES[code] ?? "", headers: Record<string, string> = {}): void {
  const all: Record<string, string | number> = {
    Connection: "close", "Content-Type": "text/html", "Content-Length": Buffer.byteLength(message), ...headers,
  };
  socket.once("finish", socket.destroy);
  socket.end(`HTTP/1.1 ${code} ${STATUS_CODES[code]}\r\n`
    + Object.keys(all).map((name) => `${name}: ${all[name]}`).join("\r\n") + "\r\n\r\n" + message);
}

/** The first subprotocol offered, or undefined when the header is malformed (null) or absent. */
function firstProtocol(header: string | undefined): string | null | undefined {
  if (header === undefined) return undefined;
  const protocols = header.split(",").map((protocol) => protocol.trim());
  if (protocols.some((protocol) => !TOKEN.test(protocol)) || new Set(protocols).size !== protocols.length) return null;
  return protocols[0];
}

export function attachTransport(server: Server, options: TransportOptions, connected: (link: TransportConnection) => void): Transport {
  startTransport();
  const clients = new Set<WebSocket>();
  let closed = false;

  server.on("upgrade", (request: IncomingMessage, socket: Socket, head: Buffer) => {
    if (new URL(request.url ?? "/", "http://localhost").pathname !== options.path) {
      socket.destroy();
      return;
    }
    socket.on("error", () => socket.destroy());
    const key = request.headers["sec-websocket-key"];
    const upgrade = request.headers.upgrade;
    const version = request.headers["sec-websocket-version"];
    if (request.method !== "GET") return abortHandshake(socket, 405, "Invalid HTTP method");
    if (upgrade === undefined || upgrade.toLowerCase() !== "websocket") return abortHandshake(socket, 400, "Invalid Upgrade header");
    if (key === undefined || !KEY.test(key)) return abortHandshake(socket, 400, "Missing or invalid Sec-WebSocket-Key header");
    if (version !== "13" && version !== "8") {
      return abortHandshake(socket, 400, "Missing or invalid Sec-WebSocket-Version header", { "Sec-WebSocket-Version": "13, 8" });
    }
    const protocol = firstProtocol(request.headers["sec-websocket-protocol"] as string | undefined);
    if (protocol === null) return abortHandshake(socket, 400, "Invalid Sec-WebSocket-Protocol header");
    if (!socket.readable || !socket.writable) {
      socket.destroy();
      return;
    }
    if (closed) return abortHandshake(socket, 503);
    const fd = (socket as unknown as { _handle?: { fd?: number } })._handle?.fd;
    if (typeof fd !== "number" || fd < 0) {
      throw new Error("The native WebSocket transport needs a plain TCP socket with a file descriptor (no TLS).");
    }

    const response = [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${createHash("sha1").update(key + GUID).digest("base64")}`,
      ...(protocol ? [`Sec-WebSocket-Protocol: ${protocol}`] : []),
      "\r\n",
    ].join("\r\n");
    const buffered = socket.readableLength ? (socket.read() as Buffer | null) : null;
    const id = binding.transportAdopt(fd, buffered ? Buffer.concat([head, buffered]) : head, response,
      socket.writableHighWaterMark, options.maxPayload);
    // destroy() only closes this descriptor; the I/O thread owns its duplicate.
    socket.destroy();

    const connection = new NativeConnection(id, protocol ?? "");
    track(connection);
    const socketLike = connection as unknown as WebSocket;
    clients.add(socketLike);
    connection.once("close", () => clients.delete(socketLike));
    connected({ connection: socketLike, request, socket: undefined, onDrain: (listener) => connection.on("drain", listener) });
  });

  return { clients, close: () => { closed = true; } };
}

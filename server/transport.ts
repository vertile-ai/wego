import type { IncomingMessage, Server } from "node:http";
import type { Socket } from "node:net";
import { WebSocket, WebSocketServer } from "ws";

/**
 * WebSocket transport of the game host: accepts upgrades on one path, limits message size, tracks open connections
 * and reports when a connection's send buffer drained. The `wego-rust` export condition swaps in a native
 * implementation with the same interface.
 */

export interface TransportOptions {
  path: string;
  /** Largest accepted message, in bytes. */
  maxPayload: number;
}

export interface TransportConnection {
  connection: WebSocket;
  request: IncomingMessage;
  /** The TCP socket, when the transport keeps one in JavaScript. */
  socket: Socket | undefined;
  /** Calls `listener` each time the connection's send buffer drains. */
  onDrain(listener: () => void): void;
}

export interface Transport {
  /** Open connections. */
  clients: ReadonlySet<WebSocket>;
  /** Stops accepting connections; open ones stay open. */
  close(): void;
}

export function attachTransport(server: Server, options: TransportOptions, connected: (link: TransportConnection) => void): Transport {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: options.maxPayload });
  server.on("upgrade", (request, socket, head) => {
    if (new URL(request.url ?? "/", "http://localhost").pathname !== options.path) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request, socket, head, (connection) => sockets.emit("connection", connection, request));
  });
  sockets.on("connection", (connection: WebSocket, request: IncomingMessage) => {
    // `ws` already closes a connection that breaks the protocol or sends an oversize message. It also emits "error",
    // which would end the process without a listener, so any unauthenticated client could stop the server.
    connection.on("error", () => {});
    connected({ connection, request, socket: request.socket, onDrain: (listener) => request.socket.on("drain", listener) });
  });
  return { clients: sockets.clients, close: () => sockets.close() };
}

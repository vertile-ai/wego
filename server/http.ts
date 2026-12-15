import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { useAgentRuntime, useRealRuntime, type AgentRuntime } from "../runtime";
import type { Database } from "./database";

/** Agent mode: gameplay randomness derives from the seed and the clock stands still until advanced. */
export interface AgentOptions {
  seed: string;
  startTimeMs?: number;
}

/** Selects the runtime before anything reads time or randomness; returns the agent runtime in agent mode. */
export function selectRuntime(agent: AgentOptions | undefined): AgentRuntime | undefined {
  return agent ? useAgentRuntime(agent) : (useRealRuntime(), undefined);
}

export interface HttpRoutes {
  /** Reported by GET /api/health. */
  service: string;
  agent: AgentRuntime | undefined;
  /** Game routes, tried after the health check; returns true when it handled the request. */
  route?(request: IncomingMessage, response: ServerResponse): boolean;
  handleAiRequest(request: IncomingMessage, response: ServerResponse): Promise<void>;
}

/** Routes HTTP requests: health, game routes, agent clock control (agent mode only), the AI endpoint, then 404. */
export function serveHttp(server: Server, routes: HttpRoutes): void {
  const { agent } = routes;
  server.on("request", (request, response) => {
    if (request.method === "GET" && request.url === "/api/health") {
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify({ ok: true, service: routes.service, mode: agent ? "agent" : "real" }));
      return;
    }
    if (routes.route?.(request, response)) return;
    if (agent && request.url?.startsWith("/api/agent/")) {
      void handleAgentControl(agent, request, response);
      return;
    }
    if (request.url?.startsWith("/api/ai/")) {
      void routes.handleAiRequest(request, response);
      return;
    }
    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "未知接口。" }));
  });
}

/**
 * Closes the database once the server closed and `beforeClose` settled; resolves when the pool has ended. The pool is
 * closed even when `beforeClose` rejects; that rejection is left unhandled, so callers should catch their own errors.
 */
export function closeDatabaseWith(server: Server, database: Database, beforeClose: () => Promise<void>): Promise<void> {
  return new Promise<void>((resolveDatabase, rejectDatabase) => {
    server.on("close", () => {
      void (async () => {
        try {
          await beforeClose();
        } finally {
          database.end().then(resolveDatabase, rejectDatabase);
        }
      })();
    });
  });
}

/**
 * Runtime control in agent mode only; it is not a player action and is not an AI tool.
 * GET /api/agent/clock reads the clock; POST /api/agent/clock/advance with { "ms": positive integer } advances it.
 */
async function handleAgentControl(agent: AgentRuntime, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const reply = (status: number, body: object) => {
    response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    response.end(JSON.stringify(body));
  };
  try {
    if (request.method === "GET" && request.url === "/api/agent/clock") {
      reply(200, { mode: "agent", seed: agent.seed, nowMs: agent.now() });
      return;
    }
    if (request.method === "POST" && request.url === "/api/agent/clock/advance") {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as { ms?: unknown };
      if (typeof body.ms !== "number" || !Number.isInteger(body.ms) || body.ms <= 0) {
        reply(400, { code: "INVALID_ARGUMENT", error: "ms 必须是正整数毫秒。" });
        return;
      }
      reply(200, { mode: "agent", nowMs: agent.advance(body.ms) });
      return;
    }
    reply(404, { code: "NOT_FOUND", error: "未知的代理模式控制接口。" });
  } catch (error) {
    reply(400, { code: "INVALID_ARGUMENT", error: error instanceof Error ? error.message : "请求无效。" });
  }
}

/** Listens on 127.0.0.1. */
export async function listen(server: Server, port: number): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolvePromise();
    });
  });
}

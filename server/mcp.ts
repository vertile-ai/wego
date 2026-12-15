/**
 * Stateless Model Context Protocol transport over HTTP POST. Account authentication and gameplay checks stay with the
 * game's action entry point; this module only maps JSON-RPC messages onto it.
 */

export const MCP_PROTOCOL_VERSION = "2025-11-25";

/** A tool offered to AI players, as listed by "tools/list". */
export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** A tool together with the game's gameplay scope for it. */
export interface AiTool<Scope extends string = string> extends McpTool {
  scope: Scope;
}

export interface McpServerInfo {
  name: string;
  version: string;
  instructions: string;
}

export interface McpReply { status: number; body?: Record<string, unknown> }
type ExecuteAction = (action: string, args: Record<string, unknown>) => Promise<unknown>;

/** Browser requests are accepted only from a local origin; requests without an origin are not from a browser. */
export function isMcpOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  try { return ["127.0.0.1", "localhost", "[::1]"].includes(new URL(origin).hostname); }
  catch { return false; }
}

export async function resolveMcpRequest(
  payload: unknown, server: McpServerInfo, tools: readonly McpTool[], executeAction: ExecuteAction,
): Promise<McpReply> {
  const message = payload && typeof payload === "object" && !Array.isArray(payload)
    ? payload as Record<string, unknown> : undefined;
  const id = message?.id;
  const error = (code: number, text: string): McpReply => ({ status: 200,
    body: { jsonrpc: "2.0", id: typeof id === "string" || typeof id === "number" ? id : null,
      error: { code, message: text } } });
  if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string"
    || (id !== undefined && typeof id !== "string" && typeof id !== "number")) {
    return error(-32600, "请求不是有效的模型上下文协议消息。");
  }
  if (id === undefined) return { status: 202 };
  const result = (value: Record<string, unknown>): McpReply => ({ status: 200,
    body: { jsonrpc: "2.0", id, result: value } });
  const params = message.params === undefined ? {} : message.params;
  if (!params || typeof params !== "object" || Array.isArray(params)) return error(-32602, "参数必须是对象。");
  const args = params as Record<string, unknown>;
  switch (message.method) {
    case "initialize":
      return result({ protocolVersion: MCP_PROTOCOL_VERSION, capabilities: { tools: {} },
        serverInfo: { name: server.name, version: server.version },
        instructions: server.instructions });
    case "ping": return result({});
    case "tools/list":
      return result({ tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case "tools/call": {
      if (typeof args.name !== "string" || !tools.some(tool => tool.name === args.name)) return error(-32602, "工具不存在。");
      const input = args.arguments ?? {};
      if (!input || typeof input !== "object" || Array.isArray(input)) return error(-32602, "工具参数必须是对象。");
      try {
        const data = await executeAction(args.name, input as Record<string, unknown>);
        return result({ content: [{ type: "text", text: JSON.stringify(data) }],
          ...(data && typeof data === "object" && !Array.isArray(data) ? { structuredContent: data } : {}), isError: false });
      } catch (cause) {
        const failure = cause as { message?: string; code?: string; context?: unknown };
        const data = { error: failure.message ?? "操作失败。", ...(failure.code ? { code: failure.code } : {}),
          ...(failure.context ? { context: failure.context } : {}) };
        return result({ content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data, isError: true });
      }
    }
    default: return error(-32601, "协议方法未实现。");
  }
}

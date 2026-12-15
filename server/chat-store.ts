import { serverNow } from "../runtime";
import type { ChatMessage } from "../world/chat";
import { PlayerError } from "../player-error";

/** Each message stream keeps only this many recent messages; the map channel has its own quota so system messages cannot push it out. Chat is never persisted. */
const RETAINED_MESSAGES = 200;

/** The game's chat rules. */
export interface ChatPolicy<Channel extends string> {
  /** Channels players may send to; sending to any other value is rejected as read-only. */
  playerChannels: readonly Channel[];
  /** Map-scoped channel: sending requires a map, it keeps its own retention quota and stays out of shared history. */
  mapChannel: { id: Channel; missingMapMessage: string };
  /** Player channels that reject every send: decision reason and player-facing message. */
  closedChannels: Partial<Record<Channel, { reason: string; message: string }>>;
  /** Maximum characters per chat message. */
  maxContentLength: number;
  /** After an account sends in any channel, it cannot send again for this long. */
  sendCooldownMs: number;
  /** Per-account sliding-window limits by channel; `scope` names the channel in the rate-limit message. */
  rateLimits: Partial<Record<Channel, { windowMs: number; maxMessages: number; scope: string; accountRequiredMessage: string }>>;
}

export interface ChatMessageContext {
  author: string;
  accountId: string;
  mapId: string;
}

export interface ChatMessageMetadata {
  accountId?: string;
  mapId?: string;
  battleId?: string;
  battleUnitId?: string;
}

export interface ChatDecisionLog {
  channel: string;
  accountId?: string;
  mapId?: string;
  accepted: boolean;
  reason?: string;
  retryAfterSeconds?: number;
}

export class ChatRateLimitError extends Error {
  readonly retryAfterSeconds: number;
  readonly code = "CHAT_RATE_LIMIT";

  constructor(retryAfterSeconds: number, scope: string) {
    super(`${scope}发送过于频繁，请 ${retryAfterSeconds} 秒后再试。`);
    this.name = "ChatRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface ChatStoreOptions<Channel extends string> {
  now?: () => number;
  /** Channel and author name of system messages. */
  system: { channel: Channel; author: string };
  onDecision?: (event: ChatDecisionLog) => void;
}

export interface ChatStore<Channel extends string = string> {
  get: () => ChatMessage<Channel>[];
  sendPlayerMessage: (
    channel: unknown,
    content: unknown,
    context: ChatMessageContext,
  ) => ChatMessage<Channel>;
  appendGameMessage: (
    channel: Channel,
    author: string,
    content: string,
    metadata?: ChatMessageMetadata,
  ) => ChatMessage<Channel>;
  appendSystemMessage: (
    content: string,
    metadata?: ChatMessageMetadata,
  ) => ChatMessage<Channel>;
}

/**
 * The chat history one player sees: every public-stream channel except the map channel, plus the player's own
 * personal stream. Map-channel messages are delivered into each present player's personal stream at send
 * time and belong to the recipient: players who enter the map later do not see them, and recipients keep
 * them after leaving the map.
 */
export function chatHistoryFor<Channel extends string>(
  publicMessages: ChatMessage<Channel>[], personalMessages: ChatMessage<Channel>[], mapChannel: Channel,
): ChatMessage<Channel>[] {
  return [...publicMessages.filter((entry) => entry.channel !== mapChannel), ...personalMessages]
    .sort((left, right) => (left.sentAtMs ?? 0) - (right.sentAtMs ?? 0));
}

/**
 * An in-memory message stream. The server-wide public channels and each account's personal system messages
 * use one each; onMessage pushes new messages to online players. The caller supplies the mapId for the map
 * channel, and the game server copies such messages into the personal streams of everyone on that map.
 */
export function createChatStore<Channel extends string>(
  policy: ChatPolicy<Channel>,
  options: ChatStoreOptions<Channel>,
  onMessage?: (message: ChatMessage<Channel>) => void,
  idPrefix = "chat",
): ChatStore<Channel> {
  type Message = ChatMessage<Channel>;
  const messages: Message[] = [];
  const limitedSentAt = new Map<Channel, Map<string, number[]>>();
  const lastSentAt = new Map<string, number>();
  const now = options.now ?? serverNow;
  let nextMessageNumber = 1;

  function logDecision(event: ChatDecisionLog): void {
    options.onDecision?.(event);
  }

  function get(): Message[] {
    return structuredClone(messages) as Message[];
  }

  function append(
    channel: Channel,
    author: string,
    content: string,
    metadata: ChatMessageMetadata = {},
  ): Message {
    const sentAtMs = now();
    const message: Message = {
      id: `${idPrefix}-${nextMessageNumber++}`,
      channel,
      author,
      content,
      time: "现在",
      sentAtMs,
      ...(metadata.accountId === undefined ? {} : { accountId: metadata.accountId }),
      ...(metadata.mapId === undefined ? {} : { mapId: metadata.mapId }),
      ...(metadata.battleId === undefined ? {} : { battleId: metadata.battleId }),
      ...(metadata.battleUnitId === undefined ? {} : { battleUnitId: metadata.battleUnitId }),
    };
    messages.push(message);
    const isMap = channel === policy.mapChannel.id;
    const sameQuota = messages.filter((entry) => (entry.channel === policy.mapChannel.id) === isMap);
    if (sameQuota.length > RETAINED_MESSAGES) messages.splice(messages.indexOf(sameQuota[0]!), 1);
    onMessage?.(structuredClone(message) as Message);
    return structuredClone(message) as Message;
  }

  function sendPlayerMessage(
    channel: unknown,
    content: unknown,
    context: ChatMessageContext,
  ): Message {
    const normalizedContext = context;
    if (typeof channel !== "string" || !(policy.playerChannels as readonly string[]).includes(channel)) {
      logDecision({ channel: String(channel), accountId: normalizedContext.accountId, mapId: normalizedContext.mapId, accepted: false, reason: "read-only" });
      throw new PlayerError("该频道只读，不能发送消息。");
    }
    const playerChannel = channel as Channel;
    const closed = policy.closedChannels[playerChannel];
    if (closed) {
      logDecision({ channel, accountId: normalizedContext.accountId, mapId: normalizedContext.mapId, accepted: false, reason: closed.reason });
      throw new PlayerError(closed.message);
    }
    if (playerChannel === policy.mapChannel.id && !normalizedContext.mapId) {
      logDecision({ channel, accountId: normalizedContext.accountId, mapId: normalizedContext.mapId, accepted: false, reason: "map-required" });
      throw new Error(policy.mapChannel.missingMapMessage);
    }
    if (typeof content !== "string" || content.trim() === "") {
      logDecision({ channel, accountId: normalizedContext.accountId, mapId: normalizedContext.mapId, accepted: false, reason: "content-required" });
      throw new PlayerError("请输入聊天内容。");
    }
    const normalizedContent = content.trim();
    if (normalizedContent.length > policy.maxContentLength) {
      logDecision({ channel, accountId: normalizedContext.accountId, mapId: normalizedContext.mapId, accepted: false, reason: "content-too-long" });
      throw new PlayerError(`聊天内容最多${policy.maxContentLength}个字，请删减后再发送。`);
    }

    const accountId = normalizedContext.accountId;
    const timestamp = now();
    const sinceLast = accountId ? timestamp - (lastSentAt.get(accountId) ?? -Infinity) : Infinity;
    if (sinceLast < policy.sendCooldownMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((policy.sendCooldownMs - sinceLast) / 1000));
      logDecision({ channel, accountId, mapId: normalizedContext.mapId, accepted: false, reason: "cooldown", retryAfterSeconds });
      throw new ChatRateLimitError(retryAfterSeconds, "");
    }
    const limit = policy.rateLimits[playerChannel];
    if (limit) {
      if (!accountId) {
        logDecision({ channel, mapId: normalizedContext.mapId, accepted: false, reason: "account-required" });
        throw new Error(limit.accountRequiredMessage);
      }
      const sentAtByAccount = limitedSentAt.get(playerChannel) ?? new Map<string, number[]>();
      limitedSentAt.set(playerChannel, sentAtByAccount);
      const cutoff = timestamp - limit.windowMs;
      const recent = (sentAtByAccount.get(accountId) ?? []).filter((sentAt) => sentAt > cutoff);
      if (recent.length >= limit.maxMessages) {
        const retryAfterSeconds = Math.max(1, Math.ceil((recent[0] + limit.windowMs - timestamp) / 1000));
        sentAtByAccount.set(accountId, recent);
        logDecision({ channel, accountId, mapId: normalizedContext.mapId, accepted: false, reason: "rate-limit", retryAfterSeconds });
        throw new ChatRateLimitError(retryAfterSeconds, limit.scope);
      }
      recent.push(timestamp);
      sentAtByAccount.set(accountId, recent);
    }

    if (accountId) lastSentAt.set(accountId, timestamp);
    const message = append(playerChannel, normalizedContext.author || "玩家", normalizedContent, {
      accountId: normalizedContext.accountId,
      mapId: normalizedContext.mapId,
    });
    logDecision({ channel, accountId: normalizedContext.accountId, mapId: normalizedContext.mapId, accepted: true });
    return message;
  }

  function appendGameMessage(
    channel: Channel,
    author: string,
    content: string,
    metadata: ChatMessageMetadata = {},
  ): Message {
    return append(channel, author, content, metadata);
  }

  function appendSystemMessage(
    content: string,
    metadata: ChatMessageMetadata = {},
  ): Message {
    return appendGameMessage(options.system.channel, options.system.author, content, metadata);
  }

  return { get, sendPlayerMessage, appendGameMessage, appendSystemMessage };
}

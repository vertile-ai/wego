/** A chat message; `Channel` is the game's set of channel ids. */
export interface ChatMessage<Channel extends string = string> {
  id: string;
  channel: Channel;
  author: string;
  content: string;
  time: string;
  /** Player messages carry the sender's account and current map. */
  accountId?: string;
  mapId?: string;
  /** Map-channel messages sent during a battle: the battle and the battle unit the message is attached to. */
  battleId?: string;
  battleUnitId?: string;
  sentAtMs?: number;
}

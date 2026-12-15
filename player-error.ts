/**
 * An error whose message is safe to show to the player.
 * Only these errors are shown in the production client UI; other errors are internal (malformed requests,
 * missing data, client/server out of sync) and shown only in dev mode. The AI interface receives every
 * error message.
 */
export class PlayerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlayerError";
  }
}

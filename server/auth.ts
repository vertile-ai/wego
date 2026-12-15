import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { PlayerError } from "../player-error";

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;
const KEY_LENGTH = 64;

export function readCredentials(payload: unknown): { username: string; password: string } {
  const candidate = (payload ?? {}) as { username?: unknown; password?: unknown };
  if (typeof candidate.username !== "string" || !/^[\p{L}\p{N}_]{3,20}$/u.test(candidate.username)) {
    throw new PlayerError("用户名需为 3–20 位字母、数字、汉字或下划线。");
  }
  if (typeof candidate.password !== "string" || candidate.password.length < 6 || candidate.password.length > 64) {
    throw new PlayerError("密码需为 6–64 位。");
  }
  return { username: candidate.username, password: candidate.password };
}

/** Stored as `scrypt$<salt hex>$<key hex>`. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, keyHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = await scryptAsync(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(actual, expected);
}

// Console password + session cookie, following OWASP Password Storage and Session Management cheat sheets.
// scrypt N=2^17, r=8, p=1 (OWASP minimum when Argon2id isn't available; node:crypto has no Argon2id).
import { scrypt, randomBytes, timingSafeEqual, createHmac } from "node:crypto";
import { promisify } from "node:util";
const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;

const PARAMS = { N: 2 ** 17, r: 8, p: 1 };
const MAXMEM = 256 * 1024 * 1024; // scrypt needs ~128*N*r = 128 MiB; Node's default maxmem (32 MiB) would throw

/** Produce the value for the CONSOLE_PASSWORD_HASH env var (run once, offline). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64, { ...PARAMS, maxmem: MAXMEM });
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, N, r, p, saltB64, keyB64] = stored.split("$");
  if (alg !== "scrypt" || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, "base64");
  const key = await scryptAsync(password, Buffer.from(saltB64, "base64"), expected.length, { N: +N!, r: +r!, p: +p!, maxmem: MAXMEM });
  return timingSafeEqual(key, expected);
}

// Session: random id + expiry, HMAC-signed with SESSION_SECRET. The id is also stored server-side (Blobs) so it can be revoked.
const COOKIE = "__Host-bd_session";  // __Host-: Secure, no Domain, Path=/ (OWASP: "Recommended for session IDs")
const sign = (v: string, secret: string) => createHmac("sha256", secret).update(v).digest("base64url");

export function issueSession(secret: string, now = Date.now(), ttlMs = 12 * 3600_000) {
  const id = randomBytes(18).toString("base64url");                   // new id at every login (renew on privilege change)
  const value = `${id}.${now + ttlMs}`;
  const cookie = `${COOKIE}=${value}.${sign(value, secret)}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ttlMs / 1000}`;
  return { id, cookie };
}

export function readSession(cookieHeader: string | null, secret: string, now = Date.now()): string | null {
  const raw = cookieHeader?.split(/;\s*/).find(c => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!raw) return null;
  const [id, exp, mac] = raw.split(".");
  if (!id || !exp || !mac) return null;
  const good = Buffer.from(sign(`${id}.${exp}`, secret)), got = Buffer.from(mac);
  if (good.length !== got.length || !timingSafeEqual(good, got)) return null;
  return Number(exp) > now ? id : null;
}

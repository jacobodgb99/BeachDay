// Locally generated ES256 key pair, a JWKS-shaped document and signed access tokens. Everything is generated per process:
// no real key, no real project, nothing to leak. Used by the Supabase route mock (the seeded browser session carries a token
// whose signature really verifies against the mock's JWKS) and by Function-level tests.
// This file imports nothing from Playwright, so Vitest can use it too (tests/unit/e2e-helpers).
import { createPrivateKey, createPublicKey, createSign, generateKeyPairSync, randomUUID, type KeyObject } from "node:crypto";

const b64url = (v: string | Buffer): string => Buffer.from(v).toString("base64url");

export interface Signer {
  readonly kid: string;
  /** Public JWK as Supabase's `GET /auth/v1/.well-known/jwks.json` would list it. */
  readonly jwk: Record<string, unknown>;
  /** Sign a JWT with ES256. `header` overrides are for forgery tests (`alg`, `kid`). */
  sign(claims: Record<string, unknown>, header?: Record<string, unknown>): string;
  readonly publicKey: KeyObject;
}

export function makeSigner(kid = "e2e-es256-key"): Signer {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...createPublicKey(publicKey).export({ format: "jwk" }), kid, alg: "ES256", use: "sig", key_ops: ["verify"] };
  return {
    kid,
    jwk,
    publicKey,
    sign(claims, header = {}) {
      const h = b64url(JSON.stringify({ alg: "ES256", typ: "JWT", kid, ...header }));
      const p = b64url(JSON.stringify(claims));
      const signature = createSign("SHA256").update(`${h}.${p}`).sign({ key: createPrivateKey(privateKey), dsaEncoding: "ieee-p1363" });
      return `${h}.${p}.${b64url(signature)}`;
    },
  };
}

/** The signer the e2e mock uses (one per process). */
export const signer: Signer = makeSigner();

export const jwks = (s: Signer = signer): { keys: Record<string, unknown>[] } => ({ keys: [s.jwk] });

export interface TokenOptions {
  readonly supabaseUrl: string;
  readonly userId: string;
  readonly email: string;
  /** Seconds since the epoch used as "now" (the page clock is pinned to the same instant). */
  readonly nowSec: number;
  readonly lifetimeS?: number;
  /** Method of the last sign-in (amr), with a timestamp: Approve re-auth reads it (AUTH-APR-03). */
  readonly amr?: readonly { method: string; timestamp: number }[];
  readonly sessionId?: string;
  readonly extra?: Record<string, unknown>;
}

/** A Supabase-shaped access token: iss, aud, role (the Postgres role, `authenticated`), sub, session_id, amr. Not a secret. */
export function accessToken(o: TokenOptions, s: Signer = signer): string {
  return s.sign({
    iss: `${o.supabaseUrl}/auth/v1`,
    aud: "authenticated",
    role: "authenticated",
    sub: o.userId,
    email: o.email,
    session_id: o.sessionId ?? randomUUID(),
    aal: "aal1",
    amr: o.amr ?? [{ method: "password", timestamp: o.nowSec }],
    is_anonymous: false,
    iat: o.nowSec,
    exp: o.nowSec + (o.lifetimeS ?? 900),
    ...o.extra,
  });
}

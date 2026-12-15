// Netlify Blobs stores for the console, all strongly consistent (netlify-serverless-patterns).
// Races (double approve, double claim, counters) use ETag-conditional writes: onlyIfNew / onlyIfMatch.
// Source: https://docs.netlify.com/build/data-and-storage/netlify-blobs/
import { getStore, type Store } from "@netlify/blobs";
import { deps } from "./deps.ts";

export type StoreName = "jobs" | "proposals" | "conversations" | "counters" | "audit";

export function store(name: StoreName): Store {
  return getStore({ name: `console-${name}`, consistency: "strong", ...deps().blobs });
}

/** Strong read with the ETag (null when absent). */
export async function readWithEtag<T>(s: Store, key: string): Promise<{ data: T; etag: string } | null> {
  const r = await s.getWithMetadata(key, { type: "json", consistency: "strong" });
  if (!r || r.etag === undefined) return null;
  return { data: r.data as T, etag: r.etag };
}

/**
 * Read-modify-write with an ETag condition, retried a few times on a lost race.
 * `update` returns the new value, or null to leave the entry unchanged. Returns the written value, or null.
 */
export async function casUpdate<T>(s: Store, key: string, update: (cur: T | null) => T | null, tries = 6): Promise<T | null> {
  for (let i = 0; i < tries; i++) {
    const cur = await readWithEtag<T>(s, key);
    const next = update(cur ? cur.data : null);
    if (next === null) return null;
    const res = cur
      ? await s.setJSON(key, next, { onlyIfMatch: cur.etag })
      : await s.setJSON(key, next, { onlyIfNew: true });
    if (res.modified) return next;
    await new Promise((r) => setTimeout(r, 15 * (i + 1)));
  }
  throw new Error(`blobs: lost the race on ${key} ${tries} times`);
}

/** Append-only audit entry (console rules §7): user id, session id, proposal id, diff hash, outcome. Never a token. */
export async function audit(entry: Record<string, unknown>): Promise<void> {
  const now = new Date(deps().now());
  const key = `${now.toISOString().slice(0, 10)}/${now.toISOString()}-${crypto.randomUUID()}`;
  await store("audit").setJSON(key, { at: now.toISOString(), ...entry }, { onlyIfNew: true });
}

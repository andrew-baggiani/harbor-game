// "Hide names": a credential (API key or OAuth grant) can be set to replace learner names and emails with stable
// pseudonyms in everything it reads (MCP tools and /api/v1). A pseudonym is an HMAC of the learner's email under a
// random salt that belongs to that credential, so the same person is "Learner 7F3A2C" in every answer for that
// credential, a different label for another credential, and the label can't be reversed without the salt. Counts,
// statuses, topics, dates and ids are left alone; organization and client names stay visible.
import { hmacHex } from "./core.ts";

export type Pseudonymizer = {
  /** The pseudonymous name and email for a learner email. */
  person(email: string): Promise<{ name: string; email: string }>;
};

export function pseudonymizer(salt: string): Pseudonymizer {
  const cache = new Map<string, Promise<{ name: string; email: string }>>();
  return {
    person(email: string) {
      const key = String(email ?? "").trim().toLowerCase();
      let p = cache.get(key);
      if (!p) {
        p = hmacHex(salt, `learner:${key}`).then((h) => {
          const tag = h.slice(0, 6);
          return { name: `Learner ${tag.toUpperCase()}`, email: `learner-${tag}@hidden.invalid` };
        });
        cache.set(key, p);
      }
      return p;
    },
  };
}

/** Rows with a learner `email` and maybe a `name`: both replaced, everything else kept. */
export async function hideRows<T extends { email: string; name?: string | null }>(ps: Pseudonymizer | null, rows: T[]): Promise<T[]> {
  if (!ps) return rows;
  return Promise.all(
    rows.map(async (r) => {
      const p = await ps.person(r.email);
      return { ...r, email: p.email, ...("name" in r ? { name: p.name } : {}) };
    }),
  );
}

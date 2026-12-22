import type { Prospect } from "./types";

/** Same fingerprint as prospection/outils/generer.js: the public feed never names a company that opted out. */
async function fingerprint(kind: "siren" | "email", value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${kind}:${value.trim().toLowerCase()}`));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function isExcluded(p: Pick<Prospect, "siren" | "email">, excluded: Set<string>) {
  return (!!p.siren && excluded.has(await fingerprint("siren", p.siren))) || (!!p.email && excluded.has(await fingerprint("email", p.email)));
}

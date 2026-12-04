"use client";
import type { Prospect, ProspectStatus } from "./types";

/** Minimal .xlsx reader (no dependency): returns the rows of one sheet as arrays of strings. */
export async function readXlsx(file: ArrayBuffer, sheetName?: string): Promise<string[][]> {
  const files = await unzip(file);
  const text = (p: string) => (files[p] ? new TextDecoder().decode(files[p]) : "");
  const xml = (p: string) => new DOMParser().parseFromString(text(p), "application/xml");
  const shared = [...xml("xl/sharedStrings.xml").getElementsByTagName("si")].map((si) => [...si.getElementsByTagName("t")].map((t) => t.textContent ?? "").join(""));

  // Find the sheet file: by name when given, else the first sheet.
  const wb = xml("xl/workbook.xml");
  const rels = xml("xl/_rels/workbook.xml.rels");
  const sheets = [...wb.getElementsByTagName("sheet")];
  const sheet = sheets.find((s) => s.getAttribute("name") === sheetName) ?? sheets[0];
  const rid = sheet?.getAttribute("r:id") ?? sheet?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
  const target = [...rels.getElementsByTagName("Relationship")].find((r) => r.getAttribute("Id") === rid)?.getAttribute("Target") ?? "worksheets/sheet1.xml";
  const path = target.startsWith("/") ? target.slice(1) : "xl/" + target;

  const rows: string[][] = [];
  for (const row of xml(path).getElementsByTagName("row")) {
    const out: string[] = [];
    for (const c of row.getElementsByTagName("c")) {
      const col = colIndex(c.getAttribute("r") ?? "A1");
      const t = c.getAttribute("t");
      const v = c.getElementsByTagName("v")[0]?.textContent ?? "";
      out[col] = t === "s" ? shared[Number(v)] ?? "" : t === "inlineStr" ? [...c.getElementsByTagName("t")].map((x) => x.textContent ?? "").join("") : v;
    }
    rows.push(Array.from(out, (x) => x ?? ""));
  }
  return rows;
}

const colIndex = (ref: string) => [...ref.replace(/\d+/g, "")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

async function unzip(buf: ArrayBuffer): Promise<Record<string, Uint8Array>> {
  const v = new DataView(buf);
  let eocd = buf.byteLength - 22;
  while (eocd >= 0 && v.getUint32(eocd, true) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("Ce fichier n'est pas un classeur Excel (.xlsx).");
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out: Record<string, Uint8Array> = {};
  for (let i = 0; i < count; i++) {
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!name.startsWith("xl/")) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = new Uint8Array(buf, start, size);
    out[name] = method === 0 ? data : new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  }
  return out;
}

const STATUS_MAP: [RegExp, ProspectStatus][] = [
  [/désinscrit|stop/i, "Désinscrit"],
  [/positive/i, "Réponse positive"],
  [/négative|negative/i, "Réponse négative"],
  [/invalide|rebond/i, "Adresse invalide"],
  [/écarté|ecarte/i, "Écarté"],
  [/envoyé|envoye/i, "Envoyé"],
];
export const toStatus = (s: string): ProspectStatus => STATUS_MAP.find(([re]) => re.test(s))?.[1] ?? "Prêt";

/** Excel dates arrive as day numbers (45000…) or as text: returns YYYY-MM-DD or "". */
function toDate(x: string) {
  if (!x) return "";
  if (/^\d+(\.\d+)?$/.test(x)) return new Date(Date.UTC(1899, 11, 30) + Number(x) * 86_400_000).toISOString().slice(0, 10);
  const fr = x.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (fr) return `${fr[3]}-${fr[2].padStart(2, "0")}-${fr[1].padStart(2, "0")}`;
  return /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : "";
}
const n = (x: string) => (x && /^\d+(\.\d+)?$/.test(x) ? Number(x) : undefined);

/** Reads the « Suivi » sheet of matheostudio_prospection-suivi_vN.xlsx (columns found by their heading). */
export async function prospectsFromXlsx(file: ArrayBuffer): Promise<Omit<Prospect, "id" | "addedAt">[]> {
  const rows = await readXlsx(file, "Suivi");
  const head = (rows[0] ?? []).map((h) => h.toLowerCase());
  const col = (...keys: string[]) => head.findIndex((h) => keys.some((k) => h.startsWith(k)));
  const c = {
    statut: col("statut"), date: col("date d'envoi", "date"), type: col("type"), nom: col("entreprise"), siren: col("siren"), activite: col("activité", "activite"),
    ville: col("ville"), effectif: col("effectif"), site: col("site"), domaine: col("domaine"), email: col("adresse email", "email"), sg: col("score global"),
    sa: col("accessibilité"), sm: col("mobile"), st: col("technique"), defauts: col("défauts", "defauts"), brief: col("brief"), objet: col("objet"), source: col("origine"), suite: col("réponse", "suite"),
  };
  if (c.nom < 0) throw new Error("Colonne « Entreprise » introuvable : est-ce bien le tableau de prospection ?");
  const g = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
  return rows.slice(1).filter((r) => g(r, c.nom)).map((r) => {
    const site = g(r, c.site);
    const email = g(r, c.email).includes("@") ? g(r, c.email) : "";
    const kind = /sans/i.test(g(r, c.type)) || !/^https?:/i.test(site) ? "sans site" : "site";
    return {
      company: g(r, c.nom), siren: g(r, c.siren), kind, activity: g(r, c.activite), city: g(r, c.ville), headcount: g(r, c.effectif),
      site: kind === "site" ? site : "", domain: g(r, c.domaine) || (kind === "site" ? safeHost(site) : email.split("@")[1] ?? ""), email,
      score: n(g(r, c.sg)), scores: { a11y: n(g(r, c.sa)), mobile: n(g(r, c.sm)), tech: n(g(r, c.st)) },
      issues: g(r, c.defauts).split("\n").map((x) => x.replace(/^[•\-\s]+/, "").trim()).filter(Boolean),
      brief: g(r, c.brief), subject: g(r, c.objet), dataSource: g(r, c.source), status: toStatus(g(r, c.statut)), sentAt: toDate(g(r, c.date)) || undefined, note: g(r, c.suite) || undefined,
    };
  });
}
export const safeHost = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

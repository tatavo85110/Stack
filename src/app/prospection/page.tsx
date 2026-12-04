"use client";
import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ExternalLink, FileSpreadsheet, Search, Trash2, UserPlus } from "lucide-react";
import { useHydrated, useStack } from "@/lib/store";
import type { Prospect, ProspectStatus } from "@/lib/types";
import { prospectsFromXlsx } from "@/lib/xlsx";
import { Button, Card, Empty, Field, Kpi, Modal, PageHeader, Pill, Segmented, inputCls } from "@/components/ui";
import { num, shortDate } from "@/lib/format";

const STATUSES: ProspectStatus[] = ["Prêt", "Envoyé", "Réponse positive", "Réponse négative", "Désinscrit", "Adresse invalide", "Écarté"];
const tone = (s: ProspectStatus) =>
  (s === "Réponse positive" ? "ok" : s === "Envoyé" ? "info" : s === "Prêt" ? "warn" : s === "Désinscrit" || s === "Adresse invalide" ? "down" : "neutral") as "ok";
const scoreTone = (n?: number) => (n === undefined ? "neutral" : n < 50 ? "down" : n <= 70 ? "warn" : "ok") as "ok";
type View = "tous" | "aenvoyer" | "envoyes" | "reponses";

export default function SuiviProspect() {
  const hydrated = useHydrated();
  const { prospects, importProspects, updateProspect, removeProspect, prospectToClient } = useStack();
  const [view, setView] = useState<View>("tous");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Prospect | null>(null);
  const [msg, setMsg] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const sent = prospects.filter((p) => p.sentAt || !["Prêt", "Écarté"].includes(p.status));
  const answers = prospects.filter((p) => p.status === "Réponse positive" || p.status === "Réponse négative");
  const positive = prospects.filter((p) => p.status === "Réponse positive");
  const thisWeek = sent.filter((p) => p.sentAt && Date.now() - Date.parse(p.sentAt) < 7 * 86_400_000).length;

  const list = useMemo(() => prospects
    .filter((p) => view === "tous" || (view === "aenvoyer" ? p.status === "Prêt" : view === "envoyes" ? p.status === "Envoyé" : p.status.startsWith("Réponse")))
    .filter((p) => (p.company + p.city + p.activity + p.domain).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (b.sentAt || b.addedAt).localeCompare(a.sentAt || a.addedAt)), [prospects, view, q]);

  const onFile = async (f?: File) => {
    if (!f) return;
    try {
      const rows = await prospectsFromXlsx(await f.arrayBuffer());
      const r = importProspects(rows);
      setMsg(`${r.added} prospect${r.added > 1 ? "s" : ""} ajouté${r.added > 1 ? "s" : ""}, ${r.updated} mis à jour. Les entreprises déjà connues ne sont jamais ajoutées deux fois.`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Import impossible.");
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  if (!hydrated) return null;
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Stack", href: "/" }, { label: "Suivi prospect" }]}
        title="Suivi prospect"
        actions={
          <>
            <input ref={fileRef} type="file" accept=".xlsx" hidden onChange={(e) => onFile(e.target.files?.[0])} />
            <Button variant="primary" onClick={() => fileRef.current?.click()}><FileSpreadsheet size={16} /> Importer le tableau Excel</Button>
          </>
        }
      />
      <p className="-mt-3 mb-5 max-w-3xl text-sm text-ink-2">
        Les PME de Loire-Atlantique repérées par la prospection automatique, en priorité celles qui n&apos;ont pas encore de site internet. Au plus 2 mails par jour, jamais deux fois à la même entreprise.
        Les mails envoyés arrivent ici tout seuls quand la synchro est active ; sinon, importe le tableau <span className="font-semibold">matheostudio_prospection-suivi</span>.
      </p>
      {msg && <p className="mb-4 rounded-xl bg-azure px-4 py-3 text-sm text-azure-text" role="status">{msg}</p>}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi tone="night" label="Mails envoyés" value={sent.length} hint={`${thisWeek} ces 7 derniers jours`} />
        <Kpi label="Prêts à envoyer" value={prospects.filter((p) => p.status === "Prêt").length} />
        <Kpi tone="ice" label="Taux de réponse" value={`${num(sent.length ? (answers.length / sent.length) * 100 : 0)} %`} hint={`${answers.length} réponse${answers.length > 1 ? "s" : ""}`} />
        <Kpi tone="plain" label="Réponses positives" value={positive.length} hint={`${prospects.filter((p) => p.status === "Désinscrit").length} désinscrit(s)`} />
      </div>

      <Card className="overflow-hidden p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
          <Segmented value={view} onChange={setView} options={[{ value: "tous", label: "Tous" }, { value: "aenvoyer", label: "À envoyer" }, { value: "envoyes", label: "Envoyés" }, { value: "reponses", label: "Réponses" }]} />
          <label className="flex min-w-48 flex-1 items-center gap-2 rounded-xl border border-line-strong px-3 focus-within:border-bright">
            <Search size={16} className="text-ink-2" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher une entreprise, une ville" className="w-full bg-transparent py-2.5 text-sm outline-none" aria-label="Rechercher" />
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b border-line text-left text-xs text-ink-2">{["Entreprise", "Site", "Score", "Statut", "Envoi"].map((h) => <th key={h} className="px-5 py-3 font-semibold">{h}</th>)}</tr></thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id} className="group cursor-pointer border-b border-line/60 transition-colors last:border-0 hover:bg-muted/50" onClick={() => setOpen(p)}>
                  <td className="px-5 py-3">
                    <button className="text-left" onClick={() => setOpen(p)}>
                      <span className="block font-semibold group-hover:text-bright">{p.company}</span>
                      <span className="text-xs text-ink-2">{[p.activity, p.city].filter(Boolean).join(" · ")}</span>
                    </button>
                  </td>
                  <td className="px-5 py-3 text-ink-2">{p.kind === "sans site" ? <Pill>Sans site</Pill> : p.domain}</td>
                  <td className="px-5 py-3">{p.score !== undefined ? <Pill tone={scoreTone(p.score)}>{p.score}/100</Pill> : "—"}</td>
                  <td className="px-5 py-3"><Pill tone={tone(p.status)}>{p.status}</Pill></td>
                  <td className="px-5 py-3 text-ink-2">{p.sentAt ? shortDate(p.sentAt) : "—"}</td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={5} className="p-5"><Empty>{prospects.length ? "Aucun prospect ne correspond." : <>Aucun prospect pour l&apos;instant. <button className="font-semibold text-bright" onClick={() => fileRef.current?.click()}>Importe le tableau Excel</button> de la prospection.</>}</Empty></td></tr>}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.company ?? ""}>
        {open && <ProspectDetail p={prospects.find((x) => x.id === open.id) ?? open} onStatus={(s) => updateProspect(open.id, { status: s, sentAt: s === "Envoyé" && !open.sentAt ? new Date().toISOString().slice(0, 10) : open.sentAt })}
          onNote={(note) => updateProspect(open.id, { note })} onClient={() => prospectToClient(open.id)} onDelete={() => { if (confirm("Supprimer ce prospect ? L'entreprise pourrait alors être recontactée.")) { removeProspect(open.id); setOpen(null); } }} />}
      </Modal>
    </>
  );
}

function ProspectDetail({ p, onStatus, onNote, onClient, onDelete }: { p: Prospect; onStatus: (s: ProspectStatus) => void; onNote: (n: string) => void; onClient: () => string; onDelete: () => void }) {
  const [note, setNote] = useState(p.note ?? "");
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap gap-2">
        <Pill tone={tone(p.status)}>{p.status}</Pill>
        {p.score !== undefined ? <Pill tone={scoreTone(p.score)}>Score {p.score}/100</Pill> : <Pill>Sans site</Pill>}
        {p.headcount && <Pill>{p.headcount}</Pill>}
      </div>
      {p.scores && p.score !== undefined && (
        <p className="text-xs text-ink-2">Accessibilité {p.scores.a11y ?? "—"} · Mobile {p.scores.mobile ?? "—"} · Technique {p.scores.tech ?? "—"}</p>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        <dt className="text-ink-2">Activité</dt><dd>{p.activity || "—"}</dd>
        <dt className="text-ink-2">Ville</dt><dd>{p.city || "—"}</dd>
        <dt className="text-ink-2">Site</dt><dd>{p.site ? <a href={p.site} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-bright">{p.domain} <ExternalLink size={12} /></a> : "Aucun site"}</dd>
        <dt className="text-ink-2">E-mail</dt><dd>{p.email ? <a className="text-bright" href={`mailto:${p.email}`}>{p.email}</a> : "—"}</dd>
        <dt className="text-ink-2">SIREN</dt><dd>{p.siren || "—"}</dd>
        <dt className="text-ink-2">Envoyé le</dt><dd>{p.sentAt ? new Date(p.sentAt).toLocaleDateString("fr-FR") : "Pas encore"}</dd>
      </dl>
      {p.brief && <div><h3 className="mb-1 text-xs font-semibold text-ink-2">Brief</h3><p className="whitespace-pre-wrap">{p.brief}</p></div>}
      {!!p.issues.length && <div><h3 className="mb-1 text-xs font-semibold text-ink-2">Défauts constatés</h3><ul className="list-disc space-y-0.5 pl-5">{p.issues.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      {p.subject && <p className="text-xs text-ink-2">Objet du mail : <span className="text-ink">{p.subject}</span></p>}
      {p.dataSource && <p className="text-xs text-ink-2">Origine des données : {p.dataSource}</p>}
      <Field label="Statut">
        <select className={inputCls} value={p.status} onChange={(e) => onStatus(e.target.value as ProspectStatus)}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
      </Field>
      <Field label="Suite / notes"><textarea className={inputCls} rows={2} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => onNote(note)} placeholder="Ex. rappelle en janvier, intéressé par une refonte" /></Field>
      <div className="flex flex-wrap justify-between gap-2 pt-1">
        <button onClick={onDelete} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-ink-2 hover:text-down"><Trash2 size={14} /> Supprimer</button>
        {p.clientId ? (
          <Link href={`/clients/fiche?id=${p.clientId}`} className="font-semibold text-bright">Voir la fiche client</Link>
        ) : (
          <Button variant="primary" onClick={onClient}><UserPlus size={16} /> Passer en client</Button>
        )}
      </div>
    </div>
  );
}

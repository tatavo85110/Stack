"use client";
import { useEffect, useState } from "react";
import { useStack } from "./store";
import { isExcluded } from "./exclusions";
import type { Prospect } from "./types";

/** The prospecting automation writes here after every e-mail it sends; the Excel tracker is generated from the same data. */
const RAW = "https://raw.githubusercontent.com/tatavo85110/Stack/main/prospection";
export const FEED_URL = `${RAW}/prospects.json`;
export const EXCEL_URL = `${RAW}/matheostudio_prospection-suivi.xlsx`;
const EVERY_MS = 60_000;

type Feed = { updatedAt?: string; excluded?: string[]; prospects?: Omit<Prospect, "id" | "addedAt">[] };
export type FeedState = { updatedAt?: string; checkedAt?: number; error?: string };

/** Keeps the « Suivi prospect » list linked to the tracker: reads it on open, every minute and when the tab comes back. */
export function useProspectFeed(enabled: boolean): FeedState {
  const [state, setState] = useState<FeedState>({});
  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    const pull = async () => {
      try {
        const r = await fetch(`${FEED_URL}?t=${Date.now()}`, { cache: "no-store" });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const feed = (await r.json()) as Feed;
        if (stop) return;
        if (feed.prospects?.length) useStack.getState().importProspects(feed.prospects);
        // Companies that answered STOP are erased here too, on every device.
        const excluded = new Set(feed.excluded ?? []);
        if (excluded.size) {
          for (const p of useStack.getState().prospects) if (await isExcluded(p, excluded)) useStack.getState().removeProspect(p.id);
        }
        if (stop) return;
        setState({ updatedAt: feed.updatedAt, checkedAt: Date.now() });
      } catch {
        if (!stop) setState((s) => ({ ...s, checkedAt: Date.now(), error: "Tableau injoignable pour l'instant, nouvel essai dans une minute." }));
      }
    };
    pull();
    const t = setInterval(pull, EVERY_MS);
    const onFocus = () => document.visibilityState === "visible" && pull();
    document.addEventListener("visibilitychange", onFocus);
    return () => { stop = true; clearInterval(t); document.removeEventListener("visibilitychange", onFocus); };
  }, [enabled]);
  return state;
}

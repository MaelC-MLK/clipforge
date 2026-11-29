"use client";

import { useState } from "react";
import { createReviewLink } from "../../actions";

/** Crée un lien de validation pour un client : il approuve ou refuse les vidéos choisies, sans compte (page /avis/[jeton]). */
export function ReviewLinkPanel({ clips }: { clips: { id: string; title: string; posts: number; review: string | null }[] }) {
  const [open, setOpen] = useState(false);
  // Par défaut : les vidéos jamais publiées ni encore soumises.
  const [selected, setSelected] = useState(() => clips.filter((c) => c.posts === 0 && !c.review).map((c) => c.id));
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ ok?: string; error?: string; url?: string }>({});
  const [copied, setCopied] = useState(false);

  async function create() {
    setPending(true);
    setCopied(false);
    setResult(await createReviewLink({ name, clipIds: selected }));
    setPending(false);
  }

  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">Faire valider par un client</h2>
          <p className="text-sm text-slate-500">
            Un lien à envoyer : ton client regarde les vidéos et les approuve ou les refuse, sans compte. Le pilote automatique attend son
            accord avant de les publier.
          </p>
        </div>
        <button type="button" className="btn-ghost" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "Fermer" : "Créer un lien"}
        </button>
      </div>
      {open && (
        <div className="space-y-3">
          <div className="max-w-sm">
            <label className="label" htmlFor="review-name">
              Nom du client
            </label>
            <input id="review-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ex. : Studio Martin" />
          </div>
          <fieldset>
            <legend className="label">
              Vidéos ({selected.length} sur {clips.length})
            </legend>
            <ul className="max-h-64 space-y-1 overflow-y-auto rounded-xl border border-slate-900/10 p-2">
              {clips.map((c) => (
                <li key={c.id}>
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2.5 text-sm hover:bg-slate-900/5">
                    <input
                      type="checkbox"
                      checked={selected.includes(c.id)}
                      onChange={(e) => setSelected(e.target.checked ? [...selected, c.id] : selected.filter((id) => id !== c.id))}
                    />
                    <span className="min-w-0 flex-1 truncate">{c.title}</span>
                    {c.posts > 0 && <span className="text-xs text-slate-500">déjà publiée</span>}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <button type="button" className="btn" disabled={pending || selected.length === 0} onClick={create}>
            {pending ? "Création…" : "Créer le lien"}
          </button>
          {result.error && (
            <p role="alert" className="text-sm text-red-600">
              {result.error}
            </p>
          )}
          {result.url && (
            <div role="status" className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm">
              <p>{result.ok} Copie-le maintenant : il ne sera plus affiché.</p>
              <div className="flex flex-wrap gap-2">
                <input readOnly aria-label="Lien de validation" className="input min-w-0 flex-1 font-mono text-xs" value={result.url} onFocus={(e) => e.target.select()} />
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => navigator.clipboard.writeText(result.url ?? "").then(() => setCopied(true), () => setCopied(false))}
                >
                  {copied ? "Copié" : "Copier"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

"use client";

import { useState } from "react";
import { addWatch, deleteWatch } from "../../actions";

type Watch = { id: string; platform: string; name: string; clips: number; checkedAt: string | null; error: string | null; imported: number };

/** Chaînes suivies : chaque nouvelle vidéo est importée, analysée et découpée toute seule (watch() dans worker/worker.py). */
export function Watches({ initial }: { initial: Watch[] }) {
  const [open, setOpen] = useState(initial.length > 0);
  const [url, setUrl] = useState("");
  const [clips, setClips] = useState(3);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ ok?: string; error?: string }>({});

  async function add() {
    setPending(true);
    const r = await addWatch({ url, clips });
    setMessage(r);
    if (!r.error) setUrl("");
    setPending(false);
  }

  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">Chaînes suivies</h2>
          <p className="text-sm text-slate-500">
            Chaque nouvelle vidéo d&apos;une chaîne YouTube ou rediffusion Twitch est importée, analysée et découpée en clips avec ton préréglage
            de marque. Avec le pilote automatique, elle part sur tes réseaux sans rien faire.
          </p>
        </div>
        <button type="button" className="btn-ghost" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "Fermer" : initial.length ? `${initial.length} suivie${initial.length > 1 ? "s" : ""}` : "Suivre une chaîne"}
        </button>
      </div>

      {open && (
        <>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <div className="min-w-56 flex-1">
              <label className="label" htmlFor="watch-url">
                Adresse de la chaîne
              </label>
              <input id="watch-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="youtube.com/@pseudo ou twitch.tv/pseudo" required />
            </div>
            <div className="w-36">
              <label className="label" htmlFor="watch-clips">
                Clips par vidéo
              </label>
              <input id="watch-clips" type="number" min={1} max={10} className="input" value={clips} onChange={(e) => setClips(Number(e.target.value))} />
            </div>
            <button className="btn" disabled={pending || !url.trim()}>
              {pending ? "Ajout…" : "Suivre"}
            </button>
          </form>
          {message.error && (
            <p role="alert" className="text-sm text-red-600">
              {message.error}
            </p>
          )}
          {message.ok && (
            <p role="status" className="text-sm text-emerald-600">
              {message.ok}
            </p>
          )}
          {initial.length > 0 && (
            <ul className="divide-y divide-slate-900/5">
              {initial.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <span className={`badge ${w.platform === "twitch" ? "bg-violet-500/15 text-violet-700" : "bg-red-500/10 text-red-600"}`}>
                    {w.platform === "twitch" ? "Twitch" : "YouTube"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{w.name}</p>
                    <p className={`text-xs ${w.error ? "text-red-600" : "text-slate-500"}`}>
                      {w.error
                        ? w.error
                        : `${w.clips} clip${w.clips > 1 ? "s" : ""} par vidéo · ${w.imported} vidéo${w.imported > 1 ? "s" : ""} importée${w.imported > 1 ? "s" : ""} · ${
                            w.checkedAt ? `relevée le ${new Date(w.checkedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}` : "premier relevé dans la minute"
                          }`}
                    </p>
                  </div>
                  <button type="button" className="btn-ghost" onClick={() => deleteWatch(w.id)}>
                    Ne plus suivre
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

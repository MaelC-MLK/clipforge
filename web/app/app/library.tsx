"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import type { LibraryState } from "@/lib/storage";
import { MAX_CLIP_SECONDS, uploadVideo, VIDEO_EXT } from "@/lib/upload";
import { cancelRenders, deleteClip, deleteSource, importUrl, prepareFinal, publishSource } from "../actions";
import { ConfirmButton } from "./confirm-button";

const STATUS: Record<string, string> = {
  downloading: "Téléchargement",
  analyzing: "Préparation",
  ready: "Prêt",
  error: "Erreur",
  purged: "Vidéo supprimée, clips gardés",
  rendering: "Rendu",
  rendered: "Prêt à publier",
};
const TONE: Record<string, string> = { error: "text-red-600", ready: "text-emerald-600", rendered: "text-emerald-600" };

function formatDuration(seconds: number | null) {
  if (!seconds) return "";
  const s = Math.round(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

function Badge({ status, progress }: { status: string; progress: number }) {
  const busy = status === "downloading" || status === "analyzing" || status === "rendering";
  return (
    <span className={`badge ${TONE[status] ?? "text-violet-600"}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {STATUS[status] ?? status}
      {busy && ` ${progress} %`}
    </span>
  );
}

const Bar = ({ progress }: { progress: number }) => (
  <div
    className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-900/10"
    role="progressbar"
    aria-valuenow={progress}
    aria-valuemin={0}
    aria-valuemax={100}
  >
    <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-blue-500 transition-all" style={{ width: `${progress}%` }} />
  </div>
);

/** Deux pages sur les mêmes données, tenues à jour en direct : les sources à découper, ou les vidéos prêtes à publier. */
export function Library({ initial, view, extra }: { initial: LibraryState; view: "sources" | "videos"; extra?: React.ReactNode }) {
  const [{ sources, clips }, setState] = useState(initial);
  const [playing, setPlaying] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>()); // vidéos finales dont le clip a déjà été demandé

  // Progression en temps réel : le serveur pousse la bibliothèque à chaque changement.
  useEffect(() => {
    const events = new EventSource("/api/events");
    events.onmessage = (e) => setState(JSON.parse(e.data));
    return () => events.close();
  }, []);

  const raw = sources.filter((s) => !s.final);
  const rendering = clips.filter((c) => c.status === "rendering").length;
  // Vidéo finale encore sans clip : en cours d'import, en erreur, ou tout juste prête.
  const pending = sources.filter((s) => s.final && !clips.some((c) => c.sourceId === s.id));

  // Une vidéo finale prête devient un clip entier, sans montage : c'est lui qui se publie.
  useEffect(() => {
    for (const s of sources) {
      if (!s.final || s.status !== "ready" || asked.current.has(s.id) || clips.some((c) => c.sourceId === s.id)) continue;
      asked.current.add(s.id);
      prepareFinal(s.id).then((result) => result.error && setErrors((e) => ({ ...e, [s.id]: result.error ?? "" })));
    }
  }, [sources, clips]);

  const empty = (text: string) => (
    <p className="rounded-2xl border border-dashed border-slate-900/15 px-5 py-10 text-center text-sm text-slate-500">{text}</p>
  );

  return (
    <div className="space-y-6">
      {view === "sources" ? (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1">
              <h1 className="page-title">Mes sources</h1>
              <p className="mt-1 text-sm text-slate-500">
                Tes longues vidéos importées. Ouvre-en une pour en tirer des clips : à la main, par l&apos;analyse des meilleurs moments ou en
                découpage automatique. Les clips rendus arrivent dans Vidéos prêtes.
              </p>
            </div>
            <Link href="/app/importer" className="btn">
              Importer une vidéo
            </Link>
          </div>
          {extra}
        </>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1">
            <h1 className="page-title">Vidéos prêtes</h1>
            <p className="mt-1 text-sm text-slate-500">Tous tes clips rendus, à publier, programmer ou télécharger.</p>
          </div>
          {rendering > 0 && (
            <ConfirmButton confirm={`Annuler ${rendering} rendu${rendering > 1 ? "s" : ""} ?`} onConfirm={() => cancelRenders()}>
              Annuler tous les rendus ({rendering})
            </ConfirmButton>
          )}
          <Link href="/app/fast" className="btn">
            Nouveau fast clip
          </Link>
          <Link href="/app/importer" className="btn-ghost">
            Importer une vidéo
          </Link>
        </div>
      )}
      {view === "videos" && extra}

      <section>
        {view === "sources" && (
          <>
            <h2 className="mb-3 text-lg font-semibold">
              Vidéos <span className="text-sm font-normal text-slate-500">· {raw.length}</span>
            </h2>
            {raw.length === 0 && empty("Aucune source pour l'instant. Importe une longue vidéo depuis Importer.")}
            <ul className="space-y-3">
              {raw.map((s) => (
                <li key={s.id} className="card space-y-3 !p-4 sm:!p-5">
                  {/* Sur mobile : titre en haut, actions en dessous en boutons pleine largeur, faciles à toucher. */}
                  <div className="flex items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-600" aria-hidden="true">
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                        <path d="M4 5h16v14H4zM10 9.5v5l4.5-2.5z" />
                      </svg>
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 font-semibold leading-snug">{s.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {s.kind === "upload" ? "Fichier importé" : s.kind} {formatDuration(s.duration) && `· ${formatDuration(s.duration)}`}
                        {s.sizeBytes > 0 && ` · ${(s.sizeBytes / 1024 ** 2).toFixed(0)} Mo`}
                      </p>
                      <div className="mt-1.5">
                        <Badge status={s.status} progress={s.progress} />
                      </div>
                    </div>
                  </div>
                  {(s.status === "downloading" || s.status === "analyzing") && <Bar progress={s.progress} />}
                  {s.error && <p className="text-sm text-red-600">{s.error}</p>}
                  <div className="flex flex-wrap gap-2 border-t border-slate-900/10 pt-3 [&>*]:flex-1 [&>*]:justify-center [&>*]:whitespace-nowrap sm:[&>*]:flex-none">
                    {s.status === "purged" && (
                      <Link href={`/app/sources/${s.id}`} className="btn-ghost !basis-full sm:!basis-auto">
                        Voir les clips
                      </Link>
                    )}
                    {s.status === "ready" && (
                      <>
                        <Link href={`/app/sources/${s.id}`} className="btn !basis-full sm:!basis-auto">
                          Créer des clips
                        </Link>
                        {(s.duration ?? Infinity) <= MAX_CLIP_SECONDS && (
                          <button
                            className="btn-ghost"
                            title="Publie la vidéo entière, sans montage. Une vidéo horizontale est recadrée au centre."
                            onClick={async () => {
                              const result = await publishSource(s.id);
                              if (result?.error) alert(result.error);
                            }}
                          >
                            Publier tel quel
                          </button>
                        )}
                        <button className="btn-ghost" onClick={() => setPlaying(playing === s.id ? null : s.id)}>
                          {playing === s.id ? "Fermer" : "Voir"}
                        </button>
                      </>
                    )}
                    <button
                      className="btn-ghost text-red-600"
                      onClick={() => confirm(`Supprimer « ${s.title} », ses clips et ses fichiers ?`) && deleteSource(s.id)}
                    >
                      Supprimer
                    </button>
                  </div>
                  {playing === s.id && (
                    <video className="max-h-96 w-full rounded-xl bg-black" src={`/api/sources/${s.id}/video`} controls autoPlay />
                  )}
                </li>
              ))}
            </ul>
          </>
        )}

        {view === "videos" && (
          <>
            {clips.length + pending.length === 0 &&
              empty("Aucune vidéo prête. Crée un fast clip, ou tire des clips d'une longue vidéo importée.")}
            <ul className="grid gap-3 sm:grid-cols-2">
              {pending.map((s) => (
                <li key={s.id} className="card">
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="min-w-0 flex-1 truncate font-medium">{s.title}</p>
                    <Badge status={s.status === "ready" ? "analyzing" : s.status} progress={s.progress} />
                  </div>
                  {(s.status === "downloading" || s.status === "analyzing") && <Bar progress={s.progress} />}
                  {(s.error || errors[s.id]) && <p className="mt-2 text-sm text-red-600">{s.error || errors[s.id]}</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {errors[s.id] && (
                      <Link href={`/app/sources/${s.id}`} className="btn-ghost">
                        La découper
                      </Link>
                    )}
                    <button className="btn-ghost" onClick={() => confirm(`Supprimer « ${s.title} » et ses fichiers ?`) && deleteSource(s.id)}>
                      Supprimer
                    </button>
                  </div>
                </li>
              ))}
              {clips.map((c) => (
                <li key={c.id} className="card">
                  <div className="flex gap-3">
                    {c.status === "rendered" ? (
                      // eslint-disable-next-line @next/next/no-img-element -- miniature servie par notre route, pas d'optimisation utile
                      <img src={`/api/clips/${c.id}/thumb`} alt="" className="h-28 w-[3.9375rem] shrink-0 rounded-lg bg-black object-cover" />
                    ) : (
                      <div className="h-28 w-[3.9375rem] shrink-0 rounded-lg bg-slate-900/5" />
                    )}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="truncate font-medium">{c.title}</p>
                      <p className="truncate text-xs text-slate-500">
                        {formatDuration(c.seconds)} · {c.fromFinal ? "vidéo importée" : `clip de « ${c.sourceTitle} »`}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge status={c.status} progress={c.progress} />
                        {c.score != null && (
                          <span
                            className={`badge ${c.score >= 70 ? "text-emerald-600" : c.score >= 40 ? "text-violet-600" : "text-slate-500"}`}
                            title="Note de viralité indicative, de 0 à 100"
                          >
                            ★ {c.score}
                          </span>
                        )}
                        {c.review && (
                          <span
                            className={`badge ${c.review === "approved" ? "text-emerald-600" : c.review === "rejected" ? "text-red-600" : "text-amber-600"}`}
                            title={c.reviewNote ? `Avis du client : ${c.reviewNote}` : undefined}
                          >
                            {c.review === "approved" ? "Client : approuvé" : c.review === "rejected" ? "Client : refusé" : "Avis client attendu"}
                          </span>
                        )}
                        {c.posts > 0 && (
                          <span className="badge text-slate-600">
                            {c.posts} publication{c.posts > 1 ? "s" : ""}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  {c.status === "rendering" && <Bar progress={c.progress} />}
                  {c.error && <p className="mt-2 text-sm text-red-600">{c.error}</p>}
                  {c.reviewNote && <p className="mt-2 text-sm text-slate-600">« {c.reviewNote} »</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {c.status === "rendered" && (
                      <>
                        <Link href={`/app/clips/${c.id}/publier`} className="btn">
                          Publier
                        </Link>
                        <button className="btn-ghost" onClick={() => setPlaying(playing === c.id ? null : c.id)}>
                          {playing === c.id ? "Fermer" : "Voir"}
                        </button>
                        <a className="btn-ghost" href={`/api/clips/${c.id}/video?dl=1`}>
                          MP4
                        </a>
                      </>
                    )}
                    <Link href={`/app/sources/${c.sourceId}`} className="btn-ghost">
                      Monter
                    </Link>
                    {c.status === "rendering" && c.posts === 0 && !c.fromFinal ? (
                      // Un rendu en cours se supprime d'un clic : rien n'est encore publié ni perdu.
                      <button className="btn-ghost" onClick={() => deleteClip(c.id)}>
                        Annuler le rendu
                      </button>
                    ) : (
                      <ConfirmButton
                        confirm={c.posts > 0 ? "Supprimer aussi ses publications ?" : "Confirmer la suppression"}
                        // Une vidéo importée déjà montée part avec sa source, sinon elle serait recréée.
                        onConfirm={() => (c.fromFinal ? deleteSource(c.sourceId) : deleteClip(c.id))}
                      >
                        Supprimer
                      </ConfirmButton>
                    )}
                  </div>
                  {playing === c.id && (
                    <video className="mx-auto mt-3 max-h-96 rounded-xl bg-black" src={`/api/clips/${c.id}/video`} controls autoPlay />
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

export function UrlForm() {
  const [state, action, pending] = useActionState(importUrl, {});
  return (
    <form action={action} className="card space-y-3">
      <label className="label" htmlFor="url">
        Depuis une URL
      </label>
      <input id="url" name="url" type="url" required placeholder="https://www.youtube.com/watch?v=…" className="input" />
      <p className="text-xs text-slate-500">
        YouTube, VOD Twitch, VOD Kick ou tout site supporté par yt-dlp. La vidéo est téléchargée et gardée dans ton espace.
      </p>
      {state.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}
      {state.ok && <Imported />}
      <button className="btn" disabled={pending}>
        {pending ? "Envoi…" : "Importer"}
      </button>
    </form>
  );
}

export function UploadForm() {
  const input = useRef<HTMLInputElement>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [current, setCurrent] = useState("");

  // Un fichier après l'autre : un échec n'arrête pas les suivants.
  async function upload(files: File[]) {
    setError("");
    setDone(false);
    const errors: string[] = [];
    let ok = 0;
    for (const [i, file] of files.entries()) {
      setCurrent(files.length > 1 ? `${file.name} (${i + 1}/${files.length})` : "");
      setPercent(0);
      const result = await uploadVideo(file, false, setPercent);
      if ("error" in result) errors.push(files.length > 1 ? `${file.name} : ${result.error}` : result.error);
      else ok++;
    }
    setPercent(null);
    setCurrent("");
    setError(errors.join("\n"));
    setDone(ok > 0);
    if (input.current) input.current.value = "";
  }

  return (
    <div className="card space-y-3">
      <label className="label" htmlFor="file">
        Depuis un fichier
      </label>
      <input
        id="file"
        ref={input}
        type="file"
        accept={VIDEO_EXT.join(",")}
        multiple
        disabled={percent !== null}
        onChange={(e) => e.target.files?.length && upload([...e.target.files])}
        className="block w-full text-sm text-slate-600 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-slate-900/10 file:px-3 file:py-2 file:text-slate-800 hover:file:bg-slate-900/15"
      />
      <p className="text-xs text-slate-500">
        Formats : {VIDEO_EXT.join(", ")}. Tu peux choisir plusieurs fichiers à la fois. Les gros fichiers sont envoyés par morceaux.
      </p>
      {percent !== null && (
        <p className="text-sm text-violet-600">
          Envoi{current && ` de ${current}`}… {percent} %
        </p>
      )}
      {done && <Imported />}
      {error && (
        <p role="alert" className="whitespace-pre-line text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

const Imported = () => (
  <p role="status" className="text-sm text-emerald-600">
    Import lancé. Suis-le dans{" "}
    <Link href="/app/sources" className="font-medium underline">
      Mes sources
    </Link>
    .
  </p>
);

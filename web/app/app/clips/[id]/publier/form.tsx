"use client";

import Link from "next/link";
import { useState } from "react";
import { caption, type ClipMeta, PROVIDERS, type Provider } from "@/lib/publish";
import type { Creator } from "@/lib/tiktok";
import { generateMeta, schedulePublications } from "../../../../actions";
import { NO_CHOICE, TikTokDeclaration, TikTokSettings, tiktokBlocker } from "./tiktok";

const LANGUAGES = ["français", "English", "español", "Deutsch", "italiano", "português"];

/** Valeur d'un champ datetime-local pour une date, dans le fuseau du navigateur. */
export function localInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function PublishForm(props: {
  clipId: string;
  clipTitle: string;
  initialMeta: ClipMeta | null;
  initialWhen?: string;
  posts: { accountId: string; at: string; status: string }[];
  hours: { hours: number[]; fromStats: boolean };
  accounts: { id: string; provider: Provider; name: string }[];
  music: string | null; // musique reconnue par la plateforme d'origine
  review: string | null; // validation par un client
  seconds: number; // durée du clip
  creators: (Creator | { accountId: string; error: string })[]; // comptes TikTok, lus en direct
}) {
  const [meta, setMeta] = useState(props.initialMeta);
  const [language, setLanguage] = useState(props.initialMeta?.language ?? LANGUAGES[0]);
  const fromMeta = (m: ClipMeta | null) => ({
    tiktok: m ? caption({ ...m.tiktok, description: `${m.tiktok.title}\n${m.tiktok.description}` }) : props.clipTitle,
    instagram: m ? caption({ ...m.reels, description: `${m.reels.title}\n${m.reels.description}` }) : props.clipTitle,
    youtubeTitle: m ? m.shorts.title.slice(0, 100) : props.clipTitle.slice(0, 100),
    youtubeDescription: m ? caption(m.shorts) : "",
    x: (m ? caption({ ...m.shorts, description: m.shorts.title }) : props.clipTitle).slice(0, 280),
  });
  const [texts, setTexts] = useState(() => fromMeta(props.initialMeta));
  const [selected, setSelected] = useState<string[]>([]);
  const [sound, setSound] = useState("");
  const [kids, setKids] = useState(false);
  const [tiktok, setTiktok] = useState(NO_CHOICE);
  // Calculée au montage seulement : pas d'heure différente entre le serveur et le navigateur.
  const [when, setWhen] = useState(() => {
    const asked = props.initialWhen ? new Date(props.initialWhen) : null;
    return localInput(asked && !Number.isNaN(asked.getTime()) ? asked : new Date(Date.now() + 3600 * 1000));
  });
  const [message, setMessage] = useState<{ error?: string; ok?: string }>({});
  const [pending, setPending] = useState("");

  const chosen = (p: Provider) => props.accounts.some((a) => a.provider === p && selected.includes(a.id));
  const draft = sound.trim() !== "";
  const creators = props.creators.filter((c) => selected.includes(c.accountId));
  const blocker = chosen("tiktok") ? tiktokBlocker(creators, props.seconds, tiktok, draft) : null;
  const field = (key: keyof typeof texts, label: string, rows: number, max: number) => (
    <div>
      <label className="label" htmlFor={key}>
        {label}
      </label>
      <textarea id={key} rows={rows} maxLength={max} value={texts[key]} onChange={(e) => setTexts({ ...texts, [key]: e.target.value })} className="input" />
    </div>
  );

  return (
    <div className="space-y-4">
      <section className="card space-y-3">
        <h2 className="font-medium">Textes</h2>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="label" htmlFor="language">
              Langue des textes
            </label>
            <select id="language" value={language} onChange={(e) => setLanguage(e.target.value)} className="input">
              {LANGUAGES.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </div>
          <button
            className="btn-ghost"
            disabled={pending !== ""}
            onClick={async () => {
              setPending("meta");
              const result = await generateMeta(props.clipId, language);
              setMessage(result);
              if (result.meta) {
                setMeta(result.meta);
                setTexts(fromMeta(result.meta));
              }
              setPending("");
            }}
          >
            {pending === "meta" ? "Claude écrit…" : meta ? "Réécrire avec Claude" : "Proposer avec Claude"}
          </button>
        </div>
        <p className="text-xs text-slate-500">Un appel à Claude avec ta clé, de l&apos;ordre d&apos;un centime. Tout reste modifiable.</p>
        {meta && (
          <p className="rounded-xl border border-slate-900/10 p-3 text-sm">
            <span className="font-medium text-violet-600">Potentiel estimé : {meta.viralScore} / 100.</span> {meta.viralReason}{" "}
            <span className="text-slate-500">Estimation indicative, pas une prédiction.</span>
          </p>
        )}
        {(props.music || (meta?.risks?.length ?? 0) > 0 || props.review === "pending" || props.review === "rejected") && (
          <div role="alert" className="space-y-1.5 rounded-xl border border-amber-400/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
            <p className="font-medium">Vérification avant publication</p>
            <ul className="list-disc space-y-1 pl-5">
              {props.review === "pending" && <li>Ce clip attend encore l&apos;avis de ton client (le pilote automatique ne le publiera pas avant).</li>}
              {props.review === "rejected" && <li>Ton client a refusé ce clip.</li>}
              {props.music && (
                <li>
                  La plateforme d&apos;origine signale une musique dans la vidéo : « {props.music} ». Si on l&apos;entend dans le clip, il risque
                  un blocage pour droits d&apos;auteur : coupe-la ou coche « Garder seulement la voix » dans le montage.
                </li>
              )}
              {meta?.risks?.map((r) => <li key={r}>{r}</li>)}
            </ul>
            <p className="text-xs opacity-80">Claude lit seulement les paroles : une musique de fond non signalée n&apos;est pas détectée.</p>
          </div>
        )}
        {meta && !meta.risks && <p className="text-xs text-slate-500">Réécris les textes avec Claude pour obtenir aussi la vérification des passages à risque.</p>}
        {field("tiktok", "TikTok : légende", 4, 2200)}
        {field("instagram", "Instagram Reels : légende", 4, 2200)}
        {field("youtubeTitle", "YouTube Shorts : titre (100 caractères au plus)", 1, 100)}
        {field("youtubeDescription", "YouTube Shorts : description", 4, 4000)}
        {props.accounts.some((a) => a.provider === "x") && field("x", `X : texte du post (${texts.x.length} / 280)`, 3, 280)}
      </section>

      <section className="card space-y-3">
        <h2 className="font-medium">Comptes</h2>
        {props.accounts.length === 0 && (
          <p className="text-sm text-slate-500">
            Aucun compte connecté.{" "}
            <Link href="/app/reseaux" className="text-violet-600 underline">
              Connecter un réseau
            </Link>
          </p>
        )}
        {props.accounts.map((a) => (
          <label key={a.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={selected.includes(a.id)}
              onChange={(e) => setSelected(e.target.checked ? [...selected, a.id] : selected.filter((id) => id !== a.id))}
            />
            {PROVIDERS[a.provider]} · {a.name}
            {props.posts
              .filter((p) => p.accountId === a.id)
              .slice(0, 1)
              .map((p) => (
                <span key={p.at} className="rounded-full bg-amber-500/15 px-2 text-xs text-amber-700" title="Le même clip deux fois sur un compte est souvent jugé comme du contenu dupliqué.">
                  déjà {p.status === "scheduled" || p.status === "publishing" ? "programmé" : "publié"} le{" "}
                  {new Date(p.at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                </span>
              ))}
          </label>
        ))}
        {chosen("youtube") && (
          <div>
            <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={kids} onChange={(e) => setKids(e.target.checked)} />
              YouTube : vidéo conçue pour les enfants
            </label>
            <p className="mt-1 text-xs text-slate-500">
              À cocher si le contenu s&apos;adresse d&apos;abord aux enfants. YouTube désactive alors les commentaires et les publicités personnalisées
              sur cette vidéo.
            </p>
          </div>
        )}
        {chosen("tiktok") && <TikTokSettings creators={creators} seconds={props.seconds} draft={draft} value={tiktok} onChange={setTiktok} />}
        {chosen("tiktok") && (
          <div>
            <label className="label" htmlFor="sound">
              Son TikTok à ajouter (facultatif)
            </label>
            <input id="sound" value={sound} onChange={(e) => setSound(e.target.value)} maxLength={100} placeholder="Nom du son dans TikTok" className="input" />
            <p className="mt-1 text-xs text-slate-500">
              TikTok ne laisse aucune application choisir un son de sa bibliothèque. Si tu remplis ce champ, la vidéo part en brouillon dans
              ta boîte de réception TikTok : tu l&apos;ouvres dans l&apos;appli, tu ajoutes ce son et tu publies. Pense à faire le rendu du clip
              sans musique pour ne pas doubler le son. 5 brouillons en attente au plus.
            </p>
          </div>
        )}
      </section>

      <section className="card space-y-3">
        <h2 className="font-medium">Date</h2>
        <div>
          <label className="label" htmlFor="when">
            Date et heure de publication (ton fuseau horaire)
          </label>
          <input id="when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="input" />
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {props.hours.fromStats ? "Tes meilleures heures :" : "Heures d'audience habituelles :"}
            {props.hours.hours.map((h) => (
              <button
                key={h}
                type="button"
                className="rounded-full border border-slate-900/10 px-3 py-1.5 text-slate-700 transition hover:border-violet-300 hover:text-violet-700"
                onClick={() => {
                  // shortcut: l'heure conseillée est celle de Paris, appliquée dans le fuseau du navigateur.
                  const d = new Date(when || Date.now());
                  d.setHours(h, 0, 0, 0);
                  if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
                  setWhen(localInput(d));
                }}
              >
                {h} h
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">Une date passée publie tout de suite.</p>
        </div>
        {message.error && (
          <p role="alert" className="text-sm text-red-600">
            {message.error}
          </p>
        )}
        {message.ok && (
          <p role="status" className="text-sm text-emerald-600">
            {message.ok}{" "}
            {message.ok.includes("planifiée") && (
              <Link href="/app/calendrier" className="underline">
                Voir le calendrier
              </Link>
            )}
          </p>
        )}
        {blocker && <p className="text-sm text-amber-600">{blocker}</p>}
        {chosen("tiktok") && !draft && <TikTokDeclaration branded={tiktok.brandedContent} />}
        <button
          className="btn"
          disabled={pending !== "" || selected.length === 0 || !when || blocker !== null}
          onClick={async () => {
            setPending("schedule");
            setMessage(
              await schedulePublications({ clipId: props.clipId, accountIds: selected, when: new Date(when).toISOString(), texts, tiktokSound: sound, madeForKids: kids, tiktok }),
            );
            setPending("");
          }}
        >
          {pending === "schedule" ? "Envoi…" : "Planifier"}
        </button>
      </section>
    </div>
  );
}

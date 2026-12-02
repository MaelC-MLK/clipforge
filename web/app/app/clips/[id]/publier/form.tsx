"use client";

import Link from "next/link";
import { useState } from "react";
import { caption, type ClipMeta, PROVIDER_DOTS, PROVIDERS, type Provider } from "@/lib/publish";
import type { Creator } from "@/lib/tiktok";
import { generateMeta, schedulePublications } from "../../../../actions";
import { NO_CHOICE, TIKTOK_DRAFT, TikTokDeclaration, TikTokSettings, tiktokBlocker } from "./tiktok";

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
  const [youtubePrivacy, setYoutubePrivacy] = useState("public");
  const [tiktok, setTiktok] = useState(NO_CHOICE);
  // Calculée au montage seulement : pas d'heure différente entre le serveur et le navigateur.
  const [when, setWhen] = useState(() => {
    const asked = props.initialWhen ? new Date(props.initialWhen) : null;
    return localInput(asked && !Number.isNaN(asked.getTime()) ? asked : new Date(Date.now() + 3600 * 1000));
  });
  const [message, setMessage] = useState<{ error?: string; ok?: string }>({});
  const [pending, setPending] = useState("");

  const chosen = (p: Provider) => props.accounts.some((a) => a.provider === p && selected.includes(a.id));
  const networks = (Object.keys(PROVIDERS) as Provider[]).filter((p) => props.accounts.some((a) => a.provider === p));
  const draft = tiktok.privacy === TIKTOK_DRAFT;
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
  const fixed = (text: string) => (
    <p className="text-sm">
      <span className="font-medium">Visibilité : publique.</span> <span className="text-slate-500">{text}</span>
    </p>
  );
  // Un bloc par réseau coché : ses textes et ses réglages, rien d'autre.
  const card = (p: Provider, children: React.ReactNode) =>
    chosen(p) && (
      <section className="card space-y-3">
        <h2 className="flex items-center gap-2 font-medium">
          <span className={`h-2.5 w-2.5 rounded-full ${PROVIDER_DOTS[p]}`} />
          {PROVIDERS[p]}
        </h2>
        {children}
      </section>
    );

  return (
    <div className="space-y-4">
      <section className="card space-y-3">
        <h2 className="font-medium">1. Où publier</h2>
        {props.accounts.length === 0 && (
          <p className="text-sm text-slate-500">
            Aucun compte connecté.{" "}
            <Link href="/app/reseaux" className="text-violet-600 underline">
              Connecter un réseau
            </Link>
          </p>
        )}
        {networks.map((p) => (
          <fieldset key={p}>
            <legend className="mb-1 flex items-center gap-2 text-xs font-medium text-slate-500">
              <span className={`h-2 w-2 rounded-full ${PROVIDER_DOTS[p]}`} />
              {PROVIDERS[p]}
            </legend>
            {props.accounts
              .filter((a) => a.provider === p)
              .map((a) => (
                <label key={a.id} className="flex min-h-10 cursor-pointer flex-wrap items-center gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    checked={selected.includes(a.id)}
                    onChange={(e) => setSelected(e.target.checked ? [...selected, a.id] : selected.filter((id) => id !== a.id))}
                  />
                  {a.name}
                  {props.posts
                    .filter((post) => post.accountId === a.id)
                    .slice(0, 1)
                    .map((post) => (
                      <span
                        key={post.at}
                        className="rounded-full bg-amber-500/15 px-2 text-xs text-amber-700"
                        title="Le même clip deux fois sur un compte est souvent jugé comme du contenu dupliqué."
                      >
                        déjà {post.status === "scheduled" || post.status === "publishing" ? "programmé" : "publié"} le{" "}
                        {new Date(post.at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                      </span>
                    ))}
                </label>
              ))}
          </fieldset>
        ))}
        {props.accounts.length > 0 && selected.length === 0 && (
          <p className="text-xs text-slate-500">Coche un ou plusieurs comptes : les textes et réglages de chaque réseau s&apos;afficheront ensuite.</p>
        )}
      </section>

      {selected.length > 0 && (
        <section className="card space-y-3">
          <h2 className="font-medium">2. Textes</h2>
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
          <p className="text-xs text-slate-500">
            Claude écrit les textes de tous les réseaux en une fois, pour de l&apos;ordre d&apos;un centime. Tout reste modifiable dans le bloc de
            chaque réseau.
          </p>
          {meta && (
            <p className="rounded-xl border border-slate-900/10 p-3 text-sm">
              <span className="font-medium text-violet-600">Potentiel estimé : {meta.viralScore} / 100.</span> {meta.viralReason}{" "}
              <span className="text-slate-500">Estimation indicative, pas une prédiction.</span>
            </p>
          )}
          {meta && !meta.risks && <p className="text-xs text-slate-500">Réécris les textes avec Claude pour obtenir aussi la vérification des passages à risque.</p>}
        </section>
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

      {card(
        "youtube",
        <>
          {field("youtubeTitle", `Titre (${texts.youtubeTitle.length} / 100)`, 1, 100)}
          {field("youtubeDescription", "Description", 4, 4000)}
          <div>
            <label className="label" htmlFor="youtube-privacy">
              Visibilité
            </label>
            <select id="youtube-privacy" className="input" value={youtubePrivacy} onChange={(e) => setYoutubePrivacy(e.target.value)}>
              <option value="public">Publique</option>
              <option value="unlisted">Non répertoriée : visible seulement avec le lien</option>
              <option value="private">Privée : toi seul, à publier ensuite dans YouTube Studio</option>
            </select>
            <p className="mt-1 text-xs text-slate-500">YouTube ne laisse pas les applications créer de brouillon : choisis Privée pour finir la vidéo dans YouTube Studio.</p>
          </div>
          <label className="flex min-h-10 cursor-pointer items-start gap-2.5 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5" checked={kids} onChange={(e) => setKids(e.target.checked)} />
            <span>
              Vidéo conçue pour les enfants
              <span className="block text-xs text-slate-500">YouTube désactive alors les commentaires et les publicités personnalisées.</span>
            </span>
          </label>
        </>,
      )}

      {card(
        "tiktok",
        <>
          {field("tiktok", "Légende", 4, 2200)}
          <TikTokSettings creators={creators} seconds={props.seconds} value={tiktok} onChange={setTiktok} />
          {draft && (
            <div>
              <label className="label" htmlFor="sound">
                Son TikTok à ajouter (facultatif)
              </label>
              <input id="sound" value={sound} onChange={(e) => setSound(e.target.value)} maxLength={100} placeholder="Nom du son dans TikTok" className="input" />
              <p className="mt-1 text-xs text-slate-500">
                Pense-bête affiché dans le calendrier : TikTok ne laisse aucune application choisir un son de sa bibliothèque. Fais le rendu du
                clip sans musique pour ne pas doubler le son.
              </p>
            </div>
          )}
        </>,
      )}

      {card(
        "instagram",
        <>
          {field("instagram", "Légende", 4, 2200)}
          {fixed("Instagram ne laisse pas les applications publier un Reel en privé ou en brouillon.")}
        </>,
      )}

      {card(
        "x",
        <>
          {field("x", `Texte du post (${texts.x.length} / 280)`, 3, 280)}
          {fixed("Un post X est toujours public.")}
        </>,
      )}

      <section className="card space-y-3">
        <h2 className="font-medium">{selected.length > 0 ? "3. Date" : "Date"}</h2>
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
              await schedulePublications({ clipId: props.clipId, accountIds: selected, when: new Date(when).toISOString(), texts, tiktokSound: draft ? sound : "",
                madeForKids: kids,
                youtubePrivacy,
                tiktok: draft ? undefined : tiktok, // sans réglages : brouillon TikTok
              }),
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

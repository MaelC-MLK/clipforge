import { LegalLinks } from "./legal";
import Link from "next/link";
import { getUser, signupsOpen } from "@/lib/auth";
import { KeyGuide } from "./key-guide";

const GITHUB = "https://github.com/MaelC-MLK/clipforge";

// Maquettes dessinées en HTML : aucune image de vrai créateur sur cette page.
// Les couleurs « toujours sombres » utilisent zinc, car l'échelle slate s'inverse en mode sombre.

const steps = [
  ["Importe", "Un lien YouTube, Twitch ou Kick, ou plusieurs fichiers d'un coup. Jusqu'à huit heures de vidéo."],
  ["Repère", "L'analyse classe chaque passage : pics sonores, moments les plus rejoués, lecture du transcript par Claude."],
  ["Monte", "Cadrage vertical, sous-titres karaoké, musique, accroche : le rendu 1080x1920 tourne sur le serveur."],
  ["Publie", "Choisis tes comptes et une date, ou laisse le pilote automatique remplir le calendrier."],
];

const more = [
  ["Fast clip", "Une vidéo déjà courte : titre, trois réglages, programmée en une minute."],
  ["À valider", "Les moments proposés défilent comme des cartes : à droite on garde, à gauche on jette."],
  ["Chaînes suivies", "Chaque nouvelle vidéo d'une chaîne est importée, analysée et découpée toute seule."],
  ["Tendances", "Les clips les plus vus de tes niches Twitch et Kick, relevés chaque jour."],
  ["Validation client", "Un lien sans compte : ton client regarde les vidéos et les approuve ou les refuse."],
  ["Préréglage de marque", "Police, couleurs, filigrane et cadrage enregistrés une fois, appliqués à chaque clip."],
  ["Voix de synthèse", "Une voix locale redit le texte, la musique se baisse sous la parole."],
  ["Statistiques", "Vues et « J'aime » relevés sur les posts publiés, par compte."],
  ["Sur téléphone", "Installable comme une application, avec notifications et thème sombre."],
];

const stack = ["Next.js 16", "React 19", "Tailwind 4", "Prisma", "PostgreSQL", "Python", "FFmpeg", "faster-whisper", "OpenCV", "yt-dlp", "Claude", "Docker", "Traefik"];

const networks = [
  { name: "YouTube Shorts", dot: "bg-red-500", note: "Publique, non répertoriée ou privée" },
  { name: "TikTok", dot: "bg-cyan-400", note: "Visibilité, interactions, ou brouillon" },
  { name: "Instagram Reels", dot: "bg-pink-500", note: "Compte professionnel" },
  { name: "X", dot: "bg-zinc-400", note: "Texte de 280 caractères" },
];

// Courbe d'intérêt d'une vidéo fictive, une barre par tranche.
const heat = [18, 22, 30, 26, 41, 38, 35, 52, 48, 33, 29, 44, 61, 92, 85, 57, 40, 36, 31, 47, 55, 50, 39, 28, 34, 66, 74, 58, 37, 25, 21, 30, 43, 38, 27, 19];

function Kicker({ children }: { children: React.ReactNode }) {
  return <p className="text-sm font-semibold uppercase tracking-wider text-violet-600">{children}</p>;
}

/** Téléphone avec un clip vertical fictif : dégradé, accroche et sous-titre karaoké. */
function Phone() {
  return (
    <div className="relative mx-auto w-60 sm:w-64">
      <div className="rounded-[2.6rem] border border-white/70 bg-zinc-900 p-2.5 shadow-[0_40px_80px_-30px_rgb(79_70_229/0.55)]">
        <div className="relative aspect-[9/19] overflow-hidden rounded-[2.1rem] bg-gradient-to-b from-violet-600 via-indigo-700 to-zinc-950">
          <div className="absolute inset-x-0 top-0 h-1 bg-white/20">
            <div className="h-full w-2/5 bg-white" />
          </div>
          <span className="absolute left-1/2 top-3 h-5 w-20 -translate-x-1/2 rounded-full bg-black" />
          {/* Silhouette stylisée à la place d'une vraie personne. */}
          <div className="absolute left-1/2 top-[30%] h-20 w-20 -translate-x-1/2 rounded-full bg-white/15" />
          <div className="absolute left-1/2 top-[46%] h-40 w-36 -translate-x-1/2 rounded-t-[4rem] bg-white/10" />
          <p className="absolute inset-x-4 top-12 rounded-xl bg-white px-3 py-2 text-center text-sm font-extrabold leading-tight text-zinc-900">
            Il ne s&apos;attendait pas à ça…
          </p>
          <p className="absolute inset-x-3 bottom-24 text-center text-xl font-black uppercase leading-tight text-white [text-shadow:0_2px_0_#000,0_0_8px_#000]">
            et là il <span className="text-yellow-300">tente</span> le saut
          </p>
          <span className="absolute bottom-6 right-4 text-[10px] font-semibold text-white/60">@toncompte</span>
        </div>
      </div>
      <div className="glass absolute -left-24 top-36 hidden items-center gap-2 !rounded-2xl px-3 py-2 text-xs sm:flex">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 font-bold text-emerald-600">92</span>
        <span>
          <span className="block font-semibold">Meilleur moment</span>
          <span className="text-slate-500">01:42:18 · Claude</span>
        </span>
      </div>
      <div className="glass absolute -right-20 bottom-10 hidden items-center gap-2 !rounded-2xl px-3 py-2 text-xs sm:flex">
        <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" />
        <span>
          <span className="block font-semibold">Publié sur TikTok</span>
          <span className="text-slate-500">Aujourd&apos;hui, 18:00</span>
        </span>
      </div>
    </div>
  );
}

function Heatmap() {
  return (
    <div className="glass p-5">
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span className="font-semibold text-slate-700">Analyse de la vidéo · 2 h 14</span>
        <span className="badge text-emerald-600">Terminée</span>
      </div>
      <div className="mt-4 flex h-32 items-end gap-[3px]" aria-hidden="true">
        {heat.map((h, i) => (
          <span
            key={i}
            className={`flex-1 rounded-t ${h > 70 ? "bg-gradient-to-t from-violet-600 to-fuchsia-400" : h > 50 ? "bg-violet-400/70" : "bg-violet-300/40"}`}
            style={{ height: `${h}%` }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-slate-500">
        <span>0:00</span>
        <span>1:07</span>
        <span>2:14</span>
      </div>
      <ul className="mt-4 space-y-2 text-sm">
        {[
          ["92", "Le saut raté en pleine partie", "Rires et pic sonore, passage le plus rejoué"],
          ["81", "La réponse au chat", "Claude : chute inattendue, bonne accroche"],
          ["74", "Le retournement final", "Pic sonore et clips des viewers"],
        ].map(([score, title, why]) => (
          <li key={title} className="flex items-center gap-3 rounded-2xl bg-white/70 px-3 py-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-sm font-bold text-violet-700">{score}</span>
            <span className="min-w-0">
              <span className="block truncate font-medium">{title}</span>
              <span className="block truncate text-xs text-slate-500">{why}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Editor() {
  const tools = ["Suivi du visage", "Split facecam", "Karaoké", "Accroche", "Musique", "Silences coupés", "Zoom sur les pics", "Filigrane"];
  return (
    <div className="glass grid gap-5 p-5 sm:grid-cols-[9rem_1fr]">
      <div className="relative mx-auto aspect-[9/16] w-36 overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-500 to-zinc-900">
        <div className="absolute inset-x-0 top-0 h-[38%] border-b-2 border-dashed border-white/50 bg-white/10" />
        <span className="absolute left-2 top-2 rounded-md bg-black/50 px-1.5 text-[9px] text-white">Facecam</span>
        <span className="absolute bottom-[34%] left-2 rounded-md bg-black/50 px-1.5 text-[9px] text-white">Jeu</span>
        <p className="absolute inset-x-2 bottom-5 text-center text-xs font-black uppercase text-white [text-shadow:0_1px_0_#000]">
          c&apos;est <span className="text-yellow-300">énorme</span>
        </p>
      </div>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {tools.map((t, i) => (
            <span key={t} className={`rounded-full px-2.5 py-1 text-xs font-medium ${i % 3 === 0 ? "bg-violet-500/15 text-violet-700" : "bg-white/70 text-slate-600"}`}>
              {t}
            </span>
          ))}
        </div>
        <div className="space-y-2 text-xs text-slate-500">
          {[
            ["Volume musique", "w-1/3"],
            ["Taille du texte", "w-2/3"],
            ["Part de la facecam", "w-2/5"],
          ].map(([label, w]) => (
            <div key={label}>
              <span>{label}</span>
              <div className="mt-1 h-1.5 rounded-full bg-slate-900/10">
                <div className={`h-full rounded-full bg-gradient-to-r from-violet-500 to-blue-500 ${w}`} />
              </div>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between rounded-2xl bg-white/70 px-3 py-2 text-xs">
          <span className="font-medium">Rendu 1080x1920</span>
          <span className="text-emerald-600">Prêt · 0:47</span>
        </div>
      </div>
    </div>
  );
}

function Calendar() {
  // Pastilles par jour : réseau des publications prévues.
  const days: Record<number, string[]> = {
    2: ["bg-red-500"],
    3: ["bg-cyan-400", "bg-pink-500"],
    5: ["bg-cyan-400"],
    8: ["bg-red-500", "bg-cyan-400"],
    9: ["bg-pink-500"],
    10: ["bg-cyan-400", "bg-red-500", "bg-zinc-400"],
    12: ["bg-cyan-400"],
    15: ["bg-red-500", "bg-pink-500"],
    16: ["bg-cyan-400"],
    17: ["bg-cyan-400", "bg-red-500"],
    19: ["bg-pink-500"],
    22: ["bg-cyan-400", "bg-red-500"],
    24: ["bg-cyan-400"],
    26: ["bg-red-500", "bg-pink-500", "bg-cyan-400"],
  };
  return (
    <div className="glass p-5">
      <div className="flex items-center justify-between">
        <span className="font-semibold">Décembre</span>
        <span className="badge text-violet-600">Pilote automatique · 2 par jour</span>
      </div>
      <div className="mt-4 grid grid-cols-7 gap-1.5 text-center text-[10px] text-slate-500">
        {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => (
          <span key={i}>{d}</span>
        ))}
        {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
          <div key={d} className={`flex aspect-square flex-col items-center justify-center gap-1 rounded-xl ${d === 10 ? "bg-violet-500/15 font-semibold text-violet-700" : "bg-white/60"}`}>
            {d}
            <span className="flex gap-0.5">
              {(days[d] ?? []).map((c, i) => (
                <span key={i} className={`h-1.5 w-1.5 rounded-full ${c}`} />
              ))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Publish() {
  return (
    <div className="glass space-y-3 p-5">
      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">1. Où publier</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {networks.map((n, i) => (
          <div key={n.name} className="flex items-center gap-3 rounded-2xl bg-white/70 px-3 py-2.5">
            <span className={`flex h-5 w-5 items-center justify-center rounded-md text-[10px] text-white ${i < 3 ? "bg-violet-600" : "border border-slate-900/20"}`}>
              {i < 3 ? "✓" : ""}
            </span>
            <span className={`h-2.5 w-2.5 rounded-full ${n.dot}`} />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{n.name}</span>
              <span className="block truncate text-xs text-slate-500">{n.note}</span>
            </span>
          </div>
        ))}
      </div>
      <p className="pt-2 text-xs font-semibold uppercase tracking-wider text-slate-500">2. Textes proposés par Claude</p>
      <div className="rounded-2xl bg-white/70 px-3 py-2.5 text-sm">
        <span className="font-medium">Il ne s&apos;attendait pas à ça 😳</span>
        <span className="block text-xs text-slate-500">#gaming #fail #clip · potentiel estimé 8/10</span>
      </div>
    </div>
  );
}

function Feature(props: { kicker: string; title: string; text: string; points: string[]; flip?: boolean; children: React.ReactNode }) {
  return (
    <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-14 lg:grid-cols-2 lg:gap-16">
      <div className={props.flip ? "lg:order-2" : ""}>
        <Kicker>{props.kicker}</Kicker>
        <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{props.title}</h2>
        <p className="mt-3 text-slate-600">{props.text}</p>
        <ul className="mt-5 space-y-2 text-sm text-slate-600">
          {props.points.map((p) => (
            <li key={p} className="flex gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-violet-500" />
              {p}
            </li>
          ))}
        </ul>
      </div>
      <div className={props.flip ? "lg:order-1" : ""}>{props.children}</div>
    </section>
  );
}

export default async function Landing() {
  const user = await getUser();
  const open = signupsOpen();
  const primary = user
    ? { href: "/app", label: "Ouvrir Hooklip", short: "Ouvrir" }
    : open
      ? { href: "/inscription", label: "Créer un compte gratuit", short: "Créer un compte" }
      : { href: "/login", label: "Se connecter", short: "Se connecter" };

  return (
    <div className="landing min-h-screen overflow-x-clip">
      <header className="mx-auto flex max-w-6xl items-center gap-6 px-5 py-5">
        <Link href="/" className="text-xl font-bold">
          Hook<span className="gradient-text">lip</span>
        </Link>
        <nav className="ml-auto hidden items-center gap-6 text-sm text-slate-600 md:flex">
          <a href="#parcours" className="hover:text-slate-900">
            Parcours
          </a>
          <a href="#fonctions" className="hover:text-slate-900">
            Fonctions
          </a>
          <a href="#technique" className="hover:text-slate-900">
            Technique
          </a>
        </nav>
        <Link href={primary.href} className="btn-primary ml-auto !px-4 !py-2 md:ml-0">
          {primary.short}
        </Link>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-14 px-5 pb-16 pt-10 lg:grid-cols-[1.15fr_1fr] lg:pt-16">
          <div className="text-center lg:text-left">
            <p className="inline-flex items-center gap-2 rounded-full border border-violet-400/30 bg-violet-500/10 px-3 py-1 text-xs font-medium text-violet-700">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-violet-500" />
              {open ? "Studio de clipping tout-en-un" : "En test privé · accès sur invitation"}
            </p>
            <h1 className="mt-5 text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-6xl">
              De la VOD de six heures au <span className="gradient-text">clip qui tourne.</span>
            </h1>
            <p className="mx-auto mt-5 max-w-xl text-lg text-slate-600 lg:mx-0">
              Hooklip repère les meilleurs moments de tes vidéos, les recadre à la verticale, les sous-titre et les publie sur TikTok, YouTube
              Shorts, Instagram Reels et X. Tout au même endroit, jusqu&apos;au pilote automatique.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start">
              {open || user ? (
                <Link href={primary.href} className="btn-primary">
                  {primary.label}
                </Link>
              ) : (
                <a href="#parcours" className="btn-primary">
                  Découvrir les fonctions
                </a>
              )}
              <a href={GITHUB} target="_blank" rel="noreferrer" className="btn-outline">
                Voir le code sur GitHub
              </a>
            </div>
            <dl className="mx-auto mt-10 grid max-w-md grid-cols-3 gap-4 text-center lg:mx-0 lg:text-left">
              {[
                ["4", "réseaux"],
                ["8 h", "de vidéo par import"],
                ["1080p", "vertical, sous-titré"],
              ].map(([n, l]) => (
                <div key={l}>
                  <dt className="sr-only">{l}</dt>
                  <dd className="text-2xl font-bold tracking-tight">{n}</dd>
                  <dd className="text-xs text-slate-500">{l}</dd>
                </div>
              ))}
            </dl>
          </div>
          <Phone />
        </section>

        <section id="parcours" className="mx-auto max-w-6xl scroll-mt-8 px-5 py-16">
          <Kicker>Le parcours</Kicker>
          <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Quatre étapes, un seul outil</h2>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map(([title, text], i) => (
              <li key={title} className={`p-6 ${i === 1 ? "tile-accent" : "glass"}`}>
                <span className={`flex h-10 w-10 items-center justify-center rounded-2xl text-sm font-bold ${i === 1 ? "bg-white/20" : "bg-violet-500/15 text-violet-700"}`}>
                  {i + 1}
                </span>
                <h3 className="mt-4 text-lg font-semibold">{title}</h3>
                <p className={`mt-1.5 text-sm leading-relaxed ${i === 1 ? "text-white/85" : "text-slate-500"}`}>{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <div id="fonctions" className="scroll-mt-8">
          <Feature
            kicker="Détection"
            title="Les meilleurs moments, classés pour toi"
            text="Chaque tranche de dix secondes reçoit un score de 0 à 100. Les passages les plus forts remontent en tête, avec la raison."
            points={[
              "Pics sonores : cris, rires, réactions",
              "Courbe « les plus rejoués » de YouTube et clips des viewers Twitch",
              "Claude lit le transcript entier et propose titres et accroches",
              "Coût estimé avant chaque analyse, budget mensuel plafonné",
            ]}
          >
            <Heatmap />
          </Feature>

          <Feature
            flip
            kicker="Montage"
            title="Un éditeur vertical complet"
            text="Charge un moment, règle le cadre et les sous-titres, lance le rendu : FFmpeg et Whisper tournent sur le serveur."
            points={[
              "Suivi du visage, images clés ou split facecam et jeu",
              "Sous-titres karaoké mot par mot, police, couleur, position",
              "Musique baissée sous la voix, silences coupés, volume normalisé",
              "Préréglage de marque appliqué à toute une série de clips",
            ]}
          >
            <Editor />
          </Feature>

          <Feature
            kicker="Publication"
            title="Publie partout, avec les bons réglages"
            text="Coche tes comptes : seuls les textes et réglages de ces réseaux s'affichent. Claude écrit une version pour chacun."
            points={[
              "Visibilité au choix : publique, non répertoriée, privée ou brouillon TikTok",
              "Connexion officielle à chaque réseau, jetons chiffrés",
              "Nouvelle tentative et téléchargement de secours en cas d'échec",
            ]}
          >
            <Publish />
          </Feature>

          <Feature
            flip
            kicker="Automatisation"
            title="Le calendrier se remplit tout seul"
            text="Choisis un rythme une fois. Le pilote automatique publie les clips jamais sortis, les mieux notés d'abord."
            points={[
              "Un pilote par chaîne, avec ses comptes et ses horaires",
              "Chaînes suivies : chaque nouvelle vidéo est découpée sans toi",
              "Notification sur ton téléphone quand une publication échoue",
            ]}
          >
            <Calendar />
          </Feature>
        </div>

        <section className="mx-auto max-w-6xl px-5 py-16">
          <Kicker>Et aussi</Kicker>
          <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Tout ce qu&apos;il faut autour</h2>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {more.map(([title, text]) => (
              <div key={title} className="glass p-5 transition hover:-translate-y-0.5">
                <h3 className="font-semibold">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="technique" className="mx-auto max-w-6xl scroll-mt-8 px-5 py-16">
          <div className="glass grid gap-8 p-7 lg:grid-cols-2 lg:p-10">
            <div>
              <Kicker>Sous le capot</Kicker>
              <h2 className="mt-2 text-3xl font-bold tracking-tight">Un site web et un worker</h2>
              <p className="mt-3 text-slate-600">
                Le site Next.js crée des tâches dans PostgreSQL ; un worker Python les prend une à une : téléchargement, transcription,
                analyse, rendu, publication. La progression arrive en direct dans le navigateur.
              </p>
              <p className="mt-3 text-sm text-slate-500">
                Clés et jetons chiffrés en AES-256-GCM, mots de passe hachés avec scrypt. Déployé avec Docker derrière Traefik, en HTTPS.
              </p>
              <a href={GITHUB} target="_blank" rel="noreferrer" className="btn-outline mt-6">
                Lire le code sur GitHub
              </a>
            </div>
            <div className="flex flex-wrap content-center gap-2">
              {stack.map((s) => (
                <span key={s} className="rounded-full border border-slate-900/10 bg-white/70 px-3.5 py-1.5 text-sm font-medium text-slate-700">
                  {s}
                </span>
              ))}
            </div>
          </div>
        </section>

        {open && (
          <section id="cle" className="mx-auto max-w-6xl scroll-mt-8 px-5 py-16">
            <div className="glass grid gap-8 p-7 lg:grid-cols-2">
              <div>
                <h2 className="text-2xl font-bold tracking-tight">Ta propre clé Claude</h2>
                <p className="mt-2 text-sm text-slate-500">
                  Le montage, la transcription et le rendu sont gratuits. Seules l&apos;analyse par Claude (environ 0,35 $ par heure de vidéo)
                  et les textes de publication (environ 1 centime par clip) utilisent ta clé API : Anthropic te facture directement, avec un
                  budget mensuel que tu fixes.
                </p>
              </div>
              <KeyGuide />
            </div>
          </section>
        )}

        <section className="mx-auto max-w-6xl px-5 pb-24 pt-8">
          <div className="tile-accent relative overflow-hidden p-10 text-center">
            <h2 className="text-3xl font-bold tracking-tight">Ton prochain clip est déjà dans ta dernière VOD.</h2>
            <p className="mx-auto mt-2 max-w-xl text-white/85">
              {open ? "Crée un compte, colle un lien, et regarde ce qui ressort." : "Hooklip est en test privé. Les inscriptions ouvriront bientôt."}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {(open || user) && (
                <Link href={primary.href} className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-violet-700 transition hover:bg-violet-50">
                  {primary.label}
                </Link>
              )}
              <a href={GITHUB} target="_blank" rel="noreferrer" className="rounded-full border border-white/50 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/10">
                Voir le code sur GitHub
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-900/10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs text-slate-500">
          <p>N&apos;importe que du contenu dont tu détiens les droits ou pour lequel tu as l&apos;autorisation. Respecte les règles de chaque plateforme.</p>
          <span className="flex gap-4">
            <LegalLinks />
          </span>
        </div>
      </footer>
    </div>
  );
}

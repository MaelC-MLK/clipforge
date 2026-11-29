import { LegalLinks } from "./legal";
import Link from "next/link";
import { getUser, signupsOpen } from "@/lib/auth";
import { KeyGuide } from "./key-guide";

const features = [
  ["Import", "Colle un lien YouTube, Twitch ou Kick, ou envoie un fichier. Jusqu'à huit heures de vidéo."],
  ["Meilleurs moments", "Une heatmap de toute la vidéo : pics sonores, passages les plus rejoués, et Claude qui lit le transcript pour toi."],
  ["Cadrage vertical", "Suivi du visage, images clés, split facecam et jeu, ou une vidéo de gameplay empilée dessous."],
  ["Sous-titres", "Transcrits mot par mot sur le serveur, en karaoké ou en gros texte. Police, couleur, position, correction à la main."],
  ["Son", "Musique baissée automatiquement sous la voix, voix de synthèse, silences coupés, volume normalisé."],
  ["Publication", "TikTok, Reels et Shorts planifiés depuis un calendrier, avec des textes écrits pour chaque réseau."],
];

const steps = [
  ["Importe", "Un lien ou un fichier. Hooklip télécharge et prépare la vidéo."],
  ["Repère", "Lance l'analyse. Les meilleurs moments arrivent classés, avec leur raison."],
  ["Monte", "Charge un moment dans l'éditeur, règle le cadrage et les sous-titres, lance le rendu."],
  ["Publie", "Choisis tes comptes, une date, et laisse le calendrier travailler."],
];

const free = ["Import et bibliothèque", "Montage, sous-titres, voix de synthèse, musique", "Rendu 1080x1920 et export SRT", "Détection des pics sonores", "Calendrier de publication"];
const withKey = [
  ["Analyse d'une vidéo par Claude", "environ 0,35 $ par heure de vidéo"],
  ["Titres, descriptions et hashtags", "environ 1 centime par clip"],
];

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
        <nav className="ml-auto hidden items-center gap-6 text-sm text-slate-600 sm:flex">
          <a href="#fonctions" className="hover:text-slate-900">
            Fonctions
          </a>
          <a href="#etapes" className="hover:text-slate-900">
            Comment ça marche
          </a>
          <a href="#cle" className="hover:text-slate-900">
            Clé Claude
          </a>
        </nav>
        {!user && open && (
          <Link href="/login" className="ml-auto text-sm font-medium text-slate-700 hover:text-slate-900 sm:ml-0">
            Se connecter
          </Link>
        )}
        <Link href={primary.href} className={`btn-primary !px-4 !py-2 ${!user && open ? "" : "ml-auto sm:ml-0"}`}>
          {primary.short}
        </Link>
      </header>

      <main>
        <section className="mx-auto max-w-4xl px-5 pb-20 pt-16 text-center lg:pt-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-violet-400/30 bg-violet-500/10 px-3 py-1 text-xs font-medium text-violet-700">
              <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />
              Studio de clipping tout-en-un
            </p>
            <h1 className="mt-5 text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-6xl">
              De la VOD de six heures au <span className="gradient-text">clip qui tourne.</span>
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-600">
              Hooklip trouve les meilleurs moments de tes lives, les recadre à la verticale, les sous-titre et les publie sur TikTok, Reels et
              Shorts. Tout au même endroit.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href={primary.href} className="btn-primary">
                {primary.label}
              </Link>
              <a href="#etapes" className="btn-outline">
                Voir comment ça marche
              </a>
            </div>
            <p className="mt-5 text-sm text-slate-500">Sans abonnement. Le montage et le rendu sont gratuits ; seule l&apos;analyse par Claude utilise ta propre clé.</p>
          </div>
        </section>

        <section id="fonctions" className="mx-auto max-w-6xl scroll-mt-8 px-5 py-16">
          <h2 className="text-3xl font-bold tracking-tight">Tout le parcours, sans changer d&apos;outil</h2>
          <p className="mt-2 max-w-2xl text-slate-500">Six étapes qui demandent d&apos;habitude quatre logiciels et un tableur.</p>
          {/* Grille bento : la fonction phare en grande tuile, les autres autour. */}
          <div className="mt-8 grid auto-rows-[minmax(10rem,auto)] gap-4 sm:grid-cols-2 lg:grid-flow-dense lg:grid-cols-4">
            {features.map(([title, text], i) => (
              <div
                key={title}
                className={`flex flex-col justify-between p-6 transition hover:-translate-y-0.5 ${
                  i === 1 ? "tile-accent sm:col-span-2 lg:row-span-2" : i === 2 || i === 5 ? "glass sm:col-span-2" : i === 0 ? "glass lg:row-span-2" : "glass"
                }`}
              >
                <span
                  className={`flex h-10 w-10 items-center justify-center rounded-2xl text-sm font-bold ${i === 1 ? "bg-white/20 text-white" : "bg-violet-100 text-violet-700"}`}
                >
                  {i + 1}
                </span>
                <div>
                  <h3 className={`mt-4 font-semibold ${i === 1 ? "text-2xl" : ""}`}>{title}</h3>
                  <p className={`mt-1.5 text-sm leading-relaxed ${i === 1 ? "max-w-sm text-white/85" : "text-slate-500"}`}>{text}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section id="etapes" className="mx-auto max-w-6xl scroll-mt-8 px-5 py-16">
          <h2 className="text-3xl font-bold tracking-tight">Comment ça marche</h2>
          <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map(([title, text], i) => (
              <li key={title} className="relative border-l border-violet-500/40 pl-5">
                <span className="gradient-text text-sm font-bold">Étape {i + 1}</span>
                <h3 className="mt-1 text-lg font-semibold">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-500">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="cle" className="mx-auto max-w-6xl scroll-mt-8 px-5 py-16">
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="glass p-7">
              <h2 className="text-2xl font-bold tracking-tight">Ce qui est gratuit, ce qui utilise ta clé</h2>
              <p className="mt-2 text-sm text-slate-500">
                Hooklip ne vend rien. La transcription, le montage et le rendu tournent sur le serveur. Seules deux fonctions appellent Claude,
                avec ta propre clé API : c&apos;est Anthropic qui te facture, au centime près, et tu fixes un budget mensuel.
              </p>
              <h3 className="mt-6 text-sm font-semibold text-emerald-600">Gratuit, sans clé</h3>
              <ul className="mt-2 space-y-1.5 text-sm text-slate-600">
                {free.map((item) => (
                  <li key={item} className="flex gap-2">
                    <span className="text-emerald-600">✓</span>
                    {item}
                  </li>
                ))}
              </ul>
              <h3 className="mt-6 text-sm font-semibold text-violet-600">Avec ta clé Claude</h3>
              <ul className="mt-2 space-y-1.5 text-sm text-slate-600">
                {withKey.map(([item, price]) => (
                  <li key={item} className="flex flex-wrap justify-between gap-x-4">
                    <span>{item}</span>
                    <span className="text-slate-500">{price}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-slate-500">Ordres de grandeur avec le modèle par défaut. Le coût estimé s&apos;affiche avant chaque analyse.</p>
            </div>

            <div className="glass p-7">
              <h2 className="text-2xl font-bold tracking-tight">Obtenir ta clé API Claude</h2>
              <p className="mb-5 mt-2 text-sm text-slate-500">Cinq minutes, une seule fois. Tu peux aussi le faire plus tard, depuis ton compte.</p>
              <KeyGuide />
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 pb-24 pt-8">
          <div className="glass relative overflow-hidden p-10 text-center">
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-violet-600/20 via-transparent to-blue-600/20" />
            <h2 className="relative text-3xl font-bold tracking-tight">Ton prochain clip est déjà dans ta dernière VOD.</h2>
            <p className="relative mx-auto mt-2 max-w-xl text-slate-500">Crée un compte, colle un lien, et regarde ce qui ressort.</p>
            <Link href={primary.href} className="btn-primary relative mt-6">
              {primary.label}
            </Link>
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

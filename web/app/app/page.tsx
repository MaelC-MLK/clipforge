import Link from "next/link";
import { isOwner, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { PROVIDER_DOTS, isProvider } from "@/lib/publish";
import { youtubeCookiesAlert } from "@/lib/storage";

const PATHS = [
  {
    href: "/app/fast",
    title: "Fast clip",
    text: "Tu as déjà une vidéo courte ou un clip recommandé : titre, deux ou trois réglages, programmation.",
    action: "Publier une vidéo courte",
    icon: "M13 2 4 14h7l-1 8 9-12h-7z",
  },
  {
    href: "/app/importer",
    title: "Importer",
    text: "Un live, une VOD ou un reportage : repère les meilleurs moments ou coupe tout en parties de 1:01.",
    action: "Tirer des clips d'une longue vidéo",
    icon: "M6 9a3 3 0 100-6 3 3 0 000 6zM6 21a3 3 0 100-6 3 3 0 000 6zM20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12",
  },
  {
    href: "/app/recommandes",
    title: "Tendances",
    text: "Les clips les plus vus de tes niches Twitch et Kick, relevés automatiquement.",
    action: "Trouver des clips",
    icon: "M12 3c.5 3.5 5 5.5 5 10.5a5 5 0 01-10 0c0-2.5 1.5-4 2.5-5 .5 1.5 1.5 2.5 2.5 2.5 0-3-.5-5.5 0-8z",
  },
];

export default async function HomePage() {
  const user = await requireUser();
  const [ready, working, failed, next, accounts] = await Promise.all([
    db.clip.count({ where: { userId: user.id, status: "rendered", publications: { none: {} }, OR: [{ review: null }, { review: "approved" }] } }),
    Promise.all([
      db.source.count({ where: { userId: user.id, status: { in: ["downloading", "analyzing"] } } }),
      db.clip.count({ where: { userId: user.id, status: "rendering" } }),
    ]).then(([a, b]) => a + b),
    db.publication.count({ where: { userId: user.id, status: "failed" } }),
    db.publication.findMany({
      where: { userId: user.id, status: "scheduled" },
      orderBy: { scheduledAt: "asc" },
      take: 4,
      include: { clip: { select: { title: true } }, account: { select: { provider: true, name: true } } },
    }),
    db.account.count({ where: { userId: user.id } }),
  ]);
  const [published, scheduled, candidates, pilots, cookies] = await Promise.all([
    db.publication.count({ where: { userId: user.id, status: "published" } }),
    db.publication.count({ where: { userId: user.id, status: "scheduled" } }),
    db.candidate.count({ where: { userId: user.id } }),
    db.autopilot.findMany({ where: { userId: user.id, on: true }, select: { rule: true } }),
    isOwner(user) ? youtubeCookiesAlert() : null,
  ]);
  // Pilotes actifs : nombre de jours avant que la réserve soit vide, à leur rythme cumulé.
  const perDay = pilots.reduce((n, p) => {
    const rule = p.rule as { mode?: string; times?: string[]; hours?: number; from?: number; to?: number };
    return n + (rule.mode === "interval" ? Math.floor(((rule.to ?? 0) - (rule.from ?? 0)) / (rule.hours || 24)) + 1 : (rule.times?.length ?? 0));
  }, 0);
  const daysLeft = perDay ? Math.floor(ready / perDay) : null;

  const todo = [
    failed > 0 && { href: "/app/calendrier", text: `${failed} publication${failed > 1 ? "s" : ""} en échec à corriger`, tone: "text-red-600" },
    cookies && { href: "/app/compte#youtube", text: cookies, tone: "text-amber-600" },
    daysLeft !== null && daysLeft < 3 && {
      href: "/app/importer",
      text:
        ready === 0
          ? "Réserve vide : le pilote automatique n'a plus rien à publier"
          : daysLeft === 0
            ? "Réserve vide d'ici demain au rythme du pilote automatique"
            : `Réserve vide dans ${daysLeft} jour${daysLeft > 1 ? "s" : ""} au rythme du pilote automatique`,
      tone: "text-amber-600",
    },
    candidates > 0 && { href: "/app/valider", text: `${candidates} moment${candidates > 1 ? "s" : ""} proposé${candidates > 1 ? "s" : ""} à valider ou rejeter`, tone: "text-violet-600" },
    working > 0 && { href: "/app/videos", text: `${working} import${working > 1 ? "s" : ""} ou rendu${working > 1 ? "s" : ""} en cours`, tone: "text-violet-600" },
    ready > 0 && { href: "/app/videos", text: `${ready} vidéo${ready > 1 ? "s" : ""} prête${ready > 1 ? "s" : ""}, jamais publiée${ready > 1 ? "s" : ""}`, tone: "text-emerald-600" },
    accounts === 0 && { href: "/app/reseaux", text: "Aucun réseau connecté : connecte YouTube, TikTok, Instagram ou X", tone: "text-amber-600" },
  ].filter((x): x is { href: string; text: string; tone: string } => Boolean(x));

  const [fast, cut, reco] = PATHS;
  const icon = (d: string, cls = "h-5 w-5") => (
    <svg viewBox="0 0 24 24" className={cls} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
  const stat = (value: number, label: string, tone: string) => (
    <div className="card flex flex-col justify-between">
      <span className={`text-4xl font-bold tracking-tight ${tone}`}>{value}</span>
      <span className="text-sm text-slate-500">{label}</span>
    </div>
  );

  // Grille bento : des tuiles de tailles différentes, la plus utile en plus grand.
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Que veux-tu faire ?</h1>
        <p className="mt-1 text-sm text-slate-500">Tout ce qui est rendu arrive dans Vidéos prêtes, puis part sur le Calendrier.</p>
      </div>

      <div className="grid auto-rows-[minmax(8.5rem,auto)] grid-cols-2 gap-4 lg:grid-cols-4">
        <Link href={fast.href} className="tile-accent group col-span-2 row-span-2 flex flex-col justify-between p-6 transition hover:-translate-y-0.5">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 backdrop-blur">{icon(fast.icon, "h-6 w-6")}</span>
          <span>
            <span className="block text-3xl font-bold tracking-tight">{fast.title}</span>
            <span className="mt-2 block max-w-sm text-white/80">{fast.text}</span>
            <span className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-white/90 px-4 py-2 text-sm font-semibold text-violet-700 transition group-hover:bg-white">
              {fast.action} →
            </span>
          </span>
        </Link>

        {[cut, reco].map((p) => (
          <Link key={p.href} href={p.href} className="card group col-span-2 flex items-start gap-4 transition hover:-translate-y-0.5 sm:col-span-1 lg:col-span-1">
            <span className="flex flex-col gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">{icon(p.icon)}</span>
              <span className="text-lg font-semibold">{p.title}</span>
              <span className="text-sm text-slate-500">{p.text}</span>
              <span className="text-sm font-medium text-violet-600 group-hover:text-violet-700">{p.action} →</span>
            </span>
          </Link>
        ))}

        {stat(ready, `vidéo${ready > 1 ? "s" : ""} prête${ready > 1 ? "s" : ""} à publier`, "text-emerald-600")}
        {stat(scheduled, `publication${scheduled > 1 ? "s" : ""} programmée${scheduled > 1 ? "s" : ""}`, "text-violet-600")}

        <section className="card col-span-2 space-y-3">
          <h2 className="font-semibold">À faire</h2>
          {todo.length === 0 ? (
            <p className="text-sm text-slate-500">Rien en attente.</p>
          ) : (
            <ul className="space-y-1.5">
              {todo.map((t) => (
                <li key={t.text}>
                  <Link href={t.href} className={`flex items-center justify-between rounded-2xl bg-white/60 px-3 py-2 text-sm transition hover:bg-white ${t.tone}`}>
                    {t.text}
                    <span className="text-slate-400">→</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card col-span-2 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Prochaines publications</h2>
            <Link href="/app/calendrier" className="text-xs font-medium text-violet-600 hover:text-violet-700">
              Calendrier →
            </Link>
          </div>
          {next.length === 0 ? (
            <p className="text-sm text-slate-500">Aucune publication programmée.</p>
          ) : (
            <ul className="space-y-1.5">
              {next.map((p) => (
                <li key={p.id} className="flex items-center gap-3 rounded-2xl bg-white/60 px-3 py-2 text-sm">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${isProvider(p.account.provider) ? PROVIDER_DOTS[p.account.provider] : "bg-slate-400"}`} />
                  <span className="min-w-0 flex-1 truncate">{p.clip.title}</span>
                  <span className="shrink-0 text-xs text-slate-500">
                    {p.scheduledAt.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {stat(published, `publication${published > 1 ? "s" : ""} en ligne`, "text-blue-600")}
        {stat(accounts, `réseau${accounts > 1 ? "x" : ""} connecté${accounts > 1 ? "s" : ""}`, "text-slate-900")}
      </div>
    </div>
  );
}

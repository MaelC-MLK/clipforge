import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { isProvider, PROVIDER_DOTS, PROVIDERS, type Provider } from "@/lib/publish";
import { RefreshStats } from "./refresh";

const number = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("fr-FR"));
const DAYS = 14;
// Hors du composant : la règle de pureté de React refuse Date.now() pendant le rendu.
const dayIndex = (t = Date.now()) => Math.floor(t / 86_400_000);

export default async function DashboardPage() {
  const user = await requireUser();
  const [sources, clips, publications, accounts] = await Promise.all([
    db.source.count({ where: { userId: user.id } }),
    db.clip.count({ where: { userId: user.id, status: "rendered" } }),
    db.publication.findMany({ where: { userId: user.id }, include: { clip: { select: { title: true } }, account: { select: { name: true, provider: true } } } }),
    db.account.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } }),
  ]);
  const ONLINE = ["published", "draft_sent"];
  const PLANNED = ["scheduled", "publishing"];
  const count = (status: string[], keep: (p: (typeof publications)[number]) => boolean = () => true) =>
    publications.filter((p) => status.includes(p.status) && keep(p)).length;
  const sum = (key: "views" | "likes", keep: (p: (typeof publications)[number]) => boolean = () => true) => {
    const values = publications.filter((p) => p[key] != null && keep(p)).map((p) => p[key] ?? 0);
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  };

  const online = count(ONLINE);
  const failed = count(["failed"]);
  const success = online + failed ? Math.round((online / (online + failed)) * 100) : null;
  const lastStats = publications.map((p) => p.statsAt?.getTime() ?? 0).reduce((a, b) => Math.max(a, b), 0);
  const top = publications.filter((p) => p.status === "published").sort((a, b) => (b.views ?? -1) - (a.views ?? -1)).slice(0, 6);
  const topViews = Math.max(1, ...top.map((p) => p.views ?? 0));

  // Activité : publications sorties ou prévues chaque jour, des 14 derniers jours (jours UTC).
  const today = dayIndex();
  const days = Array.from({ length: DAYS }, (_, i) => {
    const day = today - (DAYS - 1) + i;
    const on = publications.filter((p) => dayIndex(p.scheduledAt.getTime()) === day && p.status !== "failed");
    return { day, total: on.length };
  });
  const peak = Math.max(1, ...days.map((d) => d.total));
  const providers = (Object.keys(PROVIDERS) as Provider[]).filter((p) => accounts.some((a) => a.provider === p));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Statistiques</h1>
          <p className="mt-1 text-sm text-slate-500">
            {lastStats
              ? `Relevées le ${new Date(lastStats).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Paris" })}.`
              : "Vues et « J'aime » jamais relevés."}
          </p>
        </div>
        <RefreshStats />
      </div>

      {/* Grille bento : la tuile des vues en grand, les compteurs autour, les détails en dessous. */}
      <div className="grid auto-rows-[minmax(8rem,auto)] grid-cols-2 gap-4 lg:grid-flow-dense lg:grid-cols-4">
        <section className="tile-accent col-span-2 row-span-2 flex flex-col justify-between p-6">
          <div>
            <p className="text-sm text-white/75">Vues relevées</p>
            <p className="mt-1 text-5xl font-bold tracking-tight tabular-nums">{number(sum("views"))}</p>
            <p className="mt-1 text-sm text-white/75">{number(sum("likes"))} « J&apos;aime »</p>
          </div>
          <div>
            <p className="mb-2 text-xs text-white/70">Publications sur les {DAYS} derniers jours</p>
            <div className="flex h-24 items-end gap-1.5" aria-label="Publications par jour">
              {days.map((d) => (
                <span
                  key={d.day}
                  title={`${new Date(d.day * 86_400_000).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} : ${d.total}`}
                  className={`flex-1 rounded-t-md ${d.day === today ? "bg-white" : "bg-white/45"}`}
                  style={{ height: `${Math.max(6, (d.total / peak) * 100)}%` }}
                />
              ))}
            </div>
          </div>
        </section>

        <Stat label="Publiés" value={online} tone="text-emerald-600" />
        <Stat label="Planifiés" value={count(PLANNED)} tone="text-violet-600" />

        <section className="card flex flex-col justify-between">
          <p className="text-sm text-slate-500">Taux de réussite</p>
          <div className="flex items-center gap-3">
            {/* Anneau en conic-gradient : la part verte = publications réussies. */}
            <span
              className="h-14 w-14 shrink-0 rounded-full"
              style={{
                background: `conic-gradient(#10b981 ${(success ?? 0) * 3.6}deg, rgb(148 163 184 / 0.25) 0)`,
                mask: "radial-gradient(farthest-side, transparent calc(100% - 6px), #000 calc(100% - 5px))",
              }}
            />
            <span className="whitespace-nowrap text-3xl font-bold tabular-nums">{success == null ? "—" : `${success} %`}</span>
          </div>
        </section>
        <Stat label="En échec" value={failed} tone={failed ? "text-red-600" : "text-slate-900"} />

        <section className="card col-span-2 space-y-3">
          <h2 className="font-semibold">Par réseau</h2>
          {providers.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun réseau connecté.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-3">
              {providers.map((pr) => {
                const mine = (p: (typeof publications)[number]) => p.account.provider === pr;
                return (
                  <div key={pr} className="min-w-0 rounded-2xl bg-white/60 p-3">
                    <p className="flex items-center gap-2 truncate text-sm font-medium">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${PROVIDER_DOTS[pr]}`} />
                      {PROVIDERS[pr]}
                    </p>
                    <p className="mt-2 text-2xl font-bold tabular-nums">{count(ONLINE, mine)}</p>
                    <p className="text-xs text-slate-500">publiés</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {number(sum("views", mine))} vues · {number(sum("likes", mine))} j&apos;aime
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <Stat label="Clips produits" value={clips} tone="text-slate-900" />
        <Stat label="Sources importées" value={sources} tone="text-slate-900" />

        <section className="card col-span-2 row-span-2 space-y-3">
          <h2 className="font-semibold">Meilleurs posts</h2>
          {top.length === 0 ? (
            <p className="text-sm text-slate-500">Rien de publié pour l&apos;instant.</p>
          ) : (
            <ul className="space-y-2">
              {top.map((p, i) => (
                <li key={p.id} className="flex items-center gap-3 rounded-2xl bg-white/60 p-2">
                  <span className="w-5 shrink-0 text-center text-sm font-bold text-slate-400">{i + 1}</span>
                  {/* eslint-disable-next-line @next/next/no-img-element -- miniature servie par notre route, pas d'optimisation utile */}
                  <img src={`/api/clips/${p.clipId}/thumb`} alt="" className="h-12 w-7 shrink-0 rounded-md bg-black object-cover" />
                  <span className="min-w-0 flex-1">
                    {p.postUrl ? (
                      <a href={p.postUrl} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium hover:text-violet-700">
                        {p.clip.title}
                      </a>
                    ) : (
                      <span className="block truncate text-sm font-medium">{p.clip.title}</span>
                    )}
                    <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-900/5">
                      <span className="block h-full rounded-full bg-gradient-to-r from-violet-500 to-blue-500" style={{ width: `${((p.views ?? 0) / topViews) * 100}%` }} />
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs text-slate-500">
                    <span className="block font-semibold text-slate-900">{number(p.views)}</span>
                    vues
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card col-span-2 row-span-2 space-y-3">
          <h2 className="font-semibold">Par compte</h2>
          {accounts.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun compte connecté.</p>
          ) : (
            <ul className="space-y-2">
              {accounts.map((a) => {
                const mine = (p: (typeof publications)[number]) => p.accountId === a.id;
                return (
                  <li key={a.id} className="rounded-2xl bg-white/60 p-3">
                    <p className="flex items-center gap-2 text-sm font-medium">
                      <span className={`h-2 w-2 rounded-full ${isProvider(a.provider) ? PROVIDER_DOTS[a.provider] : "bg-slate-400"}`} />
                      <span className="truncate">{a.name}</span>
                      <span className="text-xs font-normal text-slate-500">{isProvider(a.provider) ? PROVIDERS[a.provider] : a.provider}</span>
                    </p>
                    <div className="mt-2 grid grid-cols-5 gap-2 text-center text-xs text-slate-500">
                      {(
                        [
                          ["Publiés", count(ONLINE, mine)],
                          ["Planifiés", count(PLANNED, mine)],
                          ["Échecs", count(["failed"], mine)],
                          ["Vues", sum("views", mine)],
                          ["J'aime", sum("likes", mine)],
                        ] as const
                      ).map(([label, value]) => (
                        <span key={label}>
                          <span className="block text-base font-semibold text-slate-900 tabular-nums">{number(value)}</span>
                          {label}
                        </span>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-xs text-slate-500">YouTube donne les vues et les « J&apos;aime », Instagram les « J&apos;aime », TikTok et X rien par cette connexion.</p>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <section className="card flex flex-col justify-between">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`text-4xl font-bold tracking-tight tabular-nums ${tone}`}>{value.toLocaleString("fr-FR")}</p>
    </section>
  );
}

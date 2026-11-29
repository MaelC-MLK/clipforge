import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { isProvider } from "@/lib/publish";
import Link from "next/link";
import { Calendar } from "./calendar";

export default async function CalendarPage() {
  const user = await requireUser();
  const [rows, clips, accounts, pilot] = await Promise.all([
    db.publication.findMany({
      where: { userId: user.id },
      orderBy: { scheduledAt: "desc" },
      take: 500,
      include: { clip: { select: { title: true } }, account: { select: { name: true, provider: true } } },
    }),
    // Réserve : les vidéos rendues, celles jamais programmées d'abord.
    db.clip.findMany({
      where: { userId: user.id, status: "rendered" },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, title: true, start: true, end: true, _count: { select: { publications: true } } },
    }),
    db.account.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } }),
    db.autopilot.findFirst({ where: { userId: user.id, on: true }, select: { on: true } }),
  ]);
  const usable = accounts.flatMap((a) => (isProvider(a.provider) ? [{ id: a.id, provider: a.provider, name: a.name }] : []));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Calendrier</h1>
        <p className="mt-1 text-sm text-slate-500">Clique sur un jour pour voir ses publications ou y programmer une vidéo de ta réserve.</p>
      </div>
      <Link href="/app/pilote" className="card flex items-center gap-3 !py-3 transition hover:-translate-y-0.5">
        <span className={`h-2.5 w-2.5 rounded-full ${pilot?.on ? "animate-pulse bg-emerald-500" : "bg-slate-400"}`} aria-hidden="true" />
        <span className="flex-1 text-sm">
          Pilote automatique <span className="font-medium">{pilot?.on ? "activé" : "en pause"}</span>
        </span>
        <span className="text-sm text-violet-600">Régler →</span>
      </Link>
      <Calendar
        reserve={clips
          .map((c) => ({ id: c.id, title: c.title, seconds: c.end - c.start, posts: c._count.publications }))
          .sort((a, b) => Number(a.posts > 0) - Number(b.posts > 0))}
        accounts={usable}
        items={rows.flatMap((p) =>
          isProvider(p.account.provider)
            ? [
                {
                  id: p.id,
                  clipId: p.clipId,
                  clipTitle: p.clip.title,
                  provider: p.account.provider,
                  account: p.account.name,
                  at: p.scheduledAt.toISOString(),
                  status: p.status,
                  postUrl: p.postUrl,
                  error: p.error,
                  note: p.note,
                  sound: p.tiktokSound,
                  title: p.title,
                  description: p.description,
                },
              ]
            : [],
        )}
      />
    </div>
  );
}

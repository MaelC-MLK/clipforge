import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { bestHours, type ClipMeta, isProvider } from "@/lib/publish";
import { tiktokCreator } from "@/lib/tiktok-api";
import { Cover } from "./cover";
import { PublishForm } from "./form";
import { Waiting } from "./waiting";

export default async function PublishPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ quand?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { quand } = await searchParams; // date choisie depuis le calendrier
  const clip = await db.clip.findFirst({ where: { id, userId: user.id }, include: { source: { select: { music: true } } } });
  if (!clip) notFound();
  // Arrivée depuis « Publier tel quel » : le rendu est encore en cours.
  if (clip.status !== "rendered")
    return (
      <div className="space-y-4">
        <h1 className="page-title truncate">Publier « {clip.title} »</h1>
        {clip.status === "error" ? (
          <p role="alert" className="text-sm text-red-600">
            La préparation de la vidéo a échoué : {clip.error}
          </p>
        ) : (
          <Waiting />
        )}
      </div>
    );
  const [accounts, posts, history] = await Promise.all([
    db.account.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } }),
    // Anti-doublon : où ce clip est déjà sorti ou programmé.
    db.publication.findMany({ where: { clipId: clip.id, status: { not: "failed" } }, select: { accountId: true, scheduledAt: true, status: true } }),
    db.publication.findMany({ where: { userId: user.id, status: "published", views: { not: null } }, select: { scheduledAt: true, views: true }, take: 500 }),
  ]);
  // TikTok : nom, visibilités et interactions autorisées, lus en direct au moment de publier (règles de TikTok).
  const creators = await Promise.all(accounts.filter((a) => a.provider === "tiktok").map(tiktokCreator));

  return (
    <div className="space-y-4">
      <Link href={`/app/sources/${clip.sourceId}`} className="-my-2 inline-block py-2 text-sm text-slate-500 hover:text-slate-700">
        ← Retour au montage
      </Link>
      <h1 className="page-title truncate">Publier « {clip.title} »</h1>
      <div className="grid items-start gap-6 md:grid-cols-[auto_1fr]">
        <Cover clipId={clip.id} />
        <PublishForm
          clipId={clip.id}
          clipTitle={clip.title}
          initialMeta={(clip.meta as ClipMeta | null) ?? null}
          initialWhen={quand}
          posts={posts.map((p) => ({ accountId: p.accountId, at: p.scheduledAt.toISOString(), status: p.status }))}
          hours={bestHours(history.map((p) => ({ at: p.scheduledAt, views: p.views })))}
          music={clip.source.music}
          review={clip.review}
          seconds={clip.end - clip.start}
          creators={creators}
          accounts={accounts.flatMap((a) => (isProvider(a.provider) ? [{ id: a.id, provider: a.provider, name: a.name }] : []))}
        />
      </div>
    </div>
  );
}

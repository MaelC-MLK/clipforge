import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { Watches } from "./watches";

export default async function ChannelsPage() {
  const user = await requireUser();
  const watches = await db.watch.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" }, include: { _count: { select: { sources: true } } } });
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Chaînes suivies</h1>
        <p className="mt-1 text-sm text-slate-500">
          Chaque nouvelle vidéo d&apos;une chaîne YouTube ou rediffusion Twitch est importée, analysée et découpée en clips avec ton préréglage
          de marque. Avec le pilote automatique, elle part sur tes réseaux sans rien faire.
        </p>
      </div>
      <Watches
        initial={watches.map((w) => ({
          id: w.id,
          platform: w.platform,
          name: w.name,
          clips: w.clips,
          checkedAt: w.checkedAt?.toISOString() ?? null,
          error: w.error,
          imported: w._count.sources,
        }))}
      />
    </div>
  );
}

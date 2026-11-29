import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { Swipe } from "./swipe";

/** Les moments proposés par l'analyse, un par un : à garder (clip rendu avec le préréglage de marque) ou à jeter. Pensé pour le téléphone. */
export default async function ValidatePage() {
  const user = await requireUser();
  const candidates = await db.candidate.findMany({
    where: { userId: user.id, source: { status: "ready", proxyPath: { not: null } } },
    orderBy: [{ score: "desc" }, { createdAt: "desc" }],
    take: 50,
    include: { source: { select: { title: true } } },
  });

  return (
    <div className="mx-auto max-w-md space-y-4">
      <div>
        <h1 className="page-title">À valider</h1>
        <p className="mt-1 text-sm text-slate-500">
          Glisse à droite pour garder le moment, à gauche pour le jeter. Les moments gardés deviennent des clips avec ton préréglage de
          marque.
        </p>
      </div>
      {candidates.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-900/15 px-5 py-10 text-center text-sm text-slate-500">
          Rien à valider. Lance une analyse depuis{" "}
          <Link href="/app/sources" className="text-violet-600 hover:underline">
            Mes sources
          </Link>{" "}
          ou suis une chaîne.
        </p>
      ) : (
        <Swipe
          initial={candidates.map((c) => ({
            id: c.id,
            sourceId: c.sourceId,
            sourceTitle: c.source.title,
            start: c.start,
            end: c.end,
            score: c.score,
            title: c.title,
            reason: c.reason,
          }))}
        />
      )}
    </div>
  );
}

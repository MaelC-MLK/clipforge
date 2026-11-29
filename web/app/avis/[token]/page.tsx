import type { Metadata } from "next";
import { db } from "@/lib/db";
import { findReviewLink } from "@/lib/review";
import { ReviewCard } from "./card";

// Le jeton est dans l'adresse : la page ne doit être ni indexée ni transmise à d'autres sites.
export const metadata: Metadata = { title: "Validation des vidéos · Hooklip", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** Page publique envoyée à un client : il regarde chaque vidéo et l'approuve ou la refuse, sans compte. */
export default async function ReviewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await findReviewLink(token);
  const clips = link
    ? await db.clip.findMany({ where: { id: { in: link.clipIds }, userId: link.userId, status: "rendered" }, orderBy: { createdAt: "asc" } })
    : [];

  return (
    <main className="landing min-h-screen px-4 py-10">
      <div className="mx-auto max-w-5xl space-y-6">
        <p className="text-lg font-bold">
          Hook<span className="gradient-text">lip</span>
        </p>
        {!link ? (
          <div className="glass p-8">
            <h1 className="text-2xl font-bold">Lien expiré</h1>
            <p className="mt-2 text-sm text-slate-500">Ce lien de validation n&apos;existe pas ou a plus de 30 jours. Demande un nouveau lien.</p>
          </div>
        ) : (
          <>
            <div>
              <h1 className="text-2xl font-bold">Vidéos à valider · {link.name}</h1>
              <p className="mt-1 text-sm text-slate-500">
                Regarde chaque vidéo, puis approuve-la ou refuse-la. Un commentaire aide à corriger. Tu peux changer d&apos;avis tant que le lien
                est valable.
              </p>
            </div>
            {clips.length === 0 && <p className="text-sm text-slate-500">Plus aucune vidéo à valider sur ce lien.</p>}
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {clips.map((c) => (
                <ReviewCard key={c.id} token={token} clip={{ id: c.id, title: c.title, review: c.review, note: c.reviewNote ?? "" }} />
              ))}
            </ul>
          </>
        )}
      </div>
    </main>
  );
}

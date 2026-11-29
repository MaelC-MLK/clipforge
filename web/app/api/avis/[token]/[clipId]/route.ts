import { db } from "@/lib/db";
import { findReviewLink } from "@/lib/review";
import { serveFile } from "@/lib/serve";
import { abs } from "@/lib/storage";

// /api/avis/{jeton}/{clip} : la vidéo d'un clip, pour la page de validation client. Seulement les clips du lien.
export async function GET(req: Request, { params }: { params: Promise<{ token: string; clipId: string }> }) {
  const { token, clipId } = await params;
  const link = await findReviewLink(token);
  if (!link || !link.clipIds.includes(clipId)) return new Response(null, { status: 404 });
  const clip = await db.clip.findFirst({ where: { id: clipId, userId: link.userId, status: "rendered" } });
  if (!clip?.outputPath) return new Response(null, { status: 404 });
  return serveFile(req, abs(clip.outputPath), "video/mp4");
}

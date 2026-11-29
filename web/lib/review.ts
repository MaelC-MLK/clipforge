import { createHash } from "node:crypto";
import { db } from "@/lib/db";

export const REVIEW_DAYS = 30; // durée de validité d'un lien de validation client

/** Lien de validation encore valable, d'après le jeton reçu dans l'URL (seul son hash est en base). */
export async function findReviewLink(token: string) {
  const link = await db.reviewLink.findUnique({ where: { tokenHash: createHash("sha256").update(String(token)).digest("hex") } });
  if (!link || link.createdAt.getTime() < Date.now() - REVIEW_DAYS * 86400_000) return null;
  return link;
}

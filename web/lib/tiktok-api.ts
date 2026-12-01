import { decrypt, encrypt } from "./crypto";
import { db } from "./db";
import { api } from "./oauth";
import type { Creator } from "./tiktok";

async function post(path: string, token: string | null, body: Record<string, string> | null): Promise<Record<string, unknown>> {
  const res = await fetch(api("open.tiktokapis.com", path), {
    method: "POST",
    headers: token
      ? { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" }
      : { "Content-Type": "application/x-www-form-urlencoded" },
    body: token ? "{}" : new URLSearchParams(body ?? {}),
    cache: "no-store",
  });
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

/** Jeton d'accès valide d'un compte TikTok, renouvelé et enregistré s'il expire dans moins de 5 minutes (comme account_token du worker). */
async function accessToken(account: { id: string; accessToken: string; refreshToken: string | null; expiresAt: Date | null }): Promise<string> {
  const token = decrypt(account.accessToken);
  if (!account.expiresAt || account.expiresAt.getTime() - 5 * 60 * 1000 > Date.now()) return token;
  if (!account.refreshToken) throw new Error("expired");
  const data = await post("/v2/oauth/token/", null, {
    client_key: process.env.TIKTOK_CLIENT_KEY ?? "",
    client_secret: process.env.TIKTOK_CLIENT_SECRET ?? "",
    grant_type: "refresh_token",
    refresh_token: decrypt(account.refreshToken),
  });
  if (typeof data.access_token !== "string") throw new Error("expired");
  // TikTok remplace aussi le jeton de renouvellement : l'ancien devient inutilisable.
  await db.account.update({
    where: { id: account.id },
    data: {
      accessToken: encrypt(data.access_token),
      refreshToken: encrypt(String(data.refresh_token ?? decrypt(account.refreshToken))),
      expiresAt: new Date(Date.now() + Number(data.expires_in || 86400) * 1000),
    },
  });
  return data.access_token;
}

/** Infos du créateur pour la page de publication, ou un message d'erreur à afficher à la place des réglages. */
export async function tiktokCreator(account: {
  id: string;
  name: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
}): Promise<Creator | { accountId: string; error: string }> {
  try {
    const data = await post("/v2/post/publish/creator_info/query/", await accessToken(account), null);
    const error = (data.error ?? {}) as { code?: string; message?: string };
    if (error.code && error.code !== "ok") {
      const reasons: Record<string, string> = {
        spam_risk_too_many_posts: "TikTok refuse de nouvelles publications sur ce compte aujourd'hui. Réessaie plus tard.",
        spam_risk_user_banned_from_posting: "TikTok n'autorise pas ce compte à publier pour le moment.",
        reached_active_user_cap: "L'application a atteint son plafond d'utilisateurs TikTok du jour. Réessaie demain.",
        access_token_invalid: "L'autorisation TikTok a expiré. Reconnecte ce compte dans Réseaux.",
        scope_not_authorized: "Ce compte TikTok n'a pas donné le droit de publier. Reconnecte-le dans Réseaux.",
      };
      return { accountId: account.id, error: reasons[error.code] ?? `TikTok ne permet pas de publier sur ce compte pour le moment (${error.code}).` };
    }
    const c = (data.data ?? {}) as Record<string, unknown>;
    return {
      accountId: account.id,
      nickname: String(c.creator_nickname || c.creator_username || account.name),
      avatar: typeof c.creator_avatar_url === "string" ? c.creator_avatar_url : null,
      privacyOptions: Array.isArray(c.privacy_level_options) ? c.privacy_level_options.map(String) : ["SELF_ONLY"],
      commentDisabled: c.comment_disabled === true,
      duetDisabled: c.duet_disabled === true,
      stitchDisabled: c.stitch_disabled === true,
      maxSeconds: Number(c.max_video_post_duration_sec) || null,
    };
  } catch (e) {
    return {
      accountId: account.id,
      error: e instanceof Error && e.message === "expired" ? "L'autorisation TikTok a expiré. Reconnecte ce compte dans Réseaux." : "TikTok ne répond pas. Recharge la page.",
    };
  }
}

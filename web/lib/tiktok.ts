/** Réglages d'une publication TikTok directe, choisis par l'utilisateur (règles de TikTok pour la publication directe). */
export type TikTokSettings = {
  privacy: string;
  comment: boolean;
  duet: boolean;
  stitch: boolean;
  brandOrganic: boolean; // promotion de sa propre marque : « Contenu promotionnel »
  brandedContent: boolean; // promotion d'un tiers : « Partenariat rémunéré »
};

/** Ce que TikTok autorise pour ce compte au moment de publier (creator_info). */
export type Creator = {
  accountId: string;
  nickname: string;
  avatar: string | null;
  privacyOptions: string[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxSeconds: number | null;
};

export const PRIVACY_LABELS: Record<string, string> = {
  PUBLIC_TO_EVERYONE: "Tout le monde",
  MUTUAL_FOLLOW_FRIENDS: "Amis (abonnements mutuels)",
  FOLLOWER_OF_CREATOR: "Abonnés",
  SELF_ONLY: "Moi seulement",
};

/** Réglages envoyés par le navigateur, vérifiés : visibilité choisie, contenu de marque jamais privé. Renvoie une erreur sinon. */
export function cleanTikTokSettings(input: unknown): TikTokSettings | string {
  const s = (input ?? {}) as Record<string, unknown>;
  const privacy = String(s.privacy ?? "");
  if (!PRIVACY_LABELS[privacy]) return "TikTok : choisis qui peut voir la vidéo.";
  const settings = {
    privacy,
    comment: s.comment === true,
    duet: s.duet === true,
    stitch: s.stitch === true,
    brandOrganic: s.commercial === true && s.brandOrganic === true,
    brandedContent: s.commercial === true && s.brandedContent === true,
  };
  if (s.commercial === true && !settings.brandOrganic && !settings.brandedContent)
    return "TikTok : indique si la vidéo fait la promotion de ta marque, d'un tiers, ou des deux.";
  if (settings.brandedContent && privacy === "SELF_ONLY") return "TikTok : un contenu de marque ne peut pas être publié en « Moi seulement ».";
  return settings;
}

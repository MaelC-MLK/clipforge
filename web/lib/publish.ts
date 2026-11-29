// Publication sur les réseaux : types et libellés partagés entre le navigateur et le serveur.

export const PROVIDERS = { youtube: "YouTube Shorts", tiktok: "TikTok", instagram: "Instagram Reels", x: "X" } as const;
export type Provider = keyof typeof PROVIDERS;
export const isProvider = (v: string): v is Provider => Object.hasOwn(PROVIDERS, v);

export type PlatformText = { title: string; description: string; hashtags: string[] };

/** Métadonnées proposées par Claude pour un clip (colonne Clip.meta). */
export type ClipMeta = {
  language: string;
  tiktok: PlatformText;
  reels: PlatformText;
  shorts: PlatformText;
  viralScore: number; // 0 à 100, indicatif
  viralReason: string;
  risks?: string[]; // passages qui pourraient faire retirer ou limiter le clip (absent des textes générés avant novembre 2026)
};

export const PROVIDER_DOTS: Record<Provider, string> = { youtube: "bg-red-500", tiktok: "bg-cyan-400", instagram: "bg-pink-500", x: "bg-zinc-100" };

export const STATUS_LABELS: Record<string, string> = {
  scheduled: "En attente",
  publishing: "Publication en cours",
  published: "Publié",
  draft_sent: "Brouillon envoyé sur TikTok",
  failed: "Échec",
};

// Plafonds par compte sur 24 heures, d'après les documentations officielles (novembre 2026).
// Le réseau reste juge : s'il refuse quand même, la publication passe en échec avec sa raison.
export const DAILY_LIMITS: Record<Provider, number> = {
  youtube: 100, // appels videos.insert par jour et par projet Google Cloud
  tiktok: 5, // brouillons en attente dans la boîte de réception TikTok
  instagram: 100, // publications par l'API
  x: 100, // POST /2/tweets par utilisateur ; l'offre gratuite de l'API plafonne aussi l'application entière par mois
};

/** Légende finale : texte suivi des hashtags. */
export const caption = (t: PlatformText) =>
  [t.description.trim(), t.hashtags.map((h) => `#${h.replace(/^#+/, "").replace(/\s+/g, "")}`).join(" ")].filter(Boolean).join("\n\n");

export type SeriesRule = { mode: "daily"; times: string[] } | { mode: "interval"; hours: number; from: number; to: number };

/** Dates de sortie d'une série de `count` vidéos à partir de `start`, dans le fuseau de la machine qui calcule (le navigateur).
 * daily : chaque jour aux heures données (« 12:00 », « 18:30 »). interval : toutes les `hours` heures, seulement entre `from` h et `to` h. */
export function seriesSlots(start: Date, count: number, rule: SeriesRule): Date[] {
  const slots: Date[] = [];
  if (rule.mode === "daily") {
    const times = rule.times
      .map((t) => t.split(":").map(Number))
      .filter(([h, m]) => h >= 0 && h < 24 && (m ?? 0) >= 0 && (m ?? 0) < 60)
      .sort((a, b) => a[0] * 60 + (a[1] ?? 0) - (b[0] * 60 + (b[1] ?? 0)));
    if (times.length === 0) return [];
    for (let day = 0; slots.length < count; day++) {
      for (const [h, m] of times) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + day, h, m ?? 0);
        if (d >= start && slots.length < count) slots.push(d);
      }
    }
    return slots;
  }
  if (!(rule.hours > 0) || rule.from > rule.to) return [];
  let cursor = new Date(start);
  while (slots.length < count) {
    const dayStart = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), rule.from);
    const dayEnd = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), rule.to);
    if (cursor < dayStart) cursor = dayStart;
    else if (cursor > dayEnd) cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1, rule.from);
    else {
      slots.push(cursor);
      cursor = new Date(cursor.getTime() + rule.hours * 3600 * 1000);
    }
  }
  return slots;
}

const USUAL_HOURS = [12, 18, 21]; // pics d'audience habituels des vidéos courtes, faute de statistiques propres

/** Heures de sortie conseillées (heure de Paris) : les trois où les posts passés ont eu le plus de vues en moyenne.
 * Il faut au moins 6 posts avec des vues et 2 heures vues deux fois ; sinon, des heures d'audience habituelles. */
export function bestHours(posts: { at: Date; views: number | null }[]): { hours: number[]; fromStats: boolean } {
  const byHour = new Map<number, number[]>();
  let measured = 0;
  for (const p of posts) {
    if (p.views == null) continue;
    measured++;
    const hour = Number(p.at.toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Europe/Paris" })) % 24;
    byHour.set(hour, [...(byHour.get(hour) ?? []), p.views]);
  }
  const ranked = [...byHour]
    .filter(([, views]) => views.length >= 2)
    .map(([hour, views]) => ({ hour, mean: views.reduce((a, b) => a + b, 0) / views.length }))
    .sort((a, b) => b.mean - a.mean);
  if (measured < 6 || ranked.length < 2) return { hours: USUAL_HOURS, fromStats: false };
  return { hours: ranked.slice(0, 3).map((r) => r.hour).sort((a, b) => a - b), fromStats: true };
}

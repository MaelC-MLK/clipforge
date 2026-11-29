import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** Adresse privée, locale ou réservée : le serveur ne doit jamais aller la chercher pour un utilisateur. */
export function isPrivateIp(ip: string): boolean {
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  if (isIP(v4) === 4) {
    const [a, b] = v4.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224
    );
  }
  const s = ip.toLowerCase();
  return s === "::" || s === "::1" || /^f[cd]/.test(s) || /^fe[89ab]/.test(s);
}

/** Message d'erreur si une URL donnée par l'utilisateur vise le réseau interne du serveur (base, worker, métadonnées). */
export async function privateUrlError(url: URL): Promise<string | null> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const refused = "Cette adresse pointe vers un réseau privé : impossible de l'importer.";
  if (isIP(host)) return isPrivateIp(host) ? refused : null;
  if (!host.includes(".") || /\.(local|internal|localhost)$/i.test(host)) return refused;
  try {
    const found = await lookup(host, { all: true });
    return found.some((a) => isPrivateIp(a.address)) ? refused : null;
  } catch {
    return "Site introuvable : vérifie l'adresse.";
  }
}

// Services de notification des navigateurs (Chrome, Firefox, Safari, Edge) : seuls points d'envoi acceptés pour le push.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.notify\.windows\.com$/, /\.push\.apple\.com$/];
export const isPushEndpoint = (endpoint: string) => {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
};

// Cookies qui portent la session Google : sans eux, YouTube traite le serveur comme un visiteur anonyme.
const SESSION_COOKIES = ["SID", "__Secure-1PSID", "__Secure-3PSID", "LOGIN_INFO", "SAPISID"];

/** Date d'expiration la plus proche des cookies de session d'un fichier cookies.txt (format Netscape). null si aucun n'est daté. */
export function cookiesExpiry(text: string): Date | null {
  let min = Infinity;
  for (const line of text.split("\n")) {
    const f = line.replace(/^#HttpOnly_/, "").trim().split("\t");
    if (f.length < 7 || !f[0].includes("youtube.com") || !SESSION_COOKIES.includes(f[5])) continue;
    const expires = Number(f[4]);
    if (expires > 0) min = Math.min(min, expires);
  }
  return Number.isFinite(min) ? new Date(min * 1000) : null;
}

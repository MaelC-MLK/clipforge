// Chaînes suivies (table Watch) : le worker relève la page des vidéos toutes les heures (watch() dans worker/worker.py).

export const MAX_WATCHES = 10;

/** Page des vidéos d'une chaîne YouTube ou d'un compte Twitch, à partir de ce que l'utilisateur colle. null si ce n'est pas une chaîne. */
export function channelPage(input: string): { platform: "youtube" | "twitch"; url: string; name: string } | null {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  if (host === "youtube.com") {
    // @pseudo, /channel/UC…, /c/nom ou /user/nom ; une vidéo (/watch, /shorts) n'est pas une chaîne.
    const [first, second] = parts;
    if (first?.startsWith("@") && /^@[\w.\-]{2,100}$/.test(first)) return { platform: "youtube", url: `https://www.youtube.com/${first}/videos`, name: first };
    if (["channel", "c", "user"].includes(first) && second && /^[\w.\-]{2,100}$/.test(second))
      return { platform: "youtube", url: `https://www.youtube.com/${first}/${second}/videos`, name: second };
    return null;
  }
  if (host === "twitch.tv") {
    const login = parts[0]?.toLowerCase();
    if (!login || !/^\w{3,25}$/.test(login) || ["videos", "directory", "settings", "search"].includes(login)) return null;
    return { platform: "twitch", url: `https://www.twitch.tv/${login}/videos?filter=archives&sort=time`, name: login };
  }
  return null;
}

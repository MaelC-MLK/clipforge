"use client";

import { useEffect, useState } from "react";
import { deletePushSub, savePushSub } from "../../actions";

/** Clé publique VAPID (base64url) vers les octets attendus par pushManager.subscribe. */
function keyBytes(base64: string) {
  const raw = atob((base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Notifications push sur cet appareil : moments à valider, nouvelle vidéo d'une chaîne suivie, publication échouée. */
export function PushToggle({ vapidKey }: { vapidKey: string | null }) {
  const [state, setState] = useState<"loading" | "unsupported" | "off" | "on">("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const supported = Boolean(vapidKey) && "serviceWorker" in navigator && "PushManager" in window;
    const found: Promise<"unsupported" | "off" | "on"> = supported
      ? navigator.serviceWorker
          .register("/sw.js", { scope: "/", updateViaCache: "none" })
          .then((r) => r.pushManager.getSubscription())
          .then((sub) => (sub ? "on" : "off"))
      : Promise.resolve("unsupported");
    found.catch(() => "unsupported" as const).then(setState);
  }, [vapidKey]);

  async function enable() {
    setMessage("");
    try {
      const registration = await navigator.serviceWorker.ready;
      const sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey ?? "") });
      const r = await savePushSub(sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } });
      if (r.error) throw new Error(r.error);
      setState("on");
    } catch (e) {
      setMessage(Notification.permission === "denied" ? "Notifications bloquées : autorise-les dans les réglages du navigateur pour ce site." : String((e as Error).message || e));
    }
  }

  async function disable() {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) {
      await deletePushSub(sub.endpoint);
      await sub.unsubscribe();
    }
    setState("off");
  }

  return (
    <div className="mt-4 space-y-2 border-t border-slate-900/5 pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium">Notifications sur cet appareil</p>
          <p className="text-sm text-slate-500">
            Moments à valider, nouvelle vidéo d&apos;une chaîne suivie, publication échouée. Sur iPhone : ajoute d&apos;abord Hooklip à
            l&apos;écran d&apos;accueil (Partager, puis « Sur l&apos;écran d&apos;accueil »), puis ouvre-le depuis l&apos;icône.
          </p>
        </div>
        {state === "on" && (
          <button type="button" className="btn-ghost" onClick={disable}>
            Désactiver
          </button>
        )}
        {state === "off" && (
          <button type="button" className="btn" onClick={enable}>
            Activer
          </button>
        )}
      </div>
      {state === "unsupported" && (
        <p className="text-sm text-slate-500">
          {vapidKey ? "Ce navigateur ne gère pas les notifications push." : "Notifications pas encore prêtes sur le serveur (le worker crée leurs clés au démarrage)."}
        </p>
      )}
      {message && (
        <p role="alert" className="text-sm text-red-600">
          {message}
        </p>
      )}
    </div>
  );
}

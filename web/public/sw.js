// Service worker de Hooklip : seulement les notifications push (envoyées par push() dans worker/worker.py). Aucun cache.

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Hooklip", {
      body: data.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      // Chemin du site seulement (« //autre-site » serait une adresse externe).
      data: { url: typeof data.url === "string" && /^\/(?![/\\])/.test(data.url) ? data.url : "/app" },
    }),
  );
});

// Un clic ouvre la page concernée, dans un onglet Hooklip déjà ouvert si possible.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/app", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((tabs) => {
      const tab = tabs.find((t) => t.url.startsWith(self.location.origin));
      return tab ? tab.navigate(url).then((t) => (t || tab).focus()) : self.clients.openWindow(url);
    }),
  );
});

/* Kudo : service worker.
 * - Notifications Web Push (opt-in « Nouveau Kudo ») : toujours signées « Kudo », texte générique, jamais de contenu privé
 *   (ni question, ni prénom, ni indice). Le serveur décide de l'envoi (2 par jour au plus, silence 22 h-7 h à Abidjan) ;
 *   ce fichier n'affiche que { body, url, tag } et impose le titre et les pages autorisées.
 * - Cache minimal : la page « hors connexion » et les fichiers statiques versionnés de Next.
 *   On ne met JAMAIS en cache /api, /auth ni les pages (données personnelles, sessions).
 * Noms de caches conservés (préfixe « flamme- », identifiant technique) ; VERSION change pour rafraîchir la page hors connexion.
 */
const VERSION = "v4";
const SHELL_CACHE = `flamme-shell-${VERSION}`;
const STATIC_CACHE = `flamme-static-${VERSION}`;
const SHELL_FILES = ["/offline.html", "/icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("flamme-") && k !== SHELL_CACHE && k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/") || url.pathname.startsWith("/mock/")) return;

  // Navigation : réseau d'abord, page « hors connexion » en secours.
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match("/offline.html").then((r) => r || Response.error())));
    return;
  }

  // Fichiers versionnés par Next et polices : cache d'abord (immuables).
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.open(STATIC_CACHE).then((cache) =>
        cache.match(req).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              if (res.ok) cache.put(req, res.clone());
              return res;
            }),
        ),
      ),
    );
  }
});

/** Titre imposé : une notification Kudo est toujours signée « Kudo », quelle que soit la charge utile. */
const NOTIF_TITLE = "Kudo";
/** Texte par défaut : générique, sans contenu privé. */
const GENERIC_BODY = "Tu as un nouveau Kudo.";
/** Pages qu'une notification peut ouvrir (toute autre valeur retombe sur « Mes Kudos »). */
const SAFE_URLS = ["/flammes", "/sondage", "/reglages"];
const DEFAULT_URL = "/flammes";

function safeUrl(raw) {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//")) return DEFAULT_URL;
  const path = raw.split(/[?#]/)[0];
  return SAFE_URLS.includes(path) ? raw : DEFAULT_URL;
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const body = typeof data.body === "string" && data.body.trim() && data.body.length <= 90 ? data.body.trim() : GENERIC_BODY;
  const options = {
    body,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    // Un seul affichage par tag (un lot de Kudos = une notification).
    tag: typeof data.tag === "string" && data.tag ? data.tag.slice(0, 64) : "kudo",
    renotify: false,
    silent: false,
    lang: "fr",
    data: { url: safeUrl(data.url) },
  };
  event.waitUntil(self.registration.showNotification(NOTIF_TITLE, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(safeUrl(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          return client.focus().then((c) => ("navigate" in c ? c.navigate(target) : c));
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});

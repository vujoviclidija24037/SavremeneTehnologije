// FoodLoop service worker:
//  1) sistemske notifikacije "troši prvo" dok je aplikacija otvorena (poziva ih stranica),
//  2) push notifikacije i kad je aplikacija ZATVORENA (Firebase Cloud Messaging; šalje ih
//     GitHub Actions skripta tools/posalji_podsjetnike.py svako jutro).
// Ako Firebase nije podešen (prazan firebase-config.js), radi samo tačka 1.
try {
  importScripts("vendor/firebase/firebase-app-compat.js", "vendor/firebase/firebase-messaging-compat.js", "firebase-config.js");
  const cfg = self.FOODLOOP_FIREBASE || {};
  if (self.firebase && cfg.apiKey && cfg.projectId && cfg.appId && cfg.messagingSenderId) {
    firebase.initializeApp(cfg);
    firebase.messaging().onBackgroundMessage(p => {
      const d = p.data || {};
      return self.registration.showNotification(d.title || "FoodLoop · troši prvo", {
        body: d.body || "", tag: d.tag || "foodloop", icon: "icons/icon-192.png", badge: "icons/icon-192.png",
        data: {url: d.url || "./#recipes"}
      });
    });
  }
} catch (e) { /* bez Firebase-a: samo lokalne notifikacije */ }

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./#recipes";
  e.waitUntil(self.clients.matchAll({type: "window", includeUncontrolled: true}).then(list => {
    for (const c of list) { if ("focus" in c) { c.navigate(url); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});

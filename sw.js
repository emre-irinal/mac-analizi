// Uygulamanın dosyalarını önbelleğe alır; chess.com verisi her zaman internetten gelir.
const SURUM = "mac-analizi-v4";
const DOSYALAR = [
  "./", "index.html", "analiz.css", "taslar.css", "analiz.js", "manifest.webmanifest",
  "lib/chess.js", "lib/istatistik.js", "lib/macAnalizi.js", "lib/motor.js",
  "motor/stockfish-19-lite-single.js", "motor/stockfish-19-lite-single.wasm",
  "ikonlar/192.png", "ikonlar/512.png",
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SURUM).then((c) => c.addAll(DOSYALAR)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== SURUM).map((x) => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== "GET") return;
  // Önce ağ, olmazsa önbellek: güncellemeler hemen gelir, internet yokken de açılır.
  e.respondWith(
    fetch(e.request).then((y) => {
      const kopya = y.clone();
      caches.open(SURUM).then((c) => c.put(e.request, kopya));
      return y;
    }).catch(() => caches.match(e.request))
  );
});

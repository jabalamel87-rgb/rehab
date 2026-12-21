/* عامل الخدمة: يحفظ ملفات التطبيق ومحرّك بايثون على الهاتف ليفتح بسرعة ويعمل للقراءة دون إنترنت.
   بيانات المرضى لا تمر من هنا (تُحفظ في قاعدة البيانات المحلية للتطبيق وتتزامن مع Firestore). */
const V = "rc-v10";
const CORE = ["./", "index.html", "app/", "app/index.html", "app/manifest.webmanifest", "api.js", "rc.js", "engine.js", "config.js", "vendor/firebase.js", "py/server.py", "py/bridge.py",
  "pyodide/pyodide.mjs", "pyodide/pyodide.asm.mjs", "pyodide/pyodide.asm.wasm", "pyodide/python_stdlib.zip", "pyodide/pyodide-lock.json",
  "leader.js", "pubshim.js", "pubfetch.js", "display.html", "portal.html", "cinqr.html", "qr.js", "units.js", "font.css", "fonts/cairo.css", "logo-192.png", "moh-256.png", "favicon.png"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(V).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => {}))))); });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin) return;
  if (/\/(pyodide|fonts)\//.test(u.pathname)) {
    e.respondWith(caches.match(r, { ignoreSearch: true }).then(h => h || fetch(r).then(res => { if (res.ok) { const cl = res.clone(); caches.open(V).then(c => c.put(r, cl)); } return res; })));
    return;
  }
  e.respondWith(fetch(r).then(res => { if (res.ok) { const cl = res.clone(); caches.open(V).then(c => c.put(r, cl)); } return res; })
    .catch(() => caches.match(r, { ignoreSearch: true }).then(h => h || (r.mode === "navigate" ? caches.match("app/index.html") : Response.error()))));
});

/* عامل الخدمة لنظام دوامي: يحفظ ملفات التطبيق ومحرّك بايثون على الجهاز ليفتح بسرعة.
   بيانات الموظفين لا تمر من هنا (تُحفظ في قاعدة البيانات المحلية للتطبيق وتتزامن مع Firestore). */
const V = "hr-v102";
const CORE = ["./", "index.html", "boot.js", "hr.js", "engine.js", "leader.js", "self.js", "app.js", "titles.js", "leaves.js", "letters.js", "archive.js", "assistant.js", "xl.js", "bulk.js", "tsearch.js", "autofill.js", "style.css",
  "py/server.py", "py/bridge.py", "assets/logo.png", "assets/moh-logo.png", "icon-192.png", "manifest.webmanifest",
  "../config.js", "../vendor/firebase.js", "../fonts/cairo.css",
  "../pyodide/pyodide.mjs", "../pyodide/pyodide.asm.mjs", "../pyodide/pyodide.asm.wasm", "../pyodide/python_stdlib.zip", "../pyodide/pyodide-lock.json"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(V).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => {}))))); });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("hr-") && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin) return;
  if (/\/(pyodide|fonts)\//.test(u.pathname)) {
    e.respondWith(caches.match(r, { ignoreSearch: true }).then(h => h || fetch(r).then(res => { if (res.ok) { const cl = res.clone(); caches.open(V).then(c => c.put(r, cl)); } return res; })));
    return;
  }
  e.respondWith(fetch(r, { cache: "no-cache" }).then(res => // يتحقق من الخادم كل مرة فتظهر التحديثات فور نشرها
 { if (res.ok) { const cl = res.clone(); caches.open(V).then(c => c.put(r, cl)); } return res; })
    .catch(() => caches.match(r, { ignoreSearch: true }).then(h => h || (r.mode === "navigate" ? caches.match("index.html") : Response.error()))));
});

// الضغط على إشعار الهاتف يفتح التطبيق على الصفحة المعنية
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const go = (e.notification.data || {}).go || "";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    const c = cs[0];
    if (c) { c.postMessage({ go }); return c.focus(); }
    return self.clients.openWindow(self.registration.scope + go);
  }));
});

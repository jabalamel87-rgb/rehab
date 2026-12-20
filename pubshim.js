// صفحات شاشة العرض وبوابة المريض: لا تحتاج حساب موظف ولا محرّك بايثون.
// تقرأ ما ينشره جهاز الموظفين المناوب (pub/…)، وترسل طلبات المريض عبر صندوق الطلبات (inbox/…).
import * as F from "./vendor/firebase.js";
import CFG from "./config.js";

const app = F.initializeApp(CFG.firebase, "pub");
const db = F.initializeFirestore(app, {});
if (CFG.emulator) F.connectFirestoreEmulator(db, "127.0.0.1", 8085);
const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
const OFF = "النظام غير متاح الآن: لا يوجد جهاز موظف مفتوح في المركز. حاول أثناء الدوام أو راجع الاستقبال.";
export const base = location.href.replace(/[?#].*$/, "").replace(/[^/]*$/, "");

// ------------------------------------------------------------ مستمع لمستند واحد مع انتظار أول قراءة
const live = {};
function watch(path) {
  if (live[path]) return live[path];
  const w = live[path] = { snap: undefined, waiters: [] };
  w.un = F.onSnapshot(F.doc(db, ...path.split("/")), s => { w.snap = s; w.waiters.splice(0).forEach(f => f()); }, e => { w.err = e; w.waiters.splice(0).forEach(f => f()); });
  return w;
}
async function first(path, ms = 15000) {
  const w = watch(path);
  if (w.snap === undefined && !w.err) await new Promise(r => { w.waiters.push(r); setTimeout(r, ms); });
  return w.snap;
}
function unwatch(path) { if (live[path]) { live[path].un(); delete live[path]; } }

// ------------------------------------------------------------ صندوق الطلبات
async function ask(data, ms = 25000) {
  const ref = await F.addDoc(F.collection(db, "inbox"), { ...data, at: Date.now() });
  return new Promise(res => {
    const t = setTimeout(() => { un(); res({ status: 503, error: OFF }); }, ms);
    const un = F.onSnapshot(ref, s => { const d = s.data(); if (d && d.res) { clearTimeout(t); un(); res(d.res); } }, () => {});
  });
}

// ------------------------------------------------------------ شاشة العرض
export async function display(url) {
  const u = new URL(url, location.href);
  if (u.pathname.endsWith("/api/display")) {
    const s = await first("pub/d_" + (u.searchParams.get("key") || ""));
    if (!s || !s.exists()) return json(503, { error: "بانتظار تشغيل النظام على أحد أجهزة الموظفين…" });
    const d = JSON.parse(s.data().d);
    d.stale = Date.now() - (s.data().at || 0) > 5 * 60000;
    cinBox(d);
    return json(200, d);
  }
  if (u.pathname.endsWith("/api/display/pair/new")) {
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, "0");
    const ref = await F.addDoc(F.collection(db, "pair"), { code, at: Date.now() });
    return json(200, { id: ref.id, code });
  }
  if (u.pathname.endsWith("/api/display/pair/poll")) {
    const s = await first("pair/" + (u.searchParams.get("id") || ""));
    if (!s || !s.exists()) return json(200, { gone: true });
    const d = s.data();
    if (!d.key) return json(200, { ready: false });
    unwatch("pair/" + s.id);
    return json(200, { ready: true, key: d.key, unit: d.unit || "", rotate: d.rotate || 10 });
  }
  return json(404, { error: "غير موجود" });
}

// ------------------------------------------------------------ بوابة المريض
// يبقى هاتف المريض محفوظًا (180 يومًا تتجدد مع كل فتح للبوابة)
const TOK = "rc_ptok";
const tok = () => { try { const t = JSON.parse(localStorage.getItem(TOK) || "null"); return t && t.exp > Date.now() ? t.tok : ""; } catch (e) { return ""; } };
const keep = (t, exp) => localStorage.setItem(TOK, JSON.stringify({ tok: t, exp }));
export function rememberCin() { try { sessionStorage.removeItem("rc_pcin"); localStorage.removeItem("rc_pcin"); } catch (e) { } }

// «مرحبًا»: يخبر الجهاز المناوب أن المريض فتح بوابته، فينشر بياناته ويجدّد المدة
let helloAt = 0, helloP = null;
function hello(force) {
  const t = tok();
  if (!t) return Promise.resolve({ status: 401 });
  if (!force && helloP && Date.now() - helloAt < 5 * 60000) return helloP;
  helloAt = Date.now();
  helloP = ask({ t: "hello", tok: t }).then(r => {
    if (r.status === 200 && r.exp) keep(t, r.exp);
    if (r.status === 401) localStorage.removeItem(TOK);
    if (r.status !== 200) helloAt = 0;
    return r;
  });
  return helloP;
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") helloAt = 0; });

async function me() {
  let t = tok();
  if (!t) return json(401, { error: "انتهت الجلسة. سجّل الدخول من جديد." });
  const h = hello();
  let s = await first("pub/p_" + t, 4000);
  if (!s || !s.exists() || Date.now() - (s.data().at || 0) > 40 * 60000) {
    const r = await h;
    if (r.status !== 200) return json(r.status, { error: r.error || "انتهت الجلسة. سجّل الدخول من جديد." });
    unwatch("pub/p_" + t); s = await first("pub/p_" + t);
  }
  if (!s || !s.exists()) return json(503, { error: OFF });
  return json(200, JSON.parse(s.data().d));
}

// موقع الهاتف لتسجيل الحضور (يتطلب إذن المريض)
function where() {
  return new Promise(res => {
    if (!navigator.geolocation) return res({ err: "هاتفك لا يدعم تحديد الموقع." });
    navigator.geolocation.getCurrentPosition(
      p => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }),
      e => res({ err: e.code === 1 ? "لتسجيل حضورك اسمح للبوابة بمعرفة موقع هاتفك (من إعدادات كروم ← إعدادات الموقع ← الموقع الجغرافي)." : "تعذر تحديد موقع هاتفك. شغّل الموقع (GPS) ثم أعد المحاولة." }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  });
}

export async function portal(url, opt) {
  const p = new URL(url, location.href).pathname.replace(/^.*\/api\/portal\//, "");
  const body = (() => { try { return JSON.parse((opt && opt.body) || "{}"); } catch (e) { return {}; } })();
  if (p === "login") {
    const r = await ask({ t: "login", phone: String(body.phone || "").slice(0, 30), key: String(body.key || "").slice(0, 120) });
    if (r.status !== 200) return json(r.status, { error: r.error });
    keep(r.tok, r.exp); helloAt = Date.now(); helloP = Promise.resolve({ status: 200 });
    return json(200, { ok: true });
  }
  if (p === "me") return me();
  if (p === "logout") {
    const t = tok(); localStorage.removeItem(TOK);
    if (t) { unwatch("pub/p_" + t); ask({ t: "logout", tok: t }, 5000); }
    return json(200, {});
  }
  if (["checkin", "rate", "devconfirm"].includes(p)) {
    const t = tok();
    if (!t) return json(401, { error: "انتهت الجلسة. سجّل الدخول من جديد." });
    let b = body;
    if (p === "checkin") { const g = await where(); if (g.err) return json(400, { error: g.err }); b = { geo: g }; }
    const r = await ask({ t: "act", p, tok: t, b: JSON.stringify(b).slice(0, 4000) });
    if (r.status !== 200) return json(r.status, { error: r.error });
    const s = await F.getDoc(F.doc(db, "pub", "p_" + t));
    return s.exists() ? json(200, JSON.parse(s.data().d)) : me();
  }
  return json(404, { error: "غير موجود" });
}

// مربع «بوابة المريض» على شاشة العرض: رمز QR ثابت يفتح البوابة (يُمسح مرة واحدة ويُحفظ على الهاتف)
let boxOn = null;
function cinBox(d) {
  const on = !!d.work && !d.stale;
  if (on === boxOn || typeof drawQR !== "function") return;
  boxOn = on;
  let b = document.getElementById("rccin");
  if (!on) { if (b) b.remove(); return; }
  if (!b) {
    b = document.createElement("div"); b.id = "rccin";
    b.style.cssText = "position:fixed;left:12px;bottom:44px;z-index:20;background:#fff;border:3px solid #0f7b7b;border-radius:14px;padding:8px 8px 4px;text-align:center;box-shadow:0 4px 18px #0003;font-weight:700;color:#0f7b7b;font-size:15px";
    document.body.appendChild(b);
  }
  b.innerHTML = '<div id="rccinq"></div><div>📲 بوابة المريض وتسجيل الحضور</div>';
  drawQR(document.getElementById("rccinq"), base + "portal.html", 150);
}

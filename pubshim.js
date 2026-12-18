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
const TOK = "rc_ptok", CIN = "rc_pcin";
const tok = () => { try { const t = JSON.parse(sessionStorage.getItem(TOK) || "null"); return t && t.exp > Date.now() ? t.tok : ""; } catch (e) { return ""; } };
export function rememberCin() {
  const c = new URL(location.href).searchParams.get("cin");
  if (c && c !== "1") sessionStorage.setItem(CIN, JSON.stringify({ c, at: Date.now() }));
}
const cin = () => { try { const x = JSON.parse(sessionStorage.getItem(CIN) || "null"); return x && Date.now() - x.at < 20 * 60000 ? x.c : ""; } catch (e) { return ""; } };

async function me() {
  const t = tok();
  if (!t) return json(401, { error: "انتهت الجلسة. سجّل الدخول من جديد." });
  const s = await first("pub/p_" + t);
  if (!s || !s.exists()) return json(401, { error: "انتهت الجلسة. سجّل الدخول من جديد." });
  return json(200, JSON.parse(s.data().d));
}

export async function portal(url, opt) {
  const p = new URL(url, location.href).pathname.replace(/^.*\/api\/portal\//, "");
  const body = (() => { try { return JSON.parse((opt && opt.body) || "{}"); } catch (e) { return {}; } })();
  if (p === "login") {
    const r = await ask({ t: "login", phone: String(body.phone || "").slice(0, 30), key: String(body.key || "").slice(0, 120) });
    if (r.status !== 200) return json(r.status, { error: r.error });
    sessionStorage.setItem(TOK, JSON.stringify({ tok: r.tok, exp: r.exp }));
    return json(200, { ok: true });
  }
  if (p === "me") return me();
  if (p === "logout") {
    const t = tok(); sessionStorage.removeItem(TOK);
    if (t) { unwatch("pub/p_" + t); ask({ t: "logout", tok: t }, 5000); }
    return json(200, {});
  }
  if (["checkin", "rate", "devconfirm"].includes(p)) {
    const t = tok();
    if (!t) return json(401, { error: "انتهت الجلسة. سجّل الدخول من جديد." });
    const r = await ask({ t: "act", p, tok: t, b: JSON.stringify(body).slice(0, 4000), cin: cin() });
    if (r.status !== 200) return json(r.status, { error: r.error });
    const s = await F.getDoc(F.doc(db, "pub", "p_" + t));
    return s.exists() ? json(200, JSON.parse(s.data().d)) : me();
  }
  return json(404, { error: "غير موجود" });
}

// ------------------------------------------------------------ رمز الحضور الذاتي المتغير
export async function cinCode(key, onCode) {
  watch("pub/d_" + key);
  const tick = () => { const s = live["pub/d_" + key].snap; if (s && s.exists()) { const d = JSON.parse(s.data().d); onCode(d.cin || "", d); } };
  setInterval(tick, 3000); await first("pub/d_" + key); tick();
}

// مربع «سجّل حضورك» على شاشة العرض: رمز QR يتغير كل 10 دقائق
let lastCin = null;
function cinBox(d) {
  const c = d.work && d.cin && !d.stale ? d.cin : "";
  if (c === lastCin || typeof drawQR !== "function") return;
  lastCin = c;
  let b = document.getElementById("rccin");
  if (!c) { if (b) b.remove(); return; }
  if (!b) {
    b = document.createElement("div"); b.id = "rccin";
    b.style.cssText = "position:fixed;left:12px;bottom:44px;z-index:20;background:#fff;border:3px solid #0f7b7b;border-radius:14px;padding:8px 8px 4px;text-align:center;box-shadow:0 4px 18px #0003;font-weight:700;color:#0f7b7b;font-size:15px";
    document.body.appendChild(b);
  }
  b.innerHTML = '<div id="rccinq"></div><div>📲 سجّل حضورك: امسح الرمز</div>';
  drawQR(document.getElementById("rccinq"), base + "portal.html?cin=" + c, 150);
}

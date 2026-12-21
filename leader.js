// «الجهاز المناوب»: أحد أجهزة الموظفين المفتوحة (يُختار تلقائيًا) ينشر بيانات شاشة العرض وبوابة المريض،
// ويعالج طلبات المرضى (الدخول، الحضور الذاتي، التقييم) بنفس منطق الخادم الأصلي.
import * as F from "./vendor/firebase.js";
import * as E from "./engine.js";

const db = E.db;
const leaseRef = F.doc(db, "meta", "lease");
const LEASE = 150000, DAY = 86400000, SESS_DAYS = 180, ACTIVE = 30 * 60000;
const rand = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 56]).join("");
let leader = false, unsubs = [], timers = [], dispKey = null, lastDisp = "", pubT = null;
const sess = new Map(), lastP = new Map(), busy = new Set(), seen = new Map();   // seen: آخر مرة فتح فيها المريض بوابته
// الربط مع «دوامي»: لقطته في xsync/hr يكتبها جهاز الموارد البشرية المناوب، وإشعارات العودة تُكتب في xsync/rehab
const xHr = F.doc(db, "xsync", "hr"), xRe = F.doc(db, "xsync", "rehab");
const pendRet = new Map();
let hrOnSent = null, hrT = null;

// المسافة بالأمتار بين نقطتين
function dist(a, b) {
  const R = 6371000, r = x => x * Math.PI / 180, dLa = r(b.lat - a.lat), dLo = r(b.lng - a.lng);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// هل الهاتف داخل نطاق المركز؟ يُرجع نص الخطأ أو "" إن كان داخل النطاق
async function geoWhy(b) {
  let g = ""; try { g = await E.run(B => B.geo_get()); } catch (e) { }
  if (!g) return "لم يحدّد المركز موقعه بعد لتسجيل الحضور الذاتي. راجع الاستقبال.";
  g = JSON.parse(g);
  let p = null; try { p = JSON.parse(b || "{}").geo; } catch (e) { }
  if (!p || typeof p.lat !== "number" || typeof p.lng !== "number") return "اسمح للبوابة بمعرفة موقع هاتفك لتسجيل حضورك.";
  const acc = Math.max(0, +p.acc || 0);
  if (acc > 500) return "موقع هاتفك غير دقيق الآن. شغّل «الموقع الدقيق» في الهاتف ثم أعد المحاولة.";
  if (dist(g, p) > g.r + Math.min(acc, 100)) return "يبدو أنك خارج المركز. سجّل حضورك عند وصولك إلى المركز.";
  return "";
}

async function tryLease() {
  const me = E.auth.currentUser && E.auth.currentUser.uid;
  if (!me || document.hidden) return setLeader(false);
  try {
    const ok = await F.runTransaction(db, async tx => {
      const s = await tx.get(leaseRef), d = s.exists() ? s.data() : null, now = Date.now();
      if (!d || d.by === me || d.until < now) { tx.set(leaseRef, { by: me, until: now + LEASE }); return true; }
      return false;
    });
    setLeader(ok);
  } catch (e) { setLeader(false); }
}

function setLeader(on) {
  if (on === leader) return;
  leader = on;
  if (!on) { unsubs.forEach(u => u()); unsubs = []; timers.forEach(clearInterval); timers = []; return; }
  unsubs.push(F.onSnapshot(F.collection(db, "psess"), s => { sess.clear(); s.docs.forEach(d => sess.set(d.id, d.data())); }));
  unsubs.push(F.onSnapshot(F.collection(db, "inbox"), s => s.docs.forEach(d => { const x = d.data(); if (!x.res && !busy.has(d.id)) { busy.add(d.id); handle(d.ref, x).finally(() => busy.delete(d.id)); } })));
  timers.push(setInterval(publish, 20000), setInterval(cleanup, 5 * 60000));
  publish();
  unsubs.push(F.onSnapshot(xHr, async s => { try { await hrFeedDoc(s); await hrCycle(); } catch (e) { console.warn("hrsync", e); } }, e => console.warn("xsync", e)));
  timers.push(setInterval(hrCycle, 120000));
}

// ------------------------------------------------------------ الربط مع «دوامي»
async function hrFeedDoc(s) {
  const j = s && s.exists() ? new TextDecoder().decode(await E.gz(s.data().z.toUint8Array(), "d")) : "";
  await E.run(B => B.hr_feed(j));
}
// لجهاز المدير قبل «اختبار الاتصال» و«مزامنة الآن»: يطلب من دوامي لقطة جديدة ويقرأ آخر لقطة متاحة
export async function hrFeed() {
  const req = Date.now();
  await F.setDoc(xRe, { req }, { merge: true }).catch(e => console.warn("xsync", e));
  // ننتظر حتى 10 ثوانٍ ردّ جهاز دوامي المفتوح، وإلا نستعمل آخر لقطة متاحة
  const s = await new Promise(res => {
    let last = null, done = false, u = null;
    const fin = x => { if (done) return; done = true; clearTimeout(t); if (u) u(); res(x); };
    const t = setTimeout(() => fin(last), 10000);
    u = F.onSnapshot(xHr, x => { last = x; if (x.exists() && (x.data().rq || 0) >= req) fin(x); }, () => fin(last));
    if (done) u();
  });
  await hrFeedDoc(s);
}
async function hrCycle() {
  if (!leader) return;
  try { queueRets(JSON.parse(await E.run(B => B.hr_sync()))); await hrAfter(); }
  catch (e) { console.warn("hrsync", e); }
}
function queueRets(a) { for (const x of a || []) pendRet.set(String(x.leaveId), { at: String(x.at || ""), by: String(x.by || "") }); }
// يرسل إلى دوامي حالة التفعيل وإشعارات العودة المعلّقة (تُحفظ آخر 7 أيام فقط)
export async function hrAfter() {
  queueRets(JSON.parse(await E.run(B => B.hr_out())));
  const on = await E.run(B => B.hr_on());
  if (on === hrOnSent && !pendRet.size) return;
  const g = await F.getDoc(xRe), d = g.exists() ? g.data() : {}, r = { ...(d.r || {}) };
  for (const [k, v] of pendRet) r[k] = v;
  const lo = new Date(Date.now() - 7 * DAY).toISOString().slice(0, 10);
  for (const k of Object.keys(r)) if (String(r[k].at || "").slice(0, 10) < lo) delete r[k];
  await F.setDoc(xRe, { ...d, on, r, upd: Date.now() });
  pendRet.clear(); hrOnSent = on;
}

async function publish() {
  if (!leader) return;
  try {
    const r = JSON.parse(await E.run(B => B.display_pub()));
    const { time, ...cmp } = r.data, s = JSON.stringify(cmp);
    if (r.key !== dispKey || s !== lastDisp) {
      await F.setDoc(F.doc(db, "pub", "d_" + r.key), { d: JSON.stringify(r.data), at: Date.now() });
      if (dispKey && dispKey !== r.key) F.deleteDoc(F.doc(db, "pub", "d_" + dispKey)).catch(() => {});
      dispKey = r.key; lastDisp = s;
    }
  } catch (e) { console.warn("display", e); }
  const now = Date.now();
  for (const tok of [...sess.keys()]) if (now - (seen.get(tok) || 0) < ACTIVE) await pubPortal(tok).catch(e => console.warn("portal", e));
}

async function pubPortal(tok, force) {
  const s = sess.get(tok);
  if (!s) return;
  if (s.exp < Date.now()) { await endSess(tok); return; }
  const d = await E.run(B => B.portal_data(s.pid));
  if (force || lastP.get(tok) !== d) {
    await F.setDoc(F.doc(db, "pub", "p_" + tok), { d, exp: s.exp, at: Date.now() });
    lastP.set(tok, d);
  }
}

async function endSess(tok) {
  sess.delete(tok); lastP.delete(tok); seen.delete(tok);
  await F.deleteDoc(F.doc(db, "psess", tok)).catch(() => {});
  await F.deleteDoc(F.doc(db, "pub", "p_" + tok)).catch(() => {});
}

const ACTS = { checkin: "/api/portal/checkin", rate: "/api/portal/rate", devconfirm: "/api/portal/devconfirm" };
async function handle(ref, d) {
  let res;
  try {
    if (d.t === "login") {
      const r = JSON.parse(await E.run(B => B.portal_login(String(d.phone || "").slice(0, 30), String(d.key || "").slice(0, 120))));
      if (r.status === 200) {
        const tok = rand(28), exp = Date.now() + SESS_DAYS * DAY;
        await F.setDoc(F.doc(db, "psess", tok), { pid: r.pid, exp });
        sess.set(tok, { pid: r.pid, exp }); seen.set(tok, Date.now());
        await pubPortal(tok, true);
        res = { status: 200, tok, exp };
      } else res = { status: r.status, error: r.error };
    } else {
      let s = sess.get(d.tok);
      if (!s && d.tok) { const g = await F.getDoc(F.doc(db, "psess", String(d.tok))); if (g.exists()) { s = g.data(); sess.set(d.tok, s); } }
      if (!s || s.exp < Date.now()) res = { status: 401, error: "انتهت الجلسة. سجّل الدخول من جديد." };
      else if (d.t === "logout") { await endSess(d.tok); res = { status: 200 }; }
      else if (d.t === "hello") {
        // فتح المريض بوابته: تُجدَّد مدة حفظ الهاتف (مرة يوميًا على الأكثر) وتُنشر بياناته فورًا
        seen.set(d.tok, Date.now());
        if (s.exp < Date.now() + (SESS_DAYS - 1) * DAY) { s = { pid: s.pid, exp: Date.now() + SESS_DAYS * DAY }; await F.setDoc(F.doc(db, "psess", d.tok), s); sess.set(d.tok, s); }
        await pubPortal(d.tok, true);
        res = { status: 200, exp: s.exp };
      }
      else if (!ACTS[d.p]) res = { status: 404, error: "غير موجود" };
      else {
        seen.set(d.tok, Date.now());
        const why = d.p === "checkin" ? await geoWhy(d.b) : "", ok = d.p === "checkin" && !why;
        if (d.p === "checkin" && why) res = { status: 400, error: why };
        else {
          const r = JSON.parse(await E.run(B => B.portal_act(s.pid, ACTS[d.p], d.p === "checkin" ? "{}" : String(d.b || "{}").slice(0, 4000), !!ok)));
          let body = {}; try { body = JSON.parse(r.body || "{}"); } catch (e) { }
          res = r.status === 200 ? { status: 200 } : { status: r.status, error: body.error || "تعذر تنفيذ الطلب." };
          await pubPortal(d.tok, true);
        }
      }
    }
  } catch (e) { console.warn("inbox", e); res = { status: 500, error: "تعذر تنفيذ الطلب، أعد المحاولة." }; }
  await F.updateDoc(ref, { res, done: Date.now() }).catch(() => {});
}

async function cleanup() {
  if (!leader) return;
  const now = Date.now();
  const ib = await F.getDocs(F.collection(db, "inbox")).catch(() => null);
  if (ib) for (const d of ib.docs) { const x = d.data(); if ((x.done && now - x.done > 120000) || now - (x.at || 0) > 3600000) await F.deleteDoc(d.ref).catch(() => {}); }
  const pr = await F.getDocs(F.collection(db, "pair")).catch(() => null);
  if (pr) for (const d of pr.docs) if (now - (d.data().at || 0) > 20 * 60000) await F.deleteDoc(d.ref).catch(() => {});
  for (const [tok, s] of sess) if (s.exp < now) await endSess(tok);
  // بيانات المريض المنشورة تُحذف بعد 30 دقيقة من إغلاق بوابته، وتُنشر من جديد عند فتحها
  for (const tok of [...lastP.keys()]) if (now - (seen.get(tok) || 0) > ACTIVE) { lastP.delete(tok); await F.deleteDoc(F.doc(db, "pub", "p_" + tok)).catch(() => {}); }
}

export function start() {
  E.onChange(() => { if (leader) { clearTimeout(pubT); pubT = setTimeout(publish, 2500); clearTimeout(hrT); hrT = setTimeout(hrCycle, 5000); } });
  tryLease();
  setInterval(tryLease, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tryLease(); });
}

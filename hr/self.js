// الخدمة الذاتية (موظف / مسؤول وحدة): لا تُنزَّل قاعدة البيانات على الجهاز.
// يقرأ الموظف بياناته فقط من hr_pub/<معرّفه> (ينشرها الجهاز المناوب بنفس منطق الخادم الأصلي)،
// وتُرسل طلباته (طلب إجازة، سحبه، الإجابة عن استفسار البصمة) إلى hr_inbox فيعالجها الجهاز المناوب.
import * as F from "../vendor/firebase.js";
import * as E from "./engine.js";

const db = E.db, C = E.C, err = E.err;
let ME = null, DATA = null, STAMP = "", MEM = null, unsub = null;
// «دوامي الهجين»: حاسوب المركز هو الأصل وينشر البيانات. إن كان مطفأً (بعد الدوام) تُحفظ الطلبات هنا
// وتُعالج عند تشغيله، ويستطيع المسؤول المباشر الموافقة عليها ليلاً.
let HYB = null, QMINE = [], QSUP = [], QV = 0;
const LIVE_MS = 6 * 60000;
const live = () => !HYB || Date.now() - (HYB.live || 0) < LIVE_MS;
export const hybrid = () => HYB;
async function readMode() {
  try { const s = await F.getDoc(F.doc(db, C("meta"), "mode")); HYB = s.exists() && s.data().hybrid ? s.data() : null; } catch (e) { HYB = null; }
  note();
}
const myAu = () => E.auth.currentUser && E.auth.currentUser.uid;
const fmtT = ms => { if (!ms) return "—"; const d = new Date(ms), t = new Date(); const hm = d.toLocaleTimeString("ar-IQ-u-nu-latn", { hour: "numeric", minute: "2-digit" }); return (d.toDateString() === t.toDateString() ? "اليوم " : d.toLocaleDateString("en-GB") + " ") + hm; };
function note() {
  let n = document.getElementById("hyb-note");
  document.body.classList.toggle("hyb-off", !!HYB && !live());
  if (!HYB || live()) { if (n) n.remove(); return; }
  if (!n) { n = document.createElement("div"); n.id = "hyb-note"; n.className = "hyb-note"; document.body.appendChild(n); }
  const hd = document.querySelector(".main > :first-child"); n.style.top = ((hd && hd.getBoundingClientRect().bottom) || 64) + 8 + "px";
  n.innerHTML = `<span class="dot"></span><span>نظام المركز مطفأ الآن. آخر تحديث لبياناتك: <b>${fmtT(HYB.pubAt || HYB.live)}</b>. طلباتك تُحفظ وتُعالج عند تشغيله.</span>`;
}
// الطلبات المحفوظة بانتظار حاسوب المركز (طلباتي، وطلبات موظفيّ التي تنتظر موافقتي)
function watchQueue() {
  const au = myAu(); if (!au) return;
  const ib = F.collection(db, C("inbox"));
  F.onSnapshot(F.query(ib, F.where("by", "==", au)), s => { QMINE = s.docs.filter(d => !d.data().claim && !d.data().res).map(d => ({ id: d.id, ...d.data() })); QV++; }, e => console.warn("q", e));
  F.onSnapshot(F.query(ib, F.where("sup", "array-contains", au)), s => { QSUP = s.docs.filter(d => !d.data().claim && !d.data().res).map(d => ({ id: d.id, ...d.data() })); QV++; }, e => console.warn("qs", e));
}
const qLeave = (d, mine) => {
  let b = {}; try { b = JSON.parse(d.b || "{}"); } catch (e) { }
  const ns = d.ns;
  return { ...b, id: "q_" + d.id, _q: d.id, _nm: d.nm || "", empId: b.empId || (mine ? ME.empId : ""), status: b.status || "pending_paper", history: b.history || [],
    sup: { status: ns ? (ns.ok ? "approved" : "rejected") : "pending", empId: mine ? "" : ME.empId, ...(ns ? { by: ns.by === myAu() ? ME.name : "", note: ns.note || "", night: true, at: new Date(ns.at - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace("T", " ") } : {}) } };
};
function merged() {
  const d = JSON.parse(JSON.stringify(DATA));
  if (!HYB) return d;
  const qs = [...QMINE.filter(x => x.p === "/api/c/leaves" && x.m === "POST").map(x => qLeave(x, true)),
              ...QSUP.filter(x => x.p === "/api/c/leaves" && x.m === "POST" && x.by !== myAu()).map(x => qLeave(x, false))];
  d.leaves = [...(d.leaves || []), ...qs];
  // جرس المسؤول المباشر: الطلبات المحفوظة بانتظار موافقته (والحاسوب مطفأ)
  const qn = QSUP.filter(x => x.p === "/api/c/leaves" && !x.ns && x.by !== myAu()).map(x => ({ id: "qn_" + x.id, uid: ME.id, title: "طلب إجازة جديد بانتظار موافقتك: " + (x.nm || ""), text: "قُدّم بعد الدوام", kind: "sup", ref: "q_" + x.id, at: new Date(x.at - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace("T", " "), read: false }));
  if (qn.length) d.notifs = [...qn, ...(d.notifs || [])];
  for (const l of qs) if (l.empId && !(d.employees || []).some(e => e.id === l.empId)) (d.employees = d.employees || []).push({ id: l.empId, name: l._nm, status: "مستمر" });
  return d;
}

export const me = () => ME;

async function decode(d) {
  const z = d.z.toUint8Array();
  return JSON.parse(new TextDecoder().decode(await E.gz(z, "d")));
}

// يرسل طلبًا إلى الجهاز المناوب وينتظر نتيجته
export async function send(m, p, b, noWait) {
  const ref = F.doc(F.collection(db, C("inbox")));
  const q = !!HYB && !live();
  const doc = { by: E.auth.currentUser.uid, t: "api", m, p, b: JSON.stringify(b || {}), at: Date.now() };
  if (HYB) { if (q) doc.q = true; if (ME && ME.supAu && ME.supAu.length && p === "/api/c/leaves") { doc.sup = ME.supAu.slice(0, 5); doc.nm = String(ME.name || "").slice(0, 120); } }
  await F.setDoc(ref, doc);
  if (q) return { status: 200, queued: true, id: ref.id };
  if (noWait) return null;
  return new Promise((res, rej) => {
    let done = false, phase = 0;
    const fin = (f, v) => { if (done) return; done = true; un(); clearTimeout(tm); f(v); F.deleteDoc(ref).catch(() => { }); };
    const un = F.onSnapshot(ref, s => { const x = s.data(); if (x && x.res) fin(res, x.res); }, e => fin(rej, err("تعذّر الاتصال بالخادم", 503)));
    let tm;
    const wait = () => tm = setTimeout(async () => {
      if (done) return;
      // لم يُستلم الطلب: يُسحب إن لم يبدأ أحد بمعالجته (فلا يتكرر عند إعادة المحاولة)
      let claimed = false;
      try {
        claimed = HYB ? !!(await F.getDoc(ref)).data()?.claim : await F.runTransaction(db, async tx => { const s = await tx.get(ref); if (!s.exists()) return false; if (s.data().claim) return true; tx.delete(ref); return false; });
      } catch (e) { claimed = true; }
      if (claimed && phase++ < 3) return wait();
      if (!done && HYB) {   // الحاسوب انطفأ للتو: يبقى الطلب محفوظاً ويُعالج عند تشغيله
        done = true; un(); HYB.live = 0; note(); res({ status: 200, queued: true, id: ref.id }); return;
      }
      if (!done) { done = true; un(); rej(err(claimed ? "تأخر تنفيذ الطلب؛ حدّث الصفحة بعد قليل للتأكد منه." : "لا يوجد الآن جهاز للموارد البشرية متصل لاستلام طلبك. أعد المحاولة بعد قليل أو راجع الشعبة.", 503)); }
    }, phase ? 20000 : 25000);
    wait();
  });
}

export async function start(m, fresh, busy) {
  MEM = m;
  busy("جارٍ تحميل بياناتك…");
  const ref = F.doc(db, C("pub"), m.uid);
  await readMode();
  setInterval(readMode, 3 * 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) readMode(); });
  if (HYB) { watchQueue(); if (fresh) send("POST", "/api/_login", {}, true).catch(() => { }); }
  else send("POST", "/api/_hello", { fresh: !!fresh }, true).catch(() => { });
  // تجديد الحضور حتى يبقى الجهاز المناوب ينشر بيانات هذا الموظف (فتصله الإشعارات والتطبيق مفتوح أو في الخلفية)
  let lastHello = Date.now();
  const hello = () => { lastHello = Date.now(); send("POST", "/api/_hello", {}, true).catch(() => { }); };
  if (!HYB) {
    setInterval(hello, 20 * 60000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - lastHello > 5 * 60000) hello(); });
  }
  await new Promise((res, rej) => {
    let first = true;
    const tm = setTimeout(() => { if (first) { first = false; rej(err("بياناتك غير جاهزة بعد، لأن جهاز الموارد البشرية غير متصل الآن. أعد المحاولة بعد قليل.", 503)); } }, 30000);
    unsub = F.onSnapshot(ref, async s => {
      if (!s.exists()) return;
      const d = s.data();
      try {
        const v = await decode(d);
        if (localStorage.getItem("hr_pwok_" + m.uid) && v.me) v.me.mustChange = false;   // غيّرها والحاسوب مطفأ: لا تُطلب مرة أخرى
        ME = v.me; DATA = v.data; STAMP = String(d.h || d.at); if (HYB) { HYB.pubAt = d.at; note(); }
        if (first) { first = false; clearTimeout(tm); res(); }
      } catch (e) { console.warn(e); }
    }, e => { if (first) { first = false; clearTimeout(tm); rej(err(String(e.code || "").includes("permission") ? "هذا الحساب غير فعّال. راجع مدير الموارد البشرية." : "تعذّر الاتصال بالخادم", String(e.code || "").includes("permission") ? 403 : 503)); } });
  });
  if (!ME) throw err("الحساب غير موجود في النظام أو موقوف.", 403);
  return ME;
}

export async function api(m, p, b) {
  if (p === "/api/data") return merged();
  if (p === "/api/stamp") return { stamp: STAMP + "|" + QV };
  if (HYB && b && String(b.id || "").startsWith("q_")) {   // طلب محفوظ بانتظار حاسوب المركز
    const qid = String(b.id).slice(2), ref = F.doc(db, C("inbox"), qid);
    if (p === "/api/leave/sup") {
      if (!b.ok && !String(b.note || "").trim()) throw err("اكتب سبب الرفض");
      try { await F.updateDoc(ref, { ns: { by: myAu(), ok: !!b.ok, at: Date.now(), note: String(b.note || "").slice(0, 500) } }); }
      catch (e) { throw err("عولج هذا الطلب للتو في نظام المركز؛ حدّث الصفحة.", 409); }
      return { ok: true };
    }
    if (p === "/api/c/leaves" && b.status === "cancelled") {
      try { await F.deleteDoc(ref); } catch (e) { throw err("عولج هذا الطلب للتو في نظام المركز؛ حدّث الصفحة.", 409); }
      return { ...b, status: "cancelled" };
    }
    throw err("هذا الطلب بانتظار تشغيل نظام المركز، ولا يُعدَّل قبل معالجته.", 409);
  }
  if (p === "/api/password" && m === "POST") {
    const nw = String((b || {}).new || "");
    if (nw.length < 6) throw err("كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل");
    await E.changePassword(String((b || {}).old || ""), nw);
    send("POST", "/api/_pwdone", {}, true).catch(() => { });
    if (HYB) localStorage.setItem("hr_pwok_" + MEM.uid, "1");
    if (ME) ME.mustChange = false;
    return { ok: true };
  }
  if (m === "GET") throw err("غير مسموح", 403);
  const r = await send(m, p, b);
  if (r && r.queued) {   // حُفظ ويُعالج عند تشغيل حاسوب المركز
    if (p === "/api/notifs/read") { (DATA.notifs || []).forEach(n => { if (!b || !b.ids || b.ids.includes(n.id)) n.read = true; }); return { ok: true }; }
    if (p === "/api/c/leaves") { if (typeof toast === "function") setTimeout(() => toast("حُفظ طلبك، ويُعالج عند تشغيل نظام المركز صباحاً."), 400);
      return qLeave({ id: r.id, b: JSON.stringify(b || {}), nm: ME.name }, true); }
    if (typeof toast === "function") setTimeout(() => toast("حُفظ، ويُنفَّذ عند تشغيل نظام المركز."), 400);
    return { ...(b || {}), ok: true, queued: true };
  }
  let d = null;
  try { d = r.body ? JSON.parse(r.body) : null; } catch (e) { }
  if (r.status < 200 || r.status >= 300) throw err((d && d.error) || r.error || "تعذّر تنفيذ الطلب", r.status);
  return d;
}

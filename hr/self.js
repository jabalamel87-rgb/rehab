// الخدمة الذاتية (موظف / مسؤول وحدة): لا تُنزَّل قاعدة البيانات على الجهاز.
// يقرأ الموظف بياناته فقط من hr_pub/<معرّفه> (ينشرها الجهاز المناوب بنفس منطق الخادم الأصلي)،
// وتُرسل طلباته (طلب إجازة، سحبه، الإجابة عن استفسار البصمة) إلى hr_inbox فيعالجها الجهاز المناوب.
import * as F from "../vendor/firebase.js";
import * as E from "./engine.js";

const db = E.db, C = E.C, err = E.err;
let ME = null, DATA = null, STAMP = "", MEM = null, unsub = null;

export const me = () => ME;

async function decode(d) {
  const z = d.z.toUint8Array();
  return JSON.parse(new TextDecoder().decode(await E.gz(z, "d")));
}

// يرسل طلبًا إلى الجهاز المناوب وينتظر نتيجته
export async function send(m, p, b, noWait) {
  const ref = F.doc(F.collection(db, C("inbox")));
  await F.setDoc(ref, { by: E.auth.currentUser.uid, t: "api", m, p, b: JSON.stringify(b || {}), at: Date.now() });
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
        claimed = await F.runTransaction(db, async tx => { const s = await tx.get(ref); if (!s.exists()) return false; if (s.data().claim) return true; tx.delete(ref); return false; });
      } catch (e) { claimed = true; }
      if (claimed && phase++ < 3) return wait();
      if (!done) { done = true; un(); rej(err(claimed ? "تأخر تنفيذ الطلب؛ حدّث الصفحة بعد قليل للتأكد منه." : "لا يوجد الآن جهاز للموارد البشرية متصل لاستلام طلبك. أعد المحاولة بعد قليل أو راجع الشعبة.", 503)); }
    }, phase ? 20000 : 25000);
    wait();
  });
}

export async function start(m, fresh, busy) {
  MEM = m;
  busy("جارٍ تحميل بياناتك…");
  const ref = F.doc(db, C("pub"), m.uid);
  send("POST", "/api/_hello", { fresh: !!fresh }, true).catch(() => { });
  // تجديد الحضور حتى يبقى الجهاز المناوب ينشر بيانات هذا الموظف (فتصله الإشعارات والتطبيق مفتوح أو في الخلفية)
  let lastHello = Date.now();
  const hello = () => { lastHello = Date.now(); send("POST", "/api/_hello", {}, true).catch(() => { }); };
  setInterval(hello, 20 * 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - lastHello > 5 * 60000) hello(); });
  await new Promise((res, rej) => {
    let first = true;
    const tm = setTimeout(() => { if (first) { first = false; rej(err("بياناتك غير جاهزة بعد، لأن جهاز الموارد البشرية غير متصل الآن. أعد المحاولة بعد قليل.", 503)); } }, 30000);
    unsub = F.onSnapshot(ref, async s => {
      if (!s.exists()) return;
      const d = s.data();
      try {
        const v = await decode(d);
        ME = v.me; DATA = v.data; STAMP = String(d.h || d.at);
        if (first) { first = false; clearTimeout(tm); res(); }
      } catch (e) { console.warn(e); }
    }, e => { if (first) { first = false; clearTimeout(tm); rej(err(String(e.code || "").includes("permission") ? "هذا الحساب غير فعّال. راجع مدير الموارد البشرية." : "تعذّر الاتصال بالخادم", String(e.code || "").includes("permission") ? 403 : 503)); } });
  });
  if (!ME) throw err("الحساب غير موجود في النظام أو موقوف.", 403);
  return ME;
}

export async function api(m, p, b) {
  if (p === "/api/data") return JSON.parse(JSON.stringify(DATA));
  if (p === "/api/stamp") return { stamp: STAMP };
  if (p === "/api/password" && m === "POST") {
    const nw = String((b || {}).new || "");
    if (nw.length < 6) throw err("كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل");
    await E.changePassword(String((b || {}).old || ""), nw);
    send("POST", "/api/_pwdone", {}, true).catch(() => { });
    if (ME) ME.mustChange = false;
    return { ok: true };
  }
  if (m === "GET") throw err("غير مسموح", 403);
  const r = await send(m, p, b);
  let d = null;
  try { d = r.body ? JSON.parse(r.body) : null; } catch (e) { }
  if (r.status < 200 || r.status >= 300) throw err((d && d.error) || r.error || "تعذّر تنفيذ الطلب", r.status);
  return d;
}

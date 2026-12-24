// واجهة نظام دوامي مع المحرّك (بدل الاتصال بخادم المركز). تحافظ على نفس طلبات /api/... التي يرسلها app.js.
//  - أدوار الموارد البشرية (مدير / موظف موارد / مدير المركز): نسخة كاملة من البيانات على الجهاز (engine.js).
//  - الموظف ومسؤول الوحدة: يرون بياناتهم فقط كما ينشرها «الجهاز المناوب»، وطلباتهم تُرسل إليه (self.js).
import * as E from "./engine.js";
import * as L from "./leader.js";
import * as Self from "./self.js";

const err = E.err;
const IDLE_MIN = 20;                          // خروج تلقائي بعد 20 دقيقة دون استخدام…
const IDLE_ROLES = ["admin", "manager"];      // …لمدير النظام ومدير المركز فقط؛ باقي الموظفين يبقى دخولهم محفوظًا
const LASTK = "hr_last", ROLEK = "hr_role";
const idleOut = () => IDLE_ROLES.includes(localStorage.getItem(ROLEK)) && Date.now() - +(localStorage.getItem(LASTK) || 0) > IDLE_MIN * 60000;
let MODE = null, ME = null;

// ------------------------------------------------------------ شاشة التحميل
function overlay(html) {
  let o = document.getElementById("hr-ov");
  if (!o) { o = document.createElement("div"); o.id = "hr-ov"; document.body.appendChild(o); }
  o.innerHTML = `<div class="hr-card"><div class="logos"><img src="assets/logo.png" alt=""><img src="assets/moh-logo.png" alt=""></div><h1>مركز الإمام الحسين (ع) للتأهيل الطبي والأطراف الصناعية</h1><div class="sub">نظام إدارة الموارد البشرية</div>${html}</div>`;
  return o;
}
function busy(t) { overlay(`<div id="hr-boot-msg" class="hr-msg">${t || "جارٍ التحميل…"}</div><div class="hr-bar"><div></div></div>`); }
function unbusy() { const o = document.getElementById("hr-ov"); if (o) o.remove(); }
function fatal(m) { overlay(`<p class="hr-msg" style="color:#b3261e">${m}</p><div style="text-align:center"><button class="btn" onclick="location.reload()">إعادة المحاولة</button></div>`); }

function setup() {
  return new Promise(() => {
    const o = overlay(`<h3 style="margin:18px 0 6px">إعداد النظام لأول مرة</h3>
      <p class="hint" style="line-height:1.8">سيُنشأ حساب المدير <b dir="ltr">admin</b>. اختر كلمة مروره (8 أحرف على الأقل) واحفظها جيدًا.</p>
      <label>كلمة مرور المدير</label><input id="s_p" type="password" dir="ltr" autocomplete="new-password">
      <label>تأكيدها</label><input id="s_c" type="password" dir="ltr" autocomplete="new-password">
      <label>نقل بيانات النظام الحالي (اختياري)</label><input id="s_f" type="file" accept=".db,.sqlite,application/octet-stream">
      <p class="hint" style="line-height:1.7">اختر ملف <b dir="ltr">hr.db</b> من مجلد <b dir="ltr">data</b> في حاسوب المركز (بعد إيقاف دوامي)، أو نسخة احتياطية منه من مجلد backups. اتركه فارغًا للبدء بالبيانات التجريبية.</p>
      <div style="text-align:center;margin-top:12px"><button class="btn" id="s_go">إعداد النظام</button></div><div id="hr-boot-msg" class="hr-msg" style="color:#b3261e"></div>`);
    const q = s => o.querySelector(s);
    q("#s_go").onclick = async () => {
      const p = q("#s_p").value;
      if (p.length < 8) { q("#hr-boot-msg").textContent = "كلمة المرور 8 أحرف على الأقل."; return; }
      if (p !== q("#s_c").value) { q("#hr-boot-msg").textContent = "التأكيد غير مطابق."; return; }
      q("#s_go").disabled = true;
      try { await E.bootstrap(p, q("#s_f").files[0] || null, t => { q("#hr-boot-msg").textContent = t; }); location.reload(); }
      catch (e) { console.error(e); q("#hr-boot-msg").textContent = "تعذّر الإعداد: " + (e.message || e.code); q("#s_go").disabled = false; }
    };
  });
}

// ------------------------------------------------------------ الدخول وتشغيل الوضع المناسب للدور
async function enter(user, fresh) {
  const m = await E.memberOf(user);
  if (!m || !m.active) { await E.signOutAll(); throw err("هذا الحساب غير فعّال. راجع مدير الموارد البشرية.", 403); }
  busy();
  try {
    if (E.FULL.includes(m.role)) {
      await E.start(m);
      const r = await E.request(fresh ? "POST" : "GET", fresh ? "/api/_login" : "/api/me", fresh ? {} : undefined);
      const u = JSON.parse(r.body || "{}").user;
      if (!u) throw err("الحساب غير موجود في النظام أو موقوف.", 403);
      ME = u; MODE = "full";
      L.start();
    } else {
      E.setMember(m);
      ME = await Self.start(m, fresh, busy);
      MODE = "self";
    }
  } catch (e) {
    unbusy();
    if (e.status === 403 || e.status === 401) await E.signOutAll();
    throw e;
  }
  unbusy();
  localStorage.setItem(LASTK, String(Date.now()));
  localStorage.setItem(ROLEK, ME.role || "");
  idleWatch();
  return ME;
}

let watching = false;
function idleWatch() {
  if (watching || !IDLE_MIN) return; watching = true;
  const touch = () => localStorage.setItem(LASTK, String(Date.now()));
  let t = 0;
  ["pointerdown", "keydown", "touchstart", "wheel"].forEach(ev => addEventListener(ev, () => { const n = Date.now(); if (n - t > 15000) { t = n; touch(); } }, { passive: true, capture: true }));
  setInterval(() => { if (idleOut()) logout(); }, 30000);
}
async function logout() {
  try { if (MODE === "full") await E.request("POST", "/api/_logout", {}); else if (MODE === "self") Self.send("POST", "/api/_logout", {}, true); } catch (e) { }
  MODE = null; ME = null;
  localStorage.removeItem(LASTK); localStorage.removeItem(ROLEK);
  await E.signOutAll();
  setTimeout(() => location.replace(location.pathname), 30);
}

// ------------------------------------------------------------ طلبات النظام
const out = r => {
  let d = null;
  try { d = r.body ? JSON.parse(r.body) : null; } catch (e) { }
  if (r.status < 200 || r.status >= 300) throw err((d && d.error) || "حدث خطأ في الاتصال بالخادم", r.status);
  return d;
};
const bin = b => (b && b.toJs ? b.toJs() : b);
const download = (bytes, name, type) => {
  const url = URL.createObjectURL(new Blob([bytes], { type: type || "application/octet-stream" }));
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
};
const stampName = () => { const d = new Date(), p = n => String(n).padStart(2, "0"); return `hr-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}-manual.db`; };

async function fullApi(m, p, b) {
  if (p === "/api/password" && m === "POST") {
    const nw = String((b || {}).new || "");
    if (nw.length < 6) throw err("كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل");
    await E.changePassword(String((b || {}).old || ""), nw);
    return out(await E.request("POST", "/api/_pwdone", {}));
  }
  if (p === "/api/backups") return [];
  if ((p === "/api/backup/now" && m === "POST") || p === "/api/backup/download") {
    if (ME.role !== "admin") throw err("غير مسموح", 403);
    const name = stampName();
    download(bin(await E.read(B => B.backup_bytes())), name);
    return { name };
  }
  if (p === "/api/system/reset" && m === "POST") {   // تصفير النظام: تُعطَّل حسابات الدخول المحذوفة في Firebase أيضاً
    if (ME.role !== "admin") throw err("غير مسموح", 403);
    const gone = E.users().filter(u => u.role !== "admin");
    const d = out(await E.request(m, p, b));
    for (const u of gone) await E.unlinkLogin(u).catch(e => console.warn("unlink", e));
    return d;
  }
  if (p === "/api/archive/upload" && m === "POST") {
    const { r, bytes } = await E.run(B => {
      const r = JSON.parse(B.call("POST", p, JSON.stringify(b || {}), ME.id));
      let bytes = null;
      if (r.status === 200) { const t = B.arch_take(JSON.parse(r.body).file); bytes = t ? bin(t) : null; }
      return { r, bytes };
    });
    const a = out(r);
    try { if (!bytes) throw new Error("no file"); await E.putFile(a.id, bytes); }
    catch (e) { await E.request("POST", `/api/_arch/drop/${a.id}`, {}).catch(() => { }); throw err("تعذّر رفع الملف إلى الأرشيف؛ تحقق من الاتصال وأعد المحاولة.", 503); }
    return a;
  }
  // المستخدمون: حسابات الدخول في Firebase تتبع ما يُحفظ في النظام
  const isUsers = p.startsWith("/api/users");
  if (isUsers && m !== "GET" && b && b.password !== undefined && b.password !== "" && String(b.password).length < 6)
    throw err("كلمة المرور يجب أن تكون 6 أحرف على الأقل");
  let before = null;
  if (isUsers && (m === "PUT" || m === "DELETE")) before = E.users().find(x => x.id === p.split("/").pop());
  const d = out(await E.request(m, p, b));
  if (isUsers && m !== "GET") {
    try {
      if (m === "POST") {
        const nu = E.users().find(x => x.username === String(b.username || "").trim());
        if (nu) {
          // الإنشاء الجماعي: إن تعذّر حساب الدخول يُحذف المستخدم من النظام ليُعاد إنشاؤه لاحقاً، ويُرجَع الخطأ دون نافذة تنبيه
          if (b.bulk) { try { await E.linkLogin(nu, String(b.password)); } catch (e) { await E.request("DELETE", `/api/users/${nu.id}`).catch(() => { }); throw err(e.code || e.message || "تعذّر إنشاء حساب الدخول"); } }
          else await E.linkLogin(nu, String(b.password));
        }
      } else if (before && m === "PUT") {
        const nu = E.users().find(x => x.id === before.id);
        if (nu && b && b.password) await E.linkLogin(nu, String(b.password));
        else if (nu) { await E.syncMember(nu); if (!nu.active || !["employee", "head"].includes(nu.role)) L.dropPub(nu.id); }
      } else if (before && m === "DELETE") await E.unlinkLogin(before);
    } catch (e) {
      if (b && b.bulk && m === "POST") throw e;
      console.warn(e);
      alert("تم الحفظ في النظام، لكن تعذّر تحديث حساب الدخول لهذا المستخدم (" + (e.code || e.message) + "). عيّن له «كلمة مرور جديدة» من الإعدادات ← المستخدمون.");
    }
  }
  return d;
}

export async function api(m, p, b) {
  if (p === "/api/login" && m === "POST") {
    if (MODE) return { user: ME };
    await E.signIn(String((b || {}).username || "").trim(), String((b || {}).password || ""));
    try { return { user: await enter(E.auth.currentUser, true) }; }
    catch (e) { await E.signOutAll().catch(() => { }); throw e; }
  }
  if (p === "/api/me") return { user: MODE ? (MODE === "self" ? Self.me() : ME) : null };
  if (!MODE) throw err("يرجى تسجيل الدخول", 401);
  if (p === "/api/logout") { await logout(); return { ok: true }; }
  if (MODE === "self") return Self.api(m, p, b);
  return fullApi(m, p, b);
}

// فتح/تنزيل ملف من الأرشيف الإلكتروني
export async function openFile(id, dl) {
  const w = dl ? null : window.open("", "_blank");
  try {
    if (MODE !== "full") throw err("ليست لديك صلاحية الأرشيف", 403);
    const a = out(await E.request("POST", `/api/_arch/${dl ? "dl" : "open"}/${id}`, {}));
    if (w) w.document.write('<p dir="rtl" style="font-family:sans-serif;padding:20px">جارٍ تحميل الملف…</p>');
    const bytes = await E.getFile(id);
    if (!bytes) throw err("ملف الأرشيف غير موجود على الإنترنت (ربما لم يكتمل رفعه).", 404);
    const inline = ["pdf", "jpg", "jpeg", "png", "webp"].includes(a.ext);
    if (dl || !inline) { if (w) w.close(); download(bytes, a.orig || id + "." + a.ext, a.mime); return; }
    w.location.href = URL.createObjectURL(new Blob([bytes], { type: a.mime }));
  } catch (e) {
    if (w) w.close();
    alert(e.message);
  }
}

// ------------------------------------------------------------ التشغيل
let readyRes; export const ready = new Promise(r => readyRes = r);
(async () => {
  await new Promise(r => document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", r) : r());
  try {
    const user = await E.authReady();
    if (!user) {
      if (await E.setupNeeded()) { await setup(); return; }
      readyRes(); return;
    }
    if (idleOut()) { localStorage.removeItem(ROLEK); await E.signOutAll(); readyRes(); return; }
    await enter(user, false);
    readyRes();
  } catch (e) {
    console.error(e);
    if (e.status === 403 || e.status === 401) { readyRes(); setTimeout(() => alert(e.message), 300); return; }
    fatal("تعذّر تشغيل النظام: " + String(e.message || e));
  }
})();

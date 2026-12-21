// واجهة النظام مع المحرّك المحلي (بدل الاتصال بخادم المركز). تحافظ على نفس الواجهات التي تستخدمها index.html.
import * as E from "./engine.js";
import * as F from "./vendor/firebase.js";
import * as L from "./leader.js";

let LASTIN = Date.now();
["pointerdown", "keydown", "touchstart", "wheel"].forEach(ev => addEventListener(ev, () => { LASTIN = Date.now() }, { passive: true, capture: true }));
const IDLE = 2 * 3600 * 1000;
const EXPK = "rc_exp";

let ME = null, DIR = [];
const J = async (m, u, b) => {
  // مسارات تتطلب Firebase قبل/بعد منطق الخادم
  if (u === "/api/password" && m === "POST") {
    const nw = String((b || {}).new || "");
    if (nw.length < 8) { const e = new Error("كلمة المرور الجديدة يجب ألا تقل عن 8 أحرف."); e.status = 400; throw e; }
    await E.changePassword(String((b || {}).old || ""), nw);
    return J("POST", "/api/_pwdone", {});
  }
  if (u === "/api/display/pair" && m === "POST") {
    // ربط شاشة: الشاشة تعرض رمزًا من 4 أرقام، ونعطيها هنا رابطها السري
    const st = await J("GET", "/api/display/settings");
    const code = String((b || {}).code || "").trim();
    const q = await F.getDocs(F.query(F.collection(E.db, "pair"), F.where("code", "==", code)));
    const hit = q.docs.find(d => !d.data().key && Date.now() - (d.data().at || 0) < 15 * 60000);
    if (!hit) { const e = new Error("الرمز غير صحيح أو انتهت صلاحيته. اطلب من الشاشة رمزًا جديدًا (حدّث الصفحة)."); e.status = 404; throw e; }
    await F.updateDoc(hit.ref, { key: st.key, unit: String((b || {}).unit || "").slice(0, 80), rotate: Math.max(5, Math.min(120, +((b || {}).rotate) || 10)) });
    return { ok: true };
  }
  if (u === "/api/pdevices" && m === "POST") {
    if (!ME || ME.role !== "مدير") { const e = new Error("للمدير فقط."); e.status = 403; throw e; }
    const pid = String((b || {}).pid || ""), qs = await F.getDocs(F.query(F.collection(E.db, "psess"), F.where("pid", "==", pid)));
    for (const d of qs.docs) { await F.deleteDoc(d.ref); await F.deleteDoc(F.doc(E.db, "pub", "p_" + d.id)).catch(() => { }); }
    return { n: qs.size };
  }
  if ((u === "/api/hrsync/test" || u === "/api/hrsync/now") && m === "POST") await L.hrFeed().catch(e => console.warn("xsync", e));
  if (u === "/api/logout" && m === "POST") { await E.signOutAll(); localStorage.removeItem(EXPK); return {}; }
  let before = null;
  if (u.startsWith("/api/users/") && (m === "DELETE" || m === "PATCH")) before = E.users().find(x => x.id === u.split("/").pop());
  const r = await E.request(m, u, b);
  let d = {};
  try { d = r.body ? JSON.parse(r.body) : {} } catch (e) { }
  if (r.status < 200 || r.status >= 300) { const e = new Error(d.error || "تعذر تنفيذ الطلب."); e.status = r.status; throw e; }
  if (u.startsWith("/api/hrsync/") && m === "POST") await L.hrAfter().catch(e => console.warn("xsync", e));
  // حسابات الدخول (Firebase) للموظفين
  try {
    if (u === "/api/users" && m === "POST") {
      const nu = E.users().find(x => x.username.toLowerCase() === String(b.username || "").trim().toLowerCase());
      if (nu) await E.linkLogin(nu, String(b.password || ""));
    } else if (before && m === "PATCH") {
      const nu = E.users().find(x => x.id === before.id);
      if (nu && b && b.password) await E.linkLogin(nu, String(b.password));
      else if (nu) await E.syncMember(nu);
    } else if (before && m === "DELETE") {
      await E.unlinkLogin(before);
    }
  } catch (e) {
    console.warn(e);
    alert("تم الحفظ في النظام، لكن تعذّر تحديث حساب الدخول لهذا المستخدم (" + (e.code || e.message) + "). أعد تعيين كلمة مروره من «إدارة المستخدمين».");
  }
  return d;
};

// ------------------------------------------------------------ معلومات المركز
async function info() {
  try {
    const d = await J("GET", "/api/info");
    window.CENTER = d.center; window.WCAP = d.week_cap || 35; window.RCUT = d.cut || 870; window.RCIN = d.cin_cut || d.cut || 870; window.RWORK = d.work; window.RWHY = d.why || "";
    const n = document.getElementById("hname"); if (n) n.textContent = d.center;
    const h = document.getElementById("hname2"); if (h) h.textContent = d.center;
  } catch (e) { }
}

// ------------------------------------------------------------ نفس واجهة قاعدة البيانات السابقة
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => b.toString(16).padStart(2, "0")).join("");
const dref = (c, id) => ({ set: d => J("PUT", `/api/d/${c}/${id}`, d), update: d => J("PATCH", `/api/d/${c}/${id}`, d), delete: () => J("DELETE", `/api/d/${c}/${id}`) });
const snap = a => ({ docs: a.map(x => { const { id, ...r } = x; return { id, data: () => r } }) });
const KICKS = new Set(); let kt = null;
const kick = () => { clearTimeout(kt); kt = setTimeout(() => { KICKS.forEach(f => f()); window.dispatchEvent(new Event("rc-kick")) }, 120) };
E.onChange(kick);
const coll = (name, q) => ({
  where: (f, o, v) => coll(name, { v }),
  doc: id => dref(name, id || rid()),
  onSnapshot(next, err) {
    let last = null, dead = false, busy = false, again = false, timer = null;
    const run = async () => {
      if (dead) return;
      if (busy) { again = true; return }
      busy = true; clearTimeout(timer);
      try {
        let d;
        if (name === "staff") { d = await J("GET", "/api/directory"); DIR = d; d = d.map(x => ({ id: x.id, role: x.role, active: x.active, unit: x.unit, days: x.days })) }
        else d = await J("GET", "/api/c/" + name + (q ? "?min=" + encodeURIComponent(q.v) : ""));
        const s = JSON.stringify(d);
        if (s !== last) { last = s; next(snap(d)) }
      } catch (e) { if (e.status === 401 || (e.status === 403 && !ME)) { location.reload(); return } if (err && last === null) err(e) }
      busy = false; timer = setTimeout(run, 30000);   // احتياطي: التحديث الأساسي فوري عند وصول أي تغيير
      if (again) { again = false; run() }
    };
    KICKS.add(run);
    run(); return () => { dead = true; KICKS.delete(run) };
  }
});
const DB = { collection: n => coll(n), doc: p => { const [c, id] = p.split("/"); return dref(c, id) } };
const USER = {
  id: async () => ME.id, canEdit: async () => ME.role === "مدير", isOwner: async () => ME.role === "مدير",
  profiles: async ids => { const r = {}; (Array.isArray(ids) ? ids : [ids]).forEach(i => { const d = DIR.find(x => x.id === i); r[i] = { id: i, name: d ? d.name : (ME && ME.id === i ? ME.name : "") } }); return r }
};

// ------------------------------------------------------------ واجهات الدخول
function overlay(html) {
  let o = document.getElementById("ov");
  if (!o) { o = document.createElement("div"); o.id = "ov"; o.style.cssText = "position:fixed;inset:0;z-index:99;background:var(--bg);display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto"; document.body.appendChild(o) }
  o.innerHTML = `<div class="card" style="width:min(380px,100%);margin:0">${html}</div>`; return o;
}
const head = () => `<div style="text-align:center"><div style="display:flex;justify-content:center;align-items:center;gap:16px"><img src="logo-192.png" alt="" style="width:96px;height:96px;border-radius:50%;background:#fff;box-shadow:0 2px 10px #0003"><img src="moh-256.png" alt="شعار وزارة الصحة العراقية" style="height:84px;width:auto"></div><h2 style="margin:8px 0 2px;font-size:1.05rem;line-height:1.45">${window.CENTER || "مركز الإمام الحسين (ع) للتأهيل الطبي والأطراف الصناعية"}</h2><div class="m" style="margin-top:4px;font-weight:600;justify-content:center;text-align:center">نظام إدارة ومتابعة المرضى</div>`;
function busy(t) { overlay(head() + `<div class="m" id="rc-boot-msg" style="justify-content:center;text-align:center;margin-top:28px">${t || "جارٍ التحميل…"}</div><div style="height:4px;background:#e3eef0;border-radius:4px;overflow:hidden;margin:14px 0 30px"><div style="height:100%;width:40%;background:var(--pr,#0f7b7b);animation:rcb 1.2s infinite ease-in-out"></div></div><style>@keyframes rcb{0%{margin-right:-40%}100%{margin-right:100%}}</style></div>`) }
function login(msg) {
  const o = overlay(head() + `<div class="m" style="margin-top:2px;justify-content:center;text-align:center">الدخول للفريق الطبي</div></div><div class="g" style="margin-top:16px"><div class="f"><input id="x_u" dir="ltr" style="text-align:right" placeholder="اسم المستخدم" aria-label="اسم المستخدم" autocomplete="username" autocapitalize="none"></div><div class="f"><input id="x_p" type="password" dir="ltr" style="text-align:right" placeholder="كلمة المرور" aria-label="كلمة المرور" autocomplete="current-password"></div></div><div class="act" style="justify-content:center;margin-top:14px"><button class="p" id="x_go" style="width:82%">تسجيل الدخول</button></div><div id="x_e" class="m" style="color:var(--dg)">${msg || ""}</div><div style="margin-top:34px;padding-top:14px;border-top:1px solid var(--bd,#d9e3e6);text-align:center;font-size:.86rem;color:var(--mut);letter-spacing:.2px">فكرة وتصميم وتنفيذ <b style="color:var(--pr,#0f7b7b);font-weight:700">سيف الباوي</b></div>`);
  o.firstChild.style.padding = "60px 22px 40px";
  const q = s => o.querySelector(s);
  const go = async () => {
    q("#x_go").disabled = true; q("#x_e").textContent = "جارٍ التحقق…";
    try { await E.signIn(q("#x_u").value, q("#x_p").value); localStorage.setItem("rc_fresh", "1"); location.reload() }
    catch (e) { q("#x_e").textContent = e.message; q("#x_go").disabled = false }
  };
  q("#x_go").onclick = go; q("#x_p").onkeydown = e => { if (e.key === "Enter") go() }; q("#x_u").focus();
}
function pw(force) {
  const o = overlay(`<h2 style="margin-top:0">${force ? "عيّن كلمة مرور جديدة" : "تغيير كلمة المرور"}</h2>${force ? '<p class="m">هذه أول مرة تدخل فيها (أو أُعيد ضبط كلمة مرورك). اختر كلمة مرور خاصة بك.</p>' : ""}<div class="g"><div class="f"><label>كلمة المرور الحالية</label><input id="x_o" type="password" dir="ltr" autocomplete="current-password"></div><div class="f"><label>كلمة المرور الجديدة (8 أحرف على الأقل)</label><input id="x_n" type="password" dir="ltr" autocomplete="new-password"></div><div class="f"><label>تأكيد كلمة المرور الجديدة</label><input id="x_c" type="password" dir="ltr" autocomplete="new-password"></div></div><div class="act"><button class="p" id="x_s">حفظ</button>${force ? '<button id="x_out">خروج</button>' : '<button id="x_x">إلغاء</button>'}</div><div id="x_e" class="m" style="color:var(--dg)"></div>`);
  const q = s => o.querySelector(s);
  q("#x_s").onclick = async () => {
    if (q("#x_n").value !== q("#x_c").value) { q("#x_e").textContent = "التأكيد غير مطابق."; return }
    try { q("#x_s").disabled = true; await J("POST", "/api/password", { old: q("#x_o").value, new: q("#x_n").value }); if (force) location.reload(); else { o.remove(); alert("تم تغيير كلمة المرور.") } }
    catch (e) { q("#x_e").textContent = e.message; q("#x_s").disabled = false }
  };
  if (!force) q("#x_x").onclick = () => o.remove();
  else q("#x_out").onclick = async () => { await J("POST", "/api/logout", {}); location.reload() };
}
function setup() {
  const o = overlay(head() + `</div><h3 style="margin:18px 0 6px">إعداد النظام لأول مرة</h3><p style="color:var(--mut);line-height:1.8;margin:4px 0">سيُنشأ حساب المدير <b dir="ltr">admin</b>. اختر كلمة مروره (8 أحرف على الأقل) واحفظها جيدًا.</p><div class="g"><div class="f"><label>كلمة مرور المدير</label><input id="s_p" type="password" dir="ltr" autocomplete="new-password"></div><div class="f"><label>تأكيدها</label><input id="s_c" type="password" dir="ltr" autocomplete="new-password"></div><div class="f"><label>نقل بيانات النظام القديم (اختياري)</label><input id="s_f" type="file" accept=".db,.sqlite,application/octet-stream"><small style="color:var(--mut);line-height:1.7">اختر ملف قاعدة البيانات rehab.db (أو نسخة احتياطية منه rehab-….db) من حاسوب المركز. اتركه فارغًا للبدء من جديد.</small></div></div><div class="act"><button class="p" id="s_go">إعداد النظام</button></div><div id="rc-boot-msg" class="m" style="color:var(--dg)"></div>`);
  const q = s => o.querySelector(s);
  q("#s_go").onclick = async () => {
    const p = q("#s_p").value;
    if (p.length < 8) { q("#rc-boot-msg").textContent = "كلمة المرور 8 أحرف على الأقل."; return }
    if (p !== q("#s_c").value) { q("#rc-boot-msg").textContent = "التأكيد غير مطابق."; return }
    q("#s_go").disabled = true;
    try { await E.bootstrap(p, q("#s_f").files[0] || null, t => { q("#rc-boot-msg").textContent = t }); localStorage.setItem("rc_fresh", "1"); location.reload() }
    catch (e) { q("#rc-boot-msg").textContent = "تعذّر الإعداد: " + (e.message || e.code); q("#s_go").disabled = false }
  };
}

// ------------------------------------------------------------ مهلة الجلسة (كالخادم الأصلي)
function sessionTimer(exp) {
  setInterval(async () => {
    const st = JSON.parse(localStorage.getItem(EXPK) || "null");
    if (!st) return;
    const now = Date.now();
    if (ME.role !== "مدير" && now - LASTIN < 60000) { st.exp = Math.min(st.cap, now + IDLE); localStorage.setItem(EXPK, JSON.stringify(st)) }
    if (now > (ME.role === "مدير" ? st.cap : st.exp)) { await J("POST", "/api/logout", {}).catch(() => { }); location.reload() }
  }, 30000);
}

// ------------------------------------------------------------ تنزيل الملفات (تقارير Excel، النسخ الاحتياطية)
document.addEventListener("click", async e => {
  const a = e.target.closest && e.target.closest("a[href^='/api/']");
  if (!a) return;
  e.preventDefault();
  try {
    const r = await E.request("GET", a.getAttribute("href"));
    if (r.status !== 200) { let m = "تعذّر التنزيل."; try { m = JSON.parse(r.body).error || m } catch (x) { } alert(m); return }
    const bin = r.b64 ? Uint8Array.from(atob(r.b64), c => c.charCodeAt(0)) : new TextEncoder().encode(r.body);
    const fn = ((r.disp || "").match(/filename="?([^";]+)"?/) || [])[1] || a.getAttribute("download") || "file";
    const url = URL.createObjectURL(new Blob([bin], { type: r.type }));
    const l = document.createElement("a"); l.href = url; l.download = decodeURIComponent(fn); document.body.appendChild(l); l.click(); l.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch (x) { alert(x.message) }
}, true);

// ------------------------------------------------------------ التشغيل
let readyRes; const ready = new Promise(r => readyRes = r);
window.RCkick = kick;
window.claude = { use: async n => { await ready; if (!ME || ME.must) return null; return n === "db" ? DB : n === "user" ? USER : null } };
window.RC = { api: J, dir: () => DIR, me: () => ME, pw, refresh: async () => { DIR = await J("GET", "/api/directory") }, engine: E };
window.__RC = { claude: window.claude, RC: window.RC, kick };
if (window.__rcBoot) window.__rcBoot(window.__RC);

(async () => {
  await new Promise(r => document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", r) : r());
  if (new Date().getTimezoneOffset() !== -180) console.warn("توقيت الجهاز ليس توقيت بغداد");
  busy();
  try {
    const user = await E.authReady();
    if (!user) {
      if (await E.setupNeeded()) { setup(); readyRes(); return }
      login(); readyRes(); return;
    }
    const mem = await E.memberOf(user);
    if (!mem || !mem.active) { await E.signOutAll(); login("هذا الحساب غير فعّال. راجع مدير النظام."); readyRes(); return }
    await E.start(mem);
    L.start();
    await info();
    ME = JSON.parse((await E.request("GET", "/api/me")).body || "null");
    if (!ME || ME.error) { await E.signOutAll(); login("الحساب غير موجود في النظام."); readyRes(); return }
    // قيود وقت الدخول وسجله: مرة عند كل دخول جديد
    if (localStorage.getItem("rc_fresh") || !localStorage.getItem(EXPK)) {
      try {
        const r = await J("POST", "/api/_login", {});
        localStorage.setItem(EXPK, JSON.stringify({ exp: r.exp, cap: r.cap }));
        localStorage.removeItem("rc_fresh");
      } catch (e) { await E.signOutAll(); localStorage.removeItem(EXPK); login(e.message); readyRes(); return }
    }
    const st = JSON.parse(localStorage.getItem(EXPK) || "null");
    if (st && Date.now() > (ME.role === "مدير" ? st.cap : st.exp)) { await J("POST", "/api/logout", {}); login("انتهت الجلسة. سجّل الدخول من جديد."); readyRes(); return }
    sessionTimer();
    DIR = await J("GET", "/api/directory").catch(() => []);
    const ov = document.getElementById("ov"); if (ov) ov.remove();
    readyRes();
    if (ME.must) pw(true);
  } catch (e) {
    console.error(e);
    overlay(head() + `</div><p class="m" style="color:var(--dg);margin-top:20px">تعذّر تشغيل النظام: ${String(e.message || e)}</p><div class="act"><button class="p" onclick="location.reload()">إعادة المحاولة</button></div>`);
    readyRes();
  }
})();

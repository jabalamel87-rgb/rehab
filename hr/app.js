/* نظام إدارة الموارد البشرية — مركز الإمام الحسين (ع) للتأهيل الطبي والأطراف الصناعية */
"use strict";

/* ================== أدوات عامة ================== */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { if (!s) return null; const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const today = () => ymd(new Date());
const fmt = s => { if (!s) return "—"; const [y, m, d] = s.split("-"); return `${d}/${m}/${y}`; };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const addMonths = (s, n) => { const d = parse(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(day, last)); return ymd(d); };
const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
const num = n => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 1 });
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const longDate = s => { const d = parse(s); return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
const PALETTE = ["#13756e", "#b5832a", "#2f6db5", "#8e4f9e", "#c0392b", "#1f8a4c", "#d35f8d", "#5b6b78", "#e08a2e", "#3aa7a0", "#7a8f2e", "#6b4f3a"];
const ROLE = { admin: "مدير الموارد البشرية", hr: "موظف الموارد البشرية", employee: "موظف", head: "مسؤول شعبة", manager: "مدير المركز" };

const LOGO = `<svg viewBox="0 0 100 100" class="logo" aria-hidden="true"><circle cx="50" cy="50" r="48" fill="#fff"/><circle cx="50" cy="50" r="44" fill="none" stroke="#b5832a" stroke-width="3"/><path d="M50 18c-6 8-15 10-15 22 0 9 7 15 15 15s15-6 15-15c0-12-9-14-15-22z" fill="#13756e"/><path d="M28 62h44M32 70h36M36 78h28" stroke="#0e5b56" stroke-width="4" stroke-linecap="round"/><circle cx="50" cy="40" r="5" fill="#fff"/></svg>`;
const logoHTML = () => `<img src="assets/logo.png" class="logo" alt="" onerror="this.outerHTML=LOGO">`;

const I = { // أيقونات بسيطة
  home: '<path d="M3 11l9-8 9 8v10h-6v-6H9v6H3z"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M1 21c0-4 4-7 8-7s8 3 8 7M17 4a4 4 0 010 8M23 21c0-3-2-5-4-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  leave: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M9 15l2 2 4-4"/>',
  up: '<path d="M4 20h16M7 16l5-5 3 3 5-6M15 8h5v5"/>',
  doc: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h6"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  me: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-7 8-7s8 3 8 7"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  eye: '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>',
};
const icon = (k, sz = 19) => `<svg viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${I[k]}</svg>`;

/* ================== الحالة والاتصال ================== */
const S = { me: null, d: null, route: "", sub: {} };
let LIVE = { stamp: null, busy: false };
const DEFAULTS = {
  centerName: "مركز الإمام الحسين (ع) للتأهيل الطبي والأطراف الصناعية", authority: "دائرة صحة كربلاء المقدسة", centerNameEn: "Imam Hussein Center for Medical Rehabilitation and Prosthetics", authorityEn: "Holy Karbala Health Directorate",
  workStart: "08:00", workEnd: "14:30", lateGrace: 15, outFrom: "14:15", outTo: "15:00", inqReplyDays: 1, inqInAfter: "09:00", autoHourlyFrom: "08:36", autoHourlyHours: 1, lateMaxPerMonth: 4, graceMode: "full", weekend: [5, 6],
  retirementAge: 60, backupTime: "13:30", stagesPerGrade: 11, allowMonths: 12, contractWarnDays: 90,
  promoYears: { 10: 4, 9: 4, 8: 4, 7: 4, 6: 4, 5: 5, 4: 5, 3: 5, 2: 5, 1: 5 },
  divisions: [{ id: "dv1", name: "شعبة الأطراف والمساند الصناعية" }, { id: "dv2", name: "شعبة التأهيل الطبي" }, { id: "dv3", name: "شعبة إدارة الموارد البشرية" }],
  categories: ["معالج طبيعي", "فني أطراف ومساند", "إداري", "طبيب", "صيدلي"],
  employmentTypes: ["ملاك دائم", "عقد", "أجر يومي", "منسَّب من دائرة أخرى"],
};
const OLD_CATS = '["طبيب","معالج طبيعي","معالج وظيفي","معالج نطق","فني أطراف ومساند","ممرض","صيدلي","إداري","محاسب","خدمات"]';
const cfg = () => { const c = Object.assign({}, DEFAULTS, S.d?.settings || {}); if (JSON.stringify(c.categories) === OLD_CATS) c.categories = DEFAULTS.categories; return c; };

async function api(method, path, body) {
  // نسخة الإنترنت: الطلبات تُنفَّذ عبر محرّك النظام (hr.js) بدل خادم المركز
  try { return await HR.api(method, path, body ? JSON.parse(JSON.stringify(body)) : undefined); }
  catch (e) {
    if (e.status === 401 && path !== "/api/login") { S.me = null; render(); throw new Error("انتهت الجلسة"); }
    throw new Error(e.message || "حدث خطأ في الاتصال بالخادم");
  }
}
async function load() { const st = await api("GET", "/api/stamp").catch(() => null); S.d = await api("GET", "/api/data"); normLeaves(); if (st) LIVE.stamp = st.stamp; }
async function save(coll, rec) {
  if (coll === "leaves" && typeof hrsDayMark === "function") try { hrsDayMark(rec); } catch (x) {}
  if (coll === "attendance" && typeof hrsDayMarkAtt === "function") try { hrsDayMarkAtt([rec]); } catch (x) {}
  const saved = await api("POST", `/api/c/${coll}`, rec);
  const arr = coll === "settings" ? null : S.d[coll];
  if (coll === "settings") S.d.settings = saved;
  else { const i = arr.findIndex(x => x.id === saved.id); if (i >= 0) arr[i] = saved; else arr.push(saved); }
  liveRebase();
  return saved;
}
async function saveBulk(coll, items) {
  if (coll === "attendance" && typeof hrsDayMarkAtt === "function") try { hrsDayMarkAtt(items); } catch (x) {}
  const saved = await api("POST", `/api/bulk/${coll}`, { items });
  saved.forEach(s => { const a = S.d[coll]; const i = a.findIndex(x => x.id === s.id); if (i >= 0) a[i] = s; else a.push(s); });
  liveRebase();
}
async function del(coll, id) { await api("DELETE", `/api/c/${coll}/${id}`); S.d[coll] = S.d[coll].filter(x => x.id !== id); liveRebase(); }

function toast(msg, bad) { const t = document.createElement("div"); t.className = "toast" + (bad ? " bad" : ""); t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2800); }
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };

/* ================== نوافذ ================== */
function modal({ title, body, ok = "حفظ", cancel = "إلغاء", size = "", onOk, onMount, okClass = "" }) {
  const bg = document.createElement("div"); bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal ${size}"><header><h3>${title}</h3><button data-x>×</button></header><div class="body">${body}</div>
  <footer>${onOk ? `<button class="btn ${okClass}" data-ok>${ok}</button>` : ""}<button class="btn sec" data-x>${onOk ? cancel : "إغلاق"}</button></footer></div>`;
  const close = () => { bg.remove(); if (S.qBack && !document.querySelector(".modal-bg")) { const q = [].concat(S.qBack); S.qBack = null; quickEmp(...q); } };
  $$("[data-x]", bg).forEach(b => b.onclick = close);
  bg.addEventListener("mousedown", e => { if (e.target === bg) close(); });
  if (onOk) $("[data-ok]", bg).onclick = guard(async () => { const b = $("[data-ok]", bg); b.disabled = true; try { if ((await onOk(bg)) !== false) close(); } finally { b.disabled = false; } });
  document.body.appendChild(bg);
  onMount && onMount(bg);
  const f = $("input,select,textarea", bg); f && f.focus();
  return bg;
}
const confirmBox = (msg, onYes, okText = "تأكيد", cls = "bad") => modal({ title: "تأكيد", size: "sm", body: `<p>${msg}</p>`, ok: okText, okClass: cls, onOk: onYes });
function formVals(el) { const o = {}; $$("[name]", el).forEach(i => { o[i.name] = i.type === "checkbox" ? i.checked : i.type === "number" ? (i.value === "" ? null : Number(i.value)) : i.value.trim(); }); return o; }
const opts = (list, sel, blank) => (blank !== undefined ? `<option value="">${blank}</option>` : "") + list.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(v) === String(sel ?? "") ? "selected" : ""}>${esc(l)}</option>`; }).join("");

/* ================== حسابات الموارد البشرية ================== */
const emp = id => S.d.employees.find(e => e.id === id);
const deptName = id => S.d.departments.find(d => d.id === id)?.name || "—";
const activeEmps = () => S.d.employees.filter(e => (e.status || "مستمر") === "مستمر");
const closureOn = s => S.d.closures.find(c => c.date === s);
const isWeekend = s => (cfg().weekend || [5, 6]).includes(parse(s).getDay());
const isWorkday = s => !isWeekend(s) && !closureOn(s);
function workdays(from, to) { const out = []; if (!from || !to || from > to) return out; let d = from; let g = 0; while (d <= to && g++ < 3000) { if (isWorkday(d)) out.push(d); d = addDays(d, 1); } return out; }
const attOn = (empId, s) => S.d.attendance.find(a => a.empId === empId && a.date === s);
const toMin = t => { if (!t) return null; const [h, m] = t.split(":").map(Number); return h * 60 + m; };
// وقت السماح: ضمن السماح = لا شيء. بعده: تُحتسب الدقائق كاملة من بداية/نهاية الدوام، أو ما زاد على السماح فقط (حسب الإعدادات)
// السماح الخاص لموظف (تكليف بموافقة رسمية...) لمدة محددة — يُضاف إلى السماح العام
const exemptionsOn = (empId, d) => (S.d.exemptions || []).filter(x => x.empId === empId && x.from <= d && (!x.to || d <= x.to));
const extraGrace = (empId, d, k) => exemptionsOn(empId, d).reduce((m, x) => Math.max(m, Number(x[k] || 0)), 0);  // الإجازة الزمنية لا تُسقط التأخير ولا تُعفي من بصمة الانصراف
const graced = (raw, g, extra) => { if (extra && raw <= extra) return 0; raw = Math.max(0, raw - (extra || 0)); g = Number(g || 0); if (raw <= g) return 0; return cfg().graceMode === "after" ? raw - g : raw; };
// الواجب الرسمي خارج المركز: يُعفي من بصمة الانصراف أو الحضور أو اليوم كاملاً
const DUTY_MODES = { out: "إعفاء من بصمة الانصراف", in: "إعفاء من بصمة الحضور", full: "يوم كامل خارج المركز" };
const dutiesOn = (empId, d) => (S.d.duties || []).filter(x => x.empId === empId && x.from <= d && d <= (x.to || x.from));
const dutyExempt = (empId, d, k) => !!restOn(empId, d) || dutiesOn(empId, d).some(x => x.mode === "full" || x.mode === k);
const dutyFull = (empId, d) => !!restOn(empId, d) || dutiesOn(empId, d).some(x => x.mode === "full");
function effFlag(a) { if (!a?.flag) return ""; if ((a.flag === "لم يبصم انصرافاً" || a.flag.startsWith("انصراف بعد")) && dutyExempt(a.empId, a.date, "out")) return ""; if (a.flag === "لم يبصم حضوراً" && dutyExempt(a.empId, a.date, "in")) return ""; if (a.flag === "لا توجد بصمة" && dutyFull(a.empId, a.date)) return ""; return a.flag; }
// بصمة الانصراف إلزامية وتُقبل ضمن نافذة (افتراضياً 14:15 – 15:00). قبلها = خروج مبكر، وبعدها لا تُحتسب
const outWindowStart = (empId, d) => toMin(cfg().outFrom || "14:15") - extraGrace(empId, d, "endMins");
const earlyMins = a => { if (!a?.out || !a?.in || dutyExempt(a.empId, a.date, "out")) return 0; return Math.max(0, outWindowStart(a.empId, a.date) - toMin(a.out)); };
function outIssue(a) { // مخالفة بصمة الانصراف (تُحسب من القيم نفسها، يدوية كانت أو مستوردة)
  if (!a || !["حاضر", "متأخر"].includes(a.status) || dutyExempt(a.empId, a.date, "out")) return "";
  if (a.inquiry?.decision === "present") return ""; // بمثابة الباصم بعد الاستفسار
  if (!a.out) return a.in ? "لم يبصم انصرافاً" : "";
  if (toMin(a.out) > toMin(cfg().outTo || "15:00")) return "انصراف بعد " + (cfg().outTo || "15:00") + " — غير محتسب";
  return "";
}
// التأخير يبدأ حصراً من الساعة المحددة (08:36)؛ قبلها لا تأخير. يُحسب بالدقائق من بداية الدوام (ناقصاً السماح الخاص)
const lateMins = a => { if (!a?.in || dutyExempt(a.empId, a.date, "in") || ["none", "hourly"].includes(a.inquiryIn?.decision)) return 0; const ex = extraGrace(a.empId, a.date, "startMins"), t = toMin(a.in); return t >= toMin(cfg().autoHourlyFrom || "08:36") + ex ? Math.max(0, t - toMin(cfg().workStart) - ex) : 0; };
function autoStatus(inT, empId, date) { if (!inT) return ""; return lateMins({ in: inT, empId, date }) > 0 ? "متأخر" : "حاضر"; }

/* سلم الرواتب الاسمية — قانون رواتب موظفي الدولة والقطاع العام رقم (22) لسنة 2008: [راتب المرحلة الأولى، مقدار العلاوة السنوية] */
const SAL_2008 = { 1: [910000, 20000], 2: [723000, 17000], 3: [600000, 10000], 4: [509000, 8000], 5: [429000, 6000], 6: [362000, 6000], 7: [296000, 6000], 8: [260000, 3000], 9: [210000, 3000], 10: [170000, 3000] };
const salScale = () => ({ ...SAL_2008, ...(cfg().salaryScale || {}) });
const salaryOf = (g, s) => { const r = salScale()[Number(g)]; return r && Number(s) ? Number(r[0]) + (Number(s) - 1) * Number(r[1]) : null; };
const money = n => n == null ? "—" : Number(n).toLocaleString("en-US") + " د.ع";
// أول مرحلة في الدرجة الجديدة يساوي راتبها راتب الموظف الحالي أو يزيد عليه
const stageFor = (g, sal) => { const spg = Number(cfg().stagesPerGrade || 11); if (!sal) return 1; for (let s = 1; s <= spg; s++) if (salaryOf(g, s) >= sal) return s; return spg; };
// الدرجة والمرحلة عند التعيين حسب الشهادة: [الاسم، الدرجة، المرحلة، درجة السقف (يسكن عندها)]
const APPT_CERT = { none: ["بلا شهادة", 10, 1], primary: ["الابتدائية", 10, 4], inter: ["المتوسطة", 9, 1], prep: ["الإعدادية (بفروعها والمهنية)", 8, 1, 3],
  dipl: ["دبلوم المعاهد (سنتان بعد الإعدادية) / معاهد المعلمين", 8, 6, 2], bach: ["البكالوريوس", 7, 1], prof: ["الصيدلة / طب الأسنان / الطب البيطري / الهندسة", 6, 1],
  master: ["الماجستير / كلية الطب العراقية", 6, 3], phd: ["الدكتوراه", 5, 3] };
const certOf = e => e?.apptCert || ({ secondary: "prep", diploma: "dipl" })[e?.degree] || "";
const ceilOf = e => APPT_CERT[certOf(e)]?.[3] || 0;
// من يسكن عند درجة السقف يستمر بالعلاوات حتى يبلغ راتب نهاية الدرجة الأعلى منها
function maxStageOf(e) {
  const spg = Number(cfg().stagesPerGrade || 11), c = ceilOf(e);
  if (c && Number(e?.grade) === c) { const up = salScale()[c - 1], cur = salScale()[c]; if (up && cur) return Math.max(spg, Math.floor((Number(up[0]) + (spg - 1) * Number(up[1]) - Number(cur[0])) / Number(cur[1])) + 1); }
  return spg;
}
// المتدرب: موظف ملاك عُيّن خلال آخر سنتين ولم يُثبَّت بعد. السنة التدريبية 365 يوماً فعلية (تُضاف أيام الإجازات بلا راتب والطويلة)
const isTrainee = e => e?.employmentType === "ملاك دائم" && !!e.hireDate && !e.confirmDate && daysBetween(e.hireDate, today()) < 730;
// السنة التدريبية: 365 يوماً خدمة فعلية، فتُضاف إليها كل الإجازات بأنواعها (والزمنيات كل 7 ساعات يوم) والغيابات (سيف 2026-12-24)
function trainLost(e, end) {
  const H = e.hireDate, inP = d => d >= H && d < end;
  const L = S.d.leaves.filter(l => l.empId === e.id && ["approved", "awaiting_report"].includes(l.status) && l.from && inP(l.from));
  const lv = L.filter(l => l.type !== "hourly").reduce((n, l) => n + (Number(l.days) || 0), 0), hrs = L.filter(l => l.type === "hourly").reduce((n, l) => n + (Number(l.hours) || 0), 0);
  const ab = S.d.attendance.filter(a => a.empId === e.id && a.status === "غائب" && inP(a.date)).length;
  return { lv, hd: Math.floor(hrs / 7), ab, n: lv + Math.floor(hrs / 7) + ab };
}
function trainEnd(e, info) {
  if (!e.hireDate) return "";
  let end = addDays(e.hireDate, 365), x = { lv: 0, hd: 0, ab: 0, n: 0 };
  for (let i = 0; i < 8; i++) { x = trainLost(e, end); const nx = addDays(e.hireDate, 365 + x.n); if (nx === end) break; end = nx; }
  if (info) Object.assign(info, x);
  return end;
}
const cancelledIds = () => new Set(S.d.documents.filter(d => d.kind === "إلغاء عقوبة" && d.refId).map(d => d.refId));
// أثر كتاب الشكر بعد قاعدة تاريخ صدور الأمر
// منع صارم (سيف 2026-12-24): شكر رئيس الوزراء أو رئيس الجمهورية يُحتسب مرتين فقط خلال الخدمة، ولا يُحتسب أكثر من 3 كتب شكر في العلاوة الواحدة
// وفي الترقية الواحدة: 3 كتب في كل سنة من مدتها، و12 كتاباً حداً أعلى، والمحتسب ما صدر بعد أمر آخر ترقية
const TOP_THANKS = s => /رئيس (الوزراء|الجمهورية)/.test(s || ""), TOP_MAX = 2, ALLOW_THANKS_MAX = 3, PROMO_THANKS_MAX = 12;
const yrIdx = (base, d) => { const [y1, m1, d1] = base.split("-").map(Number), [y2, m2, d2] = d.split("-").map(Number); return Math.floor(((y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0)) / 12); };
function thanksCapErr(e, d) {
  if (!e || (d.kind && d.kind !== "كتاب شكر") || !(Number(d.months) > 0)) return null;
  const mine = S.d.documents.filter(x => x.empId === e.id && x.kind === "كتاب شكر" && Number(x.months) > 0 && x.id !== d.id);
  if (TOP_THANKS(d.subtype) && mine.filter(x => TOP_THANKS(x.subtype)).length >= TOP_MAX) return `استنفد كتابَي الشكر من رئيس الوزراء أو رئيس الجمهورية المسموح باحتسابهما خلال الخدمة`;
  const base = [e.lastAllowanceDate || e.hireDate, e.lastAllowanceOrderDate].filter(Boolean).sort().at(-1);
  if (base && d.date >= base) { const P = allowPoints(e, d.date, 15), cy = P.find(p => d.date >= p.b && d.date < p.due);
    if (cy && mine.filter(x => x.date >= cy.b && x.date < cy.due && (cy !== P[0] || x.date >= base)).length >= ALLOW_THANKS_MAX) return `بلغ الحد الأعلى لكتب الشكر المحتسبة في العلاوة الواحدة (3 كتب)`; }
  const bp = [e.lastPromotionDate || e.hireDate, e.lastPromotionOrderDate].filter(Boolean).sort().at(-1);
  if (bp && d.date >= bp) { const P = mine.filter(x => x.date >= bp);
    if (P.length >= PROMO_THANKS_MAX) return `بلغ الحد الأعلى لكتب الشكر المحتسبة في الترقية الواحدة (12 كتاباً)`; }   // «3 كتب في السنة» = حد العلاوة الواحدة أعلاه، فسنوات الترقية هي دورات العلاوات المتتالية
  return null;
}
function thanksEffect(d) {
  const e = emp(d.empId) || {}, a = e.lastAllowanceOrderDate && d.date < e.lastAllowanceOrderDate, p = e.lastPromotionOrderDate && d.date < e.lastPromotionOrderDate;
  return a && p ? ["بلا أثر: سابق لأمري العلاوة والترقية", "bad"] : a ? ["أثره على الترقية فقط (سابق لأمر العلاوة)", "warn"] : p ? ["أثره على العلاوة فقط (سابق لأمر الترقية)", "warn"] : null;
}
/* المخصصات: نسب ومبالغ قابلة للتعديل من ضوابط العلاوات والترقيات */
const ALW_DEF = { hazard: 80, transport: 20000, marital: 50000, child: 10000, cert: { phd: 100, master: 75, hdip: 55, bachelor: 45, diploma: 35, secondary: 25, prep: 15 } };
const alw = () => { const a = cfg().allowances || {}; return { ...ALW_DEF, ...a, cert: { ...ALW_DEF.cert, ...(a.cert || {}) } }; };
const CERT_ALW = [["phd", "الدكتوراه أو ما يعادلها"], ["master", "الماجستير أو ما يعادلها"], ["hdip", "الدبلوم العالي"], ["bachelor", "البكالوريوس"], ["diploma", "الدبلوم"], ["secondary", "الإعدادية بفروعها والمهنية"], ["prep", "دون الإعدادية (مخصصات حرفة)"]];
// الشهادة الحالية من ملف الموظف، وإلا فشهادة التعيين
const certAlwKey = e => e?.degree || ({ phd: "phd", master: "master", prof: "bachelor", bach: "bachelor", dipl: "diploma", prep: "secondary", inter: "prep", primary: "prep", none: "prep" })[e?.apptCert] || "";
function payOf(e) {
  const nom = salaryOf(e?.grade, e?.stage); if (!nom) return null;
  const A = alw(), k = certAlwKey(e), ch = Number(e.children) || 0, rows = [["الراتب الاسمي", nom]];
  if (+A.hazard) rows.push([`مخصصات الخطورة المهنية (${A.hazard}% من الاسمي)`, Math.round(nom * A.hazard / 100)]);
  if (k && +A.cert[k]) rows.push([`${k === "prep" ? "مخصصات الحرفة" : "مخصصات الشهادة"}: ${(CERT_ALW.find(x => x[0] === k) || [])[1]} (${A.cert[k]}%)`, Math.round(nom * A.cert[k] / 100)]);
  if (+A.transport) rows.push(["مخصصات النقل", +A.transport]);
  // الزوجية والأطفال تُمنح لأحد الزوجين فقط، فلا تُستنتج من الحالة الزوجية: تُؤشَّر في ملف الموظف
  const kids = Math.min(ch || Infinity, Number(e.alwChildren) || 0);
  if (e.alwMarital && +A.marital) rows.push(["المخصصات الزوجية", +A.marital]);
  if (kids && +A.child) rows.push([`مخصصات الأطفال (${kids} × ${Number(A.child).toLocaleString("en-US")})`, kids * A.child]);
  const famNote = !e.alwMarital && /^متزوج/.test(e.marital || "") ? "الموظف متزوج ولم يُؤشَّر استحقاقه المخصصات الزوجية في ملفه (تُمنح لأحد الزوجين)." : "";
  const ded = (Array.isArray(e.deductions) ? e.deductions : +e.deductions > 0 ? [{ n: "استقطاعات", a: +e.deductions }] : []).filter(x => x && x.n && +x.a > 0).map(x => [x.n, +x.a]), total = rows.reduce((s, r) => s + r[1], 0), dedT = ded.reduce((s, r) => s + r[1], 0);
  return { nom, rows, total, ded, dedT, net: total - dedT, noCert: !k, famNote };
}
// بطاقة مختصرة: الراتب الكلي بخط كبير والاسمي تحته، والنقر يعرض التفاصيل
function payKpi(e) {
  const p = payOf(e); if (!p) return "";
  return `<div class="kpi" style="--c:var(--ok);cursor:pointer" data-pay="${e.id}" title="اضغط لعرض التفاصيل"><div class="l">${p.dedT ? "صافي الراتب" : "الراتب الكلي"}</div><div class="v">${money(p.dedT ? p.net : p.total)}</div><div class="s">الاسمي ${money(p.nom)} · التفاصيل ‹</div></div>`;
}
document.addEventListener("click", ev => { const k = ev.target.closest && ev.target.closest("[data-pay]"); if (k) showPay(k.dataset.pay); });
function showPay(id) {
  const e = emp(id); if (!e) return;
  modal({ title: "تفاصيل الراتب — " + esc(e.name), body: payCard(e) + (can("salary") ? `<div class="toolbar"><span class="grow"></span><button class="btn" id="edd">تعديل الاستقطاعات</button></div>` : ""),
    onMount: el => { const b = $("#edd", el); if (b) b.onclick = () => { el.closest(".modal-bg").remove(); editDeductions(e); }; } });
}
function editDeductions(e) {
  const L = [...(Array.isArray(e.deductions) ? e.deductions : +e.deductions > 0 ? [{ n: "استقطاعات", a: +e.deductions }] : []).filter(x => x && x.n), ...Array(3).fill({ n: "", a: "" })];
  const row = x => `<div style="display:grid;grid-template-columns:2fr 1fr;gap:8px"><input data-dn placeholder="البند (مثال: التوقيفات التقاعدية، ضريبة الدخل، قرض…)" value="${esc(x.n)}"><input type="number" min="0" data-da placeholder="المبلغ" value="${esc(x.a)}"></div>`;
  modal({ title: "الاستقطاعات — " + esc(e.name),
    body: `<div class="form" style="grid-template-columns:1fr"><div class="hint">يُدخلها موظف التخطيط المالي بالدينار شهرياً، وتُطرح من الراتب الكلي ليظهر صافي الراتب. اترك البند فارغاً لحذفه.</div><div id="dl" style="display:grid;gap:8px">${L.map(row).join("")}</div><div><button class="btn sm sec" id="dadd">+ بند</button></div></div>`,
    onMount: el => { $("#dadd", el).onclick = () => $("#dl", el).insertAdjacentHTML("beforeend", row({ n: "", a: "" })); },
    onOk: async el => { const n = $$("[data-dn]", el), a = $$("[data-da]", el), out = [];
      n.forEach((x, i) => { const nm = x.value.trim(), am = Number(a[i].value); if (!nm && !am) return; if (!nm || !(am > 0)) throw new Error("أكمل اسم البند ومبلغه"); out.push({ n: nm, a: am }); });
      await save("employees", { ...emp(e.id), deductions: out }); toast("حُفظت الاستقطاعات"); render(); showPay(e.id); }
  });
}
function payCard(e) {
  const p = payOf(e); if (!p) return "";
  const ln = (l, v, st = "") => `<div style="display:flex;justify-content:space-between;gap:12px;padding:9px 2px;border-bottom:1px dashed #d9e2e0;${st}"><span>${l}</span><span style="white-space:nowrap">${v}</span></div>`;
  return `<div class="card"><h3>الراتب الحالي (تقديري)</h3>${p.rows.map(r => ln(esc(r[0]), money(r[1]))).join("")}${ln("<b>الراتب الكلي</b>", `<b>${money(p.total)}</b>`, "font-size:1.05em")}
    ${p.ded.map(r => ln("استقطاع: " + esc(r[0]), "− " + money(r[1]), "color:var(--bad)")).join("")}${p.ded.length ? ln("<b>صافي الراتب</b>", `<b>${money(p.net)}</b>`, "font-size:1.1em;color:var(--ok);border-bottom:0") : ""}
  ${p.noCert ? `<p class="hint">لم تُحدَّد شهادة الموظف في ملفه، فلم تُحسب مخصصات الشهادة.</p>` : ""}${p.famNote ? `<p class="hint">${p.famNote}</p>` : ""}<p class="hint">حسب سلّم رواتب 2008 ونسب المخصصات في ضوابط العلاوات والترقيات، والزوجية والأطفال حسب ما أُشّر استحقاقه في ملف الموظف. ${p.ded.length ? "الاستقطاعات يُدخلها موظف التخطيط المالي." : "لم تُدخل استقطاعات بعد (يُدخلها موظف التخطيط المالي)."}</p></div>`;
}
// نقاط استحقاق العلاوات دون توقف (سيف 2026-12-24): كل علاوة تبدأ من استحقاق سابقتها، ويُحتسب لها من كتب الشكر
// ما صدر قبل موعدها (3 كتب حداً أعلى)، وما صدر بعد موعدها يُحتسب للعلاوة التالية. ترجع [{b, due, cr, dl, th}]
function allowPoints(e, upto, maxN = 12) {
  const c = cfg(), nom = Number(c.allowMonths || 12), canc = cancelledIds(), base0 = e.lastAllowanceDate || e.hireDate; if (!base0) return [];
  const docs = S.d.documents.filter(d => d.empId === e.id && !canc.has(d.id));
  const TH = docs.filter(d => d.kind === "كتاب شكر" && Number(d.months) > 0).sort((a, b) => a.date.localeCompare(b.date));
  const out = []; let b = base0;
  for (let i = 0; i < maxN; i++) {
    const from = i === 0 && e.lastAllowanceOrderDate > b ? e.lastAllowanceOrderDate : b;
    const dl = docs.filter(d => d.kind === "عقوبة" && d.date >= b && d.date < addMonths(b, nom)).reduce((s, d) => s + Number(d.months || 0), 0);
    let cr = 0; const th = [];
    for (const d of TH) { if (th.length >= 3) break; if (d.date >= from && d.date < addMonths(b, nom - cr + dl)) { cr += Number(d.months || 0); th.push(d); } }
    const due = addMonths(b, nom - cr + dl); out.push({ b, due, cr, dl, th });
    if (!upto || due > upto) break; b = due;
  }
  return out;
}
function dues(e) {
  const c = cfg(); const out = {};
  const docs = S.d.documents.filter(d => d.empId === e.id);
  const canc = cancelledIds();
  const sumAfter = (kind, base) => docs.filter(d => d.kind === kind && d.date >= base && !canc.has(d.id)).reduce((s, d) => s + Number(d.months || 0), 0);
  const mx = (a, b) => (b && b > a ? b : a); // كتاب الشكر السابق لتاريخ صدور أمر العلاوة/الترقية لا يُحتسب (منع صارم)
  if (e.birthDate) out.retire = addMonths(e.birthDate, 12 * Number(c.retirementAge || 60));
  else if (e.retireAt) out.retire = e.retireAt;   // تطبيق الموظفين: تاريخ الميلاد لا يُرسل إلى الإنترنت
  if (e.contractEnd) out.contract = e.contractEnd;
  if (e.employmentType === "ملاك دائم" && e.grade) {
    const baseA = e.lastAllowanceDate || e.hireDate;
    if (baseA) {
      // العلاوات المتراكمة (سيف 2026-12-24): كتب الدورة الأولى ما صدر قبل نهاية سنتها، وما بعدها لدورات العلاوات التالية
      const nom = Number(c.allowMonths || 12), AP = allowPoints(e, today()), cr = AP[0]?.cr || 0, dl = AP[0]?.dl || 0, ms = maxStageOf(e);
      // المدوّر من «تعديل راتب» قِدَم للعلاوة، على ألا يتجاوز مع كتب الشكر حدّ القِدَم في العلاوة الواحدة؛ وإلا يُرحَّل كله إلى العلاوة التالية (قرار سيف)
      const cy = Number(e.allowCarry?.days) || 0, capD = Number(c.carryCapMonths ?? 12) * 30;
      const used = !cy ? 0 : !cr ? Math.min(cy, capD) : cr * 30 + cy <= capD ? cy : 0;
      out.allow = Number(e.stage) >= ms ? null : addDays(addMonths(baseA, Number(c.allowMonths || 12) - cr + dl), -used);
      out.allowCredit = cr; out.allowDelay = dl; out.maxStage = Number(e.stage) >= ms; out.carry = cy; out.carryUsed = used;
      // سلسلة الاستحقاق دون توقف: كل علاوة تبدأ من استحقاق سابقتها، بكتب شكرها وعقوباتها في سنتها
      if (out.allow) { const t0 = today(), left = ms - Number(e.stage), ch = [out.allow, ...AP.slice(1).map(x => x.due)].slice(0, Math.max(1, left));
        out.allowChain = ch; out.allowDueN = ch.filter(x => x <= t0).length; }
    }
    const baseP = e.lastPromotionDate || e.hireDate; const yrs = Number(c.promoYears?.[e.grade] || 4);
    out.ceil = ceilOf(e) && Number(e.grade) <= ceilOf(e) ? ceilOf(e) : 0;
    if (isTrainee(e)) { out.trainee = true; out.confirm = trainEnd(e); if (certOf(e) === "dipl" && Number(e.grade) === 8) { out.promo = out.confirm; out.promoYears = 1; } }
    else if (baseP && Number(e.grade) > 1 && !out.ceil) {
      // منع صارم (سيف 2026-12-29): 3 كتب شكر حداً أعلى في كل سنة وظيفية تبدأ من تاريخ آخر ترقية (كتاب وزارة المالية ق802/66/29559 في 2018/12/24)، و12 في الترقية،
      // والكتاب يُحتسب إن صدر قبل الموعد بعد تقديمه بما سبقه من كتب
      const dl = sumAfter("عقوبة", baseP), from = mx(baseP, e.lastPromotionOrderDate), perY = {}, used = [];
      let cr = 0;
      docs.filter(d => d.kind === "كتاب شكر" && Number(d.months) > 0 && d.date >= from && !canc.has(d.id)).sort((a, b) => a.date.localeCompare(b.date)).forEach(d => {
        if (used.length >= PROMO_THANKS_MAX || d.date >= addMonths(baseP, yrs * 12 - cr + dl)) return;
        let y = 0; while (d.date >= addMonths(baseP, 12 * (y + 1))) y++;
        if ((perY[y] || 0) >= ALLOW_THANKS_MAX) return;
        perY[y] = (perY[y] || 0) + 1; used.push(d.id); cr += Number(d.months || 0); });
      out.promoThanks = used;
      // المدوّر يُحتسب للترفيع كاملاً بلا حد
      const cyP = S.d.promotions.filter(p => p.empId === e.id && p.kind === "تعديل راتب" && p.date >= baseP).reduce((s, p) => s + (Number(p.carryDays) || 0), 0);
      out.promo = addDays(addMonths(baseP, yrs * 12 - cr + dl), -cyP); out.promoCarry = cyP; out.promoYears = yrs; out.promoCredit = cr; out.promoDelay = dl;
    }
  }
  return out;
}
// العلاوة المستحقة غير الممنوحة (اقتراح سيف 2026-12-29): الرقم الكبير = العلاوة القادمة فعلاً، وتحته المستحقة وتاريخها والمدة
const allowOv = d => { const t = today(); if (!d.allow || d.allow > t) return null; return { nx: (d.allowChain || []).find(x => x > t), n: d.allowDueN || 1, first: d.allow }; };
const allowOvPill = o => o ? pill(`${o.n > 1 ? (o.n === 2 ? "علاوتان مستحقتان" : allowN(o.n) + " مستحقة") : "علاوة مستحقة"} منذ ${fmt(o.first)} · ${daysBetween(o.first, today())} يوم`, "bad") : "";
const allowLbl = d => { const o = allowOv(d); return o && o.nx ? "العلاوة القادمة" : dueLbl(d.allow, "العلاوة"); };
const allowVal = d => d.maxStage ? "استنفد المراحل" : !d.allow ? "—" : fmt(allowOv(d)?.nx || d.allow);
// موعد مضى ولم يُمنح: «المستحقة» لا «القادمة» (ملاحظة سيف 2026-12-29)
const dueLbl = (x, k) => `${k} ${x && x <= today() ? "المستحقة" : "القادمة"}`;
function dueState(s, soon = 60) { if (!s) return ["—", ""]; const d = daysBetween(today(), s); if (d <= 0) return ["مستحق منذ " + fmt(s), "bad"]; if (d <= soon) return [`بعد ${d} يوم`, "warn"]; return [fmt(s), "ok"]; }
function alertsList() {
  const out = []; const t = today();
  const pend = S.d.leaves.filter(l => l.status === "pending_paper");
  if (pend.length) out.push({ c: "var(--warn)", t: `${pend.length} طلب إجازة بانتظار تسليم الأصل الموقّع`, go: "#/leaves" });
  const iqA = inqItems("answered").length, iqO = inqItems("open").filter(x => inqOverdue(x.a, x.k)).length;
  if (iqA) out.push({ c: "var(--info)", t: `${iqA} استفسار بصمة أجاب عنه الموظف بانتظار القرار`, go: "#/attendance" });
  if (iqO) out.push({ c: "var(--bad)", t: `${iqO} استفسار بصمة تجاوز موعد الجواب`, go: "#/attendance" });
  const odS = S.d.leaves.filter(sickOverdue).length; if (odS) out.push({ c: "var(--bad)", t: `${odS} استمارة مرضية لم تُعد في موعدها`, go: "#/leaves" });
  let aD = 0, pD = 0;
  activeEmps().forEach(e => {
    const d = dues(e);
    if (d.allow && daysBetween(t, d.allow) <= 30) aD++;
    if (d.promo && daysBetween(t, d.promo) <= 30) pD++;
    if (d.contract && daysBetween(t, d.contract) <= 60) out.push({ c: "var(--bad)", t: `عقد ${e.name} ينتهي ${daysBetween(t, d.contract) <= 0 ? "منتهٍ" : "في " + fmt(d.contract)}`, go: `#/emp/${e.id}` });
    if (d.retire && daysBetween(t, d.retire) <= 365) out.push({ c: "var(--info)", t: `${e.name} يبلغ سن التقاعد في ${fmt(d.retire)}`, go: `#/emp/${e.id}` });
  });
  if (aD) out.push({ c: "var(--acc)", t: `${aD} موظف مستحق للعلاوة السنوية أو يستحقها خلال 30 يوماً`, go: "#/promotions" });
  const tD = activeEmps().filter(e => isTrainee(e) && daysBetween(t, trainEnd(e)) <= 30).length;
  if (tD) out.push({ c: "var(--info)", t: `${tD} موظف متدرب أكمل السنة التدريبية أو يكملها خلال 30 يوماً (بانتظار التثبيت)`, go: "#/promotions" });
  (S.d.exemptions || []).filter(x => x.to && x.to >= t && daysBetween(t, x.to) <= 7).forEach(x => out.push({ c: "var(--acc)", t: `السماح الخاص (${x.kind}) لـ ${emp(x.empId)?.name || ""} ينتهي في ${fmt(x.to)}`, go: `#/emp/${x.empId}` }));
  if (pD) out.push({ c: "var(--acc)", t: `${pD} موظف مستحق للترقية أو يستحقها خلال 30 يوماً`, go: "#/promotions" });
  if (isWorkday(t) && S.me.role !== "employee") { const n = activeEmps().filter(e => !attOn(e.id, t) && !leaveOn(e.id, t) && !dutyFull(e.id, t)).length; if (n) out.push({ c: "var(--pri2)", t: `لم يُسجَّل دوام ${n} موظف لهذا اليوم`, go: "#/attendance" }); }
  return out;
}

/* ================== مخططات SVG ================== */
function barChart(items, { h = 210, color = "#13756e", fmtV = v => num(v), max } = {}) {
  if (!items.length) return `<div class="empty">لا توجد بيانات</div>`;
  const W = Math.max(items.length * 46, 320), top = 22, bot = 46, ch = h - top - bot;
  const M = max ?? Math.max(...items.map(i => i.value), 1);
  const bw = W / items.length;
  let g = "";
  for (let k = 0; k <= 4; k++) { const y = top + ch - ch * k / 4; g += `<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="#e8eeec"/>`; }
  items.forEach((it, i) => {
    const bh = Math.max(ch * it.value / M, it.value ? 2 : 0), x = (items.length - 1 - i) * bw + bw * .2, y = top + ch - bh;
    g += `<rect x="${x}" y="${y}" width="${bw * .6}" height="${bh}" rx="4" fill="${it.color || color}"><title>${esc(it.label)}: ${fmtV(it.value)}</title></rect>`;
    g += `<text x="${x + bw * .3}" y="${y - 5}" text-anchor="middle" font-size="11" font-weight="700" fill="#33403e">${fmtV(it.value)}</text>`;
    g += `<text x="${x + bw * .3}" y="${top + ch + 16}" text-anchor="middle" font-size="10.5" fill="#66736f">${esc(it.label)}</text>`;
    if (it.sub) g += `<text x="${x + bw * .3}" y="${top + ch + 31}" text-anchor="middle" font-size="9.5" fill="#99a5a1">${esc(it.sub)}</text>`;
  });
  return `<div style="overflow-x:auto"><svg class="chart" viewBox="0 0 ${W} ${h}" style="min-width:${Math.min(items.length * 24, 900)}px;max-height:${h * 1.25}px">${g}</svg></div>`;
}
function donut(items) {
  const tot = items.reduce((s, i) => s + i.value, 0);
  if (!tot) return `<div class="empty">لا توجد بيانات</div>`;
  let a = -Math.PI / 2, p = "";
  items.forEach((it, i) => {
    const f = it.value / tot, a2 = a + f * Math.PI * 2, c = it.color || PALETTE[i % PALETTE.length];
    if (f >= .9999) p += `<circle cx="50" cy="50" r="38" fill="none" stroke="${c}" stroke-width="18"/>`;
    else { const L = f > .5 ? 1 : 0, x1 = 50 + 38 * Math.cos(a), y1 = 50 + 38 * Math.sin(a), x2 = 50 + 38 * Math.cos(a2), y2 = 50 + 38 * Math.sin(a2); p += `<path d="M${x1} ${y1}A38 38 0 ${L} 1 ${x2} ${y2}" fill="none" stroke="${c}" stroke-width="18"><title>${esc(it.label)}: ${it.value}</title></path>`; }
    a = a2;
  });
  return `<div class="donut-wrap"><svg viewBox="0 0 100 100">${p}<text x="50" y="49" text-anchor="middle" font-size="15" font-weight="800" fill="#1d2725">${num(tot)}</text><text x="50" y="62" text-anchor="middle" font-size="7" fill="#66736f">المجموع</text></svg>
  <div class="legend">${items.map((it, i) => `<span><i style="background:${it.color || PALETTE[i % PALETTE.length]}"></i>${esc(it.label)} — <b>${num(it.value)}</b> <span class="muted">(${Math.round(it.value / tot * 100)}%)</span></span>`).join("")}</div></div>`;
}
function hbars(items, { color, fmtV = v => num(v), max } = {}) {
  if (!items.length) return `<div class="empty">لا توجد بيانات</div>`;
  const M = max ?? Math.max(...items.map(i => i.value), 1);
  return `<div class="hbar">${items.map((it, i) => `<div class="r"><span title="${esc(it.label)}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.label)}</span><div class="tr"><div class="fl" style="width:${it.value / M * 100}%;background:${it.color || color || PALETTE[i % PALETTE.length]}"></div></div><span class="n">${fmtV(it.value)}</span></div>`).join("")}</div>`;
}
const countBy = (arr, fn) => { const m = {}; arr.forEach(x => { const k = fn(x) || "غير محدد"; m[k] = (m[k] || 0) + 1; }); return Object.entries(m).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value); };

/* ================== مكونات مشتركة ================== */
const avColor = s => PALETTE[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];
const person = (e, sub) => e ? `<div class="person"><div class="av" style="background:${avColor(e.name)}">${esc(e.name.trim()[0] || "?")}</div><div><b>${esc(e.name)}</b><small>${esc(sub ?? (e.jobTitle || "") + " · " + deptName(e.deptId))}</small></div></div>` : "—";
const pill = (t, c = "") => `<span class="pill ${c}">${esc(t)}</span>`;
const kpi = (l, v, s = "", c = "var(--pri)", go = "") => `<div class="kpi" style="--c:${c}" ${go ? `data-go="${go}"` : ""}><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
const tabs = (key, list) => { const cur = S.sub[key] || list[0][0]; return `<div class="tabs">${list.map(([k, l]) => `<button data-tab="${key}:${k}" class="${cur === k ? "on" : ""}">${l}</button>`).join("")}</div>`; };
const curTab = (key, def) => S.sub[key] || def;
function table(head, rows, empty = "لا توجد سجلات") { return `<div class="tbl-wrap"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.length ? rows.join("") : `<tr><td colspan="${head.length}" class="empty">${empty}</td></tr>`}</tbody></table></div>`; }
const empOptions = (sel, list = activeEmps()) => opts([...list].sort((a, b) => a.name.localeCompare(b.name, "ar")).map(e => [e.id, `${e.name} (${e.empNo || ""})`]), sel, "— اختر الموظف —");
function csv(name, head, rows) {
  // التصدير ملف Excel حقيقي (xlsx) بأعمدة مضبوطة؛ ملف CSV كان يظهر في عمود واحد على حواسيب الإعداد العربي
  if (typeof xlSave === "function") return xlSave(name, head, rows);
  const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const txt = "﻿" + [head, ...rows].map(r => r.map(q).join(",")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/csv;charset=utf-8" })); a.download = name + ".csv"; a.click();
}

/* ================== الصلاحيات واللوحات ================== */
const PERMS = { employees: "بيانات الموظفين (الذاتية)", attendance: "الدوام والبصمة", leaves: "الإجازات", promotions: "العلاوات والترقيات", documents: "كتب الشكر والعقوبات والأوامر", incoming: "الكتب الواردة", reports: "التقارير", salary: "الرواتب والاستقطاعات (التخطيط المالي)" };
const PRESETS = [["موظف الإجازات", ["leaves"]], ["موظف البصمة والدوام", ["attendance"]], ["موظف العلاوات والترقيات", ["promotions"]], ["موظف الكتب والأوامر", ["documents"]], ["موظف الذاتية", ["employees"]], ["موظف التخطيط المالي", ["salary"]], ["موظف موارد بشرية (كل الأقسام)", Object.keys(PERMS)]];
const myPerms = () => S.me?.role === "admin" ? Object.keys(PERMS) : (S.me?.perms || []);
const can = p => S.me?.role === "admin" || (S.me?.role === "hr" && myPerms().includes(p));
// موظف العلاوات يسجّل كتب الشكر والعقوبات والأوامر أيضاً لأنها تؤثر مباشرة في العلاوة والترقية
const canDocs = () => can("documents") || can("promotions");
function roleLabel(u) {
  if (u.role !== "hr") return ROLE[u.role];
  const ps = [...(u.perms || [])].sort().join(",");
  const pr = PRESETS.find(([, l]) => [...l].sort().join(",") === ps);
  return pr ? pr[0] : (u.perms || []).length ? "موظف: " + u.perms.map(x => PERMS[x].split(" (")[0]).join(" + ") : "بدون صلاحيات";
}
function navFor() {
  // مدير الموارد البشرية وموظفوها ومدير المركز: صفحات شؤونهم الوظيفية (ملفي، إجازاتي، دوامي) إن كان الحساب مرتبطًا بملف موظف
  const own = ["admin", "hr", "manager"].includes(S.me.role) && S.me.empId;
  // تُجمع في عنصر واحد «حسابي» يفتح على شريط تنقّل سفلي (ملفي، إجازاتي، دوامي)
  const mine = own ? [["me", "حسابي", "me"]] : [];
  if (S.me.role === "manager") { const p = PAGES.manager.filter(x => x[0] !== "myleaves"); return own ? [...p.slice(0, 3), ...mine, ...p.slice(3)] : PAGES.manager; }
  if (S.me.role !== "hr") { const p = PAGES[S.me.role]; return mine.length ? [...p.slice(0, 4), ...mine, ...p.slice(4)] : p; }
  const all = PAGES.hr; const out = [["home", "لوحتي", "home"], all[1]];
  [["attendance", "attendance"], ["leaves", "leaves"], ["promotions", "promotions"], ["documents", "documents"], ["reports", "reports"]].forEach(([pg, pm]) => { if (pg === "documents" ? (can("employees") || can("incoming") || (can("documents") && !can("promotions"))) : can(pm)) out.push(all.find(x => x[0] === pg)); if (pg === "leaves") out.push(...mine); });
  return out;
}

/* ================== الصفحات ================== */
const MINE = [["me", "ملفي", "me"], ["myleaves", "إجازاتي", "leave"], ["myatt", "دوامي", "clock"]];
const ownAcc = () => ["admin", "hr", "manager"].includes(S.me?.role) && !!S.me?.empId;
const PAGES = {
  admin: [["home", "الرئيسية", "home"], ["oversight", "الرقابة", "eye"], ["employees", "الموظفون", "users"], ["attendance", "الدوام والحضور", "clock"], ["leaves", "الإجازات", "leave"], ["promotions", "العلاوات والترقيات", "up"], ["documents", "الصادر والوارد", "doc"], ["reports", "التقارير", "chart"], ["settings", "الإعدادات", "gear"]],
  hr: [["home", "الرئيسية", "home"], ["employees", "الموظفون", "users"], ["attendance", "الدوام والحضور", "clock"], ["leaves", "الإجازات", "leave"], ["promotions", "العلاوات والترقيات", "up"], ["documents", "الصادر والوارد", "doc"], ["reports", "التقارير", "chart"]],
  employee: [["home", "ملفي", "me"], ["myleaves", "إجازاتي", "leave"], ["myatt", "دوامي", "clock"]],
  head: [["home", "ملفي", "me"], ["myleaves", "إجازاتي", "leave"], ["unit", "إجازات الشعبة", "users"], ["myatt", "دوامي", "clock"]],
  manager: [["home", "الرئيسية", "home"], ["employees", "الموظفون", "users"], ["leaves", "الإجازات", "leave"], ["myleaves", "إجازاتي", "me"], ["reports", "التقارير", "chart"]],
};

function keepTabs(k, sl) { requestAnimationFrame(() => document.querySelectorAll(".tabs").forEach(bar => { const on = bar.querySelector("button.on"); if (!on) return;
  if (k && sl != null && bar.querySelector(`[data-tab^="${k}:"]`)) bar.scrollLeft = sl;
  const r = on.getBoundingClientRect(), br = bar.getBoundingClientRect(); if (r.left < br.left || r.right > br.right) bar.scrollLeft += r.left < br.left ? r.left - br.left - 16 : r.right - br.right + 16; })); }
function render() { setTimeout(() => keepTabs(), 0);
  const root = $("#root");
  if (typeof asFab === "function") asFab();   // أيقونة المساعد الإداري العائمة
  if (!S.me) return renderLogin(root);
  const [page, param] = (location.hash.replace(/^#\//, "") || "home").split("/");
  const allowed = navFor().map(p => p[0]).concat(["admin", "hr", "manager"].includes(S.me.role) ? ["emp"] : [], ownAcc() ? ["myleaves", "myatt"] : []);
  const pg = allowed.includes(page) ? page : "home", inMine = ownAcc() && MINE.some(x => x[0] === pg);
  const title = pg === "emp" ? "ملف الموظف" : inMine ? "حسابي · " + MINE.find(x => x[0] === pg)[1] : navFor().find(p => p[0] === pg)?.[1];
  const pend = can("leaves") ? S.d.leaves.filter(l => l.status === "pending_paper" || sickOverdue(l)).length : 0;
  root.innerHTML = `<div class="app"><aside class="side" id="side">
    <div class="brand">${logoHTML()}<div><b>${esc(cfg().centerName)}</b></div></div>
    <nav class="nav">${navFor().map(([k, l, ic]) => `<a href="#/${k}" class="${(pg === k || (pg === "emp" && k === "employees") || (inMine && k === "me")) ? "on" : ""}">${icon(ic)}<span>${l}</span>${k === "leaves" && pend ? `<span class="badge">${pend}</span>` : ""}</a>`).join("")}</nav>
    <div class="me"><b>${esc(S.me.name || S.me.username)}</b><span class="small" style="color:#9fc9c3">${roleLabel(S.me)}</span></div></aside>
    <div class="main"><header class="top"><button class="menu-btn" id="menu" aria-label="القائمة">${icon("menu", 24)}</button>
      <button class="hbrand hme" id="hav" title="الملف الشخصي" aria-label="الملف الشخصي"><span class="hav" id="havi">${avatarHTML()}</span><span class="htx"><b class="hname">${esc(S.me.name || S.me.username)}</b><small class="hrole">${esc(roleLabel(S.me))}</small><small class="hsys">نظام إدارة الموارد البشرية</small></span></button>
      <span class="hright"><span class="date">${longDate(today())}</span><button class="hib hbell" id="hbell" title="الإشعارات" aria-label="الإشعارات"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg><span class="nbadge" id="nbadge"></span></button><button class="hib" id="hlogout" title="تسجيل الخروج" aria-label="تسجيل الخروج"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg></button></span></header>
    <div class="ptitle"><h2>${title}</h2><span class="pwho">${esc(S.me.name || S.me.username)} · ${roleLabel(S.me)}</span></div>
    <div class="content" id="view"></div>${inMine ? `<nav class="botnav">${MINE.map(([k, l, ic]) => `<a href="#/${k}" class="${pg === k ? "on" : ""}">${icon(ic, 22)}<span>${l}</span></a>`).join("")}</nav>` : ""}</div></div>`;
  $("#hlogout").onclick = guard(async () => { await api("POST", "/api/logout"); S.me = null; location.hash = ""; render(); });
  $("#hbell").onclick = e => { e.stopPropagation(); openBell(); };
  $("#hav").onclick = openProfile;
  bellSync();
  $("#menu").onclick = () => { $("#side").classList.add("open"); const s = document.createElement("div"); s.className = "scrim"; s.onclick = () => { $("#side").classList.remove("open"); s.remove(); }; document.body.appendChild(s); };
  const v = $("#view");
  ({ home: ["employee", "head"].includes(S.me.role) ? pgMyHome : S.me.role === "hr" ? pgClerkHome : S.me.role === "admin" ? pgAdminHome : pgHome, unit: pgUnitLeaves, me: pgMyHome, employees: pgEmployees, emp: () => pgEmp(v, param), attendance: pgAttendance, leaves: pgLeaves, promotions: pgPromotions, oversight: pgOversight, documents: pgDocuments, reports: pgReports, settings: pgSettings, myleaves: pgMyLeaves, myatt: pgMyAtt })[pg](v, param);
  v.onclick = e => {
    const t = e.target.closest("[data-tab]"); if (t) { const [k, val] = t.dataset.tab.split(":"), sl = t.parentElement.scrollLeft; S.sub[k] = val; render(); keepTabs(k, sl); return; }
    const g = e.target.closest("[data-go]"); if (g && !e.target.closest("button,a,input,select")) location.hash = g.dataset.go;
  };
  $$(".scrim").forEach(s => s.remove());
}
window.addEventListener("hashchange", () => { if (S.me) { $("#npanel")?.remove(); render(); window.scrollTo(0, 0); } });
document.addEventListener("visibilitychange", () => { if (!document.hidden && LIVE.dirty && S.me && !$(".modal-bg")) { LIVE.dirty = false; render(); } });

function renderLogin(root) {
  root.innerHTML = `<div class="login-wrap"><form class="login" id="lf"><div class="logos">${logoHTML()}<img src="assets/moh-logo.png" class="logo" alt="" onerror="this.remove()"></div>
  <h1>${esc(DEFAULTS.centerName)}</h1><div class="sub">نظام إدارة الموارد البشرية</div>
  <label>اسم المستخدم أو الرقم الوظيفي</label><input name="username" autocomplete="username" autocapitalize="none" value="${esc(localStorage.getItem("hr_user") || "")}" required>
  <label>كلمة المرور</label><input name="password" type="password" autocomplete="current-password" required>
  <div class="center"><button class="btn">تسجيل الدخول</button></div><div class="err" id="lerr"></div><div class="credit login-credit">فكرة وتصميم وتنفيذ <b>سيف الباوي</b></div></form></div>`;
  $("#lf").onsubmit = async e => {
    e.preventDefault(); $("#lerr").textContent = "";
    try { const fv = formVals(e.target), r = await api("POST", "/api/login", fv); S.me = r.user;
      try { localStorage.setItem("hr_user", fv.username); if (window.PasswordCredential && navigator.credentials) navigator.credentials.store(new PasswordCredential({ id: fv.username, password: fv.password, name: r.user?.name || fv.username })).catch(() => { }); } catch (x) { } // يعرض المتصفح حفظ كلمة المرور
      await load(); render(); if (S.me.mustChange) changePassword(true); }
    catch (er) { const le = $("#lerr"); if (le) le.textContent = er.message; else toast(er.message, true); }
  };
}
function changePassword(forced) {
  modal({
    title: forced === true ? "يرجى تغيير كلمة المرور الأولية" : "تغيير كلمة المرور", size: "sm",
    body: `<div class="form" style="grid-template-columns:1fr"><div><label>كلمة المرور الحالية</label><input type="password" name="old"></div><div><label>كلمة المرور الجديدة (6 أحرف على الأقل)</label><input type="password" name="new"></div><div><label>تأكيد كلمة المرور الجديدة</label><input type="password" name="new2"></div></div>`,
    onOk: async el => { const v = formVals(el); if (v.new !== v.new2) throw new Error("كلمتا المرور غير متطابقتين"); await api("POST", "/api/password", v); toast("تم تغيير كلمة المرور"); }
  });
}

/* ================== الإشعارات والصورة الشخصية ================== */
// كل إشعار يحمل kind يحدد الصفحة التي يفتحها حسب دور المستخدم
const NGO = { remind: () => (S.sub.dc = "rem", "#/documents"), mysec: () => ["employee", "head"].includes(S.me.role) ? "#/home" : "#/me", oversight: () => "#/oversight", attfix: () => "#/attendance", restcomp: () => "#/home", sinq: () => "#/home", sup: () => S.me.role === "head" ? "#/unit" : "#/home", myleave: () => "#/myleaves", hrleave: () => "#/leaves", myinq: () => "#/myatt", hrinq: () => "#/attendance",
  myfile: () => ["employee", "head"].includes(S.me.role) ? "#/home" : "#/me", hr_employees: n => n.ref && emp(n.ref) ? "#/emp/" + n.ref : "#/employees", hr_leaves: () => "#/leaves", hr_attendance: () => "#/attendance",
  hr_promotions: () => "#/promotions", hr_documents: () => canSeePromo() ? (S.sub.pr = "docs", "#/promotions") : "#/documents", hr_exemptions: () => "#/attendance", hr_duties: () => "#/attendance" };
const notifs = () => S.d?.notifs || [];
const unreadN = () => notifs().filter(n => !n.read).length;
const nGo = n => (NGO[n.kind] || (() => "#/home"))(n);
const nSub = n => [typeof TYPES !== "undefined" && n.lt && TYPES[n.lt] ? TYPES[n.lt].n : "", /^\d{4}-\d\d-\d\d$/.test(n.text || "") ? fmt(n.text) : n.text].filter(Boolean).join(" · ");
function ago(at) {
  const t = new Date(String(at).replace(" ", "T")), m = Math.round((Date.now() - t) / 60000);
  if (!(m >= 0)) return "";
  if (m < 1) return "الآن"; if (m < 60) return `منذ ${m} د`; if (m < 1440) return `منذ ${Math.round(m / 60)} س`;
  return `${fmt(ymd(t))} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
}
function avatarHTML(big) {
  const a = S.d?.avatar, nm = (S.me?.name || S.me?.username || "؟").trim();
  return a ? `<img src="${esc(a)}" alt="">` : `<span class="ini${big ? " big" : ""}">${esc(nm.charAt(0))}</span>`;
}
let NSEEN = null;
// تحديث عدّاد الجرس وشارة أيقونة التطبيق، وإظهار إشعار في الهاتف لكل إشعار جديد
function bellSync() {
  if (!S.me || !S.d) return;
  const n = unreadN(), b = $("#nbadge");
  if (b) { b.textContent = n > 99 ? "99+" : n; b.style.display = n ? "" : "none"; }
  document.title = (n ? `(${n}) ` : "") + "دوامي";
  try { if ("setAppBadge" in navigator) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => { }); } catch (e) { }
  const key = "hrn_" + S.me.id;
  if (NSEEN === null) { try { NSEEN = new Set(JSON.parse(localStorage.getItem(key) || "[]")); } catch (e) { NSEEN = new Set(); } }
  const fresh = notifs().filter(x => !x.read && !NSEEN.has(x.id));
  fresh.forEach(x => NSEEN.add(x.id));
  try { localStorage.setItem(key, JSON.stringify([...NSEEN].slice(-300))); } catch (e) { }
  sysNotify(fresh, n);
}
async function swReg() { try { return "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : null; } catch (e) { return null; } }
async function sysNotify(fresh, n) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const reg = await swReg(); if (!reg) return;
  if (!n) { (await reg.getNotifications().catch(() => [])).forEach(x => x.close()); return; }   // قُرئ الكل: تُزال من الهاتف فتختفي النقطة عن الأيقونة
  const live = new Set(notifs().filter(x => !x.read).map(x => x.id));
  (await reg.getNotifications().catch(() => [])).forEach(x => { if (x.tag && !live.has(x.tag)) x.close(); });
  if (!document.hidden) return;   // التطبيق مفتوح أمامه: يكفي الجرس
  for (const x of fresh.slice(0, 5)) reg.showNotification(x.title, { body: nSub(x) || "دوامي", tag: x.id, icon: "icon-192.png", badge: "icon-192.png", data: { go: nGo(x) }, lang: "ar", dir: "rtl" }).catch(() => { });
}
async function askNotifyPerm() {
  if (!("Notification" in window)) return toast("هذا المتصفح لا يدعم إشعارات الهاتف", true);
  const p = await Notification.requestPermission().catch(() => "denied");
  if (p === "granted") toast("فُعّلت إشعارات الهاتف"); else toast("لم يُسمح بالإشعارات. فعّلها من إعدادات المتصفح للموقع.", true);
  openBell();
}
async function markRead(ids) {
  const all = !ids; notifs().forEach(x => { if (all || ids.includes(x.id)) x.read = true; });
  bellSync();
  try { await api("POST", "/api/notifs/read", all ? { all: true } : { ids }); } catch (e) { }
}
function openBell() {
  const old = $("#npanel"); if (old) { old.remove(); return; }
  const list = notifs(), perm = "Notification" in window ? Notification.permission : "na";
  const p = document.createElement("div"); p.id = "npanel"; p.className = "npanel";
  p.innerHTML = `<div class="nhead"><b>الإشعارات</b>${unreadN() ? `<button class="lnk" id="nall">تعليم الكل كمقروء</button>` : ""}</div>
    ${perm === "default" ? `<div class="nperm">لتصلك الإشعارات على الهاتف وتظهر على أيقونة التطبيق <button class="btn sm" id="nperm">فعّل إشعارات الهاتف</button></div>` : perm === "denied" ? `<div class="nperm">إشعارات الهاتف محظورة لهذا الموقع؛ فعّلها من إعدادات المتصفح ← إعدادات الموقع ← الإشعارات.</div>` : ""}
    <div class="nlist">${list.length ? list.map(n => `<a class="nitem${n.read ? "" : " un"}" data-n="${esc(n.id)}" href="${nGo(n)}"><b>${esc(n.title)}</b>${nSub(n) ? `<span>${esc(nSub(n))}</span>` : ""}<small>${ago(n.at)}</small></a>`).join("") : `<div class="empty">لا توجد إشعارات</div>`}</div>`;
  document.body.appendChild(p);
  const close = e => { if (!p.contains(e.target)) { p.remove(); document.removeEventListener("click", close, true); } };
  setTimeout(() => document.addEventListener("click", close, true));
  p.onclick = e => {
    const a = e.target.closest(".nitem"); if (a) { markRead([a.dataset.n]); p.remove(); document.removeEventListener("click", close, true); }
  };
  const na = $("#nall", p); if (na) na.onclick = () => { markRead(); p.remove(); openBell(); };
  const np = $("#nperm", p); if (np) np.onclick = () => { p.remove(); askNotifyPerm(); };
}
// تصغير الصورة إلى مربع 256 بكسل (JPEG) قبل حفظها
function shrinkImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const s = Math.min(im.width, im.height), c = document.createElement("canvas"); c.width = c.height = 256;
      c.getContext("2d").drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, 256, 256);
      URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", 0.82));
    };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error("تعذّرت قراءة الصورة")); };
    im.src = url;
  });
}
function openProfile() {
  const e = S.me.empId ? emp(S.me.empId) : null;
  modal({
    title: "الملف الشخصي", size: "sm",
    body: `<div class="prof"><div class="pav" id="pav">${avatarHTML(true)}</div>
      <b>${esc(S.me.name || S.me.username)}</b><span class="small">${esc(roleLabel(S.me))}${e?.jobTitle ? " · " + esc(e.jobTitle) : ""}</span>
      <div class="toolbar" style="justify-content:center"><label class="btn sm">تغيير الصورة<input type="file" accept="image/*" id="pfile" hidden></label>${S.d?.avatar ? `<button class="btn sm sec" id="pdel">إزالة الصورة</button>` : ""}</div>
      <div class="toolbar" style="justify-content:center"><button class="btn sm sec" id="ppw">كلمة المرور</button><button class="btn sm sec" id="pnot">إشعارات الهاتف</button></div></div>`,
    onMount: el => {
      const save = async img => { await api("POST", "/api/avatar", { img }); S.d.avatar = img; $("#pav", el).innerHTML = avatarHTML(true); const h = $("#havi"); if (h) h.innerHTML = avatarHTML(); toast(img ? "حُفظت الصورة" : "أُزيلت الصورة"); };
      $("#pfile", el).onchange = async ev => { const f = ev.target.files[0]; if (!f) return; try { await save(await shrinkImage(f)); } catch (er) { toast(er.message, true); } };
      const d = $("#pdel", el); if (d) d.onclick = async () => { try { await save(""); d.remove(); } catch (er) { toast(er.message, true); } };
      $("#ppw", el).onclick = () => { $$(".modal-bg").forEach(m => m.remove()); changePassword(); };
      $("#pnot", el).onclick = () => { $$(".modal-bg").forEach(m => m.remove()); "Notification" in window && Notification.permission === "default" ? askNotifyPerm() : openBell(); };
    }
  });
}
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", e => { if (e.data && e.data.go) location.hash = e.data.go; });

/* ---------- لوحة مدير الموارد البشرية: أقسام مرتبة بنمط لوحة الموظف (طلب سيف 2026-12-24) ---------- */
function pgAdminHome(v) {
  const t = today(), act = activeEmps(), wd = isWorkday(t);
  const sec = (title, ic, color, kpis, body, actions) => `<div class="card" style="border-top:4px solid ${color}"><h3>${icon(ic)} ${title}<span class="sp"></span>${actions || ""}</h3><div class="kpis" style="margin-bottom:${body ? 14 : 0}px">${kpis}</div>${body || ""}</div>`;
  const present = act.filter(e => ["حاضر", "متأخر"].includes(attOn(e.id, t)?.status)).length, lvT = act.filter(e => leaveOn(e.id, t)), du = act.filter(e => dutiesOn(e.id, t).length).length;
  // 1. اليوم في المركز
  const today1 = sec("اليوم في المركز", "home", "var(--pri)",
    kpi("الموظفون المستمرون", num(act.length), "", "var(--pri)", "#/employees") +
    kpi("الحاضرون اليوم", num(present), wd ? `نسبة ${act.length ? Math.round(present / act.length * 100) : 0}%` : "يوم عطلة", "var(--ok)", "#/attendance") +
    kpi("المجازون اليوم", num(lvT.length), "", "var(--info)", "#/leaves") + kpi("في واجب رسمي", num(du), "", "var(--acc)", "#/attendance"),
    lvT.length ? `<details class="hm-more"><summary>المجازون اليوم (${lvT.length})</summary>${table(["الموظف", "النوع", "إلى"], lvT.map(e => { const l = leaveOn(e.id, t); return `<tr data-go="#/emp/${e.id}" style="cursor:pointer"><td>${person(e)}</td><td>${pill(tn(l), "info")}</td><td>${fmt(l.to)}</td></tr>`; }), "")}</details>` : "");
  // 2. الرقابة: ما تأخّر عند موظفي الموارد البشرية
  const L = ovLate(), oc = k => L.filter(x => x.k === k).length;
  const ov = sec("ما تأخّر عند الموظفين", "eye", L.length ? "var(--bad)" : "var(--ok)",
    Object.entries(OVK).map(([k, n]) => kpi(n, num(oc(k)), "", oc(k) ? "var(--bad)" : "var(--ok)", "#/oversight").replace('<div class="kpi"', `<div class="kpi" data-ovk="${k}"`)).join(""),
    L.length ? "" : `<div class="lmsg ok">لا متأخرات، كل شيء في موعده 👍</div>`, `<a class="btn sm sec" href="#/oversight">عرض الكل</a>`);
  // 3. الإجازات
  const lv = sec("الإجازات", "leave", "var(--info)", leaveClerkKpis().html, "", `<a class="btn sm sec" href="#/leaves">عرض الكل</a>`);
  // 4. العلاوات والترقيات
  const perm = act.filter(e => e.employmentType === "ملاك دائم" && e.grade).map(e => ({ e, d: dues(e) }));
  const dueA = perm.filter(x => x.d.allow && x.d.allow <= t).length, dueP = perm.filter(x => x.d.promo && x.d.promo <= t).length;
  const soon = perm.filter(x => (x.d.allow && x.d.allow > t && daysBetween(t, x.d.allow) <= 30) || (x.d.promo && x.d.promo > t && daysBetween(t, x.d.promo) <= 30)).length;
  const ctr = act.filter(e => e.contractEnd && daysBetween(t, e.contractEnd) <= 60).length, trn = act.filter(e => isTrainee(e) && daysBetween(t, trainEnd(e)) <= 30).length;
  const ret = act.filter(e => { const r = dues(e).retire; return r && daysBetween(t, r) <= 365; }).length;
  const pr = sec("العلاوات والترقيات", "up", "var(--acc)",
    kpi("علاوات مستحقة الآن", num(dueA), "", dueA ? "var(--bad)" : "var(--ok)", "#/promotions") + kpi("ترقيات مستحقة الآن", num(dueP), "", dueP ? "var(--bad)" : "var(--ok)", "#/promotions") +
    kpi("تستحق خلال 30 يوماً", num(soon), "", "var(--warn)", "#/promotions") + kpi("عقود تنتهي خلال 60 يوماً", num(ctr), "", ctr ? "var(--bad)" : "var(--ok)", "#/promotions") +
    kpi("متدربون بانتظار التثبيت", num(trn), "", "var(--info)", "#/promotions") + kpi("يتقاعدون خلال سنة", num(ret), "", "var(--mut)", "#/promotions"),
    "", `<a class="btn sm sec" href="#/promotions">عرض الكل</a>`);
  // 5. الدوام والبصمة
  const bio = S.d.attendance.filter(a => a.source?.startsWith("بصمة")).map(a => a.date).sort().at(-1);
  const rec = act.filter(e => attOn(e.id, t)).length, late = act.filter(e => attOn(e.id, t)?.status === "متأخر").length, inq = inqCandidates().length, inqA = inqItems("answered").length;
  const at = sec("الدوام والبصمة", "clock", "var(--pri2)",
    kpi("آخر يوم مستورد من البصمة", bio ? fmt(bio) : "لا يوجد", bio && wd && bio < lastWorkdays(2)[1] ? pill("يحتاج استيراداً", "bad") : "", bio ? "var(--ok)" : "var(--bad)", "#/attendance") +
    kpi("سُجِّل دوامهم اليوم", `${rec} / ${act.length}`, wd ? "" : "يوم عطلة", "var(--pri)", "#/attendance") + kpi("متأخرون اليوم", num(late), "", "var(--warn)", "#/attendance") +
    kpi("مخالفات بصمة بلا استفسار", num(inq), "", inq ? "var(--bad)" : "var(--ok)", "#/attendance") + kpi("استفسارات بانتظار القرار", num(inqA), "", "var(--info)", "#/attendance"),
    "", `<a class="btn sm sec" href="#/attendance">عرض الكل</a>`);
  // 6. الإحصاءات: مطوية في الأسفل
  const wds = []; let d = t; while (wds.length < 12) { if (isWorkday(d)) wds.unshift(d); d = addDays(d, -1); }
  const series = wds.map(x => { const n = act.length || 1; const p = act.filter(e => ["حاضر", "متأخر"].includes(attOn(e.id, x)?.status)).length; return { label: x.slice(8) + "/" + x.slice(5, 7), sub: DAYS[parse(x).getDay()], value: Math.round(p / n * 100) }; });
  const st = `<details class="card hm-more"><summary>${icon("chart")} إحصاءات الملاك والحضور</summary>
    <h3 class="small">نسبة الحضور — آخر 12 يوم دوام</h3>${barChart(series, { fmtV: v => v + "%", max: 100 })}
    <div class="grid g2"><div><h3 class="small">حسب الفئة الوظيفية</h3>${donut(countBy(act, e => e.category))}</div><div><h3 class="small">حسب الوحدة</h3>${hbars(countBy(act, e => e.deptId ? deptName(e.deptId) : "بلا وحدة"))}</div></div></details>`;
  v.innerHTML = `<div class="card" style="background:var(--pri-soft);border-color:#c5e0dc"><b>أهلاً ${esc(S.me.name || S.me.username)}</b> — ${esc(roleLabel(S.me))}. <span class="muted">نظرة على عمل الموارد البشرية كله، واضغط أي بطاقة لتفاصيلها.</span></div>
  ${!wd ? `<div class="card" style="background:var(--acc-soft);border-color:#ecd9b0"><b>اليوم ${isWeekend(t) ? "عطلة نهاية الأسبوع" : "عطلة: " + esc(closureOn(t).reason)}</b> — لا يُحتسب فيه دوام أو غياب.</div>` : ""}
  ${supCard()}${sqAdminCard()}${remCard()}${today1}${ov}${lv}${pr}${at}${st}`;
  $$("[data-ovk]", v).forEach(x => x.addEventListener("click", () => { S.sub.ovl = x.dataset.ovk; }, true));
  remBind(v); $$("[data-rmgo]", v).forEach(a => a.addEventListener("click", () => { S.sub.dc = "rem"; }, true));
}

/* ---------- الرئيسية ---------- */
function pgHome(v) {
  const t = today(), act = activeEmps();
  const present = act.filter(e => ["حاضر", "متأخر"].includes(attOn(e.id, t)?.status)).length;
  const onLv = act.filter(e => leaveOn(e.id, t)).length;
  const pend = S.d.leaves.filter(l => l.status === "pending_paper").length;
  const dueN = act.filter(e => { const d = dues(e); return (d.allow && daysBetween(t, d.allow) <= 30) || (d.promo && daysBetween(t, d.promo) <= 30); }).length;
  const wd = []; let d = t; while (wd.length < 12) { if (isWorkday(d)) wd.unshift(d); d = addDays(d, -1); }
  const series = wd.map(x => { const n = act.length || 1; const p = act.filter(e => ["حاضر", "متأخر"].includes(attOn(e.id, x)?.status)).length; return { label: x.slice(8) + "/" + x.slice(5, 7), sub: DAYS[parse(x).getDay()], value: Math.round(p / n * 100) }; });
  const al = alertsList();
  const todayLeaves = act.filter(e => leaveOn(e.id, t));
  v.innerHTML = `${["manager", "admin"].includes(S.me.role) ? supCard() : ""}${S.me.role === "manager" ? restCompCard() : ""}
  ${!isWorkday(t) ? `<div class="card" style="background:var(--acc-soft);border-color:#ecd9b0"><b>اليوم ${isWeekend(t) ? "عطلة نهاية الأسبوع" : "عطلة: " + esc(closureOn(t).reason)}</b> — لا يُحتسب فيه دوام أو غياب.</div>` : ""}
  <div class="kpis">
    ${kpi("الموظفون المستمرون", num(act.length), `${num(S.d.employees.length)} في السجل الكلي`, "var(--pri)", "#/employees")}
    ${kpi("الحاضرون اليوم", num(present), isWorkday(t) ? `نسبة ${act.length ? Math.round(present / act.length * 100) : 0}%` : "يوم عطلة", "var(--ok)", "#/attendance")}
    ${kpi("المجازون اليوم", num(onLv), "إجازات موافق عليها", "var(--info)", "#/leaves")}
    ${kpi("إجازات بانتظار الأصل الموقّع", num(pend), "استمارة وزارية", "var(--warn)", "#/leaves")}
    ${kpi("استحقاقات قريبة", num(dueN), "علاوة أو ترقية خلال 30 يوماً", "var(--acc)", "#/promotions")}
  </div>
  <div class="grid g2">
    <div class="card"><h3>نسبة الحضور — آخر 12 يوم دوام</h3>${barChart(series, { fmtV: v => v + "%", max: 100 })}</div>
    <div class="card"><h3>التنبيهات <span class="sp pill ${al.length ? "warn" : "ok"}">${al.length}</span></h3>
      <div class="alerts">${al.length ? al.slice(0, 9).map(a => `<div class="alert" style="--c:${a.c}" data-go="${a.go}"><span class="dot"></span><span class="t">${esc(a.t)}</span><a href="${a.go}" class="small">عرض</a></div>`).join("") : `<div class="empty">لا توجد تنبيهات</div>`}</div></div>
  </div>
  <div class="grid g2">
    <div class="card"><h3>الموظفون حسب الفئة الوظيفية</h3>${donut(countBy(act, e => e.category))}</div>
    <div class="card"><h3>الموظفون حسب الوحدة</h3>${hbars(countBy(act, e => deptName(e.deptId)))}</div>
  </div>
  <div class="card"><h3>المجازون اليوم</h3>${table(["الموظف", "نوع الإجازة", "من", "إلى"], todayLeaves.map(e => { const l = leaveOn(e.id, t); return `<tr><td>${person(e)}</td><td>${pill(l.type, "info")}</td><td>${fmt(l.from)}</td><td>${fmt(l.to)}</td></tr>`; }), "لا يوجد مجازون اليوم")}</div>`;
}

/* ---------- الموظفون ---------- */
const EMP_FIELDS = () => {
  const c = cfg();
  return [
    ["sect", "البيانات الشخصية"],
    ["name", "الاسم الرباعي واللقب", "text", null, 1, 1], ["empNo", "الرقم الوظيفي", "text", null, 1], ["gender", "الجنس", "select", ["ذكر", "أنثى"], 1],
    ["birthDate", "تاريخ الميلاد", "date"], ["motherName", "اسم الأم الثلاثي", "text"], ["marital", "الحالة الزوجية", "select", ["أعزب", "متزوج", "مطلق", "أرمل"]],
    ["children", "عدد الأطفال", "number"], ["phone", "رقم الهاتف", "tel"], ["address", "عنوان السكن", "text"], ["nationalId", "رقم البطاقة الوطنية", "text"],
    ["sect", "البيانات الوظيفية"],
    ["jobTitle", "العنوان الوظيفي", "text", null, 1], ["divId", "الشعبة", "select", (c.divisions || []).map(d => [d.id, d.name]), 1], ["deptId", "الوحدة", "select", S.d.departments.map(d => [d.id, d.name]), 1], ["category", "الفئة الوظيفية", "select", c.categories, 1],
    ["qualification", "التحصيل الدراسي", "text"], ["specialty", "الاختصاص الدقيق", "text"], ["employmentType", "نوع التعيين", "select", c.employmentTypes, 1],
    ["hireDate", "تاريخ التعيين", "date", null, 1], ["centerJoinDate", "تاريخ المباشرة في المركز", "date"], ["contractEnd", "تاريخ انتهاء العقد (لغير الملاك)", "date"],
    ["status", "الحالة الوظيفية", "select", ["مستمر", "مجاز طويلة", "منقول", "متقاعد", "مستقيل", "متوفى"]],
    ["sect", "التنسيب (إن وُجد)"],
    ["secDir", "التنسيب", "select", [["", "لا يوجد"], ["out", "منسّب منّا إلى جهة أخرى"], ["in", "منسّب إلينا من جهة أخرى"]]], ["secEntity", "الجهة", "text"],
    ["secFrom", "بداية التنسيب", "date"], ["secTo", "نهاية التنسيب", "date"], ["secOrderNo", "رقم أمر التنسيب", "text"], ["secOrderDate", "تاريخ أمر التنسيب", "date"],
    ["sect", "الدرجة والعلاوات والإجازات"],
    ["grade", "الدرجة الوظيفية (1–10)", "number"], ["stage", "المرحلة (1–11)", "number"], ["lastAllowanceDate", "تاريخ آخر علاوة", "date"],
    ["lastPromotionDate", "تاريخ آخر ترقية", "date"], ["lastAllowanceOrderDate", "تاريخ صدور أمر آخر علاوة", "date"], ["lastPromotionOrderDate", "تاريخ صدور أمر آخر ترقية", "date"],
    ["apptCert", "الشهادة عند التعيين (تحدد الدرجة والمرحلة وسقف الترقية)", "select", Object.entries(APPT_CERT).map(([k, x]) => [k, x[0]])], ["confirmDate", "تاريخ التثبيت (بعد إكمال السنة التدريبية)", "date"],
    ["degree", "الشهادة الحالية (لمخصصات الشهادة والإجازة الدراسية)", "select", DEGREES],
    ["alwMarital", "يستحق المخصصات الزوجية (تُمنح لأحد الزوجين)", "select", [["", "لا"], ["1", "نعم"]]], ["alwChildren", "عدد الأطفال المشمولين بمخصصات الأطفال", "number"],
    ["sect", "أرصدة الإجازات الافتتاحية (من سجل الخدمة المدقّق)"],
    ["balDate", "تاريخ احتساب الرصيد الافتتاحي", "date"], ["openRegular", "رصيد الاعتيادية الافتتاحي (يوم)", "number"], ["openHours", "ساعات زمنية تمتّع بها قبل النظام ولم تُستقطع من رصيده (دين)", "number"], ["openSickFull", "رصيد المرضية التام الافتتاحي", "number"],
    ["openSickHalf", "رصيد المرضية النصف الافتتاحي", "number"], ["childcareCount", "مرات رعاية الطفل السابقة", "number"], ["hajjUsed", "تمتع بإجازة حج سابقاً", "select", [["", "لا"], ["1", "نعم"]]],
    ["bioId", "رقم البصمة في الجهاز (إن اختلف عن الرقم الوظيفي)", "text"],
    ["notes", "ملاحظات", "textarea", null, 0, 1],
  ];
};
// حقول ملف الموظف التي يعدّلها كل موظف في الموارد البشرية بحسب واجبه (مطابقة لـ EMP_FIELDS_BY_PERM في server.py)
const EMP_PERM_FIELDS = { promotions: ["grade", "stage", "lastAllowanceDate", "lastPromotionDate", "jobTitle", "lastAllowanceOrderDate", "lastPromotionOrderDate", "confirmDate", "apptCert", "degree", "qualification", "specialty", "hireDate", "alwMarital", "alwChildren"],
  leaves: ["balDate", "openRegular", "openHours", "openSickFull", "openSickHalf", "childcareCount", "hajjUsed", "status", "marital", "children"], attendance: ["bioId", "centerJoinDate"], documents: ["notes"], salary: ["alwMarital", "alwChildren", "degree", "marital", "children"] };
const empEditable = () => can("employees") ? null : new Set(Object.keys(EMP_PERM_FIELDS).filter(can).flatMap(p => EMP_PERM_FIELDS[p]));
const canEditEmp = () => { const x = empEditable(); return !x || x.size > 0; };
const EMP_FIELDS_FOR = () => { const x = empEditable(), F = EMP_FIELDS(); if (!x) return F; const out = []; let sect = null;
  F.forEach(f => { if (f[0] === "sect") sect = f; else if (x.has(f[0])) { if (sect) { out.push(sect); sect = null; } out.push(f); } }); return out; };
function fieldHTML(f, rec) {
  if (f[0] === "sect") return `<div class="sect">${f[1]}</div>`;
  const [k, l, type, list, req, full] = f; const val = rec[k] ?? "";
  let inp;
  if (type === "select") { const L = list || [], has = L.some(x => String(Array.isArray(x) ? x[0] : x) === String(val)); inp = `<select name="${k}">${opts(val !== "" && !has && typeof L[0] !== "object" ? [...L, val] : L, val, "—")}</select>`; }
  else if (type === "textarea") inp = `<textarea name="${k}">${esc(val)}</textarea>`;
  else inp = `<input name="${k}" type="${type}" value="${esc(val)}" ${type === "number" ? 'min="0"' : ""}>`;
  return `<div class="${full ? "full" : ""}"><label>${l}${req ? ' <span class="req">*</span>' : ""}</label>${inp}</div>`;
}
const deptOf = id => S.d.departments.find(d => d.id === id);
// الشعبة: من الوحدة (departments.divId)، وإلا ما سُجّل في ملف الموظف
const divName = e => { const id = deptOf(e?.deptId)?.divId || e?.divId; return ((cfg().divisions || []).find(x => x.id === id) || {}).name || ""; };
function editEmployee(rec = {}) {
  const isNew = !rec.id;
  if (isNew) rec = { status: "مستمر", employmentType: "ملاك دائم", gender: "ذكر", ...rec };
  modal({
    title: isNew ? "إضافة موظف جديد" : "تعديل بيانات: " + esc(rec.name),
    body: `${empEditable() ? `<div class="lmsg info">تعدّل الحقول المتعلقة بواجبك فقط.</div>` : ""}<div class="form">${EMP_FIELDS_FOR().map(f => fieldHTML(f, { ...rec, divId: rec.divId || deptOf(rec.deptId)?.divId || "" })).join("")}</div>`,
    onMount: el => { // الوحدات تُعرض حسب الشعبة المختارة، واختيار وحدة تابعة لشعبة يضبط الشعبة
      const dv = $('[name="divId"]', el), dp = $('[name="deptId"]', el);
      if (dv && dp) { const fill = () => { const cur = dp.value, L = S.d.departments.filter(d => dv.value ? d.divId === dv.value : !d.divId);
        dp.innerHTML = opts(L.map(d => [d.id, d.name]), L.some(d => d.id === cur) ? cur : "", "—"); };
      dv.onchange = fill; dp.onchange = () => { const d = deptOf(dp.value); if (d?.divId && d.divId !== dv.value) { dv.value = d.divId; fill(); } }; fill(); }
      const ac = $('[name="apptCert"]', el), gr = $('[name="grade"]', el), st = $('[name="stage"]', el);
      if (ac && gr && st) ac.addEventListener("change", () => { const x = APPT_CERT[ac.value]; if (x && (isNew || !gr.value)) { gr.value = x[1]; st.value = x[2]; gr.dispatchEvent(new Event("change")); toast(`درجة التعيين: الدرجة ${x[1]} المرحلة ${x[2]} — راتب اسمي ${money(salaryOf(x[1], x[2]))}`); } });
      // ربط صارم: الدرجة ↔ العنوان الوظيفي، والراتب الاسمي من الدرجة والمرحلة
      const jt = $('[name="jobTitle"]', el);
      if (jt && gr && st) { const box = document.createElement("div"); box.className = "hint"; st.parentElement.appendChild(box); let g0 = Number(gr.value) || 0;
        const show = () => { const g = +gr.value, s = +st.value, h = titleHint({ jobTitle: jt.value, grade: g }); box.innerHTML = (g && s ? `الراتب الاسمي: <b>${money(salaryOf(g, s))}</b>` : "") + (h ? `<div style="color:var(--warn)">${esc(h)}</div>` : ""); };
        gr.addEventListener("change", () => { const g = Number(gr.value); if (g && g0 && g !== g0) { const t = titleFor({ jobTitle: jt.value, grade: g0 }, g); if (t && t !== jt.value) { jt.value = t; toast("تغيّر العنوان الوظيفي تبعاً للدرجة: " + t); } } g0 = g; show(); });
        jt.addEventListener("change", () => { const x = ladderOf({ jobTitle: jt.value, grade: gr.value }); if (x && x.g !== Number(gr.value)) { gr.value = x.g; g0 = x.g; toast(`تغيّرت الدرجة تبعاً للعنوان الوظيفي: الدرجة ${x.g}`); } show(); });
        st.addEventListener("input", show); gr.addEventListener("input", show); show(); } },
    onOk: async el => {
      const v = formVals(el);
      const miss = EMP_FIELDS_FOR().filter(f => f[4] && !v[f[0]] && v[f[0]] !== 0).map(f => f[1]);
      if (miss.length) throw new Error("حقول مطلوبة: " + miss.join("، "));
      if (v.openHours != null && v.openHours !== "" && Number(v.openHours) < 0) throw new Error("ساعات الزمنيات السابقة لا تكون سالبة.");
      if (v.empNo && S.d.employees.some(e => e.empNo === v.empNo && e.id !== rec.id)) throw new Error("الرقم الوظيفي مستخدم لموظف آخر");
      if (v.secDir && (!v.secEntity || !v.secTo)) throw new Error("التنسيب: اكتب الجهة ونهاية التنسيب ليصل التذكير قبل انتهائه.");
      if (v.secDir && v.secFrom && v.secTo && v.secFrom > v.secTo) throw new Error("التنسيب: نهاية التنسيب قبل بدايته.");
      if (v.grade && (v.grade < 1 || v.grade > 10)) throw new Error("الدرجة يجب أن تكون بين 1 و10");
      if (v.stage && (v.stage < 1 || v.stage > maxStageOf({ ...rec, ...v }))) throw new Error("المرحلة خارج المدى");
      { const x = v.jobTitle && v.grade ? ladderOf({ ...rec, ...v }) : null; if (x && x.g !== Number(v.grade)) throw new Error(`العنوان الوظيفي «${v.jobTitle}» مقرر للدرجة ${x.g} لا للدرجة ${v.grade}.`); }
      if (v.apptCert && v.grade && ceilOf(v) && Number(v.grade) < ceilOf(v)) throw new Error(`حامل شهادة «${APPT_CERT[v.apptCert][0]}» يسكن عند الدرجة ${ceilOf(v)} ولا يُرقّى فوقها`);
      const s = await save("employees", { ...rec, ...v });
      toast(isNew ? "تمت إضافة الموظف" : "تم حفظ التعديلات");
      if (isNew) location.hash = "#/emp/" + s.id; else render();
    }
  });
}
function pgEmployees(v) {
  // تبسيط سيف 2026-12-29: بطاقات الحالة، والبحث ظاهر، والفلاتر خلف «تصفية»، وسطر لكل موظف
  const f = S.sub.ef || (S.sub.ef = { q: "", dept: "", cat: "", st: "مستمر", type: "" });
  const OUT = ["متقاعد", "مستقيل", "متوفى"], stOf = e => { const s = e.status || "مستمر"; return OUT.includes(s) ? "out" : s; };
  if (f.st && !["مستمر", "مجاز طويلة", "منقول", "out"].includes(f.st)) f.st = OUT.includes(f.st) ? "out" : "";
  const base = S.d.employees.filter(e =>
    (!f.q || (e.name + " " + (e.empNo || "") + " " + (e.jobTitle || "") + " " + (e.phone || "")).includes(f.q)) &&
    (!f.dept || e.deptId === f.dept) && (!f.cat || e.category === f.cat) && (!f.type || e.employmentType === f.type));
  const list = base.filter(e => !f.st || stOf(e) === f.st).sort((a, b) => (a.empNo || "").localeCompare(b.empNo || ""));
  const stC = { "مستمر": "ok", "منقول": "info", "متقاعد": "acc", "مستقيل": "bad", "مجاز طويلة": "info" };
  const SC = [["مستمر", "مستمر", "var(--ok)"], ["مجاز طويلة", "مجاز طويلة", "var(--info)"], ["منقول", "منقول", "var(--acc)"], ["out", "خارج الملاك", "var(--mut)"]];
  const act = [["dept", f.dept && deptName(f.dept)], ["cat", f.cat], ["type", f.type]].filter(x => x[1]), open = S.sub.efOpen;
  v.innerHTML = `<div class="fcards emp-fc">${SC.map(([k, l, c]) => `<button data-est="${k}" class="${f.st === k ? "on" : ""}" style="--fc:${c}"><b>${num(base.filter(e => stOf(e) === k).length)}</b><span>${l}</span></button>`).join("")}</div>
  <div class="toolbar"><input type="search" id="q" placeholder="ابحث بالاسم أو الرقم الوظيفي أو العنوان..." value="${esc(f.q)}" style="flex:1;min-width:160px">
    <button class="btn ${open || act.length ? "" : "sec"}" id="eflt">تصفية${act.length ? ` (${act.length})` : ""} ▾</button>
    <div class="more-m"><button class="btn sec" id="emore">المزيد ▾</button><div class="mm"><button id="exp">تصدير Excel</button>${can("employees") ? `<button id="imp">استيراد من Excel</button>` : ""}</div></div>
    ${can("employees") ? `<button class="btn" id="add">+ موظف</button>` : ""}</div>
  ${open ? `<div class="card form" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));margin-bottom:10px"><div><label>القسم</label><select id="fd">${opts(S.d.departments.map(d => [d.id, d.name]), f.dept, "كل الأقسام")}</select></div>
    <div><label>الفئة</label><select id="fc">${opts(cfg().categories, f.cat, "كل الفئات")}</select></div><div><label>نوع التعيين</label><select id="ft">${opts(cfg().employmentTypes, f.type, "كل الأنواع")}</select></div></div>` : ""}
  ${act.length ? `<div class="emp-chips">${act.map(([k, l]) => `<button data-clr="${k}">${esc(l)} ✕</button>`).join("")}</div>` : ""}
  <div class="card" style="padding:0">${list.map(e => { const s = e.status || "مستمر";
    return `<div class="tk-row" data-go="#/emp/${e.id}" style="cursor:pointer"><div class="grow">${person(e, [e.empNo, e.jobTitle, deptName(e.deptId)].filter(x => x && x !== "—").join(" · "))}</div>
    <div class="at-st">${e.grade ? `<span class="small muted">${e.grade}/${e.stage || "—"}</span>` : ""}${s !== "مستمر" ? pill(s, stC[s] || "") : e.employmentType && e.employmentType !== "ملاك دائم" ? pill(e.employmentType, "acc") : ""}</div></div>`; }).join("") || `<div class="empty">لا يوجد موظفون مطابقون</div>`}</div>
  <div class="muted small">عدد النتائج: ${num(list.length)}</div>`;
  const upd = (k, val) => { f[k] = val; render(); if (k === "q") { const q = $("#q"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); } };
  $("#q").oninput = e => upd("q", e.target.value);
  $$("[data-est]", v).forEach(b => b.onclick = () => upd("st", f.st === b.dataset.est ? "" : b.dataset.est));
  $("#eflt").onclick = () => { S.sub.efOpen = !open; render(); };
  $("#fd") && ($("#fd").onchange = e => upd("dept", e.target.value)); $("#fc") && ($("#fc").onchange = e => upd("cat", e.target.value)); $("#ft") && ($("#ft").onchange = e => upd("type", e.target.value));
  $$("[data-clr]", v).forEach(b => b.onclick = () => upd(b.dataset.clr, ""));
  const m = $("#emore"); m.onclick = ev => { ev.stopPropagation(); m.nextElementSibling.classList.toggle("open"); }; document.addEventListener("click", () => m.nextElementSibling?.classList.remove("open"), { once: true });
  $("#add") && ($("#add").onclick = () => editEmployee());
  $("#imp") && ($("#imp").onclick = () => empImport());
  $("#exp").onclick = () => csv("الموظفون", ["الرقم الوظيفي", "الاسم", "الجنس", "تاريخ الميلاد", "الهاتف", "العنوان الوظيفي", "الوحدة", "الفئة", "التحصيل", "نوع التعيين", "تاريخ التعيين", "الدرجة", "المرحلة", "آخر علاوة", "آخر ترقية", "الحالة"],
    list.map(e => [e.empNo, e.name, e.gender, e.birthDate, e.phone, e.jobTitle, deptName(e.deptId), e.category, e.qualification, e.employmentType, e.hireDate, e.grade, e.stage, e.lastAllowanceDate, e.lastPromotionDate, e.status]));
}

function pgEmp(v, id) {
  const e = emp(id); if (!e) { v.innerHTML = `<div class="empty">الموظف غير موجود</div>`; return; }
  const d = dues(e), t = today();
  const tab = curTab("emp", "info");
  const yrs = e.hireDate ? Math.floor(daysBetween(e.hireDate, t) / 365.25) : null;
  const age = e.birthDate ? Math.floor(daysBetween(e.birthDate, t) / 365.25) : null;
  let body = "";
  if (tab === "info") {
    // الحقول الفارغة مخفية خلف «إظهارها» (تبسيط سيف 2026-12-29)
    let hid = 0; const all = S.sub.empAll, kv = (l, x) => { const t = String(x ?? "").replace(/<[^>]*>/g, "").trim(); if (!t || t === "—" || /^—\s/.test(t)) { if (!all) { hid++; return ""; } } return `<div><span>${l}</span><b>${x || "—"}</b></div>`; };
    body = secCardE(e) + (e._priv ? `<div class="card"><h3>البيانات الشخصية</h3><div class="kv">${kv("الاسم", esc(e.name))}${kv("الرقم الوظيفي", esc(e.empNo))}${kv("الجنس", esc(e.gender))}</div><p class="hint">تاريخ الميلاد والهاتف والعنوان والبطاقة الوطنية واسم الأم والحالة الزوجية وعدد الأطفال والملاحظات محفوظة في حاسوب المركز فقط ولا تُرسل إلى الإنترنت. لتصحيحها راجع الموارد البشرية.</p></div>` : `<div class="card"><h3>البيانات الشخصية</h3><div class="kv">${kv("الاسم", esc(e.name))}${kv("الرقم الوظيفي", esc(e.empNo))}${kv("الجنس", esc(e.gender))}${kv("تاريخ الميلاد", fmt(e.birthDate) + (age != null ? ` (${age} سنة)` : ""))}${kv("اسم الأم", esc(e.motherName))}${kv("الحالة الزوجية", esc(e.marital))}${kv("عدد الأطفال", esc(e.children))}${kv("الهاتف", `<span dir="ltr">${esc(e.phone)}</span>`)}${kv("العنوان", esc(e.address))}${kv("البطاقة الوطنية", esc(e.nationalId))}</div></div>`) + `
    <div class="card"><h3>البيانات الوظيفية</h3><div class="kv">${kv("العنوان الوظيفي", esc(e.jobTitle) + (titleHint(e) ? `<div class="small" style="color:var(--warn)">${esc(titleHint(e))}</div>` : ""))}${kv("الشعبة", esc(divName(e)))}${kv("الوحدة", esc(deptName(e.deptId)))}${kv("الفئة", esc(e.category))}${kv("التحصيل الدراسي", esc(e.qualification))}${kv("الاختصاص", esc(e.specialty))}${kv("نوع التعيين", esc(e.employmentType) + (isTrainee(e) ? " " + pill("متدرب", "warn") : ""))}${kv("تاريخ التعيين", fmt(e.hireDate) + (yrs != null ? ` (${yrs} سنة خدمة)` : ""))}${e.confirmDate ? kv("تاريخ التثبيت", fmt(e.confirmDate)) : ""}${e.grade && e.stage ? kv("الراتب الاسمي", money(salaryOf(e.grade, e.stage))) : ""}${kv("المباشرة في المركز", fmt(e.centerJoinDate))}${e.contractEnd ? kv("انتهاء العقد", fmt(e.contractEnd)) : ""}${kv("الحالة", esc(e.status || "مستمر"))}</div>
    ${e.notes ? `<p class="muted"><b>ملاحظات:</b> ${esc(e.notes)}</p>` : ""}</div>`;
    if (hid || all) body += `<div class="note-row no-print"><span class="muted small">${all ? "تُعرض كل الحقول" : `${hid} حقول فارغة مخفية`}</span><button class="btn sm sec" id="eall">${all ? "إخفاء الفارغة" : "إظهارها"}</button></div>`;
  } else if (tab === "leaves") {
    body = empLeavesTab(e);
  } else if (tab === "att") {
    body = dutyCard(e, true) + exemptCard(e, true) + attEmpView(e);
  } else if (tab === "docs") {
    const D = S.d.documents.filter(x => x.empId === e.id).sort((a, b) => b.date.localeCompare(a.date));
    body = `<div class="toolbar no-print"><span class="grow"></span>${canDocs() ? `<button class="btn" id="nd">+ كتاب / أمر</button>` : ""}</div>${docTable(D, false)}`;
  } else if (tab === "arch" && can("employees") && typeof empArchiveTab === "function") {
    body = empArchiveTab(e);
  } else if (tab === "promo") {
    const P = S.d.promotions.filter(x => x.empId === e.id).sort((a, b) => b.date.localeCompare(a.date));
    const ovd = x => x && x <= today() ? [daysBetween(x, today()) ? `لم تُمنح بعد · منذ ${daysBetween(x, today())} يوم` : "مستحقة اليوم", "bad"] : dueState(x);
    const [as, ac] = ovd(d.allow), [ps, pc] = ovd(d.promo);
    body = `<div class="kpis">${kpi("الدرجة / المرحلة", e.grade ? `${e.grade} / ${e.stage || "—"}` : "—", (e.grade && e.stage ? "راتب اسمي " + money(salaryOf(e.grade, e.stage)) + " · " : "") + esc(e.employmentType || "") + (d.trainee ? " · " + pill("متدرب حتى " + fmt(d.confirm), "warn") : ""))}
      ${kpi(allowLbl(d), allowVal(d), d.allow ? `${allowOv(d) ? allowOvPill(allowOv(d)) : ac !== "ok" ? pill(as, ac) : ""} ${!allowOv(d) && d.allowCredit ? `· قِدَم ${d.allowCredit} شهر` : ""}${d.allowDelay ? ` · تأخير ${d.allowDelay} شهر` : ""}${d.carry ? (d.carryUsed ? ` · مدوّر ${carryTxt(d.carryUsed)}` : ` · ${pill("المدوّر " + carryTxt(d.carry) + " مُرحَّل للعلاوة التالية", "warn")}`) : ""}` : "", "var(--acc)")}
      ${kpi(dueLbl(d.promo, "الترقية"), d.promo ? fmt(d.promo) : d.ceil ? "يسكن عند الدرجة " + d.ceil : "—", d.promo ? `${pc !== "ok" ? pill(ps, pc) + " · " : ""}${titleFor(e, Number(e.grade) - 1) ? "إلى «" + esc(titleFor(e, Number(e.grade) - 1)) + "» · " : ""}${d.trainee ? "بعد إكمال السنة التدريبية" : `مدة الدرجة ${d.promoYears} سنوات`}` : d.ceil ? `يستمر بالعلاوات حتى المرحلة ${maxStageOf(e)}` : "", "var(--info)")}
      ${payKpi(e)}${kpi("الإحالة على التقاعد", d.retire ? fmt(d.retire) : "—", `بعمر ${cfg().retirementAge} سنة`, "var(--mut)")}</div>
      <div class="toolbar no-print"><span class="grow"></span>${can("promotions") && d.trainee ? `<button class="btn" data-act="confirm" data-id="${e.id}">تثبيت</button>` : ""}${can("promotions") && e.grade && !d.maxStage ? `<button class="btn acc" id="ga">منح علاوة</button>` : ""}${can("promotions") && e.grade > 1 && !d.ceil && !d.trainee ? `<button class="btn" id="gp">ترقية</button>` : ""}${can("promotions") ? `<button class="btn sec" id="gs">تعديل راتب</button>` : ""}</div>
      ${promoTable(P, false)}`;
  }
  v.innerHTML = `<div class="print-only" style="text-align:center"><h2>${esc(cfg().centerName)}</h2><p>${esc(cfg().authority)} — استمارة معلومات موظف</p></div>
  <div class="card"><div class="toolbar" style="margin:0;flex-wrap:nowrap"><a class="btn sm sec no-print" href="#/employees" title="رجوع">→</a><div style="min-width:0">${person(e, [e.empNo, e.jobTitle].filter(Boolean).join(" · "))}</div><span class="grow"></span>
   <div class="more-m no-print"><button class="btn sec" id="emm" title="المزيد">⋯</button><div class="mm"><button onclick="window.print()">طباعة</button>${S.me.role === "admin" ? `<button id="acct">حساب الدخول</button><button id="dl" style="color:var(--bad)">حذف</button>` : ""}</div></div>
   ${canEditEmp() ? `<button class="btn no-print" id="ed">تعديل</button>` : ""}</div></div>
  ${tabs("emp", [["info", "البيانات"], ["leaves", "الإجازات"], ["att", "الدوام"], ["docs", "الكتب"], ["promo", "العلاوات"]].concat(can("employees") && typeof empArchiveTab === "function" ? [["arch", "الأرشيف"]] : []))}${body}`;
  const mm = $("#emm"); if (mm) { mm.onclick = ev => { ev.stopPropagation(); mm.nextElementSibling.classList.toggle("open"); }; document.addEventListener("click", () => mm.nextElementSibling?.classList.remove("open"), { once: true }); }
  $("#eall") && ($("#eall").onclick = () => { S.sub.empAll = !S.sub.empAll; render(); });
  if (tab === "arch" && typeof bindEmpArchive === "function") bindEmpArchive(v);
  $("#ed") && ($("#ed").onclick = () => editEmployee({ ...e }));
  $("#dl") && ($("#dl").onclick = () => confirmBox(`حذف الموظف <b>${esc(e.name)}</b> نهائياً؟ يُفضّل تغيير حالته إلى (منقول/متقاعد) بدلاً من الحذف للحفاظ على السجل.`, async () => { await del("employees", e.id); toast("تم الحذف"); location.hash = "#/employees"; }, "حذف نهائي"));
  $("#acct") && ($("#acct").onclick = () => employeeAccount(e));
  $("#nduty") && ($("#nduty").onclick = () => editDuty({ empId: e.id }));
  $("#nx") && ($("#nx").onclick = () => editExempt({ empId: e.id }));
  $("#nd") && ($("#nd").onclick = () => editDoc({ empId: e.id }));
  $("#ga") && ($("#ga").onclick = () => grantAllowance(e));
  $("#gp") && ($("#gp").onclick = () => grantPromotion(e));
  $("#gs") && ($("#gs").onclick = () => adjustSalary(e));
  bindRowActions(v);
}
async function employeeAccount(e) {
  const users = await api("GET", "/api/users"); const u = users.find(x => x.empId === e.id);
  if (u) return modal({ title: "حساب الدخول", size: "sm", body: `<p>للموظف حساب باسم المستخدم <b>${esc(u.username)}</b> بصلاحية <b>${esc(roleLabel(u))}</b> — ${u.active ? pill("فعّال", "ok") : pill("موقوف", "bad")}</p><p class="muted small">لإدارة الحساب (إعادة تعيين كلمة المرور، الإيقاف، الصلاحية) انتقل إلى الإعدادات ← المستخدمون.</p>` });
  modal({
    title: "إنشاء حساب دخول للموظف", size: "sm",
    body: `<div class="form" style="grid-template-columns:1fr"><div><label>اسم المستخدم</label><input name="username" value="${esc(e.empNo)}"></div><div><label>كلمة المرور الأولية</label><input name="password" value="${Math.floor(100000 + Math.random() * 900000)}"></div><div><label>الصلاحية</label><select name="role">${opts([["employee", "موظف (خدمة ذاتية)"], ["head", "مسؤول شعبة (المسؤول المباشر)"], ["manager", "مدير المركز"], ["hr", "موظف في شعبة الموارد البشرية (تُحدَّد أقسامه من الإعدادات ← المستخدمون)"], ["admin", "مدير الموارد البشرية"]], "employee")}</select></div><p class="hint">سيُطلب من الموظف تغيير كلمة المرور عند أول دخول.</p></div>`,
    onOk: async el => { const vv = formVals(el); await api("POST", "/api/users", { ...vv, name: e.name, empId: e.id }); toast("تم إنشاء الحساب"); }
  });
}

/* ---------- الإجازات ---------- */
function bindRowActions(v) {
  $$("[data-act]", v).forEach(b => b.onclick = guard(async ev => {
    ev.stopPropagation(); const id = b.dataset.id;
    const A = {
      editdoc: () => editDoc({ ...S.d.documents.find(x => x.id === id) }),
      confirm: () => confirmTrainee(emp(id)),
      deldoc: () => confirmBox("حذف هذا الكتاب؟", async () => { await del("documents", id); toast("تم الحذف"); render(); }, "حذف"),
      delpromo: () => confirmBox("حذف هذا السجل من التاريخ الوظيفي؟ (لن تُعاد درجة الموظف تلقائياً)", async () => { await del("promotions", id); toast("تم الحذف"); render(); }, "حذف"),
      editx: () => editExempt({ ...S.d.exemptions.find(x => x.id === id) }),
      editduty: () => editDuty({ ...S.d.duties.find(x => x.id === id) }),
      delduty: () => confirmBox("حذف هذا الواجب الرسمي؟ سيُعاد احتساب دوام الأيام المشمولة به.", async () => { const d = S.d.duties.find(x => x.id === id); await del("duties", id); await syncDutyAttendance(d); toast("تم الحذف"); render(); }, "حذف"),
      delx: () => confirmBox("حذف هذا السماح الخاص؟ سيُعاد احتساب التأخير للأيام المشمولة به.", async () => { await del("exemptions", id); toast("تم الحذف"); render(); }, "حذف"),
      allow: () => grantAllowance(emp(id)), promo: () => grantPromotion(emp(id)),
    };
    A[b.dataset.act] && A[b.dataset.act]();
  }));
}
/* ---------- الدوام ---------- */
/* ---------- الدوام: المهام، تصحيح البصمة، إقفال الشهر، ذوو الاحتياجات الخاصة (طلب سيف 2026-12-24) ---------- */
const SN_KIND = "ذوو الاحتياجات الخاصة";
const snOf = (empId, d) => (S.d.exemptions || []).find(x => x.kind === SN_KIND && x.empId === empId && x.from <= d && (!x.to || d <= x.to));
function restOn(empId, d) { const x = snOf(empId, d); if (x?.sn === "rest" && Number(x.restDay) === parse(d).getDay()) return x;
  return (S.d.restcomps || []).find(c => c.empId === empId && c.date === d && c.status === "approved") || null; }
const snLabel = x => x.sn === "rest" ? `استراحة أسبوعية: يوم ${DAYS[x.restDay]}` : `انصراف يومي الساعة ${x.earlyAt || "13:30"}`;
const monthName = ym => new Date(ym + "-15").toLocaleDateString("ar-IQ-u-nu-latn", { month: "long", year: "numeric" });
const manualDays = () => Number(cfg().attManualDays) || 3;
function attRO(d) {
  if ((cfg().attLocks || {})[d.slice(0, 7)]) return `شهر ${monthName(d.slice(0, 7))} مُقفل، فلا يُعدَّل إلا بعد أن يفتح مدير الموارد البشرية الإقفال.`;
  if (d > today()) return "لا يُسجَّل دوام لتاريخ مستقبلي.";
  if (S.me.role === "hr" && d < addDays(today(), -manualDays())) return `دوام يوم أقدم من ${manualDays()} أيام يسجّله مدير الموارد البشرية فقط. ولتصحيح بصمة استعمل زر «تصحيح».`;
  return "";
}
const FIX_REASONS = ["عطل جهاز البصمة (بكتاب)", "واجب رسمي خارج المركز (بأمر)", "بصمة لم تُقرأ (بشهادة المسؤول المباشر)", "أخرى"];
function attFixReq(empId, d) {
  const e = emp(empId), a = attOn(empId, d) || {};
  if (a.fix?.status === "pending") return toast("يوجد طلب تصحيح لهذا اليوم بانتظار اعتماد المدير", true);
  modal({ title: "تصحيح بصمة — " + esc(e?.name || ""), ok: "إرسال للاعتماد",
    body: `<div class="lmsg info">يوم ${fmt(d)} · المسجّل من الجهاز: حضور <b>${esc(a.in || "—")}</b> · انصراف <b>${esc(a.out || "—")}</b> 🔒</div>
    <div class="form"><div><label>الحضور الصحيح</label><input type="time" name="in" value="${esc(a.in || "")}"></div><div><label>الانصراف الصحيح</label><input type="time" name="out" value="${esc(a.out || "")}"></div>
    <div class="full"><label>سبب التصحيح <span class="req">*</span></label><select name="reason">${opts(FIX_REASONS, "", "— اختر —")}</select></div>
    <div class="full"><label>رقم وتاريخ الكتاب / الأمر المؤيد${cfg().attOrderReq ? ' <span class="req">*</span>' : ""}</label><input name="doc"></div></div>
    <div class="lmsg warn">لا يُغيَّر وقت الجهاز الأصلي، ويُحفظ التصحيح بجانبه. لا يسري إلا بعد اعتماد مدير الموارد البشرية، ويظهر في الرقابة.</div>`,
    onOk: async el => { const v = formVals(el);
      if (!v.reason) throw new Error("اختر سبب التصحيح"); if (!v.in && !v.out) throw new Error("حدّد الوقت الصحيح");
      if ((v.in || "") === (a.in || "") && (v.out || "") === (a.out || "")) throw new Error("لم يتغيّر أي وقت");
      await api("POST", "/api/attfix", { act: "req", empId, date: d, ...v }); await load(); render(); toast("أُرسل التصحيح لاعتماد مدير الموارد البشرية"); } });
}
function attFixDec(id, ok) {
  const go = async note => { await api("POST", "/api/attfix", { act: "dec", id, ok, note }); await load(); render(); toast(ok ? "اعتُمد التصحيح" : "رُفض التصحيح"); };
  if (ok) return guard(() => go(""))();
  modal({ title: "رفض التصحيح", size: "sm", ok: "رفض", okClass: "bad", body: `<label class="small"><b>السبب</b></label><textarea name="note"></textarea>`, onOk: async el => go($("[name=note]", el).value.trim()) });
}
function attViol(v) {
  const adm = S.me.role === "admin", t = S.sub.inqT && ["new", "open", "ans", "fix", "closed"].includes(S.sub.inqT) ? S.sub.inqT : "new", cand = inqCandidates();
  const fixL = S.d.attendance.filter(a => a.fix?.status === "pending"), comp = (S.d.restcomps || []).filter(c => c.status === "pending");
  const lists = { new: cand, open: inqItems("open"), ans: inqItems("answered"), closed: inqItems("closed").sort((x, y) => y.a.date.localeCompare(x.a.date)) };
  const F = [["new", "بلا استفسار", "var(--bad)", cand.length], ["open", "بانتظار الجواب", "var(--warn)", lists.open.length], ["ans", "بانتظار القرار", "var(--info)", lists.ans.length], ["fix", "تصحيحات وتعويضات", "var(--acc)", fixL.length + comp.length], ["closed", "المُغلقة", "var(--ok)", lists.closed.length]];
  const bio = S.d.attendance.filter(a => a.source?.startsWith("بصمة")).map(a => a.date).sort().at(-1), lw = lastWorkdays(2)[1];
  const R = (e, sub, acts, pre = "") => `<div class="tk-row" data-tq="${esc((e.name + " " + (e.empNo || "")).toLowerCase())}">${pre}<div class="grow" data-q="${e.id}">${person(e, e.jobTitle || "")}<div class="small muted tk-sub">${sub}</div></div><div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end">${acts}</div></div>`;
  const inqRow = ({ a, k }) => { const e = emp(a.empId); if (!e) return ""; const q = a[INQ_F[k]], key = a.id + "|" + k;
    const sub = `${fmt(a.date)} · <span class="at-t" dir="ltr">${esc(a.in || "—")} / ${esc(a.out || "—")}</span> ${pill(q?.reason || issueOf(a, k), "bad")}` + (t === "new" ? "" : " " + (q.status === "closed" ? pill(decLabel(k, q.decision) + (q.hours ? ` ${q.hours} س` : ""), q.decision === "absent" ? "bad" : q.decision === "hourly" ? "warn" : "ok") : inqOverdue(a, k) ? pill("تجاوز موعد الجواب", "bad") : `الموعد ${fmt(inqDue(q))}`) + (q.answer ? ` · «${esc(String(q.answer).slice(0, 60))}»` : ""));
    const acts = t === "new" ? `${k === "out" ? `<button class="btn sm sec" data-tduty="${e.id}|${a.date}">واجب؟</button>` : ""}${can("attendance") && String(a.source || "").startsWith("بصمة") ? `<button class="btn sm sec" data-tfix="${e.id}|${a.date}">تصحيح</button>` : ""}`
      : t === "open" ? `<button class="btn sm sec" data-pr="${key}">طباعة</button><button class="btn sm sec" data-dec="${key}">الجواب الورقي</button>` : t === "ans" ? `<button class="btn sm" data-dec="${key}">القرار</button>` : `<button class="btn sm sec" data-dec="${key}">تعديل</button>`;
    return R(e, sub, acts, t === "new" ? `<input type="checkbox" data-sel="${key}" checked style="width:18px;height:18px;flex:none">` : ""); };
  const fixRows = [...fixL.map(a => { const e = emp(a.empId), f = a.fix; return e ? R(e, `${pill("تصحيح بصمة", "acc")} ${fmt(a.date)}: <span class="at-t" dir="ltr">${esc(a.in || "—")}/${esc(a.out || "—")} ← ${esc(f.in || a.in || "—")}/${esc(f.out || a.out || "—")}</span> · ${esc(f.reason)}${f.doc ? " · " + esc(f.doc) : ""}`,
      adm ? `<button class="btn sm sec" data-fxd="${a.id}:0">رفض</button><button class="btn sm" data-fxd="${a.id}:1">اعتماد</button>` : `<span class="small muted">بانتظار مدير الموارد البشرية</span>`) : ""; }),
    ...comp.map(c => { const e = emp(c.empId); return e ? R(e, `${pill("تعويض استراحة", "acc")} عطلة ${fmt(c.forDate)} ← يوم ${fmt(c.date)}`, `<span class="small muted">بانتظار موافقة المدير</span>`) : ""; })];
  const rows = t === "fix" ? fixRows : (t === "closed" ? lists.closed.slice(0, 200) : lists[t]).map(inqRow);
  v.innerHTML = `${!bio || bio < lw ? `<div class="lmsg err" style="margin-bottom:10px">⚠ آخر يوم مستورد من البصمة: ${bio ? fmt(bio) : "لا يوجد"}. استورد البصمة أولاً.</div>` : ""}
  <div class="fcards at-fc">${F.map(([k, l, c, n]) => `<button data-iq="${k}" class="${t === k ? "on" : ""}" style="--fc:${c}"><b>${n}</b><span>${l}</span></button>`).join("")}</div>
  <div class="toolbar"><input type="search" id="atq" placeholder="ابحث باسم الموظف أو رقمه الوظيفي" style="flex:1;min-width:180px">
   ${t === "new" && cand.length ? `<button class="btn sec" id="iqp">توجيه وطباعة</button><button class="btn" id="iqs">توجيه الاستفسار للمحدد (${cand.length})</button>` : ""}${t === "open" && lists.open.length ? `<button class="btn sec" id="iqpa">طباعة كل المفتوحة</button>` : ""}</div>
  <div class="card" style="padding:0">${rows.join("") || `<div class="empty">لا يوجد 👍</div>`}</div>`;
  const find = key => { const [id, k] = key.split("|"); return { a: S.d.attendance.find(x => x.id === id), k }; };
  const cnt = () => { const b = $("#iqs", v); if (b) b.textContent = `توجيه الاستفسار للمحدد (${$$("[data-sel]", v).filter(c => c.checked).length})`; };
  $$("[data-sel]", v).forEach(c => c.onchange = cnt);
  $$("[data-iq]", v).forEach(b => b.onclick = () => { S.sub.inqT = b.dataset.iq; render(); });
  $("#atq", v).oninput = e => { const s = e.target.value.trim().toLowerCase(); $$(".tk-row", v).forEach(r => r.style.display = !s || r.dataset.tq.includes(s) ? "" : "none"); };
  const sel = () => $$("[data-sel]", v).filter(c => c.checked && c.closest(".tk-row").style.display !== "none").map(c => find(c.dataset.sel));
  $("#iqs") && ($("#iqs").onclick = guard(async () => { const L = sel(); if (!L.length) throw new Error("حدّد مخالفة واحدة على الأقل"); await issueInquiries(L); render(); }));
  $("#iqp") && ($("#iqp").onclick = guard(async () => { const L = sel(); if (!L.length) throw new Error("حدّد مخالفة واحدة على الأقل"); const it = await issueInquiries(L); printInquiries(it); render(); }));
  $("#iqpa") && ($("#iqpa").onclick = () => printInquiries(lists.open));
  $$("[data-dec]", v).forEach(b => b.onclick = () => { const { a, k } = find(b.dataset.dec); decideInquiry(a, k); });
  $$("[data-pr]", v).forEach(b => b.onclick = () => printInquiries([find(b.dataset.pr)]));
  $$("[data-q]", v).forEach(x => x.onclick = () => quickEmp(x.dataset.q));
  $$("[data-tduty]", v).forEach(b => b.onclick = () => { const [id, d] = b.dataset.tduty.split("|"); editDuty({ empId: id, from: d, to: d }); });
  $$("[data-tfix]", v).forEach(b => b.onclick = () => { const [id, d] = b.dataset.tfix.split("|"); attFixReq(id, d); });
  $$("[data-fxd]", v).forEach(b => b.onclick = () => { const [id, ok] = b.dataset.fxd.split(":"); attFixDec(id, ok === "1"); });
}
function attLockCard(ym) {
  const lk = (cfg().attLocks || {})[ym], adm = S.me.role === "admin", mn = monthName(ym);
  setTimeout(() => { const b = $("#alk"); if (!b) return; b.onclick = () => lk
    ? modal({ title: "فتح إقفال " + mn, size: "sm", ok: "فتح الإقفال", okClass: "bad", body: `<label class="small"><b>سبب الفتح</b> <span class="req">*</span></label><textarea name="r"></textarea><div class="hint">يُسجَّل في الرقابة.</div>`,
        onOk: async el => { const r = $("[name=r]", el).value.trim(); if (!r) throw new Error("اكتب السبب"); await api("POST", "/api/attlock", { ym, act: "unlock", reason: r }); await load(); render(); toast("فُتح إقفال الشهر"); } })
    : confirmBox(`إقفال دوام ${mn}؟ بعد الإقفال لا يتغيّر فيه شيء إلا بفتح الإقفال.`, async () => { await api("POST", "/api/attlock", { ym, act: "lock" }); await load(); render(); toast("أُقفل الشهر 🔒"); }, "إقفال", ""); });
  if (lk) return `<div class="card" style="border-top:4px solid var(--mut)"><h3>🔒 ${mn} — مُقفل<span class="sp"></span>${adm ? `<button class="btn sm sec" id="alk">فتح الإقفال</button>` : ""}</h3><div class="small muted">أقفله ${esc(lk.by)} في ${fmt(String(lk.at).slice(0, 10))}. لا يُعدَّل أي يوم فيه إلا بعد أن يفتح مدير الموارد البشرية الإقفال مع ذكر السبب.</div></div>`;
  if (ym >= today().slice(0, 7)) return `<div class="small muted" style="margin-bottom:8px">يُقفل الشهر بعد انتهائه ومراجعة خلاصته.</div>`;
  const [y, m] = ym.split("-").map(Number), W = workdays(ym + "-01", ymd(new Date(y, m, 0))), A = S.d.attendance.filter(a => a.date.startsWith(ym));
  const bio = new Set(A.filter(a => String(a.source || "").startsWith("بصمة")).map(a => a.date)), nob = W.filter(d => !bio.has(d)).length;
  const inq = A.filter(a => ["inquiry", "inquiryIn"].some(f => ["open", "answered"].includes(a[f]?.status))).length, fx = A.filter(a => a.fix?.status === "pending").length, ab = A.filter(a => a.status === "غائب").length, ok = !nob && !inq && !fx;
  return `<div class="card" style="border-top:4px solid var(--warn)"><h3>${mn} — مفتوح<span class="sp"></span>${adm ? `<button class="btn sm" id="alk" ${ok ? "" : "disabled"}>إقفال الشهر</button>` : ""}</h3>
    <div class="kpis">${kpi("أيام بلا بصمة مستوردة", num(nob), "", nob ? "var(--bad)" : "var(--ok)")}${kpi("استفسارات بلا قرار", num(inq), "", inq ? "var(--warn)" : "var(--ok)")}${kpi("تصحيحات بلا اعتماد", num(fx), "", fx ? "var(--acc)" : "var(--ok)")}${kpi("غيابات", num(ab), "", "var(--bad)")}</div>
    ${ok ? `<div class="lmsg ok">جاهز للإقفال${adm ? "" : "، ويقفله مدير الموارد البشرية"}.</div>` : `<div class="lmsg err">لا يُقفل الشهر وفيه أيام بلا بصمة، أو استفسارات بلا قرار، أو تصحيحات بلا اعتماد.</div>`}</div>`;
}
function editSN(rec = {}) {
  const isNew = !rec.id; rec = { sn: "rest", restDay: 2, earlyAt: "13:30", from: today(), ...rec };
  const wd = [0, 1, 2, 3, 4, 5, 6].filter(i => !(cfg().weekend || [5, 6]).includes(i));
  modal({ title: isNew ? "امتياز ذوي الاحتياجات الخاصة" : "تعديل امتياز ذوي الاحتياجات الخاصة",
    body: `<div class="lmsg info">يختار الموظف أحد الخيارين ويصدر به أمر إداري، ويبقى نافذاً حتى يصدر أمر بإلغائه. ولا يُجمع الخياران.</div>
    <div class="form"><div class="full"><label>الموظف <span class="req">*</span></label><select name="empId" ${isNew ? "" : "disabled"}>${empOptions(rec.empId)}</select></div>
    <div class="full"><label>الخيار</label><select name="sn">${opts([["rest", "يوم استراحة أسبوعي"], ["early", "انصراف يومي مبكر"]], rec.sn)}</select></div>
    <div id="snR"><label>يوم الاستراحة</label><select name="restDay">${opts(wd.map(i => [i, DAYS[i]]), rec.restDay)}</select></div>
    <div id="snE"><label>ساعة الانصراف</label><input type="time" name="earlyAt" value="${esc(rec.earlyAt || "13:30")}"></div>
    <div><label>نافذ من تاريخ</label><input type="date" name="from" value="${esc(rec.from)}"></div>
    <div><label>رقم الأمر الإداري${cfg().attOrderReq ? ' <span class="req">*</span>' : ""}</label><input name="orderNo" value="${esc(rec.orderNo || "")}"></div>
    <div><label>تاريخ الأمر</label><input type="date" name="orderDate" value="${esc(rec.orderDate || "")}"></div>
    <div class="full hint" id="snH" style="background:var(--pri-soft);border-radius:8px;padding:8px 10px"></div></div>`,
    onMount: el => { const g = n => $(`[name=${n}]`, el), upd = () => { const r = g("sn").value === "rest"; $("#snR", el).classList.toggle("hide", !r); $("#snE", el).classList.toggle("hide", r);
        $("#snH", el).innerHTML = r ? `لا يُطالَب ببصمة يوم <b>${DAYS[g("restDay").value]}</b>، ولا يُحسب غياباً ولا إجازة. وإن صادف عطلة رسمية يُعوَّض بيوم آخر بطلب خطي وموافقة المدير.` : `يُقبل انصرافه من الساعة <b>${esc(g("earlyAt").value)}</b> دون أن يُعدّ خروجاً مبكراً.`; };
      $$("select,input", el).forEach(i => { i.addEventListener("input", upd); i.addEventListener("change", upd); }); upd(); },
    onOk: async el => { const v = formVals(el); v.empId = v.empId || rec.empId;
      if (!v.empId) throw new Error("اختر الموظف"); if (!v.from) throw new Error("حدّد تاريخ النفاذ"); if (cfg().attOrderReq && !v.orderNo) throw new Error("رقم الأمر الإداري إلزامي");
      const it = { ...rec, ...v, kind: SN_KIND, to: rec.to || "", restDay: v.sn === "rest" ? Number(v.restDay) : null, earlyAt: v.sn === "early" ? (v.earlyAt || "13:30") : "", note: "",
        startMins: 0, endMins: v.sn === "early" ? Math.max(0, toMin(cfg().outFrom || "14:15") - toMin(v.earlyAt || "13:30")) : 0 };
      const prev = isNew ? (S.d.exemptions || []).filter(x => x.kind === SN_KIND && x.empId === v.empId && (!x.to || x.to >= v.from)) : [];
      if (prev.some(x => x.from >= v.from)) throw new Error("تاريخ النفاذ يجب أن يكون بعد بداية الامتياز السابق");
      await saveBulk("exemptions", [...prev.map(x => ({ ...x, to: addDays(v.from, -1), endedBy: v.orderNo || "أمر جديد" })), it]);
      toast(prev.length ? "سُجّل الامتياز الجديد وأُنهي السابق" : "تم حفظ الامتياز"); render(); } });
}
function snCancel(id) {
  const x = (S.d.exemptions || []).find(z => z.id === id); if (!x) return;
  modal({ title: "إلغاء امتياز ذوي الاحتياجات الخاصة", size: "sm", ok: "تسجيل الإلغاء", okClass: "bad",
    body: `<div class="lmsg info">${esc(emp(x.empId)?.name || "")} · ${esc(snLabel(x))}</div><div class="form" style="grid-template-columns:1fr"><div><label>رقم أمر الإلغاء${cfg().attOrderReq ? ' <span class="req">*</span>' : ""}</label><input name="cancelNo"></div><div><label>نافذ الإلغاء من تاريخ</label><input type="date" name="cancelDate" value="${today()}"></div></div>`,
    onOk: async el => { const v = formVals(el); if (!v.cancelDate) throw new Error("حدّد تاريخ النفاذ"); if (cfg().attOrderReq && !v.cancelNo) throw new Error("رقم الأمر إلزامي");
      if (v.cancelDate <= x.from) throw new Error("تاريخ الإلغاء بعد بداية الامتياز");
      await save("exemptions", { ...x, ...v, to: addDays(v.cancelDate, -1) }); toast("سُجّل إلغاء الامتياز"); render(); } });
}
function restCompReq() {
  const ids = [...new Set((S.d.exemptions || []).filter(x => x.kind === SN_KIND && x.sn === "rest").map(x => x.empId))];
  if (!ids.length) return toast("لا يوجد موظف له يوم استراحة أسبوعي", true);
  modal({ title: "تعويض يوم استراحة صادف عطلة رسمية", ok: "إرسال لموافقة المدير",
    body: `<div class="form"><div class="full"><label>الموظف</label><select name="empId">${opts(ids.map(i => [i, emp(i)?.name || i]))}</select></div>
      <div class="full"><label>العطلة الرسمية التي صادفت يوم استراحته</label><select name="forDate"></select></div>
      <div><label>يوم التعويض</label><input type="date" name="date"></div><div><label>رقم الطلب الخطي / تاريخه</label><input name="doc"></div>
      <div class="full"><label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" name="paper" style="width:auto"> استُلم الطلب الخطي من الموظف</label></div></div>
      <div class="lmsg info">لا يسري التعويض إلا بعد موافقة المدير في النظام.</div>`,
    onMount: el => { const g = n => $(`[name=${n}]`, el), fill = () => { const id = g("empId").value;
        const F = S.d.closures.filter(c => { const x = snOf(id, c.date); return x?.sn === "rest" && Number(x.restDay) === parse(c.date).getDay() && !(S.d.restcomps || []).some(r => r.empId === id && r.forDate === c.date && r.status !== "rejected"); }).sort((a, b) => b.date.localeCompare(a.date));
        g("forDate").innerHTML = F.length ? F.map(c => `<option value="${c.date}">${fmt(c.date)} — ${esc(c.reason || "عطلة")}</option>`).join("") : `<option value="">لا توجد عطلة صادفت يوم استراحته</option>`; };
      g("empId").onchange = fill; fill(); },
    onOk: async el => { const v = formVals(el); if (!v.forDate) throw new Error("لا توجد عطلة تستحق التعويض"); if (!v.date) throw new Error("حدّد يوم التعويض"); if (!v.paper) throw new Error("أشّر استلام الطلب الخطي");
      await api("POST", "/api/restcomp", { act: "req", ...v }); await load(); render(); toast("أُرسل الطلب لموافقة المدير"); } });
}
function restCompCard() {
  const L = (S.d.restcomps || []).filter(c => c.status === "pending"); if (!L.length) return "";
  setTimeout(() => $$("[data-rcd]").forEach(b => b.onclick = guard(async () => { const [id, ok] = b.dataset.rcd.split(":"); b.disabled = true;
    try { await api("POST", "/api/restcomp", { act: "dec", id, ok: ok === "1" }); } finally { b.disabled = false; } await load(); render(); toast(ok === "1" ? "تمت الموافقة على التعويض" : "رُفض التعويض"); })));
  return `<div class="card" style="border:2px solid var(--warn)"><h3>تعويض يوم استراحة بانتظار موافقتك <span class="pill warn">${L.length}</span></h3>${L.map(c => `<div class="qbox"><div class="q"><b>${esc(emp(c.empId)?.name || "")}</b> · ذوو الاحتياجات الخاصة<br>صادفت العطلة الرسمية ${fmt(c.forDate)} يوم استراحته، ويُعوَّض بيوم <b>${fmt(c.date)}</b>.${c.doc ? `<br><span class="small muted">الطلب الخطي: ${esc(c.doc)}</span>` : ""}</div>
    <div style="margin-top:10px;display:flex;gap:8px;justify-content:flex-end"><button class="btn sec" data-rcd="${c.id}:0">رفض</button><button class="btn" data-rcd="${c.id}:1">موافقة</button></div></div>`).join("")}</div>`;
}

function pgAttendance(v) {
  // تبسيط سيف 2026-12-29: ثلاثة تبويبات + «المزيد»، والاستيراد زر رئيسي. «المهام» و«الاستفسارات» صارتا «المخالفات»
  let tab = curTab("at", "day"); if (tab === "tasks" || tab === "inq") tab = S.sub.at = "viol";
  const SUB = { import: "استيراد البصمة", exempt: "السماح الخاص", duty: "الواجبات الرسمية" };
  const fill = tab === "day" && can("attendance") && isWorkday(S.sub.attDate || today()) && !attRO(S.sub.attDate || today());
  v.innerHTML = SUB[tab] ? `<div class="toolbar"><button class="btn sm sec" data-atgo="day">رجوع</button><b>${SUB[tab]}</b></div><div id="atb"></div>`
    : `<div class="at-head">${tabs("at", [["day", "اليوم"], ["viol", "المخالفات"], ["month", "الشهر"]])}<div class="more-m"><button class="btn sm sec" id="atm">المزيد ▾</button><div class="mm">
      <button data-atgo="duty">الواجبات الرسمية</button><button data-atgo="exempt">السماح الخاص</button>${fill ? `<button id="atfill">تعبئة الحاضرين بالوقت الرسمي</button>` : ""}</div></div>
      ${can("attendance") ? `<button class="btn sm" data-atgo="import">استيراد البصمة</button>` : ""}</div><div id="atb"></div>`;
  ({ day: attDay, viol: attViol, import: attImport, month: attMonth, exempt: attExempt, duty: attDuties })[tab]($("#atb"));
  $$("[data-atgo]", v).forEach(b => b.onclick = () => { const [t, x] = b.dataset.atgo.split(":"); S.sub.at = t; if (x) S.sub.inqT = x; render(); });
  const m = $("#atm", v); if (m) { m.onclick = ev => { ev.stopPropagation(); m.nextElementSibling.classList.toggle("open"); }; document.addEventListener("click", () => m.nextElementSibling?.classList.remove("open"), { once: true }); }
  $("#atfill", v) && ($("#atfill", v).onclick = () => attFill());
}
// الشارات الخاصة بيوم موظف (تأخير، خروج مبكر، بصمة ناقصة، واجب، سماح…)
function attPills(e, a, dt) {
  const x = { ...a, empId: e.id, date: dt }, f = outIssue(x) || effFlag(x);
  return [a.in && lateMins(a) > 0 ? pill(`تأخير ${lateMins(a)} د`, "warn") : "", earlyMins(a) ? pill(`خروج مبكر ${earlyMins(a)} د`, "warn") : "", f ? pill(f, "bad") : "",
    lateExcess(x) ? pill(`التأخير رقم ${lateExcess(x)} هذا الشهر — يُعدّ غياباً`, "bad") : autoLateHour(x) ? pill("ساعة زمنية (تأخر)", "warn") : "", inqPill(x),
    ...dutiesOn(e.id, dt).map(d => pill("واجب رسمي: " + (d.place || DUTY_MODES[d.mode]) + (d.mode === "out" && d.leaveAt ? " — خرج " + d.leaveAt : ""), "info")),
    ...exemptionsOn(e.id, dt).map(d => pill("سماح خاص: " + d.kind, "acc")), a.fix?.status === "pending" ? pill("تصحيح بانتظار المدير", "acc") : ""].filter(Boolean).join(" ");
}
function attDayInfo(e, dt) {
  const lv = leaveOn(e.id, dt), a = attOn(e.id, dt) || {};
  if (lv) return { c: "lv", a, p: pill("مجاز — " + lv.type, "info") };
  if (restOn(e.id, dt) && !a.in) return { c: "lv", a, p: pill("استراحة — ذوو الاحتياجات الخاصة", "acc") };
  if (!a.status && !a.in) return dutyFull(e.id, dt) ? { c: "lv", a, p: pill("واجب رسمي", "info") } : { c: "none", a, p: pill("لم يُسجَّل", "") };
  const st = a.status || autoStatus(a.in, e.id, dt), c = st === "غائب" ? "abs" : st === "متأخر" ? "late" : /^إيفاد|استراحة/.test(st) ? "lv" : "ok";
  return { c, a, p: pill(st, c === "abs" ? "bad" : c === "late" ? "warn" : c === "lv" ? "info" : "ok") };
}
function attDay(v) {
  const dt = S.sub.attDate || today(), dep = S.sub.attDept || "", F = S.sub.adF || "";
  const list = activeEmps().filter(e => !dep || e.deptId === dep).sort((a, b) => (a.empNo || "").localeCompare(b.empNo || "")).map(e => ({ e, i: attDayInfo(e, dt) }));
  const off = !isWorkday(dt), cl = closureOn(dt), ro = attRO(dt), n = k => list.filter(x => x.i.c === k).length;
  const sh = (d, k) => { const x = new Date(d + "T12:00:00"); x.setDate(x.getDate() + k); return ymd(x); };
  const FC = [["ok", "حاضر", "var(--ok)"], ["late", "متأخر", "var(--warn)"], ["abs", "غائب", "var(--bad)"], ["lv", "مجاز / واجب", "var(--info)"], ["none", "لم يُسجَّل", "var(--mut)"]];
  v.innerHTML = `<div class="toolbar at-date"><button class="btn sm sec" data-sh="-1" title="اليوم السابق">‹</button><input type="date" id="ad" value="${dt}"><button class="btn sm sec" data-sh="1" title="اليوم التالي">›</button>
     <b>${longDate(dt)}</b><span class="grow"></span><select id="adp" style="width:auto">${opts(S.d.departments.map(d => [d.id, d.name]), dep, "كل الأقسام")}</select></div>${ro && !off ? `<div class="lmsg warn">🔒 ${esc(ro)}</div>` : ""}
   ${off ? `<div class="card"><b>${cl ? "يوم تعطيل: " + esc(cl.reason) : "عطلة نهاية الأسبوع"}</b> <span class="muted small">لا يُسجَّل دوام ولا غياب في هذا اليوم.</span></div>` : `
   <div class="fcards at-fc">${FC.map(([k, l, c]) => `<button data-adf="${k}" class="${F === k ? "on" : ""}" style="--fc:${c}"><b>${n(k)}</b><span>${l}</span></button>`).join("")}</div>
   <input type="search" id="adq" placeholder="ابحث باسم الموظف أو رقمه الوظيفي" style="width:100%;margin:0 0 8px">
   <div class="card" style="padding:0">${list.filter(x => !F || x.i.c === F).map(({ e, i }) => `<div class="tk-row" data-tq="${esc((e.name + " " + (e.empNo || "")).toLowerCase())}"><div class="grow" data-ae="${e.id}" style="cursor:pointer">${person(e, e.jobTitle || "")}<div class="small muted tk-sub">${attPills(e, i.a, dt)}</div></div>
     <div class="at-st">${i.a.in || i.a.out ? `<span class="at-t" dir="ltr">${esc(i.a.in || "—")} – ${esc(i.a.out || "—")}</span>` : ""}${i.p}</div></div>`).join("") || `<div class="empty">لا يوجد</div>`}</div>`}`;
  $("#ad").onchange = e => { S.sub.attDate = e.target.value || today(); render(); };
  $$("[data-sh]", v).forEach(b => b.onclick = () => { S.sub.attDate = sh(dt, Number(b.dataset.sh)); render(); });
  $("#adp").onchange = e => { S.sub.attDept = e.target.value; render(); };
  if (off) return;
  $$("[data-adf]", v).forEach(b => b.onclick = () => { S.sub.adF = F === b.dataset.adf ? "" : b.dataset.adf; render(); });
  $("#adq", v).oninput = e => { const s = e.target.value.trim().toLowerCase(); $$(".tk-row", v).forEach(r => r.style.display = !s || r.dataset.tq.includes(s) ? "" : "none"); };
  $$("[data-ae]", v).forEach(x => x.onclick = () => attEdit(emp(x.dataset.ae), dt));
}
// نافذة يوم موظف: الوقت والحالة، والتصحيح وتسجيل الواجب
function attEdit(e, dt) {
  const a = attOn(e.id, dt) || {}, lv = leaveOn(e.id, dt), bio = String(a.source || "").startsWith("بصمة"), own = S.me.role === "hr" && e.id === S.me.empId, ro = attRO(dt);
  const lk = bio || own || ro || lv || !can("attendance"), ST = ["حاضر", "متأخر", "غائب", "إيفاد / واجب رسمي"];
  modal({ title: esc(e.name) + " — " + fmt(dt), size: "sm", ok: "حفظ",
    body: `${lv ? `<div class="lmsg info">مجاز — ${esc(lv.type)} من ${fmt(lv.from)} إلى ${fmt(lv.to)}</div>` : ""}<div class="tk-sub" style="margin-bottom:8px">${attPills(e, a, dt)} ${bio ? pill(a.source, "info") : ""}</div>
     <div class="form" style="grid-template-columns:1fr 1fr"><div><label>وقت الحضور</label><input type="time" name="in" value="${esc(a.in || "")}" ${lk ? "disabled" : ""}></div><div><label>وقت الانصراف</label><input type="time" name="out" value="${esc(a.out || "")}" ${lk ? "disabled" : ""}></div>
     <div class="full"><label>الحالة</label><select name="status" ${lk ? "disabled" : ""}>${opts(ST, a.status, "—")}</select></div></div>
     ${bio && !ro ? `<div class="hint">وقت البصمة مقفل، والتعديل بطلب تصحيح يعتمده مدير الموارد البشرية.</div>` : ""}
     <div class="toolbar" style="margin:10px 0 0">${bio && !own && !ro && can("attendance") && a.fix?.status !== "pending" ? `<button class="btn sm" data-afx>تصحيح 🔒</button>` : ""}${lv ? "" : `<button class="btn sm sec" data-adu>+ واجب رسمي</button>`}</div>`,
    onMount: el => { const i = $('[name="in"]', el), s = $('[name="status"]', el);
      i.addEventListener("change", () => { if (!s.value || s.value === "حاضر" || s.value === "متأخر") s.value = autoStatus(i.value, e.id, dt); });
      $("[data-afx]", el) && ($("[data-afx]", el).onclick = () => { el.remove(); attFixReq(e.id, dt); });
      $("[data-adu]", el) && ($("[data-adu]", el).onclick = () => { el.remove(); editDuty({ empId: e.id, from: dt, to: dt }); });
      if (lk) { const b = $("[data-ok]", el); b && b.remove(); } },
    onOk: async el => { if (lk) return; const g = k => $(`[name="${k}"]`, el).value, id = `a-${e.id}-${dt}`, old = S.d.attendance.find(x => x.id === id);
      if (!g("status") && !g("in")) throw new Error("أدخل وقت الحضور أو الحالة");
      const st = g("status") || autoStatus(g("in"), e.id, dt);
      const rec = { ...(old || {}), id, empId: e.id, date: dt, in: st === "غائب" ? "" : g("in"), out: st === "غائب" ? "" : g("out"), status: st };
      if (old && (old.in || "") === rec.in && (old.out || "") === rec.out && old.status === rec.status) return;
      if (old?.source === "بصمة") { rec.source = "بصمة (معدَّل يدوياً)"; rec.editedBy = S.me.name; }
      if (rec.in && rec.out) rec.flag = ""; if (st !== "غائب" && rec.flag === "لا توجد بصمة") rec.flag = "";
      await save("attendance", rec); toast("تم الحفظ"); render(); } });
}
function attFill() {
  const dt = S.sub.attDate || today(), dep = S.sub.attDept || "";
  const L = activeEmps().filter(e => (!dep || e.deptId === dep) && !leaveOn(e.id, dt) && !restOn(e.id, dt) && !attOn(e.id, dt) && !(S.me.role === "hr" && e.id === S.me.empId));
  if (!L.length) return toast("لا يوجد موظف بلا سجل في هذا اليوم", true);
  confirmBox(`تسجيل ${L.length} موظف بلا سجل يوم ${fmt(dt)} حاضرين من ${cfg().workStart} إلى ${cfg().workEnd}؟ (من عليه واجب رسمي يُسجَّل «إيفاد / واجب رسمي»)`, async () => {
    await saveBulk("attendance", L.map(e => dutyFull(e.id, dt) ? { id: `a-${e.id}-${dt}`, empId: e.id, date: dt, in: "", out: "", status: "إيفاد / واجب رسمي" } : { id: `a-${e.id}-${dt}`, empId: e.id, date: dt, in: cfg().workStart, out: cfg().workEnd, status: "حاضر" }));
    toast(`تم تسجيل ${L.length} موظف`); render(); }, "تسجيل", "");
}
function monthStats(e, ym) {
  const [y, m] = ym.split("-").map(Number); const from = `${ym}-01`, last = ymd(new Date(y, m, 0)); const to = last > today() ? today() : last;
  const wd = workdays(from, to); const s = { wd: wd.length, p: 0, late: 0, abs: 0, lv: 0, duty: 0, none: 0, lateMin: 0, early: 0, earlyMin: 0, miss: 0, autoH: 0, lateAbs: 0 };
  wd.forEach(d => { if (leaveOn(e.id, d)) return s.lv++; const a = attOn(e.id, d); if (!a) return dutyFull(e.id, d) ? s.duty++ : s.none++; if (a.status === "غائب" && dutyFull(e.id, d)) return s.duty++; if (a.status === "غائب") s.abs++; else if (lateExcess(a)) { s.abs++; s.lateAbs++; } else if (a.status?.startsWith("إيفاد") || a.status === "استراحة") s.duty++; else { s.p++; if (a.status === "متأخر") { s.late++; s.lateMin += lateMins(a); } const em = earlyMins(a); if (em) { s.early++; s.earlyMin += em; } if (effFlag(a) || outIssue(a)) s.miss++; s.autoH += autoLateHour(a); } });
  return s;
}
function attMonth(v) {
  const ym = S.sub.attMonth || today().slice(0, 7); const dep = S.sub.attDept || "";
  const rows = activeEmps().filter(e => !dep || e.deptId === dep).map(e => ({ e, s: monthStats(e, ym) }));
  v.innerHTML = attLockCard(ym) + `<div class="toolbar"><input type="month" id="am" value="${ym}" style="width:auto"><select id="adp" style="width:auto">${opts(S.d.departments.map(d => [d.id, d.name]), dep, "كل الأقسام")}</select><span class="grow"></span><button class="btn sec" id="ex">تصدير Excel</button></div>
  <div class="small muted" style="margin-bottom:6px">أيام الدوام في الشهر حتى اليوم: ${rows[0]?.s.wd ?? 0} يوم</div>
  <input type="search" id="amq" placeholder="ابحث باسم الموظف أو رقمه الوظيفي" style="width:100%;margin:0 0 8px">
  <div class="card" style="padding:0">${rows.map(({ e, s }) => { const base = s.wd - s.lv - s.duty, r = base > 0 ? Math.round(s.p / base * 100) : 100;
    const parts = [`حضور ${s.p}`, s.late && `تأخير ${s.late} (${s.lateMin} د)`, s.autoH && `زمنية ${s.autoH} س`, s.early && `خروج مبكر ${s.early} (${s.earlyMin} د)`, s.miss && `بصمة ناقصة ${s.miss}`, s.abs && `غياب ${s.abs}${s.lateAbs ? ` (منها ${s.lateAbs} تأخير)` : ""}`, s.lv && `إجازات ${s.lv}`, s.duty && `إيفاد ${s.duty}`, s.none && `غير مسجّل ${s.none}`].filter(Boolean).join(" · ");
    return `<div class="tk-row" data-tq="${esc((e.name + " " + (e.empNo || "")).toLowerCase())}" data-go="#/emp/${e.id}" style="cursor:pointer"><div class="grow">${person(e, e.jobTitle || "")}<div class="small muted tk-sub">${parts}</div></div><b style="color:var(--${r >= 95 ? "ok" : r >= 85 ? "warn" : "bad"});font-size:1.05rem">${r}%</b></div>`; }).join("") || `<div class="empty">لا يوجد</div>`}</div>`;
  $("#amq", v).oninput = e => { const q = e.target.value.trim().toLowerCase(); $$(".tk-row", v).forEach(x => x.style.display = !q || x.dataset.tq.includes(q) ? "" : "none"); };
  $("#am").onchange = e => { S.sub.attMonth = e.target.value || today().slice(0, 7); render(); };
  $("#adp").onchange = e => { S.sub.attDept = e.target.value; render(); };
  $("#ex").onclick = () => csv("خلاصة الدوام " + ym, ["الرقم الوظيفي", "الاسم", "الوحدة", "أيام الدوام", "حضور", "تأخير", "دقائق التأخير", "مرات الخروج المبكر", "دقائق الخروج المبكر", "بصمة ناقصة", "غياب", "إجازات", "إيفاد", "غير مسجل"], rows.map(({ e, s }) => [e.empNo, e.name, deptName(e.deptId), s.wd, s.p, s.late, s.lateMin, s.early, s.earlyMin, s.miss, s.abs, s.lv, s.duty, s.none]));
}
function attEmpView(e) {
  const ym = S.sub.empMonth || today().slice(0, 7); const s = monthStats(e, ym);
  const [y, m] = ym.split("-").map(Number); const first = new Date(y, m - 1, 1); const n = new Date(y, m, 0).getDate();
  let cells = DAYS.map(d => `<div class="h">${d}</div>`).join("") + "<div></div>".repeat(first.getDay());
  for (let i = 1; i <= n; i++) {
    const d = `${ym}-${pad(i)}`; let bg = "#f1f4f3", c = "var(--mut)", t = "";
    if (d > today()) { } else if (!isWorkday(d)) { bg = "#f8efdc"; c = "#b5832a"; t = closureOn(d)?.reason || "عطلة"; }
    else if (leaveOn(e.id, d)) { bg = "var(--info-soft)"; c = "var(--info)"; t = "إجازة"; }
    else if (!attOn(e.id, d) && dutyFull(e.id, d)) { bg = "var(--info-soft)"; c = "var(--info)"; t = restOn(e.id, d) ? "استراحة" : "واجب رسمي"; } else { const a = attOn(e.id, d); if (a && lateExcess(a)) { bg = "var(--bad-soft)"; c = "var(--bad)"; t = "تأخير يُعدّ غياباً"; } else if (a?.status === "غائب") { bg = "var(--bad-soft)"; c = "var(--bad)"; t = "غائب"; } else if (a?.status === "متأخر") { bg = "var(--warn-soft)"; c = "var(--warn)"; t = `متأخر ${a.in}`; } else if (a) { bg = "var(--ok-soft)"; c = "var(--ok)"; t = `${a.status} ${a.in || ""}-${a.out || ""}`; } }
    cells += `<div title="${esc(t)}" style="background:${bg};color:${c}">${i}</div>`;
  }
  setTimeout(() => { const el = $("#em"); el && (el.onchange = ev => { S.sub.empMonth = ev.target.value; render(); }); });
  return `<div class="toolbar"><input type="month" id="em" value="${ym}"></div>
  <div class="kpis">${kpi("أيام الدوام", s.wd)}${kpi("حضور", s.p, `${s.late} تأخير / ${s.lateMin} دقيقة`, "var(--ok)")}${kpi("غياب", s.abs, "", "var(--bad)")}${kpi("إجازات", s.lv, "", "var(--info)")}</div>
  <div class="card"><div class="cal">${cells}</div><div class="legend"><span><i style="background:var(--ok-soft)"></i>حاضر</span><span><i style="background:var(--warn-soft)"></i>متأخر</span><span><i style="background:var(--bad-soft)"></i>غائب</span><span><i style="background:var(--info-soft)"></i>إجازة</span><span><i style="background:#f8efdc"></i>عطلة</span></div></div>`;
}


/* ---------- استيراد البصمة (ZKTeco) ---------- */
const normId = s => String(s ?? "").trim().replace(/^0+(?=\d)/, "");
function decodeBytes(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder("utf-16le").decode(buf);
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder("utf-16be").decode(buf);
  if (b.length > 3 && b[1] === 0 && b[3] === 0) return new TextDecoder("utf-16le").decode(buf); // UTF-16 بدون BOM
  const u = new TextDecoder("utf-8").decode(buf);
  return u.includes("�") ? new TextDecoder("windows-1256").decode(buf) : u.replace(/^﻿/, "");
}
function parseDT(s, order) {
  const m = String(s).match(/(\d{1,4})[\/\-.](\d{1,2})[\/\-.](\d{1,4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM|ص|م)?)?/i);
  if (!m) return null;
  let [, a, b, c, H, M, , ap] = m; let y, mo, d;
  if (a.length === 4) { y = +a; mo = +b; d = +c; }
  else { y = +c < 100 ? 2000 + +c : +c; if (order === "mdy" || (order !== "dmy" && +b > 12)) { mo = +a; d = +b; } else { d = +a; mo = +b; } }
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
  const res = { date: `${y}-${pad(mo)}-${pad(d)}` };
  if (H !== undefined) { let h = +H; if (ap && /pm|م/i.test(ap) && h < 12) h += 12; if (ap && /am|ص/i.test(ap) && h === 12) h = 0; res.time = `${pad(h)}:${M}`; }
  return res;
}
function parsePunches(text, order) {
  const lines = text.split(/\r?\n/).map(l => l.replace(/\u0000/g, "")).filter(l => l.trim());
  const out = []; let bad = 0; if (!lines.length) return { out, bad };
  const delim = [";", "\t", ","].map(c => [c, (lines[0].match(new RegExp(c === "\t" ? "\t" : "\\" + c, "g")) || []).length]).sort((x, y) => y[1] - x[1])[0];
  // تقرير «Emp's Attandence Records» من جهاز المركز (iFace950 / برنامجه): عناوين وأسماء أقسام قبل سطر الأعمدة، فيُبحث عن سطر الأعمدة في أول الملف
  const hi = lines.slice(0, 40).findIndex(l => /ac-?no|enroll|user ?id|رقم البصمة|الرقم الوظيفي/i.test(l) && /date|time|التاريخ|الوقت/i.test(l));
  if (hi > 0) { lines.splice(0, hi); delim[0] = "\t"; delim[1] = (lines[0].match(/\t/g) || []).length || delim[1]; if (!delim[1]) delim[0] = [";", ","].find(c => lines[0].includes(c)) || delim[0], delim[1] = 1; }
  const hasHeader = /[A-Za-z؀-ۿ]{2,}/.test(lines[0]) && !parseDT(lines[0], order);
  if (hasHeader && delim[1] > 0) {
    const sp = l => l.split(delim[0]).map(x => x.trim().replace(/^"|"$/g, ""));
    const H = sp(lines[0]).map(h => h.toLowerCase());
    const find = (...rx) => { for (const r of rx) { const i = H.findIndex(h => r.test(h)); if (i >= 0) return i; } return -1; };
    const iId = find(/ac-?no/, /enroll|user ?id|person ?id|emp.*(no|id|code)|badge|pin/, /^no\.?$/, /^id$/, /رقم البصمة|الرقم الوظيفي|^الرقم$|رقم/);
    const iDT = find(/date\W*time|check ?time|punch ?time|att.*time|^time$/, /التاريخ والوقت|وقت البصمة/);
    const iD = find(/^date$/, /^التاريخ$/), iT = find(/^time$/, /^الوقت$/), iNm = find(/^name$/, /^ال[اإ]سم$/);
    // ملف معدَّل يدوياً لقسم واحد (الإسم/التاريخ/الوقت بلا رقم بصمة): يُطابَق الموظف بالاسم (المعرّف «ن:» + الاسم الموحّد)
    const byName = iId < 0 && iNm >= 0 && iD >= 0 && iT >= 0, rid = c => byName ? "ن:" + bioNorm(c[iNm]) : normId(c[iId]);
    out.seen = new Set(); out.notes = [];
    if (!byName && (iId < 0 || (iDT < 0 && iD < 0))) throw new Error("لم أتعرّف على أعمدة الملف (رقم الموظف والتاريخ/الوقت). أرسل لي نموذجاً من الملف لأضيف صيغته.");
    lines.slice(1).forEach(l => { const c = sp(l);
      if (byName ? !bioNorm(c[iNm]) || !parseDT(c[iD], order) : !/\d/.test(c[iId] || "")) return;   // سطر عنوان قسم أو تذييل صفحة
      // خانة الوقت قد تحوي كل بصمات اليوم «08:27 13:34»، أو ملاحظة مثل «استراحة خفارة»
      if (iD >= 0 && iT >= 0 && iD !== iT) { const day = parseDT(c[iD], order), T = String(c[iT] || "").match(/\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM|ص|م)?/gi) || [];
        if (iNm >= 0 && c[iNm]) (out.names = out.names || {})[rid(c)] = String(c[iNm]).trim();
        if (day) { out.seen.add(rid(c) + "|" + day.date); const nt = String(c[iT] || "").replace(/\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM|ص|م)?/gi, "").replace(/[()\s]+/g, " ").trim(); if (nt && !T.length) out.notes.push({ id: rid(c), date: day.date, note: nt }); }
        if (day && T.length) T.forEach(x => { const p = parseDT(`${c[iD]} ${x}`, order); if (p?.time) out.push({ id: rid(c), ...p }); });
        else if (!day) bad++;   // خانة وقت فارغة = لم يبصم، وتُعالج في «تسجيل غائب»
        return; }
      const raw = c[iDT >= 0 ? iDT : iD], T = String(raw || "").match(/\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM|ص|م)?/gi) || [];
      const day = parseDT(raw, order); if (day && T.length > 1) T.forEach(x => { const p = parseDT(`${day.date.split("-").join("-")} ${x}`, order); if (p?.time) out.push({ id: normId(c[iId]), ...p }); });
      else { const p = parseDT(raw, order); if (p?.time && c[iId]) out.push({ id: normId(c[iId]), ...p }); else bad++; } });
  } else {
    lines.forEach(l => { // صيغة attlog.dat:  رقم  التاريخ الوقت  ...
      const m = l.match(/^\s*(\S+)[\s,;]+(\d{1,4}[\/\-.]\d{1,2}[\/\-.]\d{1,4}[ T]+\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)/i);
      const p = m && parseDT(m[2], order); if (p?.time) out.push({ id: normId(m[1]), ...p }); else bad++;
    });
  }
  return { out, bad };
}
// اقتراح الموظف من الاسم في ملف الجهاز (الجهاز يكتب الاسم مختصراً، مثل «علي ساجد»): يُقترح فقط إن طابق موظفاً واحداً
const bioNorm = s => String(s || "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[^\u0621-\u064Aa-z0-9 ]/gi, "").replace(/\s+/g, " ").trim();
function bioGuess(nm) { const q = bioNorm(nm); if (q.split(" ").length < 2) return "";
  const L = S.d.employees.filter(e => !e.bioId && (e.status || "مستمر") === "مستمر" && (bioNorm(e.name) + " ").startsWith(q + " ")); return L.length === 1 ? L[0].id : ""; }
function bioMap() { const m = {}; S.d.employees.forEach(e => { if (e.bioId) m[normId(e.bioId)] = e; }); S.d.employees.forEach(e => { const k = normId(e.empNo); if (k && !m[k]) m[k] = e; });
  S.d.employees.forEach(e => { if (e.bioName) m["ن:" + bioNorm(e.bioName)] = e; }); return m; }
// معرّف بالاسم: «اسم الجهاز» المحفوظ في الملف، وإلا اسم يطابق موظفاً مستمراً واحداً فقط
const bioRes = (map, id) => map[id] || (id.startsWith("ن:") ? (map[id] = (() => { const q = id.slice(2); if (q.split(" ").length < 2) return null;
  const L = activeEmps().filter(e => (bioNorm(e.name) + " ").startsWith(q + " ")); return L.length === 1 ? L[0] : null; })()) : null);
function buildImport(punches, opt) {
  const map = bioMap(), unknown = {}, groups = {}, ids = new Set(punches.map(p => p.id));
  // «تسجيل غائب» لمن رُبط رقم بصمته فقط (أو رقمه الوظيفي موجود في الملف): غير المربوط لا يُعدّ غائباً (ملاحظة سيف 2026-12-29: سُجّل الجميع غائبين)
  const seen = S.sub.impSeen, notes = S.sub.impNotes || [], seenE = new Set(), noteE = {};
  if (seen) seen.forEach(k => { const [i, d] = k.split("|"), e = bioRes(map, i); if (e) seenE.add(e.id + "|" + d); });
  notes.forEach(n => { const e = bioRes(map, n.id); if (e) noteE[e.id + "|" + n.date] = n.note; });
  // إن كان في الملف سطر لكل موظف (تقرير الجهاز) فالغياب لمن ظهر في الملف بلا بصمة فقط، فملف قسم واحد لا يجعل باقي الأقسام غائبين
  const linked = (e, d) => seen ? seenE.has(e.id + "|" + d) : !!e.bioId || ids.has(normId(e.empNo));
  punches.forEach(p => { const e = bioRes(map, p.id); if (!e) { unknown[p.id] = (unknown[p.id] || 0) + 1; return; } const k = e.id + "|" + p.date; (groups[k] = groups[k] || []).push(p.time); });
  const dates = [...new Set(punches.map(p => p.date))].sort();
  const mid = (toMin(cfg().workStart) + toMin(cfg().workEnd)) / 2;
  const recs = [], skipped = { off: 0, leave: 0, manual: 0 };
  Object.entries(groups).forEach(([k, times]) => {
    const [empId, date] = k.split("|"); times.sort();
    if (!isWorkday(date)) { skipped.off++; return; }
    if (leaveOn(empId, date)) { skipped.leave++; return; }
    const id = `a-${empId}-${date}`, old = S.d.attendance.find(a => a.id === id);
    if (old && old.source !== "بصمة" && !opt.overwrite) { skipped.manual++; return; }
    if (old?.source === "بصمة") { [old.in, old.out].forEach(x => x && !times.includes(x) && times.push(x)); times.sort(); } // دمج مع استيراد سابق
    // أول بصمة صباحية = حضور. بصمة الانصراف: آخر بصمة لا تتجاوز نهاية نافذة الانصراف؛ وما بعدها لا يُحتسب
    const outTo = toMin(cfg().outTo || "15:00");
    let inT = toMin(times[0]) < mid ? times[0] : "", flag = "";
    const rest = times.filter(t => !inT || (t !== inT && toMin(t) - toMin(inT) >= 30));
    const valid = rest.filter(t => toMin(t) <= outTo), outT = valid.length ? valid[valid.length - 1] : "";
    if (!inT) flag = "لم يبصم حضوراً";
    else if (!outT) flag = rest.length ? "انصراف بعد " + (cfg().outTo || "15:00") + " — غير محتسب" : "لم يبصم انصرافاً";
    recs.push({ ...(old || {}), id, empId, date, in: inT, out: outT, status: (old?.inquiry?.decision === "absent" || old?.inquiryIn?.decision === "absent") ? "غائب" : ["none", "hourly"].includes(old?.inquiryIn?.decision) ? "حاضر" : inT ? autoStatus(inT, empId, date) : "حاضر", source: "بصمة", flag, punches: times.length });
  });
  if (opt.absent) {
    const t = today(), withData = new Set(dates);
    dates.filter(d => d <= t && isWorkday(d) && withData.has(d)).forEach(d => activeEmps().forEach(e => {
      if (recs.some(r => r.empId === e.id && r.date === d) || leaveOn(e.id, d)) return;
      if (!linked(e, d)) { if (!seen) skipped.unlinked = (skipped.unlinked || 0) + 1; return; }
      if (noteE[e.id + "|" + d]) { (skipped.notes = skipped.notes || []).push({ empId: e.id, date: d, note: noteE[e.id + "|" + d] }); return; }
      const id = `a-${e.id}-${d}`, old = S.d.attendance.find(a => a.id === id);
      if (old && (old.source !== "بصمة" || old.in || old.out) && !opt.overwrite) return;
      if (dutyFull(e.id, d)) return recs.push({ ...(old || {}), id, empId: e.id, date: d, in: "", out: "", status: restOn(e.id, d) ? "استراحة" : "إيفاد / واجب رسمي", source: "بصمة", flag: "" });
      recs.push({ ...(old || {}), id, empId: e.id, date: d, in: "", out: "", status: "غائب", source: "بصمة", flag: "لا توجد بصمة" });
    }));
  }
  return { recs, unknown, dates, skipped, names: S.sub.impNames || {} };
}
function attImport(v) {
  const st = S.sub.imp || (S.sub.imp = { order: "auto", overwrite: false, absent: true });
  v.innerHTML = `<div class="card"><label class="at-drop"><input type="file" id="bf" multiple><b>اختر ملف البصمة</b><span>ملف Excel من جهاز البصمة، أو ملف قسم معدّل، أو ملف attlog.dat</span></label>
   <details class="at-opt"><summary>خيارات</summary><div class="form" style="margin-top:8px">
    <div><label>صيغة التاريخ في الملف</label><select id="bo">${opts([["auto", "تلقائي"], ["dmy", "يوم/شهر/سنة"], ["mdy", "شهر/يوم/سنة"]], st.order)}</select></div>
    <div class="full"><label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" id="ba" style="width:auto" ${st.absent ? "checked" : ""}> تسجيل «غائب» لمن لم يبصم (عدا المجازين)</label>
    <label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" id="bw" style="width:auto" ${st.overwrite ? "checked" : ""}> استبدال السجلات المُدخلة يدوياً</label></div></div></details></div><div id="bp"></div>`;
  const run = guard(async () => {
    const files = [...$("#bf").files]; if (!files.length) return;
    let all = [], bad = 0; const nms = {}; let seen = null, notes = [];
    for (const f of files) { const k = typeof xlKind === "function" ? await xlKind(f) : "text", txt = k === "text" ? decodeBytes(await f.arrayBuffer()) : xlRowsToText((await xlRows(f)).filter(r => r.some(x => String(x).trim()))); const r = parsePunches(txt, st.order); Object.assign(nms, r.out.names || {}); if (r.out.seen) { seen = seen || new Set(); r.out.seen.forEach(k => seen.add(k)); notes = notes.concat(r.out.notes); } all = all.concat(r.out); bad += r.bad; }
    S.sub.impNames = nms; S.sub.impSeen = seen; S.sub.impNotes = notes;
    if (!all.length) throw new Error("لم أجد أي بصمة مقروءة في الملف. تأكد من اختيار ملف سجل الحضور.");
    S.sub.impPunches = all; S.sub.impBad = bad; preview();
  });
  const preview = () => {
    const P = S.sub.impPunches; if (!P) return;
    const r = buildImport(P, st); const by = {}; r.recs.forEach(x => (by[x.date] = by[x.date] || []).push(x));
    const unk = Object.entries(r.unknown);
    $("#bp").innerHTML = `<div class="kpis">${kpi("البصمات المقروءة", num(P.length), S.sub.impBad ? `${S.sub.impBad} سطر غير مقروء` : "", "var(--pri)")}${kpi("الفترة", r.dates.length ? `${fmt(r.dates[0]).slice(0, 5)} – ${fmt(r.dates.at(-1)).slice(0, 5)}` : "—", `${r.dates.length} يوم`, "var(--info)")}
     ${kpi("سجلات دوام ستُحفظ", num(r.recs.length), `منها غياب: ${r.recs.filter(x => x.status === "غائب").length}`, "var(--ok)")}${kpi("متأخرون", num(r.recs.filter(x => x.status === "متأخر").length), `بصمة ناقصة: ${r.recs.filter(x => effFlag(x) && x.status !== "غائب").length}`, "var(--warn)")}
     ${kpi("أرقام غير معروفة", num(unk.length), "تحتاج ربطاً بموظف", unk.length ? "var(--bad)" : "var(--ok)")}</div>
     ${r.skipped.off || r.skipped.leave || r.skipped.manual ? `<p class="hint">تم تجاهل: ${r.skipped.off ? `${r.skipped.off} بصمة في أيام عطل · ` : ""}${r.skipped.leave ? `${r.skipped.leave} لموظفين مجازين · ` : ""}${r.skipped.manual ? `${r.skipped.manual} يوم مسجّل يدوياً مسبقاً` : ""}</p>` : ""}
     ${r.skipped.unlinked ? `<div class="lmsg warn">لم يُسجَّل «غائب» لـ ${r.skipped.unlinked} موظف لأن رقم بصمته غير مربوط بعد. اربط الأرقام أدناه ثم أعد المعاينة.</div>` : ""}
     ${r.skipped.notes?.length ? `<div class="card"><h3>ملاحظات في الملف بلا بصمة (لم يُسجَّل لهم غياب)</h3><p class="hint">مثل الإجازة أو الاستراحة. سجّلها من مكانها إن لم تكن مسجّلة في النظام.</p>${table(["التاريخ", "الموظف", "الملاحظة"], r.skipped.notes.map(x => `<tr><td>${fmt(x.date)}</td><td>${esc(emp(x.empId)?.name)}</td><td>${esc(x.note)}</td></tr>`))}</div>` : ""}
     ${unk.length ? `<div class="card" style="border-color:#f0c8c2"><h3>أرقام في الجهاز غير مربوطة بأي موظف</h3><p class="hint">اختر الموظف المقابل لكل رقم — سيُحفظ في ملفه كـ«رقم البصمة» ويُطابَق تلقائياً في المرات القادمة.</p>
       ${table(["رقم البصمة", "الاسم في الجهاز", "عدد البصمات", "الموظف"], unk.map(([id, n]) => `<tr><td><b>${id.startsWith("ن:") ? "—" : esc(id)}</b></td><td>${esc(r.names[id] || "")}</td><td>${n}</td><td><select data-bio="${esc(id)}">${empOptions(bioGuess(r.names[id]), S.d.employees.filter(e => id.startsWith("ن:") || !e.bioId))}</select></td></tr>`))}
       <div class="toolbar" style="margin:10px 0 0"><button class="btn sec" id="lk">حفظ الربط وإعادة المعاينة</button></div></div>` : ""}
     <div class="card"><h3>معاينة<span class="sp"></span><button class="btn" id="ok" ${r.recs.length ? "" : "disabled"}>اعتماد الاستيراد (${r.recs.length} سجل)</button></h3>
     ${table(["التاريخ", "الموظف", "الحضور", "الانصراف", "الحالة", "ملاحظة"], Object.keys(by).sort().reverse().flatMap(d => by[d].sort((a, b) => (emp(a.empId)?.empNo || "").localeCompare(emp(b.empId)?.empNo || "")).map(x => `<tr><td>${fmt(d)}</td><td>${esc(emp(x.empId)?.name)}</td><td>${x.in || "—"}</td><td>${x.out || "—"}</td><td>${pill(x.status, x.status === "غائب" ? "bad" : x.status === "متأخر" ? "warn" : "ok")}</td><td>${effFlag(x) ? pill(x.flag, "") : ""}${dutiesOn(x.empId, x.date).length ? pill("واجب رسمي", "info") : ""}${earlyMins(x) ? pill("خروج مبكر " + earlyMins(x) + " د", "warn") : ""}</td></tr>`)).slice(0, 400))}</div>`;
    $("#lk") && ($("#lk").onclick = guard(async () => { const ch = $$("[data-bio]").filter(s => s.value); for (const s of ch) await save("employees", { ...emp(s.value), ...(s.dataset.bio.startsWith("ن:") ? { bioName: r.names[s.dataset.bio] || s.dataset.bio.slice(2) } : { bioId: s.dataset.bio }) }); toast(`تم ربط ${ch.length} رقم`); preview(); }));
    $("#ok").onclick = guard(async () => { await saveBulk("attendance", r.recs.map(x => ({ ...x, _imp: true }))); toast(`تم استيراد ${r.recs.length} سجل دوام`); S.sub.impPunches = null; S.sub.at = "day"; S.sub.attDate = r.dates.filter(d => d <= today()).at(-1) || today(); render(); });
  };
  $("#bf").onchange = run;
  $("#bo").onchange = e => { st.order = e.target.value; if ($("#bf").files.length) run(); };
  $("#ba").onchange = e => { st.absent = e.target.checked; preview(); };
  $("#bw").onchange = e => { st.overwrite = e.target.checked; preview(); };
  preview();
}


/* ---------- السماح الخاص ---------- */
const EXEMPT_KINDS = { "تكليف بموافقة رسمية": [30, 0], "حالة صحية بتقرير طبي": [30, 30], "دراسة / دوام مسائي": [0, 60], "أخرى": [0, 0] };
function exemptStatus(x) { const t = today(); if (x.from > t) return ["لم يبدأ", "info"]; if (x.to && x.to < t) return ["منتهٍ", ""]; if (x.to && daysBetween(t, x.to) <= 7) return [`ينتهي بعد ${daysBetween(t, x.to)} يوم`, "warn"]; return ["سارٍ", "ok"]; }
function exemptTable(L, showEmp = true) {
  const canE = can("attendance"); setTimeout(() => $$("[data-snx]").forEach(b => b.onclick = () => snCancel(b.dataset.snx)));
  return table([...(showEmp ? ["الموظف"] : []), "النوع", "سماح الحضور", "سماح الانصراف", "من", "إلى", "الأمر الإداري", "الحالة", ...(canE ? [""] : [])], L.map(x => { const [sl, sc] = exemptStatus(x);
    return `<tr>${showEmp ? `<td>${person(emp(x.empId))}</td>` : ""}<td>${pill(x.kind, "acc")}${x.kind === SN_KIND ? `<div class="small"><b>${esc(snLabel(x))}</b>${x.orderNo ? "" : ""}</div>` : ""}${x.note ? `<div class="small muted">${esc(x.note)}</div>` : ""}</td><td>${x.startMins ? `<b>${x.startMins}</b> د` : "—"}</td><td>${x.endMins ? `<b>${x.endMins}</b> د` : "—"}</td><td>${fmt(x.from)}</td><td>${x.to ? fmt(x.to) : "مفتوح"}</td><td>${esc(x.orderNo)}</td><td>${pill(sl, sc)}</td>${canE ? `<td><button class="btn sm sec" data-act="editx" data-id="${x.id}">تعديل</button>${x.kind === SN_KIND && !x.to ? ` <button class="btn sm sec" data-snx="${x.id}">إلغاء بأمر</button>` : ""} <button class="btn sm sec" data-act="delx" data-id="${x.id}">حذف</button></td>` : ""}</tr>`; }), "لا يوجد سماح خاص");
}
function exemptCard(e, canAdd) {
  const L = (S.d.exemptions || []).filter(x => x.empId === e.id).sort((a, b) => b.from.localeCompare(a.from));
  if (!canAdd && !L.length) return "";
  return `<div class="card"><h3>السماح الخاص${canAdd && can("attendance") ? `<span class="sp"></span><button class="btn sm" id="nx">+ سماح خاص</button>` : ""}</h3>${exemptTable(L, false)}</div>`;
}
function editExempt(rec = {}) {
  if (rec.kind === SN_KIND) return editSN(rec);
  const isNew = !rec.id;
  rec = { kind: "تكليف بموافقة رسمية", from: today(), startMins: 30, endMins: 0, ...rec };
  modal({
    title: isNew ? "إضافة سماح خاص" : "تعديل السماح الخاص",
    body: `<div class="form">
      <div class="full"><label>الموظف <span class="req">*</span></label><select name="empId">${empOptions(rec.empId)}</select></div>
      <div class="full"><label>النوع</label><select name="kind">${opts(Object.keys(EXEMPT_KINDS), rec.kind)}</select><div class="hint">لذوي الاحتياجات الخاصة استعمل زر «+ ذوو الاحتياجات الخاصة».</div></div>
      <div><label>دقائق سماح إضافية عند الحضور</label><input type="number" min="0" max="240" name="startMins" value="${esc(rec.startMins)}"></div>
      <div><label>دقائق سماح إضافية عند الانصراف</label><input type="number" min="0" max="240" name="endMins" value="${esc(rec.endMins)}"></div>
      <div><label>من تاريخ</label><input type="date" name="from" value="${esc(rec.from)}"></div>
      <div><label>إلى تاريخ <span class="hint">(اتركه فارغاً إن كان مفتوحاً)</span></label><input type="date" name="to" value="${esc(rec.to || "")}"></div>
      <div><label>رقم الأمر الإداري / الموافقة</label><input name="orderNo" value="${esc(rec.orderNo)}"></div>
      <div><label>ملاحظات</label><input name="note" value="${esc(rec.note)}"></div>
      <div class="full hint" id="xh" style="background:var(--pri-soft);border-radius:8px;padding:8px 10px"></div></div>`,
    onMount: el => {
      const k = $('[name="kind"]', el);
      const hint = () => { const v = formVals(el); const c = cfg(); const add = (t, m) => { const x = toMin(t) + m; return `${pad(Math.floor(x / 60))}:${pad(((x % 60) + 60) % 60)}`; };
        $("#xh", el).innerHTML = `خلال هذه المدة يُعدّ الموظف غير متأخر إذا حضر حتى <b>${add(c.autoHourlyFrom || "08:36", (v.startMins || 0) - 1)}</b>، ويُقبل انصرافه من <b>${add(c.outFrom || "14:15", -(v.endMins || 0))}</b> بدلاً من ${c.outFrom || "14:15"} (وبصمة الانصراف تبقى إلزامية حتى ${c.outTo || "15:00"}).`; };
      k.addEventListener("change", () => { const [a, b] = EXEMPT_KINDS[k.value]; $('[name="startMins"]', el).value = a; $('[name="endMins"]', el).value = b; hint(); });
      $$("[name]", el).forEach(i => i.addEventListener("input", hint)); hint();
    },
    onOk: async el => {
      const v = formVals(el);
      if (!v.empId) throw new Error("اختر الموظف");
      if (!v.startMins && !v.endMins) throw new Error("حدد دقائق السماح للحضور أو الانصراف");
      if (!v.from) throw new Error("حدد تاريخ البداية");
      if (v.to && v.to < v.from) throw new Error("تاريخ النهاية قبل البداية");
      await save("exemptions", { ...rec, ...v }); toast("تم حفظ السماح الخاص"); render();
    }
  });
}
function attExempt(v) {
  const show = S.sub.xShow || "active"; const t = today();
  const L = (S.d.exemptions || []).filter(x => show === "all" || (x.from <= t && (!x.to || x.to >= t)) || (show === "active" && x.from > t)).sort((a, b) => (a.to || "9999").localeCompare(b.to || "9999"));
  v.innerHTML = `<p class="hint">سماح إضافي لموظفين محددين ولمدة محددة (تكليف أو موافقة رسمية، حالة صحية...) يُضاف إلى السماح العام، ويُطبَّق تلقائياً على الدوام اليومي والبصمة المستوردة والخلاصة الشهرية والتقارير. ينبّه النظام قبل انتهائه بأسبوع.</p>
  <div class="toolbar"><select id="xs">${opts([["active", "الساري والقادم"], ["all", "الكل (مع المنتهي)"]], show)}</select><span class="grow"></span><button class="btn sec" id="ncp">تعويض يوم استراحة</button><button class="btn sec" id="nsn">+ ذوو الاحتياجات الخاصة</button><button class="btn" id="nx2">+ سماح خاص</button></div>
  <div class="card" style="padding:0">${exemptTable(L)}</div>`;
  $("#xs").onchange = e => { S.sub.xShow = e.target.value; render(); };
  $("#nx2").onclick = () => editExempt(); $("#nsn").onclick = () => editSN(); $("#ncp").onclick = () => restCompReq();
  bindRowActions(v);
}


/* ---------- الواجبات الرسمية خارج المركز ---------- */
// تحديث سجلات الدوام المتأثرة بعد إضافة/تعديل/حذف واجب (الغياب ← واجب، وإعادة احتساب التأخير)
async function syncDutyAttendance(d) {
  if (!d) return; const items = [];
  workdays(d.from, d.to || d.from).forEach(day => {
    const a = attOn(d.empId, day); const full = dutyFull(d.empId, day);
    if (a) {
      let st = a.status;
      if (full && (st === "غائب" || !st) && !a.in) st = "إيفاد / واجب رسمي";
      else if (!full && st === "إيفاد / واجب رسمي" && a.byDuty && !a.in) st = "غائب";
      else if (a.in && (st === "حاضر" || st === "متأخر")) st = autoStatus(a.in, a.empId, a.date);
      if (st !== a.status) items.push({ ...a, status: st, byDuty: full ? d.id : "" });
    } else if (full && day <= today()) items.push({ id: `a-${d.empId}-${day}`, empId: d.empId, date: day, in: "", out: "", status: "إيفاد / واجب رسمي", source: "واجب رسمي", byDuty: d.id });
  });
  if (items.length) await saveBulk("attendance", items);
}
function dutyTable(L, showEmp = true) {
  const canE = can("attendance");
  return table([...(showEmp ? ["الموظف"] : []), "التاريخ", "نوع الإعفاء", "الجهة / المكان", "وقت الخروج", "الأمر / الموافقة", "الغرض", ...(canE ? [""] : [])], L.map(x => `<tr>${showEmp ? `<td>${person(emp(x.empId))}</td>` : ""}<td>${fmt(x.from)}${x.to && x.to !== x.from ? ` — ${fmt(x.to)}` : ""}</td><td>${pill(DUTY_MODES[x.mode], x.mode === "full" ? "acc" : "info")}</td><td class="wrap">${esc(x.place)}</td><td>${esc(x.leaveAt || "—")}</td><td>${esc(x.orderNo)}${x.approvedBy ? `<div class="small muted">${esc(x.approvedBy)}</div>` : ""}</td><td class="wrap">${esc(x.purpose)}</td>${canE ? `<td><button class="btn sm sec" data-act="editduty" data-id="${x.id}">تعديل</button> <button class="btn sm sec" data-act="delduty" data-id="${x.id}">حذف</button></td>` : ""}</tr>`), "لا توجد واجبات رسمية");
}
function dutyCard(e, canAdd) {
  const L = (S.d.duties || []).filter(x => x.empId === e.id).sort((a, b) => b.from.localeCompare(a.from)).slice(0, 12);
  if (!canAdd && !L.length) return "";
  return `<div class="card"><h3>الواجبات الرسمية خارج المركز${canAdd && can("attendance") ? `<span class="sp"></span><button class="btn sm" id="nduty">+ واجب رسمي</button>` : ""}</h3>${dutyTable(L, false)}</div>`;
}
function editDuty(rec = {}) {
  const isNew = !rec.id;
  rec = { mode: "out", from: today(), to: today(), ...rec };
  modal({
    title: isNew ? "تسجيل واجب رسمي خارج المركز" : "تعديل الواجب الرسمي",
    body: `<div class="form">
      <div class="full"><label>الموظف <span class="req">*</span></label><select name="empId">${empOptions(rec.empId)}</select></div>
      <div class="full"><label>نوع الإعفاء</label><select name="mode">${opts(Object.entries(DUTY_MODES), rec.mode)}</select><div class="hint" id="dh"></div></div>
      <div><label>من تاريخ</label><input type="date" name="from" value="${esc(rec.from)}"></div>
      <div><label>إلى تاريخ</label><input type="date" name="to" value="${esc(rec.to || rec.from)}"></div>
      <div id="lw"><label>وقت الخروج من المركز (اختياري)</label><input type="time" name="leaveAt" value="${esc(rec.leaveAt || "")}"></div>
      <div><label>الجهة / المكان</label><input name="place" value="${esc(rec.place)}" placeholder="مثال: دائرة صحة كربلاء"></div>
      <div><label>رقم الأمر الإداري / الكتاب</label><input name="orderNo" value="${esc(rec.orderNo)}"></div>
      <div><label>الموافقة من</label><input name="approvedBy" value="${esc(rec.approvedBy)}" placeholder="مثال: مدير المركز"></div>
      <div class="full"><label>الغرض</label><input name="purpose" value="${esc(rec.purpose)}" placeholder="مثال: تسليم كشوفات / اجتماع / لجنة"></div></div>`,
    onMount: el => { const m = $('[name="mode"]', el); const upd = () => { $("#lw", el).classList.toggle("hide", m.value !== "out");
      $("#dh", el).textContent = { out: "الموظف يبصم حضوراً ثم يخرج للواجب — لا يُطلب منه بصمة انصراف ولا يُحسب عليه خروج مبكر.", in: "الموظف يذهب للواجب صباحاً ثم يأتي للمركز — لا يُحسب عليه تأخير ولا تُطلب بصمة حضور.", full: "الموظف خارج المركز طوال اليوم — لا يُحسب غائباً ويُسجَّل دوامه «إيفاد / واجب رسمي»." }[m.value]; };
      m.onchange = upd; upd(); },
    onOk: async el => {
      const v = formVals(el);
      if (!v.empId) throw new Error("اختر الموظف");
      if (!v.from) throw new Error("حدد التاريخ");
      if (!v.to) v.to = v.from; if (v.to < v.from) throw new Error("تاريخ النهاية قبل البداية");
      if (v.mode !== "out") v.leaveAt = "";
      if (!workdays(v.from, v.to).length) throw new Error("الفترة كلها أيام عطل");
      const lv = workdays(v.from, v.to).find(d => leaveOn(v.empId, d)); if (lv) throw new Error(`الموظف مجاز في ${fmt(lv)}`);
      const old = rec.id ? { ...S.d.duties.find(x => x.id === rec.id) } : null;
      const saved = await save("duties", { ...rec, ...v });
      await syncDutyAttendance(saved); if (old && (old.from !== saved.from || old.to !== saved.to || old.mode !== saved.mode)) await syncDutyAttendance(old);
      toast("تم تسجيل الواجب الرسمي"); render();
    }
  });
}
function attDuties(v) {
  const ym = S.sub.dutyM || today().slice(0, 7); const dep = S.sub.attDept || "";
  const L = (S.d.duties || []).filter(x => (x.from.startsWith(ym) || (x.to || x.from).startsWith(ym) || (x.from < ym && (x.to || x.from) > ym)) && (!dep || emp(x.empId)?.deptId === dep)).sort((a, b) => b.from.localeCompare(a.from));
  v.innerHTML = `<p class="hint">يُسجَّل الواجب الرسمي خارج المركز بناءً على أمر إداري أو موافقة، فيُعفى الموظف تلقائياً من بصمة الانصراف أو الحضور أو اليوم كاملاً، ولا يُحسب عليه خروج مبكر أو تأخير أو غياب أو بصمة ناقصة. يمكن تسجيله مسبقاً أو بأثر رجعي، أو مباشرة من زر «+ واجب» في الدوام اليومي.</p>
  <div class="kpis">${Object.entries(DUTY_MODES).map(([k, l], i) => kpi(l, num(L.filter(x => x.mode === k).length), "هذا الشهر", ["var(--info)", "var(--pri)", "var(--acc)"][i])).join("")}</div>
  <div class="toolbar"><input type="month" id="dm" value="${ym}"><select id="dd">${opts(S.d.departments.map(d => [d.id, d.name]), dep, "كل الأقسام")}</select><span class="grow"></span><button class="btn sec" id="dx">تصدير Excel</button><button class="btn" id="nd2">+ واجب رسمي</button></div>
  <div class="card" style="padding:0">${dutyTable(L)}</div>`;
  $("#dm").onchange = e => { S.sub.dutyM = e.target.value || today().slice(0, 7); render(); };
  $("#dd").onchange = e => { S.sub.attDept = e.target.value; render(); };
  $("#nd2").onclick = () => editDuty();
  $("#dx").onclick = () => csv("الواجبات الرسمية " + ym, ["الرقم الوظيفي", "الاسم", "الوحدة", "من", "إلى", "نوع الإعفاء", "الجهة", "وقت الخروج", "رقم الأمر", "الموافقة من", "الغرض"], L.map(x => { const e = emp(x.empId) || {}; return [e.empNo, e.name, deptName(e.deptId), x.from, x.to, DUTY_MODES[x.mode], x.place, x.leaveAt, x.orderNo, x.approvedBy, x.purpose]; }));
  bindRowActions(v);
}


/* ---------- لوحة الموظف المختص (حسب صلاحياته) ---------- */
function lastWorkdays(n, from = today()) { const out = []; let d = from; while (out.length < n) { if (isWorkday(d)) out.push(d); d = addDays(d, -1); } return out; }
function pgClerkHome(v) {
  const t = today(), act = activeEmps(), P = myPerms(); const parts = [];
  const sec = (title, ic, color, kpis, body, actions) => `<div class="card" style="border-top:4px solid ${color}"><h3>${icon(ic)} ${title}<span class="sp"></span>${actions || ""}</h3><div class="kpis" style="margin-bottom:${body ? 14 : 0}px">${kpis}</div>${body || ""}</div>`;
  if (P.includes("attendance")) {
    const wd = isWorkday(t);
    const rec = act.filter(e => attOn(e.id, t)).length, lv = act.filter(e => leaveOn(e.id, t)).length, du = act.filter(e => dutiesOn(e.id, t).length).length;
    const notRec = wd ? act.filter(e => !attOn(e.id, t) && !leaveOn(e.id, t) && !dutyFull(e.id, t)).length : 0;
    const late = act.filter(e => attOn(e.id, t)?.status === "متأخر").length;
    const week = lastWorkdays(5); const miss = [];
    week.forEach(d => act.forEach(e => { const a = attOn(e.id, d); const f = a && a.status !== "غائب" && (outIssue(a) || effFlag(a)); if (f) miss.push({ e, d, f }); }));
    const bio = S.d.attendance.filter(a => a.source?.startsWith("بصمة")).map(a => a.date).sort().at(-1);
    const expX = (S.d.exemptions || []).filter(x => x.to && x.to >= t && daysBetween(t, x.to) <= 7);
    parts.push(sec("الدوام والبصمة", "clock", "var(--pri2)",
      kpi("آخر يوم مستورد من البصمة", bio ? fmt(bio) : "لا يوجد", bio && wd && bio < lastWorkdays(2)[1] ? pill("يحتاج استيراداً", "bad") : "", bio ? "var(--ok)" : "var(--bad)") +
      kpi("سُجِّل دوامهم اليوم", `${rec} / ${act.length}`, wd ? (notRec ? `${notRec} غير مسجّل` : "مكتمل") : "يوم عطلة", notRec ? "var(--warn)" : "var(--ok)") +
      kpi("متأخرون اليوم", num(late), "", "var(--warn)") + kpi("في واجب رسمي اليوم", num(du), `مجازون: ${lv}`, "var(--info)") +
      kpi("مخالفات بصمة بلا استفسار", num(inqCandidates().length), "حضور بعد 9:00 أو انصراف", inqCandidates().length ? "var(--bad)" : "var(--ok)") +
      kpi("استفسارات بانتظار القرار", num(inqItems("answered").length), `بانتظار الجواب: ${inqItems("open").length}`, "var(--info)"),
      (miss.length ? `<h3 class="small">بصمات ناقصة تحتاج مراجعة (قد يكون الموظف في واجب لم يُسجَّل)</h3>${table(["التاريخ", "الموظف", "الملاحظة", ""], miss.slice(0, 8).map(m => `<tr><td>${fmt(m.d)}</td><td>${person(m.e)}</td><td>${pill(m.f, "bad")}</td><td><button class="btn sm sec" data-qduty="${m.e.id}|${m.d}">+ واجب رسمي</button></td></tr>`))}` : "") +
      (expX.length ? `<div class="alerts" style="margin-top:10px">${expX.map(x => `<div class="alert" style="--c:var(--acc)"><span class="dot"></span><span class="t">السماح الخاص (${esc(x.kind)}) لـ ${esc(emp(x.empId)?.name)} ينتهي في ${fmt(x.to)}</span></div>`).join("")}</div>` : ""),
      `<a class="btn sec sm" href="#/attendance" data-tabgo="at:inq">استفسارات البصمة</a> <a class="btn sec sm" href="#/attendance" data-tabgo="at:import">استيراد البصمة</a> <a class="btn sm" href="#/attendance" data-tabgo="at:day">الدوام اليومي</a>`));
  }
  if (P.includes("leaves")) {
    const k = leaveClerkKpis();
    parts.push(sec("الإجازات", "leave", "var(--info)", k.html, lvHomeTasks(), `<button class="btn sm sec" id="qsick">+ حالة مرضية</button> <button class="btn sm" id="qleave">+ تسجيل إجازة</button> <a class="btn sm sec" href="#/leaves" data-tabgo="lv:due">كل المهام</a>`));
  }
  if (P.includes("promotions")) {
    const perm = act.filter(e => e.employmentType === "ملاك دائم" && e.grade).map(e => ({ e, d: dues(e) }));
    const dueA = perm.filter(x => x.d.allow && x.d.allow <= t), dueP = perm.filter(x => x.d.promo && x.d.promo <= t);
    const soonN = perm.filter(x => (x.d.allow && x.d.allow > t && daysBetween(t, x.d.allow) <= 30) || (x.d.promo && x.d.promo > t && daysBetween(t, x.d.promo) <= 30)).length;
    const ctr = act.filter(e => e.contractEnd && daysBetween(t, e.contractEnd) <= 60).length, ret = act.filter(e => { const r = dues(e).retire; return r && daysBetween(t, r) <= 365; }).length;
    const list = [...dueA.map(x => ({ ...x, k: "علاوة", dt: x.d.allow })), ...dueP.map(x => ({ ...x, k: "ترقية", dt: x.d.promo }))].sort((a, b) => a.dt.localeCompare(b.dt));
    parts.push(sec("العلاوات والترقيات", "up", "var(--acc)",
      kpi("علاوات مستحقة الآن", num(dueA.length), "", dueA.length ? "var(--bad)" : "var(--ok)") + kpi("ترقيات مستحقة الآن", num(dueP.length), "", dueP.length ? "var(--bad)" : "var(--ok)") + kpi("تستحق خلال 30 يوماً", num(soonN), "", "var(--warn)") + kpi("عقود تنتهي خلال 60 يوماً", num(ctr), "", "var(--info)") + kpi("تقاعد خلال سنة", num(ret), "", "var(--mut)"),
      (() => { const L = promoTasks("30").filter(x => x.k !== "retire"); const G = ["allow", "promo", "trn", "contract"].map(k => [k, L.filter(x => x.k === k)]).filter(g => g[1].length);
        return G.length ? `<h3 class="small">مهامي: ما ينتظر إجراءك (المستحق الآن وخلال 30 يوماً)</h3>` + G.map(([k, X]) => `<div class="tk-sec">${PK[k][2]} <span class="n">${X.length}</span></div><div class="card" style="padding:0;margin-bottom:10px">${X.slice(0, 8).map(taskRow).join("")}${X.length > 8 ? `<div class="tk-row"><a href="#/promotions" class="small">و${X.length - 8} آخرين…</a></div>` : ""}</div>`).join("") : `<div class="empty">لا توجد مهام مستحقة خلال 30 يوماً</div>`; })(),
      `${canDocs() ? `<button class="btn sm sec" data-do="bulkthanks">كتاب شكر جماعي</button> <button class="btn sm sec" data-do="newdoc">+ كتاب / أمر</button> ` : ""}<a class="btn sm" href="#/promotions">كل الاستحقاقات</a>`));
  }
  if (P.includes("documents")) {
    const ym = t.slice(0, 7); const D = S.d.documents; const m = D.filter(d => d.date.startsWith(ym));
    const recent = [...D].sort((a, b) => (b.createdAt || b.date).localeCompare(a.createdAt || a.date)).slice(0, 6);
    parts.push(sec("كتب الشكر والعقوبات والأوامر", "doc", "var(--ok)",
      kpi("كتب شكر هذا الشهر", num(m.filter(d => d.kind === "كتاب شكر").length), "", "var(--ok)") + kpi("عقوبات هذا الشهر", num(m.filter(d => d.kind === "عقوبة").length), "", "var(--bad)") + kpi("أوامر إدارية هذا الشهر", num(m.filter(d => d.kind === "أمر إداري").length), "", "var(--info)") + kpi("مجموع السجل", num(D.length), "", "var(--pri)"),
      `<h3 class="small">آخر ما أُدخل</h3>${table(["الموظف", "النوع", "الرقم", "التاريخ"], recent.map(d => `<tr><td>${esc(emp(d.empId)?.name)}</td><td>${pill(d.kind, d.kind === "كتاب شكر" ? "ok" : d.kind === "عقوبة" ? "bad" : "info")} <span class="small muted">${esc(d.subtype)}</span></td><td>${esc(d.number)}</td><td>${fmt(d.date)}</td></tr>`), "لا يوجد")}`,
      `<button class="btn sm" id="qdoc">+ كتاب / أمر</button>`));
  }
  if (P.includes("employees")) {
    const need = [["birthDate", "تاريخ الميلاد"], ["hireDate", "تاريخ التعيين"], ["phone", "الهاتف"], ["qualification", "التحصيل"], ["nationalId", "البطاقة الوطنية"], ["motherName", "اسم الأم"]];
    const inc = act.map(e => ({ e, m: need.filter(([k]) => !e[k]).map(x => x[1]) })).filter(x => x.m.length);
    parts.push(sec("بيانات الموظفين", "users", "var(--pri)",
      kpi("الموظفون المستمرون", num(act.length), "", "var(--pri)") + kpi("ملفات ناقصة البيانات", num(inc.length), "", inc.length ? "var(--warn)" : "var(--ok)") + kpi("بلا قسم أو عنوان وظيفي", num(act.filter(e => !e.deptId || !e.jobTitle).length), "", "var(--mut)"),
      inc.length ? `<h3 class="small">ملفات تحتاج استكمال</h3>${table(["الموظف", "الحقول الناقصة"], inc.slice(0, 8).map(x => `<tr data-go="#/emp/${x.e.id}" style="cursor:pointer"><td>${person(x.e)}</td><td class="wrap">${x.m.map(m => pill(m, "warn")).join(" ")}</td></tr>`))}` : "",
      `<button class="btn sm" id="qemp">+ موظف جديد</button>`));
    parts.unshift(remCard());
  }
  if (P.includes("incoming")) {
    const A = incAll(), open = A.filter(incOpen), late = open.filter(r => remLeft(r.due) < 0).length, mo = A.filter(r => String(r.date || "").startsWith(today().slice(0, 7))).length;
    parts.push(sec("الكتب الواردة", "doc", "var(--info)",
      kpi("تنتظر الإنجاز", num(open.length), "", open.length ? "var(--warn)" : "var(--ok)") + kpi("تجاوزت المهلة", num(late), "", late ? "var(--bad)" : "var(--ok)") + kpi("وارد هذا الشهر", num(mo), "", "var(--pri)"), "",
      `<button class="btn sm" id="qinc">+ كتاب وارد</button>`));
    if (!P.includes("employees")) parts.unshift(remCard());
  }
  v.innerHTML = `<div class="card" style="background:var(--pri-soft);border-color:#c5e0dc"><b>أهلاً ${esc(S.me.name || S.me.username)}</b> — ${esc(roleLabel(S.me))}. <span class="muted">هذه لوحتك تعرض ما يخص عملك فقط.</span></div>` +
    sqClerkCard() + (parts.length ? parts.join("") : `<div class="empty">لم تُمنح أي صلاحية بعد. راجع مدير الموارد البشرية.</div>`);
  $$("[data-tabgo]", v).forEach(a => a.onclick = () => { S.sub.at = a.dataset.tabgo.split(":")[1]; });
  remBind(v); $$("[data-rmgo]", v).forEach(a => a.addEventListener("click", () => { S.sub.dc = "rem"; }, true));
  $$("[data-qduty]", v).forEach(b => b.onclick = () => { const [id, d] = b.dataset.qduty.split("|"); editDuty({ empId: id, from: d, to: d }); });
  $("#qleave") && ($("#qleave").onclick = () => editLeave());
  $("#qsick") && ($("#qsick").onclick = () => editLeave({ type: "sick" }));
  $$("[data-lvr]", v).forEach(r => r.onclick = () => showLeave(r.dataset.lvr));
  $("#qdoc") && ($("#qdoc").onclick = () => editDoc());
  $("#qemp") && ($("#qemp").onclick = () => editEmployee());
  $("#qinc") && ($("#qinc").onclick = () => editInc());
  bindRowActions(v);
}

/* ---------- نافذة صلاحيات المستخدم ---------- */
function permsBlock(sel = []) {
  return `<div><label>قالب جاهز</label><select id="preset">${opts(PRESETS.map(([n]) => [n, n]), "", "— اختر قالباً أو حدّد يدوياً —")}</select></div>
  <div><label>الأقسام التي يعمل عليها</label><div style="display:grid;gap:6px;margin-top:4px">${Object.entries(PERMS).map(([k, l]) => `<label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" data-perm="${k}" style="width:auto" ${sel.includes(k) ? "checked" : ""}> ${l}</label>`).join("")}</div>
  <p class="hint">يرى كل الموظفين للاطلاع، لكنه يُدخل ويعدّل في أقسامه فقط. الموافقة على الإجازات تبقى لمدير الموارد البشرية.</p></div>`;
}
function bindPerms(el) { $("#preset", el).onchange = e => { const p = PRESETS.find(x => x[0] === e.target.value); if (p) $$("[data-perm]", el).forEach(c => c.checked = p[1].includes(c.dataset.perm)); }; }
const readPerms = el => $$("[data-perm]", el).filter(c => c.checked).map(c => c.dataset.perm);


/* ---------- استفسارات البصمة (الحضور بعد الساعة المحددة، والانصراف) ---------- */
// انصراف: من لم يبصم أو بصم بعد نهاية النافذة ← استفسار ← «بمثابة الباصم» بلا إجراء، أو «متغيب»
// حضور: من بصم بعد الساعة المحددة (9:00) ← استفسار ← «بلا إجراء» أو «ساعة زمنية» تُخصم من رصيد الاعتيادية أو «غياب»
const INQ_F = { out: "inquiry", in: "inquiryIn" };
const INQ_KIND = { in: "حضور متأخر", out: "بصمة الانصراف" };
const INQ_ST = { open: ["بانتظار جواب الموظف", "warn"], answered: ["أجاب — بانتظار القرار", "info"], closed: ["مُغلق", "ok"] };
const INQ_DEC = { out: { present: "بمثابة الباصم — لا يترتب أي إجراء", absent: "متغيب" }, in: { none: "بلا إجراء", hourly: "ساعة زمنية (تُخصم من رصيد الاعتيادية)", absent: "غياب" } };
const INQ_ANS = { out: { present: "كنت موجوداً ونسيت أداء البصمة", absent: "لم أكن متواجداً وقت الانصراف" }, in: { justified: "تأخرت لسبب خارج عن إرادتي", personal: "تأخرت لظرف شخصي" } };
const INQ_DEF = { present: "present", absent: "absent", justified: "none", personal: "hourly" };
const decLabel = (k, d) => (INQ_DEC[k][d] || "").split(" — ")[0].split(" (")[0];
const inqDue = q => { let d = q.issuedAt || today(), n = Number(cfg().inqReplyDays ?? 1); while (n > 0) { d = addDays(d, 1); if (isWorkday(d)) n--; } return d; };
const inqOverdue = (a, k) => { const q = a[INQ_F[k]]; return q?.status === "open" && today() > inqDue(q); };
const lateMinsRaw = a => Math.max(0, toMin(a.in) - toMin(cfg().workStart));
// الحضور من 08:36 حتى 09:00: يُحسب تأخيراً، والتأخيرات الأربع الأولى تُعامل معاملة الزمنية (ساعة من الرصيد المتراكم) بلا استفسار
// عدد التأخيرات المسموح بها شهرياً (افتراضياً 4)؛ التأخير الخامس وما بعده يُعدّ غياباً
function lateDays(empId, ym) { return S.d.attendance.filter(a => a.empId === empId && a.date.startsWith(ym) && ["حاضر", "متأخر"].includes(a.status) && !leaveOn(empId, a.date) && lateMins(a) > 0).map(a => a.date).sort(); }
function lateExcess(a) { // يُرجع ترتيب التأخير إذا تجاوز الحد (فيُعدّ غياباً)، وإلا 0
  const mx = Number(cfg().lateMaxPerMonth ?? 4); if (!mx || !a?.in || !["حاضر", "متأخر"].includes(a.status) || lateMins(a) <= 0) return 0;
  const i = lateDays(a.empId, a.date.slice(0, 7)).indexOf(a.date); return i >= mx ? i + 1 : 0;
}
function autoLateHour(a) {
  if (!a?.in || !["حاضر", "متأخر"].includes(a.status) || dutyExempt(a.empId, a.date, "in") || (a.inquiryIn && a.inquiryIn.decision) || lateExcess(a)) return 0;
  const ex = extraGrace(a.empId, a.date, "startMins"), t = toMin(a.in);
  return t >= toMin(cfg().autoHourlyFrom || "08:36") + ex && t <= toMin(cfg().inqInAfter || "09:00") + ex ? Number(cfg().autoHourlyHours ?? 1) : 0;
}
// مجموع هذه الساعات لموظف خلال فترة (تُحتسب في الرصيد وسقف الزمنية الشهري)
const autoLateHours = (empId, from, to) => S.d.attendance.reduce((n, a) => a.empId === empId && a.date >= from && a.date <= to ? n + autoLateHour(a) : n, 0);
function inIssue(a) { // حضور بعد الساعة المحددة
  if (!a?.in || !["حاضر", "متأخر"].includes(a.status) || dutyExempt(a.empId, a.date, "in")) return "";
  const lim = toMin(cfg().inqInAfter || "09:00") + extraGrace(a.empId, a.date, "startMins");
  return toMin(a.in) > lim ? `حضور الساعة ${a.in}` : "";
}
const issueOf = (a, k) => k === "out" ? outIssue(a) : inIssue(a);
function inqItems(st) { // [{a,k}] لكل الاستفسارات بالحالة المطلوبة
  const out = []; S.d.attendance.forEach(a => ["in", "out"].forEach(k => { const q = a[INQ_F[k]]; if (q && (!st || q.status === st)) out.push({ a, k }); })); return out;
}
const inqCandidates = () => { const out = []; S.d.attendance.forEach(a => { if (a.date > today() || leaveOn(a.empId, a.date)) return; ["in", "out"].forEach(k => { if (!a[INQ_F[k]] && issueOf(a, k)) out.push({ a, k }); }); }); return out.sort((x, y) => y.a.date.localeCompare(x.a.date)); };
function inqPill(a) {
  return ["in", "out"].map(k => { const q = a[INQ_F[k]]; if (!q) return "";
    if (q.status === "closed") return pill(`استفسار ${INQ_KIND[k]}: ${decLabel(k, q.decision)}`, q.decision === "absent" ? "bad" : q.decision === "hourly" ? "warn" : "ok");
    return pill(`استفسار ${INQ_KIND[k]} — ${inqOverdue(a, k) ? "تجاوز موعد الجواب" : INQ_ST[q.status][0]}`, inqOverdue(a, k) ? "bad" : INQ_ST[q.status][1]); }).join(" ");
}
async function issueInquiries(list) {
  const byId = {}; list.forEach(({ a, k }) => { const x = byId[a.id] || (byId[a.id] = { ...a }); x[INQ_F[k]] = { status: "open", reason: issueOf(a, k), issuedAt: today(), issuedBy: S.me.name || S.me.username }; });
  const items = Object.values(byId); await saveBulk("attendance", items); toast(`وُجِّه ${list.length} استفسار`);
  return list.map(({ a, k }) => ({ a: S.d.attendance.find(x => x.id === a.id), k }));
}
function decideInquiry(a, k) {
  const f = INQ_F[k], q = a[f], e = emp(a.empId), lateH = Math.max(1, Math.ceil(lateMinsRaw(a) / 60));
  modal({
    title: `قرار استفسار ${INQ_KIND[k]} — ${esc(e?.name)}`, size: "sm", ok: "حفظ القرار",
    body: `<p class="small">${longDate(a.date)} — ${esc(q.reason)}<br>الحضور: ${esc(a.in || "—")} · الانصراف: ${esc(a.out || "—")}${k === "in" ? ` · التأخير: ${lateMinsRaw(a)} دقيقة` : ""}</p>
      ${q.answer && q.status !== "open" ? `<div class="lmsg info"><b>جواب الموظف:</b> ${esc(INQ_ANS[k][q.answerKind] || "")}<br>${esc(q.answer)}<div class="small muted">${esc(q.answeredBy || "")} — ${esc(q.answeredAt || "")}</div></div>` : ""}
      ${q.status === "open" ? `<div class="form" style="grid-template-columns:1fr"><div><label>تسجيل جواب الموظف (من الاستفسار الورقي)</label><select name="answerKind">${opts(Object.entries(INQ_ANS[k]))}</select></div><div><label>الأسباب كما وردت في الجواب</label><textarea name="answer"></textarea></div></div>` : ""}
      <div class="form" style="grid-template-columns:1fr;margin-top:8px"><div><label>القرار</label><select name="decision">${opts(Object.entries(INQ_DEC[k]), q.decision || INQ_DEF[q.answerKind] || Object.keys(INQ_DEC[k])[0])}</select></div>
      ${k === "in" ? `<div id="hw"><label>عدد الساعات الزمنية</label><input type="number" name="hours" min="1" max="6" value="${q.hours || lateH}"><div class="hint" id="hh"></div></div>` : ""}<div><label>ملاحظة</label><input name="note" value="${esc(q.decisionNote || "")}"></div></div>
      <p class="hint">${k === "out" ? "«بمثابة الباصم»: يُعدّ اليوم سليماً. «متغيب»: يُسجَّل اليوم غياباً." : "«بلا إجراء»: لا يُحتسب التأخير. «ساعة زمنية»: تُسجَّل إجازة زمنية معتمدة تُستقطع من الرصيد المتراكم (ثم الشهري إن لم يكفِ) ولا يُحتسب التأخير. «غياب»: يُسجَّل اليوم غياباً."}</p>`,
    onMount: el => { const d = $('[name="decision"]', el), hw = $("#hw", el); if (!hw) return; const upd = () => { hw.classList.toggle("hide", d.value !== "hourly");
        const E = emp(a.empId), h = +$('[name="hours"]', el).value || 0, P = LV(); if (E && d.value === "hourly") { const b = balances(E), m = a.date.slice(0, 7);
          const u = monthUsage(E, m), capW = [];
          if (+P.hourlyDayLimit && h > P.hourlyDayLimit) capW.push(`تتجاوز الحد اليومي ${P.hourlyDayLimit} ساعة`); if (+P.hourlyMonthLimit && u.hrs + h > P.hourlyMonthLimit) capW.push(`تتجاوز سقف الزمنية الشهري ${P.hourlyMonthLimit} ساعات (المستخدم ${u.hrs})`);
          $("#hh", el).innerHTML = `تُستقطع ${h} ساعة من الرصيد المتراكم (${b.accum} يوم؛ كل ${P.hoursPerDay} ساعات = يوم)، وإن لم يكفِ فمن الشهري (${dayHrs(b.monthly)})${capW.map(x => ` <span class="pill bad">${x}</span>`).join("")}`; } };
      d.onchange = upd; $('[name="hours"]', el).oninput = upd; upd(); },
    onOk: async el => {
      const v = formVals(el), x = { ...a }, nq = { ...q };
      if (q.status === "open") { if (!v.answer) throw new Error("اكتب الأسباب كما وردت في جواب الموظف"); Object.assign(nq, { answerKind: v.answerKind, answer: v.answer, answeredAt: new Date().toLocaleString("en-GB"), answeredBy: "مسجَّل من الاستفسار الورقي" }); }
      // التراجع عن أثر قرار سابق (عند تعديل القرار)
      if (q.decision === "absent" && x.statusBefore) x.status = x.statusBefore;
      if (q.decision === "hourly" && q.leaveId) { const L = S.d.leaves.find(l => l.id === q.leaveId); if (L && L.status !== "cancelled") await save("leaves", { ...L, status: "cancelled", history: [...(L.history || []), { act: "إلغاء بعد تعديل قرار الاستفسار", by: S.me.name, role: roleLabel(S.me), at: new Date().toISOString() }] }); delete nq.leaveId; }
      if (v.decision !== "hourly") delete nq.hours;
      Object.assign(nq, { status: "closed", decision: v.decision, decisionNote: v.note, decidedBy: S.me.name || S.me.username, decidedAt: today() });
      if (v.decision === "absent") { x.statusBefore = x.status === "غائب" ? x.statusBefore : x.status; x.status = "غائب"; }
      if (v.decision === "hourly") {
        if (!v.hours || v.hours <= 0) throw new Error("حدّد عدد الساعات");
        const L = await save("leaves", { empId: a.empId, type: "hourly", from: a.date, to: a.date, hours: v.hours, time: cfg().workStart, days: 0, pay: "من رصيد الإجازة الاعتيادية", status: "approved", archived: true, fromInquiry: true, byHR: true,
          reason: `عن التأخر بتاريخ ${fmt(a.date)} (حضور ${a.in}) — بقرار الاستفسار`, history: [{ act: "تسجيل ساعة زمنية بقرار استفسار التأخر", by: S.me.name, role: roleLabel(S.me), at: new Date().toISOString(), note: v.note }] });
        normLeaves(); nq.hours = v.hours; nq.leaveId = L.id;
      }
      if (k === "in" && ["none", "hourly"].includes(v.decision) && x.status === "متأخر") x.status = "حاضر";
      x[INQ_F[k]] = nq; await save("attendance", x); toast("تم حفظ القرار"); render();
    }
  });
}
function answerInquiry(a, k) {
  const q = a[INQ_F[k]];
  modal({
    title: `الإجابة عن استفسار ${INQ_KIND[k]}`, size: "sm", ok: "إرسال الجواب",
    body: `<p>لوحظ <b>${esc(q.reason)}</b> بتاريخ <b>${longDate(a.date)}</b>.<br>يرجى بيان الأسباب خلال موعد أقصاه ${fmt(inqDue(q))}.</p>
      <div class="form" style="grid-template-columns:1fr"><div><label>الجواب</label><select name="answerKind">${opts(Object.entries(INQ_ANS[k]))}</select></div><div><label>الأسباب</label><textarea name="answer"></textarea></div></div>`,
    onOk: async el => { const v = formVals(el); if (!v.answer) throw new Error("اكتب الأسباب"); await save("attendance", { ...a, [INQ_F[k]]: { ...q, answerKind: v.answerKind, answer: v.answer } }); toast("أُرسل جوابك إلى شعبة الموارد البشرية"); render(); }
  });
}
function myInquiriesCard(e) {
  const L = inqItems().filter(({ a }) => a.empId === e.id).sort((x, y) => y.a.date.localeCompare(x.a.date));
  if (!L.length) return "";
  const open = L.filter(({ a, k }) => a[INQ_F[k]].status === "open");
  setTimeout(() => $$("[data-ans]").forEach(b => b.onclick = () => { const [id, k] = b.dataset.ans.split("|"); answerInquiry(S.d.attendance.find(a => a.id === id), k); }));
  return `<div class="card" style="${open.length ? "border-color:var(--warn);border-width:2px" : ""}"><h3>استفسارات البصمة ${open.length ? pill(open.length + " بانتظار جوابك", "warn") : ""}</h3>
  ${table(["التاريخ", "الاستفسار", "الحالة", "جوابك", ""], L.slice(0, 10).map(({ a, k }) => { const q = a[INQ_F[k]]; return `<tr><td>${fmt(a.date)}</td><td>${esc(q.reason)}</td><td>${q.status === "closed" ? pill(decLabel(k, q.decision), q.decision === "absent" ? "bad" : q.decision === "hourly" ? "warn" : "ok") : pill(INQ_ST[q.status][0], INQ_ST[q.status][1])}</td><td class="wrap">${esc(INQ_ANS[k][q.answerKind] || "—")}</td><td>${q.status === "open" ? `<button class="btn sm" data-ans="${a.id}|${k}">الإجابة</button>` : ""}</td></tr>`; }))}</div>`;
}
function printInquiries(list) {
  const c = cfg(), P = typeof LV === "function" ? LV() : {};
  const pages = list.map(({ a, k }) => { const e = emp(a.empId) || {}, fe = e.gender === "أنثى", q = a[INQ_F[k]];
    const txt = k === "in" ? `لوحظ حضورك الساعة (${a.in}) بتاريخ ${fmt(a.date)}، أي بعد الساعة ${esc(c.inqInAfter || "09:00")}، علماً أن الدوام الرسمي يبدأ الساعة ${esc(c.workStart)}.`
      : `لوحظ ${q.reason === "لم يبصم انصرافاً" ? "عدم أدائك بصمة الانصراف" : "أداؤك بصمة الانصراف بعد الوقت المحدد (" + (c.outTo || "15:00") + ")"} بتاريخ ${fmt(a.date)}، علماً أن بصمة الانصراف إلزامية من الساعة ${esc(c.outFrom || "14:15")} ولغاية ${esc(c.outTo || "15:00")}.`;
    const ansBox = Object.values(INQ_ANS[k]).map(x => "☐ " + x).join(" &nbsp;&nbsp;&nbsp; "), decBox = Object.values(INQ_DEC[k]).map(x => "☐ " + x.split(" (")[0]).join(" &nbsp;&nbsp;&nbsp; ");
    return `<div class="pg"><div class="hd"><div>جمهورية العراق<br>وزارة الصحة<br>${esc(c.authority)}<br>${esc(c.centerName)}<br>شعبة الموارد البشرية</div><img src="assets/moh-logo.png" onerror="this.style.visibility='hidden'"><div style="text-align:left">التاريخ: ${fmt(q.issuedAt)}</div></div>
    <p><b>إلى / ${fe ? "الموظفة" : "الموظف"} (${esc(e.name)}) — ${esc(e.jobTitle || "")} / ${esc(deptName(e.deptId))}</b></p><p><b>م / استفسار</b></p>
    <p>${txt} يرجى بيان الأسباب خلال موعد أقصاه ${fmt(inqDue(q))}.</p>
    <div class="sig">${esc(P.orderSignTitle || "")}<br>${esc(P.orderSignName || "")}<br>${esc(P.orderSignPost || "مدير المركز")}</div>
    <div class="ans"><b>الجواب:</b><br>${ansBox}<br>الأسباب: ....................................................................................................................................<br>............................................................................................................................................................<br>التوقيع: .......................... &nbsp;&nbsp; التاريخ: &nbsp;&nbsp;&nbsp; / &nbsp;&nbsp;&nbsp; /</div>
    <div class="ans"><b>القرار:</b> ${decBox}${k === "in" ? " &nbsp; (عدد الساعات: ....)" : ""}</div></div>`; }).join("");
  const w = window.open("", "_blank");
  w.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>استفسارات</title><style>@page{size:A4;margin:16mm}body{font-family:"Cairo","Segoe UI",Tahoma,sans-serif;font-size:15px;line-height:2;margin:0}
  .pg{page-break-after:always;min-height:250mm}.pg:last-child{page-break-after:auto}.hd{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;border-bottom:2px solid #000;padding-bottom:6px;font-weight:700;line-height:1.7;margin-bottom:14px}.hd img{height:80px}
  .sig{text-align:center;font-weight:700;width:280px;margin:30px 0 20px auto}.ans{border:1px solid #000;padding:8px 12px;margin-top:14px}.no-print{position:fixed;top:8px;left:8px}@media print{.no-print{display:none}}@media screen{.pg{max-width:760px;margin:20px auto;padding:30px;box-shadow:0 0 0 1px #ccc}}</style></head><body><button class="no-print" onclick="print()">طباعة</button>${pages}</body></html>`);
  w.document.close();
  const walk = w.document.createTreeWalker(w.document.body, NodeFilter.SHOW_TEXT); let n; while ((n = walk.nextNode())) n.nodeValue = n.nodeValue.replace(/[0-9]/g, d => "٠١٢٣٤٥٦٧٨٩"[d]);
}
/* ---------- العلاوات والترقيات ---------- */
function promoTable(P, showEmp = true) {
  return table([...(showEmp ? ["الموظف"] : []), "النوع", "التاريخ", "من (درجة/مرحلة)", "إلى (درجة/مرحلة)", "رقم الأمر الإداري", "ملاحظات", ""], P.map(p => `<tr>${showEmp ? `<td>${person(emp(p.empId))}</td>` : ""}<td>${pill(p.kind, p.kind === "ترقية" ? "info" : "acc")}</td><td>${fmt(p.date)}</td><td>${p.fromGrade ?? "—"} / ${p.fromStage ?? "—"}</td><td><b>${p.toGrade ?? "—"} / ${p.toStage ?? "—"}</b></td><td>${esc(p.orderNo)}</td><td class="wrap">${esc(p.note)}</td><td>${S.me.role === "admin" ? `<button class="btn sm sec" data-act="delpromo" data-id="${p.id}">حذف</button>` : ""}</td></tr>`), "لا يوجد سجل");
}
const allowN = n => n === 1 ? "علاوة واحدة" : n === 2 ? "علاوتان" : n + " علاوات";
function grantAllowance(e) {
  const d = dues(e); const st = Number(e.stage || 1), N = Math.max(1, d.allowDueN || 0), CH = d.allowChain || [d.allow];
  modal({
    title: "منح علاوة سنوية — " + esc(e.name), size: "sm",
    body: `<div class="form" style="grid-template-columns:1fr">${N > 1 ? `<div class="lmsg warn">متراكم له <b>${allowN(N)}</b>: ${CH.slice(0, N).map(x => fmt(x)).join("، ")}</div>
      <div><label>عدد العلاوات المشمولة بهذا الأمر</label><select name="cnt">${opts(Array.from({ length: N }, (_, i) => [i + 1, allowN(i + 1)]), N)}</select></div>` : ""}
    <p id="gap">الدرجة ${e.grade} — من المرحلة <b>${st}</b> (${money(salaryOf(e.grade, st))}) إلى المرحلة <b>${st + 1}</b> (${money(salaryOf(e.grade, st + 1))})</p>
    <div><label id="gdl">تاريخ الاستحقاق</label><input type="date" name="date" value="${d.allow && d.allow <= today() ? d.allow : today()}"></div>
    <div><label>رقم الأمر الإداري</label><input name="orderNo"></div><div><label>تاريخ صدور الأمر الإداري</label><input type="date" name="orderDate" value="${today()}"><div class="hint">كتب الشكر الصادرة قبل هذا التاريخ لا يترتب عليها قِدَم للعلاوة القادمة.</div></div><div><label>ملاحظات</label><input name="note"></div></div>`,
    ok: "تنفيذ العلاوة", okClass: "acc",
    onMount: el => { const c = $('[name="cnt"]', el); if (!c) return; const up = () => { const n = Number(c.value), to = st + n;
      $("#gap", el).innerHTML = `الدرجة ${e.grade} — من المرحلة <b>${st}</b> (${money(salaryOf(e.grade, st))}) إلى المرحلة <b>${to}</b> (${money(salaryOf(e.grade, to))})`;
      $("#gdl", el).textContent = n > 1 ? "تاريخ استحقاق آخر علاوة مشمولة" : "تاريخ الاستحقاق"; $('[name="date"]', el).value = CH[n - 1]; }; c.onchange = up; up(); },
    onOk: async el => { const v = formVals(el); if (!v.date) throw new Error("حدد التاريخ");
      if (!v.orderDate) throw new Error("حدد تاريخ صدور الأمر الإداري");
      const n = Math.max(1, Math.min(N, Number(v.cnt) || 1)); const dates = n > 1 ? [...CH.slice(0, n - 1), v.date] : [v.date];
      await saveBulk("promotions", dates.map((dt, i) => ({ empId: e.id, kind: "علاوة سنوية", date: dt, fromGrade: e.grade, fromStage: st + i, toGrade: e.grade, toStage: st + i + 1, orderNo: v.orderNo, orderDate: v.orderDate, salary: salaryOf(e.grade, st + i + 1), note: v.note + (n > 1 ? ` (علاوة ${i + 1} من ${n} متراكمة)` : "") })));
      const left = (d.carry || 0) - (d.carryUsed || 0);
      await save("employees", { ...e, stage: st + n, lastAllowanceDate: v.date, lastAllowanceOrderDate: v.orderDate, allowCarry: left > 0 ? { ...e.allowCarry, days: left } : null });
      toast((n > 1 ? `تم تسجيل ${allowN(n)} وتحديث المرحلة` : "تم تسجيل العلاوة وتحديث المرحلة") + (left > 0 ? ` (يبقى مدوّر ${carryTxt(left)} للعلاوة التالية)` : "")); render(); }
  });
}
const carryTxt = n => { n = Number(n) || 0; const m = Math.floor(n / 30), d = n % 30; return [m ? m + " شهر" : "", d ? d + " يوم" : ""].filter(Boolean).join(" و") || "0 يوم"; };
// تعديل راتب بعد أمر إضافة خدمة: الدرجة والمرحلة والعنوان الجديد، والفترة المدوّرة قِدَم للعلاوة والترفيع
function adjustSalary(e) {
  const g0 = Number(e.grade) || "", s0 = Number(e.stage) || "";
  modal({
    title: "تعديل راتب (بعد أمر إضافة خدمة) — " + esc(e.name), size: "sm",
    body: `<div class="form" style="grid-template-columns:1fr 1fr"><p class="full">الحالي: الدرجة <b>${g0 || "—"}</b> المرحلة <b>${s0 || "—"}</b> — ${esc(e.jobTitle || "")} (${money(salaryOf(g0, s0))})</p>
    <div><label>الدرجة الجديدة <span class="req">*</span></label><input type="number" min="1" max="10" name="grade" value="${g0}"></div>
    <div><label>المرحلة الجديدة <span class="req">*</span></label><input type="number" min="1" name="stage" value="${s0}"></div>
    <div class="full"><label>العنوان الوظيفي الجديد</label><input name="jobTitle" value="${esc(e.jobTitle || "")}"><div class="hint" id="adjh"></div></div>
    <div class="full"><label>الفترة المدوّرة (قِدَم للعلاوة والترفيع)</label><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><input type="number" min="0" max="11" name="carryM" placeholder="أشهر"><input type="number" min="0" max="29" name="carryD" placeholder="أيام"></div>
      <div class="hint">تُحتسب مع كتب الشكر. في العلاوة السنوية لا يتجاوز مجموعهما ${cfg().carryCapMonths ?? 12} أشهر، وإلا يُرحَّل المدوّر كله إلى العلاوة التالية. وفي الترفيع يُحتسب كاملاً.</div></div>
    <div><label>تاريخ النفاذ <span class="req">*</span></label><input type="date" name="date" value="${today()}"></div>
    <div><label>رقم الأمر الإداري</label><input name="orderNo"></div><div><label>تاريخ صدور الأمر</label><input type="date" name="orderDate" value="${today()}"></div>
    <div class="full"><label>ملاحظات</label><input name="note"></div></div>`,
    ok: "تنفيذ التعديل",
    onMount: el => { const g = n => $(`[name="${n}"]`, el), gr = g("grade"), st = g("stage"), jt = g("jobTitle"); let gp = g0;
      const show = () => { $("#adjh", el).innerHTML = +gr.value && +st.value ? `الراتب الاسمي الجديد: <b>${money(salaryOf(+gr.value, +st.value))}</b>` : ""; };
      gr.addEventListener("change", () => { const n = Number(gr.value); if (n && gp && n !== gp) { const t = titleFor({ jobTitle: jt.value, grade: gp }, n); if (t) jt.value = t; } gp = n; show(); });
      jt.addEventListener("change", () => { const x = ladderOf({ jobTitle: jt.value, grade: gr.value }); if (x && x.g !== Number(gr.value)) { gr.value = x.g; gp = x.g; } show(); });
      st.addEventListener("input", show); show(); },
    onOk: async el => { const v = formVals(el), G = Number(v.grade), St = Number(v.stage), M = Number(v.carryM) || 0, D = Number(v.carryD) || 0;
      if (!(G >= 1 && G <= 10) || !(St >= 1 && St <= maxStageOf({ ...e, grade: G }))) throw new Error("الدرجة أو المرحلة خارج المدى");
      if (!v.date) throw new Error("حدد تاريخ النفاذ"); if (M < 0 || M > 11 || D < 0 || D > 29) throw new Error("الفترة المدوّرة: الأشهر 0–11 والأيام 0–29");
      { const x = v.jobTitle ? ladderOf({ jobTitle: v.jobTitle, grade: G }) : null; if (x && x.g !== G) throw new Error(`العنوان الوظيفي «${v.jobTitle}» مقرر للدرجة ${x.g} لا للدرجة ${G}.`); }
      const days = M * 30 + D, gc = G !== Number(e.grade);
      await save("promotions", { empId: e.id, kind: "تعديل راتب", date: v.date, fromGrade: e.grade, fromStage: e.stage, toGrade: G, toStage: St, jobTitle: v.jobTitle, carryM: M, carryD: D, carryDays: days, orderNo: v.orderNo, orderDate: v.orderDate, salary: salaryOf(G, St),
        note: [days ? "مدوّر " + carryTxt(days) : "", v.note].filter(Boolean).join(" — ") });
      await save("employees", { ...e, grade: G, stage: St, jobTitle: v.jobTitle || e.jobTitle, lastAllowanceDate: v.date, lastAllowanceOrderDate: v.orderDate || v.date, allowCarry: days ? { days, date: v.date } : null,
        ...(gc ? { lastPromotionDate: v.date, lastPromotionOrderDate: v.orderDate || v.date } : {}) });
      toast("تم تعديل الراتب"); render(); }
  });
}
// شرط الترقية (سيف 2026-12-24): دورة تدريبية تخصصية خلال مدة الترقية، ويُعفى حملة الشهادات العليا (الدبلوم العالي والماجستير والدكتوراه)
const HIGH_DEG = e => ["phd", "master", "hdip"].includes(certAlwKey(e));
const promoBase = e => e.lastPromotionDate || e.hireDate || "";
const promoCourse = e => S.d.documents.filter(d => d.empId === e.id && d.kind === "دورة تدريبية" && /تخصصية/.test(d.subtype || "") && d.date >= promoBase(e)).sort((a, b) => b.date.localeCompare(a.date))[0];
// العناوين التي تكون الدورة لها اختيارية (سيف 2026-12-24): السائق بكل درجاته
const COURSE_OPT = e => /سائق/.test(e.jobTitle || "");
const promoCourseErr = e => HIGH_DEG(e) || COURSE_OPT(e) || promoCourse(e) ? null : `لا تُمنح الترقية قبل اشتراك الموظف في دورة تدريبية تخصصية بعد آخر ترقية${promoBase(e) ? " (" + fmt(promoBase(e)) + ")" : ""}. سجّلها من «+ كتاب / أمر» ← النوع «دورة تدريبية».`;
function grantPromotion(e) {
  const d = dues(e); const g = Number(e.grade);
  modal({
    title: "ترقية — " + esc(e.name), size: "sm",
    body: `<div class="form" style="grid-template-columns:1fr"><p>من الدرجة <b>${g}</b> (المرحلة ${e.stage || "—"}) إلى الدرجة <b>${g - 1}</b></p>
    ${HIGH_DEG(e) ? `<div class="lmsg info">حامل شهادة عليا: لا يحتاج دورة تدريبية.</div>` : COURSE_OPT(e) && !promoCourse(e) ? `<div class="lmsg info">العنوان الوظيفي «${esc(e.jobTitle)}»: الدورة التدريبية اختيارية.</div>` : promoCourse(e) ? `<div class="lmsg ok">الدورة التدريبية التخصصية: ${esc(promoCourse(e).subject || promoCourse(e).subtype)} (${fmt(promoCourse(e).date)})</div>` : `<div class="lmsg err">${promoCourseErr(e)}</div>`}
    <div><label>المرحلة في الدرجة الجديدة</label><input type="number" min="1" max="${cfg().stagesPerGrade}" name="stage" value="${stageFor(g - 1, salaryOf(g, e.stage))}"><div class="hint">حسب سلّم رواتب 2008: الراتب الحالي ${money(salaryOf(g, e.stage))}، واقترح النظام أول مرحلة في الدرجة ${g - 1} يساوي راتبها ذلك أو يزيد عليه (${money(salaryOf(g - 1, stageFor(g - 1, salaryOf(g, e.stage))))}).</div></div>
    <div><label>تاريخ الترقية</label><input type="date" name="date" value="${d.promo && d.promo <= today() ? d.promo : today()}"></div>
    <div><label>العنوان الوظيفي الجديد</label><input name="jobTitle" value="${esc(titleFor(e, g - 1) || e.jobTitle)}">${titleFor(e, g - 1) ? `<div class="hint">مقترح تلقائياً من جدول العناوين الوظيفية للدرجة ${g - 1} (العنوان الحالي: ${esc(e.jobTitle)}).</div>` : `<div class="hint">العنوان الحالي غير موجود في جدول العناوين الوظيفية، فعدّله يدوياً إن لزم.</div>`}</div>
    <div><label>رقم الأمر الإداري</label><input name="orderNo"></div><div><label>تاريخ صدور الأمر الإداري</label><input type="date" name="orderDate" value="${today()}"><div class="hint">كتب الشكر الصادرة قبل هذا التاريخ لا يترتب عليها قِدَم.</div></div><div><label>ملاحظات</label><input name="note"></div></div>`,
    ok: "تنفيذ الترقية",
    onOk: async el => { const v = formVals(el); if (!v.date) throw new Error("حدد التاريخ");
      if (!v.orderDate) throw new Error("حدد تاريخ صدور الأمر الإداري");
      if (ceilOf(e) && g - 1 < ceilOf(e)) throw new Error(`حامل هذه الشهادة يسكن عند الدرجة ${ceilOf(e)}`);
      const ce = promoCourseErr(e); if (ce) throw new Error(ce);
      await save("promotions", { empId: e.id, kind: "ترقية", date: v.date, fromGrade: g, fromStage: e.stage, toGrade: g - 1, toStage: v.stage || 1, orderNo: v.orderNo, orderDate: v.orderDate, salary: salaryOf(g - 1, v.stage || 1), note: v.note });
      await save("employees", { ...e, grade: g - 1, stage: v.stage || 1, lastPromotionDate: v.date, lastAllowanceDate: v.date, lastPromotionOrderDate: v.orderDate, lastAllowanceOrderDate: v.orderDate, jobTitle: v.jobTitle || e.jobTitle }); toast("تم تسجيل الترقية"); render(); }
  });
}
/* المنح الجماعي (طلب سيف 2026-12-27): تسجيل أمر الجهة الأعلى بعلاوة أو ترقية لعدة موظفين دفعة واحدة.
   تاريخ كل موظف تاريخه هو، والمتراكم يُمنح كله، والضوابط نفسها في المنح الفردي. */
function bulkGrant(kind0) {
  let K = kind0 === "promo" ? "promo" : "allow", until = (() => { const t = today(), d = new Date(t.slice(0, 7) + "-01"); d.setMonth(d.getMonth() + 1); d.setDate(0); return d.toISOString().slice(0, 10); })();
  const sel = new Set(), edt = {}, ttl = {}, t0 = today();
  const rows = () => {
    const out = [];
    activeEmps().filter(e => e.employmentType === "ملاك دائم" && e.grade).forEach(e => { const d = dues(e), st = Number(e.stage || 1);
      if (K === "allow") {
        if (!d.allow || d.allow > until || d.maxStage) return;
        const CH = d.allowChain || [d.allow], n = Math.max(1, CH.filter(x => x <= until).length);
        out.push({ e, id: e.id, n, CH, dt: CH[n - 1], g: e.grade, from: st, to: st + n, sal: salaryOf(e.grade, st + n) - salaryOf(e.grade, st), cr: d.allowCredit });
      } else {
        if (!d.promo || d.trainee || Number(e.grade) <= 1 || d.ceil || d.promo > until) return;
        const g = Number(e.grade), ns = stageFor(g - 1, salaryOf(g, st)), x = promoCourseErr(e);
        out.push({ e, id: e.id, dt: d.promo, g, from: st, ng: g - 1, ns, nt: titleFor(e, g - 1) || e.jobTitle || "", sal: salaryOf(g - 1, ns) - salaryOf(g, st), x: x ? (HIGH_DEG(e) || COURSE_OPT(e) ? "" : "ينقصه دورة تدريبية تخصصية بعد آخر ترقية") : "", opt: COURSE_OPT(e) && !promoCourse(e) });
      } });
    return out.sort((a, b) => !!a.x - !!b.x || a.dt.localeCompare(b.dt) || (a.e.name || "").localeCompare(b.e.name || "", "ar"));
  };
  const seed = () => { sel.clear(); rows().forEach(r => { if (!r.x && r.dt <= t0) sel.add(r.id); }); };
  modal({
    title: "منح جماعي", size: "xl",
    body: `<div class="seg" id="bgk" style="grid-template-columns:1fr 1fr;max-width:320px">${[["allow", "علاوة سنوية"], ["promo", "ترقية"]].map(([k, l]) => `<button type="button" data-bgk="${k}">${l}</button>`).join("")}</div>
    <div class="toolbar" style="margin:8px 0"><label class="small muted" style="display:flex;align-items:center;gap:6px">المستحقون حتى <input type="date" id="bgu" value="${until}"></label><input type="search" id="bgq" placeholder="ابحث بالاسم أو الرقم الوظيفي" style="flex:1;min-width:180px"><button type="button" class="btn sec" id="bga">تحديد الكل</button></div>
    <div class="card" style="padding:0;max-height:340px;overflow:auto" id="bgl"></div>
    <div class="sect" style="margin-top:12px">بيانات الأمر الصادر من الجهة الأعلى (واحدة للجميع)</div>
    <div class="form"><div><label>رقم الأمر</label><input name="orderNo"></div><div><label>تاريخ صدور الأمر</label><input type="date" name="orderDate" value="${today()}"><div class="hint">كتب الشكر الصادرة قبل هذا التاريخ لا يترتب عليها قِدَم.</div></div><div><label>ملاحظات</label><input name="note"></div></div>
    <div class="hint" id="bgh"></div><p id="bgs" style="margin:8px 0 0"></p>`,
    ok: "تنفيذ", okClass: "acc",
    onMount: el => {
      const okb = $("[data-ok]", el);
      const draw = () => {
        const L = rows(), q = $("#bgq", el).value.trim().toLowerCase();
        $$("[data-bgk]", el).forEach(b => b.classList.toggle("on", b.dataset.bgk === K));
        $("#bgh", el).textContent = K === "allow" ? "تاريخ استحقاق كل موظف يبقى تاريخه هو، ويمكن تعديله من خانته. والعلاوات المتراكمة تُمنح كلها بالأمر نفسه." : "المرحلة والعنوان الجديد يقترحهما النظام من سلّم الرواتب وجدول العناوين كما في الترقية الفردية، ويمكن تعديل العنوان من خانته.";
        $("#bgl", el).innerHTML = L.length ? L.map(r => { const on = sel.has(r.id), vis = !q || (r.e.name + " " + (r.e.empNo || "")).toLowerCase().includes(q);
          const dt = `<input type="date" data-bgd="${r.id}" value="${edt[r.id] || r.dt}" ${r.x ? "disabled" : ""} style="width:auto;padding:2px 6px;font-size:12.5px">`;
          const sub = r.x ? `${pill("لا يُشمل", "bad")} ${esc(r.x)}` : K === "allow"
            ? `${r.n > 1 ? pill(r.n === 2 ? "علاوتان متراكمتان" : allowN(r.n) + " متراكمة", "warn") + " " + esc(r.CH.slice(0, r.n - 1).map(fmt).join("، ")) + "، " : ""}${r.n > 1 ? "آخرها " : "مستحقة "}${dt}${r.dt > t0 ? " " + pill(`بعد ${daysBetween(t0, r.dt)} يوم`, "info") : ""}${r.cr ? " " + pill(`قِدَم ${r.cr} شهر`, "info") : ""}`
            : `${esc(r.e.jobTitle || "")} ← <input data-bgt="${r.id}" value="${esc(ttl[r.id] ?? r.nt)}" style="width:auto;min-width:150px;padding:2px 6px;font-size:12.5px"> · مستحقة ${dt}${r.dt > t0 ? " " + pill(`بعد ${daysBetween(t0, r.dt)} يوم`, "info") : ""}${r.opt ? " " + pill("الدورة اختيارية", "info") : ""}`;
          const gx = r.x ? "—" : K === "allow" ? `${r.g}/${r.from} ← <b>${r.g}/${r.to}</b>` : `${r.g}/${r.from} ← <b>${r.ng}/${r.ns}</b>`;
          return `<div class="tk-row bg-row${r.x ? " bg-dis" : ""}" style="${vis ? "" : "display:none"}"><input type="checkbox" data-bgc="${r.id}" ${on ? "checked" : ""} ${r.x ? "disabled" : ""}><div class="grow"><b>${esc(r.e.name)}</b>${r.e.empNo ? ` <span class="muted small">(${esc(r.e.empNo)})</span>` : ""}<div class="small muted tk-sub">${sub}</div></div><div class="small" style="text-align:left;white-space:nowrap">${gx}${r.x ? "" : `<div class="muted">${r.sal > 0 ? "+" : ""}${money(r.sal)}</div>`}</div></div>`; }).join("")
          : `<div class="empty">لا يوجد مستحق حتى ${fmt(until)}</div>`;
        const ok = L.filter(r => !r.x), n = ok.filter(r => sel.has(r.id)).length, ex = L.length - ok.length;
        $("#bgs", el).innerHTML = `محدد <b>${n}</b> من ${ok.length} مستحق${ex ? ` · لا يُشمل ${ex}` : ""}`;
        $("#bga", el).textContent = ok.length && ok.every(r => sel.has(r.id)) ? "إلغاء التحديد" : `تحديد الكل (${ok.length})`;
        if (okb) okb.textContent = n ? `تنفيذ ${K === "allow" ? "العلاوة" : "الترقية"} ${n === 1 ? "لموظف واحد" : n === 2 ? "لموظفَين" : `لـ ${n} ${n > 10 ? "موظفاً" : "موظفين"}`}` : "تنفيذ";
        $$("[data-bgc]", el).forEach(c => c.onchange = () => { c.checked ? sel.add(c.dataset.bgc) : sel.delete(c.dataset.bgc); draw(); });
        $$("[data-bgd]", el).forEach(i => i.onchange = () => { edt[i.dataset.bgd] = i.value; });
        $$("[data-bgt]", el).forEach(i => i.oninput = () => { ttl[i.dataset.bgt] = i.value; });
        el._bg = L;
      };
      $$("[data-bgk]", el).forEach(b => b.onclick = () => { K = b.dataset.bgk; Object.keys(edt).forEach(k => delete edt[k]); seed(); draw(); });
      $("#bgu", el).onchange = ev => { until = ev.target.value || today(); draw(); };
      $("#bgq", el).oninput = () => draw();
      $("#bga", el).onclick = () => { const ok = rows().filter(r => !r.x), all = ok.every(r => sel.has(r.id)); ok.forEach(r => all ? sel.delete(r.id) : sel.add(r.id)); draw(); };
      seed(); draw();
    },
    onOk: async el => { const v = formVals(el);
      if (!v.orderDate) throw new Error("حدد تاريخ صدور الأمر");
      const L = (el._bg || []).filter(r => !r.x && sel.has(r.id)); if (!L.length) throw new Error("لم تحدد أي موظف");
      const P = [], E = [], g = "bg" + Date.now().toString(36);
      for (const r of L) { const e = r.e, d = dues(e), dt = edt[r.id] || r.dt; if (!dt) throw new Error("حدد تاريخ " + e.name);
        if (K === "allow") { const dates = r.n > 1 ? [...r.CH.slice(0, r.n - 1), dt] : [dt];
          dates.forEach((x, i) => P.push({ empId: e.id, kind: "علاوة سنوية", date: x, fromGrade: e.grade, fromStage: r.from + i, toGrade: e.grade, toStage: r.from + i + 1, orderNo: v.orderNo, orderDate: v.orderDate, salary: salaryOf(e.grade, r.from + i + 1), groupId: g, note: v.note + (r.n > 1 ? ` (علاوة ${i + 1} من ${r.n} متراكمة)` : "") }));
          const left = (d.carry || 0) - (d.carryUsed || 0);
          E.push({ ...e, stage: r.to, lastAllowanceDate: dt, lastAllowanceOrderDate: v.orderDate, allowCarry: left > 0 ? { ...e.allowCarry, days: left } : null });
        } else { const jt = (ttl[r.id] ?? r.nt).trim() || e.jobTitle;
          P.push({ empId: e.id, kind: "ترقية", date: dt, fromGrade: r.g, fromStage: e.stage, toGrade: r.ng, toStage: r.ns, orderNo: v.orderNo, orderDate: v.orderDate, salary: salaryOf(r.ng, r.ns), groupId: g, note: v.note });
          E.push({ ...e, grade: r.ng, stage: r.ns, lastPromotionDate: dt, lastAllowanceDate: dt, lastPromotionOrderDate: v.orderDate, lastAllowanceOrderDate: v.orderDate, jobTitle: jt }); } }
      await saveBulk("promotions", P); await saveBulk("employees", E);
      const ex = (el._bg || []).filter(r => r.x).length;
      toast(`تم تسجيل ${K === "allow" ? "العلاوة" : "الترقية"} لـ ${E.length} موظف${P.length > E.length ? ` (${P.length} علاوة مع المتراكمة)` : ""}${ex ? ` · لم يُشمل ${ex}` : ""}`); render(); }
  });
}
/* تقرير التحقق (طلب سيف 2026-12-29): لكل موظف ملاك مواعيده المحسوبة والكتب المحتسبة وغير المحتسبة،
   ليراجعه موظف الترفيعات مقابل حساباته اليدوية */
function verifyReport() {
  const t = today(), canc = cancelledIds(), F = x => x ? fmt(x) : "";
  const rows = activeEmps().filter(e => e.employmentType === "ملاك دائم" && e.grade).sort((a, b) => (a.name || "").localeCompare(b.name || "", "ar")).map(e => {
    const d = dues(e), AP = allowPoints(e, t), o = allowOv(d);
    const TH = S.d.documents.filter(x => x.empId === e.id && x.kind === "كتاب شكر" && Number(x.months) > 0 && !canc.has(x.id)).sort((a, b) => a.date.localeCompare(b.date));
    const bp = [e.lastPromotionDate || e.hireDate, e.lastPromotionOrderDate].filter(Boolean).sort().at(-1) || "";
    const pUsed = new Set(d.promoThanks || []), pAfter = TH.filter(x => x.date >= bp);
    const aUsed = (AP[0]?.th || []).map(x => F(x.date)).join("، ");
    const note = [d.trainee ? "متدرب" : "", d.maxStage ? "استنفد المراحل" : "", d.ceil ? "يسكن عند الدرجة " + d.ceil : "", d.promo && promoCourseErr(e) ? "ينقصه دورة تدريبية" : "", !e.lastAllowanceDate ? "تاريخ آخر علاوة فارغ (حُسب من التعيين)" : "", !e.lastPromotionDate ? "تاريخ آخر ترقية فارغ (حُسب من التعيين)" : ""].filter(Boolean).join(" · ");
    return [e.empNo, e.name, e.grade, e.stage, F(e.lastAllowanceDate), F(e.lastAllowanceOrderDate), F(e.lastPromotionDate), F(e.lastPromotionOrderDate),
      o ? F(o.first) : "", o ? o.n : "", o ? daysBetween(o.first, t) : "", d.maxStage ? "" : F(o?.nx || d.allow), d.allowCredit || 0, aUsed,
      F(d.promo), d.promoCredit || 0, pAfter.filter(x => pUsed.has(x.id)).map(x => F(x.date)).join("، "), pAfter.filter(x => !pUsed.has(x.id)).map(x => F(x.date)).join("، "),
      d.promoDelay || 0, note];
  });
  csv("تقرير التحقق " + t, ["الرقم الوظيفي", "الاسم", "الدرجة", "المرحلة", "تاريخ آخر علاوة", "تاريخ أمر آخر علاوة", "تاريخ آخر ترقية", "تاريخ أمر آخر ترقية",
    "علاوة مستحقة منذ", "عدد المستحقة", "أيام منذ الاستحقاق", "العلاوة القادمة", "قِدَم العلاوة (شهر)", "كتب العلاوة المحتسبة",
    "الترقية القادمة", "قِدَم الترقية (شهر)", "كتب الترقية المحتسبة", "كتب بعد آخر ترقية غير محتسبة", "تأخير بالعقوبات (شهر)", "ملاحظات"], rows);
}
function confirmTrainee(e) {
  const TI = {}, end = trainEnd(e, TI), dip = certOf(e) === "dipl" && Number(e.grade) === 8, ns = dip ? stageFor(7, salaryOf(8, e.stage)) : 0;
  modal({
    title: "تثبيت موظف متدرب — " + esc(e.name), size: "sm",
    body: `<div class="form" style="grid-template-columns:1fr"><p>عُيّن في ${fmt(e.hireDate)}، وتكتمل السنة التدريبية الأولى (365 يوماً خدمة فعلية) في <b>${fmt(end)}</b>.</p>
    ${TI.n ? `<div class="lmsg info">أُضيف إلى السنة ${TI.n} يوماً: إجازات ${TI.lv}${TI.hd ? `، وزمنيات ${TI.hd}` : ""}${TI.ab ? `، وغياب ${TI.ab}` : ""}.</div>` : ""}
    ${dip ? `<div class="lmsg">حامل دبلوم المعاهد: يُرقّى مع التثبيت من الدرجة 8 إلى الدرجة <b>7</b> المرحلة <b>${ns}</b> (${money(salaryOf(7, ns))}).</div>` : ""}
    <div><label>تاريخ التثبيت</label><input type="date" name="date" value="${end <= today() ? end : today()}"></div>
    <div><label>رقم الأمر الإداري</label><input name="orderNo"></div><div><label>تاريخ صدور الأمر</label><input type="date" name="orderDate" value="${today()}"></div><div><label>ملاحظات</label><input name="note"></div></div>`,
    ok: "تثبيت",
    onOk: async el => { const v = formVals(el); if (!v.date) throw new Error("حدد التاريخ"); if (v.date < end) throw new Error("لم يكمل سنة خدمة فعلية بعد، فتكتمل في " + fmt(end) + " بعد إضافة الإجازات والغيابات");
      await save("promotions", { empId: e.id, kind: "تثبيت", date: v.date, fromGrade: e.grade, fromStage: e.stage, toGrade: dip ? 7 : e.grade, toStage: dip ? ns : e.stage, orderNo: v.orderNo, orderDate: v.orderDate, note: v.note });
      await save("employees", { ...e, confirmDate: v.date, ...(dip ? { grade: 7, stage: ns, lastPromotionDate: v.date, lastPromotionOrderDate: v.orderDate } : {}) });
      toast(dip ? "تم التثبيت والترقية إلى الدرجة 7" : "تم تثبيت الموظف"); render(); }
  });
}
/* قائمة مهام العلاوات والترقيات: مشتركة بين «لوحتي» وصفحة العلاوات */
const PK = { allow: ["علاوة", "acc", "العلاوات", "علاوة سنوية"], promo: ["ترقية", "", "الترقيات", "ترقية"], trn: ["تثبيت", "sec", "المتدربون", "تثبيت متدرب"], contract: ["الملف", "sec", "العقود", "عقد"], retire: ["الملف", "sec", "التقاعد", "تقاعد"] };
function promoTasks(win) {
  const t = today(), inW = (x, w = win) => !!x && (w === "all" || daysBetween(t, x) <= +w), out = [];
  activeEmps().forEach(e => { const d = dues(e);
    if (e.employmentType === "ملاك دائم" && e.grade) {
      if (!d.maxStage && inW(d.allow)) { const n = d.allowDueN || 0; out.push({ e, k: "allow", dt: n > 1 ? d.allowChain[n - 1] : d.allow, n,
        sub: n > 1 ? `${n === 2 ? "علاوتان متراكمتان" : allowN(n) + " متراكمة"} (${d.allowChain.slice(0, n).map(x => fmt(x)).join("، ")}) · ${e.grade}/${e.stage || "—"} ← ${e.grade}/${Number(e.stage || 0) + n}` : `${e.grade}/${e.stage || "—"} ← ${e.grade}/${Number(e.stage || 0) + 1}` + (d.allowCredit ? ` · قِدَم ${d.allowCredit} شهر` : "") }); }
      if (d.promo && !d.trainee && Number(e.grade) > 1 && !d.ceil && inW(d.promo)) { const nt = titleFor(e, Number(e.grade) - 1); out.push({ e, k: "promo", dt: d.promo, sub: `إلى الدرجة ${e.grade - 1}` + (nt ? ` «${nt}»` : "") + (promoCourseErr(e) ? " · ينقصه دورة تخصصية" : "") }); }
    }
    if (isTrainee(e) && inW(trainEnd(e))) out.push({ e, k: "trn", dt: trainEnd(e), sub: "اكتمال السنة التدريبية" });
    if (e.contractEnd && inW(e.contractEnd, win === "all" ? "all" : Math.max(+win, Number(cfg().contractWarnDays || 90)))) out.push({ e, k: "contract", dt: e.contractEnd, sub: "انتهاء العقد · " + (e.employmentType || "") });
    if (d.retire && daysBetween(t, d.retire) <= (win === "all" ? 365 * 3 : 365)) out.push({ e, k: "retire", dt: d.retire, sub: "الإحالة على التقاعد" });
  });
  return out.sort((a, b) => a.dt.localeCompare(b.dt));
}
function taskRow(x) {
  const [s, c] = dueState(x.dt, 30), P = PK[x.k], act = { allow: "allow", promo: "promo", trn: "confirm" }[x.k];
  const btn = act && can("promotions") ? `<button class="btn sm ${P[1]}" data-act="${act}" data-id="${x.e.id}">${P[0]}</button>` : `<a class="btn sm sec" href="#/emp/${x.e.id}">${P[0]}</a>`;
  return `<div class="tk-row" data-tq="${esc((x.e.name + " " + (x.e.empNo || "")).toLowerCase())}"><div class="grow" data-q="${x.e.id}">${person(x.e, x.e.jobTitle || "")}<div class="small muted tk-sub">${pill(P[3], P[1] === "acc" ? "acc" : P[1] === "" ? "info" : "")} ${pill(s, c)} ${esc(x.sub)}</div></div>${btn}</div>`;
}
const docBtns = () => (can("promotions") ? `<button class="btn acc" data-do="bulkgrant">منح جماعي</button>` : "") + (canDocs() ? `<button class="btn sec ab-th" data-do="bulkthanks">كتاب شكر جماعي</button><button class="btn sec ab-nd" data-do="newdoc">+ كتاب / أمر</button>` : "");
function pgPromotions(v) {
  if (["trn", "contract", "retire"].includes(S.sub.pr)) { S.sub.prK = S.sub.pr; S.sub.pr = "due"; }   // التبويبات القديمة صارت أزرار تصفية
  const tab = curTab("pr", "due"); const t = today();
  let body = "";
  if (tab === "due") {
    const win = S.sub.prWin || "30", K = S.sub.prK || "all", all = promoTasks(win);
    const cnt = k => all.filter(x => k === "all" ? x.k !== "retire" : x.k === k).length, L = all.filter(x => K === "all" ? x.k !== "retire" : x.k === K);
    body = `<div class="actrow">${docBtns()}<button class="btn sec ab-ex" id="ex">تصدير</button>${can("promotions") || S.me.role === "admin" ? `<button class="btn sec ab-ex" id="vr">تقرير التحقق</button>` : ""}</div>
    <div class="fcards">${[["all", "الكل"], ["allow", "العلاوات"], ["promo", "الترقيات"], ["trn", "المتدربون"], ["contract", "العقود"], ["retire", "التقاعد"]].map(([k, l]) => `<button data-prk="${k}" class="fc-${k} ${K === k ? "on" : ""}"><b>${cnt(k)}</b><span>${l}</span></button>`).join("")}</div>
    <div class="seg">${[["0", "الآن"], ["30", "30 يوماً"], ["60", "60 يوماً"], ["180", "6 أشهر"], ["all", "الكل"]].map(([k, l]) => `<button data-prw="${k}" class="${win === k ? "on" : ""}">${l}</button>`).join("")}</div>
    <input type="search" id="prq" placeholder="ابحث باسم الموظف أو رقمه الوظيفي" style="margin-bottom:8px">
    <div class="card" style="padding:0" id="tkl">${L.length ? L.map(taskRow).join("") : `<div class="empty">لا يوجد في هذه الفترة</div>`}</div>
    <p class="hint">النقر على اسم الموظف يفتح نافذته السريعة، والزر ينفّذ الإجراء مباشرة. المواعيد تقديرية من آخر علاوة أو ترقية، تُقدَّم بقِدَم كتب الشكر والمدوّر وتؤخَّر بالعقوبات.</p>`;
    setTimeout(() => {
      $$("[data-prk]", v).forEach(b => b.onclick = () => { S.sub.prK = b.dataset.prk; render(); });
      $$("[data-prw]", v).forEach(b => b.onclick = () => { S.sub.prWin = b.dataset.prw; render(); });
      $("#prq", v).oninput = ev => { const q = ev.target.value.trim().toLowerCase(); $$(".tk-row", v).forEach(r => r.style.display = !q || r.dataset.tq.includes(q) ? "" : "none"); };
      $("#vr", v) && ($("#vr", v).onclick = () => verifyReport());
      $("#ex", v).onclick = () => csv("الاستحقاقات", ["الرقم الوظيفي", "الاسم", "النوع", "التاريخ", "الدرجة", "المرحلة", "آخر علاوة", "آخر ترقية", "التفاصيل"], L.map(x => [x.e.empNo, x.e.name, PK[x.k][3], x.dt, x.e.grade, x.e.stage, x.e.lastAllowanceDate, x.e.lastPromotionDate, x.sub]));
    });
  } else if (tab === "docs") {
    body = `<div id="docbox"></div>`;
  } else if (tab === "rules") {
    const c = cfg(), ed = S.me.role === "admin" || can("promotions"), dis = ed ? "" : "disabled";
    body = `<div class="card"><h3>ضوابط العلاوات والترقيات والتقاعد</h3><div class="lmsg warn">عدّلها عند ورود كتب أو تعليمات جديدة من الوزارة. تُطبَّق فوراً على مواعيد الاستحقاق.${ed ? "" : " (التعديل لمدير الموارد البشرية وموظف العلاوات والترقيات)"}</div>
      <div class="form" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">
      <div><label>مدة العلاوة السنوية (شهر)</label><input type="number" min="1" name="allowMonths" value="${c.allowMonths ?? 12}" ${dis}></div>
      <div><label>حدّ القِدَم (كتب الشكر + المدوّر) في العلاوة الواحدة (شهر)</label><input type="number" min="0" name="carryCapMonths" value="${c.carryCapMonths ?? 12}" ${dis}></div>
      <div><label>عدد المراحل في كل درجة</label><input type="number" min="1" name="stagesPerGrade" value="${c.stagesPerGrade}" ${dis}></div>
      <div><label>سن الإحالة على التقاعد</label><input type="number" min="1" name="retirementAge" value="${c.retirementAge}" ${dis}></div>
      <div><label>التنبيه قبل انتهاء العقد (يوم)</label><input type="number" min="0" name="contractWarnDays" value="${c.contractWarnDays ?? 90}" ${dis}></div>
      <div class="full"><label>المدة الأصغرية للترقية (سنوات) لكل درجة</label><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(80px,1fr));gap:8px">${Array.from({ length: 10 }, (_, i) => 10 - i).map(g => `<div><span class="small muted">الدرجة ${g}</span><input type="number" min="0" step="any" data-py="${g}" value="${c.promoYears?.[g] ?? 4}" ${dis}></div>`).join("")}</div></div></div>
      <div class="full"><label>سلّم الرواتب الاسمية — قانون رواتب موظفي الدولة والقطاع العام رقم (22) لسنة 2008 (بالدينار)</label>${table(["الدرجة", "راتب المرحلة الأولى", "العلاوة السنوية", "راتب المرحلة " + (c.stagesPerGrade || 11)], Array.from({ length: 10 }, (_, i) => i + 1).map(g => `<tr><td><b>${g}</b></td><td><input type="number" min="0" step="1000" data-ss="${g}" value="${salScale()[g][0]}" ${dis} style="max-width:150px"></td><td><input type="number" min="0" step="500" data-si="${g}" value="${salScale()[g][1]}" ${dis} style="max-width:120px"></td><td>${money(salaryOf(g, c.stagesPerGrade || 11))}</td></tr>`))}</div>
      <div class="full"><label>المخصصات (تُجمع مع الراتب الاسمي لعرض الراتب الحالي)</label><div class="form" style="grid-template-columns:repeat(auto-fill,minmax(190px,1fr))">
        <div><span class="small muted">الخطورة المهنية (% من الاسمي)</span><input type="number" min="0" data-al="hazard" value="${alw().hazard}" ${dis}></div>
        <div><span class="small muted">النقل (دينار ثابت)</span><input type="number" min="0" step="1000" data-al="transport" value="${alw().transport}" ${dis}></div>
        <div><span class="small muted">الزوجية (دينار)</span><input type="number" min="0" step="1000" data-al="marital" value="${alw().marital}" ${dis}></div>
        <div><span class="small muted">لكل طفل (دينار)</span><input type="number" min="0" step="1000" data-al="child" value="${alw().child}" ${dis}></div>
        ${CERT_ALW.map(([k, n]) => `<div><span class="small muted">${n} (%)</span><input type="number" min="0" data-ac="${k}" value="${alw().cert[k]}" ${dis}></div>`).join("")}</div></div>
      <div class="full"><label>درجة التعيين حسب الشهادة</label>${table(["الشهادة", "الدرجة", "المرحلة", "الراتب الاسمي", "السقف"], Object.values(APPT_CERT).map(x => `<tr><td>${esc(x[0])}</td><td>${x[1]}</td><td>${x[2]}</td><td>${money(salaryOf(x[1], x[2]))}</td><td>${x[3] ? `يسكن عند الدرجة ${x[3]} ويستمر بالعلاوات لنهاية الدرجة ${x[3] - 1}` : "—"}</td></tr>`))}</div>
      ${ed ? `<div class="toolbar" style="margin:14px 0 0"><button class="btn" id="prs">حفظ الضوابط</button></div>` : ""}
      <p class="hint">كتب الشكر تُقدِّم موعد العلاوة والترقية بعدد أشهر القِدَم، والعقوبات تؤخّره، ويُحتسبان تلقائياً من تبويب «الكتب والعقوبات». كتاب الشكر الصادر بتاريخ يسبق تاريخ صدور أمر العلاوة أو الترقية الأخيرة لا يُحتسب له قِدَم (منع صارم)، والعقوبة الملغاة بـ«إلغاء عقوبة» يزول أثرها.</p></div>`;
  } else {
    const P = [...S.d.promotions].sort((a, b) => b.date.localeCompare(a.date));
    body = `${canDocs() ? `<div class="actrow">${docBtns()}</div>` : ""}<div class="card" style="padding:0">${promoTable(P)}</div>`;
  }
  v.innerHTML = `<div class="tabbar">${tabs("pr", [["due", "المستحقون"], ["log", "السجل"], ["docs", "الكتب والعقوبات"]])}<button class="btn sm sec gear ${tab === "rules" ? "on" : ""}" data-tab="pr:rules" title="الضوابط">⚙ الضوابط</button></div>` + body;
  if (tab === "docs") return docRecords($("#docbox", v));
  const prs = $("#prs", v); if (prs) prs.onclick = guard(async () => { const g = n => Number($(`[name="${n}"]`, v).value); const py = {}; $$("[data-py]", v).forEach(i => py[i.dataset.py] = Number(i.value));
    if (!(g("allowMonths") > 0) || !(g("stagesPerGrade") > 0) || !(g("retirementAge") > 0)) throw new Error("أدخل قيماً صحيحة");
    const ss = {}; $$("[data-ss]", v).forEach(i => { const k = i.dataset.ss, inc = Number($(`[data-si="${k}"]`, v).value); if (!(Number(i.value) > 0) || !(inc >= 0)) throw new Error("قيمة غير صحيحة في سلم الرواتب (الدرجة " + k + ")"); ss[k] = [Number(i.value), inc]; });
    const al = { cert: {} }; $$("[data-al]", v).forEach(i => al[i.dataset.al] = Math.max(0, Number(i.value) || 0)); $$("[data-ac]", v).forEach(i => al.cert[i.dataset.ac] = Math.max(0, Number(i.value) || 0));
    await save("settings", { ...S.d.settings, allowances: al, allowMonths: g("allowMonths"), carryCapMonths: g("carryCapMonths"), stagesPerGrade: g("stagesPerGrade"), retirementAge: g("retirementAge"), contractWarnDays: g("contractWarnDays"), promoYears: py, salaryScale: ss }); toast("تم حفظ ضوابط العلاوات والترقيات"); render(); });
  bindRowActions(v);
}

/* ---------- الكتب والأوامر ---------- */
const DOC_SUB = { "كتاب شكر": ["شكر وتقدير من رئيس الجمهورية", "شكر وتقدير من رئيس الوزراء", "شكر وتقدير من الوزير", "شكر وتقدير من مدير عام الصحة", "شكر وتقدير من مدير المركز"], "عقوبة": ["لفت نظر", "إنذار", "قطع راتب", "توبيخ", "إنقاص راتب"], "إلغاء عقوبة": ["إلغاء العقوبة بأمر إداري", "إلغاء بقرار لجنة / محكمة", "سحب العقوبة"], "أمر إداري": ["تعيين", "نقل", "تنسيب داخلي", "تكليف", "إيفاد", "مباشرة", "انفكاك", "أخرى"], "دورة تدريبية": ["دورة تدريبية تخصصية", "دورة تدريبية عامة"] };
function docEffect(d) {
  if (d.kind === "إلغاء عقوبة") { const p = S.d.documents.find(x => x.id === d.refId); return p ? pill("يلغي: " + (p.subtype || "عقوبة") + " " + fmt(p.date), "acc") : "—"; }
  if (d.kind === "عقوبة" && cancelledIds().has(d.id)) return pill("ملغاة — زال أثرها", "acc");
  if (!d.months) return "—";
  if (d.kind === "كتاب شكر") { const x = thanksEffect(d); return pill("قِدَم " + d.months + " شهر", x ? "" : "ok") + (x ? `<div class="small">${pill(x[0], x[1])}</div>` : ""); }
  return d.kind === "عقوبة" ? pill("تأخير " + d.months + " شهر", "bad") : "—";
}
function docTable(D, showEmp = true) {
  const canE = canDocs();
  return table([...(showEmp ? ["الموظف"] : []), "النوع", "الرقم", "التاريخ", "الموضوع", "الأثر", ...(canE ? [""] : [])], D.map(d => `<tr>${showEmp ? `<td>${person(emp(d.empId))}</td>` : ""}<td>${pill(d.kind, d.kind === "كتاب شكر" ? "ok" : d.kind === "عقوبة" ? "bad" : d.kind === "إلغاء عقوبة" ? "acc" : "info")}<div class="small muted">${esc(d.subtype)}</div></td><td>${esc(d.number)}</td><td>${fmt(d.date)}</td><td class="wrap">${esc(d.subject)}</td>
  <td>${docEffect(d)}</td>${canE ? `<td><button class="btn sm sec" data-act="editdoc" data-id="${d.id}">تعديل</button> <button class="btn sm sec" data-act="deldoc" data-id="${d.id}">حذف</button></td>` : ""}</tr>`), "لا توجد كتب");
}
function editDoc(rec = {}) {
  rec = { kind: "كتاب شكر", date: today(), months: 1, ...rec };
  modal({
    title: rec.id ? "تعديل الكتاب" : "إضافة كتاب / أمر إداري",
    body: `<div class="form"><div class="full"><label>الموظف <span class="req">*</span></label><select name="empId">${empOptions(rec.empId, S.d.employees)}</select></div>
    <div><label>النوع</label><select name="kind">${opts(Object.keys(DOC_SUB), rec.kind)}</select></div><div><label>التفصيل</label><select name="subtype" id="sub"></select></div>
    <div><label>رقم الكتاب</label><input name="number" value="${esc(rec.number)}"></div><div><label>تاريخ الكتاب</label><input type="date" name="date" value="${rec.date}"></div>
    <div class="full"><label>الموضوع</label><textarea name="subject">${esc(rec.subject)}</textarea></div>
    <div id="rw" class="full hide"><label>العقوبة الملغاة <span class="req">*</span></label><select name="refId" id="rf"></select><div class="hint">يزول أثر العقوبة المختارة (تأخير العلاوة والترقية) فور الحفظ.</div></div>
    <div id="mw"><label id="ml">الأثر بالأشهر</label><input type="number" min="0" max="24" name="months" value="${esc(rec.months ?? 0)}"><div class="hint" id="mh"></div></div></div>`,
    onMount: el => {
      const k = $('[name="kind"]', el), ei = $('[name="empId"]', el), fillRef = () => { const c = cancelledIds(), L = S.d.documents.filter(x => x.kind === "عقوبة" && x.empId === ei.value && (!c.has(x.id) || x.id === rec.refId));
        $("#rf", el).innerHTML = opts(L.map(x => [x.id, `${x.subtype || "عقوبة"} — ${x.number || ""} في ${fmt(x.date)}${x.months ? " (تأخير " + x.months + " شهر)" : ""}`]), rec.refId || "", L.length ? "— اختر —" : "لا توجد عقوبات نافذة لهذا الموظف"); };
      ei.addEventListener("change", fillRef);
      const upd = (first) => { $("#sub", el).innerHTML = opts(DOC_SUB[k.value], first ? rec.subtype : ""); const m = $("#mw", el);
        m.classList.toggle("hide", k.value === "أمر إداري" || k.value === "إلغاء عقوبة" || k.value === "دورة تدريبية"); $("#rw", el).classList.toggle("hide", k.value !== "إلغاء عقوبة"); fillRef(); $("#ml", el).textContent = k.value === "كتاب شكر" ? "أشهر القِدَم الممنوحة" : "أشهر تأخير العلاوة/الترقية";
        $("#mh", el).textContent = k.value === "كتاب شكر" ? "تُقدِّم موعد العلاوة والترقية بهذا العدد من الأشهر." : "تؤخِّر موعد العلاوة والترقية (اكتب 0 إذا لم يترتب أثر)."; };
      k.onchange = () => upd(false); upd(true);
    },
    onOk: async el => { const v = formVals(el); if (!v.empId) throw new Error("اختر الموظف"); if (v.kind === "أمر إداري" || v.kind === "إلغاء عقوبة" || v.kind === "دورة تدريبية") v.months = 0;
      if (v.kind === "إلغاء عقوبة") { if (!v.refId) throw new Error("اختر العقوبة المراد إلغاؤها"); } else v.refId = "";
      if (v.kind === "إلغاء عقوبة" && v.date && v.refId && v.date < (S.d.documents.find(x => x.id === v.refId)?.date || "")) throw new Error("تاريخ الإلغاء يسبق تاريخ العقوبة");
      const ce = thanksCapErr(emp(v.empId), { ...rec, ...v }); if (ce) throw new Error(ce + ". يمكنك حفظه للسجل فقط بجعل أشهر القِدَم 0.");
      const sv = await save("documents", { ...rec, ...v }); const x = v.kind === "كتاب شكر" && +v.months ? thanksEffect(sv) : null;
      toast(x ? "تم الحفظ — " + x[0] : "تم الحفظ", x && x[1] === "bad"); render(); }
  });
}
function pgDocuments(v) {
  // طلب سيف 2026-12-24: سجل الكتب والعقوبات انتقل إلى صفحة العلاوات والترقيات، وبقي هنا الصادر والأرشيف
  const L = [...(canSeePromo() || !can("documents") ? [] : [["rec", "📑 الكتب والعقوبات"]]), ...(can("employees") && typeof pgLetters === "function" ? [["let", "✉️ الكتب الرسمية"]] : []), ...(can("employees") && typeof pgArchive === "function" ? [["arc", "🗄️ الأرشيف الإلكتروني"]] : []), ...(canInc() ? [["in", "📥 الوارد"]] : []), ...(canRem() || seeInc() ? [["rem", `⏰ التذكيرات والمواعيد${remBadge() ? ` <i class="tbd">${remBadge()}</i>` : ""}`]] : [])];
  if (!L.length) return docRecords(v);
  let cur = curTab("dc", L[0][0]); if (!L.some(x => x[0] === cur)) cur = S.sub.dc = L[0][0];
  const dtabs = L.length > 1 ? tabs("dc", L) : "";
  if (cur === "let") { v.innerHTML = dtabs + `<div id="ltbox"></div>`; return pgLetters($("#ltbox", v)); }
  if (cur === "arc") { v.innerHTML = dtabs + `<div id="arcbox"></div>`; return pgArchive($("#arcbox", v)); }
  if (cur === "in") { v.innerHTML = dtabs + `<div id="incbox"></div>`; return pgIncoming($("#incbox", v)); }
  if (cur === "rem") { v.innerHTML = dtabs + `<div id="rmbox"></div>`; return pgReminders($("#rmbox", v)); }
  v.innerHTML = dtabs + `<div id="docbox"></div>`; docRecords($("#docbox", v));
}
const canSeePromo = () => S.me.role !== "hr" || can("promotions");
function docRecords(v) {
  const f = S.sub.df || (S.sub.df = { kind: "", q: "", y: "" });
  const D = S.d.documents.filter(d => (!f.kind || d.kind === f.kind) && (!f.q || emp(d.empId)?.name.includes(f.q) || (d.number || "").includes(f.q)) && (!f.y || d.date.startsWith(f.y))).sort((a, b) => b.date.localeCompare(a.date));
  const years = [...new Set(S.d.documents.map(d => d.date.slice(0, 4)))].sort().reverse();
  v.innerHTML = `<div class="kpis">${Object.keys(DOC_SUB).map((k, i) => kpi(({ "كتاب شكر": "كتب الشكر", "عقوبة": "العقوبات", "إلغاء عقوبة": "إلغاء العقوبات", "دورة تدريبية": "الدورات التدريبية" })[k] || "الأوامر الإدارية", num(S.d.documents.filter(d => d.kind === k).length), "", ["var(--ok)", "var(--bad)", "var(--acc)", "var(--info)", "var(--pri)"][i])).join("")}</div>
  <div class="toolbar"><input type="search" id="dq" placeholder="بحث بالاسم أو رقم الكتاب" value="${esc(f.q)}"><select id="dk">${opts(Object.keys(DOC_SUB), f.kind, "كل الأنواع")}</select><select id="dy">${opts(years, f.y, "كل السنوات")}</select><span class="grow"></span><button class="btn sec" id="nbt">كتاب شكر جماعي</button><button class="btn" id="nd">+ كتاب / أمر</button></div>
  <div class="card" style="padding:0">${docTable(D)}</div>`;
  const upd = (k, el) => { f[k] = el.value; render(); if (k === "q") { const q = $("#dq"); q.focus(); q.setSelectionRange(99, 99); } };
  $("#dq").oninput = e => upd("q", e.target); $("#dk").onchange = e => upd("kind", e.target); $("#dy").onchange = e => upd("y", e.target);
  $("#nd").onclick = () => editDoc(); $("#nbt").onclick = () => bulkThanks(); bindRowActions(v);
}
// كتاب شكر عام: لكل الموظفين أو حسب العناوين الوظيفية. يُستثنى المجاز إجازة طويلة والمتغيب، عدا المعيّن المتفرّغ فيشمله الكتاب
const LONG_X = ["long5", "study", "longsick", "unpaid"];
function thanksExclusion(e, date) {
  const L = S.d.leaves.filter(l => l.empId === e.id && l.status === "approved" && l.from <= date && date <= l.to);
  if (L.some(l => l.type === "carer")) return "";
  const lg = L.find(l => LONG_X.includes(l.type) && !(l.type === "unpaid" && l.unpaidKind === "short"));
  if (lg) return "في إجازة طويلة (" + tn(lg) + ")";
  if (e.status === "مجاز طويلة") return "مجاز إجازة طويلة";
  if (attOn(e.id, date)?.status === "غائب") return "متغيب يوم صدور الكتاب";
  return "";
}
function bulkThanks() {
  const pool = S.d.employees.filter(e => ["مستمر", "مجاز طويلة"].includes(e.status || "مستمر")), titles = [...new Set(pool.map(e => e.jobTitle).filter(Boolean))].sort();
  const specs = [...new Set(pool.map(e => (e.specialty || "").trim()).filter(Boolean))].sort();   // طلب سيف 2026-12-24: المنح حسب التخصص والجنس أيضاً
  const off = new Set();
  modal({
    title: "كتاب شكر جماعي", size: "xl",
    body: `<div class="form"><div><label>التفصيل</label><select name="subtype">${opts(DOC_SUB["كتاب شكر"])}</select></div><div><label>أشهر القِدَم</label><input type="number" min="0" max="24" name="months" value="1"></div>
    <div><label>رقم الكتاب</label><input name="number"></div><div><label>تاريخ الكتاب</label><input type="date" name="date" value="${today()}"></div>
    <div class="full"><label>الموضوع</label><textarea name="subject"></textarea></div>
    <div><label>المشمولون</label><select id="bsc">${opts([["all", "كل الموظفين"], ["titles", "حسب العنوان الوظيفي"], ["spec", "حسب التخصص"]], "all")}</select></div>
    <div><label>الجنس</label><select id="bgn">${opts([["", "الذكور والإناث"], ["ذكر", "الذكور فقط"], ["أنثى", "الإناث فقط"]], "")}</select></div>
    <div class="full hide" id="btw"><label id="btlb">العناوين الوظيفية</label><div class="tpick"><div class="tp-sel" id="btsel"></div><input type="search" id="btq" placeholder="اكتب جزءاً من العنوان الوظيفي ثم اختره"><div class="tp-list" id="btl"></div></div></div>
    <div class="full"><div class="hint">يُستثنى تلقائياً المجاز إجازة طويلة (طويلة الأمد، الدراسية، بدون راتب، المرضية الطويلة) والمتغيب يوم صدور الكتاب، ويُشمل المعيّن المتفرّغ رغم إجازته. يمكنك إلغاء تحديد أي موظف يدوياً.</div><div id="bpv"></div></div></div>`,
    ok: "حفظ الكتاب للمشمولين",
    onMount: el => {
      const sc = $("#bsc", el), dt = $('[name="date"]', el);
      const T = new Set(), gn = $("#bgn", el), isSp = () => sc.value === "spec", keyOf = e => isSp() ? (e.specialty || "").trim() : e.jobTitle;
      const tn = t => typeof jtNorm === "function" ? jtNorm(t) : String(t).toLowerCase(), tc = t => pool.filter(e => keyOf(e) === t && (!gn.value || (e.gender || "ذكر") === gn.value)).length;
      const drawT = () => { const src = isSp() ? specs : titles, q = tn($("#btq", el).value.trim()), R = src.filter(t => !T.has(t) && (!q || tn(t).includes(q)));
        $("#btlb", el).textContent = isSp() ? "التخصصات" : "العناوين الوظيفية"; $("#btq", el).placeholder = isSp() ? "اكتب جزءاً من التخصص ثم اختره" : "اكتب جزءاً من العنوان الوظيفي ثم اختره";
        $("#btsel", el).innerHTML = [...T].map(t => `<button type="button" data-btx="${esc(t)}">${esc(t)} <b>${tc(t)}</b> ×</button>`).join("") || `<span class="muted small">${isSp() ? "لم تختر تخصصاً بعد" : "لم تختر عنواناً بعد"}</span>`;
        $("#btl", el).innerHTML = R.map(t => `<button type="button" data-bta="${esc(t)}"><span>${esc(t)}</span><span class="muted small">${tc(t)} موظف</span></button>`).join("") || `<div class="muted small" style="padding:10px">${src.length ? "لا يوجد ما يطابق" : isSp() ? "لا توجد تخصصات مسجلة في ملفات الموظفين" : "لا توجد عناوين وظيفية مسجلة"}</div>`;
        $$("[data-bta]", el).forEach(b => b.onclick = () => { T.add(b.dataset.bta); const q = $("#btq", el); q.value = ""; drawT(); draw(); q.focus(); });
        $$("[data-btx]", el).forEach(b => b.onclick = () => { T.delete(b.dataset.btx); drawT(); draw(); }); };
      const list = () => { const d0 = { kind: "كتاب شكر", subtype: $('[name="subtype"]', el).value, months: $('[name="months"]', el).value, date: dt.value || today() };
        return pool.filter(e => (sc.value === "all" || T.has(keyOf(e))) && (!gn.value || (e.gender || "ذكر") === gn.value)).map(e => ({ e, x: thanksExclusion(e, d0.date) || thanksCapErr(e, d0) })); };
      const draw = () => { $("#btw", el).classList.toggle("hide", sc.value === "all"); const L = list(), inc = L.filter(r => !r.x && !off.has(r.e.id));
        $("#bpv", el).innerHTML = `<p><b>المشمولون: ${inc.length}</b> · المستثنون: ${L.length - inc.length}</p><div style="max-height:260px;overflow:auto">${table(["", "الموظف", "العنوان الوظيفي", "الحالة"], L.map(({ e, x }) => `<tr><td><input type="checkbox" data-be="${e.id}" ${x ? "disabled" : off.has(e.id) ? "" : "checked"}></td><td>${esc(e.name)}</td><td>${esc(e.jobTitle)}</td><td>${x ? pill(x, "bad") : leaveOn(e.id, dt.value)?.type === TYPES.carer?.n ? pill("معيّن متفرّغ — مشمول", "ok") : pill("مشمول", "ok")}</td></tr>`), "لا يوجد موظفون")}</div>`;
        $$("[data-be]", el).forEach(c => c.onchange = () => { c.checked ? off.delete(c.dataset.be) : off.add(c.dataset.be); draw(); }); };
      sc.onchange = () => { T.clear(); drawT(); draw(); }; gn.onchange = () => { drawT(); draw(); }; dt.onchange = draw; $('[name="subtype"]', el).onchange = draw; $('[name="months"]', el).oninput = draw; $("#btq", el).oninput = drawT; el._bt = list; drawT(); draw();
    },
    onOk: async el => { const v = formVals(el); if (!v.date) throw new Error("حدد تاريخ الكتاب"); if (!v.number) throw new Error("أدخل رقم الكتاب");
      const inc = el._bt().filter(r => !r.x && !off.has(r.e.id)); if (!inc.length) throw new Error("لا يوجد موظف مشمول");
      const g = "bt" + Date.now().toString(36);
      await saveBulk("documents", inc.map(({ e }) => ({ empId: e.id, kind: "كتاب شكر", subtype: v.subtype, number: v.number, date: v.date, subject: v.subject, months: Number(v.months) || 0, groupId: g })));
      toast(`تم حفظ كتاب الشكر لـ ${inc.length} موظف`); render(); }
  });
}

/* ---------- التقارير ---------- */
function pgReports(v) {
  const tab = curTab("rp", "ov"); const act = activeEmps(); const t = today(); let body = "";
  if (tab === "ov") {
    const ages = [["أقل من 30", 0, 30], ["30–39", 30, 40], ["40–49", 40, 50], ["50–59", 50, 60], ["60 فأكثر", 60, 200]].map(([l, a, b], i) => ({ label: l, value: act.filter(e => { const g = e.birthDate ? daysBetween(e.birthDate, t) / 365.25 : -1; return g >= a && g < b; }).length, color: PALETTE[i] }));
    const svc = [["أقل من 5", 0, 5], ["5–9", 5, 10], ["10–14", 10, 15], ["15–19", 15, 20], ["20 فأكثر", 20, 99]].map(([l, a, b]) => ({ label: l, value: act.filter(e => { const g = e.hireDate ? daysBetween(e.hireDate, t) / 365.25 : -1; return g >= a && g < b; }).length }));
    const grades = Array.from({ length: 10 }, (_, i) => ({ label: "الدرجة " + (i + 1), value: act.filter(e => Number(e.grade) === i + 1).length })).filter(x => x.value);
    body = `<div class="grid g3"><div class="card"><h3>حسب الجنس</h3>${donut(countBy(act, e => e.gender).map(x => ({ ...x, color: x.label === "أنثى" ? "#d35f8d" : "#2f6db5" })))}</div>
     <div class="card"><h3>حسب نوع التعيين</h3>${donut(countBy(act, e => e.employmentType))}</div>
     <div class="card"><h3>حسب الحالة الوظيفية (الكل)</h3>${donut(countBy(S.d.employees, e => e.status || "مستمر"))}</div></div>
     <div class="grid g2"><div class="card"><h3>الفئات العمرية</h3>${barChart(ages)}</div><div class="card"><h3>سنوات الخدمة</h3>${barChart(svc, { color: "#b5832a" })}</div></div>
     <div class="grid g2"><div class="card"><h3>حسب الفئة الوظيفية</h3>${hbars(countBy(act, e => e.category))}</div><div class="card"><h3>توزيع موظفي الملاك على الدرجات</h3>${barChart(grades, { color: "#2f6db5" })}</div></div>`;
  } else if (tab === "att") {
    const wd = []; let d = t; while (wd.length < 20) { if (isWorkday(d)) wd.unshift(d); d = addDays(d, -1); }
    const daily = wd.map(x => { const p = act.filter(e => ["حاضر", "متأخر"].includes(attOn(e.id, x)?.status)).length; const late = act.filter(e => attOn(e.id, x)?.status === "متأخر").length; return { x, p, late, abs: act.filter(e => attOn(e.id, x)?.status === "غائب").length }; });
    const ym = t.slice(0, 7); const ms = act.map(e => ({ e, s: monthStats(e, ym) }));
    const byDept = S.d.departments.map(dp => { const r = ms.filter(x => x.e.deptId === dp.id); const P = r.reduce((s, x) => s + x.s.p, 0), B = r.reduce((s, x) => s + x.s.wd - x.s.lv - x.s.duty, 0); return { label: dp.name, value: B ? Math.round(P / B * 100) : 0 }; }).filter(x => x.value).sort((a, b) => b.value - a.value);
    body = `<div class="card"><h3>عدد الحاضرين يومياً — آخر 20 يوم دوام</h3>${barChart(daily.map(o => ({ label: o.x.slice(8) + "/" + o.x.slice(5, 7), value: o.p })))}</div>
    <div class="grid g2"><div class="card"><h3>حالات التأخير اليومية</h3>${barChart(daily.map(o => ({ label: o.x.slice(8), value: o.late })), { color: "#b7791f", h: 180 })}</div><div class="card"><h3>حالات الغياب اليومية</h3>${barChart(daily.map(o => ({ label: o.x.slice(8), value: o.abs })), { color: "#c0392b", h: 180 })}</div></div>
    <div class="grid g2"><div class="card"><h3>نسبة الالتزام حسب القسم — ${MONTHS[+ym.slice(5) - 1]}</h3>${hbars(byDept, { fmtV: v => v + "%", max: 100 })}</div>
    <div class="card"><h3>الأكثر تأخيراً هذا الشهر (بالدقائق)</h3>${hbars(ms.filter(x => x.s.lateMin).sort((a, b) => b.s.lateMin - a.s.lateMin).slice(0, 8).map(x => ({ label: x.e.name.split(" ")[0] + " " + x.e.name.split(" ").slice(-1)[0], value: x.s.lateMin })), { color: "#b7791f" })}</div></div>`;
  } else if (tab === "lv") {
    body = reportLeaves();
  } else {
    const ym = S.sub.exM || t.slice(0, 7);
    const tile = (k, ic, t, h) => `<button class="ex-tile" data-x="${k}"><span class="ex-ic">${ic}</span><b>${t}</b><span class="small muted">${h}</span><span class="ex-dl">⬇ تنزيل</span></button>`;
    body = `<div class="card"><h3>تصدير البيانات إلى Excel</h3><p class="hint" style="margin-top:0">اختر الملف المطلوب، فيُنزَّل ويفتح مباشرة في Excel.</p>
    <div class="ex-sec">الموظفون</div><div class="ex-grid ex-one">${tile("emp", "👥", "سجل الموظفين", "كل بيانات الملفات")}</div>
    <div class="ex-sec">الإجازات</div><div class="ex-grid">${tile("lv", "🗓️", "سجل الإجازات", "كل الإجازات المسجّلة")}${tile("bal", "📊", "أرصدة الإجازات", "رصيد كل موظف الآن")}</div>
    <div class="ex-sec">العلاوات والكتب</div><div class="ex-grid">${tile("pr", "📈", "العلاوات والترقيات", "السجل الكامل")}${tile("doc", "📑", "الكتب والعقوبات", "الشكر والعقوبات والأوامر")}</div>
    <div class="ex-sec">الدوام</div><div class="ex-grid"><div class="ex-tile ex-m"><span class="ex-ic">🕘</span><b>سجل الدوام التفصيلي</b><label class="small muted">الشهر</label><input type="month" id="exm" value="${ym}"><button class="btn sm" data-x="att">⬇ تنزيل</button></div></div></div>`;
  }
  v.innerHTML = tabs("rp", [["ov", "نظرة عامة"], ["att", "الدوام"], ["lv", "الإجازات"], ["ex", "التصدير"]]) + body;
  if (tab === "ex") {
    $("#exm").onchange = e => S.sub.exM = e.target.value;
    $$("[data-x]", v).forEach(b => b.onclick = () => {
      const k = b.dataset.x, E = id => emp(id) || {};
      if (k === "emp") csv("سجل الموظفين", ["الرقم الوظيفي", "الاسم", "الجنس", "تاريخ الميلاد", "اسم الأم", "الحالة الزوجية", "الأطفال", "الهاتف", "العنوان", "العنوان الوظيفي", "الوحدة", "الفئة", "التحصيل", "الاختصاص", "نوع التعيين", "تاريخ التعيين", "المباشرة", "انتهاء العقد", "الدرجة", "المرحلة", "آخر علاوة", "آخر ترقية", "الحالة"], S.d.employees.map(e => [e.empNo, e.name, e.gender, e.birthDate, e.motherName, e.marital, e.children, e.phone, e.address, e.jobTitle, deptName(e.deptId), e.category, e.qualification, e.specialty, e.employmentType, e.hireDate, e.centerJoinDate, e.contractEnd, e.grade, e.stage, e.lastAllowanceDate, e.lastPromotionDate, e.status]));
      if (k === "lv") exportLeaves();
      if (k === "bal") csv("أرصدة الإجازات", ["الرقم الوظيفي", "الاسم", "الاعتيادية", "الشهري المتبقي", "المتراكم", "المرضية تام", "المرضية نصف", "الطارئة المتبقية"], activeEmps().map(e => { const b = balances(e); return [e.empNo, e.name, b.regular, b.monthly, b.accum, b.sickFull, b.sickHalf, b.emergencyLeft]; }));
      if (k === "doc") csv("الكتب والعقوبات", ["الرقم الوظيفي", "الاسم", "النوع", "التفصيل", "الرقم", "التاريخ", "الموضوع", "الأشهر"], S.d.documents.map(d => [E(d.empId).empNo, E(d.empId).name, d.kind, d.subtype, d.number, d.date, d.subject, d.months]));
      if (k === "pr") csv("العلاوات والترقيات", ["الرقم الوظيفي", "الاسم", "النوع", "التاريخ", "من درجة", "من مرحلة", "إلى درجة", "إلى مرحلة", "رقم الأمر"], S.d.promotions.map(p => [E(p.empId).empNo, E(p.empId).name, p.kind, p.date, p.fromGrade, p.fromStage, p.toGrade, p.toStage, p.orderNo]));
      if (k === "att") { const m = S.sub.exM || t.slice(0, 7); csv("الدوام " + m, ["التاريخ", "الرقم الوظيفي", "الاسم", "الوحدة", "الحضور", "الانصراف", "الحالة", "دقائق التأخير", "دقائق الخروج المبكر", "المصدر", "ملاحظة"], S.d.attendance.filter(a => a.date.startsWith(m)).sort((a, b) => a.date.localeCompare(b.date)).map(a => [a.date, E(a.empId).empNo, E(a.empId).name, deptName(E(a.empId).deptId), a.in, a.out, a.status, lateMins(a), earlyMins(a), a.source || "يدوي", a.flag || ""])); }
    });
  }
}

/* ---------- الإعدادات ---------- */
async function pgSettings(v) {
  const tab = curTab("st", "gen"); const c = cfg();
  v.innerHTML = tabs("st", [["gen", "الإعدادات العامة"], ["dept", "الشعب والوحدات"], ["cl", "العطل والتعطيل"], ["users", "المستخدمون"], ["bk", "النسخ الاحتياطي"], ...(window.HR ? [] : [["cloud", "تطبيق الموظفين"]]), ["log", "سجل العمليات"]]) + `<div id="sb"><div class="empty">جارٍ التحميل...</div></div>`;
  const b = $("#sb");
  if (tab === "gen") {
    b.innerHTML = `<div class="card"><div class="form">
      <div class="sect">بيانات المركز</div><div class="full"><label>اسم المركز</label><input name="centerName" value="${esc(c.centerName)}"></div><div class="full"><label>الجهة المرتبط بها</label><input name="authority" value="${esc(c.authority)}"></div><div class="full"><label>اسم المركز بالإنكليزية (للكتب الرسمية)</label><input name="centerNameEn" dir="ltr" value="${esc(c.centerNameEn)}"></div><div class="full"><label>الجهة المرتبط بها بالإنكليزية</label><input name="authorityEn" dir="ltr" value="${esc(c.authorityEn)}"></div>
      <div class="sect">الدوام</div><div><label>بداية الدوام الرسمي</label><input type="time" name="workStart" value="${c.workStart}"></div><div><label>نهاية الدوام الرسمي</label><input type="time" name="workEnd" value="${c.workEnd}"></div>
      <div><label>الإدخال اليدوي للدوام خلال (يوم)</label><input type="number" min="1" max="31" name="attManualDays" value="${c.attManualDays || 3}"><div class="hint">ما هو أقدم، وكذلك الواجب بأثر رجعي، يسجّله مدير الموارد البشرية فقط.</div></div>
      <div><label>رقم الأمر للواجب والسماح والتصحيح</label><select name="attOrderReq">${opts([["", "اختياري"], ["1", "إلزامي"]], c.attOrderReq ? "1" : "")}</select></div>
      <div><label>بصمة الانصراف تُقبل من الساعة</label><input type="time" name="outFrom" id="g2" value="${c.outFrom}"><div class="hint">قبلها يُحسب خروجاً مبكراً.</div></div>
      <div><label>ولغاية الساعة</label><input type="time" name="outTo" id="g4" value="${c.outTo}"><div class="hint">بعدها لا تُحتسب البصمة ويُعدّ الموظف «لم يبصم انصرافاً».</div></div>
      <div><label>التأخير يبدأ من الساعة</label><input type="time" name="autoHourlyFrom" id="g1" value="${c.autoHourlyFrom || "08:36"}"><div class="hint">قبلها لا يُحسب تأخير. من هذه الساعة حتى ساعة الاستفسار: تأخير + ساعة زمنية تُخصم من رصيد الاعتيادية.</div></div>
      <div class="full hint" id="gex" style="background:var(--pri-soft);border-radius:8px;padding:6px 10px"></div>
      <div><label>عدد التأخيرات المسموح بها شهرياً</label><input type="number" min="0" max="31" name="lateMaxPerMonth" value="${c.lateMaxPerMonth ?? 4}"><div class="hint">التأخير الذي يليها يُعدّ غياباً (0 = بلا حد).</div></div>
      <div><label>يُوجَّه استفسار لمن يحضر بعد الساعة</label><input type="time" name="inqInAfter" value="${c.inqInAfter || "09:00"}"></div>
      <div><label>مهلة الجواب عن استفسار البصمة (يوم عمل)</label><input type="number" min="0" max="10" name="inqReplyDays" value="${c.inqReplyDays ?? 1}"></div>
      <div class="sect">القوائم</div><div><label>الفئات الوظيفية (كل فئة في سطر)</label><textarea name="catList" rows="6">${esc((c.categories || []).join("\n"))}</textarea><div class="hint">أضف فئة جديدة في سطر جديد. حذف فئة من القائمة لا يمسحها من ملفات الموظفين المسجّلين بها.</div></div>
      <div><label>أنواع التعيين (كل نوع في سطر)</label><textarea name="etList" rows="6">${esc((c.employmentTypes || []).join("\n"))}</textarea></div>
      <div class="sect">العلاوات والترقيات والتقاعد</div><div class="full hint">انتقلت ضوابطها إلى «العلاوات والترقيات» ← «الضوابط»، ويعدّلها مدير الموارد البشرية وموظف العلاوات والترقيات.</div>

      
      </div><div class="toolbar" style="margin:16px 0 0"><button class="btn" id="sg">حفظ الإعدادات</button></div></div>`;
    const gx = () => { const lf = $("#g1").value, of = $("#g2").value, ot = $("#g4").value, iq = $('[name="inqInAfter"]').value;
      const add = (t, m) => { const x = toMin(t) + m; return `${pad(Math.floor(x / 60))}:${pad(((x % 60) + 60) % 60)}`; };
      $("#gex").innerHTML = `الحضور حتى ${add(lf, -1)} ← بلا تأخير · من ${lf} إلى ${iq} ← تأخير + ساعة زمنية · بعد ${iq} ← استفسار · الانصراف قبل ${of} ← خروج مبكر · من ${of} إلى ${ot} ← سليم · بعد ${ot} ← لا تُحتسب البصمة`; };
    ["#g1", "#g2", "#g4"].forEach(k => $(k).addEventListener("input", gx)); $('[name="inqInAfter"]').addEventListener("input", gx); gx();
    $("#sg").onclick = guard(async () => { const vv = formVals(b), ln = t => [...new Set(String(t || "").split(/\n/).map(x => x.trim()).filter(Boolean))];
      vv.categories = ln(vv.catList); vv.employmentTypes = ln(vv.etList); delete vv.catList; delete vv.etList;
      if (!vv.categories.length || !vv.employmentTypes.length) throw new Error("القائمة لا تكون فارغة");
      await save("settings", { ...S.d.settings, ...vv, weekend: [5, 6] }); toast("تم حفظ الإعدادات"); render(); });
  } else if (tab === "dept") {
    const DV = cfg().divisions, empOpts = sel => `<option value="">— لا يوجد —</option>` + activeEmps().slice().sort((a, c) => a.name.localeCompare(c.name, "ar")).map(e => `<option value="${e.id}" ${e.id === sel ? "selected" : ""}>${esc(e.name)} — ${esc(deptName(e.deptId))}</option>`).join("");
    const hn = id => id ? esc(emp(id)?.name || "—") : `<span class="muted">—</span>`;
    const unitRows = L => table(["الوحدة", "مسؤول الوحدة", "عدد الموظفين", ""], L.map(d => `<tr><td><b>${esc(d.name)}</b></td><td>${hn(d.headEmpId)}</td><td>${S.d.employees.filter(e => e.deptId === d.id).length}</td><td><button class="btn sm sec" data-ed="${d.id}">تعديل / نقل</button> <button class="btn sm sec" data-dd="${d.id}">حذف</button></td></tr>`), "لا توجد وحدات");
    const free = S.d.departments.filter(d => !DV.some(x => x.id === d.divId));
    b.innerHTML = `<p class="hint">المسؤول المباشر للموظف هو <b>مسؤول شعبته</b>: يطّلع على إجازات موظفي الشعبة ويوافق عليها من حسابه قبل أن تعتمدها شعبة الموارد البشرية، ويجب أن يكون له حساب «مسؤول شعبة». وإن كانت الوحدة بلا شعبة أو الشعبة بلا مسؤول، فالموافقة لمدير المركز (حساب «مدير المركز»). ومسؤول الشعبة نفسه مسؤوله المباشر مدير المركز. مسؤول الوحدة للعلم فقط ولا علاقة له بالموافقة.</p>
    <div class="toolbar"><span class="grow"></span><button class="btn sec" id="nv">+ شعبة جديدة</button></div>
    ${DV.map(x => { const L = S.d.departments.filter(d => d.divId === x.id); return `<div class="card"><h3>${esc(x.name)}<span class="sp"></span><span class="small muted" style="font-weight:400">مسؤول الشعبة (المسؤول المباشر): ${hn(x.headEmpId)}</span> <button class="btn sm sec" data-ev="${x.id}">تعديل الشعبة</button>${L.length ? "" : ` <button class="btn sm sec" data-dv="${x.id}">حذف الشعبة</button>`} <button class="btn sm" data-nu="${x.id}">+ وحدة</button></h3><div class="tbl-wrap">${unitRows(L)}</div></div>`; }).join("")}
    ${free.length ? `<div class="card" style="border-color:var(--warn)"><h3>وحدات غير مرتبطة بشعبة<span class="sp"></span><button class="btn sm" data-nu="">+ وحدة</button></h3><p class="hint">اضغط «تعديل / نقل» واختر شعبة كل وحدة.</p><div class="tbl-wrap">${unitRows(free)}</div></div>` : ""}`;
    const ed = (d = {}) => modal({ title: d.id ? "تعديل الوحدة" : "وحدة جديدة", size: "sm", body: `<div class="form" style="grid-template-columns:1fr"><div><label>اسم الوحدة</label><input name="name" value="${esc(d.name)}"></div><div><label>الشعبة التابعة لها</label><select name="divId">${opts(DV.map(x => [x.id, x.name]), d.divId, "— بلا شعبة —")}</select></div><div><label>مسؤول الوحدة</label><select name="headEmpId">${empOpts(d.headEmpId)}</select><div class="hint">للعلم فقط؛ لا علاقة له بالموافقة على الإجازات (الموافقة لمسؤول الشعبة، وإلا لمدير المركز).</div></div></div>`, onOk: async el => { const vv = formVals(el); if (!vv.name) throw new Error("أدخل اسم الوحدة"); await save("departments", { ...d, name: vv.name, divId: vv.divId || "", headEmpId: vv.headEmpId || "" }); render(); } });
    const saveDV = async list => { await save("settings", { ...S.d.settings, divisions: list }); render(); };
    const edv = (dv = {}) => modal({ title: dv.id ? "تعديل الشعبة" : "شعبة جديدة", size: "sm", body: `<div class="form" style="grid-template-columns:1fr"><div><label>اسم الشعبة</label><input name="name" value="${esc(dv.name)}"></div><div><label>مسؤول الشعبة (المسؤول المباشر لموظفيها)</label><select name="headEmpId">${empOpts(dv.headEmpId)}</select><div class="hint">أنشئ له حساباً من نوع «مسؤول شعبة» ليوافق على الإجازات من هاتفه.</div></div></div>`, onOk: async el => { const vv = formVals(el); if (!vv.name) throw new Error("أدخل اسم الشعبة"); await saveDV(dv.id ? DV.map(y => y.id === dv.id ? { ...y, name: vv.name, headEmpId: vv.headEmpId || "" } : y) : [...DV, { id: "dv" + uid(), name: vv.name, headEmpId: vv.headEmpId || "" }]); } });
    $("#nv").onclick = () => edv();
    $$("[data-ev]", b).forEach(x => x.onclick = () => edv({ ...DV.find(y => y.id === x.dataset.ev) }));
    $$("[data-dv]", b).forEach(x => x.onclick = () => confirmBox("حذف هذه الشعبة؟ (لا وحدات فيها)", async () => { await saveDV(DV.filter(y => y.id !== x.dataset.dv)); }, "حذف"));
    $$("[data-nu]", b).forEach(x => x.onclick = () => ed({ divId: x.dataset.nu }));
    $$("[data-ed]", b).forEach(x => x.onclick = () => ed({ ...S.d.departments.find(d => d.id === x.dataset.ed) }));
    $$("[data-dd]", b).forEach(x => x.onclick = () => { if (S.d.employees.some(e => e.deptId === x.dataset.dd)) return toast("لا يمكن حذف وحدة فيها موظفون — انقلهم أولاً", true); confirmBox("حذف الوحدة؟", async () => { await del("departments", x.dataset.dd); render(); }, "حذف"); });
  } else if (tab === "cl") {
    const L = [...S.d.closures].sort((a, b) => b.date.localeCompare(a.date));
    b.innerHTML = `<p class="hint">أيام العطل الرسمية والتعطيل الطارئ (ظروف جوية، تعطيل حكومي محلي). يمكن إضافتها مسبقاً أو في اليوم نفسه أو بأثر رجعي — تُستثنى من الدوام والغياب وحساب الإجازات تلقائياً. الجمعة والسبت عطلة ثابتة.</p>
    <div class="toolbar"><span class="grow"></span><button class="btn" id="nc">+ إضافة عطلة / تعطيل</button></div>
    <div class="card" style="padding:0">${table(["التاريخ", "اليوم", "النوع", "السبب", ""], L.map(x => `<tr><td><b>${fmt(x.date)}</b></td><td>${DAYS[parse(x.date).getDay()]}</td><td>${pill(x.kind || "عطلة رسمية", x.kind === "تعطيل طارئ" ? "warn" : "acc")}</td><td class="wrap">${esc(x.reason)}</td><td><button class="btn sm sec" data-dc="${x.id}">حذف</button></td></tr>`), "لا توجد عطل مسجلة")}</div>`;
    $("#nc").onclick = () => modal({
      title: "إضافة عطلة / تعطيل", size: "sm", body: `<div class="form" style="grid-template-columns:1fr"><div><label>من تاريخ</label><input type="date" name="from" value="${today()}"></div><div><label>إلى تاريخ (لعدة أيام)</label><input type="date" name="to" value="${today()}"></div><div><label>النوع</label><select name="kind">${opts(["عطلة رسمية", "تعطيل طارئ"], "عطلة رسمية")}</select></div><div><label>السبب</label><input name="reason" placeholder="مثال: تعطيل الدوام بسبب الأحوال الجوية"></div></div>`,
      onOk: async el => { const vv = formVals(el); if (!vv.reason) throw new Error("أدخل السبب"); if (vv.to < vv.from) throw new Error("تحقق من التواريخ"); const items = []; let d = vv.from; while (d <= vv.to && items.length < 60) { if (!closureOn(d)) items.push({ id: "c-" + d, date: d, kind: vv.kind, reason: vv.reason }); d = addDays(d, 1); } await saveBulk("closures", items); toast(`تمت إضافة ${items.length} يوم`); render(); }
    });
    $$("[data-dc]", b).forEach(x => x.onclick = () => confirmBox("حذف هذا اليوم من العطل؟", async () => { await del("closures", x.dataset.dc); render(); }, "حذف"));
  } else if (tab === "users") {
    const U = await api("GET", "/api/users");
    b.innerHTML = `<div class="toolbar"><p class="hint grow" style="margin:0">لكل موظف في الشعبة حساب ولوحة خاصة حسب عمله (الإجازات، البصمة، العلاوات، الكتب...). حسابات الموظفين للخدمة الذاتية تُنشأ دفعة واحدة بزر «إنشاء حسابات للموظفين»، أو لكل موظف من ملفه (زر «حساب الدخول»).</p><input type="search" id="uq" placeholder="بحث باسم المستخدم أو الاسم أو الصلاحية…" value="${esc(S.sub.uq || "")}" style="min-width:220px"><span class="small muted" id="uqc"></span><button class="btn sec" id="ba">إنشاء حسابات للموظفين</button><button class="btn" id="nu">+ مستخدم للشعبة</button></div>
    <div class="card" style="padding:0">${table(["المستخدم", "الاسم", "الصلاحية / اللوحة", "الحالة", ""], U.map(u => `<tr><td><b>${esc(u.username)}</b></td><td>${esc(u.name)}${u.empId ? `<div class="small muted">مرتبط بملف: ${esc(emp(u.empId)?.name || "موظف")}</div>` : u.role !== "employee" && u.role !== "head" ? `<div class="small" style="color:var(--warn,#b7791f)">غير مرتبط بملف موظف</div>` : ""}</td><td>${pill(roleLabel(u), u.role === "admin" ? "acc" : u.role === "hr" ? "info" : "")}</td><td>${u.active ? pill("فعّال", "ok") : pill("موقوف", "bad")}</td>
    <td class="wrap" style="min-width:300px">${u.id !== S.me.id ? `<button class="btn sm" data-pr="${u.id}">الصلاحيات</button> ` : ""}<button class="btn sm sec" data-ln="${u.id}">ملف الموظف</button> <button class="btn sm sec" data-pw="${u.id}">كلمة مرور جديدة</button> ${u.id !== S.me.id ? `<button class="btn sm sec" data-ac="${u.id}" data-v="${u.active ? 0 : 1}">${u.active ? "إيقاف" : "تفعيل"}</button> <button class="btn sm sec" data-du="${u.id}">حذف</button>` : ""}</td></tr>`))}</div>`;
    const roleSel = (r) => `<div><label>نوع الحساب</label><select name="role" id="rs">${opts([["hr", "موظف في شعبة الموارد البشرية"], ["admin", "مدير الموارد البشرية"], ["head", "مسؤول شعبة (المسؤول المباشر: يطّلع على إجازات شعبته ويوافق عليها)"], ["manager", "مدير المركز (اطلاع)"], ["employee", "موظف (خدمة ذاتية)"]], r)}</select></div>`;
    const empSel = cur => `<div class="full"><label>ملف الموظف المرتبط بالحساب</label><select name="empId">${opts(S.d.employees.filter(e => e.id === cur || !U.some(y => y.empId === e.id)).sort((x, y) => (x.name || "").localeCompare(y.name || "", "ar")).map(e => [e.id, `${e.name}${e.empNo ? " (" + e.empNo + ")" : ""}`]), cur, "— غير مرتبط —")}</select><div class="hint">بالربط تظهر لصاحب الحساب صفحات «ملفي» و«إجازاتي» و«دوامي» (درجته وعلاواته وترفيعه وإجازاته وبصمته).</div></div>`;
    $$("[data-ln]", b).forEach(x => x.onclick = () => { const u = U.find(y => y.id === x.dataset.ln), guess = u.empId || S.d.employees.find(e => (e.name || "").trim() === (u.name || "").trim() && !U.some(y => y.empId === e.id))?.id || ""; modal({ title: "ملف الموظف: " + esc(u.name || u.username), size: "sm", body: `<div class="form" style="grid-template-columns:1fr">${empSel(guess)}</div>`,
      onOk: async el => { const v = $("[name=empId]", el).value; await api("PUT", "/api/users/" + u.id, { empId: v }); if (u.id === S.me.id) S.me.empId = v || null; toast(v ? "تم ربط الحساب بملف الموظف" : "تم إلغاء الربط"); render(); } }); });
    const togglePerms = el => { const f = () => $("#pb", el).classList.toggle("hide", $("#rs", el).value !== "hr"); $("#rs", el).onchange = f; f(); bindPerms(el); };
    $("#ba").onclick = () => bulkAccounts(U);
    const uf = () => { const nz = x => String(x || "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase(), w = nz(($("#uq").value || "").trim()).split(/\s+/).filter(Boolean), R = $$("#sb tbody > tr", b); let n = 0;
      R.forEach(tr => { const ok = w.every(x => nz(tr.textContent).includes(x)); tr.style.display = ok ? "" : "none"; if (ok) n++; }); $("#uqc").textContent = w.length ? `${n} من ${R.length}` : `${R.length} حساب`; };
    $("#uq").oninput = () => { S.sub.uq = $("#uq").value; uf(); }; uf();
    $("#nu").onclick = () => modal({ title: "مستخدم جديد", body: `<div class="form"><div><label>الاسم</label><input name="name"></div><div><label>اسم المستخدم</label><input name="username"></div><div><label>كلمة المرور الأولية</label><input name="password" value="${Math.floor(100000 + Math.random() * 900000)}"></div>${roleSel("hr")}${empSel("")}<div class="full form" id="pb" style="padding:0">${permsBlock([])}</div></div>`,
      onMount: togglePerms, onOk: async el => { const vv = formVals(el); vv.perms = readPerms(el); if (vv.role === "hr" && !vv.perms.length) throw new Error("حدد قسماً واحداً على الأقل"); await api("POST", "/api/users", vv); toast("تم إنشاء المستخدم"); render(); } });
    $$("[data-pr]", b).forEach(x => x.onclick = () => { const u = U.find(y => y.id === x.dataset.pr); modal({ title: "صلاحيات: " + esc(u.name || u.username), body: `<div class="form">${roleSel(u.role)}<div class="full form" id="pb" style="padding:0">${permsBlock(u.role === "hr" ? u.perms : [])}</div></div>`,
      onMount: togglePerms, onOk: async el => { const role = $("#rs", el).value, perms = readPerms(el); if (role === "hr" && !perms.length) throw new Error("حدد قسماً واحداً على الأقل"); await api("PUT", "/api/users/" + u.id, { role, perms }); toast("تم حفظ الصلاحيات"); render(); } }); });
    $$("[data-ac]", b).forEach(x => x.onclick = guard(async () => { await api("PUT", "/api/users/" + x.dataset.ac, { active: x.dataset.v === "1" }); render(); }));
    $$("[data-pw]", b).forEach(x => x.onclick = () => modal({ title: "تعيين كلمة مرور جديدة", size: "sm", body: `<label class="small"><b>كلمة المرور الجديدة</b></label><input name="password" value="${Math.floor(100000 + Math.random() * 900000)}"><p class="hint">سيُطلب من المستخدم تغييرها عند الدخول.</p>`, onOk: async el => { await api("PUT", "/api/users/" + x.dataset.pw, formVals(el)); toast("تم التعيين"); } }));
    $$("[data-du]", b).forEach(x => x.onclick = () => confirmBox("حذف المستخدم؟", async () => { await api("DELETE", "/api/users/" + x.dataset.du); render(); }, "حذف"));
  } else if (tab === "cloud") {   // دوامي الهجين: الربط مع تطبيق الموظفين على الإنترنت (في حاسوب المركز فقط)
    const c = await api("GET", "/api/cloud"), ago = s => { const m = Math.round((Date.now() / 1000 - s) / 60); return !s ? "لم تتم بعد" : m < 1 ? "قبل أقل من دقيقة" : m < 60 ? `قبل ${m} دقيقة` : `قبل ${Math.round(m / 60)} ساعة`; };
    const st = !c.on ? pill("غير مفعّل", "") : c.ok === false ? pill("متوقف", "bad") : c.ok ? pill("متصل", "ok") : pill("جارٍ الاتصال…", "warn");
    const stale = c.on && c.last && Date.now() / 1000 - c.last > 900;
    b.innerHTML = `<p class="hint" style="margin-top:0">حاسوب المركز هو الأصل. يُرسل منه إلى تطبيق الموظفين على الإنترنت ملخص كل موظف (رصيده وإجازاته وإشعاراته)، ويسحب طلباتهم ويعالجها هنا بالضوابط نفسها. الطلبات المقدّمة والحاسوب مطفأ تُحفظ وتُعالج عند تشغيله. <b>الأرشيف وصوره، وسجلا الصادر والوارد، وتاريخ الميلاد والهاتف والعنوان والبطاقة الوطنية واسم الأم والحالة الزوجية وعدد الأطفال والملاحظات، لا تُرسل إلى الإنترنت.</b> ومسؤول الشعبة يرى عن موظفيه الاسم والعنوان الوظيفي وإجازاتهم فقط، والزميل يرى أن زميله مجاز دون نوع إجازته.</p>
    ${stale || c.ok === false ? `<div class="lmsg err">✖ المزامنة متوقفة${c.err ? ": " + esc(c.err) : ""}. تأكد من اتصال الحاسوب بالإنترنت.</div>` : ""}
    <div class="kpis">${kpi("الحالة", st, c.on ? "آخر مزامنة: " + ago(c.last) : "فعّله لتعمل طلبات الموظفين من هواتفهم في أي وقت", "var(--pri)")}${c.on ? kpi("حسابات الإنترنت", c.accounts, c.pending ? `${c.pending} بانتظار الإنشاء` : "مرتبطة بحسابات هذا النظام", "var(--info)") + kpi("طلبات بعد الدوام منذ التشغيل", c.nightOk + c.nightBad, `${c.nightOk} قُبلت · ${c.nightBad} رُفضت`, "var(--acc)") : ""}</div>
    <div class="toolbar" style="margin-top:10px">${!c.on ? `<button class="btn" id="cs">تفعيل الربط</button>` : `<button class="btn" id="cn">مزامنة الآن</button><button class="btn sec" id="cm">إنشاء حسابات الإنترنت الناقصة</button><button class="btn sec" id="cp">حذف بيانات نسخة الإنترنت القديمة</button><button class="btn sec" id="co">إيقاف الربط</button>`}</div>
    <p class="hint">الحساب الجديد الذي يُنشأ هنا (أو كلمة المرور الجديدة) يُنشأ على الإنترنت بالكلمة نفسها تلقائياً. اسم الدخول في التطبيق هو اسم المستخدم نفسه.</p>`;
    const again = () => setTimeout(render, 1500);
    $("#cs") && ($("#cs").onclick = () => modal({ title: "تفعيل الربط مع تطبيق الموظفين", size: "sm",
      body: `<p style="margin-top:0">أدخل حساب <b>مدير النظام في نسخة الإنترنت</b> مرة واحدة. يُنشأ به حساب خاص بالمزامنة، ولا تُحفظ كلمة مروره.</p><p class="hint">قبل التفعيل يجب نشر قواعد Firestore الجديدة. بعده تتوقف نسخة الإنترنت الكاملة، ويصبح هذا الحاسوب هو الأصل.</p><div class="form" style="grid-template-columns:1fr"><div><label>اسم المستخدم</label><input name="username" value="admin" dir="ltr"></div><div><label>كلمة المرور</label><input name="password" type="password" dir="ltr"></div></div>`,
      ok: "تفعيل", onOk: async el => { const r = await api("POST", "/api/cloud/setup", formVals(el)); toast(`تم التفعيل. رُبط ${r.linked} حساب موجود.`); again(); } }));
    $("#cn") && ($("#cn").onclick = guard(async () => { await api("POST", "/api/cloud/now"); toast("بدأت المزامنة"); again(); }));
    $("#co") && ($("#co").onclick = () => confirmBox("إيقاف الربط؟ لن تُعالج طلبات الموظفين من هواتفهم حتى تشغّله مجدداً.", async () => { await api("POST", "/api/cloud/off"); render(); }, "إيقاف"));
    $("#cp") && ($("#cp").onclick = () => modal({ title: "حذف بيانات نسخة الإنترنت القديمة", size: "sm",
      body: `<p style="margin-top:0">يحذف من Firebase ما أُدخل سابقاً في نسخة الإنترنت الكاملة: سجل التغييرات، ونسخ القاعدة، وملفات الأرشيف، وبيانات الحسابات غير المرتبطة. لا يمس بيانات هذا الحاسوب ولا تطبيق الموظفين.</p><p class="hint">لا يمكن التراجع. خذ نسخة احتياطية من نسخة الإنترنت قبله إن كنت تحتاج شيئاً منها.</p><div class="form" style="grid-template-columns:1fr"><div><label>حساب مدير النظام في نسخة الإنترنت</label><input name="username" value="admin" dir="ltr"></div><div><label>كلمة المرور</label><input name="password" type="password" dir="ltr"></div></div>`,
      ok: "حذف نهائي", onOk: async el => { const r = await api("POST", "/api/cloud/purge", formVals(el)); const n = r.n; toast(`حُذف: ${n.hr_log} سجل تغيير، ${n.hr_snap} جزء من نسخ القاعدة، ${n.hr_files} ملف أرشيف، ${n.hr_pub} بيانات حساب قديم`); render(); } }));
    $("#cm") && ($("#cm").onclick = guard(async () => { const r = await api("POST", "/api/cloud/missing");
      if (!r.made.length) return toast("لكل المستخدمين حسابات على الإنترنت");
      const done = r.made.map(x => ({ e: { name: x.name || x.username, empNo: x.username }, un: x.username, pw: x.password }));
      modal({ title: `أُنشئ ${done.length} حساب`, body: `<p style="margin-top:0"><b>احفظ كلمات المرور الآن</b>؛ لن تظهر مرة أخرى. هذه كلمات مرور التطبيق على الإنترنت فقط (كلمة مرور النظام هنا لا تتغير)، ويُطلب تغييرها أول دخول.${r.left ? ` بقي ${r.left} حساب: أعد الضغط بعد ساعة (حد Firebase).` : ""}</p><div class="toolbar"><button class="btn" id="cmp">طباعة بطاقات الدخول</button></div>${table(["الاسم", "اسم المستخدم", "كلمة المرور"], done.map(d => `<tr><td>${esc(d.e.name)}</td><td dir="ltr" style="text-align:right">${esc(d.un)}</td><td dir="ltr" style="text-align:right"><b>${esc(d.pw)}</b></td></tr>`))}`,
        onMount: el => { $("#cmp", el).onclick = () => bkCards(done); } }); render(); }));
  } else if (tab === "bk") {
    const B = await api("GET", "/api/backups"); const demo = Object.values(S.d).some(a => Array.isArray(a) && a.some(x => x.demo));
    b.innerHTML = `<div class="card"><h3>النسخ الاحتياطي</h3><p>البيانات محفوظة على الإنترنت (Firebase) وتتزامن بين كل الأجهزة. يُنصح بتنزيل نسخة احتياطية إلى هذا الجهاز دورياً (أسبوعياً مثلاً) وحفظها على فلاش أو قرص خارجي.</p>
    <div class="toolbar"><button class="btn" id="bn">تنزيل نسخة احتياطية إلى هذا الجهاز</button></div>
    <p class="hint">الملف المنزَّل (hr-….db) هو نفس قاعدة بيانات النظام المحلي: يمكن تشغيله على حاسوب المركز بنسخه إلى <code>data/hr.db</code>. ملفات الأرشيف الممسوحة لا تدخل في هذه النسخة.</p>
    ${table(["الملف", "الحجم"], B.slice(0, 15).map(f => `<tr><td dir="ltr" style="text-align:right">${esc(f.name)}</td><td>${(f.size / 1024).toFixed(0)} KB</td></tr>`), "لا توجد نسخ بعد")}</div>
    ${demo ? `<div class="card" style="border-color:#f0c8c2"><h3>البيانات التجريبية</h3><p>النظام يحتوي حالياً على بيانات تجريبية للعرض. احذفها قبل إدخال بيانات الموظفين الحقيقية (تبقى الأقسام والإعدادات).</p><button class="btn bad" id="dc">حذف البيانات التجريبية</button></div>` : ""}
    <div class="card" style="border-color:#f0c8c2"><h3>تصفير النظام</h3><p>لبدء العمل الفعلي بعد التجربة: يحذف كل الموظفين وسجلاتهم وكل الحسابات عدا مدير النظام، وتبقى الضوابط والأقسام والعطل وجهات المخاطبة والمواعيد الدورية.</p><button class="btn bad" id="rst">تصفير النظام</button></div>`;
    $("#bn").onclick = guard(async () => { const r = await api("POST", "/api/backup/now"); toast("تم تنزيل " + r.name); });
    $("#rst").onclick = () => modal({
      title: "تصفير النظام", size: "sm",
      body: `<p style="margin-top:0">يُحذف نهائياً: كل الموظفين، والإجازات، والدوام، والعلاوات والترقيات، والكتب، والصادر والوارد، والأرشيف، والإشعارات، وسجل العمليات، وكل الحسابات عدا حساب مدير النظام.</p>
        <p>يبقى: الضوابط والإعدادات، والأقسام والشعب، والعطل، وجهات المخاطبة، والمواعيد الدورية.</p>
        <p class="hint">تُحفظ نسخة احتياطية تلقائياً قبل الحذف.</p>
        <label class="small"><b>للتأكيد اكتب كلمة: تصفير</b></label><input name="confirm" autocomplete="off">`,
      ok: "تصفير النظام",
      onOk: async el => {
        const c = formVals(el).confirm;
        if (c !== "تصفير") throw new Error("اكتب كلمة «تصفير» كما هي للتأكيد.");
        await api("POST", "/api/backup/now");
        const r = await api("POST", "/api/system/reset", { confirm: c });
        toast(`صُفّر النظام: حُذف ${r.deleted} سجل و${r.users} حساب`);
        setTimeout(() => location.reload(), 1200);
      },
    });
    $("#dc") && ($("#dc").onclick = () => confirmBox("سيتم حذف كل الموظفين والسجلات التجريبية. هل أنت متأكد؟", async () => { const r = await api("POST", "/api/demo/clear"); await load(); toast(`تم حذف ${r.deleted} سجل`); render(); }, "حذف"));
  } else {
    const A = await api("GET", "/api/audit");
    b.innerHTML = `<div class="card" style="padding:0">${table(["الوقت", "المستخدم", "العملية", "التفاصيل"], A.map(a => `<tr><td dir="ltr" style="text-align:right">${esc(a.at)}</td><td>${esc(a.user)}</td><td>${esc(a.action)}</td><td class="wrap">${esc(a.detail)}</td></tr>`))}</div>`;
  }
}

/* ---------- الخدمة الذاتية للموظف ---------- */
function pgMyHome(v) {
  const e = emp(S.me.empId); if (!e) { v.innerHTML = `<div class="empty">حسابك غير مرتبط بملف موظف. راجع الموارد البشرية.</div>`; return; }
  const d = dues(e), t = today(); const a = attOn(e.id, t);
  const mine = S.d.leaves.filter(l => l.empId === e.id).sort((x, y) => y.from.localeCompare(x.from)).slice(0, 5);
  v.innerHTML = `<div class="card">${person(e)}</div>
  <div class="kpis">${kpi("دوام اليوم", !isWorkday(t) ? "عطلة" : leaveOn(e.id, t) ? "مجاز" : a ? a.status : "لم يُسجَّل", a?.in ? `${a.in} – ${a.out || "…"}` : "", "var(--pri)")}
  ${e.grade ? kpi("الدرجة / المرحلة", `${e.grade} / ${e.stage || "—"}`, "", "var(--info)") : ""}${payKpi(e)}${d.allow ? kpi(allowLbl(d), allowVal(d), allowOv(d) ? allowOvPill(allowOv(d)) : "تقديري", "var(--acc)") : ""}${d.promo ? kpi(dueLbl(d.promo, "الترقية"), fmt(d.promo), titleFor(e, Number(e.grade) - 1) ? "تقديري · إلى «" + esc(titleFor(e, Number(e.grade) - 1)) + "»" : "تقديري", "var(--acc)") : ""}</div>
  ${S.me.role === "head" ? supCard() : ""}${myInquiriesCard(e)}<div class="kpis">${leaveCards(e)}</div>
  <div class="card"><h3>آخر طلبات الإجازة<span class="sp"></span><button class="btn sm" id="nl">+ طلب إجازة</button></h3>${leaveTable(mine, false)}</div>
  <div class="card"><h3>سجل العلاوات والترقيات</h3>${d.retire ? `<p class="hint">الإحالة على التقاعد: ${fmt(d.retire)} (بعمر ${cfg().retirementAge} سنة)</p>` : ""}${promoTable(S.d.promotions.filter(x => x.empId === e.id).sort((a, b) => b.date.localeCompare(a.date)), false)}</div>
  <div class="card"><h3>كتب الشكر والأوامر</h3>${docTable(S.d.documents.filter(x => x.empId === e.id).sort((a, b) => b.date.localeCompare(a.date)), false)}</div>`;
  $("#nl").onclick = () => editLeave({ self: true }); bindLeaveRows(v);
}
function pgMyAtt(v) { const e = emp(S.me.empId); v.innerHTML = e ? myInquiriesCard(e) + dutyCard(e, false) + exemptCard(e, false) + attEmpView(e) : `<div class="empty">حسابك غير مرتبط بملف موظف.</div>`; }

/* ================== التشغيل ================== */
document.addEventListener("DOMContentLoaded", async () => {
  await HR.ready;
  try { const r = await api("GET", "/api/me"); S.me = r.user; if (S.me) await load(); } catch (e) { S.me = null; }
  render();
  if (S.me?.mustChange) changePassword(true);
  liveSync();
});

/* ===== تحديث لحظي بين الأدوار: يفحص «بصمة التغيير» كل 8 ثوانٍ ويحدّث الشاشة عند تغيّر أي بيانات من مستخدم آخر ===== */
const liveRebase = () => { api("GET", "/api/stamp").then(r => { LIVE.stamp = r.stamp; }).catch(() => { }); };
function liveSync() {
  setInterval(async () => {
    if (!S.me || LIVE.busy) return;
    if (document.hidden && Date.now() - (LIVE.hAt || 0) < 30000) return;   // في الخلفية: كل 30 ثانية لتصل الإشعارات
    if (document.hidden) LIVE.hAt = Date.now();
    LIVE.busy = true;
    try {
      const { stamp } = await api("GET", "/api/stamp");
      if (LIVE.stamp === null) { LIVE.stamp = stamp; return; }   // (احتياط: عادةً تُضبط البصمة داخل load)
      if (stamp === LIVE.stamp) return;
      // لا نقاطع مستخدمًا يكتب أو نافذة مفتوحة؛ نؤجّل التحديث للدورة التالية
      const ae = document.activeElement, busyUI = $(".modal-bg") || (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.id !== "q");
      if (busyUI && !document.hidden) return;
      const before = new Set(notifs().map(n => n.id));
      await load(); LIVE.stamp = stamp;
      if (busyUI) { LIVE.dirty = true; bellSync(); return; }
      render();
      const nw = notifs().filter(n => !n.read && !before.has(n.id));
      if (!document.hidden) toast(nw.length ? "🔔 " + nw[0].title : "تم تحديث البيانات تلقائيًا");
    } catch (e) { /* انقطاع مؤقت */ } finally { LIVE.busy = false; }
  }, 8000);
}

// تسميات خلايا الجداول (تُستعمل لعرض الصفوف كبطاقات على الهاتف)
(function () {
  let q = 0;
  function label() {
    q = 0;
    document.querySelectorAll(".tbl-wrap table").forEach(t => {
      const hs = [...t.querySelectorAll("thead th")].map(h => h.textContent.trim());
      if (!hs.length) return;
      t.querySelectorAll("tbody tr").forEach(r => {
        if (r.dataset.lb) return; r.dataset.lb = 1;
        [...r.children].forEach((c, i) => { if (!c.hasAttribute("data-label")) c.setAttribute("data-label", hs[i] || ""); });
      });
    });
  }
  new MutationObserver(() => { if (!q) q = requestAnimationFrame(label); }).observe(document.body, { childList: true, subtree: true });
  label();
})();

// اقتراح العناوين الوظيفية من الجدول عند الكتابة في أي حقل «العنوان الوظيفي»
document.addEventListener("focusin", ev => { const i = ev.target; if (i?.name !== "jobTitle" || typeof JOB_TITLES === "undefined") return;
  if (!document.getElementById("jtl")) { const d = document.createElement("datalist"); d.id = "jtl"; d.innerHTML = JOB_TITLES.map(t => `<option value="${esc(t)}">`).join(""); document.body.appendChild(d); }
  i.setAttribute("list", "jtl"); i.setAttribute("autocomplete", "off"); });

// أزرار عامة تعمل في أي صفحة
document.addEventListener("click", ev => { const b = ev.target.closest && ev.target.closest("[data-do]"); if (!b) return;
  ({ newdoc: () => editDoc(b.dataset.emp ? { empId: b.dataset.emp } : {}), bulkthanks: () => bulkThanks(), bulkgrant: () => bulkGrant(S.sub.prK === "promo" ? "promo" : "allow") })[b.dataset.do]?.(); });
// نافذة الموظف السريعة: خلاصته وأزرار قسمك، بلا انتقال إلى ملفه
document.addEventListener("click", ev => { const q = ev.target.closest && ev.target.closest("[data-q]"); if (!q || ev.target.closest("button,a,[data-pay]")) return; quickEmp(q.dataset.q, q.dataset.qc); });
function quickEmp(id, ctx) {
  const e = emp(id); if (!e) return; const LVc = ctx === "lv" && can("leaves"), d = dues(e), P = can("promotions") && !LVc, nt = titleFor(e, Number(e.grade) - 1);
  document.querySelectorAll(".sheet-bg").forEach(x => x.remove());
  const bt = [];
  if (LVc) bt.push(`<button class="btn" data-sq="lvnew">+ تسجيل إجازة</button>`, `<button class="btn sec" data-sq="lvsick">+ حالة مرضية</button>`);
  if (P && e.grade && !d.maxStage) bt.push(`<button class="btn acc" data-sq="allow">منح علاوة</button>`);
  if (P && Number(e.grade) > 1 && !d.ceil && !d.trainee) bt.push(`<button class="btn" data-sq="promo">ترقية</button>`);
  if (P && d.trainee) bt.push(`<button class="btn" data-sq="confirm">تثبيت</button>`);
  if (P) bt.push(`<button class="btn sec" data-sq="adj">تعديل راتب</button>`);
  if (canDocs() && !LVc) bt.push(`<button class="btn sec" data-sq="doc">+ كتاب / أمر</button>`);
  if (canEditEmp()) bt.push(`<button class="btn sec" data-sq="edit">تعديل البيانات</button>`);
  const el = document.createElement("div"); el.className = "sheet-bg";
  el.innerHTML = `<div class="sheet"><div class="grip"></div>${person(e, e.jobTitle || "")}
    <div class="kpis" style="grid-template-columns:1fr 1fr;margin:14px 0 0">${LVc ? (() => { const B = balances(e), si = sickInfo(e), lo = leaveOn(e.id, today());
      return kpi("رصيد الاعتيادية", num(B.regular) + " يوم", `الشهري ${num(B.monthly)} · المتراكم ${num(B.accum)}`, B.regular < 5 ? "var(--bad)" : "var(--ok)") + kpi("المتاح لحالة مرضية", `${num(si.nowF)} تام`, `و${num(si.nowH)} نصف${si.open ? " · حالة مفتوحة" : ""}`, "var(--info)") +
        (() => { const t = today(), at = attOn(e.id, t), du = dutiesOn(e.id, t)[0];
          const [v, s, c] = lo ? ["مجاز", esc(tn(lo)) + " حتى " + fmt(lo.to), "var(--acc)"] : at ? [esc(at.status || "مسجّل"), [at.in && "حضور " + at.in, at.out && "انصراف " + at.out].filter(Boolean).join(" · ") || "من سجل الدوام", at.status === "غائب" ? "var(--bad)" : at.status === "متأخر" ? "var(--warn)" : "var(--ok)"]
            : du ? ["واجب رسمي", esc(du.place || du.reason || ""), "var(--info)"] : !isWorkday(t) ? ["عطلة", "", "var(--mut)"] : ["لم يُسجَّل بعد", "لا بصمة ولا إجازة لليوم", "var(--mut)"];
          return kpi("حالته اليوم", v, s, c); })() + kpi("الطارئة المتبقية", num(B.emergencyLeft), "هذه السنة", "var(--mut)"); })() : `${e.grade ? kpi("الدرجة / المرحلة", `${e.grade} / ${e.stage || "—"}`, "اسمي " + money(salaryOf(e.grade, e.stage)), "var(--info)") : kpi("الوحدة", esc(deptName(e.deptId) || "—"), esc(e.employmentType || ""), "var(--info)")}${payKpi(e) || kpi("الرقم الوظيفي", esc(e.empNo || "—"), "", "var(--pri)")}
    ${e.grade ? kpi(allowLbl(d), allowVal(d), allowOv(d) ? allowOvPill(allowOv(d)) : d.allowCredit ? `قِدَم ${d.allowCredit} شهر` : "", "var(--acc)") : ""}${e.grade ? kpi(dueLbl(d.promo, "الترقية"), d.promo ? fmt(d.promo) : d.ceil ? "يسكن عند الدرجة " + d.ceil : "—", nt ? `إلى «${esc(nt)}»` : "", "var(--info)") : ""}`}</div>
    ${bt.length ? `<div class="sheet-btns">${bt.join("")}</div>` : ""}<div class="toolbar" style="margin:12px 0 0"><span class="grow"></span><a class="btn sm sec" href="#/emp/${e.id}" data-close data-full>فتح الملف الكامل ‹</a></div></div>`;
  const close = () => el.remove();
  el.addEventListener("click", ev => { if (ev.target === el || ev.target.closest("[data-close]")) close(); });
  $$("[data-sq]", el).forEach(b => b.onclick = () => { close(); S.qBack = [e.id, ctx]; setTimeout(() => { if (!document.querySelector(".modal-bg")) S.qBack = null; }, 300); ({ allow: () => grantAllowance(e), promo: () => grantPromotion(e), confirm: () => confirmTrainee(e), adj: () => adjustSalary(e), doc: () => editDoc({ empId: e.id }), edit: () => editEmployee({ ...e }), lvnew: () => editLeave({ empId: e.id }), lvsick: () => editLeave({ empId: e.id, type: "sick" }) })[b.dataset.sq](); });
  document.body.appendChild(el);
}

/* ---------- الرقابة (مدير الموارد البشرية) ---------- */
const OV = { at: 0, A: [], U: [] };
async function ovLoad(force) {
  if (!force && Date.now() - OV.at < 60000) return;
  const [A, U] = await Promise.all([api("GET", "/api/audit"), api("GET", "/api/users").catch(() => [])]);
  OV.A = A || []; OV.U = U || []; OV.at = Date.now();
}
const ovJ = d => { try { return d && d[0] === "{" ? JSON.parse(d) : null; } catch { return null; } };
const ovUser = un => OV.U.find(u => u.username === un);
const ovWho = un => { const u = ovUser(un); return u ? (u.name || u.username) : un; };
const ovAge = d => { const n = daysBetween(String(d).slice(0, 10), today()); return n <= 0 ? "اليوم" : n === 1 ? "أمس" : `منذ ${n} يوم`; };
// المتأخرات: ما تجاوز وقته المعقول في كل قسم
/* ---------- استفسار المدير عن تأخر المهام (طلب سيف 2026-12-24) ---------- */
const SQ_PERM = { paper: "leaves", open: "leaves", sick: "leaves", promo: "promotions", att: "attendance" };
const SQ_ST = { open: ["بانتظار الجواب", "warn"], answered: ["أجاب، بانتظار قرارك", "info"], accepted: ["قُبل الجواب", "ok"], warned: ["تنبيه", "bad"] };
const sqList = () => S.d.staffinq || [];
const sqOf = r => sqList().filter(q => q.r === r).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
const sqLate = q => q.status === "open" && q.due && q.due < today();
const sqMeta = q => `${esc(fmt(String(q.at).slice(0, 10)))} ${esc(String(q.at).slice(11, 16))}`;
async function sqAsk(x) {
  try { await ovLoad(); } catch (_) {}
  const need = SQ_PERM[x.k] || "leaves", hr = OV.U.filter(u => (u.active === true || u.active === 1 || u.active === undefined) && u.role === "hr");
  const T = hr.filter(u => Array.isArray(u.perms) && u.perms.includes(need)), L = T.length ? T : hr;
  if (!L.length) return toast("لا يوجد موظف موارد بشرية بحساب في النظام");
  const task = `${OVK[x.k]}: ${x.t} — ${x.e.name} (${x.s})`, Q = ["ما سبب التأخر؟ ومتى يُنجز؟", "يُرجى الإنجاز اليوم.", "هل توجد عقبة تحتاج تدخلي؟"];
  modal({ title: "استفسار عن تأخر مهمة", ok: "إرسال الاستفسار",
    body: `<div class="lmsg info"><b>المهمة:</b> ${esc(task)}</div>
      <div class="form" style="grid-template-columns:1fr"><div><label>إلى</label><select name="to">${opts(L.map(u => [u.id, `${u.name || u.username} — ${roleLabel(u)}`]), L[0].id)}</select></div>
      <div><label>عبارة جاهزة</label><div class="qchips">${Q.map((q, i) => `<button type="button" class="${i ? "" : "on"}" data-qc="${esc(q)}">${esc(q)}</button>`).join("")}</div></div>
      <div><label>نص الاستفسار</label><textarea name="q">${esc(Q[0])}</textarea></div>
      <div><label>مهلة الجواب</label><select name="days">${opts([["1", "يوم عمل واحد"], ["2", "يوما عمل"]], "1")}</select></div></div>`,
    onMount: el => $$("[data-qc]", el).forEach(c => c.onclick = () => { $$("[data-qc]", el).forEach(z => z.classList.toggle("on", z === c)); $("[name=q]", el).value = c.dataset.qc; }),
    onOk: async el => { const v = formVals(el); if (!v.q) throw new Error("اكتب نص الاستفسار");
      await api("POST", "/api/staffinq", { act: "ask", r: x.r, k: x.k, empId: x.e.id, t: task, to: v.to, q: v.q, days: v.days }); await load(); render(); toast("أُرسل الاستفسار"); } });
}
// لوحة موظف الموارد البشرية: الاستفسارات الموجّهة إليه
function sqClerkCard() {
  const L = sqList().filter(q => q.to === S.me.id && q.status === "open");
  if (!L.length) return "";
  setTimeout(() => $$("[data-sqa]").forEach(b => b.onclick = guard(async () => { const box = b.closest(".qbox"), ans = $("[name=ans]", box).value.trim();
    if (!ans) throw new Error("اكتب سبب التأخر"); b.disabled = true;
    try { await api("POST", "/api/staffinq", { act: "answer", id: b.dataset.sqa, ans, eta: $("[name=eta]", box).value }); } finally { b.disabled = false; }
    await load(); render(); toast("أُرسل جوابك إلى مدير الموارد البشرية"); })));
  return `<div class="card" style="border-top:4px solid var(--bad)"><h3>استفسارات المدير <span class="pill bad">${L.length}</span></h3>${L.map(q => `<div class="qbox">
    <div class="m">من ${esc(q.byName)} · ${sqMeta(q)} · ${sqLate(q) ? `<b style="color:var(--bad)">تجاوز مهلة الجواب</b>` : `الجواب قبل ${esc(fmt(q.due))}`}</div>
    <div class="q"><b>المهمة:</b> ${esc(q.t)}<br>«${esc(q.q)}»</div>
    <div class="form" style="grid-template-columns:1fr;margin-top:8px"><div><label>السبب</label><textarea name="ans"></textarea></div><div><label>موعد الإنجاز المتوقع</label><input type="date" name="eta" min="${today()}"></div></div>
    <div style="margin-top:10px"><button class="btn" data-sqa="${q.id}">إرسال الجواب</button></div></div>`).join("")}</div>`;
}
// لوحة مدير الموارد البشرية: الأجوبة بانتظار قراره
function sqAdminCard() {
  const A = sqList().filter(q => q.status === "answered"), O = sqList().filter(q => q.status === "open"), late = O.filter(sqLate).length;
  if (!A.length && !O.length) return "";
  setTimeout(() => $$("[data-sqd]").forEach(b => b.onclick = guard(async () => { const [id, dec] = b.dataset.sqd.split(":");
    const go = async note => { await api("POST", "/api/staffinq", { act: "decide", id, dec, note }); await load(); render(); toast(dec === "warn" ? "أُرسل التنبيه" : "قُبل الجواب"); };
    if (dec !== "warn") return go("");
    modal({ title: "تنبيه على تأخر مهمة", size: "sm", ok: "إرسال التنبيه", body: `<label class="small"><b>نص التنبيه</b> (اختياري)</label><textarea name="note">يُرجى الالتزام بمواعيد إنجاز المهام.</textarea>`,
      onOk: async el => go($("[name=note]", el).value.trim()) }); })));
  return `<div class="card" style="border-top:4px solid var(--info)"><h3>استفساراتك عن التأخر ${A.length ? `<span class="pill info">${A.length} جواب</span>` : ""}</h3>
    ${O.length ? `<div class="small muted" style="margin-bottom:${A.length ? 10 : 0}px">بانتظار الجواب: <b>${O.length}</b>${late ? ` · <b style="color:var(--bad)">${late} تجاوز المهلة</b>` : ""}</div>` : ""}
    ${A.map(q => `<div class="qbox"><div class="m">${esc(q.toName)} · أجاب ${esc(fmt(String(q.ansAt).slice(0, 10)))} ${esc(String(q.ansAt).slice(11, 16))}</div>
    <div class="q"><b>المهمة:</b> ${esc(q.t)}<br><b>سؤالك:</b> ${esc(q.q)}<br><b>الجواب:</b> ${esc(q.ans)}${q.eta ? `<br><b>موعد الإنجاز:</b> ${esc(fmt(q.eta))}` : ""}</div>
    <div style="margin-top:10px;display:flex;gap:8px;justify-content:flex-end"><button class="btn sec" data-sqd="${q.id}:warn">تنبيه</button><button class="btn" data-sqd="${q.id}:ok">مقبول</button></div></div>`).join("")}</div>`;
}
function ovLate() {
  const t = today(), t3 = addDays(t, -3), t30 = addDays(t, -30), out = [];
  S.d.leaves.forEach(l => { const e = emp(l.empId); if (!e) return; const c = String(l.createdAt || l.history?.[0]?.at || l.from).slice(0, 10);
    if (l.status === "pending_paper" && c <= t3) out.push({ k: "paper", r: "lv:" + l.id, e, dt: c, t: `${tn(l)} · ${fmt(l.from)}`, s: `استمارة معلّقة ${ovAge(c)}`, b: ["فتح", `data-lv="${l.id}"`] });
    else if (l.status === "open_hourly" && l.from < t) out.push({ k: "open", r: "lv:" + l.id, e, dt: l.from, t: `خرج ${l.time || ""} يوم ${fmt(l.from)}`, s: "لم يُقفل في يومه", b: ["فتح", `data-lv="${l.id}"`] });
    else if (sickOverdue(l)) out.push({ k: "sick", r: "lv:" + l.id, e, dt: l.from, t: `حالة مرضية ${fmt(l.from)}`, s: `لم تُعد الاستمارة ${ovAge(l.from)}`, b: ["النتيجة", `data-lvk="sick" data-id="${l.id}"`] }); });
  promoTasks("0").filter(x => ["allow", "promo", "trn"].includes(x.k) && x.dt <= t30).forEach(x => out.push({ k: "promo", r: "pr:" + x.e.id + ":" + x.k, e: x.e, dt: x.dt, t: `${PK[x.k][3]} · ${x.sub}`, s: `مستحقة منذ ${daysBetween(x.dt, t)} يوم ولم تُمنح`, b: ["فتح", `data-oq="${x.e.id}"`] }));
  inqItems("answered").concat(inqItems("open").filter(({ a, k }) => inqOverdue(a, k))).forEach(({ a, k }) => { const e = emp(a.empId); if (e) out.push({ k: "att", r: "at:" + a.id + ":" + k, e, dt: a.date, t: `استفسار ${INQ_KIND[k]} · ${fmt(a.date)}`, s: a[INQ_F[k]].status === "answered" ? "أجاب الموظف وينتظر القرار" : "تجاوز موعد الجواب", b: ["الاستفسارات", `data-gohash="#/attendance" data-tabgo="at:inq"`] }); });
  return out.sort((a, b) => a.dt.localeCompare(b.dt));
}
const OVK = { paper: "الاستمارات", open: "الخروج المفتوح", sick: "المرضية", promo: "العلاوات والترقيات", att: "البصمة" };
const ovRow = (e, main, sub, btn, tq) => `<div class="tk-row" data-tq="${esc(((e?.name || "") + " " + (e?.empNo || "") + " " + (tq || "")).toLowerCase())}"><div class="grow"${e ? ` data-q="${e.id}"` : ""}>${e ? person(e, e.jobTitle || "") : ""}<div class="small muted tk-sub">${main}</div>${sub ? `<div class="small muted" style="margin-top:3px">${sub}</div>` : ""}</div>${btn || ""}</div>`;
function ovCards(key, list, cur) { return `<div class="fcards">${list.map(([k, l, n, c]) => `<button data-ovf="${key}:${k}" class="${cur === k ? "on" : ""}" style="--fc:${c || "var(--pri)"}"><b>${n}</b><span>${l}</span></button>`).join("")}</div>`; }
const ovSearch = ph => `<input type="search" id="ovq" placeholder="${ph}" style="margin-bottom:8px">`;
async function pgOversight(v) {
  const tab = curTab("ov", "late");
  v.innerHTML = `<div class="tabbar">${tabs("ov", [["late", "المتأخرات"], ["chk", "التدقيق"], ["perf", "الأداء"], ["log", "سجل العمليات"]])}</div><div id="ovb"><div class="empty">جارٍ التحميل…</div></div>`;
  const b = $("#ovb", v);
  if (tab !== "late") { try { await ovLoad(); } catch (ex) { b.innerHTML = `<div class="lmsg err">تعذّر تحميل سجل العمليات: ${esc(ex.message || ex)}</div>`; return; } }
  if (!$("#ovb") || curTab("ov", "late") !== tab) return;
  ({ late: ovLateTab, chk: ovChkTab, perf: ovPerfTab, log: ovLogTab })[tab](b);
  $$("[data-sinq]", b).forEach(x => x.onclick = ev => { ev.stopPropagation(); sqAsk(b._R[+x.dataset.sinq]); });
  const q = $("#ovq", b); if (q) q.oninput = () => { const s = q.value.trim().toLowerCase(); $$(".tk-row", b).forEach(r => r.style.display = !s || (r.dataset.tq || "").includes(s) ? "" : "none"); };
  $$("[data-ovf]", b).forEach(x => x.onclick = () => { const [k, val] = x.dataset.ovf.split(":"); S.sub[k] = val; render(); });
  $$("[data-oq]", b).forEach(x => x.onclick = () => quickEmp(x.dataset.oq));
  $$("[data-gohash]", b).forEach(x => x.onclick = () => { S.sub.at = "inq"; location.hash = x.dataset.gohash; });
  bindLeaveRows(b);
}
function ovLateTab(b) {
  const L = ovLate(), K = S.sub.ovl || "all", c = k => L.filter(x => k === "all" || x.k === k).length, R = L.filter(x => K === "all" || x.k === K); b._R = R;
  const bio = S.d.attendance.filter(a => a.source?.startsWith("بصمة")).map(a => a.date).sort().at(-1), lw = lastWorkdays(2)[1];
  b.innerHTML = `${!bio || bio < lw ? `<div class="lmsg err" style="margin-bottom:10px">⚠ آخر يوم مستورد من البصمة: ${bio ? fmt(bio) : "لا يوجد"}. أيام الدوام بعده بلا بصمة مستوردة.</div>` : ""}
  ${ovCards("ovl", [["all", "الكل", c("all")], ["paper", "الاستمارات", c("paper"), "var(--warn)"], ["open", "الخروج المفتوح", c("open"), "var(--acc)"], ["sick", "المرضية", c("sick"), "var(--info)"], ["promo", "العلاوات والترقيات", c("promo"), "#7b5aa6"], ["att", "البصمة", c("att"), "var(--bad)"]], K)}
  ${ovSearch("ابحث باسم الموظف أو رقمه الوظيفي")}
  <div class="card" style="padding:0">${R.length ? R.map((x, i) => { const q = sqOf(x.r), qo = q && ["open", "answered"].includes(q.status);
    return ovRow(x.e, `${pill(OVK[x.k], "info")} ${esc(x.t)}${q ? ` ${pill(q.status === "open" && sqLate(q) ? "استُفسر عنه · تجاوز المهلة" : "استُفسر عنه · " + SQ_ST[q.status][0], q.status === "open" && sqLate(q) ? "bad" : SQ_ST[q.status][1])}` : ""}`, `<span style="color:var(--bad)">${esc(x.s)}</span>`,
      `<button class="btn sm sec" ${x.b[1]}>${x.b[0]}</button>${qo ? "" : ` <button class="btn sm" data-sinq="${i}">استفسار</button>`}`); }).join("") : `<div class="empty">لا متأخرات 👍</div>`}</div>
  <p class="hint">المتأخر: استمارة معلّقة أكثر من 3 أيام، وخروج زمني لم يُقفل في يومه، وحالة مرضية تجاوزت موعد إعادة الاستمارة، وعلاوة أو ترقية أو تثبيت مستحق منذ أكثر من 30 يوماً، واستفسار بصمة ينتظر القرار أو تجاوز موعد الجواب.</p>`;
}
const OVC = { "تعديل حساس": ["الملفات", "var(--bad)"], "أرشفة إجازة": ["الأرشفة", "var(--warn)"], "تجاوز الرصيد الشهري": ["تجاوز الرصيد", "var(--acc)"], "تعديل بصمة": ["البصمة", "var(--info)"], "حذف": ["الحذف", "#7b5aa6"] };
function ovChkTab(b) {
  const since = addDays(today(), -90), L = OV.A.filter(a => a.action?.startsWith("رقابة: ") && String(a.at).slice(0, 10) >= since).map(a => ({ a, k: a.action.slice(7), d: ovJ(a.detail) || { t: a.detail } }));
  const K = S.sub.ovc || "all", c = k => L.filter(x => k === "all" || x.k === k).length, R = L.filter(x => K === "all" || x.k === K); b._R = R;
  b.innerHTML = `${ovCards("ovc", [["all", "الكل", c("all")], ...Object.entries(OVC).map(([k, [l, col]]) => [k, l, c(k), col])], K)}
  ${ovSearch("ابحث بالموظف أو بمن أجرى العملية")}
  <div class="card" style="padding:0">${R.length ? R.map(({ a, k, d }) => { const e = emp(d.e);
    return ovRow(e || null, `${pill(k, k === "تعديل حساس" || k === "حذف" ? "bad" : "warn")} ${!e && d.n ? `<b>${esc(d.n)}</b> ` : ""}${d.lt ? esc(TYPES[d.lt]?.n || d.lt) + " " : ""}${esc(d.t || "")}`, `أجراها <b>${esc(ovWho(a.user))}</b> · ${esc(String(a.at).slice(0, 16).replace("T", " "))}`, "", ovWho(a.user) + " " + (d.n || "")); }).join("") : `<div class="empty">لا عمليات تحتاج تدقيقاً خلال 90 يوماً</div>`}</div>
  <p class="hint">تُسجَّل تلقائياً: تعديل الدرجة أو المرحلة أو التواريخ أو الأرصدة الافتتاحية أو الاستقطاعات أو المخصصات في ملف الموظف، والإجازة المُدخلة «معتمدة مسبقاً (أرشفة)»، وتجاوز الرصيد الشهري بطلب خطي، وتعديل سجل دوام مستورد من البصمة، وحذف أي سجل. يظهر آخر 90 يوماً، وما قبله في «سجل العمليات».</p>`;
}
function ovPerfTab(b) {
  const P = S.sub.ovp || "this", t = today(), ym = P === "this" ? t.slice(0, 7) : addDays(t.slice(0, 8) + "01", -1).slice(0, 7), inM = x => String(x || "").slice(0, 7) === ym;
  const L = ovLate(), staff = OV.U.filter(u => u.active !== false && u.active !== 0 && ["hr", "admin"].includes(u.role));
  const DONE = /اعتماد|رفض|إقفال|منح إجازة|عادت الاستمارة|إلغاء|سحب استمارة|تسجيل/;
  const rows = staff.map(u => { const nm = [u.name, u.username].filter(Boolean), me = x => nm.includes(x);
    let done = 0, sum = 0, n = 0;
    S.d.leaves.forEach(l => (l.history || []).forEach((h, i) => { if (!me(h.by) || !inM(h.at) || !DONE.test(h.act || "")) return; done++;
      if (/اعتماد|منح إجازة|إقفال/.test(h.act) && l.history[0]?.at) { sum += Math.max(0, (new Date(h.at) - new Date(l.history[0].at)) / 864e5); n++; } }));
    const pr = S.d.promotions.filter(x => me(x.createdBy) && inM(x.createdAt)).length, dc = S.d.documents.filter(x => me(x.createdBy) && inM(x.createdAt)).length;
    const at = OV.A.filter(a => a.user === u.username && inM(a.at) && /الدوام|الواجبات|السماح/.test(a.action || "")).length;
    const pm = u.role === "admin" || !Array.isArray(u.perms) ? ["leaves", "promotions", "attendance", "documents"] : u.perms;
    const late = L.filter(x => (["paper", "open", "sick"].includes(x.k) && pm.includes("leaves")) || (x.k === "promo" && pm.includes("promotions")) || (x.k === "att" && pm.includes("attendance"))).length;
    const sq = sqList().filter(q => q.to === u.id && inM(q.at)), sqW = sq.filter(q => q.status === "warned").length;
    return { u, sq: sq.length, sqW, total: done + pr + dc + at, parts: [done && `إجازات ${done}`, pr && `علاوات وترقيات ${pr}`, dc && `كتب ${dc}`, at && `دوام ${at}`].filter(Boolean), avg: n ? sum / n : null, late }; }).sort((a, c) => c.total - a.total);
  b.innerHTML = `<div class="seg" style="grid-template-columns:1fr 1fr">${[["this", "هذا الشهر"], ["last", "الشهر الماضي"]].map(([k, l]) => `<button data-ovf="ovp:${k}" class="${P === k ? "on" : ""}">${l}</button>`).join("")}</div>
  <div class="card" style="padding:0">${rows.length ? rows.map(r => `<div class="tk-row" style="display:block"><div style="display:flex;align-items:center;gap:10px"><div class="av" style="background:var(--pri)">${esc((r.u.name || r.u.username || "؟")[0])}</div><div class="grow"><b>${esc(r.u.name || r.u.username)}</b><div class="small muted">${esc(roleLabel(r.u))}</div></div></div>
    <div class="kpis" style="grid-template-columns:repeat(3,1fr);margin:10px 0 0">${kpi("أنجز", num(r.total), esc(r.parts.join(" · ")) || "لا شيء", r.total ? "var(--ok)" : "var(--mut)")}${kpi("متوسط إنجاز الإجازة", r.avg == null ? "—" : num(Math.round(r.avg * 10) / 10) + " يوم", "من التقديم إلى الاعتماد", "var(--info)")}${kpi("متأخر في قسمه", num(r.late), "الآن", r.late ? "var(--bad)" : "var(--ok)")}</div>${r.sq ? `<div class="small muted" style="margin-top:8px">استفسارات المدير هذا الشهر: <b>${r.sq}</b>${r.sqW ? ` · <b style="color:var(--bad)">تنبيهات ${r.sqW}</b>` : ""}</div>` : ""}</div>`).join("") : `<div class="empty">لا يوجد موظفو موارد بشرية بحسابات</div>`}</div>
  <p class="hint">«أنجز» يحسب: إجراءات الإجازات (تسجيل، اعتماد، رفض، إقفال، نتيجة المرضية…)، والعلاوات والترقيات والكتب التي سجّلها، وعمليات حفظ الدوام والواجبات. «متأخر في قسمه» هو عدد المتأخرات الآن في الأقسام التي يملك صلاحيتها، فيتكرر بين من يشتركون في قسم واحد.</p>`;
}
function ovLogTab(b) {
  const ac = a => a.action?.startsWith("رقابة: ") ? a.action.slice(7) : a.action;
  b.innerHTML = `<div class="toolbar"><input type="search" id="ovq" placeholder="ابحث بالمستخدم أو العملية أو الموظف أو التاريخ" style="flex:1"><span class="muted small">${OV.A.length} عملية</span></div>
  <div class="card" style="padding:0">${OV.A.length ? OV.A.map(a => { const d = ovJ(a.detail), txt = d ? `${d.n ? d.n + " — " : ""}${d.lt ? (TYPES[d.lt]?.n || d.lt) + " " : ""}${d.t || ""}` : a.detail || "";
    return `<div class="tk-row" data-tq="${esc((ovWho(a.user) + " " + a.user + " " + a.action + " " + txt + " " + a.at).toLowerCase())}"><div class="grow"><b>${esc(ac(a))}</b> <span class="small muted">· ${esc(ovWho(a.user))}</span><div class="small muted">${esc(txt)}</div></div><span class="small muted" dir="ltr">${esc(String(a.at).slice(0, 16).replace("T", " "))}</span></div>`; }).join("") : `<div class="empty">لا توجد عمليات</div>`}</div>
  <p class="hint">آخر 3000 عملية: الدخول، والحفظ، والحذف، والأرشيف، والموافقات، وعمليات الرقابة.</p>`;
}

/* ---------- التذكيرات والمواعيد والتنسيب (مهام موظف الذاتية) — طلب سيف 2026-12-24 ---------- */
const REM_REP = [["once", "مرة واحدة"], ["weekly", "أسبوعي"], ["monthly", "شهري"], ["quarterly", "كل 3 أشهر"], ["yearly", "سنوي"]];
const REM_PRESETS = ["الهيكل التنظيمي الشهري", "موقف الاعتداءات على الملاكات الصحية"];
const SEC_DIR = { out: "منسّب منّا إلى جهة أخرى", in: "منسّب إلينا من جهة أخرى" };
const SEC_WARN = 10;   // التذكير قبل انتهاء التنسيب بعشرة أيام
const canRem = () => S.me.role === "admin" || can("employees");
function remNext(r) {   // الموعد التالي بعد الإنجاز
  const m = { monthly: 1, quarterly: 3, yearly: 12 }[r.rep];
  if (r.rep === "weekly") return addDays(r.date, 7);
  if (!m) return null;
  const day = Number(r.day || r.date.slice(8)); let y = Number(r.date.slice(0, 4)), mo = Number(r.date.slice(5, 7)) + m;
  while (mo > 12) { mo -= 12; y++; }
  const last = new Date(y, mo, 0).getDate();
  return `${y}-${String(mo).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}
const remLeft = d => daysBetween(today(), d);
const dayN = n => n === 1 ? "يوم واحد" : n === 2 ? "يومين" : n >= 3 && n <= 10 ? n + " أيام" : n + " يوماً";
const remTag = n => n < 0 ? pill(`فات موعده بـ${dayN(-n)}`, "bad") : n === 0 ? pill("اليوم", "bad") : n === 1 ? pill("غداً", "warn") : pill(`بعد ${dayN(n)}`, n <= 10 ? "warn" : "");
function remItems() {
  if (!canRem()) return [];
  const L = (S.d.reminders || []).filter(r => !r.done && r.date).map(r => ({ k: "rem", r, title: r.title, date: r.date, before: Number(r.before ?? 2),
    sub: `${(REM_REP.find(x => x[0] === r.rep) || REM_REP[0])[1]} · الموعد ${fmt(r.date)} · التذكير قبل ${dayN(Number(r.before ?? 2))}` }));
  S.d.employees.filter(e => SEC_DIR[e.secDir] && e.secTo).forEach(e => L.push({ k: "sec", e, title: `انتهاء تنسيب: ${e.name}`, date: e.secTo, before: SEC_WARN,
    sub: `${SEC_DIR[e.secDir]}${e.secEntity ? " · " + e.secEntity : ""} · ينتهي ${fmt(e.secTo)}` }));
  return L.sort((a, b) => a.date.localeCompare(b.date));
}
function remRows(L) {
  return L.map(x => `<div class="rm-row"><div class="grow"><b>${x.k === "inc" ? "📥 " : ""}${esc(x.title)}</b><div class="small muted">${esc(x.sub)}</div></div><div class="rm-act">${x.k === "inc" ? incTag(x.r) : remTag(remLeft(x.date))}
    ${x.k === "inc" ? (canInc() ? `<button class="btn sm" data-incdone="${x.r.id}">✓ أُنجز</button><button class="btn sec sm" data-inced="${x.r.id}">فتح</button>` : "") : x.k === "rem" ? (canRem() ? `<button class="btn sm" data-rmdone="${x.r.id}">✓ أُنجز</button><button class="btn sec sm" data-rmed="${x.r.id}">تعديل</button>` : "") : `<a class="btn sec sm" href="#/emp/${x.e.id}">الملف</a>`}</div></div>`).join("");
}
function remBind(v) {
  $$("[data-inced]", v).forEach(b => b.onclick = () => editInc({ ...incAll().find(r => r.id === b.dataset.inced) }));
  $$("[data-incdone]", v).forEach(b => b.onclick = () => doneInc(incAll().find(r => r.id === b.dataset.incdone)));
  $$("[data-rmed]", v).forEach(b => b.onclick = () => editRem({ ...(S.d.reminders || []).find(r => r.id === b.dataset.rmed) }));
  $$("[data-rmdone]", v).forEach(b => b.onclick = guard(async () => {
    const r = (S.d.reminders || []).find(x => x.id === b.dataset.rmdone); const nx = remNext(r);
    await save("reminders", nx ? { ...r, date: nx, lastDone: today() } : { ...r, done: true, lastDone: today() });
    toast(nx ? "أُنجز. الموعد القادم " + fmt(nx) : "أُنجز"); await load(); render();
  }));
}
function remCard() {   // بطاقة الرئيسية: ما فات موعده وما اقترب
  const I = remDue(incItems()), R = remDue(remItems());
  if (!I.length && !R.length) return "";
  return `<div class="card" style="border-top:4px solid var(--warn)"><h3>⏰ تذكيرات ومواعيد <span class="sp"></span><a class="btn sm sec" href="#/documents" data-rmgo="1">كل المواعيد</a></h3>${I.length ? `<div class="rm-h">📥 مهل الكتب الواردة</div>${remRows(I)}` : ""}${R.length ? `<div class="rm-h">📅 المواعيد الدورية والتنسيب</div>${remRows(R)}` : ""}</div>`;
}
function pgReminders(v) {
  const L = remItems(), I = incItems(), late = L.filter(x => remLeft(x.date) < 0).length, soon = L.filter(x => { const n = remLeft(x.date); return n >= 0 && n <= 10; }).length;
  const ilate = I.filter(x => remLeft(x.date) < 0).length, isoon = remDue(I).length - ilate;
  v.innerHTML = `${seeInc() ? `<h3 class="rm-sec">📥 مهل الكتب الواردة</h3>
    <div class="kpis">${kpi("تجاوزت المهلة", num(ilate), "", ilate ? "var(--bad)" : "var(--ok)")}${kpi("خلال يومين", num(isoon), "", isoon ? "var(--warn)" : "var(--ok)")}${kpi("تنتظر الإنجاز", num(I.length), "", "var(--pri)")}</div>
    <div class="card">${I.length ? remRows(I) : `<div class="empty">لا توجد كتب واردة تنتظر الإنجاز.</div>`}</div>
    <p class="hint">يظهر هنا كل كتاب وارد له مهلة ولم يُنجز، ويُعدّ قريباً قبل مهلته بيومين. لا يُرسل عنه إشعار لأحد.</p>` : ""}
    ${canRem() ? `<h3 class="rm-sec">📅 المواعيد الدورية والتنسيب</h3><div class="lt-acts" style="grid-template-columns:1fr"><button class="btn" id="rmnew">+ موعد جديد</button></div>
    <div class="kpis">${kpi("فات موعدها", num(late), "", late ? "var(--bad)" : "var(--ok)")}${kpi("خلال 10 أيام", num(soon), "", soon ? "var(--warn)" : "var(--ok)")}${kpi("كل المواعيد", num(L.length), "", "var(--pri)")}</div>
    <div class="card">${L.length ? remRows(L) : `<div class="empty">لا توجد مواعيد بعد. اضغط «+ موعد جديد».</div>`}</div>
    <p class="hint">يصل التذكير إلى موظف الذاتية ومدير الموارد البشرية في الجرس. تذكير التنسيب يصل قبل انتهائه بـ${dayN(SEC_WARN)}، ويصل الموظف نفسه أيضاً.</p>` : ""}`;
  $("#rmnew") && ($("#rmnew").onclick = () => editRem());
  remBind(v);
}
function editRem(rec = {}) {
  const isNew = !rec.id; rec = { rep: "monthly", before: 2, date: "", ...rec };
  modal({
    title: isNew ? "موعد جديد" : "تعديل الموعد",
    body: `<div class="form">
      <div class="full"><label>العنوان <span class="req">*</span></label><input name="title" list="rmpre" value="${esc(rec.title || "")}" placeholder="مثال: الهيكل التنظيمي الشهري"><datalist id="rmpre">${REM_PRESETS.map(x => `<option value="${esc(x)}">`).join("")}</datalist>
        <div class="qchips" style="margin-top:6px">${REM_PRESETS.map(x => `<button type="button" class="btn sec sm" data-rmp="${esc(x)}">${esc(x)}</button>`).join(" ")}</div></div>
      <div><label>يتكرر</label><select name="rep">${opts(REM_REP, rec.rep)}</select></div>
      <div><label>الموعد القادم <span class="req">*</span></label><input type="date" name="date" value="${esc(rec.date)}"></div>
      <div><label>التذكير قبل (يوم)</label><input type="number" name="before" min="0" max="60" value="${esc(rec.before)}"></div>
      <div class="full"><label>ملاحظة (اختياري)</label><input name="note" value="${esc(rec.note || "")}" placeholder="الجهة المرسل إليها أو أي تفصيل"></div></div>`,
    onMount: el => { $$("[data-rmp]", el).forEach(b => b.onclick = () => { $('[name="title"]', el).value = b.dataset.rmp; }); },
    onOk: async el => {
      const v = formVals(el);
      if (!v.title) throw new Error("اكتب عنوان الموعد.");
      if (!v.date) throw new Error("حدّد الموعد القادم.");
      const before = Math.max(0, Math.min(60, Number(v.before ?? 2)));
      await save("reminders", { ...rec, ...v, before, day: Number(v.date.slice(8)), done: false });
      toast("حُفظ الموعد"); await load(); render();
    },
  });
  if (!isNew) setTimeout(() => { const f = $(".modal-bg:last-child footer"); if (!f) return; const d = document.createElement("button"); d.className = "btn bad"; d.textContent = "حذف";
    d.onclick = () => confirmBox(`حذف الموعد «${esc(rec.title)}»؟`, async () => { await del("reminders", rec.id); $$(".modal-bg").forEach(x => x.remove()); toast("حُذف"); await load(); render(); }); f.prepend(d); }, 0);
}
/* ---------- سجل الكتب الواردة (موظف الوارد) — طلب سيف 2026-12-24 ----------
   الوارد لموظف الوارد، ومهل الوارد تظهر في «التذكيرات والمواعيد» لموظف الذاتية وموظف الوارد ومدير الموارد البشرية،
   بقسم مستقل عن المواعيد الدورية. لا يُرسل إشعار لأحد، والشارة على تبويب التذكيرات فقط. */
const INC_NEED = ["إجابة", "رأي", "إجراء", "توصيات", "إعلام بإجراءاتنا", "للعلم فقط"];
const INC_WARN = 2;   // تُعدّ المهلة قريبة قبل موعدها بيومين
const canInc = () => S.me.role === "admin" || can("incoming");
const seeInc = () => canInc() || can("employees");
const incAll = () => S.d.incoming || [];
const incOpen = r => r.need !== "للعلم فقط" && !r.done && !!r.due;
function incTag(r) {
  if (r.done) return pill("أُنجز", "ok");
  if (r.need === "للعلم فقط") return pill("للعلم");
  if (!r.due) return pill("بلا مهلة");
  const n = remLeft(r.due);
  return n < 0 ? pill(`تجاوز المهلة بـ${dayN(-n)}`, "bad") : n === 0 ? pill("آخر يوم اليوم", "bad") : n === 1 ? pill("غداً", "warn") : pill(`بعد ${dayN(n)}`, n <= INC_WARN ? "warn" : "");
}
function incItems() {
  if (!seeInc()) return [];
  return incAll().filter(incOpen).map(r => ({ k: "inc", r, title: r.subject, date: r.due, before: INC_WARN,
    sub: `وارد ${r.no || "—"} · ${r.from || ""} · المطلوب: ${r.need}${r.to ? " · أُحيل إلى: " + r.to : ""}` })).sort((a, b) => a.date.localeCompare(b.date));
}
const remDue = L => L.filter(x => remLeft(x.date) <= Math.max(x.before, 0));
const remBadge = () => remDue(incItems()).length + remDue(remItems()).length;
function incRow(r) {
  return `<div class="rm-row inc-row" ${canInc() ? `data-inced="${r.id}" style="cursor:pointer"` : ""}><div class="inc-no">${esc(r.no || "—")}</div><div class="grow"><b>${esc(r.subject)}</b>
    <div class="small muted">${esc(r.from)}${r.refNo ? " · كتاب " + esc(r.refNo) + (r.refDate ? " في " + fmt(r.refDate) : "") : ""}</div>
    <div class="small muted">ورد ${fmt(r.date)} · المطلوب: <b>${esc(r.need)}</b>${incOpen(r) || (r.done && r.due) ? " · المهلة " + fmt(r.due) : ""}${r.to ? " · أُحيل إلى: " + esc(r.to) : ""}</div>
    ${r.done ? `<div class="small" style="color:var(--ok)">الجواب: ${esc(r.ansNo || "—")}${r.ansDate ? " في " + fmt(r.ansDate) : ""}</div>` : ""}</div><div class="rm-act">${incTag(r)}</div></div>`;
}
function pgIncoming(v) {
  const f = S.sub.inf || (S.sub.inf = { q: "", y: today().slice(0, 4), st: "" });
  const A = incAll(), years = [...new Set([today().slice(0, 4), ...A.map(r => String(r.date || "").slice(0, 4))])].filter(Boolean).sort().reverse();
  const ST = [["open", "تنتظر الإنجاز"], ["late", "تجاوزت المهلة"], ["done", "أُنجزت"], ["info", "للعلم فقط"]];
  const ok = r => !f.st || (f.st === "open" ? incOpen(r) : f.st === "late" ? incOpen(r) && remLeft(r.due) < 0 : f.st === "done" ? !!r.done : r.need === "للعلم فقط");
  const open = A.filter(incOpen), late = open.filter(r => remLeft(r.due) < 0).length, yr = A.filter(r => String(r.date || "").startsWith(today().slice(0, 4))).length;
  v.innerHTML = `${canInc() ? `<div class="lt-acts" style="grid-template-columns:1fr"><button class="btn" id="incnew">+ تسجيل كتاب وارد</button></div>` : ""}
    <div class="kpis">${kpi("تنتظر الإنجاز", num(open.length), "", open.length ? "var(--warn)" : "var(--ok)")}${kpi("تجاوزت المهلة", num(late), "", late ? "var(--bad)" : "var(--ok)")}${kpi("وارد هذه السنة", num(yr), "", "var(--pri)")}</div>
    <div class="toolbar"><input type="search" id="incq" placeholder="بحث بالموضوع أو الجهة أو الرقم" value="${esc(f.q)}" style="flex:1"><select id="incy">${opts(years, f.y, "كل السنوات")}</select><select id="incs">${opts(ST, f.st, "كل الحالات")}</select></div>
    <div class="card" id="inclist"></div>`;
  const draw = () => {
    const q = f.q.trim();
    const L = A.filter(r => (!f.y || String(r.date || "").startsWith(f.y)) && ok(r) && (!q || [r.no, r.subject, r.from, r.refNo, r.to, r.ansNo].join(" ").includes(q)))
      .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || (Number(b.no) || 0) - (Number(a.no) || 0));
    $("#inclist").innerHTML = L.length ? L.map(incRow).join("") : `<div class="empty">${A.length ? "لا توجد نتائج" : "لا توجد كتب واردة بعد. اضغط «+ تسجيل كتاب وارد»."}</div>`;
    $$("[data-inced]", $("#inclist")).forEach(b => b.onclick = () => editInc({ ...incAll().find(r => r.id === b.dataset.inced) }));
  };
  $("#incq").oninput = e => { f.q = e.target.value; draw(); };
  $("#incy").onchange = e => { f.y = e.target.value; draw(); };
  $("#incs").onchange = e => { f.st = e.target.value; draw(); };
  $("#incnew") && ($("#incnew").onclick = () => editInc());
  draw();
}
function editInc(rec = {}) {
  const isNew = !rec.id, t = today();
  rec = { date: t, need: "إجابة", ...rec };
  const yr = String(rec.date || t).slice(0, 4);
  const no = isNew ? Math.max(0, ...incAll().filter(r => String(r.date || "").startsWith(yr)).map(r => Number(r.no) || 0)) + 1 : rec.no;
  const froms = [...new Set([...incAll().map(r => r.from), ...(S.d.parties || []).map(p => p.name)].filter(Boolean))];
  const days = rec.due && rec.date ? daysBetween(rec.date, rec.due) : 7;
  modal({
    title: isNew ? "تسجيل كتاب وارد" : `الكتاب الوارد ${rec.no || ""}`,
    body: `<div class="form">
      <div><label>رقم الوارد (تلقائي)</label><input value="${esc(no)}" disabled></div>
      <div><label>تاريخ الورود <span class="req">*</span></label><input type="date" name="date" value="${esc(rec.date)}"></div>
      <div><label>رقم الكتاب</label><input name="refNo" value="${esc(rec.refNo || "")}"></div>
      <div><label>تاريخه</label><input type="date" name="refDate" value="${esc(rec.refDate || "")}"></div>
      <div class="full"><label>الجهة المرسلة <span class="req">*</span></label><input name="from" list="incfr" autocomplete="off" value="${esc(rec.from || "")}"><datalist id="incfr">${froms.map(x => `<option value="${esc(x)}">`).join("")}</datalist></div>
      <div class="full"><label>الموضوع <span class="req">*</span></label><input name="subject" value="${esc(rec.subject || "")}"></div>
      <div class="full"><label>المطلوب منّا</label><input type="hidden" name="need" value="${esc(rec.need)}"><div class="qchips">${INC_NEED.map(x => `<button type="button" class="btn ${x === rec.need ? "" : "sec"} sm" data-incn="${esc(x)}">${esc(x)}</button>`).join(" ")}</div></div>
      <div class="incdue"><label>المهلة (أيام)</label><input type="number" name="days" min="0" max="365" value="${esc(days)}"></div>
      <div class="incdue"><label>آخر موعد</label><input type="date" name="due" value="${esc(rec.due || addDays(rec.date, days))}"></div>
      <div class="full"><label>أُحيل إلى (اختياري)</label><input name="to" value="${esc(rec.to || "")}" placeholder="الشعبة أو الموظف المعني"></div>
      <div class="full"><label>ملاحظة (اختياري)</label><input name="note" value="${esc(rec.note || "")}"></div>
      ${isNew ? "" : `<div><label>الحالة</label><select name="st">${opts([["open", "ينتظر الإنجاز"], ["done", "أُنجز"]], rec.done ? "done" : "open")}</select></div>
      <div><label>رقم كتاب الجواب (الصادر)</label><input name="ansNo" value="${esc(rec.ansNo || "")}"></div>
      <div><label>تاريخه</label><input type="date" name="ansDate" value="${esc(rec.ansDate || "")}"></div>`}</div>`,
    onMount: el => {
      const q = n => $(`[name="${n}"]`, el), dues = () => $$(".incdue", el).forEach(d => d.style.display = q("need").value === "للعلم فقط" ? "none" : "");
      $$("[data-incn]", el).forEach(b => b.onclick = () => { q("need").value = b.dataset.incn; $$("[data-incn]", el).forEach(x => x.classList.toggle("sec", x !== b)); dues(); });
      q("days").oninput = () => { if (q("date").value && q("days").value !== "") q("due").value = addDays(q("date").value, Number(q("days").value)); };
      q("due").onchange = () => { if (q("date").value && q("due").value) q("days").value = Math.max(0, daysBetween(q("date").value, q("due").value)); };
      q("date").onchange = () => q("days").oninput();
      dues();
    },
    onOk: async el => {
      const v = formVals(el);
      if (!v.date) throw new Error("حدّد تاريخ الورود.");
      if (!v.from) throw new Error("اكتب الجهة المرسلة.");
      if (!v.subject) throw new Error("اكتب موضوع الكتاب.");
      if (v.need === "للعلم فقط") v.due = "";
      else { if (!v.due) throw new Error("حدّد مهلة الإجابة."); if (v.due < v.date) throw new Error("آخر موعد قبل تاريخ الورود."); }
      const st = v.st; delete v.days; delete v.st;
      const out = { ...rec, ...v };
      if (st) { out.done = st === "done"; if (out.done && !out.ansDate) out.ansDate = t; }
      await save("incoming", out);
      toast(isNew ? "سُجّل الكتاب الوارد" : "حُفظ"); await load(); render();
    },
  });
  if (!isNew) setTimeout(() => { const f = $(".modal-bg:last-child footer"); if (!f) return; const d = document.createElement("button"); d.className = "btn bad"; d.textContent = "حذف";
    d.onclick = () => confirmBox(`حذف الكتاب الوارد «${esc(rec.subject)}»؟`, async () => { await del("incoming", rec.id); $$(".modal-bg").forEach(x => x.remove()); toast("حُذف"); await load(); render(); }); f.prepend(d); }, 0);
}
function doneInc(r) {
  modal({
    title: "إنجاز الكتاب الوارد",
    body: `<p class="small muted" style="margin-top:0">${esc(r.subject)} — ${esc(r.from)}</p><div class="form">
      <div><label>رقم كتاب الجواب (الصادر)</label><input name="ansNo" value="${esc(r.ansNo || "")}" placeholder="اختياري"></div>
      <div><label>تاريخه</label><input type="date" name="ansDate" value="${esc(r.ansDate || today())}"></div></div>`,
    ok: "✓ أُنجز",
    onOk: async el => { const v = formVals(el); await save("incoming", { ...r, ...v, done: true, ansDate: v.ansDate || today() }); toast("أُنجز"); await load(); render(); },
  });
}
function secCardE(e) {   // بطاقة التنسيب في ملف الموظف
  if (!SEC_DIR[e.secDir]) return "";
  const n = e.secTo ? remLeft(e.secTo) : null;
  return `<div class="card" style="border-inline-start:4px solid var(--info)"><h3>التنسيب ${n != null && n <= SEC_WARN ? remTag(n) : ""}</h3><div class="kv">
    <div><span>النوع</span><b>${SEC_DIR[e.secDir]}</b></div><div><span>الجهة</span><b>${esc(e.secEntity) || "—"}</b></div>
    <div><span>المدة</span><b>${fmt(e.secFrom) || "—"} — ${fmt(e.secTo) || "—"}</b></div><div><span>الأمر</span><b>${esc(e.secOrderNo) || "—"}${e.secOrderDate ? " في " + fmt(e.secOrderDate) : ""}</b></div></div></div>`;
}

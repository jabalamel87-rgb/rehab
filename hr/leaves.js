/* =====================================================================
   وحدة الإجازات — دمج «نظام إدارة الإجازات» (محرك الضوابط وتسلسل الاستمارة الورقية
   والحالات المرضية والأمر الإداري) داخل نظام إدارة الموارد البشرية.
   ===================================================================== */
"use strict";

const LV_DEFAULTS = {
  hoursPerDay: 7,            // ساعات الدوام التي تعادل يوماً من الاعتيادية
  hourlyDayLimit: 0,         // سقف الزمنية في اليوم (ساعة)؛ 0 = بلا سقف (أقل من يوم دوام)
  hourlyMonthLimit: 0,       // سقف الزمنية في الشهر (ساعة)، وتُحسب منه ساعات التأخر؛ 0 = بلا سقف
  // الزمنية (ومنها التأخيرات الأربع الأولى) تُستقطع من الرصيد المتراكم، فإن لم يكفِ فمن الشهري — قرار سيف 2026-12-23
  monthLeaveCap: 3,          // الرصيد الشهري (يوم) يُضاف أول كل شهر، ولا يُتمتع بأكثر منه في الشهر إلا بطلب خطي ومن الرصيد المتراكم
  regularPer10Days: 1,       // يوم عن كل 10 أيام خدمة (م43)
  regularMax: 180,           // الحد الأعلى لتراكم الاعتيادية
  regularPerInstance: 120,   // أقصى ما يمنح دفعة واحدة براتب تام
  holidayMode: "edges",      // edges | none | all
  sickFullPerYear: 30, sickHalfPerYear: 45,
  sickCaseFull: 120, sickCaseHalf: 90,
  sick5yFull: 180, sick5yHalf: 180,
  longSickMax: 730, unpaidSickMax: 180,
  unpaidShortMax: 15,        // (قديم، لم يعد يُستعمل)
  unpaidShortCenter: 60,     // بلا راتب لعدم توفر الرصيد: صلاحية المركز (يوم) — ما زاد يحتاج موافقة الجهة الأعلى
  unpaidShortCareer: 730,    // بلا راتب لعدم توفر الرصيد: الحد الأعلى خلال الخدمة الوظيفية (يوم = سنتان)
  abroadMax: 15,             // الإجازة الاعتيادية خارج العراق: صلاحية المركز (يوم)، وما زاد بموافقة دائرة الصحة — من الرصيد المتراكم
  unpaidSpouseMaxYears: 0,   // مصاحبة الزوج خارج العراق (م 44) — 0 = طوال مدة وجود الزوج
  unpaidLongMaxYears: 5,     // الإجازة طويلة الأمد براتب اسمي (م 27/أولاً من قانون الموازنة 13 لسنة 2023) — سنة
  unpaidLongMinService: 1,   // خدمة فعلية دنيا لها (سنة)
  long5Years: 5, long5Pay: "براتب اسمي", long5Law: "", long5Auth: "المدير العام لدائرة صحة كربلاء",   // الإجازة الطويلة (5 سنوات) — طلب سيف 2026-12-23
  carerYears: 2, carerPay: "براتب تام", carerLaw: "", carerAuth: "المدير العام لدائرة صحة كربلاء",     // المعيّن المتفرّغ لرعاية شخص من ذوي الإعاقة (سنتان)
  unpaidOtherMaxDays: 0,     // بدون راتب بقرار الوزير أو المخوّل — 0 = بلا سقف في النظام
  unpaidCreditMonthly: false, // هل يُضاف الرصيد الشهري للاعتيادية عن أيام الإجازة بدون راتب؟
  // السند والجهة المخوّلة بالموافقة لكل نوع من الإجازة بدون راتب (قابلة للتعديل من «الضوابط»)
  uShortLaw: "م 43 من قانون الخدمة المدنية: إجازة بلا راتب لمن لم يستحق إجازة اعتيادية إذا اقتضت الضرورة", uShortAuth: "مدير المركز",
  uSpouseLaw: "م 44 من قانون الخدمة المدنية: مرة واحدة خلال مدة وجود الزوج في مكان واحد", uSpouseAuth: "الوزير أو من يخوّله",
  uLongLaw: "م 27/أولاً من قانون الموازنة رقم (13) لسنة 2023 وضوابط وزارة المالية", uLongAuth: "المدير العام لدائرة صحة كربلاء",
  uOtherLaw: "بقرار الوزير أو من يخوّله وفق التعليمات النافذة", uOtherAuth: "الوزير أو من يخوّله",
  dohApproveDays: 30,        // الإجازة التي تزيد على هذا العدد تحتاج مصادقة جهة أعلى (0 = لا تنبيه)
  dohApproveAuth: "دائرة صحة كربلاء/الوزارة",
  emergencyPerYear: 7,
  maternityDays: 72, maternityBefore: 21, maternityAfter: 51,   // الأمومة: 21 يوماً قبل الوضع تُجدَّد لحين حدوث الولادة، و51 يوماً بعده
  childcareFull: 180, childcareHalf: 180, childcareTwinsFull: 365, childcareMaxTimes: 4,
  iddahDays: 130,
  hajjDays: 30, hajjOnce: true,
  studyMinYears: 2,
  minNoticeDays: 1,
  unitCoveragePct: 50,
  orderMinRegularDays: 5,
  sickLetterAfterDays: 7,
  sickFormOverdueDays: 1,
  orderSignTitle: "الطبيب الاختصاص",
  orderSignName: "اسعد عبد المهدي عبد الغني العبايجي",
  orderSignPost: "مدير المركز",
  authOrders: [],           // [{no, date, from}] أوامر تخويل الصلاحيات للمركز؛ يُذكر النافذ منها بتاريخ الأمر
  orderCopies: "الحسابات\nالوحدة المعنية\nالموظف المعني\nالإضبارة الشخصية\nالحفظ",
  signHeads: [],             // [{n, v}] المسؤولون المباشرون (مسؤولو الشعب) الموقّعون على الاستمارة؛ v = الشعبة (والقديم d = وحدة)
  signMgrs: ["اسعد عبد المهدي عبد الغني العبايجي"],
};
// hourlyDayMax: اسم الحد اليومي في الإصدارات السابقة، يُقرأ إن لم يُحفظ الحد بالاسم الجديد
const LV = () => { const s = S.d?.settings?.leave || {}; return { ...LV_DEFAULTS, ...(s.hourlyDayLimit == null && +s.hourlyDayMax ? { hourlyDayLimit: +s.hourlyDayMax } : {}), ...s }; };

const TYPES = {
  regular: { n: "اعتيادية", law: "المادة (43) من قانون الخدمة المدنية رقم (24) لسنة 1960 المعدل", cal: false },
  hourly: { n: "زمنية (بالساعات)", law: "تعليمات الدوام الرسمي — تُحتسب من رصيد الإجازة الاعتيادية", cal: false },
  abroad: { n: "اعتيادية خارج العراق", law: "المادة (43) من قانون الخدمة المدنية رقم (24) لسنة 1960 المعدل وتعليمات السفر خارج العراق", cal: false },
  emergency: { n: "طارئة / اضطرارية", law: "قانون الخدمة المدنية رقم (24) لسنة 1960 المعدل", cal: false },
  sick: { n: "مرضية", law: "المادة (46) من قانون الخدمة المدنية رقم (24) لسنة 1960 المعدل", cal: true },
  longsick: { n: "مرضية طويلة (مرض مزمن/خطير)", law: "المادة (46) من قانون الخدمة المدنية المعدل — بقرار لجنة طبية مختصة", cal: true },
  prenatal: { n: "ما قبل الوضع", law: "قانون الخدمة المدنية رقم (24) لسنة 1960 المعدل", cal: true, female: true },
  postnatal: { n: "ما بعد الوضع", law: "قانون الخدمة المدنية رقم (24) لسنة 1960 المعدل", cal: true, female: true },
  leave: { n: "إجازة", old: true },   // إجازة زميل في تطبيق الموظفين: لا يُرسل نوعها
  maternity: { n: "أمومة (ولادة) — النظام السابق", law: "قانون الخدمة المدنية رقم (24) لسنة 1960 المعدل", cal: true, female: true, old: true },
  childcare: { n: "رعاية طفل (أمومة خاصة)", law: "قانون الخدمة المدنية رقم (24) لسنة 1960 المعدل وتعديلاته", cal: true, female: true },
  iddah: { n: "عِدّة", law: "قانون الخدمة المدنية رقم (24) لسنة 1960 المعدل", cal: true, female: true },
  study: { n: "دراسية", law: "المادة (50) من قانون الخدمة المدنية المعدل وتعليمات منح الإجازة الدراسية رقم (165) لسنة 2011", cal: true },
  hajj: { n: "حج", law: "قانون الخدمة المدنية رقم (24) لسنة 1960 المعدل والتعليمات النافذة", cal: true },
  long5: { n: "طويلة الأمد (خمس سنوات)", law: "المادة (27/أولاً) من قانون الموازنة الاتحادية رقم (13) لسنة 2023 وضوابط وزارة المالية", cal: true, long: true },
  carer: { n: "المعيّن المتفرّغ (سنتان)", law: "قانون رعاية ذوي الإعاقة والاحتياجات الخاصة رقم (38) لسنة 2013 والتعليمات النافذة", cal: true, long: true },
  unpaid: { n: "بدون راتب", law: "قانون الخدمة المدنية رقم (24) لسنة 1960 المعدل (م 43 و44 و46) وقانون الموازنة رقم (13) لسنة 2023 (م 27/أولاً)", cal: true },
};
const HR_ONLY = ["emergency", "sick", "longsick"];
// يقدّمها الموظف بنفسه (قرار سيف 2026-12-24)، وما عداها يسجّله موظف الإجازات بالمستمسكات
const SELF_TYPES = ["regular", "hourly", "abroad"];
const ST = {
  referred: ["محال إلى الجهة الصحية", "info"], awaiting_report: ["بانتظار التقرير الطبي", "info"], closed_nogrant: ["لم تُمنح إجازة", ""],
  pending_paper: ["بانتظار الأصل الموقّع", "warn"], open_hourly: ["خروج زمني مفتوح (لم تُثبَّت مدته)", "info"], approved: ["مُعتمدة", "ok"], rejected: ["مرفوضة", "bad"], cancelled: ["ملغاة", ""],
};
const DEAD = ["rejected", "cancelled", "closed_nogrant"];
const SICK_OPEN = ["referred", "awaiting_report"];
const DEGREES = [["prep", "دون الإعدادية"], ["secondary", "إعدادية"], ["diploma", "دبلوم"], ["bachelor", "بكالوريوس"], ["hdip", "دبلوم عالي"], ["master", "ماجستير"], ["phd", "دكتوراه"]];
const UNPAID_KINDS = {
  short: { n: "لعدم توفر رصيد اعتيادي", law: "م 43 من قانون الخدمة المدنية: إجازة بلا راتب لمن لم يستحق إجازة اعتيادية إذا اقتضت الضرورة" },
  spouse: { n: "مصاحبة الزوج/الزوجة خارج العراق", law: "م 44 من قانون الخدمة المدنية: بموافقة الوزير، مرة واحدة خلال مدة وجود الزوج في مكان واحد" },
  long: { n: "طويلة الأمد براتب اسمي", law: "م 27/أولاً من قانون الموازنة رقم (13) لسنة 2023 وضوابط وزارة المالية" },
  other: { n: "لأسباب خاصة بقرار الوزير أو المخوّل", law: "بقرار الوزير أو من يخوّله وفق التعليمات النافذة" },
};
const UK_KEY = { short: "Short", spouse: "Spouse", long: "Long", other: "Other" };
const uk = k => { const P = LV(), c = UK_KEY[k]; return { n: UNPAID_KINDS[k].n, law: P["u" + c + "Law"] || UNPAID_KINDS[k].law, auth: P["u" + c + "Auth"] || "" }; };
const typeLaw = t => (["long5", "carer"].includes(t) && LV()[t + "Law"]) || TYPES[t]?.law || "";
const tn = l => (TYPES[l.type]?.n || l.type) + (l.type === "unpaid" && UNPAID_KINDS[l.unpaidKind] ? " — " + UNPAID_KINDS[l.unpaidKind].n : "");
const stPill = s => pill(...(ST[s] || [s, ""]));
/* موافقة المسؤول المباشر */
const supName = sp => sp.empId ? (emp(sp.empId)?.name || "المسؤول المباشر") : "مدير المركز";
const supPill = l => { const sp = l.sup; if (!sp || l.status !== "pending_paper" && sp.status === "pending") return "";
  const w = sp.at ? " · " + supAt(sp.at) : "";
  return sp.status === "approved" ? pill("وافق المسؤول المباشر" + w, "ok") : sp.status === "rejected" ? pill("رفضه المسؤول المباشر" + w, "bad") : pill("بانتظار موافقة المسؤول المباشر", "warn"); };
// وقت موافقة المسؤول المباشر مختصراً: 25/12 9:40 ص
const supAt = at => { const m = String(at || "").match(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/); if (!m) return ""; const h = +m[4]; return `${+m[3]}/${+m[2]} ${h % 12 || 12}:${m[5]} ${h < 12 ? "ص" : "م"}`; };
const supMine = l => ["pending_paper", "open_hourly"].includes(l.status) && l.sup?.status === "pending" && l.empId !== S.me.empId && (S.me.role === "manager" || S.me.ctr || l.sup.empId === S.me.empId);
const supProxy = l => S.me.role === "manager" && !!l.sup?.empId && l.sup.empId !== S.me.empId;   // موافقة المدير بدلًا عن مسؤول الشعبة
function supCard() {
  const L = S.d.leaves.filter(supMine).sort((a, c) => a.from.localeCompare(c.from));
  setTimeout(() => $$("[data-sup]").forEach(b => b.onclick = ev => { ev.stopPropagation(); supDecide(b.dataset.sup); }));
  if (!L.length) return "";
  return `<div class="card" style="border:2px solid var(--warn)"><h3>طلبات إجازة بانتظار موافقتك <span class="pill warn">${L.length}</span></h3>${S.me.role === "manager" && L.some(supProxy) ? `<p class="hint">تظهر لك أيضاً الطلبات المعلّقة لدى مسؤولي الشعب، لتوافق عليها بدلاً عنهم إن تعذّرت موافقتهم (إجازة، أو لم ينتبهوا). تُسجَّل الموافقة باسمك.</p>` : ""}${table(["الموظف", "النوع", "الفترة", "المدة", ""], L.map(l => `<tr><td>${person(emp(l.empId), supProxy(l) ? "لدى مسؤول الشعبة: " + supName(l.sup) : undefined)}</td><td>${pill(tn(l), "info")}</td><td>${fmt(l.from)}${l.to && l.to !== l.from ? `<div class="small muted">إلى ${fmt(l.to)}</div>` : ""}</td><td><b>${dur(l)}</b></td><td><button class="btn sm" data-sup="${l.id}">مراجعة</button></td></tr>`))}</div>`;
}
function supDecide(id) {
  const l = S.d.leaves.find(x => x.id === id), e = emp(l.empId) || {};
  modal({ title: `طلب إجازة ${esc(tn(l))} — ${esc(e.name)}`, size: "sm",
    body: `${supProxy(l) ? `<div class="lmsg info">هذا الطلب بانتظار مسؤول الشعبة <b>${esc(supName(l.sup))}</b>. موافقتك هنا بدلاً عنه بصفتك مدير المركز، وتُسجَّل باسمك.</div>` : ""}<p>${esc(e.jobTitle || "")} / ${esc(deptName(e.deptId))}</p><p><b>الفترة:</b> ${fmt(l.from)}${l.type === "hourly" ? ` الساعة ${esc(l.time || "")} لمدة ${l.hours} ساعة` : " إلى " + fmt(l.to) + " — " + dur(l)}</p>${l.sub ? `<p><b>البديل:</b> ${esc(l.sub)}</p>` : ""}${l.reason && !["sick", "longsick", "maternity", "childcare", "iddah"].includes(l.type) ? `<p><b>السبب:</b> ${esc(l.reason)}</p>` : ""}
      <label class="small"><b>ملاحظة</b> (إلزامية عند الرفض)</label><textarea name="note"></textarea>
      <div class="toolbar" style="margin:12px 0 0"><button class="btn ok" data-d="1">موافقة</button><button class="btn bad" data-d="0">رفض</button></div>`,
    onMount: bg => $$("[data-d]", bg).forEach(b => b.onclick = guard(async () => {
      const ok = b.dataset.d === "1", note = $('[name="note"]', bg).value.trim();
      if (!ok && !note) throw new Error("اكتب سبب الرفض");
      b.disabled = true;
      try { await api("POST", "/api/leave/sup", { id, ok, note }); } finally { b.disabled = false; }
      bg.closest(".modal-bg").remove(); await load(); render(); toast(ok ? "تمت الموافقة، وأُرسل الطلب إلى الموارد البشرية" : "تم رفض الطلب");
    })) });
}
const isF = e => e?.gender === "أنثى";
const arDig = s => String(s ?? "").replace(/[0-9]/g, d => "٠١٢٣٤٥٦٧٨٩"[d]);

// تحويل سجلات الإصدار السابق (أسماء عربية للأنواع وحالة pending) إلى البنية الجديدة
const OLD_TYPES = { "اعتيادية": "regular", "زمنية": "hourly", "طارئة": "emergency", "مرضية": "sick", "أمومة": "maternity", "رعاية طفل": "childcare", "عِدّة": "iddah", "دراسية": "study", "حج أو زيارة": "hajj", "بدون راتب": "unpaid" };
function normLeaves() {
  S.d.leaves = (S.d.leaves || []).map(l => {
    if (TYPES[l.type] && l.history) return l;
    const x = { ...l, type: TYPES[l.type] ? l.type : OLD_TYPES[l.type] || "regular" };
    if (x.status === "pending") x.status = "pending_paper";
    if (x.substituteId && !x.sub) x.sub = emp(x.substituteId)?.name || "";
    if (x.type === "sick" && !x.sickBasis) x.sickBasis = x.sickKind === "form" ? "form" : "letter";
    if (x.days == null && x.type !== "hourly") x.days = leaveDays(x.type, x.from, x.to).days;
    x.history = x.history || [];
    return x;
  });
}

/* ---------- الأيام والأرصدة ---------- */
const offDay = s => !isWorkday(s);
function countDays(from, to, calendar) { let n = 0; for (let s = from; s <= to; s = addDays(s, 1)) if (calendar || !offDay(s)) n++; return n; }
function leaveDays(type, from, to) {
  const P = LV();
  if (!from || !to || to < from) return { days: 0, note: "" };
  if (TYPES[type]?.cal || P.holidayMode === "all") { const n = countDays(from, to, true); return { days: n, note: `المدة ${n} يوماً (تقويمية).` }; }
  if (P.holidayMode === "none") { const n = countDays(from, to, false); return { days: n, note: `المدة ${n} يوم دوام (لا تُحتسب أي عطلة).` }; }
  let a = from, b = to, lead = 0, trail = 0;
  while (a <= b && offDay(a)) { a = addDays(a, 1); lead++; }
  while (b >= a && offDay(b)) { b = addDays(b, -1); trail++; }
  if (a > b) return { days: 0, note: "الفترة كلها عطل." };
  const n = daysBetween(a, b) + 1, inner = n - countDays(a, b, false), p = [`المدة ${n} يوماً`];
  if (inner) p.push(`منها ${inner} يوم عطلة واقعة داخل الإجازة (تُحتسب)`);
  if (lead || trail) p.push(`واستُبعد ${lead + trail} يوم عطلة صادف ${lead && trail ? "بداية الإجازة ونهايتها" : lead ? "بداية الإجازة" : "نهاية الإجازة"}`);
  return { days: n, note: p.join("، ") + "." };
}
const yearsBetween = (a, b) => Math.max(0, daysBetween(a, b) / 365.25);
const balStart = e => e.balDate || e.hireDate || `${today().slice(0, 4)}-01-01`;
const ymAdd = (m, k) => { let y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1 + k; y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12; return `${y}-${String(mo + 1).padStart(2, "0")}`; };
const ymDays = m => new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
/* محاكاة رصيد الاعتيادية شهراً بشهر:
   - يُضاف الرصيد الشهري (monthLeaveCap) أول كل شهر، وما يتبقى منه آخر الشهر يُرحَّل إلى الرصيد المتراكم (حتى regularMax).
   - الاعتيادية تُخصم من الشهري أولاً، وما زاد عليه فمن المتراكم (ولا يُمنح إلا بطلب خطي).
   - احتساب غياب التأخير إجازة (lateAbs) يُخصم من الشهري فقط؛ وإن لم يكفِ بقي اليوم غياباً.
   - الزمنية (ومنها ساعات التأخر) تُستقطع من الرصيد الشهري (كل hoursPerDay ساعات = يوم)، فمجموع الاعتيادية والزمنية لا يتجاوز الشهري إلا بطلب خطي ومن المتراكم.
   - الاعتيادية خارج العراق تُستقطع من المتراكم.
   - ما زاد من المرضية على أرصدتها يُخصم من المتراكم ثم الشهري.
   extra: طلب يُضاف للمحاكاة (للتحقق قبل الحفظ). */
// أيام الإجازة بدون راتب (المعتمدة) في شهر
function unpaidDaysIn(e, m) {
  let n = 0; const a = m + "-01", z = m + "-" + String(ymDays(m)).padStart(2, "0");
  S.d.leaves.forEach(l => { if (l.empId !== e.id || l.type !== "unpaid" || l.status !== "approved" || l.to < a || l.from > z) return;
    const f = l.from > a ? l.from : a, t = l.to < z ? l.to : z; n += daysBetween(f, t) + 1; });
  return Math.min(n, ymDays(m));
}
function regSim(e, asOf = today(), extra = null, excludeId = null) {
  const P = LV(), start = balStart(e), M0 = Number(P.monthLeaveCap) || 0, H = Number(P.hoursPerDay) || 7, xid = extra ? extra.id || "__new" : null;
  const L = S.d.leaves.filter(l => l.empId === e.id && l.id !== excludeId && l.id !== xid && !DEAD.includes(l.status) && !SICK_OPEN.includes(l.status) && l.from >= start);
  if (extra) L.push({ ...extra, id: xid });
  const ev = [];
  L.forEach(l => {
    if (l.type === "regular") countedDates(l).forEach(d => ev.push({ d, k: l.lateAbs ? "late" : "day", n: 1, id: l.id }));
    else if (l.type === "abroad") countedDates(l).forEach(d => ev.push({ d, k: "abroad", n: 1, id: l.id }));
    else if (l.type === "hourly" && Number(l.hours)) ev.push({ d: l.from, k: "hrs", n: Number(l.hours), id: l.id });
    else if (l.type === "sick" && l.split?.reg) ev.push({ d: l.from, k: "sick", n: Number(l.split.reg), id: l.id });
  });
  S.d.attendance.forEach(a => { if (a.empId === e.id && a.date >= start) { const h = autoLateHour(a); if (h) ev.push({ d: a.date, k: "hrs", n: h, id: "late:" + a.date }); } });
  const sk = x => x.k === "late" ? x.d.slice(0, 7) + "-99" : x.d; // غياب التأخير يأخذ ما يتبقى من الشهري آخر الشهر فقط
  ev.sort((a, b) => sk(a).localeCompare(sk(b)));
  const sm = start.slice(0, 7), am = asOf.slice(0, 7), lastEv = ev.length ? ev[ev.length - 1].d.slice(0, 7) : sm, last = [am, lastEv, sm].sort().pop();
  let A = Number(e.openRegular ?? e.carryLeave ?? 0), M = 0, credit = 0, hAcc = 0, hDays = 0, hTot = 0, futA = 0, minA = A, out = null, i = 0;
  // الساعات الزمنية المتمتع بها قبل العمل بالنظام دين على الموظف: كل 7 ساعات يوم يُطرح من الرصيد الافتتاحي، والكسر يُكمَل مع الزمنيات اللاحقة
  const hDed = []; hAcc = Math.max(0, Number(e.openHours) || 0); while (hAcc >= H - 1e-9) { hAcc -= H; hDays++; A -= 1; hDed.push({ d: start, id: "open", src: "a" }); } minA = A;
  const draws = {}, dr = (id, f, x) => { (draws[id] ||= { m: 0, a: 0, short: 0, mon: {} })[f] += x; };
  for (let m = sm; m <= last; m = ymAdd(m, 1)) {
    const sd = +start.slice(8, 10) || 1;
    credit = m === sm && sd > 1 ? Math.floor(M0 * (ymDays(m) - sd + 1) / ymDays(m)) : M0;
    if (!P.unpaidCreditMonthly) { const ud = unpaidDaysIn(e, m); if (ud) credit = Math.max(0, Math.floor(credit * (ymDays(m) - ud) / ymDays(m))); } // أيام بدون راتب لا يُستحق عنها رصيد
    M = credit;
    const fut = m > am;
    const takeA = (id, x) => { A -= x; dr(id, "a", x); if (fut) futA += x; if (A < minA) minA = A; };
    const takeM = (id, x) => { M -= x; dr(id, "m", x); const o = draws[id].mon; o[m] = (o[m] || 0) + x; };
    while (i < ev.length && ev[i].d.slice(0, 7) <= m) {
      const x = ev[i++];
      if (x.k === "day") { const f = Math.min(x.n, Math.max(0, M)); if (f) takeM(x.id, f); if (x.n > f) takeA(x.id, x.n - f); }
      else if (x.k === "late") { const f = Math.min(x.n, Math.max(0, M)); if (f) takeM(x.id, f); if (x.n > f) dr(x.id, "short", x.n - f); }
      else if (x.k === "sick") { const f = Math.min(x.n, Math.max(0, Math.floor(A))); if (f) takeA(x.id, f); const g = x.n - f, h = Math.min(g, Math.max(0, M)); if (h) takeM(x.id, h); if (g > h) takeA(x.id, g - h); }
      else if (x.k === "abroad") takeA(x.id, x.n);
      else { // الزمنية (ومنها ساعات التأخيرات الأربع الأولى) تُجمع، وكلما بلغت hoursPerDay ساعات يُستقطع يوم كامل من المتراكم، فإن لم يتوفر فمن الشهري
        hTot += x.n; hAcc += x.n;
        while (hAcc >= H - 1e-9) { hAcc -= H; hDays++; const src = A >= 1 - 1e-9 || M < 1 - 1e-9 ? "a" : "m"; if (src === "a") takeA(x.id, 1); else takeM(x.id, 1); hDed.push({ d: x.d, id: x.id, src }); } }
    }
    if (m === am) out = { A, M, credit };
    if (m < last) A = Math.min(Number(P.regularMax) || 1e9, A + M); // ترحيل المتبقي من الشهري إلى المتراكم
  }
  if (!out) out = { A: Number(e.openRegular ?? e.carryLeave ?? 0), M: 0, credit: 0 };
  const accum = +(out.A - futA).toFixed(2), monthly = +out.M.toFixed(2);
  return { accum, monthly, credit: out.credit, regular: +(accum + monthly).toFixed(2), minA, draws, xid, hourlyAcc: +hAcc.toFixed(2), hourlyDays: hDays, hourlyTotal: hTot, hDed };
}
function balances(e, asOf = today(), excludeId = null) {
  const P = LV(), start = balStart(e);
  const L = S.d.leaves.filter(l => l.empId === e.id && l.id !== excludeId && !DEAD.includes(l.status) && l.from >= start);
  const R = regSim(e, asOf, null, excludeId), lateH = autoLateHours(e.id, start, asOf);
  const yrs = Math.floor(yearsBetween(start, asOf));
  let sf = Number(e.openSickFull || 0) + yrs * P.sickFullPerYear, sh = Number(e.openSickHalf || 0) + yrs * P.sickHalfPerYear;
  L.filter(l => l.type === "sick" && l.split).forEach(l => { sf -= l.split.full; sh -= l.split.half; });
  const yr = asOf.slice(0, 4);
  const emerg = L.filter(l => l.type === "emergency" && l.from.startsWith(yr)).reduce((a, l) => a + (l.days || 0), 0);
  return { lateHours: lateH, hourlyTotal: R.hourlyTotal, hourlyDays: R.hourlyDays, hourlyAcc: R.hourlyAcc, regular: R.regular, accum: R.accum, monthly: R.monthly, monthCredit: R.credit,
    sickFull: sf, sickHalf: sh, emergencyLeft: P.emergencyPerYear - emerg,
    childcareUsed: Number(e.childcareCount || 0) + L.filter(l => l.type === "childcare").length, hajjUsed: !!e.hajjUsed || L.some(l => l.type === "hajj") };
}
// أيام الغياب الناتج عن تجاوز عدد التأخيرات (لم يُقدَّم عنها طلب احتساب بعد)
function lateAbsDays(e, months = 2) {
  const out = [], m0 = today().slice(0, 7);
  for (let k = 0; k < months; k++) { const m = ymAdd(m0, -k);
    S.d.attendance.filter(a => a.empId === e.id && a.date.startsWith(m) && lateExcess(a)).forEach(a => {
      if (!S.d.leaves.some(l => l.empId === e.id && l.type === "regular" && !DEAD.includes(l.status) && l.from <= a.date && a.date <= l.to)) out.push(a.date); }); }
  return out.sort();
}
// للتوافق مع بقية النظام
function balance(e) { const b = balances(e); return { ...b, left: b.regular }; }
function sick5y(e, from, excludeId) {
  const start = addDays(from, -1826); let f = 0, h = 0;
  S.d.leaves.filter(l => l.empId === e.id && l.id !== excludeId && l.type === "sick" && l.split && !DEAD.includes(l.status) && l.from >= start).forEach(l => { f += l.split.full; h += l.split.half; });
  return { f, h };
}
const overlaps = (e, from, to, excludeId) => S.d.leaves.filter(l => l.empId === e.id && l.id !== excludeId && !DEAD.includes(l.status) && !SICK_OPEN.includes(l.status) && !(l.to < from || l.from > to));

// الأيام المحتسبة فعلاً من إجازة (بعد استبعاد العطل في طرفيها)
function countedDates(l) {
  const out = []; if (!l.from || !l.to) return out; let a = l.from, b = l.to;
  if (!TYPES[l.type]?.cal && LV().holidayMode === "edges") { while (a <= b && offDay(a)) a = addDays(a, 1); while (b >= a && offDay(b)) b = addDays(b, -1); }
  for (let d = a; d <= b; d = addDays(d, 1)) if (TYPES[l.type]?.cal || LV().holidayMode !== "none" || !offDay(d)) out.push(d);
  return out;
}
// مجموع الاعتيادية والزمنية (بما فيها ساعات التأخر) في شهر — بالأيام
function monthUsage(e, m, excludeId) {
  const P = LV(); let reg = 0, hrs = autoLateHours(e.id, m + "-01", m + "-31");
  S.d.leaves.filter(l => l.empId === e.id && l.id !== excludeId && !DEAD.includes(l.status) && !SICK_OPEN.includes(l.status)).forEach(l => {
    if (l.type === "regular") reg += countedDates(l).filter(d => d.startsWith(m)).length;
    if (l.type === "hourly" && l.from.startsWith(m)) hrs += Number(l.hours || 0); });
  return { reg, hrs, total: +(reg + hrs / P.hoursPerDay).toFixed(2) };
}

/* ---------- الربط مع الدوام ---------- */
// هل الموظف مجاز (أو في حالة مرضية مفتوحة) في هذا اليوم؟ يُرجع نسخة للعرض: type = اسم النوع
function leaveOn(empId, s) {
  const l = S.d.leaves.find(l => l.empId === empId && ((l.status === "approved" && l.type !== "hourly" && l.from <= s && s <= l.to) ||
    (l.status === "referred" && l.from === s) || (l.status === "awaiting_report" && l.from <= s && s <= today())));
  return l ? { ...l, type: SICK_OPEN.includes(l.status) ? "حالة مرضية مفتوحة" : tn(l) } : null;
}
// عرض الأيام الكسرية بالأيام والساعات (الزمنية تُستقطع من الشهري)
const dayHrs = x => { const H = Number(LV().hoursPerDay) || 7, v = Math.max(0, Number(x) || 0), d = Math.floor(v + 1e-6), h = Math.round((v - d) * H); return h ? `${d} يوم و${h} ساعة` : `${d} يوم`; };
/* ---------- محرك الضوابط ---------- */
function validate(r) {
  const P = LV(), e = emp(r.empId), T = TYPES[r.type], err = [], warn = [], info = []; let days = 0, pay = "براتب تام", split = null, overCap = false;
  if (!e) return { err: ["اختر الموظف"], warn, info };
  if (T.female && !isF(e)) err.push("هذا النوع من الإجازات يخص الموظفات فقط.");
  if (r.type === "hourly") {
    const open = r.status === "open_hourly" || r.open;
    if (!r.from || (!r.hours && !open)) return { err: [open ? "حدّد التاريخ وساعة الخروج" : "حدّد التاريخ وعدد الساعات"], warn, info };
    r.to = r.from;
    if (offDay(r.from)) err.push("التاريخ المحدد عطلة.");
    if (open && !r.time) err.push("حدّد ساعة الخروج.");
    // منع صارم: الزمنية داخل الدوام الرسمي فقط، والموظف يسجّل خروجه في لحظته (لا مسبقاً ولا بأثر رجعي ولا خارج الدوام)
    const ws = toMin(cfg().workStart || "08:00"), we = toMin(cfg().workEnd || "14:30"), tm = r.time ? toMin(r.time) : null;
    if (tm != null && !r.fromInquiry && (tm < ws || tm >= we)) err.push(`ساعة الخروج (${r.time}) خارج الدوام الرسمي؛ الإجازة الزمنية تُقدَّم بين ${cfg().workStart} و${cfg().workEnd} فقط.`);
    if (tm != null && !r.fromInquiry && !open && +r.hours && tm >= ws && tm < we && r.hours > Math.ceil((we - tm) / 60 - 1e-9)) err.push(`المدة تتجاوز نهاية الدوام الرسمي (${cfg().workEnd}) لمن خرج الساعة ${r.time}.`);
    if (open && !r.byHR) { const nw = new Date(), nm = nw.getHours() * 60 + nw.getMinutes();
      if (r.from !== today()) err.push("الإجازة الزمنية تُسجَّل في يومها، لحظة الخروج.");
      else if (nm < ws || nm >= we) err.push(`لا تُقدَّم الإجازة الزمنية خارج الدوام الرسمي (${cfg().workStart}–${cfg().workEnd}).`);
      else if (tm != null && Math.abs(tm - nm) > 30) err.push("ساعة الخروج يجب أن تكون الساعة الحالية (بفارق لا يزيد على 30 دقيقة).");
    }
    if (open && S.d.leaves.some(l => l.empId === e.id && l.id !== r.id && l.status === "open_hourly")) err.push("للموظف خروج زمني مفتوح لم يُقفل بعد.");
    if (!open && (r.hours <= 0 || r.hours >= P.hoursPerDay)) err.push(`الإجازة الزمنية يجب أن تكون أقل من ${P.hoursPerDay} ساعات (يوم دوام كامل). للمدة الأطول قدّم إجازة اعتيادية.`);
    const m = r.from.slice(0, 7), hrsOf = (a, b) => S.d.leaves.filter(l => l.empId === e.id && l.id !== r.id && l.type === "hourly" && l.from >= a && l.from <= b && !DEAD.includes(l.status)).reduce((x, l) => x + Number(l.hours || 0), 0);
    // منع صارم: زمنية واحدة في اليوم، ولا تُحسب ساعات التأخير التلقائية ولا الزمنية الناتجة عن استفسار البصمة
    const same = S.d.leaves.filter(l => l.empId === e.id && l.id !== r.id && l.type === "hourly" && l.from === r.from && !l.fromInquiry && !DEAD.includes(l.status));
    if (same.length && !r.fromInquiry) err.push(`الإجازة الزمنية مرة واحدة في اليوم، وللموظف زمنية في هذا اليوم (${same.map(l => l.status === "open_hourly" ? "خروج مفتوح من الساعة " + l.time : l.hours + " ساعة").join("، ")}).`);
    const dayH = same.reduce((x, l) => x + Number(l.hours || 0), 0), lateMo = autoLateHours(e.id, m + "-01", m + "-31"), moH = hrsOf(m + "-01", m + "-31") + lateMo;
    if (+P.hourlyDayLimit && dayH + Number(r.hours) > P.hourlyDayLimit) err.push(`الحد الأعلى للإجازة الزمنية في اليوم ${P.hourlyDayLimit} ساعة${dayH ? ` (مستخدم في هذا اليوم: ${dayH})` : ""}.`);
    if (+P.hourlyMonthLimit && moH + Number(r.hours) > P.hourlyMonthLimit) err.push(`تجاوز سقف الإجازة الزمنية الشهري (${P.hourlyMonthLimit} ساعات). المستخدم هذا الشهر: ${moH} ساعة${lateMo ? `، منها ${lateMo} ساعة تأخر` : ""}.`);
    const hb = regSim(e, r.from, null, r.id), hs = regSim(e, r.from, { ...r }, r.id), hd = hs.draws[hs.xid] || { m: 0, a: 0 }, newAcc = hb.hourlyAcc + Number(r.hours), dd = Math.floor(newAcc / P.hoursPerDay);
    if (hs.minA < -1e-4 && hs.minA < hb.minA - 1e-4) err.push(`لا يتوفر رصيد يغطي الإجازة الزمنية (المتراكم ${num(hb.accum)} يوم، والشهري المتبقي ${dayHrs(hb.monthly)}).`);
    info.push(open ? `تُسجَّل ساعة الخروج الآن وتبقى العودة مفتوحة، ويُقفلها موظف الإجازات بحضور الموظف عند عودته فتُثبَّت المدة. الساعات تُجمع، وكل ${P.hoursPerDay} ساعات يُستقطع يوم من المتراكم (وإن لم يتوفر فمن الشهري). المجمّع حالياً ${num(hb.hourlyAcc)} ساعة.`
      : `تُجمع الساعات، وكل ${P.hoursPerDay} ساعات يُستقطع يوم كامل من الرصيد المتراكم (${num(hb.accum)} يوم قبل الطلب)، وإن لم يتوفر فمن الشهري. المجمّع قبل هذا الطلب ${num(hb.hourlyAcc)} ساعة.`);
    if (dd > 0 && !open) info.push(`بهذا الطلب تكتمل ${P.hoursPerDay} ساعات، فيُستقطع يوم واحد من الرصيد ويُشعَر الموظف وموظف الإجازات.`);
    warn.push(`الإجازة الزمنية لا تُسقط التأخير، وبصمة الانصراف تبقى إلزامية بين ${cfg().outFrom || "14:15"} و${cfg().outTo || "15:00"}.`);
  } else {
    if (!r.from || !r.to) return { err: ["حدّد تاريخ البداية والنهاية"], warn, info };
    if (r.to < r.from) return { err: ["تاريخ النهاية قبل تاريخ البداية"], warn, info };
    const ld = leaveDays(r.type, r.from, r.to); days = ld.days;
    if (!days) err.push("الفترة المحددة كلها عطل."); else info.push(ld.note);
    const ov = overlaps(e, r.from, r.to, r.id);
    if (ov.length) err.push("تتداخل مع إجازة أخرى للموظف: " + ov.map(l => tn(l) + " " + fmt(l.from) + "–" + fmt(l.to)).join("، "));
    const du = (S.d.duties || []).find(x => x.empId === e.id && x.from <= r.to && r.from <= (x.to || x.from));
    if (du) warn.push(`للموظف واجب رسمي مسجّل في ${fmt(du.from)} — راجع التعارض.`);
  }
  const b = balances(e, r.from, r.id), svcY = yearsBetween(e.hireDate || today(), r.from);
  switch (r.type) {
    case "regular": {
      if (r.lateAbs) { // احتساب غياب التأخير إجازة اعتيادية — من الرصيد الشهري فقط
        const a = S.d.attendance.find(x => x.empId === e.id && x.date === r.from);
        if (r.to !== r.from) err.push("يُقدَّم طلب احتساب غياب التأخير ليوم واحد.");
        if (!a || !lateExcess(a)) err.push("هذا اليوم ليس غياباً ناتجاً عن تجاوز عدد التأخيرات المسموح بها.");
      } else if (daysBetween(today(), r.from) < P.minNoticeDays) { if (r.byHR) warn.push(`الطلب مقدَّم بعد الموعد (تُقدَّم الاعتيادية قبل ${P.minNoticeDays} يوم على الأقل). يُسجَّل استثناءً من موظف الإجازات.`); else err.push(`يجب تقديم طلب الإجازة الاعتيادية قبل ${P.minNoticeDays} يوم على الأقل. أقرب تاريخ يمكنك طلبه: ${fmt(addDays(today(), P.minNoticeDays))}.`); }
      if (days > P.regularPerInstance) err.push(`لا يجوز منح أكثر من ${P.regularPerInstance} يوماً اعتيادية براتب تام دفعة واحدة.`);
      if (!days) break;
      const sb = regSim(e, r.from, null, r.id), ss = regSim(e, r.from, { ...r }, r.id), d = ss.draws[ss.xid] || { m: 0, a: 0, short: 0, mon: {} };
      if (!r.lateAbs) { // لا يُزاح غياب تأخير محتسب من الشهري: ما يأخذه الطلب منه يُعدّ من المتراكم
        const sh = S => Object.entries(S.draws).reduce((n, [k, x]) => k === S.xid ? n : n + x.short, 0), dl = sh(ss) - (sb.xid ? sh(sb) : Object.values(sb.draws).reduce((n, x) => n + x.short, 0));
        if (dl > 0) { const k = Math.min(dl, d.m); d.m -= k; d.a += k; const o = d.mon[r.from.slice(0, 7)]; if (o) d.mon[r.from.slice(0, 7)] = o - k; } }
      const monTxt = Object.entries(d.mon).filter(([, x]) => x > 0).map(([m, x]) => `${x} من ${MONTHS[+m.slice(5) - 1]}`).join(" و");
      if (r.lateAbs) {
        if (d.short) err.push(`لا يتوفر رصيد شهري في ${MONTHS[+r.from.slice(5, 7) - 1]} (المتبقي ${sb.monthly} يوم)، فيبقى اليوم غياباً. لا يُستقطع غياب التأخير من الرصيد المتراكم.`);
        else info.push(`يُستقطع يوم من الرصيد الشهري لـ ${MONTHS[+r.from.slice(5, 7) - 1]} (لا من المتراكم)، ويُعدّ اليوم إجازة اعتيادية بدل الغياب.`);
        break;
      }
      if (d.a && ss.minA < 0 && ss.minA < sb.minA) err.push(`الرصيد غير كافٍ: ${d.m ? `يغطي الرصيد الشهري ${d.m} يوم، و` : "لا يتبقى رصيد شهري، و"}الباقي ${d.a} يوم يتجاوز الرصيد المتراكم المتاح (${b.accum} يوم).`);
      else info.push(`يُستقطع ${d.m ? `${d.m} يوم من الرصيد الشهري (${monTxt})` : ""}${d.m && d.a ? " و" : ""}${d.a ? `${d.a} يوم من الرصيد المتراكم` : ""}.`);
      if (d.a) { overCap = true; const txt = `الطلب يتجاوز الرصيد الشهري (${P.monthLeaveCap} أيام) بـ ${d.a} يوم تُستقطع من الرصيد المتراكم.`;
        if (r.capOk) info.push(txt + " مُستثنى بطلب خطي.");
        else err.push(r.byHR ? txt + " لا يُسجَّل إلا بطلب خطي من الموظف (أشّر «استُلم طلب خطي») وتوفر رصيد متراكم." : `لا يتوفر لك رصيد شهري كافٍ (المتبقي ${dayHrs(sb.monthly)}). مجموع الاعتيادية والزمنية لا يتجاوز ${P.monthLeaveCap} أيام في الشهر. لتجاوزه قدّم طلباً خطياً إلى شعبة الموارد البشرية، ويُستقطع من رصيدك المتراكم إن توفر.`); }
      break; }
    case "abroad": {
      if (days > P.regularPerInstance) err.push(`لا يجوز منح أكثر من ${P.regularPerInstance} يوماً اعتيادية دفعة واحدة.`);
      if (days > P.abroadMax) { if (!r.committee) err.push(`صلاحية المركز ${P.abroadMax} يوماً خارج العراق؛ ما زاد عليها من صلاحية دائرة صحة كربلاء المقدسة. أدخل رقم وتاريخ كتاب موافقتها.`); else info.push(`تزيد على صلاحية المركز (${P.abroadMax} يوماً)؛ استناداً إلى موافقة دائرة صحة كربلاء المقدسة.`); }
      if (!days) break;
      const sb = regSim(e, r.from, null, r.id), ss = regSim(e, r.from, { ...r }, r.id);
      if (ss.minA < 0 && ss.minA < sb.minA) err.push(`الرصيد المتراكم غير كافٍ (المتاح ${b.accum} يوم). تُستقطع الإجازة خارج العراق من الرصيد المتراكم.`);
      else info.push(`تُستقطع ${days} يوم من الرصيد المتراكم (المتاح ${b.accum} يوم).`);
      break; }
    case "emergency":
      if (days > b.emergencyLeft) err.push(`تجاوز سقف الإجازة الطارئة السنوي (${P.emergencyPerYear} أيام). المتبقي ${b.emergencyLeft}.`);
      break;
    case "sick": {
      if (r.sickBasis === "form" && days > P.sickLetterAfterDays) warn.push(`المدة تزيد على ${P.sickLetterAfterDays} أيام؛ تُمنح عادةً بكتاب رسمي من الجهة الصحية لا على الاستمارة. تأكد من السند.`);
      let rest = days; const f = Math.max(0, Math.min(rest, b.sickFull, P.sickCaseFull)); rest -= f;
      const h = Math.max(0, Math.min(rest, b.sickHalf, P.sickCaseHalf)); rest -= h;
      let reg = 0; if (rest > 0) { reg = Math.max(0, Math.min(rest, Math.floor(b.regular))); rest -= reg; }
      split = { full: f, half: h, reg, unpaid: rest };
      const p = []; if (f) p.push(`${f} يوم براتب تام`); if (h) p.push(`${h} يوم بنصف راتب`); if (reg) p.push(`${reg} يوم من رصيد الاعتيادية`); if (rest) p.push(`${rest} يوم بدون راتب`);
      pay = p.join(" + "); info.push("التوزيع التلقائي: " + pay);
      if (rest > P.unpaidSickMax) err.push(`تجاوزت المدة الحد الأعلى للمرضية بدون راتب (${P.unpaidSickMax} يوماً). يُحال الموظف إلى اللجنة الطبية.`);
      else if (rest > 0) warn.push("نفدت أرصدة المرضية والاعتيادية؛ الأيام المتبقية بدون راتب.");
      const y5 = sick5y(e, r.from, r.id);
      if (y5.f + f > P.sick5yFull || y5.h + h > P.sick5yHalf) warn.push(`تجاوز سقف المرضية خلال خمس سنوات (${P.sick5yFull} تام / ${P.sick5yHalf} نصف).`);
      break; }
    case "longsick":
      if (!r.committee) err.push("تتطلب قرار لجنة طبية مختصة يثبت أن المرض مزمن أو خطير.");
      if (days > P.longSickMax) err.push(`الحد الأعلى ${P.longSickMax} يوماً براتب تام.`);
      break;
    case "prenatal": {
      if (days > P.maternityBefore) err.push(`ما قبل الوضع ${P.maternityBefore} يوماً، وتُجدَّد بطلب جديد لحين حدوث الولادة.`);
      if (r.birth && r.to > r.birth) err.push("تنتهي إجازة ما قبل الوضع بالولادة: آخر يوم فيها يوم الولادة.");
      const prev = S.d.leaves.find(x => x.empId === r.empId && x.id !== r.id && x.type === "prenatal" && !DEAD.includes(x.status) && x.to === addDays(r.from, -1));
      info.push(prev ? `تجديد لإجازة ما قبل الوضع السابقة (${fmt(prev.from)} – ${fmt(prev.to)}).` : `تُجدَّد لحين حدوث الولادة، وعند الولادة تُسجَّل من تفاصيل الإجازة («الولادة / التجديد») فتُنشأ «ما بعد الوضع».`);
      if (!r.report) warn.push("يُرفق تقرير طبي بتاريخ الولادة المتوقع.");
      break; }
    case "postnatal":
      if (!r.birth) err.push("أدخلي تاريخ الولادة: تبدأ إجازة ما بعد الوضع من اليوم التالي له.");
      else if (r.from !== addDays(r.birth, 1)) err.push(`تبدأ إجازة ما بعد الوضع من اليوم التالي لتاريخ الولادة (${fmt(addDays(r.birth, 1))}).`);
      if (days > P.maternityAfter) err.push(`ما بعد الوضع ${P.maternityAfter} يوماً براتب تام.`);
      if (!r.report) warn.push("يُرفق تقرير طبي بالولادة.");
      break;
    case "maternity":
      if (r.birth) {
        const pre = Math.max(0, daysBetween(r.from, r.birth)), post = daysBetween(r.birth, r.to) + 1;
        if (r.birth < r.from) err.push("تاريخ الولادة قبل بداية الإجازة: تبدأ الإجازة من يوم الولادة.");
        if (post > P.maternityAfter) err.push(`ما بعد الوضع ${P.maternityAfter} يوماً براتب تام (المطلوب ${post}).`);
        info.push(pre > P.maternityBefore ? `ما قبل الوضع ${pre} يوماً (${P.maternityBefore} يوماً وجُدّدت لحين حدوث الولادة)، وما بعده ${post} يوماً.` : `ما قبل الوضع ${pre} يوماً، وما بعده ${post} يوماً.`);
      } else {
        if (days > P.maternityBefore) err.push(`قبل الولادة تُمنح ${P.maternityBefore} يوماً، وتُجدَّد لحين حدوث الولادة. إن حدثت الولادة فأدخلي تاريخها لتُحسب ${P.maternityAfter} يوماً بعدها.`);
        info.push(`إجازة ما قبل الوضع. عند حدوث الولادة يُسجَّل تاريخها من تفاصيل الإجازة («تسجيل الولادة / التجديد») فتمتد ${P.maternityAfter} يوماً بعدها.`);
      }
      if (!r.report) warn.push("يُرفق تقرير طبي بتاريخ الولادة المتوقع.");
      break;
    case "childcare": {
      const max = r.twins ? P.childcareTwinsFull : P.childcareFull + P.childcareHalf;
      if (days > max) err.push(`الحد الأعلى ${max} يوماً.`);
      if (b.childcareUsed >= P.childcareMaxTimes) err.push(`استنفدت الموظفة عدد مرات رعاية الطفل المسموح بها (${P.childcareMaxTimes} مرات خلال الخدمة).`);
      if (r.twins) pay = "براتب تام (توأم)"; else { const f = Math.min(days, P.childcareFull), h = days - f; pay = `${f} يوم براتب تام` + (h ? ` + ${h} يوم بنصف راتب` : ""); split = { full: f, half: h }; }
      if (!r.birth) warn.push("أدخلي تاريخ ميلاد الطفل.");
      break; }
    case "iddah":
      if (days > P.iddahDays) err.push(`إجازة العدة ${P.iddahDays} يوماً براتب تام.`);
      if (!r.report) warn.push("يُرفق ما يؤيد الوفاة (شهادة الوفاة).");
      break;
    case "long5": {
      pay = P.long5Pay || "براتب اسمي";
      if (svcY < P.unpaidLongMinService) err.push(`تشترط خدمة فعلية لا تقل عن ${P.unpaidLongMinService} سنة. خدمة الموظف ${svcY.toFixed(1)} سنة.`);
      if (days > P.long5Years * 366) err.push(`الحد الأعلى ${P.long5Years} سنوات.`);
      if (!r.committee) warn.push("أدخل رقم وتاريخ كتاب الموافقة.");
      if (P.long5Auth) warn.push(`تتطلب موافقة ${P.long5Auth}.`);
      warn.push("تُحتسب للتقاعد بشرط تسديد التوقيفات التقاعدية كاملة، ولا يستحق الموظف خلالها كتب الشكر.");
      break; }
    case "carer": {
      pay = P.carerPay || "براتب تام";
      if (days > P.carerYears * 366) err.push(`الحد الأعلى ${P.carerYears} سنة.`);
      if (!r.committee) warn.push("أدخل رقم وتاريخ تقرير اللجنة الطبية بحالة الشخص من ذوي الإعاقة وكتاب الموافقة على التفرّغ.");
      if (P.carerAuth) warn.push(`تتطلب موافقة ${P.carerAuth}.`);
      info.push("يستحق المعيّن المتفرّغ كتب الشكر خلال الإجازة.");
      break; }
    case "study":
      if (!["bachelor", "hdip", "master", "phd"].includes(e.degree)) err.push("تشترط الإجازة الدراسية حصول الموظف على البكالوريوس في الأقل (حدّد «الشهادة» في ملف الموظف).");
      if (svcY < P.studyMinYears) err.push(`تشترط خدمة فعلية لا تقل عن ${P.studyMinYears} سنة. خدمة الموظف ${svcY.toFixed(1)} سنة.`);
      if (!r.committee) warn.push("يُدخل رقم قبول الجهة الدراسية وكتاب موافقة الوزارة.");
      break;
    case "hajj":
      if (P.hajjOnce && b.hajjUsed) err.push("تُمنح إجازة الحج مرة واحدة خلال الخدمة.");
      if (days > P.hajjDays) err.push(`مدة إجازة الحج ${P.hajjDays} يوماً.`);
      break;
    case "unpaid": {
      const k = r.unpaidKind || "", K = UNPAID_KINDS[k];
      if (!K) { err.push("اختر نوع الإجازة بدون راتب."); break; }
      info.push("السند: " + uk(k).law);
      pay = k === "long" ? "براتب اسمي" : "بدون راتب";
      if (k === "short") {
        const usedS = S.d.leaves.filter(l => l.empId === e.id && l.id !== r.id && l.type === "unpaid" && l.unpaidKind === "short" && !DEAD.includes(l.status)).reduce((n, l) => n + (l.days || 0), 0);
        if (usedS + days > P.unpaidShortCareer) err.push(`الحد الأعلى لهذا النوع ${P.unpaidShortCareer} يوماً (سنتان) خلال الخدمة الوظيفية. المستخدم ${usedS} يوماً.`);
        if (days > P.unpaidShortCenter) { if (!r.committee) err.push(`صلاحية المركز ${P.unpaidShortCenter} يوماً؛ ما زاد عليها يحتاج موافقة الجهة الأعلى. أدخل رقم وتاريخ كتاب الموافقة.`); else info.push(`تزيد على صلاحية المركز (${P.unpaidShortCenter} يوماً)؛ استناداً إلى موافقة الجهة الأعلى.`); }
        if (b.regular >= days) err.push(`للموظف رصيد اعتيادي (${b.regular} يوم) يكفي؛ تُمنح هذه الإجازة بلا راتب فقط عند عدم توفر الرصيد. قدّم إجازة اعتيادية.`);
        else if (b.regular >= 1) warn.push(`للموظف رصيد اعتيادي ${b.regular} يوم؛ الأَولى استنفاده أولاً.`);
      }
      if (k === "spouse") {
        if (P.unpaidSpouseMaxYears && days > P.unpaidSpouseMaxYears * 365) err.push(`الحد الأعلى ${P.unpaidSpouseMaxYears} سنة.`);
        if (!r.committee) warn.push("أدخل رقم وتاريخ كتاب يؤيد عمل الزوج أو إيفاده أو علاجه خارج العراق، وكتاب موافقة الوزير.");
        const prev = S.d.leaves.filter(l => l.empId === e.id && l.id !== r.id && l.type === "unpaid" && l.unpaidKind === "spouse" && !DEAD.includes(l.status));
        if (prev.length) warn.push(`للموظف إجازة مصاحبة سابقة (${prev.map(l => fmt(l.from)).join("، ")}). تُمنح مرة واحدة خلال مدة وجود الزوج في مكان واحد.`);
      }
      if (k === "long") {
        if (svcY < P.unpaidLongMinService) err.push(`تشترط خدمة فعلية لا تقل عن ${P.unpaidLongMinService} سنة. خدمة الموظف ${svcY.toFixed(1)} سنة.`);
        if (days > P.unpaidLongMaxYears * 366) err.push(`الحد الأعلى ${P.unpaidLongMaxYears} سنوات.`);
        warn.push("تُحتسب للتقاعد بشرط تسديد التوقيفات التقاعدية كاملة (حصة الدائرة وحصة الموظف)، ولا يُعيَّن بديل بعنوان الموظف المجاز، ولا تُحتسب الشهادة التي يحصل عليها خلالها لأغراض الوظيفة، ويُقدَّم كفيل إن كانت عليه التزامات مالية.");
        info.push("إذا قطع الموظف الإجازة لا تُسترجع الرواتب المستلمة.");
      }
      if (k === "other" && P.unpaidOtherMaxDays && days > P.unpaidOtherMaxDays) err.push(`الحد الأعلى في الضوابط ${P.unpaidOtherMaxDays} يوماً.`);
      if (uk(k).auth) warn.push(`تتطلب موافقة ${uk(k).auth}، فيُرفق كتاب الموافقة قبل الاعتماد.`);
      if (k !== "long") warn.push("مدة الإجازة بدون راتب لا تُحتسب خدمة لأغراض العلاوة والترفيع والتقاعد ما لم ينص القانون على خلاف ذلك، ولا يُستحق عنها رصيد اعتيادي.");
      break; }
  }
  if (["longsick", "study"].includes(r.type) || (P.dohApproveDays && days > P.dohApproveDays)) warn.push(`قد تتطلب هذه الإجازة مصادقة ${P.dohApproveAuth || "الجهة الأعلى"} وفق الصلاحيات المخوّلة.`);
  if (r.from && r.type !== "hourly") { // تغطية الوحدة
    const unit = activeEmps().filter(x => x.deptId === e.deptId); const tot = unit.length;
    if (tot > 1) { let mx = 0; for (let s = r.from; s <= (r.to || r.from); s = addDays(s, 1)) { const n = unit.filter(x => x.id !== e.id && leaveOn(x.id, s)).length + 1; mx = Math.max(mx, n / tot * 100); }
      if (mx > P.unitCoveragePct) warn.push(`تنبيه تغطية: ستصل نسبة المجازين في (${deptName(e.deptId)}) إلى ${Math.round(mx)}% (الحد ${P.unitCoveragePct}%).`); }
  }
  return { err, warn, info, days, pay, split, overCap };
}
function needsOrder(l) {
  const P = LV();
  if (l.type === "regular") return (l.days || 0) > P.orderMinRegularDays;
  if (["hourly", "emergency"].includes(l.type)) return false;
  if (l.type === "sick") return l.sickBasis === "letter";
  return true;
}
const msgs = v => [...v.info.map(x => `<div class="lmsg info">${esc(x)}</div>`), ...v.warn.map(x => `<div class="lmsg warn">⚠ ${esc(x)}</div>`), ...v.err.map(x => `<div class="lmsg err">✖ ${esc(x)}</div>`)].join("") + (v.err.length ? "" : `<div class="lmsg ok">✔ مستوفٍ للضوابط</div>`);
const hist = (l, act, note = "", extra = {}) => { l.history = [...(l.history || []), { by: S.me.name || S.me.username, role: roleLabel(S.me), act, note, at: new Date().toISOString(), ...extra }]; };
const saveLeave = async l => { if (l.wantOrder && !l.orderNo) l.orderBy = S.me.name || S.me.username; const s = await save("leaves", l); normLeaves(); return s; };  // orderBy = موظف الإجازات الذي أصدر الأمر (يُطبع أسفله)

/* ---------- جدول الإجازات ---------- */
const dur = l => l.status === "open_hourly" ? "مفتوحة" : l.type === "hourly" ? `${num(l.hours)} ساعة` : (SICK_OPEN.includes(l.status) || l.status === "closed_nogrant" ? "—" : `${num(l.days)} يوم`);
function leaveTable(L, showEmp = true) {
  return table([...(showEmp ? ["الموظف"] : []), "النوع", "الفترة", "المدة", "الراتب", "الحالة", "الأمر الإداري", ""], L.map(l => {
    const e = emp(l.empId);
    return `<tr>${showEmp ? `<td>${person(e, deptName(e?.deptId))}</td>` : ""}
      <td>${pill(tn(l), "info")}${l.lateAbs ? `<div class="small muted">عن غياب التأخير</div>` : ""}${l.type === "sick" && l.sickBasis ? `<div class="small muted">${l.sickBasis === "letter" ? "بكتاب رسمي" : "على الاستمارة"}</div>` : ""}</td>
      <td>${fmt(l.from)}${l.type === "hourly" ? (l.time ? ` <span class="small muted">${l.time}</span>` : "") : l.to !== l.from ? `<div class="small muted">إلى ${fmt(l.to)}</div>` : ""}</td>
      <td><b>${dur(l)}</b></td><td class="wrap small" style="min-width:120px">${esc(l.pay || "")}</td><td>${stPill(l.status)}${["pending_paper", "open_hourly"].includes(l.status) && l.sup ? `<div style="margin-top:3px">${supPill(l)}</div>` : ""}</td>
      <td>${l.orderNo ? `<span class="small">${esc(l.orderNo)}<br>${fmt(l.orderDate)}</span>` : l.status === "approved" ? `<span class="small muted">غير مطلوب</span>` : "—"}</td>
      <td><div style="display:flex;gap:4px;flex-wrap:wrap"><button class="btn sm sec" data-lv="${l.id}">تفاصيل</button>${l.orderNo ? `<button class="btn sm acc" data-lvprint="${l.id}">طباعة الأمر</button>` : ""}</div></td></tr>`;
  }), "لا توجد إجازات");
}
function bindLeaveRows(v) {
  $$("[data-lv]", v).forEach(b => b.onclick = ev => { ev.stopPropagation(); showLeave(b.dataset.lv); });
  $$("[data-lvprint]", v).forEach(b => b.onclick = ev => { ev.stopPropagation(); printOrder(b.dataset.lvprint); });
}

/* ---------- نموذج الطلب / التسجيل ---------- */
/* ---------- شاشة اختيار نوع الإجازة لموظف الإجازات (طلب سيف 2026-12-24) ---------- */
function pickLeaveType(pre = {}) {
  const P = LV(), G = [
    ["المرضية والطارئة", "var(--bad)", "", [["sick", "🩺", "استمارة / حالة مفاجئة"], ["longsick", "🏥", "بقرار لجنة طبية"], ["emergency", "🚨", `${P.emergencyPerYear} أيام سنوياً`]]],
    ["الأمومة والأسرة", "#b5832a", "fem", [["prenatal", "🤰", `${P.maternityBefore} يوماً`], ["postnatal", "🤱", `${P.maternityAfter} يوماً`], ["childcare", "👶", "أمومة خاصة"], ["iddah", "🕊️", "بشهادة الوفاة"]]],
    ["بكتاب جهة عليا", "var(--info)", "", [["hajj", "🕋", "مرة واحدة"], ["study", "🎓", "بموافقة الوزارة"], ["unpaid", "📄", "قصيرة / زوج / طويلة"], ["long5", "⏳", `${P.long5Years} سنوات ${P.long5Pay}`], ["carer", "🤝", P.carerYears == 2 ? "سنتان" : P.carerYears + " سنوات"]]],
    ["نيابةً عن الموظف (عند تعذّر تقديمه)", "#9aa5a2", "proxy", [["regular", "🌴", "من الرصيد الشهري"], ["hourly", "⏱️", "بالساعات"], ["abroad", "✈️", "من المتراكم"]]]];
  const short = { longsick: "مرضية طويلة", emergency: "طارئة", childcare: "رعاية طفل", long5: "طويلة الأمد", carer: "المعيّن المتفرّغ", hourly: "زمنية", abroad: "خارج العراق" };
  return modal({ title: "تسجيل إجازة — اختر النوع",
    body: `<div class="form" style="grid-template-columns:1fr;margin-bottom:12px"><div><label>الموظف</label><select name="empId">${empOptions(pre.empId)}</select></div></div>` +
      G.map(([h, c, k, L]) => `<div class="lp-g ${k ? "lp-" + k : ""}" style="--c:${c}"><div class="lp-h"><span class="lp-dot"></span>${h}</div><div class="lp-grid">${L.filter(([t]) => TYPES[t]).map(([t, i, sub]) =>
        `<button type="button" class="lp-b" data-lt="${t}"><i>${i}</i><span>${esc(short[t] || TYPES[t].n)}<small>${esc(sub)}</small></span></button>`).join("")}</div></div>`).join(""),
    onMount: el => {
      const sel = $("[name=empId]", el), upd = () => { const e = emp(sel.value); $(".lp-fem", el).classList.toggle("hide", !!e && !isF(e)); };
      sel.onchange = upd; upd();
      $$("[data-lt]", el).forEach(b => b.onclick = () => { const qb = S.qBack; S.qBack = null;
        editLeave({ ...pre, empId: sel.value || pre.empId, type: b.dataset.lt, picked: true, _qb: qb }); $("[data-x]", el).click(); });
    } });
}
function editLeave(pre = {}) {
  if (!pre.type && !pre.self && ["admin", "hr"].includes(S.me.role) && can("leaves")) return pickLeaveType(pre);
  const isEmp = !!pre.self || !["admin", "hr"].includes(S.me.role) || !can("leaves"); const byHR = !isEmp;
  const typeList = Object.entries(TYPES).filter(([k, t]) => !t.old && (byHR || SELF_TYPES.includes(k)));
  modal({
    title: byHR ? (pre.type === "sick" ? "تسجيل حالة مرضية (سحب استمارة أو حالة مفاجئة)" : "تسجيل إجازة") : "طلب إجازة جديد",
    body: `<div class="form">
      ${byHR ? `<div class="full"><label>الموظف <span class="req">*</span></label><select name="empId">${empOptions(pre.empId)}</select></div>` : ""}
      ${byHR && (pre.picked || pre.type === "sick") ? `<div class="full lp-sel"><input type="hidden" name="type" value="${esc(pre.type)}"><span>نوع الإجازة: <b>${esc(TYPES[pre.type].n)}</b></span>${pre.picked ? `<button type="button" class="btn sec sm" id="lpChg">تغيير</button>` : ""}</div>`
        : `<div><label>نوع الإجازة</label><select name="type">${opts(typeList.map(([k, t]) => [k, t.n]), pre.type || "regular")}</select></div>`}
      ${byHR ? "" : `<div class="full hint">للإجازات الأخرى (المرضية، الطارئة، الأمومة، الحج، الدراسية، بدون راتب…) راجع موظف الإجازات بالمستمسكات، وسيصلك إشعار عند تسجيلها.</div>`}
      <div id="wPath" class="full"><label>نوع الحالة المرضية</label><select name="path">${opts([["referral", "إحالة أثناء الدوام (سحب استمارة مرضية)"], ["sudden", "حالة مفاجئة (عملية / تدهور صحي) — بانتظار التقرير"]], "referral")}</select></div>
      <div><label id="lFrom">من تاريخ</label><input type="date" name="from" value="${pre.from || ""}"></div>
      <div id="wTo"><label>إلى تاريخ</label><input type="date" name="to" value="${pre.to || ""}"></div>
      <div id="wHours"><label>عدد الساعات</label><input type="number" name="hours" min="1" max="${(+LV().hourlyDayLimit || LV().hoursPerDay - 1)}" step="1"></div>
      <div id="wTime"><label id="lTime">من الساعة</label><input type="time" name="time" value="${byHR ? (cfg().workEnd > "13:00" ? "12:30" : "08:00") : new Date().toTimeString().slice(0, 5)}"></div>
      <div id="wSTime"><label>ساعة سحب الاستمارة</label><input type="time" name="stime"></div>
      <div id="wDest"><label>الجهة الصحية</label><select name="dest">${opts([["in", "داخل المركز"], ["out", "خارج المركز"]], "out")}</select></div>
      <div id="wDestN"><label>اسم الجهة الصحية</label><input name="destName" placeholder="مثال: مستشفى الحسين التعليمي"></div>
      <div id="wBirth"><label>تاريخ الولادة / ميلاد الطفل</label><input type="date" name="birth"></div>
      <div id="wTwins"><label>توأم؟</label><select name="twins">${opts([["", "لا"], ["1", "نعم"]], "")}</select></div>
      <div id="wUK" class="full"><label>نوع الإجازة بدون راتب</label><select name="unpaidKind">${opts([["", "— اختر —"], ...Object.entries(UNPAID_KINDS).filter(([k]) => k !== "long" || pre.unpaidKind === "long").map(([k, x]) => [k, x.n])], pre.unpaidKind || "")}</select></div>
      <div id="wComm"><label id="lComm">رقم وتاريخ قرار اللجنة الطبية / كتاب الموافقة</label><input name="committee"></div>
      <div id="wRep"><label>رقم التقرير الطبي / المستند المؤيد</label><input name="report"></div>
      <div id="wAddr"><label>العنوان خلال الإجازة / الهاتف</label><input name="addr"></div>
      <div id="wSub" class="full"><label id="lSub">البديل المقترح</label><select name="sub"></select></div>
      <div class="full"><label>السبب / الملاحظات</label><textarea name="reason"></textarea></div>
      ${byHR ? `<div class="full hide" id="wCap"><label style="display:flex;gap:8px;align-items:center;font-weight:700;color:var(--bad)"><input type="checkbox" name="capOk" style="width:auto"> استُلم طلب خطي لتجاوز الرصيد الشهري (الاستقطاع من الرصيد المتراكم)</label></div>` : ""}
      ${byHR ? `<div class="full" id="wDirect"><label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" name="direct" style="width:auto"> إدخال إجازة معتمدة مسبقاً (أرشفة لإجازة سابقة موقّعة ورقياً)</label></div>` : ""}
      <div class="full" id="chk"></div></div>`,
    ok: byHR ? "تسجيل" : "تقديم الطلب",
    onMount: el => {
      const g = n => $(`[name="${n}"]`, el), show = (id, on) => $("#" + id, el).classList.toggle("hide", !on);
      if (pre.picked) {   // الإغلاق أو «تغيير» يعود إلى شاشة اختيار النوع
        const back = () => setTimeout(() => { if (pre._qb) S.qBack = pre._qb; pickLeaveType({ empId: g("empId").value || pre.empId }); });
        $$("[data-x]", el).forEach(b => b.addEventListener("click", back)); el.addEventListener("mousedown", e => { if (e.target === el) back(); });
        $("#lpChg", el).onclick = () => $("[data-x]", el).click(); }
      const upd = () => {
        const t = g("type").value, sk = t === "sick", eId = byHR ? g("empId").value : S.me.empId, e = emp(eId);
        ["wPath", "wDest", "wDestN"].forEach(i => show(i, sk)); show("wSTime", sk && g("path").value === "referral");
        show("wTo", !sk && t !== "hourly"); show("wHours", t === "hourly" && byHR); show("wTime", t === "hourly"); $("#lTime", el).textContent = byHR ? "من الساعة" : "ساعة الخروج";
        show("wBirth", ["prenatal", "postnatal", "maternity", "childcare"].includes(t)); show("wTwins", t === "childcare");
        show("wComm", ["longsick", "study", "unpaid", "abroad", "long5", "carer"].includes(t)); show("wUK", t === "unpaid");
        $("#lComm", el).textContent = t === "abroad" ? "رقم وتاريخ كتاب موافقة دائرة الصحة (لما زاد على صلاحية المركز)" : t === "unpaid" ? "رقم وتاريخ كتاب الموافقة / المستند المؤيد" : "رقم وتاريخ قرار اللجنة الطبية / كتاب الموافقة"; show("wRep", ["maternity", "iddah", "longsick"].includes(t));
        show("wSub", !sk && t !== "hourly"); show("wAddr", !sk); $("#wDirect", el) && show("wDirect", !sk);
        $("#lFrom", el).textContent = sk ? (g("path").value === "referral" ? "تاريخ سحب الاستمارة" : "تاريخ الانقطاع عن الدوام") : t === "hourly" ? "التاريخ" : "من تاريخ";
        const P = LV(); if (g("from").value && !g("to").value) { const fx = { prenatal: P.maternityBefore, maternity: P.maternityBefore, iddah: P.iddahDays, hajj: P.hajjDays }[t]; if (fx) g("to").value = addDays(g("from").value, fx - 1); }
        { const cd = { prenatal: P.maternityBefore, postnatal: P.maternityAfter, iddah: P.iddahDays, hajj: P.hajjDays, childcare: g("twins")?.value ? P.childcareTwinsFull : P.childcareFull + P.childcareHalf }[t];   // لا يسمح التقويم بتجاوز السقف
          g("to").max = cd && g("from").value ? addDays(g("from").value, cd - 1) : ""; g("to").min = g("from").value || ""; }
        if (t === "postnatal" && g("birth").value && g("birth").value !== el.dataset.mb) { el.dataset.mb = g("birth").value; g("from").value = addDays(g("birth").value, 1); g("to").value = addDays(g("birth").value, P.maternityAfter); }
        // البديل: من نفس الوحدة، والمجاز في الفترة غير متاح
        if (e) { const from = g("from").value, to = t === "hourly" ? from : (g("to").value || from), cur = g("sub").value;
          const mates = activeEmps().filter(x => x.deptId === e.deptId && x.id !== e.id).sort((a, b) => a.name.localeCompare(b.name, "ar"));
          $("#lSub", el).textContent = `البديل المقترح (من ${deptName(e.deptId)})`;
          g("sub").innerHTML = mates.length ? `<option value="">— اختر —</option>` + mates.map(x => { const busy = from && overlaps(x, from, to).find(l => l.type !== "hourly");
            return `<option value="${esc(x.name)}" ${busy ? "disabled" : ""} ${cur === x.name && !busy ? "selected" : ""}>${esc(x.name)} — ${esc(x.jobTitle || "")}${busy ? ` (مجاز ${fmt(busy.from)}–${fmt(busy.to)})` : ""}</option>`; }).join("") : `<option value="">لا يوجد موظفون آخرون في هذه الوحدة</option>`; }
        const ok = $("[data-ok]", el.closest(".modal-bg"));
        if (sk) { const ov = e && g("from").value ? overlaps(e, g("from").value, g("from").value) : [], si = e ? sickInfo(e) : null;
          $("#chk", el).innerHTML = (si ? `<div class="lmsg ok">رصيد المرضية المتاح لهذه الحالة: <b>${num(si.nowF)}</b> يوم براتب تام و<b>${num(si.nowH)}</b> بنصف راتب، ثم ${num(si.reg)} يوم من الاعتيادية.${si.open ? " <b>للموظف حالة مرضية مفتوحة أصلاً.</b>" : ""}</div>` : "") + `<div class="lmsg info">${g("path").value === "referral" ? `تُسجَّل الإحالة الآن فلا يُعدّ الموظف غائباً، وعند عودة الاستمارة يُسجَّل ما منحته الجهة الصحية (على الاستمارة، أو بكتاب رسمي، أو لم تُمنح إجازة). إذا لم تُعد خلال ${LV().sickFormOverdueDays} يوم يظهر تنبيه.` : "تُسجَّل الحالة الآن فلا يُعدّ الموظف غائباً، وعند وصول التقرير والكتاب تُعتمد الإجازة بأثر رجعي ويصدر الأمر الإداري."}</div>${ov.length ? `<div class="lmsg err">✖ للموظف إجازة أو حالة مسجّلة في هذا التاريخ.</div>` : ""}`;
          ok.disabled = !e || !g("from").value || ov.length > 0; return; }
        const r = read(); if (!r.from) { $("#chk", el).innerHTML = `<div class="lmsg info">السند: ${esc(TYPES[t].law)}</div>`; ok.disabled = true; return; }
        const v = validate(r); $("#chk", el).innerHTML = `<div class="lmsg info">السند: ${esc(TYPES[t].law)}</div>` + msgs(v);
        $("#wCap", el) && $("#wCap", el).classList.toggle("hide", !v.overCap);
        ok.disabled = v.err.length > 0 || (v.overCap && g("direct")?.checked && !g("capOk")?.checked);
      };
      const read = () => { const t = g("type").value; return { empId: byHR ? g("empId").value : S.me.empId, type: t, from: g("from").value, to: t === "hourly" ? g("from").value : g("to").value, hours: t === "hourly" && byHR ? Number(g("hours").value) : 0, time: t === "hourly" ? g("time").value : "", open: t === "hourly" && !byHR,
        birth: g("birth").value, twins: !!g("twins").value, unpaidKind: t === "unpaid" ? g("unpaidKind").value : "", capOk: !!g("capOk")?.checked, committee: g("committee").value.trim(), report: g("report").value.trim(), addr: g("addr").value.trim(), sub: g("sub").value, reason: g("reason").value.trim(), byHR }; };
      el._read = read;
      $$("input,select,textarea", el).forEach(i => { i.addEventListener("change", upd); i.addEventListener("input", upd); }); upd();
    },
    onOk: async el => {
      const g = n => $(`[name="${n}"]`, el);
      if (g("type").value === "sick") return createSickCase(el);
      const r = el._read(), v = validate(r); if (v.err.length) throw new Error("الطلب غير مستوفٍ للضوابط");
      const direct = byHR && g("direct")?.checked;
      const l = { ...r, days: v.days, pay: v.pay, split: v.split, status: direct ? "approved" : r.open ? "open_hourly" : "pending_paper", history: [] }; delete l.open;
      if (pre.self && ["admin", "hr"].includes(S.me.role)) l.selfReq = true;
      if (direct) l.archived = true;
      hist(l, direct ? "إدخال إجازة معتمدة مسبقاً (أرشفة)" : byHR ? "تسجيل الطلب من موظف الإجازات" : l.status === "open_hourly" ? `تقديم إجازة زمنية: خروج الساعة ${l.time} والعودة مفتوحة` : "تقديم الطلب");
      if (direct && needsOrder(l)) l.wantOrder = true;
      const s = await saveLeave(l); render();
      if (s.status === "open_hourly") { modal({ title: "سُجّل خروجك ✔", size: "sm", body: `<div class="lmsg info">سُجّل خروجك الساعة <b>${esc(s.time)}</b> بتاريخ ${fmt(s.from)}، ووقت العودة مفتوح.<br>عند عودتك راجع موظف الإجازات ليُقفل الخروج ويثبّت المدة بحضورك، ثم تُملأ الاستمارة وتُوقَّع.${s.sup ? `<br>أُرسل الطلب إلى مسؤولك المباشر (<b>${esc(supName(s.sup))}</b>) للموافقة.` : ""}</div>` }); return; }
      if (!direct) { const b = balances(emp(s.empId)); modal({ title: "تم تسجيل الطلب ✔", size: "sm",
        body: `<div class="lmsg info">الخطوات التالية:<br>1. املأ استمارة الوزارة الخاصة بالإجازة.<br>2. ${s.sup ? `ينتظر الطلب موافقة مسؤولك المباشر (<b>${esc(supName(s.sup))}</b>) في النظام، ` : ""}واحصل على توقيع المسؤول المباشر ثم المدير على الاستمارة.<br>3. سلّم الأصل الموقّع إلى شعبة الموارد البشرية.</div>
        ${["regular", "hourly"].includes(s.type) ? `<div class="lmsg ok">بعد هذا الطلب: الرصيد الشهري <b>${b.monthly}</b> يوم · الرصيد المتراكم <b>${b.accum}</b> يوم</div>` : ""}` }); }
      else toast("سُجّلت الإجازة المعتمدة" + (s.orderNo ? " وصدر الأمر " + s.orderNo : ""));
    }
  });
}

/* ---------- الخروج الزمني المفتوح: يسجّله موظف الإجازات وقت الخروج، ويقفله ويثبّت مدته عند العودة ---------- */
function openHourly() {
  const nowT = new Date().toTimeString().slice(0, 5);
  modal({
    title: "تسجيل خروج زمني مفتوح", ok: "تسجيل الخروج",
    body: `<div class="form"><div class="full"><label>الموظف <span class="req">*</span></label><select name="empId">${empOptions("")}</select></div>
      <div><label>التاريخ</label><input type="date" name="from" value="${today()}"></div><div><label>ساعة الخروج</label><input type="time" name="time" value="${nowT}"></div>
      <div class="full"><label>السبب / الملاحظات</label><input name="reason"></div>
      <div class="full"><div class="lmsg info">تُسجَّل ساعة الخروج الآن بلا مدة، ويصل الخروج إلى نظام إدارة المرضى خلال دقيقة فيوزّع مرضى المعالج. عند عودة الموظف افتح الطلب واضغط «إقفال وتثبيت المدة» وأدخل المدة الفعلية.</div></div></div>`,
    onOk: async el => {
      const g = n => $(`[name="${n}"]`, el), e = emp(g("empId").value);
      if (!e || !g("from").value || !g("time").value) throw new Error("حدّد الموظف والتاريخ وساعة الخروج");
      if (offDay(g("from").value)) throw new Error("التاريخ المحدد عطلة.");
      { const tm = toMin(g("time").value), ws = toMin(cfg().workStart || "08:00"), we = toMin(cfg().workEnd || "14:30"), nw = new Date(), nm = nw.getHours() * 60 + nw.getMinutes();
        // منع صارم: الخروج المفتوح يُسجَّل لحظة خروج الموظف، في يومه وأثناء الدوام الرسمي
        if (g("from").value !== today()) throw new Error("الخروج الزمني المفتوح يُسجَّل في يومه، لحظة خروج الموظف.");
        if (nm < ws || nm >= we) throw new Error(`لا يُسجَّل خروج زمني خارج الدوام الرسمي (${cfg().workStart}–${cfg().workEnd}).`);
        if (tm < ws || tm >= we) throw new Error(`ساعة الخروج خارج الدوام الرسمي (${cfg().workStart}–${cfg().workEnd}).`);
        if (Math.abs(tm - nm) > 30) throw new Error("ساعة الخروج يجب أن تكون الساعة الحالية (بفارق لا يزيد على 30 دقيقة)."); }
      if (S.d.leaves.some(l => l.empId === e.id && l.status === "open_hourly")) throw new Error("لهذا الموظف خروج زمني مفتوح لم يُقفل بعد.");
      const l = { empId: e.id, type: "hourly", from: g("from").value, to: g("from").value, hours: 0, time: g("time").value, days: 0, pay: "براتب تام", status: "open_hourly", byHR: true, reason: g("reason").value.trim(), history: [] };
      hist(l, "تسجيل خروج زمني مفتوح بلا مدة");
      const s = await saveLeave(l); toast("سُجّل الخروج"); render();
    }
  });
}
function closeHourly(id) {
  const l = S.d.leaves.find(x => x.id === id), e = emp(l.empId), rt = (S.d.syncret || []).find(x => x.leaveId === id), P = LV();
  let est = "";
  if (rt && l.time) { const [h, m] = l.time.split(":").map(Number), [h2, m2] = rt.at.slice(11, 16).split(":").map(Number), mins = (h2 * 60 + m2) - (h * 60 + m); if (mins > 0) est = mins; }
  modal({
    title: `إقفال الخروج الزمني — ${esc(e?.name)} <span class="small muted">${esc(l.ref)}</span>`, ok: "إقفال وتثبيت المدة", okClass: "ok",
    body: `<div class="form"><div class="full"><div class="lmsg info">خرج الساعة <b>${esc(l.time)}</b> بتاريخ ${fmt(l.from)}.${rt ? ` سُجّلت عودته في نظام المرضى الساعة <b>${esc(rt.at.slice(11, 16))}</b> (بواسطة ${esc(rt.by || "—")})${est ? ` — أي نحو <b>${est}</b> دقيقة` : ""}. للمقارنة فقط.` : " لم تُسجَّل عودته في نظام المرضى بعد."}</div></div>
      <div><label>ساعة العودة <span class="req">*</span></label><input type="time" name="back" value="${rt ? rt.at.slice(11, 16) : new Date().toTimeString().slice(0, 5)}"></div>
      <div><label>المدة المثبّتة (ساعات) <span class="req">*</span></label><input type="number" name="hours" min="1" max="${(+P.hourlyDayLimit || P.hoursPerDay - 1)}" step="1"><div class="hint" id="hh"></div></div>
      <div class="full"><label style="display:flex;gap:8px;align-items:center;font-weight:700"><input type="checkbox" name="present" style="width:auto"> أُقفل الخروج بحضور الموظف مقدّم الإجازة</label></div>
      <div class="full"><label>ملاحظة</label><input name="note"></div><div class="full" id="chk"></div></div>`,
    onMount: el => { const g = n => $(`[name="${n}"]`, el);
      const fromBack = () => { const m = toMin(g("back").value) - toMin(l.time); $("#hh", el).textContent = m > 0 ? `مدة الخروج ${Math.floor(m / 60)} ساعة و${m % 60} دقيقة` : "ساعة العودة قبل ساعة الخروج"; if (m > 0) g("hours").value = Math.max(1, Math.ceil(m / 60 - 1e-9)); };
      const upd = () => { const ok = $("[data-ok]", el.closest(".modal-bg")), h = Number(g("hours").value);
        if (!h) { $("#chk", el).innerHTML = ""; ok.disabled = true; return; } const v = validate({ ...l, hours: h, status: "pending_paper" }); $("#chk", el).innerHTML = msgs(v); ok.disabled = v.err.length > 0 || !g("present").checked; };
      g("back").addEventListener("change", () => { fromBack(); upd(); }); g("back").addEventListener("input", () => { fromBack(); upd(); });
      $$("input", el).forEach(i => { i.addEventListener("input", upd); i.addEventListener("change", upd); }); fromBack(); upd(); },
    onOk: async el => {
      const g = n => $(`[name="${n}"]`, el), h = Number(g("hours").value), x = { ...l, history: [...(l.history || [])] }, v = validate({ ...l, hours: h, status: "pending_paper" });
      if (!h || v.err.length) throw new Error("المدة تخالف الضوابط");
      if (!g("present").checked) throw new Error("يُقفل الخروج بحضور الموظف مقدّم الإجازة");
      if (!g("back").value || toMin(g("back").value) <= toMin(l.time)) throw new Error("ساعة العودة يجب أن تكون بعد ساعة الخروج");
      Object.assign(x, { hours: h, days: 0, pay: v.pay || "براتب تام", status: "pending_paper", fromOpen: true, backTime: g("back").value, closedBy: S.me.name });
      hist(x, `إقفال الخروج الزمني بحضور الموظف: عاد الساعة ${g("back").value}، وثُبّتت المدة ${h} ساعة`, g("note").value.trim());
      const s = await saveLeave(x);
      modal({ title: "أُقفل الخروج ✔", size: "sm", body: `<div class="lmsg info">تُملأ استمارة الإجازة الزمنية وتُوقَّع (المسؤول المباشر ثم المدير)، وتُعتمد بعد تسليم الأصل الموقّع.</div>` }); render();
    }
  });
}

/* ---------- الحالات المرضية ---------- */
async function createSickCase(el) {
  const g = n => $(`[name="${n}"]`, el), e = emp(g("empId").value), path = g("path").value, from = g("from").value;
  if (!e || !from) throw new Error("حدّد الموظف والتاريخ");
  const c = { empId: e.id, type: "sick", from, to: from, days: 0, pay: "", status: path === "referral" ? "referred" : "awaiting_report",
    sickCase: { path, time: path === "referral" ? g("stime").value : "", dest: g("dest").value, destName: g("destName").value.trim() }, reason: g("reason").value.trim(), history: [] };
  hist(c, path === "referral" ? `سحب استمارة مرضية وإحالة إلى ${c.sickCase.dest === "in" ? "جهة داخل المركز" : "جهة خارج المركز"}${c.sickCase.destName ? " (" + c.sickCase.destName + ")" : ""}` : "تسجيل حالة مرضية مفاجئة بانتظار التقرير");
  const s = await saveLeave(c); S.sub.lv = "sick"; location.hash = "#/leaves"; render(); toast("سُجّلت الحالة المرضية");
}
const sickOverdue = l => l.status === "referred" && daysBetween(l.from, today()) >= LV().sickFormOverdueDays;
function sickOutcome(id) {
  const l = S.d.leaves.find(x => x.id === id), e = emp(l.empId), c = l.sickCase || {}, ref = c.path === "referral";
  modal({
    title: `نتيجة الحالة المرضية — ${esc(e?.name)} <span class="small muted">${esc(l.ref)}</span>`, ok: "حفظ النتيجة", okClass: "ok",
    body: `<div class="form"><div class="full"><label>ما الذي منحته الجهة الصحية؟</label><select name="kind">
      ${ref ? `<option value="form">إجازة على الاستمارة مباشرة (بلا أمر إداري)</option>` : ""}<option value="letter" ${ref ? "" : "selected"}>إجازة بكتاب رسمي (يصدر أمر إداري استناداً إليه)</option>${ref ? `<option value="none">لم تُمنح إجازة (عاد إلى الدوام)</option>` : ""}</select></div>
      <div class="wd"><label>من تاريخ</label><input type="date" name="from" value="${l.from}"></div><div class="wd"><label>إلى تاريخ</label><input type="date" name="to"></div>
      <div class="wl"><label>الجهة الصحية مُصدرة الكتاب</label><input name="inst" value="${esc(c.destName || "")}"></div><div class="wl"><label>رقم الكتاب</label><input name="no"></div><div class="wl"><label>تاريخ الكتاب</label><input type="date" name="date"></div>
      <div class="full"><label>ملاحظة</label><input name="note"></div><div class="full" id="chk"></div></div>`,
    onMount: el => { const g = n => $(`[name="${n}"]`, el); const upd = () => { const k = g("kind").value, none = k === "none";
        $$(".wd", el).forEach(x => x.classList.toggle("hide", none)); $$(".wl", el).forEach(x => x.classList.toggle("hide", k !== "letter"));
        const ok = $("[data-ok]", el.closest(".modal-bg"));
        if (none) { $("#chk", el).innerHTML = `<div class="lmsg info">يُغلق الملف دون أي خصم أو تسجيل على الموظف.</div>`; ok.disabled = false; return; }
        if (!g("from").value || !g("to").value) { $("#chk", el).innerHTML = `<div class="lmsg info">حدّد فترة الإجازة الممنوحة.</div>`; ok.disabled = true; return; }
        const v = validate({ id, empId: l.empId, type: "sick", from: g("from").value, to: g("to").value, sickBasis: k });
        $("#chk", el).innerHTML = msgs(v) + (k === "letter" ? `<div class="lmsg ok">سيصدر أمر إداري استناداً إلى الكتاب.</div>` : ""); ok.disabled = v.err.length > 0; };
      $$("input,select", el).forEach(i => { i.addEventListener("change", upd); i.addEventListener("input", upd); }); upd(); },
    onOk: async el => {
      const g = n => $(`[name="${n}"]`, el), k = g("kind").value, note = g("note").value.trim(), x = { ...l };
      if (k === "none") { x.status = "closed_nogrant"; hist(x, "عادت الاستمارة: لم تُمنح إجازة", note); await saveLeave(x); toast("أُغلقت الحالة دون إجازة"); render(); return; }
      if (k === "letter" && (!g("inst").value.trim() || !g("no").value.trim() || !g("date").value)) throw new Error("أدخل الجهة الصحية ورقم الكتاب وتاريخه");
      const v = validate({ id, empId: l.empId, type: "sick", from: g("from").value, to: g("to").value, sickBasis: k }); if (v.err.length) throw new Error("النتيجة تخالف الضوابط");
      Object.assign(x, { from: g("from").value, to: g("to").value, days: v.days, pay: v.pay, split: v.split, sickBasis: k, status: "approved" });
      if (k === "letter") x.letter = { inst: g("inst").value.trim(), no: g("no").value.trim(), date: g("date").value };
      hist(x, k === "letter" ? `منح إجازة بكتاب ${x.letter.inst} المرقم (${x.letter.no}) في ${fmt(x.letter.date)}` : "منح إجازة على الاستمارة المرضية", note);
      if (needsOrder(x)) x.wantOrder = true;
      const s = await saveLeave(x); await syncLeaveAttendance(s); toast(s.orderNo ? "اعتُمدت وصدر الأمر الإداري " + s.orderNo : "اعتُمدت الإجازة المرضية"); render();
    }
  });
}
// ما قبل الوضع: تجديده بطلب جديد، أو تسجيل الولادة فتنتهي به في يوم الولادة وتُنشأ «ما بعد الوضع» من اليوم التالي
function matBirth(id) {
  const l = S.d.leaves.find(x => x.id === id), e = emp(l.empId), P = LV();
  modal({
    title: `ما قبل الوضع — ${esc(e?.name)}`, size: "sm", ok: "حفظ", okClass: "ok",
    body: `<div class="form" style="grid-template-columns:1fr"><div><label>الإجراء</label><select name="k"><option value="birth">حدثت الولادة</option><option value="renew">لم تحدث الولادة: تجديد ${P.maternityBefore} يوماً</option></select></div>
      <div class="wb"><label>تاريخ الولادة الفعلي</label><input type="date" name="birth" value="${l.birth || ""}"></div><div><label>رقم وتاريخ التقرير الطبي</label><input name="rep" value=""></div><div id="chk"></div></div>`,
    onMount: el => { const upd = () => { const k = $("[name=k]", el).value, b = $("[name=birth]", el).value; $$(".wb", el).forEach(x => x.classList.toggle("hide", k !== "birth"));
      if (k === "renew") { const f = addDays(l.to, 1); $("#chk", el).innerHTML = `<div class="lmsg info">يُسجَّل طلب «ما قبل الوضع» جديد من <b>${fmt(f)}</b> إلى <b>${fmt(addDays(f, P.maternityBefore - 1))}</b> ويصدر له أمر عند اعتماده.</div>`; return; }
      if (!b) { $("#chk", el).innerHTML = ""; return; }
      const f = addDays(b, 1); $("#chk", el).innerHTML = `${b < l.to ? `<div class="lmsg warn">تنتهي إجازة ما قبل الوضع في يوم الولادة ${fmt(b)} بدل ${fmt(l.to)}.</div>` : ""}<div class="lmsg info">يُسجَّل طلب «ما بعد الوضع» من <b>${fmt(f)}</b> إلى <b>${fmt(addDays(f, P.maternityAfter - 1))}</b> (${P.maternityAfter} يوماً) ويصدر له أمر عند اعتماده.</div>`; };
      $$("input,select", el).forEach(i => i.oninput = i.onchange = upd); upd(); },
    onOk: async el => {
      const k = $("[name=k]", el).value, b = $("[name=birth]", el).value, rep = $("[name=rep]", el).value.trim();
      const mk = async (type, from, n, extra) => { const r = { empId: l.empId, type, from, to: addDays(from, n - 1), report: rep || l.report, ...extra };
        const v = validate(r); if (v.err.length) throw new Error(v.err[0]);
        const x = { ...r, days: v.days, pay: v.pay, status: "pending_paper", history: [] }; hist(x, type === "postnatal" ? `تسجيل إجازة ما بعد الوضع (الولادة في ${fmt(b)})` : `تجديد إجازة ما قبل الوضع (تتمة الطلب ${l.ref || ""})`); return saveLeave(x); };
      if (k === "renew") { await mk("prenatal", addDays(l.to, 1), P.maternityBefore, {}); toast("سُجّل طلب التجديد"); render(); return; }
      if (!b) throw new Error("أدخل تاريخ الولادة"); if (b < l.from) throw new Error("تاريخ الولادة قبل بداية الإجازة");
      const x = { ...l, history: [...(l.history || [])], birth: b };
      if (b < l.to) { x.to = b; x.days = daysBetween(l.from, b) + 1; hist(x, `انتهت بالولادة في ${fmt(b)} (${x.days} يوماً)`); } else hist(x, `حدثت الولادة في ${fmt(b)}`);
      // تجديدات ما قبل الوضع التي تبدأ بعد الولادة تُلغى (انتهت الحاجة إليها)
      for (const y of S.d.leaves.filter(y => y.empId === l.empId && y.type === "prenatal" && y.id !== l.id && y.from > b && !DEAD.includes(y.status))) { const z = { ...y, history: [...(y.history || [])], status: "cancelled" }; hist(z, `أُلغيت لحدوث الولادة في ${fmt(b)}`); await saveLeave(z); }
      await saveLeave(x); await mk("postnatal", addDays(b, 1), P.maternityAfter, { birth: b }); toast("سُجّلت الولادة وطلب ما بعد الوضع"); render();
    }
  });
}
// بعد اعتماد إجازة بأثر رجعي: تحويل «غائب» في أيامها إلى إجازة (حذف سجل الغياب)
async function syncLeaveAttendance(l) {
  if (l.status !== "approved" || l.type === "hourly") return;
  const ids = S.d.attendance.filter(a => a.empId === l.empId && a.date >= l.from && a.date <= l.to && a.status === "غائب" && !a.in).map(a => a.id);
  for (const id of ids) { try { await del("attendance", id); } catch (e) { } }
}

/* ---------- تفاصيل الإجازة وتسجيل الاستمارة ---------- */
function showLeave(id) {
  const l = S.d.leaves.find(x => x.id === id); if (!l) return; const e = emp(l.empId) || {}, clerk = can("leaves");
  const reg = clerk && l.status === "pending_paper", canCancel = clerk && l.status === "approved", P = LV();
  const v = l.status === "pending_paper" ? validate({ ...l, capOk: true }) : null, bA = balances(e), rt = (S.d.syncret || []).find(x => x.leaveId === l.id);
  const row = (k, x) => x ? `<tr><th style="width:170px">${k}</th><td class="wrap">${x}</td></tr>` : "";
  modal({
    title: `إجازة ${esc(tn(l))} ${stPill(l.status)}`,
    body: `<div class="tbl-wrap"><table class="nocard">${row("الموظف", `${esc(e.name)} (${esc(e.empNo)}) — ${esc(e.jobTitle || "")} / ${esc(deptName(e.deptId))}`)}
      ${row("الفترة", l.status === "open_hourly" ? `${fmt(l.from)} — خرج الساعة <b>${esc(l.time || "")}</b> ولم تُثبَّت مدة الخروج بعد` : SICK_OPEN.includes(l.status) ? fmt(l.from) + (l.sickCase?.time ? " " + l.sickCase.time : "") : `${fmt(l.from)}${l.type === "hourly" ? ` الساعة ${esc(l.time || "")}${l.backTime ? ` حتى ${esc(l.backTime)}` : ""} لمدة ${l.hours} ساعة` : " إلى " + fmt(l.to) + " — " + l.days + " يوم"}`)}
      ${row("وقت العودة في نظام المرضى", rt ? `<b>${esc(rt.at.slice(11, 16))}</b> — سجّله ${esc(rt.by || "—")} <span class="small muted">(للمقارنة فقط؛ القرار لموظف الإجازات)</span>` : "")}${row("الراتب", esc(l.pay))}${row("الحالة المرضية", l.sickCase ? `${l.sickCase.path === "referral" ? "إحالة أثناء الدوام" : "حالة مفاجئة"} — ${l.sickCase.dest === "in" ? "داخل المركز" : "خارج المركز"} ${esc(l.sickCase.destName || "")}` : "")}
      ${row("كتاب الجهة الصحية", l.letter ? `${esc(l.letter.inst)} المرقم (${esc(l.letter.no)}) في ${fmt(l.letter.date)}` : "")}
      ${row("تاريخ الولادة/الميلاد", l.birth ? fmt(l.birth) + (l.twins ? " (توأم)" : "") : "")}${row("اللجنة الطبية/الموافقة", esc(l.committee))}${row("التقرير/المستند", esc(l.report))}
      ${l.sup ? row("موافقة المسؤول المباشر", l.sup.status === "pending" ? `بانتظار موافقة <b>${esc(supName(l.sup))}</b> في النظام` : `${l.sup.status === "approved" ? "✔ وافق" : "✖ رفض"} <b>${esc(l.sup.by || supName(l.sup))}</b> في ${esc(fmt((l.sup.at || "").slice(0, 10)))} الساعة ${esc(supAt(l.sup.at).split(" ").slice(1).join(" "))}${l.sup.night ? " (بعد الدوام)" : ""}${l.sup.note ? ` — «${esc(l.sup.note)}»` : ""}`) : ""}
      ${row("البديل", esc(l.sub))}${row("العنوان/الهاتف", esc(l.addr))}${row("السبب", esc(l.reason))}${row("السند القانوني", esc(TYPES[l.type]?.law))}
      ${l.type === "regular" && !DEAD.includes(l.status) ? row("رصيد الاعتيادية", `قبل الإجازة: <b>${+(bA.regular + l.days).toFixed(2)}</b> — بعدها: <b>${bA.regular}</b> يوم <span class="small muted">(للنقل إلى الاستمارة)</span> · المتبقي: شهري ${bA.monthly} + متراكم ${bA.accum}`) : ""}
      ${l.lateAbs ? row("سبب الطلب", "احتساب الغياب الناتج عن التأخير إجازة اعتيادية (من الرصيد الشهري)") : ""}
      ${l.type === "hourly" && !DEAD.includes(l.status) ? row("الرصيد بعد الإجازة", `الشهري: <b>${dayHrs(bA.monthly)}</b> · المتراكم: <b>${bA.accum}</b> يوم <span class="small muted">(الزمنية تُستقطع من الشهري، كل ${P.hoursPerDay} ساعات = يوم)</span>`) : ""}
      ${l.capOk ? row("تجاوز الرصيد الشهري", "مُستثنى بطلب خطي (من الرصيد المتراكم)") : ""}
      ${l.type === "sick" && l.split ? row("رصيد المرضية بعد الإجازة", `تام: <b>${bA.sickFull}</b> — نصف: <b>${bA.sickHalf}</b>`) : ""}
      ${l.paper ? row("الاستمارة الوزارية", `${l.paper.formNo ? "رقم/تاريخ الاستمارة: " + esc(l.paper.formNo) + "<br>" : ""}المسؤول المباشر: ${esc(l.paper.head)} (${fmt(l.paper.headDate)})<br>المدير/المخوَّل: ${esc(l.paper.mgr)} (${fmt(l.paper.mgrDate)})`) : ""}
      ${row("الأمر الإداري", needsOrder(l) ? (l.orderNo ? esc(l.orderNo) + " في " + fmt(l.orderDate) : "يصدر عند الاعتماد") : "غير مطلوب — تُحفظ الاستمارة الموقّعة سنداً")}</table></div>
      ${reg ? `<div class="card" style="margin:12px 0 0;border-color:var(--acc)"><h3>تسجيل الاستمارة الوزارية الموقّعة</h3><div class="form">
        <div><label>رقم/تاريخ الاستمارة (إن وُجد)</label><input name="formNo"></div><div></div>
        <div><label>المسؤول المباشر الموقّع</label><input name="head" list="dlHeads" value="${esc(headFor(e))}"><datalist id="dlHeads">${signHeadList().map(h => `<option value="${esc(h.n)}">`).join("")}</datalist></div>
        <div><label>تاريخ توقيعه</label><input type="date" name="headDate" value="${today()}"></div>
        <div><label>المدير أو المخوَّل بالتوقيع</label><input name="mgr" list="dlMgrs" value="${esc(P.signMgrs[0] || "")}"><datalist id="dlMgrs">${P.signMgrs.map(n => `<option value="${esc(n)}">`).join("")}</datalist></div>
        <div><label>تاريخ توقيعه</label><input type="date" name="mgrDate" value="${today()}"></div>
        ${v && v.overCap ? `<div class="full"><label style="display:flex;gap:8px;align-items:center;font-weight:700;color:var(--bad)"><input type="checkbox" name="capOk" style="width:auto" ${l.capOk ? "checked" : ""}> استُلم طلب خطي لتجاوز الرصيد الشهري (${P.monthLeaveCap} أيام) والاستقطاع من الرصيد المتراكم</label></div>` : ""}</div></div>` : ""}
      ${v ? `<div style="margin-top:8px"><b class="small">إعادة التدقيق الآلي:</b>${v.warn.map(x => `<div class="lmsg warn">⚠ ${esc(x)}</div>`).join("")}${v.err.map(x => `<div class="lmsg err">✖ ${esc(x)}</div>`).join("")}${!v.err.length && !v.warn.length ? `<div class="lmsg ok">✔ مستوفٍ</div>` : ""}</div>` : ""}
      <div class="lhist">${(l.history || []).map(h => `<div>• ${esc(h.act)} — ${esc(h.by)} (${esc(h.role)}) — ${h.dateOnly ? fmt(h.at) : new Date(h.at).toLocaleString("ar-IQ")}${h.note ? ` — «${esc(h.note)}»` : ""}</div>`).join("")}</div>
      ${reg || canCancel || (clerk && (SICK_OPEN.includes(l.status) || l.status === "open_hourly")) || (S.me.empId === l.empId && l.status === "pending_paper") ? `<div style="margin-top:10px"><label class="small"><b>ملاحظة / هامش</b> (إلزامية عند الرفض)</label><textarea name="note"></textarea></div>
      <div class="toolbar" style="margin:10px 0 0">
        ${reg ? `<button class="btn ok" data-a="paper" ${v.err.length ? "disabled title='الطلب يخالف الضوابط'" : ""}>تسجيل واعتماد${needsOrder(l) ? " وإصدار الأمر" : ""}</button><button class="btn bad" data-a="reject">لم تُوقَّع / رُفضت ورقياً</button>` : ""}
        ${clerk && SICK_OPEN.includes(l.status) ? `<button class="btn ok" data-a="sick">تسجيل النتيجة</button>` : ""}
        ${clerk && l.type === "prenatal" && ["approved", "pending_paper"].includes(l.status) && !l.birth ? `<button class="btn" data-a="birth">الولادة / التجديد</button>` : ""}
        ${clerk && l.status === "open_hourly" ? `<button class="btn ok" data-a="closeh">إقفال وتثبيت المدة</button><button class="btn bad" data-a="cancelopen">إلغاء الخروج</button>` : ""}
        ${canCancel ? `<button class="btn bad" data-a="cancel">إلغاء / قطع الإجازة</button>` : ""}
        ${S.me.empId === l.empId && l.status === "pending_paper" ? `<button class="btn bad" data-a="withdraw">سحب الطلب</button>` : ""}</div>` : ""}
      ${l.orderNo ? `<div class="toolbar" style="margin:10px 0 0"><button class="btn acc" data-a="print">طباعة الأمر الإداري</button></div>` : ""}`,
    onMount: bg => {
      const note = () => $('[name="note"]', bg)?.value.trim() || "", close = () => bg.closest(".modal-bg").remove(), g = n => $(`[name="${n}"]`, bg);
      $$("[data-a]", bg).forEach(b => b.onclick = guard(async () => {
        const a = b.dataset.a, x = { ...l, history: [...(l.history || [])] };
        if (a === "print") return printOrder(l.id);
        if (a === "sick") { close(); return sickOutcome(l.id); }
        if (a === "birth") { close(); return matBirth(l.id); }
        if (a === "closeh") { close(); return closeHourly(l.id); }
        if (a === "cancelopen") { if (!note()) throw new Error("اكتب سبب الإلغاء"); x.status = "cancelled"; hist(x, "إلغاء الخروج الزمني المفتوح", note()); }
        if (a === "reject") { if (!note()) throw new Error("يجب كتابة سبب الرفض"); x.status = "rejected"; hist(x, "رفض", note()); }
        if (a === "withdraw") { x.status = "cancelled"; hist(x, "سحب الطلب من الموظف", note()); }
        if (a === "cancel") { if (!note()) throw new Error("اكتب سبب الإلغاء أو القطع"); x.status = "cancelled"; hist(x, "إلغاء/قطع الإجازة بعد الاعتماد", note()); }
        if (a === "paper") {
          if (!g("head").value.trim() || !g("mgr").value.trim() || !g("headDate").value || !g("mgrDate").value) throw new Error("أدخل أسماء الموقّعين وتواريخ التوقيع");
          const vv = validate({ ...l, capOk: true }); if (vv.err.length) throw new Error("الطلب يخالف الضوابط");
          if (vv.overCap && !g("capOk")?.checked) throw new Error("الإجازة تتجاوز الرصيد الشهري — لا تُعتمد إلا بطلب خطي وتوفر رصيد متراكم");
          if (vv.overCap) x.capOk = true;
          x.paper = { formNo: g("formNo").value.trim(), head: g("head").value.trim(), headDate: g("headDate").value, mgr: g("mgr").value.trim(), mgrDate: g("mgrDate").value, at: new Date().toISOString(), by: S.me.name };
          Object.assign(x, { days: vv.days, pay: vv.pay, split: vv.split, status: "approved" });
          x.history.push({ by: x.paper.head, role: "المسؤول المباشر (توقيع ورقي)", act: "تأييد على الاستمارة الوزارية", at: x.paper.headDate, dateOnly: true });
          x.history.push({ by: x.paper.mgr, role: "المدير/المخوَّل (توقيع ورقي)", act: "موافقة على الاستمارة الوزارية", at: x.paper.mgrDate, dateOnly: true });
          hist(x, "استلام الأصل الموقّع واعتماد الإجازة", note()); if (needsOrder(x)) x.wantOrder = true;
        }
        const s = await saveLeave(x); if (a === "paper") await syncLeaveAttendance(s); close();
        toast(a === "paper" ? (s.orderNo ? "اعتُمدت وصدر الأمر الإداري " + s.orderNo : "اعتُمدت الإجازة (لا تتطلب أمراً إدارياً)") : "تم"); render();
      }));
    }
  });
}

/* ---------- الأمر الإداري ---------- */
// أمر تخويل الصلاحيات النافذ في تاريخ معيّن (آخر أمر تاريخه لا يتجاوزه)، فيبقى الأمر القديم صحيحاً عند إعادة طباعته
function authFor(d) { return (LV().authOrders || []).filter(a => a.no && a.date && a.date <= d).sort((a, c) => c.date.localeCompare(a.date))[0] || null; }
function payText(l) { const sp = l.split; if (!sp) return l.pay; const parts = Object.entries(sp).filter(([, v]) => v > 0);
  if (parts.length === 1) return { full: "براتب تام", half: "بنصف راتب", reg: "تُحتسب من رصيد إجازته الاعتيادية", unpaid: "بدون راتب" }[parts[0][0]]; return "(" + l.pay + ")"; }
function printOrder(id) {
  // أمر الإجازة يُطبع بقالب الأمر الإداري نفسه الذي تصدره الموارد البشرية (letterHTML في letters.js): الترويسة والتوقيع و«نسخة منه إلى»
  const l = S.d.leaves.find(x => x.id === id), e = emp(l.empId) || {}, T = TYPES[l.type], P = LV(), cf = ltCfg(), who = isF(e) ? "السيدة" : "السيد";
  const main = `منح ${who} (${e.name || ""}${e.jobTitle ? " / " + e.jobTitle : ""}) إجازة ${T.n} لمدة (${l.days}) يوماً ${payText(l)}، للفترة من ${fmt(l.from)} ولغاية ${fmt(l.to)}${!l.letter && l.committee ? `، استناداً إلى (${l.committee})` : ""}.`;
  const au = authFor(l.orderDate || today()), auTxt = au ? `والصلاحيات المخوّلة لنا بموجب الأمر الإداري${au.from ? ` الصادر من (${au.from})` : ""} المرقم (${au.no}) في ${fmt(au.date)}` : "والصلاحيات المخوّلة لنا";
  const pre = l.letter ? `استناداً إلى كتاب (${l.letter.inst}) ذي العدد (${l.letter.no}) في ${fmt(l.letter.date)}، ${auTxt}، تقرر ما يأتي:` : `استناداً إلى أحكام ${typeLaw(l.type)}، ${auTxt}، تقرر ما يأتي:`;
  const body = [pre, `1. ${main}`, `2. على ${who} المباشرة ${isF(e) ? "بعملها" : "بعمله"} في اليوم التالي لانتهاء الإجازة وإشعار شعبة الموارد البشرية بذلك.`].join("\n");
  const cc = String(P.orderCopies || "").split("\n").map(s => s.trim()).filter(Boolean).map(s => s === "الموظف المعني" && isF(e) ? "الموظفة المعنية" : s);
  const by = l.orderBy || [...(l.history || [])].reverse().find(h => /اعتماد|الأمر|منح إجازة/.test(h.act || ""))?.by;
  printLetter({ type: "order", number: l.orderNo || "", date: l.orderDate || today(), showNo: !!l.orderNo, greet: "", close: "", body, cc,
    signerJob: P.orderSignTitle || "", signer: P.orderSignName || "", signerTitle: P.orderSignPost || "", font: cf.font || "Arial",
    createdBy: by || S.me?.name || "", createdAt: l.orderDate || today() });
}

/* ---------- الصفحات ---------- */
function pgLeaves(v) {
  const clerk = can("leaves"), admin = S.me.role === "admin" || clerk;
  // التبويبات القديمة صارت أزراراً داخل التبويبات الجديدة
  const old = { paper: ["due", "paper"], sick: ["due", "sick"], all: ["log", "list"], cal: ["log", "cal"], unpaid: ["log", "unpaid"], guide: ["rules", "guide"] }[S.sub.lv];
  if (old) { S.sub.lv = old[0]; if (old[0] === "due") S.sub.lvK = old[1]; else if (old[0] === "log") S.sub.lvv = old[1]; else S.sub.lvr = "guide"; }
  const T = clerk ? [["due", "المهام"], ["log", "السجل"], ["bal", "الأرصدة"]] : [["log", "السجل"], ["bal", "الأرصدة"]];
  let tab = curTab("lv", T[0][0]); if (tab !== "rules" && !T.some(x => x[0] === tab)) tab = S.sub.lv = T[0][0];
  const n = clerk ? lvTasks().filter(x => LK_ACT.includes(x.k)).length : 0;
  v.innerHTML = `<div class="tabbar"><div class="tabs">${T.map(([k, l]) => `<button data-tab="lv:${k}" class="${tab === k ? "on" : ""}">${l}${k === "due" && n ? ` <span class="pill warn">${n}</span>` : ""}</button>`).join("")}</div><button class="btn sm sec gear ${tab === "rules" ? "on" : ""}" data-tab="lv:rules">⚙ ${clerk ? "الضوابط" : "الدليل"}</button></div><div id="lvb"></div>`;
  ({ due: lvDue, log: lvLog, bal: lvBal, rules: clerk ? lvRulesSeg : lvGuide })[tab]($("#lvb"), admin);
  bindLeaveRows(v);
}
// مهام موظف الإجازات: ما ينتظر إجراءه، وبجانب كل طلب زر الإجراء
const LK = { paper: ["استلام الاستمارة", "", "الاستمارات المعلّقة"], open: ["إقفال", "acc", "خروج زمني مفتوح"], sick: ["تسجيل النتيجة", "ok", "الحالات المرضية المفتوحة"], unpaid: ["تفاصيل", "sec", "بدون راتب (تبدأ أو تنتهي خلال 30 يوماً)"], today: ["تفاصيل", "sec", "المجازون اليوم"] };
const LK_ACT = ["paper", "open", "sick"];
function lvTasks() {
  const t = today(), L = S.d.leaves, out = [];
  L.filter(l => l.status === "pending_paper").forEach(l => out.push({ l, k: "paper" }));
  L.filter(l => l.status === "open_hourly").forEach(l => out.push({ l, k: "open" }));
  L.filter(l => SICK_OPEN.includes(l.status)).forEach(l => out.push({ l, k: "sick" }));
  L.filter(l => l.type === "unpaid" && l.status === "approved" && l.to >= t && daysBetween(t, l.from > t ? l.from : l.to) <= 30).forEach(l => out.push({ l, k: "unpaid" }));
  L.filter(l => l.status === "approved" && l.type !== "hourly" && l.from <= t && l.to >= t).forEach(l => out.push({ l, k: "today" }));
  return out.map(x => ({ ...x, e: emp(x.l.empId) })).filter(x => x.e).sort((a, c) => a.l.from.localeCompare(c.l.from));
}
function lvRow(x) {
  const { l, e, k } = x, K = LK[k], t = today(), od = k === "sick" && sickOverdue(l);
  const when = k === "open" ? `خرج ${l.time || ""} · ${fmt(l.from)}` : k === "sick" ? `منذ ${daysBetween(l.from, t)} يوم` : ["today", "unpaid"].includes(k) ? (l.from > t ? `تبدأ ${fmt(l.from)}` : `تعود ${fmt(addDays(l.to, 1))}`) : l.to && l.to !== l.from ? `${fmt(l.from)} ← ${fmt(l.to)}` : fmt(l.from);
  const extra = k === "paper" ? supPill(l) : k === "sick" ? stPill(l.status) + (od ? " " + pill("متأخرة", "bad") : "") : "";
  return `<div class="tk-row" data-tq="${esc((e.name + " " + (e.empNo || "") + " " + (l.ref || "")).toLowerCase())}"><div class="grow" data-q="${e.id}" data-qc="lv">${person(e, e.jobTitle || deptName(e.deptId))}<div class="small muted tk-sub">${pill(tn(l), "info")} ${pill(when, od ? "bad" : k === "paper" ? "warn" : "")} ${["open", "sick"].includes(k) ? "" : `<span>${dur(l)}</span>`} ${extra}</div></div><button class="btn sm ${K[1]}" data-lvk="${k}" data-id="${l.id}">${K[0]}</button></div>`;
}
document.addEventListener("click", ev => { const b = ev.target.closest && ev.target.closest("[data-lvk]"); if (!b) return; b.dataset.lvk === "sick" ? sickOutcome(b.dataset.id) : showLeave(b.dataset.id); });
function lvDue(b) {
  const K = S.sub.lvK || "all", all = lvTasks(), isA = x => LK_ACT.includes(x.k);
  const cnt = k => all.filter(x => k === "all" ? isA(x) : x.k === k).length, L = all.filter(x => K === "all" ? isA(x) : x.k === K);
  const od = all.filter(x => x.k === "sick" && sickOverdue(x.l)).length;
  b.innerHTML = `<div class="actrow"><button class="btn sec ab-nd" id="nl">+ تسجيل إجازة</button><button class="btn sec ab-th" id="nh">خروج زمني مفتوح</button><button class="btn sec ab-ex" id="ns">+ حالة مرضية</button></div>
  ${od ? `<div class="lmsg err" style="margin-bottom:10px">⚠ ${od} استمارة مرضية لم تُعد بعد مرور ${LV().sickFormOverdueDays} يوم على سحبها. تابع مع الموظف.</div>` : ""}
  <div class="fcards">${[["all", "الكل"], ["paper", "الاستمارات"], ["open", "خروج مفتوح"], ["sick", "المرضية"], ["unpaid", "بدون راتب"], ["today", "المجازون اليوم"]].map(([k, l]) => `<button data-lvf="${k}" class="fc-${k} ${K === k ? "on" : ""}"><b>${cnt(k)}</b><span>${l}</span></button>`).join("")}</div>
  <input type="search" id="lvq" placeholder="ابحث باسم الموظف أو رقمه الوظيفي" style="margin-bottom:8px">
  <div class="card" style="padding:0" id="lvl">${L.length ? L.map(lvRow).join("") : `<div class="empty">${K === "all" ? "لا يوجد ما ينتظر إجراءك" : "لا يوجد"}</div>`}</div>
  <p class="hint">النقر على اسم الموظف يفتح نافذته السريعة. «استلام الاستمارة» يفتح الطلب لتسجيل الموقّعين، فتُعتمد الإجازة ويُخصم الرصيد ويصدر الأمر الإداري إن لزم. لا يُعتمد طلب قبل موافقة المسؤول المباشر في النظام (إن كان له حساب).</p>`;
  $("#nl", b).onclick = () => editLeave(); $("#nh", b).onclick = () => openHourly(); $("#ns", b).onclick = () => editLeave({ type: "sick" });
  $$("[data-lvf]", b).forEach(x => x.onclick = () => { S.sub.lvK = x.dataset.lvf; render(); });
  const q = $("#lvq", b), vis = () => $$(".tk-row", b).filter(r => r.style.display !== "none");
  q.oninput = () => { const s = q.value.trim().toLowerCase(); $$(".tk-row", b).forEach(r => r.style.display = !s || r.dataset.tq.includes(s) ? "" : "none"); };
  q.onkeydown = ev => { if (ev.key === "Enter") { const R = vis(); if (R.length === 1) $("[data-lvk]", R[0]).click(); } };
}
function lvLog(b, admin) {
  const V = S.sub.lvv || "list";
  b.innerHTML = `<div class="seg" style="grid-template-columns:repeat(3,1fr)">${[["list", "القائمة"], ["cal", "التقويم"], ["unpaid", "بدون راتب"]].map(([k, l]) => `<button data-lvv="${k}" class="${V === k ? "on" : ""}">${l}</button>`).join("")}</div><div id="lvlb"></div>`;
  $$("[data-lvv]", b).forEach(x => x.onclick = () => { S.sub.lvv = x.dataset.lvv; render(); });
  ({ list: lvAll, cal: lvCal, unpaid: lvUnpaid })[V]($("#lvlb", b), admin);
}
function lvRulesSeg(b, admin) {
  const R = S.sub.lvr || "rules";
  b.innerHTML = `<div class="seg" style="grid-template-columns:1fr 1fr">${[["rules", "الضوابط"], ["guide", "دليل الضوابط"]].map(([k, l]) => `<button data-lvr2="${k}" class="${R === k ? "on" : ""}">${l}</button>`).join("")}</div><div id="lvrb"></div>`;
  $$("[data-lvr2]", b).forEach(x => x.onclick = () => { S.sub.lvr = x.dataset.lvr2; render(); });
  (R === "guide" ? lvGuide : lvRules)($("#lvrb", b), admin);
}
// «مهامي» في الصفحة الأولى لموظف الإجازات
function lvHomeTasks() {
  const all = lvTasks(), G = LK_ACT.map(k => [k, all.filter(x => x.k === k)]).filter(g => g[1].length);
  return G.length ? `<h3 class="small">مهامي: ما ينتظر إجراءك</h3>` + G.map(([k, X]) => `<div class="tk-sec">${LK[k][2]} <span class="n">${X.length}</span></div><div class="card" style="padding:0;margin-bottom:10px">${X.slice(0, 6).map(lvRow).join("")}${X.length > 6 ? `<div class="tk-row"><a href="#/leaves" data-tabgo="lv:due" class="small">و${X.length - 6} آخرين…</a></div>` : ""}</div>`).join("") : `<div class="empty">لا يوجد ما ينتظر إجراءك</div>`;
}
function lvPaper(b) {
  const p = S.d.leaves.filter(l => l.status === "pending_paper").sort((a, c) => a.from.localeCompare(c.from));
  b.innerHTML = `<div class="toolbar lv-tb"><input type="search" id="refQ" class="big-q" placeholder="ابحث باسم الموظف أو رقمه الوظيفي عند استلام الاستمارة"><button class="btn sm" id="nl">+ تسجيل إجازة / حالة مرضية</button><button class="btn sec sm" id="nh">🚪 خروج زمني مفتوح</button></div>
  ${(() => { const o = S.d.leaves.filter(l => l.status === "open_hourly"); return o.length ? `<div class="card" style="border-color:var(--acc)"><h3>خروج زمني مفتوح بانتظار الإقفال (${o.length})</h3><div class="tbl-wrap">${table(["الموظف", "التاريخ", "ساعة الخروج", "عودته في نظام المرضى", ""], o.map(l => { const rt = (S.d.syncret || []).find(x => x.leaveId === l.id); return `<tr><td>${person(emp(l.empId), l.ref)}</td><td>${fmt(l.from)}</td><td><b>${esc(l.time || "")}</b></td><td>${rt ? esc(rt.at.slice(11, 16)) : "<span class=muted>لم يعد بعد</span>"}</td><td><button class="btn sm ok" data-lv="${l.id}">فتح / إقفال</button></td></tr>`; }), "")}</div></div>` : ""; })()}
  <p class="hint">طلبات قُدّمت في النظام وتنتظر تسليم استمارة الوزارة الأصلية موقّعة من المسؤول المباشر والمدير. لا يُعتمد طلب قبل موافقة المسؤول المباشر في النظام (إن كان له حساب). افتح الطلب وسجّل الموقّعين فتُعتمد الإجازة ويُخصم الرصيد ويصدر الأمر الإداري إن لزم.</p>
  <div class="card" style="padding:0" id="ppT">${leaveTable(p)}</div>`;
  const flt = () => { const q = $("#refQ").value.trim(); const L = q ? p.filter(l => { const e = emp(l.empId); return (e?.name || "").includes(q) || String(e?.empNo || "") === q || l.ref === q; }) : p;
    $("#ppT").innerHTML = leaveTable(L); bindLeaveRows($("#ppT")); return L; };
  $("#refQ").oninput = flt; $("#refQ").onkeydown = e => { if (e.key === "Enter") { const L = flt(); if (L.length === 1) showLeave(L[0].id); } }; $("#nl").onclick = () => editLeave(); $("#nh").onclick = () => openHourly(); bindLeaveRows(b);
}
function lvUnpaid(b) {
  const P = LV(), t = today(), clerk = can("leaves"), U = S.d.leaves.filter(l => l.type === "unpaid" && !DEAD.includes(l.status));
  const cur = U.filter(l => l.status === "approved" && l.from <= t && l.to >= t), soon = cur.filter(l => daysBetween(t, l.to) <= 30);
  const up = U.filter(l => l.from > t), pend = U.filter(l => l.status === "pending_paper"), past = U.filter(l => l.status === "approved" && l.to < t);
  const sumBy = {}; U.filter(l => l.status === "approved").forEach(l => { const d = daysBetween(l.from, l.to < t ? l.to : t) + 1; if (d > 0) sumBy[l.empId] = (sumBy[l.empId] || 0) + d; });
  const tot = Object.entries(sumBy).map(([id, d]) => ({ e: emp(id), d })).filter(x => x.e).sort((a, c) => c.d - a.d);
  b.innerHTML = `<div class="kpis">${kpi("في إجازة بدون راتب الآن", cur.length, "", "var(--info)")}${kpi("يعودون خلال 30 يوماً", soon.length, "", "var(--warn)")}${kpi("طلبات معلّقة", pend.length, "", "var(--acc)")}${kpi("إجازات قادمة", up.length)}</div>
  ${clerk ? `<div class="toolbar"><span class="grow"></span><button class="btn" id="nu">+ تسجيل إجازة بدون راتب</button></div>` : ""}
  <div class="card"><h3>الأنواع والضوابط المطبّقة</h3>
    <div class="prow"><span><b>${UNPAID_KINDS.short.n}</b><div class="small muted">${esc(uk("short").law)}${uk("short").auth ? " · الموافقة: " + esc(uk("short").auth) : ""}</div></span><b>حتى ${P.unpaidShortMax} يوماً</b></div>
    <div class="prow"><span><b>${UNPAID_KINDS.spouse.n}</b><div class="small muted">${esc(uk("spouse").law)}${uk("spouse").auth ? " · الموافقة: " + esc(uk("spouse").auth) : ""}</div></span><b>${P.unpaidSpouseMaxYears ? `حتى ${P.unpaidSpouseMaxYears} سنة` : "مدة وجود الزوج"}</b></div>
    <div class="prow"><span><b>${UNPAID_KINDS.long.n}</b><div class="small muted">${esc(uk("long").law)}${uk("long").auth ? " · الموافقة: " + esc(uk("long").auth) : ""}. خدمة فعلية ${P.unpaidLongMinService} سنة في الأقل، وتُحتسب للتقاعد بتسديد التوقيفات كاملة.</div></span><b>حتى ${P.unpaidLongMaxYears} سنوات</b></div>
    <div class="prow"><span><b>${UNPAID_KINDS.other.n}</b><div class="small muted">${esc(uk("other").law)}${uk("other").auth ? " · الموافقة: " + esc(uk("other").auth) : ""}</div></span><b>${P.unpaidOtherMaxDays ? `حتى ${P.unpaidOtherMaxDays} يوماً` : "حسب القرار"}</b></div>
    <div class="prow"><span><b>بعد نفاد المرضية والاعتيادية</b><div class="small muted">م 46: تُحتسب تلقائياً عند تسجيل المرضية، ثم اللجنة الطبية</div></span><b>حتى ${P.unpaidSickMax} يوماً</b></div>
    <p class="hint" style="margin-top:8px">مدة الإجازة بدون راتب لا تُحتسب خدمة للعلاوة والترفيع${P.unpaidCreditMonthly ? "" : "، ولا يُضاف عنها الرصيد الشهري للاعتيادية"}. راجع تاريخ استحقاق العلاوة والترفيع للموظف بعد عودته. القيم قابلة للتعديل من تبويب «الضوابط».</p></div>
  ${cur.length || up.length || pend.length ? `<h3 style="margin:6px 0 8px">الحالية والقادمة والمعلّقة</h3><div class="card" style="padding:0">${leaveTable([...cur, ...pend.filter(l => !cur.includes(l)), ...up.filter(l => !pend.includes(l))])}</div>` : ""}
  ${tot.length ? `<div class="card"><h3>أيام بدون راتب غير محتسبة خدمة (المعتمدة حتى اليوم)</h3><div class="tbl-wrap">${table(["الموظف", "الأيام", "تقريباً"], tot.map(x => `<tr><td>${person(x.e)}</td><td><b>${x.d}</b> يوم</td><td>${x.d >= 365 ? (x.d / 365).toFixed(1) + " سنة" : x.d >= 30 ? Math.floor(x.d / 30) + " شهر" : "—"}</td></tr>`))}</div></div>` : ""}
  ${past.length ? `<h3 style="margin:6px 0 8px">المنتهية</h3><div class="card" style="padding:0">${leaveTable(past.sort((a, c) => c.from.localeCompare(a.from)))}</div>` : ""}
  ${!U.length ? `<div class="empty">لا توجد إجازات بدون راتب مسجّلة.</div>` : ""}`;
  const n = $("#nu", b); if (n) n.onclick = () => editLeave({ type: "unpaid" });
  bindLeaveRows(b);
}
function lvSick(b) {
  const open = S.d.leaves.filter(l => SICK_OPEN.includes(l.status)), od = open.filter(sickOverdue);
  b.innerHTML = `${od.length ? `<div class="lmsg err" style="font-size:14px">⚠ ${od.length} استمارة مرضية لم تُعد بعد مرور ${LV().sickFormOverdueDays} يوم على سحبها. تابع مع الموظف.</div>` : ""}
  <div class="toolbar"><b>الحالات المرضية المفتوحة (${open.length})</b><span class="grow"></span><button class="btn" id="ns">+ تسجيل حالة مرضية</button></div>
  <div class="card" style="padding:0">${table(["الموظف", "نوع الحالة", "التاريخ", "الجهة الصحية", "المدة المنقضية", "الحالة", ""], open.map(l => { const e = emp(l.empId), c = l.sickCase || {}, d = daysBetween(l.from, today());
    return `<tr style="${sickOverdue(l) ? "background:var(--bad-soft)" : ""}"><td>${person(e, l.ref)}</td><td>${c.path === "referral" ? "إحالة أثناء الدوام" : "حالة مفاجئة"}</td><td>${fmt(l.from)} ${esc(c.time || "")}</td><td>${c.dest === "in" ? "داخل المركز" : "خارج المركز"}<div class="small muted">${esc(c.destName || "")}</div></td><td>${d} يوم ${sickOverdue(l) ? pill("متأخرة", "bad") : ""}</td><td>${stPill(l.status)}</td><td><button class="btn sm ok" data-out="${l.id}">تسجيل النتيجة</button></td></tr>`; }), "لا توجد حالات مفتوحة")}</div>
  <h3 style="margin:18px 0 8px">آخر الحالات المغلقة</h3><div class="card" style="padding:0">${leaveTable(S.d.leaves.filter(l => l.type === "sick" && l.sickCase && !SICK_OPEN.includes(l.status)).sort((a, c) => c.from.localeCompare(a.from)).slice(0, 10))}</div>`;
  $("#ns").onclick = () => editLeave({ type: "sick" }); $$("[data-out]", b).forEach(x => x.onclick = () => sickOutcome(x.dataset.out));
}
function lvAll(b) {
  const f = S.sub.laf || (S.sub.laf = {});
  const list = S.d.leaves.filter(l => { const e = emp(l.empId) || {}; return (!f.t || l.type === f.t) && (!f.s || l.status === f.s) && (!f.u || e.deptId === f.u) && (!f.q || (e.name || "").includes(f.q) || (l.ref || "").includes(f.q)) && (!f.m || l.from.startsWith(f.m) || l.to.startsWith(f.m)); }).sort((a, c) => (c.created || c.createdAt || c.from).localeCompare(a.created || a.createdAt || a.from));
  b.innerHTML = `<div class="toolbar"><input type="search" id="aq" placeholder="بحث بالاسم أو رقم الطلب" value="${esc(f.q || "")}"><select id="at">${opts(Object.entries(TYPES).map(([k, t]) => [k, t.n]), f.t, "كل الأنواع")}</select>
   <select id="as">${opts(Object.entries(ST).map(([k, s]) => [k, s[0]]), f.s, "كل الحالات")}</select><select id="au">${opts(S.d.departments.map(d => [d.id, d.name]), f.u, "كل الوحدات")}</select><input type="month" id="am" value="${f.m || ""}">
   <span class="grow"></span><span class="muted small">${list.length} سجل</span><button class="btn sec" id="ax">تصدير Excel</button>${can("leaves") ? `<button class="btn" id="nl">+ تسجيل</button>` : ""}</div>
   <div class="card" style="padding:0">${leaveTable(list)}</div>`;
  [["aq", "q", "input"], ["at", "t", "change"], ["as", "s", "change"], ["au", "u", "change"], ["am", "m", "change"]].forEach(([id, k, ev]) => $("#" + id).addEventListener(ev, e => { f[k] = e.target.value; render(); if (k === "q") { const q = $("#aq"); q.focus(); q.setSelectionRange(99, 99); } }));
  $("#ax").onclick = () => exportLeaves(list); $("#nl") && ($("#nl").onclick = () => editLeave());
}
function exportLeaves(list = S.d.leaves) {
  csv("سجل الإجازات", ["رقم الطلب", "الرقم الوظيفي", "الموظف", "الوحدة", "النوع", "من", "إلى", "الأيام", "الساعات", "الراتب", "الحالة", "البديل", "رقم الأمر", "تاريخ الأمر"],
    list.map(l => { const e = emp(l.empId) || {}; return [l.ref, e.empNo, e.name, deptName(e.deptId), tn(l), l.from, l.to, l.days, l.hours || "", l.pay, ST[l.status]?.[0], l.sub, l.orderNo || "", l.orderDate || ""]; }));
}
function lvCal(b) {
  const m = S.sub.lvm || today().slice(0, 7), [y, mo] = m.split("-").map(Number), first = new Date(y, mo - 1, 1), n = new Date(y, mo, 0).getDate();
  const act = S.d.leaves.filter(l => ["approved", "pending_paper"].includes(l.status) && l.type !== "hourly");
  let cells = DAYS.map(d => `<div class="h">${d}</div>`).join("") + `<div style="background:none;border:0"></div>`.repeat(first.getDay());
  const sel = S.sub.lvd && S.sub.lvd.startsWith(m) ? S.sub.lvd : (today().startsWith(m) ? today() : "");
  for (let d = 1; d <= n; d++) { const s = `${m}-${pad(d)}`, cl = closureOn(s), on = act.filter(l => l.from <= s && l.to >= s), pp = on.some(l => l.status !== "approved");
    cells += `<button type="button" data-day="${s}" class="${cl ? "hol" : isWeekend(s) ? "we" : ""}${s === sel ? " sel" : ""}${s === today() ? " tdy" : ""}" title="${cl ? esc(cl.reason) : ""}"><span class="d">${d}</span>${on.length ? `<span class="n${pp ? " pp" : ""}">${on.length}</span>` : cl ? `<span class="x">•</span>` : ""}</button>`; }
  const dayList = s => { if (!s) return `<p class="muted small">انقر على أي يوم لعرض المجازين فيه.</p>`; const cl = closureOn(s), on = act.filter(l => l.from <= s && l.to >= s);
    return `<h3 style="margin:0 0 8px">${fmt(s)} · ${DAYS[new Date(s + "T00:00").getDay()]}${on.length ? ` <span class="pill ok">${on.length} مجاز</span>` : ""}</h3>${cl ? `<div class="lmsg err" style="margin-bottom:8px">${esc(cl.reason)}</div>` : ""}${on.length ? table(["الموظف", "الإجازة", "من", "إلى", "الحالة"], on.map(l => `<tr data-lv="${l.id}" style="cursor:pointer"><td>${person(emp(l.empId), l.ref)}</td><td>${esc(tn(l))}</td><td>${fmt(l.from)}</td><td>${fmt(l.to)}</td><td>${stPill(l.status)}</td></tr>`)) : `<p class="muted">لا يوجد مجازون في هذا اليوم.</p>`}`; };
  const tOn = act.filter(l => l.status === "approved" && l.from <= today() && l.to >= today());
  b.innerHTML = `<div class="card"><h3>المجازون اليوم (${tOn.length})</h3>${tOn.map(l => pill(`${emp(l.empId)?.name} — ${tn(l)} حتى ${fmt(l.to)}`, "ok")).join(" ") || `<span class="muted">لا أحد</span>`}</div>
  <div class="card"><h3>تقويم الإجازات<span class="sp"></span><input type="month" id="cm" value="${m}" style="width:auto"></h3><p class="hint">الرقم تحت التاريخ = عدد المجازين (البرتقالي: فيه طلب بانتظار الأصل الموقّع) · البني: عطلة أسبوعية · الأحمر: عطلة رسمية أو تعطيل</p><div class="lcal">${cells}</div><div id="cdl" class="cal-day">${dayList(sel)}</div></div>`;
  $("#cm").onchange = e => { S.sub.lvm = e.target.value || today().slice(0, 7); render(); };
  const bindLv = () => $$("#cdl [data-lv]", b).forEach(r => r.onclick = () => showLeave(r.dataset.lv)); bindLv();
  $$("[data-day]", b).forEach(x => x.onclick = () => { S.sub.lvd = x.dataset.day; $$("[data-day]", b).forEach(y => y.classList.toggle("sel", y === x)); $("#cdl").innerHTML = dayList(x.dataset.day); bindLv(); $("#cdl").scrollIntoView({ behavior: "smooth", block: "nearest" }); });
}
function lvBal(b) {
  const P = LV(); const rows = activeEmps().map(e => ({ e, b: balances(e), s: sickInfo(e) })).sort((a, c) => a.b.regular - c.b.regular);
  b.innerHTML = `<p class="hint">الاعتيادية: ${P.monthLeaveCap} أيام رصيد شهري تُضاف أول كل شهر، وما يتبقى منها آخر الشهر يُرحَّل إلى الرصيد المتراكم (الرصيد الافتتاحي في «تاريخ احتساب الرصيد» هو أول المتراكم، والحد الأعلى ${P.regularMax}). الزمنية تتجمع وكل ${P.hoursPerDay} ساعات = يوم من المتراكم (أو من الشهري إن لم يتوفر متراكم). المرضية: ${P.sickFullPerYear} تام و${P.sickHalfPerYear} نصف عن كل سنة. تُدخل الأرصدة الافتتاحية المدقّقة من سجل الخدمة في ملف كل موظف.</p>
  <div class="toolbar"><input type="search" id="bq" class="big-q" placeholder="بحث باسم الموظف أو رقمه الوظيفي أو الوحدة…" value="${esc(S.sub.bq || "")}"><span class="muted small" id="bqc"></span><span class="grow"></span><button class="btn sec sm" id="bx">تصدير Excel</button></div>
  <div class="card" style="padding:0">${table(["الموظف", "الاعتيادية (المجموع)", "الشهري المتبقي", "المتراكم", "المرضية تام", "المرضية نصف", "المتاح لحالة مرضية جديدة", "الطارئة المتبقية", "تاريخ الاحتساب"], rows.map(({ e, b, s }) => `<tr data-go="#/emp/${e.id}" style="cursor:pointer"><td>${person(e)}</td><td>${pill(num(b.regular) + " يوم", b.regular < 5 ? "bad" : b.regular >= P.regularMax - 10 ? "acc" : "ok")}</td><td>${num(b.monthly)}</td><td>${num(b.accum)}</td><td>${num(b.sickFull)}</td><td>${num(b.sickHalf)}</td><td>${num(s.nowF)} تام + ${num(s.nowH)} نصف${s.open ? ` ${pill("حالة مفتوحة", "warn")}` : ""}</td><td>${b.emergencyLeft}</td><td>${fmt(balStart(e))}</td></tr>`))}</div>`;
  const bf = () => { const nz = x => String(x || "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase(), w = nz(($("#bq").value || "").trim()).split(/\s+/).filter(Boolean), R = $$("tbody > tr", b); let n = 0;
    R.forEach(tr => { const ok = w.every(x => nz(tr.textContent).includes(x)); tr.style.display = ok ? "" : "none"; if (ok) n++; }); $("#bqc").textContent = w.length ? `${n} من ${R.length}` : `${R.length} موظف`; };
  $("#bq").oninput = () => { S.sub.bq = $("#bq").value; bf(); }; bf();
  $("#bx").onclick = () => csv("أرصدة الإجازات", ["الرقم الوظيفي", "الاسم", "الوحدة", "الاعتيادية", "الشهري المتبقي", "المتراكم", "المرضية تام", "المرضية نصف", "المرضية المستخدمة خلال 5 سنوات (تام)", "المرضية المستخدمة خلال 5 سنوات (نصف)", "المتاح لحالة جديدة (تام)", "المتاح لحالة جديدة (نصف)", "الطارئة المتبقية"], rows.map(({ e, b, s }) => [e.empNo, e.name, deptName(e.deptId), b.regular, b.monthly, b.accum, b.sickFull, b.sickHalf, s.y5F, s.y5H, s.nowF, s.nowH, b.emergencyLeft]));
}
const LV_FIELDS = [["regularMax", "الحد الأعلى لتراكم الاعتيادية (يوم)"], ["regularPerInstance", "أقصى اعتيادية براتب تام دفعة واحدة"], ["hoursPerDay", "ساعات الدوام = يوم اعتيادية"], ["hourlyDayLimit", "سقف الزمنية في اليوم (ساعة) — 0 بلا سقف"], ["hourlyMonthLimit", "سقف الزمنية في الشهر (ساعة) — 0 بلا سقف"], ["monthLeaveCap", "الرصيد الشهري — يُضاف أول كل شهر (يوم)"], ["minNoticeDays", "تُقدَّم الاعتيادية قبل (يوم)"], ["emergencyPerYear", "سقف الطارئة السنوي (يوم)"],
  ["sickFullPerYear", "مرضية تام عن كل سنة"], ["sickHalfPerYear", "مرضية نصف عن كل سنة"], ["sickCaseFull", "مرضية تام في الحالة الواحدة"], ["sickCaseHalf", "مرضية نصف في الحالة الواحدة"], ["sick5yFull", "سقف المرضية تام خلال 5 سنوات"], ["sick5yHalf", "سقف المرضية نصف خلال 5 سنوات"], ["sickLetterAfterDays", "المرضية التي تزيد على (يوم) تُمنح بكتاب رسمي"], ["sickFormOverdueDays", "تنبيه إذا لم تُعد الاستمارة المرضية بعد (يوم)"], ["longSickMax", "الحد الأعلى للمرضية الطويلة (يوم)"], ["unpaidSickMax", "المرضية بدون راتب (يوم)"],
  ["maternityBefore", "ما قبل الوضع (يوم، تُجدَّد لحين الولادة)"], ["maternityAfter", "ما بعد الوضع (يوم، من اليوم التالي للولادة)"], ["childcareFull", "رعاية الطفل براتب تام (يوم)"], ["childcareHalf", "رعاية الطفل بنصف راتب (يوم)"], ["childcareTwinsFull", "رعاية التوأم براتب تام (يوم)"], ["childcareMaxTimes", "مرات رعاية الطفل خلال الخدمة"], ["iddahDays", "إجازة العدة (يوم)"], ["hajjDays", "إجازة الحج (يوم)"], ["studyMinYears", "خدمة دنيا للإجازة الدراسية (سنة)"], ["dohApproveDays", "تنبيه مصادقة الجهة الأعلى للإجازة التي تزيد على (يوم، 0 = بلا تنبيه)"], ["unitCoveragePct", "نسبة المجازين القصوى في الوحدة %"], ["orderMinRegularDays", "يصدر أمر إداري للاعتيادية التي تزيد على (يوم)"]];
function lvRules(b, admin) {
  const P = LV(), dis = admin ? "" : "disabled";
  b.innerHTML = `<div class="card"><h3>الضوابط القابلة للتعديل</h3><div class="lmsg warn">القيم الافتراضية مأخوذة من قانون الخدمة المدنية رقم (24) لسنة 1960 المعدل وما هو معمول به. طابقها مع آخر إعمامات وزارة الصحة ودائرة صحة كربلاء وعدّلها هنا عند صدور تعليمات جديدة.${admin ? "" : " (التعديل من صلاحية مدير الموارد البشرية وموظف الإجازات)"}</div>
  <div class="form" style="grid-template-columns:repeat(auto-fill,minmax(230px,1fr))">${LV_FIELDS.map(([k, l]) => `<div><label>${l}</label><input type="number" step="any" data-lp="${k}" value="${P[k]}" ${dis}></div>`).join("")}
   <div class="full"><label>احتساب العطل في الاعتيادية والطارئة والزمنية</label><select data-lp="holidayMode" ${dis}>${opts([["edges", "لا تُحتسب إذا صادفت بداية الإجازة أو نهايتها فقط، وتُحتسب إذا وقعت داخلها"], ["none", "لا تُحتسب أي عطلة"], ["all", "تُحتسب جميع الأيام (تقويمية)"]], P.holidayMode)}</select></div>
   <div><label>الحج مرة واحدة خلال الخدمة</label><select data-lp="hajjOnce" ${dis}>${opts([["1", "نعم"], ["", "لا"]], P.hajjOnce ? "1" : "")}</select></div>
   <div class="full"><label>الجهة التي تصادق على الإجازات الطويلة</label><input data-lp="dohApproveAuth" value="${esc(P.dohApproveAuth)}" ${dis}></div></div></div>
  <div class="card"><h3>الإجازة بدون راتب — المدد والسند وجهة الموافقة</h3><p class="hint">عدّلها عند تغيّر الضوابط أو الصلاحيات المخوّلة للمركز. تظهر في التحقق من الطلب وفي تبويب «بدون راتب».</p>
   ${[["short", "unpaidShortCenter", "صلاحية المركز (يوم)"], ["short", "unpaidShortCareer", "الحد خلال الخدمة (يوم)"], ["spouse", "unpaidSpouseMaxYears", "الحد الأعلى (سنة، 0 = مدة وجود الزوج)"], ["long", "unpaidLongMaxYears", "الحد الأعلى (سنة)"], ["other", "unpaidOtherMaxDays", "الحد الأعلى (يوم، 0 = حسب القرار)"]].map(([k, mk, ml]) => `<div style="border-top:1px solid var(--line);padding-top:10px;margin-top:10px"><b>${UNPAID_KINDS[k].n}</b>
    <div class="form" style="grid-template-columns:repeat(auto-fill,minmax(230px,1fr));margin-top:6px"><div><label>${ml}</label><input type="number" step="any" min="0" data-lp="${mk}" value="${P[mk]}" ${dis}></div>
     ${k === "long" ? `<div><label>الخدمة الفعلية الدنيا (سنة)</label><input type="number" step="any" min="0" data-lp="unpaidLongMinService" value="${P.unpaidLongMinService}" ${dis}></div>` : ""}
     <div><label>جهة الموافقة</label><input data-lp="u${UK_KEY[k]}Auth" value="${esc(P["u" + UK_KEY[k] + "Auth"])}" ${dis}></div>
     <div class="full"><label>السند القانوني</label><input data-lp="u${UK_KEY[k]}Law" value="${esc(P["u" + UK_KEY[k] + "Law"])}" ${dis}></div></div></div>`).join("")}
   <div class="form" style="margin-top:10px"><div class="full"><label>هل يُضاف الرصيد الشهري للاعتيادية عن أيام الإجازة بدون راتب؟</label><select data-lp="unpaidCreditMonthly" ${dis}>${opts([["", "لا (يُخصم بنسبة أيام الإجازة في الشهر)"], ["1", "نعم"]], P.unpaidCreditMonthly ? "1" : "")}</select></div></div></div>
  <div class="card"><h3>الإجازات الطويلة</h3><p class="hint">تأكّد من السند والراتب وجهة الموافقة وفق التعليمات النافذة لديكم وعدّلها هنا.</p>
   ${[["long5", "long5Years", "الحد الأعلى (سنة)"], ["carer", "carerYears", "الحد الأعلى (سنة)"]].map(([k, yk, yl]) => `<div style="border-top:1px solid var(--line);padding-top:10px;margin-top:10px"><b>${TYPES[k].n}</b>
    <div class="form" style="margin-top:6px"><div><label>${yl}</label><input type="number" step="any" data-lp="${yk}" value="${P[yk]}" ${dis}></div>
     <div><label>الراتب</label><select data-lp="${k}Pay" ${dis}>${opts(["براتب تام", "براتب اسمي", "بنصف راتب", "بدون راتب"], P[k + "Pay"])}</select></div>
     <div><label>جهة الموافقة</label><input data-lp="${k}Auth" value="${esc(P[k + "Auth"])}" ${dis}></div>
     <div class="full"><label>السند القانوني (فارغ = الافتراضي)</label><input data-lp="${k}Law" value="${esc(P[k + "Law"])}" placeholder="${esc(TYPES[k].law)}" ${dis}></div></div></div>`).join("")}</div>
  <div class="card"><h3>الأمر الإداري</h3><div class="form"><div><label>صفة الموقّع</label><input data-lp="orderSignTitle" value="${esc(P.orderSignTitle)}" ${dis}></div><div><label>اسم الموقّع</label><input data-lp="orderSignName" value="${esc(P.orderSignName)}" ${dis}></div>
   <div><label>المنصب</label><input data-lp="orderSignPost" value="${esc(P.orderSignPost)}" ${dis}></div><div><label>نسخة منه إلى (سطر لكل جهة)</label><textarea data-lp="orderCopies" ${dis}>${esc(P.orderCopies)}</textarea></div></div>
   <b class="small" style="display:block;margin-top:12px">أوامر تخويل الصلاحيات للمركز</b><p class="hint" style="margin:4px 0">يُذكر في متن كل أمر إجازة رقم وتاريخ أمر التخويل النافذ في تاريخ صدوره. عند صدور أمر تخويل جديد أضفه هنا، ولا تحذف القديم، لتبقى الأوامر السابقة صحيحة عند إعادة طباعتها.</p>
   <div style="margin:6px 0">${(P.authOrders || []).slice().sort((a, c) => c.date.localeCompare(a.date)).map(a => `<span class="pill ${a === authFor(today()) ? "ok" : ""}" style="margin:2px">${a.from ? esc(a.from) + " · " : ""}المرقم ${esc(a.no)} في ${fmt(a.date)}${a === authFor(today()) ? " (النافذ)" : ""} ${admin ? `<a href="#" data-rma="${P.authOrders.indexOf(a)}">✖</a>` : ""}</span>`).join("") || `<span class="pill warn">لم يُسجَّل أمر تخويل؛ يُكتب «والصلاحيات المخوّلة لنا» دون رقم</span>`}</div>
   ${admin ? `<div class="toolbar"><input id="ano" placeholder="رقم أمر التخويل" style="width:140px"><input type="date" id="adt" style="width:auto"><input id="afr" placeholder="الجهة المانحة (مثلاً: دائرة صحة كربلاء المقدسة)" style="flex:1;min-width:180px"><button class="btn sm" id="aau">إضافة</button></div>` : ""}</div>
  <div class="card"><h3>الموقّعون على الاستمارة الوزارية</h3><p class="hint">تظهر هذه الأسماء كاقتراحات عند تسجيل الاستمارة الموقّعة. المسؤول المباشر = <b>مسؤول الشعبة</b>، ويُقترح تلقائياً لموظفي شعبته. وموظفو الوحدات غير المرتبطة بشعبة ومسؤولو الشعب أنفسهم مسؤولهم المباشر مدير المركز.</p>
   <b class="small">المسؤولون المباشرون (مسؤولو الشعب)</b><div style="margin:6px 0">${(cfg().divisions || []).map(x => { const m = P.signHeads.find(h => h.v === x.id), hn = m ? m.n : (emp(x.headEmpId) || {}).name; return `<span class="pill ${hn ? "info" : "warn"}" style="margin:2px">${esc(x.name)}: <b>${esc(hn || "لم يُحدَّد")}</b>${m && admin ? ` <a href="#" data-rmh="${P.signHeads.indexOf(m)}" title="حذف الاسم المكتوب والعودة إلى مسؤول الشعبة المحدد في الإعدادات">✖</a>` : ""}</span>`; }).join("")}</div>
   <p class="hint" style="margin-top:0">الأسماء تؤخذ من الإعدادات ← الشعب والوحدات (مسؤول الشعبة). ولكتابة الاسم كما يوقّع على الاستمارة، أو لشعبة بلا مسؤول مسجّل، أضفه هنا.</p>
   ${P.signHeads.some(h => !h.v) ? `<div class="small muted" style="margin:4px 0">أسماء قديمة مرتبطة بوحدات: ${P.signHeads.map((h, i) => h.v ? "" : `<span class="pill" style="margin:2px">${esc(h.n)}${h.d ? " — " + esc(deptName(h.d)) : ""} ${admin ? `<a href="#" data-rmh="${i}">✖</a>` : ""}</span>`).join("")}</div>` : ""}
   ${admin ? `<div class="toolbar"><input id="nh" placeholder="الاسم"><select id="nhd">${opts((cfg().divisions || []).map(x => [x.id, x.name]), "", "الشعبة")}</select><button class="btn sm" id="ah">إضافة</button></div>` : ""}
   <b class="small">المدير والمخوَّلون بالتوقيع</b><div style="margin:6px 0">${P.signMgrs.map((n, i) => `<span class="pill info" style="margin:2px">${esc(n)} ${admin ? `<a href="#" data-rmm="${i}">✖</a>` : ""}</span>`).join("") || `<span class="muted small">لا يوجد</span>`}</div>
   ${admin ? `<div class="toolbar"><input id="nm" placeholder="الاسم"><button class="btn sm" id="amg">إضافة</button></div>` : ""}</div>
  ${admin ? `<div class="toolbar"><button class="btn" id="sv">حفظ الضوابط</button><button class="btn sec" id="rs">استعادة القيم الافتراضية</button></div>` : ""}`;
  if (!admin) return;
  const put = async o => { await save("settings", { ...S.d.settings, leave: { ...(S.d.settings.leave || {}), ...o } }); render(); };
  $("#sv").onclick = guard(async () => { const o = {}; $$("[data-lp]", b).forEach(x => { const k = x.dataset.lp; o[k] = ["hajjOnce", "unpaidCreditMonthly"].includes(k) ? !!x.value : typeof LV_DEFAULTS[k] === "number" ? Number(x.value) : x.value; }); await put(o); toast("تم حفظ الضوابط"); });
  $("#rs").onclick = () => confirmBox("استعادة القيم الافتراضية للضوابط؟ (تبقى قوائم الموقّعين)", async () => { const keep = { signHeads: P.signHeads, signMgrs: P.signMgrs, authOrders: P.authOrders }; await save("settings", { ...S.d.settings, leave: keep }); render(); }, "استعادة", "");
  $("#ah").onclick = guard(async () => { if (!$("#nh").value.trim()) throw new Error("اكتب الاسم"); if (!$("#nhd").value) throw new Error("اختر الشعبة"); await put({ signHeads: [...P.signHeads.filter(h => h.v !== $("#nhd").value), { n: $("#nh").value.trim(), v: $("#nhd").value }] }); });
  $("#aau").onclick = guard(async () => { const no = $("#ano").value.trim(), date = $("#adt").value; if (!no || !date) throw new Error("اكتب رقم أمر التخويل وتاريخه"); await put({ authOrders: [...(P.authOrders || []), { no, date, from: $("#afr").value.trim() }] }); });
  $$("[data-rma]", b).forEach(a => a.onclick = guard(async ev => { ev.preventDefault(); await put({ authOrders: P.authOrders.filter((_, i) => i !== +a.dataset.rma) }); }));
  $("#amg").onclick = guard(async () => { if (!$("#nm").value.trim()) throw new Error("اكتب الاسم"); await put({ signMgrs: [...P.signMgrs, $("#nm").value.trim()] }); });
  $$("[data-rmh]", b).forEach(a => a.onclick = guard(async ev => { ev.preventDefault(); await put({ signHeads: P.signHeads.filter((_, i) => i !== +a.dataset.rmh) }); }));
  $$("[data-rmm]", b).forEach(a => a.onclick = guard(async ev => { ev.preventDefault(); await put({ signMgrs: P.signMgrs.filter((_, i) => i !== +a.dataset.rmm) }); }));
}
// المسؤول المباشر = مسؤول الشعبة (الاسم المكتوب في الضوابط أولاً، ثم مسؤول الشعبة في الإعدادات)
function signHeadList() { const P = LV(), out = [], seen = new Set(), add = (n, v) => { n = (n || "").trim(); if (n && !seen.has(n)) { seen.add(n); out.push({ n, v }); } };
  (cfg().divisions || []).forEach(x => add((P.signHeads.find(h => h.v === x.id) || {}).n || (emp(x.headEmpId) || {}).name, x.id)); P.signHeads.forEach(h => add(h.n, h.v)); return out; }
function headFor(e) { if (!e) return ""; const dv = deptOf(e.deptId)?.divId || e.divId, x = (cfg().divisions || []).find(d => d.id === dv); if (!x || x.headEmpId === e.id) return "";
  return (LV().signHeads.find(h => h.v === dv) || {}).n || (emp(x.headEmpId) || {}).name || ""; }
function lvGuide(b) {
  const P = LV();
  b.innerHTML = `<div class="card lguide"><h3>دليل ضوابط الإجازات المطبّقة في النظام</h3>
  <p><b>1. الإجازة الاعتيادية:</b> رصيد شهري ${P.monthLeaveCap} أيام يُضاف في بداية كل شهر، ولا يجوز التمتع بأكثر منه خلال الشهر إلا بطلب خطي وبشرط توفر رصيد متراكم. ما يتبقى من الرصيد الشهري في نهاية الشهر يُضاف إلى الرصيد المتراكم حتى ${P.regularMax} يوماً، ولا يُمنح أكثر من ${P.regularPerInstance} يوماً دفعة واحدة، ويُقدَّم الطلب قبل ${P.minNoticeDays} يوم على الأقل. ${P.holidayMode === "edges" ? "العطل لا تُحتسب إذا صادفت بداية الإجازة أو نهايتها، وتُحتسب إذا وقعت داخلها." : P.holidayMode === "none" ? "لا تُحتسب العطل." : "تُحتسب بالأيام التقويمية."}</p>
  <p><b>عدد التأخيرات:</b> ${cfg().lateMaxPerMonth ?? 4} تأخيرات في الشهر كحد أعلى، والتأخير الذي يليها يُعدّ غياباً.</p>
  <p><b>الحضور المتأخر:</b> من يحضر من الساعة ${cfg().autoHourlyFrom || "08:36"} حتى ${cfg().inqInAfter || "09:00"} يُحسب عليه التأخير، وتُعامل التأخيرات الأربع الأولى في الشهر معاملة الإجازة الزمنية (ساعة تُستقطع من الرصيد المتراكم). ويجوز للموظف أن يطلب احتساب يوم الغياب الناتج عن التأخير إجازة اعتيادية تُستقطع من الرصيد الشهري لا المتراكم، فإن لم يتوفر رصيد شهري بقي اليوم غياباً. ومن يحضر بعد ${cfg().inqInAfter || "09:00"} يُوجَّه له استفسار والقرار: بلا إجراء، أو ساعة زمنية، أو غياب.</p>
  <p><b>2. الإجازة الزمنية:</b> ${+P.hourlyMonthLimit || +P.hourlyDayLimit ? `بحد أعلى ${+P.hourlyDayLimit ? P.hourlyDayLimit + " ساعة في اليوم" : ""}${+P.hourlyDayLimit && +P.hourlyMonthLimit ? " و" : ""}${+P.hourlyMonthLimit ? P.hourlyMonthLimit + " ساعات في الشهر (تُحسب منها ساعات التأخر)" : ""}` : "بلا سقف شهري (أقل من يوم دوام في المرة الواحدة)"}. تُستقطع من الرصيد المتراكم (كل ${P.hoursPerDay} ساعات = يوم)، فإن لم يكفِ فمن الشهري، ولا تدخل في سقف الـ${P.monthLeaveCap} أيام الشهري للاعتيادية. والتأخيرات الأربع الأولى في الشهر تُعامل معاملة الزمنية. لا تُسقط التأخير، ولا تُعفي من بصمة الانصراف الإلزامية.</p>
  <p><b>ترتيب الاستقطاع:</b> الاعتيادية من الرصيد الشهري أولاً ثم المتراكم (بطلب خطي)؛ الزمنية وساعات التأخر من المتراكم ثم الشهري؛ الاعتيادية خارج العراق من المتراكم؛ غياب التأخير من الشهري فقط.</p>
  <p><b>3. الإجازة المرضية (م 46):</b> ${P.sickFullPerYear} يوماً تام و${P.sickHalfPerYear} نصف عن كل سنة خدمة. في الحالة الواحدة حتى ${P.sickCaseFull} تام ثم ${P.sickCaseHalf} نصف، وخلال خمس سنوات حتى ${P.sick5yFull} تام و${P.sick5yHalf} نصف. يسجّلها موظف الإجازات بأحد مسارين: (أ) إحالة أثناء الدوام بسحب الاستمارة المرضية، ثم تُسجَّل النتيجة: على الاستمارة، أو بكتاب رسمي (عادةً لما يزيد على ${P.sickLetterAfterDays} أيام)، أو لم تُمنح إجازة. وإذا لم تُعد الاستمارة خلال ${P.sickFormOverdueDays} يوم يظهر تنبيه. (ب) حالة مفاجئة (عملية أو تدهور صحي) تُسجَّل بانتظار التقرير وتُعتمد بأثر رجعي. خلال الحالة المفتوحة لا يُعدّ الموظف غائباً. عند نفاد الرصيد تُحتسب من الاعتيادية ثم بدون راتب حتى ${P.unpaidSickMax} يوماً.</p>
  <p><b>4. المرضية الطويلة:</b> للأمراض المزمنة أو الخطيرة حتى ${P.longSickMax} يوماً براتب تام بقرار لجنة طبية.</p>
  <p><b>5. الأمومة (إجازتان براتب تام):</b> «ما قبل الوضع» ${P.maternityBefore} يوماً تُجدَّد بطلب جديد لحين حدوث الولادة وتنتهي بها، و«ما بعد الوضع» ${P.maternityAfter} يوماً تبدأ من اليوم التالي لتاريخ الولادة. من تفاصيل إجازة ما قبل الوضع يسجّل موظف الإجازات التجديد أو الولادة (فتُقطع عند يوم الولادة ويُنشأ طلب ما بعد الوضع).</p>
  <p><b>6. رعاية الطفل:</b> ${P.childcareFull} يوماً تام و${P.childcareHalf} نصف، ولأم التوأم ${P.childcareTwinsFull} يوماً تام، و${P.childcareMaxTimes} مرات خلال الخدمة.</p>
  <p><b>7. العدة:</b> ${P.iddahDays} يوماً براتب تام.</p>
  <p><b>8. الطارئة:</b> بحدود ${P.emergencyPerYear} أيام في السنة، يسجّلها موظف الإجازات (ويجوز بأثر رجعي)، ولا يقدّمها الموظف من حسابه.</p>
  <p><b>9. الدراسية:</b> لحملة البكالوريوس فما فوق ممن أكملوا ${P.studyMinYears} سنة خدمة، بموافقة الوزارة.</p>
  <p><b>10. الحج:</b> ${P.hajjOnce ? "مرة واحدة خلال الخدمة" : "حسب التعليمات"} (${P.hajjDays} يوماً).</p>
  <p><b>11. بدون راتب:</b> (أ) لعدم توفر رصيد اعتيادي: حتى ${P.unpaidShortCareer} يوماً (سنتان) خلال الخدمة الوظيفية، وصلاحية المركز ${P.unpaidShortCenter} يوماً في المرة وما زاد بموافقة الجهة الأعلى (م 43). (ب) مصاحبة الزوج أو الزوجة خارج العراق بموافقة الوزير، مرة واحدة خلال مدة وجود الزوج في مكان واحد (م 44). (ج) الإجازة طويلة الأمد براتب اسمي حتى ${P.unpaidLongMaxYears} سنوات لمن له خدمة فعلية ${P.unpaidLongMinService} سنة في الأقل (م 27/أولاً من قانون الموازنة 13 لسنة 2023)، تُحتسب للتقاعد بتسديد التوقيفات كاملة، ولا يُعيَّن بديل، ولا تُحتسب الشهادة التي يحصل عليها خلالها، وإذا قطعها لا تُسترجع الرواتب. (د) لأسباب خاصة بقرار الوزير أو المخوّل. (هـ) بعد نفاد المرضية والاعتيادية حتى ${P.unpaidSickMax} يوماً (م 46). ولا تُحتسب مدة الإجازة بدون راتب خدمة للعلاوة والترفيع${P.unpaidCreditMonthly ? "" : " ولا يُستحق عنها رصيد اعتيادي"} ما لم ينص القانون على خلاف ذلك.</p>
  <p><b>تسلسل الاعتماد (الاستمارة الوزارية):</b> يُدخل الطلب في النظام فيُدقَّق الرصيد والضوابط ← يملأ الموظف الاستمارة الوزارية ← توقيع المسؤول المباشر ← توقيع المدير أو المخوَّل ← تسليم الأصل إلى شعبة الموارد البشرية فيسجّل موظف الإجازات التوقيعات وتُعتمد الإجازة ويُخصم الرصيد.</p>
  <p><b>الأمر الإداري:</b> يصدر للاعتيادية التي تزيد على ${P.orderMinRegularDays} أيام، وللمرضية الممنوحة بكتاب رسمي، وللإجازات الخاصة (الأمومة، رعاية الطفل، العدة، الدراسية، الحج، المرضية الطويلة، بدون راتب). أما ما دون ذلك والزمنية والطارئة والمرضية على الاستمارة فتكفي فيها الاستمارة الموقّعة. يُطبع بشعار الوزارة في الوسط، والتاريخ يُكتب باليد، والأرقام عربية.</p>
  <p><b>الربط مع الدوام:</b> الإجازة المعتمدة والحالة المرضية المفتوحة لا تُسجَّل غياباً، وعند اعتماد إجازة بأثر رجعي يُحذف الغياب المسجّل في أيامها تلقائياً.</p>
  <div class="lmsg warn">كل القيم قابلة للتعديل من تبويب «الضوابط».</div></div>`;
}

/* ---------- واجهات الموظف ومسؤول الوحدة ---------- */
// الأيام المستقطعة من الرصيد كلما اكتملت 7 ساعات زمنية (ومنها ساعات التأخير والزمنيات قبل النظام)
function hrsDayMark(l) {
  const e = emp(l.empId); if (!e || l.type !== "hourly" || !Number(l.hours) || DEAD.includes(l.status) || SICK_OPEN.includes(l.status)) return;
  const n = regSim(e, today(), { ...l }, l.id).hourlyDays - regSim(e, today(), null, l.id).hourlyDays;
  if (n > 0) l.hrsDay = n; else delete l.hrsDay;
}
// ساعات التأخير المحتسبة زمنية: إن أكملت 7 ساعات يُؤشَّر سجل البصمة ليُشعَر الموظف وموظف الإجازات
function hrsDayMarkAtt(items) {
  const by = {}; items.forEach(a => a && a.empId && a.date && (by[a.empId] ||= []).push(a));
  Object.entries(by).forEach(([id, A]) => { const e = emp(id); if (!e) return;
    const cnt = R => R.hDed.reduce((o, x) => (o[x.id] = (o[x.id] || 0) + 1, o), {});
    const b0 = cnt(regSim(e)), keep = S.d.attendance, ids = new Set(A.map(a => a.id).filter(Boolean));
    try { S.d.attendance = [...keep.filter(x => !(x.empId === id && (ids.has(x.id) || A.some(a => a.date === x.date)))), ...A]; const b1 = cnt(regSim(e));
      A.forEach(a => { const k = "late:" + a.date, n = (b1[k] || 0) - (b0[k] || 0); if (n > 0) a.hrsDay = n; else if (!b1[k]) delete a.hrsDay; }); }
    finally { S.d.attendance = keep; } });
}
function hourlyDedCard(e) {
  const R = regSim(e); if (!R.hDed.length) return "";
  const oN = R.hDed.filter(x => x.id === "open").length, rows = [...(oN ? [{ d: balStart(e), id: "open", src: "a" }] : []), ...R.hDed.filter(x => x.id !== "open")];
  const why = x => x.id === "open" ? `زمنيات قبل العمل بالنظام: ${num(e.openHours)} ساعة = ${oN} يوم` : x.id.startsWith("late:") ? "ساعة تأخر" : (() => { const l = S.d.leaves.find(y => y.id === x.id); return `إجازة زمنية${l ? ` ${num(l.hours)} ساعة` : ""}`; })();
  return `<details class="card"><summary><b>أيام استُقطعت عن الزمنيات (${R.hDed.length})</b> <span class="muted small">كل ${LV().hoursPerDay} ساعات = يوم</span></summary>
  ${table(["التاريخ", "اكتملت الساعات بـ", "استُقطع من"], rows.reverse().map(x => `<tr><td>${fmt(x.d)}</td><td>${why(x)}</td><td>${x.src === "a" ? "المتراكم" : "الشهري"}</td></tr>`))}</details>`;
}
function leaveCards(e) {
  const P = LV(), b = balances(e), m = today().slice(0, 7);
  const u = monthUsage(e, m), lateM = autoLateHours(e.id, m + "-01", m + "-31");
  return kpi("الرصيد الشهري المتبقي", dayHrs(b.monthly), `من ${num(b.monthCredit)} أيام · ${MONTHS[+m.slice(5) - 1]} · تُستقطع منه الاعتيادية، والمتبقي آخر الشهر يُرحَّل إلى المتراكم`, b.monthly <= 0 ? "var(--bad)" : "var(--ok)") +
    kpi("الرصيد المتراكم", num(b.accum), `يوم · الحد الأعلى ${P.regularMax} · تُستقطع منه الزمنية، وللاعتيادية بطلب خطي`, "var(--ok)") +
    kpi("الزمنية المجمّعة", `${num(b.hourlyAcc)} ساعة`, `يُستقطع يوم عند ${P.hoursPerDay} ساعات · هذا الشهر: ${+P.hourlyMonthLimit ? `${num(u.hrs)}/${P.hourlyMonthLimit}` : num(u.hrs)} ساعة${lateM ? ` (منها ${lateM} تأخر)` : ""}`, +P.hourlyMonthLimit && u.hrs > P.hourlyMonthLimit ? "var(--bad)" : "var(--pri)") +
    (() => { const s = sickInfo(e); const aF = Math.max(0, Math.min(b.sickFull, s.r5F)), aH = Math.max(0, Math.min(b.sickHalf, s.r5H)); return kpi("المرضية المتاحة براتب تام", num(aF), `يوم خلال 5 سنوات (السقف ${P.sick5yFull}، استُخدم ${num(s.y5F)}) · دفعة واحدة حتى ${num(Math.min(aF, P.sickCaseFull))} (م 46)`, "var(--info)") + kpi("المرضية المتاحة بنصف راتب", num(aH), `يوم خلال 5 سنوات (السقف ${P.sick5yHalf}، استُخدم ${num(s.y5H)}) · دفعة واحدة حتى ${num(Math.min(aH, P.sickCaseHalf))} (م 46)`, "var(--info)"); })() +
    kpi(`الطارئة المتبقية (${today().slice(0, 4)})`, b.emergencyLeft, `من ${P.emergencyPerYear} أيام`, "var(--warn)") +
    (isF(e) ? kpi("رعاية الطفل المستخدمة", `${b.childcareUsed}/${P.childcareMaxTimes}`, "مرة خلال الخدمة", "var(--acc)") : "");
}
/* رصيد الإجازة المرضية وفق الضوابط المدخلة في النظام:
   - يُستحق عن كل سنة خدمة كاملة (من تاريخ احتساب الرصيد) sickFullPerYear تام و sickHalfPerYear نصف، يُضاف إليها الرصيد الافتتاحي.
   - في الحالة الواحدة: حتى sickCaseFull تام ثم sickCaseHalf نصف.
   - خلال أي خمس سنوات: حتى sick5yFull تام و sick5yHalf نصف.
   - عند نفاد المرضية تُحتسب من الاعتيادية، ثم بدون راتب حتى unpaidSickMax، وبعدها اللجنة الطبية. */
function sickInfo(e, asOf = today()) {
  const P = LV(), b = balances(e, asOf), start = balStart(e), yrs = Math.floor(yearsBetween(start, asOf));
  const L = S.d.leaves.filter(l => l.empId === e.id && l.type === "sick" && l.split && !DEAD.includes(l.status) && l.from >= start);
  const usedF = L.reduce((a, l) => a + (l.split.full || 0), 0), usedH = L.reduce((a, l) => a + (l.split.half || 0), 0);
  const y5 = sick5y(e, asOf), r5F = Math.max(0, P.sick5yFull - y5.f), r5H = Math.max(0, P.sick5yHalf - y5.h);
  const nowF = Math.max(0, Math.min(b.sickFull, P.sickCaseFull, r5F)), nowH = Math.max(0, Math.min(b.sickHalf, P.sickCaseHalf, r5H));
  let next = start; while (next <= asOf) next = `${+next.slice(0, 4) + 1}${next.slice(4)}`;
  const open = S.d.leaves.find(l => l.empId === e.id && SICK_OPEN.includes(l.status));
  return { yrs, next, earnF: Number(e.openSickFull || 0) + yrs * P.sickFullPerYear, earnH: Number(e.openSickHalf || 0) + yrs * P.sickHalfPerYear,
    usedF, usedH, remF: b.sickFull, remH: b.sickHalf, y5F: y5.f, y5H: y5.h, r5F, r5H, nowF, nowH, reg: b.regular, open, cases: L.length };
}
function sickCard(e) {
  const P = LV(), s = sickInfo(e), row = (l, v, h = "") => `<div class="prow"><span>${l}${h ? `<div class="small muted">${h}</div>` : ""}</span><b>${v}</b></div>`;
  return `<div class="card"><h3>رصيد الإجازة المرضية<span class="sp"></span><span class="small muted" style="font-weight:400">حسب الضوابط المدخلة في النظام</span></h3>
    ${s.open ? `<div class="lmsg warn">للموظف حالة مرضية مفتوحة منذ ${fmt(s.open.from)} (${esc(ST[s.open.status]?.[0] || s.open.status)}).</div>` : ""}
    <div class="g2 grid" style="gap:6px 24px">
      <div>${row("المستحق براتب تام", `${num(s.earnF)} يوم`, `${num(Number(e.openSickFull || 0))} افتتاحي + ${s.yrs} سنة × ${P.sickFullPerYear}`)}
        ${row("المستخدم براتب تام", `${num(s.usedF)} يوم`)}${row("المتبقي براتب تام", `<span style="color:var(--ok)">${num(s.remF)} يوم</span>`)}</div>
      <div>${row("المستحق بنصف راتب", `${num(s.earnH)} يوم`, `${num(Number(e.openSickHalf || 0))} افتتاحي + ${s.yrs} سنة × ${P.sickHalfPerYear}`)}
        ${row("المستخدم بنصف راتب", `${num(s.usedH)} يوم`)}${row("المتبقي بنصف راتب", `<span style="color:var(--ok)">${num(s.remH)} يوم</span>`)}</div>
    </div>
    <div style="margin-top:10px">${row("المستخدم خلال آخر خمس سنوات", `${num(s.y5F)} تام · ${num(s.y5H)} نصف`, `السقف ${P.sick5yFull} تام و${P.sick5yHalf} نصف، والمتبقي منه ${num(s.r5F)} تام و${num(s.r5H)} نصف`)}
      ${row("المتاح لحالة مرضية جديدة", `${num(s.nowF)} تام + ${num(s.nowH)} نصف`, `أقل قيمة بين المتبقي وسقف الحالة الواحدة (${P.sickCaseFull} تام / ${P.sickCaseHalf} نصف) وسقف الخمس سنوات`)}
      ${row("بعد نفادها", `${num(s.reg)} يوم من الاعتيادية، ثم بدون راتب حتى ${P.unpaidSickMax} يوماً`, "بعدها يُحال الموظف إلى اللجنة الطبية")}
      ${row("الاستحقاق القادم", `${fmt(s.next)}`, `يُضاف ${P.sickFullPerYear} تام و${P.sickHalfPerYear} نصف عند اكتمال سنة الخدمة`)}</div></div>`;
}
function pgMyLeaves(v) {
  const e = emp(S.me.empId); if (!e) { v.innerHTML = `<div class="empty">حسابك غير مرتبط بملف موظف.</div>`; return; }
  const cur = S.d.leaves.find(l => l.empId === e.id && l.status === "approved" && l.from <= today() && l.to >= today());
  v.innerHTML = `${cur ? `<div class="lmsg ok">أنت في إجازة ${esc(tn(cur))} حتى ${fmt(cur.to)}</div>` : ""}<div class="kpis">${leaveCards(e)}</div>
  ${lateAbsCard(e)}${hourlyDedCard(e)}${sickCard(e)}<div class="toolbar"><b>طلباتي</b><span class="grow"></span><button class="btn" id="nl">+ طلب إجازة</button></div><div class="card" style="padding:0">${leaveTable(S.d.leaves.filter(l => l.empId === e.id).sort((a, c) => c.from.localeCompare(a.from)), false)}</div>
  <p class="hint">الإجازة المرضية والطارئة يسجّلها موظف الإجازات في شعبة الموارد البشرية.</p>`;
  $("#nl").onclick = () => editLeave({ self: true }); bindLeaveRows(v);
  $$("[data-lateabs]", v).forEach(btn => btn.onclick = () => requestLateAbs(e, btn.dataset.lateabs));
}
function lateAbsCard(e) {
  const D = lateAbsDays(e); if (!D.length) return "";
  return `<div class="card"><h3>أيام غياب بسبب تجاوز عدد التأخيرات</h3><p class="hint">يمكنك طلب احتساب أي منها إجازة اعتيادية تُستقطع من الرصيد الشهري (لا من المتراكم). إن لم يتوفر رصيد شهري يبقى اليوم غياباً.</p>
    ${D.map(d => `<div style="display:flex;gap:8px;align-items:center;justify-content:space-between;padding:6px 0;border-top:1px solid var(--line)"><span>${longDate(d)}</span><button class="btn sm" data-lateabs="${d}">طلب احتسابه إجازة اعتيادية</button></div>`).join("")}</div>`;
}
function requestLateAbs(e, d) {
  const r = { empId: e.id, type: "regular", from: d, to: d, lateAbs: true, reason: "احتساب الغياب الناتج عن التأخير إجازة اعتيادية", byHR: false, ...(["admin", "hr"].includes(S.me.role) ? { selfReq: true } : {}) }, v = validate(r);
  modal({ title: "احتساب غياب التأخير إجازة اعتيادية", size: "sm", ok: "تقديم الطلب",
    body: `<p>${longDate(d)}</p>${msgs(v)}`,
    onMount: el => { $("[data-ok]", el.closest(".modal-bg")).disabled = v.err.length > 0; },
    onOk: async () => { if (v.err.length) throw new Error("الطلب غير مستوفٍ للضوابط");
      const l = { ...r, days: v.days, pay: v.pay, split: v.split, status: "pending_paper", history: [] }; hist(l, "تقديم طلب احتساب غياب التأخير إجازة اعتيادية");
      const s = await saveLeave(l); render();
      toast(`قُدّم الطلب${s.sup ? " — ينتظر موافقة مسؤولك المباشر" : ""}`); } });
}
function pgUnitLeaves(v) {
  const me = emp(S.me.empId), dept = me?.deptId;
  const L = S.d.leaves.filter(l => (emp(l.empId)?.deptId === dept || l.sup?.empId === S.me.empId) && l.empId !== S.me.empId && !DEAD.includes(l.status)).sort((a, c) => c.from.localeCompare(a.from));
  const tOn = activeEmps().filter(e => e.deptId === dept && leaveOn(e.id, today()));
  v.innerHTML = `<div class="kpis">${kpi("موظفو الوحدة", activeEmps().filter(e => e.deptId === dept).length)}${kpi("المجازون اليوم", tOn.length, "", "var(--info)")}${kpi("بانتظار الأصل الموقّع", L.filter(l => l.status === "pending_paper").length, "", "var(--warn)")}</div>
  ${supCard()}<p class="hint">توافق على طلبات من أنت مسؤولهم المباشر من بطاقة «بانتظار موافقتك»، ثم يوقّعون الاستمارة الوزارية كالمعتاد. هذه الصفحة أيضاً لمتابعة إجازات ${esc(deptName(dept))} والتغطية.</p><div class="card" style="padding:0">${leaveTable(L)}</div>`;
  bindLeaveRows(v);
}
// بطاقة الإجازات في ملف الموظف
function empLeavesTab(e) {
  setTimeout(() => { const v = $("#view"); bindLeaveRows(v); const b = $("#nlE"); b && (b.onclick = () => editLeave({ empId: e.id })); });
  const L = S.d.leaves.filter(l => l.empId === e.id).sort((a, c) => c.from.localeCompare(a.from));
  const sum = {}; L.filter(l => l.status === "approved").forEach(l => sum[l.type] = (sum[l.type] || 0) + (l.type === "hourly" ? Number(l.hours) : l.days));
  return `<div class="kpis">${leaveCards(e)}</div><div style="margin-bottom:10px">${Object.entries(sum).map(([k, x]) => pill(`${TYPES[k].n}: ${x}${k === "hourly" ? " ساعة" : " يوم"}`, "info")).join(" ")}</div>
  <div class="toolbar no-print"><span class="muted small">تاريخ احتساب الرصيد: ${fmt(balStart(e))} · الرصيد الافتتاحي: ${num(e.openRegular ?? e.carryLeave ?? 0)} اعتيادية${+e.openHours ? ` · زمنيات قبل النظام ${num(e.openHours)} ساعة` : ""}، ${num(e.openSickFull || 0)}/${num(e.openSickHalf || 0)} مرضية</span><span class="grow"></span>${can("leaves") ? `<button class="btn" id="nlE">+ تسجيل إجازة</button>` : ""}</div>
  ${hourlyDedCard(e)}${sickCard(e)}<div class="card" style="padding:0">${leaveTable(L, false)}</div>`;
}
// قسم الإجازات في لوحة موظف الإجازات
function leaveClerkKpis() {
  const t = today(), act = activeEmps(), P = LV();
  const paper = S.d.leaves.filter(l => l.status === "pending_paper"), open = S.d.leaves.filter(l => SICK_OPEN.includes(l.status)), od = open.filter(sickOverdue);
  const ords = S.d.leaves.filter(l => l.orderNo && (l.orderDate || "") >= addDays(t, -7));
  const near = act.filter(e => balances(e).regular >= P.regularMax - 10).length, lvT = act.filter(e => leaveOn(e.id, t));
  return { html: kpi("بانتظار الأصل الموقّع", num(paper.length), "", paper.length ? "var(--warn)" : "var(--ok)", "#/leaves") + kpi("حالات مرضية مفتوحة", num(open.length), od.length ? `${od.length} استمارة متأخرة` : "", od.length ? "var(--bad)" : "var(--info)", "#/leaves") +
      kpi("مجازون اليوم", num(lvT.length), "", "var(--info)") + kpi("أوامر صدرت هذا الأسبوع", num(ords.length), "", "var(--acc)") + kpi("أرصدة قاربت الحد الأعلى", num(near), `${P.regularMax} يوماً`, "var(--mut)"),
    body: `<div class="grid g2"><div><h3 class="small">المجازون اليوم</h3>${table(["الموظف", "النوع", "إلى"], lvT.map(e => { const l = leaveOn(e.id, t); return `<tr><td>${person(e)}</td><td>${pill(l.type, "info")}</td><td>${fmt(l.to)}</td></tr>`; }), "لا يوجد")}</div>
      <div><h3 class="small">بانتظار تسليم الأصل الموقّع</h3>${table(["الموظف", "النوع", "من"], paper.slice(0, 8).map(l => `<tr data-lvr="${l.id}" style="cursor:pointer"><td>${esc(emp(l.empId)?.name)}</td><td>${pill(tn(l), "info")}</td><td>${fmt(l.from)}</td></tr>`), "لا يوجد")}</div></div>` };
}
// تقرير الإجازات
function reportLeaves() {
  const y = String(new Date().getFullYear()), P = LV(), L = S.d.leaves.filter(l => l.status === "approved" && l.from.startsWith(y));
  const d = l => l.type === "hourly" ? Number(l.hours) / P.hoursPerDay : l.days;
  const byType = Object.entries(TYPES).map(([k, t], i) => ({ label: t.n.split(" (")[0], value: Math.round(L.filter(l => l.type === k).reduce((a, l) => a + d(l), 0)), color: PALETTE[i % PALETTE.length] })).filter(x => x.value);
  const byMonth = MONTHS.map((m, i) => ({ label: m.split(" ")[0] + (m.includes(" ") ? " " + m.split(" ")[1][0] : ""), value: Math.round(L.filter(l => +l.from.slice(5, 7) === i + 1).reduce((a, l) => a + d(l), 0)) }));
  const byDept = S.d.departments.map(dp => ({ label: dp.name, value: Math.round(L.filter(l => emp(l.empId)?.deptId === dp.id).reduce((a, l) => a + d(l), 0)) })).filter(x => x.value).sort((a, b) => b.value - a.value);
  const near = activeEmps().map(e => ({ e, b: balances(e) })).filter(x => x.b.regular >= P.regularMax - 10).sort((a, b) => b.b.regular - a.b.regular);
  return `<div class="kpis">${kpi("إجازات معتمدة", L.length)}${kpi("مجموع الأيام", Math.round(L.reduce((a, l) => a + d(l), 0)))}${kpi("بانتظار الأصل الموقّع", S.d.leaves.filter(l => l.status === "pending_paper").length, "", "var(--warn)")}${kpi("أيام مرضية", Math.round(L.filter(l => ["sick", "longsick"].includes(l.type)).reduce((a, l) => a + l.days, 0)), "", "var(--info)")}</div>
  <div class="grid g2"><div class="card"><h3>الأيام حسب نوع الإجازة — ${y}</h3>${donut(byType)}</div><div class="card"><h3>الأيام حسب الوحدة</h3>${hbars(byDept)}</div></div>
  <div class="grid g2"><div class="card"><h3>الأيام حسب الشهر — ${y}</h3>${barChart(byMonth, { color: "#2f6db5" })}</div>
  <div class="card"><h3>أرصدة قاربت الحد الأعلى (${P.regularMax})</h3><p class="hint">ما زاد على الحد الأعلى لا يُحتسب، فيُنصح بتمتع هؤلاء بإجازاتهم.</p>${hbars(near.map(x => ({ label: x.e.name.split(" ")[0] + " " + x.e.name.split(" ").slice(-1)[0], value: x.b.regular })), { color: "#b7791f", max: P.regularMax })}</div></div>`;
}

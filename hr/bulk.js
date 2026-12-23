/* =====================================================================
   إدخال جماعي: استيراد الموظفين من ملف Excel (.xlsx أو .csv أو لصق من الجدول)
   وإنشاء حسابات الدخول لكل الموظفين دفعة واحدة مع طباعة بطاقات الدخول.
   ===================================================================== */
"use strict";

const BK_N = s => String(s ?? "").replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
  .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/\s+/g, " ").trim().toLowerCase();
const BK_DIG = s => String(s ?? "").replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).trim();

/* ---------- قراءة الملفات ---------- */
// ملف xlsx = أرشيف zip فيه XML؛ يُقرأ مباشرة في المتصفح دون مكتبات خارجية
async function bkUnzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf), out = {};
  let e = u8.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("الملف ليس ملف Excel صالحاً (.xlsx)");
  let p = dv.getUint32(e + 16, true); const n = dv.getUint16(e + 10, true);
  for (let i = 0; i < n; i++) {
    const meth = dv.getUint16(p + 10, true), csz = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
    out[name] = { meth, csz, lo }; p += 46 + nl + xl + cl;
  }
  const read = async name => {
    const f = out[name]; if (!f) return null;
    const s = f.lo + 30 + dv.getUint16(f.lo + 26, true) + dv.getUint16(f.lo + 28, true), data = u8.subarray(s, s + f.csz);
    if (f.meth === 0) return new TextDecoder().decode(data);
    return await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  };
  return { names: Object.keys(out), read };
}
async function bkXlsx(buf) {
  const z = await bkUnzip(buf), P = t => new DOMParser().parseFromString(t, "application/xml");
  const ss = []; const sst = await z.read("xl/sharedStrings.xml");
  if (sst) [...P(sst).getElementsByTagName("si")].forEach(si => ss.push([...si.getElementsByTagName("t")].map(t => t.textContent).join("")));
  // الورقة الأولى حسب ترتيب المصنف
  let sheet = "xl/worksheets/sheet1.xml";
  try {
    const wb = P(await z.read("xl/workbook.xml")), rels = P(await z.read("xl/_rels/workbook.xml.rels"));
    const rid = wb.getElementsByTagName("sheet")[0].getAttribute("r:id");
    const t = [...rels.getElementsByTagName("Relationship")].find(r => r.getAttribute("Id") === rid)?.getAttribute("Target");
    if (t) sheet = t.startsWith("/") ? t.slice(1) : "xl/" + t.replace(/^\.\//, "");
  } catch (e) { }
  const xml = await z.read(sheet) || await z.read(z.names.find(n => /^xl\/worksheets\/.*\.xml$/.test(n)));
  if (!xml) throw new Error("لم أجد ورقة بيانات في الملف");
  const col = r => { let n = 0; for (const ch of r.replace(/\d+/g, "")) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  return [...P(xml).getElementsByTagName("row")].map(row => {
    const a = [];
    [...row.getElementsByTagName("c")].forEach(c => {
      const t = c.getAttribute("t"), v = c.getElementsByTagName("v")[0]?.textContent ?? "";
      a[col(c.getAttribute("r") || "A")] = t === "s" ? ss[+v] ?? "" : t === "inlineStr" ? [...c.getElementsByTagName("t")].map(x => x.textContent).join("") : t === "b" ? (v === "1" ? "نعم" : "") : v;
    });
    return Array.from(a, x => x ?? "");
  });
}
function bkCsv(txt) {
  const first = txt.split(/\r?\n/)[0] || "", d = ["\t", ";", ","].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (q) { if (ch === '"') { if (txt[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === d) { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && txt[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
async function bkReadFile(f) {
  if (typeof xlRows === "function") return xlRows(f);   // يتعرّف على النوع من محتوى الملف (xlsx / xls / csv)
  const buf = await f.arrayBuffer();
  if (/\.xlsx$/i.test(f.name)) return bkXlsx(buf);
  if (/\.xls$/i.test(f.name)) throw new Error("صيغة xls القديمة غير مدعومة؛ احفظ الملف من Excel بصيغة .xlsx");
  let t = new TextDecoder("utf-8").decode(buf);
  if (t.includes("\uFFFD")) t = new TextDecoder("windows-1256").decode(buf);   // CSV محفوظ بترميز ويندوز العربي
  return bkCsv(t.replace(/^\uFEFF/, ""));
}

/* ---------- مطابقة الأعمدة والقيم ---------- */
const BK_ALIAS = { "الاسم": "name", "اسم الموظف": "name", "الاسم الكامل": "name", "الرقم": "empNo", "رقم الموظف": "empNo", "الرقم الوظيفي": "empNo",
  "الهاتف": "phone", "رقم الهاتف": "phone", "الموبايل": "phone", "القسم": "deptId", "الوحدة": "deptId", "الشعبة": "divId", "الدرجة": "grade", "المرحلة": "stage",
  "اخر علاوه": "lastAllowanceDate", "اخر ترقيه": "lastPromotionDate", "اخر ترفيع": "lastPromotionDate", "الحاله": "status", "الفئه": "category", "التحصيل": "qualification",
  "الشهاده": "degree", "رقم البصمه": "bioId", "الام": "motherName", "اسم الام": "motherName", "المواليد": "birthDate", "الجنس": "gender", "الاختصاص": "specialty",
  "البطاقه الوطنيه": "nationalId", "العنوان": "address", "السكن": "address" };
const BK_RX = [[/(اسم|الاسم).*(الام|ام)$|^الام|^ام /, "motherName"], [/تاريخ.*(تعيين|التعيين|المباشره بالخدمه)|^التعيين$/, "hireDate"], [/مباشره.*(المركز|الدائره)/, "centerJoinDate"],
  [/(تولد|ميلاد|مواليد)/, "birthDate"], [/بصم/, "bioId"], [/(رقم|الرقم).*(وظيف|الموظف|الاستمار)|^ت ?الوظيفي|^الرقم$|^رقم$/, "empNo"], [/(هاتف|موبايل|جوال|تلفون)/, "phone"],
  [/(بطاقه|هويه|الوطنيه)/, "nationalId"], [/(عنوان|مسمي).*(وظيف)/, "jobTitle"], [/^(ال)?(درجه)/, "grade"], [/^(ال)?(مرحله)/, "stage"], [/علاوه/, "lastAllowanceDate"],
  [/(ترفيع|ترقيه)/, "lastPromotionDate"], [/(تحصيل|الشهاده|شهاده)/, "qualification"], [/اختصاص/, "specialty"], [/جنس/, "gender"], [/شعبه/, "divId"], [/(وحده|القسم|قسم)/, "deptId"],
  [/فئه/, "category"], [/نوع.*(تعيين|العقد)|صفه التعيين/, "employmentType"], [/(سكن|عنوان)/, "address"], [/زوجيه/, "marital"], [/اطفال|الاولاد/, "children"],
  [/(اسم|الاسم)/, "name"]];
// الدرجة والمرحلة تُكتب أحياناً بالحروف: «السابعة»، «الحادية عشرة»
const BK_ORD = ["اولي", "ثانيه", "ثالثه", "رابعه", "خامسه", "سادسه", "سابعه", "ثامنه", "تاسعه", "عاشره"];
function bkOrd(v) { const n = BK_N(v).replace(/^(الدرجه|المرحله|درجه|مرحله)\s*/, "").replace(/^ال/, "").replace(/ي$/, "ي");
  if (/حاديه|احدي/.test(n)) return 11; if (/عشر/.test(n) && /ثانيه|ثاني/.test(n)) return 12;
  const i = BK_ORD.findIndex(w => n.startsWith(w) || n.startsWith(w.replace(/ه$/, ""))); return i >= 0 ? i + 1 : null; }
const bkFields = () => EMP_FIELDS().filter(f => f[0] !== "sect" && f[2] !== "textarea" || f[0] === "notes");
function bkMapHead(head) {
  const F = bkFields(), used = new Set();
  return head.map(h => {
    const hn = BK_N(h).replace(/\*/g, "").trim(); if (!hn) return null;
    let f = F.find(x => BK_N(x[1]) === hn) || F.find(x => BK_N(x[1]).split(" (")[0] === hn);
    if (!f && BK_ALIAS[hn]) f = F.find(x => x[0] === BK_ALIAS[hn]);
    if (!f) { const c = F.filter(x => BK_N(x[1]).startsWith(hn + " ")); if (c.length === 1) f = c[0]; }
    if (!f) { const k = (BK_RX.find(([rx]) => rx.test(hn)) || [])[1]; if (k) f = F.find(x => x[0] === k); }
    if (!f || used.has(f[0])) return null; used.add(f[0]); return f;
  });
}
function bkDate(v) {
  v = BK_DIG(v).replace(/\s*م$/, ""); if (!v) return "";
  if (/^(19|20)\d\d$/.test(v)) return `${v}-01-01`;   // سنة فقط
  if (/^\d{4,6}(\.\d+)?$/.test(v) && +v > 60 && +v < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(+v) * 864e5); return d.toISOString().slice(0, 10); }
  let m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/); if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = v.match(/^(\d{4})$/); if (m) return `${m[1]}-01-01`;
  return null;
}
function bkValue(f, raw, ctx) {
  const [k, , type, op] = f; let v = String(raw ?? "").trim(); if (!v) return { v: undefined };
  if (k === "gender") return /انث|انثي|f/i.test(BK_N(v)) ? { v: "أنثى" } : /ذكر|^m/i.test(BK_N(v)) ? { v: "ذكر" } : { err: `الجنس غير مفهوم (${v})` };
  if (type === "date") { const d = bkDate(v); return d === null ? { err: `تاريخ غير مفهوم في «${f[1]}» (${v})` } : { v: d }; }
  if (type === "number") { const dg = BK_DIG(v); let n = /\d/.test(dg) ? Number((dg.match(/\d+(\.\d+)?/) || [""])[0]) : NaN;
    if (isNaN(n) && (k === "grade" || k === "stage")) n = bkOrd(v) ?? NaN;
    return isNaN(n) ? { err: `قيمة غير مفهومة في «${f[1].split(" (")[0]}» (${v})` } : { v: n }; }
  if (k === "empNo" || k === "bioId" || k === "phone" || k === "nationalId") return { v: BK_DIG(v).replace(/\.0$/, "") };
  if (k === "divId") { const d = (cfg().divisions || []).find(x => BK_N(x.name) === BK_N(v) || BK_N(x.name).includes(BK_N(v))); return d ? { v: d.id } : { err: `شعبة غير معروفة (${v})` }; }
  if (k === "deptId") { const d = S.d.departments.find(x => BK_N(x.name) === BK_N(v)); if (d) return { v: d.id }; ctx.newUnits.add(v.trim()); return { v: "new:" + v.trim() }; }
  if (type === "select" && Array.isArray(op)) {
    const hit = op.find(o => Array.isArray(o) ? BK_N(o[1]) === BK_N(v) || BK_N(o[0]) === BK_N(v) : BK_N(o) === BK_N(v));
    if (k === "hajjUsed") return { v: /نعم|1|yes/i.test(v) ? "1" : "" };
    return { v: hit ? (Array.isArray(hit) ? hit[0] : hit) : v };
  }
  return { v };
}
function bkParse(rows) {
  rows = rows.filter(r => r.some(x => String(x ?? "").trim()));
  if (rows.length < 2) throw new Error("الملف فارغ أو فيه صف العناوين فقط");
  // صف العناوين: أول صف فيه عمود الاسم
  // صف العناوين: أكثر صف (من أول 20) تُفهم أعمدته وفيه عمود الاسم، فتُتجاوز صفوف العنوان فوق الجدول
  let hi = -1, best = 0; rows.slice(0, 20).forEach((r, i) => { const m = bkMapHead(r).filter(Boolean); if (m.some(f => f[0] === "name") && m.length > best) { best = m.length; hi = i; } });
  if (hi < 0) throw new Error("لم أجد صف عناوين فيه عمود «الاسم». تأكد أن للجدول صف عناوين (الاسم، الرقم الوظيفي، …)، أو استعمل القالب.");
  const map = bkMapHead(rows[hi]), ignored = rows[hi].filter((h, i) => String(h).trim() && !map[i]);
  const hasNo = map.some(f => f && f[0] === "empNo");   // بلا رقم وظيفي: المطابقة بالاسم، ولا تُنشأ حسابات لهم حتى يُضاف الرقم
  const ctx = { newUnits: new Set() }, byNo = new Map(S.d.employees.filter(e => e.empNo).map(e => [BK_DIG(e.empNo), e])), seen = new Set();
  const out = [], bad = [], warn = [], byName = new Map(S.d.employees.map(e => [BK_N(e.name), e]));
  rows.slice(hi + 1).forEach((r, i) => {
    const line = hi + i + 2, rec = {}, errs = [];
    const warns = [];
    map.forEach((f, j) => { if (!f) return; const x = bkValue(f, r[j], ctx); if (x.err) (["name", "empNo"].includes(f[0]) ? errs : warns).push(x.err); else if (x.v !== undefined) rec[f[0]] = x.v; });
    if (!rec.name) errs.unshift("الاسم فارغ"); if (!rec.empNo && hasNo) errs.unshift("الرقم الوظيفي فارغ");
    if (warns.length) warn.push({ line, name: rec.name || "", errs: warns });
    const key = rec.empNo || "n:" + BK_N(rec.name);
    if (rec.name && seen.has(key)) errs.unshift(rec.empNo ? "الرقم الوظيفي مكرر في الملف" : "الاسم مكرر في الملف");
    if (errs.length) return bad.push({ line, name: rec.name || "", errs });
    seen.add(key);
    const old = rec.empNo ? byNo.get(rec.empNo) : byName.get(BK_N(rec.name));
    out.push(old ? { ...old, ...rec, _upd: true } : { status: "مستمر", ...rec, _new: true });
  });
  return { out, bad, warn, hasNo, ignored, newUnits: [...ctx.newUnits], cols: map.filter(Boolean).map(f => f[1]) };
}

/* ---------- واجهة الاستيراد ---------- */
function bkTemplate() {
  const F = bkFields().filter(f => !["notes"].includes(f[0]));
  const head = F.map(f => f[1] + (f[4] ? " *" : ""));
  const ex = F.map(f => ({ name: "مثال: علي حسين كاظم الموسوي", empNo: "1001", gender: "ذكر", birthDate: "15/03/1985", jobTitle: "معالج طبيعي", divId: (cfg().divisions || [])[1]?.name || "", deptId: S.d.departments[0]?.name || "", employmentType: (cfg().employmentTypes || [])[0] || "", hireDate: "01/02/2010", grade: "6", stage: "3" })[f[0]] ?? "");
  csv("قالب استيراد الموظفين", head, [ex]);
}
function empImport() {
  let R = null;
  const bg = modal({ title: "استيراد الموظفين من Excel", size: "xl", body: `<div id="bk1">
    <ol class="small" style="line-height:1.9;margin:0 0 10px;padding-inline-start:20px">
      <li>نزّل <a href="#" id="bkt"><b>القالب</b></a> وافتحه في Excel (أو استعمل جدولك الحالي بشرط أن يكون صفه الأول عناوين الأعمدة).</li>
      <li>الأعمدة الضرورية: <b>الاسم</b> و<b>الرقم الوظيفي</b>، والباقي اختياري ويمكن إكماله لاحقاً. التاريخ بصيغة يوم/شهر/سنة.</li>
      <li>اختر الملف (xlsx أو xls أو csv)، أو انسخ الخلايا من Excel والصقها في المربع. ثم راجع المعاينة واضغط «استيراد».</li></ol>
    <div class="form" style="grid-template-columns:1fr"><div><label>ملف Excel</label><input type="file" id="bkf" accept="${typeof XL_ACCEPT === "string" ? XL_ACCEPT : ".xlsx,.csv,.txt"}"></div>
    <div><label>أو الصق الجدول هنا (مع صف العناوين)</label><textarea id="bkp" rows="4" placeholder="انسخ الخلايا من Excel مع صف العناوين ثم الصقها هنا"></textarea></div></div>
    <div class="hint">الموظف الموجود مسبقاً بنفس الرقم الوظيفي تُحدَّث بياناته بالخانات غير الفارغة فقط، ولا يتكرر.</div></div><div id="bk2"></div>`,
    ok: "استيراد", onOk: async () => {
      if (!R || !R.out.length) throw new Error("لا توجد سجلات صالحة للاستيراد");
      // إنشاء الوحدات غير الموجودة (في الشعبة المذكورة في الصف نفسه)
      if (R.newUnits.length) {
        const mk = R.newUnits.map(n => ({ name: n, divId: R.out.find(e => e.deptId === "new:" + n)?.divId || "" }));
        await saveBulk("departments", mk);
      }
      const items = R.out.map(e => { const x = { ...e }; delete x._new; delete x._upd; if (String(x.deptId || "").startsWith("new:")) { const n = x.deptId.slice(4); x.deptId = S.d.departments.find(d => d.name === n)?.id || ""; } return x; });
      for (let i = 0; i < items.length; i += 50) await saveBulk("employees", items.slice(i, i + 50));
      toast(`تم استيراد ${items.length} موظف`); render();
    } });
  const show = rows => {
    try {
      R = bkParse(rows);
      const nN = R.out.filter(x => x._new).length, nU = R.out.length - nN;
      $("#bk2", bg).innerHTML = `<div class="kpis" style="margin-top:10px">${kpi("موظف جديد", num(nN), "", "var(--ok)")}${kpi("تحديث موظف موجود", num(nU), "", "var(--info)")}${kpi("صفوف فيها خطأ", num(R.bad.length), R.bad.length ? "لن تُستورد" : "", R.bad.length ? "var(--bad)" : "var(--pri)")}</div>
        <p class="small muted">الأعمدة المقروءة: ${R.cols.map(esc).join("، ")}${R.ignored.length ? `<br>أعمدة لم تُفهم (ستُهمل): ${R.ignored.map(esc).join("، ")}` : ""}${R.newUnits.length ? `<br><b>وحدات جديدة ستُنشأ:</b> ${R.newUnits.map(esc).join("، ")}` : ""}</p>
        ${R.hasNo ? "" : `<div class="lmsg warn">لا يوجد عمود «الرقم الوظيفي»: سيُطابَق الموظف الموجود بالاسم، ولن تُنشأ حسابات دخول إلا لمن أُضيف رقمه لاحقاً.</div>`}
        ${R.warn.length ? `<div class="lmsg info"><b>خانات لم تُفهم وأُهملت (يُستورد الصف بدونها):</b><ul style="margin:4px 0">${R.warn.slice(0, 10).map(b => `<li>الصف ${b.line}${b.name ? ` (${esc(b.name)})` : ""}: ${b.errs.map(esc).join("، ")}</li>`).join("")}${R.warn.length > 10 ? `<li>و${R.warn.length - 10} صفاً آخر…</li>` : ""}</ul></div>` : ""}
        ${R.bad.length ? `<div class="lmsg warn"><b>صفوف لن تُستورد:</b><ul style="margin:4px 0">${R.bad.slice(0, 15).map(b => `<li>الصف ${b.line}${b.name ? ` (${esc(b.name)})` : ""}: ${b.errs.map(esc).join("، ")}</li>`).join("")}${R.bad.length > 15 ? `<li>و${R.bad.length - 15} صفاً آخر…</li>` : ""}</ul></div>` : ""}
        ${table(["", "الرقم الوظيفي", "الاسم", "الجنس", "العنوان الوظيفي", "الوحدة", "تاريخ التعيين"], R.out.slice(0, 12).map(e => `<tr><td>${e._new ? pill("جديد", "ok") : pill("تحديث", "info")}</td><td>${esc(e.empNo)}</td><td>${esc(e.name)}</td><td>${esc(e.gender || "")}</td><td>${esc(e.jobTitle || "")}</td><td>${esc(String(e.deptId || "").startsWith("new:") ? e.deptId.slice(4) : deptName(e.deptId))}</td><td>${e.hireDate ? fmt(e.hireDate) : "—"}</td></tr>`))}
        ${R.out.length > 12 ? `<p class="small muted">و${R.out.length - 12} موظفاً آخر…</p>` : ""}`;
      $("[data-ok]", bg).textContent = `استيراد (${R.out.length})`;
    } catch (e) { R = null; $("#bk2", bg).innerHTML = `<div class="lmsg err">${esc(e.message)}</div>`; }
  };
  $("#bkt", bg).onclick = ev => { ev.preventDefault(); bkTemplate(); };
  $("#bkf", bg).onchange = guard(async ev => { const f = ev.target.files[0]; if (f) show(await bkReadFile(f)); });
  $("#bkp", bg).oninput = ev => { const t = ev.target.value; if (t.trim()) show(bkCsv(t)); };
}

/* ---------- إنشاء الحسابات دفعة واحدة ---------- */
const bkPw = () => String(Math.floor(100000 + Math.random() * 900000));
function bulkAccounts(U) {
  const has = new Set(U.map(u => u.empId).filter(Boolean)), names = new Set(U.map(u => String(u.username)));
  const heads = new Set((cfg().divisions || []).map(d => d.headEmpId).filter(Boolean));
  const act = S.d.employees.filter(e => (e.status || "مستمر") === "مستمر" && !has.has(e.id));
  const ok = act.filter(e => e.empNo && !names.has(BK_DIG(e.empNo))), noNo = act.filter(e => !e.empNo), clash = act.filter(e => e.empNo && names.has(BK_DIG(e.empNo)));
  let stop = false, done = [];
  const bg = modal({ title: "إنشاء حسابات دخول للموظفين", size: "xl", body: `<div id="ba1">
    <div class="kpis">${kpi("موظف بلا حساب", num(ok.length), "سيُنشأ لهم حساب", "var(--ok)")}${kpi("لديهم حساب", num(has.size), "", "var(--info)")}${noNo.length ? kpi("بلا رقم وظيفي", num(noNo.length), "لا يمكن إنشاء حساب", "var(--bad)") : ""}${clash.length ? kpi("رقمه مستعمل اسماً لحساب آخر", num(clash.length), "", "var(--warn)") : ""}</div>
    <div class="form"><div class="full"><label>اسم المستخدم</label><input value="الرقم الوظيفي لكل موظف" disabled></div>
      <div class="full"><label>كلمة المرور الأولية</label><select id="bam"><option value="rnd">كلمة مرور مختلفة لكل موظف (6 أرقام عشوائية)</option><option value="one">كلمة مرور موحدة للجميع</option></select></div>
      <div class="full hide" id="baw"><label>كلمة المرور الموحدة (6 أحرف على الأقل)</label><input id="bap" dir="ltr"></div></div>
    <p class="hint">يُطلب من كل موظف تغيير كلمة المرور عند أول دخول. مسؤولو الشعب (المحددون في «الهيكل») يُنشأ لهم حساب «مسؤول شعبة»، والبقية «موظف».${noNo.length ? `<br>أكمل الرقم الوظيفي لهؤلاء ثم أعد العملية: ${noNo.slice(0, 8).map(e => esc(e.name)).join("، ")}${noNo.length > 8 ? "…" : ""}` : ""}</p>
    </div><div id="ba2"></div>`, ok: `إنشاء ${ok.length} حساب`, onOk: async el => {
      if (!ok.length) throw new Error("لا يوجد موظف بلا حساب");
      const mode = $("#bam", el).value, one = $("#bap", el).value.trim();
      if (mode === "one" && one.length < 6) throw new Error("كلمة المرور الموحدة 6 أحرف على الأقل");
      $("#ba1", el).classList.add("hide"); const P = $("#ba2", el), okB = $("[data-ok]", el); okB.classList.add("hide");
      const fails = []; let limit = false;
      P.innerHTML = `<div class="hr-bar" style="height:8px;background:#e3eef0;border-radius:6px;overflow:hidden"><div id="bab" style="height:100%;width:0;background:var(--pri,#0f766e);transition:width .3s"></div></div><p id="bat" class="small">جارٍ الإنشاء…</p><button class="btn sec sm" id="bas">إيقاف</button>`;
      $("#bas", el).onclick = () => { stop = true; };
      for (let i = 0; i < ok.length && !stop; i++) {
        const e = ok[i], pw = mode === "one" ? one : bkPw(), un = BK_DIG(e.empNo);
        try { await api("POST", "/api/users", { username: un, password: pw, name: e.name, empId: e.id, role: heads.has(e.id) ? "head" : "employee", bulk: true }); done.push({ e, un, pw }); }
        catch (x) { if (/too-many|quota|TOO_MANY/i.test(x.message || "")) { limit = true; break; } fails.push({ e, msg: x.message }); }
        $("#bab", el).style.width = Math.round((i + 1) / ok.length * 100) + "%";
        $("#bat", el).textContent = `تم إنشاء ${done.length} من ${ok.length}${fails.length ? ` · تعذّر ${fails.length}` : ""}`;
      }
      P.innerHTML = `<div class="lmsg ${limit || fails.length ? "warn" : "ok"}">تم إنشاء <b>${done.length}</b> حساب${limit ? `. <b>توقّف الإنشاء مؤقتاً</b> لأن خدمة الدخول (Firebase) تسمح بعدد محدود من الحسابات الجديدة كل ساعة من الجهاز نفسه. أعد الضغط على «إنشاء حسابات للموظفين» بعد ساعة فيُكمل الباقين فقط، أو أكمل من جهاز آخر.` : stop ? " (أوقفته أنت؛ أعد العملية لإكمال الباقين)." : "."}${fails.length ? `<br>تعذّر: ${fails.slice(0, 10).map(f => esc(f.e.name) + " (" + esc(f.msg) + ")").join("، ")}` : ""}</div>
        ${done.length ? `<p><b>احفظ كلمات المرور الآن</b>؛ لن تظهر مرة أخرى (يمكن تعيين كلمة جديدة لأي موظف لاحقاً).</p><div class="toolbar"><button class="btn" id="bap2">طباعة بطاقات الدخول</button><button class="btn sec" id="bax">تنزيل القائمة (Excel)</button></div>
        ${table(["الاسم", "اسم المستخدم", "كلمة المرور الأولية"], done.map(d => `<tr><td>${esc(d.e.name)}</td><td dir="ltr" style="text-align:right">${esc(d.un)}</td><td dir="ltr" style="text-align:right"><b>${esc(d.pw)}</b></td></tr>`))}` : ""}`;
      if (done.length) {
        $("#bap2", el).onclick = () => bkCards(done);
        $("#bax", el).onclick = () => csv("حسابات الموظفين", ["الرقم الوظيفي", "الاسم", "اسم المستخدم", "كلمة المرور الأولية"], done.map(d => [d.e.empNo, d.e.name, d.un, d.pw]));
      }
      return false;   // تبقى النافذة مفتوحة لعرض النتائج
    } });
  $("#bam", bg).onchange = ev => $("#baw", bg).classList.toggle("hide", ev.target.value !== "one");
  const x = $$("[data-x]", bg); x.forEach(b => b.addEventListener("click", () => { stop = true; if (done.length) render(); }));
}
// بطاقات دخول للطباعة: 8 بطاقات في ورقة A4
function bkCards(list) {
  const url = location.origin + location.pathname.replace(/index\.html$/, ""), c = cfg();
  const w = window.open("", "_blank"); if (!w) return toast("اسمح بالنوافذ المنبثقة للطباعة", true);
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>بطاقات الدخول</title><style>
    @page{size:A4;margin:10mm}body{font-family:Cairo,Tahoma,sans-serif;margin:0}.g{display:grid;grid-template-columns:1fr 1fr;gap:6mm}
    .c{border:1.5px dashed #555;border-radius:8px;padding:5mm 6mm;break-inside:avoid;font-size:12.5px;line-height:1.75}.c h4{margin:0 0 2mm;font-size:13px;color:#0f5f58}
    .k{display:flex;justify-content:space-between;border-bottom:1px dotted #bbb}.k b{direction:ltr;font-size:14px;letter-spacing:.5px}.n{font-size:10.5px;color:#444;margin-top:2mm}
  </style></head><body><div class="g">${list.map(d => `<div class="c"><h4>${esc(c.centerName)} — نظام دوامي</h4>
    <div class="k"><span>الاسم</span><span>${esc(d.e.name)}</span></div><div class="k"><span>اسم المستخدم</span><b>${esc(d.un)}</b></div><div class="k"><span>كلمة المرور الأولية</span><b>${esc(d.pw)}</b></div>
    <div class="n">الرابط: <span dir="ltr">${esc(url)}</span><br>عند أول دخول سيُطلب منك اختيار كلمة مرور جديدة خاصة بك، فلا تشاركها مع أحد.</div></div>`).join("")}</div>
    <script>setTimeout(()=>print(),400)<\/script></body></html>`);
  w.document.close();
}

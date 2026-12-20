/* ================== الأرشيف الإلكتروني: الصادرة / الواردة / ملفات الموظفين ================== */
const AR_DOCTYPES = ["هوية / بطاقة موحدة", "شهادة دراسية", "أمر تعيين / مباشرة", "أمر إداري", "كتاب شكر", "عقوبة", "إجازة / تقرير طبي", "عقد", "أخرى"];
const AR_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx";
const arAll = () => S.d.archive || [];
const arSize = n => n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
const arIcon = x => ({ pdf: "📕", jpg: "🖼️", jpeg: "🖼️", png: "🖼️", webp: "🖼️", doc: "📘", docx: "📘", xls: "📗", xlsx: "📗" }[x] || "📄");
const arOpen = id => HR.openFile(id, false);
const arLink = a => `<a href="#" class="arf" data-ao="${a.id}" title="${esc(a.orig)} — ${arSize(a.size)}">${arIcon(a.ext)} ${esc(a.title || a.orig)}</a>`;

function arRead(file) {
  return new Promise((res, rej) => {
    if (!file) return rej(new Error("اختر الملف أولاً"));
    if (file.size > 10 * 1024 * 1024) return rej(new Error("حجم الملف أكبر من 10 ميغابايت (حد نسخة الإنترنت)؛ صغّر دقة المسح أو قسّمه"));
    const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = () => rej(new Error("تعذّرت قراءة الملف")); r.readAsDataURL(file);
  });
}
async function arUpload(file, meta) {
  const data = await arRead(file);
  const a = await api("POST", "/api/archive/upload", { ...meta, name: file.name, data });
  (S.d.archive || (S.d.archive = [])).push(a); liveRebase();
  return a;
}
async function arSaveMeta(id, meta) {
  const a = await api("PUT", `/api/archive/${id}`, meta);
  const i = arAll().findIndex(x => x.id === id); if (i >= 0) S.d.archive[i] = a; liveRebase(); return a;
}
async function arDelete(id) { await api("DELETE", `/api/archive/${id}`); S.d.archive = arAll().filter(x => x.id !== id); liveRebase(); }

/* نافذة رفع/تعديل. cfg: {kind, letterId, empId, title, rec} */
function arForm(cfgx) {
  const rec = cfgx.rec || {}, kind = cfgx.kind || rec.kind, isNew = !rec.id;
  const e = rec.empId || cfgx.empId;
  const lbl = { out: "كتاب صادر (نسخة ممسوحة)", in: "كتاب وارد", emp: "وثيقة موظف" }[kind];
  modal({
    title: (isNew ? "أرشفة " : "تعديل ") + lbl,
    body: `<div class="form">
    ${isNew ? `<div class="full"><label>الملف (PDF أو صورة أو Word/Excel — حتى 10 ميغابايت) <span class="req">*</span></label><input type="file" name="file" accept="${AR_ACCEPT}"></div>` : `<div class="full muted">${arLink(rec)} — ${arSize(rec.size)}</div>`}
    ${kind === "emp" ? `<div class="full"><label>الموظف <span class="req">*</span></label>${e ? `<input value="${esc(emp(e)?.name || "")}" disabled><input type="hidden" name="empId" value="${esc(e)}">` : `<input name="empName" list="arEmps" placeholder="اكتب الاسم أو الرقم الوظيفي" autocomplete="off"><datalist id="arEmps">${S.d.employees.map(x => `<option value="${esc(x.name)} — ${esc(x.empNo || "")}">`).join("")}</datalist>`}</div>
    <div><label>نوع الوثيقة</label><select name="docType">${opts(AR_DOCTYPES, rec.docType)}</select></div>` : ""}
    <div class="${kind === "emp" ? "" : "full"}"><label>${kind === "emp" ? "العنوان / الوصف" : "العنوان (يظهر في القائمة)"}</label><input name="title" value="${esc(rec.title || cfgx.title || "")}" placeholder="مثال: كتاب تبليغ بالمباشرة"></div>
    ${kind !== "emp" ? `<div><label>رقم الكتاب${kind === "in" ? " (رقم الجهة المرسلة)" : ""}</label><input name="number" value="${esc(rec.number || "")}"></div>` : ""}
    <div><label>التاريخ</label><input type="date" name="date" value="${esc(rec.date || today())}"></div>
    ${kind !== "emp" ? `<div class="full"><label>${kind === "in" ? "الجهة المرسِلة" : "الجهة المرسَل إليها"}</label><input name="party" list="arParties" value="${esc(rec.party || "")}" autocomplete="off"><datalist id="arParties">${[...new Set([...(typeof ltParties === "function" ? ltParties().map(p => p.name) : []), ...arAll().map(x => x.party).filter(Boolean)])].map(n => `<option value="${esc(n)}">`).join("")}</datalist></div>
    <div class="full"><label>الموضوع</label><input name="subject" value="${esc(rec.subject || "")}"></div>` : ""}
    <div class="full"><label>ملاحظات</label><input name="note" value="${esc(rec.note || "")}"></div></div>`,
    ok: isNew ? "رفع وأرشفة" : "حفظ",
    onOk: async el => {
      const v = formVals(el);
      if (isNew) {
        const file = $('[name="file"]', el).files[0];
        let empId = v.empId || "";
        if (kind === "emp" && !empId) {
          const m = S.d.employees.find(x => `${x.name} — ${x.empNo || ""}` === v.empName) || S.d.employees.filter(x => x.name === v.empName || x.empNo === v.empName)[0];
          if (!m) throw new Error("اختر الموظف من القائمة المقترحة");
          empId = m.id;
        }
        await arUpload(file, { kind, letterId: cfgx.letterId || "", empId, title: v.title || (file && file.name.replace(/\.[^.]+$/, "")) || "", number: v.number, date: v.date, party: v.party, subject: v.subject, docType: v.docType, note: v.note });
        toast("تمت الأرشفة");
      } else { await arSaveMeta(rec.id, v); toast("تم الحفظ"); }
      render();
    }
  });
}

/* بنود القائمة: فتح الملف وتعديله وحذفه */
function arActions(a) {
  return `<button class="btn sec sm" data-ao="${a.id}">فتح</button> <button class="btn sec sm" data-adl="${a.id}">تنزيل</button> <button class="btn sec sm" data-aedit="${a.id}">تعديل</button>${S.me.role === "admin" ? ` <button class="btn sec sm" data-adel="${a.id}">حذف</button>` : ""}`;
}
function arBind(v) {
  v.onclick = guard(async e => {
    const b = e.target.closest("[data-ao],[data-adl],[data-aedit],[data-adel],[data-aatt],[data-anew],[data-lp]"); if (!b) return;
    e.preventDefault();
    if (b.dataset.ao) return arOpen(b.dataset.ao);
    if (b.dataset.adl) return HR.openFile(b.dataset.adl, true);
    if (b.dataset.aedit) return arForm({ rec: arAll().find(x => x.id === b.dataset.aedit) });
    if (b.dataset.adel) { const a = arAll().find(x => x.id === b.dataset.adel); return confirmBox(`حذف «${esc(a.title || a.orig)}» من الأرشيف؟ (يُنقل الملف إلى مجلد _deleted ويمكن استرجاعه يدوياً)`, async () => { await arDelete(a.id); toast("تم الحذف"); render(); }, "حذف"); }
    if (b.dataset.aatt) { const l = (S.d.letters || []).find(x => x.id === b.dataset.aatt); return arForm({ kind: "out", letterId: l.id, rec: { date: l.date, title: `النسخة الموقعة — ${l.number}`, number: l.number, party: (l.to || []).join("، "), subject: l.subject } }); }
    if (b.dataset.lp) { const l = (S.d.letters || []).find(x => x.id === b.dataset.lp); return l && printLetter(l); }
    if (b.dataset.anew) return arForm({ kind: b.dataset.anew, empId: b.dataset.aemp || "" });
  });
}

function pgArchive(v) {
  const tab = curTab("ar", "out"), f = S.sub.arf || (S.sub.arf = { q: "" });
  const tb = tabs("ar", [["out", "📤 الصادرة"], ["in", "📥 الواردة"], ["emp", "👤 ملفات الموظفين"]]);
  const A = arAll(), q = (f.q || "").trim();
  const hit = (...xs) => !q || xs.join(" ").includes(q);
  let head, rows, add = "", count;
  if (tab === "out") {
    const letters = (S.d.letters || []).map(l => ({ s: "l", d: l.date || "", l }));
    const files = A.filter(a => a.kind === "out" && !a.letterId).map(a => ({ s: "f", d: a.date || "", a }));
    const items = [...letters, ...files].filter(x => x.s === "l" ? hit(x.l.subject, x.l.number, (x.l.to || []).join(" ")) : hit(x.a.title, x.a.number, x.a.party, x.a.subject)).sort((a, b) => b.d.localeCompare(a.d));
    count = items.length;
    head = ["العدد", "التاريخ", "الموضوع", "الجهة", "الأصل / النسخة الممسوحة", "إجراءات"];
    rows = items.map(x => {
      if (x.s === "l") {
        const l = x.l, sc = A.filter(a => a.letterId === l.id);
        return `<tr><td><b>${esc(l.number)}</b></td><td>${fmt(l.date)}</td><td class="wrap">${l.type === "order" ? pill("أمر إداري") + " " : ""}${esc(l.subject || "")}</td><td class="wrap">${esc((l.to || []).join("، "))}</td>
        <td class="wrap">${pill("من النظام", "ok")} ${sc.length ? sc.map(arLink).join("<br>") : `<span class="muted">لا توجد نسخة موقّعة</span>`}</td>
        <td><button class="btn sec sm" data-aatt="${l.id}">📎 إرفاق النسخة الموقّعة</button> <button class="btn sec sm" data-lp="${l.id}">🖨️ عرض الكتاب</button></td></tr>`;
      }
      const a = x.a; return `<tr><td><b>${esc(a.number || "—")}</b></td><td>${fmt(a.date)}</td><td class="wrap">${esc(a.subject || a.title)}</td><td class="wrap">${esc(a.party || "")}</td><td class="wrap">${pill("ممسوح", "")} ${arLink(a)}</td><td>${arActions(a)}</td></tr>`;
    });
    add = `<button class="btn" data-anew="out">+ أرشفة كتاب صادر ممسوح</button>`;
  } else if (tab === "in") {
    const items = A.filter(a => a.kind === "in" && hit(a.title, a.number, a.party, a.subject, a.reg)).sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || ""));
    count = items.length;
    head = ["رقم الوارد", "رقم الكتاب", "التاريخ", "الجهة المرسِلة", "الموضوع", "الملف", "إجراءات"];
    rows = items.map(a => `<tr><td><b>${esc(a.reg || "")}</b></td><td>${esc(a.number || "—")}</td><td>${fmt(a.date)}</td><td class="wrap">${esc(a.party || "")}</td><td class="wrap">${esc(a.subject || a.title)}</td><td class="wrap">${arLink(a)}</td><td>${arActions(a)}</td></tr>`);
    add = `<button class="btn" data-anew="in">+ تسجيل كتاب وارد</button>`;
  } else {
    const items = A.filter(a => a.kind === "emp" && hit(a.title, a.docType, emp(a.empId)?.name, emp(a.empId)?.empNo)).sort((a, b) => (emp(a.empId)?.name || "").localeCompare(emp(b.empId)?.name || "", "ar") || (b.date || "").localeCompare(a.date || ""));
    count = items.length;
    head = ["الموظف", "نوع الوثيقة", "الوصف", "التاريخ", "الملف", "إجراءات"];
    rows = items.map(a => `<tr><td><a href="#/emp/${a.empId}">${esc(emp(a.empId)?.name || "—")}</a></td><td>${esc(a.docType || "")}</td><td class="wrap">${esc(a.title)}</td><td>${fmt(a.date)}</td><td class="wrap">${arLink(a)}</td><td>${arActions(a)}</td></tr>`);
    add = `<button class="btn" data-anew="emp">+ إضافة وثيقة لموظف</button>`;
  }
  v.innerHTML = tb + `<div class="toolbar"><input type="search" id="arq" placeholder="بحث بالرقم أو الجهة أو الموضوع أو اسم الموظف" value="${esc(f.q)}"><span class="grow"></span>${add}</div>
  <div class="card" style="padding:0">${table(head, rows, "لا توجد سجلات بعد")}</div>
  <p class="hint">يُحفظ كل ملف على الإنترنت (Firebase) خارج قاعدة البيانات، ويُسجَّل كل فتح وتنزيل في سجل التدقيق. الأنواع المسموحة: PDF وصور وWord وExcel، حتى 10 ميغابايت للملف. المساحة المجانية محدودة (نحو 1 غيغابايت لكل البيانات)، فامسح بدقة معتدلة.</p>`;
  const qi = $("#arq", v); qi.oninput = () => { f.q = qi.value; render(); const n = $("#arq"); n.focus(); n.setSelectionRange(99, 99); };
  arBind(v);
}

/* تبويب الأرشيف داخل ملف الموظف */
function empArchiveTab(e) {
  return `<div id="arbox">${empArchiveInner(e)}</div>`;
}
function empArchiveInner(e) {
  const A = arAll().filter(a => a.kind === "emp" && a.empId === e.id).sort((x, y) => (y.date || "").localeCompare(x.date || ""));
  return `<div class="toolbar no-print"><span class="grow"></span><button class="btn" data-anew="emp" data-aemp="${e.id}">+ إضافة وثيقة</button></div>
  <div class="card" style="padding:0">${table(["نوع الوثيقة", "الوصف", "التاريخ", "الملف", "إجراءات"], A.map(a => `<tr><td>${esc(a.docType || "")}</td><td class="wrap">${esc(a.title)}</td><td>${fmt(a.date)}</td><td class="wrap">${arLink(a)}</td><td>${arActions(a)}</td></tr>`), "لا توجد وثائق مؤرشفة لهذا الموظف")}</div>`;
}
function bindEmpArchive(v) { const b = $("#arbox", v); b && arBind(b); }

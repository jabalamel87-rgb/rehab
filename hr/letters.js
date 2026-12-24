/* ================== الكتب الرسمية: تنضيد تلقائي ================== */
const LT_GREET = ["", "تحية طيبة…", "السلام عليكم ورحمة الله وبركاته…"];
const LT_CLOSE = ["", "مع التقدير.", "وتفضلوا بقبول فائق الاحترام والتقدير."];
const LT_DEFAULT_PARTIES = ["مدير عام دائرة صحة كربلاء المقدسة", "معاون المدير العام للشؤون الإدارية والمالية", "قسم الشؤون القانونية", "قسم الحسابات", "قسم التدقيق الداخلي", "شعبة الموارد البشرية", "الإضبارة الشخصية"];
const ltKind = k => (S.d.parties || []).filter(p => p.id !== "cfg" && (p.kind || "") === (k || ""))
const ltParties = () => ltKind("").sort((a, b) => a.name.localeCompare(b.name, "ar"));
const LT_FONTS = { "Arial": "Arial,'Liberation Sans',sans-serif", "Times New Roman": "'Times New Roman','Liberation Serif',serif" };
const ltCfg = () => (S.d.parties || []).find(p => p.id === "cfg") || {};

function letterHTML(r, forWord) {
  const c = cfg();
  const paras = String(r.body || "").split(/\n/).map(l => l.trim() ? `<p>${esc(l)}</p>` : "<p>&nbsp;</p>").join("");
  const to = (r.to || []).map(n => `<div class="lto"><b>إلى / ${esc(n)}</b></div>`).join("") || `<div class="lto muted">إلى / ……</div>`;
  const cc = (r.cc || []).length ? `<div class="lcc"><b>نسخة منه إلى:</b>${r.cc.map(n => `<div>- ${esc(n)}</div>`).join("")}</div>` : "";
  const logo = forWord ? "" : `<img src="assets/moh-logo.png" alt="" onerror="this.remove()">`;
  const blank = `<span class="sl">&nbsp;&nbsp;/&nbsp;&nbsp;</span>`;
  const atts = String(r.attach || "").split(/\n/).map(x => x.trim()).filter(Boolean);
  const nd = r.showNo ? `<br>العدد ${esc(r.number || "")}<br>التاريخ ${fmt(r.date)}` : `<br>العدد ${blank}<br>التاريخ ${blank}`;
  const ff = LT_FONTS[r.font] || LT_FONTS.Arial;
  return arDigits(`<div class="lsheet" style="font-family:${ff}">
  <table class="lh"><tr>
   <td class="lh-r">جمهورية العراق<br>وزارة الصحة<br>${esc(c.authority)}<br><span class="cn">${esc(c.centerName)}</span>${nd}</td>
   <td class="lh-c">${logo}</td>
   <td class="lh-l" dir="ltr">Republic of Iraq<br>Ministry of Health<br>${esc(c.authorityEn)}<br><span class="cn">${esc(c.centerNameEn)}</span></td>
  </tr></table>
  <hr class="lhr">
  ${r.type === "order" ? `<div class="lord"><span></span><b>أمر إداري</b><span class="lline"></span></div>` : to + (r.subject ? `\n  <div class="lsub">م / ${esc(r.subject)}</div>` : "")}
  ${r.greet ? `<div class="lgr">${esc(r.greet)}</div>` : ""}
  <div class="lbody">${paras}</div>
  ${r.close ? `<div class="lcl">${esc(r.close)}</div>` : ""}
  ${atts.length ? `<div class="latt"><div class="lat"><u>المرفقات:</u></div>${atts.map(x => `<div class="lai">• ${esc(x)}</div>`).join("")}</div>` : ""}
  <div class="sp2"></div>
  ${r.signer || r.signerJob ? `<div class="lsg"><div>${r.signerJob ? esc(r.signerJob) + "<br>" : ""}<b>${esc(r.signer || "")}</b>${r.signerTitle ? "<br>" + esc(r.signerTitle) : ""}</div></div>` : ""}
  <div class="sp1"></div>
  <div class="lfoot">${cc}<div class="lprep">${esc(r.createdBy || S.me?.name || "")} — ${fmt((r.createdAt || "").slice(0, 10) || today())}</div></div>
  </div>`);
}
// الأرقام في الكتب والأوامر مشرقية (٠١٢٣…): تُحوَّل في النص فقط، لا داخل الوسوم والأنماط
function arDigits(h) { return h.replace(/(^|>)([^<]*)/g, (m, a, t) => a + t.replace(/&#?\w+;/g, x => x.replace(/\d/g, "\u0000$&")).replace(/(?<!\u0000)\d/g, d => "٠١٢٣٤٥٦٧٨٩"[d]).replace(/\u0000/g, "")); }

// نسختان على ورقة A4 أفقية: نسخة ترسل للجهة ونسخة للحفظ
const letterTwoUp = r => { const h = letterHTML(r); return `<div class="two">${h}<div class="cut"></div>${h}</div>`; };
function printLetter(r) {
  let d = document.getElementById("lprint"); if (d) d.remove();
  d = document.createElement("div"); d.id = "lprint"; d.innerHTML = letterTwoUp(r); document.body.appendChild(d);
  document.body.classList.add("plet");
  const done = () => { document.body.classList.remove("plet"); d.remove(); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  setTimeout(() => window.print(), 80);
}
function wordLetter(r) {
  const css = `@page{size:148mm 210mm;margin:8mm}body{font-family:${LT_FONTS[r.font] || LT_FONTS.Arial};direction:rtl;font-size:11pt;line-height:1.7}table{width:100%}td{vertical-align:top;font-size:9pt;line-height:1.15}table.lh{table-layout:fixed}td{font-size:9pt}.lsg{text-align:left;margin-top:20pt}.lsg>div{display:inline-block;text-align:center}.lhr{border:0;border-top:1.5pt solid #000;margin:8pt 0}.latt{margin-top:26pt;font-size:11pt}.lfoot{margin-top:20pt}.lprep{font-size:7pt;color:#444;margin-top:8pt;padding-top:4pt;border-top:1pt solid #000}.lto{text-align:center;font-weight:bold}.lh-r{width:44%}.lh-c{width:12%;text-align:center;vertical-align:middle}.lh-l{width:44%}.cn{white-space:nowrap}.lh-l{text-align:left}.lh-c{text-align:center}.lord{text-align:center;font-weight:bold;margin:6pt 0}.lline{display:inline-block;width:40pt;border-top:1.5pt solid #000;vertical-align:middle;margin-right:6pt}.lsub{text-align:center;font-weight:bold;text-decoration:underline;margin:3pt 0 8pt}p{margin:0 0 6pt;text-indent:24pt;text-align:justify}.lsg{text-align:left;margin-top:30pt}.lcl{text-align:center;margin-top:10pt}.lcc{font-size:12pt}`;
  const html = `<html dir="rtl" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>كتاب</title><style>${css}</style></head><body><div style="border:1.5pt solid #000;padding:8pt">${letterHTML(r, true)}</div></body></html>`;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿", html], { type: "application/msword" }));
  a.download = `كتاب-${String(r.number || "مسودة").replace(/[\/\\]/g, "-")}.doc`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

/* ===== حقول الاختيار: قائمة منسدلة + بحث بالحروف + حفظ الجديد للمرات القادمة ===== */
const ltNames = k => ltKind(k).map(p => p.name).sort((a, b) => a.localeCompare(b, "ar"));
async function ltRemember(kind, name, extra) {   // يحفظ عنصراً جديداً فقط
  name = String(name || "").trim(); if (!name || ltKind(kind).some(p => p.name === name)) return;
  await save("parties", { ...(kind ? { kind } : {}), name, ...(extra || {}) });
}
const ltDelItem = async (kind, name) => { const p = ltKind(kind).find(x => x.name === name); if (p) await del("parties", p.id); };

/* اختيار متعدد (شرائح): الجهات / نسخة منه / المرفقات */
function partyPick(host, init, onChange, kind = "", ph = "ابحث أو اكتب…") {
  let sel = [...init];
  host.innerHTML = `<div class="pp"><div class="chips"></div><div class="ppin"><input placeholder="${esc(ph)}" autocomplete="off"><button type="button" class="ppb" tabindex="-1" title="كل المحفوظ">▾</button></div><div class="pl" hidden></div></div>`;
  const chips = $(".chips", host), inp = $("input", host), list = $(".pl", host);
  const drawChips = () => { chips.innerHTML = sel.map((n, i) => `<span class="chip">${esc(n)}<b data-i="${i}">×</b></span>`).join(""); };
  const add = n => { if (n && !sel.includes(n)) sel.push(n); inp.value = ""; drawChips(); list.hidden = true; onChange(sel); };
  const show = all => {
    const q = inp.value.trim(), names = ltNames(kind).filter(n => !sel.includes(n) && (all || !q || n.includes(q)));
    const exact = ltNames(kind).includes(q) || sel.includes(q);
    list.innerHTML = names.slice(0, 60).map(n => `<div data-n="${esc(n)}"><span>${esc(n)}</span><b class="dx" data-d="${esc(n)}" title="حذف من المحفوظ">×</b></div>`).join("") +
      (q && !exact ? `<div class="new" data-new="${esc(q)}">＋ إضافة «${esc(q)}» وحفظها للمرات القادمة</div>` : "") ||
      `<div class="muted">لا يوجد محفوظ بعد. اكتب لإضافة أول عنصر.</div>`;
    list.hidden = false;
  };
  inp.oninput = () => show(false); inp.onclick = () => show(false);
  inp.onkeydown = e => {
    if (e.key === "Enter") { e.preventDefault(); const f = $("[data-n],[data-new]", list); if (f && !list.hidden) f.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); }
    if (e.key === "Escape") list.hidden = true;
  };
  inp.onblur = () => setTimeout(() => { list.hidden = true; }, 150);
  $(".ppb", host).onmousedown = e => { e.preventDefault(); if (list.hidden) { inp.focus(); show(true); } else list.hidden = true; };
  list.onmousedown = guard(async e => {
    e.preventDefault();
    const d = e.target.closest("[data-d]"); if (d) { await ltDelItem(kind, d.dataset.d); show(false); return; }
    const t = e.target.closest("[data-n],[data-new]"); if (!t) return;
    if (t.dataset.new) { await ltRemember(kind, t.dataset.new); toast("حُفظ للمرات القادمة"); add(t.dataset.new); } else add(t.dataset.n);
  });
  chips.onclick = e => { const b = e.target.closest("[data-i]"); if (b) { sel.splice(+b.dataset.i, 1); drawChips(); onChange(sel); } };
  drawChips();
  return { get: () => sel };
}

/* خانة منفردة بقائمة اقتراحات: الموضوع / الموظف / النصوص المحفوظة */
function comboInput(host, o) {
  host.innerHTML = `<div class="pp"><div class="ppin"><input autocomplete="off" placeholder="${esc(o.ph || "")}"><button type="button" class="ppb" tabindex="-1">▾</button></div><div class="pl" hidden></div></div>`;
  const inp = $("input", host), list = $(".pl", host); inp.value = o.text || "";
  let cur = [];
  const show = all => {
    const q = inp.value.trim(); cur = o.items().filter(it => all || !q || it.label.includes(q)).slice(0, 60);
    list.innerHTML = cur.map((it, i) => `<div data-i="${i}"><span>${esc(it.label)}</span>${o.del && !it.nodel ? `<b class="dx" data-d="${i}" title="حذف من المحفوظ">×</b>` : ""}</div>`).join("") || `<div class="muted">${esc(o.empty || "لا يوجد محفوظ بعد.")}</div>`;
    list.hidden = false;
  };
  inp.oninput = () => { o.onType && o.onType(inp.value); show(false); };
  inp.onclick = () => show(false);
  inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); const f = $("[data-i]", list); if (f && !list.hidden) f.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); } if (e.key === "Escape") list.hidden = true; };
  inp.onblur = () => setTimeout(() => { list.hidden = true; }, 150);
  $(".ppb", host).onmousedown = e => { e.preventDefault(); if (list.hidden) { inp.focus(); show(true); } else list.hidden = true; };
  list.onmousedown = guard(async e => {
    e.preventDefault();
    const d = e.target.closest("[data-d]"); if (d) { await o.del(cur[+d.dataset.d]); show(false); return; }
    const t = e.target.closest("[data-i]"); if (!t) return;
    const it = cur[+t.dataset.i]; inp.value = o.clear ? "" : it.label; list.hidden = true; o.onPick(it);
  });
  return { get: () => inp.value.trim(), set: v => { inp.value = v; } };
}

function editLetter(rec = {}) {
  const isOrder = rec.type === "order";
  const cf = ltCfg();
  rec = { date: today(), greet: cf.greet ?? LT_GREET[1], close: cf.close ?? LT_CLOSE[1], signer: cf.signer || "", signerJob: cf.signerJob || "", signerTitle: cf.signerTitle || "مدير المركز", font: cf.font || "Arial", to: [], cc: [], ...rec };
  let cur = rec;
  const attInit = String(rec.attach || "").split(/\n/).map(x => x.trim()).filter(Boolean);
  const empItems = () => [...S.d.employees].sort((a, b) => a.name.localeCompare(b.name, "ar")).map(e => ({ id: e.id, label: `${e.name}${e.empNo ? " (" + e.empNo + ")" : ""}` }));
  const textTitle = t => String(t).replace(/\s+/g, " ").trim().slice(0, 70);
  modal({
    title: rec.id ? `${isOrder ? "أمر إداري" : "كتاب"} رقم ${esc(rec.number)}` : (isOrder ? "أمر إداري جديد" : "كتاب رسمي جديد"), size: "xl", ok: "حفظ",
    body: `<div class="lt-split"><div class="lt-form form" id="ltf">
      ${isOrder ? "" : `<div class="s3"><label>إلى <span class="req">*</span></label><div id="ppto"></div></div>
      <div class="s3"><label>الموضوع <span class="req">*</span></label><div id="cbsub"></div></div>`}
      <div class="s4"><label>الموظف المعني <span class="hint">اختياري — ابحث بالحروف</span></label><div id="cbemp"></div><input type="hidden" name="empId" value="${esc(rec.empId || "")}"></div>
      <div class="s2"><label>التحية</label><select name="greet">${opts(LT_GREET.map(x => [x, x || "بدون"]), rec.greet)}</select></div>
      <div class="s6"><label>نص الكتاب <span class="req">*</span></label><div id="cbtxt" style="margin-bottom:6px"></div><textarea name="body" rows="9" placeholder="اكتب نص الكتاب فقط، أو اختر نصاً محفوظاً من الأعلى. الباقي يُنضَّد تلقائياً">${esc(rec.body)}</textarea></div>
      <div class="s6"><label>الخاتمة <span class="hint">اكتب أو اختر — تُحفظ الجديدة</span></label><div id="cbclose"></div></div>
      <div class="s3"><label>المرفقات <span class="hint">اختياري</span></label><div id="ppatt"></div></div>
      <div class="s3"><label>نسخة منه إلى</label><div id="ppcc"></div></div>
      <div class="s2"><label>العنوان الوظيفي</label><input name="signerJob" value="${esc(rec.signerJob)}" placeholder="مثال: الدكتور"></div>
      <div class="s2"><label>الاسم</label><input name="signer" value="${esc(rec.signer)}" placeholder="اسم الموقّع"></div>
      <div class="s2"><label>المنصب</label><input name="signerTitle" value="${esc(rec.signerTitle)}"></div>
      <div class="s2"><label>التاريخ</label><input type="date" name="date" value="${rec.date}"></div>
      <div class="s2"><label>العدد والتاريخ</label><label style="display:flex;gap:6px;align-items:center;font-weight:600;font-size:12.5px"><input type="checkbox" name="showNo" style="width:auto" ${rec.showNo ? "checked" : ""}> طباعتهما (وإلا فارغان)</label></div>
      <div class="s2"><label>الخط</label><select name="font">${opts(Object.keys(LT_FONTS), rec.font)}</select></div>
      <div class="s6 lt-btns"><button type="button" class="btn sec" id="ltpr">🖨️ حفظ وطباعة</button><button type="button" class="btn sec" id="ltwd">⬇ حفظ وتنزيل Word</button></div>
    </div><div class="lt-prev"><div class="muted small" style="margin-bottom:6px">معاينة التنضيد (ورقة A5):</div><div id="lprev"></div></div></div>`,
    onMount: el => {
      const F = $("#ltf", el), prev = $("#lprev", el), E = $('[name="empId"]', el), T = $('[name="body"]', el);
      let subject = rec.subject || "", close = rec.close || "";
      const read = () => ({ ...cur, ...formVals(F), subject, close, to: pTo.get(), cc: pCc.get(), attach: pAt.get().join("\n") });
      const draw = () => { prev.innerHTML = letterHTML(read()); };
      const pTo = isOrder ? { get: () => [] } : partyPick($("#ppto", el), rec.to, draw, "", "ابحث أو اكتب اسم جهة…");
      const pCc = partyPick($("#ppcc", el), rec.cc, draw, "", "ابحث أو اكتب اسم جهة…");
      const pAt = partyPick($("#ppatt", el), attInit, draw, "attach", "ابحث أو اكتب اسم مرفق…");
      if (!isOrder) comboInput($("#cbsub", el), { text: rec.subject, ph: "اكتب الموضوع أو اختر من المحفوظ", items: () => ltNames("subject").map(n => ({ label: n })), del: it => ltDelItem("subject", it.label), onType: v => { subject = v.trim(); draw(); }, onPick: it => { subject = it.label; draw(); } });
      comboInput($("#cbclose", el), { text: rec.close, ph: "اكتب الخاتمة أو اختر منها", items: () => [...LT_CLOSE.filter(Boolean).map(x => ({ label: x, nodel: true })), ...ltNames("close").filter(n => !LT_CLOSE.includes(n)).map(n => ({ label: n }))], del: it => ltDelItem("close", it.label), onType: v => { close = v.trim(); draw(); }, onPick: it => { close = it.label; draw(); } });
      const em0 = emp(rec.empId);
      comboInput($("#cbemp", el), { text: em0 ? em0.name : "", ph: "اكتب أول حروف اسم الموظف…", empty: "لا يوجد موظف بهذا الاسم.", items: empItems, onType: v => { if (!v.trim()) { E.value = ""; draw(); } }, onPick: it => { E.value = it.id; draw(); } });
      comboInput($("#cbtxt", el), { ph: "🔎 ابحث في النصوص المحفوظة أو اختر منها…", clear: true, empty: "لا توجد نصوص محفوظة بعد. تُحفظ نصوصك تلقائياً عند حفظ الكتاب.", items: () => ltKind("text").map(p => ({ label: p.name, body: p.body })), del: it => ltDelItem("text", it.label), onPick: it => { T.value = it.body; draw(); } });
      F.addEventListener("input", draw); F.addEventListener("change", draw);
      const persist = async () => {
        const r = read();
        if (isOrder ? !r.body : (!r.subject || !r.body || !r.to.length)) throw new Error(isOrder ? "اكتب نص الأمر" : "أكمل الموضوع وجهة المخاطبة ونص الكتاب");
        if (isOrder) { r.type = "order"; r.subject = ""; r.to = []; }
        if (!r.empId) delete r.empId;
        const saved = await save("letters", r); cur = saved;
        if (!isOrder) await ltRemember("subject", r.subject);
        if (r.close && !LT_CLOSE.includes(r.close)) await ltRemember("close", r.close);
        for (const n of pAt.get()) await ltRemember("attach", n);
        if (!ltKind("text").some(p => p.body === r.body)) await ltRemember("text", textTitle(r.body), { body: r.body });
        await save("parties", { id: "cfg", name: "cfg", kind: "cfg", greet: r.greet, close: r.close, signer: r.signer, signerJob: r.signerJob, signerTitle: r.signerTitle, font: r.font });
        prev.innerHTML = letterHTML(saved); return saved;
      };
      el._persist = persist;
      $("#ltpr", el).onclick = guard(async () => { const s = await persist(); toast(`حُفظ برقم ${s.number}`); printLetter(s); });
      $("#ltwd", el).onclick = guard(async () => { const s = await persist(); toast(`حُفظ برقم ${s.number}`); wordLetter(s); });
      draw();
    },
    onOk: async el => { try { const s = await el._persist(); toast(`حُفظ برقم ${s.number}`); render(); } catch (e) { toast(e.message, true); return false; } },
  });
}

function manageParties() {
  const bg = modal({
    title: "جهات المخاطبة", size: "sm", ok: "إضافة", cancel: "إغلاق",
    body: `<div id="pls"></div><label style="margin-top:12px">إضافة جهات (جهة في كل سطر)</label><textarea id="pnew" rows="4"></textarea>
    ${ltParties().length ? "" : `<button class="btn sec sm" id="pdef" style="margin-top:8px">إدراج جهات مقترحة (قابلة للتعديل)</button>`}`,
    onMount: el => {
      const draw = () => { $("#pls", el).innerHTML = ltParties().map(p => `<div class="prow"><span>${esc(p.name)}</span><button class="btn sec sm" data-dp="${p.id}">حذف</button></div>`).join("") || `<p class="muted">القائمة فارغة.</p>`; };
      draw();
      $("#pls", el).onclick = guard(async e => { const b = e.target.closest("[data-dp]"); if (!b) return; await del("parties", b.dataset.dp); draw(); });
      const d = $("#pdef", el); if (d) d.onclick = guard(async () => { await saveBulk("parties", LT_DEFAULT_PARTIES.map(name => ({ name }))); draw(); d.remove(); });
    },
    onOk: async el => { const ls = $("#pnew", el).value.split("\n").map(x => x.trim()).filter(Boolean).filter(n => !ltParties().some(p => p.name === n)); if (ls.length) await saveBulk("parties", ls.map(name => ({ name }))); toast(ls.length ? "تمت الإضافة" : "لا جديد"); manageParties_refresh(); return true; },
  });
}
const manageParties_refresh = () => { render(); };

function pgLetters(v) {
  const f = S.sub.lf || (S.sub.lf = { q: "" });
  const L = (S.d.letters || []).filter(x => !f.q || [x.subject, x.number, ...(x.to || [])].join(" ").includes(f.q)).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  v.innerHTML = `<div class="lt-acts"><button class="btn" id="lnew">+ كتاب رسمي جديد</button><button class="btn sec" id="lord">+ أمر إداري</button><button class="btn sec" id="lparties">جهات المخاطبة</button></div>
  <div class="toolbar"><input type="search" id="lq" placeholder="بحث بالموضوع أو الرقم أو الجهة" value="${esc(f.q)}" style="flex:1"></div>
  <div class="card" style="padding:0">${table(["العدد", "التاريخ", "الموضوع", "إلى", "إجراءات"], L.map(x => `<tr><td><b>${esc(x.number)}</b></td><td>${fmt(x.date)}</td><td class="wrap">${x.type === "order" ? pill("أمر إداري", "info") : esc(x.subject)}</td><td class="wrap">${esc((x.to || []).join("، "))}</td>
    <td><button class="btn sec sm" data-le="${x.id}">فتح / تعديل</button> <button class="btn sec sm" data-lp="${x.id}">🖨️</button> <button class="btn sec sm" data-lw="${x.id}">Word</button> <button class="btn sec sm" data-ld="${x.id}">حذف</button></td></tr>`), "لم يُنشأ أي كتاب بعد. اضغط «كتاب رسمي جديد».")}</div>`;
  const q = $("#lq", v); q.oninput = () => { f.q = q.value; render(); const n = $("#lq"); n.focus(); n.setSelectionRange(99, 99); };
  $("#lnew", v).onclick = () => editLetter();
  $("#lord", v).onclick = () => editLetter({ type: "order" });
  $("#lparties", v).onclick = () => manageParties();
  v.onclick = guard(async e => {
    const b = e.target.closest("[data-le],[data-lp],[data-lw],[data-ld]"); if (!b) return;
    const id = b.dataset.le || b.dataset.lp || b.dataset.lw || b.dataset.ld, r = S.d.letters.find(x => x.id === id); if (!r) return;
    if (b.dataset.le) editLetter({ ...r }); else if (b.dataset.lp) printLetter(r); else if (b.dataset.lw) wordLetter(r);
    else confirmBox(`حذف الكتاب رقم ${esc(r.number)}؟ (لن يُعاد استعمال رقمه تلقائياً)`, async () => { await del("letters", id); toast("تم الحذف"); render(); }, "حذف");
  });
}

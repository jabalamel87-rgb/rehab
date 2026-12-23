/* =====================================================================
   ملفات Excel بلا مكتبات خارجية:
   - xlRows(file): يقرأ xlsx و xls (Excel 97-2003) و csv/txt (أي ترميز وأي فاصل) ويعيد صفوفاً.
   - xlSave(name, head, rows): يصدّر ملف xlsx حقيقياً (من اليمين لليسار، صف عناوين عريض)،
     فيُفتح في Excel بأعمدة صحيحة مهما كانت إعدادات اللغة في الحاسوب.
   ===================================================================== */
"use strict";

/* ---------- تحويل تاريخ Excel (رقم تسلسلي) ---------- */
const xlP2 = n => String(n).padStart(2, "0");
function xlSerial(v, withTime) {
  const ms = Math.round((+v) * 864e5), d = new Date(Date.UTC(1899, 11, 30) + ms);
  const ds = `${d.getUTCFullYear()}-${xlP2(d.getUTCMonth() + 1)}-${xlP2(d.getUTCDate())}`;
  if (!withTime) return ds;
  return `${ds} ${xlP2(d.getUTCHours())}:${xlP2(d.getUTCMinutes())}:${xlP2(d.getUTCSeconds())}`;
}
const XL_DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);
const xlIsDateFmt = (id, code) => XL_DATE_IDS.has(+id) || (code && /[dmyhs]/i.test(String(code).replace(/"[^"]*"|\[[^\]]*\]|\\./g, "")) && !/^[#0.,%\s]*$/.test(code));
const xlDateVal = (num, code) => { const t = /[hs]/i.test(String(code || "").replace(/"[^"]*"|\[[^\]]*\]/g, "")) || (+num % 1 !== 0);
  if (Math.floor(+num) === 0 && t) return xlSerial(num, true).slice(11);   // وقت فقط
  return xlSerial(num, t); };

/* ---------- قراءة zip (xlsx) ---------- */
async function xlUnzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf), out = {};
  let e = u8.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("الملف تالف أو ليس ملف Excel (.xlsx)");
  let p = dv.getUint32(e + 16, true); const n = dv.getUint16(e + 10, true);
  for (let i = 0; i < n; i++) {
    const meth = dv.getUint16(p + 10, true), csz = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)).replace(/\\/g, "/");
    out[name.toLowerCase()] = { name, meth, csz, lo }; p += 46 + nl + xl + cl;
  }
  const read = async name => {
    const f = out[String(name).toLowerCase()]; if (!f) return null;
    const s = f.lo + 30 + dv.getUint16(f.lo + 26, true) + dv.getUint16(f.lo + 28, true), data = u8.subarray(s, s + f.csz);
    if (f.meth === 0) return new TextDecoder().decode(data);
    if (typeof DecompressionStream === "undefined") throw new Error("المتصفح قديم ولا يقرأ ملفات xlsx؛ حدّث Chrome أو احفظ الملف بصيغة CSV");
    return await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  };
  return { names: Object.values(out).map(f => f.name), read };
}
async function xlReadXlsx(buf) {
  const z = await xlUnzip(buf), P = t => new DOMParser().parseFromString(t, "application/xml");
  const tags = (el, n) => [...el.getElementsByTagNameNS("*", n)];
  const ss = []; const sst = await z.read("xl/sharedStrings.xml");
  if (sst) tags(P(sst), "si").forEach(si => ss.push(tags(si, "t").filter(t => !t.closest || !t.parentElement || t.parentElement.localName !== "rPh").map(t => t.textContent).join("")));
  // التنسيقات: لمعرفة خلايا التاريخ (تُخزَّن أرقاماً)
  const fmtOf = [], codes = {};
  try {
    const st = await z.read("xl/styles.xml");
    if (st) { const d = P(st); tags(d, "numFmt").forEach(f => codes[f.getAttribute("numFmtId")] = f.getAttribute("formatCode"));
      const xfs = tags(d, "cellXfs")[0]; if (xfs) tags(xfs, "xf").forEach(x => { const id = x.getAttribute("numFmtId") || "0"; fmtOf.push({ id, code: codes[id] }); }); }
  } catch (e) { }
  let sheet = "";
  try {
    const wb = P(await z.read("xl/workbook.xml")), rels = P(await z.read("xl/_rels/workbook.xml.rels"));
    const sh = tags(wb, "sheet")[0], rid = sh.getAttribute("r:id") || sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    const t = tags(rels, "Relationship").find(r => r.getAttribute("Id") === rid)?.getAttribute("Target");
    if (t) sheet = t.startsWith("/") ? t.slice(1) : "xl/" + t.replace(/^\.\//, "");
  } catch (e) { }
  const xml = (sheet && await z.read(sheet)) || await z.read("xl/worksheets/sheet1.xml") || await z.read(z.names.find(n => /^xl\/worksheets\/[^/]+\.xml$/i.test(n)) || "");
  if (!xml) throw new Error("لم أجد ورقة بيانات داخل ملف Excel");
  const col = r => { let n = 0; for (const ch of String(r).replace(/\d+/g, "").toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const rows = []; let rn = 0;
  tags(P(xml), "row").forEach(row => {
    const ri = row.getAttribute("r") ? +row.getAttribute("r") - 1 : rn; rn = ri + 1;
    const a = []; let ci = 0;
    tags(row, "c").forEach(c => {
      const r = c.getAttribute("r"); if (r) ci = col(r);
      const t = c.getAttribute("t"), vEl = tags(c, "v")[0], v = vEl ? vEl.textContent : "";
      let val;
      if (t === "s") val = ss[+v] ?? "";
      else if (t === "inlineStr") val = tags(c, "t").map(x => x.textContent).join("");
      else if (t === "str" || t === "e") val = v;
      else if (t === "b") val = v === "1" ? "نعم" : "";
      else if (t === "d") val = v.replace("T", " ").replace(/\.\d+Z?$/, "").replace(/ 00:00:00$/, "");
      else { const f = fmtOf[+(c.getAttribute("s") || 0)]; val = v !== "" && f && xlIsDateFmt(f.id, f.code) && !isNaN(+v) ? xlDateVal(v, f.code) : v; }
      a[ci++] = val;
    });
    rows[ri] = Array.from(a, x => x ?? "");
  });
  return Array.from(rows, r => r || []);
}

/* ---------- قراءة xls (Excel 97-2003: حاوية OLE + سجلات BIFF8) ---------- */
function xlReadXls(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  const ss = 1 << dv.getUint16(30, true), mss = 1 << dv.getUint16(32, true), cutoff = dv.getUint32(56, true);
  const sec = i => 512 + i * ss;
  // جدول FAT من DIFAT
  const difat = []; for (let i = 0; i < 109; i++) { const s = dv.getInt32(76 + i * 4, true); if (s >= 0) difat.push(s); }
  let dn = dv.getInt32(68, true), dc = dv.getUint32(72, true);
  while (dn >= 0 && dc-- > 0) { const b = sec(dn); for (let i = 0; i < ss / 4 - 1; i++) { const s = dv.getInt32(b + i * 4, true); if (s >= 0) difat.push(s); } dn = dv.getInt32(b + ss - 4, true); }
  const fat = []; difat.forEach(s => { const b = sec(s); for (let i = 0; i < ss / 4; i++) fat.push(dv.getInt32(b + i * 4, true)); });
  const chain = (start, tbl) => { const o = []; let s = start, g = 0; while (s >= 0 && s < tbl.length && g++ < 1e6) { o.push(s); s = tbl[s]; } return o; };
  const readChain = (start, size) => { const parts = chain(start, fat), out = new Uint8Array(parts.length * ss); parts.forEach((s, i) => out.set(u8.subarray(sec(s), sec(s) + ss), i * ss)); return size != null ? out.subarray(0, size) : out; };
  const dir = readChain(dv.getInt32(48, true)), ddv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength), ents = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const nl = ddv.getUint16(o + 64, true); if (!nl) continue;
    ents.push({ name: new TextDecoder("utf-16le").decode(dir.subarray(o, o + Math.max(0, nl - 2))), type: dir[o + 66], start: ddv.getInt32(o + 116, true), size: ddv.getUint32(o + 120, true) });
  }
  const wbE = ents.find(e => /^(workbook|book)$/i.test(e.name)); if (!wbE) throw new Error("ملف xls غير مفهوم (لا يحوي مصنف Excel)");
  let wb;
  if (wbE.size < cutoff) {   // مخزّن في الدفق الصغير
    const root = ents.find(e => e.type === 5), mini = readChain(root.start), mfat = [];
    chain(dv.getInt32(60, true), fat).forEach(s => { const b = sec(s); for (let i = 0; i < ss / 4; i++) mfat.push(dv.getInt32(b + i * 4, true)); });
    const parts = chain(wbE.start, mfat); wb = new Uint8Array(parts.length * mss); parts.forEach((s, i) => wb.set(mini.subarray(s * mss, s * mss + mss), i * mss)); wb = wb.subarray(0, wbE.size);
  } else wb = readChain(wbE.start, wbE.size);
  const w = new DataView(wb.buffer, wb.byteOffset, wb.byteLength);
  // السجلات
  const recs = []; for (let p = 0; p + 4 <= wb.length;) { const t = w.getUint16(p, true), l = w.getUint16(p + 2, true); recs.push({ t, p: p + 4, l }); p += 4 + l; }
  const SST = [], fmts = {}, xfs = [], sheets = [];
  // قارئ نص BIFF8 يعبر سجلات CONTINUE
  const strReader = list => { let k = 0, p = list[0].p, end = list[0].p + list[0].l;
    const nextSeg = () => { k++; if (k >= list.length) throw 0; p = list[k].p; end = p + list[k].l; };
    const u8r = () => { if (p >= end) nextSeg(); return wb[p++]; }, u16 = () => u8r() | (u8r() << 8), u32 = () => (u16() | (u16() << 16)) >>> 0;
    const str = () => { const n = u16(); let f = u8r(); const rich = f & 8 ? u16() : 0, ext = f & 4 ? u32() : 0; let s = "";
      for (let i = 0; i < n; i++) { if (p >= end) { nextSeg(); f = wb[p++]; } if (f & 1) { s += String.fromCharCode(wb[p] | (wb[p + 1] << 8)); p += 2; } else s += String.fromCharCode(wb[p++]); }
      for (let i = 0; i < rich * 4 + ext; i++) u8r(); return s; };
    return { u32, str }; };
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (r.t === 0x00FC) { const list = [r]; while (recs[i + 1] && recs[i + 1].t === 0x003C) list.push(recs[++i]); const R = strReader(list); try { R.u32(); const n = R.u32(); for (let j = 0; j < n; j++) SST.push(R.str()); } catch (e) { } }
    else if (r.t === 0x041E) { const id = w.getUint16(r.p, true); try { fmts[id] = strReader([{ p: r.p + 2, l: r.l - 2 }]).str(); } catch (e) { } }
    else if (r.t === 0x00E0) xfs.push(w.getUint16(r.p + 2, true));
    else if (r.t === 0x0085) { if (wb[r.p + 5] === 0) sheets.push(w.getUint32(r.p, true)); }
  }
  if (!sheets.length) throw new Error("لم أجد ورقة بيانات في ملف xls");
  const isDate = xf => { const id = xfs[xf]; return id != null && xlIsDateFmt(id, fmts[id]); };
  const num = (v, xf) => isDate(xf) ? xlDateVal(v, fmts[xfs[xf]]) : (Number.isInteger(v) ? String(v) : String(+v.toFixed(10)));
  const rk = x => { let v; if (x & 2) v = x >> 2; else { const b = new DataView(new ArrayBuffer(8)); b.setUint32(4, x & 0xFFFFFFFC, true); v = b.getFloat64(0, true); } return x & 1 ? v / 100 : v; };
  const rows = [], put = (r, c, v) => { (rows[r] = rows[r] || [])[c] = v; };
  let i = recs.findIndex(r => r.p - 4 === sheets[0]); if (i < 0) i = 0;
  let pendingStr = null;
  for (i++; i < recs.length; i++) {
    const r = recs[i]; if (r.t === 0x000A) break; if (r.l < 6 || r.p + r.l > wb.length) continue;
    const R = w.getUint16(r.p, true), C = w.getUint16(r.p + 2, true), XF = w.getUint16(r.p + 4, true);
    if (r.t === 0x00FD) put(R, C, SST[w.getUint32(r.p + 6, true)] ?? "");
    else if (r.t === 0x0203) put(R, C, num(w.getFloat64(r.p + 6, true), XF));
    else if (r.t === 0x027E) put(R, C, num(rk(w.getInt32(r.p + 6, true)), XF));
    else if (r.t === 0x00BD) { const last = w.getUint16(r.p + r.l - 2, true); for (let c = C, o = r.p + 4; c <= last; c++, o += 6) put(R, c, num(rk(w.getInt32(o + 2, true)), w.getUint16(o, true))); }
    else if (r.t === 0x0204) { try { put(R, C, strReader([{ p: r.p + 6, l: r.l - 6 }]).str()); } catch (e) { } }
    else if (r.t === 0x0006) { if (w.getUint16(r.p + 12, true) === 0xFFFF) { if (wb[r.p + 6] === 0) pendingStr = [R, C]; else if (wb[r.p + 6] === 1) put(R, C, wb[r.p + 8] ? "نعم" : ""); } else put(R, C, num(w.getFloat64(r.p + 6, true), XF)); }
    else if (r.t === 0x0207 && pendingStr) { try { put(pendingStr[0], pendingStr[1], strReader([{ p: r.p, l: r.l }]).str()); } catch (e) { } pendingStr = null; }
    else if (r.t === 0x0205) put(R, C, wb[r.p + 7] ? "" : (wb[r.p + 6] ? "نعم" : ""));
  }
  return Array.from(rows, x => Array.from(x || [], y => y ?? ""));
}

/* ---------- نص (csv / txt / dat) بأي ترميز وفاصل ---------- */
function xlDecode(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder("utf-16le").decode(buf);
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder("utf-16be").decode(buf);
  if (b.length > 3 && b[1] === 0 && b[3] === 0) return new TextDecoder("utf-16le").decode(buf);
  const u = new TextDecoder("utf-8").decode(buf);
  return (u.includes("\uFFFD") ? new TextDecoder("windows-1256").decode(buf) : u).replace(/^\uFEFF/, "");
}
function xlCsv(txt) {
  const lines = txt.split(/\r?\n/).filter(l => l.trim()).slice(0, 15);
  // الفاصل: الأكثر ثباتاً في أول الأسطر (فاصلة، فاصلة منقوطة، فاصلة عربية، جدولة)
  const cnt = (l, d) => { let n = 0, q = false; for (const ch of l) { if (ch === '"') q = !q; else if (!q && ch === d) n++; } return n; };
  const d = ["\t", ";", ",", "؛", "|"].map(c => [c, lines.length ? Math.min(...lines.map(l => cnt(l, c))) * 10 + cnt(lines[0], c) : 0]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (q) { if (ch === '"') { if (txt[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"' && cur.trim() === "") { q = true; cur = ""; }
    else if (ch === d) { row.push(cur.trim()); cur = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && txt[i + 1] === "\n") i++; row.push(cur.trim()); rows.push(row); row = []; cur = ""; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur.trim()); rows.push(row); }
  return rows;
}

/* ---------- القراءة حسب محتوى الملف لا امتداده ---------- */
async function xlKind(file) {
  const b = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (b[0] === 0x50 && b[1] === 0x4B) return "xlsx";
  if (b[0] === 0xD0 && b[1] === 0xCF && b[2] === 0x11 && b[3] === 0xE0) return "xls";
  return "text";
}
async function xlRows(file) {
  const kind = await xlKind(file), buf = await file.arrayBuffer();
  if (kind === "xlsx") return xlReadXlsx(buf);
  if (kind === "xls") { try { return xlReadXls(buf); } catch (e) { throw new Error(e?.message || "تعذّرت قراءة ملف xls؛ افتحه في Excel واحفظه بصيغة .xlsx ثم أعد المحاولة"); } }
  const t = xlDecode(buf);
  if (/^\s*<(\?xml|html|table)/i.test(t)) {   // «xls» الذي تصدّره بعض البرامج هو جدول HTML
    const doc = new DOMParser().parseFromString(t, "text/html");
    return [...doc.querySelectorAll("tr")].map(tr => [...tr.querySelectorAll("th,td")].map(td => td.textContent.trim()));
  }
  return xlCsv(t);
}
// يحوّل الصفوف إلى نص بفاصل جدولة (لقارئ البصمة)
const xlRowsToText = rows => rows.map(r => r.map(x => String(x ?? "").replace(/\t/g, " ")).join("\t")).join("\n");

/* ---------- كتابة xlsx ---------- */
const XL_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const xlCrc = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = XL_CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function xlZip(files) {
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  const now = new Date(), dt = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(), tm = (now.getHours() << 11) | (now.getMinutes() << 5);
  files.forEach(([name, text]) => {
    const nm = enc.encode(name), data = enc.encode(text), crc = xlCrc(data);
    const h = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, tm, 2], [12, dt, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, nm.length, 2], [28, 0, 2]].forEach(([o, v, s]) => s === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
    const c = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, tm, 2], [14, dt, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, nm.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, off, 4]].forEach(([o, v, s]) => s === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true));
    parts.push(new Uint8Array(h.buffer), nm, data); cen.push(new Uint8Array(c.buffer), nm); off += 30 + nm.length + data.length;
  });
  const csz = cen.reduce((s, x) => s + x.length, 0), e = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [8, files.length, 2], [10, files.length, 2], [12, csz, 4], [16, off, 4]].forEach(([o, v, s]) => s === 4 ? e.setUint32(o, v, true) : e.setUint16(o, v, true));
  return new Blob([...parts, ...cen, new Uint8Array(e.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
const xlEsc = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const xlColName = i => { let s = ""; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
function xlBlob(head, rows, sheetName = "ورقة1") {
  const all = [head, ...rows];
  const width = head.map((h, j) => Math.min(60, Math.max(8, ...all.slice(0, 300).map(r => String(r[j] ?? "").length + 2))));
  const cell = (v, r, c, hdr) => {
    const ref = xlColName(c) + (r + 1), s = hdr ? ' s="1"' : "";
    if (v === null || v === undefined || v === "") return hdr ? `<c r="${ref}"${s}/>` : "";
    if (typeof v === "number" && isFinite(v)) return `<c r="${ref}"${s}><v>${v}</v></c>`;
    return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xlEsc(v)}</t></is></c>`;
  };
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${width.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>
<sheetData>${all.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => cell(v, i, j, i === 0)).join("")}</row>`).join("")}</sheetData>
${rows.length ? `<autoFilter ref="A1:${xlColName(Math.max(0, head.length - 1))}${rows.length + 1}"/>` : ""}</worksheet>`;
  const sn = xlEsc(String(sheetName).replace(/[\\\/?*\[\]:]/g, " ").slice(0, 31) || "ورقة1");
  return xlZip([
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="${sn}" sheetId="1" r:id="rId1"/></sheets>${rows.length ? `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${sn}'!$A$1:$${xlColName(Math.max(0, head.length - 1))}$${rows.length + 1}</definedName></definedNames>` : ""}</workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0E5B56"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ["xl/worksheets/sheet1.xml", sheet]]);
}
function xlSave(name, head, rows) {
  // القيم الرقمية الخالصة تُكتب أرقاماً، إلا ما يبدأ بصفر أو يطول (رقم وظيفي/هاتف/بطاقة) فيبقى نصاً
  const fix = v => typeof v === "number" ? v : (typeof v === "string" && /^-?(0|[1-9]\d{0,9})(\.\d+)?$/.test(v.trim()) ? +v : v);
  const R = rows.map(r => r.map(v => fix(v ?? "")));
  const a = document.createElement("a"); a.href = URL.createObjectURL(xlBlob(head, R, name)); a.download = String(name).replace(/[\\\/:*?"<>|]/g, "-") + ".xlsx";
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
const XL_ACCEPT = ".xlsx,.xls,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,text/plain,text/comma-separated-values";

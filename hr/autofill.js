/* =====================================================================
   الإكمال التلقائي: كل خانة نص في النظام تقترح ما أُدخل فيها سابقاً
   (من بيانات النظام نفسها، ومما كتبه المستخدم على هذا الجهاز)،
   فتظهر الاقتراحات عند النقر داخل الخانة وتتصفّى مع كتابة الحروف.
   ===================================================================== */
"use strict";

const AF_KEY = "hr_ac", AF_MAX = 60, AF_SKIP = new Set(["username", "password", "old", "new", "new2", "pw", "q"]);
const AF_COLLS = ["employees", "leaves", "documents", "letters", "parties", "departments", "duties", "exemptions", "promotions"];
let AF_MEM = null;
const afMem = () => { if (!AF_MEM) { try { AF_MEM = JSON.parse(localStorage.getItem(AF_KEY) || "{}"); } catch (e) { AF_MEM = {}; } } return AF_MEM; };

function afValues(name) {
  const cnt = new Map(), add = (v, w) => { v = String(v ?? "").trim(); if (v.length < 2 || v.length > 120) return; cnt.set(v, (cnt.get(v) || 0) + w); };
  (afMem()[name] || []).forEach(v => add(v, 5));
  if (typeof S !== "undefined" && S.d) for (const c of AF_COLLS) { const a = S.d[c]; if (Array.isArray(a) && a.length < 20000) for (const r of a) if (r && typeof r[name] === "string") add(r[name], 1); }
  return [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 150).map(x => x[0]);
}
function afEligible(i) {
  if (i.dataset.af || !i.name || AF_SKIP.has(i.name) || i.getAttribute("list") || i.autocomplete === "off" || i.readOnly || i.disabled) return false;
  const t = (i.getAttribute("type") || "text").toLowerCase();
  if (!["text", "tel", "email"].includes(t)) return false;
  return !i.closest(".as-wrap,.ts-bar,#hr-ov,.login,form#lf");
}
function afBind(i) {
  i.dataset.af = "1";
  const id = "afl-" + i.name.replace(/[^\w-]/g, "_");
  i.setAttribute("list", id);
  i.addEventListener("focus", () => {
    let dl = document.getElementById(id);
    if (!dl) { dl = document.createElement("datalist"); dl.id = id; document.body.appendChild(dl); }
    dl.innerHTML = afValues(i.name).map(v => `<option value="${String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}">`).join("");
  });
  i.addEventListener("change", () => {
    const v = i.value.trim(); if (v.length < 2 || v.length > 120) return;
    const m = afMem(), L = (m[i.name] || []).filter(x => x !== v); L.unshift(v); m[i.name] = L.slice(0, AF_MAX);
    try { localStorage.setItem(AF_KEY, JSON.stringify(m)); } catch (e) { }
  });
}
(function () {
  let t = null;
  const scan = () => document.querySelectorAll("input[name]").forEach(i => { if (afEligible(i)) afBind(i); });
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(scan, 80); }).observe(document.body, { childList: true, subtree: true });
})();

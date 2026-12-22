/* =====================================================================
   خانة بحث تلقائية فوق كل جدول طويل في النظام (أكثر من 8 صفوف)،
   ما لم تكن للصفحة خانة بحث خاصة بها. البحث يتجاهل التشكيل واختلاف الهمزات
   والتاء المربوطة، ويقبل عدة كلمات، ويبقى محفوظاً عند إعادة رسم الصفحة.
   ===================================================================== */
"use strict";

const TS_MIN = 8;
const TS_N = s => String(s || "").toLowerCase().replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
  .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/\s+/g, " ").trim();
const TS_MEM = {};

function tsApply(wrap, inp, cnt) {
  const words = TS_N(inp.value).split(" ").filter(Boolean), rows = [...wrap.querySelectorAll("tbody > tr")];
  let n = 0;
  rows.forEach(tr => { if (!tr._ts) tr._ts = TS_N(tr.textContent); const ok = !words.length || words.every(w => tr._ts.includes(w)); tr.style.display = ok ? "" : "none"; if (ok) n++; });
  cnt.textContent = words.length ? `${n} من ${rows.length}` : `${rows.length} سجل`;
  let no = wrap.querySelector(".ts-none");
  if (words.length && !n) { if (!no) { no = document.createElement("div"); no.className = "ts-none empty"; no.textContent = "لا توجد نتيجة مطابقة"; wrap.appendChild(no); } }
  else if (no) no.remove();
}
function tsEnhance(root) {
  (root || document).querySelectorAll(".tbl-wrap").forEach((wrap, i) => {
    if (wrap.dataset.ts) return;
    const rows = wrap.querySelectorAll("tbody > tr");
    if (rows.length <= TS_MIN || wrap.closest(".no-search,#lprint,.as-wrap")) return;
    const scope = wrap.closest(".modal") || document.getElementById("view");
    if (scope && scope.querySelector('#q,input[type="search"]:not(.ts-in)')) return;   // للصفحة بحثها الخاص
    wrap.dataset.ts = "1";
    const bar = document.createElement("div"); bar.className = "ts-bar no-print";
    bar.innerHTML = `<input type="search" class="ts-in" placeholder="بحث في القائمة…" aria-label="بحث في القائمة"><span class="ts-c small muted"></span>`;
    wrap.parentNode.insertBefore(bar, wrap);
    const inp = bar.querySelector("input"), cnt = bar.querySelector(".ts-c"), key = location.hash + "|" + i + "|" + (wrap.querySelector("thead")?.textContent || "").slice(0, 60);
    inp.value = TS_MEM[key] || "";
    inp.oninput = () => { TS_MEM[key] = inp.value; tsApply(wrap, inp, cnt); };
    tsApply(wrap, inp, cnt);
  });
}
(function () {
  const st = document.createElement("style");
  st.textContent = `.ts-bar{display:flex;align-items:center;gap:8px;margin:0 0 8px}.ts-bar input{flex:1;max-width:420px}.ts-none{padding:14px;text-align:center}.card > .ts-bar:first-child{padding:10px 10px 0}`;
  document.head.appendChild(st);
  let t = null;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => tsEnhance(document), 60); }).observe(document.body, { childList: true, subtree: true });
})();

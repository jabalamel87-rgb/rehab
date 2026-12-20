// تحميل النظام: واجهة فورية (تنتظر اكتمال التحميل) ثم الوحدة الفعلية hr.js
(function () {
  var mod = import("./hr.js");
  mod.catch(function (e) { document.body.insertAdjacentHTML("beforeend", '<p style="color:#b3261e;padding:20px">تعذّر تحميل النظام: ' + e + "</p>") });
  window.HR = {
    ready: mod.then(function (m) { return m.ready }),
    api: function (a, b, c) { return mod.then(function (m) { return m.api(a, b, c) }) },
    openFile: function (id, dl) { return mod.then(function (m) { return m.openFile(id, dl) }) }
  };
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () { });
})();

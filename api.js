// تحميل النظام: واجهات فورية (تنتظر اكتمال التحميل) ثم الوحدة الفعلية rc.js
(function () {
  var res, p = new Promise(function (r) { res = r });
  window.__rcBoot = res;
  window.claude = { use: function (n) { return p.then(function (m) { return m.claude.use(n) }) } };
  window.RC = {
    api: function (a, b, c) { return p.then(function (m) { return m.RC.api(a, b, c) }) },
    dir: function () { return window.__RC ? window.__RC.RC.dir() : [] },
    me: function () { return window.__RC ? window.__RC.RC.me() : null },
    pw: function (f) { p.then(function (m) { m.RC.pw(f) }) },
    refresh: function () { return p.then(function (m) { return m.RC.refresh() }) }
  };
  window.RCkick = function () { if (window.__RC) window.__RC.kick() };
  import("./rc.js").catch(function (e) { document.body.insertAdjacentHTML("beforeend", '<p style="color:#b3261e;padding:20px">تعذّر تحميل النظام: ' + e + "</p>") });
})();

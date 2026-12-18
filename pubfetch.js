// يوجّه طلبات /api/ في صفحتي الشاشة والبوابة إلى Firebase (بدل خادم المركز)
(function () {
  var real = window.fetch.bind(window), m = import("./pubshim.js");
  m.then(function (x) { x.rememberCin() });
  window.fetch = function (u, o) {
    var s = String(u);
    if (s.indexOf("/api/") === 0) return m.then(function (x) { return s.indexOf("/api/portal/") === 0 ? x.portal(s, o) : x.display(s, o) });
    return real(u, o);
  };
})();

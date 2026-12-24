/* =====================================================================
   المساعد الإداري — يجيب الموظف عن استفساراته الإدارية من ضوابط النظام نفسها
   (قيم «الضوابط» والإعدادات النافذة في المركز) ومن بياناته الفعلية (رصيده، طلباته، استحقاقاته).
   لا يعتمد على خدمة خارجية: يعمل في نسخة الإنترنت والنسخة المحلية دون اتصال.
   كل جواب يذكر سنده القانوني كما هو مثبت في النظام، والمرجع الملزم هو القسم الإداري.
   ===================================================================== */
"use strict";

// توحيد الكتابة العربية للمطابقة: حذف التشكيل والتطويل وتوحيد الألف والياء والتاء المربوطة والأرقام
const AS_N = s => String(s || "").toLowerCase()
  .replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
  .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[^\u0621-\u064A0-9a-z\s]/g, " ").replace(/\s+/g, " ").trim();
// إزالة السوابق الشائعة (ال، وال، بال، لل، فال، كال) من كل كلمة
const AS_W = s => AS_N(s).split(" ").map(w => w.length > 4 ? w.replace(/^(وال|بال|فال|كال|لل|ال)/, "") : w.length > 3 ? w.replace(/^ال/, "") : w);

const asMe = () => (S.me && S.me.empId && S.d && S.d.employees ? S.d.employees.find(e => e.id === S.me.empId) : null);
const asNoEmp = () => `<p>حسابك غير مرتبط بملف موظف، لذلك لا أستطيع حساب بياناتك الشخصية. اطلب من مدير النظام ربط حسابك بملفك من «الإعدادات ← المستخدمون».</p>`;
const asD = n => typeof dayHrs === "function" ? dayHrs(n) : num(n);
const asLaw = t => (TYPES[t] && TYPES[t].law) || "";
const asSafe = (f, d = null) => { try { return f(); } catch (e) { return d; } };

/* قاعدة المعرفة: k كلمات مفتاحية (تُوحَّد تلقائياً)، t عنوان السؤال، a الجواب (دالة تُحسب لحظة السؤال)، law السند */
const AS_KB = [
  { id: "bal", t: "كم رصيد إجازاتي؟", k: ["رصيد", "رصيدي", "كم باقي", "كم بقي", "متبقي", "المتبقي", "متراكم", "رصيد شهري", "كم يوم عندي", "اجازاتي"], my: true,
    a: () => { const e = asMe(); if (!e) return asNoEmp(); const P = LV(), b = balances(e), s = asSafe(() => sickInfo(e), {}), m = today().slice(0, 7), u = asSafe(() => monthUsage(e, m), { hrs: 0 });
      const aF = Math.max(0, Math.min(b.sickFull, s.r5F ?? b.sickFull)), aH = Math.max(0, Math.min(b.sickHalf, s.r5H ?? b.sickHalf));
      return `<p>رصيدك حتى اليوم (${fmt(today())}):</p><ul>
        <li><b>الرصيد الشهري المتبقي:</b> ${asD(b.monthly)} من ${num(b.monthCredit)} أيام لهذا الشهر (تُستقطع منه الاعتيادية والزمنية).</li>
        <li><b>الرصيد المتراكم:</b> ${num(b.accum)} يوم (الحد الأعلى ${P.regularMax}، ويُستعمل بطلب خطي).</li>
        <li><b>الزمنية هذا الشهر:</b> ${num(u.hrs)} ساعة${+P.hourlyMonthLimit ? ` من ${P.hourlyMonthLimit}` : ""} (تُستقطع من المتراكم).</li>
        <li><b>المرضية المتاحة:</b> ${num(aF)} يوم براتب تام و${num(aH)} بنصف راتب، ودفعة واحدة حتى ${num(Math.min(aF, P.sickCaseFull))} يوماً.</li>
        <li><b>الطارئة المتبقية لهذه السنة:</b> ${num(b.emergencyLeft)} من ${P.emergencyPerYear} أيام.</li></ul>
        <p class="small muted">الأرقام محسوبة من سجلاتك المعتمدة في النظام ومن رصيدك الافتتاحي إن وُجد. إن رأيت خطأً فراجع موظف الإجازات.</p>`; } },
  { id: "regular", t: "ما ضوابط الإجازة الاعتيادية؟", k: ["اعتياديه", "اعتيادي", "سنويه", "اجازه عاديه", "استحقاق اجازه", "كم يوم اعتيادي", "120 يوم", "180 يوم"], law: () => asLaw("regular"),
    a: () => { const P = LV(); return `<ul><li>رصيد شهري <b>${P.monthLeaveCap} أيام</b> يُضاف أول كل شهر.</li>
      <li>لا يجوز التمتع بأكثر منه في الشهر إلا <b>بطلب خطي</b> وبشرط توفر رصيد متراكم.</li>
      <li>ما يتبقى من الرصيد الشهري آخر الشهر يُرحَّل إلى المتراكم حتى <b>${P.regularMax} يوماً</b>.</li>
      <li>لا تُمنح أكثر من <b>${P.regularPerInstance} يوماً</b> دفعة واحدة براتب تام.</li>
      <li>يُقدَّم الطلب قبل ${P.minNoticeDays} يوم على الأقل، وما زاد على ${P.orderMinRegularDays} أيام يصدر به أمر إداري.</li></ul>`; } },
  { id: "month", t: "ماذا أفعل إذا انتهى رصيدي الشهري؟", k: ["تجاوز", "اكثر من 3", "3 ايام", "ثلاث ايام", "طلب خطي", "خطي", "انتهي رصيد", "خلص رصيد", "ما عندي رصيد", "استنفد", "رفض النظام", "مرفوض رصيد"],
    a: () => { const P = LV(); return `<p>مجموع الإجازات الاعتيادية والزمنية في الشهر الواحد لا يتجاوز <b>${P.monthLeaveCap} أيام</b> (كل ${P.hoursPerDay} ساعات زمنية = يوم). إذا تجاوز طلبك هذا الحد يرفضه النظام مسبقاً.</p>
      <p>عندها تقدّم <b>طلباً خطياً</b> إلى القسم الإداري، فيُسجَّل من <b>الرصيد المتراكم</b> إن كان متوفراً.</p>
      <p>وإن لم يتوفر لك رصيد متراكم فالبديل الإجازة <b>بدون راتب لعدم توفر الرصيد</b>: صلاحية المركز ${P.unpaidShortCenter} يوماً في المرة وما زاد بموافقة الجهة الأعلى، وبحد أعلى ${P.unpaidShortCareer} يوماً (سنتان) خلال الخدمة الوظيفية.</p>`; }, law: () => asLaw("regular") },
  { id: "hourly", t: "كيف تُحسب الإجازة الزمنية؟", k: ["زمنيه", "زمني", "ساعات", "ساعه", "خروج زمني", "اجازه ساعيه", "كم ساعه"], law: () => asLaw("hourly"),
    a: () => { const P = LV(); return `<ul><li>${+P.hourlyMonthLimit || +P.hourlyDayLimit ? `بحد أعلى ${+P.hourlyDayLimit ? `<b>${P.hourlyDayLimit} ساعة في اليوم</b>` : ""} ${+P.hourlyMonthLimit ? `<b>${P.hourlyMonthLimit} ساعات في الشهر</b> وتُحسب منها ساعات التأخر` : ""}` : `<b>بلا سقف شهري</b>، بشرط أن تكون أقل من يوم دوام (${P.hoursPerDay} ساعات) في المرة الواحدة`}</li>
      <li>تُستقطع من <b>الرصيد الشهري</b> أولاً، وكل <b>${P.hoursPerDay} ساعات = يوم</b> اعتيادي، وما زاد فمن المتراكم بطلب خطي.</li>
      <li>مجموع الاعتيادية والزمنية لا يتجاوز ${P.monthLeaveCap} أيام في الشهر.</li>
      <li>لا تُسقط الزمنية التأخير، ولا تُعفي من بصمة الانصراف.</li></ul>`; } },
  { id: "late", t: "متى يُحسب التأخير غياباً؟", k: ["تاخير", "تاخر", "متاخر", "تاخيرات", "غياب", "غايب", "حضور متاخر", "08 36", "09 00", "الساعه التاسعه"],
    a: () => { const c = cfg(), P = LV(); return `<ul><li>الدوام الرسمي من <b>${c.workStart}</b> إلى <b>${c.workEnd}</b>.</li>
      <li>من يحضر من الساعة <b>${c.autoHourlyFrom || "08:36"}</b> حتى <b>${c.inqInAfter || "09:00"}</b> يُحسب عليه تأخير ويُعدّ <b>ساعة زمنية</b> تُستقطع تلقائياً.</li>
      <li>الحد الأعلى <b>${c.lateMaxPerMonth ?? 4} تأخيرات في الشهر</b>، والتأخير الذي يليها يُعدّ <b>غياباً</b>.</li>
      <li>يجوز لك أن تطلب احتساب يوم الغياب الناتج عن التأخير إجازة اعتيادية من <b>الرصيد الشهري فقط</b>، فإن لم يتوفر بقي غياباً. الطلب من صفحة «إجازاتي».</li>
      <li>الحضور بعد ${c.inqInAfter || "09:00"} يُرسَل عنه استفسار عليك الإجابة عنه خلال ${c.inqReplyDays ?? 1} يوم.</li></ul>`; } },
  { id: "inq", t: "وصلني استفسار عن البصمة، ماذا أفعل؟", k: ["بصمه", "استفسار", "نسيت البصمه", "انصراف", "خروج مبكر", "بصمه الانصراف", "لم ابصم"],
    a: () => { const c = cfg(); return `<p>تظهر استفسارات البصمة في صفحة <b>«دوامي»</b>. افتح الاستفسار واكتب السبب (واجب رسمي، إجازة زمنية، عطل جهاز…) خلال <b>${c.inqReplyDays ?? 1} يوم</b>، فيدرسه موظف الدوام ويقرر احتسابه.</p>
      <p>بصمة الانصراف إلزامية، ونافذتها من ${c.outFrom} إلى ${c.outTo}. الخروج قبل ذلك دون إجازة زمنية أو واجب رسمي يُعدّ خروجاً مبكراً.</p>`; } },
  { id: "sick", t: "ما ضوابط الإجازة المرضية؟", k: ["مرضيه", "مريض", "مرض", "تقرير طبي", "استماره مرضيه", "احاله", "طبيب", "مستشفي", "راحه"], law: () => asLaw("sick"),
    a: () => { const P = LV(); return `<ul><li>تستحق <b>${P.sickFullPerYear} يوماً براتب تام</b> و<b>${P.sickHalfPerYear} بنصف راتب</b> عن كل سنة خدمة.</li>
      <li>المتاح فعلاً لا يتجاوز <b>${P.sick5yFull} يوماً تام و${P.sick5yHalf} نصف خلال آخر خمس سنوات</b>.</li>
      <li>في الحالة الواحدة حتى <b>${P.sickCaseFull} يوماً تام</b> ثم ${P.sickCaseHalf} بنصف راتب.</li>
      <li>إن مرضت أثناء الدوام تسحب الاستمارة المرضية من موظف الإجازات (إحالة)، ثم تُسجَّل النتيجة بالاستمارة أو بكتاب رسمي.</li>
      <li>إن مرضت خارج الدوام فأبلغ القسم الإداري، ثم قدّم التقرير الطبي خلال ${P.sickFormOverdueDays} يوم من المباشرة.</li></ul>`; } },
  { id: "longsick", t: "ما الإجازة المرضية الطويلة؟", k: ["مزمن", "امراض مزمنه", "مرض خطير", "لجنه طبيه", "مرضيه طويله", "سرطان", "عمليه كبري"], law: () => asLaw("longsick"),
    a: () => `<p>للأمراض المزمنة أو الخطيرة، حتى <b>${LV().longSickMax} يوماً براتب تام</b> بقرار من لجنة طبية مختصة. يقدَّم قرار اللجنة إلى القسم الإداري ويصدر بها أمر إداري.</p>` },
  { id: "mat", t: "ما إجازة ما قبل الوضع وما بعد الوضع؟", k: ["حامل", "حمل", "ولاده", "وضع", "امومه", "ما قبل الوضع", "ما بعد الوضع", "نفاس", "مولود"], law: () => asLaw("prenatal"),
    a: () => { const P = LV(); return `<p>إجازتان براتب تام:</p><ul><li><b>ما قبل الوضع:</b> ${P.maternityBefore} يوماً، تُجدَّد بطلب جديد لحين حدوث الولادة وتنتهي بها.</li>
      <li><b>ما بعد الوضع:</b> ${P.maternityAfter} يوماً تبدأ من <b>اليوم التالي لتاريخ الولادة</b>.</li></ul>
      <p>يرفض النظام أي طلب يتجاوز هذه المدد. بعد الولادة يسجّل موظف الإجازات تاريخها فتُقطع إجازة ما قبل الوضع ويُنشأ طلب ما بعد الوضع.</p>`; } },
  { id: "child", t: "ما إجازة رعاية الطفل؟", k: ["رعايه طفل", "رعايه", "امومه خاصه", "توام", "طفل", "رضاعه"], law: () => asLaw("childcare"),
    a: () => { const P = LV(), e = asMe(), b = e ? asSafe(() => balances(e)) : null; return `<ul><li><b>${P.childcareFull} يوماً براتب تام</b> و<b>${P.childcareHalf} بنصف راتب</b>.</li>
      <li>لأم التوأم <b>${P.childcareTwinsFull} يوماً</b> براتب تام.</li><li>بحد أعلى <b>${P.childcareMaxTimes} مرات</b> خلال الخدمة${b ? ` (استخدمتِ ${b.childcareUsed} منها)` : ""}.</li></ul>`; } },
  { id: "iddah", t: "ما إجازة العدة؟", k: ["عده", "عدة", "وفاه الزوج", "توفي زوجي", "ارمله"], law: () => asLaw("iddah"),
    a: () => `<p>تُمنح الموظفة التي يتوفى زوجها إجازة عدة مدتها <b>${LV().iddahDays} يوماً براتب تام</b>، بتقديم شهادة الوفاة إلى القسم الإداري.</p>` },
  { id: "emerg", t: "ما الإجازة الطارئة؟", k: ["طارئه", "اضطراريه", "ظرف طاري", "طاري", "وفاه", "حاله طارئه"], law: () => asLaw("emergency"),
    a: () => { const P = LV(), e = asMe(), b = e ? asSafe(() => balances(e)) : null; return `<p>بحدود <b>${P.emergencyPerYear} أيام في السنة</b>${b ? `، والمتبقي لك هذه السنة <b>${num(b.emergencyLeft)}</b>` : ""}.</p>
      <p>لا تُقدَّم من حسابك، بل يسجّلها موظف الإجازات (ويجوز بأثر رجعي) بعد إبلاغه بالظرف.</p>`; } },
  { id: "hajj", t: "ما إجازة الحج؟", k: ["حج", "الحج", "مكه", "حاج"], law: () => asLaw("hajj"),
    a: () => { const P = LV(), e = asMe(), b = e ? asSafe(() => balances(e)) : null; return `<p>إجازة الحج <b>${P.hajjDays} يوماً</b>، ${P.hajjOnce ? "<b>مرة واحدة خلال الخدمة</b>" : "حسب التعليمات"}${b ? (b.hajjUsed ? "، ومسجّل لك أنك تمتعت بها سابقاً." : "، ولم يُسجَّل لك التمتع بها بعد.") : "."}</p>` } },
  { id: "study", t: "ما شروط الإجازة الدراسية؟", k: ["دراسيه", "دراسه", "ماجستير", "دكتوراه", "دبلوم عالي", "اكمال دراسه", "بعثه", "زماله"], law: () => asLaw("study"),
    a: () => `<p>لحملة البكالوريوس فما فوق ممن أكملوا <b>${LV().studyMinYears} سنة خدمة</b> فعلية على الأقل، بموافقة الوزارة ووفق تعليمات منح الإجازة الدراسية.</p>` },
  { id: "unpaid", t: "ما أنواع الإجازة بدون راتب؟", k: ["بدون راتب", "بلا راتب", "راتب اسمي", "اجازه طويله", "طويله الامد", "مصاحبه", "مصاحبه زوج", "مرافقه زوج"], law: () => asLaw("unpaid"),
    a: () => { const P = LV(); return `<ul><li><b>لعدم توفر رصيد اعتيادي:</b> حتى ${P.unpaidShortCareer} يوماً (سنتان) خلال الخدمة، وصلاحية المركز ${P.unpaidShortCenter} يوماً في المرة وما زاد بموافقة الجهة الأعلى. السند: ${esc(P.uShortLaw)}.</li>
      <li><b>مصاحبة الزوج أو الزوجة خارج العراق:</b> بموافقة ${esc(P.uSpouseAuth)}، مرة واحدة خلال مدة وجود الزوج في مكان واحد. السند: ${esc(P.uSpouseLaw)}.</li>
      <li><b>طويلة الأمد براتب اسمي:</b> حتى ${P.unpaidLongMaxYears} سنوات لمن أكمل ${P.unpaidLongMinService} سنة خدمة فعلية، بموافقة ${esc(P.uLongAuth)}. السند: ${esc(P.uLongLaw)}.</li>
      <li><b>لأسباب أخرى:</b> ${esc(P.uOtherLaw)}.</li></ul>
      <p class="small muted">مدة الإجازة بدون راتب لا تُحتسب خدمة لأغراض العلاوة والترفيع والتقاعد ما لم ينص القانون على خلاف ذلك.</p>`; } },
  { id: "abroad", t: "كيف أحصل على إجازة للسفر خارج العراق؟", k: ["خارج العراق", "سفر", "سافر", "اسافر", "مسافر", "دوله", "ايران", "تركيا", "زياره"], law: () => asLaw("abroad"),
    a: () => { const P = LV(); return `<ul><li>إجازة اعتيادية خارج العراق من <b>الرصيد المتراكم</b>.</li>
      <li>صلاحية المركز حتى <b>${P.abroadMax} يوماً</b>، وما زاد عليها من صلاحية <b>دائرة صحة كربلاء المقدسة</b> ويلزمه كتاب موافقتها.</li>
      <li>لا يُشترط ذكر البلد الذي تسافر إليه.</li></ul>`; } },
  { id: "how", t: "كيف أقدّم طلب إجازة؟", k: ["كيف اقدم", "تقديم", "اقدم طلب", "طلب اجازه", "اريد اجازه", "استماره", "طريقه", "خطوات", "اخذ اجازه"],
    a: () => `<ol><li>تقدّم بنفسك ثلاثة أنواع فقط: <b>الاعتيادية، والزمنية، والاعتيادية خارج العراق</b>. أما المرضية والطارئة والأمومة ورعاية الطفل والعِدّة والحج والدراسية وبدون راتب وطويلة الأمد والمعيّن المتفرّغ فيسجّلها <b>موظف الإجازات</b> عنك بعد تسليمه المستمسكات، ويصلك إشعار بتسجيلها.</li>
      <li>من صفحة <b>«إجازاتي»</b> اضغط «طلب إجازة» واختر النوع والتاريخ. يتحقق النظام فوراً من رصيدك والسقوف ويرفض ما يتجاوزها.</li>
      <li>يصل الطلب إلى <b>مسؤول شعبتك</b> للموافقة الإلكترونية (أو مدير المركز إن تعذّر ذلك).</li>
      <li>تملأ <b>الاستمارة الوزارية</b> الورقية ويوقّعها المسؤول المباشر ثم المدير أو المخوَّل.</li>
      <li>تسلّم الأصل الموقّع إلى القسم الإداري، فيسجّله موظف الإجازات وتُعتمد الإجازة ويُخصم الرصيد، ويصلك إشعار بذلك.</li></ol>` },
  { id: "sup", t: "من يوافق على إجازتي؟", k: ["موافقه", "من يوافق", "مسؤول الشعبه", "مسؤولي", "المسؤول المباشر", "مدير المركز", "توقيع"],
    a: () => `<p>المسؤول المباشر هو <b>مسؤول الشعبة</b> التي تنتمي إليها، فإن لم يكن للشعبة مسؤول أو تعذّرت موافقته فيوافق <b>مدير المركز</b>. ومسؤول الوحدة لا علاقة له بالموافقة.</p><p>بعد موافقته الإلكترونية تُستكمل الاستمارة الورقية وتُسلَّم إلى القسم الإداري للاعتماد.</p>` },
  { id: "status", t: "ما حالة طلبات إجازتي؟", k: ["حاله طلبي", "طلبي", "طلباتي", "وين وصل", "معلق", "انتظار", "مرفوض", "اعتمدت", "هل وافق"], my: true,
    a: () => { const e = asMe(); if (!e) return asNoEmp(); const L = S.d.leaves.filter(l => l.empId === e.id).sort((a, b) => (b.from || "").localeCompare(a.from || "")).slice(0, 6);
      if (!L.length) return "<p>لا توجد لك طلبات إجازة مسجّلة.</p>";
      return `<p>آخر طلباتك:</p><ul>${L.map(l => { const st = (ST[l.status] || [l.status])[0], sup = l.sup && l.sup.status === "pending" ? " — بانتظار موافقة المسؤول المباشر" : "";
        return `<li><b>${esc(TYPES[l.type]?.n || l.type)}</b> من ${fmt(l.from)}${l.to && l.to !== l.from ? ` إلى ${fmt(l.to)}` : ""}: ${esc(st)}${sup}</li>`; }).join("")}</ul>`; } },
  { id: "end", t: "متى تنتهي إجازتي ومتى أباشر؟", k: ["تنتهي", "انتهاء", "متي تنتهي", "مباشره", "اباشر", "متي ارجع", "ارجع للدوام", "عوده"], my: true,
    a: () => { const e = asMe(); if (!e) return asNoEmp(); const t = today();
      const L = S.d.leaves.filter(l => l.empId === e.id && ["approved", "awaiting_report", "referred"].includes(l.status) && l.type !== "hourly" && (l.to || "") >= t).sort((a, b) => a.from.localeCompare(b.from));
      if (!L.length) return "<p>لا توجد لك إجازة معتمدة جارية أو قادمة.</p>";
      return `<ul>${L.slice(0, 3).map(l => `<li><b>${esc(TYPES[l.type]?.n || l.type)}</b>: ${l.from <= t ? "جارية" : "تبدأ " + fmt(l.from)}، آخر يوم فيها <b>${fmt(l.to)}</b>، والمباشرة يوم <b>${fmt(addDays(l.to, 1))}</b> (أو أول يوم دوام بعده).</li>`).join("")}</ul><p class="small muted">يصلك تذكير قبل يوم من انتهاء إجازتك.</p>`; } },
  { id: "cancel", t: "كيف أسحب طلب إجازة؟", k: ["سحب", "اسحب", "الغاء", "الغي", "تراجع", "ما اريد الاجازه"],
    a: () => `<p>من صفحة «إجازاتي» افتح الطلب واضغط «سحب الطلب» ما دام <b>لم يُعتمد بعد</b>. أما الإجازة المعتمدة فإلغاؤها أو قطعها يكون بطلب إلى القسم الإداري.</p>` },
  { id: "order", t: "متى يصدر أمر إداري بالإجازة؟", k: ["امر اداري", "امر", "الامر الاداري", "كتاب رسمي"],
    a: () => `<p>يصدر الأمر الإداري للإجازة الاعتيادية التي تزيد على <b>${LV().orderMinRegularDays} أيام</b>، وللمرضية الممنوحة بكتاب رسمي، وللإجازات الخاصة (الأمومة، رعاية الطفل، العدة، الدراسية، الحج، المرضية الطويلة، بدون راتب). وما دون ذلك تكفي فيه الاستمارة الموقّعة.</p>` },
  { id: "holidays", t: "هل تُحسب العطل ضمن مدة الإجازة؟", k: ["عطل", "العطله", "تحسب العطل", "الجمعه والسبت", "عطله رسميه", "يوم العطله"],
    a: () => { const m = LV().holidayMode; return `<ul><li><b>الاعتيادية:</b> ${m === "all" ? "تُحسب كل الأيام ومنها العطل." : m === "none" ? "تُحسب أيام الدوام فقط ولا تُحتسب أي عطلة." : "العطلة التي تصادف بداية الإجازة أو نهايتها لا تُحتسب، أما العطلة الواقعة داخل الإجازة فتُحتسب منها."}</li>
      <li><b>المرضية والأمومة ورعاية الطفل والعدة والحج والدراسية وبدون راتب:</b> تُحسب بالأيام التقويمية (ومنها العطل).</li></ul>`; } },
  { id: "notice", t: "قبل كم يوم أقدّم طلب الإجازة؟", k: ["قبل كم يوم", "متي اقدم", "موعد التقديم", "مسبقا", "اثر رجعي"],
    a: () => `<p>يُقدَّم طلب الإجازة الاعتيادية قبل <b>${LV().minNoticeDays} يوم</b> على الأقل من بدايتها. أما الطارئة فيسجّلها موظف الإجازات ويجوز بأثر رجعي، والمرضية تُسجَّل بالإحالة أو التقرير الطبي.</p>` },
  { id: "carry", t: "هل يُرحَّل الرصيد الشهري غير المستخدم؟", k: ["يرحل", "ترحيل", "ما استخدمته", "يضيع الرصيد", "يتراكم", "غير المستخدم", "اخر الشهر"],
    a: () => { const P = LV(); return `<p>نعم، ما يتبقى من رصيدك الشهري (${P.monthLeaveCap} أيام) في نهاية الشهر <b>يُضاف إلى رصيدك المتراكم</b> تلقائياً، حتى يبلغ المتراكم <b>${P.regularMax} يوماً</b> كحد أعلى.</p>`; } },
  { id: "hoursday", t: "كم ساعة زمنية تساوي يوم إجازة؟", k: ["كم ساعه تساوي", "ساعات تساوي يوم", "7 ساعات", "سبع ساعات", "تتحول الساعات"],
    a: () => `<p>كل <b>${LV().hoursPerDay} ساعات</b> زمنية تساوي <b>يوماً واحداً</b> من الإجازة الاعتيادية، وتُستقطع من الرصيد الشهري أولاً.</p>` },
  { id: "lateabs", t: "كيف أطلب احتساب غياب التأخير إجازة؟", k: ["احتساب الغياب", "غياب التاخير", "احسب الغياب اجازه", "تحويل الغياب", "اسقاط الغياب"],
    a: () => `<p>إذا تحوّل يوم إلى غياب بسبب تجاوز عدد التأخيرات المسموح، تظهر لك في صفحة <b>«إجازاتي»</b> بطاقة تتيح طلب احتسابه <b>إجازة اعتيادية</b>. تُستقطع من <b>الرصيد الشهري فقط</b>، فإن لم يتوفر لك رصيد شهري يبقى اليوم غياباً.</p>` },
  { id: "unpaidsvc", t: "هل تُحتسب الإجازة بدون راتب من الخدمة؟", k: ["تحتسب خدمه", "تحسب من الخدمه", "خدمه فعليه", "تؤثر علي العلاوه", "تؤثر علي التقاعد"],
    a: () => `<p>مدة الإجازة بدون راتب <b>لا تُحتسب خدمة</b> لأغراض العلاوة والترفيع والتقاعد ما لم ينص القانون على خلاف ذلك، ولا يُستحق عنها رصيد إجازة اعتيادية. وتُستثنى الإجازة طويلة الأمد براتب اسمي وفق قانون الموازنة.</p>`, law: () => asLaw("unpaid") },
  { id: "sickhalf", t: "متى تصبح الإجازة المرضية بنصف راتب؟", k: ["نصف راتب", "بنصف الراتب", "يقطع الراتب", "ينقص الراتب"],
    a: () => { const P = LV(); return `<p>في الحالة المرضية الواحدة تُمنح أولاً حتى <b>${P.sickCaseFull} يوماً براتب تام</b>، ثم حتى <b>${P.sickCaseHalf} يوماً بنصف راتب</b>، بشرط ألا يتجاوز مجموعها خلال خمس سنوات ${P.sick5yFull} يوماً تام و${P.sick5yHalf} نصف، وألا تزيد على رصيدك المستحق.</p>`; }, law: () => asLaw("sick") },
  { id: "remind", t: "هل يصلني تذكير قبل انتهاء إجازتي؟", k: ["تذكير", "ينبهني", "اشعار", "تنبيه"],
    a: () => `<p>نعم، يصلك إشعار على الجرس <b>قبل يوم من انتهاء إجازتك</b> فيه آخر يوم وتاريخ المباشرة، ويصل مثله لموظف الإجازات. وتصلك إشعارات أيضاً عند اعتماد طلبك أو رفضه.</p>` },
  { id: "allow", t: "متى موعد علاوتي السنوية؟", k: ["علاوه", "العلاوه السنويه", "علاوتي", "مرحله", "زياده راتب"], my: true,
    a: () => { const c = cfg(), e = asMe(); let mine = "";
      if (e) { const d = asSafe(() => dues(e), {}); mine = d.maxStage ? "<p>أنت في آخر مرحلة من درجتك، فلا علاوة إلا بالترفيع.</p>" : d.allow ? `<p><b>موعد علاوتك القادمة: ${fmt(d.allow)}</b>${d.allowCredit ? ` (مقدَّمة ${d.allowCredit} شهراً بكتب الشكر)` : ""}${d.allowDelay ? ` (مؤخَّرة ${d.allowDelay} شهراً بالعقوبات)` : ""}.</p>` : `<p>لا يمكن حساب موعد علاوتك: يلزم أن تكون على الملاك الدائم وأن تُسجَّل درجتك وتاريخ آخر علاوة في ملفك.</p>`; }
      return `${mine}<p>العلاوة السنوية تُستحق كل <b>${c.allowMonths || 12} شهراً</b> من تاريخ آخر علاوة (أو التعيين)، وفي كل درجة <b>${c.stagesPerGrade || 11} مرحلة</b>. كتب الشكر تقدّم موعدها، والعقوبات تؤخّره.</p>`; } },
  { id: "promo", t: "متى موعد ترفيعي؟", k: ["ترفيع", "ترقيه", "درجه", "درجتي", "ترفع"], my: true,
    a: () => { const c = cfg(), e = asMe(); let mine = "";
      if (e) { const d = asSafe(() => dues(e), {}); mine = d.promo ? `<p><b>موعد ترفيعك القادم: ${fmt(d.promo)}</b> (مدة الدرجة ${d.promoYears} سنوات).</p>` : "<p>لا يمكن حساب موعد ترفيعك: يلزم تسجيل درجتك وتاريخ آخر ترفيع في ملفك.</p>"; }
      const py = c.promoYears || {}; return `${mine}<p>الترفيع بعد إكمال المدة الأصغرية للدرجة: ${[10, 9, 8, 7, 6, 5, 4, 3, 2].map(g => `الدرجة ${g}: ${py[g] || 4} سنوات`).join("، ")}. كتب الشكر تقدّم موعده والعقوبات تؤخّره.</p>`; } },
  { id: "thanks", t: "ما أثر كتاب الشكر والعقوبة؟", k: ["شكر", "كتاب شكر", "عقوبه", "قدم", "انذار", "توبيخ", "لفت نظر"],
    a: () => `<p>كتاب الشكر يقدّم موعد العلاوة والترفيع بعدد أشهر القِدَم المثبتة فيه، والعقوبة تؤخّرهما بالأشهر المحددة فيها. ويُحتسبان تلقائياً في النظام من تاريخ تسجيلهما في ملفك.</p>` },
  { id: "hours", t: "ما أوقات الدوام الرسمي؟", k: ["دوام", "اوقات الدوام", "متي يبدا الدوام", "ساعات الدوام", "عطله", "عطل", "الجمعه", "السبت", "نهايه الدوام"],
    a: () => { const c = cfg(), dn = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"]; return `<p>الدوام الرسمي من <b>${c.workStart}</b> إلى <b>${c.workEnd}</b>، والعطلة الأسبوعية ${(c.weekend || [5, 6]).map(i => dn[i]).join(" و")}، إضافة إلى العطل الرسمية المسجّلة في النظام.</p>`; } },
  { id: "retire", t: "متى موعد إحالتي على التقاعد؟", k: ["تقاعد", "التقاعد", "سن التقاعد", "احاله علي التقاعد"], my: true,
    a: () => { const c = cfg(), e = asMe(), d = e ? asSafe(() => dues(e), {}) : {}; return `<p>سن الإحالة على التقاعد المعتمد في النظام <b>${c.retirementAge || 60} سنة</b>.${d.retire ? ` وموعد إحالتك المتوقع <b>${fmt(d.retire)}</b>.` : e ? " (تاريخ ميلادك غير مسجّل في ملفك.)" : ""}</p>`; } },
];

// اختيار أنسب جواب: مجموع أطوال الكلمات المفتاحية المطابقة (العبارة الأطول أدق)
function asMatch(q) {
  const n = " " + AS_W(q).join(" ") + " ", raw = " " + AS_N(q) + " ";
  return AS_KB.map(x => {
    let s = 0;
    for (const k of x.k) { const kn = AS_W(k).join(" "); if (kn && (n.includes(" " + kn) || raw.includes(" " + AS_N(k)))) s += kn.length + (kn.includes(" ") ? 3 : 0); }
    if (x.my && /(ي|ني)(\s|$)/.test(AS_N(q)) && s) s += 1;   // صيغة المتكلم ترجّح الجواب الشخصي
    return { x, s };
  }).filter(r => r.s > 0).sort((a, b) => b.s - a.s);
}

function asAnswer(x) {
  let body; try { body = x.a(); } catch (e) { body = "<p>تعذّر حساب الجواب الآن؛ حدّث الصفحة وأعد المحاولة.</p>"; }
  const law = typeof x.law === "function" ? asSafe(x.law, "") : x.law;
  return body + (law ? `<div class="as-law">السند: ${esc(law)}</div>` : "");
}

const AS_SUG = ["bal", "status", "end", "month", "hourly", "late", "sick", "how", "allow", "abroad"];
let AS_LOG = [];

const AS_PICK = a => a[Math.floor(Math.random() * a.length)];
const asName = () => esc(((S.me && (S.me.name || S.me.username)) || "").split(" ")[0]);
const AS_UNK = () => `<p>${AS_PICK(["والله هذا السؤال ما عندي جواب أكيد عليه حسب الضوابط المعتمدة بالنظام 🙏", "اعذرني، هذا الموضوع ما مشمول بالضوابط اللي عندي 🙏", "ما أريد أجاوبك جواب غير دقيق 🙏 هذا السؤال خارج الضوابط اللي عندي"])}.</p>
  <p>أنصحك تراجع <b>القسم الإداري</b> حتى يفيدوك بشكل دقيق.</p><p>وإذا عندك سؤال عن الإجازات أو الرصيد أو الدوام، اسألني:</p>
  <div class="as-chips">${AS_SUG.slice(0, 4).map(asChip).join("")}<button class="as-chip as-faq" data-asq="faq">📋 الأسئلة الشائعة</button></div>`;
// التحية والمجاملات: يُرد عليها، وإن جاء بعدها سؤال يُجاب عنه في الرسالة نفسها
const AS_SMALL = [
  { re: /(^| )(ال)?سلام (عليكم|عليك)( ورحمه الله( وبركاته)?)?|^(ال)?سلام( |$)/, r: () => "وعليكم السلام ورحمة الله وبركاته 🌹", end: false },
  { re: /صباح (الخير|النور|الورد)/, r: () => "صباح النور والسرور ☀️", end: false },
  { re: /مساء (الخير|النور|الورد)/, r: () => "مساء النور 🌙", end: false },
  { re: /(^| )(مرحبا|مرحبه|هلا|هلو|اهلا|اهلين|هاي|هلاو)( بيك| والله)?( |$)/, r: () => "هلا بيك وغلا 👋", end: false },
  { re: /(شلونك|شلونكم|كيفك|كيف حالك|شخبارك|شلون الحال|شلون صحتك)/, r: () => "الحمد لله بخير، تسلم على السؤال 🌹", end: false },
  { re: /(شكرا|مشكور|تسلم|يسلمو|يعطيك العافيه|الله يعطيك العافيه|جزاك الله|ممنون|عاشت ايدك)/, r: () => AS_PICK(["العفو، هذا واجبي 🌹", "تدلل، بالخدمة دائماً 🌹", "على راسي 🌹"]), end: true },
  { re: /(مع السلامه|باي|في امان الله|بامان الله|الله وياك)/, r: () => "مع السلامة، بأمان الله 👋", end: true },
];
const AS_LEAD = { my: ["خلّيني أشوف بياناتك… ", "لحظة أراجع سجلك… ", "تدلل، حسب بياناتك بالنظام: "], gen: ["تدلل، هاي التفاصيل:", "أكيد، خلّيني أوضّحلك:", "على راسي، حسب الضوابط النافذة:"] };

function asBot(box, html, instant) {
  const L = $(".as-log", box), m = document.createElement("div"); m.className = "as-m bot"; L.appendChild(m);
  const bind = () => $$("[data-asq]", m).forEach(b => b.onclick = () => asAsk(box, b.dataset.asq === "faq" ? "الأسئلة الشائعة" : AS_KB.find(x => x.id === b.dataset.asq).t, b.dataset.asq));
  if (instant || matchMedia("(prefers-reduced-motion: reduce)").matches) { m.innerHTML = html; bind(); L.scrollTop = L.scrollHeight; return; }
  m.innerHTML = `<span class="as-dots"><i></i><i></i><i></i></span>`; L.scrollTop = L.scrollHeight;
  setTimeout(() => asType(m, html, () => { bind(); L.scrollTop = L.scrollHeight; }, L), 450 + Math.random() * 450);
}
// كتابة الجواب كلمة كلمة مع الحفاظ على التنسيق (عريض، قوائم…)؛ الضغط على الرسالة يُكملها فوراً
function asType(m, html, done, L) {
  m.innerHTML = html;
  const late = $$(".as-chips,.as-law,.as-more", m); late.forEach(x => x.style.display = "none");
  const tw = document.createTreeWalker(m, NodeFilter.SHOW_TEXT), Q = []; let n;
  while ((n = tw.nextNode())) { if (late.some(x => x.contains(n)) || !n.textContent.trim()) continue; Q.push(n); }
  const blocks = new Set(); Q.forEach(t => { const b = t.parentElement.closest("li,p,ol,ul"); if (b && m.contains(b)) blocks.add(b); });
  blocks.forEach(b => b.style.display = "none");
  const parts = Q.map(t => { const w = t.textContent.split(/(\s+)/); t.textContent = ""; return [t, w]; });
  let qi = 0, wi = 0, fin = false;
  const show = t => { let e = t.parentElement; while (e && e !== m) { if (blocks.has(e)) e.style.display = ""; e = e.parentElement; } };
  const finish = () => { if (fin) return; fin = true; clearInterval(tm); parts.forEach(([t, w]) => { t.textContent = w.join(""); show(t); }); late.forEach(x => x.style.display = ""); m.onclick = null; done(); };
  const tm = setInterval(() => {
    for (let k = 0; k < 2; k++) {
      if (qi >= parts.length) return finish();
      const [t, w] = parts[qi]; if (wi === 0) show(t);
      t.textContent += (w[wi] || "") + (w[wi + 1] || ""); wi += 2;
      if (wi >= w.length) { qi++; wi = 0; }
    }
    if (L) L.scrollTop = L.scrollHeight;
  }, 55);
  m.onclick = finish;
}

function asRender(box) {
  const L = $(".as-log", box);
  L.innerHTML = AS_LOG.map(m => m.me ? `<div class="as-m me">${esc(m.t)}</div>` : `<div class="as-m bot">${m.h}</div>`).join("");
  $$("[data-asq]", L).forEach(b => b.onclick = () => asAsk(box, b.dataset.asq === "faq" ? "الأسئلة الشائعة" : AS_KB.find(x => x.id === b.dataset.asq).t, b.dataset.asq));
  L.scrollTop = L.scrollHeight;
}


const AS_FAQ = [["الرصيد والطلبات", ["bal", "status", "end", "how", "notice", "sup", "cancel", "remind"]],
  ["الإجازة الاعتيادية والزمنية", ["regular", "month", "carry", "hourly", "hoursday", "holidays", "abroad", "emerg"]],
  ["المرضية والإجازات الخاصة", ["sick", "sickhalf", "longsick", "mat", "child", "iddah", "hajj", "study", "unpaid", "unpaidsvc"]],
  ["الدوام والبصمة", ["hours", "late", "lateabs", "inq"]],
  ["العلاوة والترفيع", ["allow", "promo", "thanks", "retire", "order"]]];
const asChip = i => { const x = AS_KB.find(k => k.id === i); return x ? `<button class="as-chip" data-asq="${i}">${esc(x.t)}</button>` : ""; };
const asFaqHTML = () => `<p>تدلل، هاي الأسئلة الشائعة. اضغط على أي سؤال:</p>` + AS_FAQ.map(([g, ids]) => `<div class="as-more"><b>${g}</b></div><div class="as-chips">${ids.map(asChip).join("")}</div>`).join("");
const AS_FAQ_RE = /شايعه|^(ال)?اسيله$|قايمه (ال)?اسيله/;   // بعد توحيد الكتابة (ئ←ي، ة←ه)

function asReply(q, id) {
  if (id && id !== "faq") { const x = AS_KB.find(k => k.id === id); return `<p>${AS_PICK(x.my ? AS_LEAD.my : AS_LEAD.gen)}</p>${asAnswer(x)}`; }
  if (id === "faq" || AS_FAQ_RE.test(AS_N(q))) return asFaqHTML();
  let rest = AS_N(q), greet = [], end = false;
  for (const g of AS_SMALL) if (g.re.test(rest)) { greet.push(g.r()); end = end || g.end; rest = rest.replace(g.re, " ").trim(); }
  const hit = rest.replace(/\s/g, "").length > 1 ? asMatch(rest) : [];
  const gh = greet.length ? `<p>${greet.join(" ")}</p>` : "";
  if (!hit.length) {
    if (greet.length) return gh + `<p>${end ? "إذا عندك سؤال ثاني آني حاضر." : `هلا ${asName()}، شلون أكدر أساعدك اليوم؟`}</p>`;
    return AS_UNK();
  }
  const [top, ...more0] = hit, more = more0.filter(r => r.s >= Math.max(3, top.s * 0.5)).slice(0, 3);
  return gh + `<p>${AS_PICK(top.x.my ? AS_LEAD.my : AS_LEAD.gen)}</p>${asAnswer(top.x)}` +
    (more.length ? `<div class="as-more">يمكن تقصد:</div><div class="as-chips">${more.map(r => `<button class="as-chip" data-asq="${r.x.id}">${esc(r.x.t)}</button>`).join("")}</div>` : "");
}

function asAsk(box, q, id) {
  q = String(q || "").trim(); if (!q) return;
  AS_LOG.push({ me: true, t: q });
  const L = $(".as-log", box), u = document.createElement("div"); u.className = "as-m me"; u.textContent = q; L.appendChild(u);
  const h = asReply(q, id); AS_LOG.push({ h });
  if (AS_LOG.length > 60) AS_LOG = AS_LOG.slice(-60);
  asBot(box, h);
}

function asStyle() {
  if (document.getElementById("as-css")) return;
  const s = document.createElement("style"); s.id = "as-css";
  s.textContent = `.as-wrap{display:flex;flex-direction:column;height:min(70vh,560px)}.as-log{flex:1;overflow:auto;padding:4px 2px;display:flex;flex-direction:column;gap:8px}
  .as-m{max-width:92%;padding:9px 12px;border-radius:12px;line-height:1.75;font-size:14px}.as-m.me{align-self:flex-start;background:var(--pri,#0f766e);color:#fff;border-bottom-right-radius:4px}
  .as-m.bot{align-self:flex-end;background:#f1f5f4;border:1px solid #e2e8e6;border-bottom-left-radius:4px}.as-m ul,.as-m ol{margin:4px 0;padding-inline-start:20px}.as-m p{margin:4px 0}
  .as-t{display:block;margin-bottom:4px;color:var(--pri,#0f766e)}.as-law{margin-top:6px;font-size:12px;color:#555;border-top:1px dashed #cfd8d6;padding-top:5px}
  .as-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.as-chip{border:1px solid var(--pri,#0f766e);color:var(--pri,#0f766e);background:#fff;border-radius:16px;padding:4px 10px;font:inherit;font-size:12.5px;cursor:pointer}
  .as-more{margin-top:8px;font-size:12px;color:#666}.as-chip.as-faq{background:var(--pri,#0f766e);color:#fff}.as-faqb{padding:0 10px;font-size:17px}.as-in{display:flex;gap:6px;margin-top:8px}.as-in input{flex:1}.as-note{font-size:11.5px;color:#777;margin-top:6px}
  .as-dots{display:inline-flex;gap:4px;padding:4px 2px}.as-dots i{width:7px;height:7px;border-radius:50%;background:#8aa5a1;animation:as-dot 1s infinite}.as-dots i:nth-child(2){animation-delay:.15s}.as-dots i:nth-child(3){animation-delay:.3s}
  @keyframes as-dot{0%,80%,100%{opacity:.3;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}
  #as-fab{position:fixed;bottom:22px;z-index:900;width:52px;height:52px;border-radius:50%;border:2.5px solid #fff;padding:0;cursor:pointer;touch-action:none;
    background:radial-gradient(circle at 35% 30%,#3fb3a5,var(--pri,#0f766e) 70%);box-shadow:0 6px 18px rgba(0,0,0,.28);transition:left .35s ease,right .35s ease,opacity .25s,transform .25s}
  #as-fab svg{width:100%;height:100%;display:block;border-radius:50%;animation:as-bob 3.2s ease-in-out infinite}
  #as-fab::after{content:"";position:absolute;inset:-3px;border-radius:50%;border:2px solid var(--pri,#0f766e);animation:as-ring 3.2s ease-out infinite;pointer-events:none}
  #as-fab.as-l{left:16px}#as-fab.as-r{right:16px}#as-fab.as-drag{transition:none}#as-fab.as-off{opacity:0;pointer-events:none;transform:scale(.6)}
  #as-fab.as-in-l{animation:as-inl .8s cubic-bezier(.2,1.3,.4,1) both}#as-fab.as-in-r{animation:as-inr .8s cubic-bezier(.2,1.3,.4,1) both}
  @keyframes as-bob{0%,100%{transform:translateY(0) rotate(0)}25%{transform:translateY(-3px) rotate(-3deg)}50%{transform:translateY(-5px) rotate(0)}75%{transform:translateY(-2px) rotate(3deg)}}
  @keyframes as-ring{0%{transform:scale(1);opacity:.7}70%,100%{transform:scale(1.45);opacity:0}}
  @keyframes as-inl{from{transform:translateX(-140px) rotate(-200deg)}to{transform:none}}@keyframes as-inr{from{transform:translateX(140px) rotate(200deg)}to{transform:none}}
  #as-bub{position:fixed;z-index:901;max-width:min(260px,calc(100vw - 110px));background:#fff;color:#1d2b2a;border-radius:14px;padding:9px 13px;box-shadow:0 6px 22px rgba(0,0,0,.2);
    font-size:14px;line-height:1.6;cursor:pointer;opacity:0;transform:translateY(8px) scale(.95);transition:opacity .3s,transform .3s;pointer-events:none}
  #as-bub.on{opacity:1;transform:none;pointer-events:auto}#as-bub b{color:var(--pri,#0f766e)}#as-bub .x{float:left;margin-inline-start:8px;color:#999;font-size:16px;line-height:1}
  #as-bub::after{content:"";position:absolute;bottom:14px;width:12px;height:12px;background:#fff;transform:rotate(45deg)}#as-bub.as-l::after{left:-5px}#as-bub.as-r::after{right:-5px}
  @media (prefers-reduced-motion:reduce){#as-fab svg,#as-fab::after,#as-fab.as-in-l,#as-fab.as-in-r{animation:none}}
  @media print{#as-fab,#as-bub{display:none!important}}`;
  document.head.appendChild(s);
}

function openAssistant() {
  asStyle();
  const nm = (S.me && (S.me.name || S.me.username) || "").split(" ")[0];
  if (!AS_LOG.length) AS_LOG.push({ h: `<p>هلا بيك ${esc(nm)} 👋 آني <b>مساعدك الإداري</b>. أجاوبك عن الإجازات والرصيد والدوام والعلاوة والترفيع حسب الضوابط النافذة بالمركز ومن بياناتك بالنظام. اكتب سؤالك أو اختار:</p>
    <div class="as-chips">${AS_SUG.slice(0, 6).map(asChip).join("")}<button class="as-chip as-faq" data-asq="faq">📋 الأسئلة الشائعة</button></div>` });
  const bg = modal({ title: "المساعد الإداري", body: `<div class="as-wrap"><div class="as-log"></div>
    <form class="as-in"><button class="btn sec as-faqb" type="button" title="الأسئلة الشائعة">📋</button><input type="text" placeholder="اكتب سؤالك… مثلاً: كم رصيدي؟" autocomplete="off" enterkeyhint="send"><button class="btn" type="submit">إرسال</button></form>
    <div class="as-note">الأجوبة إرشادية مبنية على الضوابط المعتمدة في النظام، والمرجع الملزم القسم الإداري.</div></div>` });
  const box = $(".as-wrap", bg), inp = $(".as-in input", bg), fab = document.getElementById("as-fab");
  asBubble(false);
  if (fab) { fab.classList.add("as-off"); const mo = new MutationObserver(() => { if (!bg.isConnected) { fab.classList.remove("as-off"); mo.disconnect(); } }); mo.observe(document.body, { childList: true }); }
  $(".as-faqb", bg).onclick = () => asAsk(box, "الأسئلة الشائعة", "faq");
  $(".as-in", bg).onsubmit = ev => { ev.preventDefault(); asAsk(box, inp.value); inp.value = ""; inp.focus(); };
  if (AS_LOG.length === 1 && !AS_LOG[0].typed) { AS_LOG[0].typed = true; const h = AS_LOG[0].h; asBot(box, h); } else asRender(box);
}


/* ---------- الأيقونة العائمة: موظف بزي رسمي، تدخل من الجانب وترحّب، ويمكن سحبها إلى أي مكان ---------- */
const AS_MAN = `<svg viewBox="0 0 64 64" aria-hidden="true"><defs><radialGradient id="asg" cx=".35" cy=".3"><stop offset="0" stop-color="#4cc3b4"/><stop offset="1" stop-color="#0f766e"/></radialGradient></defs>
  <circle cx="32" cy="32" r="32" fill="url(#asg)"/>
  <path d="M7 66C7 46 17.5 38.2 32 38.2S57 46 57 66Z" fill="#34465f"/>
  <path d="M25.6 38.6 32 53.5 38.4 38.6Z" fill="#fff"/>
  <path d="M25.6 38.6 29.4 44.6 31.6 40.2Z M38.4 38.6 34.6 44.6 32.4 40.2Z" fill="#fff" stroke="#cfd6de" stroke-width=".5"/>
  <path d="M30.3 40.1h3.4l-.7 2.6h-2Z" fill="#9e2a2f"/><path d="M30.6 42.6h2.8l1.4 10-2.8 3.4-2.8-3.4Z" fill="#c9363d"/>
  <path d="M25.4 38.8 31.8 56 22.4 44.4 25.6 42.4 22.9 40.6Z M38.6 38.8 32.2 56 41.6 44.4 38.4 42.4 41.1 40.6Z" fill="#24344b"/>
  <path d="M41.6 48.3h4.6l-.9 1.8h-3Z" fill="#fff"/><circle cx="32" cy="59.6" r="1.1" fill="#16222f"/>
  <rect x="28.9" y="30.5" width="6.2" height="8.6" rx="2.4" fill="#e3b08c"/>
  <ellipse cx="24" cy="23.6" rx="1.7" ry="2.5" fill="#ecbe98"/><ellipse cx="40" cy="23.6" rx="1.7" ry="2.5" fill="#ecbe98"/>
  <ellipse cx="32" cy="23" rx="8" ry="9.4" fill="#f3cdab"/>
  <path d="M23.9 22C23.2 13.6 27.6 11 32.6 11 38.2 11 41 14.2 40.3 21.6 39.5 17.6 37.4 16.5 34 16.7 30.8 16.9 28.3 15.8 26.6 15.3 25.2 17 24.4 19 23.9 22Z" fill="#3a2b20"/>
  <circle cx="28.9" cy="23.6" r="1" fill="#3a2b20"/><circle cx="35.1" cy="23.6" r="1" fill="#3a2b20"/>
  <path d="M29.6 27.9q2.4 1.9 4.8 0" stroke="#a4553f" stroke-width="1.1" fill="none" stroke-linecap="round"/></svg>`;
const AS_HI2 = ["شلون أكدر أساعدك اليوم؟", "تدلل، شتحتاج أساعدك بيه؟", "عندك سؤال عن إجازتك أو رصيدك؟ آني حاضر", "إذا محتار بشي إداري، اسألني"];
let AS_BT = null;

function asSide() { try { return JSON.parse(localStorage.getItem("hr_fab") || "{}"); } catch (e) { return {}; } }
function asPlace(fab, pos) {
  const side = pos.side === "r" ? "r" : "l";
  fab.classList.remove("as-l", "as-r"); fab.classList.add("as-" + side); fab.style.left = fab.style.right = "";
  fab.style.bottom = Math.max(12, Math.min(window.innerHeight - 78, pos.b ?? 22)) + "px";
}
function asBubble(html, ms) {
  let b = document.getElementById("as-bub"); clearTimeout(AS_BT);
  if (html === false) { if (b) b.classList.remove("on"); return; }
  const fab = document.getElementById("as-fab"); if (!fab || fab.classList.contains("as-off")) return;
  if (!b) { b = document.createElement("div"); b.id = "as-bub"; document.body.appendChild(b);
    b.onclick = ev => { if (ev.target.classList.contains("x")) { asBubble(false); return; } openAssistant(); }; }
  const r = fab.getBoundingClientRect(), left = r.left < window.innerWidth / 2;
  b.className = left ? "as-l" : "as-r"; b.innerHTML = `<span class="x" aria-label="إخفاء">×</span>${html}`;
  b.style.bottom = (window.innerHeight - r.bottom + 8) + "px"; b.style.left = left ? (r.right + 12) + "px" : ""; b.style.right = left ? "" : (window.innerWidth - r.left + 12) + "px";
  requestAnimationFrame(() => b.classList.add("on"));
  if (ms) AS_BT = setTimeout(() => asBubble(false), ms);
}
function asGreet() {
  const nm = esc(((S.me && (S.me.name || S.me.username)) || "").split(" ")[0]), h = new Date().getHours();
  const hi = h < 12 ? "صباح الخير" : h < 18 ? "هلا بيك" : "مساء الخير";
  asBubble(`${hi} <b>${nm}</b> 👋`, 0);
  AS_BT = setTimeout(() => asBubble(AS_HI2[Math.floor(Math.random() * AS_HI2.length)], 9000), 1800);
}
function asFab() {
  let fab = document.getElementById("as-fab");
  if (!S.me) { if (fab) fab.remove(); asBubble(false); AS_LOG = []; return; }
  if (fab) return;
  asStyle();
  fab = document.createElement("button"); fab.id = "as-fab"; fab.type = "button"; fab.title = "المساعد الإداري"; fab.setAttribute("aria-label", "المساعد الإداري");
  fab.innerHTML = AS_MAN; document.body.appendChild(fab);
  const pos = asSide(); asPlace(fab, pos);
  // الدخول من الجانب مع الترحيب: مرة في كل فتح للنظام
  const k = "hr_fab_hi_" + S.me.id, first = !sessionStorage.getItem(k);
  if (first) { sessionStorage.setItem(k, "1"); fab.classList.add(pos.side === "r" ? "as-in-r" : "as-in-l"); setTimeout(() => { fab.classList.remove("as-in-l", "as-in-r"); asGreet(); }, 850); }
  // السحب: يُحفظ الجانب والارتفاع، والنقرة دون سحب تفتح المساعد
  let st = null;
  fab.addEventListener("pointerdown", ev => { st = { x: ev.clientX, y: ev.clientY, r: fab.getBoundingClientRect(), moved: false }; fab.setPointerCapture(ev.pointerId); });
  fab.addEventListener("pointermove", ev => {
    if (!st) return; const dx = ev.clientX - st.x, dy = ev.clientY - st.y;
    if (!st.moved && Math.hypot(dx, dy) < 8) return;
    if (!st.moved) { st.moved = true; fab.classList.add("as-drag"); asBubble(false); }
    fab.classList.remove("as-l", "as-r"); fab.style.right = "";
    fab.style.left = Math.max(4, Math.min(window.innerWidth - 56, st.r.left + dx)) + "px";
    fab.style.bottom = Math.max(4, Math.min(window.innerHeight - 56, window.innerHeight - st.r.bottom - dy)) + "px";
  });
  const end = ev => {
    if (!st) return; const moved = st.moved; st = null; fab.classList.remove("as-drag");
    if (!moved) { openAssistant(); return; }
    const r = fab.getBoundingClientRect(), p = { side: r.left + r.width / 2 < window.innerWidth / 2 ? "l" : "r", b: Math.round(window.innerHeight - r.bottom) };
    localStorage.setItem("hr_fab", JSON.stringify(p)); asPlace(fab, p);
  };
  fab.addEventListener("click", ev => { if (ev.detail === 0) openAssistant(); });   // لوحة المفاتيح
  fab.addEventListener("pointerup", end); fab.addEventListener("pointercancel", () => { st = null; fab.classList.remove("as-drag"); });
  window.addEventListener("resize", () => { const f = document.getElementById("as-fab"); if (f) asPlace(f, asSide()); });
}

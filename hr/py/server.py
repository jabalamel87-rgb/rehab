# -*- coding: utf-8 -*-
"""
نظام إدارة الموارد البشرية
مركز الإمام الحسين (ع) للتأهيل الطبي والأطراف الصناعية

يعمل محلياً على حاسبة الخادم في المركز (Windows 10 أو Linux) ولا يحتاج إنترنت.
يعتمد فقط على مكتبات Python القياسية (لا حاجة لتثبيت أي حزمة).

التشغيل:  python server.py        ثم افتح  http://localhost:8090
من بقية أجهزة الشبكة:  http://<عنوان-الخادم>:8090
"""
import base64, hashlib, hmac, json, os, secrets, shutil, sqlite3, sys, threading, time, uuid
import re
from datetime import datetime, date, timedelta
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from http import cookies
from urllib.parse import urlparse, parse_qs

BASE = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE, "data", "hr.db")
BACKUP_DIR = os.path.join(BASE, "backups")
ARCH_DIR = os.path.join(BASE, "data", "archive")   # ملفات الأرشيف الإلكتروني (خارج قاعدة البيانات)
ARCH_MAX = 25 * 1024 * 1024
PUBLIC = os.path.join(BASE, "public")
PORT = int(os.environ.get("HR_PORT", "8090"))
SESSION_HOURS = 12
IDLE_MIN = int(os.environ.get("HR_IDLE_MIN", "10"))  # خروج تلقائي بعد خمول (دقائق) — 0 = معطّل

# الصلاحيات: من يكتب في أي مجموعة بيانات
WRITE = {
    "employees":  {"admin", "hr"},
    "departments": {"admin"},
    "attendance": {"admin", "hr", "employee", "head", "manager"},  # الموظف: الإجابة عن استفسار البصمة فقط
    "leaves":     {"admin", "hr", "employee", "head", "manager"},   # الموظف ومسؤول الوحدة والمدير: طلب لأنفسهم فقط
    "documents":  {"admin", "hr"},
    "letters":    {"admin", "hr"},   # الكتب الرسمية الصادرة
    "parties":    {"admin", "hr"},   # قائمة جهات المخاطبة
    "promotions": {"admin", "hr"},
    "closures":   {"admin"},
    "exemptions": {"admin", "hr"},
    "duties":     {"admin", "hr"},
    "settings":   {"admin"},
    "restcomps":  set(),   # تعويض يوم الاستراحة: عبر /api/restcomp فقط
    "reminders":  {"admin", "hr"},   # التذكيرات والمواعيد (موظف الذاتية)
    "incoming":   {"admin", "hr"},   # سجل الكتب الواردة (موظف الوارد)
}
COLLECTIONS = list(WRITE.keys())
RESET_KEEP = ["departments", "settings", "closures", "parties", "reminders"]   # ما يبقى بعد «تصفير النظام»
# مفاتيح الإعدادات التي يعدّلها موظف الموارد البشرية بحسب قسمه (ضوابط القسم)
RULE_KEYS = {"leaves": {"leave"},
             "promotions": {"retirementAge", "stagesPerGrade", "promoYears", "allowMonths", "contractWarnDays", "salaryScale", "allowances", "carryCapMonths"}}
# أقسام العمل التي يمكن منحها لموظف الموارد البشرية (لوحة لكل موظف حسب عمله)
ALL_PERMS = ["employees", "attendance", "leaves", "promotions", "documents", "reports", "salary", "incoming"]
COLL_PERM = {"employees": "employees", "attendance": "attendance", "exemptions": "attendance", "duties": "attendance",
             "leaves": "leaves", "promotions": "promotions", "documents": "documents",
             "letters": "employees", "parties": "employees", "reminders": "employees", "incoming": "incoming"}   # الصادر والأرشيف والتذكيرات: موظف الذاتية (طلب سيف)
# الحقول التي يحق لغير موظف «الذاتية» تعديلها في ملف الموظف
# حقول ملف الموظف التي يعدّلها كل موظف في الموارد البشرية بحسب واجبه (مطابقة لـ EMP_PERM_FIELDS في app.js)
EMP_FIELDS_BY_PERM = {"promotions": {"grade", "stage", "lastAllowanceDate", "lastPromotionDate", "jobTitle", "lastAllowanceOrderDate", "lastPromotionOrderDate",
                                     "confirmDate", "apptCert", "degree", "qualification", "specialty", "hireDate", "alwMarital", "alwChildren", "allowCarry"},
                      "leaves": {"balDate", "openRegular", "openHours", "openSickFull", "openSickHalf", "childcareCount", "hajjUsed", "status", "marital", "children"},
                      "attendance": {"bioId", "centerJoinDate"},
                      "documents": {"notes"},
                      "salary": {"deductions", "alwMarital", "alwChildren", "degree", "marital", "children"}}
# الإجازات: أنواع يسجّلها موظف الإجازات فقط، والحقول التي يرسلها الموظف عند تقديم طلبه
HR_ONLY_LEAVES = {"emergency", "sick", "longsick"}
SELF_LEAVES = {"regular", "hourly", "abroad"}   # يقدّمها الموظف بنفسه، وما عداها يسجّله موظف الإجازات
SELF_ROLES = {"employee", "head", "manager"}
SELF_LEAVE_FIELDS = {"id", "type", "from", "to", "hours", "time", "birth", "twins", "committee", "report", "addr", "sub",
                     "reason", "days", "pay", "split", "history", "byHR", "lateAbs", "unpaidKind"}
VALID_ROLES = ("admin", "hr", "employee", "head", "manager")


def next_seq(con, field, year, sep):
    n = 0
    for r in con.execute("SELECT data FROM records WHERE coll='leaves'"):
        v = str(json.loads(r["data"]).get(field) or "")
        try:
            if sep == "-" and v.startswith(year + "-"):
                n = max(n, int(v.split("-")[1] or 0))
            if sep == "/" and v.endswith("/" + year):
                n = max(n, int(v.split("/")[0] or 0))
        except ValueError:
            pass  # رقم مرجعي مكتوب يدويًا بصيغة غير رقمية: يُتجاهل
    return n + 1


# ---------------- موافقة المسؤول المباشر (إلكترونياً) ----------------
DEFAULT_DIVS = [{"id": "dv1", "name": "شعبة الأطراف والمساند الصناعية"}, {"id": "dv2", "name": "شعبة التأهيل الطبي"},
                {"id": "dv3", "name": "شعبة إدارة الموارد البشرية"}]
SUP_FREE = {"sick", "longsick"}   # الحالات المرضية تُسجَّل بإحالة ولا تنتظر موافقة المسؤول


def _rec(con, coll, rid):
    r = con.execute("SELECT data FROM records WHERE coll=? AND id=?", (coll, rid or "")).fetchone()
    return json.loads(r["data"]) if r else None

# ---------------- قواعد المنع الصارمة للإجازات (في صلب النظام) ----------------
# تُطبَّق في الخادم على كل حفظ لإجازة مهما كان مصدره (الواجهة، الهاتف، الجهاز المناوب)، فلا يُقبل طلب يتجاوز السقف.
# القيم الافتراضية مطابقة لـ LV_DEFAULTS في leaves.js، ويغلب عليها ما يحدده موظف الإجازات في «الضوابط».
LEAVE_CAPS = {"maternityBefore": 21, "maternityAfter": 51, "iddahDays": 130, "hajjDays": 30, "childcareFull": 180, "childcareHalf": 180,
              "childcareTwinsFull": 365, "longSickMax": 730, "regularPerInstance": 120, "emergencyPerYear": 7, "hourlyDayLimit": 0, "hourlyMonthLimit": 0,
              "monthLeaveCap": 3, "hoursPerDay": 7, "long5Years": 5, "carerYears": 2, "abroadMax": 15, "unpaidShortCenter": 60, "unpaidShortCareer": 730}
LEAVE_N = {"hourly": "الزمنية", "long5": "الطويلة (خمس سنوات)", "carer": "المعيّن المتفرّغ", "regular": "الاعتيادية", "emergency": "الطارئة", "sick": "المرضية", "longsick": "المرضية الطويلة", "prenatal": "ما قبل الوضع",
           "postnatal": "ما بعد الوضع", "abroad": "الاعتيادية خارج العراق", "childcare": "رعاية الطفل", "iddah": "العدة", "hajj": "الحج", "unpaid": "بدون راتب"}
LEAVE_DEAD = ("rejected", "cancelled", "closed_nogrant")


def _emp_leaves(con, it):
    """إجازات الموظف نفسه السارية (عدا هذا الطلب)."""
    out = []
    for r in con.execute("SELECT data FROM records WHERE coll='leaves' AND id!=?", (it.get("id") or "",)):
        d = json.loads(r["data"])
        if d.get("empId") == it.get("empId") and d.get("status") not in LEAVE_DEAD + ("referred", "awaiting_report"):
            out.append(d)
    return out


def _month_share(d, ym):
    """نصيب الشهر ym (YYYY-MM) من أيام الإجازة، بنسبة أيامها التقويمية فيه."""
    try:
        a, b = date.fromisoformat(str(d.get("from"))[:10]), date.fromisoformat(str(d.get("to") or d.get("from"))[:10])
    except ValueError:
        return 0.0
    span = (b - a).days + 1
    if span <= 0:
        return 0.0
    y, m = int(ym[:4]), int(ym[5:7])
    m1 = date(y, m, 1)
    m2 = date(y + (m == 12), m % 12 + 1, 1)
    ov = max(0, min((b - max(a, m1)).days + 1, (m2 - max(a, m1)).days))
    return float(d.get("days") or 0) * ov / span


def month_cap_err(con, it, cap):
    """مجموع الاعتيادية في الشهر (الزمنية تُستقطع من المتراكم فلا تدخل فيه) لا يتجاوز الرصيد الشهري إلا بطلب خطي (capOk) يسجّله موظف الإجازات."""
    if it.get("capOk") or it.get("lateAbs"):
        return None
    H, M0 = cap("hoursPerDay") or 7, cap("monthLeaveCap")
    if not M0:
        return None
    f, to = str(it.get("from") or "")[:10], str(it.get("to") or it.get("from") or "")[:10]
    months = sorted({f[:7], to[:7]})
    L = _emp_leaves(con, it)
    for ym in months:
        tot = 0.0
        for d in L + [it]:
            if d.get("type") == "regular":
                tot += _month_share(d, ym)
        if tot > M0 + 1e-6:
            return (f"مرفوض: لا يتوفر رصيد شهري كافٍ. مجموع الاعتيادية لا يتجاوز {int(M0) if float(M0).is_integer() else M0} أيام في الشهر "
                    f"(المطلوب مع ما سبق في {ym[5:7]}/{ym[:4]}: {round(tot, 2)} يوم). لتجاوزه يُقدَّم طلب خطي إلى شعبة الموارد البشرية ويُستقطع من الرصيد المتراكم إن توفر.")
    return None


def leave_cap_err(con, it):
    t = it.get("type")
    if it.get("status") in LEAVE_DEAD or t == "maternity":   # maternity: سجلات النظام السابق فقط
        return None
    SL = dict(((_rec(con, "settings", "main") or {}).get("leave")) or {})
    if SL.get("hourlyDayLimit") is None and SL.get("hourlyDayMax"):   # اسم الحد اليومي في الإصدارات السابقة
        SL["hourlyDayLimit"] = SL["hourlyDayMax"]
    P = {**LEAVE_CAPS, **SL}
    cap = lambda k: float(P.get(k) or 0)
    n = lambda x: int(x) if float(x).is_integer() else x
    if t == "hourly":
        h = float(it.get("hours") or 0)
        # الزمنية بلا سقف افتراضياً (أقل من يوم دوام)، وتُستقطع من المتراكم فلا تدخل في سقف الرصيد الشهري؛ ويمكن تحديد سقف من «الضوابط»
        if h >= (cap("hoursPerDay") or 7):
            return f"مرفوض: الإجازة الزمنية أقل من يوم دوام ({n(cap('hoursPerDay') or 7)} ساعات)؛ للمدة الأطول تُقدَّم إجازة اعتيادية."
        day = str(it.get("from") or "")[:10]
        # منع صارم: الزمنية داخل الدوام الرسمي فقط (لا تُقدَّم في الليل ولا في العطلة الأسبوعية)
        if not it.get("fromInquiry"):
            st = _rec(con, "settings", "main") or {}
            tmin = lambda s: int(str(s)[:2]) * 60 + int(str(s)[3:5])
            ws, we = st.get("workStart") or "08:00", st.get("workEnd") or "14:30"
            try:
                if day and (datetime.strptime(day, "%Y-%m-%d").weekday() + 1) % 7 in (st.get("weekend") or [5, 6]):
                    return "مرفوض: التاريخ المحدد عطلة أسبوعية."
                if it.get("time"):
                    tm = tmin(it["time"])
                    if tm < tmin(ws) or tm >= tmin(we):
                        return f"مرفوض: ساعة الخروج ({it['time']}) خارج الدوام الرسمي ({ws}–{we})."
                    if h and h > -(-(tmin(we) - tm) // 60):
                        return f"مرفوض: المدة تتجاوز نهاية الدوام الرسمي ({we})."
            except ValueError:
                return "مرفوض: صيغة التاريخ أو الساعة غير صحيحة."
        same = [d for d in _emp_leaves(con, it) if d.get("type") == "hourly" and str(d.get("from") or "")[:10] == day and not d.get("fromInquiry")]
        if same and not it.get("fromInquiry"):   # منع صارم: زمنية واحدة في اليوم (عدا التأخير الذي يُستقطع تلقائياً)
            return "مرفوض: الإجازة الزمنية مرة واحدة في اليوم، وللموظف إجازة زمنية مسجلة في هذا اليوم."
        if cap("hourlyDayLimit") and h > cap("hourlyDayLimit"):
            return f"مرفوض: الإجازة الزمنية حدها {n(cap('hourlyDayLimit'))} ساعة في اليوم، والمطلوب {n(h)}."
        if cap("hourlyMonthLimit"):
            ym = str(it.get("from") or "")[:7]
            prev = sum(float(d.get("hours") or 0) for d in _emp_leaves(con, it) if d.get("type") == "hourly" and str(d.get("from") or "").startswith(ym))
            if prev + h > cap("hourlyMonthLimit"):
                return f"مرفوض: سقف الإجازة الزمنية {n(cap('hourlyMonthLimit'))} ساعات في الشهر؛ المستخدم {n(prev)} والمطلوب {n(h)}."
        return None
    f, to = str(it.get("from") or "")[:10], str(it.get("to") or "")[:10]
    if not f or not to:
        return None if it.get("status") in ("referred", "awaiting_report") else "حدّد تاريخ بداية الإجازة ونهايتها."
    try:
        d1, d2 = date.fromisoformat(f), date.fromisoformat(to)
    except ValueError:
        return "تاريخ غير صالح."
    if d2 < d1:
        return "مرفوض: تاريخ نهاية الإجازة قبل بدايتها."
    span, days = (d2 - d1).days + 1, float(it.get("days") or 0)
    if days > span:
        return "مرفوض: عدد أيام الإجازة أكبر من الفترة المحددة."
    limit = {"prenatal": "maternityBefore", "postnatal": "maternityAfter", "iddah": "iddahDays", "hajj": "hajjDays",
             "sick": "longSickMax", "longsick": "longSickMax"}.get(t)
    lim = cap(limit) if limit else None
    used = span
    if t in ("long5", "carer"):
        lim = round(cap(t + "Years") * 366)
    if t == "childcare":
        lim = cap("childcareTwinsFull") if it.get("twins") else cap("childcareFull") + cap("childcareHalf")
    elif t == "unpaid" and it.get("unpaidKind") == "short":
        lim = None
        prev = sum(float(d.get("days") or 0) for d in _emp_leaves(con, it) if d.get("type") == "unpaid" and d.get("unpaidKind") == "short")
        if prev + days > cap("unpaidShortCareer"):
            return f"مرفوض: الإجازة بدون راتب لعدم توفر الرصيد حدها {n(cap('unpaidShortCareer'))} يوماً (سنتان) خلال الخدمة الوظيفية؛ المستخدم {n(prev)}."
        if days > cap("unpaidShortCenter") and not str(it.get("committee") or "").strip():
            return f"مرفوض: صلاحية المركز {n(cap('unpaidShortCenter'))} يوماً؛ ما زاد يحتاج كتاب موافقة الجهة الأعلى (أدخل رقمه وتاريخه)."
    elif t == "abroad":
        lim, used = cap("regularPerInstance"), days
        if days > cap("abroadMax") and not str(it.get("committee") or "").strip():
            return f"مرفوض: صلاحية المركز {n(cap('abroadMax'))} يوماً للإجازة خارج العراق؛ ما زاد من صلاحية دائرة صحة كربلاء المقدسة (أدخل رقم كتاب موافقتها وتاريخه)."
    elif t == "regular":
        lim, used = cap("regularPerInstance"), days
        if days <= lim:
            e2 = month_cap_err(con, it, cap)
            if e2:
                return e2
    elif t == "emergency":
        yr = f[:4]
        prev = sum(float(json.loads(r["data"]).get("days") or 0) for r in con.execute("SELECT data FROM records WHERE coll='leaves' AND id!=?", (it.get("id") or "",))
                   if (lambda d: d.get("empId") == it.get("empId") and d.get("type") == "emergency" and d.get("status") not in LEAVE_DEAD
                       and str(d.get("from") or "").startswith(yr))(json.loads(r["data"])))
        if prev + days > cap("emergencyPerYear"):
            return f"مرفوض: الإجازة الطارئة حدها {n(cap('emergencyPerYear'))} أيام في السنة؛ المستخدم {n(prev)} والمطلوب {n(days)}."
    if lim is not None and used > lim:
        return f"مرفوض: إجازة {LEAVE_N.get(t, t)} حدها الأعلى {n(lim)} يوماً، والمطلوب {n(used)} يوماً. لا يُقبل أي طلب يتجاوز السقف."
    if t == "postnatal":
        b = str(it.get("birth") or "")[:10]
        if not b:
            return "مرفوض: أدخل تاريخ الولادة؛ تبدأ إجازة ما بعد الوضع من اليوم التالي له."
        try:
            if (d1 - date.fromisoformat(b)).days != 1:
                return "مرفوض: تبدأ إجازة ما بعد الوضع من اليوم التالي لتاريخ الولادة."
        except ValueError:
            return "تاريخ الولادة غير صالح."
    if t == "prenatal" and it.get("birth") and to > str(it["birth"])[:10]:
        return "مرفوض: تنتهي إجازة ما قبل الوضع بالولادة (آخر يوم فيها يوم الولادة)."
    return None




def divisions(con):
    st = _rec(con, "settings", "main") or {}
    return st.get("divisions") or DEFAULT_DIVS


def supervisor_of(con, emp_id):
    """المسؤول المباشر للموظف: مسؤول شعبته، وإلا مدير المركز ("").
    مسؤول الوحدة لا علاقة له بالموافقة، ومسؤول الشعبة نفسه مسؤوله مدير المركز."""
    e = _rec(con, "employees", emp_id) or {}
    d = _rec(con, "departments", e.get("deptId")) or {}
    dv = next((x for x in divisions(con) if x.get("id") == (d.get("divId") or e.get("divId"))), {})
    c = dv.get("headEmpId")
    return c if c and c != emp_id else ""


def supervised(con, head_emp):
    out = set()
    for r in con.execute("SELECT id FROM records WHERE coll='employees'"):
        if supervisor_of(con, r["id"]) == head_emp:
            out.add(r["id"])
    return out


def sup_online(con, sup):
    """هل للمسؤول المباشر حساب يوافق منه؟ (وإلا يُكتفى بتوقيعه الورقي كالسابق)"""
    if sup.get("empId"):
        return bool(con.execute("SELECT 1 FROM users WHERE emp_id=? AND active=1 AND role IN ('head','manager','admin')", (sup["empId"],)).fetchone())
    return bool(con.execute("SELECT 1 FROM users WHERE active=1 AND role='manager'").fetchone())


# ---------------- قواعد المنع الصارمة للدوام والبصمة (طلب سيف 2026-12-24) ----------------
SN_KIND = "ذوو الاحتياجات الخاصة"
def _tmin(t):
    try:
        h, m = str(t).split(":")[:2]; return int(h) * 60 + int(m)
    except (ValueError, TypeError):
        return None
def _jsday(d):
    return (date.fromisoformat(str(d)[:10]).weekday() + 1) % 7   # 0 = الأحد كما في JavaScript
def _days(a, b):
    out, d, e = [], date.fromisoformat(str(a)[:10]), date.fromisoformat(str(b or a)[:10])
    while d <= e and len(out) < 4000:
        out.append(d.isoformat()); d += timedelta(days=1)
    return out
def _all(con, coll):
    return [json.loads(r["data"]) for r in con.execute("SELECT data FROM records WHERE coll=?", (coll,))]
def _is_off(con, s, d):
    return _jsday(d) in (s.get("weekend") or [5, 6]) or any(c.get("date") == d for c in _all(con, "closures"))
def _leave_on(con, emp, d):
    for l in con.execute("SELECT data FROM records WHERE coll='leaves' AND emp_id=?", (emp,)):
        l = json.loads(l["data"])
        if l.get("status") == "approved" and l.get("type") != "hourly" and str(l.get("from")) <= d <= str(l.get("to") or l.get("from")):
            return l
    return None
def att_locked(s, rec):
    L = s.get("attLocks") or {}
    if not rec:
        return ""
    ds = [rec.get("date")] if rec.get("date") else (_days(rec["from"], rec.get("to") or rec["from"]) if rec.get("from") and "kind" not in rec else [])
    return next((d[:7] for d in ds if d and d[:7] in L), "")

def _add_months(s, n):
    y, m, d = [int(x) for x in str(s)[:10].split("-")]
    m0 = m - 1 + int(n); y += m0 // 12; m = m0 % 12 + 1
    import calendar
    return f"{y:04d}-{m:02d}-{min(d, calendar.monthrange(y, m)[1]):02d}"


def allow_points(con, e, docs, upto):
    """مطابقة لـ allowPoints في app.js: استحقاق العلاوات المتتالية دون توقف."""
    st = con.execute("SELECT data FROM records WHERE coll='settings' AND id='main'").fetchone()
    nom = int((json.loads(st["data"]) if st else {}).get("allowMonths") or 12)
    b = str(e.get("lastAllowanceDate") or e.get("hireDate") or "")[:10]
    if len(b) != 10:
        return []
    TH = sorted([d for d in docs if d.get("kind") == "كتاب شكر" and float(d.get("months") or 0) > 0], key=lambda d: str(d.get("date") or ""))
    out = []
    for i in range(15):
        od = str(e.get("lastAllowanceOrderDate") or "")
        frm = od if i == 0 and od > b else b
        end = _add_months(b, nom)
        dl = sum(int(float(d.get("months") or 0)) for d in docs if d.get("kind") == "عقوبة" and b <= str(d.get("date") or "") < end)
        cr, th = 0, []
        for d in TH:
            if len(th) >= 3:
                break
            dd = str(d.get("date") or "")
            if dd >= frm and dd < _add_months(b, nom - cr + dl):
                cr += int(float(d.get("months") or 0)); th.append(d)
        due = _add_months(b, nom - cr + dl)
        out.append({"b": b, "due": due})
        if due > upto:
            break
        b = due
    return out

TOP_THANKS_MAX, ALLOW_THANKS_MAX, PROMO_THANKS_MAX = 2, 3, 12


def _yr_idx(base, d):
    y1, m1, d1 = [int(x) for x in base[:10].split("-")]
    y2, m2, d2 = [int(x) for x in d[:10].split("-")]
    return ((y2 - y1) * 12 + (m2 - m1) - (1 if d2 < d1 else 0)) // 12


def _top_thanks(s):
    return "رئيس الوزراء" in (s or "") or "رئيس الجمهورية" in (s or "")


def doc_cap_err(con, it, batch_prev):
    """منع صارم (سيف 2026-12-24): كتب شكر رئيس الوزراء ورئيس الجمهورية تُحتسب مرتين فقط خلال الخدمة،
    والحد الأعلى لكتب الشكر المحتسبة في العلاوة الواحدة 3 كتب. الكتاب الزائد يُرفض ما دام له قِدَم."""
    if it.get("kind") != "كتاب شكر" or not (float(it.get("months") or 0) > 0) or not it.get("empId"):
        return None
    er = con.execute("SELECT data FROM records WHERE coll='employees' AND id=?", (it["empId"],)).fetchone()
    if not er:
        return None
    e = json.loads(er["data"])
    mine = [json.loads(r["data"]) for r in con.execute("SELECT data FROM records WHERE coll='documents' AND emp_id=?", (it["empId"],))]
    mine = [x for x in mine if x.get("id") != it.get("id")] + [x for x in batch_prev if x.get("empId") == it["empId"]]
    mine = [x for x in mine if x.get("kind") == "كتاب شكر" and float(x.get("months") or 0) > 0]
    nm = e.get("name") or ""
    if _top_thanks(it.get("subtype")) and sum(1 for x in mine if _top_thanks(x.get("subtype"))) >= TOP_THANKS_MAX:
        return f"{nm}: استنفد كتابَي الشكر من رئيس الوزراء أو رئيس الجمهورية المسموح باحتسابهما خلال الخدمة. يمكن حفظه للسجل فقط بجعل أشهر القِدَم 0."
    base = max([x for x in (e.get("lastAllowanceDate") or e.get("hireDate"), e.get("lastAllowanceOrderDate")) if x] or [""])
    _d0 = str(it.get("date") or "")[:10]
    _all = [json.loads(r["data"]) for r in con.execute("SELECT data FROM records WHERE coll='documents' AND emp_id=?", (it["empId"],))]
    _canc = {x.get("refId") for x in _all if x.get("kind") == "إلغاء عقوبة"}
    _P = allow_points(con, e, [x for x in _all if x.get("id") != it.get("id") and x.get("id") not in _canc], _d0) if base and len(_d0) == 10 and _d0 >= base else []
    _cy = next((p for p in _P if p["b"] <= _d0 < p["due"]), None)
    if _cy and sum(1 for x in mine if _cy["b"] <= str(x.get("date") or "") < _cy["due"] and (_cy is not _P[0] or str(x.get("date") or "") >= base)) >= ALLOW_THANKS_MAX:
        return f"{nm}: بلغ الحد الأعلى لكتب الشكر المحتسبة في العلاوة الواحدة (3 كتب). يمكن حفظه للسجل فقط بجعل أشهر القِدَم 0."
    # الترقية الواحدة: 3 كتب في كل سنة من مدتها و12 كتاباً حداً أعلى، والمحتسب ما صدر بعد أمر آخر ترقية (سيف 2026-12-24)
    bp = max([x for x in (e.get("lastPromotionDate") or e.get("hireDate"), e.get("lastPromotionOrderDate")) if x] or [""])
    dt = str(it.get("date") or "")
    if bp and len(dt) >= 10 and dt >= bp:
        P = [x for x in mine if len(str(x.get("date") or "")) >= 10 and str(x["date"]) >= bp]
        if len(P) >= PROMO_THANKS_MAX:
            return f"{nm}: بلغ الحد الأعلى لكتب الشكر المحتسبة في الترقية الواحدة (12 كتاباً). يمكن حفظه للسجل فقط بجعل أشهر القِدَم 0."
        # «3 كتب في السنة» يتحقق بحد العلاوة الواحدة أعلاه: سنوات الترقية هي دورات العلاوات المتتالية
    return None



def train_end(con, e):
    """مطابقة لـ trainEnd في app.js: 365 يوماً فعلية بعد التعيين، تُضاف إليها الإجازات بأنواعها والزمنيات (كل 7 ساعات يوم) والغيابات."""
    from datetime import timedelta
    H = str(e.get("hireDate") or "")[:10]
    if len(H) != 10:
        return ""
    L = [json.loads(r["data"]) for r in con.execute("SELECT data FROM records WHERE coll='leaves' AND emp_id=?", (e["id"],))]
    L = [l for l in L if l.get("status") in ("approved", "awaiting_report") and l.get("from")]
    A = [json.loads(r["data"]) for r in con.execute("SELECT data FROM records WHERE coll='attendance' AND emp_id=?", (e["id"],))]
    A = [a for a in A if a.get("status") == "غائب"]
    h0 = date.fromisoformat(H)
    end = (h0 + timedelta(days=365)).isoformat()
    for _ in range(8):
        inP = lambda d: H <= str(d)[:10] < end
        lv = sum(float(l.get("days") or 0) for l in L if l.get("type") != "hourly" and inP(l["from"]))
        hrs = sum(float(l.get("hours") or 0) for l in L if l.get("type") == "hourly" and inP(l["from"]))
        ab = sum(1 for a in A if inP(a.get("date") or ""))
        nx = (h0 + timedelta(days=365 + int(lv) + int(hrs // 7) + ab)).isoformat()
        if nx == end:
            break
        end = nx
    return end


def confirm_err(con, it):
    if it.get("kind") != "تثبيت" or not it.get("empId"):
        return None
    er = con.execute("SELECT data FROM records WHERE coll='employees' AND id=?", (it["empId"],)).fetchone()
    if not er:
        return None
    e = json.loads(er["data"])
    end = train_end(con, e)
    if end and str(it.get("date") or "") < end:
        return f"{e.get('name') or ''}: لم يكمل سنة خدمة فعلية بعد (تكتمل في {'/'.join(reversed(end.split('-')))} بعد إضافة الإجازات والغيابات)."
    return None

HIGH_DEGS = {"phd", "master", "hdip"}


def promo_course_err(con, it):
    """شرط الترقية (سيف 2026-12-24): دورة تدريبية تخصصية بعد آخر ترقية، ويُعفى حملة الشهادات العليا."""
    if it.get("kind") != "ترقية" or not it.get("empId"):
        return None
    er = con.execute("SELECT data FROM records WHERE coll='employees' AND id=?", (it["empId"],)).fetchone()
    if not er:
        return None
    e = json.loads(er["data"])
    deg = e.get("degree") or {"phd": "phd", "master": "master"}.get(e.get("apptCert") or "", "")
    if deg in HIGH_DEGS or "سائق" in (e.get("jobTitle") or ""):   # السائق: الدورة اختيارية (سيف 2026-12-24)
        return None
    base = str(e.get("lastPromotionDate") or e.get("hireDate") or "")
    for r in con.execute("SELECT data FROM records WHERE coll='documents' AND emp_id=?", (it["empId"],)):
        d = json.loads(r["data"])
        if d.get("kind") == "دورة تدريبية" and "تخصصية" in (d.get("subtype") or "") and str(d.get("date") or "") >= base:
            return None
    return f"{e.get('name') or ''}: لا تُمنح الترقية قبل اشتراك الموظف في دورة تدريبية تخصصية بعد آخر ترقية (يُستثنى حملة الشهادات العليا والسائق)."


# ---------------- سجل الكتب الواردة (طلب سيف 2026-12-24) ----------------
INC_NEED = ["إجابة", "رأي", "إجراء", "توصيات", "إعلام بإجراءاتنا", "للعلم فقط"]


def inc_prep(con, it, prev):
    """منع صارم للكتاب الوارد، ورقم تسلسلي فريد لكل سنة يُعطى في الخادم."""
    d = str(it.get("date") or "")[:10]
    if not d or not str(it.get("from") or "").strip() or not str(it.get("subject") or "").strip():
        return "تاريخ الورود والجهة المرسلة والموضوع مطلوبة"
    if it.get("need") not in INC_NEED:
        return "اختر المطلوب من الكتاب"
    if it["need"] == "للعلم فقط":
        it["due"] = ""
    elif not it.get("due"):
        return "حدّد مهلة الإجابة"
    elif str(it["due"])[:10] < d:
        return "آخر موعد قبل تاريخ الورود"
    old = _rec(con, "incoming", str(it.get("id") or "")) if it.get("id") else None
    if old and old.get("no") and str(old.get("date") or "")[:4] == d[:4]:
        it["no"] = old["no"]
        return None
    nums = [int(x.get("no") or 0) for x in (json.loads(r["data"]) for r in con.execute("SELECT data FROM records WHERE coll='incoming'"))
            if str(x.get("date") or "")[:4] == d[:4] and x.get("id") != it.get("id")]
    nums += [int(x.get("no") or 0) for x in prev if str(x.get("date") or "")[:4] == d[:4]]
    it["no"] = max(nums + [0]) + 1
    return None


def att_rule_err(con, u, coll, od, it, batch):
    role, s, t = u["role"], _rec(con, "settings", "main") or {}, now()[:10]
    if role not in ("admin", "hr"):
        return ""
    emp = str(it.get("empId") or (od or {}).get("empId") or "")
    if role == "hr" and u["emp_id"] and emp == u["emp_id"]:
        return "مرفوض: لا يسجّل موظف الموارد البشرية دوامه أو واجبه أو سماحه بنفسه؛ يسجّله زميله أو مدير الموارد البشرية."
    m = att_locked(s, it) or att_locked(s, od)
    if m:
        return f"مرفوض: شهر {m} مُقفل. لا يتغيّر فيه شيء إلا بعد أن يفتح مدير الموارد البشرية الإقفال."
    old_days = int(s.get("attManualDays") or 3); edge = (date.fromisoformat(t) - timedelta(days=old_days)).isoformat()
    if coll == "attendance":
        d = str(it.get("date") or "")
        bio_old = od and str(od.get("source") or "").startswith("بصمة")
        if bio_old and ((od.get("in") or "") != (it.get("in") or "") or (od.get("out") or "") != (it.get("out") or "")) and not it.get("_imp"):
            return "مرفوض: وقت جهاز البصمة مقفل ولا يُعدَّل. استعمل «تصحيح بصمة»، ويسري بعد اعتماد مدير الموارد البشرية."
        if str(it.get("source") or "").startswith("بصمة"):
            return ""   # سجلات الجهاز (الاستيراد وقرارات الاستفسار) تُقبل كما هي
        changed = not od or any((od.get(k) or "") != (it.get(k) or "") for k in ("in", "out", "status"))
        if not changed:
            return ""
        st = it.get("status") or ""
        if d > t:
            return "مرفوض: لا يُسجَّل دوام لتاريخ مستقبلي."
        if _is_off(con, s, d) and (it.get("in") or it.get("out") or st in ("حاضر", "متأخر")):
            return f"مرفوض: يوم {d} عطلة؛ لا يُسجَّل فيه دوام."
        if st in ("حاضر", "متأخر") and _leave_on(con, emp, d):
            return f"مرفوض: الموظف مجاز يوم {d}؛ لا يُسجَّل حاضراً."
        if st == "حاضر" and it.get("in") and (it.get("inquiryIn") or {}).get("decision") not in ("none", "hourly"):
            ex = max([int(x.get("startMins") or 0) for x in _all(con, "exemptions") if x.get("empId") == emp and str(x.get("from")) <= d and (not x.get("to") or d <= x["to"])] or [0])
            duty_in = any(x.get("empId") == emp and str(x.get("from")) <= d <= str(x.get("to") or x.get("from")) and x.get("mode") in ("in", "full") for x in _all(con, "duties"))
            lim = (_tmin(s.get("autoHourlyFrom") or "08:36") or 516) + ex
            if not duty_in and (_tmin(it["in"]) or 0) >= lim:
                return f"مرفوض: الحضور الساعة {it['in']} بعد بدء التأخير؛ الحالة «متأخر» لا «حاضر»."
        inq_chg = bool(od) and any(json.dumps(od.get(f), sort_keys=True) != json.dumps(it.get(f), sort_keys=True) for f in ("inquiry", "inquiryIn"))
        if role == "hr" and d < edge and not inq_chg:
            return f"مرفوض: دوام يوم أقدم من {old_days} أيام يسجّله مدير الموارد البشرية فقط."
        return ""
    req = bool(s.get("attOrderReq"))
    if coll == "duties":
        if req and not str(it.get("orderNo") or "").strip():
            return "مرفوض: رقم الأمر الإداري / الكتاب إلزامي للواجب الرسمي."
        changed = not od or any(od.get(k) != it.get(k) for k in ("from", "to", "mode", "empId"))
        if changed and role == "hr" and str(it.get("from") or "") < edge:
            return f"مرفوض: الواجب بأثر رجعي أكثر من {old_days} أيام يسجّله مدير الموارد البشرية فقط."
        if it.get("from"):
            for d in _days(it["from"], it.get("to") or it["from"]):
                if _leave_on(con, emp, d):
                    return f"مرفوض: الموظف مجاز يوم {d}؛ لا يتداخل الواجب مع الإجازة."
        return ""
    if coll == "exemptions":
        if req and not str(it.get("orderNo") or "").strip():
            return "مرفوض: رقم الأمر الإداري / الموافقة إلزامي للسماح الخاص."
        if it.get("kind") == SN_KIND:
            if it.get("sn") not in ("rest", "early"):
                return "اختر نوع الامتياز: يوم استراحة أسبوعي أو انصراف يومي."
            if it.get("sn") == "rest" and (it.get("restDay") is None or int(it.get("restDay")) in (s.get("weekend") or [5, 6])):
                return "اختر يوم الاستراحة من أيام الدوام."
            frm, to = str(it.get("from") or ""), str(it.get("to") or "9999-12-31")
            others = {x["id"]: x for x in _all(con, "exemptions")}; others.update({k: v for k, v in batch.items()})
            for x in others.values():
                if x.get("id") != it.get("id") and x.get("kind") == SN_KIND and x.get("empId") == emp and str(x.get("from")) <= to and (not x.get("to") or x["to"] >= frm):
                    return "مرفوض: للموظف امتياز سارٍ لذوي الاحتياجات الخاصة. لا يُجمع الخياران؛ يُنهى القديم بأمر قبل تسجيل الجديد."
    return ""


# ---------------- الإشعارات داخل النظام ----------------
# كل إشعار سجل في records (coll='notifs') وعمود emp_id فيه = معرّف حساب المستلم.
# kind يحدد الصفحة التي يفتحها الإشعار في الواجهة (حسب دور المستلم).
def notify(con, uids, title, kind="", ref="", text="", lt="", skip=None):
    for uid in {x for x in uids if x and x != skip}:
        nid = uuid.uuid4().hex[:12]
        n = {"id": nid, "uid": uid, "title": str(title)[:140], "text": str(text)[:300], "kind": kind, "ref": ref, "lt": lt, "at": now(), "read": False}
        con.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?)", ("notifs", nid, uid, json.dumps(n, ensure_ascii=False), now()))
        con.execute("DELETE FROM records WHERE coll='notifs' AND emp_id=? AND id NOT IN "
                    "(SELECT id FROM records WHERE coll='notifs' AND emp_id=? ORDER BY updated DESC, rowid DESC LIMIT 60)", (uid, uid))


def users_of_emp(con, emp_id):
    return [r["id"] for r in con.execute("SELECT id FROM users WHERE emp_id=? AND active=1", (emp_id,))] if emp_id else []


def staff_with(con, perm):
    """حسابات الموارد البشرية المسؤولة عن قسم (مدير الموارد البشرية + الموظف الذي يملك الصلاحية)."""
    return [r["id"] for r in con.execute("SELECT * FROM users WHERE active=1 AND role IN ('admin','hr')") if perm in user_perms(r)]


def managers(con):
    return [r["id"] for r in con.execute("SELECT id FROM users WHERE active=1 AND role='manager'")]


def reroute_sup(con, u):
    """عند تغيير مسؤول شعبة أو نقل وحدة أو موظف: تُعاد الطلبات المعلّقة إلى المسؤول المباشر الجديد ويُشعَر (طلب سيف 2026-12-25)."""
    n = 0
    for r in con.execute("SELECT id,data FROM records WHERE coll='leaves'").fetchall():
        l = json.loads(r["data"]); sp = l.get("sup") or {}
        if sp.get("status") != "pending" or l.get("status") not in ("pending_paper", "open_hourly"):
            continue
        new = supervisor_of(con, l.get("empId"))
        if new == (sp.get("empId") or ""):
            continue
        l["sup"] = {**sp, "empId": new}
        con.execute("UPDATE records SET data=?, updated=? WHERE coll='leaves' AND id=?", (json.dumps(l, ensure_ascii=False), now(), r["id"]))
        en = emp_name(con, l.get("empId"))
        notify(con, users_of_emp(con, new) or managers(con), f"طلب إجازة بانتظار موافقتك: {en}", "sup", l["id"], l.get("from") or "", l.get("type"), skip=u["id"])
        n += 1
    return n


def emp_name(con, emp_id):
    return (_rec(con, "employees", emp_id) or {}).get("name") or "موظف"


REMIND_ST = ("approved", "awaiting_report", "referred")


def leave_end_reminders(con):
    """تذكير قبل يوم من انتهاء الإجازة: للموظف صاحب الإجازة ولموظف الإجازات.
    معرّف الإشعار ثابت لكل إجازة ومستلم، فتكرار التشغيل (أو من أكثر من جهاز) لا يكرر التذكير."""
    from datetime import timedelta
    td = date.today(); t0, t1 = td.isoformat(), (td + timedelta(days=1)).isoformat()
    sent = 0
    for r in con.execute("SELECT data FROM records WHERE coll='leaves'").fetchall():
        l = json.loads(r["data"])
        to, fr = l.get("to") or "", l.get("from") or ""
        if l.get("status") not in REMIND_ST or l.get("type") == "hourly" or not (t0 <= to <= t1) or fr > t0:
            continue
        lid, lt, en = l.get("id"), l.get("type"), emp_name(con, l.get("empId"))
        when = "غداً" if to == t1 else "اليوم"
        dm = lambda x: "/".join(reversed(x.split("-")))
        back = dm((date.fromisoformat(to) + timedelta(days=1)).isoformat()); to_s = dm(to)
        msgs = [(uid, f"تذكير: تنتهي إجازتك {when}", "myleave", f"آخر يوم {to_s}، والمباشرة بالدوام {back}") for uid in users_of_emp(con, l.get("empId"))]
        msgs += [(uid, f"تذكير: تنتهي {when} إجازة {en}", "hrleave", f"آخر يوم {to_s}، والمباشرة المتوقعة {back}") for uid in staff_with(con, "leaves")]
        for uid, title, kind, text in msgs:
            nid = f"rem-{lid}-{to}-{uid}"[:80]
            if con.execute("SELECT 1 FROM records WHERE coll='notifs' AND id=?", (nid,)).fetchone():
                continue
            n = {"id": nid, "uid": uid, "title": title[:140], "text": text[:300], "kind": kind, "ref": lid, "lt": lt, "at": now(), "read": False}
            con.execute("INSERT INTO records VALUES(?,?,?,?,?)", ("notifs", nid, uid, json.dumps(n, ensure_ascii=False), now()))
            sent += 1
    return sent


SEC_WARN_DAYS = 10   # تذكير انتهاء التنسيب قبل عشرة أيام (طلب سيف 2026-12-24)


def _notify_once(con, nid, uid, title, kind, ref, text):
    nid = nid[:80]
    if con.execute("SELECT 1 FROM records WHERE coll='notifs' AND id=?", (nid,)).fetchone():
        return 0
    n = {"id": nid, "uid": uid, "title": title[:140], "text": text[:300], "kind": kind, "ref": ref, "at": now(), "read": False}
    con.execute("INSERT INTO records VALUES(?,?,?,?,?)", ("notifs", nid, uid, json.dumps(n, ensure_ascii=False), now()))
    return 1


def due_reminders(con):
    """تذكيرات المواعيد (الهيكل التنظيمي الشهري، المواقف، الكتب الدورية) وانتهاء التنسيب.
    تصل موظف الذاتية ومدير الموارد البشرية قبل الموعد بعدد الأيام المحدد، ومرة ثانية يوم الموعد. المعرّف ثابت فلا تكرار."""
    td = date.today(); t0 = td.isoformat(); sent = 0
    staff = staff_with(con, "employees")
    dm = lambda x: "/".join(reversed(str(x)[:10].split("-")))
    left = lambda d: (date.fromisoformat(d) - td).days
    dn = lambda n: "يوم واحد" if n == 1 else "يومين" if n == 2 else f"{n} أيام" if 3 <= n <= 10 else f"{n} يوماً"
    when = lambda n: "اليوم" if n == 0 else "غداً" if n == 1 else f"بعد {dn(n)}" if n > 0 else f"فات موعده بـ{dn(-n)}"
    for r in con.execute("SELECT data FROM records WHERE coll='reminders'").fetchall():
        m = json.loads(r["data"])
        d = str(m.get("date") or "")[:10]
        if m.get("done") or len(d) != 10:
            continue
        try:
            n, b = left(d), int(m.get("before") or 0)
        except Exception:
            continue
        if n > b or n < -30:
            continue
        stage = "0" if n <= 0 else "b"
        for uid in staff:
            sent += _notify_once(con, f"rmd{stage}-{m.get('id')}-{d}-{uid}", uid, f"تذكير: {m.get('title') or 'موعد'} ({when(n)})", "remind", m.get("id"),
                                 f"الموعد {dm(d)}" + (f" · {m.get('note')}" if m.get("note") else ""))
    for r in con.execute("SELECT data FROM records WHERE coll='employees'").fetchall():
        e = json.loads(r["data"])
        d = str(e.get("secTo") or "")[:10]
        if e.get("secDir") not in ("out", "in") or len(d) != 10:
            continue
        try:
            n = left(d)
        except Exception:
            continue
        if n > SEC_WARN_DAYS or n < -30:
            continue
        stage = "0" if n <= 0 else "b"
        kind_s = "منسّب منّا إلى" if e.get("secDir") == "out" else "منسّب إلينا من"
        txt = f"{kind_s} {e.get('secEntity') or 'جهة أخرى'} · آخر يوم {dm(d)}"
        for uid in staff:
            sent += _notify_once(con, f"sec{stage}-{e.get('id')}-{d}-{uid}", uid, f"تذكير: ينتهي تنسيب {e.get('name') or ''} {when(n)}", "hr_employees", e.get("id"), txt)
        for uid in users_of_emp(con, e.get("id")):
            if uid not in staff:
                sent += _notify_once(con, f"sec{stage}-{e.get('id')}-{d}-{uid}", uid, f"تذكير: ينتهي تنسيبك {when(n)}", "mysec", e.get("id"), txt)
    return sent


LEAVE_ST = {"approved": "اعتُمدت إجازتك", "rejected": "رُفض طلب إجازتك", "cancelled": "أُلغيت إجازتك", "awaiting_report": "سُجّلت إجازتك المرضية (بانتظار التقرير)"}


def save_notify(con, u, coll, od, it):
    """إشعارات الحفظ العام: طلب إجازة جديد، تغيّر حالتها، استفسارات البصمة وأجوبتها."""
    me = u["id"]
    if coll == "leaves":
        lid, lt, en = it["id"], it.get("type"), emp_name(con, it.get("empId"))
        when = it.get("from") or ""
        if not od and it.get("status") in ("pending_paper", "open_hourly") and (u["role"] in SELF_ROLES or (it.get("empId") == u["emp_id"] and not it.get("byHR"))):
            sup = it.get("sup") or {}
            if sup.get("status") == "pending":
                to = users_of_emp(con, sup["empId"]) if sup.get("empId") else []
                notify(con, to or managers(con), f"طلب إجازة جديد بانتظار موافقتك: {en}", "sup", lid, when, lt, skip=me)
            else:
                notify(con, staff_with(con, "leaves"), f"طلب إجازة جديد: {en}", "hrleave", lid, when, lt, skip=me)
        elif not od and u["role"] in ("admin", "hr") and it.get("status") in ("pending_paper", "open_hourly") and it.get("empId") != u["emp_id"]:
            notify(con, users_of_emp(con, it.get("empId")), "سُجّلت لك إجازة بانتظار الاستمارة الموقّعة" if it["status"] == "pending_paper" else "سُجّل لك خروج زمني", "myleave", lid, when, lt, skip=me)
            sup = it.get("sup") or {}
            if sup.get("status") == "pending":   # طلب سجّله موظف الموارد البشرية نيابةً عن الموظف: يُشعَر المسؤول المباشر أيضاً (طلب سيف 2026-12-25)
                notify(con, users_of_emp(con, sup["empId"]) if sup.get("empId") else managers(con), f"طلب إجازة جديد بانتظار موافقتك: {en}", "sup", lid, when, lt, skip=me)
        elif od and it.get("status") != od.get("status"):
            if u["role"] in SELF_ROLES and it.get("status") == "cancelled":
                notify(con, staff_with(con, "leaves"), f"سحب {en} طلب إجازته", "hrleave", lid, when, lt, skip=me)
                sup = it.get("sup") or {}
                if sup.get("status") == "pending":
                    notify(con, users_of_emp(con, sup.get("empId")) if sup.get("empId") else managers(con), f"سحب {en} طلب إجازته", "sup", lid, when, lt, skip=me)
            elif it.get("status") in LEAVE_ST:
                notify(con, users_of_emp(con, it.get("empId")), LEAVE_ST[it["status"]], "myleave", lid, when, lt, skip=me)
        elif not od and u["role"] in ("admin", "hr") and it.get("status") in ("approved", "awaiting_report") and not it.get("fromInquiry"):
            notify(con, users_of_emp(con, it.get("empId")), "سُجّلت لك إجازة", "myleave", lid, when, lt, skip=me)
        if it.get("type") == "hourly" and it.get("hrsDay") and not (od or {}).get("hrsDay") and it.get("status") not in ("rejected", "cancelled"):
            h = it.get("hrsDay")
            notify(con, users_of_emp(con, it.get("empId")), f"اكتملت لديك 7 ساعات زمنية، فاستُقطع {'يوم' if h == 1 else f'{h} أيام'} من رصيد إجازتك", "myleave", lid, when, lt, skip=me)
            notify(con, staff_with(con, "leaves"), f"اكتملت 7 ساعات زمنية لـ {en}، فاستُقطع {'يوم' if h == 1 else f'{h} أيام'} من رصيده", "hrleave", lid, when, lt, skip=me)
    elif coll == "attendance":
        if it.get("status") == "غائب" and (od or {}).get("status") != "غائب":
            notify(con, users_of_emp(con, it.get("empId")), f"سُجّل عليك غياب يوم {'/'.join(reversed(str(it.get('date', '')).split('-')))}", "myinq", it["id"], "", skip=me)
        if it.get("hrsDay") and not (od or {}).get("hrsDay"):
            en, d = emp_name(con, it.get("empId")), '/'.join(reversed(str(it.get('date', '')).split('-')))
            notify(con, users_of_emp(con, it.get("empId")), f"اكتملت لديك 7 ساعات زمنية بساعة تأخر يوم {d}، فاستُقطع يوم من رصيد إجازتك", "myleave", "", it.get("date", ""), skip=me)
            notify(con, staff_with(con, "leaves"), f"اكتملت 7 ساعات زمنية لـ {en} بساعة تأخر يوم {d}، فاستُقطع يوم من رصيده", "hrleave", "", it.get("date", ""), skip=me)
        for f in ("inquiry", "inquiryIn"):
            a, b = (od or {}).get(f) or {}, it.get(f) or {}
            kind = "بصمة الانصراف" if f == "inquiry" else "التأخر صباحًا"
            if b.get("status") == "open" and a.get("status") != "open":
                notify(con, users_of_emp(con, it.get("empId")), f"استفسار عن {kind} بتاريخ {'/'.join(reversed(str(it.get('date', '')).split('-')))}", "myinq", it["id"], "يرجى الإجابة عنه من صفحة «دوامي»", skip=me)
            elif b.get("status") == "answered" and a.get("status") == "open":
                notify(con, staff_with(con, "attendance"), f"أجاب {emp_name(con, it.get('empId'))} عن استفسار {kind}", "hrinq", it["id"], it.get("date", ""), skip=me)
            elif b.get("decision") and b.get("decision") != a.get("decision"):
                notify(con, users_of_emp(con, it.get("empId")), f"صدر القرار في استفسار {kind} بتاريخ {'/'.join(reversed(str(it.get('date', '')).split('-')))}", "myinq", it["id"], "", skip=me)


# إشعارات التغيير: كل إضافة أو تعديل أو حذف يجريه موظف في الموارد البشرية يصل إشعاراً إلى الموظف المختص بالقسم
# (صاحب الصلاحية ومدير الموارد البشرية) عدا من أجراه، ويصل الموظفَ المعنيَّ ما يخصه (كتاب، علاوة، ترقية، تعديل ملفه).
CHG_COLL = {"employees": "بيانات الموظفين", "leaves": "الإجازات", "attendance": "الدوام", "promotions": "العلاوات والترقيات",
            "documents": "الكتب والأوامر", "exemptions": "السماح الخاص", "duties": "الواجبات الرسمية"}
CHG_FIELDS = {"name": "الاسم", "empNo": "الرقم الوظيفي", "jobTitle": "العنوان الوظيفي", "deptId": "الوحدة", "divId": "الشعبة", "category": "الفئة",
              "employmentType": "نوع التعيين", "status": "الحالة الوظيفية", "grade": "الدرجة", "stage": "المرحلة", "hireDate": "تاريخ التعيين",
              "lastAllowanceDate": "تاريخ آخر علاوة", "lastPromotionDate": "تاريخ آخر ترقية", "confirmDate": "التثبيت", "apptCert": "شهادة التعيين",
              "degree": "الشهادة", "marital": "الحالة الزوجية", "children": "عدد الأطفال", "alwMarital": "المخصصات الزوجية", "alwChildren": "مخصصات الأطفال",
              "deductions": "الاستقطاعات", "phone": "الهاتف", "address": "العنوان", "birthDate": "تاريخ الميلاد", "contractEnd": "انتهاء العقد",
              "openRegular": "الرصيد الافتتاحي", "openHours": "الساعات الزمنية السابقة", "balDate": "تاريخ الرصيد", "openSickFull": "رصيد المرضية", "openSickHalf": "رصيد المرضية النصف"}
CHG_SKIP = {"updatedAt", "createdAt", "createdBy", "history", "id"}


# الرقابة (لمدير الموارد البشرية): تُسجَّل العمليات التي تحتاج تدقيقاً في جدول audit بصيغة منظّمة
# action = "رقابة: <النوع>"، detail = JSON {e: معرّف الموظف، n: اسمه، t: الوصف، lt: نوع الإجازة}
OVS_EMP = ["grade", "stage", "hireDate", "lastAllowanceDate", "lastPromotionDate", "confirmDate", "employmentType", "status",
           "deductions", "alwMarital", "alwChildren", "openRegular", "openHours", "balDate", "openSickFull", "openSickHalf", "allowCarry"]
OVS_LBL = {"allowCarry": "المدة المدوّرة"}


def _ovs_v(x):
    if x in (None, ""):
        return "—"
    if isinstance(x, bool):
        return "نعم" if x else "لا"
    if isinstance(x, (dict, list)):
        return json.dumps(x, ensure_ascii=False)[:40]
    return str(x)[:40]


def ovs_audit(con, u, coll, od, it):
    uname = u["username"]
    rec = it or od or {}
    eid = rec.get("id") if coll == "employees" else rec.get("empId")
    en = (rec.get("name") if coll == "employees" else emp_name(con, eid)) or ""
    out = []
    if it is None:
        what = {"leaves": "إجازة", "attendance": "سجل دوام", "promotions": "علاوة / ترقية", "documents": "كتاب / أمر", "employees": "ملف موظف",
                "duties": "واجب رسمي", "exemptions": "سماح خاص"}.get(coll)
        if what:
            out.append(("حذف", f"{what}" + (f" {rec.get('kind') or rec.get('subtype') or ''}" if coll in ("promotions", "documents") else "")
                        + (f" بتاريخ {rec.get('date') or rec.get('from') or ''}" if (rec.get('date') or rec.get('from')) else "")))
    elif coll == "employees" and od:
        ch = [f"{OVS_LBL.get(k) or CHG_FIELDS.get(k, k)}: {_ovs_v(od.get(k))} ← {_ovs_v(it.get(k))}" for k in OVS_EMP if od.get(k) != it.get(k)]
        if ch:
            out.append(("تعديل حساس", "؛ ".join(ch)))
    elif coll == "leaves":
        span = f"{it.get('from') or ''}" + (f" إلى {it.get('to')}" if it.get("to") and it.get("to") != it.get("from") else "")
        if it.get("archived") and not (od or {}).get("archived"):
            out.append(("أرشفة إجازة", f"{span} ({it.get('days') or it.get('hours') or ''})"))
        if it.get("capOk") and not (od or {}).get("capOk"):
            out.append(("تجاوز الرصيد الشهري", f"{span} بطلب خطي"))
    elif coll == "attendance" and od and str(od.get("source") or "").startswith("بصمة"):
        ch = [f"{lb}: {_ovs_v(od.get(k))} ← {_ovs_v(it.get(k))}" for k, lb in (("in", "الحضور"), ("out", "الانصراف"), ("status", "الحالة")) if od.get(k) != it.get(k)]
        if ch:
            out.append(("تعديل بصمة", f"يوم {it.get('date') or ''}: " + "؛ ".join(ch)))
    for kind, txt in out:
        d = {"e": eid or "", "n": en, "t": txt}
        if coll == "leaves":
            d["lt"] = rec.get("type") or ""
        audit(con, uname, "رقابة: " + kind, json.dumps(d, ensure_ascii=False))


def weekly_digest(con):
    """خلاصة أسبوعية لمدير الموارد البشرية بالمتأخرات (مرة لكل أسبوع يبدأ بالأحد؛ المعرّف ثابت فلا تكرار)."""
    from datetime import timedelta
    td = date.today(); sun = td - timedelta(days=(td.weekday() + 1) % 7)
    admins = [r["id"] for r in con.execute("SELECT id FROM users WHERE role='admin' AND active=1")]
    if not admins:
        return 0
    t0, t3 = td.isoformat(), (td - timedelta(days=3)).isoformat()
    SL = dict(((_rec(con, "settings", "main") or {}).get("leave")) or {})
    sod = (td - timedelta(days=int(SL.get("sickFormOverdueDays") or 1))).isoformat()
    paper = op = sick = inq = 0
    for r in con.execute("SELECT data FROM records WHERE coll IN ('leaves')").fetchall():
        l = json.loads(r["data"]); st = l.get("status")
        if st == "pending_paper" and str(l.get("createdAt") or l.get("from") or "")[:10] <= t3:
            paper += 1
        elif st == "open_hourly" and (l.get("from") or "") < t0:
            op += 1
        elif st == "referred" and (l.get("from") or "") <= sod:
            sick += 1
    for r in con.execute("SELECT data FROM records WHERE coll='attendance'").fetchall():
        a = json.loads(r["data"])
        inq += sum(1 for k in ("inquiryIn", "inquiry") if (a.get(k) or {}).get("status") == "answered")
    parts = [x for x in (paper and f"{paper} استمارة معلّقة أكثر من 3 أيام", op and f"{op} خروج زمني لم يُقفل",
                         sick and f"{sick} حالة مرضية متأخرة", inq and f"{inq} استفسار بصمة بانتظار القرار") if x]
    text = ("، ".join(parts) + ". ") if parts else "لا متأخرات في الإجازات والبصمة. "
    text += "التفاصيل والعلاوات المتأخرة وأداء الموظفين في صفحة «الرقابة»."
    sent = 0
    for uid in admins:
        nid = f"wk-{sun.isoformat()}-{uid}"[:80]
        if con.execute("SELECT 1 FROM records WHERE coll='notifs' AND id=?", (nid,)).fetchone():
            continue
        n = {"id": nid, "uid": uid, "title": "الخلاصة الأسبوعية للرقابة", "text": text[:300], "kind": "oversight", "ref": "", "lt": "", "at": now(), "read": False}
        con.execute("INSERT INTO records VALUES(?,?,?,?,?)", ("notifs", nid, uid, json.dumps(n, ensure_ascii=False), now()))
        sent += 1
    return sent


def change_notify(con, u, coll, pairs):
    if u["role"] not in ("admin", "hr") or coll not in CHG_COLL or not pairs:
        return
    who, me = u["name"] or u["username"], u["id"]
    staff = [x for x in staff_with(con, COLL_PERM.get(coll, coll)) if x != me]
    kind = "hr_" + coll
    fmtd = lambda d: "/".join(reversed(str(d or "")[:10].split("-")))
    if len(pairs) > 1:   # حفظ جماعي (استيراد، كتاب شكر عام…): إشعار واحد للمختص
        notify(con, staff, f"{who}: حفظ جماعي في {CHG_COLL[coll]} ({len(pairs)} سجل)", kind, "", "", skip=me)
    for od, it in pairs:
        rec = it or od or {}
        eid = rec.get("id") if coll == "employees" else rec.get("empId")
        en = rec.get("name") if coll == "employees" else emp_name(con, eid)
        ref = eid if coll == "employees" else rec.get("id", "")
        if it is None:
            title = f"حذف {who} سجلاً من {CHG_COLL[coll]}: {en}"
            mine = {"documents": f"حُذف {rec.get('kind') or 'كتاب'} من سجلك", "promotions": f"حُذفت {rec.get('kind') or 'علاوة / ترقية'} من سجلك",
                    "leaves": "حُذفت إجازة من سجلك", "exemptions": "أُلغي سماح خاص مسجّل لك", "duties": "أُلغي واجب رسمي مسجّل لك"}.get(coll, "")
        elif coll == "employees":
            if not od:
                title, mine = f"أضاف {who} موظفاً جديداً: {en}", ""
            else:
                ch = [k for k in set(od) | set(it) if k not in CHG_SKIP and od.get(k) != it.get(k)]
                if not ch:
                    continue
                names = [CHG_FIELDS[k] for k in ch if k in CHG_FIELDS]
                title = f"عدّل {who} بيانات {en}" + (": " + "، ".join(names[:6]) + ("…" if len(names) > 6 else "") if names else "")
                sal = [k for k in ch if k in ("grade", "stage", "alwMarital", "alwChildren", "degree", "deductions", "allowCarry")]
                mine = ("تغيّر راتبك" if sal else "حُدّثت بيانات ملفك الوظيفي") + (": " + "، ".join(names[:6]) if names else "")
        elif coll == "documents":
            k = it.get("kind") or "كتاب"
            title = f"{'أضاف' if not od else 'عدّل'} {who} {k} لـ {en}" + (f" ({it.get('subtype')})" if it.get("subtype") else "")
            mine = f"صدر لك {k}" + (f": {it.get('subtype')}" if it.get("subtype") else "") + (f" بتاريخ {fmtd(it.get('date'))}" if it.get("date") else "") if not od else f"عُدّل {k} في سجلك"
        elif coll == "promotions":
            k = it.get("kind") or "علاوة / ترقية"
            title = f"سجّل {who} {k} لـ {en}"
            mine = f"سُجّلت لك {k}" + (f" إلى الدرجة {it.get('toGrade')} المرحلة {it.get('toStage')}" if it.get("toGrade") else "") if not od else f"عُدّلت {k} في سجلك"
        elif coll == "leaves":
            ln = LEAVE_N.get(it.get("type"), it.get("type") or ""); ln = ln[2:] if ln.startswith("ال") else ln
            if od and od.get("status") == it.get("status"):
                title = f"عدّل {who} إجازة {en} ({ln})"
            elif od:
                title = f"{who}: {LEAVE_ST.get(it.get('status'), 'تغيّرت حالة')} — إجازة {en} ({ln})".replace("إجازتك", "الإجازة").replace("طلب إجازتك", "الطلب")
            else:
                title = f"سجّل {who} إجازة {ln} لـ {en}"
            mine = f"عُدّلت إجازتك ({ln})" if od and od.get("status") == it.get("status") and any(od.get(k) != it.get(k) for k in ("type", "from", "to", "hours", "time")) else ""   # الحالة يُبلَّغ بها في save_notify
        else:
            title = f"{'أضاف' if not od else 'عدّل'} {who} {CHG_COLL[coll]} لـ {en}"
            mine = {"exemptions": f"{'سُجّل' if not od else 'عُدّل'} لك سماح خاص", "duties": f"{'سُجّل' if not od else 'عُدّل'} لك واجب رسمي"}.get(coll, "")
        if len(pairs) == 1:
            notify(con, staff, title, kind, ref, "", skip=me)
        if mine and eid:
            notify(con, users_of_emp(con, eid), mine, "myfile", ref, "", skip=me)


# ---------- العناوين الوظيفية حسب الدرجة (جدول شعبة الملاك + الوقائع العراقية 4888 — مطابق لـ titles.js) ----------
# ربط صارم (طلب سيف): الدرجة والعنوان الوظيفي متلازمان، والراتب يُحسب من الدرجة والمرحلة.
JOB_LADDERS = json.loads(r'''[{"n":"بورد/دكتوراه","s":[["طبيب استشاري",1],["صيدلي استشاري",1],["طبيب اسنان استشاري",1],["طبيب بيطري استشاري",1],["ممرض جامعي استشاري",1]]},{"n":"دبلوم عالي /ماجستير/دكتوراه","s":[["رئيس اطباء اختصاص",1],["طبيب اختصاص اقدم",2],["طبيب اختصاص",3],["طبيب اختصاص اول",4]]},{"n":"دبلوم عالي /ماجستير/دكتوراه","s":[["رئيس صيادلة اختصاص",1],["صيدلي اختصاص اقدم",2],["صيدلي اختصاص",3],["صيدلي اختصاص اول",4]]},{"n":"بكالوريوس صيدلة","s":[["رئيس صيادلة اقدم اول",1],["رئيس صيادلة اقدم",2],["رئيس صيادلة",3],["صيدلي اقدم",4],["صيدلي ممارس / عمومي / سريري / مختبرات",5],["صيدلي متدرب / تدرج / ممارس",6]]},{"n":"بكلوريوس طب اسنان","s":[["رئيس أطباء اسنان اقدم اول",1],["رئيس أطباء اسنان اقدم",2],["رئيس أطباء اسنان",3],["طبيب اسنان ممارس/طبيب اسنان أقدم",4],["طبيب اسنان عمومي",5],["طبيب اسنان متدرب /تدرج/ مقيم اقدم",6]]},{"n":"دباوم عالي/ ماجستير/ دكتوراه","s":[["رئيس أطباء اسنان اختصاص",1],["طبيب اسنان اختصاص اقدم",2],["طبيب اسنان اختصاص",3],["طبيب اسنان اختصاص اول",4]]},{"n":"بكلوريوس طب","s":[["رئيس اطباء ممارسين تخدير اقدم",1],["رئيس اطباء ممارسين تخدير",2],["طبيب ممارس تخدير اقدم",3],["طبيب ممارس تخدير",4]]},{"n":"ماجستير/ دكتوراه","s":[["طبيب بيطري اختصاص اقدم",2],["طبيب بيطري اختصاص",3]]},{"n":"بكالوريوس طب بيطري","s":[["رئيس اطباء بيطريين أقدم أول",1],["رئيس اطباء بيطريين اقدم",2],["رئيس اطباء بيطريين",3],["طبيب بيطري ممارس اقدم",4],["طبيب بيطري ممارس",5],["طبيب بيطري متدرب",6]]},{"n":"بكالوريوس طب","s":[["رئيس اطباء ممارسين طب عدلي اقدم",1],["رئيس اطباء ممارسين طب عدلي",2],["ممارس طب عدلي اقدم",3],["طبيب ممارس عدلي",4]]},{"n":"بكالويوس تقنات احيائية","s":[["رئيس تقني احيائي اقدم",1],["رئيس تقني احيائي",2],["معاون رئيس تقني احيائي",3],["تقني احيائي اقدم",4],["تقني احيائي اول",5],["تقني احيائي",6],["معاون تقني احيائي",7]]},{"n":"بكالوريوس تقنيات معلوماتية ونظم الحاسوب","s":[["رئيس تقني معلوماتية اقدم",1],["رئيس تقني معلوماتية",2],["معاون رئيس تقني معلوماتية",3],["تقني معلوماتية اقدم",4],["تقني معلوماتية اول",5],["تقني معلوماتية",6],["معاون تقني معلوماتية",7]]},{"n":"بكالوريوس علوم اغذية","s":[["رئيس منتج اغذية اقدم",1],["رئيس منتج اغذية",2],["معاون رئيس منتج اغذية",3],["منتج اغذية اقدم",4],["منتج اغذية اول",5],["منتج اغذية",6],["معاون منتج اغذية",7]]},{"n":"بكالوريوس /جنائية","s":[["رئيس ادلة جنائية اقدم",1],["رئيس ادلة جنائية",2],["رئيس ادلة جنائية ثالث",3],["رئيس ادلة جنائية رابع",4],["رئيس معاون ادلة جنائية",5],["محقق ادلة جنائية",6],["معاون محقق ادلة جنائية",7]]},{"n":"دبلوم تقني / قسم صناعة اسنان","s":[["رئيس مساعدي مختبر صناعة اسنان أقدم",2],["رئيس مساعد مختبر صناعة اسنان اقدم",2],["رئيس مساعدي مختبر صناعة اسنان أول",3],["رئيس مساعد مختبر صناعة اسنان اول",3],["رئيس مساعدي مختبر صناعة اسنان ثانٍ",4],["رئيس مساعد مختبر صناعة اسنان ثاني",4],["رئيس مساعدي مختبر صناعة اسنان",5],["رئيس مساعد مختبر صناعة اسنان",5],["معاون رئيس مساعدي مختبر صناعة اسنان",6],["معاون رئيس مساعد مختبر صناعة اسنان",6],["مساعد مختبر صناعة اسنان اقدم",7],["مساعد مختبر صناعة اسنان",8],["مساعد مختبر",8],["معاون مختبر صناعة اسنان",8]]},{"n":"بكالويوس علوم تحليلات","s":[["رئيس محللي مختبر اقدم",1],["رئيس محللي مختبر",2],["معاون رئيس محللي مختبر",3],["محلل مختبر اقدم",4],["محلل مختبر اول",5],["محلل مختبر",6],["معاون محلل مختبر",7]]},{"n":"بكالويوس تقنيات طبية","s":[["رئيس تقنيين طبيين اقدم اول",1],["رئيس تقنيين طبيين اقدم",2],["رئيس تقنيين طبيين",3],["معاون رئيس تقنيين طبيين",4],["تقني طبي اقدم",5],["تقني طبي",6],["تقني طبي متدرب",7]]},{"n":"بكالويوس هندسة طب حياتي","s":[["رئيس مهندسين طب حياتي اقدم اول",1],["رئيس مهندسين طب حياتي اقدم",2],["رئيس مهندسين طب حياتي",3],["معاون رئيس مهندسين طب حياتي",4],["مهندس طب حياتي اقدم",5],["مهندس طب حياتي",6]]},{"n":"بكالويوس قانون","s":[["مستشار قانوني",1],["مستشار قانوني مساعد",2],["مشاور قانوني اقدم",3],["مشاور قانوني",4],["مشاور قانوني مساعد",5],["قانوني",6],["معاون قانوني",7]]},{"n":"دبلوم /بكالويوس ادارة","s":[["مدير اقدم اول",1],["مدير اقدم",2],["مدير",3],["معاون مدير",4],["رئيس ملاحظين",5],["ملاحظ",6],["معاون ملاحظ",7],["كاتب",8]]},{"n":"بكالويوس هندسة","s":[["رئيس مهندسين اقدم اول",1],["رئيس مهندسين اقدم",2],["رئيس مهندسين",3],["معاون رئيس مهندسين",4],["مهندس اقدم",5],["مهندس",6],["معاون مهندس",7]]},{"n":"اعدادية تمريض","s":[["رئيس ممرضين ماهرين أقدم أول",3],["رئيس ممرضين ماهرين أقدم",4],["رئيس ممرض او ممرضة ماهرة اقدم",4],["رئيس ممرضين ماهرين",5],["رئيس ممرض او ممرضة ماهرة",5],["معاون رئيس ممرضين ماهرين",6],["معاون رئيس ممرض او ممرضة ماهرة",6],["ممرض ماهر أقدم",7],["ممرض او ممرضة ماهرة اقدم",7],["ممرض ماهر",8],["ممرض او ممرضة ماهرة",8]]},{"n":"دبلوم تقني / ادلة جنائية","s":[["رئيس ادلة جنائية",2],["رئيس معاون ادلة جنائية اولى",3],["رئيس معاونين ادلة جنائية ثاني",4],["رئيس معاون ادلة جنائية",5],["معاون رئيس معاونين ادلة جنائية",6],["معاون ادلة جنائية",7],["معاون ادلة جنائية متدرب",8]]},{"n":"دبلوم تقني/ تحليلات","s":[["رئيس مساعد مختبر اقدم اول",2],["رئيس مساعد مختبر اقدم ثاني",3],["رئيس مساعد مختبر اقدم",4],["رئيس معاون مختبر",5],["معاون رئيس معاون مختبر",6],["معاون مختبر اقدم",7],["معاون مختبر متدرب",8]]},{"n":"دبلوم تقني","s":[["رئيس معاون طبي (صحة مجتمع) اقدم",2],["رئيس معاون طبي (صحة مجتمع) اول",3],["رئيس معاون طبي (صحة مجتمع) ثاني",4],["رئيس معاون طبي (صحة مجتمع)",5],["معاون رئيس معاون طبي (صحة مجتمع)",6],["معاون طبي (صحة مجتمع) اقدم",7],["معاون طبي (صحة مجتمع )",8]]},{"n":"دبلوم تقني/ صيدلية","s":[["رئيس معاون صيدلي اقدم",2],["رئيس معاون صيدلي اول",3],["رئيس معاون صيدلي ثاني",4],["رئيس معاوني صيدلي",5],["رئيس صيدلي",5],["معاون رئيس صيدلي",6],["معاون صيدلي اقدم",7],["معاون صيدلي",8]]},{"n":"دبلوم تقني/ علاج طبيعي","s":[["رئيس معالج طبيعي اقدم",2],["رئيس معالج طبيعي اول",3],["رئيس معالج طبيعي ثاني",4],["رئيس معالجيين طبيعيين اقدم",5],["رئيس معالجين طبيعيين",6],["معاون معالجين طبيعيين",7],["معالج طبيعي",8]]},{"n":"دبلوم تقني/ تصوير شعاعي","s":[["رئيس مصور شعاعي اقدم ثاني",2],["رئيس مصور شعاعي اقدم ثالث",3],["رئيس مصور شعاعي اقدم رابع",4],["رئيس مصوريين شعاعيين اقدم",5],["رئيس مصورين شعاعيين",6],["معاون رئيس مصوريين شعاعيين",7],["مصور شعاعي",8]]},{"n":"دبلوم تقني طبي","s":[["رئيس تقنيين اجهزة طبية اقدم",2],["رئيس تقنيين اجهزة طبية اول",3],["معاون رئيس تقنيين اجهزة طبية",4],["رئيس تقني اجهزة طبية",5],["معاون رئيس تقني اجهزة طبية",6],["معاون تقني اجهزة طبية اقدم",7],["تقني اجهزة طبية",8]]},{"n":"دبلوم تقني","s":[["رئيس معاونين طبيين اقدم",2],["رئيس معاونين طبيين اول",3],["رئيس معاونين طبيين",4],["رئيس معاون طبي",5],["معاون رئيس معاون طبي",6],["معاون طبي اقدم",7],["معاون طبي متدرب",8]]},{"n":"دبلوم تمريض / اعدادية","s":[["رئيس قابلات ماهرات اقدم اول",2],["رئيسة قابلات ماهرات قدمى أولى",3],["رئيس قابلات ماهرات اقدم ثاني",3],["رئيس قابلات ماهرات اقدم",4],["رئيسة قابلات ماهرات",5],["معاون رئيس قابلات ماهرات",6],["قابلة ماهرة قدمى",7],["قابلة ماهرة",8]]},{"n":"دبلوم تقني/تمريض/ اسعافات","s":[["رئيس مسعفين اقدم",2],["رئيس مسعفين اول",3],["رئيس مسعفين ثاني",4],["رئيس مسعفين",5],["معاون رئيس مسعفين",6],["مسعف",7],["مسعف متدرب",8]]},{"n":"دبلوم تقني/ تخدير","s":[["رئيس مساعد مخدر اقدم",2],["رئيس مساعد مخدر اول",3],["رئيس مساعد مخدر ثاني",4],["رئيس مساعد مخدر",5],["معاون رئيس مساعد مخدر",6],["مساعد مخدر",7],["مساعد مخدر متدرب",8]]},{"n":"دبلوم تقني/فاحص بصر","s":[["رئيس فاحص بصر اقدم",2],["رئيس فاحص بصر اول",3],["رئيس فاحص بصر ثاني",4],["رئيس فاحص بصر",5],["معاون رئيس فاحص بصر",6],["فاحص بصر",7],["فاحص بصر متدرب",8]]},{"n":"دبلوم تقني/تمريض","s":[["رئيس ممرضين فنيين أقدم أول",2],["رئيس ممرضين فني اقدم",2],["رئيس ممرضين فنيين أقدم ثانٍ",3],["رئيس ممرض فني",3],["رئيس ممرضين فنيين أول",4],["رئيس ممرض او ممرضة فني اقدم",4],["رئيس ممرضين فنيين",5],["رئيس ممرض او ممرضة فنية",5],["معاون رئيس ممرضين فنيين",6],["معاون رئيس ممرض او ممرضة فنية",6],["ممرض فني اقدم",7],["ممرض فني",8],["ممرضة فنية",8]]},{"n":"دبلوم تقني","s":[["رئيس معاون وقائي اقدم اول",2],["رئيس معاون وقائي اقدم ثاني",3],["رئيس معاون وقائي اقدم",4],["رئيس معاون وقائي",5],["معاون رئيس معاون وقائي",6],["معاون وقائي اقدم",7],["معاون وقائي متدرب",8]]},{"n":"دبلوم تقني / اطراف ومساند","s":[["رئيس معاون طبي اطراف ومساند اقدم",2],["رئيس معاون طبي اطراف ومساند اول",3],["رئيس معاون طبي اطراف ومساند ثاني",4],["رئيس معاون طبي اطراف ومساند",5],["معاون رئيس معاون طبي اطراف ومساند",6],["معاون طبي اطراف ومساند اقدم",7],["معاون طبي اطراف ومساند متدرب",8]]},{"n":"دبلوم ادارة صحية","s":[["اداري صحي اقدم",2],["رئيس اداري صحي اول",3],["رئيس اداري صحي ثاني",4],["رئيس اداري صحي",5],["معاون رئيس اداري صحي",6],["اداري صحي",7],["اداري صحي متدرب",8]]},{"n":"دبلوم تقني/ ذوي احتياجات الخاصة","s":[["رئيس معاون ذوي احتياجات خاصة اقدم",2],["رئيس معاون ذوي احتياجات خاصة اول",3],["رئيس معاون ذوي احتياجات خاصة ثاني",4],["رئيس معاون ذوي احتياجات خاصة",5],["معاون رئيس معاون ذوي احتياجات خاصة",6],["معاون طبي ذوي الاحتياجات الخاصة اقدم",7],["معاون طبي ذوي الاحتياجات الخاصة متدرب",8]]},{"n":"دبلوم تقني /وقائي اسنان","s":[["رئيس معاون وقائي اسنان اقدم",2],["رئيس معاون وقائي اسنان اول",3],["رئيس معاون وقائي اسنان ثاني",4],["رئيس معاون وقائي اسنان",5],["معاون رئيس وقائي اسنان",6],["معاون وقائي اسنان اقدم",7],["معاون وقائي اسنان متدرب",8]]},{"n":"ماجستير ودكتوراه","s":[["رئيس ممرضين جامعيين اختصاص",1],["ممرض جامعي اختصاص اقدم",2],["ممرض جامعي اختصاص",3],["ممرض جامعي اختصاص اول",4],["ممرض جامعي اختصاص ثانٍ",5],["ممرض جامعي اختصاص ثالث",6]]},{"n":"بكالويوس تمريض(يتطلب تعديل)","s":[["رئيس ممرضين جامعيين أقدم أول",1],["رئيس ممرض اقدم اول",1],["رئيس ممرض وممرضة جامعي اقدم",2],["رئيس ممرضين وممرضات جامعيات",3],["معاون رئيس ممرض وممرضة جامعية",4],["ممرض او ممرضة جامعية اقدم",5],["ممرض وممرضة جامعية",6],["ممرض وممرضة جامعية متدربة",7]]},{"n":"مدارس تمريض(ملغية)","s":[["رئيس ممرض او رئيسة ممرضات اقدم",4],["رئيس ممرض او ممرضة",5],["معاون رئيس ممرضين او رئيسة ممرضات",6],["ممرض او ممرضة اقدم",7],["ممرض او ممرضة",8]]},{"n":"بكالوريوس طب","s":[["رئيس أطباء عموميين اقدم اول",1],["رئيس اطباء عموميين اقدم",2],["رئيس اطباء عموميين",3],["طبيب عمومي اقدم",4],["طبيب عمومي",5],["طبيب مقيم دوري/ تدرج",6]]},{"n":"بكالوريوس طب","s":[["رئيس اطباء ممارسين بفرع اقدم اول",1],["رئيس اطباء ممارسين بفرع اقدم",2],["رئيس اطباء ممارسين بفرع",3],["طبيب ممارس بفرع",4],["طبيب مقيم اقدم /طبيب ممارس اول",5],["طبيب مقيم دوري/ طبيب تدرج/ طبيب ممارس",6]]},{"n":"بكالوريوس علوم تطبيقي","s":[["رئيس كيميائيين تطبيقيين اقدم",1],["رئيس كيميائيين تطبيقيين",2],["معاون رئيس كيميائيي تطبيقيي",3],["كيميائي تطبيقي اقدم",4],["كيميائي تطبيقي اول",5],["كيميائي تطبيقي",6],["معاون كيميائي تطبيقي",7]]},{"n":"بكالوريوس علوم بيئة","s":[["رئيس صحة بيئة اقدم",1],["رئيس صحة بيئة",2],["معاون رئيس صحة بيئة",3],["باحث صحة بيئة اقدم",4],["باحث صحة بيئة اول",5],["باحث صحة بيئة",6],["معاون باحث صحة بيئة",7]]},{"n":"بكالوريوس فنون جميلة/ قسم تصميم","s":[["رئيس مصممين اقدم اول",1],["رئيس مصممين اقدم",2],["رئيس مصممين",3],["معاون رئيس مصممين",4],["مصمم اقدم",5],["مصمم",6],["معاون مصمم",7]]},{"n":"بكالوريوس اعلام","s":[["مدير اعلامي اقدم اول",1],["مدير اعلامي اقدم",2],["مدير اعلامي",3],["معاون مدير اعلامي",4],["رئيس ملاحضين اعلامي",5],["ملاحظ اعلامي",6],["معاون ملاحظ اعلامي",7]]},{"n":"بكالوريوس علوم سياسية","s":[["مستشار سياسي اقدم",1],["مستشار سياسي",2],["مشاور سياسي اقدم",3],["مشاور سياسي",4],["مساعد مشاور سياسي",5],["باحث سياسي",6],["مساعد باحث سياسي",7]]},{"n":"بكالوريوس هندسة زراعة","s":[["رئيس مهندسين زراعيين اقدم اول",1],["رئيس مهندسين زراعيين اقدم",2],["رئيس مهندسين زراعيين",3],["معتون رئيس مهندسين زراعين",4],["مهندس زراعي اقدم",5],["مهنس زراعي",6],["معاون منهدس زراعي",7]]},{"n":"بكالوريوس سياحة وفندقة","s":[["رئيس مشرفين سياحيين اقدم اول",1],["رئيس مشرفين سياحيين اقدم",2],["رئيس مشرفين سياحيين",3],["معاون رئيس مشرفيين سياحين",4],["مشرف سياحي اقدم",5],["مشرف سياحي",6],["معاون مشرف سياحي",7]]},{"n":"بكالوريوس هندسة تقنية","s":[["رئيس مهندسين تقنين اقدم اول",1],["رئيس مهندسين تقنيين اقدم",2],["رئيس مهندسين تقنين",3],["معاون رئيس مهندسين تقنين",4],["مهندس تقني اقدم",5],["مهندس تقني",6],["معاون مهندس تقني",7]]},{"n":"بكالوريوس اداب","s":[["رئيس مترجمين اقدم اول",1],["رئيس مترجمين اقدم",2],["رئيس مترجمين",3],["معاون رئيس مترجمين",4],["مترجم اقدم",5],["مترجم",6],["معاون مترجم",7]]},{"n":"دبلوم / بكالوريوس / ادارة/ قسم احصاء","s":[["رئيس احصائيين اقدم اول",1],["رئيس احصائيين اقدم",2],["رئيس احصائيين",3],["معاون رئيس احصائيين",4],["احصائي اقدم",5],["احصائي",6],["معاون احصائي",7],["معاون احصائي متدرب",8]]},{"n":"بكالوريوس اداب","s":[["رئيس ابحاث اقدم اول",1],["رئيس ابحاث اقدم",2],["رئيس ابحاث",3],["معاون رئيس ابحاث",4],["باحث اقدم",5],["باحث",6],["معاون باحث",7]]},{"n":"بكالوريوس علوم حاسبات","s":[["رئيس مبرمجين اقدم اول",1],["رئيس مبرمجين اقدم",2],["رئيس مبرمجين",3],["معاون رئيس مبرمجين",4],["مبرمج اقدم",5],["مبرمج",6],["معاون مبرمج",7]]},{"n":"بكالوريوس تقنيات نظم والمعلومات","s":[["رئيس نظم معلومات اقدم اول",1],["رئيس اختصاصي نظم ومعلومات اقدم",2],["رئيس اختصاصي نظم ومعلومات",3],["معاون رئيس اختصاصي نظم ومعلومات",4],["اختصاص نظم ومعلومات اقدم",5],["اختصاص نظم ومعلومات",6],["معاون اختصاص نظم ومعلومات",7]]},{"n":"دبلوم /بكالوريوس/ ادارة/ قسم محاسبة","s":[["مدير حسابات اقدم اول",1],["مدير حسابات اقدم",2],["مدير حسابات",3],["معاون مدير حسابات",4],["محاسب اقدم",5],["محاسب",6],["معاون محاسب",7],["كاتب حسابات",8]]},{"n":"دبلوم /بكالوريوس/ ادارة/ قسم محاسبة","s":[["مدير تدقيق اقدم اول",1],["مدير تدقيق اقدم",2],["مدير تدقيق",3],["معاون مدير تدقيق",4],["مدقق اقدم",5],["معاون مدقق",6],["كاتب مدقق",7]]},{"n":"بكالوريوس علوم كيمياء","s":[["رئيس كيمياويين اقدم اول",1],["رئيس كيمياوي اقدم",2],["رئيس كيمياويين",3],["معاون رئيس كيمياويين",4],["كيمياوي اقدم",5],["كيمياوي",6],["معاون كيمياوي",7],["معاون كيمياوي متدرب",8]]},{"n":"بكالوريوس علوم فيزياء","s":[["رئيس فيزياويين اقدم اول",1],["رئيس فيزياوي اقدم",2],["رئيس فيزياوي",3],["معاون رئيس فيزياويين",4],["فيزياوي اقدم",5],["فيزياوي",6],["معاون فيزياوي",7]]},{"n":"بكالوريوس علوم بايولوجي","s":[["رئيس بايلوجيين اقدم اول",1],["رئيس بايلوجي اقدم",2],["رئيس بايلوجي",3],["معاون رئيس بايلوجي",4],["بايلوجي اقدم",5],["بايلوجي",6],["معاون بايلوجي",7]]},{"n":"بكالوريوس علوم بايولوجي مع دورة تدربية لمدة سنة (مختبرات)","s":[["رئيس بكتروجولي اقدم اول",1],["رئيس بكترولوجي اقدم",2],["رئيس بكترولوجي",3],["معاون رئيس بكترولوجي",4],["بكترولوجي اقدم",5],["بكترولوجي",6],["معاون بكترولوجي",7]]},{"n":"بكالوريوس اعلام","s":[["رئيس مصورين اقدم اول",1],["رئيس مصورين اقدم",2],["رئيس مصورين",3],["معاون رئيس مصورين",4],["مصور اقدم",5],["مصور",6],["معاون مصور",7]]},{"n":"بكالوريوس اداب/ لغة عربية","s":[["رئيس مصححين اقدم اول",1],["رئيس مصححين اقدم",2],["رئيس مصححين",3],["معاون رئيس مصححين",4],["مصحح اقدم",5],["مصحح",6],["معاون مصحح",7]]},{"n":"بكالوريوس اداب/ علم اجتماع","s":[["باحث اجتماعي اقدم اول",1],["باحث اجتماعي اقدم",2],["باحث اجتماعي اول",3],["باحث اجتماعي ثان",4],["باحث اجتماعي ثالث",5],["باحث اجتماعي رابع",6],["باحث اجتماعي خامس",7]]},{"n":"بكالوريوس تكنولوجيا معلومات","s":[["رئيس محللين انظمة اقدم اول",1],["رئيس محللين انظمة اقدم",2],["رئيس محللي انظمة",3],["معاون رئيس محللي انظمة",4],["محلل انظمة اقدم",5],["محلل انظمة",6],["معاون محلل انظمة",7]]},{"n":"دبلوم وبكالويوس ادارة /مخازن","s":[["مدير مخازن اقدم اول",1],["مدير مخازن اقدم",2],["مدير مخازن",3],["معاون مدير مخازن",4],["امين مخزن اقدم",5],["امين مخزن",6],["معاون امين مخزن",7]]},{"n":"(اعدادية / صناعة) دبلوم/ فني بكلوريوس ادارة","s":[["مدير فني اقدم اول",1],["مدير فني اقدم",2],["مدير فني",3],["معاون مدير فني",4],["رئيس ملاحظيين فني",5],["ملاحظ فني",6],["معاون ملاحظ فني",7],["فني",8]]},{"n":"","s":[["مفتش اول اقدم",1],["مفتش اول اقدم",2],["مفتش ثان",3],["مفتش ثالث",4],["مفتش رابع",5],["مفتش خامس",6],["معاون مفتش",7]]},{"n":"بكلوريوس هندسة اطراف ومساند","s":[["رئيس مهندسين اطراف ومساند اقدم اول",1],["رئيس مهندسين اطراف ومساند اقدم",2],["رئيس مهندسين اطراف ومساند",3],["معاون رئيس مهندسين اطراف ومساند",4],["مهندس اطراف ومساند اقدم",5],["مهندس اطراف ومساند",6],["معاون مهندس اطراف ومساند",7]]},{"n":"بكلوريوس ادارة جودة","s":[["خبير جودة",1],["رئيس اختصاصي جودة اقدم",2],["رئيس اختصاصي جودة",3],["معاون رئيس اختصاصي جودة",4],["اختصاصي جودة اقدم",5],["اختصاصي جودة",6],["معاون اختصاصي جودة",7]]},{"n":"بكلوريوس هندسة ليزر تطبيقي","s":[["رئيس ليزر تطبيقي اقدم اول",1],["رئيس ليزر تطبيقي اقدم",2],["رئيس ليزر تطبيقي",3],["معاون رئيس ليزر تطبيقي",4],["ليزر تطبيقي اقدم",5],["ليزر تطبيقي",6],["معاون ليزر تطبيقي",7]]},{"n":"دبلوم/حاسبات","s":[["رئيس مشرف بيانات اقدم اول",2],["رئيس مشرف بيانات اقدم ثاني",3],["رئيس مشرف بيانات",4],["مشرف بيانات",5],["مشرف بيانات اقدم",6],["معاون مشرف بيانات",7],["مسجل بيانات",8]]},{"n":"دبلوم","s":[["رئيس مشغلي حاسبة أول",2],["رئيس مشغلي حاسبة ثانٍ",3],["رئيس مشغلي حاسبة ثالث",4],["رئيس مشغلي حاسبة",5],["مشغل حاسبة أقدم",6],["مشغل حاسبة",7],["مراجع بيانات",8]]},{"n":"دبلوم / اعدادية زراعة","s":[["رئيس مرشدين زراعيين اقدم اول",2],["رئيس مرشدين زراعيين اقدم",3],["رئيس مرشدين زراعيين",4],["معاون رئيس مرشدين زراعيين",5],["مرشد زراعي اول",6],["مرشد زراعي اول",7],["مراقب زراعي",8]]},{"n":"دبلوم فني/ مساحة","s":[["رئيس مساحين اقدم اول",2],["رئيس مساحين اقدم",3],["رئيس مساحين",4],["معاون رئيس مساحين",5],["مساح اقدم",6],["مساح",7],["معاون مساح",8]]},{"n":"دبلوم تقني/طبي","s":[["رئيس معاون طبي غذائي اقدم",2],["رئيس معاون طبي غذائي اول",3],["رئيس معاون طبي غذائي ثاني",4],["رئيس معاون طبي غذائي",5],["معاون رئيس طبي غذائي",6],["معاون طبي غذائي اقدم",7],["معاون طبي غذائي متدرب",8]]},{"n":"بكالوريويس هندسة اجهزة طبية","s":[["رئيس مهندسين تقنيين / اجهزة طبية",1],["رئيس مهندسين تقنيين اقدم/ اجهزة طبية",2],["رئيس مهندسين تقنيين/ اجهزة طبية",3],["معاون رئيس مهندسين تقنيين/ اجهزة طبية",4],["مهندس تقني اقدم / اجهزة طبية",5],["مهندس تقني / اجهزة طبية",6],["معاون مهندس تقني/ اجهزة طبية",7]]},{"n":"بكالوريوس ادارة مكتبات","s":[["رئيس امناء مكتبة اقدم اول",1],["رئيس امناء مكتبة اقدم",2],["رئيس امناء مكتبة",3],["معاون رئيس امناء مكتبة",4],["امين مكتبة اقدم",5],["امين مكتبة",6],["معاون امين مكتبة",7]]},{"n":"اعدادية تمريض(دورة تدربية /ملغية)","s":[["رئيس مضمدين اقدم",5],["رئيس مضمدين",6],["معاون رئيس مضمدين",7],["مضمد اقدم",8],["مضمد",9],["معاون مضمد",10]]},{"n":"يقرأويكتب","s":[["رئيس حرفيين اقدم اول",4],["رئيس حرفيين اقدم",5],["رئيس حرفيين",6],["معاون رئيس حرفيين",7],["حرفي اقدم",8],["حرفي اول",9],["حرفي",10]]},{"n":"متوسطة","s":[["رئيس كتاب طابعة أقدم أول",3],["رئيس كتاب طابعة اقدم",4],["رئيس كتاب طابعة",5],["معاون رئيس كتاب طابعة",6],["كاتب طابعة اقدم",7],["كاتب طابعة اول",8],["كاتب طابعة ثان",9],["كاتب طابعة ثالث",10]]},{"n":"ابتدائية / متوسطة","s":[["رئيس سواق اقدم اول",4],["رئيس سواق اقدم",5],["رئيس سواق",6],["معاون رئيس سواق",7],["سائق اقدم",8],["سائق اول",9],["سائق ثان",10]]},{"n":"بدون مؤهل","s":[["رئيس موظف خدمات اقدم اول",4],["رئيس موظف خدمات اقدم",5],["رئيس موظف خدمات",6],["معاون رئيس موظف خدمات",7],["موظف خدمة اقدم",8],["مزظف خدمة اول",9],["موظف خدمات",10]]},{"n":"يقرأ ويكتب","s":[["رئيس مامور بدالة اقدم اول",4],["رئيس مامور بدالة اقدم",5],["مامور بدالة اول",6],["مامور بدالة ثاني",7],["مامور بدالة",8],["معاون مامور بدالة",9],["مشغل بدالة",10]]},{"n":"متوسطة","s":[["رئيس أمناء صناديق أقدم",4],["رئيس امناء صناديق",5],["معاون رئيس امناء صناديق",6],["امين صندوق اقدم",7],["امين صندوق",8],["امين صندوق اقدم",8],["معاون امين صندوق",9]]},{"n":"بدون مؤهل","s":[["رئيس حراس أقدم أول",4],["رئيس حراس اقدم",5],["رئيس حراس اقدم",6],["معاون رئيس حراس",7],["حارس اقدم",8],["حارس اول",9],["حرس ثاني",10]]},{"n":"بكالوريوس ادارة اعمال/ محاسبة","s":[["مدير تدقيق حسابات اقدم",2],["مدير تدقيق حسابات",3],["معاون مدير تدقيق حسابات",4],["مدقق حاسبات اقدم",5],["مدقق حاسبات",6],["معاون مدقق حاسبات",7]]},{"n":"بكالوريوس تربية","s":[["مدرس اقدم اول",1],["مدرس اقدم ثاني",2],["مدرس اقدم",3],["مدرس اول",4],["مدرس ثان",5],["مدرس ثالث",6],["مدرس رابع",7]]},{"n":"معهد فنون جميلة","s":[["رئيس رسامين اقدم اول",2],["رئيس رسامين اقدم",3],["رئيس رسامين",4],["معاون رئيس رسامين",5],["رسام اقدم",6],["رسام اقدم",7],["معاون رسامين",8]]},{"n":"دبلوم فني/ رسم هندسي","s":[["رئيس رسامين هندسي اقدم اول",2],["رئيس رسامين هندسي اقدم",3],["رئيس رسامين هندسي",4],["معاون رئيس رسامين هندسي",5],["رسام هندسي اقدم",6],["رسام هندسي",7],["معاون رسام هندسي",8]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["رئيس باحثين نفسيين سريريين أقدم",1],["رئيس باحثين نفسيين سريريين",2],["معاون رئيس باحثين نفسيين سريريين",3],["باحث نفسي سريري أقدم",4],["باحث نفسي سريري أول",5],["باحث نفسي سريري",6],["معاون باحثين نفسيين سريريين",7]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["رئيس معالجين نفسيين أقدم",1],["رئيس معالجين نفسيين",2],["معاون رئيس معالجين نفسيين",3],["معالج نفسي أقدم",4],["معالج نفسي أول",5],["معالج نفسي",6]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["رئيس باحثين نفسيين أقدم أول",1],["رئيس باحثين نفسيين أقدم",2],["رئيس باحثين نفسيين",3],["معاون رئيس باحثين نفسيين",4],["باحث نفسي أقدم",5],["باحث نفسي",6],["معاون باحث نفسي",7]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["رئيس صيادلة سريريين أقدم أول",1],["رئيس صيادلة سريريين أقدم",2],["رئيس صيادلة سريريين",3],["صيدلي سريري أقدم",4],["صيدلي سريري",5],["صيدلي سريري متدرب",6]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["رئيس تقنيين طبيين اختصاص",1],["تقني طبي اختصاص أقدم",2],["تقني طبي اختصاص",3],["تقني طبي اختصاص أول",4]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["رئيس مأمورين أقدم أول",1],["رئيس مأمورين أقدم",2],["مأمور قسم رابع",8]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["رئيس بكتريولوجيين اختصاص",1],["بكتريولوجي اختصاص أقدم",2],["بكتريولوجي اختصاص",3],["بكتريولوجي اختصاص أول",4]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["رئيس بايولوجيين اختصاص",1],["بايولوجي اختصاص أقدم",2],["بايولوجي اختصاص",3],["بايولوجي اختصاص أول",4]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["رئيس كيمياويين اختصاص",1],["كيمياوي اختصاص أقدم",2],["كيمياوي اختصاص",3],["كيمياوي اختصاص أول",4]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["رئيسة قابلات جامعيات قدمى أولى",1],["رئيسة قابلات جامعيات قدمى",2],["رئيسة قابلات جامعيات",3],["معاونة رئيسة قابلات جامعيات",4],["قابلة جامعية قدمى",5],["قابلة جامعية",6],["قابلة جامعية متدربة",7]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["رئيسة قابلات فنيات قدمى",2],["رئيسة قابلات فنيات",3],["معاونة رئيسة قابلات فنيات قدمى",4],["معاونة رئيسة قابلات فنيات",5],["قابلة فنية قدمى",6],["قابلة فنية",7],["قابلة فنية متدربة",8]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["رئيس معالجين شعاعيين أقدم",2],["رئيس معالجين شعاعيين أول",3],["رئيس معالجين شعاعيين ثانٍ",4],["رئيس معالج شعاعي ثالث",5],["رئيس معالجين شعاعيين",6],["معالج شعاعي",8]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["رئيس معاونين أدلة جنائية أقدم",2],["رئيس معاونين أدلة جنائية أولى",3],["رئيس معاونين أدلة جنائية ثانٍ",4],["رئيس معاونين أدلة جنائية",5],["معاون رئيس معاونين أدلة جنائية",6],["معاون أدلة جنائية",7],["معاون أدلة جنائية متدرب",8]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["خادم ومؤذن أقدم ثالث",3],["خادم ومؤذن أقدم رابع",4],["خادم ومؤذن أقدم",5]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["خادم أقدم ثالث",3],["خادم أقدم رابع",4],["خادم أقدم",5]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["قارئ ومؤذن أقدم ثالث",3],["قارئ ومؤذن أقدم رابع",4],["قارئ ومؤذن أقدم",5]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["مؤذن أقدم ثالث",3],["مؤذن أقدم رابع",4],["مؤذن أقدم",5]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["مراقب أقدم ثالث",3],["مراقب أقدم رابع",4]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["معلم جامعي ثالث",6],["معلم جامعي رابع",7]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["مرشد اجتماعي ثانٍ",7],["معاون مرشد اجتماعي",8]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["إمام متدرج",7],["إمام مبتدئ",8]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["معاون قضائي أقدم أول",1]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["مساعد مختبر تحليلات مرضية أقدم",2]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["حارس إصلاحية أقدم أول",4]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["صيدلي مقيم أقدم",6]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["مرشد",7]]},{"n":"الوقائع العراقية 4888 (2026/11/16)","s":[["معلم رابع",7]]}]''')


def jt_norm(s):
    s = re.sub(r"[\u0640\u064B-\u0652]", "", str(s or ""))
    for a, b in (("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ة", "ه"), ("ى", "ي"), ("ئ", "ي"), ("ؤ", "و"), ("ء", "")):
        s = s.replace(a, b)
    return re.sub(r"\s+", " ", re.sub(r"\s*/\s*", "/", s)).strip()


JT_INDEX = {}
for _li, _L in enumerate(JOB_LADDERS):
    for _t, _g in _L["s"]:
        for _x in [_t] + _t.split("/"):
            _k = jt_norm(_x)
            if len(_k) > 2:
                JT_INDEX.setdefault(_k, []).append((_li, _g))


def jt_ladder(title, grade):
    hits = JT_INDEX.get(jt_norm(title))
    if not hits:
        return None, None
    try:
        g = int(float(grade or 0))
    except (TypeError, ValueError):
        g = 0
    li, tg = next((h for h in hits if h[1] == g), hits[0])
    return JOB_LADDERS[li], tg


def jt_bind(od, it):
    """يفرض تلازم الدرجة والعنوان: تغيّر الدرجة يغيّر العنوان، وتغيّر العنوان يغيّر الدرجة. يعيد نص خطأ أو None."""
    od = od or {}
    g_new, t_new = it.get("grade"), it.get("jobTitle")
    g_chg = str(od.get("grade") or "") != str(g_new or "")
    t_chg = jt_norm(od.get("jobTitle")) != jt_norm(t_new)
    if not (g_chg or t_chg) or not t_new:
        return None
    if t_chg:   # عنوان جديد من الجدول: الدرجة تتبعه
        L, tg = jt_ladder(t_new, g_new)
        if L and str(tg) != str(g_new or ""):
            if g_chg and g_new:   # تغيّرا معاً بلا تطابق (كالاستيراد): الدرجة هي الأصل والعنوان يتبعها من السلّم نفسه
                at = [x[0] for x in L["s"] if str(x[1]) == str(int(float(g_new)))]
                if not at:
                    return f"العنوان الوظيفي «{t_new}» مقرر للدرجة {tg} لا للدرجة {g_new}."
                it["jobTitle"] = at[0]
                return None
            it["grade"] = tg
        return None
    L, tg = jt_ladder(t_new, od.get("grade"))   # تغيّرت الدرجة وحدها: العنوان يتبعها
    if L and g_new:
        at = [x[0] for x in L["s"] if str(x[1]) == str(int(float(g_new)))]
        if not at:
            return f"لا يوجد في سلّم «{t_new}» عنوان للدرجة {g_new}؛ عدّل العنوان الوظيفي يدوياً."
        it["jobTitle"] = at[0]
    return None


PERSONAL = {"employees", "attendance", "leaves", "documents", "promotions", "exemptions", "duties", "restcomps"}  # تُصفّى للموظف

lock = threading.RLock()
sessions = {}  # token -> {user, exp}
FAILS = {}     # (ip, user) -> [عدد المحاولات الفاشلة، وقت أول فشل]


def purge_sessions():
    t = time.time()
    for k in [k for k, v in sessions.items() if v["exp"] < t]:
        sessions.pop(k, None)


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


# ---------------- مزامنة نظام إدارة المرضى (قراءة فقط + استلام أوقات العودة) ----------------
SYNC_KEY_PATH = os.path.join(BASE, "data", "sync-key.txt")


def sync_key():
    os.makedirs(os.path.dirname(SYNC_KEY_PATH), exist_ok=True)
    if not os.path.exists(SYNC_KEY_PATH):
        with open(SYNC_KEY_PATH, "w", encoding="utf-8") as f:
            f.write(secrets.token_hex(16))
    with open(SYNC_KEY_PATH, encoding="utf-8") as f:
        return f.read().strip()


def sync_ok(handler):
    k = handler.headers.get("X-Sync-Key", "")
    return bool(k) and hmac.compare_digest(k, sync_key())


SYNC_LEAVE_STATUS = ("approved", "referred", "awaiting_report", "open_hourly")


def sync_export():
    """لقطة للقراءة فقط يسحبها نظام إدارة المرضى: الإجازات المعتمدة والمفتوحة والواجبات والعطل."""
    d0 = datetime.now().date()
    lo = (d0.fromordinal(d0.toordinal() - 3)).isoformat()
    out = {"now": now(), "today": d0.isoformat()}
    with db() as con:
        def rows(coll):
            return [json.loads(r["data"]) for r in con.execute("SELECT data FROM records WHERE coll=?", (coll,))]
        out["employees"] = [{k: e.get(k) for k in ("id", "empNo", "name", "jobTitle", "deptId", "status")} for e in rows("employees")]
        out["departments"] = rows("departments")
        MED = ("sick", "longsick", "maternity", "prenatal", "postnatal", "childcare", "iddah")   # أسباب طبية/شخصية لا تُصدَّر
        out["leaves"] = [{**{k: l.get(k) for k in ("id", "ref", "empId", "type", "from", "to", "hours", "time", "status", "reason", "fromInquiry", "fromOpen")}, **({"reason": ""} if l.get("type") in MED else {})}
                         for l in rows("leaves") if (l.get("status") in SYNC_LEAVE_STATUS or (l.get("status") == "pending_paper" and l.get("type") == "hourly" and l.get("fromOpen"))) and (l.get("status") == "awaiting_report" or (l.get("to") or l.get("from") or "") >= lo)]
        out["duties"] = [{k: x.get(k) for k in ("id", "empId", "mode", "from", "to", "leaveAt", "place", "purpose")}
                         for x in rows("duties") if (x.get("to") or x.get("from") or "") >= lo]
        out["closures"] = [{k: x.get(k) for k in ("id", "date", "reason", "kind")} for x in rows("closures") if (x.get("date") or "") >= lo]
    return out


def db():
    con = sqlite3.connect(DB_PATH, timeout=15)
    con.row_factory = sqlite3.Row
    return con


def hash_pw(pw, salt=None):
    salt = salt or secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), salt.encode(), 120000).hex()
    return salt, h


def init_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    os.makedirs(BACKUP_DIR, exist_ok=True)
    with db() as con:
        con.executescript("""
        CREATE TABLE IF NOT EXISTS records(
            coll TEXT NOT NULL, id TEXT NOT NULL, emp_id TEXT,
            data TEXT NOT NULL, updated TEXT, PRIMARY KEY(coll, id));
        CREATE INDEX IF NOT EXISTS ix_emp ON records(coll, emp_id);
        CREATE TABLE IF NOT EXISTS users(
            id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT,
            role TEXT NOT NULL, emp_id TEXT, salt TEXT, hash TEXT,
            active INTEGER DEFAULT 1, must_change INTEGER DEFAULT 0, created TEXT);
        CREATE TABLE IF NOT EXISTS audit(
            id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, user TEXT, action TEXT, detail TEXT);
        """)
        try:
            con.execute("ALTER TABLE users ADD COLUMN perms TEXT")
        except sqlite3.OperationalError:
            pass
        if not con.execute("SELECT 1 FROM users LIMIT 1").fetchone():
            salt, h = hash_pw("admin123")
            con.execute("INSERT INTO users(id,username,name,role,emp_id,salt,hash,active,must_change,created) VALUES(?,?,?,?,?,?,?,?,?,?)",
                        (uuid.uuid4().hex, "admin", "مدير الموارد البشرية", "admin", None,
                         salt, h, 1, 1, now()))
        if not con.execute("SELECT 1 FROM records WHERE coll='settings'").fetchone():
            seed_path = os.path.join(BASE, "seed.json")
            if os.path.exists(seed_path):
                with open(seed_path, encoding="utf-8") as f:
                    seed = json.load(f)
                for coll, items in seed.items():
                    for it in items:
                        con.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?)",
                                    (coll, it["id"], it.get("empId"), json.dumps(it, ensure_ascii=False), now()))
                # حسابات تجريبية للموظفين المعلَّمين بحساب
                for it in seed.get("employees", []):
                    if it.get("demoUser"):
                        salt, h = hash_pw("1234")
                        con.execute("INSERT OR IGNORE INTO users(id,username,name,role,emp_id,salt,hash,active,must_change,created) VALUES(?,?,?,?,?,?,?,?,?,?)",
                                    (uuid.uuid4().hex, it["empNo"], it["name"], it["demoUser"], it["id"],
                                     salt, h, 1, 0, now()))
                        if it.get("demoPerms"):
                            con.execute("UPDATE users SET perms=? WHERE username=?", (json.dumps(it["demoPerms"]), it["empNo"]))


# ---------------- الأرشيف الإلكتروني ----------------
ARCH_SIG = {"pdf": b"%PDF", "jpg": b"\xff\xd8\xff", "jpeg": b"\xff\xd8\xff", "png": b"\x89PNG", "webp": b"RIFF",
            "docx": b"PK\x03\x04", "xlsx": b"PK\x03\x04", "doc": b"\xd0\xcf\x11\xe0", "xls": b"\xd0\xcf\x11\xe0"}
ARCH_MIME = {"pdf": "application/pdf", "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp",
             "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
             "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
             "doc": "application/msword", "xls": "application/vnd.ms-excel"}
ARCH_INLINE = {"pdf", "jpg", "jpeg", "png", "webp"}
ARCH_KINDS = ("out", "in", "emp")


def arch_ok(u):
    return u["role"] == "admin" or (u["role"] == "hr" and "employees" in user_perms(u))


def arch_path(rel):
    fp = os.path.normpath(os.path.join(ARCH_DIR, rel))
    if os.path.commonpath([fp, os.path.normpath(ARCH_DIR)]) != os.path.normpath(ARCH_DIR):
        return None
    return fp


def audit(con, user, action, detail=""):
    con.execute("INSERT INTO audit(at,user,action,detail) VALUES(?,?,?,?)",
                (now(), user, action, detail[:500]))


def user_perms(u):
    if u["role"] == "admin":
        return list(ALL_PERMS)
    if u["role"] != "hr":
        return []
    try:
        p = json.loads(u["perms"]) if u["perms"] else None
    except Exception:
        p = None
    return [x for x in p if x in ALL_PERMS] if isinstance(p, list) else list(ALL_PERMS)


def clean_perms(p):
    return json.dumps([x for x in (p or []) if x in ALL_PERMS])


def user_public(u):
    return {"id": u["id"], "username": u["username"], "name": u["name"], "role": u["role"], "perms": user_perms(u),
            "empId": u["emp_id"], "active": bool(u["active"]), "mustChange": bool(u["must_change"]),
            "created": u["created"]}


# ---------------- النسخ الاحتياطي ----------------
def do_backup(tag="auto"):
    os.makedirs(BACKUP_DIR, exist_ok=True)
    name = f"hr-{datetime.now().strftime('%Y-%m-%d_%H%M')}-{tag}.db"
    dst = os.path.join(BACKUP_DIR, name)
    with lock:
        src = sqlite3.connect(DB_PATH)
        out = sqlite3.connect(dst)
        src.backup(out)
        out.close(); src.close()
    files = sorted(f for f in os.listdir(BACKUP_DIR) if f.endswith("-auto.db"))
    for old in files[:-30]:  # الاحتفاظ بآخر 30 نسخة تلقائية
        try: os.remove(os.path.join(BACKUP_DIR, old))
        except OSError: pass
    return name


def backup_loop():
    done_day = None
    while True:
        try:
            with db() as con:
                r = con.execute("SELECT data FROM records WHERE coll='settings' AND id='main'").fetchone()
            st = json.loads(r["data"]) if r else {}
            bt = st.get("backupTime", "13:30")
            today = date.today().isoformat()
            with db() as con:
                leave_end_reminders(con)
                try:
                    due_reminders(con)
                except Exception as ex:
                    print("reminders:", ex)
                try:
                    weekly_digest(con)
                except Exception as ex:
                    print("digest:", ex)
            if done_day != today and datetime.now().strftime("%H:%M") >= bt:
                do_backup("auto")
                done_day = today
        except Exception as e:
            print("backup error:", e)
        time.sleep(60)


# ---------------- الخادم ----------------
MIME = {".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg",
        ".svg": "image/svg+xml", ".ttf": "font/ttf", ".woff2": "font/woff2", ".ico": "image/x-icon"}


class H(BaseHTTPRequestHandler):
    server_version = "HR/1.0"

    def log_message(self, fmt, *a):
        pass

    # --- أدوات ---
    def send_json(self, obj, code=200, extra=None):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def err(self, msg, code=400):
        self.send_json({"error": msg}, code)

    def body(self, limit=20_000_000):
        n = int(self.headers.get("Content-Length") or 0)
        if n < 0 or n > limit:
            raise ValueError("bad length")
        raw = self.rfile.read(n) if n else b"{}"
        return json.loads(raw.decode("utf-8") or "{}")

    def current_user(self):
        c = cookies.SimpleCookie(self.headers.get("Cookie", ""))
        tok = c.get("hrsid")
        if not tok:
            return None
        s = sessions.get(tok.value)
        now = time.time()
        if not s or s["exp"] < now:
            return None
        if IDLE_MIN and now - s.get("last", now) > IDLE_MIN * 60:
            sessions.pop(tok.value, None)
            return None
        if urlparse(self.path).path != "/api/stamp":  # الفحص الدوري التلقائي لا يمدّد الجلسة
            s["last"] = now
        with db() as con:
            u = con.execute("SELECT * FROM users WHERE id=? AND active=1", (s["uid"],)).fetchone()
        return u

    # --- GET ---
    def do_GET(self):
        p = urlparse(self.path).path
        if p.startswith("/api/"):
            return self.api_get(p)
        if p == "/":
            p = "/index.html"
        if p == "/favicon.ico":
            self.send_response(204); self.send_header("Content-Length", "0"); self.end_headers(); return
        fp = os.path.normpath(os.path.join(PUBLIC, p.lstrip("/")))
        if os.path.commonpath([fp, PUBLIC]) != PUBLIC or not os.path.isfile(fp):
            if os.path.splitext(p)[1]:  # ملف غير موجود (خط أو صورة) — لا تُرجع الصفحة الرئيسية بدلاً منه
                self.send_response(404); self.send_header("Content-Length", "0"); self.end_headers(); return
            fp = os.path.join(PUBLIC, "index.html")
        with open(fp, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", MIME.get(os.path.splitext(fp)[1], "application/octet-stream"))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def api_get(self, p):
        if p == "/api/sync/export":
            if not sync_ok(self):
                return self.err("مفتاح المزامنة غير صحيح", 403)
            return self.send_json(sync_export())
        u = self.current_user()
        if p == "/api/me":
            return self.send_json({"user": user_public(u) if u else None})
        if not u:
            return self.err("يرجى تسجيل الدخول", 401)
        if p == "/api/stamp":   # بصمة التغيير: تُستعمل للتحديث اللحظي بين الأدوار دون تحميل كل البيانات
            with db() as con:
                r = con.execute("SELECT COUNT(*) n, MAX(updated) t, SUM(LENGTH(data)) z FROM records").fetchone()
            return self.send_json({"stamp": f"{r['n']}|{r['t']}|{r['z']}"})
        if p == "/api/data":
            out = {}
            with db() as con:
                dept_ids = None
                if u["role"] == "head" and u["emp_id"]:
                    me = con.execute("SELECT data FROM records WHERE coll='employees' AND id=?", (u["emp_id"],)).fetchone()
                    dept = json.loads(me["data"]).get("deptId") if me else None
                    dept_ids = {json.loads(r["data"])["id"] for r in con.execute("SELECT data FROM records WHERE coll='employees'")
                                if json.loads(r["data"]).get("deptId") == dept} | supervised(con, u["emp_id"]) | {u["emp_id"]}
                for c in COLLECTIONS:
                    if c in ("letters", "parties", "reminders") and (u["role"] not in ("admin", "hr") or (u["role"] == "hr" and "employees" not in user_perms(u))):
                        out[c] = []   # الكتب الرسمية لا تُعرض إلا لمن يملك صلاحيتها
                        continue
                    if c == "incoming" and not (u["role"] == "admin" or (u["role"] == "hr" and {"incoming", "employees"} & set(user_perms(u)))):
                        out[c] = []   # الوارد لموظف الوارد، ومهله تظهر لموظف الذاتية في التذكيرات
                        continue
                    if u["role"] == "head" and c in ("employees", "leaves"):
                        key = "id" if c == "employees" else "empId"
                        rows = [r for r in con.execute("SELECT data FROM records WHERE coll=?", (c,))
                                if json.loads(r["data"]).get(key) in (dept_ids or {u["emp_id"]})]
                    elif u["role"] == "employee" and c in ("employees", "leaves") and u["emp_id"]:
                        # بياناته كاملة + بيانات مختصرة عن زملاء وحدته (لاختيار البديل ومعرفة المجازين)
                        allr = [json.loads(r["data"]) for r in con.execute("SELECT data FROM records WHERE coll=?", (c,))]
                        me = next((x for x in (allr if c == "employees" else []) if x["id"] == u["emp_id"]), None)
                        if c == "employees":
                            dept = me.get("deptId") if me else None
                            out[c] = [x if x["id"] == u["emp_id"] else {k: x.get(k) for k in ("id", "name", "jobTitle", "deptId", "status", "gender")}
                                      for x in allr if x["id"] == u["emp_id"] or (dept and x.get("deptId") == dept)]
                            mates = {x["id"] for x in out[c]}
                        else:
                            out[c] = [x if x.get("empId") == u["emp_id"] else {k: x.get(k) for k in ("id", "empId", "type", "from", "to", "status")}
                                      for x in allr if x.get("empId") in mates]
                        continue
                    elif u["role"] in ("employee", "head") and c in PERSONAL:
                        if c == "employees":
                            rows = con.execute("SELECT data FROM records WHERE coll=? AND id=?", (c, u["emp_id"]))
                        else:
                            rows = con.execute("SELECT data FROM records WHERE coll=? AND emp_id=?", (c, u["emp_id"]))
                    else:
                        rows = con.execute("SELECT data FROM records WHERE coll=?", (c,))
                    out[c] = [json.loads(r["data"]) for r in rows]
            with db() as con3:
                out["archive"] = [json.loads(r["data"]) for r in con3.execute("SELECT data FROM records WHERE coll='archive'")] if arch_ok(u) else []
            out["settings"] = out["settings"][0] if out["settings"] else {}
            with db() as con4:
                out["notifs"] = [json.loads(r["data"]) for r in con4.execute(
                    "SELECT data FROM records WHERE coll='notifs' AND emp_id=? ORDER BY updated DESC, rowid DESC LIMIT 40", (u["id"],))]
                av = con4.execute("SELECT data FROM records WHERE coll='avatars' AND id=?", (u["id"],)).fetchone()
                out["avatar"] = json.loads(av["data"]).get("img", "") if av else ""
            with db() as con2:
                out["staffinq"] = [json.loads(r["data"]) for r in (con2.execute("SELECT data FROM records WHERE coll='staffinq'") if u["role"] == "admin"
                                   else con2.execute("SELECT data FROM records WHERE coll='staffinq' AND emp_id=?", (u["id"],)) if u["role"] == "hr" else [])]
                out["syncret"] = [json.loads(r["data"]) for r in con2.execute("SELECT data FROM records WHERE coll='syncret'")] if u["role"] in ("admin", "hr") else []
            return self.send_json(out)
        if p.startswith("/api/archive/file/"):
            if not arch_ok(u):
                return self.err("ليست لديك صلاحية الأرشيف", 403)
            rid = p.rsplit("/", 1)[-1]
            with db() as con:
                r = con.execute("SELECT data FROM records WHERE coll='archive' AND id=?", (rid,)).fetchone()
                if not r:
                    return self.err("الملف غير موجود", 404)
                a = json.loads(r["data"])
                fp = arch_path(a.get("file", ""))
                if not fp or not os.path.isfile(fp):
                    return self.err("ملف الأرشيف مفقود من المجلد (راجع مجلد data/archive)", 404)
                dl = parse_qs(urlparse(self.path).query).get("dl") == ["1"]
                audit(con, u["username"], "تنزيل من الأرشيف" if dl else "فتح من الأرشيف", f"{a.get('title') or a.get('orig')} ({a.get('kind')})")
            with open(fp, "rb") as f:
                blob = f.read()
            ext = a.get("ext", "")
            from urllib.parse import quote
            disp = "attachment" if (dl or ext not in ARCH_INLINE) else "inline"
            self.send_response(200)
            self.send_header("Content-Type", ARCH_MIME.get(ext, "application/octet-stream"))
            self.send_header("Content-Disposition", f"{disp}; filename*=UTF-8''{quote(a.get('orig') or rid + '.' + ext)}")
            self.send_header("Content-Length", str(len(blob)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "SAMEORIGIN")
            self.end_headers()
            return self.wfile.write(blob)
        if p == "/api/sync/key":
            if u["role"] != "admin":
                return self.err("للمدير فقط", 403)
            return self.send_json({"key": sync_key()})
        if p == "/api/users":
            if u["role"] != "admin":
                return self.err("غير مسموح", 403)
            with db() as con:
                rows = con.execute("SELECT * FROM users ORDER BY created").fetchall()
            return self.send_json([user_public(r) for r in rows])
        if p == "/api/audit":
            if u["role"] != "admin":
                return self.err("غير مسموح", 403)
            with db() as con:
                rows = con.execute("SELECT * FROM audit ORDER BY id DESC LIMIT 3000").fetchall()
            return self.send_json([dict(r) for r in rows])
        if p == "/api/backups":
            if u["role"] != "admin":
                return self.err("غير مسموح", 403)
            files = sorted(os.listdir(BACKUP_DIR), reverse=True) if os.path.isdir(BACKUP_DIR) else []
            return self.send_json([{"name": f, "size": os.path.getsize(os.path.join(BACKUP_DIR, f))} for f in files])
        if p == "/api/backup/download":
            if u["role"] != "admin":
                return self.err("غير مسموح", 403)
            name = do_backup("manual")
            with open(os.path.join(BACKUP_DIR, name), "rb") as f:
                data = f.read()
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Disposition", f'attachment; filename="{name}"')
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            return self.wfile.write(data)
        return self.err("غير موجود", 404)

    # --- POST/PUT/DELETE ---
    def do_POST(self):
        self.mutate("POST")

    def do_PUT(self):
        self.mutate("PUT")

    def do_DELETE(self):
        self.mutate("DELETE")

    def mutate(self, method):
        p = urlparse(self.path).path
        try:
            data = self.body(45_000_000 if p.startswith("/api/archive/") else 20_000_000) if method != "DELETE" else {}
        except Exception:
            return self.err("بيانات غير صالحة")
        if not isinstance(data, dict):
            return self.err("بيانات غير صالحة")

        if p == "/api/sync/ack" and method == "POST":
            if not sync_ok(self):
                return self.err("مفتاح المزامنة غير صحيح", 403)
            n = 0
            with lock, db() as con:
                for r in (data.get("returns") or [])[:200]:
                    lid = str((r or {}).get("leaveId") or "")
                    if not lid or not con.execute("SELECT 1 FROM records WHERE coll='leaves' AND id=?", (lid,)).fetchone():
                        continue
                    it = {"id": lid, "leaveId": lid, "at": str(r.get("at") or "")[:19], "by": str(r.get("by") or "")[:80], "recvAt": now()}
                    con.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?)", ("syncret", lid, None, json.dumps(it, ensure_ascii=False), now()))
                    n += 1
            return self.send_json({"ok": True, "saved": n})

        if p == "/api/login" and method == "POST":
            fk = (self.client_address[0], str(data.get("username", "")).strip())
            f = FAILS.get(fk)
            if f and time.time() - f[1] > 300:
                FAILS.pop(fk, None); f = None
            if f and f[0] >= 8:
                return self.err("محاولات كثيرة خاطئة؛ انتظر 5 دقائق ثم أعد المحاولة", 429)
            with db() as con:
                u = con.execute("SELECT * FROM users WHERE username=? AND active=1",
                                (str(data.get("username", "")).strip(),)).fetchone()
                if not u or not hmac.compare_digest(hash_pw(str(data.get("password", "")), u["salt"])[1], u["hash"]):
                    time.sleep(0.6)
                    f = FAILS.setdefault(fk, [0, time.time()]); f[0] += 1
                    return self.err("اسم المستخدم أو كلمة المرور غير صحيحة", 401)
                audit(con, u["username"], "تسجيل دخول")
            FAILS.pop(fk, None)
            purge_sessions()
            tok = secrets.token_urlsafe(32)
            sessions[tok] = {"uid": u["id"], "exp": time.time() + SESSION_HOURS * 3600, "last": time.time()}
            return self.send_json({"user": user_public(u)},
                                  extra={"Set-Cookie": f"hrsid={tok}; HttpOnly; Path=/; SameSite=Strict"})

        u = self.current_user()
        if not u:
            return self.err("يرجى تسجيل الدخول", 401)
        role, uname = u["role"], u["username"]

        if p == "/api/logout":
            c = cookies.SimpleCookie(self.headers.get("Cookie", ""))
            if c.get("hrsid"):
                sessions.pop(c["hrsid"].value, None)
            return self.send_json({"ok": True}, extra={"Set-Cookie": "hrsid=; Path=/; Max-Age=0"})

        if p == "/api/password":
            if len(str(data.get("new", ""))) < 6:
                return self.err("كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل")
            if not hmac.compare_digest(hash_pw(str(data.get("old", "")), u["salt"])[1], u["hash"]):
                return self.err("كلمة المرور الحالية غير صحيحة")
            salt, h = hash_pw(str(data["new"]))
            with db() as con:
                con.execute("UPDATE users SET salt=?, hash=?, must_change=0 WHERE id=?", (salt, h, u["id"]))
                audit(con, uname, "تغيير كلمة المرور")
            cur = cookies.SimpleCookie(self.headers.get("Cookie", "")).get("hrsid")
            for k in [k for k, v in sessions.items() if v["uid"] == u["id"] and (not cur or k != cur.value)]:
                sessions.pop(k, None)
            return self.send_json({"ok": True})

        # إدارة المستخدمين (المدير فقط)
        if p.startswith("/api/users"):
            if role != "admin":
                return self.err("غير مسموح", 403)
            parts = p.split("/")
            with db() as con:
                if method == "POST":
                    un = str(data.get("username", "")).strip()
                    if not un or len(str(data.get("password", ""))) < 4:
                        return self.err("أدخل اسم مستخدم وكلمة مرور (4 أحرف على الأقل)")
                    if data.get("role") not in VALID_ROLES:
                        return self.err("صلاحية غير صالحة")
                    if con.execute("SELECT 1 FROM users WHERE username=?", (un,)).fetchone():
                        return self.err("اسم المستخدم مستخدم مسبقاً")
                    if data.get("empId") and con.execute("SELECT 1 FROM users WHERE emp_id=?", (data.get("empId"),)).fetchone():
                        return self.err("لهذا الموظف حساب مرتبط بملفه مسبقاً")
                    salt, h = hash_pw(str(data["password"]))
                    con.execute("INSERT INTO users(id,username,name,role,emp_id,salt,hash,active,must_change,created) VALUES(?,?,?,?,?,?,?,?,?,?)",
                                (uuid.uuid4().hex, un, data.get("name"), data["role"], data.get("empId") or None,
                                 salt, h, 1, 1, now()))
                    if data.get("role") == "hr":  # بدون أقسام حتى يحددها المدير
                        con.execute("UPDATE users SET perms=? WHERE username=?", (clean_perms(data.get("perms") if isinstance(data.get("perms"), list) else []), un))
                    audit(con, uname, "إنشاء مستخدم", un)
                    return self.send_json({"ok": True})
                uid = parts[3] if len(parts) > 3 else ""
                target = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
                if not target:
                    return self.err("المستخدم غير موجود", 404)
                if method == "DELETE":
                    if target["id"] == u["id"]:
                        return self.err("لا يمكنك حذف حسابك")
                    con.execute("DELETE FROM users WHERE id=?", (uid,))
                    audit(con, uname, "حذف مستخدم", target["username"])
                    return self.send_json({"ok": True})
                if "role" in data and data["role"] in VALID_ROLES:
                    con.execute("UPDATE users SET role=? WHERE id=?", (data["role"], uid))
                if isinstance(data.get("perms"), list):
                    con.execute("UPDATE users SET perms=? WHERE id=?", (clean_perms(data["perms"]), uid))
                if "active" in data:
                    if target["id"] == u["id"] and not data["active"]:
                        return self.err("لا يمكنك إيقاف حسابك")
                    con.execute("UPDATE users SET active=? WHERE id=?", (1 if data["active"] else 0, uid))
                if "empId" in data:  # ربط حساب قائم بملف موظف (لتظهر له صفحات شؤونه الوظيفية)
                    eid = str(data.get("empId") or "").strip() or None
                    if eid and not con.execute("SELECT 1 FROM records WHERE coll='employees' AND id=?", (eid,)).fetchone():
                        return self.err("ملف الموظف غير موجود")
                    if eid and con.execute("SELECT 1 FROM users WHERE emp_id=? AND id!=?", (eid, uid)).fetchone():
                        return self.err("لهذا الموظف حساب آخر مرتبط بملفه")
                    con.execute("UPDATE users SET emp_id=? WHERE id=?", (eid, uid))
                if "name" in data:
                    con.execute("UPDATE users SET name=? WHERE id=?", (data["name"], uid))
                if data.get("password"):
                    salt, h = hash_pw(str(data["password"]))
                    con.execute("UPDATE users SET salt=?, hash=?, must_change=1 WHERE id=?", (salt, h, uid))
                audit(con, uname, "تعديل مستخدم", target["username"])
            return self.send_json({"ok": True})

        if p.startswith("/api/archive/"):
            if not arch_ok(u):
                return self.err("ليست لديك صلاحية الأرشيف", 403)
            S = lambda k, n=200: str(data.get(k) or "").strip()[:n]
            if p == "/api/archive/upload" and method == "POST":
                name = S("name")
                ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
                if ext not in ARCH_SIG:
                    return self.err("نوع الملف غير مسموح. المسموح: PDF والصور (JPG/PNG/WEBP) وWord وExcel")
                try:
                    raw = base64.b64decode(str(data.get("data") or ""), validate=False)
                except Exception:
                    return self.err("الملف غير صالح")
                if not raw:
                    return self.err("الملف فارغ")
                if len(raw) > ARCH_MAX:
                    return self.err("حجم الملف أكبر من 25 ميغابايت؛ صغّر دقة المسح أو قسّمه")
                if not raw.startswith(ARCH_SIG[ext]):
                    return self.err("محتوى الملف لا يطابق امتداده")
                kind = S("kind")
                if kind not in ARCH_KINDS:
                    return self.err("نوع الأرشفة غير صحيح")
                with lock, db() as con:
                    eid = S("empId", 40)
                    if kind == "emp" and not con.execute("SELECT 1 FROM records WHERE coll='employees' AND id=?", (eid,)).fetchone():
                        return self.err("اختر الموظف")
                    lid = S("letterId", 40)
                    if lid and not con.execute("SELECT 1 FROM records WHERE coll='letters' AND id=?", (lid,)).fetchone():
                        lid = ""
                    rid = uuid.uuid4().hex[:12]
                    day = S("date", 10) or now()[:10]
                    year = day[:4] if day[:4].isdigit() else now()[:4]
                    rel = f"{year}/{rid}.{ext}"
                    fp = arch_path(rel)
                    os.makedirs(os.path.dirname(fp), exist_ok=True)
                    with open(fp, "wb") as f:
                        f.write(raw)
                    a = {"id": rid, "kind": kind, "title": S("title") or name, "number": S("number", 60), "date": day, "party": S("party"),
                         "subject": S("subject", 300), "empId": eid if kind == "emp" else "", "docType": S("docType", 60), "letterId": lid,
                         "note": S("note", 500), "file": rel, "orig": name[:150], "ext": ext, "size": len(raw),
                         "createdAt": now(), "createdBy": u["name"] or uname}
                    if kind == "in":   # رقم تسلسلي لسجل الوارد لكل سنة
                        mx = 0
                        for r in con.execute("SELECT data FROM records WHERE coll='archive'"):
                            v = str(json.loads(r["data"]).get("reg") or "")
                            try:
                                if v.endswith("/" + year):
                                    mx = max(mx, int(v.split("/")[0]))
                            except ValueError:
                                pass
                        a["reg"] = f"{mx + 1}/{year}"
                    con.execute("INSERT INTO records VALUES(?,?,?,?,?)", ("archive", rid, a["empId"] or None, json.dumps(a, ensure_ascii=False), now()))
                    audit(con, uname, "أرشفة ملف", f"{a['title']} ({kind})")
                return self.send_json(a)
            parts2 = p.strip("/").split("/")
            rid = parts2[2] if len(parts2) == 3 else ""
            if rid and method in ("PUT", "POST"):
                with lock, db() as con:
                    r = con.execute("SELECT data FROM records WHERE coll='archive' AND id=?", (rid,)).fetchone()
                    if not r:
                        return self.err("السجل غير موجود", 404)
                    a = json.loads(r["data"])
                    for k, n in (("title", 200), ("number", 60), ("date", 10), ("party", 200), ("subject", 300), ("docType", 60), ("note", 500)):
                        if k in data:
                            a[k] = S(k, n)
                    a["updatedAt"] = now()
                    con.execute("UPDATE records SET data=?, updated=? WHERE coll='archive' AND id=?", (json.dumps(a, ensure_ascii=False), now(), rid))
                    audit(con, uname, "تعديل بيانات أرشيف", a.get("title", ""))
                return self.send_json(a)
            if rid and method == "DELETE":
                if role != "admin":
                    return self.err("حذف ملفات الأرشيف من صلاحية مدير الموارد البشرية", 403)
                with lock, db() as con:
                    r = con.execute("SELECT data FROM records WHERE coll='archive' AND id=?", (rid,)).fetchone()
                    if not r:
                        return self.err("السجل غير موجود", 404)
                    a = json.loads(r["data"])
                    fp = arch_path(a.get("file", ""))
                    if fp and os.path.isfile(fp):   # لا يُحذف نهائياً: يُنقل إلى _deleted ليمكن استرجاعه يدوياً
                        dd = os.path.join(ARCH_DIR, "_deleted")
                        os.makedirs(dd, exist_ok=True)
                        shutil.move(fp, os.path.join(dd, os.path.basename(fp)))
                    con.execute("DELETE FROM records WHERE coll='archive' AND id=?", (rid,))
                    audit(con, uname, "حذف من الأرشيف", a.get("title", ""))
                return self.send_json({"ok": True})
            return self.err("غير موجود", 404)

        if p == "/api/notifs/read" and method == "POST":
            ids = data.get("ids") if isinstance(data.get("ids"), list) else []
            with lock, db() as con:
                for r in con.execute("SELECT id, data FROM records WHERE coll='notifs' AND emp_id=?", (u["id"],)).fetchall():
                    n = json.loads(r["data"])
                    if not n.get("read") and (data.get("all") or n["id"] in ids):
                        n["read"] = True
                        con.execute("UPDATE records SET data=? WHERE coll='notifs' AND id=?", (json.dumps(n, ensure_ascii=False), r["id"]))
            return self.send_json({"ok": True})

        if p == "/api/avatar" and method == "POST":
            img = str(data.get("img") or "")
            if img and (not re.match(r"^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$", img) or len(img) > 150000):
                return self.err("صورة غير صالحة أو كبيرة جدًا")
            with lock, db() as con:
                if img:
                    con.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?)", ("avatars", u["id"], None, json.dumps({"id": u["id"], "img": img}), now()))
                else:
                    con.execute("DELETE FROM records WHERE coll='avatars' AND id=?", (u["id"],))
            return self.send_json({"ok": True})

        if p == "/api/attfix" and method == "POST":
            # تصحيح بصمة: لا يُغيَّر وقت الجهاز، ويُحفظ التصحيح بجانبه ولا يسري إلا باعتماد مدير الموارد البشرية
            act = str(data.get("act") or "")
            with lock, db() as con:
                s = _rec(con, "settings", "main") or {}
                if act == "req":
                    if role not in ("admin", "hr") or (role == "hr" and "attendance" not in user_perms(u)):
                        return self.err("طلب التصحيح من صلاحية موظف الدوام", 403)
                    emp, d = str(data.get("empId") or ""), str(data.get("date") or "")[:10]
                    if role == "hr" and emp == u["emp_id"]:
                        return self.err("مرفوض: لا تطلب تصحيح بصمتك بنفسك.", 403)
                    if not emp or not d or d > now()[:10]:
                        return self.err("حدّد الموظف ويوماً مضى")
                    if (s.get("attLocks") or {}).get(d[:7]):
                        return self.err(f"مرفوض: شهر {d[:7]} مُقفل.", 403)
                    reason = str(data.get("reason") or "").strip()[:200]; doc = str(data.get("doc") or "").strip()[:200]
                    if not reason:
                        return self.err("اختر سبب التصحيح")
                    if s.get("attOrderReq") and not doc:
                        return self.err("رقم الكتاب / الأمر المؤيد إلزامي")
                    rid2 = f"a-{emp}-{d}"; a = _rec(con, "attendance", rid2)
                    if a and (a.get("fix") or {}).get("status") == "pending":
                        return self.err("يوجد طلب تصحيح لهذا اليوم بانتظار الاعتماد", 409)
                    if not a:
                        a = {"id": rid2, "empId": emp, "date": d, "in": "", "out": "", "status": "غائب", "source": "بصمة", "flag": "لا توجد بصمة", "createdAt": now()}
                    a["fix"] = {"in": str(data.get("in") or "")[:5], "out": str(data.get("out") or "")[:5], "reason": reason, "doc": doc,
                                "by": u["name"] or uname, "byId": u["id"], "at": now(), "status": "pending"}
                    con.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?)", ("attendance", rid2, emp, json.dumps(a, ensure_ascii=False), now()))
                    audit(con, uname, "طلب تصحيح بصمة", f"{emp_name(con, emp)} يوم {d}")
                    admins = [r["id"] for r in con.execute("SELECT id FROM users WHERE active=1 AND role='admin'")]
                    notify(con, admins, f"تصحيح بصمة بانتظار اعتمادك: {emp_name(con, emp)}", "attfix", rid2, f"يوم {d} · {reason}", skip=u["id"])
                    return self.send_json(a)
                if act == "dec":
                    if role != "admin":
                        return self.err("اعتماد التصحيح من صلاحية مدير الموارد البشرية", 403)
                    a = _rec(con, "attendance", str(data.get("id") or ""))
                    fx = (a or {}).get("fix") or {}
                    if fx.get("status") != "pending":
                        return self.err("لا يوجد تصحيح بانتظار الاعتماد", 409)
                    if (s.get("attLocks") or {}).get(str(a.get("date"))[:7]):
                        return self.err("مرفوض: الشهر مُقفل.", 403)
                    ok = bool(data.get("ok")); fx.update({"status": "approved" if ok else "rejected", "decBy": u["name"] or uname, "decAt": now(), "note": str(data.get("note") or "")[:300]})
                    if ok:
                        a.setdefault("dev", {"in": a.get("in") or "", "out": a.get("out") or ""})
                        if fx.get("in"):
                            a["in"] = fx["in"]
                        if fx.get("out"):
                            a["out"] = fx["out"]
                        ex = max([int(x.get("startMins") or 0) for x in _all(con, "exemptions") if x.get("empId") == a["empId"] and str(x.get("from")) <= a["date"] and (not x.get("to") or a["date"] <= x["to"])] or [0])
                        if a.get("in"):
                            a["status"] = "متأخر" if (_tmin(a["in"]) or 0) >= (_tmin(s.get("autoHourlyFrom") or "08:36") or 516) + ex else "حاضر"
                        a["flag"] = "" if a.get("in") and a.get("out") else ("لم يبصم حضوراً" if not a.get("in") else "لم يبصم انصرافاً")
                        a["source"] = "بصمة (مصحَّحة باعتماد المدير)"
                    a["fix"] = fx; a["updatedAt"] = now()
                    con.execute("UPDATE records SET data=?, updated=? WHERE coll='attendance' AND id=?", (json.dumps(a, ensure_ascii=False), now(), a["id"]))
                    en = emp_name(con, a.get("empId"))
                    audit(con, uname, "رقابة: تعديل بصمة" if ok else "رفض تصحيح بصمة",
                          json.dumps({"e": a.get("empId"), "n": en, "t": f"يوم {a.get('date')}: تصحيح ({fx.get('reason')}) {a['dev'].get('in') or '—'}/{a['dev'].get('out') or '—'} ← {a.get('in') or '—'}/{a.get('out') or '—'}" if ok else f"يوم {a.get('date')}"}, ensure_ascii=False) if ok else en)
                    notify(con, [fx.get("byId")], f"{'اعتُمد' if ok else 'رُفض'} تصحيح بصمة {en}", "hrinq", a["id"], f"يوم {a.get('date')}")
                    if ok:
                        notify(con, users_of_emp(con, a.get("empId")), "صُحّحت بصمتك باعتماد مدير الموارد البشرية", "myinq", a["id"], f"يوم {a.get('date')}")
                    return self.send_json(a)
                return self.err("عملية غير معروفة")
        if p == "/api/attlock" and method == "POST":
            # إقفال شهر الدوام بعد مراجعة الخلاصة، وفتحه بسبب مكتوب
            if role != "admin":
                return self.err("إقفال الشهر من صلاحية مدير الموارد البشرية", 403)
            ym = str(data.get("ym") or "")[:7]; act = str(data.get("act") or "")
            with lock, db() as con:
                s = _rec(con, "settings", "main") or {"id": "main"}; L = dict(s.get("attLocks") or {})
                if act == "lock":
                    if not ym or ym >= now()[:7]:
                        return self.err("يُقفل الشهر بعد انتهائه فقط")
                    y, mo = map(int, ym.split("-")); last = (date(y + (mo == 12), mo % 12 + 1, 1) - timedelta(days=1)).isoformat()
                    att = [a for a in _all(con, "attendance") if str(a.get("date", "")).startswith(ym)]
                    bio = {a["date"] for a in att if str(a.get("source") or "").startswith("بصمة")}
                    nob = [d for d in _days(ym + "-01", last) if not _is_off(con, s, d) and d not in bio]
                    inq = [a for a in att if any((a.get(f) or {}).get("status") in ("open", "answered") for f in ("inquiry", "inquiryIn"))]
                    fx = [a for a in att if (a.get("fix") or {}).get("status") == "pending"]
                    why = [x for x in [nob and f"{len(nob)} يوم دوام بلا بصمة مستوردة", inq and f"{len(inq)} استفسار بصمة بلا قرار", fx and f"{len(fx)} تصحيح بلا اعتماد"] if x]
                    if why:
                        return self.err("لا يُقفل الشهر وفيه: " + "، ".join(why))
                    L[ym] = {"by": u["name"] or uname, "at": now()}
                    audit(con, uname, "إقفال شهر الدوام", ym)
                elif act == "unlock":
                    reason = str(data.get("reason") or "").strip()[:300]
                    if ym not in L:
                        return self.err("الشهر غير مُقفل")
                    if not reason:
                        return self.err("اكتب سبب فتح الإقفال")
                    L.pop(ym)
                    audit(con, uname, "رقابة: فتح إقفال الشهر", json.dumps({"t": f"شهر {ym}: {reason}"}, ensure_ascii=False))
                else:
                    return self.err("عملية غير معروفة")
                s["attLocks"] = L
                con.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?)", ("settings", "main", None, json.dumps(s, ensure_ascii=False), now()))
            return self.send_json({"attLocks": L})
        if p == "/api/restcomp" and method == "POST":
            # تعويض يوم استراحة ذوي الاحتياجات الخاصة إذا صادف عطلة رسمية: طلب خطي وموافقة المدير
            act = str(data.get("act") or "")
            with lock, db() as con:
                s = _rec(con, "settings", "main") or {}
                mgrs = [r["id"] for r in con.execute("SELECT id FROM users WHERE active=1 AND role='manager'")]
                if act == "req":
                    if role not in ("admin", "hr") or (role == "hr" and "attendance" not in user_perms(u)):
                        return self.err("يسجّله موظف الدوام", 403)
                    emp, fd, d = str(data.get("empId") or ""), str(data.get("forDate") or "")[:10], str(data.get("date") or "")[:10]
                    if role == "hr" and emp == u["emp_id"]:
                        return self.err("مرفوض: لا تسجّل تعويضك بنفسك.", 403)
                    if not data.get("paper"):
                        return self.err("التعويض يكون بطلب خطي من الموظف؛ أشّر استلامه")
                    if not fd or not d:
                        return self.err("حدّد العطلة ويوم التعويض")
                    sn = [x for x in _all(con, "exemptions") if x.get("empId") == emp and x.get("kind") == SN_KIND and x.get("sn") == "rest" and str(x.get("from")) <= fd and (not x.get("to") or fd <= x["to"])]
                    if not sn or int(sn[0].get("restDay", -1)) != _jsday(fd):
                        return self.err("مرفوض: هذا اليوم ليس يوم استراحة الموظف.")
                    if not any(c.get("date") == fd for c in _all(con, "closures")):
                        return self.err("مرفوض: لا تعويض إلا عن عطلة رسمية صادفت يوم الاستراحة.")
                    if _is_off(con, s, d) or _jsday(d) == int(sn[0].get("restDay")):
                        return self.err("مرفوض: يوم التعويض يجب أن يكون يوم دوام اعتيادياً.")
                    if _leave_on(con, emp, d):
                        return self.err("مرفوض: الموظف مجاز في يوم التعويض.")
                    if (s.get("attLocks") or {}).get(d[:7]):
                        return self.err("مرفوض: شهر يوم التعويض مُقفل.")
                    for x in _all(con, "restcomps"):
                        if x.get("empId") == emp and x.get("status") != "rejected" and (x.get("forDate") == fd or x.get("date") == d):
                            return self.err("مرفوض: سُجّل تعويض عن هذه العطلة أو في هذا اليوم سابقاً.", 409)
                    it = {"id": uuid.uuid4().hex[:12], "empId": emp, "forDate": fd, "date": d, "doc": str(data.get("doc") or "")[:200], "paper": True,
                          "by": u["name"] or uname, "byId": u["id"], "at": now(), "status": "pending"}
                    con.execute("INSERT INTO records VALUES(?,?,?,?,?)", ("restcomps", it["id"], emp, json.dumps(it, ensure_ascii=False), now()))
                    audit(con, uname, "طلب تعويض يوم استراحة", f"{emp_name(con, emp)}: {fd} ← {d}")
                    notify(con, mgrs or [r["id"] for r in con.execute("SELECT id FROM users WHERE active=1 AND role='admin'")],
                           f"تعويض يوم استراحة بانتظار موافقتك: {emp_name(con, emp)}", "restcomp", it["id"], f"عطلة {fd} ← يوم {d}")
                    return self.send_json(it)
                if act == "dec":
                    if not (role == "manager" or (role == "admin" and not mgrs)):
                        return self.err("الموافقة على التعويض من صلاحية مدير المركز", 403)
                    it = _rec(con, "restcomps", str(data.get("id") or ""))
                    if not it or it.get("status") != "pending":
                        return self.err("لا يوجد طلب بانتظار الموافقة", 409)
                    ok = bool(data.get("ok")); it.update({"status": "approved" if ok else "rejected", "decBy": u["name"] or uname, "decAt": now(), "note": str(data.get("note") or "")[:300]})
                    con.execute("UPDATE records SET data=?, updated=? WHERE coll='restcomps' AND id=?", (json.dumps(it, ensure_ascii=False), now(), it["id"]))
                    audit(con, uname, "موافقة على تعويض يوم استراحة" if ok else "رفض تعويض يوم استراحة", f"{emp_name(con, it['empId'])}: {it['date']}")
                    notify(con, [it.get("byId")] + users_of_emp(con, it["empId"]), f"{'وافق' if ok else 'رفض'} المدير على تعويض يوم الاستراحة", "myinq", it["id"], f"يوم {it['date']}")
                    return self.send_json(it)
                return self.err("عملية غير معروفة")
        if p == "/api/staffinq" and method == "POST":
            # استفسار مدير الموارد البشرية من موظفيه عن سبب تأخر مهمة (طلب سيف 2026-12-24)
            act = str(data.get("act") or "")
            with lock, db() as con:
                if act == "ask":
                    if role != "admin":
                        return self.err("الاستفسار من صلاحية مدير الموارد البشرية", 403)
                    to = str(data.get("to") or ""); q = str(data.get("q") or "").strip()[:600]; r = str(data.get("r") or "")[:80]
                    tu = con.execute("SELECT * FROM users WHERE id=? AND active=1 AND role IN ('admin','hr')", (to,)).fetchone()
                    if not tu:
                        return self.err("اختر موظف الموارد البشرية المسؤول")
                    if not q:
                        return self.err("اكتب نص الاستفسار")
                    for x in con.execute("SELECT data FROM records WHERE coll='staffinq'"):
                        o = json.loads(x["data"])
                        if r and o.get("r") == r and o.get("status") == "open":
                            return self.err("يوجد استفسار مفتوح عن هذه المهمة بانتظار الجواب", 409)
                    days = 2 if str(data.get("days")) == "2" else 1
                    d = datetime.now().date(); n = 0
                    while n < days:
                        d += timedelta(days=1)
                        if d.weekday() not in (4, 5):   # الجمعة والسبت
                            n += 1
                    it = {"id": uuid.uuid4().hex[:12], "r": r, "k": str(data.get("k") or "")[:12], "empId": str(data.get("empId") or ""), "t": str(data.get("t") or "")[:300],
                          "to": to, "toName": tu["name"] or tu["username"], "by": u["id"], "byName": u["name"] or uname, "q": q, "at": now(), "due": d.isoformat(), "status": "open"}
                    con.execute("INSERT INTO records VALUES(?,?,?,?,?)", ("staffinq", it["id"], to, json.dumps(it, ensure_ascii=False), now()))
                    audit(con, uname, "استفسار عن تأخر مهمة", f"{it['toName']}: {it['t']}")
                    notify(con, [to], "استفسار من مدير الموارد البشرية", "sinq", it["id"], q)
                    return self.send_json(it)
                it = _rec(con, "staffinq", str(data.get("id") or ""))
                if not it:
                    return self.err("الاستفسار غير موجود", 404)
                if act == "answer":
                    if it.get("to") != u["id"]:
                        return self.err("هذا الاستفسار ليس موجّهاً إليك", 403)
                    if it.get("status") != "open":
                        return self.err("أُجيب عن هذا الاستفسار سابقاً", 409)
                    ans = str(data.get("ans") or "").strip()[:800]
                    if not ans:
                        return self.err("اكتب سبب التأخر")
                    it.update({"ans": ans, "eta": str(data.get("eta") or "")[:10], "ansAt": now(), "status": "answered"})
                    audit(con, uname, "جواب استفسار المدير", it.get("t", ""))
                    notify(con, [it.get("by")], f"أجاب {it.get('toName')} عن استفسارك", "sinq", it["id"], ans)
                elif act == "decide":
                    if role != "admin":
                        return self.err("القرار من صلاحية مدير الموارد البشرية", 403)
                    if it.get("status") != "answered":
                        return self.err("لا يوجد جواب بانتظار القرار", 409)
                    warn = data.get("dec") == "warn"; note = str(data.get("note") or "").strip()[:500]
                    it.update({"status": "warned" if warn else "accepted", "decAt": now(), "decBy": u["name"] or uname, "note": note})
                    audit(con, uname, "تنبيه على تأخر مهمة" if warn else "قبول جواب استفسار", f"{it.get('toName')}: {it.get('t')}")
                    notify(con, [it.get("to")], "تنبيه من مدير الموارد البشرية" if warn else "قُبل جوابك عن الاستفسار", "sinq", it["id"], note or it.get("t", ""))
                else:
                    return self.err("عملية غير معروفة")
                con.execute("UPDATE records SET data=?, updated=? WHERE coll='staffinq' AND id=?", (json.dumps(it, ensure_ascii=False), now(), it["id"]))
            return self.send_json(it)
        if p == "/api/leave/sup" and method == "POST":
            # موافقة أو رفض المسؤول المباشر على طلب إجازة
            if role not in ("head", "manager", "admin"):
                return self.err("هذه الموافقة للمسؤول المباشر فقط", 403)
            with lock, db() as con:
                lid = str(data.get("id") or "")
                l = _rec(con, "leaves", lid)
                if not l:
                    return self.err("الطلب غير موجود", 404)
                sup = l.get("sup") or {}
                if l.get("status") not in ("pending_paper", "open_hourly") or sup.get("status") != "pending":
                    return self.err("هذا الطلب لم يعد بانتظار موافقتك؛ حدّث الصفحة", 409)
                if l.get("empId") == u["emp_id"]:
                    return self.err("لا يمكنك الموافقة على طلبك", 403)
                if not (sup.get("empId") and sup.get("empId") == u["emp_id"]) and role != "manager":
                    return self.err("لست المسؤول المباشر لهذا الموظف", 403)
                ok = bool(data.get("ok")); note = str(data.get("note") or "").strip()[:500]
                if not ok and not note:
                    return self.err("اكتب سبب الرفض")
                who = u["name"] or uname
                proxy = role == "manager" and bool(sup.get("empId")) and sup.get("empId") != u["emp_id"]   # المدير بدلًا عن مسؤول الشعبة
                l["sup"] = {**sup, "status": "approved" if ok else "rejected", "by": who, "byEmp": u["emp_id"], "at": now(), "note": note, **({"proxy": True} if proxy else {})}
                l.setdefault("history", []).append({"by": who, "role": ("مدير المركز (بدلاً عن مسؤول الشعبة)" if proxy else "المسؤول المباشر" if role == "head" else "مدير المركز"),
                                                    "act": "موافقة المسؤول المباشر في النظام" if ok else "رفض المسؤول المباشر",
                                                    "at": datetime.now().isoformat(timespec="seconds"), "note": note})
                if not ok:
                    l["status"] = "rejected"
                l["updatedAt"] = now()
                con.execute("UPDATE records SET data=?, updated=? WHERE coll='leaves' AND id=?", (json.dumps(l, ensure_ascii=False), now(), lid))
                audit(con, uname, "موافقة المسؤول المباشر" if ok else "رفض المسؤول المباشر", f"{l.get('ref')} ({l.get('type')})")
                en = emp_name(con, l.get("empId"))
                who_t = "مدير المركز" if role == "manager" else "مسؤول الشعبة"
                notify(con, users_of_emp(con, l.get("empId")), f"وافق {who_t} على طلب إجازتك" if ok else f"رفض {who_t} طلب إجازتك",
                       "myleave", lid, "بانتظار اعتماد الموارد البشرية" if ok else note, l.get("type"))
                if ok:
                    notify(con, staff_with(con, "leaves"), f"طلب إجازة جاهز للاعتماد: {en}", "hrleave", lid, "وافق عليه المسؤول المباشر", l.get("type"), skip=u["id"])
                if proxy:
                    notify(con, users_of_emp(con, sup.get("empId")), f"{'وافق' if ok else 'رفض'} مدير المركز بدلًا عنك على إجازة {en}", "sup", lid, "", l.get("type"))
            return self.send_json(l)

        if p == "/api/backup/now":
            if role != "admin":
                return self.err("غير مسموح", 403)
            return self.send_json({"name": do_backup("manual")})

        if p == "/api/system/reset":
            # تصفير النظام (طلب سيف 2026-12-24): يُحذف الموظفون وسجلاتهم وكل الحسابات عدا مدير النظام،
            # وتبقى الضوابط والأقسام والشعب والعطل وجهات المخاطبة والمواعيد الدورية. تُحفظ نسخة احتياطية قبل الحذف.
            if role != "admin":
                return self.err("غير مسموح", 403)
            if str(data.get("confirm") or "").strip() != "تصفير":
                return self.err("اكتب كلمة «تصفير» للتأكيد")
            try:
                do_backup("before-reset")
            except Exception as ex:
                print("backup:", ex)
            qm = ",".join("?" * len(RESET_KEEP))
            with lock, db() as con:
                n = con.execute(f"SELECT COUNT(*) FROM records WHERE coll NOT IN ({qm})", RESET_KEEP).fetchone()[0]
                con.execute(f"DELETE FROM records WHERE coll NOT IN ({qm})", RESET_KEEP)
                for r in con.execute("SELECT coll,id,data FROM records WHERE coll IN ('departments','settings')").fetchall():
                    d, ch = json.loads(r["data"]), False
                    for x in [d] + (d.get("divisions") or [] if r["coll"] == "settings" else []):
                        if isinstance(x, dict) and x.get("headEmpId"):
                            x["headEmpId"] = ""; ch = True
                    if ch:
                        con.execute("UPDATE records SET data=? WHERE coll=? AND id=?", (json.dumps(d, ensure_ascii=False), r["coll"], r["id"]))
                nu = con.execute("SELECT COUNT(*) FROM users WHERE role!='admin'").fetchone()[0]
                con.execute("DELETE FROM users WHERE role!='admin'")
                con.execute("UPDATE users SET emp_id=NULL")
                con.execute("DELETE FROM audit")
                audit(con, uname, "تصفير النظام", f"حُذف {n} سجل و{nu} حساب")
            try:
                if os.path.isdir(ARCH_DIR):
                    shutil.rmtree(ARCH_DIR, ignore_errors=True)
            except Exception as ex:
                print("archive:", ex)
            return self.send_json({"deleted": n, "users": nu})

        if p == "/api/demo/clear":
            if role != "admin":
                return self.err("غير مسموح", 403)
            with db() as con:
                rows = con.execute("SELECT coll,id,data FROM records").fetchall()
                n = 0
                for r in rows:
                    if json.loads(r["data"]).get("demo"):
                        con.execute("DELETE FROM records WHERE coll=? AND id=?", (r["coll"], r["id"]))
                        n += 1
                con.execute("DELETE FROM users WHERE role!='admin' AND emp_id IS NOT NULL AND emp_id NOT IN (SELECT id FROM records WHERE coll='employees')")
                audit(con, uname, "حذف البيانات التجريبية", str(n))
            return self.send_json({"deleted": n})

        # العمليات العامة على المجموعات:  /api/c/<coll>[/<id>]   و  /api/bulk/<coll>
        parts = p.strip("/").split("/")
        if len(parts) >= 3 and parts[0] == "api" and parts[1] in ("c", "bulk"):
            coll = parts[2]
            perms = user_perms(u)
            # موظف الإجازات وموظف العلاوات يحدّثان ضوابط قسمهما وحدها وفق كتب الوزارة الواردة
            rule_keys = set().union(*[RULE_KEYS[x] for x in perms if x in RULE_KEYS]) if coll == "settings" and role == "hr" and method != "DELETE" else set()
            leave_rules = bool(rule_keys)
            if (coll not in WRITE or role not in WRITE[coll]) and not leave_rules:
                return self.err("ليست لديك صلاحية لهذه العملية", 403)
            # مدير الموارد البشرية وموظفوها يقدّمون إجازاتهم لأنفسهم من «إجازاتي» كأي موظف
            self_req = (role in ("admin", "hr") and bool(u["emp_id"]) and coll == "leaves" and parts[1] == "c" and method != "DELETE"
                        and bool(data.get("selfReq")) and str(data.get("empId") or "") == u["emp_id"])
            if self_req:
                with db() as con0:
                    self_req = not _rec(con0, "leaves", str(data.get("id") or ""))
            emp_limited = None  # حقول محددة فقط لموظف ليس لديه صلاحية «الموظفين»
            if role == "hr":
                need = COLL_PERM.get(coll)
                if coll == "employees" and "employees" not in perms:
                    emp_limited = set().union(*[EMP_FIELDS_BY_PERM.get(x, set()) for x in perms])
                    if not emp_limited or method == "DELETE":
                        return self.err("ليست لديك صلاحية على بيانات الموظفين", 403)
                elif need and need not in perms and not self_req and not (coll == "documents" and "promotions" in perms):
                    # موظف البصمة يسجّل (أو يلغي) الساعة الزمنية الناتجة عن قرار استفسار التأخر فقط
                    inq_leave = coll == "leaves" and "attendance" in perms and method != "DELETE" and all(
                        isinstance(x, dict) and x.get("fromInquiry") and x.get("type") == "hourly"
                        for x in (data.get("items", []) if parts[1] == "bulk" else [data]))
                    if not inq_leave:
                        return self.err("هذا القسم ليس ضمن صلاحياتك", 403)
            items = data.get("items", []) if parts[1] == "bulk" else [data]
            if not isinstance(items, list):
                return self.err("بيانات غير صالحة")
            rid = parts[3] if len(parts) > 3 else None
            with lock, db() as con:
                if method == "DELETE":
                    old = con.execute("SELECT * FROM records WHERE coll=? AND id=?", (coll, rid)).fetchone()
                    if not old:
                        return self.err("السجل غير موجود", 404)
                    od = json.loads(old["data"])
                    if coll in ("attendance", "duties", "exemptions"):
                        if coll == "attendance" and str(od.get("source") or "").startswith("بصمة"):
                            return self.err("مرفوض: سجل جهاز البصمة لا يُحذف. استعمل «تصحيح بصمة».", 403)
                        _m = att_locked(_rec(con, "settings", "main") or {}, od)
                        if _m:
                            return self.err(f"مرفوض: شهر {_m} مُقفل.", 403)
                        if role == "hr" and u["emp_id"] and od.get("empId") == u["emp_id"]:
                            return self.err("مرفوض: لا تحذف سجلاتك بنفسك.", 403)
                    if role in SELF_ROLES:
                        return self.err("لسحب الطلب استخدم «سحب الطلب»", 403)
                    if coll == "leaves" and role != "admin":
                        return self.err("حذف سجلات الإجازات من صلاحية مدير الموارد البشرية (استخدم الإلغاء بدلاً منه)", 403)
                    con.execute("DELETE FROM records WHERE coll=? AND id=?", (coll, rid))
                    try:
                        change_notify(con, u, coll, [(od, None)])
                    except Exception as ex:
                        print("notify:", ex)
                    audit(con, uname, f"حذف من {coll}", od.get("name") or od.get("type") or rid)
                    try:
                        ovs_audit(con, u, coll, od, None)
                    except Exception as ex:
                        print("ovs:", ex)
                    return self.send_json({"ok": True})
                saved, chg = [], []
                if coll in ("attendance", "duties", "exemptions") and role in ("admin", "hr"):   # قواعد المنع تُفحص قبل حفظ أي سجل
                    _batch = {str(x.get("id")): x for x in items if isinstance(x, dict) and x.get("id")}
                    for _it in items:
                        if isinstance(_it, dict):
                            _id = str(_it.get("id") or (rid if parts[1] == "c" else "") or "")
                            _e = att_rule_err(con, u, coll, _rec(con, coll, _id) if _id else None, _it, _batch)
                            if _e:
                                return self.err(_e)
                if coll == "documents" and role in ("admin", "hr"):
                    _prev = []
                    for _it in items:
                        if isinstance(_it, dict):
                            _e = doc_cap_err(con, _it, _prev)
                            if _e:
                                return self.err(_e)
                            _prev.append(_it)
                if coll == "incoming" and role in ("admin", "hr"):
                    _prev = []
                    for _it in items:
                        if isinstance(_it, dict):
                            _e = inc_prep(con, _it, _prev)
                            if _e:
                                return self.err(_e)
                            _prev.append(_it)
                if coll == "promotions" and role in ("admin", "hr"):
                    for _it in items:
                        if isinstance(_it, dict) and not (_it.get("id") and _rec(con, coll, str(_it["id"]))):   # ترقية جديدة فقط
                            _e = promo_course_err(con, _it) or confirm_err(con, _it)
                            if _e:
                                return self.err(_e)
                for it in items:
                    if not isinstance(it, dict):
                        continue
                    if coll == "settings":
                        it["id"] = "main"
                        if leave_rules:
                            cur = _rec(con, "settings", "main") or {}
                            it = {**cur, **{k: it[k] for k in rule_keys if k in it}, "id": "main"}
                    if role == "hr" and coll == "leaves" and "leaves" not in perms and not self_req:
                        _o = con.execute("SELECT data FROM records WHERE coll='leaves' AND id=?", (str(it.get("id") or rid or ""),)).fetchone()
                        if _o and not (json.loads(_o["data"]).get("fromInquiry") and json.loads(_o["data"]).get("type") == "hourly"):
                            return self.err("هذا القسم ليس ضمن صلاحياتك", 403)
                    it["id"] = str(it.get("id") or (rid if parts[1] == "c" else None) or uuid.uuid4().hex[:12])
                    old = con.execute("SELECT data FROM records WHERE coll=? AND id=?", (coll, it["id"])).fetchone()
                    od = json.loads(old["data"]) if old else None
                    if coll == "attendance":
                        if it.pop("_imp", False) and od and od.get("dev"):   # الاستيراد لا يُلغي تصحيحاً اعتمده المدير
                            it.update({k: od.get(k) for k in ("in", "out", "dev", "fix", "source", "status", "flag")})
                    if coll == "settings":
                        it["attLocks"] = (_rec(con, "settings", "main") or {}).get("attLocks") or {}   # الإقفال يتغيّر من /api/attlock فقط
                    if emp_limited is not None:
                        if not od:
                            return self.err("إضافة موظف جديد من صلاحية موظف الذاتية", 403)
                        it = {**od, **{k: v for k, v in it.items() if k in emp_limited}}
                    if coll == "employees":
                        jt_err = jt_bind(od, it)
                        if jt_err:
                            return self.err(jt_err)
                    if coll == "attendance" and role in SELF_ROLES:
                        # الموظف يجيب فقط عن استفسار بصمة الانصراف الموجّه إليه وهو مفتوح
                        kinds = {"inquiry": ("present", "absent"), "inquiryIn": ("justified", "personal")}
                        fld = next((f for f in kinds if od and ((od.get(f) or {}).get("status") == "open")
                                    and (it.get(f) or {}).get("answer")), None)
                        if not od or od.get("empId") != u["emp_id"] or not fld:
                            return self.err("لا يوجد استفسار مفتوح لك على هذا اليوم", 403)
                        a = it[fld]
                        if a.get("answerKind") not in kinds[fld] or not str(a.get("answer", "")).strip():
                            return self.err("اختر الجواب واكتب الأسباب")
                        q = {**od[fld], "answerKind": a["answerKind"], "answer": str(a["answer"])[:1000], "answeredAt": now(),
                             "answeredBy": u["name"] or uname, "status": "answered"}
                        it = {**od, fld: q}
                    if coll == "leaves" and od and role not in SELF_ROLES:
                        if od.get("status") == "cancelled" and it.get("status") != "cancelled":
                            return self.err("هذا الطلب سحبه الموظف أو أُلغي؛ حدّث الصفحة قبل المتابعة", 409)
                        if it.get("updatedAt") and od.get("updatedAt") and it["updatedAt"] != od["updatedAt"]:
                            return self.err("عدّل مستخدم آخر هذا الطلب قبل قليل؛ حدّث الصفحة ثم أعد المحاولة", 409)
                    if coll == "leaves":
                        if od and role == "hr" and od.get("empId") == u["emp_id"] and it.get("status") == "approved" and od.get("status") != "approved":
                            return self.err("لا يعتمد موظف الإجازات إجازته بنفسه؛ يعتمدها موظف إجازات آخر أو مدير الموارد البشرية", 403)
                        if role in SELF_ROLES or self_req:  # الموظف يقدّم لنفسه فقط، ويسحب طلبه المعلّق
                            if od:
                                if od.get("empId") != u["emp_id"] or od.get("status") != "pending_paper" or it.get("status") != "cancelled":
                                    return self.err("لا يمكن تعديل هذا الطلب", 403)
                                it = {**od, "status": "cancelled", "history": it.get("history", od.get("history", []))}
                            else:
                                if it.get("type") not in SELF_LEAVES:
                                    return self.err("هذا النوع من الإجازات يسجّله موظف الإجازات بالمستمسكات", 403)
                                it = {k: v for k, v in it.items() if k in SELF_LEAVE_FIELDS}
                                hr_open = it.get("type") == "hourly" and not od   # الزمنية: تُسجَّل ساعة الخروج وتبقى العودة مفتوحة لحين إقفالها من موظف الإجازات
                                it.update({"empId": u["emp_id"], "status": "open_hourly" if hr_open else "pending_paper", "byHR": False, **({"hours": 0} if hr_open else {})})
                                if hr_open and str(it.get("from") or "")[:10] != datetime.now().strftime("%Y-%m-%d"):
                                    return self.err("مرفوض: الإجازة الزمنية تُسجَّل في يومها، لحظة الخروج.")
                        cap_err = leave_cap_err(con, it)   # قواعد المنع الصارمة: لا يُحفظ طلب يتجاوز السقف
                        if not cap_err and not od and it.get("status") == "open_hourly" and it.get("type") == "hourly":
                            # منع صارم: الخروج المفتوح يُسجَّل في يومه، ومن موظف الإجازات أثناء الدوام وبالساعة الحالية
                            _st = _rec(con, "settings", "main") or {}
                            _m = lambda s: int(str(s)[:2]) * 60 + int(str(s)[3:5])
                            _ws, _we, _n = _st.get("workStart") or "08:00", _st.get("workEnd") or "14:30", datetime.now()
                            _nm = _n.hour * 60 + _n.minute
                            if str(it.get("from") or "")[:10] != _n.strftime("%Y-%m-%d"):
                                cap_err = "مرفوض: الخروج الزمني المفتوح يُسجَّل في يومه، لحظة خروج الموظف."
                            elif it.get("byHR") and not (_m(_ws) <= _nm < _m(_we)):
                                cap_err = f"مرفوض: لا يُسجَّل خروج زمني خارج الدوام الرسمي ({_ws}–{_we})."
                            elif it.get("byHR") and it.get("time") and abs(_m(it["time"]) - _nm) > 30:
                                cap_err = "مرفوض: ساعة الخروج يجب أن تكون الساعة الحالية (بفارق لا يزيد على 30 دقيقة)."
                        if cap_err:
                            return self.err(cap_err)
                        if od and "sup" in od:
                            it["sup"] = od["sup"]          # لا يُعدَّل قرار المسؤول إلا من حسابه
                        elif not od and (it.get("status") == "pending_paper" or (it.get("status") == "open_hourly" and not it.get("byHR"))) and it.get("type") not in SUP_FREE:
                            it["sup"] = {"status": "pending", "empId": supervisor_of(con, it.get("empId"))}
                        if it.get("status") == "approved" and od and od.get("status") == "pending_paper" \
                                and (it.get("sup") or {}).get("status") == "pending" and sup_online(con, it["sup"]):
                            return self.err("لا تُعتمد الإجازة قبل موافقة المسؤول المباشر في النظام. الطلب ما زال بانتظار موافقته.")
                        if it.get("status") == "approved" and (not od or od.get("status") != "approved") \
                                and it.get("type") != "sick" and not it.get("paper") and not it.get("archived"):
                            return self.err("لا تُعتمد الإجازة قبل تسجيل الاستمارة الوزارية الموقّعة من المسؤول المباشر والمدير")
                        year = (it.get("from") or now())[:4]
                        if not it.get("ref"):
                            it["ref"] = f"{year}-{next_seq(con, 'ref', year, '-'):04d}"
                        if it.pop("wantOrder", False) and it.get("status") == "approved" and not it.get("orderNo"):
                            oy = now()[:4]
                            it["orderNo"] = f"{next_seq(con, 'orderNo', oy, '/')}/{oy}"
                            it["orderDate"] = now()[:10]
                    if coll == "letters":
                        if not od or not it.get("number"):
                            ly = str(it.get("date") or now())[:4]
                            mx = 0
                            for r in con.execute("SELECT data FROM records WHERE coll='letters'"):
                                v = str(json.loads(r["data"]).get("number") or "")
                                try:
                                    if v.endswith("/" + ly):
                                        mx = max(mx, int(v.split("/")[0]))
                                except ValueError:
                                    pass
                            it["number"] = f"{mx + 1}/{ly}"
                        else:
                            it["number"] = od.get("number") or it["number"]   # الرقم لا يتغير بالتعديل
                    if not od:
                        it["createdAt"] = now()
                        it["createdBy"] = u["name"] or uname
                    it["updatedAt"] = now()
                    con.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?)",
                                (coll, it["id"], it.get("empId") if coll != "employees" else it["id"],
                                 json.dumps(it, ensure_ascii=False), now()))
                    saved.append(it); chg.append((od, it))
                    try:
                        ovs_audit(con, u, coll, od, it)
                    except Exception as ex:
                        print("ovs:", ex)
                    try:
                        save_notify(con, u, coll, od, it)
                    except Exception as ex:   # الإشعار لا يُفشل الحفظ
                        print("notify:", ex)
                try:
                    change_notify(con, u, coll, chg)
                except Exception as ex:
                    print("notify:", ex)
                if coll in ("settings", "departments", "employees"):
                    try:
                        reroute_sup(con, u)
                    except Exception as ex:
                        print("reroute:", ex)
                label = {"employees": "الموظفين", "attendance": "الدوام", "leaves": "الإجازات",
                         "documents": "الكتب والأوامر", "promotions": "العلاوات والترقيات",
                         "departments": "الأقسام", "closures": "العطل", "settings": "الإعدادات", "exemptions": "السماح الخاص", "duties": "الواجبات الرسمية",
                         "letters": "الكتب الرسمية", "parties": "جهات المخاطبة", "reminders": "التذكيرات والمواعيد", "incoming": "الكتب الواردة"}[coll]
                audit(con, uname, ("حفظ جماعي في " if parts[1] == "bulk" else "حفظ في ") + label,
                      ", ".join(str(s.get("name") or s.get("type") or s.get("date") or "") for s in saved[:5]))
            return self.send_json(saved if parts[1] == "bulk" else saved[0])

        return self.err("غير موجود", 404)


def main():
    init_db()
    threading.Thread(target=backup_loop, daemon=True).start()
    srv = ThreadingHTTPServer(("0.0.0.0", PORT), H)
    print("=" * 60)
    print(" نظام إدارة الموارد البشرية - مركز الإمام الحسين (ع)")
    print(f" يعمل الآن على:  http://localhost:{PORT}")
    print(" المستخدم الافتراضي: admin   كلمة المرور: admin123 (غيّرها فوراً)")
    print(" مفتاح المزامنة مع نظام إدارة المرضى: انظر الملف data/sync-key.txt (أو الإعدادات)")
    sync_key()
    print(f" ملف البيانات: {DB_PATH}")
    print(" لإيقاف الخادم اضغط Ctrl+C")
    print("=" * 60)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--reset-admin":
        # استرجاع الدخول: يعيد كلمة مرور المدير (أو المستخدم المذكور) إلى admin123 ويُجبر على تغييرها
        init_db()
        un = sys.argv[2] if len(sys.argv) > 2 else "admin"
        salt, h = hash_pw("admin123")
        with db() as con:
            n = con.execute("UPDATE users SET salt=?, hash=?, must_change=1, active=1 WHERE username=?", (salt, h, un)).rowcount
        print(f"ملف البيانات: {DB_PATH}")
        print(f"تمت إعادة كلمة مرور «{un}» إلى admin123 (سيُطلب تغييرها عند الدخول)." if n else f"لا يوجد مستخدم باسم «{un}».")
    elif len(sys.argv) > 1 and sys.argv[1] == "backup":
        init_db(); print(do_backup("manual"))
    else:
        main()

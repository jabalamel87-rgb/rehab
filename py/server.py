#!/usr/bin/env python3
"""نظام إدارة المرضى — مركز الإمام الحسين (ع) للتأهيل الطبي والأطراف الصناعية - خادم مستقل (مكتبة بايثون القياسية فقط)."""
import argparse, difflib, hashlib, hmac, io, json, mimetypes, os, re, secrets, sqlite3, ssl, threading, time, urllib.parse, urllib.request, zipfile
from datetime import datetime, timedelta
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent
DB = os.environ.get("RC_DB", str(ROOT / "rehab.db"))
STATIC = ROOT / "static"
CUT = int(os.environ.get("RC_CUT", 14 * 60 + 15))      # 2:15 ظهرًا: نهاية الدوام الرسمي
DUR_CAP = int(os.environ.get("RC_DUR_CAP", 120))    # جلسة أطول من هذا (دقيقة) لا تدخل في متوسط المدة
CLOSE = int(os.environ.get("RC_CLOSE", 14 * 60 + 10))  # 2:10: إغلاق تلقائي للجلسات الجارية المنسية وللحضور غير المبدوء (نهاية الدوام الرسمي 2:15)
SESSION_SECS = 12 * 3600
IDLE_SECS = 2 * 3600        # خمول بلا نشاط يُنهي الجلسة (عدا المدير)
SESS_END0 = os.environ.get("RC_SESS_END", "14:12")   # انتهاء كل الجلسات يوميًا (بعد إغلاق 2:10 والنسخ الثاني وقبل قطع الكهرباء 2:15)
ROLES = ("مدير", "طبيب", "معالج", "استقبال")
MG_LVL = {"مدير النظام": "نظام", "مدير المركز": "مركز", "مدير": ""}   # كلها بدور "مدير" داخليًا، والمستوى يميّز المحميّين
TOP = ("نظام", "مركز")


def parse_role(label):
    """يحوّل اسم الدور المعروض إلى (role, lvl) أو None."""
    if label in MG_LVL: return "مدير", MG_LVL[label]
    if label in ROLES: return label, ""
    return None


def is_sys(u):
    try: return u["role"] == "مدير" and (u["lvl"] or "") == "نظام"
    except (KeyError, IndexError): return False


def is_top(u):
    try: return u["role"] == "مدير" and (u["lvl"] or "") in TOP
    except (KeyError, IndexError): return False
UNITS = ("وحدة الشلل الدماغي", "وحدة العلاج الطبيعي / رجال", "وحدة العلاج الطبيعي / نساء")
WORKDAYS = tuple(int(x) for x in os.environ.get("RC_WORKDAYS", "0,1,2,3,4").split(","))   # 0=الأحد … 6=السبت؛ الافتراضي الأحد–الخميس
NOTWORK = "أيام الدوام الرسمي من الأحد إلى الخميس؛ الجمعة والسبت عطلة رسمية."
CENTER = os.environ.get("RC_CENTER", "مركز الإمام الحسين (ع) للتأهيل الطبي والأطراف الصناعية")
DAY_CAP = int(os.environ.get("RC_DAY_CAP", 7))      # الحد الأقصى لجلسات المعالج يوميًا
WEEK_CAP = int(os.environ.get("RC_WEEK_CAP", 35))   # والحد الأسبوعي
DAY_CAP0, WEEK_CAP0 = DAY_CAP, WEEK_CAP            # الافتراضيات؛ يغيّرها المدير من الإعدادات
COLS = ("patients", "att", "sess", "leaves", "notes", "reviews")
SCHED_SECS = int(os.environ.get("RC_SCHED_SECS", 300))
DEC = {"استمرار العلاج بنفس الخطة": None, "تعديل الخطة العلاجية": None, "إنهاء العلاج (اكتمل)": "مكتمل العلاج", "إيقاف العلاج مؤقتًا": "متوقف", "تحويل إلى جهة أخرى": "محوّل"}
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIME = re.compile(r"^\d{2}:\d{2}$")
USER = re.compile(r"^[A-Za-z0-9_.-]{3,30}$")
CALL_WAIT = int(os.environ.get("RC_CALL_WAIT", 5))   # دقائق قبل السماح بتخطّي المريض المستدعى
RECEP_KEYS = {"execDec", "name", "unit", "doc", "sex", "age", "phone", "emerg", "addr", "guard", "hist", "weekly", "dx", "plan", "checks", "lastCheck", "updatedBy", "updatedAt"}
FAIL = {}
SCHEMA = """
create table if not exists users(id text primary key, username text unique, name text, role text,
  salt text, pw text, must integer default 1, active integer default 1);
create table if not exists sessions(tok text primary key, uid text, exp real, cap real);
create table if not exists docs(col text, id text, data text, primary key(col,id));
create table if not exists psessions(tok text primary key, pid text, exp real);
create table if not exists audit(id integer primary key autoincrement, ts integer, uid text, name text, role text, action text, target text, detail text);
"""


def conn():
    c = sqlite3.connect(DB, timeout=10, isolation_level=None)
    c.row_factory = sqlite3.Row
    c.execute("pragma busy_timeout=8000")
    return c


def hp(pw, salt):
    return hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), 240000).hex()


def mkuser(c, username, name, role, pw, unit=None, lvl=""):
    salt = secrets.token_hex(16)
    uid = secrets.token_hex(8)
    c.execute("insert into users(id,username,name,role,salt,pw,must,active,unit,lvl) values(?,?,?,?,?,?,1,1,?,?)", (uid, username, name, role, salt, hp(pw, salt), unit, lvl))
    return uid


def sess_end_hhmm(c):
    return sess_cfg(c)["t"]


SESS_OPEN0, SHIFT0 = "07:30", "08:30"   # بدء إتاحة الدخول، وبداية الدوام الرسمي (يبدأ منها عدّ انتظار المرضى)
HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def sess_cfg(c):
    d = getdoc(c, "settings", "sessend") or {}
    g = lambda k, z: d.get(k) if HHMM.match(str(d.get(k, ""))) else z
    return {"t": g("t", SESS_END0), "open": g("open", SESS_OPEN0), "shift": g("shift", SHIFT0)}


def shift_start_ms(c):
    """وقت بداية الدوام اليوم بالمللي ثانية (لا يُعَدّ انتظار المرضى قبله)."""
    hh, mm = map(int, sess_cfg(c)["shift"].split(":")); n = now()
    return ms() - int((n - n.replace(hour=hh, minute=mm, second=0, microsecond=0)).total_seconds() * 1000)


def sess_caps(c):
    """أقصى عمر لجلسة تبدأ الآن: أقرب من (12 ساعة) و(الساعة المحددة لانتهاء الجلسات اليومية)."""
    n = now(); hh, mm = map(int, sess_end_hhmm(c).split(":"))
    e = n.replace(hour=hh, minute=mm, second=0, microsecond=0)
    if e <= n: e += timedelta(days=1)
    return time.time() + min(SESSION_SECS, (e - n).total_seconds())


def init(reset=False):
    c = conn()
    c.execute("pragma journal_mode=wal")
    c.executescript(SCHEMA)
    if "unit" not in [r[1] for r in c.execute("pragma table_info(users)")]:
        c.execute("alter table users add column unit text")   # ترقية من النسخ السابقة
    if "lvl" not in [r[1] for r in c.execute("pragma table_info(users)")]:
        c.execute("alter table users add column lvl text default ''")
    if "cap" not in [r[1] for r in c.execute("pragma table_info(sessions)")]:
        c.execute("alter table sessions add column cap real")
    c.execute("update users set lvl='نظام' where username='admin' and role='مدير' and coalesce(lvl,'')=''")
    assign_fileno()
    try:   # سدّ نهائي على مستوى قاعدة البيانات: لا يُحفظ ملفان بالرقم نفسه مهما كان المسار
        c.execute("create unique index if not exists ux_fileno on docs(json_extract(data,'$.fileNo')) where col='patients' and json_extract(data,'$.fileNo') is not null")
    except sqlite3.Error as e:
        print("تحذير: توجد أرقام ملفات مكررة سابقًا، لم يُفعَّل القفل:", e, flush=True)
    migrate_status(c)
    migrate_dev_names(c)
    c.execute("delete from docs where col='excuse'")   # أُلغيت ميزة الغياب بعذر
    row = c.execute("select id from users where username='admin'").fetchone()
    if reset or not row:
        pw = secrets.token_urlsafe(9)
        if row:
            salt = secrets.token_hex(16)
            c.execute("update users set salt=?,pw=?,must=1,active=1,role='مدير' where id=?", (salt, hp(pw, salt), row["id"]))
            c.execute("delete from sessions where uid=?", (row["id"],))
        else:
            mkuser(c, "admin", "مدير النظام", "مدير", pw, None, "نظام")
        print("=" * 56)
        print(" حساب المدير:  admin")
        print(" كلمة المرور المؤقتة:", pw)
        print(" سيُطلب تغييرها عند أول دخول.")
        print("=" * 56)


def audit(c, u, action, target="", detail=""):
    c.execute("insert into audit(ts,uid,name,role,action,target,detail) values(?,?,?,?,?,?,?)",
              (int(time.time() * 1000), (u or {}).get("id", ""), (u or {}).get("name", ""), (u or {}).get("role", ""), action, str(target)[:120], str(detail)[:500]))


def _detail(col, m, b, res):
    if col == "att": return "start" if "start" in b else "end" if "end" in b else ("close_exc: " + str(res.get("exc", "")) if res.get("exc") and "closed" in b else "close") if "closed" in b else str(res.get("t", ""))
    if col == "sess": return f"{res.get('date', '')} {res.get('time', '')}" if m == "PUT" else ""
    if col == "reviews": return str(res.get("decision", ""))
    if col == "leaves": return f"{res.get('from', '')}→{res.get('to', '')}"
    if col == "patients": return ",".join(sorted(b))[:200]
    return ""


def now(): return datetime.now()
def today(): return now().strftime("%Y-%m-%d")
def tmin(): n = now(); return n.hour * 60 + n.minute
def ms(): return int(time.time() * 1000)


def wk(d):
    """الأسبوع من الأحد إلى السبت."""
    dt = datetime.strptime(d, "%Y-%m-%d")
    s = dt - timedelta(days=(dt.weekday() + 1) % 7)
    return s.strftime("%Y-%m-%d"), (s + timedelta(days=6)).strftime("%Y-%m-%d")


CLOSED = {}   # تاريخ ← سبب التعطيل (عطل طارئة + عطل سنوية)؛ تُعاد قراءته من قاعدة البيانات عند كل تغيير


def is_work(ds): return (datetime.strptime(ds, "%Y-%m-%d").weekday() + 1) % 7 in WORKDAYS and ds not in CLOSED


def nowork_msg(ds):
    return ("المركز معطّل في هذا اليوم: " + CLOSED[ds]) if ds in CLOSED else NOTWORK


def wdays(a, b):
    n, d, z = 0, datetime.strptime(a, "%Y-%m-%d"), datetime.strptime(b, "%Y-%m-%d")
    while d <= z:
        n += is_work(d.strftime("%Y-%m-%d")); d += timedelta(days=1)
    return n


DATE_RX = re.compile(r"^\d{4}-\d{2}-\d{2}$")
RETRO_DAYS, MAX_SPAN = 60, 31    # أقصى رجوع للتعطيل بأثر رجعي، وأطول فترة في إعلان واحد
FREEZE_WD = 3                    # مهلة تجميد اليوم المشكوك فيه (أيام عمل) قبل أن يعود عاديًا
GHOST_MIN = 3                    # أقل عدد جلسات ليُقترح اليوم الخالي من الحضور عطلةً


def _span(a, b):
    d, z = datetime.strptime(a, "%Y-%m-%d"), datetime.strptime(b, "%Y-%m-%d")
    while d <= z:
        yield d.strftime("%Y-%m-%d"); d += timedelta(days=1)


def load_closed(c):
    """يبني خريطة الأيام المعطلة: إعلانات المدير غير الملغاة + العطل السنوية المتكررة."""
    global CLOSED
    m, y = {}, now().year
    for a in alldocs(c, "annual").values():
        for yy in (y - 1, y, y + 1):
            try: st = datetime.strptime(f"{yy}-{a['md']}", "%Y-%m-%d")
            except Exception: continue
            for k in range(int(a.get("days") or 1)): m[(st + timedelta(days=k)).strftime("%Y-%m-%d")] = a.get("name") or "عطلة رسمية"
    for x in alldocs(c, "closures").values():
        if x.get("kind") == "dismiss" or x.get("revoked"): continue
        for ds in _span(x["from"], x["to"]): m[ds] = x.get("reason") or "عطلة طارئة"
    CLOSED = m


def load_caps(c):
    """السعة اليومية/الأسبوعية من إعدادات المدير (تتقدم على قيم التشغيل الافتراضية)."""
    global DAY_CAP, WEEK_CAP
    st = getdoc(c, "settings", "caps") or {}
    DAY_CAP = int(st.get("day", DAY_CAP0)); WEEK_CAP = int(st.get("week", WEEK_CAP0))


def sync_closed(c):
    """يُسقِط الجلسات غير المبدوءة في الأيام المعطلة (تُحفظ في cxsess لتُستعاد عند إلغاء التعطيل)، ولا يمس من حضر."""
    load_closed(c)
    sess, att = alldocs(c, "sess"), alldocs(c, "att")
    lo = (now() - timedelta(days=RETRO_DAYS + 30)).strftime("%Y-%m-%d")
    for i, x in list(sess.items()):
        d = x["date"]
        if d in CLOSED and d >= lo and i not in att:
            st = getdoc(c, "cxsess", d) or {"items": {}}; st["items"][i] = x
            c.execute("insert or replace into docs values('cxsess',?,?)", (d, json.dumps(st, ensure_ascii=False)))
            c.execute("delete from docs where col='sess' and id=?", (i,)); sess.pop(i)
    for d, st in alldocs(c, "cxsess").items():
        if d in CLOSED: continue
        for i, x in st["items"].items():
            if i not in sess and (getdoc(c, "patients", x.get("pid")) or {}).get("st") in ("نشط", ST_WAIT):
                c.execute("insert or replace into docs values('sess',?,?)", (i, json.dumps(x, ensure_ascii=False)))
        c.execute("delete from docs where col='cxsess' and id=?", (d,))


def ghost_days(c):
    """أيام عمل انتهت بلا حضور أي مريض وفيها ≥3 جلسات ولم يحسمها المدير: تُقترح عطلةً، وتُجمَّد (لا تدخل المقاييس) ضمن المهلة."""
    d0, lo = today(), (now() - timedelta(days=10)).strftime("%Y-%m-%d")
    ns = dict(c.execute("select json_extract(data,'$.date'),count(*) from docs where col='sess' and json_extract(data,'$.date')>=? and json_extract(data,'$.date')<=? group by 1", (lo, d0)).fetchall())
    na = {r[0] for r in c.execute("select json_extract(data,'$.date') from docs where col='att' and json_extract(data,'$.date')>=?", (lo,))}
    dis = {x["date"] for x in alldocs(c, "closures").values() if x.get("kind") == "dismiss"}
    out = []
    for ds, n in sorted(ns.items()):
        if n < GHOST_MIN or ds in na or ds in dis or not is_work(ds): continue
        if ds == d0 and tmin() < CLOSE: continue
        out.append({"date": ds, "n": n, "frozen": wdays(ds, d0) - 1 <= FREEZE_WD})
    return out


def frozen_dates(c): return {g["date"] for g in ghost_days(c) if g["frozen"]}


def doc_days(c):
    """أيام دوام الأطباء (0=الأحد … 6=السبت)؛ الافتراضي أيام الدوام الرسمي."""
    return getdoc(c, "settings", "docdays") or {}


def doc_present(did, d, lv, days):
    """هل الطبيب متواجد في اليوم d (ليس في إجازة، واليوم من أيام دوامه)؟"""
    if any(l.get("doc") == did and l["from"] <= d <= l["to"] for l in lv): return False
    return (datetime.strptime(d, "%Y-%m-%d").weekday() + 1) % 7 in (days.get(did) or WORKDAYS)


def lvd(leaves, k, a, b):
    """أيام عمل الإجازة للمعالج k داخل [a,b]."""
    n = 0
    for l in leaves:
        if l["doc"] == k:
            x, y = max(l["from"], a), min(l["to"], b)
            if x <= y: n += wdays(x, y)
    return n


def getdoc(c, col, did):
    r = c.execute("select data from docs where col=? and id=?", (col, did)).fetchone()
    return json.loads(r[0]) if r else None


def alldocs(c, col):
    return {r[0]: json.loads(r[1]) for r in c.execute("select id,data from docs where col=?", (col,))}


def used_file_nos(c):
    out = set()
    for (v,) in c.execute("select json_extract(data,'$.fileNo') from docs where col='patients'"):
        if v is not None: out.add(str(v).strip())
    return out


def next_file_no(c):
    """رقم ملف جديد فريد: يتخطى أي رقم مستخدم (شرط صارم يمنع التكرار)."""
    cnt = getdoc(c, "settings", "filecounter") or {"n": 1000}
    used = used_file_nos(c)
    cnt["n"] += 1
    while str(cnt["n"]) in used: cnt["n"] += 1
    c.execute("insert or replace into docs values('settings','filecounter',?)", (json.dumps(cnt),))
    return cnt["n"]


def assign_fileno():
    """ترقية: يمنح رقم ملف تسلسليًا للمرضى المسجلين قبل هذه النسخة."""
    c = conn(); c.execute("begin immediate")
    try:
        pts = alldocs(c, "patients")
        for i in sorted((i for i, p in pts.items() if not p.get("fileNo")), key=lambda i: (str(pts[i].get("reg", "")), i)):
            pts[i]["fileNo"] = next_file_no(c)
            c.execute("update docs set data=? where col='patients' and id=?", (json.dumps(pts[i], ensure_ascii=False), i))
        c.execute("commit")
    except Exception:
        c.execute("rollback"); raise


# ───────────── استيراد المرضى من ملف (Excel/CSV) ─────────────
IMP_MAX_ROWS = 8000
IMP_SYN = {
    "name": ("الاسم", "اسم المريض", "الاسم الكامل", "اسم", "name", "patient"),
    "fileNo": ("رقم الملف", "رقم الحافظة", "رقم الحافظه", "رقم الملف الورقي", "الملف", "file", "fileno", "no", "رقم"),
    "phone": ("الهاتف", "رقم الهاتف", "هاتف", "الموبايل", "موبايل", "رقم الموبايل", "الجوال", "phone", "mobile", "tel"),
    "sex": ("الجنس", "النوع", "sex", "gender"),
    "age": ("العمر", "السن", "age"),
    "dx": ("التشخيص", "الحالة", "dx", "diagnosis"),
    "addr": ("العنوان", "السكن", "المنطقة", "address"),
    "guard": ("ولي الامر", "ولي الأمر", "الولي", "guardian"),
}
IMP_LABEL = {"name": "الاسم", "fileNo": "رقم الملف", "phone": "الهاتف", "sex": "الجنس", "age": "العمر", "dx": "التشخيص", "addr": "العنوان", "guard": "ولي الأمر"}


def _imp_h(v): return re.sub(r"[\s_\-./:]+", "", norm_name(v))


def _xlsx_rows(data):
    import xml.etree.ElementTree as ET
    z = zipfile.ZipFile(io.BytesIO(data))
    if sum(i.file_size for i in z.infolist()) > 120_000_000: raise ValueError("الملف كبير جدًا بعد فك الضغط.")
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    sst = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", ns):
            sst.append("".join(t.text or "" for t in si.iter("{%s}t" % ns["m"])))
    sheets = sorted(n for n in z.namelist() if re.match(r"xl/worksheets/sheet\d+\.xml$", n))
    if not sheets: raise ValueError("لا توجد ورقة بيانات في الملف.")
    rows = []
    for row in ET.fromstring(z.read(sheets[0])).iter("{%s}row" % ns["m"]):
        r = {}
        for cel in row.findall("m:c", ns):
            ref = re.match(r"([A-Z]+)", cel.get("r") or "")
            if not ref: continue
            ci = 0
            for ch in ref.group(1): ci = ci * 26 + ord(ch) - 64
            t, v = cel.get("t"), cel.find("m:v", ns)
            if t == "inlineStr": val = "".join(x.text or "" for x in cel.iter("{%s}t" % ns["m"]))
            elif v is None or v.text is None: continue
            elif t == "s":
                try: val = sst[int(v.text)]
                except Exception: val = ""
            else:
                val = v.text
                if t is None or t == "n":
                    try:
                        f = float(val); val = str(int(f)) if f == int(f) and abs(f) < 1e15 else val
                    except Exception: pass
            r[ci - 1] = str(val).strip()
        rows.append([r.get(i, "") for i in range(max(r) + 1)] if r else [])
    return rows


def _csv_rows(data):
    import csv
    for enc in ("utf-8-sig", "cp1256"):
        try: txt = data.decode(enc); break
        except UnicodeDecodeError: txt = None
    if txt is None: raise ValueError("ترميز الملف غير معروف. احفظه بصيغة CSV UTF-8 أو استخدم Excel.")
    sample = txt[:4000]
    try: dl = csv.Sniffer().sniff(sample, delimiters=",;\t").delimiter
    except Exception: dl = ","
    return [[x.strip() for x in r] for r in csv.reader(io.StringIO(txt), delimiter=dl)]


def imp_parse(fname, b64):
    import base64
    try: data = base64.b64decode(b64 or "", validate=False)
    except Exception: raise ValueError("تعذّرت قراءة الملف.")
    if not data: raise ValueError("الملف فارغ.")
    if data[:2] == b"PK":
        try: rows = _xlsx_rows(data)
        except zipfile.BadZipFile: raise ValueError("ملف Excel تالف أو غير مدعوم (استخدم .xlsx أو .csv).")
    elif str(fname).lower().endswith(".xls") and data[:4] == b"\xd0\xcf\x11\xe0": raise ValueError("صيغة .xls القديمة غير مدعومة: احفظ الملف كـ .xlsx أو CSV.")
    else: rows = _csv_rows(data)
    hi, mp = None, {}
    for i, r in enumerate(rows[:15]):
        m_ = {}
        for ci, h in enumerate(r):
            hh = _imp_h(h)
            for k, syn in IMP_SYN.items():
                if k not in m_ and hh and hh in {_imp_h(s) for s in syn}: m_[k] = ci
        if "name" in m_: hi, mp = i, m_; break
    if hi is None: raise ValueError("لم أجد عمود «الاسم» في أول 15 صفًّا. تأكد من عناوين الأعمدة (حمّل النموذج).")
    body = [(i + 1, r) for i, r in enumerate(rows) if i > hi and any(str(x).strip() for x in r)]
    if len(body) > IMP_MAX_ROWS: raise ValueError(f"الحد الأقصى {IMP_MAX_ROWS} صفًّا في الملف الواحد؛ قسّم الملف.")
    return mp, body


def _imp_phone(v):
    d = re.sub(r"\D", "", str(v))
    if d.startswith("964"): d = "0" + d[3:]
    elif d.startswith("00964"): d = "0" + d[5:]
    if len(d) == 10 and d[0] == "7": d = "0" + d
    return d if 7 <= len(d) <= 15 else ""


def imp_classify(c, mp, body):
    """يصنّف كل صف: ok / warn / dup / bad. يقارن بالمرضى الحاليين وبالصفوف السابقة في الملف نفسه."""
    ents, by_name, by_file, blocks = [], {}, {}, {}

    def keys(n):
        t = n.split()
        if len(t) < 3: return ()
        return ((t[0], t[-1]), (t[0], t[1]), (t[1], t[-1]))

    def add(name, fno, phone, label):
        n = norm_name(name); i = len(ents); ents.append((n, str(fno or ""), norm_phone(phone) if phone else "", label))
        by_name.setdefault(n, []).append(i)
        if fno: by_file[str(fno)] = label
        for k in keys(n): blocks.setdefault(k, []).append(i)
    for p in alldocs(c, "patients").values():
        add(p.get("name", ""), p.get("fileNo"), p.get("phone"), f"«{p.get('name', '')}» (ملف {p.get('fileNo') or '—'})")
    g = lambda r, k: (str(r[mp[k]]).strip() if k in mp and mp[k] < len(r) else "")
    out = []
    for rn, r in body:
        name = " ".join(g(r, "name").split()); fno = g(r, "fileNo").strip(); ph = _imp_phone(g(r, "phone"))
        sx = norm_name(g(r, "sex")); sex = "ذكر" if sx in ("ذكر", "ذ", "male", "m", "رجل", "ولد") else ("أنثى" if sx in ("انثي", "انثى", "ا", "f", "female", "امراه", "بنت") else "")
        try: age = int(float(g(r, "age"))); age = age if 0 <= age <= 120 else ""
        except Exception: age = ""
        rec = {"name": name, "fileNo": fno, "phone": ph, "sex": sex, "age": age, "dx": g(r, "dx")[:200], "addr": g(r, "addr")[:200], "guard": g(r, "guard")[:100]}
        it = {"row": rn, "name": name, "fileNo": fno, "rec": rec, "k": "ok", "why": ""}
        out.append(it)
        if len(name) < 3 or not re.search(r"[^\W\d_]", name): it["k"], it["why"] = "bad", "الاسم مفقود أو غير صالح"; continue
        if fno and not re.match(r"^[\w\-/]{1,20}$", fno): fno = rec["fileNo"] = it["fileNo"] = ""; it["why"] = "رقم الملف غير صالح (تم تجاهله وسيُعطى رقمًا تلقائيًا)"
        if g(r, "phone") and not ph: it["why"] = "هاتف غير صالح (تم تجاهله)"
        if fno and fno in by_file: it["k"], it["why"] = "dup", "رقم الملف مستخدم مسبقًا: " + by_file[fno]; continue
        n = norm_name(name); hit = None
        for i in by_name.get(n, ()):
            e = ents[i]
            if (ph and e[2] and norm_phone(ph) == e[2]) or not ph or not e[2]: hit = ("dup", "مسجّل مسبقًا بالاسم نفسه: " + e[3]); break
            hit = hit or ("warn", "الاسم نفسه برقم هاتف مختلف: " + e[3])
        if not hit or hit[0] == "warn":
            seen = set(); cand = []
            for k in keys(n):
                for i in blocks.get(k, ()):
                    if i not in seen: seen.add(i); cand.append(i)
            for i in cand:
                e = ents[i]
                if e[0] == n: continue
                sm = difflib.SequenceMatcher(None, n, e[0])
                if sm.real_quick_ratio() < 0.75 or sm.quick_ratio() < 0.75: continue
                ra = sm.ratio(); sp = bool(ph and e[2] and norm_phone(ph) == e[2])
                if sp and ra >= 0.75: hit = ("dup", "اسم وهاتف مطابقان لـ " + e[3]); break
                if ra >= 0.88 and not hit: hit = ("warn", "اسم مشابه: " + e[3])
        if hit: it["k"], it["why"] = hit[0], hit[1]
        if it["k"] in ("ok", "warn"): add(name, fno, ph, f"«{name}» (صف {rn} من الملف)")
    return out


def imp_run(c, u, b, commit):
    mp, body = imp_parse(b.get("filename", ""), b.get("file"))
    if "name" not in mp: raise ValueError("عمود الاسم مفقود.")
    rows = imp_classify(c, mp, body)
    cnt = {k: sum(1 for x in rows if x["k"] == k) for k in ("ok", "warn", "dup", "bad")}
    res = {"total": len(rows), **cnt, "cols": {IMP_LABEL[k]: True for k in mp}, "missing": [IMP_LABEL[k] for k in IMP_LABEL if k not in mp],
           "issues": [{"row": x["row"], "name": x["name"], "k": x["k"], "why": x["why"]} for x in rows if x["k"] != "ok" or x["why"]][:400],
           "autono": sum(1 for x in rows if x["k"] in ("ok", "warn") and not x["fileNo"])}
    if not commit: return res
    incl = bool(b.get("include_warn"))
    take = [x for x in rows if x["k"] == "ok" or (incl and x["k"] == "warn")]
    if not take: raise ValueError("لا توجد صفوف صالحة للاستيراد.")
    at, td = ms(), today()
    cnt_ = getdoc(c, "settings", "filecounter") or {"n": 1000}
    mx = max([int(x["fileNo"]) for x in take if x["fileNo"].isdigit() and len(x["fileNo"]) < 9] + [0])
    if mx > cnt_["n"]: cnt_["n"] = mx   # العدّاد يلحق بأكبر رقم مستورد فلا تُحجز أرقام ورقية لاحقة
    c.execute("insert or replace into docs values('settings','filecounter',?)", (json.dumps(cnt_),))
    used = used_file_nos(c) | {x["fileNo"] for x in take if x["fileNo"]}
    ids_ = []
    for x in take:
        r_ = x["rec"]
        if not r_["fileNo"]:
            cnt_["n"] += 1
            while str(cnt_["n"]) in used: cnt_["n"] += 1
            r_["fileNo"] = cnt_["n"]; used.add(str(cnt_["n"]))
        elif r_["fileNo"].isdigit() and len(r_["fileNo"]) < 9: r_["fileNo"] = int(r_["fileNo"])
        d = {k: v for k, v in r_.items() if v not in ("", None)}
        d.update(st="متوقف", reg=td, createdBy=u["id"], imported=True, importedAt=at, impBatch=at,
                 statusLog=[{"at": at, "from": "", "to": "متوقف", "by": u["id"], "why": "مستورد من السجل السابق", "imp": True}])
        pid_ = "i" + secrets.token_hex(7); ids_.append(pid_)
        c.execute("insert into docs values('patients',?,?)", (pid_, json.dumps(d, ensure_ascii=False)))
    c.execute("insert or replace into docs values('settings','filecounter',?)", (json.dumps(cnt_),))
    c.execute("insert or replace into docs values('settings','lastimport',?)", (json.dumps({"at": at, "by": u["id"], "ids": ids_, "file": str(b.get("filename", ""))[:60]}, ensure_ascii=False),))
    audit(c, u, "import_patients", str(len(take)), f"ملف {str(b.get('filename', ''))[:60]}: استُورد {len(take)}، مكرر {cnt['dup']}، مشابه {cnt['warn']}{' (أُدرج)' if incl else ' (تُرك)'}، خطأ {cnt['bad']}")
    res["imported"] = len(take)
    return res


def imp_undo_info(c):
    li = getdoc(c, "settings", "lastimport")
    if not li or not li.get("ids"): return None
    ok = []
    for pid in li["ids"]:
        p = getdoc(c, "patients", pid)
        if not p: continue
        if p.get("impBatch") != li["at"] or p.get("st") != "متوقف" or any(x.get("pid") == pid for k in ("att", "sess", "reviews") for x in alldocs(c, k).values()) or getdoc(c, "prog", pid) or len(p.get("statusLog") or []) > 1: continue
        ok.append(pid)
    return {"at": li["at"], "file": li.get("file", ""), "total": len(li["ids"]), "removable": len(ok), "ids": ok}


def imp_undo(c, u):
    inf = imp_undo_info(c)
    if not inf: raise ValueError("لا يوجد استيراد للتراجع عنه.")
    for pid in inf["ids"]: c.execute("delete from docs where col='patients' and id=?", (pid,))
    c.execute("delete from docs where col='settings' and id='lastimport'")
    audit(c, u, "import_undo", str(len(inf["ids"])), f"حُذف {len(inf['ids'])} من أصل {inf['total']} (الباقي استُخدم فبقي)")
    return {"removed": len(inf["ids"]), "kept": inf["total"] - len(inf["ids"])}


# ───────────── التحديث الآني: خادم الأحداث (SSE) ─────────────
EVC = threading.Condition(); EV = {"v": 0}


def ev_watcher():
    """يراقب أي كتابة في قاعدة البيانات (من أي اتصال) ويوقظ المتصلين فورًا ليجلبوا التغييرات."""
    c, last = None, None
    while True:
        try:
            if c is None: c = sqlite3.connect(DB, timeout=5, isolation_level=None)
            v = c.execute("pragma data_version").fetchone()[0]
            if last is not None and v != last:
                with EVC: EV["v"] += 1; EVC.notify_all()
            last = v
        except Exception:
            c = None; last = None; time.sleep(1)
        time.sleep(0.2)


PFAIL = {}


def norm_name(v):
    v = re.sub("[\u064B-\u0652\u0640]", "", str(v)).translate(str.maketrans("أإآىة", "ااايه"))
    return " ".join(v.lower().split())


def dup_find(c, name, phone, exclude=None):
    """مطابقة المرضى: (متطابق يمنع الحفظ، متشابه يحتاج تأكيدًا)."""
    n, ph = norm_name(name), (norm_phone(phone) if phone else "")
    hard, soft = [], []
    if not n: return hard, soft
    for pid, p in alldocs(c, "patients").items():
        if pid == exclude: continue
        pn = norm_name(p.get("name", ""))
        same_ph = len(ph) >= 7 and norm_phone(p.get("phone", "")) == ph
        if n != pn and not same_ph:
            sm_ = difflib.SequenceMatcher(None, n, pn)
            if sm_.real_quick_ratio() < 0.88 or sm_.quick_ratio() < 0.88: continue
        ratio = 1.0 if n == pn else difflib.SequenceMatcher(None, n, pn).ratio()
        it = {"id": pid, "name": p.get("name", ""), "fileNo": p.get("fileNo"), "st": p.get("st", ""), "phone": p.get("phone", "")}
        if n == pn or (same_ph and ratio >= 0.75): hard.append(it)
        elif ratio >= 0.88 or same_ph: soft.append(it)
    return hard, soft


def dup_msg(hard):
    h = hard[0]
    tail = " أعد تنشيط ملفه بدل إضافته من جديد." if h["st"] in ARCH else " استخدم الملف الموجود."
    return f"المريض مسجّل مسبقًا: «{h['name']}» — ملف رقم {h.get('fileNo') or '—'} ({h['st']})." + tail


def norm_phone(v):
    d = re.sub(r"\D", "", str(v))
    d = d[2:] if d.startswith("00") else d
    return d[-9:] if len(d) >= 9 else d


def plocked(key, limit): return PFAIL.get(key, (0, 0))[1] > time.time()


def pfail(key, limit):
    n = PFAIL.get(key, (0, 0))[0] + 1
    PFAIL[key] = (0, time.time() + 900) if n >= limit else (n, 0)


def portal_find(c, phone, key):
    ph, k = norm_phone(phone), str(key).strip()
    if len(ph) < 7 or not k: return None
    for pid, p in alldocs(c, "patients").items():
        if not p.get("phone") or norm_phone(p["phone"]) != ph: continue
        if k.isdigit() and str(p.get("fileNo")) == k: return pid
        a, b = norm_name(k).split(), norm_name(p.get("name", "")).split()
        if a and (a == b or (len(a) >= 2 and set(a) <= set(b))): return pid
    return None


def queue_state(c):
    """حال الطابور الآن لكل معالج: الجلسة الجارية والمنتظرون بترتيب الوصول، مع متوسط مدة الجلسة (آخر 14 يومًا) لتقدير الانتظار."""
    d, n = today(), ms()
    users = {r["id"]: dict(r) for r in c.execute("select id,name,unit,active from users where role='معالج'")}
    att, sess, lv = alldocs(c, "att"), alldocs(c, "sess"), alldocs(c, "leaves")
    tld = tl_docs(c)
    dur = {}
    for a in att.values():
        if a.get("start") and a.get("end") and not a.get("autoClosed") and a["start"] >= n - 14 * 86400000 and 0 < (a["end"] - a["start"]) / 60000 <= DUR_CAP:
            dur.setdefault(a["doc"], []).append((a["end"] - a["start"]) / 60000)
    allm = [x for v in dur.values() for x in v]
    glob = sum(allm) / len(allm) if allm else 30
    out = {}
    for k, u in users.items():
        A = [a for a in att.values() if a["date"] == d and a["doc"] == k and not a.get("left")]
        S = sum(1 for x in sess.values() if x["date"] == d and x["doc"] == k)
        if not u["active"] and not A and not S: continue
        run = [a for a in A if a.get("start") and not a.get("end")]
        out[k] = {"name": u["name"], "unit": u["unit"] or "", "scheduled": S, "done": sum(1 for a in A if a.get("end")),
                  "leave": any(l["doc"] == k and l["from"] <= d <= l["to"] for l in lv.values()),
                  "running": [{"pid": a["pid"], "min": (n - a["start"]) / 60000} for a in run],
                  "waiting": [{"pid": a["pid"], "at": max(a["at"], a.get("skipAt", 0)), "called": a.get("callAt", 0), "n": a.get("callN", 0)} for a in sorted((a for a in A if not a.get("start")), key=lambda a: max(a["at"], a.get("skipAt", 0)))],
                  "avg": sum(dur[k]) / len(dur[k]) if dur.get(k) else glob}
        ac = tl_active(c, k, None, tld)
        if ac:
            x = ac[0]; out[k]["away"] = ("استراحة حتى " if x["kind"] == "break" else "إجازة زمنية حتى ") + hhmm(x["e"])
            if x["kind"] == "break": out[k]["brk"] = int(-(-(x["e"] - n) // 60000))
    return out


def eta_min(t, i):
    rem = max(0, t["avg"] - t["running"][0]["min"]) if t["running"] else 0
    return int(round((rem + t.get("brk", 0) + i * t["avg"]) / 5.0)) * 5


def plabel(p, mode):
    w, f = str(p.get("name", "")).split(), p.get("fileNo", "")
    if mode == "fileno": return "ملف %s" % f
    if mode == "initial": return ".".join(x[0] for x in w[:3]) + ". (%s)" % f
    if mode == "first_only": return w[0] if w else ""
    if mode == "first2": return "%s (%s)" % (" ".join(w[:2]), f)
    if mode == "full": return " ".join(w)
    if mode == "full_no": return "%s (%s)" % (" ".join(w), f)
    return "%s (%s)" % (w[0] if w else "", f)


# ربط الشاشات برمز من 4 أرقام: الشاشة تعرض الرمز، والمدير/الاستقبال يدخله فتستلم المفتاح (في الذاكرة فقط، تنتهي بعد 10 دقائق)
PAIR = {}; PAIR_LOCK = threading.Lock()
def pair_clean():
    t = time.time()
    for k in [k for k, v in PAIR.items() if v["exp"] < t]: PAIR.pop(k, None)
def pair_new():
    with PAIR_LOCK:
        pair_clean()
        if len(PAIR) >= 60: return None
        used = {v["code"] for v in PAIR.values()}
        code = next(x for x in (f"{secrets.randbelow(10000):04d}" for _ in range(500)) if x not in used)
        pid = secrets.token_urlsafe(12)
        PAIR[pid] = {"code": code, "exp": time.time() + 600, "grant": None}
        return {"id": pid, "code": code}

def display_data(c):
    mode = (getdoc(c, "settings", "display") or {}).get("names", "first")
    pts, groups = alldocs(c, "patients"), {}
    for k, t in queue_state(c).items():
        groups.setdefault(t["unit"] or "أخرى", []).append({
            "name": t["name"], "status": "إجازة" if t["leave"] else (t.get("away") or ("جلسة" if t["running"] else "متاح")), "away": t.get("away", ""),
            "current": plabel(pts.get(t["running"][0]["pid"]) or {}, mode) if t["running"] else "", "since": int(t["running"][0]["min"]) if t["running"] else 0,
            "waiting": [{"no": i + 1, "label": plabel(pts.get(w["pid"]) or {}, mode), "eta": eta_min(t, i), "at": w["at"], "called": w["called"] if i == 0 else 0} for i, w in enumerate(t["waiting"])],
            "running": [{"label": plabel(pts.get(x["pid"]) or {}, mode), "min": int(x["min"])} for x in t["running"]],
            "done": t["done"], "scheduled": t["scheduled"]})
    order = lambda u: (UNITS.index(u) if u in UNITS else 99, u)
    return {"center": CENTER, "time": ms(), "work": is_work(today()), "closed": CLOSED.get(today(), ""),
            "units": [{"unit": u, "therapists": sorted(v, key=lambda x: x["name"])} for u, v in sorted(groups.items(), key=lambda kv: order(kv[0]))]}


# ---------- تقييم المرضى للجلسات ----------
RATE_MIN = int(os.environ.get("RC_RATE_MIN", "10"))   # أقل عدد تقييمات لإظهار المتوسط واحتسابه في المؤشر
RATE_HOURS = 48                                        # مهلة التقييم بعد انتهاء الجلسة
SAT_W = 0.15                                           # وزن رضا المرضى في المؤشر العام
RQ = {"respect": "الاحترام وحسن التعامل", "explain": "الشرح والتوضيح", "punctual": "الالتزام بالموعد"}


def sat_stats(rates, doc, frm=None, to=None):
    L = [r for r in rates.values() if r["doc"] == doc and (not frm or frm <= r["date"] <= to)]
    n = len(L)
    avg = lambda xs: round(sum(xs) / len(xs), 2) if xs else None
    return {"n": n, "avg": avg([r["stars"] for r in L]), "enough": n >= RATE_MIN,
            "q": {k: avg([r["q"][k] for r in L if r.get("q", {}).get(k)]) for k in RQ}}


def rate_options(c, pid, att, rates):
    out, n = [], ms()
    users = {r["id"]: r["name"] for r in c.execute("select id,name from users")}
    for i, a in att.items():
        if a["pid"] == pid and a.get("end") and i not in rates and n - a["end"] <= RATE_HOURS * 3600000:
            out.append({"id": i, "date": a["date"], "therapist": users.get(a["doc"], ""), "hours_left": max(0, int(RATE_HOURS - (n - a["end"]) / 3600000))})
    return sorted(out, key=lambda x: x["date"], reverse=True)[:5]


def portal_progress(c, pid, p, att, sess):
    g = progress_of(c, pid, p, att, sess)
    return {"trend": {k: {x: v[x] for x in ("label", "first", "last", "state")} for k, v in g["trend"].items()}, "rate": g["rate"], "done": g["done"], "weeks": g["weeks"],
            "recs": [{"kind": r["kind"], "text": r["text"], "at": r["at"]} for r in g["recs"] if r.get("pat")][:20]}


def cx_dates(c, pid):
    """تواريخ جلسات المريض التي أُلغيت بسبب عطلة."""
    return [d for d, st in alldocs(c, "cxsess").items() if any(x.get("pid") == pid for x in st["items"].values())]


def portal_data(c, pid, ip="0.0.0.0"):
    d = today()
    p = getdoc(c, "patients", pid) or {}
    sess, att = alldocs(c, "sess"), alldocs(c, "att")
    users = {r["id"]: r["name"] for r in c.execute("select id,name from users")}
    a, i0 = att.get(f"{d}_{pid}"), f"{d}_{pid}"
    q = queue_state(c)
    today_ = {"work": is_work(d), "scheduled": i0 in sess, "status": "none", "closed": CLOSED.get(d, "")}
    if a:
        t = q.get(a["doc"]) or {"waiting": [], "running": [], "avg": 30}
        if a.get("end"): today_["status"] = "done"
        elif a.get("start"): today_["status"] = "running"
        else:
            today_["status"] = "waiting"
            pos = [i for i, w in enumerate(t["waiting"]) if w["pid"] == pid]
            if pos:
                today_["position"], today_["eta"] = pos[0] + 1, eta_min(t, pos[0])
                today_["called"] = bool(pos[0] == 0 and t["waiting"][0]["called"])
        today_["therapist"] = users.get(a["doc"], "")
        today_["qr"] = "RC1|%s|%s|%s|%s|%s" % (i0, a.get("code", ""), urllib.parse.quote(a.get("unit", ""), safe="-_.!~*'()"), urllib.parse.quote(users.get(a["doc"], ""), safe="-_.!~*'()"), a.get("t", ""))
        today_["code"] = a.get("code", "")
    else:
        ok_, why_ = selfcin_state(c, pid, ip)
        today_["cin"], today_["cinWhy"] = ok_, why_
    mine = sorted(((x["date"], i) for i, x in sess.items() if x["pid"] == pid), key=lambda z: z[0])
    base = cycle_base(p); due = cyc_due(base) if base else ""
    hist = []
    for dd, i in reversed([m for m in mine if m[0] < d or m[0] == d][-12:]):
        ai = att.get(i)
        hist.append({"date": dd, "status": "done" if ai and ai.get("end") else "left" if ai and ai.get("left") else "att" if ai else ("absent" if dd < d else "pending")})
    hist = sorted(hist + [{"date": dd, "status": "closed"} for dd in cx_dates(c, pid) if dd <= d], key=lambda z: z["date"], reverse=True)[:12]
    return {"name": p.get("name", ""), "fileNo": p.get("fileNo", ""), "unit": p.get("unit", ""), "therapist": users.get(p.get("doc"), ""), "weekly": p.get("weekly"), "status": p.get("st", ""),
            "today": today_, "upcoming": [dd for dd, i in mine if dd >= d][:14], "history": hist, "exam_due": due, "center": CENTER, "rate": rate_options(c, pid, att, alldocs(c, "rate")), "devask": dev_ask(c, pid), "progress": portal_progress(c, pid, p, att, sess), "goal": (p.get("plan") or {}).get("goal", "")}


def dev_ask(c, pid):
    out, n = [], ms()
    for r in c.execute("select id,data from docs where col='devuse' and json_extract(data,'$.pid')=? and json_extract(data,'$.ask')=1", (pid,)):
        d = json.loads(r[1]); a = getdoc(c, "att", r[0]) or {}
        if d.get("pat") or not a.get("end") or n - a["end"] > RATE_HOURS * 3600000: continue
        out.append({"id": r[0], "date": d["date"], "devices": [i["n"] for i in d["items"] if i.get("used")]})
    return sorted(out, key=lambda x: x["date"], reverse=True)[:3]


def dev_report(c, days=28):
    days = max(7, min(120, days)); lim = (datetime.strptime(today(), "%Y-%m-%d") - timedelta(days=days)).strftime("%Y-%m-%d"); cfg = devcfg(c)
    lim2 = max(lim, cfg["since"] or lim); users = {r["id"]: r["name"] for r in c.execute("select id,name from users")}
    rows = [dict(json.loads(r[1]), aid=r[0]) for r in c.execute("select id,data from docs where col='devuse'")]
    rows = [r for r in rows if r.get("date", "") >= lim2 and r.get("closed")]
    pts = alldocs(c, "patients"); th = {}
    def T(k): return th.setdefault(k, {"doc": k, "name": users.get(k, ""), "sessions": 0, "items": 0, "used": 0, "skip": 0, "why": {}, "dur": 0, "nrec": 0, "asked": 0, "answered": 0, "conf": 0})
    for r in rows:
        t = T(r.get("doc")); t["sessions"] += 1
        if "no_record" in (r.get("flags") or []): t["nrec"] += 1
        if "dur" in (r.get("flags") or []): t["dur"] += 1
        for i in r.get("items") or []:
            t["items"] += 1
            if i.get("used"): t["used"] += 1
            else: t["skip"] += 1; w = (i.get("why") or "—").split(" — ")[0]; t["why"][w] = t["why"].get(w, 0) + 1
        if r.get("ask"): t["asked"] += 1
        if r.get("pat"): t["answered"] += 1
        if r.get("conf"): t["conf"] += 1
    miss = 0
    have = {r["aid"] for r in rows}
    for i, a in alldocs(c, "att").items():
        if a.get("closed") and a.get("date", "") >= lim2 and i not in have and plan_devs(pts.get(a.get("pid")) or {}): miss += 1; T(a.get("doc"))["nrec"] += 1
    dev_ = {}
    for r in rows:
        for i in r.get("items") or []:
            x = dev_.setdefault(i["n"], {"n": i["n"], "used": 0, "skip": 0, "broken": 0}); x["used" if i.get("used") else "skip"] += 1
            if not i.get("used") and (i.get("why") or "").startswith(DEV_SKIP["broken"]): x["broken"] += 1
    conf = sorted(({"date": r["date"], "therapist": users.get(r.get("doc"), ""), "patient": (pts.get(r.get("pid")) or {}).get("name", ""), "devices": r["conf"]} for r in rows if r.get("conf")), key=lambda z: z["date"], reverse=True)[:15]
    out = sorted(th.values(), key=lambda z: z["name"])
    for t in out:
        t["rate"] = round(100 * t["used"] / t["items"]) if t["items"] else None
        t["why"] = sorted(({"w": k, "n": v} for k, v in t["why"].items()), key=lambda z: -z["n"])
    return {"days": days, "from": lim2, "on": cfg["on"], "therapists": out, "devices": sorted(dev_.values(), key=lambda z: z["n"]), "conflicts": conf, "missing": miss}


# ---------- تقدم الحالة والتوصيات ----------
MET = {"pain": ("الألم (0-10)", 0, 10, -1, 1.0), "rom": ("مدى الحركة (نسبة من الطبيعي %)", 0, 100, 1, 5.0), "strength": ("القوة العضلية (0-5)", 0, 5, 1, 0.5),
       "func": ("المقياس الوظيفي", 1, 4, -1, 1.0), "goal": ("إنجاز الهدف %", 0, 100, 1, 5.0)}
# مدى الحركة: جونيوميتر بالدرجات لكل مفصل/حركة/جهة، والنسبة تُحسب من القيم الطبيعية المرجعية (AAOS)
ROM_REF = {
    "shoulder": ("الكتف", True, {"flex": ("ثني", 180), "ext": ("بسط", 60), "abd": ("تبعيد", 180), "ir": ("دوران داخلي", 70), "er": ("دوران خارجي", 90)}),
    "elbow": ("الكوع", True, {"flex": ("ثني", 150), "pro": ("كَبّ", 80), "sup": ("بَطح", 80)}),
    "wrist": ("الرسغ", True, {"flex": ("ثني", 80), "ext": ("بسط", 70), "rad": ("انحراف كعبري", 20), "uln": ("انحراف زندي", 30)}),
    "hip": ("الورك", True, {"flex": ("ثني", 120), "ext": ("بسط", 30), "abd": ("تبعيد", 45), "add": ("تقريب", 30), "ir": ("دوران داخلي", 45), "er": ("دوران خارجي", 45)}),
    "knee": ("الركبة", True, {"flex": ("ثني", 135)}),
    "ankle": ("الكاحل", True, {"df": ("ثني ظهري", 20), "pf": ("ثني أخمصي", 50), "inv": ("انقلاب للداخل", 35), "ev": ("انقلاب للخارج", 15)}),
    "neck": ("الرقبة", False, {"flex": ("ثني", 45), "ext": ("بسط", 45), "lat": ("ميلان جانبي", 45), "rot": ("دوران", 60)}),
    "back": ("أسفل الظهر", False, {"flex": ("ثني", 60), "ext": ("بسط", 25), "lat": ("ميلان جانبي", 25), "rot": ("دوران", 30)}),
}
ROM_T = {"A": "فعّال", "P": "سلبي"}; ROM_SIDE = {"R": "يمين", "L": "يسار"}
ROM_TOL = 5   # درجات: أقل من هذا التغيّر = ثبات (هامش خطأ الجونيوميتر)


def rom_key(r): return "|".join((r["j"], r["mv"], r.get("s", ""), r["t"]))


def rom_label(r):
    jn, sided, mvs = ROM_REF[r["j"]]
    return "%s%s · %s (%s)" % (jn, " " + ROM_SIDE[r["s"]] if r.get("s") else "", mvs[r["mv"]][0], ROM_T[r["t"]])


def rom_clean(raw):
    """يتحقق من قراءات المدى ويعيد القائمة النظيفة (أو يرفع ValueError)."""
    if not isinstance(raw, list) or not raw: raise ValueError("أضف حركة واحدة على الأقل.")
    if len(raw) > 8: raise ValueError("حتى 8 حركات في التقييم الواحد.")
    out, seen = [], set()
    for x in raw:
        if not isinstance(x, dict): raise ValueError("قراءة غير صحيحة.")
        j, mv, t, sd = str(x.get("j") or ""), str(x.get("mv") or ""), str(x.get("t") or "A"), str(x.get("s") or "")
        if j not in ROM_REF or mv not in ROM_REF[j][2]: raise ValueError("مفصل أو حركة غير معروفة.")
        if t not in ROM_T: raise ValueError("اختر نوع المدى: فعّال أو سلبي.")
        if ROM_REF[j][1]:
            if sd not in ROM_SIDE: raise ValueError("حدّد الجهة (يمين/يسار) لـ" + ROM_REF[j][0] + ".")
        else: sd = ""
        try: dg = float(x.get("deg"))
        except Exception: raise ValueError("اكتب زاوية الحركة بالدرجات.")
        nm_ = ROM_REF[j][2][mv][1]
        if dg != int(dg) or not 0 <= dg <= nm_ + 30: raise ValueError("زاوية %s غير صحيحة (0-%d درجة)." % (ROM_REF[j][2][mv][0], nm_ + 30))
        r = {"j": j, "mv": mv, "s": sd, "t": t, "deg": int(dg)}
        if rom_key(r) in seen: raise ValueError("حركة مكررة في التقييم: " + rom_label(r))
        seen.add(rom_key(r)); out.append(r)
    return out


def rom_view(m):
    if not m.get("roms"): return m
    return dict(m, roms=[dict(r, lab=rom_label(r), nm=ROM_REF[r["j"]][2][r["mv"]][1]) for r in m["roms"]])


def rom_pct(roms): return round(sum(100.0 * min(r["deg"], ROM_REF[r["j"]][2][r["mv"]][1]) / ROM_REF[r["j"]][2][r["mv"]][1] for r in roms) / len(roms), 1)


FUNC_ST = {1: "قادر تمامًا", 2: "محدود ترفيهيًا", 3: "محدود مهنيًا وترفيهيًا", 4: "محدود حتى في الرعاية الذاتية"}   # المقياس الوظيفي: فئات اعتمدها الأطباء (الأقل أفضل)
GOAL_ST = {"no": "لم يتحقق", "part": "تحسّن جزئي", "yes": "تحقق"}   # حالة الهدف تُحكَم في إعادة التقييم الدوري بلا قيمة مستهدفة
CYC_DAYS, CYC_OLD, CYC_CUT, GRACE = 28, 30, "2026-12-04", 3   # دورة إعادة التقييم الدوري 28 يومًا (الدورات التي بدأت قبل CYC_CUT تبقى 30)، ومهلة الطبيب قبل إيقاف الجلسات
WIN_DAYS = 6   # نافذة إعادة التقييم: آخر أسبوع من الدورة
TEST_MODE = os.environ.get("RC_TEST_MODE") == "1"   # للاختبارات الآلية فقط


def cyc_due(base): return (datetime.strptime(base, "%Y-%m-%d") + timedelta(days=CYC_OLD if base < CYC_CUT else CYC_DAYS)).strftime("%Y-%m-%d")


def _addd(d, n): return (datetime.strptime(d, "%Y-%m-%d") + timedelta(days=n)).strftime("%Y-%m-%d")


def grace(c):
    """مهلة قرار الطبيب بعد موعد إعادة التقييم (أيام): إعداد المدير، افتراضيًا GRACE."""
    try: return max(0, min(14, int(mon_settings(c).get("grace_days", GRACE))))
    except Exception: return GRACE


def assess_date(c, pid, base):
    """تاريخ آخر تقييم مسجَّل في نافذة إعادة التقييم الحالية (آخر أسبوع من الدورة أو بعدها) أو None."""
    if not base: return None
    ws = _addd(cyc_due(base), -WIN_DAYS)
    ds = [x["date"] for x in live(prog_doc(c, pid)["m"]) if x["date"] >= ws]
    return max(ds) if ds else None


def last_att_map(c):
    """آخر تاريخ بدأت فيه جلسة لكل مريض (استعلام واحد بلا فكّ JSON لكل صف) — للاستعمال الجماعي."""
    m = {}
    for i, in c.execute("select id from docs where col='att' and json_extract(data,'$.start') is not null"):
        dt, _, pid = i.partition("_")
        if pid and dt > m.get(pid, ""): m[pid] = dt
    return m


def reeval_state(c, pid, p, la_map=None):
    """حالة إعادة التقييم للمعالج: none/wait/open/over/done مع الموعد وأيام الغياب. la_map: خريطة آخر حضور جاهزة (للحلقات الكبيرة)."""
    if not p or not p.get("completed") or p.get("st") != "نشط": return {"s": "none"}
    if not live(prog_doc(c, pid)["m"]): return {"s": "none"}   # التقييم الأولي لم يُسجَّل بعد (له مسار آخر)
    base = cycle_base(p)
    if not base: return {"s": "none"}
    due = cyc_due(base); ws = _addd(due, -WIN_DAYS); d = today()
    dd = lambda x: (datetime.strptime(x, "%Y-%m-%d") - datetime.strptime(d, "%Y-%m-%d")).days
    out = {"due": due, "ws": ws, "left": dd(due), "toOpen": dd(ws)}
    a_ = getdoc(c, "att", f"{d}_{pid}")
    out["here"] = bool(a_ and a_.get("start") and not a_.get("left"))   # المريض حاضر وبدأت جلسته اليوم
    if assess_date(c, pid, base): out["s"] = "done"
    elif d < ws: out["s"] = "wait"
    elif d <= due: out["s"] = "open"
    else: out["s"] = "over"
    if out["s"] in ("open", "over"):
        la = (la_map if la_map is not None else last_att_map(c)).get(pid, "")
        out["gone"] = (datetime.strptime(d, "%Y-%m-%d") - datetime.strptime(la, "%Y-%m-%d")).days if la else None
    return out


def meas_need(c, pid, before=None):
    """هل يلزم تقييم كامل في إغلاق الجلسة؟ "init" لا قياس سابق (التقييم الأولي). "month" (إعادة التقييم الدوري): آخر جلسة قبل موعد الفحص (نافذة آخر أسبوع من الدورة) ولم يُقَس فيها، أو فات الموعد. before: يُحتسب ما سُجّل قبل هذا الوقت فقط."""
    ms_ = [x for x in live(prog_doc(c, pid)["m"]) if before is None or x.get("at", 0) < before]
    if not ms_: return "init"
    p = getdoc(c, "patients", pid) or {}
    if not p.get("completed") or p.get("st") != "نشط": return None
    base = cycle_base(p)
    if not base: return None
    due = cyc_due(base); ws = _addd(due, -WIN_DAYS); d = today()
    if d < ws or any(x["date"] >= ws for x in ms_): return None
    if d > due: return "month"
    return None if any(x["pid"] == pid and d < x["date"] <= due for x in alldocs(c, "sess").values()) else "month"


# ---------- رقابة استخدام الأجهزة العلاجية (تجريبي: يشغّله المدير) ----------
DEV_MINS = {"العلاج بالموجات فوق الصوتية": 8, "العلاج الكهربائي": 15, "العلاج بالأشعة تحت الحمراء": 15, "العلاج بالموجات الصادمة": 10}   # المدة القياسية بالدقائق (يعدّلها المدير)
DEV_SKIP = {"broken": "تعطل الجهاز", "unfit": "لا يناسب حالة المريض اليوم", "refuse": "رفض المريض", "time": "ضيق الوقت", "other": "سبب آخر"}


def devcfg(c):
    d = getdoc(c, "settings", "devcfg") or {}
    mins = dict(DEV_MINS)
    for k, v in (d.get("mins") or {}).items():
        if isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= 120: mins[k] = v
    sm = d.get("sample", 4)
    return {"on": bool(d.get("on")), "sample": sm if isinstance(sm, int) and 0 <= sm <= 20 else 4, "mins": mins, "since": d.get("since", "")}


def dev_secret(c):
    s_ = getdoc(c, "settings", "devsecret")
    if not s_:
        s_ = {"k": secrets.token_hex(16)}
        tx = c.in_transaction
        if not tx: c.execute("begin immediate")
        c.execute("insert or replace into docs values('settings','devsecret',?)", (json.dumps(s_),))
        if not tx: c.execute("commit")
    return s_["k"]


def plan_devs(p):
    return [{"n": e.get("n"), "d": e.get("d", "")} for e in ((p.get("plan") or {}).get("devices") or []) if isinstance(e, dict) and e.get("n")]


def dev_hist(c, pid, days=28):
    lim = (datetime.strptime(today(), "%Y-%m-%d") - timedelta(days=days)).strftime("%Y-%m-%d")
    rows = [json.loads(r[0]) for r in c.execute("select data from docs where col='devuse' and json_extract(data,'$.pid')=?", (pid,))]
    rows = [r for r in rows if r.get("date", "") >= lim and r.get("closed")]
    per = {}
    for r in rows:
        for it in r.get("items") or []:
            x = per.setdefault(it["n"], {"n": it["n"], "used": 0, "skip": 0, "why": {}})
            if it.get("used"): x["used"] += 1
            else:
                x["skip"] += 1; w = (it.get("why") or "—").split(" — ")[0]; x["why"][w] = x["why"].get(w, 0) + 1
    return {"sessions": len(rows), "per": list(per.values()), "flags": sum(1 for r in rows if r.get("flags")), "conf": sum(1 for r in rows if r.get("conf")), "from": lim}


def dev_state(c, pid, p, u):
    cfg = devcfg(c); dv = plan_devs(p); aid = today() + "_" + pid
    rec = getdoc(c, "devuse", aid) if cfg["on"] else None
    mine = bool(u and u.get("role") == "معالج")
    names = {e["n"] for e in dv}
    out = {"on": cfg["on"], "devices": [dict(e, mins=cfg["mins"].get(e["n"], 0)) for e in dv] if cfg["on"] else [],
           "need": bool(cfg["on"] and dv and mine), "rec": rec if (rec and mine and rec.get("doc") == u["id"] and not rec.get("closed")) else None}
    out["done"] = bool(out["rec"] and names <= {i["n"] for i in out["rec"].get("items") or []})
    out["hist"] = dev_hist(c, pid) if cfg["on"] and u and u.get("role") != "معالج" else None
    return out


def dev_gap(c, did, old, uid):
    cfg = devcfg(c)
    if not cfg["on"]: return None
    p = getdoc(c, "patients", old.get("pid")) or {}; dv = [e["n"] for e in plan_devs(p)]
    if not dv: return None
    rec = getdoc(c, "devuse", did) or {}
    got = {i["n"] for i in rec.get("items") or []}
    miss = [n for n in dv if n not in got]
    if miss: return "سجّل استخدام الأجهزة العلاجية المقررة في الخطة (%s) قبل إغلاق الجلسة." % "، ".join(miss)
    return None


def dev_finalize(c, u, res):
    cfg = devcfg(c); pid = res.get("pid"); aid = res["date"] + "_" + pid
    p = getdoc(c, "patients", pid) or {}; dv = [e["n"] for e in plan_devs(p)]
    if not cfg["on"] or not dv: return
    mg = staff_ids(c, ("مدير",)); tn = (c.execute("select name from users where id=?", (res.get("doc"),)).fetchone() or [""])[0]; pn = p.get("name", "")
    rec = getdoc(c, "devuse", aid)
    if not rec:
        c.execute("insert or replace into docs values('devuse',?,?)", (aid, json.dumps({"pid": pid, "date": res["date"], "doc": res.get("doc"), "items": [], "flags": ["no_record"], "at": ms(), "closed": ms()}, ensure_ascii=False)))
        notify(c, mg, "dev", "", f"رقابة الأجهزة: أُغلقت جلسة المريض {pn} (المعالج {tn}) دون تسجيل أجهزة الخطة ({'، '.join(dv)}) بإغلاق استثنائي.")
        return
    flags = []; used = [i for i in rec.get("items") or [] if i.get("used")]
    need = sum(int(i.get("mins") or 0) for i in used); dur = (res.get("end", 0) - res.get("start", 0)) / 60000
    if need and dur + 0.5 < need:
        flags.append("dur"); notify(c, mg, "dev", "", f"رقابة الأجهزة: جلسة المريض {pn} للمعالج {tn} استغرقت {int(dur)} دقيقة بينما مجموع المدد القياسية للأجهزة المسجّلة {need} دقيقة.")
    h = int(hashlib.sha256((dev_secret(c) + aid).encode()).hexdigest(), 16)
    ask = bool(used) and cfg["sample"] > 0 and h % cfg["sample"] == 0
    rec.update(flags=flags, ask=ask, closed=ms(), dur=round(dur, 1))
    c.execute("insert or replace into docs values('devuse',?,?)", (aid, json.dumps(rec, ensure_ascii=False)))


def close_gap(c, pid, uid, st0):
    """ما ينقص لإغلاق الجلسة عاديًا: رسالة أو None. التقييم الكامل أولي/شهري فقط، وملاحظة الجلسة (التوصية) في كل جلسة."""
    pd = prog_doc(c, pid)
    need = meas_need(c, pid, st0)
    if need and not any(x.get("by") == uid and x.get("at", 0) >= st0 for x in live(pd["m"])):
        return "لم يُسجَّل التقييم الأولي بعد. هو من اختصاص الطبيب؛ إن تعذّر حضوره سجّله بدلًا عنه (يُوسَم «بدل الطبيب») قبل إغلاق الجلسة." if need == "init" else "حان موعد إعادة التقييم الدوري؛ سجّله قبل إغلاق الجلسة."
    if not any(x.get("by") == uid and x.get("at", 0) >= st0 for x in live(pd["r"])): return "اكتب ملاحظة الجلسة (توصية) قبل إغلاق الجلسة."
    return None


KINDS = ("تمرين منزلي", "احتياط", "تعديل الخطة", "متابعة", "أخرى")
VERD = {"تحسّن جيد": "improved", "تحسّن بطيء": "improved", "ثبات": "stable", "تراجع": "worse"}   # حكم الطبيب الشهري ← الحالة الآلية المقابلة
DEF_TPL = [
    {"t": "الالتزام بالبرنامج المنزلي", "k": "تمرين منزلي", "x": "الالتزام بالتمارين المنزلية المحددة في الخطة بانتظام بين الجلسات، وتسجيل أي ألم أو صعوبة أثناءها وإبلاغ المعالج بها."},
    {"t": "زيادة الاستجابة عند الثبات", "k": "تعديل الخطة", "x": "ثبات القياسات في عدة تقييمات متتالية: مراجعة الخطة العلاجية (نوع التمارين وشدتها وعددها) وإعادة التقييم من الطبيب."},
    {"t": "احتياط عند زيادة الألم", "k": "احتياط", "x": "عند زيادة الألم أو ظهور تورم أو تنميل: إيقاف التمرين المسبب وإبلاغ المعالج أو الطبيب في أقرب وقت."},
    {"t": "لا جديد — متابعة الخطة", "k": "متابعة", "x": "لا مستجدات في الحالة؛ متابعة الخطة العلاجية كما هي."},
    {"t": "تحسين الحضور", "k": "متابعة", "x": "انخفاض نسبة الحضور: التواصل مع المريض أو ولي أمره لمعرفة السبب ومعالجته (نقل، موعد، حالة صحية)."},
]


# ---------- تقييم التزام المريض بالحضور (نجوم 1-5) ----------
CM_DAYS = 56   # آخر 8 أسابيع
CM_MIN = 5     # أقل عدد جلسات مستحقة لإظهار التقييم


CX_REASONS = {"patient": "اعتذار المريض", "mistake": "جدولة بالخطأ", "ther": "طلب المعالج", "other": "أخرى"}


WALK_RSN = {"comp": "تعويض عن غياب", "emg": "حالة طارئة", "mis": "خطأ في الموعد", "oth": "غير ذلك"}


def walk_used(c, pid, d=None):
    """جلسات الأسبوع المحتسبة للمريض: كل حضور سُجّل فيه + الجلسات المجدولة القادمة (بعد اليوم). الجلسة الغائبة لا تُحتسب فيصح التعويض."""
    d = d or today(); a, z = wk(d)
    n = sum(1 for x in alldocs(c, "att").values() if x.get("pid") == pid and a <= x.get("date", "") <= z and not x.get("left"))
    return n + sum(1 for x in alldocs(c, "sess").values() if x.get("pid") == pid and d < x.get("date", "") <= z)


EXC_REASONS = {"left": "المريض غادر قبل التقييم", "medical": "تعذّر القياس لسبب طبي", "uncoop": "المريض رفض أو لم يتعاون", "center": "ظرف طارئ في المركز", "other": "أخرى"}
EXC_SHORT_MIN = 5
EARLY_REASONS = {"ill": "تعب أو إعياء المريض", "left": "غادر المريض", "emerg": "ظرف طارئ", "other": "أخرى"}


def exc_counts(c, doc):
    """عدّاد الإغلاق الاستثنائي للمعالج: اليوم، هذا الأسبوع، والسماحات الإضافية من المدير لهذا الأسبوع."""
    d0, ws = today(), week_start()
    day = wk = 0
    for x in alldocs(c, "excs").values():
        if x.get("doc") == doc:
            if x["date"] == d0: day += 1
            if x["date"] >= ws: wk += 1
    al = (getdoc(c, "alerts", f"excallow:{doc}:{ws}") or {}).get("n", 0)
    st = mon_settings(c)
    return {"day": day, "week": wk, "allow": al, "day_lim": st["exc_day"] + al, "week_lim": st["exc_week"] + al}


def week_start():
    return (now() - timedelta(days=(now().weekday() + 1) % 7)).strftime("%Y-%m-%d")


def cx_counts(c, pid=None, doc=None, by=None):
    """عدّادات الإلغاء: اعتذارات المريض هذا الشهر، وإلغاءات «طلب المعالج» هذا الأسبوع، والجدولة بالخطأ اليوم لموظف."""
    d0, ws, mo = today(), week_start(), today()[:7]
    pat = th = mi = 0
    for x in alldocs(c, "cancels").values():
        day = datetime.fromtimestamp(x["at"] / 1000).strftime("%Y-%m-%d")
        if x["reason"] == "patient" and x["pid"] == pid and day[:7] == mo: pat += 1
        if x["reason"] == "ther" and x["doc"] == doc and day >= ws: th += 1
        if x["reason"] == "mistake" and x["by"] == by and day == d0: mi += 1
    return pat, th, mi


def cx_info(c, u, sid):
    x = getdoc(c, "sess", sid)
    if not x: raise ValueError("الجلسة غير موجودة.")
    st = mon_settings(c); pat, th, mi = cx_counts(c, x["pid"], x["doc"], u["id"])
    tn = (c.execute("select name from users where id=?", (x["doc"],)).fetchone() or [""])[0]
    return {"pat": {"n": pat, "lim": st["cx_pat_month"]}, "ther": {"n": th, "lim": st["cx_ther_week"], "name": tn}, "mist": {"n": mi, "lim": st["cx_mist_day"]}}


def cx_do(c, u, sid, reason, note, override):
    x = getdoc(c, "sess", sid)
    if not x: raise ValueError("الجلسة غير موجودة.")
    if reason not in CX_REASONS: raise ValueError("اختر سبب الإلغاء.")
    note = str(note or "").strip()[:300]
    if reason == "other" and len(note) < 3: raise ValueError("اكتب سبب الإلغاء (3 أحرف على الأقل).")
    if x["date"] < today(): raise ValueError("لا يمكن إلغاء جلسة سابقة.")
    if getdoc(c, "att", sid): raise ValueError("لا يمكن إلغاء جلسة سُجّل حضورها (قيد التنفيذ أو منتهية).")
    st = mon_settings(c); pat, th, mi = cx_counts(c, x["pid"], x["doc"], u["id"])
    pn = (getdoc(c, "patients", x["pid"]) or {}).get("name", ""); tn = (c.execute("select name from users where id=?", (x["doc"],)).fetchone() or [""])[0]
    over = ovr = False; warn = ""
    if reason == "ther" and th >= st["cx_ther_week"]:
        if not (u["role"] == "مدير" and override):
            raise ValueError("بلغ %s حدّ إلغاءات «طلب المعالج» (%d في الأسبوع). إن كان يحتاج وقتًا فالأنسب تسجيل إجازة زمنية أو استراحة له. التجاوز للمدير فقط." % (tn, st["cx_ther_week"]))
        ovr = True
    if reason == "patient" and pat >= st["cx_pat_month"]:
        over = True
        warn = "تجاوز المريض حدّ الاعتذارات (%d في الشهر): يُحتسب هذا الاعتذار غيابًا وأُبلغ المدير." % st["cx_pat_month"]
    cid = secrets.token_hex(8)
    c.execute("insert into docs values('cancels',?,?)", (cid, json.dumps({"sid": sid, "date": x["date"], "pid": x["pid"], "doc": x["doc"], "by": u["id"], "at": ms(), "reason": reason, "note": note, "over": over, "ovr": ovr, "sess": x}, ensure_ascii=False)))
    c.execute("delete from docs where col='sess' and id=?", (sid,))
    pg = getdoc(c, "patients", x["pid"])
    if pg and pg.get("days"):
        pg["noGen"] = sorted(set((pg.get("noGen") or []) + [x["date"]]))[-60:]
        c.execute("update docs set data=? where col='patients' and id=?", (json.dumps(pg, ensure_ascii=False), x["pid"]))
    audit(c, u, "sess_cancel", x["pid"], f"{CX_REASONS[reason]} · {x['date']}" + (f" · {note}" if note else "") + (" · تجاوز المدير" if ovr else "") + (" · فوق الحد" if over else ""))
    mg = staff_ids(c, ("مدير",))
    if over: notify(c, mg, "cancel", x["pid"], f"المريض {pn} تجاوز حدّ الاعتذارات ({st['cx_pat_month']} في الشهر): اعتذار إضافي عن جلسة {x['date']} يُحتسب غيابًا.")
    if ovr: notify(c, mg, "cancel", x["pid"], f"{u['name']} تجاوز حدّ إلغاءات «طلب المعالج» عند {tn} (جلسة {pn} في {x['date']}).")
    if reason == "mistake" and mi + 1 == st["cx_mist_day"] + 1:
        notify(c, mg, "cancel", "", f"{u['name']} ألغى أكثر من {st['cx_mist_day']} جلسات «بالخطأ» اليوم؛ يُرجى المراجعة.")
    return {"ok": True, "warn": warn}


UNDO_MS = 10 * 60 * 1000


def cx_undo(c, u, sid):
    """تراجع عن إلغاء جلسة بالخطأ خلال 10 دقائق (من ألغاها أو المدير)."""
    row = None
    for i_, d_ in c.execute("select id,data from docs where col='cancels'"):
        j = json.loads(d_)
        if j.get("sid") == sid and (row is None or j.get("at", 0) > row[1].get("at", 0)): row = (i_, j)
    if not row: raise ValueError("لا يوجد إلغاء لهذه الجلسة.")
    cid, cx = row
    if u["role"] != "مدير" and cx.get("by") != u["id"]: raise ValueError("التراجع لمن ألغى الجلسة أو للمدير.")
    if ms() - cx.get("at", 0) > UNDO_MS: raise ValueError("انتهت مهلة التراجع (10 دقائق).")
    if not cx.get("sess"): raise ValueError("لا تتوفر بيانات الجلسة للاستعادة.")
    if getdoc(c, "sess", sid): raise ValueError("الجلسة موجودة بالفعل.")
    pid = cx["pid"]
    if not getdoc(c, "patients", pid): raise ValueError("المريض غير موجود.")
    c.execute("insert into docs values('sess',?,?)", (sid, json.dumps(cx["sess"], ensure_ascii=False)))
    c.execute("delete from docs where col='cancels' and id=?", (cid,))
    pg = getdoc(c, "patients", pid)
    if pg.get("noGen") and cx["date"] in pg["noGen"]:
        pg["noGen"] = [d for d in pg["noGen"] if d != cx["date"]]
        c.execute("update docs set data=? where col='patients' and id=?", (json.dumps(pg, ensure_ascii=False), pid))
    audit(c, u, "sess_uncancel", pid, f"تراجع عن إلغاء جلسة {cx['date']}")
    return {"ok": True}


_TL = threading.local()


def week_load(c, k, ex=None, cm=None):
    """(المقرر، المتوقع) لمعالج: المقرر = مجموع الجلسات الأسبوعية لمرضاه النشطين؛ المتوقع = كل مريض × نسبة حضوره (8 أسابيع)،
    ومن لا تكفي جلساته يُحتسب بمتوسط حضور المركز."""
    cm = cm if cm is not None else commit_map(c)
    known = [v["pct"] for v in cm.values() if v.get("stars") is not None]
    avg = (sum(known) / len(known) / 100) if known else 1.0
    rate = lambda pid: (cm[pid]["pct"] / 100) if cm.get(pid) and cm[pid].get("stars") is not None else avg
    w = e = 0.0
    for i, p in alldocs(c, "patients").items():
        if i != ex and p.get("doc") == k and p.get("st") == "نشط" and p.get("completed"):
            n = int(p.get("weekly") or 0); w += n; e += n * rate(i)
    return w, e, avg, rate


def cap_check(c, pid, old, w, by_doc=False):
    """يرجع رسالة رفض إن لم تتسع سعة معالج المريض الأسبوعية (بالحمل المتوقع) لـ w جلسات؛ ويجهّز إشعارًا للطبيب بالبدائل."""
    k = old.get("doc")
    if not k: return None
    cm = commit_map(c)
    bw, be, avg, rate = week_load(c, k, pid, cm)
    if bw + w <= WEEK_CAP: return None   # السعة قيد على الجدولة فتُقاس بالمقرر
    free = max(0, int(WEEK_CAP - bw))
    tn = (c.execute("select name from users where id=?", (k,)).fetchone() or ["المعالج"])[0]
    alts = []
    for r in c.execute("select id,name from users where role='معالج' and active=1 and unit=? and id!=?", (old.get("unit"), k)).fetchall():
        w2, e2, _, _ = week_load(c, r[0], None, cm)
        if w2 + w <= WEEK_CAP: alts.append(f"{r[1]} (متاح {int(WEEK_CAP - w2)})")
    key = f"capw:{pid}:{today()}"
    if getdoc(c, "alerts", key) is None:
        dr = old.get("dr") or old.get("createdBy")
        _TL.note = (key, [dr] if dr else staff_ids(c, ("مدير",)), f"تعذّر استكمال ملف المريض {old.get('name', '')}: لا طاقة أسبوعية لدى {tn} لـ {w} جلسات (المتاح {free} من سعة {WEEK_CAP}). " + ("بدائل في الوحدة: " + "، ".join(alts) + ". " if alts else "لا يوجد في الوحدة معالج متاح. ") + "يُرجى إعادة التعيين.")
    if by_doc: return f"لا طاقة لدى {tn} لـ {w} جلسات أسبوعيًا (المتاح: {free} من سعة {WEEK_CAP}). اختر معالجًا آخر في الوحدة أو عددًا أقل."
    return f"لا طاقة لدى {tn} لـ {w} جلسات أسبوعيًا (المتاح: {free} من سعة {WEEK_CAP}). أُبلغ الطبيب لإعادة تعيين المريض ثم يُستكمل الملف."


def cap_flush(c, u):
    n = getattr(_TL, "note", None); _TL.note = None
    if not n: return
    c.execute("begin immediate")
    try:
        c.execute("insert or replace into docs values('alerts',?,?)", (n[0], json.dumps({"at": ms()})))
        notify(c, n[1], "assign_cap", "", n[2]); c.execute("commit")
    except Exception:
        c.execute("rollback")


def commit_map(c):
    """التزام كل مريض: من الجلسات المجدولة التي حل موعدها خلال آخر 8 أسابيع. النجوم = 1 + 4 × نسبة الحضور."""
    d = today(); start = (now() - timedelta(days=CM_DAYS)).strftime("%Y-%m-%d")
    att = {r[0] for r in c.execute("select id from docs where col='att' and id>=?", (start,))}
    per, fz = {}, frozen_dates(c)
    for i, raw in c.execute("select id,data from docs where col='sess' and json_extract(data,'$.date')>=? and json_extract(data,'$.date')<?", (start, d)):
        x = json.loads(raw)
        if x["date"] in fz: continue
        e = per.setdefault(x["pid"], [0, 0])
        e[0] += 1; e[1] += i in att
    for x in alldocs(c, "cancels").values():
        if x.get("over") and x["reason"] == "patient" and start <= x["date"] < d and x["date"] not in fz:
            per.setdefault(x["pid"], [0, 0])[0] += 1
    out = {}
    for pid, (n, got) in per.items():
        out[pid] = {"n": n, "pct": round(100.0 * got / n), "stars": round(1 + 4.0 * got / n, 1) if n >= CM_MIN else None}
    return out


def plain_n(n):
    n = re.sub(r"^\s*(د\s*\.|د\s+|(ال)?(دكتور|دكتورة|طبيب|طبيبة|معالج|معالجة)\s+)", "", str(n or ""))
    return n.strip()


def pending_close(c, uid, skip=None):
    for i2, a2 in alldocs(c, "att").items():
        if i2 != skip and a2.get("doc") == uid and a2.get("date") == today() and a2.get("pend") and not a2.get("closed"):
            return (getdoc(c, "patients", a2.get("pid")) or {}).get("name", "")
    return None


def prog_doc(c, pid): return getdoc(c, "prog", pid) or {"m": [], "r": []}


def live(lst): return [x for x in lst if not x.get("void")]   # العناصر الملغاة تبقى في السجل ولا تدخل الحسابات


def num(v, lo, hi):
    if v is None or str(v).strip() == "": return None
    try: x = float(v)
    except Exception: raise ValueError("قيمة غير صحيحة.")
    if not lo <= x <= hi: raise ValueError("القيمة خارج النطاق (%g-%g)." % (lo, hi))
    return round(x, 1)


def trend_of(ms_):
    """اتجاه كل مقياس بين أول تقييم وآخر تقييم، وهل هناك ثبات في آخر 3 تقييمات."""
    out = {}
    for k, (lab, lo, hi, sgn, tol) in MET.items():
        if k == "rom":   # لكل حركة (مفصل/جهة/نوع) اتجاهها بالدرجات
            per = {}
            for m_ in ms_:
                for r in m_.get("roms") or []: per.setdefault(rom_key(r), []).append((m_["date"], r))
            for kk, lst in per.items():
                f, l = lst[0][1]["deg"], lst[-1][1]["deg"]; d = l - f
                out["rom|" + kk] = {"label": "مدى الحركة: " + rom_label(lst[-1][1]), "first": "\u2066%d°\u2069" % f, "last": "\u2066%d°\u2069" % l, "n": len(lst), "state": "improved" if d >= ROM_TOL else "worse" if d <= -ROM_TOL else "stable", "series": [{"d": a, "v": b["deg"]} for a, b in lst][-30:]}
            continue
        vals = [(m_["date"], m_[k]) for m_ in ms_ if m_.get(k) is not None]
        if not vals: continue
        f, l = vals[0][1], vals[-1][1]
        d = round((l - f) * sgn, 1)
        if k == "func": f, l = FUNC_ST.get(int(f), f), FUNC_ST.get(int(l), l)
        out[k] = {"label": lab, "first": f, "last": l, "n": len(vals), "state": "improved" if d >= tol else "worse" if d <= -tol else "stable", "series": [{"d": a, "v": b} for a, b in vals][-30:]}
    return out


def overall_of(tr):
    """القراءة الآلية العامة من قياسات المعالج: improved / stable / worse (أو None إن لم يتوفر قياسان)."""
    tm = [v for v in tr.values() if v["n"] >= 2]
    if not tm: return None
    imp = sum(1 for v in tm if v["state"] == "improved"); wr = sum(1 for v in tm if v["state"] == "worse")
    return "worse" if wr and not imp else "improved" if imp * 2 >= len(tm) and not wr else "stable"


NORM_TXT = "سير الجلسة طبيعي دون ملاحظات"


def recs_for(u, rs):
    """من يرى ماذا: «سير طبيعي» لا تظهر لأحد. المعالج يرى ما عداها. الطبيب توصياته وملاحظات المعالجين المفعّلة له. المدير توصيات الطبيب فقط. الاستقبال لا شيء."""
    rs = [x for x in rs if not (x.get("norm") or x.get("text") == NORM_TXT)]
    r_ = u["role"]
    if r_ == "معالج": return rs
    if r_ == "طبيب": return [x for x in rs if x.get("role") == "طبيب" or x.get("dr", True)]
    if r_ == "مدير": return [x for x in rs if x.get("role") == "طبيب"]
    return []


def dr_of(c, p):
    x = p.get("dr") or p.get("createdBy")
    r = c.execute("select 1 from users where id=? and role='طبيب' and active=1", (x,)).fetchone() if x else None
    return x if r else None


def recs_view(rs):
    """التوصيات الأحدث أولًا؛ توصية المعالج تُعدّ مستبدَلة إن كتب الطبيب لاحقًا توصية من نوعها."""
    docs = [r for r in rs if not r.get("void") and r.get("role") == "طبيب"]
    out = []
    for r in sorted(rs, key=lambda x: -x["at"]):
        sup = not r.get("void") and r.get("role") != "طبيب" and any(d["kind"] == r["kind"] and d["at"] > r["at"] for d in docs)
        out.append(dict(r, sup=True) if sup else r)
    return out


def stagnant(ms_):
    last = ms_[-3:]
    if len(last) < 3: return False
    seen = False
    for k, (lab, lo, hi, sgn, tol) in MET.items():
        v = [m_[k] for m_ in last if m_.get(k) is not None]
        if len(v) >= 2:
            seen = True
            if (v[-1] - v[0]) * sgn >= tol: return False
    return seen


def progress_of(c, pid, p, att=None, sess=None, u=None):
    pd = prog_doc(c, pid); d = today()
    ms_ = sorted(live(pd["m"]), key=lambda x: (x["date"], x["at"]))
    allm = sorted(pd["m"], key=lambda x: (x["date"], x["at"]))
    att = att if att is not None else alldocs(c, "att"); sess = sess if sess is not None else alldocs(c, "sess")
    past = [(x["date"], i) for i, x in sess.items() if x["pid"] == pid and x["date"] < d]
    got = sum(1 for dd, i in past if i in att)
    d28 = (datetime.strptime(d, "%Y-%m-%d") - timedelta(days=28)).strftime("%Y-%m-%d")
    r28 = [(dd, i) for dd, i in past if dd >= d28]
    rate = round(100.0 * got / len(past)) if past else None
    rate28 = round(100.0 * sum(1 for dd, i in r28 if i in att) / len(r28)) if r28 else None
    base = p.get("completedAt") and datetime.fromtimestamp(p["completedAt"] / 1000).strftime("%Y-%m-%d") or p.get("reg")
    weeks = max(0, (datetime.strptime(d, "%Y-%m-%d") - datetime.strptime(base, "%Y-%m-%d")).days // 7) if base else 0
    done = sum(1 for i in att if att[i]["pid"] == pid and att[i].get("end"))
    alerts = []
    if rate28 is not None and len(r28) >= 3 and rate28 < 60: alerts.append({"k": "attendance", "t": "انخفاض الحضور: %d%% خلال آخر 4 أسابيع." % rate28})
    if stagnant(ms_): alerts.append({"k": "stagnant", "t": "ثبات القياسات في آخر 3 تقييمات دون تحسن. يُنصح بمراجعة الخطة العلاجية."})
    rev_ = reeval_state(c, pid, p)
    if rev_["s"] == "over":   # التنبيه مرتبط بموعد الدورة نفسه (لا بعدد أيام ثابت يسبقه فيناقضه)
        alerts.append({"k": "overdue", "t": "فات موعد إعادة التقييم الدوري (%s) ولم يُسجَّل التقييم." % rev_["due"]})
    tr_ = trend_of(ms_); allr = recs_view(recs_for(u, pd["r"]) if u else pd["r"])[:80]
    return {"measures": [rom_view(x) for x in ms_[-40:]], "trend": tr_, "recs": [r for r in allr if not r.get("void") and not r.get("sup")][:60], "allm": [rom_view(x) for x in allm[-60:]], "allr": allr, "auto": overall_of(tr_), "mreview": p.get("mreview"), "rate": rate, "rate28": rate28, "weeks": weeks, "done": done,
            "alerts": alerts, "stagnant": stagnant(ms_), "mneed": meas_need(c, pid), "rev": rev_, "goalSt": GOAL_ST, "funcSt": FUNC_ST, "romRef": {j: {"n": v[0], "sd": v[1], "mv": {m: [a, b] for m, (a, b) in v[2].items()}} for j, v in ROM_REF.items()},
            "mine": [{"at": x["at"]} for x in pd["r"] if u and x.get("by") == u["id"] and not x.get("void")], "dev": dev_state(c, pid, p, u)}


def prog_access(c, u, pid):
    p = getdoc(c, "patients", pid)
    if not p: return None, "المريض غير موجود."
    if u["role"] in ("طبيب", "مدير"): return p, None
    if u["role"] == "معالج" and (p.get("doc") == u["id"] or any(a.get("pid") == pid and a.get("doc") == u["id"] for a in alldocs(c, "att").values())): return p, None
    return None, "ليست لديك صلاحية تسجيل التقدم لهذا المريض."


def patient_file(c, u, pid):
    """ملف المريض الكامل: الخطة، السجل، الجلسات، الملاحظات، الفحوصات. المعالج يرى مرضاه فقط وبلا بيانات الاتصال."""
    p = getdoc(c, "patients", pid)
    if not p: return None, "المريض غير موجود."
    sess, att, notes, rvs = (alldocs(c, k) for k in ("sess", "att", "notes", "reviews"))
    users = {r["id"]: r["name"] for r in c.execute("select id,name from users")}
    docids = {r["id"] for r in c.execute("select id from users where role='طبيب'")}
    mine = [(i, x) for i, x in sess.items() if x["pid"] == pid]
    if u["role"] == "معالج" and p.get("doc") != u["id"] and not any(x["doc"] == u["id"] for i, x in mine): return None, "ليست لديك صلاحية على هذا الملف."
    d = today()
    rows = []
    for i, x in sorted(mine, key=lambda z: z[1]["date"], reverse=True)[:60]:
        a = att.get(i)
        rows.append({"id": i, "can_cancel": u["role"] in ("استقبال", "مدير") and x["date"] >= d and not a, "date": x["date"], "therapist": users.get(x["doc"], ""), "status": "done" if a and a.get("end") else "left" if a and a.get("left") else "att" if a else ("absent" if x["date"] < d else "pending"),
                     "start": (a or {}).get("start"), "end": (a or {}).get("end")})
    rows += [{"id": "cx_" + dd, "can_cancel": False, "date": dd, "therapist": "", "status": "closed", "start": None, "end": None} for dd in cx_dates(c, pid) if dd <= d]
    rows += [{"id": "cxo_" + k_, "can_cancel": False, "date": x_["date"], "therapist": "", "status": "absent", "start": None, "end": None} for k_, x_ in alldocs(c, "cancels").items() if x_.get("over") and x_["reason"] == "patient" and x_["pid"] == pid and x_["date"] <= d]
    rows.sort(key=lambda z: z["date"], reverse=True)
    out = {"id": pid, "name": p.get("name", ""), "fileNo": p.get("fileNo", ""), "st": p.get("st", ""), "unit": p.get("unit", ""), "sex": p.get("sex", ""), "age": p.get("age", ""),
           "dx": p.get("dx", ""), "weekly": p.get("weekly"), "wkDr": p.get("wkDr"), "completed": bool(p.get("completed")), "unlock": ({"wk": p["unlock"].get("wk"), "src": p["unlock"].get("src")} if p.get("unlock") else None), "reg": regdate(p), "hist": p.get("hist", ""), "guard": p.get("guard", ""), "doc": p.get("doc", ""), "therapist": users.get(p.get("doc"), ""), "doctor": users.get(p.get("dr") or p.get("createdBy"), "") if (p.get("dr") or p.get("createdBy")) in docids else "",
           "completed": bool(p.get("completed")), "plan": p.get("plan") or {}, "planAt": p.get("planAt"), "planBy": users.get(p.get("planBy"), ""),
           "checks": [ch for ch in (p.get("checks") or []) if isinstance(ch, dict)][-20:],
           "statusLog": [dict(x, by=users.get(x.get("by"), "")) for x in (p.get("statusLog") or [])][-20:],
           "sessions": rows,
           "notes": [{"at": n["at"], "by": users.get(n["doc"], ""), "text": n["text"]} for n in sorted((n for n in notes.values() if n["pid"] == pid), key=lambda z: -z["at"])[:50]],
           "reviews": [{"base": r["base"], "due": r["due"], "state": r["state"], "decision": r.get("decision", ""), "dtext": r.get("dtext", "")} for r in sorted((r for r in rvs.values() if r["pid"] == pid), key=lambda z: z["base"], reverse=True)[:12]]}
    out["progress"] = progress_of(c, pid, p, att, sess, u)
    if u["role"] == "معالج":
        out["progress"]["drseen"] = max([(getdoc(c, "recseen", d_ + "_" + pid) or {}).get("at", 0) for d_ in docids] or [0])
    if u["role"] == "طبيب":
        seen = (getdoc(c, "recseen", u["id"] + "_" + pid) or {}).get("at", 0)
        out["progress"]["unread"] = sum(1 for r_ in out["progress"]["recs"] if r_.get("role") != "طبيب" and r_["at"] > seen)
    out["commit"] = commit_map(c).get(pid) or {"n": 0, "pct": None, "stars": None}
    out["progress"]["by"] = {r_["id"]: r_["name"] for r_ in c.execute("select id,name from users")}
    if u["role"] != "معالج": out.update(phone=p.get("phone", ""), emerg=p.get("emerg", ""), addr=p.get("addr", ""))
    return out, None


def backup_cfg(c):
    st = getdoc(c, "settings", "backup") or {}
    return {"dir": st.get("dir") or os.environ.get("RC_BACKUP_DIR") or str(ROOT / "backups"), "time": st.get("time") or os.environ.get("RC_BACKUP_TIME", "13:30"),
            "time2": st["time2"] if "time2" in st else os.environ.get("RC_BACKUP_TIME2", "14:11"),
            "keep": int(st.get("keep") or os.environ.get("RC_BACKUP_KEEP", 60)), "last_ok": st.get("last_ok"), "last_try": st.get("last_try"), "error": st.get("error", ""),
            "file": st.get("file", ""), "size": st.get("size", 0), "verify": st.get("verify")}


def verify_backup(path, live=None):
    """فحص نسخة احتياطية كأنها ستُستعاد: تُفتح للقراءة فقط، فحص سلامة كامل، الجداول الأساسية، قراءة كل المستندات، ومقارنة الأعداد بالقاعدة الحية."""
    r = {"at": ms(), "file": Path(path).name, "ok": False, "msg": "", "counts": {}}
    try:
        p = Path(path)
        if not p.is_file(): raise RuntimeError("ملف النسخة غير موجود.")
        d = sqlite3.connect("file:%s?mode=ro" % p.as_posix(), uri=True)
        try:
            chk = d.execute("pragma integrity_check").fetchone()[0]
            if chk != "ok": raise RuntimeError("فحص السلامة فشل: " + str(chk)[:100])
            tabs = {x[0] for x in d.execute("select name from sqlite_master where type='table'")}
            for t in ("users", "docs"):
                if t not in tabs: raise RuntimeError("جدول ناقص في النسخة: " + t)
            if not d.execute("select count(*) from users where role='مدير' and active=1").fetchone()[0]: raise RuntimeError("لا يوجد مدير فعّال في النسخة.")
            cnt = {k: n for k, n in d.execute("select col,count(*) from docs group by col")}
            for (data,) in d.execute("select data from docs where col in ('patients','att','sess','prog','reviews')"): json.loads(data)   # كل المستندات قابلة للقراءة
            r["counts"] = {k: cnt.get(k, 0) for k in ("patients", "att", "sess", "prog", "reviews")}
        finally: d.close()
        if live is not None:
            lc = {k: n for k, n in live.execute("select col,count(*) from docs group by col")}
            for k in ("patients", "att", "sess"):
                l_, b_ = lc.get(k, 0), cnt.get(k, 0)
                if l_ >= 20 and b_ < l_ * 0.9: raise RuntimeError(f"النسخة أصغر بكثير من الحية في «{k}» ({b_} من {l_}).")
        r["ok"] = True; r["msg"] = "النسخة سليمة وقابلة للاستعادة."
    except Exception as e: r["msg"] = str(e)[:200]
    return r


def do_backup(c):
    """نسخة احتياطية آمنة أثناء عمل الخادم مع فحص سلامة وحذف الأقدم من keep يومًا؛ تُسجَّل النتيجة في الإعدادات."""
    cfg, st = backup_cfg(c), (getdoc(c, "settings", "backup") or {})
    try:
        dest = Path(cfg["dir"]); dest.mkdir(parents=True, exist_ok=True)
        out = dest / ("rehab-%s.db" % datetime.now().strftime("%Y%m%d-%H%M%S"))
        src, dst = sqlite3.connect(DB), sqlite3.connect(str(out))
        src.backup(dst); ok = dst.execute("pragma integrity_check").fetchone()[0]; src.close(); dst.close()
        if ok != "ok":
            out.unlink(); raise RuntimeError("فشل فحص سلامة النسخة: " + str(ok))
        for f in dest.glob("rehab-*.db"):
            if time.time() - f.stat().st_mtime > cfg["keep"] * 86400: f.unlink()
        st.update(last_ok=ms(), last_try=ms(), error="", file=out.name, size=out.stat().st_size)
        st["verify"] = verify_backup(out, c)
        c.execute("insert or replace into docs values('settings','backup',?)", (json.dumps(st, ensure_ascii=False),))
        return out
    except Exception as e:
        st.update(last_try=ms(), error=str(e)[:300])
        c.execute("insert or replace into docs values('settings','backup',?)", (json.dumps(st, ensure_ascii=False),))
        raise


def run_backup_if_due():
    """نسختان يوميتان (time وtime2؛ الثانية اختيارية). تُتتبَّع كل نسخة بتاريخ نجاحها، وعند الفشل تُعاد المحاولة كل ساعة."""
    c = conn(); cfg = backup_cfg(c); n = now(); d0 = today()
    mg = [r[0] for r in c.execute("select id from users where role='مدير' and active=1")]
    def alert(key, text):
        if getdoc(c, "alerts", key) is None:
            c.execute("insert into docs values('alerts',?,?)", (key, json.dumps({"at": ms()})))
            c.execute("begin immediate"); notify(c, mg, "monitor", "", text); c.execute("commit")
    for k, tv in (("t1", cfg["time"]), ("t2", cfg["time2"])):
        if not tv: continue
        try: hh, mm = (int(x) for x in tv.split(":"))
        except Exception: continue
        if n.hour * 60 + n.minute < hh * 60 + mm: continue
        st = getdoc(c, "settings", "backup") or {}
        if (st.get("slots") or {}).get(k) == d0: continue
        if cfg["error"] and (cfg["last_try"] or 0) > ms() - 3600000: continue          # عند الفشل: أعد المحاولة كل ساعة
        try:
            do_backup(c)
            st = getdoc(c, "settings", "backup") or {}
            if not (st.get("verify") or {}).get("ok"): alert("bkv:" + d0, "رقابة: نسخة اليوم لم تجتز فحص الاستعادة — " + str((st.get("verify") or {}).get("msg", ""))[:150])
            sl = st.setdefault("slots", {}); sl[k] = d0
            ds = st.setdefault("days", []); 
            if d0 not in ds: ds.append(d0)
            st["days"] = ds[-30:]
            c.execute("insert or replace into docs values('settings','backup',?)", (json.dumps(st, ensure_ascii=False),))
            cfg = backup_cfg(c)
        except Exception as e:
            alert("bk:" + d0, "رقابة: فشل النسخ الاحتياطي التلقائي — " + str(e)[:150])
    # نسخة فائتة: آخر يوم دوام سابق لم تنجح فيه أي نسخة (مثلًا كان الجهاز مطفأً وقت النسخ)
    st = getdoc(c, "settings", "backup") or {}
    if st.get("days") and is_work(d0) and n.hour * 60 + n.minute >= 9 * 60:
        dd = datetime.strptime(d0, "%Y-%m-%d")
        for i in range(1, 8):
            x = (dd - timedelta(days=i)).strftime("%Y-%m-%d")
            if is_work(x):
                if x not in st["days"] and x > min(st["days"]):
                    alert("bkmiss:" + x, "رقابة: لم تُؤخذ نسخة احتياطية في يوم الدوام " + x + " (ربما كان الجهاز مطفأً وقت النسخ).")
                break


def notify(c, uids, typ, pid, text):
    text = re.sub(r"(?<![\u0600-\u06FF])د\.\s*", "", text)   # الأسماء بلا لقب «د.»
    for to in uids:
        c.execute("insert into docs values('notifs',?,?)", (secrets.token_hex(8), json.dumps({"to": to, "type": typ, "pid": pid, "text": text, "at": ms(), "read": False}, ensure_ascii=False)))
    c.execute("delete from docs where col='notifs' and json_extract(data,'$.at')<?", (ms() - 60 * 86400000,))
    c.execute("delete from docs where col='remind' and json_extract(data,'$.at')<?", (ms() - 60 * 86400000,))


TL_CAP, BRK_MIN, BRK_MAX, BRK_GAP, TL_GRACE = 120, 15, 2, 60, 10    # أقصى إجازة زمنية يوميًا (د)، مدة الاستراحة، عدد الاستراحات يوميًا، أقل فاصل بينهما (د)


def hm(v):
    m = re.match(r"^(\d{1,2}):(\d{2})$", str(v or ""))
    if not m: return None
    h, mi = int(m[1]), int(m[2])
    return h * 60 + mi if h < 24 and mi < 60 else None


def day_ms(d, mn): return int(datetime.strptime(d, "%Y-%m-%d").timestamp() * 1000) + mn * 60000
def hhmm(t): return datetime.fromtimestamp(t / 1000).strftime("%H:%M")


def tl_docs(c, d=None):
    return [json.loads(r[0]) for r in c.execute("select data from docs where col='tleaves' and json_extract(data,'$.date')=?", (d or today(),))]


def tl_active(c, k, kind=None, docs=None):
    """إجازة زمنية معتمدة أو استراحة جارية الآن للمعالج k."""
    n = ms()
    return [x for x in (docs if docs is not None else tl_docs(c)) if x["doc"] == k and (kind is None or x["kind"] == kind) and x["status"] in ("approved", "active") and x["s"] <= n < x["e"]]


def retract_calls(c, u, k, why):
    """يسحب الاستدعاء عن المرضى المستدعين الذين لم تبدأ جلساتهم (عند استراحة/إجازة زمنية للمعالج)."""
    d, n_ = today(), 0
    for i, a in list(alldocs(c, "att").items()):
        if a.get("doc") == k and a.get("date") == d and not a.get("start") and a.get("callAt"):
            a["callAt"] = 0; a["callN"] = 0
            c.execute("update docs set data=? where col='att' and id=?", (json.dumps(a, ensure_ascii=False), i)); n_ += 1
            audit(c, u, "call_retract", i, why)
    return n_


def auto_call_next(c, u, k, why):
    """يستدعي أول المنتظرين عند المعالج k إن كان متاحًا (لا جلسة جارية ولا إجازة/استراحة)."""
    t = queue_state(c).get(k) or {"waiting": [], "running": []}
    if t.get("leave") or t.get("away") or t["running"] or not t["waiting"] or t["waiting"][0]["called"]: return False
    npid = t["waiting"][0]["pid"]; nid = f"{today()}_{npid}"; na = getdoc(c, "att", nid)
    if not na or exam_block(c, npid): return False
    na["callN"] = na.get("callN", 0) + 1; na["callAt"] = ms()
    c.execute("update docs set data=? where col='att' and id=?", (json.dumps(na, ensure_ascii=False), nid))
    audit(c, u, "call_auto", nid, why); return True


def start_break(c, u, k):
    n = ms(); d0 = today()
    if not is_work(d0): raise ValueError("اليوم ليس يوم دوام.")
    if any(l["doc"] == k and l["from"] <= d0 <= l["to"] for l in alldocs(c, "leaves").values()): raise ValueError("أنت في إجازة اليوم.")
    if tl_active(c, k): raise ValueError("أنت في إجازة زمنية أو استراحة الآن.")
    if any(a.get("doc") == k and a.get("date") == d0 and a.get("start") and not a.get("end") for a in alldocs(c, "att").values()): raise ValueError("أنهِ جلستك الجارية ثم ابدأ الاستراحة.")
    bs = [x for x in tl_docs(c) if x["doc"] == k and x["kind"] == "break" and x["status"] in ("active", "ended")]
    if len(bs) >= BRK_MAX: raise ValueError("استنفدت استراحات اليوم (%d). للمزيد قدّم طلب إجازة زمنية." % BRK_MAX)
    if bs and n - max(x["e"] for x in bs) < BRK_GAP * 60000: raise ValueError("يجب أن يمر %d دقيقة على الأقل بين استراحتين." % BRK_GAP)
    e = n + BRK_MIN * 60000
    tl_save(c, {"id": secrets.token_hex(8), "kind": "break", "doc": k, "date": d0, "s": n, "e": e, "status": "active", "at": n, "by": k, "byName": u["name"]})
    audit(c, u, "break_start", k, f"حتى {hhmm(e)}")
    r_ = retract_calls(c, u, k, "بدء استراحة المعالج")
    notify(c, staff_ids(c, ("استقبال",)), "tleave", "", f"المعالج {u['name']} في استراحة {BRK_MIN} دقيقة حتى {hhmm(e)} (لا يُنقل مرضاه، ويُضاف الوقت لتقدير انتظارهم)." + (f" سُحب استدعاء {r_} مريض وعادوا للطابور." if r_ else ""))
    return e


def tl_save(c, x): c.execute("insert or replace into docs values('tleaves',?,?)", (x["id"], json.dumps(x, ensure_ascii=False)))


def staff_ids(c, roles):
    return [r[0] for r in c.execute("select id,role from users where active=1") if r[1] in roles]


NS_MIN, NS_SNOOZE, NS_MAX_SNOOZE = 30, 15, 2     # دقائق الانتظار قبل التنبيه، ومدة «سيصل قريبًا»، وأقصى مرات التأجيل


def noshow_list(c, ignore_snooze=False):
    """معالجون لديهم مرضى ينتظرون أكثر من 30 دقيقة دون جلسة جارية أو استدعاء أو إنهاء خلال تلك المدة."""
    d, n = today(), ms()
    if not is_work(d) or tmin() >= CLOSE: return []
    att = [a for a in alldocs(c, "att").values() if a.get("date") == d]
    lv = list(alldocs(c, "leaves").values())
    mid = int(datetime.strptime(d, "%Y-%m-%d").timestamp() * 1000)
    tld, out = tl_docs(c), []
    shift_ms = shift_start_ms(c)
    for k, nm_, un in c.execute("select id,name,unit from users where role='معالج' and active=1").fetchall():
        if any(l["doc"] == k and l["from"] <= d <= l["to"] for l in lv) or tl_active(c, k, None, tld): continue
        A = [a for a in att if a.get("doc") == k and not a.get("left")]
        wait = [a for a in A if not a.get("start")]
        if not wait or any(a.get("start") and not a.get("end") for a in A): continue
        first = max(min(max(a["at"], a.get("skipAt", 0)) for a in wait), shift_ms)   # العدّ لا يبدأ قبل بداية الدوام الرسمي
        base = max([first] + [a.get(x, 0) for a in A for x in ("start", "end", "callAt", "movedAt")] + [x["e"] for x in tld if x["doc"] == k and x["e"] <= n and x["status"] in ("approved", "active", "ended")])
        if n - base < NS_MIN * 60000: continue
        key = f"ns:{d}:{k}"; st = getdoc(c, "alerts", key) or {}
        if st.get("base") and base > st["base"]: st = {}      # حدث نشاط بعد التنبيه السابق: يبدأ العدّ من جديد
        if not ignore_snooze and st.get("until", 0) > n: continue
        logged = c.execute("select 1 from audit where uid=? and action='login' and ts>=? limit 1", (k, mid)).fetchone() is not None
        out.append({"doc": k, "name": nm_, "unit": un or "", "n": len(wait), "mins": int((n - first) / 60000), "snoozes": st.get("n", 0), "can_snooze": st.get("n", 0) < NS_MAX_SNOOZE, "logged": logged, "base": base, "key": key, "st": st})
    return out


def autoabs_cfg(c):
    st = getdoc(c, "settings", "autoabs") or {}
    return {"on": bool(st.get("on", True)), "mins": min(max(int(st.get("mins", 45)), 30), 120)}


def run_noshow():
    c = conn(); c.execute("begin immediate")
    try:
        n = ms()
        for it in noshow_list(c):
            st = it["st"]
            cf_ = autoabs_cfg(c)
            if cf_["on"] and not it["logged"] and it["mins"] >= cf_["mins"]:
                # ملاذ أخير: معالج لم يسجّل دخوله اليوم وينتظره مرضى فوق المدة التي حدّدها المدير: غياب غير مسجَّل + نقل تلقائي
                k_ = it["doc"]; lid = secrets.token_hex(8); d_ = today()
                c.execute("insert into docs values('leaves',?,?)", (lid, json.dumps({"doc": k_, "from": d_, "to": d_, "reason": f"غياب غير مسجَّل (نقل تلقائي بعد {it['mins']} دقيقة انتظار)", "status": "approved", "at": n, "by": "system", "emerg": True, "auto": True, "id": lid}, ensure_ascii=False)))
                moved, stuck = reassign_waiting(c, k_)
                audit(c, {"id": "system", "name": "النظام", "role": "نظام"}, "absence_auto", k_, f"نُقل {moved} · عالق {sum(stuck.values())}")
                notify(c, staff_ids(c, ("مدير", "استقبال")), "noshow", "", f"نقل تلقائي: المعالج {it['name']} لم يسجّل دخوله وينتظره مرضى منذ {it['mins']} دقيقة؛ نُقل {moved} مريضًا إلى بدلاء من الوحدة" + (f"، وبقي {sum(stuck.values())} بلا بديل." if stuck else ".") + " (إن وصل المعالج ألغِ غيابه من «غياب طارئ»).")
                continue
            if n - st.get("sent", 0) < NS_SNOOZE * 60000: continue
            st.update(sent=n, base=it["base"]); c.execute("insert or replace into docs values('alerts',?,?)", (it["key"], json.dumps(st)))
            notify(c, [it["doc"]], "waiting", "", f"ينتظرك {it['n']} مرضى منذ {it['mins']} دقيقة — استدعِ المريض الأول.")
            notify(c, staff_ids(c, ("مدير", "استقبال")), "noshow", "", f"المعالج {it['name']} لم يبدأ جلساته وينتظره {it['n']} مرضى منذ {it['mins']} دقيقة{'' if it['logged'] else ' (لم يسجّل دخولًا اليوم)'}.")
        c.execute("commit")
    except Exception:
        c.execute("rollback"); raise


def run_timed():
    """كل 30 ثانية: ينقل منتظري معالج بدأت إجازته الزمنية (بعد انتهاء جلسته الجارية)، ويُسقط الطلبات التي فات موعدها دون موافقة."""
    c = conn(); c.execute("begin immediate")
    try:
        n, d = ms(), today()
        if tmin() >= cin_cut(c) and is_work(d):   # بعد إغلاق التسجيل: تنبيه استباقي لمن لا يتسع الدوام لطابوره
            for k_, t_ in queue_state(c).items():
                nw = len(t_["waiting"])
                if not nw or t_.get("leave"): continue
                rem = max(0, t_["avg"] - t_["running"][0]["min"]) if t_["running"] else 0
                need = rem + t_.get("brk", 0) + nw * t_["avg"]
                if tmin() + need > CUT:
                    key = f"cincap:{k_}:{d}"
                    if getdoc(c, "alerts", key): continue
                    c.execute("insert or replace into docs values('alerts',?,?)", (key, json.dumps({"at": n})))
                    notify(c, staff_ids(c, ("مدير", "استقبال")) + [k_], "noshow", "", f"طابور {t_['name']} ({nw} منتظرين، يلزمه نحو {int(need)} دقيقة) قد لا ينتهي قبل نهاية الدوام ({cut_txt(CUT)})؛ فكّروا بتوزيع أو تمديد.")
        if is_work(d) and tmin() < CUT:   # مريض مستدعى لم يدخل: إعادة نداء تلقائية بعد 5 دقائق، ثم تخطٍّ تلقائي بعد 5 دقائق أخرى (10 دقائق من أول نداء)
            SYS_ = {"id": "system", "name": "النظام", "role": "نظام"}
            for k_, t_ in queue_state(c).items():
                if t_.get("leave") or t_.get("away") or t_["running"] or not t_["waiting"] or not t_["waiting"][0]["called"]: continue
                w0 = t_["waiting"][0]; aid_ = f"{d}_{w0['pid']}"; a_ = getdoc(c, "att", aid_)
                if not a_ or a_.get("start") or not a_.get("callAt") or n - a_["callAt"] < CALL_WAIT * 60000: continue
                pn_ = (getdoc(c, "patients", w0["pid"]) or {}).get("name", "")
                if a_.get("callN", 1) < 2:
                    a_["callN"] = a_.get("callN", 1) + 1; a_["callAt"] = n
                    c.execute("update docs set data=? where col='att' and id=?", (json.dumps(a_, ensure_ascii=False), aid_))
                    audit(c, SYS_, "call_auto_again", aid_, f"لم يدخل خلال {CALL_WAIT} دقائق")
                    notify(c, [k_], "call_auto", w0["pid"], f"أُعيد نداء المريض {pn_} تلقائيًا (لم يدخل خلال {CALL_WAIT} دقائق). إن لم يدخل بعد {CALL_WAIT} دقائق أخرى يُتخطّى تلقائيًا.")
                elif len(t_["waiting"]) >= 2:
                    keys = [w["at"] for w in t_["waiting"]]
                    a_["skipAt"] = keys[1] + 0.5 if a_.get("skipN", 0) == 0 else max(n, max(keys) + 1)
                    a_["skipN"] = a_.get("skipN", 0) + 1; a_["callAt"] = 0; a_["callN"] = 0
                    c.execute("update docs set data=? where col='att' and id=?", (json.dumps(a_, ensure_ascii=False), aid_))
                    audit(c, SYS_, "call_skip_auto", aid_, "مرتبة واحدة" if a_["skipN"] == 1 else "إلى آخر الطابور")
                    notify(c, [k_], "call_auto", w0["pid"], f"تُخطّي المريض {pn_} تلقائيًا بعد {CALL_WAIT * 2} دقائق من النداء ({'نزل مرتبة واحدة' if a_['skipN'] == 1 else 'نزل إلى آخر الطابور'}). حضوره محفوظ ويُستدعى عند دوره.")
                    auto_call_next(c, SYS_, k_, "تخطٍّ تلقائي لمريض لم يدخل")
        for x in tl_docs(c):
            if x["status"] in ("active", "approved") and x["e"] <= n and not x.get("back") and (x["kind"] == "break" or x.get("applied")):
                x["back"] = True; tl_save(c, x)
                if x["kind"] == "leave": return_moved(c, x["doc"], x["s"], {"id": "system", "name": "النظام", "role": "نظام"})
                if auto_call_next(c, {"id": "system", "name": "النظام", "role": "نظام"}, x["doc"], "انتهاء الاستراحة/الإجازة الزمنية"):
                    notify(c, [x["doc"]], "call_auto", "", "انتهت استراحتك/إجازتك الزمنية: استُدعي أول المنتظرين تلقائيًا.")
            if x["kind"] != "leave": continue
            if x["status"] == "pending" and n >= x["s"] + TL_GRACE * 60000:
                x["status"] = "expired"; tl_save(c, x)
                notify(c, [x["doc"]], "tleave", "", f"انتهى موعد بدء طلب إجازتك الزمنية ({hhmm(x['s'])}–{hhmm(x['e'])}) دون موافقة. قدّم طلبًا جديدًا إن لزم.")
            elif x["status"] == "approved" and x["s"] <= n < x["e"] and not x.get("applied"):
                if any(a.get("doc") == x["doc"] and a.get("date") == d and a.get("start") and not a.get("end") for a in alldocs(c, "att").values()): continue   # تبدأ بعد انتهاء الجلسة الجارية
                retract_calls(c, {"id": "system", "name": "النظام", "role": "نظام"}, x["doc"], "بدء إجازة زمنية")
                moved, stuck = reassign_waiting(c, x["doc"]); x["applied"] = True; tl_save(c, x)
                nm_ = (c.execute("select name from users where id=?", (x["doc"],)).fetchone() or ["المعالج"])[0]
                for un, nn in stuck.items():
                    notify(c, staff_ids(c, ("مدير", "استقبال")), "noshow", "", f"لا يوجد معالج بديل في {un or 'الوحدة'}: ينتظر {nn} مرضى عند {nm_} في إجازته الزمنية حتى {hhmm(x['e'])}. القرار للمدير.")
                if moved: notify(c, staff_ids(c, ("مدير", "استقبال")), "noshow", "", f"بدأت الإجازة الزمنية للمعالج {nm_} حتى {hhmm(x['e'])}: نُقل {moved} مرضى منتظرين إلى بدلاء من الوحدة نفسها.")
        c.execute("commit")
    except Exception:
        c.execute("rollback"); raise


def reassign_waiting(c, orig):
    """ينقل من حضر ولم تبدأ جلسته عند معالج صار غائبًا إلى بدلاء من الوحدة نفسها بمعادلة التوزيع المعتمدة في الإجازات."""
    d, moved, stuck = today(), 0, {}
    for i, a in sorted(alldocs(c, "att").items(), key=lambda z: z[1].get("at", 0)):
        if a.get("date") != d or a.get("doc") != orig or a.get("start"): continue
        p = getdoc(c, "patients", a.get("pid")) or {}
        new = route_therapist(c, i, p)
        if new and new != orig:
            a["doc"], a["from"], a["movedAt"] = new, orig, ms()
            c.execute("update docs set data=? where col='att' and id=?", (json.dumps(a, ensure_ascii=False), i)); moved += 1
        else: stuck[p.get("unit") or ""] = stuck.get(p.get("unit") or "", 0) + 1
    return moved, stuck


def move_waiting(c, u, orig):
    """نقل يدوي (بقرار الاستقبال/المدير) للمرضى المنتظرين عند معالج لا يستدعيهم، إلى زملائه في الوحدة نفسها دون تسجيل غيابه."""
    d, moved, stuck = today(), 0, {}
    leaves, tld = list(alldocs(c, "leaves").values()), tl_docs(c)
    onleave = lambda k: any(l["doc"] == k and l["from"] <= d <= l["to"] for l in leaves) or bool(tl_active(c, k, "leave", tld))
    sess, att = alldocs(c, "sess"), alldocs(c, "att")
    cnt = {}
    nm = lambda k: (c.execute("select name from users where id=?", (k,)).fetchone() or ["المعالج"])[0]
    for i, a in sorted(att.items(), key=lambda z: max(z[1].get("at", 0), z[1].get("skipAt", 0))):
        if a.get("date") != d or a.get("doc") != orig or a.get("start") or a.get("left"): continue
        p = getdoc(c, "patients", a.get("pid")) or {}
        free = [r[0] for r in c.execute("select id from users where role='معالج' and active=1 and unit=? and id!=?", (p.get("unit"), orig)) if not onleave(r[0])]
        if not free:
            stuck[p.get("unit") or ""] = stuck.get(p.get("unit") or "", 0) + 1; continue
        load = lambda k: (sum(q["doc"] == k and q["date"] == d and not q.get("end") for q in att.values()), sum(o["doc"] == k and o["date"] == d for o in sess.values()))
        new = min(free, key=lambda k: (load(k)[0] + cnt.get(k, 0), load(k)[1]))
        cnt[new] = cnt.get(new, 0) + 1
        a["doc"], a["from"], a["movedAt"], a["callAt"], a["callN"] = new, orig, ms(), 0, 0
        c.execute("update docs set data=? where col='att' and id=?", (json.dumps(a, ensure_ascii=False), i))
        sd = sess.get(i)
        if sd: sd["doc"] = new; c.execute("update docs set data=? where col='sess' and id=?", (json.dumps(sd, ensure_ascii=False), i))
        notify(c, [new], "covering", a.get("pid"), f"أُسند إليك المريض {p.get('name', '')} (نُقل من {nm(orig)} بقرار {u['name']}).")
        moved += 1
    return moved, stuck


def return_moved(c, k, since, who):
    """عودة المعالج k من إجازة زمنية: يعيد إليه من نُقلوا منه (أو وُجّهوا إلى بدلاء أثناءها) ولم تبدأ جلساتهم ولم يُستدعَوا."""
    d, n = today(), ms()
    leaves, tld = list(alldocs(c, "leaves").values()), tl_docs(c)
    if any(l["doc"] == k and l["from"] <= d <= l["to"] for l in leaves) or tl_active(c, k, "leave", tld): return 0
    back, by_sub = 0, {}
    for i, a in sorted(alldocs(c, "att").items(), key=lambda z: max(z[1].get("at", 0), z[1].get("skipAt", 0))):
        if a.get("date") != d or a.get("doc") in (k, None) or a.get("start") or a.get("left") or a.get("callAt"): continue
        if max(a.get("at", 0), a.get("movedAt", 0)) < since: continue
        p = getdoc(c, "patients", a.get("pid")) or {}
        if p.get("doc") != k: continue
        sub = a["doc"]
        a["doc"], a["from"], a["movedAt"] = k, sub, n
        c.execute("update docs set data=? where col='att' and id=?", (json.dumps(a, ensure_ascii=False), i))
        sd = getdoc(c, "sess", i)
        if sd: sd["doc"] = k; c.execute("update docs set data=? where col='sess' and id=?", (json.dumps(sd, ensure_ascii=False), i))
        by_sub.setdefault(sub, []).append(p.get("name", "")); back += 1
    if back:
        nm = (c.execute("select name from users where id=?", (k,)).fetchone() or ["المعالج"])[0]
        for sub, ns in by_sub.items(): notify(c, [sub], "covering", "", f"عاد المعالج {nm}: أُعيد إليه {', '.join(ns)} (لم تبدأ جلساتهم).")
        notify(c, [k], "covering", "", f"عدتَ من إجازتك الزمنية: أُعيد إليك {back} مريضًا كانوا بانتظار البديل ولم تبدأ جلساتهم.")
        audit(c, who, "tleave_return", k, f"أُعيد {back}")
    return back


# ============== المزامنة مع نظام «دوامي» (الموارد البشرية): الإجازات والواجبات والعطل ==============
HR_SECS = 60
HR_T = [0.0]
HR_TYPE_N = {"regular": "اعتيادية", "sick": "مرضية", "longsick": "مرضية طويلة", "maternity": "أمومة", "prenatal": "ما قبل الوضع", "postnatal": "ما بعد الوضع", "abroad": "اعتيادية خارج العراق", "childcare": "رعاية طفل", "iddah": "عدّة",
             "study": "دراسية", "hajj": "حج", "emergency": "طارئة", "unpaid": "بدون راتب"}


def hr_norm(s):
    s = re.sub(r"[\u064B-\u0652\u0640]", "", str(s or ""))
    s = s.replace("أ", "ا").replace("إ", "ا").replace("آ", "ا").replace("ى", "ي").replace("ة", "ه")
    return re.sub(r"\s+", " ", s).strip()


def hr_cfg(c):
    st = getdoc(c, "settings", "hrsync") or {}
    return {"on": bool(st.get("on")), "url": str(st.get("url") or "").rstrip("/"), "key": str(st.get("key") or "")}


def hr_map(c): return (getdoc(c, "settings", "hrlink") or {}).get("map") or {}


def hr_linked(c, uid): return bool(hr_cfg(c)["on"]) and bool(hr_map(c).get(uid))


def hr_http(cfg, path, body=None):
    req = urllib.request.Request(cfg["url"] + path, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"X-Sync-Key": cfg["key"], "Content-Type": "application/json"}, method="POST" if body is not None else "GET")
    with urllib.request.urlopen(req, timeout=8) as r: return json.loads(r.read().decode("utf-8"))


def hr_proposals(c, emps=None):
    """مطابقة أسماء المعالجين والأطباء مع موظفي دوامي (تطابق تام بعد توحيد الحروف)؛ الربط المعتمد يتقدم."""
    emps = emps if emps is not None else ((getdoc(c, "settings", "hremps") or {}).get("list") or [])
    by = {}
    for e in emps: by.setdefault(hr_norm(e.get("name")), []).append(e)
    mp, out = hr_map(c), []
    for r in c.execute("select id,name,role from users where active=1 and role in ('معالج','طبيب') order by role,name"):
        hit = by.get(hr_norm(r["name"]), [])
        cur = mp.get(r["id"])
        out.append({"userId": r["id"], "name": r["name"], "role": r["role"], "empId": cur or (hit[0]["id"] if len(hit) == 1 else ""),
                    "state": "linked" if cur else ("match" if len(hit) == 1 else ("dup" if len(hit) > 1 else "none"))})
    return out


def hr_apply(c, data):
    mp = hr_map(c); inv = {e: u for u, e in mp.items() if e}
    d0, n = today(), ms(); first = not (getdoc(c, "settings", "hrstatus") or {}).get("counts")
    lo = (now() - timedelta(days=3)).strftime("%Y-%m-%d")
    names = {r[0]: r[1] for r in c.execute("select id,name from users")}
    cnt = {"leaves": 0, "timed": 0, "closures": 0}
    c.execute("insert or replace into docs values('settings','hremps',?)", (json.dumps({"list": data.get("employees") or [], "at": n}, ensure_ascii=False),))
    want_l, want_t, want_c = {}, {}, {}
    def day(key, uid, f, t, reason, lid, ref):
        want_l[key] = {"id": key, "doc": uid, "from": f, "to": t, "reason": reason, "status": "approved", "src": "hr", "hrId": lid, "hrRef": ref or ""}
    for l in data.get("leaves") or []:
        uid = inv.get(l.get("empId"))
        f, t = str(l.get("from") or ""), str(l.get("to") or l.get("from") or "")
        if not uid or not (DATE_RX.match(f) and DATE_RX.match(t)): continue
        st, tp = l.get("status"), l.get("type")
        if tp == "hourly":
            tm = hm(l.get("time"))
            if l.get("fromInquiry") or tm is None: continue
            if st == "open_hourly": want_t[f"hrt_{l['id']}"] = dict(uid=uid, date=f, fm=tm, em=None, open=True, hrId=l["id"], ref=l.get("ref") or "", why="خروج زمني (دوامي)")
            elif st in ("approved", "pending_paper") and float(l.get("hours") or 0) > 0:
                want_t[f"hrt_{l['id']}"] = dict(uid=uid, date=f, fm=tm, em=tm + int(float(l["hours"]) * 60), open=False, hrId=l["id"], ref=l.get("ref") or "", why="إجازة زمنية (دوامي)")
            continue
        why = "من دوامي — " + HR_TYPE_N.get(tp, str(tp))
        if st == "approved": day(f"hr_{l['id']}", uid, f, t, why, l["id"], l.get("ref"))
        elif st == "referred": day(f"hr_{l['id']}", uid, f, f, "من دوامي — إحالة مرضية أثناء الدوام", l["id"], l.get("ref"))
        elif st == "awaiting_report": day(f"hr_{l['id']}", uid, f, max(f, d0), "من دوامي — حالة مرضية بانتظار التقرير", l["id"], l.get("ref"))
    for x in data.get("duties") or []:
        uid, mode = inv.get(x.get("empId")), x.get("mode")
        f, t = str(x.get("from") or ""), str(x.get("to") or x.get("from") or "")
        if not uid or mode == "in" or not (DATE_RX.match(f) and DATE_RX.match(t)): continue
        why = "واجب رسمي" + (f" — {x['place']}" if x.get("place") else "")
        if mode == "full": day(f"hrd_{x['id']}", uid, f, t, why, x["id"], "")
        elif mode == "out" and hm(x.get("leaveAt")) is not None:
            for ds in _span(f, t):
                if ((datetime.strptime(ds, "%Y-%m-%d").weekday() + 1) % 7) in WORKDAYS:
                    want_t[f"hrt_d_{x['id']}_{ds}"] = dict(uid=uid, date=ds, fm=hm(x["leaveAt"]), em=CUT, open=False, hrId=x["id"], ref="", why=why)
    for cl in data.get("closures") or []:
        ds = str(cl.get("date") or "")
        if DATE_RX.match(ds) and ((datetime.strptime(ds, "%Y-%m-%d").weekday() + 1) % 7) in WORKDAYS:
            want_c[f"hrc_{cl['id']}"] = {"id": f"hrc_{cl['id']}", "from": ds, "to": ds, "reason": cl.get("reason") or "عطلة رسمية", "by": "hr", "byName": "دوامي", "at": n, "revoked": False, "src": "hr", "hrId": cl["id"]}
    sysu = {"id": "system", "name": "النظام", "role": "نظام"}
    # --- إجازات الأيام ---
    ex = {i: x for i, x in alldocs(c, "leaves").items() if x.get("src") == "hr"}
    for k, v in want_l.items():
        old = ex.get(k)
        if old:
            new = dict(old); new.update({q: v[q] for q in ("doc", "from", "to", "reason", "hrId", "hrRef")})
            if new != old:
                c.execute("update docs set data=? where col='leaves' and id=?", (json.dumps(new, ensure_ascii=False), k)); cnt["leaves"] += 1
                if new["from"] <= d0 <= new["to"] and not (old["from"] <= d0 <= old["to"]): reassign_waiting(c, new["doc"])
        else:
            v["at"], v["by"] = n, "hr"
            c.execute("insert or replace into docs values('leaves',?,?)", (k, json.dumps(v, ensure_ascii=False))); cnt["leaves"] += 1
            if v["from"] <= d0 <= v["to"]:
                retract_calls(c, sysu, v["doc"], "إجازة من دوامي"); reassign_waiting(c, v["doc"])
            if not first and v["to"] >= d0:
                notify(c, staff_ids(c, ("مدير", "استقبال")), "tleave", "", f"إجازة واردة من دوامي: {names.get(v['doc'], '')} من {v['from']} إلى {v['to']} ({v['reason'].replace('من دوامي — ', '')}).")
    for k, old in ex.items():
        if k not in want_l and (old.get("to") or "") >= lo:
            c.execute("delete from docs where col='leaves' and id=?", (k,)); cnt["leaves"] += 1
    # --- الإجازات الزمنية (ومنها الخروج المفتوح) ---
    tex = {i: x for i, x in alldocs(c, "tleaves").items() if x.get("src") == "hr"}
    for k, v in want_t.items():
        s_ = day_ms(v["date"], v["fm"]); cut_ = day_ms(v["date"], CUT)
        e_ = min(day_ms(v["date"], v["em"]) if v["em"] is not None else cut_, cut_)
        if e_ <= s_: continue
        old = tex.get(k)
        if old and old.get("status") == "ended":      # عاد المعالج محليًا بزر «عدت»: لا نمدّ غيابه
            if old.get("open") != v["open"]: old["open"] = v["open"]; tl_save(c, old)
            continue
        x = dict(old) if old else {"id": k, "kind": "leave", "doc": v["uid"], "date": v["date"], "status": "approved", "at": n, "by": "hr", "byName": "دوامي", "apprBy": "دوامي", "apprAt": n}
        x.update(doc=v["uid"], date=v["date"], fm=v["fm"], tm=(e_ - day_ms(v["date"], 0)) // 60000, s=s_, e=e_, reason=v["why"], src="hr", hrId=v["hrId"], open=v["open"], apprRef=v["ref"] or "دوامي")
        if x != old: tl_save(c, x); cnt["timed"] += 1
    for k, old in tex.items():
        if k not in want_t and (old.get("date") or "") >= lo and old.get("status") != "ended":
            c.execute("delete from docs where col='tleaves' and id=?", (k,)); cnt["timed"] += 1
    # --- العطل الرسمية ---
    cex = {i: x for i, x in alldocs(c, "closures").items() if x.get("src") == "hr"}; chg = False
    for k, v in want_c.items():
        if k not in cex or cex[k].get("revoked"):
            c.execute("insert or replace into docs values('closures',?,?)", (k, json.dumps(v, ensure_ascii=False))); chg = True; cnt["closures"] += 1
    for k, old in cex.items():
        if k not in want_c and (old.get("from") or "") >= lo:
            c.execute("delete from docs where col='closures' and id=?", (k,)); chg = True; cnt["closures"] += 1
    if chg: sync_closed(c)
    # --- تنبيه: لم يعد بعد ساعتين من الخروج المفتوح ---
    for i, x in alldocs(c, "tleaves").items():
        if x.get("src") == "hr" and x.get("open") and x.get("status") in ("approved", "active") and x["s"] <= n and n - x["s"] >= 120 * 60000 and not x.get("alert2h"):
            x["alert2h"] = True; tl_save(c, x)
            notify(c, staff_ids(c, ("مدير", "استقبال")), "noshow", "", f"لم يعد المعالج {names.get(x['doc'], '')} بعد ساعتين من خروجه الزمني ({hhmm(x['s'])}). اضغطوا «عدت» له إن عاد، أو تابعوه.")
    return cnt


def run_hr_sync(force=False):
    c = conn(); cfg = hr_cfg(c)
    if not cfg["on"] and not force: return None
    def status(**kw):
        c.execute("begin immediate")
        old = getdoc(c, "settings", "hrstatus") or {}
        old.update(at=ms(), **kw); c.execute("insert or replace into docs values('settings','hrstatus',?)", (json.dumps(old, ensure_ascii=False),)); c.execute("commit")
        return old
    if not (cfg["url"] and cfg["key"]): return status(ok=False, err="أدخل عنوان دوامي ومفتاح المزامنة.")
    try: data = hr_http(cfg, "/api/sync/export")
    except Exception as e: return status(ok=False, err=("تعذّر الاتصال بدوامي: %s" % str(e)[:150]))
    c.execute("begin immediate")
    try:
        cnt = hr_apply(c, data)
        c.execute("commit")
    except Exception as e:
        c.execute("rollback"); return status(ok=False, err="خطأ أثناء التطبيق: %s" % str(e)[:150])
    rets = [x for x in alldocs(c, "hrret").values() if not x.get("sent")]
    if rets:
        try:
            hr_http(cfg, "/api/sync/ack", {"returns": [{"leaveId": x["leaveId"], "at": x["at"], "by": x["by"]} for x in rets]})
            c.execute("begin immediate")
            for x in rets: x["sent"] = True; c.execute("insert or replace into docs values('hrret',?,?)", (x["id"], json.dumps(x, ensure_ascii=False)))
            c.execute("commit")
        except Exception: pass
    return status(ok=True, err="", counts=cnt, emps=len(data.get("employees") or []), first=False)


def att_autocall(c, u, res):
    """استدعاء تلقائي عند تسجيل الحضور إن كان المعالج متاحًا وهو أول المنتظرين."""
    k_ = res.get("doc"); t = queue_state(c).get(k_) or {"waiting": [], "running": []}
    ended = any(a_.get("end") for a_ in alldocs(c, "att").values() if a_.get("doc") == k_ and a_.get("date") == res.get("date"))
    if (ended and not t.get("leave") and not t.get("away") and not t["running"] and t["waiting"]
            and t["waiting"][0]["pid"] == res.get("pid") and not t["waiting"][0]["called"] and not exam_block(c, res["pid"])):
        aid_ = f"{res['date']}_{res['pid']}"; na = getdoc(c, "att", aid_)
        if na:
            na["callN"] = na.get("callN", 0) + 1; na["callAt"] = ms()
            c.execute("update docs set data=? where col='att' and id=?", (json.dumps(na, ensure_ascii=False), aid_))
            audit(c, u, "call_auto", aid_, "عند تسجيل الحضور (المعالج متاح)")
            pn_ = (getdoc(c, "patients", res["pid"]) or {}).get("name", "")
            notify(c, [k_], "call_auto", res["pid"], f"استُدعي المريض {pn_} تلقائيًا بعد تسجيل حضوره وأنت متاح. إن لم يحضر خلال {CALL_WAIT} دقائق يمكنك تخطّيه.")


SELFCIN_OPEN = "07:30"


def lan_ip(ip):
    import ipaddress
    try:
        a = ipaddress.ip_address(ip.split("%")[0])
        return a.is_private or a.is_loopback
    except Exception: return False


def selfcin_on(c): return (getdoc(c, "settings", "selfcin") or {}).get("on", True)


def selfcin_state(c, pid, ip):
    """يرجع (ok, رسالة): هل يحق للمريض تسجيل حضوره بنفسه الآن؟"""
    d = today()
    if not selfcin_on(c): return False, "تسجيل الحضور الذاتي موقوف؛ توجّه إلى الاستقبال."
    if not is_work(d): return False, ""
    if not lan_ip(ip): return False, "تسجيل الحضور الذاتي متاح من داخل المركز فقط (شبكة الواي فاي الخاصة بالمركز)."
    if getdoc(c, "att", d + "_" + pid): return False, ""
    if tmin() < hm(SELFCIN_OPEN): return False, "تسجيل الحضور يبدأ الساعة 7:30 صباحًا."
    if tmin() >= cin_cut(c): return False, "انتهى وقت تسجيل الحضور (%s)." % cut_txt(cin_cut(c))
    if not getdoc(c, "sess", d + "_" + pid): return False, "ليس لديك جلسة مجدولة اليوم؛ توجّه إلى الاستقبال."
    p = getdoc(c, "patients", pid) or {}
    if not p.get("doc") or not p.get("unit") or p.get("st") in (ST_FILL, ST_WAIT) or p.get("st") != "نشط": return False, "توجّه إلى الاستقبال لتسجيل حضورك."
    if exam_block(c, pid): return False, "مطلوب منك مراجعة الاستقبال قبل الجلسة."
    return True, ""


def selfcin_do(c, pid, ip):
    """تسجيل حضور المريض بنفسه (بوابة المريض): نفس أثر تسجيل الاستقبال مع وسم self."""
    ok, why = selfcin_state(c, pid, ip)
    if not ok: raise ValueError(why or "لا يمكن تسجيل الحضور الآن.")
    d = today(); did = d + "_" + pid
    p = getdoc(c, "patients", pid)
    used = {a.get("code") for a in alldocs(c, "att").values() if a.get("date") == d}
    code = str(secrets.randbelow(900000) + 100000)
    while code in used: code = str(secrets.randbelow(900000) + 100000)
    tdoc = route_therapist(c, did, p)
    if not tdoc: raise ValueError("المعالج المعيَّن في إجازة ولا يتوفر بديل الآن؛ توجّه إلى الاستقبال.")
    a = dict(pid=pid, date=d, t=now().strftime("%H:%M"), unit=p["unit"], doc=tdoc, by=pid, at=ms(), code=code, self=True)
    c.execute("insert into docs values('att',?,?)", (did, json.dumps(a, ensure_ascii=False)))
    pu = {"id": pid, "name": p.get("name", ""), "role": "مريض"}
    audit(c, pu, "portal_checkin", did, "تسجيل حضور ذاتي")
    att_autocall(c, pu, a)
    return a


def route_therapist(c, did, p):
    """لحظة حضور المريض واستلامه QR: يرجع المعالج الذي سيخدمه.
    إن كان معالجه الأصلي في إجازة اليوم يُختار بديل آنيًا بالأولوية:
    1) نفس الوحدة الطبية حصرًا  2) الأقل حضورًا فعليًا الآن (منجزة + حاضرون استلموا QR)  3) الأقل جلسات مجدولة اليوم."""
    d = today()
    s = getdoc(c, "sess", did)
    orig = (s or {}).get("doc") or p["doc"]
    leaves = list(alldocs(c, "leaves").values())
    tld = tl_docs(c)
    onleave = lambda k: any(l["doc"] == k and l["from"] <= d <= l["to"] for l in leaves) or bool(tl_active(c, k, "leave", tld))
    if not onleave(orig): return orig
    sess, att = alldocs(c, "sess"), alldocs(c, "att")
    free = [r[0] for r in c.execute("select id from users where role='معالج' and active=1 and unit=? and id!=?", (p.get("unit"), orig)) if not onleave(r[0])]
    if not free: return None
    a0, z0 = wk(d)
    day = lambda k: sum(o["doc"] == k and o["date"] == d for o in sess.values())
    week = lambda k: sum(o["doc"] == k and a0 <= o["date"] <= z0 for o in sess.values())
    actual = lambda k: sum(q["doc"] == k and q["date"] == d for q in att.values())
    capok = [k for k in free if day(k) < DAY_CAP and week(k) < WEEK_CAP]
    ok = capok or free
    new = min(ok, key=lambda k: (actual(k), day(k)))
    if not capok and getdoc(c, "alerts", f"cap:{d}:{new}") is None:   # كل معالجي الوحدة بلغوا السعة: يُنبَّه المدير مرة واحدة لكل بديل
        c.execute("insert into docs values('alerts',?,?)", (f"cap:{d}:{new}", json.dumps({"at": ms()})))
        nn = (c.execute("select name from users where id=?", (new,)).fetchone() or ["المعالج"])[0]
        notify(c, staff_ids(c, ("مدير",)), "monitor", "", f"رقابة: المعالج {nn} تجاوز سعته اليومية/الأسبوعية اليوم لاستقبال مرضى معالج غائب من نفس الوحدة.")
    if s:
        s["doc"] = new
        c.execute("update docs set data=? where col='sess' and id=?", (json.dumps(s, ensure_ascii=False), did))
    name = (c.execute("select name from users where id=?", (orig,)).fetchone() or ["المعالج"])[0]
    notify(c, [new], "covering", did.split("_", 1)[1], f"حضر المريض {p.get('name', '')} وأُسندت جلسته إليك بدل {name} (في إجازة).")
    return new


def cycle_base(p):
    b = p.get("lastCheck") or p.get("baseAt") or (datetime.fromtimestamp(p["completedAt"] / 1000).strftime("%Y-%m-%d") if p.get("completedAt") else p.get("reg"))
    if b and p.get("reactivatedAt"):       # إعادة التنشيط تبدأ دورة فحص جديدة
        r = datetime.fromtimestamp(p["reactivatedAt"] / 1000).strftime("%Y-%m-%d")
        if r > b: b = r
    return b


def exam_block(c, pid, on=None):
    """إعادة التقييم الدوري إلزامية: يرجع رسالة منع إذا تجاوز المريض موعدها (28 يومًا من بداية الدورة) + مهلة GRACE أيام ولم يتخذ الطبيب قراره، وإلا None."""
    p = getdoc(c, "patients", pid)
    pd_ = (p or {}).get("pendDec")
    if pd_ and DEC.get(pd_.get("decision")) in ENDING: return "قرّر الطبيب إنهاء علاج هذا المريض أو إيقافه أو تحويله وينتظر تنفيذ الاستقبال؛ لا جلسات قبل ذلك."
    if not p or not p.get("completed") or p.get("st") != "نشط": return None
    base = cycle_base(p)
    if not base: return None
    ad = assess_date(c, pid, base)
    if not ad: return None   # لم يُقيَّم بعد (غاب المريض): لا يُمنع من الجلسات؛ يُطلب تقييمه أول ما يحضر ولا تُغلق جلسته بدونه
    due = _addd(max(cyc_due(base), ad), grace(c))   # مهلة الطبيب بعد الموعد أو بعد التقييم (أيهما أحدث)
    if (on or today()) <= due: return None
    rv = getdoc(c, "reviews", f"{pid}_{base}")
    if rv and rv.get("state") in ("decided", "closed"): return None
    return "إعادة التقييم الدوري الإلزامية لهذا المريض متأخرة ولم يتخذ الطبيب قراره بعد؛ لا يمكن تنفيذ جلساته قبل ذلك."


ST_FILL, ST_WAIT = "قيد الاستكمال", "بانتظار الجدولة"   # مراحل ما قبل التنشيط
STATUSES = (ST_FILL, ST_WAIT, "نشط", "قيد الانتظار", "مكتمل العلاج", "متوقف", "محوّل")
ARCH = ("مكتمل العلاج", "متوقف", "محوّل")   # الأرشيف: خارج القوائم الجارية
ENDING = ("مكتمل العلاج", "متوقف", "محوّل")


PLAN_DEF = {
    "dev": ["العلاج بالموجات فوق الصوتية", "العلاج الكهربائي", "العلاج بالأشعة تحت الحمراء", "العلاج بالموجات الصادمة"],
    "eq": ["عكازات", "مشّاية", "عصا", "كرسي متحرك", "دعامة ركبة", "دعامة ظهر", "دعامة رقبة", "دعامة كاحل", "دعامة معصم", "حذاء طبي", "رباط ضاغط", "وسادة طبية"],
    "ex": ["تمارين مدى الحركة", "تمارين تقوية العضلات", "تمارين الإطالة", "تمارين التوازن", "تدريب المشي", "تمارين التنفس", "تقوية عضلات الفخذ الرباعية", "تقوية عضلات الظهر", "تمارين الكتف بالبندول", "تمارين الحركة السلبية", "تمارين الحركة النشطة بمساعدة", "تمارين إطالة أوتار الركبة", "تمارين الثبات (Core)", "تدريب الانتقال (جلوس-وقوف)", "تمارين اليد والأصابع", "تدريب صعود السلالم", "تمارين المقاومة بالشريط المطاطي", "الدراجة الثابتة", "تدريب الطرف الصناعي", "تمارين التنسيق"],
    "dx": ["كسر", "تمزق الرباط الصليبي الأمامي", "خشونة مفصل الركبة", "آلام أسفل الظهر", "انزلاق غضروفي قطني", "آلام الرقبة", "انزلاق غضروفي عنقي", "التهاب أوتار الكتف", "الكتف المتجمد", "تمزق الكفة المدورة", "التواء الكاحل", "التهاب اللفافة الأخمصية", "متلازمة النفق الرسغي", "التهاب مفصل المرفق", "شلل نصفي بعد السكتة", "شلل دماغي", "إصابة الحبل الشوكي", "ضمور عضلي", "بتر طرف سفلي", "بتر طرف علوي", "تأهيل بعد استبدال مفصل الركبة", "تأهيل بعد استبدال مفصل الورك", "إصابة الأعصاب الطرفية", "الجنف", "تأخر النمو الحركي عند الأطفال", "إصابة رياضية"],
}
PLAN_NAMES = {"dev": "الأجهزة العلاجية", "eq": "المعدات المساعدة", "ex": "التمارين", "dx": "التشخيص"}
_AR_FIX = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ى": "ي", "ة": "ه", "ؤ": "و", "ئ": "ي"})
def nz(s):
    s = "".join(ch for ch in str(s) if not 0x064B <= ord(ch) <= 0x065F and ord(ch) != 0x0640)
    return " ".join(s.translate(_AR_FIX).lower().split())
def plan_lists(c):
    st = getdoc(c, "settings", "planlists") or {}
    return {k: (st[k] if isinstance(st.get(k), list) else list(PLAN_DEF[k])) for k in PLAN_DEF}, [x for x in (st.get("sug") if isinstance(st.get("sug"), list) else []) if x.get("k") in PLAN_DEF]
def plan_sug_collect(c, b_dx, pl, devs_old=()):
    """الاختيارات الحرة التي ليست في القوائم → مقترحات للمدير (عدا الأجهزة: قائمة مغلقة)."""
    ls, _ = plan_lists(c); known = {k: {nz(x) for x in ls[k]} for k in ls}; out = []
    def add(k, v):
        v = str(v).strip()[:120]
        if v and nz(v) not in known[k] and (k, v) not in out: out.append((k, v))
    if b_dx: add("dx", b_dx)
    for e in pl.get("exercises") or []: add("ex", e.get("n", ""))
    for part in str(pl.get("equipment") or "").replace(",", "،").split("،"): add("eq", part)
    return out
def plan_sug_record(c, u, items):
    st = getdoc(c, "settings", "planlists") or {}; sg = st.get("sug") if isinstance(st.get("sug"), list) else []
    for k, v in items:
        for x in sg:
            if x.get("k") == k and nz(x.get("v", "")) == nz(v): x["n"] = x.get("n", 1) + 1; break
        else: sg.append({"k": k, "v": v, "n": 1, "by": u["name"] if "name" in u.keys() else "", "at": ms()})
    st["sug"] = sg[-200:]
    c.execute("insert or replace into docs values('settings','planlists',?)", (json.dumps(st, ensure_ascii=False),))
    mg = [r[0] for r in c.execute("select id from users where role='مدير' and active=1")]
    key = "plsug:" + today()
    if getdoc(c, "alerts", key) is None:
        c.execute("insert into docs values('alerts',?,?)", (key, json.dumps({"at": ms()})))
        notify(c, mg, "monitor", "", "اقتراحات جديدة بانتظار اعتمادك في «قوائم الخطة العلاجية» (الرقابة ← الإدارة).")


def plan_sig(pl):
    pl = pl or {}
    return json.dumps([str(pl.get(k) or "").strip() for k in ("goal", "weeks", "precautions", "equipment", "alerts", "baseline", "home")] + [[str(e.get("n", "")).strip(), str(e.get("d", "")).strip()] for e in (pl.get("exercises") or [])] + [[str(e.get("n", "")).strip(), str(e.get("d", "")).strip()] for e in (pl.get("devices") or [])], ensure_ascii=False)


def plan_ok(p):
    pl = p.get("plan") or {}
    return bool(p.get("completed") and p.get("weekly") and str(pl.get("goal", "")).strip() and pl.get("exercises"))


def set_status(c, pid, p, st, by, why):
    """تغيير حالة المريض مع تسجيله في سجل الحالة (تغيير تلقائي من الخادم)."""
    p["statusLog"] = (p.get("statusLog") or [])[-49:] + [{"at": ms(), "from": p.get("st"), "to": st, "by": by, "why": why}]
    p["st"] = st
    c.execute("update docs set data=? where col='patients' and id=?", (json.dumps(p, ensure_ascii=False), pid))


DEV_RENAME = {'العلاج بالموجات التصادمية': 'العلاج بالموجات الصادمة', 'Ultrasound therapy': 'العلاج بالموجات فوق الصوتية', 'Electro therapy': 'العلاج الكهربائي', 'Infrared therapy': 'العلاج بالأشعة تحت الحمراء', 'Shockwave therapy': 'العلاج بالموجات الصادمة'}


def migrate_dev_names(c):
    """ترقية: أسماء الأجهزة العلاجية الإنجليزية ← العربية في كل الوثائق (آمنة عند التكرار)."""
    def fx(x):
        if isinstance(x, str): return DEV_RENAME.get(x, x)
        if isinstance(x, list): return [fx(i) for i in x]
        if isinstance(x, dict): return {fx(k): fx(v) for k, v in x.items()}
        return x
    for col, i, d in c.execute("select col,id,data from docs where data like '%therapy%' or data like '%التصادمية%'").fetchall():
        try: n = json.dumps(fx(json.loads(d)), ensure_ascii=False)
        except Exception: continue
        if n != d: c.execute("update docs set data=? where col=? and id=?", (n, col, i))


def migrate_status(c):
    """ترقية: مريض «نشط» بلا أي جلسة لم يبدأ علاجه فعليًا → قيد الاستكمال أو بانتظار الجدولة."""
    has = {json.loads(r[0]).get("pid") for r in c.execute("select data from docs where col in ('sess','att')")}
    for pid, p in alldocs(c, "patients").items():
        if p.get("st") == "نشط" and pid not in has:
            set_status(c, pid, p, ST_WAIT if plan_ok(p) else ST_FILL, "", "ترقية النظام: لم تُجدول له جلسة بعد")
AGES = (("أقل من سنة", 0, 0), ("1-4", 1, 4), ("5-9", 5, 9), ("10-14", 10, 14), ("15-19", 15, 19), ("20-44", 20, 44), ("45-59", 45, 59), ("60-64", 60, 64), ("65 فأكثر", 65, 200))


def _ctr():
    return {"sched": 0, "att": 0, "done": 0, "absent": 0, "pending": 0, "left": 0, "dsum": 0.0, "dn": 0, "wsum": 0.0, "wn": 0}


def _fin(x):
    base = x["sched"] - x["pending"] - x["left"]        # الجلسات التي انتهى يومها أو حضرها المريض (دون من حضر وغادر قبل الجلسة)
    pc = lambda n: round(100 * n / base, 1) if base else 0.0
    return dict({k: x[k] for k in ("sched", "att", "done", "absent", "pending", "left")}, att_rate=pc(x["att"]), done_rate=pc(x["done"]), absent_rate=pc(x["absent"]),
                avg_dur=round(x["dsum"] / x["dn"], 1) if x["dn"] else 0, avg_wait=round(x["wsum"] / x["wn"], 1) if x["wn"] else 0)


def regdate(p):
    """تاريخ تسجيل المريض؛ للمرضى القدامى بلا تاريخ يُستعاض عنه بتاريخ اكتمال الملف."""
    if p.get("reg"): return str(p["reg"])
    return datetime.fromtimestamp(p["completedAt"] / 1000).strftime("%Y-%m-%d") if p.get("completedAt") else ""


WDN = ("الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت")


def build_insights(c, frm, to, sess, att, pts, users, rvs):
    """مؤشرات إضافية: نتائج العلاج، المنقطعون، الالتزام، الرضا، سرعة الوصول، الازدحام، القرارات المعلقة."""
    t0 = today(); nm = lambda i: (users.get(i) or {}).get("name", "—")
    ld = lambda ms_: datetime.fromtimestamp(ms_ / 1000).strftime("%Y-%m-%d")
    dd = lambda a, b: (datetime.strptime(b, "%Y-%m-%d") - datetime.strptime(a, "%Y-%m-%d")).days
    done_by, last_att = {}, {}
    for a in att.values():
        pid = a.get("pid")
        if a.get("end"): done_by[pid] = done_by.get(pid, 0) + 1
        if a.get("date", "") > last_att.get(pid, ""): last_att[pid] = a["date"]
    # 1) نتائج العلاج
    rows, counts = [], {k: 0 for k in ARCH}
    for pid, p in pts.items():
        lg = [e for e in (p.get("statusLog") or []) if e.get("to") in ARCH]
        if p.get("st") not in ARCH or not lg or lg[-1].get("imp") or not (frm <= ld(lg[-1]["at"]) <= to): continue
        e, tr = lg[-1], trend_of(sorted(live(prog_doc(c, pid)["m"]), key=lambda x: (x["date"], x["at"])))
        start = ld(p["completedAt"]) if p.get("completedAt") else regdate(p)
        counts[p["st"]] += 1
        rows.append({"id": pid, "name": p.get("name", ""), "st": p["st"], "date": ld(e["at"]), "sessions": done_by.get(pid, 0), "days": max(0, dd(start, ld(e["at"]))) if start else None,
                     "measured": bool(tr), "improved": any(v["state"] == "improved" for v in tr.values())})
    ms_ = [x for x in rows if x["measured"]]; dn = [x for x in rows if x["st"] == "مكتمل العلاج"]
    outcomes = {"counts": counts, "total": len(rows), "avg_sessions": round(sum(x["sessions"] for x in dn) / len(dn), 1) if dn else None,
                "avg_days": round(sum(x["days"] for x in dn if x["days"] is not None) / max(1, sum(1 for x in dn if x["days"] is not None)), 1) if dn else None,
                "measured": len(ms_), "improved": sum(x["improved"] for x in ms_), "improved_pct": round(100 * sum(x["improved"] for x in ms_) / len(ms_), 1) if ms_ else None,
                "rows": sorted(rows, key=lambda x: x["date"], reverse=True)[:60]}
    mrs = [p["mreview"] for p in pts.values() if p.get("mreview") and frm <= ld(p["mreview"]["at"]) <= to and p["mreview"].get("auto")]
    outcomes["review"] = {"n": len(mrs), "diff": sum(1 for x in mrs if VERD.get(x["verdict"]) != x["auto"])}
    # 2) المنقطعون: نشطون غابوا عن آخر 3 جلسات متتالية أو لم يحضروا خلال 14 يومًا مع وجود جلسات
    past, fz = {}, frozen_dates(c)
    for i, x in sess.items():
        if x["date"] < t0 and x["date"] not in fz: past.setdefault(x["pid"], []).append((x["date"], i))
    drops = []
    for pid, L in past.items():
        p = pts.get(pid) or {}
        if p.get("st") != "نشط": continue
        L.sort(reverse=True); streak = 0
        for d_, i in L:
            if i in att: break
            streak += 1
        recent = [1 for d_, i in L if dd(d_, t0) <= 14]
        if streak >= 3 or (recent and not any(i in att for d_, i in L if dd(d_, t0) <= 14)):
            drops.append({"id": pid, "name": p.get("name", ""), "fileNo": p.get("fileNo", ""), "phone": p.get("phone", ""), "doc": nm(p.get("doc")), "unit": p.get("unit", ""), "missed": streak, "last": last_att.get(pid, "")})
    drops.sort(key=lambda x: -x["missed"])
    # 3) الالتزام
    cm = commit_map(c); band = lambda v: "غير كافٍ بعد" if v is None else "ممتاز (4.5–5)" if v >= 4.5 else "جيد (3.5–4.4)" if v >= 3.5 else "متوسط (2.5–3.4)" if v >= 2.5 else "ضعيف (أقل من 2.5)"
    dist = {k: 0 for k in ("ممتاز (4.5–5)", "جيد (3.5–4.4)", "متوسط (2.5–3.4)", "ضعيف (أقل من 2.5)", "غير كافٍ بعد")}
    byd, byu = {}, {}
    for pid, p in pts.items():
        if p.get("st") != "نشط": continue
        e = cm.get(pid); dist[band(e["stars"] if e else None)] += 1
        if e:
            for tbl, k in ((byd, p.get("doc")), (byu, p.get("unit") or "غير محددة")):
                x = tbl.setdefault(k, [0.0, 0, 0]); x[0] += e["pct"] * e["n"]; x[1] += e["n"]; x[2] += 1
    commit = {"dist": dist, "therapists": sorted(({"name": nm(k), "pct": round(v[0] / v[1], 1), "patients": v[2]} for k, v in byd.items() if v[1]), key=lambda x: -x["pct"]),
              "units": sorted(({"name": k, "pct": round(v[0] / v[1], 1), "patients": v[2]} for k, v in byu.items() if v[1]), key=lambda x: -x["pct"])}
    # 4) الرضا
    rt = [x for x in alldocs(c, "rate").values() if frm <= x.get("date", "") <= to]
    avg = lambda L: round(sum(L) / len(L), 2) if L else None
    grp = lambda keyf: {k: [x["stars"] for x in rt if keyf(x) == k] for k in {keyf(x) for x in rt}}
    sat = {"n": len(rt), "avg": avg([x["stars"] for x in rt]), "min": RATE_MIN,
           "therapists": sorted(({"name": nm(k), "n": len(v), "avg": avg(v) if len(v) >= RATE_MIN else None} for k, v in grp(lambda x: x["doc"]).items()), key=lambda x: -(x["avg"] or 0)),
           "units": sorted(({"name": k, "n": len(v), "avg": avg(v) if len(v) >= RATE_MIN else None} for k, v in grp(lambda x: (pts.get(x.get("pid")) or {}).get("unit") or "غير محددة").items()), key=lambda x: -x["n"]),
           "q": {RQ[k]: avg([x["q"][k] for x in rt if (x.get("q") or {}).get(k)]) for k in RQ}}
    # 5) الانتظار والذروة: من تسجيل الحضور (QR) حتى بدء الجلسة، وتوزيع الحضور بالساعة
    waits, hrs, heat = [], {}, {}
    for i, a in att.items():
        if not (frm <= a.get("date", "") <= to) or not a.get("at"): continue
        h_ = datetime.fromtimestamp(a["at"] / 1000).hour; e = hrs.setdefault(h_, [0, 0.0, 0])
        e[0] += 1
        dt_ = datetime.fromtimestamp(a["at"] / 1000); k_ = ((dt_.weekday() + 1) % 7, dt_.hour); heat[k_] = heat.get(k_, 0) + 1
        if a.get("start") and 0 <= (a["start"] - a["at"]) / 60000 < 720:
            w_ = (a["start"] - a["at"]) / 60000; e[1] += w_; e[2] += 1; waits.append((w_, a.get("doc"), (pts.get(a.get("pid")) or {}).get("unit") or a.get("unit") or "غير محددة"))
    def wgrp(idx, label):
        g = {}
        for w in waits: g.setdefault(w[idx], []).append(w[0])
        return sorted(({"name": label(k), "n": len(v), "avg": round(sum(v) / len(v), 1), "over30": round(100 * sum(1 for x in v if x > 30) / len(v), 1)} for k, v in g.items()), key=lambda x: -x["avg"])
    hours = [{"hour": h_, "n": e[0], "avg": round(e[1] / e[2], 1) if e[2] else None} for h_, e in sorted(hrs.items())]
    peak = max(hours, key=lambda x: x["n"])["hour"] if hours else None
    allw = [w[0] for w in waits]
    wait = {"n": len(allw), "avg": round(sum(allw) / len(allw), 1) if allw else None, "over30": round(100 * sum(1 for x in allw if x > 30) / len(allw), 1) if allw else None,
            "therapists": wgrp(1, nm), "units": wgrp(2, lambda k: k), "hours": hours, "peak": peak, "heat": [[d_, h_, n_] for (d_, h_), n_ in sorted(heat.items())]}
    back = []
    for pid, p in pts.items():
        if p.get("st") in (ST_FILL, ST_WAIT):
            lg = p.get("statusLog") or []; since = ld(lg[-1]["at"]) if lg else regdate(p)
            back.append({"id": pid, "name": p.get("name", ""), "st": p["st"], "days": max(0, dd(since, t0)) if since else 0, "fileNo": p.get("fileNo", "")})
    back.sort(key=lambda x: -x["days"])
    # 6) الازدحام والسعة
    wd = {k: {"day": k, "sched": 0, "att": 0, "dates": set()} for k in WDN}
    for i, x in sess.items():
        if frm <= x["date"] <= to:
            w = wd[WDN[(datetime.strptime(x["date"], "%Y-%m-%d").weekday() + 1) % 7]]; w["sched"] += 1; w["att"] += i in att; w["dates"].add(x["date"])
    weekday = [{"day": w["day"], "sched": w["sched"], "att": w["att"], "avg": round(w["sched"] / len(w["dates"]), 1) if w["dates"] else 0} for w in wd.values() if w["sched"]]
    lvs = list(alldocs(c, "leaves").values()); wdn = wdays(frm, to)
    util = []
    for k, u in users.items():
        if u["role"] != "معالج" or not u["active"]: continue
        n = sum(1 for x in sess.values() if x["doc"] == k and frm <= x["date"] <= to); cap = DAY_CAP * max(0, wdn - lvd(lvs, k, frm, to))
        util.append({"name": u["name"], "unit": u["unit"] or "", "sched": n, "cap": cap, "pct": round(100 * n / cap, 1) if cap else None})
    util.sort(key=lambda x: -(x["pct"] or 0))
    def _occ(items):
        s_, c_ = sum(x["sched"] for x in items), sum(x["cap"] for x in items)
        return {"sched": s_, "cap": c_, "pct": round(100 * s_ / c_, 1) if c_ else None}
    uo = {}
    for x in util: uo.setdefault(x["unit"] or "غير محددة", []).append(x)
    units_occ = sorted(({"unit": k, "ths": len(v), **_occ(v)} for k, v in uo.items()), key=lambda x: -(x["pct"] or 0))
    # 7) قرارات الطبيب المعلقة
    pend = sorted(({"id": pid, "name": p.get("name", ""), "decision": p["pendDec"].get("decision", ""), "days": max(0, dd(ld(p["pendDec"]["at"]), t0)), "fileNo": p.get("fileNo", "")} for pid, p in pts.items() if p.get("pendDec")), key=lambda x: -x["days"])
    return {"outcomes": outcomes, "dropouts": drops[:100], "commit": commit, "sat": sat, "wait": wait, "backlog": back[:15], "load": {"weekday": weekday, "util": util, "day_cap": DAY_CAP, "clinic": _occ(util), "units": units_occ}, "pending": pend}


def dx_key(t):
    t = re.sub(r"[\u064B-\u0652\u0640]", "", str(t or "")).lower()
    t = t.translate(str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ة": "ه", "ى": "ي", "ؤ": "و", "ئ": "ي"}))
    t = re.sub(r"[^\w\s]", " ", t)
    return " ".join(re.sub(r"^ال(?=\w{3})", "", w) for w in t.split())


def dx_stats(P):
    g = {}
    for p in P:
        raw = str(p.get("dx") or "").strip(); k = dx_key(raw) or ""
        e = g.setdefault(k, {"names": {}, "all": 0, "active": 0, "unit": {}, "sex": {}})
        if raw: e["names"][raw] = e["names"].get(raw, 0) + 1
        e["all"] += 1; e["active"] += p.get("st") == "نشط"
        u_ = p.get("unit") or "غير محددة"; e["unit"][u_] = e["unit"].get(u_, 0) + 1
        s_ = p.get("sex") or "—"; e["sex"][s_] = e["sex"].get(s_, 0) + 1
    out = [{"n": max(e["names"], key=e["names"].get) if e["names"] else "غير مسجّل", "all": e["all"], "active": e["active"], "unit": e["unit"], "sex": e["sex"], "none": not e["names"]} for e in g.values()]
    return sorted(out, key=lambda x: (x["none"], -x["all"], x["n"]))


def build_report(c, frm, to):
    """تقارير الفترة [frm,to]: الغياب = جلسة مجدولة انتهى يومها بلا حضور (QR)؛ المنجزة = حضر وسُجّل إنهاء الجلسة."""
    sess, att, pts, lv, rvs = (alldocs(c, k) for k in ("sess", "att", "patients", "leaves", "reviews"))
    users = {r["id"]: dict(r) for r in c.execute("select id,name,role,unit,active from users")}
    t0, closed = today(), tmin() >= CUT
    tot, byth, byun, byday, fz = _ctr(), {}, {}, {}, frozen_dates(c)
    for i, x in sess.items():
        d = x["date"]
        if not (frm <= d <= to) or d in fz: continue
        a = att.get(i)
        un = (pts.get(x["pid"]) or {}).get("unit") or (a or {}).get("unit") or "غير محددة"
        for ctr in (tot, byth.setdefault(x["doc"], _ctr()), byun.setdefault(un, _ctr()), byday.setdefault(d, _ctr())):
            ctr["sched"] += 1
            if a and a.get("left"): ctr["left"] += 1
            elif a:
                ctr["att"] += 1
                if a.get("end"): ctr["done"] += 1
                if a.get("start") and a.get("end") and not a.get("autoClosed") and 0 < (a["end"] - a["start"]) / 60000 <= DUR_CAP:
                    ctr["dsum"] += (a["end"] - a["start"]) / 60000; ctr["dn"] += 1
                if a.get("at") and a.get("start") and 0 <= (a["start"] - a["at"]) / 60000 < 720:
                    ctr["wsum"] += (a["start"] - a["at"]) / 60000; ctr["wn"] += 1
            elif d < t0 or (d == t0 and closed): ctr["absent"] += 1
            else: ctr["pending"] += 1
    walkin = sum(1 for i, a in att.items() if frm <= a["date"] <= to and i not in sess)
    days, d = [], datetime.strptime(frm, "%Y-%m-%d")
    while d.strftime("%Y-%m-%d") <= to:
        k = d.strftime("%Y-%m-%d"); days.append(dict(_fin(byday.get(k, _ctr())), date=k)); d += timedelta(days=1)
    leave_days = lambda k: lvd(lv.values(), k, frm, to)
    ths = set(byth) | {i for i, u in users.items() if u["role"] == "معالج" and u["active"]}
    therapists = sorted((dict(_fin(byth.get(i, _ctr())), id=i, name=(users.get(i) or {}).get("name", "—"), unit=(users.get(i) or {}).get("unit") or "", leave_days=leave_days(i)) for i in ths), key=lambda r: -r["sched"])
    P = list(pts.values())
    extra = sorted(({p.get("unit") for p in P if p.get("unit")} | set(byun)) - set(UNITS) - {"غير محددة"})
    units = [dict(_fin(byun.get(un, _ctr())), unit=un, patients=sum(1 for p in P if p.get("unit") == un and p.get("st") == "نشط")) for un in list(UNITS) + extra]
    if "غير محددة" in byun: units.append(dict(_fin(byun["غير محددة"]), unit="غير محددة", patients=0))
    _drid = lambda p: (p.get("dr") or p.get("createdBy") or "")
    doctors = sorted(({"id": i, "name": re.sub(r"^\s*د\s*\.\s*|^\s*د\s+", "", u_["name"]), "active": sum(1 for p in P if _drid(p) == i and p.get("st") == "نشط"), "files": sum(1 for p in P if _drid(p) == i),
                       "pend": sum(1 for p in P if _drid(p) == i and p.get("pendDec"))} for i, u_ in users.items() if u_.get("role") == "طبيب" and u_.get("active", 1)), key=lambda x: -x["files"])
    for t_ in therapists: t_["patients"] = sum(1 for p in P if p.get("doc") == t_["id"] and p.get("st") == "نشط")
    for u_ in units:
        u_["files"] = sum(1 for p in P if (p.get("unit") or "غير محددة") == u_["unit"]); u_["ths"] = sum(1 for t_ in therapists if (t_["unit"] or "غير محددة") == u_["unit"])
    def age(p):
        try: return int(p.get("age"))
        except Exception: return None
    ld = lambda ms: datetime.fromtimestamp(ms / 1000).strftime("%Y-%m-%d")
    decided = [r for r in rvs.values() if r.get("decidedAt") and frm <= ld(r["decidedAt"]) <= to]
    lam_ = last_att_map(c)
    exams = {"open": sum(r["state"] == "open" for r in rvs.values()), "overdue": sum(r["state"] == "open" and r["due"] < t0 for r in rvs.values()),
             "blocked": sum(1 for pid in pts if exam_block(c, pid)), "waiting": sum(1 for pid_, p_ in alldocs(c, "patients").items() if reeval_state(c, pid_, p_, lam_)["s"] in ("open", "over")), "decided": len(decided),
             "decisions": {k: sum(r.get("decision") == k for r in decided) for k in DEC},
             "checks": sum(1 for p in P for ch in (p.get("checks") or []) if isinstance(ch, dict) and frm <= str(ch.get("d", "")) <= to)}
    th_ids = [i for i, u in users.items() if u["role"] == "معالج" and u["active"]]
    staff = {"therapists": len(th_ids), "onleave": sum(1 for i in th_ids if any(l.get("doc") == i and l.get("from", "") <= t0 <= l.get("to", "") for l in lv.values()))}
    patients = {"total": len(P), "active": sum(1 for p in P if p.get("st") == "نشط"), "new": sum(1 for p in P if frm <= regdate(p) <= to),
                "status": {k: sum(p.get("st") == k for p in P) for k in STATUSES},
                "unit": {k: sum(p.get("unit") == k for p in P) for k in list(UNITS) + extra},
                "sex": {k: sum(p.get("sex") == k for p in P) for k in ("ذكر", "أنثى")},
                "age": {n: sum(1 for p in P if age(p) is not None and lo <= age(p) <= hi) for n, lo, hi in AGES}, "dx": dx_stats(P)}
    return {"from": frm, "to": to, "kpi": dict(_fin(tot), walkin=walkin), "daily": days, "therapists": therapists, "units": units, "patients": patients, "doctors": doctors, "staff": staff, "exams": exams,
            "walkins": walk_rows(att, sess, pts, users, frm, to),
            "initsub": [{"date": m_["date"], "patient": (pts.get(pid_) or {}).get("name", ""), "therapist": plain_n((users.get(m_["by"]) or {}).get("name", ""))}
                        for pid_ in pts for m_ in prog_doc(c, pid_)["m"] if m_.get("sub") and not m_.get("void") and frm <= m_["date"] <= to],
            "exc": [{"date": a_["date"], "patient": (pts.get(a_["pid"]) or {}).get("name", ""), "therapist": plain_n((users.get(a_.get("doc")) or {}).get("name", "")), "why": a_["exc"]} for a_ in sorted(att.values(), key=lambda z: z["date"]) if a_.get("exc") and frm <= a_["date"] <= to],
            "insights": build_insights(c, frm, to, sess, att, pts, users, rvs)}


def insight_sheets(I):
    if not I: return []
    O, W, S, L = I["outcomes"], I["wait"], I["sat"], I["load"]
    return [
        ("نتائج العلاج", [["البند", "القيمة"]] + [["عدد " + k, v] for k, v in O["counts"].items()] + [["متوسط الجلسات حتى الإنهاء", O["avg_sessions"] or ""], ["متوسط أيام العلاج", O["avg_days"] or ""], ["نسبة من تحسّنت قياساتهم %", O["improved_pct"] or ""]] +
                       [[], ["المريض", "الحالة", "التاريخ", "الجلسات", "الأيام", "تحسّن"]] + [[x["name"], x["st"], x["date"], x["sessions"], x["days"] if x["days"] is not None else "", "نعم" if x["improved"] else ("لا" if x["measured"] else "بلا قياسات")] for x in O["rows"]]),
        ("المنقطعون", [["المريض", "رقم الملف", "الهاتف", "المعالج", "الوحدة", "جلسات متتالية فائتة", "آخر حضور"]] + [[x["name"], x["fileNo"], x["phone"], x["doc"], x["unit"], x["missed"], x["last"] or "—"] for x in I["dropouts"]]),
        ("الالتزام", [["مستوى الالتزام", "عدد المرضى"]] + [[k, v] for k, v in I["commit"]["dist"].items()] + [[], ["المعالج", "متوسط الحضور %", "مرضى"]] + [[x["name"], x["pct"], x["patients"]] for x in I["commit"]["therapists"]] +
                    [[], ["الوحدة", "متوسط الحضور %", "مرضى"]] + [[x["name"], x["pct"], x["patients"]] for x in I["commit"]["units"]]),
        ("الرضا", [["البند", "المتوسط", "عدد التقييمات"], ["الإجمالي", S["avg"] or "", S["n"]]] + [[k, v or "", ""] for k, v in S["q"].items()] + [[], ["المعالج", "المتوسط", "التقييمات"]] +
                 [[x["name"], x["avg"] or "غير كافٍ", x["n"]] for x in S["therapists"]] + [[], ["الوحدة", "المتوسط", "التقييمات"]] + [[x["name"], x["avg"] or "غير كافٍ", x["n"]] for x in S["units"]]),
        ("الانتظار والذروة", [["البند", "القيمة"], ["متوسط الانتظار (دقيقة)", W["avg"] if W["avg"] is not None else ""], ["نسبة من انتظر أكثر من 30 دقيقة %", W["over30"] if W["over30"] is not None else ""], ["ساعة الذروة", W["peak"] if W["peak"] is not None else ""],
                            [], ["الساعة", "عدد الحاضرين", "متوسط الانتظار (د)"]] + [[x["hour"], x["n"], x["avg"] if x["avg"] is not None else ""] for x in W["hours"]] +
                           [[], ["المعالج", "متوسط الانتظار (د)", "أكثر من 30د %", "الحالات"]] + [[x["name"], x["avg"], x["over30"], x["n"]] for x in W["therapists"]] +
                           [[], ["الوحدة", "متوسط الانتظار (د)", "أكثر من 30د %", "الحالات"]] + [[x["name"], x["avg"], x["over30"], x["n"]] for x in W["units"]]),
        ("الازدحام", [["اليوم", "جلسات مجدولة", "حضر", "متوسط الجلسات لليوم"]] + [[w["day"], w["sched"], w["att"], w["avg"]] for w in L["weekday"]] +
                    [[], ["إشغال المركز", "جلسات", "السعة", "الإشغال %"], ["المركز", L["clinic"]["sched"], L["clinic"]["cap"], L["clinic"]["pct"] if L["clinic"]["pct"] is not None else ""]] +
                    [[], ["الوحدة", "المعالجون", "جلسات", "السعة", "الإشغال %"]] + [[x["unit"], x["ths"], x["sched"], x["cap"], x["pct"] if x["pct"] is not None else ""] for x in L["units"]] +
                    [[], ["المعالج", "الوحدة", "جلسات", "السعة", "الاستغلال %"]] + [[x["name"], x["unit"], x["sched"], x["cap"], x["pct"] if x["pct"] is not None else ""] for x in L["util"]]),
        ("بانتظار الإجراء", [["المريض", "رقم الملف", "القرار", "منذ (أيام)"]] + [[x["name"], x["fileNo"], x["decision"], x["days"]] for x in I["pending"]] +
                          [[], ["المريض", "رقم الملف", "الحالة", "منذ (أيام)"]] + [[x["name"], x["fileNo"], x["st"], x["days"]] for x in I["backlog"]]),
    ]


def report_sheets(r):
    k, P, E = r["kpi"], r["patients"], r["exams"]
    pct = lambda v: v
    return [
        ("ملخص", [["المؤشر", "القيمة"], ["المركز", CENTER], ["من", r["from"]], ["إلى", r["to"]], ["الجلسات المجدولة", k["sched"]], ["حضر (استلموا QR)", k["att"]], ["الجلسات المنجزة", k["done"]],
                  ["الغياب", k["absent"]], ["حضر وغادر قبل الجلسة", k["left"]], ["بانتظار موعدها", k["pending"]], ["نسبة الحضور %", k["att_rate"]], ["نسبة الإنجاز %", k["done_rate"]], ["نسبة الغياب %", k["absent_rate"]],
                  ["متوسط مدة الجلسة (دقيقة)", k["avg_dur"]], ["متوسط الانتظار قبل الجلسة (دقيقة)", k["avg_wait"]], ["حضور بلا جلسة مجدولة", k["walkin"]],
                  ["مرضى نشطون", P["active"]], ["إجمالي الملفات", P["total"]], ["مرضى جدد في الفترة", P["new"]], ["المعالجون", r["staff"]["therapists"]]]),
        ("يومي", [["التاريخ", "مجدولة", "حضر", "منجزة", "غياب", "بانتظار"]] + [[d["date"], d["sched"], d["att"], d["done"], d["absent"], d["pending"]] for d in r["daily"]]),
        ("المعالجون", [["المعالج", "الوحدة", "مجدولة", "حضر", "منجزة", "غياب", "نسبة الحضور %", "نسبة الإنجاز %", "متوسط مدة الجلسة (د)", "متوسط الانتظار (د)", "أيام الإجازة", "مرضى نشطون"]] +
                     [[t["name"], t["unit"], t["sched"], t["att"], t["done"], t["absent"], t["att_rate"], t["done_rate"], t["avg_dur"], t["avg_wait"], t["leave_days"], t["patients"]] for t in r["therapists"]]),
        ("الأطباء", [["الطبيب", "مرضى نشطون", "إجمالي الملفات", "قرارات معلّقة"]] + [[d_["name"], d_["active"], d_["files"], d_["pend"]] for d_ in r["doctors"]]),
        ("الوحدات", [["الوحدة", "المرضى النشطون", "إجمالي الملفات", "المعالجون", "مجدولة", "حضر", "منجزة", "غياب", "نسبة الحضور %", "نسبة الإنجاز %"]] +
                   [[u["unit"], u["patients"], u["files"], u["ths"], u["sched"], u["att"], u["done"], u["absent"], u["att_rate"], u["done_rate"]] for u in r["units"]]),
        ("المرضى", [["التصنيف", "البند", "العدد"]] + [["الحالة", a, b] for a, b in P["status"].items()] + [["الوحدة", a, b] for a, b in P["unit"].items()] +
                  [["الجنس", a, b] for a, b in P["sex"].items()] + [["العمر", a, b] for a, b in P["age"].items()]),
        ("التشخيص", [["التشخيص", "كل الملفات", "نشط", "ذكور", "إناث"] + list(UNITS) + ["وحدات أخرى"]] + [[x["n"], x["all"], x["active"], x["sex"].get("ذكر", 0), x["sex"].get("أنثى", 0)] + [x["unit"].get(u_, 0) for u_ in UNITS] + [sum(v for k, v in x["unit"].items() if k not in UNITS)] for x in P["dx"]]),
        ("تقييم أولي بدل الطبيب", [["التاريخ", "المريض", "سجّله المعالج"]] + [[x["date"], x["patient"], x["therapist"]] for x in r["initsub"]]),
        ("حضور بلا موعد", [["التاريخ", "المريض", "المعالج", "السبب", "التفاصيل", "تجاوز السقف", "سجّله"]] +
                          [[x["date"], x["patient"], x["therapist"], x["rsn"], x["why"], "نعم" if x["over"] else "", x["by"]] for x in r["walkins"]["rows"]] +
                          [[], ["المريض", "عدد المرات", "منها تجاوز السقف", "الأسباب"]] + [[x["patient"], x["n"], x["over"], x["rsn"]] for x in r["walkins"]["pts"]]),
        ("إعادة التقييم الدوري", [["البند", "العدد"], ["دورات جارية", E["open"]], ["دورات متأخرة", E["overdue"]], ["مرضى بانتظار تقييم المعالج (حان موعدهم)", E["waiting"]], ["مرضى موقوفون بسبب الفحص", E["blocked"]],
                     ["قرارات الأطباء في الفترة", E["decided"]], ["إعادة تقييم سُجّلت في الفترة", E["checks"]]] + [["قرار: " + a, b] for a, b in E["decisions"].items()]),
    ] + insight_sheets(r.get("insights"))


def walk_rows(att, sess, pts, users, frm, to):
    """حضور بلا موعد في الفترة: تفاصيل + تجميع لكل مريض (من تكرر مجيئه)."""
    rows = []
    for i, a in sorted(att.items(), key=lambda z: (z[1].get("date", ""), z[1].get("at", 0))):
        if not (frm <= a.get("date", "") <= to) or i in sess: continue
        rows.append({"date": a["date"], "pid": a.get("pid", ""), "patient": (pts.get(a.get("pid")) or {}).get("name", ""), "therapist": plain_n((users.get(a.get("doc")) or {}).get("name", "")),
                     "rsn": WALK_RSN.get(a.get("rsn"), "— (قبل تفعيل السبب)"), "why": a.get("why", ""), "over": bool(a.get("over")), "by": plain_n((users.get(a.get("by")) or {}).get("name", ""))})
    g = {}
    for x in rows:
        e = g.setdefault(x["pid"], {"patient": x["patient"], "n": 0, "over": 0, "rsn": {}})
        e["n"] += 1; e["over"] += x["over"]; e["rsn"][x["rsn"]] = e["rsn"].get(x["rsn"], 0) + 1
    return {"rows": rows, "pts": sorted([{"patient": e["patient"], "n": e["n"], "over": e["over"], "rsn": "، ".join("%s ×%d" % kv for kv in e["rsn"].items())} for e in g.values()], key=lambda z: -z["n"])}


def _chart_xml(spec, sh):
    q = lambda col, r1, r2=None: "'" + sh + "'!$" + col + "$" + str(r1) + (("%s$%s" % (":$" + col, r2)) if r2 else "")
    esc = lambda v: str(v).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    ser, pal = "", ["4472C4", "ED7D31", "70AD47", "A5A5A5", "FFC000", "5B9BD5"]
    fill = lambda k: '<a:solidFill><a:srgbClr val="%s"/></a:solidFill>' % pal[k % 6]
    for i, (col, h, r1, r2) in enumerate(spec["series"]):
        if spec["kind"] == "line": sp, ex = '<c:spPr><a:ln w="28575">%s</a:ln></c:spPr>' % fill(i), ""
        elif spec["kind"] == "pie":
            sp, ex = "", "".join('<c:dPt><c:idx val="%d"/><c:bubble3D val="0"/><c:spPr>%s</c:spPr></c:dPt>' % (j, fill(j)) for j in range(r2 - r1 + 1))
        else: sp, ex = "<c:spPr>%s</c:spPr>" % fill(i), '<c:invertIfNegative val="0"/>'
        ser += ('<c:ser><c:idx val="%d"/><c:order val="%d"/><c:tx><c:strRef><c:f>%s</c:f></c:strRef></c:tx>%s%s<c:cat><c:strRef><c:f>%s</c:f></c:strRef></c:cat>'
                '<c:val><c:numRef><c:f>%s</c:f></c:numRef></c:val></c:ser>') % (i, i, q(col, h), sp, ex, q(*spec["cat"]), q(col, r1, r2))
    axes = ('<c:catAx><c:axId val="111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/>'
            '<c:tickLblPos val="nextTo"/><c:crossAx val="222"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/></c:catAx>'
            '<c:valAx><c:axId val="222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/><c:numFmt formatCode="General" sourceLinked="0"/>'
            '<c:tickLblPos val="nextTo"/><c:crossAx val="111"/><c:crosses val="autoZero"/></c:valAx>')
    if spec["kind"] == "pie": plot = '<c:pieChart><c:varyColors val="1"/>' + ser + '<c:firstSliceAng val="0"/></c:pieChart>'
    elif spec["kind"] == "line": plot = '<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>' + ser + '<c:marker val="1"/><c:axId val="111"/><c:axId val="222"/></c:lineChart>' + axes
    else: plot = '<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>' + ser + '<c:gapWidth val="80"/><c:axId val="111"/><c:axId val="222"/></c:barChart>' + axes
    return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>' + esc(spec["title"]) + '</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>'
            '<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>' + plot + '</c:plotArea><c:legend><c:legendPos val="b"/></c:legend><c:plotVisOnly val="1"/></c:chart></c:chartSpace>')


def _drawing_xml(a):
    return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
            '<xdr:twoCellAnchor><xdr:from><xdr:col>%d</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>%d</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>%d</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>%d</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>'
            '<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Chart 1"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>'
            '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId1"/></a:graphicData></a:graphic>'
            '</xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>') % a


def xlsx_bytes(sheets, charts=None):
    """ملف xlsx بدون أي مكتبة. charts: {اسم الورقة: مواصفة رسم بياني واحد}."""
    charts = charts or {}
    esc = lambda v: str(v).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    col = lambda n: (col(n // 26 - 1) if n >= 26 else "") + chr(65 + n % 26)
    R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    ws, extra, cidx = [], [], {}
    for si, (name, rows) in enumerate(sheets, 1):
        body = ""
        for ri, row in enumerate(rows, 1):
            cells = ""
            for ci, v in enumerate(row):
                ref = f"{col(ci)}{ri}"
                if isinstance(v, (int, float)) and not isinstance(v, bool): cells += f'<c r="{ref}"><v>{v}</v></c>'
                else:
                    st = ' s="1"' if ri == 1 else ""
                    cells += f'<c r="{ref}" t="inlineStr"{st}><is><t>{esc(v)}</t></is></c>'
            body += f'<row r="{ri}">{cells}</row>'
        drawing = ""
        if name in charts:
            k = len(cidx) + 1; cidx[name] = k; drawing = '<drawing r:id="rId1"/>'
            sp = charts[name]
            extra += [(f"xl/charts/chart{k}.xml", _chart_xml(sp, name)), (f"xl/drawings/drawing{k}.xml", _drawing_xml(sp["anchor"])),
                      (f"xl/drawings/_rels/drawing{k}.xml.rels", f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{R}/chart" Target="../charts/chart{k}.xml"/></Relationships>'),
                      (f"xl/worksheets/_rels/sheet{si}.xml.rels", f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{R}/drawing" Target="../drawings/drawing{k}.xml"/></Relationships>')]
        ws.append('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + R + '"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews><cols><col min="1" max="12" width="22" customWidth="1"/></cols><sheetData>' + body + "</sheetData>" + drawing + "</worksheet>")
    n = len(sheets)
    ct = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
          + "".join(f'<Override PartName="/xl/worksheets/sheet{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' for i in range(1, n + 1))
          + "".join(f'<Override PartName="/xl/drawings/drawing{k}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/><Override PartName="/xl/charts/chart{k}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>' for k in range(1, len(cidx) + 1)) + "</Types>")
    wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + R + '"><sheets>' + "".join(f'<sheet name="{esc(sheets[i][0])}" sheetId="{i + 1}" r:id="rId{i + 1}"/>' for i in range(n)) + "</sheets></workbook>"
    rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + "".join(f'<Relationship Id="rId{i}" Type="{R}/worksheet" Target="worksheets/sheet{i}.xml"/>' for i in range(1, n + 1))
            + f'<Relationship Id="rId{n + 1}" Type="{R}/styles" Target="styles.xml"/></Relationships>')
    styles = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts>'
              '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
              '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
              '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", ct)
        z.writestr("_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + R + '/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        z.writestr("xl/workbook.xml", wb); z.writestr("xl/_rels/workbook.xml.rels", rels); z.writestr("xl/styles.xml", styles)
        for i, x in enumerate(ws, 1): z.writestr(f"xl/worksheets/sheet{i}.xml", x)
        for path_, data_ in extra: z.writestr(path_, data_)
    return buf.getvalue()


def ministry_sheets(c, month):
    """تقرير شهري إحصائي جاهز للإرسال (بلا أسماء مرضى): أعداد فقط. month = YYYY-MM."""
    y, m_ = int(month[:4]), int(month[5:7])
    frm = f"{month}-01"; last = (datetime(y + (m_ == 12), m_ % 12 + 1, 1) - timedelta(days=1)).strftime("%Y-%m-%d"); to = min(last, today())
    return stat_sheets(c, frm, to, "الملخص الشهري", "الشهر", month)


def period_range(kind, d):
    """يومي: اليوم نفسه. أسبوعي: من الأحد إلى السبت الذي يضم التاريخ (مقصوصًا عند اليوم)."""
    dd = datetime.strptime(d, "%Y-%m-%d")
    if kind == "day": return d, d
    st = dd - timedelta(days=(dd.weekday() + 1) % 7)
    return st.strftime("%Y-%m-%d"), min((st + timedelta(days=6)).strftime("%Y-%m-%d"), today())


def periodic_sheets(c, kind, d):
    frm, to = period_range(kind, d)
    sh = stat_sheets(c, frm, to, "الملخص اليومي" if kind == "day" else "الملخص الأسبوعي", "اليوم" if kind == "day" else "الأسبوع", d if kind == "day" else f"{frm} → {to}")
    n = (datetime.strptime(to, "%Y-%m-%d") - datetime.strptime(frm, "%Y-%m-%d")).days + 1
    pe = (datetime.strptime(frm, "%Y-%m-%d") - timedelta(days=1)).strftime("%Y-%m-%d"); ps = (datetime.strptime(pe, "%Y-%m-%d") - timedelta(days=n - 1)).strftime("%Y-%m-%d")
    k, v = build_report(c, frm, to)["kpi"], build_report(c, ps, pe)["kpi"]
    ch = lambda a, b: round(100 * (a - b) / b, 1) if b else ""
    sh.append(("مقارنة بالفترة السابقة", [["المؤشر", f"الحالية ({frm}" + (f" → {to})" if frm != to else ")"), f"السابقة ({ps}" + (f" → {pe})" if ps != pe else ")"), "الفرق", "التغيّر %"]] +
               [[nm, k[x], v[x], round(k[x] - v[x], 1), ch(k[x], v[x])] for nm, x in (("الجلسات المجدولة", "sched"), ("الجلسات المنجزة", "done"), ("الغياب", "absent"), ("حضور بلا موعد", "walkin"), ("نسبة الإنجاز %", "done_rate"))]))
    cx = sum(1 for x in alldocs(c, "cancels").values() if frm <= str(x.get("date", "")) <= to)
    sh[0][1].append(["جلسات أُلغيت (بإلغاء مسجّل)", cx])
    return sh, frm, to


def stat_sheets(c, frm, to, title, plabel, pval):
    r = build_report(c, frm, to); k = r["kpi"]
    att, pts = alldocs(c, "att"), alldocs(c, "patients")
    done = [a for a in att.values() if frm <= a["date"] <= to and a.get("end")]
    uniq = {a["pid"] for a in done if a["pid"] in pts}
    U = [pts[i] for i in uniq]
    age = lambda p: (lambda v: int(v) if str(v).isdigit() else None)(p.get("age"))
    work_days = sum(1 for i in range((datetime.strptime(to, "%Y-%m-%d") - datetime.strptime(frm, "%Y-%m-%d")).days + 1) if is_work((datetime.strptime(frm, "%Y-%m-%d") + timedelta(days=i)).strftime("%Y-%m-%d")))
    ended = {k_: 0 for k_ in ARCH}
    for p in pts.values():
        for e in (p.get("statusLog") or []):
            if e.get("to") in ARCH and not e.get("imp") and frm <= datetime.fromtimestamp(e["at"] / 1000).strftime("%Y-%m-%d") <= to: ended[e["to"]] += 1
    new_p = [p for p in pts.values() if frm <= regdate(p) <= to and not p.get("imported")]
    th = {t["id"]: t for t in r["therapists"]}
    thp = {}
    for a in done: thp.setdefault(a.get("doc"), set()).add(a["pid"])
    units = list(UNITS) + sorted({p.get("unit") for p in pts.values() if p.get("unit")} - set(UNITS))
    sh = [(title, [["البند", "العدد"], ["المركز", CENTER], [plabel, pval], ["الفترة", f"{frm} → {to}"], ["تاريخ الإصدار", today()],
          ["أيام الدوام الفعلية", work_days], [],
          ["المرضى", ""], ["مرضى راجعوا المركز (أُنجزت لهم جلسة)", len(uniq)], ["مرضى جدد سُجّلوا", len(new_p)],
          ["حالات انتهى علاجها (اكتمل)", ended["مكتمل العلاج"]], ["حالات أُوقف علاجها", ended["متوقف"]], ["حالات حُوّلت إلى جهة أخرى", ended["محوّل"]],
          ["مرضى نشطون حاليًا", sum(1 for p in pts.values() if p.get("st") == "نشط")], [],
          ["الجلسات", ""], ["الجلسات المجدولة", k["sched"]], ["الجلسات المنجزة", k["done"]], ["غياب", k["absent"]], ["حضور بلا موعد", k["walkin"]],
          ["نسبة الإنجاز %", k["done_rate"]], ["متوسط الجلسات اليومية", round(k["done"] / work_days, 1) if work_days else 0]]),
          ("حسب الوحدة", [["الوحدة", "مرضى راجعوا", "جلسات منجزة", "مرضى جدد"]] + [[u_, len({a["pid"] for a in done if (pts.get(a["pid"]) or {}).get("unit") == u_}),
              sum(1 for a in done if (pts.get(a["pid"]) or {}).get("unit") == u_), sum(1 for p in new_p if p.get("unit") == u_)] for u_ in units]),
          ("الجنس والعمر", [["الفئة العمرية", "ذكور", "إناث", "غير محدد", "المجموع"]] + [[n, sum(1 for p in U if age(p) is not None and lo <= age(p) <= hi and p.get("sex") == "ذكر"),
              sum(1 for p in U if age(p) is not None and lo <= age(p) <= hi and p.get("sex") == "أنثى"),
              sum(1 for p in U if age(p) is not None and lo <= age(p) <= hi and p.get("sex") not in ("ذكر", "أنثى")),
              sum(1 for p in U if age(p) is not None and lo <= age(p) <= hi)] for n, lo, hi in AGES]
              + [["عمر غير مسجّل", sum(1 for p in U if age(p) is None and p.get("sex") == "ذكر"), sum(1 for p in U if age(p) is None and p.get("sex") == "أنثى"), sum(1 for p in U if age(p) is None and p.get("sex") not in ("ذكر", "أنثى")), sum(1 for p in U if age(p) is None)],
                 ["المجموع", sum(1 for p in U if p.get("sex") == "ذكر"), sum(1 for p in U if p.get("sex") == "أنثى"), sum(1 for p in U if p.get("sex") not in ("ذكر", "أنثى")), len(U)]]),
          ("التشخيصات", [["التشخيص", "عدد المرضى", "ذكور", "إناث"]] + [[x["n"], x["all"], x["sex"].get("ذكر", 0), x["sex"].get("أنثى", 0)] for x in dx_stats(U)]),
          ("المعالجون", [["المعالج", "الوحدة", "مرضى راجعوا", "جلسات منجزة"]] + [[t["name"], t["unit"], len(thp.get(i, ())), t["done"]] for i, t in th.items()])]
    return sh


def full_sheets(r):
    """أوراق التقرير + (إن وُجدت مقارنة) ورقتا المقارنة، مع مواصفات الرسوم البيانية لكل ورقة."""
    sh = report_sheets(r)
    if "prev" in r:
        k, v = r["kpi"], r["prev"]["kpi"]
        defs = [("الجلسات المجدولة", "sched"), ("حضر (استلموا QR)", "att"), ("الجلسات المنجزة", "done"), ("الغياب", "absent"), ("نسبة الحضور %", "att_rate"), ("نسبة الإنجاز %", "done_rate"),
                ("نسبة الغياب %", "absent_rate"), ("متوسط مدة الجلسة (د)", "avg_dur"), ("متوسط الانتظار (د)", "avg_wait"), ("حضور بلا جلسة مجدولة", "walkin")]
        ch = lambda a, b: round(100 * (a - b) / b, 1) if b else ""
        sh.append(("مقارنة", [["المؤشر", f"الحالية ({r['from']} ← {r['to']})", f"السابقة ({r['prev']['from']} ← {r['prev']['to']})", "الفرق", "التغيّر %"]] +
                   [[n, k[x], v[x], round(k[x] - v[x], 1), ch(k[x], v[x])] for n, x in defs]))
        pt = {t["id"]: t for t in r["prev"]["therapists"]}
        sh.append(("مقارنة المعالجين", [["المعالج", "منجزة (حالية)", "منجزة (سابقة)", "نسبة الإنجاز % (حالية)", "نسبة الإنجاز % (سابقة)", "الفرق"]] +
                   [[t["name"], t["done"], (pt.get(t["id"]) or {}).get("done", 0), t["done_rate"], (pt.get(t["id"]) or {}).get("done_rate", 0), round(t["done_rate"] - (pt.get(t["id"]) or {}).get("done_rate", 0), 1)] for t in r["therapists"]]))
    n = {name: len(rows) - 1 for name, rows in sh}
    ch = {}
    if n.get("يومي"): ch["يومي"] = {"kind": "bar", "title": "الاتجاه اليومي", "cat": ("A", 2, n["يومي"] + 1), "series": [("B", 1, 2, n["يومي"] + 1), ("C", 1, 2, n["يومي"] + 1), ("D", 1, 2, n["يومي"] + 1), ("E", 1, 2, n["يومي"] + 1)], "anchor": (7, 1, 18, 20)}
    if n.get("المعالجون"): ch["المعالجون"] = {"kind": "bar", "title": "أداء المعالجين", "cat": ("A", 2, n["المعالجون"] + 1), "series": [("C", 1, 2, n["المعالجون"] + 1), ("E", 1, 2, n["المعالجون"] + 1), ("F", 1, 2, n["المعالجون"] + 1)], "anchor": (0, n["المعالجون"] + 3, 8, n["المعالجون"] + 22)}
    if n.get("الوحدات"): ch["الوحدات"] = {"kind": "bar", "title": "الوحدات الطبية", "cat": ("A", 2, n["الوحدات"] + 1), "series": [("C", 1, 2, n["الوحدات"] + 1), ("E", 1, 2, n["الوحدات"] + 1), ("F", 1, 2, n["الوحدات"] + 1)], "anchor": (9, 1, 19, 20)}
    ch["المرضى"] = {"kind": "pie", "title": "توزيع المرضى حسب الحالة", "cat": ("B", 2, 5), "series": [("C", 1, 2, 5)], "anchor": (4, 1, 12, 19)}
    if "مقارنة" in n: ch["مقارنة"] = {"kind": "bar", "title": "الفترة الحالية مقابل السابقة", "cat": ("A", 2, 5), "series": [("B", 1, 2, 5), ("C", 1, 2, 5)], "anchor": (6, 1, 15, 19)}
    return sh, ch


MON_DEFAULTS = {"absent_rate": 30, "done_rate_min": 60, "short_min": 10, "short_share": 20, "long_min": 120,
                "wait_live": 20, "running_max": 90, "dose_min": 70, "min_base": 5,
                "cx_pat_month": 3, "cx_ther_week": 2, "cx_mist_day": 3, "exc_week": 3, "exc_day": 1, "min_session": 10, "checkin_before": 30, "grace_days": 3,
                "day_cap": DAY_CAP, "week_cap": WEEK_CAP}
SEV = {"high": 0, "med": 1}


def cut_txt(m):
    h, mi = divmod(int(m), 60)
    return "%d:%02d %s" % (h - 12 if h > 12 else h, mi, "صباحًا" if h < 12 else "ظهرًا" if h < 17 else "مساءً")


def cin_cut(c):
    """آخر دقيقة لتسجيل الحضور = نهاية الدوام ناقص المهلة (checkin_before) التي يحددها المدير بالتشاور مع الفريق الطبي."""
    return max(0, CUT - int(mon_settings(c).get("checkin_before", 30) or 0))


def mon_settings(c):
    st = getdoc(c, "settings", "monitor") or {}
    r = {k: st.get(k, v) for k, v in MON_DEFAULTS.items()}
    r.update(day_cap=DAY_CAP, week_cap=WEEK_CAP)   # السعة مصدرها settings/caps
    return r


HIST_KEYS = {"name": "الاسم", "phone": "الهاتف", "unit": "الوحدة", "doc": "المعالج", "dr": "الطبيب", "sex": "الجنس", "age": "العمر", "dx": "التشخيص", "weekly": "الجلسات الأسبوعية", "wkDr": "الجلسات المقترحة",
             "plan": "الخطة", "addr": "العنوان", "emerg": "هاتف الطوارئ", "guard": "ولي الأمر", "hist": "التاريخ المرضي", "completed": "استكمال الملف", "execDec": "تنفيذ القرار"}
HIST_ACT = {"sess_cancel": ("🚫", "إلغاء جلسة"), "sess_uncancel": ("↩", "تراجع عن إلغاء جلسة"), "import_undo": ("↩", "تراجع عن استيراد"), "patient_days": ("📅", "جدولة أيام الجلسات"), "therapist_change": ("🔄", "تغيير المعالج"), "measure_add": ("📈", "تسجيل تقييم"), "measure_void": ("↩", "إبطال تقييم"),
            "rec_add": ("📝", "توصية جديدة"), "rec_edit": ("✏", "تعديل توصية"), "rec_pat": ("📝", "توصية للمريض"), "decision_apply": ("✔", "نُفِّذ قرار الطبيب"), "weekly_decision": ("📆", "قرار الجلسات الأسبوعية"),
            "weekly_unlock": ("🔓", "فتح تعديل الجلسات الأسبوعية"), "remind": ("📲", "تذكير واتساب"), "remind_undo": ("↩", "إلغاء علامة التذكير"), "sys_override": ("⚙", "إجراء بصلاحية مدير النظام"),
            "call": ("🔔", "نداء المريض"), "call_again": ("🔔", "إعادة نداء المريض"), "call_skip": ("⏭", "تخطّي المريض بعد النداء"), "call_retract": ("↩", "سحب النداء"), "call_auto": ("🔔", "نداء تلقائي"),
            "session_close_exc": ("⚠", "إغلاق جلسة باستثناء"), "session_early_end": ("⏹", "إنهاء جلسة مبكرًا"), "doctor_days": ("📅", "جدولة بواسطة الطبيب")}


def patient_history(c, pid, limit=300):
    p = getdoc(c, "patients", pid)
    if not p: return None
    ev = []
    if p.get("reg"):
        ev.append({"at": int(datetime.strptime(p["reg"], "%Y-%m-%d").timestamp() * 1000) if DATE_RX.match(str(p["reg"])) else 0, "who": "", "icon": "📁", "text": f"فُتح الملف (رقم {p.get('fileNo', '—')})" + (" — مستورد من السجل السابق" if p.get("imported") else "")})
    for e in (p.get("statusLog") or []):
        if e.get("imp"): continue
        nm_ = (c.execute("select name from users where id=?", (e.get("by"),)).fetchone() or [""])[0]
        ev.append({"at": e.get("at", 0), "who": nm_, "icon": "🔁", "text": f"تغيّرت الحالة: {e.get('from') or '—'} ← {e.get('to')}" + (f" — {e['why']}" if e.get("why") else "")})
    for ts, nm_, rl_, act, tgt, det in c.execute("select ts,name,role,action,target,detail from audit where target=? or target like ? escape '\\' order by id desc limit ?", (pid, pid.replace("_", "\\_") + "\\_%", limit)):
        icon, txt = "•", act
        if act in ("patients:PUT", "patients:PATCH"):
            ks = [k for k in str(det).split(",") if k]
            if act == "patients:PATCH" and set(ks) <= {"st", "why", "updatedAt", "updatedBy", "reactivatedAt"}: continue   # تغيير الحالة معروض من سجل الحالات
            icon, txt = "📝", "تعديل بيانات الملف" + (": " + "، ".join(HIST_KEYS[k] for k in ks if k in HIST_KEYS) if any(k in HIST_KEYS for k in ks) else "")
        elif act == "patients:DELETE": icon, txt = "🗑", "حذف الملف"
        elif act.startswith("att:"):
            d_ = str(det)
            icon, txt = ("▶", "بدأت الجلسة") if act == "att:PATCH" and d_ == "start" else ("⏹", "انتهت الجلسة") if act == "att:PATCH" and d_ == "end" else ("🧾", "تسجيل حضور" + (f" ({d_})" if re.match(r"^\d\d:\d\d$", d_) else "")) if act == "att:PUT" else ("❌", "إلغاء تسجيل الحضور") if act == "att:DELETE" else ("📍", "تحديث الحضور" + (f": {d_}" if d_ else ""))
        elif act.startswith("sess:"): icon, txt = ("📅", "جدولة جلسة " + str(det)) if act == "sess:PUT" else ("🚫", "حذف جلسة")
        elif act.startswith("reviews:"): icon, txt = "🩺", "قرار إعادة التقييم الدوري: " + str(det)
        elif act.startswith("notes:"): icon, txt = "🗒", "ملاحظة"
        elif act in HIST_ACT: icon, txt = HIST_ACT[act]; txt += (": " + str(det)) if det and act not in ("remind", "call", "call_again") else ""
        else: continue
        ev.append({"at": ts, "who": nm_, "role": rl_, "icon": icon, "text": txt})
    ev.sort(key=lambda x: -x["at"])
    return ev[:limit]


def today_board(c):
    """لوحة المدير الصباحية: كل ما يحتاج انتباهًا اليوم في مكان واحد."""
    d0 = today(); r = build_report(c, d0, d0); I = r["insights"]; k = r["kpi"]
    pts, lv = alldocs(c, "patients"), alldocs(c, "leaves")
    users = {x["id"]: dict(x) for x in c.execute("select id,name,role from users")}
    onl = sorted({(users.get(l.get("doc")) or {}).get("name", "") for l in lv.values() if l.get("from", "") <= d0 <= l.get("to", "") and l.get("status", "approved") == "approved"} - {""})
    tlp = sum(1 for x in tl_docs(c, d0) if x.get("status") == "pending")
    bk = backup_cfg(c); v = bk.get("verify") or {}
    rem = sum(1 for _ in c.execute("select 1 from docs where col='remind' and id>=? and id<?", (d0 + "_", d0 + "`")))
    live = monitor_live(c)
    return {"date": d0, "kpi": k, "exams": r["exams"], "staff": r["staff"], "alerts": live["alerts"][:6],
            "dropouts": len(I["dropouts"]), "dropTop": [x["name"] for x in I["dropouts"][:5]], "pendDec": len(I["pending"]), "backlog": len(I["backlog"]),
            "pts": {"active": sum(1 for p in pts.values() if p.get("st") == "نشط"), "fill": sum(1 for p in pts.values() if p.get("st") == ST_FILL), "wait": sum(1 for p in pts.values() if p.get("st") == ST_WAIT)},
            "onLeave": onl, "tlPending": tlp, "noshow": len(noshow_list(c)), "reminded": rem,
            "backup": {"last_ok": bk.get("last_ok"), "error": bk.get("error", ""), "overdue": bool(bk.get("last_ok") and ms() - bk["last_ok"] > 30 * 3600000), "verify": ({"ok": v.get("ok"), "msg": v.get("msg", "")} if v else None)}}


def monitor_live(c):
    """لوحة مباشرة لليوم: حالة كل معالج الآن + تنبيهات (انتظار بلا جلسة جارية، جلسة طويلة)."""
    th, d, n = mon_settings(c), today(), ms()
    users = {r["id"]: dict(r) for r in c.execute("select id,name,unit,active from users where role='معالج'")}
    sess, att, pts, lv = (alldocs(c, k) for k in ("sess", "att", "patients", "leaves"))
    nm = lambda pid: (pts.get(pid) or {}).get("name", "")
    rows, alerts = [], []
    for k, u in users.items():
        S = [(i, x) for i, x in sess.items() if x["doc"] == k and x["date"] == d]
        A = [(i, a) for i, a in att.items() if a["date"] == d and a["doc"] == k and not a.get("left")]
        if not u["active"] and not S and not A: continue
        leave = any(l["doc"] == k and l["from"] <= d <= l["to"] for l in lv.values()) or bool(tl_active(c, k))
        running = [a for i, a in A if a.get("start") and not a.get("end")]
        waiting = [a for i, a in A if not a.get("start")]
        done = [a for i, a in A if a.get("end")]
        called = [a for a in waiting if a.get("callAt")]            # مريض استُدعي: التأخير بعد النداء على المريض لا على المعالج
        uncalled = [a for a in waiting if not a.get("callAt")]
        wmax = round(max([(n - a["at"]) / 60000 for a in uncalled] or [0]), 1)
        el = round(max([(n - a["start"]) / 60000 for a in running] or [0]), 1)
        cl = max(called, key=lambda a: a["callAt"]) if called else None
        cmin = round((n - cl["callAt"]) / 60000, 1) if cl else 0
        status = ("في إجازة" if leave else "في جلسة" if running else "بانتظار المريض المستدعى" if cl else "ينتظره مرضى" if waiting else "لا مرضى حاليًا" if (S or A) else "لا جلسات اليوم")
        rows.append({"id": k, "name": u["name"], "unit": u["unit"] or "", "status": status, "leave": leave, "scheduled": len(S), "arrived": len(A),
                     "done": len(done), "waiting": len(waiting), "running": len(running), "not_arrived": sum(1 for i, x in S if i not in att),
                     "max_wait": wmax, "elapsed": el, "current": [nm(a["pid"]) for a in running][:1], "queue": [nm(a["pid"]) for a in uncalled][:5],
                     "called": nm(cl["pid"]) if cl else "", "called_min": cmin, "called_n": cl.get("callN", 1) if cl else 0})
        if not leave and not running and uncalled and not cl and wmax >= th["wait_live"]:
            alerts.append({"type": "idle_wait", "severity": "high", "therapist": k, "pid": uncalled[0]["pid"],
                           "text": f"المعالج {u['name']} بلا جلسة جارية وعنده {len(uncalled)} مريض ينتظر منذ {int(wmax)} دقيقة (أولهم {nm(uncalled[0]['pid'])})."})
        if not leave and not running and cl and cmin >= CALL_WAIT:
            alerts.append({"type": "patient_late", "severity": "med", "therapist": k, "pid": cl["pid"],
                           "text": f"المريض {nm(cl['pid'])} استُدعي منذ {int(cmin)} دقيقة" + (f" (نداء رقم {cl.get('callN', 1)})" if cl.get("callN", 1) > 1 else "") + f" ولم يدخل بعد؛ المعالج {u['name']} بانتظار المريض وليس العكس."})
        for a in running:
            m_ = (n - a["start"]) / 60000
            if m_ >= th["running_max"]:
                alerts.append({"type": "long_running", "severity": "med", "therapist": k, "pid": a["pid"],
                               "text": f"جلسة {nm(a['pid'])} مع {u['name']} جارية منذ {int(m_)} دقيقة (الحد {th['running_max']})."})
    return {"time": n, "therapists": sorted(rows, key=lambda r: r["name"]), "alerts": alerts, "settings": th}




def monitor_scores(c, frm, to):
    """بطاقات أداء المعالجين للفترة مع مؤشر عام وتنبيهات رقابية. المؤشر العام = متوسط المتاح من: نسبة الإنجاز، الجرعة العلاجية المنفذة،
    الالتزام بالجدولة، الالتزام بإجراء إعادة التقييم الدوري."""
    th, t0, closed = mon_settings(c), today(), tmin() >= CUT
    users = {r["id"]: dict(r) for r in c.execute("select id,name,role,unit,active from users")}
    sess, att, pts, lv, notes = (alldocs(c, k) for k in ("sess", "att", "patients", "leaves", "notes"))
    prog_all = alldocs(c, "prog")
    tla = [x for x in alldocs(c, "tleaves").values() if frm <= x["date"] <= to]
    cxa = list(alldocs(c, "cancels").values()); exa = list(alldocs(c, "excs").values()); eea = [a_ for a_ in alldocs(c, "att").values() if a_.get("earlyRc")]
    ths = {i for i, u in users.items() if u["role"] == "معالج" and u["active"]} | {x["doc"] for x in sess.values() if frm <= x["date"] <= to and x["doc"] in users}
    R = {k: {"sched": 0, "att": 0, "done": 0, "absent": 0, "pending": 0, "left": 0, "dsum": 0.0, "dn": 0, "wsum": 0.0, "wn": 0, "short": 0, "long": 0, "subst": 0,
             "unfinished": [], "shorts": [], "absent_by": {}, "days": {}} for k in ths}
    by_pid, done_ids, fz = {}, set(), frozen_dates(c)
    for i, x in sess.items():
        by_pid.setdefault(x["pid"], []).append((x["date"], i))
        if (att.get(i) or {}).get("end"): done_ids.add(i)
        d = x["date"]
        if not (frm <= d <= to) or x["doc"] not in R or d in fz: continue
        r, a, p = R[x["doc"]], att.get(i), pts.get(x["pid"]) or {}
        r["sched"] += 1; r["days"][d] = r["days"].get(d, 0) + 1
        if p.get("doc") and p["doc"] != x["doc"]: r["subst"] += 1
        if a and a.get("left"): r["left"] += 1
        elif a:
            r["att"] += 1
            if a.get("end"): r["done"] += 1
            if a.get("start") and a.get("end") and not a.get("autoClosed"):
                mn = (a["end"] - a["start"]) / 60000
                if 0 < mn < 600:
                    if mn > th["long_min"]: r["long"] += 1          # تُحصى كجلسة طويلة ولا تدخل في المتوسط
                    else:
                        r["dsum"] += mn; r["dn"] += 1
                        if mn < th["short_min"]: r["short"] += 1; r["shorts"].append({"date": d, "pid": x["pid"], "min": round(mn, 1)})
            if a.get("at") and a.get("start") and 0 <= (a["start"] - a["at"]) / 60000 < 720: r["wsum"] += (a["start"] - a["at"]) / 60000; r["wn"] += 1
            if a.get("start") and (a.get("autoClosed") or (not a.get("end") and d < t0)): r["unfinished"].append({"date": d, "pid": x["pid"], "auto": bool(a.get("autoClosed"))})
        elif d < t0 or (d == t0 and closed): r["absent"] += 1; r["absent_by"][x["pid"]] = r["absent_by"].get(x["pid"], 0) + 1
        else: r["pending"] += 1
    weeks, d = [], datetime.strptime(wk(frm)[0], "%Y-%m-%d")
    while d.strftime("%Y-%m-%d") <= to:
        a0, z0 = d.strftime("%Y-%m-%d"), (d + timedelta(days=6)).strftime("%Y-%m-%d")
        if a0 >= frm and z0 <= to and z0 < t0: weeks.append((a0, z0))
        d += timedelta(days=7)
    out, rates_all = [], alldocs(c, "rate")
    for k, r in R.items():
        u = users.get(k) or {}
        mine = [(pid, p) for pid, p in pts.items() if p.get("doc") == k and p.get("completed") and p.get("weekly") and p.get("st") == "نشط"]
        ent = sok = dok = 0; pdose = []
        for pid, p in mine:
            started = regdate(p) if not p.get("completedAt") else datetime.fromtimestamp(p["completedAt"] / 1000).strftime("%Y-%m-%d")
            pe = ps = pd = 0
            for a0, z0 in weeks:
                if started > a0 or lvd(lv.values(), k, a0, z0) >= 3: continue
                w = int(p["weekly"]); sc = [i for dd, i in by_pid.get(pid, []) if a0 <= dd <= z0]
                pe += w; ps += min(len(sc), w); pd += min(sum(i in done_ids for i in sc), w)
            ent += pe; sok += ps; dok += pd
            if pe: pdose.append({"pid": pid, "name": p.get("name", ""), "weekly": p["weekly"], "expected": pe, "scheduled": ps, "done": pd})
        no_sched = [{"pid": pid, "name": p.get("name", "")} for pid, p in mine if not any(dd >= t0 for dd, i in by_pid.get(pid, []))]
        due_n, miss = 0, []
        for pid, p in mine:
            base = cycle_base(p)
            if base and p.get("completed") and cyc_due(base) <= _addd(t0, 7):   # إعادة التقييم الدوري: مستحقة خلال أسبوع أو فات موعدها دون تقييم
                due_n += 1
                ws_ = _addd(cyc_due(base), -WIN_DAYS)
                if cyc_due(base) < t0 and not any(x["date"] >= ws_ for x in live(prog_all.get(pid, {"m": []})["m"])): miss.append({"pid": pid, "name": p.get("name", "")})
        base_n = r["sched"] - r["pending"] - r["left"]
        pc = lambda n_, d_: round(100 * n_ / d_, 1) if d_ else None
        met = {"id": k, "name": u.get("name", "—"), "unit": u.get("unit") or "", "sched": r["sched"], "att": r["att"], "done": r["done"], "absent": r["absent"], "pending": r["pending"], "left": r["left"],
               "att_rate": pc(r["att"], base_n), "done_rate": pc(r["done"], base_n), "absent_rate": pc(r["absent"], base_n),
               "avg_dur": round(r["dsum"] / r["dn"], 1) if r["dn"] else None, "avg_wait": round(r["wsum"] / r["wn"], 1) if r["wn"] else None,
               "short": r["short"], "short_share": pc(r["short"], r["dn"]), "long": r["long"], "unfinished": r["unfinished"][:30], "subst": r["subst"],
               "dose": pc(dok, ent), "sched_comp": pc(sok, ent), "no_sched": no_sched[:30], "notes_due": due_n, "notes_missing": miss[:30],
               "patients": pdose[:60], "absent_by": sorted(({"pid": a, "name": (pts.get(a) or {}).get("name", ""), "n": n_} for a, n_ in r["absent_by"].items()), key=lambda z: -z["n"])[:10],
               "shorts": r["shorts"][:30], "days": r["days"], "active_patients": len(mine),
               "leave_days": lvd(lv.values(), k, frm, to),
               "tl_min": int(sum((x["e"] - x["s"]) / 60000 for x in tla if x["doc"] == k and x["kind"] == "leave" and x["status"] in ("approved", "ended"))),
               "brk": sum(1 for x in tla if x["doc"] == k and x["kind"] == "break"),
               "early": sum(1 for a_ in eea if a_["doc"] == k and frm <= a_["date"] <= to),
               "exc": sum(1 for x in exa if x["doc"] == k and frm <= x["date"] <= to),
               "cx_ther": sum(1 for x in cxa if x["doc"] == k and x["reason"] == "ther" and frm <= datetime.fromtimestamp(x["at"] / 1000).strftime("%Y-%m-%d") <= to),
               "emerg": sum(wdays(max(l["from"], frm), min(l["to"], to)) for l in lv.values() if l.get("emerg") and l["doc"] == k and max(l["from"], frm) <= min(l["to"], to))}
        comps = [v for v in (met["done_rate"] if base_n else None, met["dose"], met["sched_comp"], (100 * (1 - len(miss) / due_n)) if due_n else None) if v is not None]
        met["score"] = round(sum(comps) / len(comps)) if comps else None
        sat = sat_stats(rates_all, k, frm, to)
        met.update(sat_n=sat["n"], sat_avg=sat["avg"] if sat["enough"] else None, sat_enough=sat["enough"], sat_q=sat["q"] if sat["enough"] else {})
        if met["score"] is not None and sat["enough"]: met["score"] = round((1 - SAT_W) * met["score"] + SAT_W * sat["avg"] * 20)
        fl = []
        enough = base_n >= th["min_base"]
        if enough and met["absent_rate"] is not None and met["absent_rate"] >= th["absent_rate"]: fl.append(("high", f"نسبة غياب مرتفعة {met['absent_rate']}٪"))
        if enough and met["done_rate"] is not None and met["done_rate"] < th["done_rate_min"]: fl.append(("high", f"نسبة إنجاز منخفضة {met['done_rate']}٪"))
        if r["dn"] >= th["min_base"] and met["short_share"] >= th["short_share"]: fl.append(("high", f"{r['short']} جلسة أقصر من {th['short_min']} دقائق ({met['short_share']}٪ من المنجزة)"))
        if r["unfinished"]: fl.append(("high", f"{len(r['unfinished'])} جلسة بدأت ولم تُنهَ"))
        if met["dose"] is not None and met["dose"] < th["dose_min"]: fl.append(("high", f"الجرعة العلاجية المنفذة {met['dose']}٪ من المقرر"))
        if sat["enough"] and sat["avg"] < 3.0: fl.append(("high", f"تقييم المرضى منخفض {sat['avg']}/5 ({sat['n']} تقييم)"))
        if r["long"]: fl.append(("med", f"{r['long']} جلسة تجاوزت {th['long_min']} دقيقة"))
        if no_sched: fl.append(("med", f"{len(no_sched)} مريض بلا جلسات مجدولة قادمة"))
        if miss: fl.append(("med", f"{len(miss)} مريض فات موعد إعادة تقييمه الدوري دون تقييم منه"))
        met["flags"] = [{"severity": a, "text": b} for a, b in sorted(fl, key=lambda z: SEV[z[0]])]
        out.append(met)
    out.sort(key=lambda m: (m["score"] is None, -(m["score"] or 0)))
    for i, m in enumerate(out, 1): m["rank"] = i
    avg = lambda xs: round(sum(xs) / len(xs), 1) if xs else None
    clinic = avg([m["done_rate"] for m in out if m["done_rate"] is not None])
    unit_avg = {un: avg([m["done_rate"] for m in out if m["unit"] == un and m["done_rate"] is not None]) for un in {m["unit"] for m in out}}
    for m in out: m["unit_avg_done"] = unit_avg.get(m["unit"])
    alerts = [{"therapist": m["id"], "name": m["name"], **f} for m in out for f in m["flags"]]
    return {"from": frm, "to": to, "therapists": out, "clinic_done_rate": clinic, "alerts": sorted(alerts, key=lambda a: SEV[a["severity"]]), "settings": th, "full_weeks": len(weeks)}


def run_monitor():
    """تنبيه المدير تلقائيًا (بدون تكرار) بالحالات المباشرة وبالجلسات التي بدأت ولم تُنهَ."""
    c = conn(); c.execute("begin immediate")
    try:
        mg = [r[0] for r in c.execute("select id from users where role='مدير' and active=1")]
        pts = alldocs(c, "patients"); users = {r["id"]: r["name"] for r in c.execute("select id,name from users")}
        def once(key, text):
            if getdoc(c, "alerts", key) is None:
                c.execute("insert into docs values('alerts',?,?)", (key, json.dumps({"at": ms()})))
                notify(c, mg, "monitor", "", text)
        for al in monitor_live(c)["alerts"]:
            if al["type"] == "idle_wait": continue    # صار تنبيه «معالج لا يبدأ جلساته» من run_noshow (مع التأجيل والتحويل)
            once(f"{today()}:{al['type']}:{al['therapist']}:{al['pid']}", "رقابة: " + al["text"])
        for i, a in alldocs(c, "att").items():
            if a.get("start") and ((not a.get("end") and a["date"] < today()) or a.get("autoClosed")):
                once("unf:" + i, f"رقابة: جلسة {(pts.get(a['pid']) or {}).get('name', '')} مع {users.get(a['doc'], '')} بتاريخ {a['date']} بدأت ولم يُسجَّل إنهاؤها" + (" وأُغلقت تلقائيًا." if a.get("autoClosed") else "."))
        c.execute("commit")
    except Exception:
        c.execute("rollback"); raise


def run_reviews():
    """يُنفَّذ دوريًا: ينشئ دورة إعادة التقييم الدوري ويُنبّه المعالج (عند دخول آخر أسبوع من الدورة) والطبيب (قبل 3 أيام، يوم الموعد، ثم تذكير يومي عند التأخر)."""
    c = conn(); c.execute("begin immediate")
    try:
        d = today(); dd = datetime.strptime(d, "%Y-%m-%d")
        users = {r["id"]: r for r in c.execute("select id,role,active,name from users")}
        all_docs = [i for i, x in users.items() if x["role"] == "طبيب" and x["active"]]
        mgrs = [i for i, x in users.items() if x["role"] == "مدير" and x["active"]]
        lv_, days_ = list(alldocs(c, "leaves").values()), doc_days(c)
        present = [i for i in all_docs if doc_present(i, d, lv_, days_)]
        reviews = alldocs(c, "reviews")
        sess_ = alldocs(c, "sess"); tm_ = (dd + timedelta(days=1)).strftime("%Y-%m-%d")
        for pid, p in alldocs(c, "patients").items():   # تذكير الطبيب بالتقييم الأولي المؤجَّل: قبل أول جلسة بيوم، أو بعد مرور يوم على إنشاء الملف (مرة يوميًا)
            if p.get("st") not in ("نشط", "قيد الاستكمال", "بانتظار الجدولة") or any(not x.get("void") for x in prog_doc(c, pid)["m"]): continue
            dr_ = dr_of(c, p)
            if not dr_: continue
            nx_ = sorted(x["date"] for x in sess_.values() if x["pid"] == pid and x["date"] >= d)
            if not ((nx_ and nx_[0] <= tm_) or (p.get("reg") and p["reg"] < d)): continue
            if (getdoc(c, "nbrem", pid) or {}).get("d") == d: continue
            c.execute("insert or replace into docs values('nbrem',?,?)", (pid, json.dumps({"d": d})))
            notify(c, [dr_], "needbase", pid, "التقييم الأولي للمريض %s لم يُسجَّل بعد%s. سجّله من ملف المريض." % (p.get("name", ""), " (أول جلسة " + nx_[0] + ")" if nx_ else ""))
        for pid, p in alldocs(c, "patients").items():
            if not p.get("completed") or p.get("st") != "نشط": continue
            base = cycle_base(p)
            if not base: continue
            due = datetime.strptime(cyc_due(base), "%Y-%m-%d")
            left = (due - dd).days
            if left > WIN_DAYS: continue
            rid = f"{pid}_{base}"
            rv = reviews.get(rid) or {"pid": pid, "base": base, "due": due.strftime("%Y-%m-%d"), "state": "open", "pre": False, "dueN": False, "remind": "", "tn": False}
            if rv["state"] != "open": continue
            rv.setdefault("tn", True)   # الدورات القديمة نُبّه فيها المعالج سابقًا
            th = [p["doc"]] if p.get("doc") in users and users[p["doc"]]["active"] else []
            n = p.get("name", "")
            if not rv.get("tn"):   # المعالج: تنبيه واحد عند دخول آخر أسبوع من الدورة
                rv["tn"] = True
                if th: notify(c, th, "review", pid, f"حان وقت إعادة التقييم الدوري للمريض {n} (الموعد {rv['due']}). سيُطلب منك إجراؤها في آخر جلسة له قبل الموعد.")
            if left > 3:
                c.execute("insert or replace into docs values('reviews',?,?)", (rid, json.dumps(rv, ensure_ascii=False))); continue
            mk_ = p.get("dr") or p.get("createdBy")
            sub = ""
            if mk_ in all_docs and mk_ in present: dr = [mk_]
            else:   # الطبيب المسؤول غائب أو غير موجود: يذهب الإشعار للمتواجدين من الأطباء (نيابة)
                dr = [i for i in present if i != mk_] or all_docs
                if mk_ in all_docs:
                    onl = any(l.get("doc") == mk_ and l["from"] <= d <= l["to"] for l in lv_)
                    sub = f"(نيابة عن {users[mk_]['name']} — {'في إجازة' if onl else 'غير متواجد اليوم'}) "
            gr_ = grace(c)
            stop = (f" تتوقف جلساته بعد {gr_ + left} يوم إن لم يُتخذ القرار." if gr_ + left > 0 else " وجلساته موقوفة حتى قرار الطبيب.") if left <= 0 else ""
            if left <= 0 and not assess_date(c, pid, base): stop = " لم يُسجَّل تقييم المعالج بعد (المريض لم يحضر)؛ لا يُتخذ قرار الاستمرار قبله، ويُسمح فقط بالإيقاف أو التحويل."
            if left > 0:
                if rv["pre"]: continue
                rv["pre"] = True; head = f"يقترب موعد إعادة التقييم الدوري الإلزامية للمريض {n} بتاريخ {rv['due']} (بعد {left} يوم)."
            elif not rv["dueN"]:
                rv["dueN"] = rv["pre"] = True; rv["remind"] = d; head = (f"إعادة التقييم الدوري الإلزامية للمريض {n} متأخرة {-left} يوم،{stop}" if left < 0
                        else f"حان موعد إعادة التقييم الدوري الإلزامية للمريض {n} ({rv['due']}).{stop}")
            elif left < 0 and rv["remind"] != d:
                rv["remind"] = d; head = f"تذكير: إعادة التقييم الدوري الإلزامية للمريض {n} متأخرة {-left} يوم،{stop}"
            else: continue
            if left <= -2:   # تصعيد: تأخر يومين فأكثر دون قرار → كل الأطباء والمدير
                dr = list(dict.fromkeys(dr + all_docs + mgrs)); sub = "⚠ تصعيد: " + sub
            notify(c, dr, "review", pid, sub + head + " راجع إعادة التقييم واتخذ القرار.")
            c.execute("insert or replace into docs values('reviews',?,?)", (rid, json.dumps(rv, ensure_ascii=False)))
        c.execute("commit")
    except Exception:
        c.execute("rollback"); raise


def run_autoclose():
    """شبكة أمان: تُغلق الجلسات التي بدأت ولم تُنهَ بعد انتهاء الدوام (أو من أيام سابقة). لا تُحتسب مدتها."""
    c = conn(); c.execute("begin immediate")
    try:
        for i, a in alldocs(c, "att").items():
            if a.get("start") and not a.get("end") and (a.get("date", "") < today() or (a.get("date") == today() and tmin() >= CLOSE)):
                a["end"] = a["start"]; a["autoClosed"] = True; a["autoClosedAt"] = ms()
                c.execute("update docs set data=? where col='att' and id=?", (json.dumps(a, ensure_ascii=False), i))
            if not a.get("start") and not a.get("end") and not a.get("left") and (a.get("date", "") < today() or (a.get("date") == today() and tmin() >= CLOSE)):
                # حضر وغادر قبل الجلسة: يُغلق حضوره بلا احتساب (لا إنجاز ولا غياب ولا من جلسات الأسبوع) ويُنبَّه الاستقبال
                a["left"] = ms(); a["leftAuto"] = True
                c.execute("update docs set data=? where col='att' and id=?", (json.dumps(a, ensure_ascii=False), i))
                if a.get("date", "") >= (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d"):
                    pn_ = (getdoc(c, "patients", a.get("pid", "")) or {}).get("name", ""); tn_ = (c.execute("select name from users where id=?", (a.get("doc"),)).fetchone() or [""])[0]
                    notify(c, staff_ids(c, ("استقبال", "مدير")), "left", a.get("pid", ""), f"المريض {pn_} سجّل حضوره بتاريخ {a.get('date')} ولم تبدأ جلسته مع {tn_} (حضر وغادر قبل الجلسة). لم تُحتسب الجلسة؛ يُرجى التواصل معه أو إعادة جدولتها.")
            if a.get("end") and a.get("pend") and not a.get("closed") and (a.get("date", "") < today() or (a.get("date") == today() and tmin() >= CLOSE)):
                a["closed"] = ms(); a["exc"] = "إغلاق تلقائي — لم يُكمَل التقييم/التوصية"
                c.execute("update docs set data=? where col='att' and id=?", (json.dumps(a, ensure_ascii=False), i))
        c.execute("commit")
    except Exception:
        c.execute("rollback"); raise


HORIZON = 28


def gen_sessions(c, pid, p, actor=""):
    """يوزّع جلسات المريض على أيامه الأسبوعية المختارة للأسابيع الأربعة القادمة (تجديد متدحرج، غير مكرِّر)."""
    days, did = p.get("days") or [], p.get("doc")
    if not days or not did or not p.get("completed") or p.get("st") not in ("نشط", ST_WAIT): return 0, []
    if len(days) != (p.get("weekly") or 0): return 0, []
    start = datetime.strptime(today(), "%Y-%m-%d")
    if tmin() >= CUT: start += timedelta(days=1)
    sess = alldocs(c, "sess"); lv = [l for l in alldocs(c, "leaves").values() if l.get("doc") == did]
    no = set(p.get("noGen") or []); per_day, per_week = {}, {}
    for x in sess.values():
        if x.get("doc") == did:
            per_day[x["date"]] = per_day.get(x["date"], 0) + 1; w0 = wk(x["date"])[0]; per_week[w0] = per_week.get(w0, 0) + 1
    made, skipped = 0, []
    for n in range(HORIZON + 1):
        ds = (start + timedelta(days=n)).strftime("%Y-%m-%d")
        if (datetime.strptime(ds, "%Y-%m-%d").weekday() + 1) % 7 not in days or not is_work(ds) or ds in no or f"{ds}_{pid}" in sess: continue
        if any(l["from"] <= ds <= l["to"] for l in lv): skipped.append(ds + " (إجازة)"); continue
        if exam_block(c, pid, ds): break
        w0 = wk(ds)[0]
        if per_day.get(ds, 0) >= DAY_CAP: skipped.append(ds + " (اكتمل اليوم)"); continue
        if per_week.get(w0, 0) >= WEEK_CAP: skipped.append(ds + " (اكتمل الأسبوع)"); continue
        i_ = f"{ds}_{pid}"
        c.execute("insert or replace into docs values('sess',?,?)", (i_, json.dumps({"pid": pid, "doc": did, "date": ds, "by": actor or did, "id": i_, "auto": True}, ensure_ascii=False)))
        per_day[ds] = per_day.get(ds, 0) + 1; per_week[w0] = per_week.get(w0, 0) + 1; made += 1
    return made, skipped


def run_topup():
    c = conn(); c.execute("begin immediate")
    try:
        sync_closed(c)
        for pid, p in alldocs(c, "patients").items():
            if p.get("st") == "نشط" and p.get("days"): gen_sessions(c, pid, p)
        c.execute("commit")
    except Exception:
        c.execute("rollback"); raise


def sched_fast():
    while True:
        try: run_timed()
        except Exception as e: print("timed:", e)
        if time.time() - HR_T[0] >= HR_SECS:
            HR_T[0] = time.time()
            try: run_hr_sync()
            except Exception as e: print("hrsync:", e)
        if CLOSE - 1 <= tmin() <= CUT + 20:   # نافذة نهاية الدوام (الكهرباء تُفصل بعدها): إغلاق تلقائي ثم نسخة احتياطية بلا انتظار دورة الخمس دقائق
            try: run_autoclose()
            except Exception as e: print("autoclose-fast:", e)
            try: run_backup_if_due()
            except Exception as e: print("backup-fast:", e)
        time.sleep(30)


def sched():
    while True:
        try: run_topup()
        except Exception as e: print("topup:", e)
        try: run_autoclose()
        except Exception as e: print("autoclose:", e)
        try: run_reviews()
        except Exception as e: print("scheduler:", e)
        try: run_monitor()
        except Exception as e: print("monitor:", e)
        try: run_noshow()
        except Exception as e: print("noshow:", e)
        try: run_backup_if_due()
        except Exception as e: print("backup:", e)
        time.sleep(SCHED_SECS)


def validate(c, u, m, col, did, b, old):
    """يرجع None إذا سُمح بالعملية، أو رسالة الرفض. قد يعدّل b (الخادم هو المرجع في الأوقات والرموز)."""
    r, uid = u["role"], u["id"]
    if col == "patients":
        dup_ok = bool(b.pop("dupOk", False)) if isinstance(b, dict) else False
        if m == "PUT" and old is None and r != "طبيب": return "إضافة مريض جديد من صلاحية الطبيب حصرًا."
        if r == "مدير":
            if m == "PATCH" and old and "dr" in b and set(b) <= {"dr", "updatedBy", "updatedAt"}:   # الطبيب المسؤول: للمدير حصرًا
                b["dr"] = str(b["dr"] or "")
                if b["dr"] and not c.execute("select 1 from users where id=? and role='طبيب' and active=1", (b["dr"],)).fetchone(): return "الطبيب المختار غير موجود أو غير فعّال."
                return None
            return "ملفات المرضى للاطلاع فقط للمدير (عدا تعيين الطبيب المسؤول)."
        if r == "استقبال" and m == "PATCH" and old and old.get("st") in ARCH and "st" in b:   # إعادة تنشيط من الأرشيف
            if set(b) - {"st", "why"} or b["st"] != "نشط": return "المريض المؤرشف لا يُعدَّل قبل إعادة تنشيطه."
            b["st"] = ST_WAIT if plan_ok(old) else ST_FILL
            why = str(b.pop("why", ""))[:300]
            b["statusLog"] = (old.get("statusLog") or [])[-49:] + [{"at": ms(), "from": old.get("st"), "to": b["st"], "by": uid, "why": "إعادة تنشيط من الأرشيف" + (": " + why if why else "")}]
            b["reactivatedAt"] = ms(); b["closing"] = None; b["pendDec"] = None
            return None
        if r in ("طبيب", "مدير") and m in ("PUT", "PATCH", "DELETE"):
            # الطبيب والمدير: إضافة مريض جديد وإعادة التنشيط فقط؛ التصحيح والتعيين والحذف للاستقبال
            if m == "DELETE": return "حذف المريض من صلاحيات مدخل البيانات / الاستقبال فقط."
            if m == "PUT" and old is not None: return "تصحيح بيانات المريض من صلاحيات مدخل البيانات / الاستقبال فقط."
            if m == "PATCH" and not set(b) <= {"st", "why", "wkDr"}: return "تصحيح بيانات المريض أو تعيين المعالج من صلاحيات مدخل البيانات / الاستقبال فقط."
            if "wkDr" in b:   # عدد الجلسات المقترح من الطبيب: يُعدَّل قبل استكمال الاستقبال فقط؛ بعده بقرار إعادة التقييم الدوري
                if r != "طبيب": return "عدد الجلسات الأسبوعية من صلاحية الطبيب."
                try: b["wkDr"] = int(b["wkDr"]); assert 1 <= b["wkDr"] <= 5
                except Exception: return "حدد عدد الجلسات الأسبوعية المقترح (من 1 إلى 5)."
                if m == "PATCH":
                    if not old or old.get("completed"): return "بعد استكمال الاستقبال يتغير عدد الجلسات بقرار إعادة التقييم الدوري فقط."
                    bad_ = cap_check(c, did, dict(old, createdBy=old.get("dr") or uid), b["wkDr"], True); _TL.note = None
                    if bad_: return bad_
                    b["weekly_prop_at"] = ms()
            elif m == "PUT" and old is None: return "حدد عدد الجلسات الأسبوعية المقترح (من 1 إلى 5)."
            if m == "PATCH" and b.get("st") in ENDING: return "إنهاء العلاج أو إيقافه أو تحويله يتم عبر قرار إعادة التقييم الدوري، وينفّذه الاستقبال."
            why = str(b.pop("why", ""))[:300]
            for k in ("weekly", "completed", "completedAt", "fileNo", "plan", "planAt", "planBy", "statusLog", "reactivatedAt", "commit"): b.pop(k, None)   # يحددها الاستقبال والخادم فقط
            if m == "PUT" and old is None: b["reg"] = today(); b["createdBy"] = uid; b["dr"] = uid; b["fileNo"] = next_file_no(c); b["st"] = ST_FILL   # يحددها الخادم
            if m == "PATCH" and old and b.get("st") != old.get("st") and "st" in b:
                if b["st"] in (ST_FILL, ST_WAIT): return "هذه الحالة تُحدَّد تلقائيًا ولا تُعيَّن يدويًا."
                if b["st"] == "نشط" and old.get("st") in (ST_FILL, ST_WAIT): return "يصبح المريض «نشط» تلقائيًا عند جدولة أول جلسة له."
            if m == "PATCH" and old and b.get("st") and b["st"] != old.get("st"):
                b["statusLog"] = (old.get("statusLog") or [])[-49:] + [{"at": ms(), "from": old.get("st"), "to": b["st"], "by": uid, "why": why}]
                if b["st"] == "نشط": b["reactivatedAt"] = ms(); b["closing"] = None; b["pendDec"] = None
            if m != "DELETE":
                o = old or {}
                doc, unit = b.get("doc", o.get("doc")), b.get("unit", o.get("unit"))
                if doc and (old is None or doc != o.get("doc") or unit != o.get("unit")):
                    if not unit: return "اختر الوحدة الطبية قبل تعيين المعالج."
                    row = c.execute("select unit from users where id=? and role='معالج' and active=1", (doc,)).fetchone()
                    if not row: return "المعالج المختار غير موجود أو غير فعّال."
                    if row[0] != unit: return "المعالج المختار لا يتبع الوحدة الطبية المحددة."
            if m == "PUT" and old is None and not (b.get("unit") and b.get("doc")): return "حدد الوحدة الطبية والمعالج المسؤول قبل حفظ المريض."
            if m == "PUT" and old is None:
                bad_ = cap_check(c, did, dict(b, createdBy=uid), b["wkDr"], True); _TL.note = None
                if bad_: return bad_
            if m == "PUT" and old is None:
                hard, soft = dup_find(c, b.get("name"), b.get("phone"))
                if hard: return dup_msg(hard)
                if soft and not dup_ok: return "تحذير تشابه: يوجد مريض باسم مشابه: «%s» — ملف رقم %s (%s). هل تريد المتابعة بإضافة مريض جديد؟" % (soft[0]["name"], soft[0].get("fileNo") or "—", soft[0]["st"])
            return None
        if r == "استقبال" and m == "DELETE":
            if any(x.get("pid") == did for k in ("sess", "att") for x in alldocs(c, k).values()):
                return "لا يمكن حذف مريض له جلسات أو سجل حضور. انقله إلى الأرشيف بقرار الطبيب بدل حذفه."
            return None
        if r == "استقبال" and m == "PATCH" and old and set(b) <= RECEP_KEYS:
            if "weekly" in b or not old.get("completed"):
                lockv = old.get("weekly") if old.get("completed") else old.get("wkDr")   # مثبّت بقرار الطبيب
                ul = old.get("unlock")
                if lockv and "weekly" not in b: b["weekly"] = lockv
                try:
                    w = int(b.get("weekly"))
                    assert 1 <= w <= 5
                except Exception:
                    return "حدد عدد الجلسات الأسبوعية للمريض (من 1 إلى 5)."
                if lockv and w != lockv:
                    if not ul: return f"عدد الجلسات الأسبوعية مثبّت بقرار الطبيب ({lockv}). لا يُعدَّل إلا بقرار إعادة التقييم الدوري أو بتجاوز المدير."
                b["weekly"] = w
                if w != old.get("weekly") or not old.get("completed"):
                    bad_ = cap_check(c, did, old, w)
                    if bad_: return bad_
                if ul: b["unlock"] = None
                b["wkDr"] = w
                if not old.get("completed"): b["completed"] = True; b["completedAt"] = ms()
            b.pop("lastCheck", None); b.pop("checks", None)   # موعد إعادة التقييم تلقائي (4 أسابيع من أول جلسة ثم من قرار الطبيب): لا يُدخَل يدويًا
            if "lastCheck" in b and b["lastCheck"] != old.get("lastCheck"):
                if not (isinstance(b["lastCheck"], str) and DATE.match(b["lastCheck"])): return "تاريخ الفحص غير صحيح."
                if any(x["pid"] == did and x["state"] == "open" for x in alldocs(c, "reviews").values()):
                    return "لم يتخذ الطبيب قراره بعد بشأن إعادة التقييم الدوري لهذا المريض."
            if "name" in b:
                b["name"] = str(b["name"]).strip()[:120]
                if not b["name"]: return "اسم المريض مطلوب."
            if ("name" in b and b["name"] != old.get("name")) or ("phone" in b and norm_phone(b["phone"]) != norm_phone(old.get("phone", ""))):
                hard, soft = dup_find(c, b.get("name", old.get("name")), b.get("phone", old.get("phone")), exclude=did)
                if hard: return dup_msg(hard)
                if soft and not dup_ok: return "تحذير تشابه: يوجد مريض باسم أو هاتف مشابه: «%s» — ملف رقم %s (%s). هل تريد حفظ التعديل رغم ذلك؟" % (soft[0]["name"], soft[0].get("fileNo") or "—", soft[0]["st"])
            if old.get("doc") and "doc" in b and b["doc"] != old["doc"]: return "تغيير المعالج المسؤول يتم بقرار الطبيب في إعادة التقييم الدوري فقط."
            if "unit" in b or "doc" in b:   # التصحيح (الوحدة/المعالج) من صلاحية مدخل البيانات / الاستقبال
                doc, unit = b.get("doc", old.get("doc")), b.get("unit", old.get("unit"))
                if doc and (doc != old.get("doc") or unit != old.get("unit")):
                    if not unit: return "اختر الوحدة الطبية قبل تعيين المعالج."
                    row = c.execute("select unit from users where id=? and role='معالج' and active=1", (doc,)).fetchone()
                    if not row: return "المعالج المختار غير موجود أو غير فعّال."
                    if row[0] != unit: return "المعالج المختار لا يتبع الوحدة الطبية المحددة."
            if "dx" in b: b["dx"] = str(b["dx"])[:300].strip()
            if "sex" in b:
                if b["sex"] not in ("ذكر", "أنثى", ""): return "الجنس غير صحيح."
            if "age" in b:
                if str(b["age"]).strip() == "": b["age"] = ""
                else:
                    try: b["age"] = int(b["age"]); assert 0 <= b["age"] <= 120
                    except Exception: return "العمر يجب أن يكون رقمًا من 0 إلى 120."
            if "plan" in b:
                pl = b["plan"]
                if not isinstance(pl, dict): return "الخطة العلاجية غير صحيحة."
                tx = lambda k, n=1000: str(pl.get(k, ""))[:n].strip()
                ex = [{"n": str(e.get("n", ""))[:200].strip(), "d": str(e.get("d", ""))[:200].strip()} for e in (pl.get("exercises") or [])[:30] if isinstance(e, dict) and str(e.get("n", "")).strip()]
                wks = None
                if str(pl.get("weeks", "")).strip():
                    try: wks = int(pl["weeks"])
                    except Exception: return "مدة الخطة يجب أن تكون عددًا من الأسابيع."
                    if not 1 <= wks <= 104: return "مدة الخطة من 1 إلى 104 أسبوعًا."
                ls_, _sg = plan_lists(c); dmap = {nz(x): x for x in ls_["dev"]}; old_dv = {nz(e.get("n", "")) for e in ((old or {}).get("plan") or {}).get("devices") or []}
                dv = []
                for e in (pl.get("devices") or [])[:20]:
                    if not isinstance(e, dict): continue
                    n_ = str(e.get("n", "")).strip()[:120]
                    if not n_: continue
                    if nz(n_) in dmap: n_ = dmap[nz(n_)]
                    elif nz(n_) not in old_dv: return "الجهاز العلاجي «" + n_ + "» غير معتمد. يضيفه المدير من «قوائم الخطة العلاجية»."
                    if nz(n_) not in {nz(x["n"]) for x in dv}: dv.append({"n": n_, "d": str(e.get("d", ""))[:200].strip()})
                b["plan"] = {"goal": tx("goal"), "exercises": ex, "devices": dv, "weeks": wks, "precautions": tx("precautions"), "equipment": tx("equipment", 500),
                             "alerts": tx("alerts"), "baseline": tx("baseline"), "home": tx("home")}
                _TL.plsug = plan_sug_collect(c, b.get("dx", ""), b["plan"])
                b["planAt"], b["planBy"] = ms(), uid
            ex_, pdc = b.pop("execDec", False), old.get("pendDec")
            if ex_ and pdc:   # تنفيذ قرار الطبيب المعلّق عند حفظ الاستقبال
                dec, tgt = pdc.get("decision"), DEC.get(pdc.get("decision"))
                if dec == "تعديل الخطة العلاجية" and ("plan" not in b or plan_sig(b["plan"]) == plan_sig(old.get("plan"))):
                    return "حدّث الخطة العلاجية حسب قرار الطبيب قبل الحفظ."
                note = "قرار الطبيب: " + dec + ((" — " + pdc["dtext"]) if pdc.get("dtext") else "")
                if not tgt:
                    if "lastCheck" not in b:
                        b["lastCheck"] = today(); b["checks"] = (old.get("checks") or []) + [{"d": today(), "n": note, "by": uid, "dec": dec}]
                else:
                    b["st"] = tgt; b["closing"] = {"decision": dec, "dtext": pdc.get("dtext", ""), "at": ms(), "by": pdc.get("by"), "doneBy": uid}
                    b["statusLog"] = (old.get("statusLog") or [])[-49:] + [{"at": ms(), "from": old.get("st"), "to": tgt, "by": uid, "why": note}]
                b["pendDec"] = None
            if old.get("st") == ST_FILL:
                merged = dict(old, **{k: b[k] for k in ("plan", "weekly", "completed") if k in b})
                if plan_ok(merged):
                    b["st"] = ST_WAIT
                    b["statusLog"] = (old.get("statusLog") or [])[-49:] + [{"at": ms(), "from": ST_FILL, "to": ST_WAIT, "by": uid, "why": "اكتملت الخطة العلاجية"}]
            return None
        return "ليست لديك صلاحية على ملفات المرضى."
    if col == "att":
        if m == "PUT" and old is None and r in ("استقبال", "مدير"):
            p = getdoc(c, "patients", b.get("pid"))
            if not is_work(today()): return nowork_msg(today()) if today() in CLOSED else "اليوم عطلة رسمية؛ لا حضور ولا جلسات."
            if tmin() >= cin_cut(c): return "انتهى وقت تسجيل الحضور (%s): قبل نهاية الدوام بـ%d دقيقة ليتمكن المعالج من إنهاء الجلسة والتقييم." % (cut_txt(cin_cut(c)), CUT - cin_cut(c))
            if not p or not p.get("doc") or not p.get("unit"): return "يجب تعيين الوحدة والمعالج للمريض أولًا."
            if p.get("st") in (ST_FILL, ST_WAIT): return "لا يُسجَّل حضور المريض قبل اكتمال خطته وجدولة أول جلسة له."
            if did != today() + "_" + b["pid"]: return "معرّف غير صحيح."
            blocked = exam_block(c, b["pid"])
            if blocked: return blocked
            walk = None
            if not getdoc(c, "sess", did):   # حضور بلا موعد: سبب إلزامي + سقف أسبوعي
                rsn, why_ = str(b.get("rsn") or ""), str(b.get("why") or "").strip()[:200]
                if rsn not in WALK_RSN: return "اختر سبب الحضور بلا موعد."
                if rsn == "oth" and len(why_) < 5: return "اكتب السبب (5 أحرف فأكثر)."
                used_, wkly_ = walk_used(c, b["pid"]), int(p.get("weekly") or 0)
                walk = {"walk": True, "rsn": rsn}
                if why_: walk["why"] = why_
                if wkly_ and used_ >= wkly_:
                    x_ = getdoc(c, "wkx", did)
                    if r == "مدير": walk.update(over=True, appr=uid)
                    elif x_ and x_.get("st") == "approved" and x_.get("rsn") == rsn: walk.update(over=True, appr=x_.get("ap"))
                    else: return "[WK]المريض استوفى جلساته الأسبوعية (%d من %d)؛ الحضور بلا موعد يلزمه موافقة المدير." % (used_, wkly_)
            used = {a.get("code") for a in alldocs(c, "att").values() if a.get("date") == today()}
            code = str(secrets.randbelow(900000) + 100000)
            while code in used: code = str(secrets.randbelow(900000) + 100000)
            tdoc = route_therapist(c, did, p)
            if not tdoc: return "المعالج المعيَّن في إجازة ولا يتوفر معالج متاح من الوحدة نفسها حاليًا."
            b.clear(); b.update(pid=did.split("_", 1)[1], date=today(), t=now().strftime("%H:%M"), unit=p["unit"],
                                doc=tdoc, by=uid, at=ms(), code=code)
            if walk: b.update(walk)
            return None
        _TL.brk = False
        if col == "att" and m == "PATCH" and r == "معالج" and b.get("brk") and b.get("close"): b.pop("brk"); _TL.brk = True
        if m == "PATCH" and r == "معالج" and old and old.get("doc") == uid and old.get("date") == today() and (len(b) == 1 or ({"close", "why"} <= set(b) <= {"close", "why", "rc"}) or set(b) <= {"end", "erc", "ewhy"}):
            if "close" in b:
                if not old.get("end") or old.get("closed"): return "لا يمكن إغلاق هذه الجلسة."
                why = str(b.get("why") or "").strip()[:200]
                if "why" in b:
                    rc_ = str(b.get("rc") or "")
                    if rc_ not in EXC_REASONS: return "اختر سبب الإغلاق الاستثنائي."
                    if rc_ == "other" and len(why) < 10: return "اكتب سبب الإغلاق (10 أحرف فأكثر)."
                    if not old.get("start"): return "الإغلاق الاستثنائي للجلسة التي بدأت وانتهت فقط."
                    pd_ = prog_doc(c, old["pid"]); st0_ = old.get("start") or 0
                    if not close_gap(c, old["pid"], uid, st0_):
                        return "المطلوب مسجّل؛ استخدم «إغلاق الجلسة» العادي."
                    ec_ = exc_counts(c, uid)
                    if ec_["day"] >= ec_["day_lim"]: return "بلغت حدّ الإغلاق الاستثنائي اليومي (%d). يقدّر المدير منحك استثناءً إضافيًا عند الحاجة." % ec_["day_lim"]
                    if ec_["week"] >= ec_["week_lim"]: return "بلغت حدّ الإغلاق الاستثنائي الأسبوعي (%d). يقدّر المدير منحك استثناءً إضافيًا عند الحاجة." % ec_["week_lim"]
                    b["_rc"] = rc_; why = (EXC_REASONS[rc_] + (" — " + why if why else ""))[:220]
                if not why:
                    gap_ = close_gap(c, old["pid"], uid, old.get("start") or 0)
                    if gap_: return gap_
                    gap_ = dev_gap(c, did, old, uid)
                    if gap_: return gap_
                rc2_ = b.get("_rc"); b.clear(); b["closed"] = ms()
                if why: b["exc"] = why
                if rc2_: b["excRc"] = rc2_
                return None
            if "start" in b:
                s = getdoc(c, "sess", did)
                if old.get("start") or old.get("left") or tmin() >= CUT or old.get("doc") != uid or (s and s.get("doc") != uid): return "لا يمكن بدء الجلسة."   # الحضور بلا موعد: لا جلسة مجدولة، سجل الحضور هو الإذن
                for i2, a2 in alldocs(c, "att").items():
                    if i2 != did and a2.get("doc") == uid and a2.get("start") and not a2.get("end"):
                        nm2 = (getdoc(c, "patients", a2.get("pid")) or {}).get("name", "")
                        return f"أنهِ جلسة المريض {nm2} الجارية أولًا قبل بدء جلسة جديدة."
                pc = pending_close(c, uid, did)
                if pc: return f"أغلق جلسة المريض {pc} (التقييم والتوصية) قبل بدء جلسة جديدة."
                blocked = exam_block(c, old["pid"])
                if blocked: return blocked
                wq = (queue_state(c).get(uid) or {"waiting": []})["waiting"]
                if wq and wq[0]["pid"] != old["pid"]: return "ليس دور هذا المريض؛ ابدأ بالمريض الأول في الطابور."
                b["start"] = ms(); return None
            if "end" in b:
                if not old.get("start") or old.get("end"): return "لا يمكن إنهاء الجلسة."
                erc, ewhy = str(b.get("erc") or ""), str(b.get("ewhy") or "").strip()[:200]
                mn_ = mon_settings(c)["min_session"]; el_ = (ms() - old["start"]) / 60000
                b.clear(); b["end"] = ms(); b["pend"] = True
                if mn_ > 0 and el_ < mn_:
                    if erc not in EARLY_REASONS: return "EARLY|%d" % mn_
                    if erc == "other" and len(ewhy) < 10: return "اكتب سبب الإنهاء المبكر (10 أحرف فأكثر)."
                    b["earlyRc"] = erc; b["earlyWhy"] = (EARLY_REASONS[erc] + (" — " + ewhy if ewhy else ""))[:220]; b["earlyMin"] = round(el_, 1)
                return None
        return "غير مسموح."
    if col == "sess" and r == "استقبال" and m == "DELETE":
        return "إلغاء الجلسة يتطلب سببًا: استخدم نافذة «إلغاء الجلسة»."
        if not old: return "الجلسة غير موجودة."
        if old["date"] < today(): return "لا يمكن إلغاء جلسة سابقة."
        if getdoc(c, "att", did): return "لا يمكن إلغاء جلسة سُجّل حضورها."
        return None
    if col == "sess" and r == "معالج":
        if m == "DELETE": return "لا يملك المعالج صلاحية إلغاء الجلسات. يتم الإلغاء عن طريق مدخل البيانات / الاستقبال أو المدير."
        if m == "PUT" and old is None:
            d, pid = b.get("date"), b.get("pid")
            if not (isinstance(d, str) and DATE.match(d) and did == f"{d}_{pid}"): return "بيانات غير صحيحة."
            if not is_work(d): return nowork_msg(d)
            p = getdoc(c, "patients", pid)
            if not p or p.get("doc") != uid or p.get("st") not in ("نشط", ST_WAIT): return "هذا المريض ليس من مرضاك أو لم يكتمل استلامه من الاستقبال."
            if not p.get("completed") or not p.get("weekly"): return "لم يكتمل ملف المريض بعد (عدد الجلسات الأسبوعية غير محدد)."
            if d < today(): return "لا يمكن الجدولة في تاريخ سابق."
            blocked = exam_block(c, pid, d)
            if blocked: return blocked
            if any(l["doc"] == uid and l["from"] <= d <= l["to"] for l in alldocs(c, "leaves").values()): return "هذا اليوم ضمن إجازتك."
            mine = [s for s in alldocs(c, "sess").values() if s["doc"] == uid]
            if sum(s["date"] == d for s in mine) >= DAY_CAP: return f"اكتملت السعة اليومية ({DAY_CAP} مرضى)."
            a, z = wk(d)
            if sum(a <= s["date"] <= z for s in mine) >= WEEK_CAP: return f"اكتملت السعة الأسبوعية ({WEEK_CAP} مريضًا)."
            if sum(s["pid"] == pid and a <= s["date"] <= z for s in alldocs(c, "sess").values()) >= int(p["weekly"]):
                return f"المريض محدد له {p['weekly']} جلسات أسبوعيًا فقط؛ لا يمكن اختيار أيام أكثر."
            b.clear(); b.update(pid=pid, doc=uid, date=d, by=uid)
            return None
        return "غير مسموح."
    if col == "notes":
        if r == "معالج" and m == "PUT" and old is None:
            pid, text = b.get("pid"), str(b.get("text", "")).strip()
            pt = getdoc(c, "patients", pid)
            if not pt or not text: return "اختر المريض واكتب الملاحظة."
            if pt.get("doc") != uid and not any(a.get("pid") == pid and a.get("doc") == uid for a in alldocs(c, "att").values()): return "هذا المريض ليس من مرضاك."
            b.clear(); b.update(pid=pid, doc=uid, text=text[:2000], at=ms())
            return None
        return "غير مسموح."
    if col == "reviews":
        if r in ("طبيب", "مدير") and m == "PATCH" and old and old.get("state") == "open":
            dcn, dtx = b.get("decision"), str(b.get("dtext", ""))[:1000]
            if dcn not in DEC: return "اختر قرارًا صحيحًا."
            if DEC.get(dcn) not in ("متوقف", "محوّل") and not assess_date(c, old.get("pid"), old.get("base")):
                return "لا يُتخذ هذا القرار قبل تسجيل تقييم المعالج لهذا المريض (لم يُقيَّم بعد). المسموح دون تقييم: إيقاف العلاج مؤقتًا أو التحويل إلى جهة أخرى."
            vd = b.get("verdict")
            if vd not in VERD: return "اختر حكمك السريري على حالة الشهر."
            vnote, rtext = str(b.get("vnote", "")).strip()[:500], str(b.get("rtext", "")).strip()[:1000]
            rkind = b.get("rkind") if b.get("rkind") in KINDS else "متابعة"
            nd = str(b.get("newDoc") or "")
            if nd:   # تغيير المعالج مع القرار (غير مسموح مع الإنهاء/الإيقاف/التحويل)
                if DEC.get(dcn): return "لا يُغيَّر المعالج مع قرار إغلاق الملف."
                pt_ = getdoc(c, "patients", old.get("pid")) or {}
                row = c.execute("select unit from users where id=? and role='معالج' and active=1", (nd,)).fetchone()
                if not row: return "اختر المعالج الجديد."
                if nd == pt_.get("doc"): return "المعالج الجديد هو نفسه المعالج الحالي."
                if row[0] != pt_.get("unit"): return "المعالج الجديد يجب أن يتبع وحدة المريض نفسها."
            nw = b.get("newWeekly")
            if nw not in (None, "", 0):
                if DEC.get(dcn): return "لا يُغيَّر عدد الجلسات مع قرار إغلاق الملف."
                try: nw = int(nw); assert 1 <= nw <= 5
                except Exception: return "عدد الجلسات الأسبوعية من 1 إلى 5."
            else: nw = None
            if nd or nw:   # فحص السعة لحظة القرار: المعالج الجديد (أو الحالي) والعدد الجديد (أو الحالي)
                pt_ = getdoc(c, "patients", old.get("pid")) or {}
                tk, wv = (nd or pt_.get("doc")), (nw or int(pt_.get("weekly") or 0))
                if tk and wv:
                    free = WEEK_CAP - week_load(c, tk, old.get("pid"))[0]
                    if wv > free:
                        tn = (c.execute("select name from users where id=?", (tk,)).fetchone() or ["المعالج"])[0]
                        return f"لا طاقة لدى {tn} لـ {wv} جلسات أسبوعيًا (المتاح: {max(0, int(free))} من سعة {WEEK_CAP}). اختر معالجًا آخر أو عددًا أقل."
            b.clear(); b.update(decision=dcn, dtext=dtx, verdict=vd, vnote=vnote, rkind=rkind, rtext=rtext, state="decided", decidedBy=uid, decidedAt=ms(), **({"newDoc": nd} if nd else {}), **({"newWeekly": nw} if nw else {}))
            return None
        return "غير مسموح."
    if col == "leaves" and old and old.get("src") == "hr" and m in ("PUT", "PATCH", "DELETE"): return "هذه الإجازة واردة من دوامي وتُدار هناك."
    if col == "leaves" and r in ("معالج", "طبيب", "مدير") and m == "PUT" and old is None:
        who = uid
        if r != "مدير" and hr_linked(c, who): return "إجازاتك تُقدَّم عبر موظف الإجازات في دوامي وتصل إلى هنا تلقائيًا."
        if r == "مدير":   # المدير يسجّل إجازة طبيب (غياب مفاجئ/مرض)
            who = str(b.get("doc", ""))
            if not c.execute("select 1 from users where id=? and role='طبيب' and active=1", (who,)).fetchone(): return "اختر طبيبًا فعّالًا."
        f, t = b.get("from"), b.get("to")
        if not (isinstance(f, str) and isinstance(t, str) and DATE.match(f) and DATE.match(t) and today() <= f <= t): return "فترة غير صحيحة."
        if any(l["doc"] == who and f <= l["to"] and t >= l["from"] for l in alldocs(c, "leaves").values()): return "تتداخل مع إجازة سابقة."
        reason = str(b.get("reason", ""))[:300]
        b.clear(); b.update(doc=who, **{"from": f, "to": t}, reason=reason, status="approved", at=ms(), by=uid)
        return None
    if col == "leaves" and m == "DELETE" and old and r in ("طبيب", "مدير"):   # إلغاء إجازة طبيب لم تنتهِ
        if not c.execute("select 1 from users where id=? and role='طبيب'", (old.get("doc"),)).fetchone(): return "إجازات المعالجين لا تُلغى."
        if r == "طبيب" and old.get("doc") != uid: return "لا يمكنك إلغاء إجازة طبيب آخر."
        if old.get("to", "") < today(): return "الإجازة المنتهية لا تُلغى."
        return None
    return "غير مسموح."


class H(BaseHTTPRequestHandler):
    server_version = "RC"

    def log_message(self, *a): pass

    def hdrs(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")

    def out(self, code, obj=None, extra=()):
        d = json.dumps(obj if obj is not None else {}, ensure_ascii=False).encode()
        big = code == 200 and len(d) > 30000 and self.path.startswith("/api/c/")   # قوائم كبيرة (آلاف المرضى): ETag + ضغط لتخفيف الشبكة
        etag = '"%s"' % hashlib.md5(d).hexdigest() if big else None
        if big and self.headers.get("If-None-Match") == etag:
            self.send_response(304); self.send_header("ETag", etag); self.send_header("Cache-Control", "no-cache"); self.hdrs(); self.end_headers(); return
        enc = None
        if big and "gzip" in (self.headers.get("Accept-Encoding") or ""):
            import gzip
            d = gzip.compress(d, 3); enc = "gzip"
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(d)))
        self.send_header("Cache-Control", "no-cache" if big else "no-store")
        if big: self.send_header("ETag", etag); self.send_header("Vary", "Cookie, Accept-Encoding")
        if enc: self.send_header("Content-Encoding", enc)
        for k, v in extra: self.send_header(k, v)
        self.hdrs(); self.end_headers(); self.wfile.write(d)

    def err(self, code, msg): self.out(code, {"error": msg})

    def auth(self):
        ck = SimpleCookie(self.headers.get("Cookie", ""))
        t = ck.get("rc")
        if not t: return None
        h = hashlib.sha256(t.value.encode()).hexdigest()
        r = conn().execute("select u.*, s.exp as _exp, s.cap as _cap from sessions s join users u on u.id=s.uid where s.tok=? and s.exp>? and u.active=1", (h, time.time())).fetchone()
        if not r: return None
        u = dict(r); ex_ = u.pop("_exp"); cap_ = u.pop("_cap") or ex_
        if u["role"] != "مدير" and (self.command != "GET" or self.headers.get("X-Act") == "1"):   # نشاط حقيقي من المستخدم يمدّ مهلة الخمول
            new = min(cap_ or ex_, time.time() + IDLE_SECS)
            if new - ex_ > 120:
                try: conn().execute("update sessions set exp=? where tok=?", (new, h))
                except Exception: pass
        return u

    def static(self, path):
        path = {"/": "/index.html", "": "/index.html", "/display": "/display.html", "/d": "/display.html", "/portal": "/portal.html", "/cinqr": "/cinqr.html"}.get(path, path)
        p = (STATIC / path.lstrip("/")).resolve()
        if STATIC.resolve() not in p.parents or not p.is_file(): return self.err(404, "غير موجود")
        d = p.read_bytes()
        ct = {".webmanifest": "application/manifest+json", ".png": "image/png", ".ttf": "font/ttf", ".woff2": "font/woff2"}.get(p.suffix.lower()) or mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        self.send_response(200)
        self.send_header("Content-Type", ct + ("; charset=utf-8" if ct.startswith("text/") or ct.endswith("javascript") else ""))
        self.send_header("Content-Length", str(len(d)))
        self.send_header("Cache-Control", "no-cache")
        self.hdrs(); self.end_headers(); self.wfile.write(d)

    def handle_any(self, m):
        try:
            self.route(m)
        except (ValueError, KeyError, TypeError, json.JSONDecodeError):
            self.err(400, "طلب غير صحيح.")
        except Exception:
            self.err(500, "خطأ في الخادم.")

    do_GET = lambda s: s.handle_any("GET")
    do_POST = lambda s: s.handle_any("POST")
    do_PUT = lambda s: s.handle_any("PUT")
    do_PATCH = lambda s: s.handle_any("PATCH")
    do_DELETE = lambda s: s.handle_any("DELETE")

    def timed(self, c, u, m, path, b):
        role, d0, n = u["role"], today(), ms()
        stf = role in ("مدير", "استقبال")
        if role != "معالج" and not stf: return self.err(403, "غير مسموح.")
        names = {r[0]: r[1] for r in c.execute("select id,name from users")}
        notif_staff = lambda: [x for x in staff_ids(c, ("مدير", "استقبال")) if x != u["id"]]
        if path == "/api/tleaves" and m == "GET":
            if role == "معالج":
                allm = sorted((json.loads(r[0]) for r in c.execute("select data from docs where col='tleaves' and json_extract(data,'$.doc')=?", (u["id"],))), key=lambda x: -x["at"])
                td = [x for x in allm if x["date"] == d0]
                used = sum((x["e"] - x["s"]) / 60000 for x in td if x["kind"] == "leave" and x["status"] in ("pending", "approved", "ended"))
                return self.out(200, {"mine": allm[:20], "breaks_left": max(0, BRK_MAX - sum(1 for x in td if x["kind"] == "break" and x["status"] in ("active", "ended"))), "on": next(iter(tl_active(c, u["id"])), None),
                                      "cap": TL_CAP, "used_min": int(used), "brk_min": BRK_MIN, "brk_max": BRK_MAX, "gap": BRK_GAP})
            docs = [dict(json.loads(r[0]), name=names.get(json.loads(r[0])["doc"], "")) for r in c.execute("select data from docs where col='tleaves' and json_extract(data,'$.date')>=?", (d0,))]
            return self.out(200, {"pending": [x for x in docs if x["status"] == "pending" and x["kind"] == "leave"],
                                  "active": [x for x in docs if x["status"] in ("approved", "active") and x["s"] <= n < x["e"]],
                                  "ths": [{"id": r[0], "name": r[1]} for r in c.execute("select id,name from users where role='معالج' and active=1 order by name")]})
        c.execute("begin immediate")
        try:
            if path == "/api/break" and m == "POST":
                if role != "معالج": raise ValueError("الاستراحة يبدأها المعالج نفسه.")
                e = start_break(c, u, u["id"])
                c.execute("commit"); return self.out(200, {"ok": True, "until": hhmm(e)})
            if path == "/api/tleaves" and m == "POST":
                if role == "معالج":
                    who, ref = u["id"], ""
                    if hr_linked(c, who): raise ValueError("إجازتك الزمنية تُقدَّم عبر موظف الإجازات في دوامي وتصل إلى هنا تلقائيًا.")
                else:
                    who, ref = str(b.get("doc", "")), str(b.get("ref", "")).strip()
                    if role != "مدير" and hr_linked(c, who): raise ValueError("هذا المعالج مربوط بدوامي: تُسجَّل إجازته الزمنية هناك وتصل إلى هنا تلقائيًا. (للمدير تسجيلها يدويًا عند الطوارئ.)")
                    if not c.execute("select 1 from users where id=? and role='معالج' and active=1", (who,)).fetchone(): raise ValueError("اختر معالجًا فعّالًا.")
                    if not 3 <= len(ref) <= 120: raise ValueError("اكتب اسم المسؤول الموافق على الطلب الخطي أو رقم الكتاب.")
                dt = str(b.get("date") or d0)
                if not DATE_RX.match(dt) or not d0 <= dt <= (now() + timedelta(days=7)).strftime("%Y-%m-%d"): raise ValueError("التاريخ: من اليوم حتى 7 أيام.")
                if not is_work(dt): raise ValueError("هذا اليوم ليس يوم دوام.")
                f_, t_ = hm(b.get("from")), hm(b.get("to"))
                if f_ is None or t_ is None or f_ >= t_: raise ValueError("حدد وقتي البدء والانتهاء (البدء قبل الانتهاء).")
                if t_ > CUT: raise ValueError("يجب أن تنتهي الإجازة قبل نهاية الدوام.")
                if t_ - f_ > TL_CAP: raise ValueError("أقصى إجازة زمنية %d دقيقة في اليوم." % TL_CAP)
                s_, e_ = day_ms(dt, f_), day_ms(dt, t_)
                if e_ <= n: raise ValueError("هذا الوقت انتهى.")
                if any(l["doc"] == who and l["from"] <= dt <= l["to"] for l in alldocs(c, "leaves").values()): raise ValueError("المعالج في إجازة يوم كامل في هذا التاريخ.")
                ex = [x for x in tl_docs(c, dt) if x["doc"] == who and x["status"] in ("pending", "approved", "active", "ended")]
                if any(x["s"] < e_ and x["e"] > s_ for x in ex): raise ValueError("تتداخل مع إجازة أو استراحة أخرى.")
                if sum((x["e"] - x["s"]) / 60000 for x in ex if x["kind"] == "leave") + (t_ - f_) > TL_CAP: raise ValueError("يتجاوز %d دقيقة إجازة زمنية في اليوم." % TL_CAP)
                why = str(b.get("reason", "")).strip()
                if not 3 <= len(why) <= 200: raise ValueError("اكتب السبب (3–200 حرفًا).")
                lid = secrets.token_hex(8)
                x = {"id": lid, "kind": "leave", "doc": who, "date": dt, "fm": f_, "tm": t_, "s": s_, "e": e_, "reason": why, "status": "pending", "at": n, "by": u["id"], "byName": u["name"]}
                wn = names.get(who, "")
                if ref: x.update(status="approved", apprBy=u["name"], apprRef=ref, apprAt=n)
                tl_save(c, x); audit(c, u, "tleave_add", who, f"{dt} {b.get('from')}-{b.get('to')} · {why}" + (f" · موافقة: {ref}" if ref else ""))
                if ref:
                    if who != u["id"]: notify(c, [who], "tleave", "", f"سُجّلت لك إجازة زمنية {dt} من {b.get('from')} إلى {b.get('to')} (موافقة: {ref}).")
                    notify(c, notif_staff(), "tleave", "", f"إجازة زمنية للمعالج {wn} {dt} من {b.get('from')} إلى {b.get('to')} — سجّلها {u['name']} بموافقة: {ref}.")
                else:
                    notify(c, staff_ids(c, ("مدير", "استقبال")), "tleave", "", f"طلب إجازة زمنية: المعالج {wn} {dt} من {b.get('from')} إلى {b.get('to')} ({t_ - f_} دقيقة) — {why}. بانتظار الاعتماد بعد التحقق من الطلب الخطي.")
                c.execute("commit"); return self.out(200, {"ok": True, "id": lid, "status": x["status"]})
            mt = re.match(r"^/api/tleaves/([0-9A-Za-z_\-]+)/(approve|reject|cancel|end)$", path)
            if mt and m == "POST":
                x = getdoc(c, "tleaves", mt[1]); act = mt[2]
                if not x: raise ValueError("غير موجود.")
                own = x["doc"] == u["id"]
                if role == "معالج" and not own: raise ValueError("غير مسموح.")
                if act in ("approve", "reject"):
                    if not stf: raise ValueError("الاعتماد لـمدخل البيانات / الاستقبال أو المدير.")
                    if x["status"] != "pending" or x["kind"] != "leave": raise ValueError("الطلب ليس بانتظار الاعتماد.")
                    if x["e"] <= n or n >= x["s"] + TL_GRACE * 60000: raise ValueError("انتهت مهلة اعتماد هذا الطلب؛ يقدّم المعالج طلبًا جديدًا.")
                    if act == "approve":
                        ref = str(b.get("ref", "")).strip()
                        if role == "استقبال" and not 3 <= len(ref) <= 120: raise ValueError("اكتب اسم المسؤول الموافق على الطلب الخطي أو رقم الكتاب.")
                        x.update(status="approved", apprBy=u["name"], apprRef=ref or u["name"], apprAt=n); tl_save(c, x)
                        audit(c, u, "tleave_approve", x["doc"], f"{x['date']} {hhmm(x['s'])}-{hhmm(x['e'])} · {x['apprRef']}")
                        notify(c, [x["doc"]], "tleave", "", f"وُوفق على إجازتك الزمنية {x['date']} من {hhmm(x['s'])} إلى {hhmm(x['e'])}.")
                    else:
                        x.update(status="rejected", apprBy=u["name"], apprAt=n, note=str(b.get("note", ""))[:200]); tl_save(c, x)
                        audit(c, u, "tleave_reject", x["doc"], f"{x['date']} {hhmm(x['s'])}-{hhmm(x['e'])}")
                        notify(c, [x["doc"]], "tleave", "", f"لم يُعتمد طلب إجازتك الزمنية {x['date']} ({hhmm(x['s'])}–{hhmm(x['e'])}).")
                elif act == "cancel":
                    if x["kind"] != "leave" or x["status"] not in ("pending", "approved") or x["s"] <= n < x["e"] or x["e"] <= n: raise ValueError("لا يمكن إلغاء هذا الطلب الآن.")
                    x["status"] = "cancelled"; tl_save(c, x); audit(c, u, "tleave_cancel", x["doc"], x["date"])
                else:   # end: «عدت»
                    if x["status"] not in ("approved", "active") or not x["s"] <= n < x["e"]: raise ValueError("لا توجد إجازة جارية.")
                    x.update(status="ended", e=n); tl_save(c, x); audit(c, u, "tleave_end", x["doc"], x["kind"])
                    x["back"] = True; tl_save(c, x)
                    if x.get("src") == "hr":
                        c.execute("insert or replace into docs values('hrret',?,?)", (x["hrId"], json.dumps({"id": x["hrId"], "leaveId": x["hrId"], "at": now().strftime("%Y-%m-%d %H:%M:%S"), "by": u["name"], "sent": False}, ensure_ascii=False)))
                    if role == "معالج": notify(c, staff_ids(c, ("استقبال",)), "tleave", "", f"عاد المعالج {names.get(x['doc'], '')} من {'استراحته' if x['kind'] == 'break' else 'إجازته الزمنية'}.")
                    if x["kind"] == "leave": return_moved(c, x["doc"], x["s"], u)
                    if auto_call_next(c, u, x["doc"], "عودة المعالج"): notify(c, [x["doc"]], "call_auto", "", "عدت من استراحتك/إجازتك: استُدعي أول المنتظرين تلقائيًا.")
                c.execute("commit"); return self.out(200, {"ok": True})
            c.execute("rollback"); return self.err(404, "غير موجود")
        except ValueError as e:
            c.execute("rollback"); return self.err(400, str(e))

    def walkreq(self, c, u, m, path, b):
        """طلب موافقة المدير على حضور بلا موعد يتجاوز عدد الجلسات الأسبوعية."""
        role, d0 = u["role"], today()
        if role not in ("مدير", "استقبال"): return self.err(403, "غير مسموح.")
        if path == "/api/walkreq" and m == "GET":
            nm = {r[0]: r[1] for r in c.execute("select id,name from users")}
            return self.out(200, {"items": sorted([dict(x, name=(getdoc(c, "patients", x.get("pid")) or {}).get("name", ""), byName=nm.get(x.get("by"), ""), rsnT=WALK_RSN.get(x.get("rsn"), ""))
                                                 for x in alldocs(c, "wkx").values() if x.get("date") == d0], key=lambda x: -x.get("at", 0))})
        c.execute("begin immediate")
        try:
            if path == "/api/walkreq" and m == "POST":
                if role != "استقبال": raise ValueError("طلب الموافقة من مدخل البيانات / الاستقبال؛ والمدير يسجّل مباشرة.")
                pid = str(b.get("pid", "")); p = getdoc(c, "patients", pid); rsn = str(b.get("rsn") or ""); why = str(b.get("why") or "").strip()[:200]
                if not p or p.get("st") != "نشط": raise ValueError("المريض غير موجود أو غير نشط.")
                if rsn not in WALK_RSN: raise ValueError("اختر سبب الحضور بلا موعد.")
                if rsn == "oth" and len(why) < 5: raise ValueError("اكتب السبب (5 أحرف فأكثر).")
                did = d0 + "_" + pid
                if getdoc(c, "att", did) or getdoc(c, "sess", did): raise ValueError("للمريض جلسة أو حضور اليوم.")
                ex = getdoc(c, "wkx", did)
                if ex and ex.get("st") == "pending": raise ValueError("الطلب مرسل بالفعل وبانتظار المدير.")
                used_, wkly_ = walk_used(c, pid), int(p.get("weekly") or 0)
                if not wkly_ or used_ < wkly_: raise ValueError("لا يحتاج موافقة؛ سجّل حضوره مباشرة.")
                x = {"pid": pid, "date": d0, "rsn": rsn, "st": "pending", "by": u["id"], "at": ms()}
                if why: x["why"] = why
                c.execute("insert or replace into docs values('wkx',?,?)", (did, json.dumps(x, ensure_ascii=False)))
                wy = (" — " + why) if why else ""
                audit(c, u, "walk_req", pid, WALK_RSN[rsn] + wy)
                notify(c, staff_ids(c, ("مدير",)), "monitor", pid, f"طلب موافقة: حضور بلا موعد للمريض {p.get('name', '')} يتجاوز جلساته الأسبوعية ({used_} من {wkly_}) — {WALK_RSN[rsn]}{wy} (الطالب {u['name']}).")
                c.execute("commit"); return self.out(200, {"ok": True})
            mt = re.match(r"^/api/walkreq/([\w.-]{1,80})/(approve|reject)$", path)
            if mt and m == "POST":
                if role != "مدير": raise ValueError("الموافقة للمدير فقط.")
                x = getdoc(c, "wkx", mt[1])
                if not x or x.get("st") != "pending": raise ValueError("الطلب غير موجود أو تم البت فيه.")
                ok = mt[2] == "approve"
                x.update(st="approved" if ok else "rejected", ap=u["id"], dat=ms())
                c.execute("update docs set data=? where col='wkx' and id=?", (json.dumps(x, ensure_ascii=False), mt[1]))
                pn = (getdoc(c, "patients", x["pid"]) or {}).get("name", "")
                audit(c, u, "walk_" + mt[2], x["pid"], WALK_RSN.get(x.get("rsn"), ""))
                notify(c, [x["by"]], "monitor", x["pid"], ("وافق المدير على حضور %s بلا موعد؛ سجّل حضوره الآن." if ok else "رفض المدير حضور %s بلا موعد.") % pn)
                c.execute("commit"); return self.out(200, {"ok": True})
            c.execute("rollback"); return self.err(404, "غير موجود")
        except ValueError as e:
            c.execute("rollback"); return self.err(400, str(e))

    def hrsync(self, c, u, m, path, b):
        """إعدادات المزامنة مع دوامي وربط الموظفين — للمدير فقط."""
        if u["role"] != "مدير": return self.err(403, "للمدير فقط.")
        if path == "/api/hrsync" and m == "GET":
            cfg = hr_cfg(c); st = getdoc(c, "settings", "hrstatus") or {}
            return self.out(200, {"on": cfg["on"], "url": cfg["url"], "hasKey": bool(cfg["key"]), "status": st, "proposals": hr_proposals(c),
                                  "emps": [{"id": e.get("id"), "name": e.get("name"), "jobTitle": e.get("jobTitle")} for e in ((getdoc(c, "settings", "hremps") or {}).get("list") or [])]})
        if path == "/api/hrsync/config" and m == "POST":
            url = str(b.get("url", "")).strip().rstrip("/")
            if url and not re.match(r"^https?://[^\s]+$", url): return self.err(400, "عنوان دوامي غير صحيح (مثال: http://127.0.0.1:8090).")
            old = getdoc(c, "settings", "hrsync") or {}
            key = str(b.get("key", "")).strip() or old.get("key", "")
            c.execute("begin immediate")
            c.execute("insert or replace into docs values('settings','hrsync',?)", (json.dumps({"on": bool(b.get("on")), "url": url, "key": key}, ensure_ascii=False),))
            audit(c, u, "hrsync_config", "", f"{'مفعّل' if b.get('on') else 'متوقف'} · {url}")
            c.execute("commit"); return self.out(200, {"ok": True})
        if path in ("/api/hrsync/test", "/api/hrsync/now") and m == "POST":
            cfg = hr_cfg(c)
            if path.endswith("/test"):
                try: d = hr_http(cfg, "/api/sync/export")
                except Exception as e: return self.err(400, "تعذّر الاتصال: %s" % str(e)[:150])
                c.execute("begin immediate")
                c.execute("insert or replace into docs values('settings','hremps',?)", (json.dumps({"list": d.get("employees") or [], "at": ms()}, ensure_ascii=False),))
                c.execute("commit")
                return self.out(200, {"ok": True, "emps": len(d.get("employees") or []), "leaves": len(d.get("leaves") or []), "proposals": hr_proposals(c)})
            st = run_hr_sync(force=True); return self.out(200, st or {})
        if path == "/api/hrsync/link" and m == "POST":
            mp_in = b.get("map") or {}
            emps = {e.get("id") for e in ((getdoc(c, "settings", "hremps") or {}).get("list") or [])}
            users = {r[0] for r in c.execute("select id from users where active=1 and role in ('معالج','طبيب')")}
            mp, seen = {}, set()
            for uid, eid in mp_in.items():
                if not eid: continue
                if uid not in users or eid not in emps: return self.err(400, "ربط غير صحيح.")
                if eid in seen: return self.err(400, "موظف دوامي الواحد لا يُربط بأكثر من حساب.")
                seen.add(eid); mp[uid] = eid
            c.execute("begin immediate")
            c.execute("insert or replace into docs values('settings','hrlink',?)", (json.dumps({"map": mp, "at": ms(), "by": u["name"]}, ensure_ascii=False),))
            audit(c, u, "hrsync_link", "", f"{len(mp)} مربوط"); c.execute("commit")
            return self.out(200, {"ok": True, "linked": len(mp)})
        return self.err(404, "غير موجود")

    def absence(self, c, u, m, path, b):
        if u["role"] not in ("مدير", "استقبال"): return self.err(403, "تسجيل الغياب الطارئ للمدير ومدخل البيانات / الاستقبال.")
        d0 = today()
        if path == "/api/noshow" and m == "GET":
            lv = [dict(l, id=i) for i, l in alldocs(c, "leaves").items() if l.get("emerg") and l["to"] >= d0]
            return self.out(200, {"items": [{k: v for k, v in x.items() if k not in ("base", "key", "st")} for x in noshow_list(c)], "absent": lv, "max": NS_MAX_SNOOZE})
        c.execute("begin immediate")
        try:
            if path == "/api/noshow/snooze" and m == "POST":
                it = next((x for x in noshow_list(c) if x["doc"] == str(b.get("doc", ""))), None)
                if not it: raise ValueError("لا تنبيه قائم لهذا المعالج.")
                if not it["can_snooze"]: raise ValueError("استُنفد التأجيل (%d مرات)؛ سجّل غياب المعالج أو انتظر وصوله." % NS_MAX_SNOOZE)
                st = it["st"]; st.update(n=st.get("n", 0) + 1, until=ms() + NS_SNOOZE * 60000, base=it["base"], sent=ms(), by=u["name"])
                c.execute("insert or replace into docs values('alerts',?,?)", (it["key"], json.dumps(st)))
                audit(c, u, "noshow_snooze", it["doc"], f"{st['n']}"); c.execute("commit"); return self.out(200, {"ok": True})
            if path == "/api/noshow/move" and m == "POST":
                k = str(b.get("doc", "")); it = next((x for x in noshow_list(c, True) if x["doc"] == k), None)
                if not it: raise ValueError("لا تنبيه قائم لهذا المعالج (ربما بدأ جلسته أو استُدعي مرضاه).")
                moved, stuck = move_waiting(c, u, k)
                audit(c, u, "noshow_move", k, f"نُقل {moved} · عالق {sum(stuck.values())}")
                if stuck: notify(c, staff_ids(c, ("مدير",)), "noshow", "", f"لا يوجد معالج بديل متاح في {', '.join(x or 'الوحدة' for x in stuck)}: بقي {sum(stuck.values())} مرضى عند {it['name']}.")
                c.execute("commit"); return self.out(200, {"moved": moved, "stuck": sum(stuck.values())})
            if path == "/api/absence" and m == "POST":
                k, why = str(b.get("doc", "")), str(b.get("reason", "")).strip()[:300] or "غياب طارئ"
                r_ = c.execute("select name,unit from users where id=? and role='معالج' and active=1", (k,)).fetchone()
                if not r_: raise ValueError("اختر معالجًا فعّالًا.")
                to = str(b.get("to") or d0)
                if not (DATE_RX.match(to) and d0 <= to <= (now() + timedelta(days=14)).strftime("%Y-%m-%d")): raise ValueError("تاريخ غير صحيح.")
                if not is_work(d0): raise ValueError("اليوم ليس يوم دوام.")
                if any(l["doc"] == k and d0 <= l["to"] and to >= l["from"] for l in alldocs(c, "leaves").values()): raise ValueError("المعالج في إجازة أصلًا خلال هذه الفترة.")
                lid = secrets.token_hex(8)
                c.execute("insert into docs values('leaves',?,?)", (lid, json.dumps({"doc": k, "from": d0, "to": to, "reason": why, "status": "approved", "at": ms(), "by": u["id"], "emerg": True, "id": lid}, ensure_ascii=False)))
                moved, stuck = reassign_waiting(c, k)
                audit(c, u, "absence_add", k, f"{why} · نُقل {moved}")
                for un, nn in stuck.items():
                    notify(c, staff_ids(c, ("مدير", "استقبال")), "noshow", "", f"لا يوجد معالج بديل في {un or 'الوحدة'}: ينتظر {nn} مرضى عند {r_[0]} الغائب. القرار للمدير.")
                notify(c, [x for x in staff_ids(c, ("مدير", "استقبال")) if x != u["id"]], "noshow", "", f"غياب طارئ للمعالج {r_[0]} ({why}): نُقل {moved} مرضى منتظرين إلى بدلاء من الوحدة نفسها." + (f" تعذر نقل {sum(stuck.values())}." if stuck else ""))
                c.execute("commit"); return self.out(200, {"ok": True, "moved": moved, "stuck": sum(stuck.values())})
            if path.startswith("/api/absence/") and m == "DELETE":
                lid = path.rsplit("/", 1)[1]; l = getdoc(c, "leaves", lid)
                if not l or not l.get("emerg") or l["to"] < d0: raise ValueError("غير موجود.")
                if l["from"] >= d0: c.execute("delete from docs where col='leaves' and id=?", (lid,))
                else: l["to"] = (now() - timedelta(days=1)).strftime("%Y-%m-%d"); c.execute("insert or replace into docs values('leaves',?,?)", (lid, json.dumps(l, ensure_ascii=False)))
                audit(c, u, "absence_end", l["doc"], "وصل المعالج"); c.execute("commit"); return self.out(200, {"ok": True})
            c.execute("rollback"); return self.err(404, "غير موجود")
        except ValueError as e:
            c.execute("rollback"); return self.err(400, str(e))

    def closures(self, c, u, m, path, b):
        if u["role"] != "مدير": return self.err(403, "أيام التعطيل من صلاحية المدير.")
        d0 = today()
        def staff(): return [r[0] for r in c.execute("select id from users where active=1 and id!=?", (u["id"],))]
        if path == "/api/closures" and m == "GET":
            cl = sorted((x for x in alldocs(c, "closures").values() if x.get("kind") != "dismiss"), key=lambda x: x["from"], reverse=True)[:80]
            return self.out(200, {"closures": cl, "annual": sorted(alldocs(c, "annual").values(), key=lambda x: x["md"]), "ghosts": ghost_days(c), "today": d0, "retro": RETRO_DAYS, "freeze": FREEZE_WD})
        c.execute("begin immediate")
        try:
            if path == "/api/closures" and m == "POST":
                a, z, why = str(b.get("from", "")), str(b.get("to", "") or b.get("from", "")), str(b.get("reason", "")).strip()
                if not (DATE_RX.match(a) and DATE_RX.match(z)): raise ValueError("تاريخ غير صحيح.")
                datetime.strptime(a, "%Y-%m-%d"); datetime.strptime(z, "%Y-%m-%d")
                if a > z: raise ValueError("تاريخ البداية بعد النهاية.")
                if len(list(_span(a, z))) > MAX_SPAN: raise ValueError("أقصى مدة للإعلان الواحد %d يومًا." % MAX_SPAN)
                if a < (now() - timedelta(days=RETRO_DAYS)).strftime("%Y-%m-%d"): raise ValueError("لا يمكن التعطيل بأثر رجعي أكثر من %d يومًا." % RETRO_DAYS)
                if not 3 <= len(why) <= 200: raise ValueError("اكتب سبب التعطيل (3–200 حرفًا).")
                if not any(((datetime.strptime(x, "%Y-%m-%d").weekday() + 1) % 7) in WORKDAYS and x not in CLOSED for x in _span(a, z)): raise ValueError("هذه الفترة كلها معطلة أصلًا أو خارج أيام الدوام.")
                cid = secrets.token_hex(6)
                c.execute("insert into docs values('closures',?,?)", (cid, json.dumps({"id": cid, "from": a, "to": z, "reason": why, "by": u["id"], "byName": u["name"], "at": ms(), "revoked": False}, ensure_ascii=False)))
                sync_closed(c)
                when = a if a == z else f"{a} → {z}"
                audit(c, u, "closure_add", cid, f"{when}: {why}")
                if z >= d0: notify(c, staff(), "closure", "", f"تعطيل المركز {when}: {why}. أُلغيت الجلسات غير المبدوءة في هذه الأيام ولا تدخل في أي حسابات.")
                c.execute("commit"); return self.out(200, {"ok": True, "id": cid})
            if path.startswith("/api/closures/") and m == "DELETE":
                cid = path.rsplit("/", 1)[1]; x = getdoc(c, "closures", cid)
                if not x or x.get("kind") == "dismiss": raise ValueError("غير موجود.")
                if x.get("revoked"): raise ValueError("أُلغي مسبقًا.")
                x.update(revoked=True, revBy=u["name"], revAt=ms()); c.execute("insert or replace into docs values('closures',?,?)", (cid, json.dumps(x, ensure_ascii=False)))
                sync_closed(c)
                audit(c, u, "closure_revoke", cid, f"{x['from']} → {x['to']}")
                if x["to"] >= d0: notify(c, staff(), "closure", "", f"أُلغي تعطيل المركز ({x['from']} → {x['to']}): عادت الجلسات المجدولة.")
                c.execute("commit"); return self.out(200, {"ok": True})
            if path == "/api/closures/dismiss" and m == "POST":
                ds = str(b.get("date", ""))
                if not DATE_RX.match(ds): raise ValueError("تاريخ غير صحيح.")
                c.execute("insert or replace into docs values('closures',?,?)", ("dismiss_" + ds, json.dumps({"id": "dismiss_" + ds, "kind": "dismiss", "date": ds, "by": u["name"], "at": ms()}, ensure_ascii=False)))
                audit(c, u, "closure_dismiss", ds, "غياب فعلي"); c.execute("commit"); return self.out(200, {"ok": True})
            if path == "/api/annual" and m == "POST":
                nm_, md, dn = str(b.get("name", "")).strip(), str(b.get("md", "")), b.get("days", 1)
                if not 2 <= len(nm_) <= 80: raise ValueError("اسم العطلة (2–80 حرفًا).")
                if not re.match(r"^\d{2}-\d{2}$", md): raise ValueError("تاريخ غير صحيح.")
                datetime.strptime("2024-" + md, "%Y-%m-%d")
                if not (isinstance(dn, int) and 1 <= dn <= 15): raise ValueError("عدد الأيام 1–15.")
                aid = secrets.token_hex(6)
                c.execute("insert into docs values('annual',?,?)", (aid, json.dumps({"id": aid, "name": nm_, "md": md, "days": dn}, ensure_ascii=False)))
                sync_closed(c); audit(c, u, "annual_add", aid, f"{nm_} {md} ×{dn}"); c.execute("commit"); return self.out(200, {"ok": True})
            if path.startswith("/api/annual/") and m == "DELETE":
                aid = path.rsplit("/", 1)[1]; x = getdoc(c, "annual", aid)
                if not x: raise ValueError("غير موجودة.")
                c.execute("delete from docs where col='annual' and id=?", (aid,)); sync_closed(c); audit(c, u, "annual_del", aid, x["name"])
                c.execute("commit"); return self.out(200, {"ok": True})
            c.execute("rollback"); return self.err(404, "غير موجود")
        except ValueError as e:
            c.execute("rollback"); return self.err(400, str(e))

    def route(self, m):
        p = urlparse(self.path); path = p.path; q = parse_qs(p.query)
        if not path.startswith("/api/"):
            return self.static(path) if m == "GET" else self.err(405, "غير مسموح")
        o = self.headers.get("Origin")
        if m != "GET" and o and urlparse(o).netloc != self.headers.get("Host"): return self.err(403, "مرفوض")
        b = {}
        if m in ("POST", "PUT", "PATCH"):
            n = int(self.headers.get("Content-Length") or 0)
            if n > (12_000_000 if path == "/api/import/patients" else 200000): return self.err(413, "الطلب كبير")
            b = json.loads(self.rfile.read(n) or b"{}")
            if not isinstance(b, dict): raise ValueError
        if m == "DELETE" and q.get("ov"): b["_ov"] = q["ov"][0]   # سبب الإجراء بصلاحية مدير النظام (DELETE بلا جسم)
        c = conn()
        if path == "/api/login" and m == "POST": return self.login(c, b)
        if path == "/api/info" and m == "GET": return self.out(200, {"center": CENTER, "week_cap": WEEK_CAP, "day_cap": DAY_CAP, "cut": CUT, "cin_cut": cin_cut(conn()), "work": is_work(today()), "why": "" if is_work(today()) else (nowork_msg(today()) if today() in CLOSED else "اليوم عطلة رسمية؛ لا حضور ولا جلسات.")})
        if path == "/api/display/pair/new" and m == "POST":
            r_ = pair_new()
            return self.out(200, r_) if r_ else self.err(429, "محاولات كثيرة، أعد المحاولة بعد قليل.")
        if path == "/api/display/pair/poll" and m == "GET":
            pid = (q.get("id") or [""])[0]
            with PAIR_LOCK:
                pair_clean(); e_ = PAIR.get(pid)
                if not e_: return self.out(200, {"gone": True})
                if not e_["grant"]: return self.out(200, {"ready": False})
                g_ = e_["grant"]; PAIR.pop(pid, None)
            return self.out(200, {"ready": True, **g_})
        if path == "/api/display" and m == "GET":
            st = getdoc(c, "settings", "display") or {}
            if not st.get("key") or not hmac.compare_digest((q.get("key") or [""])[0], st["key"]): return self.err(403, "رمز الشاشة غير صحيح.")
            return self.out(200, display_data(c))
        if path.startswith("/api/portal/"): return self.portal(c, m, path, b)
        u = self.auth()
        if not u: return self.err(401, "يلزم تسجيل الدخول.")
        if path == "/api/display/pair" and m == "POST":
            if u["role"] not in ("مدير", "استقبال"): return self.err(403, "غير مسموح.")
            code = str(b.get("code") or "").strip()
            unit = str(b.get("unit") or "").strip()
            if len(unit) > 80: return self.err(400, "وحدة غير معروفة.")
            try: rot = max(5, min(120, int(b.get("rotate") or 10)))
            except Exception: rot = 10
            with PAIR_LOCK:
                pair_clean()
                hit = next((e_ for e_ in PAIR.values() if e_["code"] == code and not e_["grant"]), None)
                if not hit: return self.err(404, "الرمز غير صحيح أو انتهت صلاحيته. اطلب من الشاشة رمزًا جديدًا (حدّث الصفحة).")
                st = getdoc(c, "settings", "display") or {}
                if not st.get("key"):
                    st["key"] = secrets.token_urlsafe(18); c.execute("insert or replace into docs values('settings','display',?)", (json.dumps(st),))
                hit["grant"] = {"key": st["key"], "unit": unit, "rotate": rot}
            audit(c, u, "display_pair", "", unit or "كل الوحدات")
            return self.out(200, {"ok": True})
        if path == "/api/avatar" and m in ("POST", "DELETE"):
            if m == "DELETE":
                c.execute("delete from docs where col='avatar' and id=?", (u["id"],)); return self.out(200, {"avatar": ""})
            img = str(b.get("img", ""))
            if not re.match(r"^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$", img) or len(img) > 120000: return self.err(400, "صورة غير صالحة أو كبيرة.")
            c.execute("insert or replace into docs values('avatar',?,?)", (u["id"], json.dumps({"img": img})))
            return self.out(200, {"avatar": img})
        if path == "/api/events" and m == "GET":   # بثّ أحداث: يُرسَل رقم نسخة عند كل تغيير في البيانات
            c.close()
            self.send_response(200); self.send_header("Content-Type", "text/event-stream"); self.send_header("Cache-Control", "no-cache")
            self.send_header("X-Accel-Buffering", "no"); self.hdrs(); self.end_headers()
            self.close_connection = True
            try:
                with EVC: seen = EV["v"]
                self.wfile.write(b"retry: 2000\n\ndata: %d\n\n" % seen); self.wfile.flush()
                t0 = time.time()
                while time.time() - t0 < 3600:   # يُعاد الاتصال تلقائيًا من المتصفح
                    with EVC:
                        if EV["v"] == seen: EVC.wait(20)
                        cur = EV["v"]
                    self.wfile.write((b"data: %d\n\n" % cur) if cur != seen else b": ping\n\n"); self.wfile.flush(); seen = cur
            except (BrokenPipeError, ConnectionError, OSError): pass
            return
        if path == "/api/me":
            return self.out(200, {"avatar": (getdoc(c, "avatar", u["id"]) or {}).get("img", ""), "id": u["id"], "name": u["name"], "role": u["role"], "lvl": (u["lvl"] or "") if "lvl" in u.keys() else "", "username": u["username"], "unit": u["unit"] if "unit" in u.keys() else "", "must": bool(u["must"]), "workdays": list(WORKDAYS), "closed": CLOSED.get(today(), ""), "units": list(UNITS), "day_cap": DAY_CAP, "week_cap": WEEK_CAP})
        if path == "/api/logout" and m == "POST":
            c.execute("delete from sessions where uid=?", (u["id"],))
            return self.out(200, {}, [("Set-Cookie", "rc=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0")])
        if path == "/api/password" and m == "POST":
            new = str(b.get("new", ""))
            if not hmac.compare_digest(hp(str(b.get("old", "")), u["salt"]), u["pw"]): return self.err(403, "كلمة المرور الحالية غير صحيحة.")
            if len(new) < 8: return self.err(400, "كلمة المرور الجديدة يجب ألا تقل عن 8 أحرف.")
            salt = secrets.token_hex(16)
            c.execute("update users set salt=?,pw=?,must=0 where id=?", (salt, hp(new, salt), u["id"]))
            audit(c, u, "password", u["id"])
            return self.out(200, {})
        if u["must"]: return self.err(403, "يجب تغيير كلمة المرور أولًا.")
        if path == "/api/directory" and m == "GET":
            rows = c.execute("select id,username,name,role,active,unit,lvl from users order by name").fetchall()
            priv = u["role"] in ("مدير", "استقبال")
            dd_ = doc_days(c)
            return self.out(200, [dict(id=r["id"], name=r["name"], role=r["role"], lvl=(r["lvl"] or "") if r["role"] == "مدير" else "", active=bool(r["active"]), unit=r["unit"] or "", **({"days": dd_.get(r["id"]) or list(WORKDAYS)} if r["role"] == "طبيب" else {}), **({"username": r["username"]} if priv else {})) for r in rows])
        if path == "/api/walkreq" or path.startswith("/api/walkreq/"):
            return self.walkreq(c, u, m, path, b)
        if path == "/api/tleaves" or path.startswith("/api/tleaves/") or path == "/api/break":
            return self.timed(c, u, m, path, b)
        if path.startswith("/api/hrsync"): return self.hrsync(c, u, m, path, b)
        if path == "/api/selfcin":
            if u["role"] != "مدير": return self.err(403, "للمدير فقط.")
            if m == "POST":
                c.execute("begin immediate")
                c.execute("insert or replace into docs values('settings','selfcin',?)", (json.dumps({"on": bool(b.get("on"))}),))
                audit(c, u, "selfcin_cfg", "", "مفعّل" if b.get("on") else "موقوف"); c.execute("commit")
            return self.out(200, {"on": selfcin_on(c)})
        if path in ("/api/noshow", "/api/noshow/snooze", "/api/noshow/move", "/api/absence") or path.startswith("/api/absence/"):
            return self.absence(c, u, m, path, b)
        if path == "/api/sess/uncancel" and m == "POST":
            if u["role"] not in ("استقبال", "مدير"): return self.err(403, "غير مسموح")
            try:
                c.execute("begin immediate")
                try: res = cx_undo(c, u, str(b.get("id", "")))
                except Exception: c.execute("rollback"); raise
                c.execute("commit"); return self.out(200, res)
            except ValueError as e: return self.err(400, str(e))
        if path in ("/api/sess/cancel", "/api/sess/cancel-info"):
            if u["role"] not in ("استقبال", "مدير"): return self.err(403, "إلغاء الجلسات لـمدخل البيانات / الاستقبال والمدير.")
            try:
                if path.endswith("-info") and m == "GET": return self.out(200, cx_info(c, u, (q.get("id") or [""])[0]))
                if m != "POST": return self.err(405, "غير مسموح")
                c.execute("begin immediate")
                try: res = cx_do(c, u, str(b.get("id", "")), str(b.get("reason", "")), b.get("note"), bool(b.get("override")))
                except Exception: c.execute("rollback"); raise
                c.execute("commit"); return self.out(200, res)
            except ValueError as e: return self.err(400, str(e))
        if path == "/api/closures" or path.startswith("/api/closures/") or path == "/api/annual" or path.startswith("/api/annual/"):
            return self.closures(c, u, m, path, b)
        if path.startswith("/api/doctor-days/") and m == "PUT":
            if u["role"] != "مدير": return self.err(403, "جدول دوام الأطباء من صلاحية المدير.")
            k_ = path.rsplit("/", 1)[1]
            if not c.execute("select 1 from users where id=? and role='طبيب'", (k_,)).fetchone(): return self.err(404, "الطبيب غير موجود.")
            ds_ = b.get("days") if isinstance(b, dict) else None
            if not (isinstance(ds_, list) and ds_ and all(isinstance(x, int) and 0 <= x <= 6 for x in ds_)): return self.err(400, "اختر يوم دوام واحدًا على الأقل.")
            c.execute("begin immediate")
            st_ = getdoc(c, "settings", "docdays") or {}; st_[k_] = sorted(set(ds_))
            c.execute("insert or replace into docs values('settings','docdays',?)", (json.dumps(st_, ensure_ascii=False),))
            audit(c, u, "doctor_days", k_, ",".join(map(str, st_[k_]))); c.execute("commit")
            return self.out(200, {"ok": True, "days": st_[k_]})
        if path == "/api/devuse" and m == "POST":
            if u["role"] != "معالج": return self.err(403, "تسجيل الأجهزة للمعالج فقط.")
            cfg = devcfg(c)
            if not cfg["on"]: return self.err(400, "تأكيد الأجهزة العلاجية غير مفعّل.")
            aid = str(b.get("aid", "")); a_ = getdoc(c, "att", aid)
            if not a_ or a_.get("doc") != u["id"] or a_.get("date") != today() or not a_.get("start") or a_.get("closed"): return self.err(400, "هذه الجلسة غير متاحة لتسجيل الأجهزة.")
            p_ = getdoc(c, "patients", a_["pid"]) or {}; names_ = {e["n"] for e in plan_devs(p_)}
            its = b.get("items")
            if not isinstance(its, list) or not its: return self.err(400, "لا عناصر.")
            new_ = []
            for it in its:
                n_ = str(it.get("n", ""))
                if n_ not in names_: return self.err(400, "الجهاز «%s» ليس في خطة المريض." % n_)
                if it.get("act") == "skip":
                    w_ = str(it.get("why", "")); det_ = str(it.get("det", "")).strip()[:150]
                    if w_ not in DEV_SKIP: return self.err(400, "اختر سبب عدم استخدام «%s»." % n_)
                    if w_ == "other" and len(det_) < 10: return self.err(400, "اكتب سبب عدم استخدام «%s» (10 أحرف فأكثر)." % n_)
                    new_.append({"n": n_, "used": False, "why": DEV_SKIP[w_] + (" — " + det_ if det_ else ""), "at": ms()})
                elif it.get("act") == "used":
                    e_ = {"n": n_, "used": True, "at": ms(), "mins": cfg["mins"].get(n_, 0)}
                    new_.append(e_)
                else: return self.err(400, "إجراء غير معروف.")
            c.execute("begin immediate")
            rec_ = getdoc(c, "devuse", aid) or {"pid": a_["pid"], "date": a_["date"], "doc": u["id"], "items": []}
            cur_ = {i["n"]: i for i in rec_["items"]}
            for e_ in new_: cur_[e_["n"]] = e_
            rec_["items"] = list(cur_.values()); rec_["at"] = ms()
            c.execute("insert or replace into docs values('devuse',?,?)", (aid, json.dumps(rec_, ensure_ascii=False)))
            audit(c, u, "dev_use", aid, "، ".join("%s:%s" % (e["n"], "✓" if e["used"] else "✗") for e in new_)); c.execute("commit")
            return self.out(200, dev_state(c, a_["pid"], p_, u))
        if path == "/api/devcfg":
            if u["role"] != "مدير": return self.err(403, "للمدير فقط.")
            if m == "POST":
                cur_ = devcfg(c); o_ = {"on": bool(b.get("on", cur_["on"])), "sample": b.get("sample", cur_["sample"]), "mins": cur_["mins"], "since": cur_["since"]}
                if not (isinstance(o_["sample"], int) and 0 <= o_["sample"] <= 20): return self.err(400, "عينة تأكيد المريض: رقم من 0 إلى 20.")
                if isinstance(b.get("mins"), dict):
                    for k_, v_ in b["mins"].items():
                        if isinstance(v_, int) and not isinstance(v_, bool) and 0 <= v_ <= 120: o_["mins"][str(k_)[:40]] = v_
                if o_["on"] and not o_["since"]: o_["since"] = today()
                c.execute("begin immediate"); c.execute("insert or replace into docs values('settings','devcfg',?)", (json.dumps(o_, ensure_ascii=False),))
                audit(c, u, "dev_cfg", "", "تشغيل=%s · عينة=1/%s" % (o_["on"], o_["sample"])); c.execute("commit")
            cfg = devcfg(c); ls_, _sg = plan_lists(c); dv_ = ls_.get("dev") or []
            return self.out(200, dict(cfg, devices=[{"n": n_, "mins": cfg["mins"].get(n_, 0)} for n_ in dv_], reasons=DEV_SKIP))
        if path == "/api/devrep" and m == "GET":
            if u["role"] != "مدير": return self.err(403, "للمدير فقط.")
            return self.out(200, dev_report(c, int((q.get("days") or ["28"])[0] or 28)))
        if path == "/api/plan/lists":
            ls_, sg_ = plan_lists(c)
            if m == "GET": return self.out(200, {"lists": ls_, "names": PLAN_NAMES, "sug": sg_ if u["role"] == "مدير" else []})
            if m != "POST" or u["role"] != "مدير": return self.err(403, "تعديل القوائم للمدير فقط.")
            def clean(v):
                out_, seen_ = [], set()
                for x in v[:400] if isinstance(v, list) else []:
                    x = str(x).strip()[:120]
                    if x and nz(x) not in seen_: seen_.add(nz(x)); out_.append(x)
                return out_
            for k, v in (b.get("lists") or {}).items():
                if k in PLAN_DEF: ls_[k] = clean(v)
            for it in b.get("approve") or []:
                k, v = it.get("k"), str(it.get("v", "")).strip()[:120]
                if k in PLAN_DEF and v and nz(v) not in {nz(x) for x in ls_[k]}: ls_[k].append(v)
            gone = {(it.get("k"), nz(it.get("v", ""))) for it in (b.get("approve") or []) + (b.get("reject") or [])}
            sg_ = [x for x in sg_ if (x.get("k"), nz(x.get("v", ""))) not in gone]
            c.execute("begin immediate")
            c.execute("insert or replace into docs values('settings','planlists',?)", (json.dumps(dict(ls_, sug=sg_), ensure_ascii=False),))
            audit(c, u, "plan_lists", "", ",".join(sorted((b.get("lists") or {}).keys())) + (f" · اعتماد {len(b.get('approve') or [])}" if b.get("approve") else "") + (f" · رفض {len(b.get('reject') or [])}" if b.get("reject") else "")); c.execute("commit")
            return self.out(200, {"lists": ls_, "names": PLAN_NAMES, "sug": sg_})
        if path.startswith("/api/monitor") or path.startswith("/api/backup") or path in ("/api/audit", "/api/display/settings", "/api/caps", "/api/sessend", "/api/autoabs", "/api/exc/allow"):
            if path == "/api/display/settings":   # رابط الشاشة والبوابة: للمدير والاستقبال؛ تغيير الرابط (المفتاح) للمدير فقط
                if u["role"] not in ("مدير", "استقبال"): return self.err(403, "غير مسموح.")
                if m == "POST" and b.get("regen") and u["role"] != "مدير": return self.err(403, "تغيير رابط الشاشة للمدير فقط.")
            elif u["role"] != "مدير": return self.err(403, "هذه الأدوات للمدير فقط.")
            if path == "/api/backup" and m in ("GET", "POST"):
                if m == "POST":
                    st = getdoc(c, "settings", "backup") or {}
                    if "dir" in b:
                        try:
                            d_ = Path(str(b["dir"]).strip()); d_.mkdir(parents=True, exist_ok=True)
                            (d_ / ".rc_write_test").write_text("x"); (d_ / ".rc_write_test").unlink(); st["dir"] = str(d_)
                        except Exception as e: return self.err(400, "تعذر استخدام هذا المجلد: " + str(e)[:120])
                    if "time" in b:
                        try:
                            hh_, mm_ = (int(x) for x in str(b["time"]).split(":"))
                            assert TIME.match(str(b["time"])) and 0 <= hh_ <= 23 and 0 <= mm_ <= 59
                        except Exception: return self.err(400, "الوقت يجب أن يكون بصيغة HH:MM (من 00:00 إلى 23:59).")
                        st["time"] = str(b["time"])
                    if "time2" in b:
                        if str(b["time2"]).strip() == "": st["time2"] = ""
                        else:
                            try:
                                hh_, mm_ = (int(x) for x in str(b["time2"]).split(":"))
                                assert TIME.match(str(b["time2"])) and 0 <= hh_ <= 23 and 0 <= mm_ <= 59
                            except Exception: return self.err(400, "وقت النسخة الثانية بصيغة HH:MM أو اتركه فارغًا لتعطيلها.")
                            st["time2"] = str(b["time2"])
                    if "keep" in b:
                        try: st["keep"] = int(b["keep"]); assert 1 <= st["keep"] <= 3650
                        except Exception: return self.err(400, "مدة الاحتفاظ من 1 إلى 3650 يومًا.")
                    c.execute("insert or replace into docs values('settings','backup',?)", (json.dumps(st, ensure_ascii=False),))
                    audit(c, u, "backup_settings", "", ",".join(sorted(b)))
                    if b.get("verify"):
                        cf_ = backup_cfg(c); dd_ = Path(cf_["dir"]); fl_ = sorted(dd_.glob("rehab-*.db"), key=lambda f: f.stat().st_mtime) if dd_.is_dir() else []
                        if not fl_: return self.err(400, "لا توجد نسخة احتياطية لفحصها. خذ نسخة أولًا.")
                        st = getdoc(c, "settings", "backup") or {}; st["verify"] = verify_backup(fl_[-1], c)
                        c.execute("insert or replace into docs values('settings','backup',?)", (json.dumps(st, ensure_ascii=False),))
                        audit(c, u, "backup_verify", "", fl_[-1].name + (" ok" if st["verify"]["ok"] else " FAIL"))
                    if b.get("run"):
                        try: do_backup(c)
                        except Exception as e: return self.err(500, "فشل النسخ: " + str(e)[:150])
                        audit(c, u, "backup_run", "", "manual")
                cfg = backup_cfg(c)
                cfg["count"] = len(list(Path(cfg["dir"]).glob("rehab-*.db"))) if Path(cfg["dir"]).is_dir() else 0
                cfg["overdue"] = bool(cfg["last_ok"] and ms() - cfg["last_ok"] > 30 * 3600000)
                return self.out(200, cfg)
            if path == "/api/backup/download" and m == "GET":
                try: f = do_backup(c)
                except Exception as e: return self.err(500, "فشل النسخ: " + str(e)[:150])
                data = f.read_bytes(); audit(c, u, "backup_download", "", f.name)
                self.send_response(200); self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Disposition", f'attachment; filename="{f.name}"'); self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-store"); self.hdrs(); self.end_headers(); self.wfile.write(data); return
            if path == "/api/display/settings":
                st = getdoc(c, "settings", "display") or {}
                if m == "POST":
                    if b.get("regen"): st["key"] = secrets.token_urlsafe(18)
                    if b.get("names") in ("first", "first_only", "first2", "full", "full_no", "initial", "fileno"): st["names"] = b["names"]
                if not st.get("key"): st["key"] = secrets.token_urlsafe(18)
                st.setdefault("names", "first")
                c.execute("insert or replace into docs values('settings','display',?)", (json.dumps(st),))
                if m == "POST": audit(c, u, "display_settings", "", ",".join(sorted(b)))
                return self.out(200, st)
            if path == "/api/monitor/live" and m == "GET": return self.out(200, monitor_live(c))
            if path == "/api/monitor/today" and m == "GET": return self.out(200, today_board(c))
            if path == "/api/monitor/scores" and m == "GET":
                frm, to = (q.get("from") or [today()])[0], (q.get("to") or [today()])[0]
                if not (DATE.match(frm) and DATE.match(to) and frm <= to) or (datetime.strptime(to, "%Y-%m-%d") - datetime.strptime(frm, "%Y-%m-%d")).days > 366: return self.err(400, "فترة غير صحيحة.")
                return self.out(200, monitor_scores(c, frm, to))
            if path == "/api/monitor/settings" and m == "GET": return self.out(200, mon_settings(c))
            if path == "/api/monitor/settings" and m == "POST":
                st = mon_settings(c)
                for k in MON_DEFAULTS:
                    if k in b:
                        try: v = int(b[k]); assert 0 <= v <= (14 if k == "grace_days" else 1000)
                        except Exception: return self.err(400, "قيمة غير صحيحة: " + k)
                        st[k] = v
                if not (1 <= st["day_cap"] <= st["week_cap"]): return self.err(400, "السعة اليومية يجب أن تكون 1 فأكثر وألا تزيد على الأسبوعية.")
                old_ = (DAY_CAP, WEEK_CAP)
                dcp, wcp = st.pop("day_cap"), st.pop("week_cap")
                c.execute("insert or replace into docs values('settings','monitor',?)", (json.dumps(st),))
                c.execute("insert or replace into docs values('settings','caps',?)", (json.dumps({"day": dcp, "week": wcp}),)); load_caps(c); st.update(day_cap=DAY_CAP, week_cap=WEEK_CAP)
                audit(c, u, "monitor_settings", "", ",".join(k for k in MON_DEFAULTS if k in b) + ("" if old_ == (DAY_CAP, WEEK_CAP) else f" · السعة {old_[0]}/{old_[1]} ← {DAY_CAP}/{WEEK_CAP}"))
                return self.out(200, st)
            if path == "/api/exc/allow":
                if u["role"] != "مدير": return self.err(403, "للمدير فقط.")
                if m == "GET":
                    return self.out(200, {"items": [dict(exc_counts(c, r[0]), doc=r[0], name=r[1]) for r in c.execute("select id,name from users where role='معالج' and active=1 order by name")]})
                k, why = str(b.get("doc", "")), str(b.get("why", "")).strip()[:200]
                if len(why) < 3: return self.err(400, "اكتب سبب منح الاستثناء.")
                if not c.execute("select 1 from users where id=? and role='معالج' and active=1", (k,)).fetchone(): return self.err(400, "اختر معالجًا فعّالًا.")
                key = f"excallow:{k}:{week_start()}"; st = getdoc(c, "alerts", key) or {}; st["n"] = st.get("n", 0) + 1
                c.execute("insert or replace into docs values('alerts',?,?)", (key, json.dumps(st)))
                audit(c, u, "exc_allow", k, why); notify(c, [k], "exc", "", "منحك المدير استثناءً إضافيًا للإغلاق الاستثنائي هذا الأسبوع.")
                return self.out(200, dict(exc_counts(c, k), doc=k))
            if path == "/api/autoabs":
                if m == "GET": return self.out(200, autoabs_cfg(c))
                try: on_, mv_ = bool(b["on"]), int(b["mins"]); assert 30 <= mv_ <= 120
                except Exception: return self.err(400, "المدة بين 30 و120 دقيقة.")
                old_ = autoabs_cfg(c)
                c.execute("insert or replace into docs values('settings','autoabs',?)", (json.dumps({"on": on_, "mins": mv_}),))
                audit(c, u, "autoabs_set", "", f"{old_['on']}/{old_['mins']}→{on_}/{mv_}")
                return self.out(200, autoabs_cfg(c))
            if path == "/api/sessend":
                if m == "GET": return self.out(200, dict(sess_cfg(c), idle_min=IDLE_SECS // 60))
                cur_ = sess_cfg(c); nw_ = {k: str(b.get(k, cur_[k])) for k in ("open", "shift", "t")}
                if m != "POST" or not all(HHMM.match(v) for v in nw_.values()): return self.err(400, "صيغة الوقت غير صحيحة (HH:MM).")
                if not ("05:00" <= nw_["open"] <= nw_["shift"] < nw_["t"] <= "18:00"): return self.err(400, "الترتيب: بدء الدخول ≤ بداية الدوام < نهاية الجلسات (بين 05:00 و18:00).")
                c.execute("insert or replace into docs values('settings','sessend',?)", (json.dumps(nw_),))
                audit(c, u, "sessend_set", "", f"{cur_['open']}-{cur_['shift']}-{cur_['t']}→{nw_['open']}-{nw_['shift']}-{nw_['t']}")
                return self.out(200, nw_)
            if path == "/api/caps" and m == "POST":
                try:
                    dv, wv = int(b["day"]), int(b["week"]); assert 1 <= dv <= 50 and 1 <= wv <= 250
                except Exception: return self.err(400, "قيمة غير صحيحة.")
                if wv < dv: return self.err(400, "الحد الأسبوعي لا يقل عن اليومي.")
                old_ = (DAY_CAP, WEEK_CAP)
                c.execute("insert or replace into docs values('settings','caps',?)", (json.dumps({"day": dv, "week": wv}),)); load_caps(c)
                audit(c, u, "caps_set", "", f"يومي {old_[0]}→{dv} · أسبوعي {old_[1]}→{wv}")
                return self.out(200, {"day": DAY_CAP, "week": WEEK_CAP})
            if path == "/api/audit" and m == "GET":
                lim = min(max(int((q.get("limit") or ["200"])[0]), 1), 500); who = (q.get("uid") or [""])[0]; act = (q.get("action") or [""])[0]
                rows = c.execute("select ts,uid,name,role,action,target,detail from audit where (?='' or uid=?) and (?='' or action like ?) order by id desc limit ?", (who, who, act, act + "%", lim)).fetchall()
                return self.out(200, [dict(r) for r in rows])
            return self.err(404, "غير موجود")
        if path in ("/api/reports/periodic", "/api/reports/periodic.xlsx") and m == "GET":   # ملخص يومي/أسبوعي (عرض أو Excel)
            if u["role"] not in ("مدير", "استقبال"): return self.err(403, "ليست لديك صلاحية على التقارير.")
            kd = (q.get("kind") or ["day"])[0]; dt = (q.get("date") or [today()])[0]
            if kd not in ("day", "week") or not DATE_RX.match(dt) or dt > today(): return self.err(400, "نوع أو تاريخ غير صحيح.")
            try: datetime.strptime(dt, "%Y-%m-%d")
            except ValueError: return self.err(400, "تاريخ غير صحيح.")
            sh, frm, to = periodic_sheets(c, kd, dt)
            if path.endswith(".xlsx"):
                data = xlsx_bytes(sh); audit(c, u, "periodic_report", kd, f"{frm}→{to}")
                self.send_response(200); self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
                self.send_header("Content-Disposition", f'attachment; filename="{"daily" if kd == "day" else "weekly"}_report_{frm}.xlsx"'); self.send_header("Content-Length", str(len(data))); self.send_header("Cache-Control", "no-store")
                self.hdrs(); self.end_headers(); self.wfile.write(data); return
            return self.out(200, {"kind": kd, "from": frm, "to": to, "sheets": [{"name": n_, "rows": r_} for n_, r_ in sh]})
        if path == "/api/reports/ministry.xlsx" and m == "GET":   # تقرير شهري إحصائي بلا أسماء
            if u["role"] not in ("مدير", "استقبال"): return self.err(403, "ليست لديك صلاحية على التقارير.")
            mo = (q.get("month") or [today()[:7]])[0]
            if not re.match(r"^\d{4}-(0[1-9]|1[0-2])$", mo) or mo > today()[:7]: return self.err(400, "شهر غير صحيح.")
            data = xlsx_bytes(ministry_sheets(c, mo)); audit(c, u, "ministry_report", mo, "")
            self.send_response(200); self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            self.send_header("Content-Disposition", f'attachment; filename="monthly_report_{mo}.xlsx"'); self.send_header("Content-Length", str(len(data))); self.send_header("Cache-Control", "no-store")
            self.hdrs(); self.end_headers(); self.wfile.write(data); return
        if path in ("/api/reports", "/api/reports.xlsx") and m == "GET":
            if u["role"] not in ("مدير", "استقبال"): return self.err(403, "ليست لديك صلاحية على التقارير.")
            frm, to = (q.get("from") or [today()])[0], (q.get("to") or [today()])[0]
            if not (DATE.match(frm) and DATE.match(to) and frm <= to): return self.err(400, "فترة غير صحيحة.")
            if (datetime.strptime(to, "%Y-%m-%d") - datetime.strptime(frm, "%Y-%m-%d")).days > 366: return self.err(400, "الحد الأقصى للفترة سنة واحدة.")
            rp = build_report(c, frm, to)
            cf, ct = (q.get("cf") or [""])[0], (q.get("ct") or [""])[0]
            if cf or ct:
                if not (DATE.match(cf) and DATE.match(ct) and cf <= ct) or (datetime.strptime(ct, "%Y-%m-%d") - datetime.strptime(cf, "%Y-%m-%d")).days > 366:
                    return self.err(400, "فترة المقارنة غير صحيحة.")
                rp["prev"] = build_report(c, cf, ct)
            if path == "/api/reports": return self.out(200, rp)
            data = xlsx_bytes(*full_sheets(rp))
            self.send_response(200)
            self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            self.send_header("Content-Disposition", f'attachment; filename="report_{frm}_{to}.xlsx"')
            self.send_header("Content-Length", str(len(data))); self.send_header("Cache-Control", "no-store")
            self.hdrs(); self.end_headers(); self.wfile.write(data)
            return
        if path == "/api/notifs" and m == "GET":
            rows = [dict(json.loads(r[1]), id=r[0]) for r in c.execute("select id,data from docs where col='notifs' and json_extract(data,'$.to')=?", (u["id"],))]
            return self.out(200, sorted(rows, key=lambda x: -x["at"])[:50])
        if path == "/api/notifs/read" and m == "POST":
            ids_ = b.get("ids")   # قائمة المعرّفات التي ظهرت للمستخدم فعلًا؛ بدونها تُعلَّم الكل (توافق قديم)
            ids_ = set(map(str, ids_[:200])) if isinstance(ids_, list) else None
            for r in c.execute("select id,data from docs where col='notifs' and json_extract(data,'$.to')=?", (u["id"],)).fetchall():
                d = json.loads(r[1])
                if ids_ is not None and r[0] not in ids_: continue
                if not d["read"]:
                    d["read"] = True; c.execute("update docs set data=? where col='notifs' and id=?", (json.dumps(d, ensure_ascii=False), r[0]))
            return self.out(200, {})
        mh_ = re.match(r"^/api/patient/([\w.-]{1,80})/history$", path)
        if mh_ and m == "GET":
            if u["role"] not in ("مدير", "استقبال", "طبيب"): return self.err(403, "سجل الملف للمدير والاستقبال والطبيب.")
            h_ = patient_history(c, mh_.group(1))
            return self.err(404, "الملف غير موجود.") if h_ is None else self.out(200, {"items": h_})
        md_ = re.match(r"^/api/patient/([\w.-]{1,80})/digest$", path)
        if md_ and m == "GET":
            pid_ = md_.group(1); p_, e_ = prog_access(c, u, pid_)
            if e_: return self.err(403 if "صلاحية" in e_ else 404, e_)
            rv_ = [r_ for r_ in alldocs(c, "reviews").values() if r_.get("pid") == pid_ and r_.get("state") == "open"]
            frm_ = rv_[0].get("base") if rv_ else (now() - timedelta(days=30)).strftime("%Y-%m-%d")
            pd_ = prog_doc(c, pid_); names_ = {r_["id"]: r_["name"] for r_ in c.execute("select id,name from users")}
            mall_ = sorted([x for x in pd_["m"] if x["date"] >= frm_], key=lambda x: (x["date"], x["at"]))
            mm_ = live(mall_)
            g_ = progress_of(c, pid_, p_)
            fm_ = lambda x: datetime.fromtimestamp(x / 1000).strftime("%Y-%m-%d")
            bs_ = cycle_base(p_); ws_ = _addd(cyc_due(bs_), -WIN_DAYS) if bs_ else None
            asd_ = bool(ws_ and any(x["date"] >= ws_ for x in live(pd_["m"])))
            return self.out(200, {"assessed": asd_, "from": frm_, "to": today(), "n": len(mm_), "trend": trend_of(mm_), "auto": overall_of(trend_of(mm_)), "rate28": g_["rate28"], "alerts": g_["alerts"],
                                  "measures": [dict({k: x[k] for k in list(MET) if k in x}, roms=rom_view(x).get("roms"), id=x["id"], date=x["date"], by=names_.get(x["by"], ""), note=x.get("note", ""), void=x.get("void") and dict(x["void"], by=names_.get(x["void"].get("by"), ""))) for x in mall_],
                                  "recs": [{"id": x["id"], "kind": x["kind"], "text": x["text"], "at": x["at"], "by": names_.get(x["by"], ""), "role": x.get("role", ""), "sup": bool(x.get("sup")), "void": x.get("void") and dict(x["void"], by=names_.get(x["void"].get("by"), ""))} for x in recs_view(recs_for(u, pd_["r"])) if fm_(x["at"]) >= frm_]})
        if path == "/api/rvblocked" and m == "GET":   # المرضى الموقوفون بسبب تأخر قرار الطبيب (يطابق منطق الخادم) + المهلة الحالية
            if u["role"] not in ("معالج", "طبيب", "استقبال", "مدير"): return self.err(403, "غير مسموح.")
            pts_ = alldocs(c, "patients"); lm_ = last_att_map(c)
            return self.out(200, {"p": [pid_ for pid_ in pts_ if str(exam_block(c, pid_) or "").startswith("إعادة التقييم")], "g": grace(c),
                                  "u": [pid_ for pid_, p_ in pts_.items() if reeval_state(c, pid_, p_, lm_)["s"] in ("open", "over")]})
        if path == "/api/myreeval" and m == "GET":   # المعالج: مرضاه الذين حان تقييمهم أو فات (للبانر والشارات)
            if u["role"] != "معالج": return self.err(403, "غير مسموح.")
            out_ = {}; lm_ = last_att_map(c)
            for pid_, p_ in alldocs(c, "patients").items():
                if p_.get("doc") != u["id"]: continue
                rs_ = reeval_state(c, pid_, p_, lm_)
                if rs_["s"] in ("open", "over"): out_[pid_] = dict(rs_, name=p_.get("name", ""))
                elif q.get("all") and rs_["s"] in ("wait", "done"):   # شاشة «التقييمات»: القريب والمنجز أيضًا
                    out_[pid_] = dict(rs_, name=p_.get("name", ""), fileNo=p_.get("fileNo", ""))
                    if rs_["s"] == "done": out_[pid_]["ad"] = assess_date(c, pid_, cycle_base(p_))
            if q.get("all"):
                for k_, v_ in out_.items(): v_.setdefault("fileNo", (getdoc(c, "patients", k_) or {}).get("fileNo", ""))
            return self.out(200, out_)
        if path == "/api/needbase" and m == "GET":
            if u["role"] != "طبيب": return self.err(403, "غير مسموح.")
            nm_ = {r_["id"]: r_["name"] for r_ in c.execute("select id,name from users")}; out_ = []; sess_ = alldocs(c, "sess")
            for pid_, p_ in alldocs(c, "patients").items():
                if p_.get("st") not in ("نشط", "قيد الاستكمال", "بانتظار الجدولة") or dr_of(c, p_) != u["id"]: continue
                if any(not x.get("void") for x in prog_doc(c, pid_)["m"]): continue
                nx_ = sorted(x["date"] for x in sess_.values() if x["pid"] == pid_ and x["date"] >= today())
                out_.append({"pid": pid_, "name": p_.get("name", ""), "fileNo": p_.get("fileNo", ""), "st": p_.get("st", ""), "th": nm_.get(p_.get("doc"), ""), "first": nx_[0] if nx_ else None})
            return self.out(200, sorted(out_, key=lambda x: (x["first"] or "9999", x["name"])))
        if path == "/api/recunread" and m == "GET":
            if u["role"] != "طبيب": return self.err(403, "غير مسموح.")
            nm_ = {r_["id"]: r_["name"] for r_ in c.execute("select id,name from users")}; out_ = []
            for pid_, p_ in alldocs(c, "patients").items():
                if dr_of(c, p_) != u["id"]: continue
                pd_ = prog_doc(c, pid_)
                if not pd_["r"]: continue
                seen_ = (getdoc(c, "recseen", u["id"] + "_" + pid_) or {}).get("at", 0)
                un_ = [x for x in recs_for(u, pd_["r"]) if x.get("role") != "طبيب" and not x.get("void") and x["at"] > seen_]
                if un_:
                    la_ = max(un_, key=lambda x: x["at"]); out_.append({"pid": pid_, "name": p_.get("name", ""), "n": len(un_), "by": nm_.get(la_["by"], ""), "kind": la_["kind"], "text": la_["text"], "at": la_["at"]})
            return self.out(200, sorted(out_, key=lambda x: -x["at"]))
        rsn_ = re.match(r"^/api/patient/([\w.-]{1,80})/recseen$", path)
        if rsn_ and m == "POST":
            if u["role"] != "طبيب": return self.err(403, "غير مسموح.")
            c.execute("begin immediate")
            c.execute("insert or replace into docs values('recseen',?,?)", (u["id"] + "_" + rsn_.group(1), json.dumps({"at": ms()})))
            c.execute("commit"); return self.out(200, {})
        mp_ = re.match(r"^/api/patient/([\w.-]{1,80})/(measure|rec)(?:/([\w]{1,40}))?$", path)
        if mp_ and m in ("POST", "PUT"):
            pid_, kind_, eid_ = mp_.groups()
            return self.prog_write(c, u, m, pid_, kind_, eid_, b)
        if path == "/api/rec-templates":
            if u["role"] not in ("معالج", "طبيب", "مدير"): return self.err(403, "غير مسموح.")
            if m == "GET": return self.out(200, getdoc(c, "settings", "rec_templates") or DEF_TPL)
            if m == "PUT":
                if u["role"] != "طبيب": return self.err(403, "تعديل القوالب للطبيب فقط.")
                L = [{"t": str(x.get("t", ""))[:60].strip(), "k": x.get("k") if x.get("k") in KINDS else "أخرى", "x": str(x.get("x", ""))[:1000].strip()} for x in (b.get("list") or [])[:40] if isinstance(x, dict)]
                L = [x for x in L if x["t"] and x["x"]]
                c.execute("insert or replace into docs values('settings','rec_templates',?)", (json.dumps(L, ensure_ascii=False),))
                audit(c, u, "tpl_save", "", str(len(L))); return self.out(200, L)
        if path == "/api/import/undo":
            if u["role"] not in ("استقبال", "مدير"): return self.err(403, "غير مسموح")
            if m == "GET":
                i_ = imp_undo_info(c); return self.out(200, {"last": None if not i_ else {k: v for k, v in i_.items() if k != "ids"}})
            if m == "POST":
                try:
                    c.execute("begin immediate")
                    try: res = imp_undo(c, u)
                    except Exception: c.execute("rollback"); raise
                    c.execute("commit"); return self.out(200, res)
                except ValueError as e: return self.err(400, str(e))
        if path == "/api/import/patients" and m == "POST":
            if u["role"] not in ("استقبال", "مدير"): return self.err(403, "الاستيراد لمدخل البيانات / الاستقبال والمدير فقط.")
            commit = bool(b.get("commit"))
            try:
                if commit:
                    c.execute("begin immediate")
                    try: res = imp_run(c, u, b, True); c.execute("commit")
                    except Exception: c.execute("rollback"); raise
                else: res = imp_run(c, u, b, False)
            except ValueError as e: return self.err(400, str(e))
            except sqlite3.IntegrityError: return self.err(409, "تعارض في رقم الملف أثناء الحفظ؛ أعد الفحص ثم الاستيراد.")
            return self.out(200, res)
        if path == "/api/remind" or path.startswith("/api/remind/"):   # تذكير المرضى (واتساب): سجل «ذُكِّر اليوم» لمتابعة من أُرسل له
            if u["role"] not in ("استقبال", "مدير"): return self.err(403, "التذكير لمدخل البيانات / الاستقبال والمدير.")
            d0_ = today()
            if path == "/api/remind" and m == "GET":
                out_ = {}
                for i_, v_ in c.execute("select id,data from docs where col='remind' and id>=? and id<?", (d0_ + "_", d0_ + "`")):
                    x_ = json.loads(v_); out_[x_["pid"]] = {"at": x_["at"], "by": x_.get("by", ""), "kind": x_.get("kind", "")}
                return self.out(200, out_)
            if path == "/api/remind" and m == "POST":
                pid_ = str(b.get("pid", ""))[:80]; p_ = getdoc(c, "patients", pid_)
                if not p_: return self.err(404, "المريض غير موجود.")
                kind_ = str(b.get("kind", ""))[:12]
                c.execute("begin immediate")
                try:
                    if getdoc(c, "remind", f"{d0_}_{pid_}") is None:
                        c.execute("insert into docs values('remind',?,?)", (f"{d0_}_{pid_}", json.dumps({"pid": pid_, "at": ms(), "by": u["name"], "uid": u["id"], "kind": kind_}, ensure_ascii=False)))
                        audit(c, u, "remind", pid_, kind_)
                    c.execute("commit")
                except Exception: c.execute("rollback"); raise
                return self.out(200, {"ok": True})
            mm_ = re.match(r"^/api/remind/([\w.-]{1,80})$", path)
            if mm_ and m == "DELETE":
                c.execute("begin immediate")
                try:
                    c.execute("delete from docs where col='remind' and id=?", (f"{d0_}_{mm_.group(1)}",)); audit(c, u, "remind_undo", mm_.group(1), ""); c.execute("commit")
                except Exception: c.execute("rollback"); raise
                return self.out(200, {"ok": True})
            return self.err(404, "غير موجود")
        if path == "/api/dupcheck" and m == "GET":
            if u["role"] not in ("استقبال", "طبيب", "مدير"): return self.err(403, "غير مسموح.")
            hard, soft = dup_find(c, (q.get("name") or [""])[0], (q.get("phone") or [""])[0], (q.get("exclude") or [""])[0] or None)
            return self.out(200, {"hard": hard[:5], "soft": soft[:5], "msg": dup_msg(hard) if hard else ""})
        if path == "/api/archive" and m == "GET":
            if u["role"] not in ("استقبال", "معالج"): return self.err(403, "الأرشيف لمدخل البيانات / الاستقبال والمعالج فقط.")
            att, cm, names = alldocs(c, "att"), commit_map(c), {r_[0]: r_[1] for r_ in c.execute("select id,name from users")}
            done = {}
            for x in att.values():
                if x.get("end"): done[x.get("pid")] = done.get(x.get("pid"), 0) + 1
            out = []
            for pid, p in alldocs(c, "patients").items():
                if p.get("st") not in ARCH: continue
                if u["role"] == "معالج" and p.get("doc") != u["id"]: continue   # المعالج: مرضاه فقط
                log = [e for e in (p.get("statusLog") or []) if e.get("to") in ARCH]
                cl = p.get("closing") or {}
                imp_ = bool(log and log[-1].get("imp") and not cl)   # مستورد ولم يُعالج في النظام: بلا مقاييس ويُرتَّب أخيرًا
                tr = {} if imp_ else trend_of(sorted(live(prog_doc(c, pid)["m"]), key=lambda x: (x["date"], x["at"])))
                out.append({"id": pid, "name": p.get("name", ""), "fileNo": p.get("fileNo"), "st": p["st"], "dx": p.get("dx", ""), "unit": p.get("unit", ""), "doc": names.get(p.get("doc"), ""),
                            "at": 0 if imp_ else (cl.get("at") or (log[-1]["at"] if log else 0)), "imp": imp_, "decision": cl.get("decision", ""), "dtext": cl.get("dtext", ""),
                            "why": (log[-1].get("why", "") if log and not cl else ""), "sessions": done.get(pid, 0), "stars": (cm.get(pid) or {}).get("stars"),
                            "improved": sum(v["state"] == "improved" for v in tr.values()), "worse": sum(v["state"] == "worse" for v in tr.values()), "measures": len(tr)})
            out.sort(key=lambda x: -x["at"])
            return self.out(200, out)
        if path == "/api/calendar" and m == "GET":
            k = (q.get("doc") or [""])[0] or u["id"]; mon = (q.get("month") or [today()[:7]])[0]
            if u["role"] == "معالج" and k != u["id"]: return self.err(403, "تقويمك فقط.")
            if u["role"] not in ("معالج", "استقبال", "مدير"): return self.err(403, "غير مسموح.")
            if not re.match(r"^\d{4}-(0[1-9]|1[0-2])$", mon): return self.err(400, "شهر غير صحيح.")
            if not c.execute("select 1 from users where id=? and role='معالج'", (k,)).fetchone(): return self.err(404, "المعالج غير موجود.")
            a_, b_ = mon + "-01", mon + "-32"; d = today()
            att = {r[0]: json.loads(r[1]) for r in c.execute("select id,data from docs where col='att' and id>=? and id<?", (a_, b_))}
            pts = alldocs(c, "patients"); days = {}
            for i, r_ in c.execute("select id,data from docs where col='sess' and json_extract(data,'$.date')>=? and json_extract(data,'$.date')<?", (a_, b_)):
                x = json.loads(r_)
                if x.get("doc") != k: continue
                a = att.get(i)
                stt = "done" if a and a.get("end") else "att" if a else ("absent" if x["date"] < d else "pending")
                if a and a.get("start") and not a.get("end"): stt = "run"
                days.setdefault(x["date"], []).append({"id": i, "pid": x["pid"], "name": (pts.get(x["pid"]) or {}).get("name", ""), "unit": (pts.get(x["pid"]) or {}).get("unit", ""), "status": stt, "t": a.get("t", "") if a else ""})
            leaves = [l for l in alldocs(c, "leaves").values() if l.get("doc") == k]
            lvd = [f"{mon}-{n:02d}" for n in range(1, 32) if any(l["from"] <= f"{mon}-{n:02d}" <= l["to"] for l in leaves)]
            return self.out(200, {"month": mon, "doc": k, "cap": DAY_CAP, "days": days, "leave": lvd, "workdays": list(WORKDAYS), "closed": [k_ for k_ in CLOSED if k_.startswith(mon)], "today": d})
        if path == "/api/call" and m == "POST":
            if u["role"] != "معالج": return self.err(403, "الاستدعاء للمعالج فقط.")
            pid = str(b.get("pid", "")); act = b.get("action", "call"); aid = f"{today()}_{pid}"
            a = getdoc(c, "att", aid)
            if not a or a.get("doc") != u["id"] or a.get("start"): return self.err(404, "المريض ليس في طابورك.")
            pc = pending_close(c, u["id"])
            if pc: return self.err(400, f"أغلق جلسة المريض {pc} (التقييم والتوصية) أولًا.")
            t = queue_state(c).get(u["id"]) or {"waiting": []}
            if not t["waiting"] or t["waiting"][0]["pid"] != pid: return self.err(403, "يمكن استدعاء المريض صاحب الدور فقط.")
            if act == "skip":
                if len(t["waiting"]) < 2: return self.err(400, "لا يوجد مريض آخر في الطابور.")
                if not a.get("callAt"): return self.err(400, "استدعِ المريض أولًا قبل تخطّيه.")
                if ms() - a["callAt"] < CALL_WAIT * 60000: return self.err(400, f"انتظر {CALL_WAIT} دقائق من الاستدعاء قبل التخطّي.")
                keys = [w["at"] for w in t["waiting"]]
                # التخطي الأول: ينزل مرتبة واحدة (بعد التالي مباشرة)، وما بعده: إلى آخر الطابور
                a["skipAt"] = keys[1] + 0.5 if a.get("skipN", 0) == 0 else max(ms(), max(keys) + 1)
                a["skipN"] = a.get("skipN", 0) + 1; a["callAt"] = 0
                audit(c, u, "call_skip", aid, "مرتبة واحدة" if a["skipN"] == 1 else "إلى آخر الطابور")
            else:
                blocked = exam_block(c, pid)
                if blocked: return self.err(400, blocked)
                a["callN"] = a.get("callN", 0) + 1; a["callAt"] = ms()
                audit(c, u, "call" if a["callN"] == 1 else "call_again", aid, "")
            c.execute("update docs set data=? where col='att' and id=?", (json.dumps(a, ensure_ascii=False), aid))
            return self.out(200, {"ok": True})
        mu_ = re.match(r"^/api/patient/([\w.-]{1,80})/unlock$", path)
        if mu_ and m == "POST":
            if u["role"] != "مدير": return self.err(403, "تجاوز تثبيت عدد الجلسات للمدير فقط.")
            why = str(b.get("why", "")).strip()[:300]
            if len(why) < 3: return self.err(400, "اكتب سبب التجاوز (3 أحرف على الأقل).")
            c.execute("begin immediate")
            try:
                pt = getdoc(c, "patients", mu_.group(1))
                if not pt: c.execute("rollback"); return self.err(404, "المريض غير موجود.")
                pt["unlock"] = {"wk": None, "at": ms(), "by": u["id"], "src": "manager", "why": why}
                c.execute("update docs set data=? where col='patients' and id=?", (json.dumps(pt, ensure_ascii=False), mu_.group(1)))
                audit(c, u, "weekly_unlock", mu_.group(1), why)
                notify(c, staff_ids(c, ("استقبال",)), "decision_info", mu_.group(1), f"فتح المدير تعديل عدد الجلسات الأسبوعية للمريض {pt.get('name', '')} ({why}).")
                c.execute("commit"); return self.out(200, {"ok": True})
            except Exception:
                c.execute("rollback") if c.in_transaction else None; raise
        md_ = re.match(r"^/api/patient/([\w.-]{1,80})/days$", path)
        if md_ and m == "POST":
            if u["role"] != "معالج": return self.err(403, "اختيار أيام العلاج للمعالج فقط.")
            pid = md_.group(1); c.execute("begin immediate")
            try:
                p = getdoc(c, "patients", pid)
                if not p or p.get("doc") != u["id"]: c.execute("rollback"); return self.err(403, "هذا المريض ليس من مرضاك.")
                if not p.get("completed") or not p.get("weekly") or p.get("st") not in ("نشط", ST_WAIT): c.execute("rollback"); return self.err(400, "لم يكتمل ملف المريض أو خطته بعد.")
                ds_ = b.get("days") if isinstance(b, dict) else None
                if not (isinstance(ds_, list) and all(isinstance(x, int) and x in WORKDAYS for x in ds_) and len(set(ds_)) == len(ds_)): c.execute("rollback"); return self.err(400, "أيام غير صحيحة.")
                if len(ds_) != int(p["weekly"]): c.execute("rollback"); return self.err(400, f"اختر {p['weekly']} أيام بالضبط (حسب الخطة).")
                d0 = today()
                for i_, x_ in list(alldocs(c, "sess").items()):   # يُعاد توزيع الجلسات القادمة غير المبدوءة
                    if x_.get("pid") == pid and x_.get("date", "0") >= d0 and not (getdoc(c, "att", i_) or {}).get("start") and not getdoc(c, "att", i_):
                        c.execute("delete from docs where col='sess' and id=?", (i_,))
                p["days"] = sorted(ds_); p["noGen"] = []
                c.execute("insert or replace into docs values('patients',?,?)", (pid, json.dumps(p, ensure_ascii=False)))
                made, skipped = gen_sessions(c, pid, p, u["id"])
                if p.get("st") == ST_WAIT and made:
                    p["completedAt"] = ms(); set_status(c, pid, p, "نشط", u["id"], "اختيار أيام العلاج وتوزيع الجلسات")
                    notify(c, [r[0] for r in c.execute("select id from users where role='استقبال' and active=1")], "activated", pid, f"أصبح المريض {p.get('name', '')} «نشط» بعد أن حدد المعالج أيام علاجه.")
                    c.execute("update docs set data=? where col='patients' and id=?", (json.dumps(p, ensure_ascii=False), pid))
                audit(c, u, "patient_days", pid, ",".join(map(str, p["days"]))); c.execute("commit")
            except Exception:
                c.execute("rollback") if c.in_transaction else None
                raise
            return self.out(200, {"ok": True, "made": made, "skipped": skipped[:10]})
        if path == "/api/my-rating" and m == "GET":
            if u["role"] != "معالج": return self.err(403, "غير مسموح.")
            rt = alldocs(c, "rate"); st = sat_stats(rt, u["id"])
            L = sorted((r for r in rt.values() if r["doc"] == u["id"]), key=lambda r: -r["at"])
            trend = None
            if len(L) >= 20:
                a1, a0 = sum(r["stars"] for r in L[:10]) / 10.0, sum(r["stars"] for r in L[10:20]) / 10.0
                trend = round(a1 - a0, 2)
            return self.out(200, {"n": st["n"], "min": RATE_MIN, "avg": st["avg"] if st["enough"] else None, "q": st["q"] if st["enough"] else {}, "trend": trend})
        if path == "/api/ratings" and m == "GET":
            if u["role"] != "مدير": return self.err(403, "التقييمات التفصيلية للمدير فقط.")
            doc = (q.get("doc") or [""])[0]; rt = alldocs(c, "rate"); pts = alldocs(c, "patients")
            users = {r_["id"]: r_["name"] for r_ in c.execute("select id,name from users")}
            rows = [dict(r_, id=i, patient=(pts.get(r_["pid"]) or {}).get("name", ""), therapist=users.get(r_["doc"], "")) for i, r_ in rt.items() if not doc or r_["doc"] == doc]
            return self.out(200, sorted(rows, key=lambda r_: -r_["at"])[:100])
        mm_ = re.match(r"^/api/patient/([\w.-]{1,80})$", path)
        if mm_ and m == "GET":
            f_, e_ = patient_file(c, u, mm_.group(1))
            return self.out(200, f_) if f_ else self.err(403 if "صلاحية" in e_ else 404, e_)
        if path == "/api/users" and m == "POST": return self.add_user(c, u, b)
        if path.startswith("/api/users/") and m == "PATCH": return self.edit_user(c, u, path.rsplit("/", 1)[1], b)
        if path.startswith("/api/users/") and m == "DELETE": return self.delete_user(c, u, path.rsplit("/", 1)[1])
        mm = re.match(r"^/api/c/(\w+)$", path)
        if mm and m == "GET" and mm.group(1) in COLS:
            docs = alldocs(c, mm.group(1))
            mn = (q.get("min") or [""])[0]
            cm = commit_map(c) if mm.group(1) == "patients" else {}
            return self.out(200, [dict(d, id=i, **({"commit": cm.get(i) or {"n": 0, "pct": None, "stars": None}} if cm or mm.group(1) == "patients" else {})) for i, d in docs.items() if not mn or mm.group(1) == "patients" or d.get("date", "9") >= mn or mm.group(1) == "leaves"])
        mm = re.match(r"^/api/d/(\w+)/([\w.-]{1,80})$", path)
        if mm and mm.group(1) in COLS and m in ("PUT", "PATCH", "DELETE"):
            col, did = mm.groups()
            c.execute("begin immediate")
            try:
                old = getdoc(c, col, did)
                if m == "PATCH" and old is None: raise KeyError
                ov = None
                if isinstance(b, dict) and "_ov" in b:   # إجراء بصلاحية مدير النظام: يتجاوز قيود الأدوار بسبب إلزامي ويُسجَّل ويُبلَّغ به المدراء
                    ov = str(b.pop("_ov") or "").strip()[:200]
                    if not is_sys(u) or col not in ("patients", "att", "sess"): c.execute("rollback"); return self.err(403, "هذه الصلاحية لمدير النظام وعلى الملفات والحضور والجلسات فقط.")
                    if len(ov) < 5: c.execute("rollback"); return self.err(400, "اكتب سبب الإجراء (5 أحرف فأكثر).")
                    if m == "PATCH" and old is None: raise KeyError
                    bad = None
                    if m == "PUT" and isinstance(b, dict) and col in ("att", "sess"):
                        dt_, pid2 = (did.split("_", 1) + [""])[:2]
                        b.setdefault("pid", pid2); b.setdefault("date", dt_); b.setdefault("by", u["id"])
                        if col == "att":
                            b.setdefault("at", ms()); b.setdefault("t", hhmm(ms()))
                            if not b.get("code"): b["code"] = "".join(secrets.choice("0123456789") for _ in range(6))
                else: bad = validate(c, u, m, col, did, b, old)
                if bad:
                    c.execute("rollback"); cap_flush(c, u); return self.err(403, bad)
                if m == "DELETE":
                    c.execute("delete from docs where col=? and id=?", (col, did)); res = {}
                    if ov and col == "patients":   # حذف مريض بصلاحية مدير النظام: يشمل جلساته وحضوره وسجلاته
                        c.execute("delete from docs where col in ('sess','att','reviews','notes','cancels','excs','rate','alerts') and json_extract(data,'$.pid')=?", (did,))
                        c.execute("delete from docs where col='prog' and id=?", (did,))
                    if col == "sess" and old:   # إلغاء الاستقبال ليوم معيّن لا يُعاد توليده تلقائيًا
                        pg = getdoc(c, "patients", old.get("pid"))
                        if pg and pg.get("days"):
                            pg["noGen"] = sorted(set((pg.get("noGen") or []) + [old["date"]]))[-60:]
                            c.execute("update docs set data=? where col='patients' and id=?", (json.dumps(pg, ensure_ascii=False), old["pid"]))
                else:
                    res = b if m == "PUT" else {**old, **b}
                    if ov and col == "patients" and m == "PATCH" and "doc" in b and b["doc"] != old.get("doc"):   # نقل المريض: تنتقل جلساته القادمة غير المبدوءة
                        for i_, x_ in list(alldocs(c, "sess").items()):
                            if x_.get("pid") == did and x_.get("date", "") >= today():
                                a_ = getdoc(c, "att", i_)
                                if a_ and a_.get("start"): continue
                                x_["doc"] = b["doc"]; c.execute("update docs set data=? where col='sess' and id=?", (json.dumps(x_, ensure_ascii=False), i_))
                                if a_: a_["doc"] = b["doc"]; c.execute("update docs set data=? where col='att' and id=?", (json.dumps(a_, ensure_ascii=False), i_))
                    c.execute("insert or replace into docs values(?,?,?)", (col, did, json.dumps(res, ensure_ascii=False)))
                    self.after(c, u, m, col, did, old, res)
                audit(c, u, f"{col}:{m}", res.get("pid", did) if col == "notes" else did.split("_", 1)[1] if col in ("att", "sess") and "_" in did else did, _detail(col, m, b, res))
                if ov:
                    audit(c, u, "sys_override", f"{col}:{m}:{did}", ov + " | " + ",".join(sorted(b))[:120])
                    notify(c, [x for x in staff_ids(c, ("مدير",)) if x != u["id"]], "sysov", "", f"إجراء بصلاحية مدير النظام ({u['name']}): {col} {m} {did} — {ov}")
                c.execute("commit")
            except Exception:
                c.execute("rollback") if c.in_transaction else None
                raise
            return self.out(200, res)
        self.err(404, "غير موجود")

    def after(self, c, u, m, col, did, old, res):
        """الأتمتة: تُنفَّذ داخل نفس العملية بعد نجاح الحفظ."""
        recep = [r[0] for r in c.execute("select id from users where role='استقبال' and active=1")]
        sg_ = getattr(_TL, "plsug", None)
        if sg_ is not None:
            _TL.plsug = None
            if col == "patients" and sg_: plan_sug_record(c, u, sg_)
        elif col == "patients" and m in ("PUT", "PATCH") and res.get("dx") and (not old or old.get("dx") != res.get("dx")):   # تشخيص الطبيب عند التسجيل/التعديل
            it_ = plan_sug_collect(c, res["dx"], {})
            if it_: plan_sug_record(c, u, it_)
        if col == "att" and m == "PUT" and res.get("walk"):   # تنبيه المدير عند كل حضور بلا موعد
            nm_ = (getdoc(c, "patients", res.get("pid")) or {}).get("name", "")
            wy_ = (" — " + res["why"]) if res.get("why") else ""
            ov_ = " — تجاوز سقف الأسبوع بموافقة المدير" if res.get("over") else ""
            notify(c, [x for x in staff_ids(c, ("مدير",)) if x != u["id"]], "monitor", res.get("pid", ""), f"حضور بلا موعد: {nm_} — {WALK_RSN.get(res.get('rsn'), '')}{wy_} (سجّله {u['name']}){ov_}.")
        if col == "reviews" and m == "PATCH" and res.get("state") == "decided":
            pt = getdoc(c, "patients", res["pid"]) or {}
            dec, dtx, nm = res["decision"], res.get("dtext", ""), pt.get("name", "")
            if pt and res.get("verdict") in VERD:   # المراجعة الشهرية: حكم الطبيب + توصية الشهر (المعتمدة)
                pd_ = prog_doc(c, res["pid"])
                pt["mreview"] = {"at": ms(), "by": u["id"], "rid": did, "verdict": res["verdict"], "note": res.get("vnote", ""), "auto": overall_of(trend_of(sorted(live(pd_["m"]), key=lambda x: (x["date"], x["at"]))))}
                if res.get("rtext"):
                    k_ = res.get("rkind") or "متابعة"
                    pd_["r"].append({"id": secrets.token_hex(5), "at": ms(), "by": u["id"], "role": "طبيب", "kind": k_, "text": res["rtext"], "pat": k_ != "تعديل الخطة", "monthly": True})
                    del pd_["r"][:-200]
                    c.execute("insert or replace into docs values('prog',?,?)", (res["pid"], json.dumps(pd_, ensure_ascii=False)))
                c.execute("update docs set data=? where col='patients' and id=?", (json.dumps(pt, ensure_ascii=False), res["pid"]))
            if pt and res.get("newWeekly"):   # تغيير عدد الجلسات مباشرة من قرار الطبيب (كتغيير المعالج): فوري، والمعالج يختار الأيام من جديد
                ow, nw_ = pt.get("weekly"), res["newWeekly"]
                pt["weekly"] = pt["wkDr"] = nw_; pt["unlock"] = None
                pt["checks"] = (pt.get("checks") or []) + [{"d": today(), "n": f"قرار الطبيب: تغيير عدد الجلسات الأسبوعية من {ow or '—'} إلى {nw_}" + ((" — " + dtx) if dtx else ""), "by": u["id"], "dec": "تغيير عدد الجلسات"}]
                cut_w = 0
                if not res.get("newDoc"):   # مع تغيير المعالج يتولى الفرع التالي إلغاء الجلسات وإعادة الجدولة
                    for i_, x_ in list(alldocs(c, "sess").items()):
                        if x_.get("pid") == res["pid"] and x_.get("date", "0") >= today() and not (getdoc(c, "att", i_) or {}).get("start"):
                            c.execute("delete from docs where col='sess' and id=?", (i_,)); c.execute("delete from docs where col='att' and id=? and json_extract(data,'$.start') is null", (i_,)); cut_w += 1
                    pt["days"] = []; pt["noGen"] = []
                    if pt.get("st") == "نشط":
                        pt["statusLog"] = (pt.get("statusLog") or [])[-49:] + [{"at": ms(), "from": "نشط", "to": ST_WAIT, "by": u["id"], "why": f"تغيير عدد الجلسات إلى {nw_}: بانتظار اختيار الأيام"}]
                        pt["st"] = ST_WAIT
                c.execute("update docs set data=? where col='patients' and id=?", (json.dumps(pt, ensure_ascii=False), res["pid"]))
                if pt.get("doc"): notify(c, [pt["doc"]], "decision_applied", res["pid"], f"بقرار الطبيب {u['name']} صار عدد الجلسات الأسبوعية للمريض {nm}: {nw_} (كان {ow or '—'})." + ("" if res.get("newDoc") else (" اختر أيامه من جديد." + (f" أُلغيت {cut_w} جلسة مستقبلية." if cut_w else ""))))
                notify(c, recep, "decision_info", res["pid"], f"للعلم: قرّر الطبيب {u['name']} تغيير عدد الجلسات الأسبوعية للمريض {nm} من {ow or '—'} إلى {nw_} (مُطبَّق تلقائيًا).")
                audit(c, u, "weekly_decision", res["pid"], f"{ow or '—'} -> {nw_}")
            if pt and res.get("newDoc"):   # تغيير المعالج مع القرار: فوري، والمعالج الجديد يجدول مريضه بنفسه
                od, nd_, dt0 = pt.get("doc"), res["newDoc"], (" — " + dtx) if dtx else ""
                unm = {r_[0]: r_[1] for r_ in c.execute("select id,name from users")}
                cut = 0; d_ = today()
                for i_, x_ in list(alldocs(c, "sess").items()):
                    if x_.get("pid") == res["pid"] and x_.get("date", "0") >= d_ and not (getdoc(c, "att", i_) or {}).get("start"):
                        c.execute("delete from docs where col='sess' and id=?", (i_,)); c.execute("delete from docs where col='att' and id=? and json_extract(data,'$.start') is null", (i_,)); cut += 1
                pt["doc"] = nd_; pt["days"] = []; pt["noGen"] = []
                pt["checks"] = (pt.get("checks") or []) + [{"d": today(), "n": f"قرار الطبيب: تغيير المعالج من {unm.get(od, '—')} إلى {unm.get(nd_, '—')}{dt0}", "by": u["id"], "dec": "تغيير المعالج"}]
                if pt.get("st") == "نشط":
                    pt["statusLog"] = (pt.get("statusLog") or [])[-49:] + [{"at": ms(), "from": "نشط", "to": ST_WAIT, "by": u["id"], "why": f"تغيير المعالج إلى {unm.get(nd_, '')}: بانتظار جدولته"}]
                    pt["st"] = ST_WAIT
                c.execute("update docs set data=? where col='patients' and id=?", (json.dumps(pt, ensure_ascii=False), res["pid"]))
                if od: notify(c, [od], "decision_applied", res["pid"], f"بقرار الطبيب {u['name']} حُوِّل المريض {nm} إلى المعالج {unm.get(nd_, '')}{dt0}" + (f" وأُلغيت {cut} جلسة مستقبلية لديك." if cut else "."))
                notify(c, [nd_], "decision_applied", res["pid"], f"استلمت المريض {nm} بقرار الطبيب {u['name']} (من المعالج {unm.get(od, '—')}){dt0}. يرجى جدولة جلساته حسب جدولك." + (" الخطة العلاجية قيد التحديث من الاستقبال." if dec == "تعديل الخطة العلاجية" else ""))
                notify(c, recep, "decision_info", res["pid"], f"للعلم: قرّر الطبيب {u['name']} تغيير معالج المريض {nm} من {unm.get(od, '—')} إلى {unm.get(nd_, '')}{dt0}. ينتظر جدولته من المعالج الجديد" + (f" (أُلغيت {cut} جلسة لدى القديم)." if cut else "."))
                audit(c, u, "therapist_change", res["pid"], f"{unm.get(od, '')} -> {unm.get(nd_, '')}")
            if dec == "تعديل الخطة العلاجية":   # الوحيد الذي يحتاج الاستقبال لإدخال الخطة
                if pt:
                    pt["pendDec"] = {"rid": did, "decision": dec, "dtext": dtx, "by": u["id"], "at": ms()}
                    c.execute("update docs set data=? where col='patients' and id=?", (json.dumps(pt, ensure_ascii=False), res["pid"]))
                notify(c, recep, "review_decided", res["pid"], f"قرّر الطبيب {u['name']} بشأن إعادة التقييم الدوري للمريض {nm}: {dec}{(' — ' + dtx) if dtx else ''}. يرجى تعديل الخطة العلاجية وحفظ الملف (يُشعَر المعالج تلقائيًا).")
                return
            if not pt: return
            tgt, dt = DEC.get(dec), (" — " + dtx) if dtx else ""
            if tgt:   # إنهاء/إيقاف/تحويل: تنفيذ فوري
                cut = 0; d_ = today()
                for i_, x_ in list(alldocs(c, "sess").items()):
                    if x_.get("pid") == res["pid"] and x_.get("date", "0") >= d_ and not (getdoc(c, "att", i_) or {}).get("start"):
                        c.execute("delete from docs where col='sess' and id=?", (i_,)); c.execute("delete from docs where col='att' and id=? and json_extract(data,'$.start') is null", (i_,)); cut += 1
                pt["closing"] = {"decision": dec, "dtext": dtx, "at": ms(), "by": u["id"]}
                pt["statusLog"] = (pt.get("statusLog") or [])[-49:] + [{"at": ms(), "from": pt.get("st"), "to": tgt, "by": u["id"], "why": "قرار إعادة التقييم الدوري: " + dec + dt}]
                pt["st"] = tgt; pt["pendDec"] = None
                tm = f"قرّر الطبيب بشأن مريضك {nm}: {dec}{dt}. أصبحت حالته «{tgt}»" + (f" وأُلغيت {cut} جلسة مستقبلية." if cut else ".")
                rm = f"للعلم: قرّر الطبيب {u['name']} بشأن المريض {nm}: {dec}{dt}. نُقل إلى الأرشيف («{tgt}»)" + (f" وأُلغيت {cut} جلسة مستقبلية." if cut else ".")
            else:      # استمرار بنفس الخطة: يُسجَّل الفحص وتبدأ دورة جديدة
                pt["lastCheck"] = today(); pt["checks"] = (pt.get("checks") or []) + [{"d": today(), "n": "قرار الطبيب: " + dec + dt, "by": u["id"], "dec": dec}]
                tm = f"قرار الطبيب بشأن مريضك {nm}: استمرار العلاج بنفس الخطة{dt}." if dtx else ""
                rm = f"للعلم: قرّر الطبيب {u['name']} الاستمرار بنفس الخطة للمريض {nm}{dt}. سُجّلت إعادة التقييم وبدأت دورة جديدة."
            c.execute("update docs set data=? where col='patients' and id=?", (json.dumps(pt, ensure_ascii=False), res["pid"]))
            for i_, x_ in alldocs(c, "reviews").items():
                if x_.get("pid") == res["pid"] and x_.get("state") == "decided":
                    x_["state"] = "closed"; x_["closedAt"] = ms()
                    c.execute("update docs set data=? where col='reviews' and id=?", (json.dumps(x_, ensure_ascii=False), i_))
            notify(c, recep, "decision_info", res["pid"], rm)
            if tm and pt.get("doc"): notify(c, [pt["doc"]], "decision_applied", res["pid"], tm)
            audit(c, u, "decision_apply", res["pid"], dec)
            return
        if col == "att" and m == "PUT" and old is None and not res.get("start"):
            att_autocall(c, u, res)
            return
        if col == "att" and m == "PATCH" and res.get("earlyRc") and not old.get("end"):
            k_, pid_ = res.get("doc"), res.get("pid"); tn_ = (c.execute("select name from users where id=?", (k_,)).fetchone() or [""])[0]
            pn_ = (getdoc(c, "patients", pid_) or {}).get("name", ""); ws_ = week_start()
            n_ = sum(1 for a_ in alldocs(c, "att").values() if a_.get("doc") == k_ and a_.get("earlyRc") and a_.get("date", "") >= ws_)
            mg_ = staff_ids(c, ("مدير",))
            notify(c, mg_, "early", pid_, f"إنهاء مبكر: المعالج {tn_} أنهى جلسة {pn_} بعد {res.get('earlyMin')} دقيقة (الحد الأدنى {mon_settings(c)['min_session']}) — {res['earlyWhy']}.")
            if n_ == 3: notify(c, mg_, "early", pid_, f"تكرر الإنهاء المبكر 3 مرات هذا الأسبوع للمعالج {tn_}؛ يُرجى المراجعة.")
            audit(c, u, "session_early_end", res.get("date", "") + "_" + pid_, res["earlyWhy"])
        if col == "att" and m == "PATCH" and res.get("closed") and not old.get("closed"):
            dev_finalize(c, u, res)
            if res.get("exc"):
                audit(c, u, "session_close_exc", res.get("date", "") + "_" + res.get("pid", ""), (res.get("excRc") or "") + ": " + res["exc"])
            if res.get("excRc"):
                k_, pid_ = res.get("doc"), res.get("pid"); eid = res["date"] + "_" + pid_
                c.execute("insert or replace into docs values('excs',?,?)", (eid, json.dumps({"id": eid, "doc": k_, "pid": pid_, "date": res["date"], "at": ms(), "rc": res["excRc"], "why": res["exc"]}, ensure_ascii=False)))
                ec_ = exc_counts(c, k_); mg_ = staff_ids(c, ("مدير",)); tn_ = (c.execute("select name from users where id=?", (k_,)).fetchone() or [""])[0]
                pn_ = (getdoc(c, "patients", pid_) or {}).get("name", "")
                mins_ = (res.get("end", 0) - res.get("start", 0)) / 60000
                if ec_["week"] == 2: notify(c, mg_, "exc", pid_, f"تنبيه: المعالج {tn_} أغلق جلسته إغلاقًا استثنائيًا للمرة الثانية هذا الأسبوع (المريض {pn_}: {res['exc']}).")
                if ec_["week"] >= ec_["week_lim"] or ec_["day"] >= ec_["day_lim"]: notify(c, mg_, "exc", pid_, f"المعالج {tn_} بلغ حدّ الإغلاق الاستثنائي ({ec_['week']} أسبوعيًا / {ec_['day']} اليوم). لن يتمكن من المزيد إلا بمنح استثناء إضافي من المدير.")
                if mins_ < EXC_SHORT_MIN: notify(c, mg_, "exc", pid_, f"إغلاق استثنائي لجلسة قصيرة جدًا ({int(mins_)} دقيقة) للمعالج {tn_}، المريض {pn_}: {res['exc']} — يُرجى المراجعة.")
                mo_ = res["date"][:7]
                if sum(1 for x in alldocs(c, "excs").values() if x.get("pid") == pid_ and x["date"][:7] == mo_) == 2: notify(c, mg_, "exc", pid_, f"تكرر الإغلاق الاستثنائي مرتين هذا الشهر للمريض {pn_}؛ يُرجى مراجعة السبب.")
            # استدعاء تلقائي للمريض التالي عند إغلاق الجلسة، أو بدء استراحة إن طلب المعالج «إغلاق مع استراحة»
            brk_, _TL.brk = getattr(_TL, "brk", False), False
            if brk_:
                try:
                    e_ = start_break(c, u, res.get("doc")); notify(c, [res.get("doc")], "tleave", "", f"بدأت استراحتك حتى {hhmm(e_)}؛ لم يُستدعَ أحد. اضغط «عدت» لاستدعاء التالي.")
                    return
                except ValueError as ex:
                    notify(c, [res.get("doc")], "tleave", "", f"تعذّرت الاستراحة: {ex} — استُدعي المريض التالي كالمعتاد.")
            auto_call_next(c, u, res.get("doc"), "عند انتهاء الجلسة السابقة")
            return
        if col == "sess" and m == "PUT" and old is None:
            pt = getdoc(c, "patients", res.get("pid")) or {}
            if pt.get("st") == ST_WAIT:
                pt["completedAt"] = ms()   # يبدأ احتساب إعادة التقييم الدوري من تاريخ التنشيط
                set_status(c, res["pid"], pt, "نشط", u["id"], "جدولة أول جلسة")
                notify(c, recep, "activated", res["pid"], f"أصبح المريض {pt.get('name', '')} «نشط» بعد جدولة أول جلسة له.")
            return
        if col == "patients" and m == "PATCH" and old.get("doc") and res.get("doc") and old["doc"] != res["doc"]:
            d_ = today()   # نقل جلساته المستقبلية وحضور اليوم غير المبدوء إلى المعالج الجديد
            for col_ in ("sess", "att"):
                for i_, x_ in alldocs(c, col_).items():
                    if x_.get("pid") == did and x_.get("doc") == old["doc"] and x_.get("date", "0") >= d_ and not x_.get("start"):
                        x_["doc"] = res["doc"]; c.execute("update docs set data=? where col=? and id=?", (json.dumps(x_, ensure_ascii=False), col_, i_))
        if col == "patients" and m == "PATCH" and old.get("pendDec") and not res.get("pendDec"):
            pdc, tgt, nm = old["pendDec"], DEC.get(old["pendDec"].get("decision")), res.get("name", "")
            cut = 0
            if tgt:   # إلغاء الجلسات المستقبلية غير المبدوءة
                d_ = today()
                for i_, x_ in list(alldocs(c, "sess").items()):
                    if x_.get("pid") == did and x_.get("date", "0") >= d_ and not (getdoc(c, "att", i_) or {}).get("start"):
                        c.execute("delete from docs where col='sess' and id=?", (i_,)); c.execute("delete from docs where col='att' and id=? and json_extract(data,'$.start') is null", (i_,)); cut += 1
            for i_, x_ in alldocs(c, "reviews").items():
                if x_.get("pid") == did and x_.get("state") == "decided":
                    x_["state"] = "closed"; x_["closedAt"] = ms()
                    c.execute("update docs set data=? where col='reviews' and id=?", (json.dumps(x_, ensure_ascii=False), i_))
            dt = (" — " + pdc["dtext"]) if pdc.get("dtext") else ""
            if tgt: msg = f"قرار الطبيب بشأن المريض {nm}: {pdc['decision']}{dt}. نُفِّذ القرار وأصبحت حالته «{tgt}»" + (f"، وأُلغيت {cut} جلسة مستقبلية." if cut else ".")
            elif pdc["decision"] == "تعديل الخطة العلاجية":
                pl = res.get("plan") or {}
                ex = "، ".join(e["n"] for e in (pl.get("exercises") or [])[:6])
                msg = f"تم تحديث الخطة العلاجية للمريض {nm} بقرار الطبيب{dt}. الهدف: {pl.get('goal') or '—'} — التمارين: {ex or '—'} — {res.get('weekly')} جلسات أسبوعيًا."
            else: msg = f"قرار الطبيب بشأن المريض {nm}: استمرار العلاج بنفس الخطة{dt}."
            for to in {res.get("doc"), old.get("doc")} - {None, ""}: notify(c, [to], "decision_applied", did, msg)
            audit(c, u, "decision_apply", did, pdc.get("decision", ""))
        if col != "patients": return
        name = res.get("name", "")
        if m == "PATCH" and old.get("st") != "نشط" and res.get("st") == "نشط":
            notify(c, recep, "reactivated", did, f"أُعيد تنشيط المريض {name}. راجع خطته العلاجية وعدد جلساته الأسبوعية.")
            if res.get("doc"): notify(c, [res["doc"]], "reactivated", did, f"أُعيد تنشيط مريضك {name}. يمكنك جدولة جلساته.")
        if m == "PUT" and old is None:
            notify(c, recep, "new_patient", did, f"مريض جديد: {name} — أضافه {u['name']}. يرجى استكمال ملفه الطبي.")
        elif m == "PATCH" and res.get("st") == ST_WAIT and res.get("doc") and (old.get("st") != ST_WAIT or old.get("doc") != res.get("doc")):
            notify(c, [res["doc"]], "assigned", did, f"استلام مريض جديد: {name} ({res.get('unit', '')}) — التشخيص: {res.get('dx', '') or '—'} — {res.get('weekly')} جلسات أسبوعيًا. الخطة العلاجية جاهزة، يرجى جدولة جلساته.")
        elif m == "PATCH" and old.get("completed") and res.get("st") == "نشط" and res.get("doc") and old.get("doc") != res.get("doc"):
            notify(c, [res["doc"]], "assigned", did, f"تم تحويل مريض إليك: {name} ({res.get('unit', '')}) — {res.get('weekly')} جلسات أسبوعيًا. يرجى جدولة جلساته.")
        if m == "PATCH" and res.get("lastCheck") and res.get("lastCheck") != old.get("lastCheck"):
            for i, x in alldocs(c, "reviews").items():
                if x["pid"] == did and x["state"] == "decided":
                    x["state"] = "closed"; x["closedAt"] = ms()
                    c.execute("update docs set data=? where col='reviews' and id=?", (json.dumps(x, ensure_ascii=False), i))

    def portal(self, c, m, path, b):
        """بوابة المريض: دخول برقم الهاتف + (الاسم أو رقم الملف)، جلسة 30 دقيقة، قراءة فقط."""
        ip, sec = self.client_address[0], ("; Secure" if getattr(self.server, "tls", False) else "")
        if path == "/api/portal/login" and m == "POST":
            phone, key = str(b.get("phone", "")), str(b.get("key", ""))
            k1, k2 = ("ip", ip), ("ph", norm_phone(phone))
            if plocked(k1, 30) or plocked(k2, 5): return self.err(429, "محاولات كثيرة. حاول بعد 15 دقيقة.")
            pid = portal_find(c, phone, key)
            if not pid:
                pfail(k1, 30); pfail(k2, 5); audit(c, None, "portal_failed", k2[1])
                return self.err(401, "البيانات غير مطابقة. أدخل رقم الهاتف المسجل في المركز والاسم أو رقم الملف.")
            tok = secrets.token_urlsafe(24)
            c.execute("insert into psessions values(?,?,?)", (hashlib.sha256(tok.encode()).hexdigest(), pid, time.time() + 1800))
            c.execute("delete from psessions where exp<?", (time.time(),))
            PFAIL.pop(k1, None); PFAIL.pop(k2, None)
            audit(c, {"id": pid, "name": (getdoc(c, "patients", pid) or {}).get("name", ""), "role": "مريض"}, "portal_login", pid)
            return self.out(200, {"ok": True}, [("Set-Cookie", f"rp={tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=1800{sec}")])
        t = SimpleCookie(self.headers.get("Cookie", "")).get("rp")
        row = c.execute("select pid from psessions where tok=? and exp>?", (hashlib.sha256(t.value.encode()).hexdigest(), time.time())).fetchone() if t else None
        if not row: return self.err(401, "انتهت الجلسة. سجّل الدخول من جديد.")
        if path == "/api/portal/me" and m == "GET": return self.out(200, portal_data(c, row["pid"], ip))
        if path == "/api/portal/checkin" and m == "POST":
            c.execute("begin immediate")
            try:
                selfcin_do(c, row["pid"], ip); c.execute("commit")
            except ValueError as e:
                c.execute("rollback"); return self.err(400, str(e))
            return self.out(200, portal_data(c, row["pid"], ip))
        if path == "/api/portal/rate" and m == "POST":
            aid = str(b.get("id", ""))
            a_ = getdoc(c, "att", aid)
            if not a_ or a_.get("pid") != row["pid"] or not a_.get("end"): return self.err(400, "هذه الجلسة غير متاحة للتقييم.")
            if ms() - a_["end"] > RATE_HOURS * 3600000: return self.err(400, "انتهت مهلة تقييم هذه الجلسة (%d ساعة)." % RATE_HOURS)
            try:
                st = int(b.get("stars")); assert 1 <= st <= 5
                q = {}
                for k in RQ:
                    v = (b.get("q") or {}).get(k)
                    if v not in (None, "", 0):
                        v = int(v); assert 1 <= v <= 5; q[k] = v
            except Exception: return self.err(400, "اختر تقييمًا من 1 إلى 5 نجوم.")
            c.execute("begin immediate")
            if getdoc(c, "rate", aid): c.execute("rollback"); return self.err(409, "سبق تقييم هذه الجلسة.")
            c.execute("insert into docs values('rate',?,?)", (aid, json.dumps({"pid": row["pid"], "doc": a_["doc"], "date": a_["date"], "stars": st, "q": q, "comment": str(b.get("comment", ""))[:500].strip(), "at": ms()}, ensure_ascii=False)))
            audit(c, {"id": row["pid"], "name": (getdoc(c, "patients", row["pid"]) or {}).get("name", ""), "role": "مريض"}, "portal_rate", aid, "%d نجوم" % st)
            c.execute("commit")
            return self.out(200, portal_data(c, row["pid"], ip))
        if path == "/api/portal/devconfirm" and m == "POST":
            aid = str(b.get("id", "")); rec_ = getdoc(c, "devuse", aid); a_ = getdoc(c, "att", aid)
            if not rec_ or not a_ or rec_.get("pid") != row["pid"] or not rec_.get("ask") or rec_.get("pat"): return self.err(400, "لا سؤال معلّق لهذه الجلسة.")
            if ms() - (a_.get("end") or 0) > RATE_HOURS * 3600000: return self.err(400, "انتهت مهلة الإجابة.")
            used_ = {i["n"] for i in rec_["items"] if i.get("used")}; ans = b.get("answers") or {}
            if not isinstance(ans, dict) or set(ans) != used_ or not all(isinstance(v, bool) for v in ans.values()): return self.err(400, "أجب عن كل جهاز.")
            c.execute("begin immediate")
            rec_["pat"] = {"a": ans, "at": ms()}; no_ = [n for n, v in ans.items() if not v]
            if no_:
                rec_["conf"] = no_; mg_ = staff_ids(c, ("مدير",)); pn_ = (getdoc(c, "patients", row["pid"]) or {}).get("name", "")
                tn_ = (c.execute("select name from users where id=?", (a_["doc"],)).fetchone() or [""])[0]
                notify(c, mg_, "dev", "", f"تعارض في الأجهزة: المعالج {tn_} سجّل استخدام ({'، '.join(no_)}) للمريض {pn_} بينما أفاد المريض بعدم استخدامها (جلسة {a_['date']}).")
            c.execute("insert or replace into docs values('devuse',?,?)", (aid, json.dumps(rec_, ensure_ascii=False)))
            audit(c, {"id": row["pid"], "name": (getdoc(c, "patients", row["pid"]) or {}).get("name", ""), "role": "مريض"}, "portal_devconfirm", aid, "تعارض" if no_ else "مطابق"); c.execute("commit")
            return self.out(200, portal_data(c, row["pid"], ip))
        if path == "/api/portal/logout" and m == "POST":
            c.execute("delete from psessions where tok=?", (hashlib.sha256(t.value.encode()).hexdigest(),))
            return self.out(200, {}, [("Set-Cookie", "rp=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0")])
        self.err(404, "غير موجود")

    def prog_write(self, c, u, m, pid, kind, eid, b):
        p, e = prog_access(c, u, pid)
        if e: return self.err(403 if "صلاحية" in e else 404, e)
        c.execute("begin immediate")
        try:
            if u["role"] == "مدير": c.execute("rollback"); return self.err(403, "ملفات المرضى للاطلاع فقط للمدير.")
            if kind == "measure" and m == "POST" and u["role"] == "طبيب":
                if any(not x.get("void") for x in prog_doc(c, pid)["m"]): c.execute("rollback"); return self.err(403, "التقييم الأولي مسجَّل. القياسات اللاحقة يسجّلها المعالج في إعادة التقييم الدوري، وللطبيب المراجعة الشهرية.")
                if p.get("st") == "متوقف": c.execute("rollback"); return self.err(403, "المريض في الأرشيف.")
            pd = prog_doc(c, pid); lst = pd["m" if kind == "measure" else "r"]; adm = u["role"] == "طبيب"
            if m == "PUT":
                x = next((y for y in lst if y["id"] == eid), None)
                if not x: c.execute("rollback"); return self.err(404, "غير موجود.")
                if "pat" in b and kind == "rec":
                    if not adm: c.execute("rollback"); return self.err(403, "إظهار التوصية للمريض للطبيب فقط.")
                    if x.get("void") or x.get("sup"): c.execute("rollback"); return self.err(400, "التوصية ملغاة أو مستبدلة.")
                    nk_, nt_ = x["kind"], x["text"]
                    if "text" in b:
                        if x.get("role") == "طبيب": c.execute("rollback"); return self.err(400, "يُعدَّل ما كتبه المعالج فقط.")
                        nt_ = str(b.get("text") or "").strip()[:1000]
                        if not nt_: c.execute("rollback"); return self.err(400, "اكتب نص التوصية.")
                        nk_ = b.get("kind") if b.get("kind") in KINDS else x["kind"]
                    if nk_ == "تعديل الخطة" and b["pat"]: c.execute("rollback"); return self.err(400, "توصية تعديل الخطة للفريق الطبي فقط.")
                    if "text" in b and (nt_ != x["text"] or nk_ != x["kind"]):
                        x.setdefault("orig", {"text": x["text"], "kind": x["kind"]}); x["text"], x["kind"] = nt_, nk_; x["ed"] = {"by": u["id"], "at": ms()}; audit(c, u, "rec_edit", pid, nk_)
                    x["pat"] = bool(b["pat"]); audit(c, u, "rec_pat" if x["pat"] else "rec_unpat", pid, x["kind"]); stg = False
                elif b.get("restore"):
                    if not adm: c.execute("rollback"); return self.err(403, "استرجاع العنصر الملغى للطبيب فقط.")
                    if not x.get("void"): c.execute("rollback"); return self.err(400, "العنصر غير ملغى.")
                    x.pop("void", None); audit(c, u, kind + "_restore", pid, ""); stg = False
                else:
                    if x.get("void"): c.execute("rollback"); return self.err(400, "العنصر ملغى مسبقًا.")
                    why = str(b.get("why") or "").strip()[:200]
                    if len(why) < 3: c.execute("rollback"); return self.err(400, "اكتب سبب الإلغاء (3 أحرف على الأقل).")
                    if kind == "rec" and not adm: c.execute("rollback"); return self.err(403, "إلغاء التوصية للطبيب فقط.")
                    if not adm and not (x["by"] == u["id"] and ms() - x["at"] < 86400000): c.execute("rollback"); return self.err(403, "يمكن للكاتب الإلغاء خلال 24 ساعة فقط، أو الطبيب.")
                    x["void"] = {"by": u["id"], "at": ms(), "why": why}; audit(c, u, kind + "_void", pid, why); stg = False
            elif kind == "measure":
                force_ = TEST_MODE and bool(b.get("_force")); rs_ = None   # _force للاختبارات الآلية فقط (RC_TEST_MODE=1)، معطَّل افتراضيًا
                if u["role"] == "معالج" and live(lst) and not force_:
                    rs_ = reeval_state(c, pid, p)
                    if rs_["s"] not in ("open", "over"):
                        c.execute("rollback"); return self.err(403, "إعادة التقييم الدوري غير متاحة الآن لهذا المريض (يتفعل التقييم في الأسبوع الأخير من الدورة، ويُسجَّل مرة واحدة في كل دورة).")
                    if not rs_.get("here"):
                        c.execute("rollback"); return self.err(403, "إعادة التقييم تُجرى والمريض حاضر: ابدأ جلسته أولًا.")
                if b.get("rom") not in (None, ""): c.execute("rollback"); return self.err(400, "سجّل مدى الحركة بالدرجات لكل حركة.")
                try:
                    roms = rom_clean(b["roms"]) if b.get("roms") else None
                    vals = {k: num(b.get(k), MET[k][1], MET[k][2]) for k in MET if k != "rom"}
                    if roms: vals["rom"] = rom_pct(roms)
                except ValueError as ex: c.execute("rollback"); return self.err(400, str(ex))
                vals = {k: v for k, v in vals.items() if v is not None}
                if "func" in vals and vals["func"] != int(vals["func"]): c.execute("rollback"); return self.err(400, "اختر فئة المقياس الوظيفي.")
                if "func" in vals: vals["func"] = int(vals["func"])
                if not vals: c.execute("rollback"); return self.err(400, "أدخل قياسًا واحدًا على الأقل.")
                dt = str(b.get("date") or today())
                if not DATE.match(dt) or dt > today() or dt < (now() - timedelta(days=400)).strftime("%Y-%m-%d"): c.execute("rollback"); return self.err(400, "تاريخ التقييم غير صحيح.")
                if rs_ and dt < rs_["ws"]:
                    c.execute("rollback"); return self.err(400, "تاريخ إعادة التقييم يجب أن يكون ضمن الأسبوع الأخير من الدورة (من %s) حتى يُحتسب؛ اتركه تاريخ اليوم." % rs_["ws"])
                was = stagnant(sorted(lst, key=lambda x: (x["date"], x["at"])))
                gs = str(b.get("gs") or ""); nt = str(b.get("note", ""))[:500].strip(); ex_ = {}
                if live(lst):   # ليس قياسًا أساسًا: يلزم حكم على الهدف
                    if gs not in GOAL_ST: c.execute("rollback"); return self.err(400, "اختر حالة الهدف العلاجي.")
                    ex_["gs"] = gs
                if roms: ex_["roms"] = roms
                if not live(lst):   # التقييم الأولي: عند الطبيب، وتسجيل المعالج له بدلًا عنه يُوسَم
                    ex_["init"] = True
                    if u["role"] != "طبيب": ex_["sub"] = True
                    p["baseAt"] = dt; c.execute("update docs set data=? where col='patients' and id=?", (json.dumps(p, ensure_ascii=False), pid))
                lst.append(dict(vals, id=secrets.token_hex(5), at=ms(), date=dt, by=u["id"], note=nt, **ex_))
                del lst[:-200]; audit(c, u, "measure_add", pid, ",".join(sorted(vals)))
                stg = stagnant(sorted(lst, key=lambda x: (x["date"], x["at"]))) and not was
            else:
                if u["role"] == "معالج":   # توصية المعالج تُكتب عند إغلاق الجلسة فقط (جلسة اليوم الجارية أو المنتهية غير المغلقة)
                    a_ = getdoc(c, "att", f"{today()}_{pid}")
                    if not (a_ and a_.get("doc") == u["id"] and a_.get("end") and a_.get("pend") and not a_.get("closed")):
                        c.execute("rollback"); return self.err(403, "تُكتب توصية المعالج عند إغلاق جلسة المريض فقط.")
                nrm = bool(b.get("norm")) and u["role"] == "معالج"
                txt = NORM_TXT if nrm else str(b.get("text", "")).strip()[:1000]
                if not txt: c.execute("rollback"); return self.err(400, "اكتب نص التوصية.")
                k_ = "متابعة" if nrm else (b.get("kind") if b.get("kind") in KINDS else "أخرى")
                lst.append(dict({"id": secrets.token_hex(5), "at": ms(), "by": u["id"], "role": u["role"], "kind": k_, "text": txt, "pat": u["role"] == "طبيب" and bool(b.get("pat")) and k_ != "تعديل الخطة",
                                 "dr": True}, **({"norm": True} if nrm else {})))
                del lst[:-200]; audit(c, u, "rec_add", pid, k_); stg = False
                dd_ = dr_of(c, p)
                if u["role"] == "معالج" and not nrm and lst[-1]["dr"] and dd_ and not c.execute("select 1 from docs where col='notifs' and json_extract(data,'$.to')=? and json_extract(data,'$.type')='recnote' and json_extract(data,'$.pid')=? and json_extract(data,'$.read')=0", (dd_, pid)).fetchone():
                    notify(c, [dd_], "recnote", pid, "ملاحظة جديدة من %s بخصوص المريض %s" % (u["name"], p.get("name", "")))
            c.execute("insert or replace into docs values('prog',?,?)", (pid, json.dumps(pd, ensure_ascii=False)))
            if stg:
                notify(c, [r_[0] for r_ in c.execute("select id from users where role='طبيب' and active=1")], "progress", pid, "ثبات في قياسات المريض %s في آخر 3 تقييمات — يُنصح بمراجعة الخطة العلاجية." % p.get("name", ""))
            c.execute("commit")
        except Exception:
            try: c.execute("rollback")
            except Exception: pass
            raise
        f_, e_ = patient_file(c, u, pid)
        return self.out(200, f_)

    def login(self, c, b):
        un = str(b.get("username", "")).strip().lower(); pw = str(b.get("password", ""))
        key = (self.client_address[0], un); n, until = FAIL.get(key, (0, 0))
        if time.time() < until: return self.err(429, "محاولات كثيرة. حاول بعد 5 دقائق.")
        r = c.execute("select * from users where lower(username)=?", (un,)).fetchone()
        ok = hmac.compare_digest(hp(pw, r["salt"] if r else "00" * 16), r["pw"] if r else "x") and r and r["active"]
        if not ok:
            n += 1; FAIL[key] = (0, time.time() + 300) if n >= 5 else (n, 0)
            audit(c, None, "login_failed", un)
            return self.err(401, "اسم المستخدم أو كلمة المرور غير صحيحة.")
        FAIL.pop(key, None)
        tok = secrets.token_urlsafe(32)
        if r["role"] != "مدير" and not os.environ.get("RC_LOGIN_ANYTIME"):
            cf_ = sess_cfg(c); tm_ = now().strftime("%H:%M")
            if not is_work(today()):
                audit(c, {"id": r["id"], "name": r["name"], "role": r["role"]}, "login_denied", un, "يوم عطلة")
                return self.err(403, "اليوم عطلة رسمية — تسجيل الدخول غير متاح للموظفين. يمكنك الدخول في أول يوم دوام.")
            if not (cf_["open"] <= tm_ < cf_["t"]):
                audit(c, {"id": r["id"], "name": r["name"], "role": r["role"]}, "login_denied", un, "خارج وقت الدخول")
                return self.err(403, f"تسجيل الدخول متاح من {cf_['open']} صباحًا حتى {cf_['t']} ظهرًا فقط (دوام المركز). يمكنك الدخول في اليوم التالي.")
        audit(c, {"id": r["id"], "name": r["name"], "role": r["role"]}, "login", un)
        cap_ = sess_caps(c); exp_ = cap_ if r["role"] == "مدير" else min(cap_, time.time() + IDLE_SECS)
        c.execute("insert into sessions values(?,?,?,?)", (hashlib.sha256(tok.encode()).hexdigest(), r["id"], exp_, cap_))
        c.execute("delete from sessions where exp<?", (time.time(),))
        ck = f"rc={tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age={max(60, int(cap_ - time.time()))}" + ("; Secure" if getattr(self.server, "tls", False) else "")
        self.out(200, {"ok": True}, [("Set-Cookie", ck)])

    def add_user(self, c, u, b):
        name, un, pw = str(b.get("name", "")).strip()[:80], str(b.get("username", "")).strip(), str(b.get("password", ""))
        pr = parse_role(b.get("role"))
        if u["role"] not in ("مدير", "استقبال") or not pr: return self.err(403, "ليست لديك صلاحية لإضافة هذا الدور.")
        role, lvl = pr
        if role == "مدير" and not is_top(u): return self.err(403, "تعيين المدراء من صلاحية مدير النظام أو مدير المركز.")
        if not name or not USER.match(un): return self.err(400, "أدخل الاسم، واسم مستخدم من 3 إلى 30 حرفًا إنجليزيًا أو أرقام.")
        if len(pw) < 8: return self.err(400, "كلمة المرور المؤقتة يجب ألا تقل عن 8 أحرف.")
        unit = b.get("unit") if role == "معالج" else None
        if role == "معالج" and unit not in UNITS: return self.err(400, "حدد الوحدة الطبية للمعالج.")
        try:
            mkuser(c, un, name, role, pw, unit, lvl)
        except sqlite3.IntegrityError:
            return self.err(400, "اسم المستخدم مستخدم مسبقًا.")
        audit(c, u, "user_add", un, b.get("role"))
        self.out(200, {"ok": True})

    def _user_target(self, c, u, tid):
        """يتحقق من حق u في إدارة المستخدم tid؛ يعيد (t, None) أو (None, رسالة)."""
        t = c.execute("select * from users where id=?", (tid,)).fetchone()
        if not t or u["role"] not in ("مدير", "استقبال"): return None, "ليست لديك صلاحية."
        if t["role"] == "مدير" and tid != u["id"]:
            if not is_top(u): return None, "إدارة حسابات المدراء من صلاحية مدير النظام أو مدير المركز."
            if is_top(t) and not is_sys(u): return None, "حسابا مدير النظام ومدير المركز محميّان؛ يديرهما مدير النظام فقط."
        return t, None

    def delete_user(self, c, u, tid):
        t, e = self._user_target(c, u, tid)
        if e: return self.err(403, e)
        if tid == u["id"]: return self.err(400, "لا يمكنك حذف حسابك.")
        used = c.execute("select 1 from docs where data like ? limit 1", ('%"' + tid + '"%',)).fetchone() or \
            c.execute("select 1 from audit where uid=? and action not in ('login','password') limit 1", (tid,)).fetchone()
        if used: return self.err(409, "لهذا المستخدم سجلات في النظام؛ عطّله بدلًا من حذفه.")
        if (t["lvl"] or "") == "نظام" and t["role"] == "مدير" and c.execute("select count(*) from users where role='مدير' and lvl='نظام' and active=1 and id<>?", (tid,)).fetchone()[0] == 0:
            return self.err(400, "لا يمكن حذف آخر مدير نظام.")
        c.execute("delete from sessions where uid=?", (tid,))
        c.execute("delete from users where id=?", (tid,))
        audit(c, u, "user_delete", t["username"], t["role"])
        self.out(200, {"ok": True})

    def edit_user(self, c, u, tid, b):
        t, e = self._user_target(c, u, tid)
        if e: return self.err(403, e)
        if tid == u["id"] and ("role" in b or "active" in b): return self.err(400, "لا يمكنك تعديل دورك أو تعطيل حسابك.")
        if "role" in b:
            pr = parse_role(b["role"])
            if not pr: return self.err(403, "ليست لديك صلاحية لهذا الدور.")
            role, lvl = pr
        else:
            role, lvl = t["role"], (t["lvl"] or "")
        if role == "مدير" and (t["role"] != "مدير" or lvl != (t["lvl"] or "")) and not is_top(u):
            return self.err(403, "تعيين المدراء من صلاحية مدير النظام أو مدير المركز.")
        active = int(bool(b.get("active", t["active"])))
        if (t["lvl"] or "") == "نظام" and t["role"] == "مدير" and (not active or lvl != "نظام" or role != "مدير") and \
                c.execute("select count(*) from users where role='مدير' and lvl='نظام' and active=1 and id<>?", (tid,)).fetchone()[0] == 0:
            return self.err(400, "لا يمكن تعطيل أو خفض آخر مدير نظام.")
        unit = b["unit"] if "unit" in b else t["unit"]
        if unit not in UNITS or role != "معالج": unit = None
        c.execute("update users set role=?,active=?,unit=?,lvl=? where id=?", (role, active, unit, lvl if role == "مدير" else "", tid))
        if "password" in b:
            if len(str(b["password"])) < 8: return self.err(400, "كلمة المرور يجب ألا تقل عن 8 أحرف.")
            salt = secrets.token_hex(16)
            c.execute("update users set salt=?,pw=?,must=1 where id=?", (salt, hp(str(b["password"]), salt), tid))
            c.execute("delete from sessions where uid=?", (tid,))
        if not active: c.execute("delete from sessions where uid=?", (tid,))
        audit(c, u, "user_edit", t["username"], ",".join(sorted(b)))
        self.out(200, {"ok": True})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1"); ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--cert"); ap.add_argument("--key"); ap.add_argument("--reset-admin", action="store_true")
    a = ap.parse_args()
    init(a.reset_admin)
    if not a.reset_admin:
        c_ = conn(); c_.execute("begin immediate"); load_caps(c_); sync_closed(c_); c_.execute("commit")
        try:
            import getfont
            threading.Thread(target=getfont.ensure, daemon=True).start()   # تنزيل خط Cairo مرة واحدة إن توفر الإنترنت
        except Exception: pass
    if a.reset_admin: return
    threading.Thread(target=sched, daemon=True).start()
    threading.Thread(target=sched_fast, daemon=True).start()
    threading.Thread(target=ev_watcher, daemon=True).start()
    srv = ThreadingHTTPServer((a.host, a.port), H); srv.tls = False
    if a.cert and a.key:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain(a.cert, a.key)
        srv.socket = ctx.wrap_socket(srv.socket, server_side=True); srv.tls = True
    print(f"يعمل على {'https' if srv.tls else 'http'}://{a.host}:{a.port}  (Ctrl+C للإيقاف)")
    try: srv.serve_forever()
    except KeyboardInterrupt: pass


if __name__ == "__main__":
    main()

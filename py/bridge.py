"""جسر تشغيل server.py داخل المتصفح (Pyodide).

يشغّل منطق الخادم الأصلي كما هو على نسخة محلية من قاعدة البيانات (SQLite)، ويلتقط كل تغيير
في الجداول المشتركة (users, docs, audit) عبر محفّزات (triggers) ليُرسَل إلى Firestore كسجل
تغييرات مرتَّب، وتطبّقه الأجهزة الأخرى بالترتيب نفسه.
"""
import io, json, os, sys, types

DB_PATH = "/data/rehab.db"
SYNC = ("users", "docs", "audit")
S = None          # وحدة الخادم
CUR = [None]      # معرّف المستخدم الحالي في النظام (users.id)
COLS = {}         # الجدول ← قائمة الأعمدة
PK = {}           # الجدول ← أعمدة المفتاح الأساسي


def _load_server(src):
    global S
    os.environ["RC_DB"] = DB_PATH
    src = src.replace('c.execute("pragma journal_mode=wal")', 'c.execute("pragma journal_mode=delete")')
    src = src.replace("تسجيل الحضور الذاتي متاح من داخل المركز فقط (شبكة الواي فاي الخاصة بالمركز).",
                      "لتسجيل حضورك يجب أن تكون داخل المركز وأن تسمح للبوابة بمعرفة موقع هاتفك.")
    # قائمة موظفي دوامي لا تُعاد كتابتها ما لم تتغير (حتى لا تُرسل كل دقيقة تغييرًا لكل الأجهزة)
    src = src.replace('''    c.execute("insert or replace into docs values('settings','hremps',?)", (json.dumps({"list": data.get("employees") or [], "at": n}, ensure_ascii=False),))\n    want_l''',
                      '''    if ((getdoc(c, "settings", "hremps") or {}).get("list") or []) != (data.get("employees") or []):\n        c.execute("insert or replace into docs values('settings','hremps',?)", (json.dumps({"list": data.get("employees") or [], "at": n}, ensure_ascii=False),))\n    want_l''')
    m = types.ModuleType("server"); m.__file__ = "/app/server.py"
    sys.modules["server"] = m
    exec(compile(src, "server.py", "exec"), m.__dict__)
    S = m
    S.hp = lambda pw, salt: ""                         # كلمات المرور تديرها Firebase Auth
    _conn0 = S.conn

    def _conn():
        c = _conn0()
        c.execute("pragma recursive_triggers=1")       # ليُلتقط الصف القديم عند «insert or replace»
        return c
    S.conn = _conn

    def _auth(self):
        if not CUR[0]: return None
        r = S.conn().execute("select * from users where id=? and active=1", (CUR[0],)).fetchone()
        return dict(r) if r else None
    S.H.auth = _auth
    S.lan_ip = lambda ip: ip == "center"              # «داخل المركز» = مسح رمز الحضور المتغير المعروض على شاشة المركز
    # الربط مع «دوامي» عبر Firestore بدل الاتصال المباشر بخادمه (انظر قسم «الربط مع دوامي» أدناه)
    S.hr_http = _hr_http
    _cfg0 = S.hr_cfg
    S.hr_cfg = lambda c: {**_cfg0(c), "url": "firebase", "key": "firebase"}
    S.run_hr_sync = _run_hr_sync


def _c():
    return S.conn()


def _triggers(c):
    c.execute("create table if not exists _chg(n integer primary key autoincrement, t text, op text, old text, new text)")
    for t in SYNC:
        info = c.execute(f"pragma table_info({t})").fetchall()
        cols = [r[1] for r in info]; COLS[t] = cols
        PK[t] = [r[1] for r in sorted(info, key=lambda r: r[5]) if r[5]]
        sig = ",".join(cols)
        newa = "json_array(" + ",".join("new." + x for x in cols) + ")"
        olda = "json_array(" + ",".join("old." + x for x in cols) + ")"
        # يُعاد إنشاؤها دائمًا لتشمل أي عمود أضافته ترقية
        for k in ("i", "u", "d"): c.execute(f"drop trigger if exists _rc_{t}_{k}")
        c.execute(f"create trigger _rc_{t}_i after insert on {t} begin insert into _chg(t,op,old,new) values('{t}','i',null,{newa}); end")
        c.execute(f"create trigger _rc_{t}_u after update on {t} begin insert into _chg(t,op,old,new) values('{t}','u',{olda},{newa}); end")
        c.execute(f"create trigger _rc_{t}_d after delete on {t} begin insert into _chg(t,op,old,new) values('{t}','d',{olda},null); end")


def boot(src):
    """يحمّل الخادم ويهيّئ قاعدة البيانات (ترقيات المخطط + المحفّزات). يُرجع التغييرات الناتجة."""
    os.makedirs("/data", exist_ok=True)
    _load_server(src)
    out = io.StringIO(); so = sys.stdout; sys.stdout = out
    try:
        S.init(False)
    finally:
        sys.stdout = so
    c = _c()
    c.execute("delete from sessions"); c.execute("delete from psessions")
    _triggers(c)
    refresh()


def reinit():
    """تشغيل ترقيات المخطط مرة أخرى بعد اللحاق بآخر نسخة (تُلتقط تغييراتها لترسل للجميع)."""
    out = io.StringIO(); so = sys.stdout; sys.stdout = out
    try: S.init(False)
    finally: sys.stdout = so
    c = _c(); c.execute("delete from sessions"); c.execute("delete from psessions")
    _triggers(c); refresh()


def refresh():
    """يعيد قراءة القيم التي يحتفظ بها الخادم في الذاكرة بعد تغيّر البيانات من جهاز آخر."""
    c = _c()
    try: S.load_caps(c)
    except Exception: pass
    try: S.load_closed(c)
    except Exception: pass


# ------------------------------------------------------------ سجل التغييرات
def changes():
    c = _c()
    rows = c.execute("select t,op,old,new from _chg order by n").fetchall()
    return json.dumps({"cols": {t: COLS[t] for t in SYNC}, "ops": [[r[0], r[1], r[2] and json.loads(r[2]), r[3] and json.loads(r[3])] for r in rows]}, ensure_ascii=False) if rows else ""


def clear():
    _c().execute("delete from _chg")


def _where(t, row, cols):
    ks = PK[t]; idx = [cols.index(k) for k in ks]
    return " and ".join(f"{k}=?" for k in ks), [row[i] for i in idx]


def _put(c, t, row, cols):
    cols = [x for x in cols if x in COLS[t]] if cols else COLS[t]
    vals = [row[i] for i, x in enumerate(cols)]
    c.execute(f"insert or replace into {t}({','.join(cols)}) values({','.join('?' * len(cols))})", vals)


def _apply_ops(c, ops, cols_by_t):
    for t, op, old, new in ops:
        if t not in SYNC: continue
        cols = cols_by_t.get(t) or COLS[t]
        if op == "d":
            w, a = _where(t, old, cols); c.execute(f"delete from {t} where {w}", a)
        else:
            if op == "u" and old is not None:
                w0, a0 = _where(t, old, cols); w1, a1 = _where(t, new, cols)
                if a0 != a1: c.execute(f"delete from {t} where {w0}", a0)
            _put(c, t, new, cols)


def apply(payload):
    """تطبيق دفعة تغييرات قادمة من جهاز آخر (JSON بنفس صيغة changes())."""
    d = json.loads(payload)
    c = _c(); c.execute("begin immediate")
    try:
        _apply_ops(c, d["ops"], d.get("cols") or {})
        c.execute("delete from _chg")
        c.execute("commit")
    except Exception:
        c.execute("rollback"); raise


def undo():
    """يتراجع عن التغييرات المحلية غير المرسلة (عند تعارض مع جهاز آخر)."""
    c = _c(); c.execute("begin immediate")
    try:
        rows = c.execute("select t,op,old,new from _chg order by n desc").fetchall()
        for t, op, old, new in rows:
            old = old and json.loads(old); new = new and json.loads(new)
            if op == "i":
                w, a = _where(t, new, COLS[t]); c.execute(f"delete from {t} where {w}", a)
            elif op == "u":
                w, a = _where(t, new, COLS[t]); c.execute(f"delete from {t} where {w}", a); _put(c, t, old, COLS[t])
            else:
                _put(c, t, old, COLS[t])
        c.execute("delete from _chg")
        c.execute("commit")
    except Exception:
        c.execute("rollback"); raise
    refresh()


# ------------------------------------------------------------ تنفيذ الطلبات
class _Req:
    pass


def _mk(method, path, raw, ip="127.0.0.1", extra=None):
    h = S.H.__new__(S.H)
    st = {"code": 0, "hdr": []}
    h.send_response = lambda code, msg=None: st.__setitem__("code", code)
    h.send_header = lambda k, v: st["hdr"].append((k, v))
    h.end_headers = lambda: None
    h.path = path; h.command = method; h.request_version = "HTTP/1.1"
    h.headers = {"Content-Length": str(len(raw)), "Content-Type": "application/json", "X-Act": "1", **(extra or {})}
    h.rfile = io.BytesIO(raw); h.wfile = io.BytesIO()
    h.client_address = (ip, 0)
    h.server = types.SimpleNamespace(tls=True)
    h.close_connection = True
    return h, st


def call(method, path, body, uid):
    """ينفّذ طلب API كما لو وصل للخادم. يُرجع JSON: {status, type, body(نص) أو b64}."""
    CUR[0] = uid or None
    raw = (body or "").encode()
    h, st = _mk(method, path, raw)
    so = sys.stdout; sys.stdout = io.StringIO()
    try:
        if path == "/api/_pwdone":
            u = h.auth()
            if not u: S.H.err(h, 401, "يلزم تسجيل الدخول.")
            else:
                c = _c(); c.execute("update users set must=0 where id=?", (u["id"],)); S.audit(c, u, "password", u["id"]); S.H.out(h, 200, {})
        elif path == "/api/_login":
            _login_check(h)
        elif path == "/api/_geo":
            _geo(h, method, raw)
        else:
            h.handle_any(method)
    finally:
        sys.stdout = so
    data = h.wfile.getvalue()
    ct = dict(st["hdr"]).get("Content-Type", "application/json")
    if ct.startswith("application/json") or ct.startswith("text/"):
        return json.dumps({"status": st["code"], "type": ct, "body": data.decode("utf-8", "replace")}, ensure_ascii=False)
    import base64
    cd = dict(st["hdr"]).get("Content-Disposition", "")
    return json.dumps({"status": st["code"], "type": ct, "b64": base64.b64encode(data).decode(), "disp": cd})


def _login_check(h):
    """قيود الدخول نفسها في الخادم الأصلي (أيام وساعات الدوام لغير المدير) + سجل الدخول."""
    c = _c(); r = h.auth()
    if not r: return S.H.err(h, 403, "الحساب غير فعّال.")
    if r["role"] != "مدير":
        cf_ = S.sess_cfg(c); tm_ = S.now().strftime("%H:%M")
        if not S.is_work(S.today()):
            S.audit(c, r, "login_denied", r["username"], "يوم عطلة")
            return S.H.err(h, 403, "اليوم عطلة رسمية — تسجيل الدخول غير متاح للموظفين. يمكنك الدخول في أول يوم دوام.")
        if not (cf_["open"] <= tm_ < cf_["t"]):
            S.audit(c, r, "login_denied", r["username"], "خارج وقت الدخول")
            return S.H.err(h, 403, f"تسجيل الدخول متاح من {cf_['open']} صباحًا حتى {cf_['t']} ظهرًا فقط (دوام المركز). يمكنك الدخول في اليوم التالي.")
    S.audit(c, r, "login", r["username"])
    cap_ = S.sess_caps(c)
    exp_ = cap_ if r["role"] == "مدير" else min(cap_, S.time.time() + S.IDLE_SECS)
    S.H.out(h, 200, {"ok": True, "exp": int(exp_ * 1000), "cap": int(cap_ * 1000)})


JOBS_FAST = ("run_timed",)
JOBS_SLOW = ("run_topup", "run_autoclose", "run_reviews", "run_monitor", "run_noshow")


def job(name):
    """مهمة مجدولة من مهام الخادم (تعمل عند فتح التطبيق بدل خيط الخادم)."""
    so = sys.stdout; sys.stdout = io.StringIO()
    try:
        if name == "fast":
            S.run_timed()
            if S.CLOSE - 1 <= S.tmin() <= S.CUT + 20: S.run_autoclose()
        else:
            for n in JOBS_SLOW:
                try: getattr(S, n)()
                except Exception as e: print(n, e)
    finally:
        sys.stdout = so


def user_by_username(un):
    r = _c().execute("select id,name,role,lvl,active,unit from users where lower(username)=lower(?)", (un,)).fetchone()
    return json.dumps(dict(r), ensure_ascii=False) if r else ""


def users_all():
    return json.dumps([dict(r) for r in _c().execute("select id,username,name,role,lvl,active,must from users")], ensure_ascii=False)


def set_must(uid, v):
    _c().execute("update users set must=? where id=?", (1 if v else 0, uid))


def export_db():
    """نسخة متسقة من قاعدة البيانات (بلا جداول الجلسات المحلية)."""
    c = _c(); c.execute("delete from sessions"); c.execute("delete from psessions"); c.execute("delete from _chg")
    with open(DB_PATH, "rb") as f: return f.read()


# ------------------------------------------------------------ شاشة العرض وبوابة المريض (ينشرها جهاز موظف مفتوح)
def geo_get():
    """موقع المركز ونطاقه (للتحقق من الحضور الذاتي) أو نص فارغ إن لم يُحدَّد."""
    g = S.getdoc(_c(), "settings", "geo")
    return json.dumps(g) if g else ""


def _geo(h, method, raw):
    u = h.auth()
    if not u: return S.H.err(h, 401, "يلزم تسجيل الدخول.")
    c = _c()
    if method == "POST":
        if u["role"] != "مدير": return S.H.err(h, 403, "للمدير فقط.")
        try:
            b = json.loads(raw or b"{}"); g = {"lat": float(b["lat"]), "lng": float(b["lng"]), "r": int(b.get("r") or 150), "at": S.ms()}
            assert -90 <= g["lat"] <= 90 and -180 <= g["lng"] <= 180 and 50 <= g["r"] <= 1000
        except Exception: return S.H.err(h, 400, "موقع غير صحيح. النطاق بين 50 و1000 متر.")
        c.execute("insert or replace into docs values('settings','geo',?)", (json.dumps(g),))
        S.audit(c, u, "geo_set", "", "%.5f, %.5f — %d م" % (g["lat"], g["lng"], g["r"]))
    S.H.out(h, 200, S.getdoc(c, "settings", "geo") or {})


def display_pub():
    import secrets
    c = _c(); st = S.getdoc(c, "settings", "display") or {}
    if not st.get("key"):
        st["key"] = secrets.token_urlsafe(18)
        c.execute("insert or replace into docs values('settings','display',?)", (json.dumps(st),))
    return json.dumps({"key": st["key"], "data": S.display_data(c)}, ensure_ascii=False)


def portal_login(phone, key):
    c = _c(); k2 = ("ph", S.norm_phone(phone))
    if S.plocked(k2, 5): return json.dumps({"status": 429, "error": "محاولات كثيرة. حاول بعد 15 دقيقة."}, ensure_ascii=False)
    pid = S.portal_find(c, phone, key)
    if not pid:
        S.pfail(k2, 5); S.audit(c, None, "portal_failed", k2[1])
        return json.dumps({"status": 401, "error": "البيانات غير مطابقة. أدخل رقم الهاتف المسجل في المركز والاسم أو رقم الملف."}, ensure_ascii=False)
    S.PFAIL.pop(k2, None)
    S.audit(c, {"id": pid, "name": (S.getdoc(c, "patients", pid) or {}).get("name", ""), "role": "مريض"}, "portal_login", pid)
    return json.dumps({"status": 200, "pid": pid})


def portal_data(pid):
    return json.dumps(S.portal_data(_c(), pid, "center"), ensure_ascii=False)


def portal_act(pid, path, body, cin_ok):
    """إجراء من بوابة المريض (حضور ذاتي / تقييم / تأكيد الأجهزة) بنفس منطق الخادم."""
    import hashlib, secrets, time as _t
    tok = secrets.token_urlsafe(16); hh = hashlib.sha256(tok.encode()).hexdigest()
    c = _c(); c.execute("insert into psessions values(?,?,?)", (hh, pid, _t.time() + 600))
    raw = (body or "{}").encode()
    h, st = _mk("POST", path, raw, "center" if cin_ok else "0.0.0.0", {"Cookie": "rp=" + tok})
    so = sys.stdout; sys.stdout = io.StringIO()
    try:
        b = json.loads(body or "{}")
        if not isinstance(b, dict): b = {}
        try: h.portal(_c(), "POST", path, b)
        except (ValueError, KeyError, TypeError): S.H.err(h, 400, "طلب غير صحيح.")
    finally:
        sys.stdout = so
        _c().execute("delete from psessions where tok=?", (hh,))
    return json.dumps({"status": st["code"], "body": h.wfile.getvalue().decode("utf-8", "replace")}, ensure_ascii=False)


# ------------------------------------------------------------ الربط مع «دوامي» (نسخة الإنترنت)
# يكتب جهاز الموارد البشرية المناوب لقطة الإجازات والواجبات والعطل في Firestore (xsync/hr)، ويقرؤها هنا
# الجهاز المناوب لنظام المرضى ويطبّقها بنفس منطق الخادم (hr_apply). وما يسجّله الاستقبال من «عودة» المعالج
# من خروجه الزمني يُجمع في HR_OUT ليكتبه الجهاز المناوب في xsync/rehab فيقرؤه دوامي.
HR_IN = [None]     # آخر لقطة من دوامي
HR_OUT = []        # إشعارات العودة بانتظار الإرسال إلى دوامي
NO_HR = "لم تصل بيانات من «دوامي» بعد. افتح دوامي مرة على أي جهاز بحساب الموارد البشرية أو المدير (ويبقى الربط يعمل ما دام أحد أجهزته مفتوحًا)."


def _hr_http(cfg, path, body=None):
    if path == "/api/sync/export":
        if HR_IN[0] is None: raise Exception(NO_HR)
        return HR_IN[0]
    if path == "/api/sync/ack":
        HR_OUT.extend((body or {}).get("returns") or [])
        return {"ok": True}
    raise Exception("مسار غير معروف")


def _run_hr_sync(force=False):
    """مثل run_hr_sync في الخادم، لكن حالة المزامنة لا تُحفظ في كل دورة إلا إذا تغيّر شيء (لتوفير الكتابات)."""
    c = _c(); cfg = S.hr_cfg(c)
    if not cfg["on"] and not force: return None
    old = S.getdoc(c, "settings", "hrstatus") or {}

    def status(**kw):
        nw = dict(old); nw.update(at=S.ms(), **kw)
        if not force and old.get("ok") == nw.get("ok") and old.get("err", "") == nw.get("err", "") and S.ms() - (old.get("at") or 0) < 15 * 60000 \
                and not sum((kw.get("counts") or {}).values()):
            return old
        c.execute("begin immediate")
        c.execute("insert or replace into docs values('settings','hrstatus',?)", (json.dumps(nw, ensure_ascii=False),)); c.execute("commit")
        return nw
    data = HR_IN[0]
    if data is None: return status(ok=False, err=NO_HR)
    c.execute("begin immediate")
    try:
        cnt = S.hr_apply(c, data)
        c.execute("commit")
    except Exception as e:
        c.execute("rollback"); return status(ok=False, err="خطأ أثناء التطبيق: %s" % str(e)[:150])
    rets = [x for x in S.alldocs(c, "hrret").values() if not x.get("sent")]
    if rets:
        HR_OUT.extend({"leaveId": x["leaveId"], "at": x["at"], "by": x["by"]} for x in rets)
        c.execute("begin immediate")
        for x in rets: x["sent"] = True; c.execute("insert or replace into docs values('hrret',?,?)", (x["id"], json.dumps(x, ensure_ascii=False)))
        c.execute("commit")
    return status(ok=True, err="", counts=cnt, emps=len(data.get("employees") or []), first=False, src=data.get("now") or "")


def hr_feed(payload):
    """يستلم آخر لقطة من دوامي (JSON) ويُرجع هل المزامنة مفعّلة."""
    HR_IN[0] = json.loads(payload) if payload else None
    return bool(S.hr_cfg(_c())["on"])


def hr_on():
    return bool(S.hr_cfg(_c())["on"])


def hr_sync():
    """دورة مزامنة (للجهاز المناوب). تُرجع إشعارات العودة التي يجب إرسالها إلى دوامي."""
    so = sys.stdout; sys.stdout = io.StringIO()
    try: _run_hr_sync()
    finally: sys.stdout = so
    return hr_out()


def hr_out():
    out = json.dumps(HR_OUT, ensure_ascii=False); HR_OUT.clear()
    return out

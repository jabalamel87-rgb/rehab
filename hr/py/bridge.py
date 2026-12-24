"""جسر تشغيل server.py (نظام دوامي للموارد البشرية) داخل المتصفح عبر Pyodide.

يشغّل منطق الخادم الأصلي كما هو على نسخة محلية من قاعدة البيانات (SQLite)، ويلتقط كل تغيير
في الجداول (records, users, audit) عبر محفّزات (triggers) ليُرسَل إلى Firestore كسجل تغييرات
مرتَّب، وتطبّقه الأجهزة الأخرى بالترتيب نفسه.
"""
import base64, io, json, os, sqlite3, sys, types

APP = "/app"
DB_PATH = APP + "/data/hr.db"
SYNC = ("records", "users", "audit")
S = None          # وحدة الخادم
CUR = [None]      # معرّف المستخدم الحالي في النظام (users.id)
COLS = {}         # الجدول ← قائمة الأعمدة
PK = {}           # الجدول ← أعمدة المفتاح الأساسي
ARCH_MAX = 10 * 1024 * 1024   # حد ملف الأرشيف في نسخة الإنترنت (مساحة Firestore المجانية محدودة)


def _load_server(src, seed):
    global S
    os.makedirs(APP + "/data", exist_ok=True)
    if isinstance(seed, str):
        with open(APP + "/seed.json", "w", encoding="utf-8") as f: f.write(seed)
    src = src.replace("حجم الملف أكبر من 25 ميغابايت؛ صغّر دقة المسح أو قسّمه",
                      "حجم الملف أكبر من 10 ميغابايت (حد نسخة الإنترنت)؛ صغّر دقة المسح أو قسّمه")
    m = types.ModuleType("server"); m.__file__ = APP + "/server.py"
    sys.modules["server"] = m
    exec(compile(src, "server.py", "exec"), m.__dict__)
    S = m
    S.ARCH_MAX = ARCH_MAX
    S.hash_pw = lambda pw, salt=None: ("", "")         # كلمات المرور تديرها Firebase Auth

    def _db():
        c = sqlite3.connect(DB_PATH, timeout=15)
        c.row_factory = sqlite3.Row
        c.execute("pragma recursive_triggers=1")       # ليُلتقط الصف القديم عند «insert or replace»
        return c
    S.db = _db

    def _cur(self):
        if not CUR[0]: return None
        with S.db() as con:
            return con.execute("SELECT * FROM users WHERE id=? AND active=1", (CUR[0],)).fetchone()
    S.H.current_user = _cur
    S.sync_key = lambda: ""                            # ربط نظام إدارة المرضى متوقف في نسخة الإنترنت


_CONN = [None]


def _c():
    if _CONN[0] is None:
        c = sqlite3.connect(DB_PATH, isolation_level=None)
        c.execute("pragma recursive_triggers=1")
        _CONN[0] = c
    return _CONN[0]


def _triggers(c):
    c.execute("create table if not exists _chg(n integer primary key autoincrement, t text, op text, old text, new text)")
    for t in SYNC:
        info = c.execute(f"pragma table_info({t})").fetchall()
        cols = [r[1] for r in info]; COLS[t] = cols
        PK[t] = [r[1] for r in sorted(info, key=lambda r: r[5]) if r[5]]
        newa = "json_array(" + ",".join("new." + x for x in cols) + ")"
        olda = "json_array(" + ",".join("old." + x for x in cols) + ")"
        for k in ("i", "u", "d"): c.execute(f"drop trigger if exists _hr_{t}_{k}")
        c.execute(f"create trigger _hr_{t}_i after insert on {t} begin insert into _chg(t,op,old,new) values('{t}','i',null,{newa}); end")
        c.execute(f"create trigger _hr_{t}_u after update on {t} begin insert into _chg(t,op,old,new) values('{t}','u',{olda},{newa}); end")
        c.execute(f"create trigger _hr_{t}_d after delete on {t} begin insert into _chg(t,op,old,new) values('{t}','d',{olda},null); end")


def _quiet(fn):
    so = sys.stdout; sys.stdout = io.StringIO()
    try: return fn()
    finally: sys.stdout = so


def boot(src, seed=None):
    """يحمّل الخادم ويهيّئ قاعدة البيانات (ترقيات المخطط + المحفّزات)."""
    _CONN[0] = None
    _load_server(src, seed)
    c = _c()
    c.execute("create table if not exists _chg(n integer primary key autoincrement, t text, op text, old text, new text)")
    _quiet(S.init_db)
    _triggers(c)


def reinit():
    """تشغيل ترقيات المخطط مرة أخرى بعد اللحاق بآخر نسخة (تُلتقط تغييراتها لترسل للجميع)."""
    _quiet(S.init_db)
    _triggers(_c())


def refresh():
    pass


# ------------------------------------------------------------ سجل التغييرات
def changes():
    rows = _c().execute("select t,op,old,new from _chg order by n").fetchall()
    return json.dumps({"cols": {t: COLS[t] for t in SYNC}, "ops": [[r[0], r[1], r[2] and json.loads(r[2]), r[3] and json.loads(r[3])] for r in rows]}, ensure_ascii=False) if rows else ""


def clear():
    _c().execute("delete from _chg")


def _where(t, row, cols):
    ks = PK[t]; idx = [cols.index(k) for k in ks]
    return " and ".join(f"{k}=?" for k in ks), [row[i] for i in idx]


def _put(c, t, row, cols):
    pairs = [(x, row[i]) for i, x in enumerate(cols) if x in COLS[t]]
    c.execute(f"insert or replace into {t}({','.join(p[0] for p in pairs)}) values({','.join('?' * len(pairs))})", [p[1] for p in pairs])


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


# ------------------------------------------------------------ تنفيذ الطلبات
def _mk(method, path, raw):
    h = S.H.__new__(S.H)
    st = {"code": 0, "hdr": []}
    h.send_response = lambda code, msg=None: st.__setitem__("code", code)
    h.send_header = lambda k, v: st["hdr"].append((k, v))
    h.end_headers = lambda: None
    h.path = path; h.command = method; h.request_version = "HTTP/1.1"
    h.headers = {"Content-Length": str(len(raw)), "Content-Type": "application/json"}
    h.rfile = io.BytesIO(raw); h.wfile = io.BytesIO()
    h.client_address = ("web", 0)
    h.close_connection = True
    return h, st


def _uname(u):
    return u["username"] if u else ""


def call(method, path, body, uid):
    """ينفّذ طلب API كما لو وصل للخادم. يُرجع JSON: {status, type, body(نص) أو b64}."""
    CUR[0] = uid or None
    raw = (body or "").encode()
    h, st = _mk(method, path, raw)
    so = sys.stdout; sys.stdout = io.StringIO()
    try:
        u = h.current_user() if path.startswith("/api/_") else None
        if path.startswith("/api/_") and not u:
            h.err("يرجى تسجيل الدخول", 401)
        elif path == "/api/_pwdone":
            with S.db() as con:
                con.execute("UPDATE users SET must_change=0 WHERE id=?", (u["id"],)); S.audit(con, u["username"], "تغيير كلمة المرور")
            h.send_json({"ok": True})
        elif path == "/api/_login":
            with S.db() as con: S.audit(con, u["username"], "تسجيل دخول")
            h.send_json({"user": S.user_public(u)})
        elif path == "/api/_logout":
            with S.db() as con: S.audit(con, u["username"], "تسجيل خروج")
            h.send_json({"ok": True})
        elif path.startswith("/api/_arch/"):
            _arch(h, u, path, method)
        elif method == "GET":
            h.do_GET()
        else:
            h.mutate(method)
    finally:
        sys.stdout = so
    data = h.wfile.getvalue()
    ct = dict(st["hdr"]).get("Content-Type", "application/json")
    if ct.startswith("application/json") or ct.startswith("text/"):
        return json.dumps({"status": st["code"], "type": ct, "body": data.decode("utf-8", "replace")}, ensure_ascii=False)
    cd = dict(st["hdr"]).get("Content-Disposition", "")
    return json.dumps({"status": st["code"], "type": ct, "b64": base64.b64encode(data).decode(), "disp": cd})


def _arch(h, u, path, method):
    """الأرشيف: ملفاته محفوظة في Firestore، وهنا التحقق من الصلاحية وسجل التدقيق فقط."""
    if not S.arch_ok(u): return h.err("ليست لديك صلاحية الأرشيف", 403)
    parts = path.split("/")    # /api/_arch/<open|dl|drop>/<id>
    act, rid = parts[3], parts[4]
    with S.db() as con:
        r = con.execute("SELECT data FROM records WHERE coll='archive' AND id=?", (rid,)).fetchone()
        if not r: return h.err("الملف غير موجود", 404)
        a = json.loads(r["data"])
        if act == "drop":   # فشل رفع الملف: يُحذف سجله
            con.execute("DELETE FROM records WHERE coll='archive' AND id=?", (rid,))
        else:
            S.audit(con, u["username"], "تنزيل من الأرشيف" if act == "dl" else "فتح من الأرشيف", f"{a.get('title') or a.get('orig')} ({a.get('kind')})")
    h.send_json({**a, "mime": S.ARCH_MIME.get(a.get("ext", ""), "application/octet-stream")})


def arch_take(rel):
    """يقرأ ملف أرشيف كتبه الخادم في نظام الملفات المحلي ثم يحذفه (يُرفع إلى Firestore)."""
    fp = S.arch_path(rel or "")
    if not fp or not os.path.isfile(fp): return None
    with open(fp, "rb") as f: b = f.read()
    os.remove(fp)
    return b


def user_by_username(un):
    with S.db() as con:
        r = con.execute("select id,username,name,role,emp_id,active from users where lower(username)=lower(?)", (un,)).fetchone()
    return json.dumps(dict(r), ensure_ascii=False) if r else ""


def users_all():
    with S.db() as con:
        return json.dumps([dict(r) for r in con.execute("select id,username,name,role,emp_id,active,must_change from users")], ensure_ascii=False)


def set_must(uid, v):
    with S.db() as con: con.execute("update users set must_change=? where id=?", (1 if v else 0, uid))


def strip_secrets():
    """كلمات المرور القديمة (المشفّرة) لا تُنقل إلى الإنترنت."""
    with S.db() as con: con.execute("update users set salt=NULL, hash=NULL where salt is not null or hash is not null")


def export_db():
    _c().execute("delete from _chg")
    with open(DB_PATH, "rb") as f: return f.read()


# ------------------------------------------------------------ نشر بيانات الموظفين (الخدمة الذاتية)
def self_users():
    """حسابات الخدمة الذاتية (موظف / مسؤول وحدة) التي تُنشر بياناتها لكلٍّ منها على حدة."""
    with S.db() as con:
        return json.dumps([r["id"] for r in con.execute("select id from users where active=1 and role in ('employee','head')")])


def self_view(uid):
    """ما يراه الموظف بالضبط (نفس /api/me و /api/data في الخادم الأصلي)."""
    me = json.loads(call("GET", "/api/me", "", uid))
    me = json.loads(me["body"]).get("user")
    if not me: return ""
    d = json.loads(call("GET", "/api/data", "", uid))
    if d["status"] != 200: return ""
    return json.dumps({"me": me, "data": json.loads(d["body"])}, ensure_ascii=False)


def backup_bytes():
    """نسخة احتياطية نظيفة من قاعدة البيانات (بلا محفّزات المزامنة) تصلح للنظام المحلي أيضًا."""
    tmp = "/tmp/hr-backup.db"
    if os.path.exists(tmp): os.remove(tmp)
    src = sqlite3.connect(DB_PATH); out = sqlite3.connect(tmp)
    src.backup(out); src.close()
    for (n,) in out.execute("select name from sqlite_master where type='trigger' and name like '\\_hr\\_%' escape '\\'").fetchall():
        out.execute(f"drop trigger if exists {n}")
    out.execute("drop table if exists _chg"); out.commit(); out.execute("vacuum"); out.close()
    with open(tmp, "rb") as f: b = f.read()
    os.remove(tmp)
    return b


# ------------------------------------------------------------ الربط مع نظام إدارة المرضى (نسخة الإنترنت)
# بدل أن يسحب نظام المرضى البيانات من خادم دوامي بمفتاح المزامنة، يكتب جهاز الموارد البشرية المناوب
# اللقطة نفسها (sync_export) في Firestore، ويقرأ منها إشعارات «عودة» المعالجين من الخروج الزمني.
def sync_export_json():
    return json.dumps(S.sync_export(), ensure_ascii=False)


def sync_ack(payload):
    """مثل /api/sync/ack في الخادم: يحفظ إشعارات العودة الواردة من نظام المرضى (الجديدة فقط)."""
    rets = json.loads(payload or "[]")
    c = _c(); n = 0
    c.execute("begin immediate")
    try:
        for r in rets[:200]:
            lid = str((r or {}).get("leaveId") or "")
            if not lid or not c.execute("SELECT 1 FROM records WHERE coll='leaves' AND id=?", (lid,)).fetchone(): continue
            at, by = str(r.get("at") or "")[:19], str(r.get("by") or "")[:80]
            old = c.execute("SELECT data FROM records WHERE coll='syncret' AND id=?", (lid,)).fetchone()
            if old:
                o = json.loads(old[0])
                if o.get("at") == at and o.get("by") == by: continue
            it = {"id": lid, "leaveId": lid, "at": at, "by": by, "recvAt": S.now()}
            c.execute("INSERT OR REPLACE INTO records VALUES(?,?,?,?,?)", ("syncret", lid, None, json.dumps(it, ensure_ascii=False), S.now()))
            n += 1
        c.execute("commit")
    except Exception:
        c.execute("rollback"); raise
    return n


def leave_reminders():
    """تذكيرات انتهاء الإجازات (قبل يوم). يشغّلها الجهاز المناوب دوريًا؛ لا تكرار لأن معرّف الإشعار ثابت."""
    with S.db() as con:
        n = S.leave_end_reminders(con)
        try:
            n += S.due_reminders(con)
        except Exception as ex:
            print("reminders:", ex)
        try:
            n += S.weekly_digest(con)
        except Exception as ex:
            print("digest:", ex)
        return n

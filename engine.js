// محرّك النظام: يشغّل كود الخادم الأصلي (server.py) داخل المتصفح عبر Pyodide،
// ويزامن قاعدة البيانات بين كل الأجهزة عبر Firestore كسجل تغييرات مرتَّب.
import * as F from "./vendor/firebase.js";
import CFG from "./config.js";

const DOMAIN = "staff.rehab-center.example.com";       // بريد داخلي وهمي لحسابات Firebase (لا تُرسل له رسائل)
const DBF = "/data/rehab.db";
const CHUNK = 700 * 1024;                                // حجم قطعة اللقطة/السجل داخل مستند Firestore
const SNAP_EVERY = 300;                                  // لقطة جديدة كل 300 تغيير
const isEmu = !!CFG.emulator;

export const app = F.initializeApp(CFG.firebase);
export const auth = F.initializeAuth(app, { persistence: [F.indexedDBLocalPersistence, F.browserLocalPersistence] });
export const db = F.initializeFirestore(app, {});
if (isEmu) { F.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true }); F.connectFirestoreEmulator(db, "127.0.0.1", 8085); }
const metaRef = F.doc(db, "meta", "state");
const KEY = "rcdb:" + CFG.firebase.projectId;

// ------------------------------------------------------------ IndexedDB صغير
const idb = (() => {
  let p = null;
  const open = () => p ||= new Promise((res, rej) => { const r = indexedDB.open("rc", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const tx = async (mode, fn) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction("kv", mode); const q = fn(t.objectStore("kv")); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
  return { get: k => tx("readonly", s => s.get(k)), put: (k, v) => tx("readwrite", s => s.put(v, k)), del: k => tx("readwrite", s => s.delete(k)) };
})();

// ------------------------------------------------------------ أدوات
export const gz = async (u8, mode) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(mode === "c" ? new CompressionStream("gzip") : new DecompressionStream("gzip"))).arrayBuffer());
const concat = parts => { const n = parts.reduce((a, b) => a + b.length, 0), o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; };
class Conflict extends Error {}
let chain = Promise.resolve();
const locked = fn => { const r = chain.then(fn, fn); chain = r.catch(() => {}); return r; };
const listeners = new Set();
export const onChange = f => listeners.add(f);
const kick = () => listeners.forEach(f => { try { f() } catch (e) {} });
export const emailOf = (un, tag) => `${un.toLowerCase()}${tag ? "." + tag : ""}@${DOMAIN}`;
const status = (t) => { const e = document.getElementById("rc-boot-msg"); if (e) e.textContent = t; };

// ------------------------------------------------------------ Pyodide
let py = null, B = null, SRC = null;
async function loadPy() {
  if (B) return;
  status("تحميل محرّك النظام…");
  const { loadPyodide } = await import("./pyodide/pyodide.mjs");
  py = await loadPyodide({ indexURL: new URL("./pyodide/", import.meta.url).href, stdout: () => {}, stderr: () => {} });
  const [bridge, server] = await Promise.all(["py/bridge.py", "py/server.py"].map(u => fetch(u, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(u); return r.text(); })));
  SRC = server;
  py.FS.mkdirTree("/app"); py.FS.mkdirTree("/data");
  py.FS.writeFile("/app/bridge.py", bridge);
  py.runPython("import sys; sys.path.insert(0, '/app')");
  B = py.pyimport("bridge");
}

// ------------------------------------------------------------ الحالة
let V = -1, UID = null, ME = null, unsub = null, persistT = null, META = null;
export const authReady = () => new Promise(r => { const s = F.onAuthStateChanged(auth, u => { s(); r(u) }) });
export const state = () => ({ v: V, uid: UID, member: ME });

async function readMeta() { const s = await F.getDoc(metaRef); return s.exists() ? s.data() : null; }

async function downloadSnap(meta) {
  status("تنزيل قاعدة البيانات لأول مرة…");
  const s = meta.snap, parts = [];
  for (let i = 0; i < s.n; i++) {
    const d = await F.getDoc(F.doc(db, "snap", `${s.id}_${i}`));
    if (!d.exists()) throw new Error("لقطة قاعدة البيانات ناقصة؛ أعد المحاولة بعد قليل.");
    parts.push(d.data().b.toUint8Array());
  }
  return gz(concat(parts), "d");
}

function persistSoon() { clearTimeout(persistT); persistT = setTimeout(() => locked(persistNow), 1500); }
async function persistNow() {
  if (!B || V < 0) return;
  const bytes = py.FS.readFile(DBF);
  await idb.put(KEY, { v: V, bytes, at: Date.now() });
}

const APPLIED = new Set();
function applyLog(d) {
  B.apply(d.d);
  V = d.v;
  if (d.cid) { APPLIED.add(d.cid); if (APPLIED.size > 200) APPLIED.delete(APPLIED.values().next().value); }
}

async function catchUp() {
  let more = true, n = 0;
  while (more) {
    const q = F.query(F.collection(db, "log"), F.where("v", ">", V), F.orderBy("v"), F.limit(300));
    const s = await F.getDocs(q);
    for (const x of s.docs) {
      const d = x.data();
      if (d.v !== V + 1) throw new Error("gap");
      applyLog(d); n++;
    }
    more = s.size === 300;
  }
  if (n) { B.refresh(); persistSoon(); }
  return n;
}

function listen() {
  if (unsub) unsub();
  const q = F.query(F.collection(db, "log"), F.where("v", ">", V), F.orderBy("v"));
  unsub = F.onSnapshot(q, s => {
    const docs = s.docChanges().filter(c => c.type === "added").map(c => c.doc.data()).sort((a, b) => a.v - b.v);
    if (!docs.length || docs[docs.length - 1].v <= V) return;
    locked(async () => {
      let n = 0;
      try {
        for (const d of docs) { if (d.v <= V) continue; if (d.v !== V + 1) { n += await catchUp(); break; } applyLog(d); n++; }
      } catch (e) { if (String(e.message) === "gap") return fullReload(); throw e; }
      if (n) { B.refresh(); persistSoon(); kick(); }
    });
  }, e => console.warn("listen", e));
}

async function fullReload() {
  await idb.del(KEY); location.reload();
}

// تحميل قاعدة البيانات المحلية ثم اللحاق بآخر التغييرات
async function openDb() {
  await loadPy();
  META = await readMeta();
  if (!META) throw new Error("النظام غير مُعدّ بعد.");
  let rec = await idb.get(KEY);
  if (rec && rec.v < (META.floor || 0)) rec = null;     // نسختنا أقدم من السجل المحفوظ: نبدأ من اللقطة
  let bytes, v;
  if (rec) { bytes = rec.bytes; v = rec.v; } else { bytes = await downloadSnap(META); v = META.snap.v; }
  py.FS.writeFile(DBF, bytes);
  V = v;
  status("تجهيز النظام…");
  B.boot(SRC);
  if (B.changes()) B.undo();                              // ترقيات المخطط تُعاد بعد اللحاق
  status("مزامنة آخر التغييرات…");
  try { await catchUp(); } catch (e) { if (String(e.message) === "gap") { await idb.del(KEY); return openDb(); } throw e; }
  B.reinit();
  await commit("init").catch(() => B.undo());
  await persistNow();
  listen();
}

function splitChanges(ch) {
  if (ch.length < CHUNK) return [ch];
  const d = JSON.parse(ch), out = []; let cur = [], size = 0;
  for (const op of d.ops) {
    const n = JSON.stringify(op).length * 3;
    if (cur.length && size + n > CHUNK) { out.push(JSON.stringify({ cols: d.cols, ops: cur })); cur = []; size = 0; }
    cur.push(op); size += n;
  }
  if (cur.length) out.push(JSON.stringify({ cols: d.cols, ops: cur }));
  return out;
}

// إرسال التغييرات المحلية كمدخل جديد في السجل (ذرّيًا: يفشل إن سبقنا جهاز آخر)
let lastCid = null;
async function commit(by) {
  const ch = B.changes();
  if (!ch) return false;
  const cid = lastCid = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const parts = splitChanges(ch);
  try {
    await F.runTransaction(db, async tx => {
      const m = await tx.get(metaRef);
      if (!m.exists() || m.data().v !== V) throw new Conflict();
      parts.forEach((p, i) => tx.set(F.doc(db, "log", String(V + 1 + i)), { v: V + 1 + i, d: p, by: UID || by || "", au: auth.currentUser ? auth.currentUser.uid : "", cid, at: F.serverTimestamp() }));
      tx.update(metaRef, { v: V + parts.length });
    });
  } catch (e) {
    B.undo();
    if (e instanceof Conflict) throw e;
    // سبقنا جهاز آخر بالرقم نفسه (يظهر كرفض صلاحية لأن مدخلات السجل لا تُعدَّل)
    if (String(e.code).includes("permission") || String(e.code).includes("aborted")) {
      const m = await readMeta().catch(() => null);
      if (m && m.v !== V) throw new Conflict();
    }
    const er = new Error(navigator.onLine === false ? "لا يوجد اتصال بالإنترنت؛ لم يُحفظ التغيير. أعد المحاولة عند عودة الاتصال." : "تعذّر حفظ التغيير على الخادم؛ أعد المحاولة. (" + (e.code || e.message) + ")");
    er.status = 503; throw er;
  }
  V += parts.length; B.clear(); persistSoon();
  return true;
}

// تنفيذ عملية بايثون محليًا ثم مزامنة تغييراتها (يُعاد تنفيذها إن سبقنا جهاز آخر)
export function run(fn) {
  return locked(async () => {
    if (!B || V < 0) { const e = new Error("النظام لم يكتمل تحميله بعد."); e.status = 503; throw e; }
    for (let i = 0; i < 5; i++) {
      const r = fn(B);
      try {
        const changed = await commit();
        if (changed) setTimeout(kick, 0);
        return r;
      } catch (e) {
        if (!(e instanceof Conflict)) throw e;
        try { await catchUp(); } catch (g) { if (String(g.message) === "gap") { fullReload(); } throw g; }
        setTimeout(kick, 0);
        if (lastCid && APPLIED.has(lastCid)) { B.refresh(); return r; }   // كان الحفظ قد تم فعلًا ووصل عبر السجل
      }
    }
    const e = new Error("ازدحام في الحفظ؛ أعد المحاولة."); e.status = 409; throw e;
  });
}

// تنفيذ طلب API محليًا ثم مزامنته
export function request(method, path, body) {
  return run(B => JSON.parse(B.call(method, path, body === undefined ? "" : JSON.stringify(body), UID || "")));
}

// المهام المجدولة للخادم الأصلي: تعمل على الأجهزة المفتوحة (تتزامن تلقائيًا فلا تتكرر)
function jobs() {
  const run = name => locked(async () => {
    if (!B || V < 0 || document.hidden) return;
    for (let i = 0; i < 3; i++) {
      B.job(name);
      try { if (await commit("job")) setTimeout(kick, 0); return; }
      catch (e) { if (!(e instanceof Conflict)) return; await catchUp().catch(() => {}); }
    }
  }).catch(() => {});
  setTimeout(() => run("slow"), 20000);
  setInterval(() => run("fast"), 60000);
  setInterval(() => run("slow"), 5 * 60000);
  setInterval(() => maybeSnapshot().catch(e => console.warn("snap", e)), 30 * 60000);
  setTimeout(() => maybeSnapshot().catch(e => console.warn("snap", e)), 60000);
}

// لقطة كاملة لقاعدة البيانات (يأخذها المدير) لتسريع دخول الأجهزة الجديدة وتقليل القراءات
async function uploadSnap(bytes, v) {
  const z = await gz(bytes, "c"), id = String(v) + "-" + Math.random().toString(36).slice(2, 8), n = Math.ceil(z.length / CHUNK) || 1;
  for (let i = 0; i < n; i++) await F.setDoc(F.doc(db, "snap", `${id}_${i}`), { b: F.Bytes.fromUint8Array(z.slice(i * CHUNK, (i + 1) * CHUNK)), v });
  return { v, id, n };
}
export async function maybeSnapshot(force) {
  if (!ME) return;
  const m = await readMeta();
  if (!m || (!force && V - m.snap.v < SNAP_EVERY)) return;
  const snap = await locked(async () => { await persistNow(); return uploadSnap(py.FS.readFile(DBF), V); });
  const ok = await F.runTransaction(db, async tx => {
    const cur = (await tx.get(metaRef)).data();
    if (cur.snap.id !== m.snap.id || cur.snap.v >= snap.v) return false;   // سبقنا جهاز آخر بلقطة
    tx.update(metaRef, { snap, floor: m.snap.v }); return true;
  });
  if (!ok) { const b0 = F.writeBatch(db); for (let i = 0; i < snap.n; i++) b0.delete(F.doc(db, "snap", `${snap.id}_${i}`)); await b0.commit().catch(() => {}); return; }
  // تنظيف: اللقطة القديمة والسجل الأقدم منها
  const old = m.snap, b = F.writeBatch(db);
  for (let i = 0; i < old.n; i++) b.delete(F.doc(db, "snap", `${old.id}_${i}`));
  await b.commit().catch(() => {});
  const lo = await F.getDocs(F.query(F.collection(db, "log"), F.where("v", "<=", m.snap.v), F.orderBy("v"), F.limit(450)));
  if (lo.size) { const b2 = F.writeBatch(db); lo.docs.forEach(d => b2.delete(d.ref)); await b2.commit().catch(() => {}); }
}

// ------------------------------------------------------------ الدخول
export async function signIn(username, password) {
  const un = String(username || "").trim().toLowerCase();
  const l = await F.getDoc(F.doc(db, "logins", un));
  if (!l.exists()) { const e = new Error("اسم المستخدم أو كلمة المرور غير صحيحة."); throw e; }
  try { await F.signInWithEmailAndPassword(auth, l.data().email, String(password || "")); }
  catch (e) {
    const c = e.code || "";
    throw new Error(c.includes("too-many") ? "محاولات كثيرة. حاول بعد قليل." : c.includes("network") ? "لا يوجد اتصال بالإنترنت." : "اسم المستخدم أو كلمة المرور غير صحيحة.");
  }
}

export async function memberOf(user) {
  const s = await F.getDoc(F.doc(db, "members", user.uid));
  return s.exists() ? s.data() : null;
}

// يُستدعى بعد التأكد من الحساب: يحمّل البيانات ويبدأ المزامنة
export async function start(member) {
  ME = member; UID = member.uid;
  await openDb();
  jobs();
  document.addEventListener("visibilitychange", () => { if (document.hidden) locked(persistNow); });
}

export async function signOutAll() {
  // عند الخروج تُحذف نسخة البيانات من الهاتف (خصوصية المرضى)؛ تُنزَّل من جديد عند الدخول التالي
  if (unsub) unsub();
  try { await locked(async () => { V = -1; await idb.del(KEY); }); } catch (e) {}
  await F.signOut(auth);
}

// ------------------------------------------------------------ الإعداد لأول مرة
export async function setupNeeded() { return !(await F.getDoc(F.doc(db, "logins", "admin"))).exists(); }

export async function bootstrap(password, dbFile, onMsg) {
  onMsg = onMsg || status;
  if (!auth.currentUser) {
    onMsg("إنشاء حساب المدير…");
    const email = emailOf("admin", Math.random().toString(36).slice(2, 8));
    await F.createUserWithEmailAndPassword(auth, email, password);
    await F.setDoc(F.doc(db, "logins", "admin"), { email });
  }
  const au = auth.currentUser;
  await loadPy();
  onMsg("تجهيز قاعدة البيانات…");
  if (dbFile) py.FS.writeFile(DBF, new Uint8Array(await dbFile.arrayBuffer()));
  B.boot(SRC);
  const admin = JSON.parse(B.user_by_username("admin"));
  B.set_must(admin.id, false);
  B.clear();
  await F.setDoc(F.doc(db, "members", au.uid), { uid: admin.id, role: "مدير", lvl: "نظام", username: "admin", active: true, at: Date.now() });
  onMsg("رفع قاعدة البيانات…");
  const bytes = B.export_db();
  const snap = await uploadSnap(bytes.toJs ? bytes.toJs() : bytes, 0);
  await F.setDoc(metaRef, { v: 0, floor: 0, snap, owner: au.uid, created: F.serverTimestamp() });
  await idb.del(KEY);
}

// ------------------------------------------------------------ حسابات الموظفين في Firebase
let second = null;
async function newAuthAccount(un, pw) {
  second ||= F.initializeApp(CFG.firebase, "second");
  const a2 = F.initializeAuth(second, { persistence: F.inMemoryPersistence });
  if (isEmu && !a2.emulatorConfig) F.connectAuthEmulator(a2, "http://127.0.0.1:9099", { disableWarnings: true });
  const email = emailOf(un, Math.random().toString(36).slice(2, 8));
  const cr = await F.createUserWithEmailAndPassword(a2, email, pw);
  await F.signOut(a2);
  return { email, auid: cr.user.uid };
}
const roleOf = label => ({ "مدير النظام": ["مدير", "نظام"], "مدير المركز": ["مدير", "مركز"], "مدير": ["مدير", ""] })[label] || [label, ""];

async function membersOfUid(uid) {
  const s = await F.getDocs(F.query(F.collection(db, "members"), F.where("uid", "==", uid)));
  return s.docs;
}

export async function linkLogin(user, password) {
  // ينشئ حساب دخول جديدًا (إضافة مستخدم أو إعادة تعيين كلمة مروره) ويعطّل حساباته السابقة
  const { email, auid } = await newAuthAccount(user.username, password);
  for (const d of await membersOfUid(user.id)) await F.updateDoc(d.ref, { active: false });
  await F.setDoc(F.doc(db, "members", auid), { uid: user.id, role: user.role, lvl: user.lvl || "", username: user.username, active: !!user.active, at: Date.now() });
  await F.setDoc(F.doc(db, "logins", user.username.toLowerCase()), { email });
}

export async function syncMember(user) {
  // تحديث الدور/التفعيل في حسابات الدخول بعد تعديل المستخدم في النظام
  const ds = await membersOfUid(user.id);
  const live = ds.filter(d => d.data().active || d.data().on !== false);
  const last = ds.sort((a, b) => (b.data().at || 0) - (a.data().at || 0))[0];
  for (const d of ds) {
    const want = { role: user.role, lvl: user.lvl || "" };
    if (d === last) want.active = !!user.active; else if (d.data().active) want.active = false;
    await F.updateDoc(d.ref, want);
  }
  return live.length;
}

export async function unlinkLogin(user) {
  for (const d of await membersOfUid(user.id)) await F.updateDoc(d.ref, { active: false });
  await F.deleteDoc(F.doc(db, "logins", user.username.toLowerCase())).catch(() => {});
}

export const users = () => JSON.parse(B.users_all());
export { roleOf };

export async function changePassword(oldPw, newPw) {
  const u = auth.currentUser;
  if (!u) throw new Error("يلزم تسجيل الدخول.");
  try { await F.reauthenticateWithCredential(u, F.EmailAuthProvider.credential(u.email, oldPw)); }
  catch (e) { const er = new Error("كلمة المرور الحالية غير صحيحة."); er.status = 403; throw er; }
  await F.updatePassword(u, newPw);
}

export async function downloadDb() {
  return locked(async () => { await persistNow(); return py.FS.readFile(DBF); });
}

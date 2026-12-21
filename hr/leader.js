// «الجهاز المناوب»: أحد أجهزة الموارد البشرية المفتوحة (يُختار تلقائيًا) ينشر لكل موظف بياناته فقط،
// ويعالج طلبات الموظفين (طلب إجازة، سحبه، الإجابة عن استفسار البصمة) بنفس منطق الخادم الأصلي وصلاحياته.
import * as F from "../vendor/firebase.js";
import * as E from "./engine.js";

const db = E.db, C = E.C;
const leaseRef = F.doc(db, C("meta"), "lease");
const LEASE = 150000, ACTIVE = 60 * 60000;
let leader = false, unsubs = [], timers = [], pubT = null, started = false;
const lastH = new Map(), seen = new Map(), busy = new Set(), memCache = new Map();

async function sha(s) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(h).slice(0, 12), b => b.toString(16).padStart(2, "0")).join("");
}

async function tryLease() {
  const me = E.auth.currentUser && E.auth.currentUser.uid;
  if (!me || document.hidden) return setLeader(false);
  try {
    const ok = await F.runTransaction(db, async tx => {
      const s = await tx.get(leaseRef), d = s.exists() ? s.data() : null, now = Date.now();
      if (!d || d.by === me || d.until < now) { tx.set(leaseRef, { by: me, until: now + LEASE }); return true; }
      return false;
    });
    setLeader(ok);
  } catch (e) { setLeader(false); }
}

async function setLeader(on) {
  if (on === leader) return;
  leader = on;
  if (!on) { unsubs.forEach(u => u()); unsubs = []; timers.forEach(clearInterval); timers = []; return; }
  // من كان يتابع بياناته مؤخرًا يستمر تحديثه بعد تغيّر الجهاز المناوب
  try {
    const q = await F.getDocs(F.query(F.collection(db, C("pub")), F.where("seen", ">", Date.now() - ACTIVE)));
    q.docs.forEach(d => { seen.set(d.id, d.data().seen); lastH.set(d.id, d.data().h); });
  } catch (e) { console.warn("pub list", e); }
  unsubs.push(F.onSnapshot(F.collection(db, C("inbox")), s => s.docs.forEach(d => {
    const x = d.data();
    if (!x.res && !x.claim && !busy.has(d.id)) { busy.add(d.id); handle(d.ref).finally(() => busy.delete(d.id)); }
  }), e => console.warn("inbox", e)));
  timers.push(setInterval(cleanup, 5 * 60000));
  publishAll();
}

// نشر بيانات موظف واحد (فقط إن تغيّرت)
async function pub(uid, force) {
  const v = await E.read(B => B.self_view(uid));
  if (!v) { await dropPub(uid); return; }
  const h = await sha(v);
  if (!force && lastH.get(uid) === h) return;
  const z = await E.gz(new TextEncoder().encode(v), "c");
  await F.setDoc(F.doc(db, C("pub"), uid), { z: F.Bytes.fromUint8Array(z), h, at: Date.now(), seen: seen.get(uid) || 0 });
  lastH.set(uid, h);
}
export async function dropPub(uid) {
  lastH.delete(uid); seen.delete(uid);
  await F.deleteDoc(F.doc(db, C("pub"), uid)).catch(() => { });
}

async function publishAll() {
  if (!leader) return;
  const now = Date.now();
  for (const [uid, t] of [...seen]) {
    if (now - t > ACTIVE) { seen.delete(uid); continue; }
    await pub(uid).catch(e => console.warn("pub", e));
  }
}

async function memberOf(auid) {
  const c = memCache.get(auid);
  if (c && Date.now() - c.t < 60000) return c.m;
  const s = await F.getDoc(F.doc(db, C("members"), auid));
  const m = s.exists() ? s.data() : null;
  memCache.set(auid, { m, t: Date.now() });
  return m;
}

const SELF_OK = p => p.startsWith("/api/c/") || p.startsWith("/api/bulk/") || ["/api/_pwdone", "/api/_logout", "/api/leave/sup"].includes(p);
async function handle(ref) {
  // حجز الطلب أولًا (حتى لا يعالجه جهازان، ولا يسحبه الموظف أثناء التنفيذ)
  let x = null;
  try {
    x = await F.runTransaction(db, async tx => {
      const s = await tx.get(ref);
      if (!s.exists() || s.data().res || s.data().claim) return null;
      tx.update(ref, { claim: E.auth.currentUser.uid }); return s.data();
    });
  } catch (e) { return; }
  if (!x) return;
  let res;
  try {
    const m = await memberOf(x.by);
    if (!m || !m.active || E.FULL.includes(m.role)) res = { status: 403, error: "هذا الحساب غير فعّال." };
    else {
      const uid = m.uid;
      let body = {}; try { body = JSON.parse(x.b || "{}"); } catch (e) { }
      if (x.p === "/api/_hello") {
        seen.set(uid, Date.now());
        if (body.fresh) await E.request("POST", "/api/_login", {}, uid).catch(() => { });
        await pub(uid, true);
        res = { status: 200, body: "{}" };
      } else if (!SELF_OK(String(x.p || "")) || !["POST", "PUT", "DELETE"].includes(x.m)) res = { status: 403, body: JSON.stringify({ error: "غير مسموح" }) };
      else {
        const r = await E.request(x.m, x.p, body, uid);
        seen.set(uid, Date.now());
        await pub(uid).catch(e => console.warn("pub", e));
        res = { status: r.status, body: r.body || "" };
      }
    }
  } catch (e) { console.warn("inbox", e); res = { status: e.status || 500, body: JSON.stringify({ error: e.status ? e.message : "تعذّر تنفيذ الطلب، أعد المحاولة." }) }; }
  await F.updateDoc(ref, { res, done: Date.now() }).catch(() => { });
}

async function cleanup() {
  if (!leader) return;
  const now = Date.now();
  const ib = await F.getDocs(F.collection(db, C("inbox"))).catch(() => null);
  if (ib) for (const d of ib.docs) { const x = d.data(); if ((x.done && now - x.done > 120000) || now - (x.at || 0) > 3600000) await F.deleteDoc(d.ref).catch(() => { }); }
}

export function start() {
  if (started) return; started = true;
  E.onChange(() => { if (leader) { clearTimeout(pubT); pubT = setTimeout(publishAll, 2500); } });
  tryLease();
  setInterval(tryLease, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tryLease(); });
}

export const isLeader = () => leader;

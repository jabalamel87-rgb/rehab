// «الجهاز المناوب»: أحد أجهزة الموظفين المفتوحة (يُختار تلقائيًا) ينشر بيانات شاشة العرض وبوابة المريض،
// ويعالج طلبات المرضى (الدخول، الحضور الذاتي، التقييم) بنفس منطق الخادم الأصلي.
import * as F from "./vendor/firebase.js";
import * as E from "./engine.js";

const db = E.db;
const leaseRef = F.doc(db, "meta", "lease"), cinRef = F.doc(db, "meta", "cin");
const LEASE = 150000, CIN_EVERY = 10 * 60000, SESS_MIN = 30;
const rand = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 56]).join("");
let leader = false, unsubs = [], timers = [], dispKey = null, lastDisp = "", cin = null, pubT = null;
const sess = new Map(), lastP = new Map(), busy = new Set();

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

function setLeader(on) {
  if (on === leader) return;
  leader = on;
  if (!on) { unsubs.forEach(u => u()); unsubs = []; timers.forEach(clearInterval); timers = []; return; }
  unsubs.push(F.onSnapshot(cinRef, s => { cin = s.exists() ? s.data() : null; }));
  unsubs.push(F.onSnapshot(F.collection(db, "psess"), s => { sess.clear(); s.docs.forEach(d => sess.set(d.id, d.data())); }));
  unsubs.push(F.onSnapshot(F.collection(db, "inbox"), s => s.docs.forEach(d => { const x = d.data(); if (!x.res && !busy.has(d.id)) { busy.add(d.id); handle(d.ref, x).finally(() => busy.delete(d.id)); } })));
  timers.push(setInterval(publish, 20000), setInterval(rotateCin, 60000), setInterval(cleanup, 5 * 60000));
  rotateCin().then(publish);
}

async function rotateCin() {
  if (!leader) return;
  const now = Date.now();
  if (cin && now - cin.at < CIN_EVERY) return;
  const cur = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
  cin = { cur, prev: cin ? cin.cur : "", at: now };
  await F.setDoc(cinRef, cin).catch(() => {});
}

async function publish() {
  if (!leader) return;
  try {
    const r = JSON.parse(await E.run(B => B.display_pub()));
    r.data.cin = cin ? cin.cur : "";
    const { time, ...cmp } = r.data, s = JSON.stringify(cmp);
    if (r.key !== dispKey || s !== lastDisp) {
      await F.setDoc(F.doc(db, "pub", "d_" + r.key), { d: JSON.stringify(r.data), at: Date.now() });
      if (dispKey && dispKey !== r.key) F.deleteDoc(F.doc(db, "pub", "d_" + dispKey)).catch(() => {});
      dispKey = r.key; lastDisp = s;
    }
  } catch (e) { console.warn("display", e); }
  for (const tok of [...sess.keys()]) await pubPortal(tok).catch(e => console.warn("portal", e));
}

async function pubPortal(tok, force) {
  const s = sess.get(tok);
  if (!s) return;
  if (s.exp < Date.now()) { await endSess(tok); return; }
  const d = await E.run(B => B.portal_data(s.pid));
  if (force || lastP.get(tok) !== d) {
    await F.setDoc(F.doc(db, "pub", "p_" + tok), { d, exp: s.exp, at: Date.now() });
    lastP.set(tok, d);
  }
}

async function endSess(tok) {
  sess.delete(tok); lastP.delete(tok);
  await F.deleteDoc(F.doc(db, "psess", tok)).catch(() => {});
  await F.deleteDoc(F.doc(db, "pub", "p_" + tok)).catch(() => {});
}

const ACTS = { checkin: "/api/portal/checkin", rate: "/api/portal/rate", devconfirm: "/api/portal/devconfirm" };
async function handle(ref, d) {
  let res;
  try {
    if (d.t === "login") {
      const r = JSON.parse(await E.run(B => B.portal_login(String(d.phone || "").slice(0, 30), String(d.key || "").slice(0, 120))));
      if (r.status === 200) {
        const tok = rand(28), exp = Date.now() + SESS_MIN * 60000;
        await F.setDoc(F.doc(db, "psess", tok), { pid: r.pid, exp });
        sess.set(tok, { pid: r.pid, exp });
        await pubPortal(tok, true);
        res = { status: 200, tok, exp };
      } else res = { status: r.status, error: r.error };
    } else {
      let s = sess.get(d.tok);
      if (!s && d.tok) { const g = await F.getDoc(F.doc(db, "psess", String(d.tok))); if (g.exists()) { s = g.data(); sess.set(d.tok, s); } }
      if (!s || s.exp < Date.now()) res = { status: 401, error: "انتهت الجلسة. سجّل الدخول من جديد." };
      else if (d.t === "logout") { await endSess(d.tok); res = { status: 200 }; }
      else if (!ACTS[d.p]) res = { status: 404, error: "غير موجود" };
      else {
        const ok = d.p === "checkin" && cin && d.cin && (d.cin === cin.cur || d.cin === cin.prev);
        if (d.p === "checkin" && !ok) res = { status: 400, error: "لتسجيل حضورك امسح رمز QR المعروض الآن على شاشة المركز." };
        else {
          const r = JSON.parse(await E.run(B => B.portal_act(s.pid, ACTS[d.p], String(d.b || "{}").slice(0, 4000), !!ok)));
          let body = {}; try { body = JSON.parse(r.body || "{}"); } catch (e) { }
          res = r.status === 200 ? { status: 200 } : { status: r.status, error: body.error || "تعذر تنفيذ الطلب." };
          await pubPortal(d.tok, true);
        }
      }
    }
  } catch (e) { console.warn("inbox", e); res = { status: 500, error: "تعذر تنفيذ الطلب، أعد المحاولة." }; }
  await F.updateDoc(ref, { res, done: Date.now() }).catch(() => {});
}

async function cleanup() {
  if (!leader) return;
  const now = Date.now();
  const ib = await F.getDocs(F.collection(db, "inbox")).catch(() => null);
  if (ib) for (const d of ib.docs) { const x = d.data(); if ((x.done && now - x.done > 120000) || now - (x.at || 0) > 3600000) await F.deleteDoc(d.ref).catch(() => {}); }
  const pr = await F.getDocs(F.collection(db, "pair")).catch(() => null);
  if (pr) for (const d of pr.docs) if (now - (d.data().at || 0) > 20 * 60000) await F.deleteDoc(d.ref).catch(() => {});
  for (const [tok, s] of sess) if (s.exp < now) await endSess(tok);
}

export function start() {
  E.onChange(() => { if (leader) { clearTimeout(pubT); pubT = setTimeout(publish, 2500); } });
  tryLease();
  setInterval(tryLease, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tryLease(); });
}

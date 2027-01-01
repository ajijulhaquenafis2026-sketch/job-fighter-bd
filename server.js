// Job Fighter BD — free-hosting edition
// One Node server: serves the Bengali frontend + secure JSON API.
// Data: Postgres (Supabase/Neon free) via DATABASE_URL, or local data.json fallback for testing.
// Passwords/PINs are stored only as scrypt hashes; admin data never goes to student clients.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const BANK = require('./pool'); // enlarged subject pools (~300/subject): built-in + past-years + new, deduped (pool.js)
const PASTQ = require('./pastq');
const LIVE_SETS = require('./live-questions'); // prepared daily-live sets by date
const ICONS = require('./icons'); // PWA icons as base64 text (snapshot push is text-only)

const PORT = process.env.PORT || 3000;
const SECRET = process.env.APP_SECRET || 'dev-secret-change-me';
const PAY_NUMBER = process.env.PAY_NUMBER || '01760655353';
const PRICE = 100, DAYS = 30;
const DATA_FILE = path.join(__dirname, 'data.json');

let state = { admin: null, students: [], payments: [], examSets: [], results: [], mergedInto: {}, dailyLive: { enabled: true, premiumOnly: false }, push: { vapid: null, subscriptions: [], lastLiveReminderDate: null, lastSent: null } };
let pool = null;
let txClient = null; // request-scoped Postgres client holding the advisory lock
// Credential snapshot taken at load/reload time. save() uses it to guarantee a
// profile/payment/status/exam write can never wipe or alter a PIN/password
// hash: a hash may only change when credVersion was explicitly bumped
// (PIN reset, admin recovery, admin change-password).
let credSnapshot = null;
const mergedAwayIds = new Set(); // duplicate student ids merged into a primary

async function initDb() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false },
      max: 5, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000 });
    await pool.query(`CREATE TABLE IF NOT EXISTS jf_state (id int PRIMARY KEY, data jsonb NOT NULL)`);
    const r = await pool.query('SELECT data FROM jf_state WHERE id=1');
    if (r.rows[0]) state = Object.assign(state, r.rows[0].data);
    console.log('Database: Postgres (DATABASE_URL)');
  } else if (fs.existsSync(DATA_FILE)) {
    state = Object.assign(state, JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
    console.log('Database: local data.json (set DATABASE_URL for production)');
  }
  snapshotCredentials();
  if (mergeDuplicateStudents()) await save(); // self-heal duplicates, persist once
}
// Persistence: save() writes immediately and MUST be awaited before responding.
// (The old debounced/unawaited save could be lost when a serverless function
// froze after the response, e.g. an admin approval reverting to pending.)
async function save() {
  preserveCredentials(); // never let a non-credential write alter a hash/record
  if (pool) await (txClient || pool).query('INSERT INTO jf_state(id,data) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET data=$1', [JSON.stringify(state)]);
  else fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2));
  snapshotCredentials();
  mergedAwayIds.clear();
}
// Reload latest state from Neon before each API request so a warm serverless
// instance never serves/overwrites stale state (approval seen everywhere).
// Returns true when duplicate student records were merged (caller persists).
// A reload FAILURE must abort the request (see middleware): proceeding on
// stale in-memory state and then save()-ing the whole blob would wipe newer
// accounts/hashes written by another instance — a suspected cause of a
// correct PIN suddenly being rejected.
async function reloadState() {
  if (!pool) return false;
  const r = await (txClient || pool).query('SELECT data FROM jf_state WHERE id=1');
  if (r.rows[0]) state = Object.assign({ admin: null, students: [], payments: [], examSets: [], results: [], mergedInto: {}, dailyLive: { enabled: true, premiumOnly: false }, push: { vapid: null, subscriptions: [], lastLiveReminderDate: null, lastSent: null } }, r.rows[0].data);
  snapshotCredentials();
  return mergeDuplicateStudents();
}
function snapshotCredentials() {
  const clone = o => JSON.parse(JSON.stringify(o));
  credSnapshot = {
    admin: state.admin ? { passHash: state.admin.passHash, credVersion: state.admin.credVersion || 0 } : null,
    adminRecord: state.admin ? clone(state.admin) : null,
    students: {},
  };
  for (const s of state.students)
    credSnapshot.students[s.id] = { pinHash: s.pinHash, altPinHashes: clone(s.altPinHashes || []),
      credVersion: s.credVersion || 0, record: clone(s) };
}
function preserveCredentials() {
  if (!credSnapshot) return;
  if (credSnapshot.admin && !state.admin) state.admin = JSON.parse(JSON.stringify(credSnapshot.adminRecord));
  else if (credSnapshot.admin && state.admin && credSnapshot.admin.passHash &&
      state.admin.passHash !== credSnapshot.admin.passHash &&
      (state.admin.credVersion || 0) <= credSnapshot.admin.credVersion) {
    state.admin.passHash = credSnapshot.admin.passHash;
    state.admin.credVersion = credSnapshot.admin.credVersion;
  }
  for (const [sid, rec] of Object.entries(credSnapshot.students)) {
    if (mergedAwayIds.has(sid)) continue; // intentionally merged into primary
    const cur = state.students.find(s => s.id === sid);
    if (!cur) { state.students.push(JSON.parse(JSON.stringify(rec.record))); continue; }
    if (rec.pinHash && cur.pinHash !== rec.pinHash && (cur.credVersion || 0) <= rec.credVersion) {
      cur.pinHash = rec.pinHash;
      cur.altPinHashes = JSON.parse(JSON.stringify(rec.altPinHashes));
      cur.credVersion = rec.credVersion;
    }
  }
}

// ---------- helpers ----------
const id = () => crypto.randomBytes(8).toString('hex');
function hash(pw) { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + crypto.scryptSync(String(pw), s, 32).toString('hex'); }
function verify(pw, stored) {
  // scrypt hash format "saltHex:hashHex" (32-byte key). APP_SECRET plays no
  // part in hashing — it only signs session tokens — so changing it can
  // never invalidate a PIN/password, only existing sessions.
  if (!stored || typeof stored !== 'string' || !stored.includes(':')) return false;
  const [s, h] = stored.split(':');
  if (!s || !/^[0-9a-f]+$/i.test(h || '')) return false;
  const expected = Buffer.from(h, 'hex');
  const calc = crypto.scryptSync(String(pw ?? ''), s, 32);
  return expected.length === calc.length && crypto.timingSafeEqual(calc, expected);
}
// Timing-safe comparison for the admin setup/recovery key (env var only;
// the value is never logged, returned, or shipped to the client).
function secretEquals(given, expected) {
  if (!given || !expected) return false;
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}
const REMEMBER_DAYS = 30;
function token(payload, days = 7) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + days * 864e5 })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return body + '.' + sig;
}
// Remember-me: checked (default) = 30-day persistent session token saved in
// localStorage; unchecked = short 1-day token kept only in sessionStorage.
// The token is HMAC-signed + credVersion-checked server-side; no plaintext
// password is ever stored. Logout/password change revokes it client/server.
const sessionDays = req => (req.body && req.body.remember === false) ? 1 : REMEMBER_DAYS;
const sessionMeta = req => ({ remember: !(req.body && req.body.remember === false),
  expiresAt: new Date(Date.now() + sessionDays(req) * 864e5).toISOString() });
function auth(req, role) {
  try {
    const t = (req.headers.authorization || '').replace('Bearer ', '');
    const [body, sig] = t.split('.');
    if (!body || !sig || crypto.createHmac('sha256', SECRET).update(body).digest('base64url') !== sig) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (p.exp < Date.now() || (role && p.role !== role)) return null;
    return p;
  } catch { return null; }
}
// Phone/PIN normalization: users (and browser autofill) may enter +880…,
// 880…, spaces/dashes, or Bengali digits (০১৭…). All must match the stored
// canonical 01XXXXXXXXX number, otherwise sign-in fails with "নম্বর বা PIN ভুল"
// even though the number is right. PINs stay strings so leading zeros survive.
const bnDigits = s => String(s ?? '')
  .replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d))
  .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)); // Arabic-Indic digits too
function normPhone(p) {
  // Keep digits only (drops spaces, dashes, dots, parentheses, zero-width
  // marks, leading +), then strip the country code in every form people
  // actually type it: 8801…, 88001… (country + trunk zero), 008801…,
  // 0088001… — all must canonicalize to the same 01XXXXXXXXX, otherwise
  // the same person looks like two different numbers and duplicate
  // accounts survive the merge.
  let d = bnDigits(p).replace(/\D/g, '');
  if (d.startsWith('00880')) d = d.slice(2);
  if (/^8800?1[3-9]\d{8}$/.test(d)) d = '0' + d.replace(/^8800?/, '');
  return d;
}
const normPin = p => bnDigits(p).replace(/\s/g, '');
const phoneOk = p => /^01[3-9]\d{8}$/.test(normPhone(p));
const findStudentByPhone = phone => state.students.find(x => normPhone(x.phone) === normPhone(phone));
const findStudentsByPhone = phone => state.students.filter(x => normPhone(x.phone) === normPhone(phone));
// A merged account may carry alternate hashes from duplicate records; any of
// them is a PIN the owner legitimately set for this number, so all verify.
const verifyStudentPin = (s, pin) => [s.pinHash, ...(s.altPinHashes || [])].some(h => verify(pin, h));
function studentStatus(s) {
  if (s.status === 'active' && s.expiry && new Date(s.expiry) < new Date()) return 'expired';
  return s.status;
}
const FREE_EXAM_LIMIT = 3;
// Plan model: 'active' = Premium (paid, unlimited until expiry). Everyone
// else (free / pending premium request / expired / rejected) is on the free
// tier with exactly FREE_EXAM_LIMIT built-in exam attempts total, counted
// server-side at exam START so starting many exams cannot bypass the limit.
// freeUsed is never reset by payment, approval, expiry or profile edits.
function examAccess(s) {
  const premium = studentStatus(s) === 'active';
  const used = Math.max(0, Number(s.freeUsed) || 0);
  return { premium, plan: premium ? 'premium' : 'free', freeUsed: used,
    freeLimit: FREE_EXAM_LIMIT, freeRemaining: premium ? null : Math.max(0, FREE_EXAM_LIMIT - used) };
}
function pubStudent(s) {
  const access = examAccess(s);
  return { id: s.id, name: s.name, phone: phoneOk(s.phone) ? normPhone(s.phone) : s.phone, photo: s.photo || '', status: studentStatus(s),
    expiry: s.expiry || null, created: s.created,
    blocked: !!s.blocked, plan: access.plan, premium: access.premium, freeUsed: access.freeUsed,
    freeLimit: access.freeLimit, freeRemaining: access.freeRemaining };
}
// Self-healing merge of duplicate student records for the same number.
// Duplicates could exist from older phone formats (+880… stored as-is) or a
// concurrent-signup race; login used to check only the FIRST record, so the
// correct PIN was rejected when it belonged to the other duplicate.
// Merge choice (documented): primary = best status (active > pending >
// expired > rejected), then earliest created. ALL distinct PIN hashes are
// kept (primary + altPinHashes) so no remembered PIN is lost; an admin PIN
// reset replaces them all with one new PIN. Status = best of the group,
// expiry = latest, payments/results/staging are remapped to the primary —
// nothing is deleted except the duplicate shell records themselves.
function mergeDuplicateStudents() {
  let changed = false;
  const groups = new Map();
  for (const s of state.students) {
    const p = normPhone(s.phone);
    if (!phoneOk(p)) continue;
    if (!groups.has(p)) groups.set(p, []);
    groups.get(p).push(s);
  }
  for (const [phone, list] of groups) {
    for (const s of list) if (s.phone !== phone) { s.phone = phone; changed = true; }
    if (list.length < 2) continue;
    changed = true;
    const rank = s => ({ active: 0, pending: 1, free: 2, expired: 3, rejected: 4 }[studentStatus(s)] ?? 4);
    const sorted = [...list].sort((a, b) => rank(a) - rank(b) ||
      String(a.created || '').localeCompare(String(b.created || '')));
    const primary = sorted[0], others = sorted.slice(1);
    const hashes = [];
    for (const s of sorted)
      for (const h of [s.pinHash, ...(s.altPinHashes || [])])
        if (h && !hashes.includes(h)) hashes.push(h);
    if (hashes.length) { primary.pinHash = hashes[0]; primary.altPinHashes = hashes.slice(1); }
    primary.credVersion = Math.max(...list.map(s => s.credVersion || 0));
    const expiries = list.map(s => s.expiry).filter(Boolean).sort();
    if (expiries.length) primary.expiry = expiries[expiries.length - 1];
    if (list.some(s => studentStatus(s) === 'active')) primary.status = 'active';
    else if (list.some(s => s.status === 'pending')) primary.status = 'pending';
    else if (list.some(s => s.status === 'free')) primary.status = 'free';
    else primary.status = primary.status || 'free';
    primary.blocked = list.some(s => s.blocked); // a block survives merging
    primary.freeUsed = Math.max(...list.map(s => Number(s.freeUsed) || 0)); // attempts never regained by merging
    primary.pastFreeUsed = Math.max(...list.map(s => Number(s.pastFreeUsed) || 0));
    // No-repeat memory survives merging: union of seen questions (latest
    // timestamp wins), last-exam set from whichever record examined last.
    const seenQ = {};
    for (const s of list) for (const [k, v] of Object.entries(s.seenQ || {}))
      seenQ[k] = Math.max(seenQ[k] || 0, Number(v) || 0);
    if (Object.keys(seenQ).length) primary.seenQ = seenQ;
    const lastRec = [...list].sort((a, b) => (b.lastExamAt || 0) - (a.lastExamAt || 0))[0];
    if (lastRec && Array.isArray(lastRec.lastQ)) { primary.lastQ = lastRec.lastQ; primary.lastExamAt = lastRec.lastExamAt || 0; }
    if (!primary.photo) { const w = list.find(s => s.photo); if (w) primary.photo = w.photo; }
    if (!primary.name) { const w = list.find(s => s.name); if (w) primary.name = w.name; }
    const created = list.map(s => s.created).filter(Boolean).sort();
    if (created.length) primary.created = created[0];
    state.mergedInto = state.mergedInto || {};
    for (const o of others) {
      mergedAwayIds.add(o.id);
      state.mergedInto[o.id] = primary.id; // old sessions for the duplicate resolve to the merged account
      for (const k of Object.keys(state.mergedInto))
        if (state.mergedInto[k] === o.id) state.mergedInto[k] = primary.id;
      for (const p of state.payments) if (p.studentId === o.id) p.studentId = primary.id;
      for (const r of state.results) if (r.studentId === o.id) r.studentId = primary.id;
      if (state._staging) for (const k of Object.keys(state._staging))
        if (state._staging[k].studentId === o.id) state._staging[k].studentId = primary.id;
    }
    state.students = state.students.filter(s => !others.includes(s));
  }
  return changed;
}
function shuffle(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---------- no-repeat question selection ----------
// A student must not keep getting the same questions exam after exam.
// Seen question IDs are stored on the student record (seenQ: qid -> last
// seen ms, lastQ: qids of the immediately previous exam) inside the
// existing jf_state blob — additive only, nothing existing is removed.
// IDs are a hash of the normalized question text, so the same question is
// recognised across subject/mixed/past-years pools and bank reordering.
// Selection: shuffle among UNSEEN only; if the bank runs out of unseen
// questions, fill with the least-recently-seen (oldest first), avoiding
// the immediately previous exam's questions whenever possible, so the
// exam still starts at the chosen size. Questions are marked seen at
// exam START (quitting mid-exam cannot farm repeats); free-exam counting
// is unchanged. Admin fixed/live sets are not touched by this.
const qidOf = q => 'q' + crypto.createHash('sha1')
  .update(String(q.q || '').trim().replace(/\s+/g, ' ')).digest('hex').slice(0, 16);
function seenMap(s) {
  if (!s.seenQ || typeof s.seenQ !== 'object') s.seenQ = {};
  // Seed from any stored history that carries question IDs (new results
  // store qids; older results stored only score/title, so they cannot be
  // seeded — tracking simply starts from the next exam for those).
  for (const r of state.results) {
    if (r.studentId !== s.id || !Array.isArray(r.qids)) continue;
    const t = Date.parse(r.created) || 0;
    for (const k of r.qids) if (!(s.seenQ[k] >= t)) s.seenQ[k] = t;
  }
  // Seed from exams already started but not yet submitted.
  for (const st of Object.values(state._staging || {})) {
    if (st.studentId !== s.id) continue;
    const t = Number(st.created) || 0;
    for (const q of st.questions || []) { const k = qidOf(q); if (!(s.seenQ[k] >= t)) s.seenQ[k] = t; }
  }
  return s.seenQ;
}
// pools: array of question arrays (one per subject for mixed, one pool
// otherwise). Round-robin across pools keeps mixed exams balanced while
// the unseen-first rule still holds globally.
function pickNoRepeat(s, pools, n) {
  const seen = seenMap(s);
  const last = new Set(Array.isArray(s.lastQ) ? s.lastQ : []);
  const usedIds = new Set(); // never duplicate a question within one exam
  const wrapped = pools.map(pool => {
    const out = [];
    for (const q of pool) {
      const k = qidOf(q);
      if (usedIds.has(k)) continue;
      usedIds.add(k); out.push({ q, k });
    }
    return out;
  });
  const selected = [];
  const takeRoundRobin = orderedPools => {
    const idx = orderedPools.map(() => 0);
    let progressed = true;
    while (selected.length < n && progressed) {
      progressed = false;
      for (let p = 0; p < orderedPools.length && selected.length < n; p++) {
        if (idx[p] < orderedPools[p].length) { selected.push(orderedPools[p][idx[p]++]); progressed = true; }
      }
    }
  };
  // 1) unseen only, shuffled
  takeRoundRobin(wrapped.map(pool => shuffle(pool.filter(x => !(x.k in seen)))));
  const fresh = selected.length;
  if (selected.length < n) {
    // 2) bank exhausted for this student: least-recently-seen first,
    //    skipping the immediately previous exam while alternatives exist
    const byOldest = pool => pool.filter(x => x.k in seen)
      .sort((a, b) => (seen[a.k] || 0) - (seen[b.k] || 0));
    takeRoundRobin(wrapped.map(pool => byOldest(pool).filter(x => !last.has(x.k))));
    if (selected.length < n)
      takeRoundRobin(wrapped.map(pool => byOldest(pool).filter(x => last.has(x.k))));
  }
  const now = Date.now();
  selected.forEach((x, i) => { seen[x.k] = now + i; }); // marked at start
  s.lastQ = selected.map(x => x.k);
  s.lastExamAt = now;
  return { questions: selected.map(x => x.q), qids: selected.map(x => x.k),
    fresh, repeated: selected.length - fresh };
}

const app = express();
app.use(express.json({ limit: '2mb' }));
// Serialize API requests within this instance AND across serverless
// instances: state is one JSON blob, so two interleaved requests
// (reload → modify → save) could otherwise let the later save overwrite
// the earlier one's account/hash/payment changes — or resurrect a merged
// duplicate. The in-process queue alone cannot stop that on Vercel, where
// concurrent requests land on different instances, so each API request
// also runs inside a Postgres transaction holding an advisory lock:
// reload, duplicate check, mutation and save are atomic with respect to
// every other instance, and the transaction commits BEFORE the response
// is sent (a commit failure answers 503, never a false success).
// Reload failure aborts with 503 instead of writing stale state back.
let apiQueue = Promise.resolve();
app.use('/api', (req, res, next) => {
  let release;
  const prev = apiQueue;
  apiQueue = new Promise(r => { release = r; });
  prev.then(async () => {
    res.on('finish', release);
    res.on('close', release);
    let client = null, txDone = false;
    const finishTx = async (commit = true) => {
      if (!client || txDone) return;
      txDone = true;
      try { await client.query(commit ? 'COMMIT' : 'ROLLBACK'); }
      finally { if (txClient === client) txClient = null; client.release(); }
    };
    try {
      if (pool) {
        client = await pool.connect();
        txClient = client;
        await client.query('BEGIN');
        await client.query("SET LOCAL lock_timeout = '15s'");
        await client.query("SET LOCAL idle_in_transaction_session_timeout = '30s'");
        await client.query('SELECT pg_advisory_xact_lock(727272001)');
      }
      if (await reloadState()) await save(); // persist duplicate merge once
    } catch (e) {
      console.error('state reload error', e.message);
      try { await finishTx(false); } catch {}
      return res.status(503).json({ error: 'সার্ভার সাময়িকভাবে সাড়া দিচ্ছে না। একটু পরে আবার চেষ্টা করো — তোমার অ্যাকাউন্ট ও PIN ঠিক আছে।', code: 'STATE_RELOAD_FAILED' });
    }
    if (client) {
      // Commit before the response leaves; if the client disconnects
      // first, roll back so no half-applied write survives.
      res.on('close', () => { if (!res.writableFinished) finishTx(false).catch(() => {}); });
      const origJson = res.json.bind(res);
      res.json = body => {
        finishTx(true).then(() => origJson(body)).catch(e => {
          console.error('state commit error', e.message);
          if (!res.headersSent) { res.statusCode = 503;
            origJson({ error: 'সার্ভার সাময়িকভাবে সাড়া দিচ্ছে না। একটু পরে আবার চেষ্টা করো — তোমার অ্যাকাউন্ট ও PIN ঠিক আছে।', code: 'STATE_COMMIT_FAILED' }); }
        });
        return res;
      };
    }
    next();
  }).catch(e => { release(); next(e); });
});

// ---------- PWA: manifest, service worker, icons (Add to Home Screen) ----------
// Additive only: no API/auth/data behaviour changes. Icons are decoded from
// base64 text in icons.js because the GitHub snapshot push cannot carry PNGs.
const iconBuffers = {
  'icon-144.png': Buffer.from(ICONS.icon144, 'base64'),
  'icon-192.png': Buffer.from(ICONS.icon192, 'base64'),
  'icon-384.png': Buffer.from(ICONS.icon384, 'base64'),
  'icon-512.png': Buffer.from(ICONS.icon512, 'base64'),
  'icon-maskable-512.png': Buffer.from(ICONS.maskable512, 'base64'),
  'apple-touch-icon.png': Buffer.from(ICONS.appleTouch, 'base64'),
};
app.get('/icons/:name', (req, res) => {
  const buf = iconBuffers[req.params.name];
  if (!buf) return res.status(404).send('not found');
  res.type('image/png').set('Cache-Control', 'public, max-age=31536000, immutable').send(buf);
});
app.get('/manifest.webmanifest', (req, res) => {
  res.type('application/manifest+json').set('Cache-Control', 'public, max-age=0, must-revalidate')
    .sendFile(path.join(__dirname, 'public', 'manifest.webmanifest'));
});
app.get('/sw.js', (req, res) => {
  res.type('application/javascript')
    .set('Service-Worker-Allowed', '/')
    .set('Cache-Control', 'no-cache')
    .sendFile(path.join(__dirname, 'public', 'sw.js'));
});

app.use(express.static(path.join(__dirname, 'public')));
const wrap = fn => (req, res) => fn(req, res).catch(e => res.status(500).json({ error: e.message }));
// Session tokens carry cv (credential version). A PIN/password reset bumps
// the record's credVersion, which invalidates every older token. Tokens
// issued before this field existed have no cv and count as version 0, so
// existing sessions keep working until a reset actually happens.
const needStudent = (req, res) => { const a = auth(req, 'student'); if (!a) { res.status(401).json({ error: 'আবার সাইন ইন করো', code: 'SESSION_INVALID' }); return null; } const sid = (state.mergedInto || {})[a.id] || a.id; const s = state.students.find(x => x.id === sid); if (!s) { res.status(401).json({ error: 'অ্যাকাউন্ট পাওয়া যায়নি', code: 'ACCOUNT_NOT_FOUND' }); return null; } if (s.blocked) { res.status(403).json({ error: '🚫 তোমার অ্যাকাউন্টটি ব্লক করা হয়েছে। সহায়তার জন্য WhatsApp-এ যোগাযোগ করো।', code: 'ACCOUNT_BLOCKED' }); return null; } if ((a.cv || 0) !== (s.credVersion || 0)) { res.status(401).json({ error: 'PIN বদলানো হয়েছে। নতুন PIN দিয়ে আবার সাইন ইন করো।', code: 'SESSION_INVALIDATED' }); return null; } return s; };
// Every authenticated admin endpoint goes through needAdmin. A valid
// STUDENT token gets 403 (never admin data); no/invalid token gets 401.
// (Setup/recovery are the only unauthenticated admin routes, guarded by
// the server-side ADMIN_SETUP_KEY instead.)
const needAdmin = (req, res) => { const a = auth(req, 'admin'); if (a && state.admin && (a.cv || 0) === (state.admin.credVersion || 0)) return a; if (auth(req, 'student')) { res.status(403).json({ error: 'এই অংশ শুধু অ্যাডমিনের জন্য।', code: 'ADMIN_ONLY' }); return null; } res.status(401).json({ error: 'অ্যাডমিন লগইন দরকার', code: 'ADMIN_LOGIN_REQUIRED' }); return null; };

app.get('/api/config', (req, res) => res.json({ payNumber: PAY_NUMBER, price: PRICE, days: DAYS, freeLimit: FREE_EXAM_LIMIT, adminSetup: !!state.admin }));

// ---------- student auth: free sign-up + Premium (paid) sign-up ----------
// Free account: name + mobile + PIN, no TrxID, immediate sign-in, exactly
// 3 built-in exam attempts. An existing number is never overwritten: with
// the correct PIN it simply signs in (plan/status/PIN untouched), with a
// wrong PIN it is rejected.
app.post('/api/free-signup', wrap(async (req, res) => {
  const name = String((req.body && req.body.name) || '').trim().slice(0, 60);
  const phone = normPhone(req.body && req.body.phone);
  const pin = normPin(req.body && req.body.pin);
  if (!name || !phoneOk(phone)) return res.status(400).json({ error: 'নাম ও সঠিক মোবাইল নম্বর দাও', code: 'INVALID_PHONE' });
  if (!/^\d{4,6}$/.test(pin)) return res.status(400).json({ error: 'PIN ৪–৬ সংখ্যার হতে হবে', code: 'INVALID_PIN' });
  const candidates = findStudentsByPhone(phone);
  const existing = candidates.find(c => verifyStudentPin(c, pin));
  if (candidates.length && !existing)
    return res.status(400).json({ error: 'এই নম্বরে আগেই অ্যাকাউন্ট আছে; সঠিক PIN দিয়ে সাইন ইন করো। PIN ভুলে গেলে অ্যাডমিনকে বলো PIN রিসেট করে দিতে।', code: 'ACCOUNT_EXISTS_WRONG_PIN' });
  if (existing && existing.blocked)
    return res.status(403).json({ error: '🚫 তোমার অ্যাকাউন্টটি ব্লক করা হয়েছে। সহায়তার জন্য WhatsApp-এ যোগাযোগ করো।', code: 'ACCOUNT_BLOCKED' });
  if (existing)
    return res.json({ ok: true, existing: true, token: token({ role: 'student', id: existing.id, cv: existing.credVersion || 0 }, sessionDays(req)),
      student: pubStudent(existing), message: 'এই নম্বরে আগেই অ্যাকাউন্ট ছিল — সাইন ইন হয়ে গেছো ✅' });
  let s = { id: id(), name, phone, pinHash: hash(pin), altPinHashes: [], credVersion: 0,
    photo: '', status: 'free', freeUsed: 0, expiry: null, created: new Date().toISOString() };
  state.students.push(s);
  mergeDuplicateStudents(); // belt-and-braces: one record per number, always
  s = findStudentByPhone(phone) || s;
  await save();
  res.json({ ok: true, token: token({ role: 'student', id: s.id, cv: 0 }, sessionDays(req)), student: pubStudent(s),
    message: `ফ্রি অ্যাকাউন্ট খোলা হয়েছে ✅ ${FREE_EXAM_LIMIT}টি পরীক্ষা ফ্রিতে দিতে পারবে।` });
}));
app.post('/api/signup', wrap(async (req, res) => {
  const { name, method, trxid } = req.body || {};
  const phone = normPhone(req.body && req.body.phone), sender = normPhone(req.body && req.body.sender);
  const pin = normPin(req.body && req.body.pin);
  if (!name || !phoneOk(phone)) return res.status(400).json({ error: 'নাম ও সঠিক মোবাইল নম্বর দাও' });
  if (!/^\d{4,6}$/.test(String(pin || ''))) return res.status(400).json({ error: 'PIN ৪–৬ সংখ্যার হতে হবে' });
  if (!['bKash', 'Nagad'].includes(method) || !phoneOk(sender) || !String(trxid || '').trim())
    return res.status(400).json({ error: 'বিকাশ/নগদ, পাঠানো নম্বর ও TrxID দাও' });
  if (state.payments.some(p => p.trxid.toLowerCase() === String(trxid).trim().toLowerCase()))
    return res.status(400).json({ error: 'এই TrxID আগে ব্যবহার হয়েছে' });
  // Re-request with an existing number must match an existing PIN (any
  // duplicate-merged hash) and must NEVER overwrite the stored hash, expiry
  // or active status — it only adds a new pending payment request.
  const candidates = findStudentsByPhone(phone);
  let s = candidates.find(c => verifyStudentPin(c, pin));
  if (candidates.length && !s) return res.status(400).json({ error: 'এই নম্বরে অ্যাকাউন্ট আছে; সঠিক PIN দাও বা সাইন ইন করো', code: 'ACCOUNT_EXISTS_WRONG_PIN' });
  if (s && s.blocked) return res.status(403).json({ error: '🚫 তোমার অ্যাকাউন্টটি ব্লক করা হয়েছে। সহায়তার জন্য WhatsApp-এ যোগাযোগ করো।', code: 'ACCOUNT_BLOCKED' });
  if (!s) { s = { id: id(), name, phone, pinHash: hash(pin), altPinHashes: [], credVersion: 0, photo: '', status: 'pending', freeUsed: 0, expiry: null, created: new Date().toISOString() }; state.students.push(s); }
  s.name = name; s.phone = phone; if (studentStatus(s) !== 'active') s.status = 'pending'; // never demote an active (paid) student
  state.payments.push({ id: id(), studentId: s.id, method, sender, trxid: String(trxid).trim(), amount: PRICE, status: 'pending', created: new Date().toISOString() });
  mergeDuplicateStudents(); // belt-and-braces: one record per number, payments remapped
  s = findStudentByPhone(phone) || s;
  await save();
  res.json({ ok: true, token: token({ role: 'student', id: s.id, cv: s.credVersion || 0 }, sessionDays(req)), student: pubStudent(s), message: 'রিকোয়েস্ট পেন্ডিং আছে। অ্যাডমিন যাচাই করে অ্যাকসেপ্ট করলেই পরীক্ষা দিতে পারবে।' });
}));
app.post('/api/login', wrap(async (req, res) => {
  const phone = normPhone(req.body && req.body.phone), pin = normPin(req.body && req.body.pin);
  if (!phoneOk(phone)) return res.status(400).json({ error: 'মোবাইল নম্বরটা ঠিক ফরম্যাটে দাও (01 দিয়ে শুরু ১১ সংখ্যা)।', code: 'INVALID_PHONE' });
  // Check every record/hash for this number, not just the first duplicate.
  const candidates = findStudentsByPhone(phone);
  const s = candidates.find(c => verifyStudentPin(c, pin));
  if (!s) return res.status(401).json({
    error: candidates.length
      ? 'PIN মিলছে না। ছাত্র অ্যাকাউন্টের PIN দাও (অ্যাডমিন পাসওয়ার্ড নয়)। PIN ভুলে গেলে অ্যাডমিনকে বলো PIN রিসেট করে দিতে।'
      : 'এই নম্বরে ছাত্র অ্যাকাউন্ট পাওয়া যায়নি। আগে অ্যাকাউন্ট খুলো, অথবা নম্বরটা ঠিক আছে কিনা দেখো।',
    code: candidates.length ? 'WRONG_PIN' : 'STUDENT_NOT_FOUND' });
  if (s.blocked) return res.status(403).json({ error: '🚫 তোমার অ্যাকাউন্টটি ব্লক করা হয়েছে। সহায়তার জন্য WhatsApp-এ যোগাযোগ করো।', code: 'ACCOUNT_BLOCKED' });
  res.json({ ok: true, token: token({ role: 'student', id: s.id, cv: s.credVersion || 0 }, sessionDays(req)), student: pubStudent(s) });
}));
app.get('/api/me', (req, res) => { const s = needStudent(req, res); if (s) res.json({ student: pubStudent(s) }); });
app.post('/api/profile', async (req, res) => {
  const s = needStudent(req, res); if (!s) return;
  if (req.body.name) s.name = String(req.body.name).slice(0, 60);
  if (req.body.photo !== undefined) s.photo = String(req.body.photo).slice(0, 900000);
  await save(); res.json({ student: pubStudent(s) });
});
app.get('/api/my-status', (req, res) => {
  const s = needStudent(req, res); if (!s) return;
  res.json({ student: pubStudent(s), payments: state.payments.filter(p => p.studentId === s.id).slice(-5).reverse() });
});

// ---------- exams ----------
// Premium = unlimited (built-in + live tests). Free tier = exactly 3
// built-in attempts total, counted at START (abandoning still counts, so
// starting many exams cannot bypass); live tests are Premium-only.
const PREMIUM_OFFER = `Premium Membership মাত্র ${PRICE} টাকায় ${DAYS} দিনের জন্য`;
app.get('/api/exams', (req, res) => {
  const s = needStudent(req, res); if (!s) return;
  const now = new Date();
  const live = state.examSets.filter(e => e.status === 'live' && (!e.startAt || new Date(e.startAt) <= now) && (!e.endAt || new Date(e.endAt) >= now))
    .map(e => ({ id: e.id, title: e.title, subject: e.subject, count: e.questions.length, durationMin: e.durationMin, negative: e.negative, premiumOnly: true }));
  const mine = state.results.filter(r => r.studentId === s.id).slice(-20).reverse();
  const banks = { bangla: BANK.bangla.length, english: BANK.english.length, gk: BANK.gk.length, math: BANK.math.length };
  banks.mixed = banks.bangla + banks.english + banks.gk + banks.math;
  res.json({ live, results: mine, banks, access: examAccess(s), student: pubStudent(s) });
});
app.post('/api/exams/start', wrap(async (req, res) => {
  const s = needStudent(req, res); if (!s) return;
  const { subject = 'mixed', count = 10, setId } = req.body || {};
  const access = examAccess(s);
  let questions, title;
  if (setId) {
    if (!access.premium) return res.status(403).json({
      error: `লাইভ টেস্ট শুধু Premium শিক্ষার্থীদের জন্য। ${PREMIUM_OFFER} নিলে সব পরীক্ষা আনলিমিটেড দিতে পারবে।`,
      code: 'PREMIUM_ONLY', access });
    const set = state.examSets.find(e => e.id === setId && e.status === 'live');
    if (!set) return res.status(404).json({ error: 'পরীক্ষা পাওয়া যায়নি' });
    questions = set.questions; title = set.title;
    return res.json({ title, subject: set.subject, durationMin: set.durationMin, negative: set.negative, setId, questions: questions.map(q => ({ q: q.q, o: q.o })), examToken: token({ role: 'exam', sid: s.id, setId }), access });
  }
  if (!access.premium && access.freeRemaining <= 0) return res.status(403).json({
    error: `তোমার ${FREE_EXAM_LIMIT}টি ফ্রি পরীক্ষা শেষ হয়ে গেছে। ${PREMIUM_OFFER} নিলে আনলিমিটেড পরীক্ষা দিতে পারবে।`,
    code: 'FREE_LIMIT_REACHED', access });
  // Subject-wise tests draw only from that subject's bank; 'mixed' draws
  // evenly across all four banks. Answers stay server-side in _staging.
  const SUBJECTS = ['bangla', 'english', 'gk', 'math', 'mixed'];
  const subj = SUBJECTS.includes(subject) ? subject : 'mixed';
  const n = [10, 15, 25].includes(Number(count)) ? Number(count) : 10;
  // No-repeat: only questions this student has not seen yet (mixed stays
  // balanced across the four banks); least-recently-seen fill only when
  // the unseen bank is exhausted. Marked seen now, at start.
  const pools = subj === 'mixed'
    ? ['bangla', 'english', 'gk', 'math'].map(k => BANK[k]) : [BANK[subj]];
  const picked = pickNoRepeat(s, pools, n);
  questions = shuffle(picked.questions);
  title = { bangla: 'বাংলা', english: 'ইংরেজি', gk: 'সাধারণ জ্ঞান', math: 'গণিত', mixed: 'সব বিষয় একত্রে (মিশ্র)' }[subj] + ' মডেল টেস্ট';
  // store the exact questions server-side in the signed token id map (kept in results staging)
  const examId = id();
  state._staging = state._staging || {};
  state._staging[examId] = { studentId: s.id, title, subject: subj, questions, qids: picked.qids, created: Date.now() };
  if (!access.premium) s.freeUsed = access.freeUsed + 1; // counted at start, server-side
  await save();
  res.json({ title, subject: subj, examId, questions: questions.map(q => ({ q: q.q, o: q.o })),
    fresh: picked.fresh, repeated: picked.repeated,
    access: examAccess(s), student: pubStudent(s) });
}));
app.post('/api/exams/submit', wrap(async (req, res) => {
  const s = needStudent(req, res); if (!s) return;
  const { examId, setId, answers = [], negative = 0 } = req.body || {};
  let questions, title, subject, qids = null;
  if (setId) {
    if (!examAccess(s).premium) return res.status(403).json({
      error: `লাইভ টেস্ট শুধু Premium শিক্ষার্থীদের জন্য। ${PREMIUM_OFFER} নিলে সব পরীক্ষা আনলিমিটেড দিতে পারবে।`,
      code: 'PREMIUM_ONLY', access: examAccess(s) });
    const set = state.examSets.find(e => e.id === setId); if (!set) return res.status(404).json({ error: 'পরীক্ষা পাওয়া যায়নি' }); questions = set.questions; title = set.title; subject = set.subject; }
  else {
    const st = (state._staging || {})[examId];
    if (!st || st.studentId !== s.id) return res.status(400).json({ error: 'পরীক্ষার তথ্য পাওয়া যায়নি, আবার শুরু করো' });
    questions = st.questions; title = st.title; subject = st.subject;
    qids = Array.isArray(st.qids) ? st.qids : questions.map(qidOf); // no-repeat history
    delete state._staging[examId];
  }
  let correct = 0, wrong = 0;
  const analysis = questions.map((q, i) => {
    const given = answers[i] === undefined ? -1 : answers[i];
    const ok = given === q.a; if (ok) correct++; else if (given >= 0) wrong++;
    return { q: q.q, o: q.o, given, answer: q.a, ok, explanation: q.e || '', src: q.src || '' };
  });
  const score = Math.round((correct - wrong * Number(negative || 0)) * 100) / 100;
  const result = { id: id(), studentId: s.id, title, subject, score, total: questions.length, correct, wrong, created: new Date().toISOString() };
  if (qids) result.qids = qids; // built-in/pastq only; admin fixed sets unchanged
  state.results.push(result); await save();
  res.json({ result, analysis, access: examAccess(s), student: pubStudent(s) });
}));


// ---------- past-years questions (বিগত সালের প্রশ্ন) ----------
// Premium: unlimited practice + browse with answers. Free: ONE sample
// practice session (10 questions) total, tracked server-side (pastFreeUsed),
// never touching the 3 free model tests.
const PAST_CATS = { bcs:'বিসিএস', bank:'ব্যাংক', primary:'প্রাথমিক শিক্ষক', nibondhon:'শিক্ষক নিবন্ধন',
  ministry:'মন্ত্রণালয় / অধিদপ্তর', railway:'রেলওয়ে', police:'পুলিশ', others:'অন্যান্য চাকরি' };
// Never-empty pool: exact cat+subject, else the whole category, else the
// subject across categories, else everything. A filter combination the UI
// offers must always start a practice session with questions.
function pastPool(cat, subj) {
  let pool = PASTQ.filter(x => (cat==='all'||x.cat===cat) && (subj==='all'||x.subj===subj));
  if (!pool.length && cat !== 'all') pool = PASTQ.filter(x => x.cat === cat);
  if (!pool.length && subj !== 'all') pool = PASTQ.filter(x => x.subj === subj);
  if (!pool.length) pool = PASTQ.slice();
  return pool;
}
app.get('/api/pastq/meta', (req, res) => {
  const s = needStudent(req, res); if (!s) return;
  const cats = Object.keys(PAST_CATS).map(k => ({ key:k, label:PAST_CATS[k],
    count: PASTQ.filter(x=>x.cat===k).length,
    subjects:[...new Set(PASTQ.filter(x=>x.cat===k).map(x=>x.subj))],
    subjectCounts:Object.fromEntries([...new Set(PASTQ.filter(x=>x.cat===k).map(x=>x.subj))].map(sub=>[sub,PASTQ.filter(x=>x.cat===k&&x.subj===sub).length])) })).filter(c=>c.count);
  res.json({ cats, total: PASTQ.length, premium: examAccess(s).premium,
    pastFreeUsed: Number(s.pastFreeUsed)||0 });
});
app.post('/api/pastq/start', wrap(async (req, res) => {
  const s = needStudent(req, res); if (!s) return;
  const { cat='all', subj='all', count=10 } = req.body || {};
  const access = examAccess(s);
  if (!access.premium && (Number(s.pastFreeUsed)||0) >= 1) return res.status(403).json({
    error:`ফ্রি নমুনা শেষ। বিগত সালের সব প্রশ্ন আনলিমিটেড অনুশীলন করতে ${PREMIUM_OFFER} নাও।`,
    code:'PREMIUM_ONLY', access });
  const pool = pastPool(cat, subj);
  if (!pool.length) return res.status(400).json({ error:'এই বিভাগে প্রশ্ন পাওয়া যায়নি' });
  const n = access.premium ? ([10,15,25,50].includes(Number(count))?Number(count):10) : 10;
  // Same no-repeat rule as model tests: unseen first, oldest-seen fill
  // only when this pool is exhausted for the student. Marked at start.
  const picked = pickNoRepeat(s, [pool], n);
  const questions = shuffle(picked.questions);
  const title = 'বিগত সালের প্রশ্ন — ' + (PAST_CATS[cat]||'সব চাকরি') + (subj!=='all' ? ' ('+subj+')' : '');
  const examId = id();
  state._staging = state._staging || {};
  state._staging[examId] = { studentId:s.id, title, subject:'pastq', questions, qids: picked.qids, created:Date.now() };
  if (!access.premium) s.pastFreeUsed = (Number(s.pastFreeUsed)||0) + 1;
  await save();
  res.json({ title, subject:'pastq', examId,
    questions: questions.map(q=>({ q:q.q, o:q.o, src:q.src||'' })),
    fresh: picked.fresh, repeated: picked.repeated,
    access, student: pubStudent(s) });
}));
app.get('/api/pastq/browse', (req, res) => {
  const s = needStudent(req, res); if (!s) return;
  const cat = req.query.cat||'all', subj = req.query.subj||'all';
  const page = Math.max(0, Number(req.query.page)||0), per = 10;
  let pool = pastPool(cat, subj);
  const premium = examAccess(s).premium;
  if (!premium) pool = pool.slice(0, 10); // free sample with answers
  res.json({ total: pool.length, page, per, premium,
    items: pool.slice(page*per, page*per+per).map(q=>({ q:q.q, o:q.o, a:q.a, e:q.e||'', src:q.src||'', subj:q.subj })) });
});


// ---------- daily live exam (প্রতিদিন রাত ৮টার লাইভ পরীক্ষা) ----------
// Every day 20:00 Asia/Dhaka: join window 20:00-21:00 (one full hour;
// owner instruction 2026-12-31), 25 questions,
// 25 minutes, mixed subjects, SAME set for everyone that day (fair
// leaderboard), one attempt per student per day enforced server-side.
// It never consumes the 3 free model tests. Access defaults to open for
// all logged-in students; the owner can switch it to Premium-only or
// turn it off from the admin panel (state.dailyLive, additive only).
// The Friday mobile-recharge prize was suspended by the owner on
// 2026-12-31: no prize is promised anywhere in the app.
// JF_TEST_NOW_MS exists only so the local test suite can run the 8 PM
// flow with a fake clock; it is never set in production.
const liveNowMs = () => {
  const t = Number(process.env.JF_TEST_NOW_MS);
  return Number.isFinite(t) && t > 0 ? t : Date.now();
};
const DHAKA_OFFSET_MS = 6 * 3600e3; // Bangladesh has no DST
function dhakaDateStr(ms) {
  const d = new Date(ms + DHAKA_OFFSET_MS);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
function liveWindowFor(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const startMs = Date.UTC(y, m - 1, d, 20, 0, 0) - DHAKA_OFFSET_MS; // 20:00 Dhaka
  return { date: dateStr, startMs, joinEndMs: startMs + 60 * 60e3 };
}
function dailyLiveSettings() {
  if (!state.dailyLive || typeof state.dailyLive !== 'object')
    state.dailyLive = { enabled: true, premiumOnly: false };
  return { enabled: state.dailyLive.enabled !== false,
    premiumOnly: state.dailyLive.premiumOnly === true };
}
// Deterministic per-day set: balanced across the four pools (7/6/6/6,
// the extra question rotates by day), each pool read in strides of 7 so
// consecutive days never repeat a question until the whole enlarged
// pool cycle is exhausted (weeks), then the oldest cycle repeats.
// Same set + same order for every student that day.
function seededShuffle(arr, seedStr) {
  let h = 2166136261;
  for (const c of seedStr) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); }
  const rnd = () => { h = Math.imul(h ^ (h >>> 15), 2246822519); h ^= h >>> 13;
    return ((h >>> 0) % 100000) / 100000; };
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function dailySetFor(dateStr) {
  if (Array.isArray(LIVE_SETS[dateStr]) && LIVE_SETS[dateStr].length)
    return LIVE_SETS[dateStr].slice(0, 25);
  const [y, m, d] = dateStr.split('-').map(Number);
  const dayNum = Math.floor(Date.UTC(y, m - 1, d) / 864e5);
  const subjects = ['bangla', 'english', 'gk', 'math'];
  const extra = ((dayNum % 4) + 4) % 4;
  const picked = [];
  subjects.forEach((subj, i) => {
    const bank = BANK[subj];
    const take = i === extra ? 7 : 6;
    const offset = (((dayNum * 7 + 5) % bank.length) + bank.length) % bank.length; // +5 phase: tonight's set shares no question with the prepared 2027-01-01 set
    for (let k = 0; k < take; k++) picked.push(bank[(offset + k) % bank.length]);
  });
  return seededShuffle(picked, 'daily-live-' + dateStr);
}
function dailyLeaderboard(dateStr) {
  const rows = state.results
    .filter(r => r.subject === 'daily-live' && r.liveDate === dateStr)
    .map(r => {
      const st = state.students.find(x => x.id === r.studentId);
      return { studentId: r.studentId, name: st ? st.name : 'শিক্ষার্থী',
        photo: st ? (st.photo || '') : '', score: r.score, correct: r.correct,
        total: r.total, durationSec: r.durationSec ?? null, created: r.created };
    })
    .sort((a, b) => b.score - a.score ||
      (a.durationSec ?? 1e9) - (b.durationSec ?? 1e9) ||
      String(a.created).localeCompare(String(b.created)))
    .map((r, i) => ({ rank: i + 1, ...r }));
  return rows;
}
function liveStatusFor(s) {
  const now = liveNowMs();
  const today = dhakaDateStr(now);
  const win = liveWindowFor(today);
  const settings = dailyLiveSettings();
  const access = examAccess(s);
  const myResult = state.results.find(r =>
    r.studentId === s.id && r.subject === 'daily-live' && r.liveDate === today) || null;
  const staging = Object.entries(state._staging || {})
    .find(([, st]) => st.studentId === s.id && st.kind === 'daily-live' && st.liveDate === today);
  let phase;
  if (!settings.enabled) phase = 'disabled';
  else if (now < win.startMs) phase = 'before';
  else if (now <= win.joinEndMs) phase = 'open';
  else phase = 'closed';
  const rows = dailyLeaderboard(today);
  const meRow = rows.find(r => r.studentId === s.id) || null;
  // Latest previous daily-live leaderboard, so students can still see the
  // most recent daily result outside exam hours (before tonight's exam).
  const prevDates = [...new Set(state.results
    .filter(r => r.subject === 'daily-live' && r.liveDate && r.liveDate < today)
    .map(r => r.liveDate))].sort();
  const latestDate = prevDates.length ? prevDates[prevDates.length - 1] : null;
  const latestRows = latestDate ? dailyLeaderboard(latestDate) : [];
  const latestMe = latestRows.find(r => r.studentId === s.id) || null;
  return {
    enabled: settings.enabled, premiumOnly: settings.premiumOnly,
    premium: access.premium, date: today, phase, serverNow: now,
    startsAt: new Date(win.startMs).toISOString(),
    joinEndsAt: new Date(win.joinEndMs).toISOString(),
    tomorrowStartsAt: new Date(win.startMs + 864e5).toISOString(),
    questions: 25, durationMin: 25,
    attempted: !!myResult || !!staging, submitted: !!myResult,
    myResult: myResult ? { score: myResult.score, correct: myResult.correct,
      wrong: myResult.wrong, total: myResult.total, durationSec: myResult.durationSec ?? null } : null,
    leaderboard: { date: today, participants: rows.length,
      top: rows.slice(0, 10), me: meRow },
    latestLeaderboard: latestDate ? { date: latestDate, participants: latestRows.length,
      top: latestRows.slice(0, 10), me: latestMe } : null,
  };
}
app.get('/api/live/status', (req, res) => {
  const s = needStudent(req, res); if (!s) return;
  res.json(liveStatusFor(s));
});
app.post('/api/live/start', wrap(async (req, res) => {
  const s = needStudent(req, res); if (!s) return;
  const settings = dailyLiveSettings();
  if (!settings.enabled)
    return res.status(403).json({ error: 'আজকের লাইভ পরীক্ষা বন্ধ আছে।', code: 'LIVE_DISABLED' });
  const access = examAccess(s);
  if (settings.premiumOnly && !access.premium)
    return res.status(403).json({
      error: `আজকের লাইভ পরীক্ষা শুধু Premium শিক্ষার্থীদের জন্য। ${PREMIUM_OFFER} নিলে অংশ নিতে পারবে।`,
      code: 'PREMIUM_ONLY', access });
  const now = liveNowMs();
  const today = dhakaDateStr(now);
  const win = liveWindowFor(today);
  if (now < win.startMs)
    return res.status(403).json({ error: 'লাইভ পরীক্ষা আজ রাত ৮টায় শুরু হবে — রাত ৯টা পর্যন্ত যোগ দেওয়া যাবে।', code: 'LIVE_NOT_OPEN',
      startsAt: new Date(win.startMs).toISOString() });
  const already = state.results.find(r =>
    r.studentId === s.id && r.subject === 'daily-live' && r.liveDate === today);
  if (already)
    return res.status(403).json({ error: 'আজকের লাইভ পরীক্ষা তুমি ইতিমধ্যে দিয়েছো। আগামীকাল রাত ৮টায় আবার দিতে পারবে।',
      code: 'LIVE_ALREADY_DONE' });
  state._staging = state._staging || {};
  // Resume the same single attempt if the app was closed mid-exam — even
  // after 21:00, so a late starter keeps their own 25 minutes.
  const existing = Object.entries(state._staging)
    .find(([, st]) => st.studentId === s.id && st.kind === 'daily-live' && st.liveDate === today);
  if (!existing && now > win.joinEndMs)
    return res.status(403).json({ error: 'আজকের লাইভ পরীক্ষায় যোগ দেওয়ার সময় (রাত ৮টা–৯টা) শেষ। আগামীকাল রাত ৮টায় আবার হবে।',
      code: 'LIVE_CLOSED', tomorrowStartsAt: new Date(win.startMs + 864e5).toISOString() });
  if (existing) {
    const [examId, st] = existing;
    const remainingSec = Math.max(0, Math.round((st.deadlineMs - now) / 1000));
    return res.json({ title: st.title, subject: 'daily-live', examId, liveDate: today,
      resumed: true, durationSec: remainingSec,
      questions: st.questions.map(q => ({ q: q.q, o: q.o })), access, student: pubStudent(s) });
  }
  const questions = dailySetFor(today);
  const qids = questions.map(qidOf);
  // Mark seen so model tests do not immediately repeat these questions.
  const seen = seenMap(s);
  qids.forEach((k, i) => { seen[k] = now + i; });
  s.lastQ = qids; s.lastExamAt = now;
  const examId = id();
  state._staging[examId] = { studentId: s.id, kind: 'daily-live', liveDate: today,
    title: 'প্রতিদিনের লাইভ পরীক্ষা — রাত ৮টা–৯টা', subject: 'daily-live',
    questions, qids, created: now, startedAtMs: now, deadlineMs: now + 25 * 60e3 };
  await save(); // freeUsed untouched: live exam never consumes free tests
  res.json({ title: state._staging[examId].title, subject: 'daily-live', examId,
    liveDate: today, durationSec: 25 * 60,
    questions: questions.map(q => ({ q: q.q, o: q.o })), access, student: pubStudent(s) });
}));
app.post('/api/live/submit', wrap(async (req, res) => {
  const s = needStudent(req, res); if (!s) return;
  const { examId, answers = [] } = req.body || {};
  const st = (state._staging || {})[examId];
  if (!st || st.studentId !== s.id || st.kind !== 'daily-live')
    return res.status(400).json({ error: 'লাইভ পরীক্ষার তথ্য পাওয়া যায়নি।', code: 'LIVE_NOT_FOUND' });
  const dup = state.results.find(r =>
    r.studentId === s.id && r.subject === 'daily-live' && r.liveDate === st.liveDate);
  if (dup) { delete state._staging[examId]; await save();
    return res.status(403).json({ error: 'আজকের লাইভ পরীক্ষা তুমি ইতিমধ্যে জমা দিয়েছো।', code: 'LIVE_ALREADY_DONE' }); }
  const now = liveNowMs();
  const durationSec = Math.min(25 * 60, Math.max(1, Math.round((now - st.startedAtMs) / 1000)));
  let correct = 0, wrong = 0;
  const analysis = st.questions.map((q, i) => {
    const given = answers[i] === undefined ? -1 : answers[i];
    const ok = given === q.a; if (ok) correct++; else if (given >= 0) wrong++;
    return { q: q.q, o: q.o, given, answer: q.a, ok, explanation: q.e || '', src: q.src || '' };
  });
  const result = { id: id(), studentId: s.id, title: st.title, subject: 'daily-live',
    liveDate: st.liveDate, score: correct, total: st.questions.length, correct, wrong,
    durationSec, qids: st.qids, created: new Date(now).toISOString() };
  state.results.push(result);
  delete state._staging[examId];
  await save();
  const status = liveStatusFor(s);
  res.json({ result, analysis, leaderboard: status.leaderboard,
    tomorrowStartsAt: status.tomorrowStartsAt, access: examAccess(s), student: pubStudent(s) });
}));
// Owner controls: on/off + open-to-all vs Premium-only. Admin only.
app.post('/api/admin/live-settings', wrap(async (req, res) => {
  if (!needAdmin(req, res)) return;
  const b = req.body || {};
  state.dailyLive = { enabled: b.enabled !== false, premiumOnly: b.premiumOnly === true };
  await save();
  res.json({ ok: true, dailyLive: dailyLiveSettings() });
}));



// Web Push sender implemented with Node built-in crypto only (no extra
// dependency to bundle): VAPID (RFC 8292, ES256 JWT) + aes128gcm payload
// encryption (RFC 8291). Keys are base64url, same format browsers use.
const b64u = buf => Buffer.from(buf).toString('base64url');
const unb64u = str => Buffer.from(String(str), 'base64url');
function generateVapidKeys() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey(null, 'uncompressed')),
    privateKey: b64u(ecdh.getPrivateKey()) };
}
function hkdfExpand(prk, info, len) {
  const out = []; let prev = Buffer.alloc(0), counter = 1, total = 0;
  while (total < len) {
    prev = crypto.createHmac('sha256', prk)
      .update(Buffer.concat([prev, info, Buffer.from([counter++])])).digest();
    out.push(prev); total += prev.length;
  }
  return Buffer.concat(out).subarray(0, len);
}
const hkdf = (salt, ikm, info, len) =>
  hkdfExpand(crypto.createHmac('sha256', salt).update(ikm).digest(), info, len);
function encryptPushPayload(sub, payloadBuf) {
  const uaPublic = unb64u(sub.keys.p256dh); // 65-byte uncompressed point
  const authSecret = unb64u(sub.keys.auth);
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(null, 'uncompressed');
  const shared = ecdh.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = hkdf(authSecret, shared, keyInfo, 32);
  const salt = crypto.randomBytes(16);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const plain = Buffer.concat([payloadBuf, Buffer.from([2])]); // last-record delimiter
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, ct]);
}
function vapidJwt(endpoint, vapid) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u(JSON.stringify({ aud,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: 'mailto:ajijulhaquenafis2026@gmail.com' }));
  const pub = unb64u(vapid.publicKey);
  const key = crypto.createPrivateKey({ format: 'jwk', key: {
    kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)),
    y: b64u(pub.subarray(33, 65)), d: vapid.privateKey } });
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + claims),
    { key, dsaEncoding: 'ieee-p1363' });
  return head + '.' + claims + '.' + b64u(sig);
}
async function sendPushNotification(sub, payload, vapid) {
  const body = encryptPushPayload(sub, Buffer.from(payload));
  const res = await fetch(sub.endpoint, { method: 'POST',
    headers: { Authorization: `vapid t=${vapidJwt(sub.endpoint, vapid)}, k=${vapid.publicKey}`,
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
      TTL: '3600', Urgency: 'high' },
    body, signal: AbortSignal.timeout(15000) });
  if (!res.ok) { const e = new Error('push service ' + res.status); e.statusCode = res.status; throw e; }
  return res.status;
}

// ---------- Web Push notifications (নোটিফিকেশন) ----------
// Students opt in from inside the app (button tap + browser Allow); the
// subscription is stored additively in state.push inside the existing
// jf_state blob — no existing account/payment/result is ever touched.
// VAPID keys are generated once and kept ONLY in the database (the
// private key is never committed to GitHub or sent to any client; only
// the public key is served). Dead endpoints (404/410) are pruned on send.
function pushState() {
  if (!state.push || typeof state.push !== 'object') state.push = {};
  if (!Array.isArray(state.push.subscriptions)) state.push.subscriptions = [];
  if (!('vapid' in state.push)) state.push.vapid = null;
  if (!('lastLiveReminderDate' in state.push)) state.push.lastLiveReminderDate = null;
  if (!('lastSent' in state.push)) state.push.lastSent = null;
  return state.push;
}
// Returns true when fresh keys were generated (caller must save()).
function ensureVapid() {
  const ps = pushState();
  if (ps.vapid && ps.vapid.publicKey && ps.vapid.privateKey) return false;
  ps.vapid = generateVapidKeys();
  return true;
}
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/, /\.notify\.windows\.com$/];
function validSubscription(sub) {
  if (!sub || typeof sub !== 'object') return null;
  const endpoint = String(sub.endpoint || '');
  if (endpoint.length > 2000) return null;
  let u; try { u = new URL(endpoint); } catch { return null; }
  if (u.protocol !== 'https:' || !PUSH_HOSTS.some(rx => rx.test(u.hostname))) return null;
  const keys = sub.keys || {};
  const b64 = v => typeof v === 'string' && /^[A-Za-z0-9_-]+={0,2}$/.test(v);
  if (!b64(keys.p256dh) || keys.p256dh.length < 80 || keys.p256dh.length > 200) return null;
  if (!b64(keys.auth) || keys.auth.length < 16 || keys.auth.length > 64) return null;
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}
async function sendPushToAll(title, body, url = '/') {
  const ps = pushState();
  ensureVapid();
  const payload = JSON.stringify({ title, body, url, tag: 'job-fighter-bd' });
  const subs = ps.subscriptions.slice();
  let sent = 0, failed = 0;
  const dead = new Set();
  for (let i = 0; i < subs.length; i += 20) { // small parallel batches
    await Promise.all(subs.slice(i, i + 20).map(async rec => {
      try {
        await sendPushNotification(
          { endpoint: rec.endpoint, keys: rec.keys }, payload, ps.vapid);
        sent++;
      } catch (e) {
        failed++;
        if (e && (e.statusCode === 404 || e.statusCode === 410)) dead.add(rec.endpoint);
      }
    }));
  }
  if (dead.size) ps.subscriptions = ps.subscriptions.filter(r => !dead.has(r.endpoint));
  ps.lastSent = { title, body, at: new Date().toISOString(),
    sent, failed, pruned: dead.size };
  return { subscribers: ps.subscriptions.length, sent, failed, pruned: dead.size };
}
app.get('/api/push/public-key', wrap(async (req, res) => {
  if (ensureVapid()) await save(); // first call generates + persists keys
  res.json({ publicKey: pushState().vapid.publicKey });
}));
// Opt-in subscribe. Works signed-in (linked to the student) and from the
// login page (device-only); deduped by endpoint, so re-tapping never
// creates duplicates. A blocked student's token is refused.
app.post('/api/push/subscribe', wrap(async (req, res) => {
  const sub = validSubscription((req.body || {}).subscription);
  if (!sub) return res.status(400).json({ error: 'নোটিফিকেশন তথ্য ঠিক নেই। আবার চেষ্টা করো।', code: 'INVALID_SUBSCRIPTION' });
  let studentId = null;
  if (auth(req, 'student')) {
    const s = needStudent(req, res); if (!s) return;
    studentId = s.id;
  }
  const ps = pushState();
  const existing = ps.subscriptions.find(r => r.endpoint === sub.endpoint);
  if (existing) {
    existing.keys = sub.keys;
    if (studentId) existing.studentId = studentId; // never unlink on anonymous re-subscribe
    existing.updatedAt = new Date().toISOString();
  } else {
    ps.subscriptions.push({ endpoint: sub.endpoint, keys: sub.keys, studentId,
      createdAt: new Date().toISOString() });
  }
  await save();
  res.json({ ok: true, subscribers: ps.subscriptions.length,
    message: 'নোটিফিকেশন চালু হয়েছে ✅ অ্যাপ বন্ধ থাকলেও খবর পৌঁছাবে।' });
}));
app.post('/api/push/unsubscribe', wrap(async (req, res) => {
  const endpoint = String((req.body || {}).endpoint || '');
  if (!endpoint) return res.status(400).json({ error: 'তথ্য ঠিক নেই।', code: 'INVALID_SUBSCRIPTION' });
  const ps = pushState();
  ps.subscriptions = ps.subscriptions.filter(r => r.endpoint !== endpoint);
  await save();
  res.json({ ok: true, subscribers: ps.subscriptions.length });
}));
app.get('/api/admin/push/status', (req, res) => {
  if (!needAdmin(req, res)) return;
  const ps = pushState();
  res.json({ subscribers: ps.subscriptions.length, lastSent: ps.lastSent,
    lastLiveReminderDate: ps.lastLiveReminderDate });
});
app.post('/api/admin/push/send', wrap(async (req, res) => {
  if (!needAdmin(req, res)) return;
  const title = String((req.body || {}).title || '').trim().slice(0, 80);
  const body = String((req.body || {}).body || '').trim().slice(0, 240);
  if (!title || !body)
    return res.status(400).json({ error: 'নোটিফিকেশনের শিরোনাম ও বার্তা দুটোই লিখো।', code: 'PUSH_TEXT_REQUIRED' });
  const r = await sendPushToAll(title, body, '/');
  await save();
  res.json({ ok: true, ...r,
    message: `পাঠানো হয়েছে: ${r.sent}টি সফল, ${r.failed}টি ব্যর্থ।` });
}));
// Automatic daily live-exam reminder. Vercel Hobby cron runs once a day
// sometime within the scheduled hour (UTC), so vercel.json schedules
// 13:00 UTC = 19:00 Asia/Dhaka and it fires between 19:00-19:59 Dhaka —
// always before the 20:00 exam, never at an exact minute. Idempotent:
// one reminder per Dhaka date, only inside the evening window, and not
// when the owner has turned the daily live exam off.
app.get('/api/cron/live-reminder', wrap(async (req, res) => {
  if (process.env.CRON_SECRET &&
      !secretEquals(String(req.headers.authorization || '').replace('Bearer ', ''), process.env.CRON_SECRET))
    return res.status(401).json({ error: 'unauthorized' });
  const now = liveNowMs();
  const today = dhakaDateStr(now);
  const win = liveWindowFor(today);
  const ps = pushState();
  if (!dailyLiveSettings().enabled)
    return res.json({ ok: true, skipped: 'live-disabled', date: today });
  if (ps.lastLiveReminderDate === today)
    return res.json({ ok: true, skipped: 'already-sent', date: today });
  if (now < win.startMs - 65 * 60e3 || now > win.startMs)
    return res.json({ ok: true, skipped: 'outside-window', date: today });
  ps.lastLiveReminderDate = today; // mark first: a retry can never double-send
  const r = await sendPushToAll('🔴 আজ রাত ৮টায় লাইভ পরীক্ষা',
    'Job Fighter BD-তে আজ রাত ৮টা–৯টার মধ্যে যেকোনো সময় লাইভ পরীক্ষায় যোগ দাও — ২৫ প্রশ্ন, ২৫ মিনিট, সবার জন্য খোলা। তৈরি থেকো!', '/');
  await save();
  res.json({ ok: true, date: today, ...r });
}));

// ---------- admin ----------
app.post('/api/admin/setup', wrap(async (req, res) => {
  if (state.admin) return res.status(400).json({ error: 'অ্যাডমিন অ্যাকাউন্ট আগেই খোলা আছে; লগইন করো', code: 'ADMIN_ALREADY_SETUP' });
  const setupKey = process.env.ADMIN_SETUP_KEY;
  if (setupKey && !secretEquals(req.body && req.body.setupKey, setupKey))
    return res.status(403).json({ error: 'সেটআপ কী ভুল হয়েছে। নিজের বানানো সেটআপ শব্দটা ঠিক করে দাও।', code: 'WRONG_SETUP_KEY' });
  const password = req.body && req.body.password;
  const phone = normPhone(req.body && req.body.phone);
  if (!phoneOk(phone)) return res.status(400).json({ error: 'মোবাইল নম্বরটা ঠিক ফরম্যাটে দাও (01 দিয়ে শুরু ১১ সংখ্যা)।', code: 'INVALID_PHONE' });
  if (String(password || '').length < 6) return res.status(400).json({ error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', code: 'PASSWORD_TOO_SHORT' });
  state.admin = { phone, passHash: hash(password), credVersion: 0, photo: '' }; await save();
  res.json({ ok: true, token: token({ role: 'admin', cv: 0 }, sessionDays(req)), ...sessionMeta(req) });
}));
app.post('/api/admin/login', (req, res) => {
  const password = req.body && req.body.password;
  const phone = normPhone(req.body && req.body.phone); // +880/880/spaces/Bangla digits all OK
  if (!phoneOk(phone)) return res.status(400).json({ error: 'মোবাইল নম্বরটা ঠিক ফরম্যাটে দাও (01 দিয়ে শুরু ১১ সংখ্যা)।', code: 'INVALID_PHONE' });
  if (!state.admin) return res.status(400).json({ error: 'এখনো অ্যাডমিন অ্যাকাউন্ট খোলা হয়নি। আগে অ্যাডমিন অ্যাকাউন্ট খুলো।', code: 'ADMIN_NOT_SETUP', needSetup: true });
  if (normPhone(state.admin.phone) !== phone)
    return res.status(401).json({ error: 'এই নম্বরটা অ্যাডমিন নম্বর নয়। অ্যাডমিনের নিজের নম্বরটা দাও।', code: 'NOT_ADMIN_NUMBER' });
  if (!password) return res.status(400).json({ error: 'অ্যাডমিন পাসওয়ার্ড দাও।', code: 'PASSWORD_REQUIRED' });
  if (!verify(password, state.admin.passHash))
    return res.status(401).json({ error: 'অ্যাডমিন পাসওয়ার্ড ভুল হয়েছে। ছাত্র PIN নয়, অ্যাডমিন পাসওয়ার্ড দাও। ভুলে গেলে নিচে "পাসওয়ার্ড ভুলে গেছো?" চাপো।', code: 'WRONG_PASSWORD' });
  res.json({ ok: true, token: token({ role: 'admin', cv: state.admin.credVersion || 0 }, sessionDays(req)), ...sessionMeta(req) });
});
// Admin password recovery: admin number + ADMIN_SETUP_KEY (server env var
// only, timing-safe compare, never exposed to the client) + new password
// twice. Rate-limited per IP+number: 5 wrong attempts lock recovery for
// 15 minutes (normal admin login is NOT locked). Resets only the password
// hash + credVersion (old admin sessions die); every other record —
// students, payments, results, exam sets, admin photo — is preserved.
const recoveryAttempts = new Map();
const RECOVERY_MAX_FAILS = 5, RECOVERY_LOCK_MS = 15 * 60e3;
app.post('/api/admin/recover', wrap(async (req, res) => {
  const b = req.body || {};
  const phone = normPhone(b.phone);
  const newPassword = String(b.newPassword || '');
  if (!phoneOk(phone)) return res.status(400).json({ error: 'মোবাইল নম্বরটা ঠিক ফরম্যাটে দাও (01 দিয়ে শুরু ১১ সংখ্যা)।', code: 'INVALID_PHONE' });
  if (!state.admin) return res.status(400).json({ error: 'এখনো অ্যাডমিন অ্যাকাউন্ট খোলা হয়নি — রিসেটের দরকার নেই, আগে অ্যাডমিন অ্যাকাউন্ট খুলো।', code: 'ADMIN_NOT_SETUP', needSetup: true });
  if (newPassword.length < 6) return res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', code: 'PASSWORD_TOO_SHORT' });
  if (b.confirmPassword !== undefined && String(b.confirmPassword) !== newPassword)
    return res.status(400).json({ error: 'দুইবার নতুন পাসওয়ার্ড এক হয়নি। দুই জায়গায় একই পাসওয়ার্ড দাও।', code: 'PASSWORD_MISMATCH' });
  const setupKey = process.env.ADMIN_SETUP_KEY;
  if (!setupKey) return res.status(503).json({ error: 'সার্ভারে সেটআপ কী বসানো নেই, তাই এভাবে রিসেট করা যাচ্ছে না। হোস্টিংয়ের Environment Variables-এ ADMIN_SETUP_KEY বসাতে হবে।', code: 'RECOVERY_NOT_CONFIGURED' });
  const ip = String(req.headers['x-forwarded-for'] || req.ip || req.socket.remoteAddress || '').split(',')[0].trim();
  const rateKey = ip + '|' + phone;
  const now = Date.now();
  let rate = recoveryAttempts.get(rateKey);
  if (!rate || now - rate.windowStart > RECOVERY_LOCK_MS) { rate = { fails: 0, lockedUntil: 0, windowStart: now }; recoveryAttempts.set(rateKey, rate); }
  if (rate.lockedUntil > now) {
    const mins = Math.ceil((rate.lockedUntil - now) / 60e3);
    return res.status(429).json({ error: `অনেকবার ভুল চেষ্টা হয়েছে। ${mins} মিনিট পরে আবার চেষ্টা করো।`, code: 'RECOVERY_LOCKED' });
  }
  const fail = (status, error, code) => {
    rate.fails++;
    if (rate.fails >= RECOVERY_MAX_FAILS) {
      rate.lockedUntil = now + RECOVERY_LOCK_MS;
      return res.status(429).json({ error: 'অনেকবার ভুল চেষ্টা হয়েছে। ১৫ মিনিট পরে আবার চেষ্টা করো।', code: 'RECOVERY_LOCKED' });
    }
    return res.status(status).json({ error, code });
  };
  if (normPhone(state.admin.phone) !== phone)
    return fail(401, 'এই নম্বরটা অ্যাডমিন নম্বর নয়। অ্যাডমিনের নিজের নম্বরটা দাও।', 'NOT_ADMIN_NUMBER');
  if (!secretEquals(b.setupKey, setupKey))
    return fail(403, 'সেটআপ কী ভুল হয়েছে। নিজের বানানো সেটআপ শব্দটা ঠিক করে দাও।', 'WRONG_SETUP_KEY');
  state.admin.passHash = hash(newPassword);
  state.admin.credVersion = (state.admin.credVersion || 0) + 1;
  state.admin.credUpdatedAt = new Date().toISOString();
  recoveryAttempts.delete(rateKey);
  await save();
  res.json({ ok: true, message: 'অ্যাডমিন পাসওয়ার্ড রিসেট হয়েছে ✅ এখন নতুন পাসওয়ার্ড দিয়ে অ্যাডমিন লগইন করো।' });
}));
app.post('/api/admin/change-password', wrap(async (req, res) => {
  if (!needAdmin(req, res)) return;
  if (!verify(req.body.oldPassword, state.admin.passHash)) return res.status(401).json({ error: 'পুরনো পাসওয়ার্ড ভুল', code: 'WRONG_PASSWORD' });
  if (String(req.body.newPassword || '').length < 6) return res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে', code: 'PASSWORD_TOO_SHORT' });
  state.admin.passHash = hash(req.body.newPassword);
  state.admin.credVersion = (state.admin.credVersion || 0) + 1; // other sessions die
  state.admin.credUpdatedAt = new Date().toISOString();
  await save();
  res.json({ ok: true, token: token({ role: 'admin', cv: state.admin.credVersion }, sessionDays(req)), ...sessionMeta(req) });
}));
// Student PIN reset (admin only): the immediate unblock when a student's
// PIN is rejected. Only the hash changes — status, expiry, payments and
// results are preserved; the student's old sessions are invalidated.
app.post('/api/admin/students/:id/reset-pin', wrap(async (req, res) => {
  if (!needAdmin(req, res)) return;
  const s = state.students.find(x => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: 'শিক্ষার্থী পাওয়া যায়নি', code: 'STUDENT_NOT_FOUND' });
  const pin = normPin((req.body || {}).pin ?? (req.body || {}).newPin);
  const confirm = (req.body || {}).confirmPin;
  if (!/^\d{4,6}$/.test(pin)) return res.status(400).json({ error: 'নতুন PIN ৪–৬ সংখ্যার হতে হবে।', code: 'INVALID_PIN' });
  if (confirm !== undefined && normPin(confirm) !== pin)
    return res.status(400).json({ error: 'দুইবার PIN এক হয়নি। দুই জায়গায় একই PIN দাও।', code: 'PIN_MISMATCH' });
  s.pinHash = hash(pin);
  s.altPinHashes = [];
  s.credVersion = (s.credVersion || 0) + 1;
  s.credUpdatedAt = new Date().toISOString();
  await save();
  res.json({ ok: true, student: pubStudent(s), message: 'PIN রিসেট হয়েছে ✅ শিক্ষার্থীকে নতুন PIN জানিয়ে দাও। আগের PIN আর চলবে না।' });
}));
// Block / unblock a student (admin only). Blocking only flips a flag:
// account, PIN, status, expiry, payments and results are all preserved,
// nothing is ever deleted. A blocked student cannot sign in or use exams
// (needStudent + login/signup reject with ACCOUNT_BLOCKED) until unblocked.
app.post('/api/admin/students/:id/block', wrap(async (req, res) => {
  if (!needAdmin(req, res)) return;
  const s = state.students.find(x => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: 'শিক্ষার্থী পাওয়া যায়নি', code: 'STUDENT_NOT_FOUND' });
  const blocked = (req.body || {}).blocked !== false; // default: block
  s.blocked = blocked;
  s.blockedAt = blocked ? new Date().toISOString() : null;
  await save();
  res.json({ ok: true, student: pubStudent(s),
    message: blocked ? '🚫 শিক্ষার্থীকে ব্লক করা হয়েছে। তার সব তথ্য আগের মতোই আছে।' : '✅ শিক্ষার্থীকে আনব্লক করা হয়েছে। এখন আবার সাইন ইন করতে পারবে।' });
}));
app.post('/api/admin/profile-photo', async (req, res) => {
  if (!needAdmin(req, res)) return; // admin only; students get 401
  const photo = String((req.body || {}).photo ?? '');
  if (photo !== '' && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo))
    return res.status(400).json({ error: 'শুধু ছবি (JPG/PNG/WebP) দেওয়া যাবে' });
  if (photo.length > 700000) return res.status(413).json({ error: 'ছবিটা বেশি বড়; ছোট ছবি দাও' });
  state.admin.photo = photo; // '' removes the photo, AH initials return
  await save();
  res.json({ ok: true, photo: state.admin.photo });
});
app.get('/api/admin/dashboard', wrap(async (req, res) => {
  if (!needAdmin(req, res)) return;
  if (mergeDuplicateStudents()) await save(); // admin list never shows one number twice
  const seenPhones = new Set();
  const students = state.students.map(pubStudent).filter(s => {
    const p = normPhone(s.phone);
    if (!phoneOk(p)) return true;
    if (seenPhones.has(p)) return false;
    seenPhones.add(p); return true;
  });
  const payments = state.payments.slice().reverse().map(p => ({ ...p, student: pubStudent(state.students.find(s => s.id === p.studentId) || { name: '?', phone: '?' }) }));
  const approved = state.payments.filter(p => p.status === 'approved');
  const month = new Date().toISOString().slice(0, 7);
  res.json({
    totals: {
      students: students.length,
      pending: students.filter(s => s.status === 'pending').length,
      active: students.filter(s => s.status === 'active').length,
      premium: students.filter(s => s.premium).length,
      free: students.filter(s => !s.premium).length,
      expired: students.filter(s => s.status === 'expired').length,
      blocked: students.filter(s => s.blocked).length,
      incomeTotal: approved.reduce((a, p) => a + p.amount, 0),
      incomeMonth: approved.filter(p => (p.reviewedAt || p.created).startsWith(month)).reduce((a, p) => a + p.amount, 0),
      results: state.results.length,
    },
    admin: { phone: state.admin ? state.admin.phone : null, photo: state.admin ? (state.admin.photo || '') : '' },
    students, payments,
    dailyLive: { ...dailyLiveSettings(), date: dhakaDateStr(liveNowMs()),
      participants: dailyLeaderboard(dhakaDateStr(liveNowMs()))
        .map(r => ({ ...r, phone: (state.students.find(x => x.id === r.studentId) || {}).phone || '' })) },
    examSets: state.examSets.map(e => ({ ...e, count: e.questions.length })),
    push: { subscribers: pushState().subscriptions.length, lastSent: pushState().lastSent,
      lastLiveReminderDate: pushState().lastLiveReminderDate },
  });
}));
app.post('/api/admin/review', async (req, res) => {
  if (!needAdmin(req, res)) return;
  const p = state.payments.find(x => x.id === req.body.paymentId);
  if (!p) return res.status(404).json({ error: 'রিকোয়েস্ট পাওয়া যায়নি' });
  const s = state.students.find(x => x.id === p.studentId);
  if (req.body.action === 'approve') {
    if (p.status === 'approved') return res.json({ ok: true, alreadyApproved: true }); // one accept = full 30 days, no re-accept needed
    p.status = 'approved'; p.reviewedAt = new Date().toISOString();
    if (s) { s.status = 'active'; const base = s.expiry && new Date(s.expiry) > new Date() ? new Date(s.expiry) : new Date(); s.expiry = new Date(base.getTime() + DAYS * 864e5).toISOString(); }
  } else { p.status = 'rejected'; p.reviewedAt = new Date().toISOString();
    // Rejected Premium request falls back to the free tier (attempts kept),
    // never demotes a currently-active Premium student.
    if (s && studentStatus(s) !== 'active') s.status = (s.expiry && new Date(s.expiry) < new Date()) ? 'expired' : 'free'; }
  await save(); res.json({ ok: true });
});
app.post('/api/admin/exam-sets', async (req, res) => {
  if (!needAdmin(req, res)) return;
  const b = req.body || {};
  const questions = (b.questions || []).filter(q => q.q && Array.isArray(q.o) && q.o.length === 4 && q.a >= 0 && q.a <= 3);
  if (!b.title || !questions.length) return res.status(400).json({ error: 'পরীক্ষার নাম ও অন্তত ১টি সঠিক প্রশ্ন দাও' });
  let set = b.id ? state.examSets.find(e => e.id === b.id) : null;
  const data = { title: b.title, subject: b.subject || 'mixed', durationMin: Number(b.durationMin) || questions.length, negative: Number(b.negative) || 0, status: b.status === 'live' ? 'live' : 'draft', startAt: b.startAt || null, endAt: b.endAt || null, questions };
  if (set) Object.assign(set, data); else { set = { id: id(), created: new Date().toISOString(), ...data }; state.examSets.push(set); }
  await save(); res.json({ ok: true, set: { ...set, count: set.questions.length } });
});
app.delete('/api/admin/exam-sets/:id', async (req, res) => {
  if (!needAdmin(req, res)) return;
  state.examSets = state.examSets.filter(e => e.id !== req.params.id); await save(); res.json({ ok: true });
});


// ---------- public student profile (owner instruction 2026-12-31) ----------
// Any logged-in student can open another student's profile from the daily
// leaderboard. PRIVACY: this response must NEVER contain phone, PIN/hash,
// TrxID/payment or admin-only fields — only public background/stats.
app.get('/api/students/:id/profile', (req, res) => {
  const viewer = needStudent(req, res); if (!viewer) return;
  const sid = (state.mergedInto || {})[req.params.id] || req.params.id;
  const st = state.students.find(x => x.id === sid);
  if (!st) return res.status(404).json({ error: 'শিক্ষার্থী পাওয়া যায়নি', code: 'STUDENT_NOT_FOUND' });
  const mine = state.results.filter(r => r.studentId === st.id)
    .slice().sort((a, b) => String(b.created).localeCompare(String(a.created)));
  const live = mine.filter(r => r.subject === 'daily-live');
  const totQ = mine.reduce((a, r) => a + (r.total || 0), 0);
  const totC = mine.reduce((a, r) => a + (typeof r.correct === 'number' ? r.correct : (r.score || 0)), 0);
  const best = mine.reduce((b, r) => {
    const pct = r.total ? Math.round((r.score || 0) / r.total * 100) : 0;
    return (!b || pct > b.pct) ? { score: r.score, total: r.total, pct } : b;
  }, null);
  const premium = studentStatus(st) === 'active';
  res.json({ profile: {
    id: st.id, name: st.name, photo: st.photo || '',
    premium, badge: premium ? 'Premium' : 'Free',
    expiry: premium ? (st.expiry || null) : null,
    joined: st.created || null,
    totalExams: mine.length, liveExams: live.length,
    avgAccuracy: totQ ? Math.round(totC / totQ * 100) : null,
    best,
    recentResults: mine.slice(0, 10).map(r => ({ title: r.title, subject: r.subject,
      score: r.score, total: r.total, created: r.created, liveDate: r.liveDate || null })),
    isMe: viewer.id === st.id,
  } });
});
app.use('/api', (req, res) => res.status(404).json({ error: 'পাওয়া যায়নি', code: 'NOT_FOUND' }));

app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
const ready = initDb();
if (require.main === module) ready.then(() => app.listen(PORT, () => console.log('Job Fighter BD চলছে: http://localhost:' + PORT)));
module.exports = { app, ready,
  _test: { dailySetFor, liveWindowFor, dhakaDateStr, dailyLeaderboard, generateVapidKeys, encryptPushPayload, vapidJwt, pickNoRepeat, BANK } };

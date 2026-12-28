// Job Fighter BD — free-hosting edition
// One Node server: serves the Bengali frontend + secure JSON API.
// Data: Postgres (Supabase/Neon free) via DATABASE_URL, or local data.json fallback for testing.
// Passwords/PINs are stored only as scrypt hashes; admin data never goes to student clients.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const BANK = require('./questions');
const ICONS = require('./icons'); // PWA icons as base64 text (snapshot push is text-only)

const PORT = process.env.PORT || 3000;
const SECRET = process.env.APP_SECRET || 'dev-secret-change-me';
const PAY_NUMBER = process.env.PAY_NUMBER || '01760655353';
const PRICE = 100, DAYS = 30;
const DATA_FILE = path.join(__dirname, 'data.json');

let state = { admin: null, students: [], payments: [], examSets: [], results: [] };
let pool = null;

async function initDb() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
    await pool.query(`CREATE TABLE IF NOT EXISTS jf_state (id int PRIMARY KEY, data jsonb NOT NULL)`);
    const r = await pool.query('SELECT data FROM jf_state WHERE id=1');
    if (r.rows[0]) state = Object.assign(state, r.rows[0].data);
    console.log('Database: Postgres (DATABASE_URL)');
  } else if (fs.existsSync(DATA_FILE)) {
    state = Object.assign(state, JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
    console.log('Database: local data.json (set DATABASE_URL for production)');
  }
}
// Persistence: save() writes immediately and MUST be awaited before responding.
// (The old debounced/unawaited save could be lost when a serverless function
// froze after the response, e.g. an admin approval reverting to pending.)
async function save() {
  if (pool) await pool.query('INSERT INTO jf_state(id,data) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET data=$1', [JSON.stringify(state)]);
  else fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2));
}
// Reload latest state from Neon before each API request so a warm serverless
// instance never serves/overwrites stale state (approval seen everywhere).
async function reloadState() {
  if (!pool) return;
  const r = await pool.query('SELECT data FROM jf_state WHERE id=1');
  if (r.rows[0]) state = Object.assign({ admin: null, students: [], payments: [], examSets: [], results: [] }, r.rows[0].data);
}

// ---------- helpers ----------
const id = () => crypto.randomBytes(8).toString('hex');
function hash(pw) { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + crypto.scryptSync(String(pw), s, 32).toString('hex'); }
function verify(pw, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [s, h] = stored.split(':');
  const calc = crypto.scryptSync(String(pw), s, 32);
  return crypto.timingSafeEqual(calc, Buffer.from(h, 'hex'));
}
function token(payload) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 7 * 864e5 })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return body + '.' + sig;
}
function auth(req, role) {
  const t = (req.headers.authorization || '').replace('Bearer ', '');
  const [body, sig] = t.split('.');
  if (!body || crypto.createHmac('sha256', SECRET).update(body).digest('base64url') !== sig) return null;
  const p = JSON.parse(Buffer.from(body, 'base64url').toString());
  if (p.exp < Date.now() || (role && p.role !== role)) return null;
  return p;
}
// Phone/PIN normalization: users (and browser autofill) may enter +880…,
// 880…, spaces/dashes, or Bengali digits (০১৭…). All must match the stored
// canonical 01XXXXXXXXX number, otherwise sign-in fails with "নম্বর বা PIN ভুল"
// even though the number is right. PINs stay strings so leading zeros survive.
const bnDigits = s => String(s ?? '').replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d));
function normPhone(p) {
  let d = bnDigits(p).replace(/[\s\-()]/g, '');
  if (d.startsWith('+880')) d = '0' + d.slice(4);
  else if (d.startsWith('00880')) d = '0' + d.slice(5);
  else if (/^8801[3-9]\d{8}$/.test(d)) d = '0' + d.slice(3);
  return d;
}
const normPin = p => bnDigits(p).replace(/\s/g, '');
const phoneOk = p => /^01[3-9]\d{8}$/.test(normPhone(p));
const findStudentByPhone = phone => state.students.find(x => normPhone(x.phone) === normPhone(phone));
function studentStatus(s) {
  if (s.status === 'active' && s.expiry && new Date(s.expiry) < new Date()) return 'expired';
  return s.status;
}
function pubStudent(s) {
  return { id: s.id, name: s.name, phone: s.phone, photo: s.photo || '', status: studentStatus(s), expiry: s.expiry || null, created: s.created };
}
function shuffle(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use('/api', async (req, res, next) => { try { await reloadState(); } catch (e) { console.error('reload error', e.message); } next(); });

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
const needStudent = (req, res) => { const a = auth(req, 'student'); if (!a) { res.status(401).json({ error: 'আবার সাইন ইন করো' }); return null; } const s = state.students.find(x => x.id === a.id); if (!s) { res.status(401).json({ error: 'অ্যাকাউন্ট পাওয়া যায়নি' }); return null; } return s; };
const needAdmin = (req, res) => { const a = auth(req, 'admin'); if (!a) { res.status(401).json({ error: 'অ্যাডমিন লগইন দরকার' }); return null; } return a; };

app.get('/api/config', (req, res) => res.json({ payNumber: PAY_NUMBER, price: PRICE, days: DAYS, adminSetup: !!state.admin }));

// ---------- student auth & paid sign-up ----------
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
  let s = findStudentByPhone(phone);
  if (s && !verify(pin, s.pinHash)) return res.status(400).json({ error: 'এই নম্বরে অ্যাকাউন্ট আছে; সঠিক PIN দাও বা সাইন ইন করো' });
  if (!s) { s = { id: id(), name, phone, pinHash: hash(pin), photo: '', status: 'pending', expiry: null, created: new Date().toISOString() }; state.students.push(s); }
  s.name = name; s.phone = phone; if (studentStatus(s) !== 'active') s.status = 'pending'; // never demote an active (paid) student
  state.payments.push({ id: id(), studentId: s.id, method, sender, trxid: String(trxid).trim(), amount: PRICE, status: 'pending', created: new Date().toISOString() });
  await await save();
  res.json({ ok: true, token: token({ role: 'student', id: s.id }), student: pubStudent(s), message: 'রিকোয়েস্ট পেন্ডিং আছে। অ্যাডমিন যাচাই করে অ্যাকসেপ্ট করলেই পরীক্ষা দিতে পারবে।' });
}));
app.post('/api/login', wrap(async (req, res) => {
  const phone = normPhone(req.body && req.body.phone), pin = normPin(req.body && req.body.pin);
  const s = findStudentByPhone(phone);
  if (!s || !verify(pin, s.pinHash)) return res.status(401).json({ error: 'নম্বর বা PIN ভুল। ছাত্র অ্যাকাউন্টের PIN দাও (অ্যাডমিন পাসওয়ার্ড নয়)।' });
  res.json({ ok: true, token: token({ role: 'student', id: s.id }), student: pubStudent(s) });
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
function requireActive(req, res) {
  const s = needStudent(req, res); if (!s) return null;
  const st = studentStatus(s);
  if (st !== 'active') { res.status(403).json({ error: st === 'expired' ? 'মেয়াদ শেষ। আবার ১০০ টাকা পাঠিয়ে নবায়ন করো।' : 'অ্যাকাউন্ট এখনো পেন্ডিং। অ্যাডমিন অ্যাকসেপ্ট করলে পরীক্ষা দিতে পারবে।', status: st }); return null; }
  return s;
}
app.get('/api/exams', (req, res) => {
  const s = requireActive(req, res); if (!s) return;
  const now = new Date();
  const live = state.examSets.filter(e => e.status === 'live' && (!e.startAt || new Date(e.startAt) <= now) && (!e.endAt || new Date(e.endAt) >= now))
    .map(e => ({ id: e.id, title: e.title, subject: e.subject, count: e.questions.length, durationMin: e.durationMin, negative: e.negative }));
  const mine = state.results.filter(r => r.studentId === s.id).slice(-20).reverse();
  // Additive only: question-bank sizes for the subject cards (old clients ignore this).
  const banks = { bangla: BANK.bangla.length, english: BANK.english.length, gk: BANK.gk.length, math: BANK.math.length };
  banks.mixed = banks.bangla + banks.english + banks.gk + banks.math;
  res.json({ live, results: mine, banks });
});
app.post('/api/exams/start', async (req, res) => {
  const s = requireActive(req, res); if (!s) return;
  const { subject = 'mixed', count = 10, setId } = req.body || {};
  let questions, title;
  if (setId) {
    const set = state.examSets.find(e => e.id === setId && e.status === 'live');
    if (!set) return res.status(404).json({ error: 'পরীক্ষা পাওয়া যায়নি' });
    questions = set.questions; title = set.title;
    return res.json({ title, subject: set.subject, durationMin: set.durationMin, negative: set.negative, setId, questions: questions.map(q => ({ q: q.q, o: q.o })) , _key: undefined, _answers: undefined, examToken: token({ role: 'exam', sid: s.id, setId }) });
  }
  // Subject-wise tests draw only from that subject's bank; 'mixed' draws
  // evenly across all four banks. Answers stay server-side in _staging.
  const SUBJECTS = ['bangla', 'english', 'gk', 'math', 'mixed'];
  const subj = SUBJECTS.includes(subject) ? subject : 'mixed';
  const n = [10, 15, 25].includes(Number(count)) ? Number(count) : 10;
  if (subj === 'mixed') {
    const pools = ['bangla', 'english', 'gk', 'math'].map(k => shuffle(BANK[k]));
    questions = [];
    for (let i = 0; questions.length < n; i++)
      for (const pool of pools) { if (pool[i] && questions.length < n) questions.push(pool[i]); }
    questions = shuffle(questions);
  } else {
    questions = shuffle(BANK[subj]).slice(0, Math.min(n, BANK[subj].length));
  }
  title = { bangla: 'বাংলা', english: 'ইংরেজি', gk: 'সাধারণ জ্ঞান', math: 'গণিত', mixed: 'সব বিষয় একত্রে (মিশ্র)' }[subj] + ' মডেল টেস্ট';
  // store the exact questions server-side in the signed token id map (kept in results staging)
  const examId = id();
  state._staging = state._staging || {};
  state._staging[examId] = { studentId: s.id, title, subject: subj, questions, created: Date.now() };
  await await save();
  res.json({ title, subject: subj, examId, questions: questions.map(q => ({ q: q.q, o: q.o })) });
});
app.post('/api/exams/submit', async (req, res) => {
  const s = requireActive(req, res); if (!s) return;
  const { examId, setId, answers = [], negative = 0 } = req.body || {};
  let questions, title, subject;
  if (setId) { const set = state.examSets.find(e => e.id === setId); if (!set) return res.status(404).json({ error: 'পরীক্ষা পাওয়া যায়নি' }); questions = set.questions; title = set.title; subject = set.subject; }
  else {
    const st = (state._staging || {})[examId];
    if (!st || st.studentId !== s.id) return res.status(400).json({ error: 'পরীক্ষার তথ্য পাওয়া যায়নি, আবার শুরু করো' });
    questions = st.questions; title = st.title; subject = st.subject; delete state._staging[examId];
  }
  let correct = 0, wrong = 0;
  const analysis = questions.map((q, i) => {
    const given = answers[i] === undefined ? -1 : answers[i];
    const ok = given === q.a; if (ok) correct++; else if (given >= 0) wrong++;
    return { q: q.q, o: q.o, given, answer: q.a, ok, explanation: q.e || '' };
  });
  const score = Math.round((correct - wrong * Number(negative || 0)) * 100) / 100;
  const result = { id: id(), studentId: s.id, title, subject, score, total: questions.length, correct, wrong, created: new Date().toISOString() };
  state.results.push(result); await save();
  res.json({ result, analysis });
});


// ---------- weekly leaderboard (Asia/Dhaka week, Mon-Sun) ----------
function dhakaWeek(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(now);
  const get = t => parts.find(x => x.type === t).value;
  const dow = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[get('weekday')];
  // Dhaka midnight = UTC-6h (no DST in Bangladesh)
  const start = new Date(Date.UTC(+get('year'), +get('month') - 1, +get('day') - dow) - 6 * 3600e3);
  return { start, end: new Date(start.getTime() + 7 * 864e5) };
}
function weeklyLeaderboard() {
  const { start, end } = dhakaWeek();
  const by = new Map();
  for (const r of state.results) {
    const d = new Date(r.created);
    if (d < start || d >= end) continue;
    const e = by.get(r.studentId) || { studentId: r.studentId, points: 0, exams: 0, correct: 0, total: 0 };
    e.points += (typeof r.correct === 'number' ? r.correct : (r.score || 0));
    e.correct += (r.correct || 0); e.total += (r.total || 0); e.exams++;
    by.set(r.studentId, e);
  }
  const rows = [...by.values()].map(e => {
    const st = state.students.find(x => x.id === e.studentId);
    return { studentId: e.studentId, name: st ? st.name : 'শিক্ষার্থী', photo: st ? (st.photo || '') : '',
      points: e.points, exams: e.exams, avg: e.total ? Math.round(e.correct / e.total * 100) : 0 };
  }).sort((a, b) => b.points - a.points || b.avg - a.avg || b.exams - a.exams)
    .map((r, i) => ({ rank: i + 1, ...r }));
  return { weekStart: start.toISOString(), weekEnd: new Date(end.getTime() - 1).toISOString(), rows };
}
app.get('/api/leaderboard', (req, res) => {
  const s = needStudent(req, res); if (!s) return;
  const lb = weeklyLeaderboard();
  res.json({ weekStart: lb.weekStart, weekEnd: lb.weekEnd,
    top: lb.rows.slice(0, 10).map(({ studentId, ...r }) => r),
    me: (() => { const m = lb.rows.find(r => r.studentId === s.id); return m ? (({ studentId, ...r }) => r)(m) : null; })() });
});

// ---------- admin ----------
app.post('/api/admin/setup', async (req, res) => {
  if (state.admin) return res.status(400).json({ error: 'অ্যাডমিন অ্যাকাউন্ট আগেই খোলা আছে; লগইন করো' });
  const setupKey = process.env.ADMIN_SETUP_KEY;
  if (setupKey && req.body.setupKey !== setupKey) return res.status(403).json({ error: 'সেটআপ কী ভুল' });
  const password = req.body && req.body.password;
  const phone = normPhone(req.body && req.body.phone);
  if (!phoneOk(phone) || String(password || '').length < 6) return res.status(400).json({ error: 'সঠিক নম্বর ও কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দাও' });
  state.admin = { phone, passHash: hash(password) }; await save();
  res.json({ ok: true, token: token({ role: 'admin' }) });
});
app.post('/api/admin/login', (req, res) => {
  const password = req.body && req.body.password;
  const phone = normPhone(req.body && req.body.phone);
  if (!state.admin) return res.status(400).json({ error: 'আগে অ্যাডমিন অ্যাকাউন্ট খুলতে হবে', needSetup: true });
  if (normPhone(state.admin.phone) !== phone || !verify(password, state.admin.passHash)) return res.status(401).json({ error: 'নম্বর বা পাসওয়ার্ড ভুল' });
  res.json({ ok: true, token: token({ role: 'admin' }) });
});
app.post('/api/admin/change-password', async (req, res) => {
  if (!needAdmin(req, res)) return;
  if (!verify(req.body.oldPassword, state.admin.passHash)) return res.status(401).json({ error: 'পুরনো পাসওয়ার্ড ভুল' });
  if (String(req.body.newPassword || '').length < 6) return res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে' });
  state.admin.passHash = hash(req.body.newPassword); await save(); res.json({ ok: true });
});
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
app.get('/api/admin/dashboard', (req, res) => {
  if (!needAdmin(req, res)) return;
  const students = state.students.map(pubStudent);
  const payments = state.payments.slice().reverse().map(p => ({ ...p, student: pubStudent(state.students.find(s => s.id === p.studentId) || { name: '?', phone: '?' }) }));
  const approved = state.payments.filter(p => p.status === 'approved');
  const month = new Date().toISOString().slice(0, 7);
  res.json({
    totals: {
      students: students.length,
      pending: students.filter(s => s.status === 'pending').length,
      active: students.filter(s => s.status === 'active').length,
      expired: students.filter(s => s.status === 'expired').length,
      incomeTotal: approved.reduce((a, p) => a + p.amount, 0),
      incomeMonth: approved.filter(p => (p.reviewedAt || p.created).startsWith(month)).reduce((a, p) => a + p.amount, 0),
      results: state.results.length,
    },
    admin: { phone: state.admin ? state.admin.phone : null, photo: state.admin ? (state.admin.photo || '') : '' },
    students, payments, leaderboard: weeklyLeaderboard(),
    examSets: state.examSets.map(e => ({ ...e, count: e.questions.length })),
  });
});
app.post('/api/admin/review', async (req, res) => {
  if (!needAdmin(req, res)) return;
  const p = state.payments.find(x => x.id === req.body.paymentId);
  if (!p) return res.status(404).json({ error: 'রিকোয়েস্ট পাওয়া যায়নি' });
  const s = state.students.find(x => x.id === p.studentId);
  if (req.body.action === 'approve') {
    if (p.status === 'approved') return res.json({ ok: true, alreadyApproved: true }); // one accept = full 30 days, no re-accept needed
    p.status = 'approved'; p.reviewedAt = new Date().toISOString();
    if (s) { s.status = 'active'; const base = s.expiry && new Date(s.expiry) > new Date() ? new Date(s.expiry) : new Date(); s.expiry = new Date(base.getTime() + DAYS * 864e5).toISOString(); }
  } else { p.status = 'rejected'; p.reviewedAt = new Date().toISOString(); if (s && studentStatus(s) !== 'active') s.status = 'rejected'; }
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

app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
const ready = initDb();
if (require.main === module) ready.then(() => app.listen(PORT, () => console.log('Job Fighter BD চলছে: http://localhost:' + PORT)));
module.exports = { app, ready };

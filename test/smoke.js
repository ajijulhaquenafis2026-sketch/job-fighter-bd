// Smoke test: signup(pending) -> exam blocked -> admin setup/login -> approve -> exam -> submit -> live set
const { spawn } = require('child_process');
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
try { fs.unlinkSync(path.join(root, 'data.json')); } catch {}
const srv = spawn('node', ['server.js'], { cwd: root, env: { ...process.env, PORT: 3456, APP_SECRET: 'test-secret', ADMIN_SETUP_KEY: 'setup123' } });
const B = 'http://localhost:3456';
const wait = ms => new Promise(r => setTimeout(r, ms));
async function call(p, body, token, method) {
  const r = await fetch(B + p, { method: method || (body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token || '') },
    body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}
let fails = 0;
const check = (name, cond) => { console.log((cond ? 'PASS' : 'FAIL') + ' ' + name); if (!cond) fails++; };
(async () => {
  await wait(1200);
  const home = await fetch(B + '/'); check('homepage serves', home.status === 200 && (await home.text()).includes('Job Fighter'));
  const cfg = await call('/api/config'); check('config pay number', cfg.data.payNumber === '01760655353');
  const su = await call('/api/signup', { name: 'টেস্ট শিক্ষার্থী', phone: '01812345678', pin: '1234', method: 'bKash', sender: '01812345678', trxid: 'TESTTRX001' });
  check('signup pending', su.status === 200 && su.data.student.status === 'pending');
  const dup = await call('/api/signup', { name: 'x', phone: '01912345678', pin: '1234', method: 'Nagad', sender: '01912345678', trxid: 'TESTTRX001' });
  check('duplicate TrxID blocked', dup.status === 400);
  const blocked = await call('/api/exams/start', { subject: 'gk', count: 10 }, su.data.token);
  check('pending student exam blocked', blocked.status === 403);
  const badSetup = await call('/api/admin/setup', { phone: '01760655353', password: 'adminpass', setupKey: 'wrong' });
  check('admin setup wrong key denied', badSetup.status === 403);
  const setup = await call('/api/admin/setup', { phone: '01760655353', password: 'adminpass', setupKey: 'setup123' });
  check('admin setup ok', setup.status === 200 && !!setup.data.token);
  const badLogin = await call('/api/admin/login', { phone: '01760655353', password: 'wrongpass' });
  check('admin wrong password denied', badLogin.status === 401);
  const dash = await call('/api/admin/dashboard', null, setup.data.token);
  check('dashboard sees payment', dash.data.payments.length === 1 && dash.data.totals.pending === 1);
  const noAdmin = await call('/api/admin/dashboard', null, su.data.token);
  check('student cannot see dashboard', noAdmin.status === 401);
  const approve = await call('/api/admin/review', { paymentId: dash.data.payments[0].id, action: 'approve' }, setup.data.token);
  check('approve ok', approve.status === 200);
  const me = await call('/api/me', null, su.data.token);
  check('student active + expiry ~30d', me.data.student.status === 'active' && !!me.data.student.expiry);
  const start = await call('/api/exams/start', { subject: 'mixed', count: 10 }, su.data.token);
  check('exam start 10 questions, no answers leaked', start.data.questions.length === 10 && start.data.questions.every(q => q.a === undefined));
  const submit = await call('/api/exams/submit', { examId: start.data.examId, answers: new Array(10).fill(0), negative: 0.25 }, su.data.token);
  check('submit gives result+analysis', submit.data.analysis.length === 10 && typeof submit.data.result.score === 'number');
  const BANK = require('../questions');
  check('each subject bank has 50+ unique questions', ['bangla', 'english', 'gk', 'math'].every(k =>
    BANK[k].length >= 50 && new Set(BANK[k].map(q => q.q)).size === BANK[k].length &&
    BANK[k].every(q => q.o.length === 4 && q.a >= 0 && q.a <= 3 && !!q.e)));
  for (const subj of ['bangla', 'english', 'gk', 'math']) {
    const s25 = await call('/api/exams/start', { subject: subj, count: 25 }, su.data.token);
    const bankQs = new Set(BANK[subj].map(q => q.q));
    check(`subject-wise ${subj}: 25 questions, all from ${subj} bank`,
      s25.data.subject === subj && s25.data.questions.length === 25 &&
      s25.data.questions.every(q => bankQs.has(q.q) && q.a === undefined));
  }
  const mixed25 = await call('/api/exams/start', { subject: 'mixed', count: 25 }, su.data.token);
  const perBank = ['bangla', 'english', 'gk', 'math'].map(k =>
    mixed25.data.questions.filter(q => BANK[k].some(b => b.q === q.q)).length);
  check('mixed: 25 questions drawn from all 4 subjects',
    mixed25.data.subject === 'mixed' && mixed25.data.questions.length === 25 && perBank.every(c => c >= 5));
  const examsList = await call('/api/exams', null, su.data.token);
  check('bank counts exposed for subject cards', examsList.data.banks && examsList.data.banks.mixed >= 200);
  const set = await call('/api/admin/exam-sets', { title: 'লাইভ টেস্ট ১', subject: 'gk', durationMin: 5, negative: 0, status: 'live',
    questions: [{ q: 'রাজধানী কোনটি?', o: ['ঢাকা', 'খুলনা', 'বরিশাল', 'রংপুর'], a: 0, e: 'ঢাকা।' }] }, setup.data.token);
  check('admin creates live set', set.status === 200);
  const exams = await call('/api/exams', null, su.data.token);
  check('student sees live set', exams.data.live.length === 1);
  const wrongPin = await call('/api/login', { phone: '01812345678', pin: '9999' });
  check('student wrong PIN denied', wrongPin.status === 401);
  srv.kill();
  try { fs.unlinkSync(path.join(root, 'data.json')); } catch {}
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); srv.kill(); process.exit(1); });

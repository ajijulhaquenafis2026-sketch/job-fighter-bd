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
  const home = await fetch(B + '/'); const homeText = await home.text();
  check('homepage serves', home.status === 200 && homeText.includes('Job Fighter'));
  check('homepage links manifest + theme-color + apple-touch-icon',
    homeText.includes('rel="manifest"') && homeText.includes('/manifest.webmanifest') &&
    homeText.includes('name="theme-color"') && homeText.includes('apple-touch-icon'));
  check('no data-URI favicon override, versioned PNG favicons', !homeText.includes('id="favicon"') && homeText.includes('/icons/icon-192.png?v=2'));
  const man = await fetch(B + '/manifest.webmanifest');
  const manJson = await man.json().catch(() => ({}));
  check('manifest serves PWA fields', man.status === 200 &&
    (man.headers.get('content-type') || '').includes('manifest') &&
    manJson.name === 'Job Fighter BD' && manJson.short_name === 'Job Fighter BD' &&
    manJson.start_url === '/' && manJson.display === 'standalone' &&
    manJson.icons.some(i => i.sizes === '192x192' && i.src.includes('?v=2')) && manJson.icons.some(i => i.sizes === '512x512') && manJson.icons.some(i => i.sizes === '144x144') && manJson.icons.some(i => i.sizes === '384x384'));
  const sw = await fetch(B + '/sw.js'); const swText = await sw.text();
  check('service worker serves, bypasses /api/', sw.status === 200 &&
    (sw.headers.get('content-type') || '').includes('javascript') &&
    sw.headers.get('service-worker-allowed') === '/' && swText.includes("startsWith('/api/')"));
  for (const [p, dim] of [['/icons/icon-144.png?v=2', 144], ['/icons/icon-192.png?v=2', 192],
                          ['/icons/icon-384.png?v=2', 384], ['/icons/icon-512.png?v=2', 512],
                          ['/icons/icon-maskable-512.png?v=2', 512], ['/icons/apple-touch-icon.png?v=2', 180]]) {
    const r = await fetch(B + p); const buf = Buffer.from(await r.arrayBuffer());
    check(`icon ${p} is ${dim}x${dim} PNG`, r.status === 200 &&
      (r.headers.get('content-type') || '').includes('image/png') &&
      buf.slice(1, 4).toString() === 'PNG' && buf.readUInt32BE(16) === dim && buf.readUInt32BE(20) === dim);
  }
  const appJs = await (await fetch(B + '/app.js')).text();
  check('install UI wired (button + beforeinstallprompt + SW register)',
    appJs.includes('হোম স্ক্রিনে অ্যাড করো') && appJs.includes('beforeinstallprompt') &&
    appJs.includes("serviceWorker.register('/sw.js'") && appJs.includes('Opera Mini'));
  check('animated logo splash on initial load (logo/title/sub/slogan/bar/dots)', 
    homeText.includes('id="splash"') && homeText.includes('splash-logo-wrap') &&
    homeText.includes('Job Fighter <span class="bd">BD</span>') &&
    homeText.includes('সরকারি চাকরির প্রস্তুতি') && homeText.includes('তোমার স্বপ্ন আমাদের সমর্থন') &&
    homeText.includes('splash-bar') && homeText.includes('splash-dots') &&
    homeText.includes('@keyframes splashIn') && homeText.includes('@keyframes splashPulse'));
  check('splash never blocks app (CSS failsafe + noscript + timed hide + boot hook)', 
    homeText.includes('@keyframes splashFailsafe') && homeText.includes('<noscript>') &&
    homeText.includes('window.__jfHideSplash') && homeText.includes('setTimeout(hide, failsafe)') &&
    appJs.includes('window.__jfHideSplash()') && !appJs.includes('id="splash"'));
  check('splash respects prefers-reduced-motion (static/short)', 
    homeText.includes('@media(prefers-reduced-motion:reduce)') && homeText.includes('reduced ? 350 : 1600'));
  check('manifest + theme-color match splash green, SW cache v4', 
    manJson.background_color === '#073d1c' && manJson.theme_color === '#0d5c2e' &&
    homeText.includes('<meta name="theme-color" content="#0d5c2e">') &&
    homeText.includes('/manifest.webmanifest?v=3') && swText.includes('job-fighter-bd-v4') && swText.includes('isCode'));
  const styleCss = await (await fetch(B + '/style.css')).text();
  check('branded loading overlay (logo ring + লোড হচ্ছে + aria + finally hide)', 
    appJs.includes('loadingOverlay') && appJs.includes('লোড হচ্ছে') &&
    appJs.includes("setAttribute('role', 'status')") && appJs.includes("setAttribute('aria-busy', 'true')") &&
    appJs.includes('async function withLoading') && appJs.includes('finally { hideLoading()') &&
    styleCss.includes('#loadingOverlay.show') && styleCss.includes('@keyframes loadingSpin') &&
    styleCss.includes('.loading-ring img'));
  check('loading wired to login/signup/submit/accept/reject/refresh, double-submit blocked', 
    appJs.includes("api('/api/login'") && appJs.includes("api('/api/signup'") &&
    appJs.includes("withLoading(() => api('/api/exams/submit'") &&
    appJs.includes("action: 'approve'") && appJs.includes("action: 'reject'") &&
    appJs.includes('withLoading(() => viewStatus()') && appJs.includes('withLoading(() => viewAdmin(), b)') &&
    appJs.includes('if (btn && btn.disabled) return') && appJs.includes('if (submitting) return'));
  check('loading overlay respects prefers-reduced-motion', 
    styleCss.includes('@media(prefers-reduced-motion:reduce)') && styleCss.includes('.loading-ring::before{border-top-color:#ffd21f}'));

  check('admin dashboard redesign markup + styles (sidebar/stat/chart/support/footer)',
    ['ড্যাশবোর্ড','পেমেন্ট রিকোয়েস্ট','শিক্ষার্থী ম্যানেজমেন্ট','পরীক্ষা ও প্রশ্ন','নোটিশ','রিপোর্ট','সেটিংস','সাহায্য','লগআউট',
     'মোট শিক্ষার্থী','পেন্ডিং আবেদন','সক্রিয় শিক্ষার্থী','মেয়াদ শেষ','বিস্তারিত দেখুন','আয়ের সারসংক্ষেপ','এই মাসের আয়','মোট আয়',
     'সাম্প্রতিক নোটিশ','দ্রুত কার্যক্রম','সহায়তা কেন্দ্র','তোমার স্বপ্ন','আমাদের সমর্থন','সরকারি চাকরির প্রস্তুতি','© 2026 Job Fighter BD']
      .every(x => appJs.includes(x)) &&
    ['.adm-sidebar','.adm-stat.blue','.adm-stat.green','.adm-stat.orange','.adm-stat.purple','.adm-chart','@media(max-width:720px)']
      .every(x => styleCss.includes(x)));
  check('no sample numbers from reference image hardcoded',
    !['2,480','2,320','২৪৮০','২৩২০'].some(x => appJs.includes(x)));
  check('WhatsApp support (logo svg + number + wa.me) for admin and students',
    appJs.includes('01867456666') && appJs.includes('https://wa.me/8801867456666') &&
    appJs.includes('যেকোনো সহযোগিতার জন্য') && appJs.includes('waSupportHTML') &&
    (appJs.match(/waSupportHTML\(/g) || []).length >= 6 && styleCss.includes('.wa-btn'));
  check('login page compact scenic design (sky/Minar/flag/leaves/card/wa/install kept)',
    ['scenic-login','sl-header','sl-sky','Shaheed Minar','Bangladesh flag','sl-logo','sl-title',
     'সরকারি চাকরির প্রস্তুতি','প্রতিদিন মডেল টেস্ট • MCQ প্র্যাকটিস','মোবাইল নম্বর','PHONE_SVG','LOCK_SVG',
     '01XXXXXXXXX','আপনার PIN','সাইন ইন করুন','অথবা','sl-dashed',
     'মাত্র ${bn(cfg.price)} টাকায় ${bn(cfg.days)} দিন',
     'অ্যাডমিন লগইন','sl-wa','হোয়াটসঅ্যাপ সাপোর্ট','sl-wave','installBtnHTML()']
      .every(x => appJs.includes(x)) &&
    !appJs.includes('official-login') &&
    ['.scenic-login','.sl-sky','.sl-pill','.sl-card','.sl-dashed','.sl-wa','.sl-wave',
     '.scenic-login .install-btn','body.login-mode'].every(x => styleCss.includes(x)));
  check('sign-in regression guards (PIN no admin-password autofill, eye, Enter, normalize, timeout, SW network-first code)',
    appJs.includes('name="student-pin"') && appJs.includes('autocomplete="off"') &&
    !appJs.includes('autocomplete="current-password"') &&
    appJs.includes('id="pinEye"') && appJs.includes("e.key === 'Enter'") &&
    appJs.includes('function normPhone') && appJs.includes('AbortController') &&
    appJs.includes('viewLogin(loginMsg)') && styleCss.includes('.pin-eye') &&
    swText.includes("job-fighter-bd-v4") && swText.includes('isCode'));
  const cfg = await call('/api/config'); check('config pay number', cfg.data.payNumber === '01760655353');
  const su = await call('/api/signup', { name: 'টেস্ট শিক্ষার্থী', phone: '01812345678', pin: '1234', method: 'bKash', sender: '01812345678', trxid: 'TESTTRX001' });
  check('signup pending', su.status === 200 && su.data.student.status === 'pending');
  // Regression: PENDING student can sign in and sees pending status (not bounced).
  const pendLogin = await call('/api/login', { phone: '01812345678', pin: '1234' });
  const pendMe = await call('/api/me', null, pendLogin.data.token);
  const pendStatus = await call('/api/my-status', null, pendLogin.data.token);
  check('pending sign-in succeeds and shows pending status',
    pendLogin.status === 200 && pendLogin.data.student.status === 'pending' &&
    pendMe.data.student.status === 'pending' && pendStatus.data.student.status === 'pending' &&
    pendStatus.data.payments[0].status === 'pending');
  // Regression: phone format variants (autofill +880, spaces, Bengali digits) sign in.
  for (const [label, phone, pin] of [['+880', '+8801812345678', '1234'], ['880', '8801812345678', '1234'],
      ['spaces/dashes', '01812-345 678', '1234'], ['bengali digits', '০১৮১২৩৪৫৬৭৮', '১২৩৪'],
      ['pin as number', '01812345678', 1234]]) {
    const r = await call('/api/login', { phone, pin });
    check(`pending sign-in with ${label} phone/PIN format`, r.status === 200 && r.data.student.status === 'pending');
  }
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
  const dash2 = await call('/api/admin/dashboard', null, setup.data.token);
  check('dashboard real income after approve (100 month/total, results+admin fields)',
    dash2.data.totals.incomeMonth === 100 && dash2.data.totals.incomeTotal === 100 &&
    dash2.data.totals.active === 1 && typeof dash2.data.totals.results === 'number' &&
    dash2.data.admin.phone === '01760655353');
  const me = await call('/api/me', null, su.data.token);
  check('student active + expiry ~30d', me.data.student.status === 'active' && !!me.data.student.expiry);
  const start = await call('/api/exams/start', { subject: 'mixed', count: 10 }, su.data.token);
  check('exam start 10 questions, no answers leaked', start.data.questions.length === 10 && start.data.questions.every(q => q.a === undefined));
  const submit = await call('/api/exams/submit', { examId: start.data.examId, answers: new Array(10).fill(0), negative: 0.25 }, su.data.token);
  check('submit gives result+analysis', submit.data.analysis.length === 10 && typeof submit.data.result.score === 'number');
  // Regression: one accept = active full 30 days across new logins, no re-accept.
  const relogin = await call('/api/login', { phone: '01812345678', pin: '1234' });
  check('re-login (new session) still active after one approve',
    relogin.status === 200 && relogin.data.student.status === 'active' && !!relogin.data.student.expiry);
  const examAgain = await call('/api/exams/start', { subject: 'gk', count: 10 }, relogin.data.token);
  check('exam allowed after re-login without re-accept', examAgain.status === 200 && examAgain.data.questions.length === 10);
  const activeFmt = await call('/api/login', { phone: '+880 1812-345678', pin: '১২৩৪' });
  const activeExams = await call('/api/exams', null, activeFmt.data.token);
  check('active sign-in (+880 format) reaches home/exam list',
    activeFmt.status === 200 && activeFmt.data.student.status === 'active' && activeExams.status === 200);
  const fmtSignup = await call('/api/signup', { name: 'ফরম্যাট টেস্ট', phone: '+8801912345678', pin: '0123', method: 'Nagad', sender: '০১৯১২৩৪৫৬৭৮', trxid: 'TESTTRXFMT' });
  const fmtLogin = await call('/api/login', { phone: '01912345678', pin: '0123' });
  check('signup with +880 phone stores canonical number; leading-zero PIN signs in',
    fmtSignup.status === 200 && fmtSignup.data.student.phone === '01912345678' &&
    fmtLogin.status === 200 && fmtLogin.data.student.status === 'pending');
  const expiryBefore = relogin.data.student.expiry;
  const reapprove = await call('/api/admin/review', { paymentId: dash.data.payments[0].id, action: 'approve' }, setup.data.token);
  const meAfterReapprove = await call('/api/me', null, relogin.data.token);
  check('double-approve is idempotent (expiry unchanged)',
    reapprove.data.alreadyApproved === true && meAfterReapprove.data.student.expiry === expiryBefore &&
    meAfterReapprove.data.student.status === 'active');
  const resignup = await call('/api/signup', { name: 'টেস্ট শিক্ষার্থী', phone: '01812345678', pin: '1234', method: 'Nagad', sender: '01812345678', trxid: 'TESTTRX002' });
  check('new payment request does not demote active student to pending',
    resignup.status === 200 && resignup.data.student.status === 'active');
  // Weekly leaderboard from real results just submitted above.
  const correctCount = submit.data.analysis.filter(a => a.ok).length;
  const board = await call('/api/leaderboard', null, relogin.data.token);
  check('weekly leaderboard: own rank/points/exams/avg from real results',
    board.status === 200 && !!board.data.weekStart && !!board.data.weekEnd &&
    board.data.top.length >= 1 && board.data.me && board.data.me.rank === 1 &&
    board.data.me.points === correctCount && board.data.me.exams === 1 &&
    board.data.me.avg === Math.round(correctCount / 10 * 100) &&
    !JSON.stringify(board.data).includes('01812345678'));
  const dashLb = await call('/api/admin/dashboard', null, setup.data.token);
  check('admin dashboard includes weekly leaderboard',
    dashLb.data.leaderboard && dashLb.data.leaderboard.rows.length >= 1 &&
    dashLb.data.leaderboard.rows[0].points === correctCount);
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
  // Admin profile photo: admin-only, persists in dashboard, removable.
  const tinyPhoto = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==';
  const stuPhotoTry = await call('/api/admin/profile-photo', { photo: tinyPhoto }, su.data.token);
  check('student cannot set admin profile photo', stuPhotoTry.status === 401);
  const badPhoto = await call('/api/admin/profile-photo', { photo: 'not-an-image' }, setup.data.token);
  check('non-image admin photo rejected', badPhoto.status === 400);
  const setPhoto = await call('/api/admin/profile-photo', { photo: tinyPhoto }, setup.data.token);
  const dashPhoto = await call('/api/admin/dashboard', null, setup.data.token);
  check('admin profile photo saved + returned in dashboard (persists)',
    setPhoto.status === 200 && dashPhoto.data.admin.photo === tinyPhoto);
  check('admin photo UI wired (preview/save/remove, sidebar+header avatar)',
    appJs.includes('admPhotoFile') && appJs.includes('ছবি সেভ করো') && appJs.includes('ছবি বদলাও') &&
    appJs.includes('adminAvatarHTML(true)') && appJs.includes('adminAvatarHTML(false)') &&
    styleCss.includes('img.adm-avatar'));
  const removePhoto = await call('/api/admin/profile-photo', { photo: '' }, setup.data.token);
  const dashNoPhoto = await call('/api/admin/dashboard', null, setup.data.token);
  check('admin profile photo removable (AH fallback)', removePhoto.status === 200 && dashNoPhoto.data.admin.photo === '');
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

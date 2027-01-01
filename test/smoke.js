// Smoke test: signup(pending) -> exam blocked -> admin setup/login -> approve -> exam -> submit -> live set
const { spawn } = require('child_process');
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
try { fs.unlinkSync(path.join(root, 'data.json')); } catch {}
const mainEnv = { ...process.env, PORT: 3456, APP_SECRET: 'test-secret', ADMIN_SETUP_KEY: 'setup123' };
delete mainEnv.DATABASE_URL; // tests must never touch the production database
const srv = spawn('node', ['server.js'], { cwd: root, env: mainEnv });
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
  check('animated logo splash on initial load (logo/title/sub/slogan/book loader)', 
    homeText.includes('id="splash"') && homeText.includes('splash-logo-wrap') &&
    homeText.includes('Job Fighter <span class="bd">BD</span>') &&
    homeText.includes('সরকারি চাকরির প্রস্তুতি') && homeText.includes('তোমার স্বপ্ন আমাদের সমর্থন') &&
    homeText.includes('book-loader') && homeText.includes('@keyframes bookFlip') && !homeText.includes('splash-bar') && !homeText.includes('splash-dots') &&
    homeText.includes('@keyframes splashIn') && homeText.includes('@keyframes splashPulse'));
  check('splash never blocks app (CSS failsafe + noscript + timed hide + boot hook)', 
    homeText.includes('@keyframes splashFailsafe') && homeText.includes('<noscript>') &&
    homeText.includes('window.__jfHideSplash') && homeText.includes('setTimeout(hide, failsafe)') &&
    appJs.includes('window.__jfHideSplash()') && !appJs.includes('id="splash"'));
  check('splash respects prefers-reduced-motion (static/short)', 
    homeText.includes('@media(prefers-reduced-motion:reduce)') && homeText.includes('reduced ? 350 : 1600'));
  check('manifest + theme-color match splash green, SW cache v24', 
    manJson.background_color === '#073d1c' && manJson.theme_color === '#0d5c2e' &&
    homeText.includes('<meta name="theme-color" content="#0d5c2e">') &&
    homeText.includes('/manifest.webmanifest?v=3') && swText.includes('job-fighter-bd-v24') && swText.includes('isCode'));
  check('app link share/copy inside app on login + student home (navigator.share + clipboard fallback)',
    appJs.includes("const APP_LINK = 'https://job-fighter-bd.vercel.app/'") &&
    appJs.includes('🔗 অ্যাপের লিংক শেয়ার করো') && appJs.includes('data-share-app-link') &&
    appJs.includes('data-copy-app-link') && appJs.includes('navigator.share') &&
    appJs.includes('navigator.clipboard.writeText(APP_LINK)') &&
    appJs.includes("shareAppLinkHTML('als-login')") && appJs.includes("shareAppLinkHTML('home-anim')") &&
    (appJs.match(/bindShareAppLink\(\);/g) || []).length >= 2);
  check('push notification opt-in UI on login + student home, tap-only permission, iPhone guidance',
    appJs.includes('🔔 নোটিফিকেশন চালু করো') && appJs.includes('pushOptInHTML') &&
    appJs.includes("pushOptInHTML('push-login')") && appJs.includes("pushOptInHTML('home-anim')") &&
    (appJs.match(/bindPushOptIn\(\);/g) || []).length >= 2 &&
    appJs.includes('Notification.requestPermission()') &&
    appJs.includes('pushManager.subscribe') && appJs.includes('userVisibleOnly: true') &&
    appJs.includes("/api/push/public-key") && appJs.includes("/api/push/subscribe") &&
    appJs.includes('Add to Home Screen') && appJs.includes('নোটিফিকেশন চালু আছে') &&
    appJs.includes('🔔 নোটিফিকেশন পাঠাও') && appJs.includes("/api/admin/push/send"));
  check('service worker push + notificationclick handlers (app closed delivery)',
    swText.includes("addEventListener('push'") && swText.includes('showNotification') &&
    swText.includes("addEventListener('notificationclick'") && swText.includes('openWindow') &&
    swText.includes('pushsubscriptionchange'));
  check('daily live-exam text notice on login + student home, no recharge prize anywhere',
    appJs.includes('প্রতিদিন রাত ৮টা–৯টা') && appJs.includes('লাইভ পরীক্ষা') &&
    appJs.includes('লিডারবোর্ডে') && !appJs.includes('রিচার্জ') && !appJs.includes('শুক্রবার') &&
    appJs.includes("liveQuizNoticeHTML('lqn-login')") && appJs.includes("liveQuizNoticeHTML('home-anim')") &&
    appJs.includes('dailyLiveCardHTML') && appJs.includes("api('/api/live/status')") &&
    appJs.includes("api('/api/live/start'") && appJs.includes("api('/api/live/submit'") &&
    appJs.includes('dailyLeaderboardHTML') && appJs.includes('data-live-countdown') &&
    appJs.includes('dailyLiveEnabled') && appJs.includes('dailyLivePremiumOnly') &&
    !appJs.includes('সাপ্তাহিক লিডারবোর্ড') && !appJs.includes('/api/leaderboard') &&
    appJs.includes('সর্বশেষ লাইভ পরীক্ষার লিডারবোর্ড') && appJs.includes('latestLeaderboard') &&
    appJs.includes("api('/api/admin/live-settings'") );
  check('back button on every screen + phone/browser back (pushState/popstate, root-only exit)',
    appJs.includes('data-app-back') && appJs.includes('← পিছনে') &&
    (appJs.match(/backBarHTML\(\)/g) || []).length >= 10 &&
    appJs.includes('history.pushState') && appJs.includes("addEventListener('popstate'") &&
    appJs.includes("enterScreen('exam'") && appJs.includes("enterScreen('profile'") &&
    appJs.includes("enterScreen('admin-' + tabNow") && appJs.includes("enterScreen('home'") &&
    appJs.includes("enterScreen('login'") && appJs.includes('পরীক্ষা ছেড়ে হোমে ফিরবে'));
  check('animated video guide: login=full 14-step detail, student home=premium-only guide, tap animation, play/pause/next/prev/progress',
    appJs.includes('🎬 ভিডিও গাইড') && appJs.includes('data-video-guide') &&
    appJs.includes("videoGuideBtnHTML('sl-video-guide', 'full')") && appJs.includes("videoGuideBtnHTML('home-anim', 'premium')") &&
    appJs.includes('🎬 প্রিমিয়াম মেম্বারশিপ নেওয়ার ভিডিও গাইড') &&
    appJs.includes('function viewVideoGuide') && appJs.includes('function guideSteps') &&
    appJs.includes('function premiumGuideSteps') &&
    appJs.includes("premiumOnly ? premiumGuideSteps() : guideSteps()") &&
    (appJs.match(/\{ icon:/g) || []).length === 20 &&
    ['Premium বাটনে চাপ দাও','Send Money করো','TrxID-টা লিখে রাখো','তথ্য দিয়ে রিকোয়েস্ট পাঠাও','অ্যাডমিন অ্যাকসেপ্ট করলেই চালু','01760655353']
      .every(x => appJs.includes(x)) &&
    ['ফ্রি অ্যাকাউন্ট খোলো','সাইন ইন করো','হোম পেজ','বিষয় বেছে নাও','সাবমিট','রেজাল্ট আর বিশ্লেষণ',
     'বিগত সালের প্রশ্ন','প্রতিদিন রাত ৮টা–৯টা লাইভ পরীক্ষা','দৈনিক লাইভ পরীক্ষার লিডারবোর্ড','Premium','TrxID','প্রোফাইল আর সাহায্য','WhatsApp']
      .every(x => appJs.includes(x)) &&
    appJs.includes('vg-finger') && appJs.includes('vg-ripple') && appJs.includes('id="vgPlay"') &&
    appJs.includes('id="vgPrev"') && appJs.includes('id="vgNext"') && appJs.includes('vg-progress-bar') &&
    appJs.includes('data-guide-dot') && appJs.includes('stopGuideTimer') &&
    appJs.includes("enterScreen('video-guide'"));
  const styleCss = await (await fetch(B + '/style.css')).text();
  check('video guide styles (red button, phone mockup, tap/ripple keyframes, reduced motion)',
    ['.video-guide-btn','linear-gradient(135deg,#e11d2e','#b91c1c','.vg-phone','.vg-finger','.vg-ripple',
     '@keyframes vgFingerTap','@keyframes vgRipple','@keyframes vgStepIn','.vg-progress-bar','.vg-dot.sel','.vg-play']
      .every(x => styleCss.includes(x)));
  check('back button styles present', styleCss.includes('.back-btn') && styleCss.includes('#navToast'));
  check('live-quiz notice is attractive text only', styleCss.includes('.live-quiz-notice') && styleCss.includes('background-clip:text') && styleCss.includes('.daily-live-join') && styleCss.includes('.daily-live-count'));
  check('app link share styles present', styleCss.includes('.app-link-share') && styleCss.includes('.als-btns') && styleCss.includes('.als-link'));
  check('push opt-in styles present', styleCss.includes('.push-optin') && styleCss.includes('.push-optin-btn'));
  check('book page-flipping loading overlay (লোড হচ্ছে + aria + finally hide)', 
    appJs.includes('loadingOverlay') && appJs.includes('লোড হচ্ছে') &&
    appJs.includes("setAttribute('role', 'status')") && appJs.includes("setAttribute('aria-busy', 'true')") &&
    appJs.includes('async function withLoading') && appJs.includes('finally { hideLoading()') &&
    styleCss.includes('#loadingOverlay.show') && styleCss.includes('@keyframes bookFlip') &&
    styleCss.includes('.book-flip') && appJs.includes('book-loader') && !appJs.includes('loading-ring'));
  check('loading wired to login/signup/submit/accept/reject/refresh, double-submit blocked', 
    appJs.includes("api('/api/login'") && appJs.includes("api('/api/signup'") &&
    appJs.includes("api('/api/exams/submit'") && appJs.includes("api('/api/live/submit'") &&
    appJs.includes("action: 'approve'") && appJs.includes("action: 'reject'") &&
    appJs.includes('withLoading(() => viewStatus()') && appJs.includes('withLoading(() => viewAdmin(), b)') &&
    appJs.includes('if (btn && btn.disabled) return') && appJs.includes('if (submitting) return'));
  check('loading overlay respects prefers-reduced-motion', 
    styleCss.includes('@media(prefers-reduced-motion:reduce)') && styleCss.includes('.book-flip{display:none}'));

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
     'ফ্রি অ্যাকাউন্ট খুলুন','goFreeSignup','sl-dashed discreet',
     'অ্যাডমিন লগইন','sl-wa','হোয়াটসঅ্যাপ সাপোর্ট','sl-wave','installBtnHTML()']
      .every(x => appJs.includes(x)) &&
    !appJs.includes('official-login') &&
    ['.scenic-login','.sl-sky','.sl-pill','.sl-card','.sl-dashed','.sl-wa','.sl-wave',
     '.scenic-login .install-btn','body.login-mode'].every(x => styleCss.includes(x)));
  check('sign-in regression guards (PIN no admin-password autofill, eye, Enter, normalize, timeout, SW network-first code)',
    appJs.includes('name="student-pin"') && appJs.includes('autocomplete="current-password"') &&
    appJs.includes('autocomplete="username"') &&
    appJs.includes('id="pinEye"') && appJs.includes("e.key === 'Enter'") &&
    appJs.includes('function normPhone') && appJs.includes('AbortController') &&
    appJs.includes('viewLogin(loginMsg)') && styleCss.includes('.pin-eye') &&
    swText.includes("job-fighter-bd-v24") && swText.includes('isCode'));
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
  const pendExam = await call('/api/exams/start', { subject: 'gk', count: 10 }, su.data.token);
  check('pending Premium student can use free exams (1 of 3 counted at start)',
    pendExam.status === 200 && pendExam.data.access.freeRemaining === 2 && pendExam.data.student.plan === 'free');
  const badSetup = await call('/api/admin/setup', { phone: '01760655353', password: 'adminpass', setupKey: 'wrong' });
  check('admin setup wrong key denied', badSetup.status === 403);
  const setup = await call('/api/admin/setup', { phone: '01760655353', password: 'adminpass', setupKey: 'setup123' });
  check('admin setup ok', setup.status === 200 && !!setup.data.token);
  const badLogin = await call('/api/admin/login', { phone: '01760655353', password: 'wrongpass' });
  check('admin wrong password denied', badLogin.status === 401);
  const dash = await call('/api/admin/dashboard', null, setup.data.token);
  check('dashboard sees payment', dash.data.payments.length === 1 && dash.data.totals.pending === 1);
  const noAdmin = await call('/api/admin/dashboard', null, su.data.token);
  check('student cannot see dashboard (403)', noAdmin.status === 403 && noAdmin.data.code === 'ADMIN_ONLY');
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
  // Old weekly leaderboard removed (owner instruction 2026-12-31):
  // endpoint gone, admin dashboard carries no weekly board, results kept.
  const board = await call('/api/leaderboard', null, relogin.data.token);
  check('weekly leaderboard endpoint removed (404)',
    board.status === 404);
  const dashLb = await call('/api/admin/dashboard', null, setup.data.token);
  check('admin dashboard: no weekly leaderboard, daily live participants present, results kept',
    !('leaderboard' in dashLb.data) && !!dashLb.data.dailyLive &&
    Array.isArray(dashLb.data.dailyLive.participants) &&
    dashLb.data.totals.results >= 1);
  const BANK = require('../pool');
  const poolTotal = ['bangla', 'english', 'gk', 'math'].reduce((a, k) => a + BANK[k].length, 0);
  check('each subject pool 1000+ unique questions, total MCQ over 4000', ['bangla', 'english', 'gk', 'math'].every(k =>
    BANK[k].length >= 1000 && new Set(BANK[k].map(q => q.q)).size === BANK[k].length &&
    BANK[k].every(q => q.o.length === 4 && q.a >= 0 && q.a <= 3 && !!q.e)) && poolTotal > 4000);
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
  // No-repeat: a fresh student taking bangla 25 + bangla 25 + mixed 25
  // must see zero overlapping questions (55/subject bank), no duplicates
  // inside one exam, and the 3 free exams are still counted exactly once.
  const nrSu = await call('/api/free-signup', { name: 'NoRepeat', phone: '01412345678', pin: '1234' });
  const nr1 = await call('/api/exams/start', { subject: 'bangla', count: 25 }, nrSu.data.token);
  const nr2 = await call('/api/exams/start', { subject: 'bangla', count: 25 }, nrSu.data.token);
  const nr3 = await call('/api/exams/start', { subject: 'mixed', count: 25 }, nrSu.data.token);
  const nrSets = [nr1, nr2, nr3].map(r => new Set(r.data.questions.map(q => q.q)));
  const overlap = (a, b) => [...a].filter(q => b.has(q)).length;
  check('no-repeat: consecutive subject + mixed exams have zero overlapping questions',
    nrSets.every(s => s.size === 25) &&
    overlap(nrSets[0], nrSets[1]) === 0 && overlap(nrSets[0], nrSets[2]) === 0 &&
    overlap(nrSets[1], nrSets[2]) === 0 &&
    nr1.data.repeated === 0 && nr2.data.repeated === 0 && nr3.data.repeated === 0);
  const nr4 = await call('/api/exams/start', { subject: 'gk', count: 10 }, nrSu.data.token);
  check('no-repeat marking does not change free limit (still exactly 3)',
    nr4.status === 403 && nr4.data.code === 'FREE_LIMIT_REACHED' &&
    nr3.data.student.freeUsed === 3 && nr3.data.student.freeRemaining === 0);
  const examsList = await call('/api/exams', null, su.data.token);
  check('bank counts exposed for subject cards (1000+ per subject)', examsList.data.banks && examsList.data.banks.mixed > 4000 && examsList.data.banks.bangla >= 1000 && examsList.data.banks.english >= 1000 && examsList.data.banks.gk >= 1000 && examsList.data.banks.math >= 1000);
  // Admin profile photo: admin-only, persists in dashboard, removable.
  const tinyPhoto = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==';
  const stuPhotoTry = await call('/api/admin/profile-photo', { photo: tinyPhoto }, su.data.token);
  check('student cannot set admin profile photo (403)', stuPhotoTry.status === 403);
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
  check('student wrong PIN denied', wrongPin.status === 401 && wrongPin.data.code === 'WRONG_PIN');

  // ---------- admin login audit: normalization + distinct errors + UI ----------
  check('admin login UI (distinct field, no student-PIN autofill, eye, forgot link, recovery form, PIN reset modal)',
    appJs.includes('id="adminPassword"') && appJs.includes('name="password"') && appJs.includes('autocomplete="username"') &&
    appJs.includes('current-password') && appJs.includes('new-password') &&
    appJs.includes('id="adminPwEye"') && appJs.includes('পাসওয়ার্ড ভুলে গেছো?') &&
    appJs.includes('viewAdminRecovery') && appJs.includes('id="recoverySetupKey"') &&
    appJs.includes('id="recoveryNewPassword"') && appJs.includes('id="recoveryConfirmPassword"') &&
    appJs.includes("api('/api/admin/recover'") && appJs.includes('PIN রিসেট') &&
    appJs.includes('data-reset-pin') && appJs.includes('/reset-pin') &&
    appJs.includes('openPinResetModal') && styleCss.includes('.modal-overlay') &&
    !appJs.includes('setup123')); // setup key value never in client code
  check('admin dashboard mobile polish (scenery visible, 2x2 stats, swipeable menu)',
    styleCss.includes('.adm-scene{display:block;width:340px') &&
    styleCss.includes('@media(max-width:460px){.adm-stats{grid-template-columns:1fr 1fr}') &&
    styleCss.includes('.adm-menu button{flex:0 0 auto}'));
  for (const [label, phone] of [['+880', '+8801760655353'], ['880', '8801760655353'],
      ['spaces/dashes', '01760-655 353'], ['bengali digits', '০১৭৬০৬৫৫৩৫৩']]) {
    const r = await call('/api/admin/login', { phone, password: 'adminpass' });
    check(`admin login with ${label} number format`, r.status === 200 && !!r.data.token);
  }
  const admBadFmt = await call('/api/admin/login', { phone: '12345', password: 'adminpass' });
  check('admin login invalid number format distinct error', admBadFmt.status === 400 && admBadFmt.data.code === 'INVALID_PHONE');
  const admNotAdmin = await call('/api/admin/login', { phone: '01812345678', password: 'adminpass' });
  check('admin login non-admin number distinct error', admNotAdmin.status === 401 && admNotAdmin.data.code === 'NOT_ADMIN_NUMBER');
  check('admin login wrong password distinct error', badLogin.data.code === 'WRONG_PASSWORD');
  // ---------- remember-me: one-click admin entry, 30-day saved session ----------
  const expOf = tok => JSON.parse(Buffer.from(tok.split('.')[0], 'base64url').toString()).exp;
  const remLogin = await call('/api/admin/login', { phone: '01760655353', password: 'adminpass', remember: true });
  const noRemLogin = await call('/api/admin/login', { phone: '01760655353', password: 'adminpass', remember: false });
  check('admin remember-me token ~30 days, unchecked ~1 day',
    remLogin.status === 200 && remLogin.data.remember === true &&
    expOf(remLogin.data.token) - Date.now() > 29 * 864e5 &&
    noRemLogin.data.remember === false && expOf(noRemLogin.data.token) - Date.now() < 2 * 864e5);
  const remDash = await call('/api/admin/dashboard', null, remLogin.data.token);
  check('saved admin session opens dashboard directly (one click, no password)',
    remDash.status === 200 && !!remDash.data.totals);
  check('remember-me UI (checked by default, localStorage token, one-click goAdmin, logout clears)',
    appJs.includes("rememberBoxHTML('adminRemember'") && appJs.includes('মনে রাখো — পাসওয়ার্ড সেভ থাকুক') &&
    appJs.includes("localStorage.getItem('jf_atoken')") && appJs.includes('saveAdminToken(d.token, remember)') &&
    appJs.includes('if (aToken) withLoading(() => viewAdmin()') &&
    appJs.includes('clearAdminToken(); adminTab') &&
    appJs.includes("rememberBoxHTML('studentRemember'") &&
    !appJs.includes('jf_admin_password') && styleCss.includes('.remember-row'));
  const stuUnknown = await call('/api/login', { phone: '01312345678', pin: '1234' });
  check('student login unknown number distinct error', stuUnknown.status === 401 && stuUnknown.data.code === 'STUDENT_NOT_FOUND');
  const stuBadFmt = await call('/api/login', { phone: '123', pin: '1234' });
  check('student login invalid number format distinct error', stuBadFmt.status === 400 && stuBadFmt.data.code === 'INVALID_PHONE');

  // ---------- student PIN reset from admin panel (immediate unblock) ----------
  const dashBeforeReset = await call('/api/admin/dashboard', null, setup.data.token);
  const targetStudent = dashBeforeReset.data.students.find(s => s.phone === '01812345678');
  const resetPath = '/api/admin/students/' + targetStudent.id + '/reset-pin';
  const stuResetTry = await call(resetPath, { pin: '5678', confirmPin: '5678' }, relogin.data.token);
  check('student cannot reset PIN (admin only, 403)', stuResetTry.status === 403);
  const badPinReset = await call(resetPath, { pin: '12', confirmPin: '12' }, setup.data.token);
  check('PIN reset rejects short PIN', badPinReset.status === 400 && badPinReset.data.code === 'INVALID_PIN');
  const mismatchReset = await call(resetPath, { pin: '5678', confirmPin: '8765' }, setup.data.token);
  check('PIN reset rejects mismatched confirm', mismatchReset.status === 400 && mismatchReset.data.code === 'PIN_MISMATCH');
  const pinReset = await call(resetPath, { pin: '5678', confirmPin: '৫৬৭৮' }, setup.data.token);
  check('admin PIN reset ok', pinReset.status === 200 && pinReset.data.student.status === 'active');
  const oldSession = await call('/api/me', null, relogin.data.token);
  check('PIN reset invalidates old student session', oldSession.status === 401 && oldSession.data.code === 'SESSION_INVALIDATED');
  const oldPinLogin = await call('/api/login', { phone: '01812345678', pin: '1234' });
  check('old PIN fails after reset', oldPinLogin.status === 401);
  const newPinLogin = await call('/api/login', { phone: '+8801812345678', pin: '5678' });
  check('new PIN logs in, status/expiry preserved after reset',
    newPinLogin.status === 200 && newPinLogin.data.student.status === 'active' &&
    newPinLogin.data.student.expiry === expiryBefore);
  const dashAfterReset = await call('/api/admin/dashboard', null, setup.data.token);
  check('PIN reset preserves results/payments/students',
    dashAfterReset.data.totals.results === dashBeforeReset.data.totals.results &&
    dashAfterReset.data.payments.length === dashBeforeReset.data.payments.length &&
    dashAfterReset.data.students.length === dashBeforeReset.data.students.length);

  // ---------- admin block / unblock student ----------
  const blockPath = '/api/admin/students/' + targetStudent.id + '/block';
  const stuBlockTry = await call(blockPath, { blocked: true }, newPinLogin.data.token);
  check('student cannot block (admin only, 403)', stuBlockTry.status === 403);
  const blockedRes = await call(blockPath, { blocked: true }, setup.data.token);
  check('admin blocks student, data preserved', blockedRes.status === 200 && blockedRes.data.student.blocked === true && blockedRes.data.student.status === 'active');
  const blockedLogin = await call('/api/login', { phone: '01812345678', pin: '5678' });
  check('blocked student cannot login', blockedLogin.status === 403 && blockedLogin.data.code === 'ACCOUNT_BLOCKED');
  const blockedMe = await call('/api/me', null, newPinLogin.data.token);
  check('blocked student existing session rejected', blockedMe.status === 403 && blockedMe.data.code === 'ACCOUNT_BLOCKED');
  const blockedExam = await call('/api/exams/start', { subject: 'gk', count: 10 }, newPinLogin.data.token);
  check('blocked student cannot start exam', blockedExam.status === 403);
  const dashBlocked = await call('/api/admin/dashboard', null, setup.data.token);
  check('dashboard shows blocked badge data + totals', dashBlocked.data.students.find(x => x.id === targetStudent.id).blocked === true && dashBlocked.data.totals.blocked === 1 && dashBlocked.data.totals.results === dashBeforeReset.data.totals.results);
  const unblockedRes = await call(blockPath, { blocked: false }, setup.data.token);
  const unblockedLogin = await call('/api/login', { phone: '01812345678', pin: '5678' });
  check('unblock restores login, status/expiry preserved', unblockedRes.status === 200 && unblockedRes.data.student.blocked === false && unblockedLogin.status === 200 && unblockedLogin.data.student.expiry === expiryBefore);
  const appJsBlock = require('fs').readFileSync(__dirname + '/../public/app.js', 'utf8');
  check('admin UI has block/unblock buttons + badge + confirm', appJsBlock.includes('data-block') && appJsBlock.includes('data-unblock') && appJsBlock.includes('🚫 ব্লক') && appJsBlock.includes('✅ আনব্লক') && appJsBlock.includes('/block'));

  // ---------- credential preservation: profile edit / re-request / concurrency ----------
  const profileEdit = await call('/api/profile', { name: 'টেস্ট শিক্ষার্থী ২' }, newPinLogin.data.token);
  const afterProfile = await call('/api/login', { phone: '01812345678', pin: '5678' });
  check('signup->accept->profile edit->re-login original PIN',
    profileEdit.status === 200 && afterProfile.status === 200 && afterProfile.data.student.status === 'active');
  const reRequest = await call('/api/signup', { name: 'টেস্ট শিক্ষার্থী ২', phone: '01812345678', pin: '5678', method: 'bKash', sender: '01812345678', trxid: 'TESTTRX003' });
  const afterReRequest = await call('/api/login', { phone: '01812345678', pin: '5678' });
  check('payment re-request keeps PIN, active status and expiry',
    reRequest.status === 200 && reRequest.data.student.status === 'active' &&
    afterReRequest.status === 200 && afterReRequest.data.student.expiry === expiryBefore);
  const concurrent = await Promise.all([
    call('/api/profile', { name: 'টেস্ট শিক্ষার্থী ২' }, afterReRequest.data.token),
    call('/api/signup', { name: 'টেস্ট শিক্ষার্থী ২', phone: '01812345678', pin: '5678', method: 'Nagad', sender: '01812345678', trxid: 'TESTTRX004' }),
    call('/api/exams/start', { subject: 'gk', count: 10 }, afterReRequest.data.token),
    call('/api/my-status', null, afterReRequest.data.token),
  ]);
  const afterConcurrent = await call('/api/login', { phone: '01812345678', pin: '5678' });
  check('concurrent profile/payment/exam writes never wipe PIN or expiry',
    concurrent.every(r => r.status === 200) && afterConcurrent.status === 200 &&
    afterConcurrent.data.student.status === 'active' && afterConcurrent.data.student.expiry === expiryBefore);
  const concSignups = await Promise.all([1, 2, 3].map(i =>
    call('/api/signup', { name: 'সমান্তরাল টেস্ট', phone: '01512345678', pin: '4321', method: 'bKash', sender: '01512345678', trxid: 'CONCTRX00' + i })));
  const dashConc = await call('/api/admin/dashboard', null, setup.data.token);
  const concStudents = dashConc.data.students.filter(s => s.phone === '01512345678');
  const concPayments = dashConc.data.payments.filter(p => p.student.phone === '01512345678');
  const concLogin = await call('/api/login', { phone: '01512345678', pin: '4321' });
  check('concurrent same-number signups create one account, keep all payments, PIN works',
    concSignups.every(r => r.status === 200) && concStudents.length === 1 &&
    concPayments.length === 3 && concLogin.status === 200);

  // ---------- free account: 3 free exams, then Premium ----------
  const loginSection = appJs.slice(appJs.indexOf('function viewLogin'), appJs.indexOf("$('#goAdmin').onclick"));
  check('first page: sign-in + free signup + discreet admin + WhatsApp, NO Premium offer',
    loginSection.includes('ফ্রি অ্যাকাউন্ট খুলুন') && loginSection.includes('অ্যাডমিন লগইন') &&
    loginSection.includes('হোয়াটসঅ্যাপ সাপোর্ট') && !loginSection.includes('Premium') &&
    !loginSection.includes('মাত্র') && !appJs.includes('id="goSignup"'));
  check('Premium offer only inside (corner + after-limit + premium page)',
    appJs.includes('id="premiumCorner"') || appJs.includes('premiumCorner') &&
    appJs.includes('Premium Membership মাত্র') && appJs.includes('ফ্রি পরীক্ষা বাকি:') &&
    appJs.includes('premiumAfterLimit') && styleCss.includes('.premium-btn'));
  check('student home sample-2 design (scenic header/Minar/flag/banner/ring/tiles/mixed/podium/wa/signout/footer, functions kept)',
    ['student-home','sh-header','homeSkySVG','Shaheed Minar','Bangladesh flag','sh-logo','sh-student-name',
     'sh-premium-banner','Premium Membership মাত্র','sh-status-pill','ফ্রি অ্যাকাউন্ট','ফ্রি পরীক্ষা বাকি:',
     'sh-ring','বিষয়ভিত্তিক পরীক্ষা','sh-tile','data-subject="mixed"','মিশ্র / সব একত্রে',
     'sh-podium','দৈনিক লাইভ পরীক্ষার লিডারবোর্ড','আমার রিকোয়েস্টের অবস্থা','প্রোফাইল এডিট',
     'যেকোনো সহযোগিতার জন্য WhatsApp','01867456666','সাইন আউট','তোমার স্বপ্ন আমাদের সমর্থন',
     '© 2026 Job Fighter BD','id="timer"','id="neg"','data-count','premiumAfterLimit','data-premium-lock','installBtnHTML()']
      .every(x => appJs.includes(x)) &&
    ['.student-home','.sh-sky','.sh-premium-banner','@keyframes bannerShine','.sh-ring-bar','@keyframes ringFill',
     '.sh-tile.green','.sh-tile.blue','.sh-tile.orange','.sh-tile.purple','.sh-mixed','.sh-podium-circle',
     '.sh-wa','.sh-signout','@keyframes homeIn'].every(x => styleCss.includes(x)) &&
    styleCss.includes('.sh-crown') && styleCss.includes('.sh-pedestal') && appJs.includes('👑') && styleCss.includes('animation:none}'));
  check('subject/mixed tap scrolls to start options (or Premium card when free exhausted)',
    appJs.includes('id="examOpts"') &&
    appJs.includes("const opts = $('#examOpts');") &&
    appJs.includes("opts.scrollIntoView({ behavior: 'smooth', block: 'center' })"));
  const freeSu = await call('/api/free-signup', { name: 'ফ্রি শিক্ষার্থী', phone: '01612345678', pin: '2468' });
  check('free signup immediate sign-in, 3 free exams remaining',
    freeSu.status === 200 && freeSu.data.student.status === 'free' &&
    freeSu.data.student.plan === 'free' && freeSu.data.student.freeRemaining === 3 && !!freeSu.data.token);
  const freeDupWrong = await call('/api/free-signup', { name: 'অন্য কেউ', phone: '+8801612345678', pin: '9999' });
  const freeDupRight = await call('/api/free-signup', { name: 'ফ্রি শিক্ষার্থী', phone: '01612345678', pin: '2468' });
  const freeLogin = await call('/api/login', { phone: '01612345678', pin: '2468' });
  check('free signup duplicate number never overwrites PIN/account',
    freeDupWrong.status === 400 && freeDupWrong.data.code === 'ACCOUNT_EXISTS_WRONG_PIN' &&
    freeDupRight.status === 200 && freeDupRight.data.existing === true && freeLogin.status === 200);
  const freeOnPremium = await call('/api/free-signup', { name: 'টেস্ট শিক্ষার্থী ২', phone: '01812345678', pin: '5678' });
  check('free signup on existing Premium number signs in, Premium untouched',
    freeOnPremium.status === 200 && freeOnPremium.data.student.status === 'active' &&
    freeOnPremium.data.student.premium === true && freeOnPremium.data.student.expiry === expiryBefore);
  const freeStarts = [];
  for (let i = 0; i < 3; i++)
    freeStarts.push(await call('/api/exams/start', { subject: 'gk', count: 10 }, freeSu.data.token));
  const freeFourth = await call('/api/exams/start', { subject: 'gk', count: 10 }, freeSu.data.token);
  check('exactly 3 free exams ok (counted at start), 4th blocked server-side',
    freeStarts.every((r, i) => r.status === 200 && r.data.access.freeRemaining === 2 - i) &&
    freeFourth.status === 403 && freeFourth.data.code === 'FREE_LIMIT_REACHED' &&
    freeFourth.data.error.includes('Premium Membership'));
  const freeSubmit = await call('/api/exams/submit',
    { examId: freeStarts[0].data.examId, answers: new Array(10).fill(0), negative: 0 }, freeSu.data.token);
  check('started free exam can still be submitted after limit reached',
    freeSubmit.status === 200 && freeSubmit.data.student.freeRemaining === 0);
  const dashFree = await call('/api/admin/dashboard', null, setup.data.token);
  const liveSetId = dashFree.data.examSets[0].id;
  const freeStudentRow = dashFree.data.students.find(s => s.phone === '01612345678');
  check('admin sees free plan + attempts used',
    freeStudentRow.plan === 'free' && freeStudentRow.freeUsed === 3 && freeStudentRow.freeRemaining === 0 &&
    dashFree.data.totals.free >= 1 && dashFree.data.totals.premium >= 1);
  const freeLive = await call('/api/exams/start', { setId: liveSetId }, freeSu.data.token);
  const freeLiveSubmit = await call('/api/exams/submit', { setId: liveSetId, answers: [0], negative: 0 }, freeSu.data.token);
  check('live tests are Premium-only for free students (start + submit)',
    freeLive.status === 403 && freeLive.data.code === 'PREMIUM_ONLY' &&
    freeLiveSubmit.status === 403 && freeLiveSubmit.data.code === 'PREMIUM_ONLY');
  const freeToPremium = await call('/api/signup', { name: 'ফ্রি শিক্ষার্থী', phone: '01612345678', pin: '2468',
    method: 'bKash', sender: '01612345678', trxid: 'FREETOPREM1' });
  const pendingStart = await call('/api/exams/start', { subject: 'gk', count: 10 }, freeSu.data.token);
  check('Premium request pending, free attempts preserved (still 0 remaining)',
    freeToPremium.status === 200 && freeToPremium.data.student.status === 'pending' &&
    freeToPremium.data.student.freeRemaining === 0 && pendingStart.status === 403);
  const dashPending = await call('/api/admin/dashboard', null, setup.data.token);
  const premPayment = dashPending.data.payments.find(p => p.trxid === 'FREETOPREM1');
  const premApprove = await call('/api/admin/review', { paymentId: premPayment.id, action: 'approve' }, setup.data.token);
  const premLogin = await call('/api/login', { phone: '01612345678', pin: '2468' });
  const premStarts = await Promise.all([1, 2, 3, 4].map(() =>
    call('/api/exams/start', { subject: 'mixed', count: 10 }, premLogin.data.token)));
  const premLive = await call('/api/exams/start', { setId: liveSetId }, premLogin.data.token);
  check('admin accept once = Premium 30 days, unlimited incl. live tests',
    premApprove.status === 200 && premLogin.data.student.status === 'active' &&
    premLogin.data.student.premium === true && !!premLogin.data.student.expiry &&
    premStarts.every(r => r.status === 200) && premLive.status === 200);
  const mainStillPremium = await call('/api/login', { phone: '01812345678', pin: '5678' });
  check('existing Premium student unaffected by free tier',
    mainStillPremium.status === 200 && mainStillPremium.data.student.premium === true &&
    mainStillPremium.data.student.expiry === expiryBefore);

  // ---------- students never see admin panel/data ----------
  const adminApiCalls = [
    ['GET /api/admin/dashboard', await call('/api/admin/dashboard', null, freeSu.data.token)],
    ['POST /api/admin/review', await call('/api/admin/review', { paymentId: premPayment.id, action: 'reject' }, freeSu.data.token)],
    ['POST /api/admin/exam-sets', await call('/api/admin/exam-sets', { title: 'x', questions: [{ q: 'q', o: ['a', 'b', 'c', 'd'], a: 0 }] }, freeSu.data.token)],
    ['DELETE /api/admin/exam-sets/:id', await call('/api/admin/exam-sets/' + liveSetId, null, freeSu.data.token, 'DELETE')],
    ['POST /api/admin/profile-photo', await call('/api/admin/profile-photo', { photo: '' }, freeSu.data.token)],
    ['POST /api/admin/change-password', await call('/api/admin/change-password', { oldPassword: 'x', newPassword: 'yyyyyy' }, freeSu.data.token)],
    ['GET /api/admin/push/status', await call('/api/admin/push/status', null, freeSu.data.token)],
    ['POST /api/admin/push/send', await call('/api/admin/push/send', { title: 'x', body: 'y' }, freeSu.data.token)],
    ['POST /api/admin/students/:id/reset-pin', await call('/api/admin/students/' + freeStudentRow.id + '/reset-pin', { pin: '0000', confirmPin: '0000' }, freeSu.data.token)],
  ];
  check('student token gets 403 ADMIN_ONLY on every authenticated admin API',
    adminApiCalls.every(([, r]) => r.status === 403 && r.data.code === 'ADMIN_ONLY' &&
      !JSON.stringify(r.data).includes('students') && !JSON.stringify(r.data).includes('payments')));
  const noTokenDash = await call('/api/admin/dashboard');
  check('no token gets 401 on admin dashboard', noTokenDash.status === 401);
  const stuMe = await call('/api/me', null, freeSu.data.token);
  const stuExams = await call('/api/exams', null, freeSu.data.token);
  const stuStatus = await call('/api/my-status', null, freeSu.data.token);
  check('student responses contain no admin data or credential hashes',
    [stuMe, stuExams, stuStatus].every(r => r.status === 200 &&
      !JSON.stringify(r.data).includes('pinHash') && !JSON.stringify(r.data).includes('passHash') &&
      !JSON.stringify(r.data).includes('01760655353')) &&
    stuExams.data.live.every(e => e.premiumOnly === true));
  const dashAfterStudentAttempts = await call('/api/admin/dashboard', null, setup.data.token);
  check('student admin-API attempts changed nothing (live set + payment intact)',
    dashAfterStudentAttempts.data.examSets.some(e => e.id === liveSetId) &&
    dashAfterStudentAttempts.data.payments.find(p => p.trxid === 'FREETOPREM1').status === 'approved');

  // ---------- admin password recovery via setup key ----------
  const studentsBeforeRecovery = dashAfterStudentAttempts.data.students.length;
  const paymentsBeforeRecovery = dashAfterStudentAttempts.data.payments.length;
  const recWrongKey = await call('/api/admin/recover',
    { phone: '01760655353', setupKey: 'wrong-key', newPassword: 'newadminpass', confirmPassword: 'newadminpass' });
  check('admin recovery wrong setup key rejected', recWrongKey.status === 403 && recWrongKey.data.code === 'WRONG_SETUP_KEY');
  const recMismatch = await call('/api/admin/recover',
    { phone: '01760655353', setupKey: 'setup123', newPassword: 'newadminpass', confirmPassword: 'differentpass' });
  check('admin recovery mismatched new passwords rejected', recMismatch.status === 400 && recMismatch.data.code === 'PASSWORD_MISMATCH');
  const recNotAdmin = await call('/api/admin/recover',
    { phone: '01812345678', setupKey: 'setup123', newPassword: 'newadminpass', confirmPassword: 'newadminpass' });
  check('admin recovery non-admin number rejected', recNotAdmin.status === 401 && recNotAdmin.data.code === 'NOT_ADMIN_NUMBER');
  const stillOld = await call('/api/admin/login', { phone: '01760655353', password: 'adminpass' });
  check('failed recovery attempts keep old admin password working', stillOld.status === 200);
  const recovered = await call('/api/admin/recover',
    { phone: '+880 1760-655353', setupKey: 'setup123', newPassword: 'newadminpass', confirmPassword: 'newadminpass' });
  check('admin recovery correct setup key resets password', recovered.status === 200);
  const oldAdminLogin = await call('/api/admin/login', { phone: '01760655353', password: 'adminpass' });
  check('old admin password fails after recovery', oldAdminLogin.status === 401 && oldAdminLogin.data.code === 'WRONG_PASSWORD');
  const newAdminLogin = await call('/api/admin/login', { phone: '০১৭৬০৬৫৫৩৫৩', password: 'newadminpass' });
  check('new admin password logs in after recovery', newAdminLogin.status === 200 && !!newAdminLogin.data.token);
  const oldAdminSession = await call('/api/admin/dashboard', null, setup.data.token);
  check('recovery invalidates old admin sessions', oldAdminSession.status === 401);
  const dashAfterRecovery = await call('/api/admin/dashboard', null, newAdminLogin.data.token);
  check('recovery preserves all students/payments/results',
    dashAfterRecovery.data.students.length === studentsBeforeRecovery &&
    dashAfterRecovery.data.payments.length === paymentsBeforeRecovery &&
    dashAfterRecovery.data.totals.results === dashAfterStudentAttempts.data.totals.results);
  const stuAfterRecovery = await call('/api/login', { phone: '01812345678', pin: '5678' });
  check('student PIN still works after admin recovery', stuAfterRecovery.status === 200);
  // Rate limit: 5 wrong keys lock recovery (but not normal admin login).
  const lockStatuses = [];
  for (let i = 0; i < 5; i++)
    lockStatuses.push((await call('/api/admin/recover',
      { phone: '01760655353', setupKey: 'wrong-' + i, newPassword: 'whatever123', confirmPassword: 'whatever123' })).status);
  const lockedCorrect = await call('/api/admin/recover',
    { phone: '01760655353', setupKey: 'setup123', newPassword: 'whatever123', confirmPassword: 'whatever123' });
  const loginDuringLock = await call('/api/admin/login', { phone: '01760655353', password: 'newadminpass' });
  check('recovery rate-limited after 5 wrong keys; admin login not locked',
    lockStatuses[4] === 429 && lockedCorrect.status === 429 &&
    lockedCorrect.data.code === 'RECOVERY_LOCKED' && loginDuringLock.status === 200);

  srv.kill();
  await wait(400);

  // ---------- duplicate-account self-healing (seeded legacy state) ----------
  const crypto = require('crypto');
  const seedHash = pw => { const s = crypto.randomBytes(16).toString('hex');
    return s + ':' + crypto.scryptSync(String(pw), s, 32).toString('hex'); };
  async function callB(base, p, body, token) {
    const r = await fetch(base + p, { method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token || '') },
      body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  }
  const dupExpiry = new Date(Date.now() + 20 * 864e5).toISOString();
  fs.writeFileSync(path.join(root, 'data.json'), JSON.stringify({
    admin: { phone: '01760655353', passHash: seedHash('adminpass2'), credVersion: 0, photo: '' },
    students: [
      { id: 'dupA', name: 'ডুপ্লিকেট টেস্ট', phone: '+8801812345678', pinHash: seedHash('1111'), photo: '', status: 'pending', expiry: null, created: '2026-12-01T00:00:00.000Z' },
      { id: 'dupB', name: 'ডুপ্লিকেট টেস্ট', phone: '01812345678', pinHash: seedHash('2222'), photo: '', status: 'active', expiry: dupExpiry, created: '2026-12-02T00:00:00.000Z' },
      { id: 'exp1', name: 'মেয়াদ শেষ টেস্ট', phone: '01912345678', pinHash: seedHash('5555'), photo: '', status: 'active', freeUsed: 3, expiry: '2026-01-01T00:00:00.000Z', created: '2025-12-01T00:00:00.000Z' },
    ],
    payments: [
      { id: 'payA', studentId: 'dupA', method: 'bKash', sender: '01812345678', trxid: 'DUPTRX001', amount: 100, status: 'approved', created: '2026-12-02T00:00:00.000Z', reviewedAt: '2026-12-02T01:00:00.000Z' },
      { id: 'payB', studentId: 'dupB', method: 'Nagad', sender: '01812345678', trxid: 'DUPTRX002', amount: 100, status: 'pending', created: '2026-12-03T00:00:00.000Z' },
    ],
    examSets: [],
    results: [{ id: 'resA', studentId: 'dupA', title: 'টেস্ট', subject: 'gk', score: 5, total: 10, correct: 5, wrong: 5, created: new Date().toISOString() }],
  }));
  const env2 = { ...process.env, PORT: 3457, APP_SECRET: 'test-secret', ADMIN_SETUP_KEY: 'setup123' };
  delete env2.DATABASE_URL;
  const srv2 = spawn('node', ['server.js'], { cwd: root, env: env2 });
  await wait(1200);
  const B2 = 'http://localhost:3457';
  const dupLoginNew = await callB(B2, '/api/login', { phone: '01812345678', pin: '2222' });
  const dupLoginOld = await callB(B2, '/api/login', { phone: '01812345678', pin: '1111' });
  check('duplicate accounts merged: both original PINs log into the active record',
    dupLoginNew.status === 200 && dupLoginOld.status === 200 &&
    dupLoginNew.data.student.id === 'dupB' && dupLoginOld.data.student.id === 'dupB' &&
    dupLoginNew.data.student.status === 'active' && dupLoginNew.data.student.expiry === dupExpiry);
  const dupAdmin = await callB(B2, '/api/admin/login', { phone: '01760655353', password: 'adminpass2' });
  const dupDash = await callB(B2, '/api/admin/dashboard', null, dupAdmin.data.token);
  check('duplicate merge preserves payments/results/income, one student record',
    dupDash.data.students.length === 2 && dupDash.data.payments.length === 2 &&
    dupDash.data.payments.every(p => p.student.id === 'dupB') &&
    dupDash.data.totals.results === 1 && dupDash.data.totals.incomeTotal === 100);
  const dupReset = await callB(B2, '/api/admin/students/dupB/reset-pin', { pin: '3333', confirmPin: '3333' }, dupAdmin.data.token);
  const dupOldPins = await Promise.all(['1111', '2222'].map(pin => callB(B2, '/api/login', { phone: '01812345678', pin })));
  const dupNewPin = await callB(B2, '/api/login', { phone: '01812345678', pin: '3333' });
  check('PIN reset after merge replaces all old PINs, expiry preserved',
    dupReset.status === 200 && dupOldPins.every(r => r.status === 401) &&
    dupNewPin.status === 200 && dupNewPin.data.student.expiry === dupExpiry);
  const expLogin = await callB(B2, '/api/login', { phone: '01912345678', pin: '5555' });
  const expStart = await callB(B2, '/api/exams/start', { subject: 'gk', count: 10 }, expLogin.data.token);
  check('expired Premium falls back to free with 0 remaining (3 already used)',
    expLogin.status === 200 && expLogin.data.student.status === 'expired' &&
    expLogin.data.student.plan === 'free' && expLogin.data.student.freeRemaining === 0 &&
    expStart.status === 403 && expStart.data.code === 'FREE_LIMIT_REACHED');
  const expRenew = await callB(B2, '/api/signup', { name: 'মেয়াদ শেষ টেস্ট', phone: '01912345678', pin: '5555',
    method: 'bKash', sender: '01912345678', trxid: 'RENEWTRX01' });
  const expDash = await callB(B2, '/api/admin/dashboard', null, dupAdmin.data.token);
  const expPayment = expDash.data.payments.find(p => p.trxid === 'RENEWTRX01');
  await callB(B2, '/api/admin/review', { paymentId: expPayment.id, action: 'approve' }, dupAdmin.data.token);
  const expRelogin = await callB(B2, '/api/login', { phone: '01912345678', pin: '5555' });
  const expStart2 = await callB(B2, '/api/exams/start', { subject: 'gk', count: 10 }, expRelogin.data.token);
  check('expired Premium renewal: pending -> accept -> Premium unlimited again',
    expRenew.status === 200 && expRenew.data.student.status === 'pending' &&
    expRelogin.data.student.premium === true && expStart2.status === 200);

  // ---------- past-years questions ----------
  const pqMeta = await callB(B2, '/api/pastq/meta', null, expRelogin.data.token);
  check('pastq meta: 300+ questions across categories',
    pqMeta.status === 200 && pqMeta.data.total >= 300 && pqMeta.data.cats.length >= 7);
  const pqStart = await callB(B2, '/api/pastq/start', { cat:'bcs', subj:'all', count:25 }, expRelogin.data.token);
  check('pastq premium start 25 with src, no answers leaked',
    pqStart.status === 200 && pqStart.data.questions.length === 25 &&
    pqStart.data.questions.every(q => q.src && q.a === undefined));
  const pqSubmit = await callB(B2, '/api/exams/submit',
    { examId: pqStart.data.examId, answers: pqStart.data.questions.map(()=>0), negative:0 }, expRelogin.data.token);
  check('pastq submit analysis has explanation+src',
    pqSubmit.status === 200 && pqSubmit.data.analysis.length === 25 &&
    pqSubmit.data.analysis.every(a => a.explanation && a.src));
  const pqStart2 = await callB(B2, '/api/pastq/start', { cat:'bcs', subj:'all', count:25 }, expRelogin.data.token);
  const pqSet1 = new Set(pqStart.data.questions.map(q => q.q));
  check('pastq no-repeat: second practice set has zero overlap with first',
    pqStart2.status === 200 && pqStart2.data.questions.length === 25 &&
    pqStart2.data.questions.every(q => !pqSet1.has(q.q)) && pqStart2.data.repeated === 0);
  const pqBrowse = await callB(B2, '/api/pastq/browse?cat=bank&page=0', null, expRelogin.data.token);
  check('pastq browse premium answers+explanations',
    pqBrowse.status === 200 && pqBrowse.data.items.length === 10 &&
    pqBrowse.data.items.every(q => Number.isInteger(q.a) && q.e));
  // EVERY offered category+subject combination must return questions
  let pqCombosOk = true, pqComboCount = 0;
  for (const c of pqMeta.data.cats) {
    for (const sub of ['all', ...c.subjects]) {
      pqComboCount++;
      const r = await callB(B2, '/api/pastq/start', { cat: c.key, subj: sub, count: 10 }, expRelogin.data.token);
      if (r.status !== 200 || !r.data.questions.length) pqCombosOk = false;
      const br = await callB(B2, '/api/pastq/browse?cat=' + c.key + '&subj=' + encodeURIComponent(sub), null, expRelogin.data.token);
      if (br.status !== 200 || !br.data.items.length) pqCombosOk = false;
    }
  }
  const pqAll = await callB(B2, '/api/pastq/start', { cat:'all', subj:'all', count:10 }, expRelogin.data.token);
  const pqBogus = await callB(B2, '/api/pastq/start', { cat:'primary', subj:'কম্পিউটার', count:10 }, expRelogin.data.token);
  check('pastq every category+subject combo returns questions (premium practice+browse, fallback for empty combo)',
    pqCombosOk && pqComboCount >= 40 && pqAll.status === 200 && pqAll.data.questions.length === 10 &&
    pqBogus.status === 200 && pqBogus.data.questions.length === 10);
  const pqFree = await callB(B2, '/api/free-signup', { name:'PQ Free', phone:'01612345678', pin:'1234' });
  const pqFree1 = await callB(B2, '/api/pastq/start', { cat:'primary', count:50 }, pqFree.data.token);
  const pqFree2 = await callB(B2, '/api/pastq/start', { cat:'primary', count:10 }, pqFree.data.token);
  check('pastq free: one 10q sample then Premium lock, model-test free untouched',
    pqFree1.status === 200 && pqFree1.data.questions.length === 10 &&
    pqFree2.status === 403 && pqFree2.data.code === 'PREMIUM_ONLY' &&
    pqFree1.data.student.freeRemaining === 3);
  // Enlarged pool: a fresh student taking the SAME subject three times
  // (25 each) plus mixed must see zero repeats — the old 55-question
  // bank recycled questions from the third exam.
  const exSu = await callB(B2, '/api/free-signup', { name:'Exhaust', phone:'01512345678', pin:'1234' });
  const ex1 = await callB(B2, '/api/exams/start', { subject:'math', count:25 }, exSu.data.token);
  const ex2 = await callB(B2, '/api/exams/start', { subject:'math', count:25 }, exSu.data.token);
  const ex3 = await callB(B2, '/api/exams/start', { subject:'math', count:25 }, exSu.data.token);
  const exSets = [ex1, ex2, ex3].map(r => new Set(r.data.questions.map(q => q.q)));
  const exOverlap = (a, b) => [...a].filter(q => b.has(q)).length;
  check('enlarged pool: 3 consecutive same-subject 25q exams, zero overlap, all fresh',
    exSets.every(s2 => s2.size === 25) && exOverlap(exSets[0], exSets[1]) === 0 &&
    exOverlap(exSets[0], exSets[2]) === 0 && exOverlap(exSets[1], exSets[2]) === 0 &&
    ex1.data.fresh === 25 && ex2.data.fresh === 25 && ex3.data.fresh === 25 &&
    ex3.data.repeated === 0);
  // Exhaustion fallback (unit): tiny 30-question pool, 25 + 25 — second
  // exam has only 5 unseen, fills 20 least-recently-seen from the first.
  const unit = require('../server.js')._test;
  const tinyPool = Array.from({ length: 30 }, (_, i) =>
    ({ q: 'unit-q-' + i, o: ['a', 'b', 'c', 'd'], a: 0, e: 'x' }));
  const fakeStudent = { id: 'unit-student', seenQ: {}, lastQ: [] };
  const u1 = unit.pickNoRepeat(fakeStudent, [tinyPool], 25);
  const u2 = unit.pickNoRepeat(fakeStudent, [tinyPool], 25);
  const u1Set = new Set(u1.qids);
  check('exhaustion fallback: full exam, oldest-seen fill only after pool exhausted',
    u1.fresh === 25 && u1.repeated === 0 && u2.questions.length === 25 &&
    u2.fresh === 5 && u2.repeated === 20 &&
    u2.qids.filter(k => !u1Set.has(k)).length === 5);
  srv2.kill();
  await wait(400);

  // ---------- recovery with no admin account guides to setup ----------
  fs.writeFileSync(path.join(root, 'data.json'),
    JSON.stringify({ admin: null, students: [], payments: [], examSets: [], results: [] }));
  const env3 = { ...process.env, PORT: 3458, APP_SECRET: 'test-secret', ADMIN_SETUP_KEY: 'setup123' };
  delete env3.DATABASE_URL;
  const srv3 = spawn('node', ['server.js'], { cwd: root, env: env3 });
  await wait(1200);
  const B3 = 'http://localhost:3458';
  const recNoAdmin = await callB(B3, '/api/admin/recover',
    { phone: '01760655353', setupKey: 'setup123', newPassword: 'newadminpass', confirmPassword: 'newadminpass' });
  check('recovery with no admin account guides to setup',
    recNoAdmin.status === 400 && recNoAdmin.data.code === 'ADMIN_NOT_SETUP' && recNoAdmin.data.needSetup === true);
  const loginNoAdmin = await callB(B3, '/api/admin/login', { phone: '01760655353', password: 'whatever123' });
  check('admin login with no admin account distinct setup error',
    loginNoAdmin.status === 400 && loginNoAdmin.data.code === 'ADMIN_NOT_SETUP');
  const setup3 = await callB(B3, '/api/admin/setup', { phone: '+8801760655353', password: 'adminpass3', setupKey: 'setup123' });
  const login3 = await callB(B3, '/api/admin/login', { phone: '01760655353', password: 'adminpass3' });
  check('admin setup (normalized number) then login works', setup3.status === 200 && login3.status === 200);
  srv3.kill();
  await wait(300);

  // ---------- daily 8 PM live exam (fake clock, local only) ----------
  const liveTest = require('../server.js')._test;
  const setDec31 = liveTest.dailySetFor('2026-12-31');
  const setJan1 = liveTest.dailySetFor('2027-01-01');
  const setJan2 = liveTest.dailySetFor('2027-01-02');
  const qSet = a => new Set(a.map(q => q.q));
  const overlapN = (a, b) => [...qSet(a)].filter(q => qSet(b).has(q)).length;
  check('daily set: 25 unique, prepared 2027-01-01 set used, consecutive days no repeat',
    setDec31.length === 25 && qSet(setDec31).size === 25 &&
    setJan1.length === 25 && setJan1[0].q.includes('অগ্নিবীণা') &&
    overlapN(setDec31, setJan1) === 0 && overlapN(setJan1, setJan2) === 0 &&
    overlapN(setJan2, liveTest.dailySetFor('2027-01-03')) === 0);
  check('live window is 20:00-21:00 Asia/Dhaka (one full hour to join)',
    new Date(liveTest.liveWindowFor('2026-12-31').startMs).toISOString() === '2026-12-31T14:00:00.000Z' &&
    liveTest.liveWindowFor('2026-12-31').joinEndMs - liveTest.liveWindowFor('2026-12-31').startMs === 60 * 60e3 &&
    liveTest.dhakaDateStr(Date.UTC(2026, 11, 31, 14, 5)) === '2026-12-31');
  // Before 20:00: countdown phase, join refused.
  fs.writeFileSync(path.join(root, 'data.json'),
    JSON.stringify({ admin: null, students: [], payments: [], examSets: [], results: [] }));
  const envBefore = { ...process.env, PORT: 3459, APP_SECRET: 'test-secret', ADMIN_SETUP_KEY: 'setup123',
    JF_TEST_NOW_MS: String(Date.UTC(2026, 11, 31, 13, 0)) }; // 19:00 Dhaka
  delete envBefore.DATABASE_URL;
  const srvBefore = spawn('node', ['server.js'], { cwd: root, env: envBefore });
  await wait(1200);
  const B4 = 'http://localhost:3459';
  const earlySu = await callB(B4, '/api/free-signup', { name: 'Early', phone: '01412345678', pin: '1234' });
  const earlyStatus = await callB(B4, '/api/live/status', null, earlySu.data.token);
  const earlyStart = await callB(B4, '/api/live/start', {}, earlySu.data.token);
  check('daily live before 20:00: countdown phase, join refused, free tests untouched',
    earlyStatus.data.phase === 'before' && earlyStatus.data.enabled === true &&
    earlyStatus.data.premiumOnly === false &&
    earlyStatus.data.startsAt === '2026-12-31T14:00:00.000Z' &&
    earlyStart.status === 403 && earlyStart.data.code === 'LIVE_NOT_OPEN' &&
    earlySu.data.student.freeRemaining === 3);
  srvBefore.kill(); await wait(400);
  // 20:05 Dhaka: open window, two students, same set, one attempt, leaderboard.
  fs.writeFileSync(path.join(root, 'data.json'),
    JSON.stringify({ admin: null, students: [], payments: [], examSets: [], results: [] }));
  const envLive = { ...process.env, PORT: 3460, APP_SECRET: 'test-secret', ADMIN_SETUP_KEY: 'setup123',
    JF_TEST_NOW_MS: String(Date.UTC(2026, 11, 31, 14, 5)) }; // 20:05 Dhaka
  delete envLive.DATABASE_URL;
  const srvLive = spawn('node', ['server.js'], { cwd: root, env: envLive });
  await wait(1200);
  const B5 = 'http://localhost:3460';
  const liveA = await callB(B5, '/api/free-signup', { name: 'Live A', phone: '01412345678', pin: '1234' });
  const liveB = await callB(B5, '/api/free-signup', { name: 'Live B', phone: '01512345678', pin: '1234' });
  const statusA = await callB(B5, '/api/live/status', null, liveA.data.token);
  const startA = await callB(B5, '/api/live/start', {}, liveA.data.token);
  const startB = await callB(B5, '/api/live/start', {}, liveB.data.token);
  check('daily live open 20:05: same 25 questions for everyone, no answers leaked, free untouched',
    statusA.data.phase === 'open' && startA.status === 200 && startB.status === 200 &&
    startA.data.questions.length === 25 &&
    JSON.stringify(startA.data.questions) === JSON.stringify(startB.data.questions) &&
    startA.data.questions.every(q => q.a === undefined) &&
    startA.data.student.freeRemaining === 3 && startA.data.durationSec === 1500);
  const resumeA = await callB(B5, '/api/live/start', {}, liveA.data.token);
  check('daily live re-join resumes the same single attempt',
    resumeA.status === 200 && resumeA.data.resumed === true && resumeA.data.examId === startA.data.examId);
  const answerOf = qtext => {
    for (const k of ['bangla', 'english', 'gk', 'math']) {
      const hit = BANK[k].find(q => q.q === qtext);
      if (hit) return hit.a;
    }
    return 0;
  };
  const rightAnswers = startA.data.questions.map(q => answerOf(q.q));
  const wrongAnswers = rightAnswers.map(a => (a + 1) % 4);
  const submitB = await callB(B5, '/api/live/submit', { examId: startB.data.examId, answers: wrongAnswers }, liveB.data.token);
  const submitA = await callB(B5, '/api/live/submit', { examId: startA.data.examId, answers: rightAnswers }, liveA.data.token);
  check('daily live submit: result + analysis + daily leaderboard ordering (score, then time)',
    submitA.status === 200 && submitA.data.result.score === 25 && submitA.data.analysis.length === 25 &&
    submitB.data.result.score === 0 &&
    submitA.data.leaderboard.participants === 2 &&
    submitA.data.leaderboard.top[0].name === 'Live A' && submitA.data.leaderboard.top[0].rank === 1 &&
    submitA.data.leaderboard.top[1].name === 'Live B' &&
    submitA.data.leaderboard.me.rank === 1 &&
    submitA.data.student.freeRemaining === 3);
  // Public profile: B opens A's profile from the leaderboard id.
  const profA = await callB(B5, '/api/students/' + submitA.data.leaderboard.top[0].studentId + '/profile', null, liveB.data.token);
  const profJson = JSON.stringify(profA.data);
  check('public profile: counts/badge/recent, NO phone/PIN/TrxID/payment fields',
    profA.status === 200 && profA.data.profile.name === 'Live A' &&
    profA.data.profile.badge === 'Free' && profA.data.profile.premium === false &&
    profA.data.profile.totalExams >= 1 && profA.data.profile.liveExams === 1 &&
    profA.data.profile.avgAccuracy === 100 && profA.data.profile.best.pct === 100 &&
    profA.data.profile.recentResults.length >= 1 && !!profA.data.profile.joined &&
    !profJson.includes('phone') && !profJson.includes('pin') && !profJson.includes('trxid') &&
    !profJson.includes('sender') && !profJson.includes('payments'));
  check('leaderboard rows are tappable to public profile in UI code',
    appJs.includes('data-student-profile') && appJs.includes('viewPublicProfile') &&
    appJs.includes('/api/students/') && appJs.includes('মোট পরীক্ষা দিয়েছে'));
  const againA = await callB(B5, '/api/live/start', {}, liveA.data.token);
  const statusAfter = await callB(B5, '/api/live/status', null, liveA.data.token);
  check('daily live one attempt per day enforced server-side; status shows submitted + leaderboard',
    againA.status === 403 && againA.data.code === 'LIVE_ALREADY_DONE' &&
    statusAfter.data.submitted === true && statusAfter.data.myResult.score === 25 &&
    statusAfter.data.leaderboard.me.rank === 1);
  // No-repeat: live questions are marked seen, next model test avoids them.
  const modelAfterLive = await callB(B5, '/api/exams/start', { subject: 'mixed', count: 25 }, liveA.data.token);
  const liveQTexts = new Set(startA.data.questions.map(q => q.q));
  check('daily live questions marked seen (model test does not repeat them; free count normal)',
    modelAfterLive.status === 200 &&
    modelAfterLive.data.questions.every(q => !liveQTexts.has(q.q)) &&
    modelAfterLive.data.student.freeRemaining === 2);
  // Admin toggles: Premium-only blocks free, off disables; student cannot toggle.
  const liveAdmin = await callB(B5, '/api/admin/setup', { phone: '01760655353', password: 'adminpass', setupKey: 'setup123' });
  const stuToggle = await callB(B5, '/api/admin/live-settings', { enabled: false }, liveA.data.token);
  const premOnly = await callB(B5, '/api/admin/live-settings', { enabled: true, premiumOnly: true }, liveAdmin.data.token);
  const liveC = await callB(B5, '/api/free-signup', { name: 'Live C', phone: '01612345678', pin: '1234' });
  const blockedC = await callB(B5, '/api/live/start', {}, liveC.data.token);
  const dashLive = await callB(B5, '/api/admin/dashboard', null, liveAdmin.data.token);
  check('admin toggle Premium-only blocks free student; dashboard shows settings + participants',
    stuToggle.status === 403 && premOnly.status === 200 && premOnly.data.dailyLive.premiumOnly === true &&
    blockedC.status === 403 && blockedC.data.code === 'PREMIUM_ONLY' &&
    dashLive.data.dailyLive.premiumOnly === true &&
    dashLive.data.dailyLive.participants.length === 2 &&
    dashLive.data.dailyLive.participants[0].name === 'Live A');
  const turnOff = await callB(B5, '/api/admin/live-settings', { enabled: false, premiumOnly: false }, liveAdmin.data.token);
  const statusOff = await callB(B5, '/api/live/status', null, liveC.data.token);
  const startOff = await callB(B5, '/api/live/start', {}, liveC.data.token);
  check('admin on/off switch disables daily live exam',
    turnOff.status === 200 && statusOff.data.phase === 'disabled' &&
    startOff.status === 403 && startOff.data.code === 'LIVE_DISABLED');
  // ---------- push notifications (subscribe/dedupe/admin send/cron) ----------
  const vapidPub = await callB(B5, '/api/push/public-key');
  const vapidPub2 = await callB(B5, '/api/push/public-key');
  check('push public key served, stable across calls (keys generated once)',
    vapidPub.status === 200 && /^[A-Za-z0-9_-]{80,}$/.test(vapidPub.data.publicKey || '') &&
    vapidPub.data.publicKey === vapidPub2.data.publicKey &&
    !JSON.stringify(vapidPub.data).includes('private'));
  const _ecdh = require('crypto').createECDH('prime256v1'); _ecdh.generateKeys();
  const fakeKeys = { publicKey: _ecdh.getPublicKey(null, 'uncompressed').toString('base64url'),
    privateKey: _ecdh.getPrivateKey().toString('base64url') };
  const fakeSub = { endpoint: 'https://fcm.googleapis.com/fcm/send/test-endpoint-123',
    keys: { p256dh: fakeKeys.publicKey, auth: fakeKeys.privateKey } };
  const badSub = await callB(B5, '/api/push/subscribe', { subscription: { endpoint: 'https://evil.example.com/x', keys: fakeSub.keys } }, liveA.data.token);
  const badSub2 = await callB(B5, '/api/push/subscribe', { subscription: {} }, liveA.data.token);
  check('push subscribe rejects invalid/non-push-service endpoints',
    badSub.status === 400 && badSub.data.code === 'INVALID_SUBSCRIPTION' && badSub2.status === 400);
  const sub1 = await callB(B5, '/api/push/subscribe', { subscription: fakeSub }, liveA.data.token);
  const sub2 = await callB(B5, '/api/push/subscribe', { subscription: fakeSub }, liveA.data.token);
  const pushStatus = await callB(B5, '/api/admin/push/status', null, liveAdmin.data.token);
  const dashPush = await callB(B5, '/api/admin/dashboard', null, liveAdmin.data.token);
  check('push subscribe stored once (deduped by endpoint), admin count is real',
    sub1.status === 200 && sub1.data.subscribers === 1 && sub2.data.subscribers === 1 &&
    pushStatus.status === 200 && pushStatus.data.subscribers === 1 &&
    dashPush.data.push.subscribers === 1);
  const stuPushSend = await callB(B5, '/api/admin/push/send', { title: 'x', body: 'y' }, liveA.data.token);
  const noTextSend = await callB(B5, '/api/admin/push/send', { title: '', body: '' }, liveAdmin.data.token);
  check('push send admin-only; empty title/body rejected',
    stuPushSend.status === 403 && stuPushSend.data.code === 'ADMIN_ONLY' &&
    noTextSend.status === 400 && noTextSend.data.code === 'PUSH_TEXT_REQUIRED');
  const adminSend = await callB(B5, '/api/admin/push/send',
    { title: '🔴 আজ রাত ৮টায় লাইভ পরীক্ষা', body: 'টেস্ট বার্তা' }, liveAdmin.data.token);
  check('admin push send attempts delivery and reports sent/failed counts',
    adminSend.status === 200 && adminSend.data.sent + adminSend.data.failed === 1 &&
    typeof adminSend.data.subscribers === 'number');
  const cronSkip = await callB(B5, '/api/cron/live-reminder');
  check('cron live-reminder outside evening window sends nothing',
    cronSkip.status === 200 && !!cronSkip.data.skipped);
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  check('vercel cron scheduled daily 13:00 UTC (19:00 Dhaka, fires within the hour)',
    Array.isArray(vercelCfg.crons) && vercelCfg.crons.some(c =>
      c.path === '/api/cron/live-reminder' && c.schedule === '0 13 * * *'));
  const unsub = await callB(B5, '/api/push/unsubscribe', { endpoint: fakeSub.endpoint }, liveA.data.token);
  check('push unsubscribe removes only that endpoint',
    unsub.status === 200 && unsub.data.subscribers <= 1);
  srvLive.kill(); await wait(300);
  // 20:50 Dhaka: still inside the one-hour join window (20:00-21:00).
  fs.writeFileSync(path.join(root, 'data.json'),
    JSON.stringify({ admin: null, students: [], payments: [], examSets: [], results: [] }));
  const envLate = { ...process.env, PORT: 3461, APP_SECRET: 'test-secret', ADMIN_SETUP_KEY: 'setup123',
    JF_TEST_NOW_MS: String(Date.UTC(2026, 11, 31, 14, 50)) }; // 20:50 Dhaka
  delete envLate.DATABASE_URL;
  const srvLate = spawn('node', ['server.js'], { cwd: root, env: envLate });
  await wait(1200);
  const B6 = 'http://localhost:3461';
  const lateSu = await callB(B6, '/api/free-signup', { name: 'Late Joiner', phone: '01712345678', pin: '1234' });
  const lateStatus = await callB(B6, '/api/live/status', null, lateSu.data.token);
  const lateStart = await callB(B6, '/api/live/start', {}, lateSu.data.token);
  check('daily live late join 20:50: open until 21:00, own 25 minutes, free untouched',
    lateStatus.data.phase === 'open' &&
    lateStatus.data.joinEndsAt === '2026-12-31T15:00:00.000Z' &&
    lateStart.status === 200 && lateStart.data.questions.length === 25 &&
    lateStart.data.durationSec === 1500 && lateStart.data.student.freeRemaining === 3);
  srvLate.kill(); await wait(300);
  try { fs.unlinkSync(path.join(root, 'data.json')); } catch {}
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); srv.kill(); process.exit(1); });

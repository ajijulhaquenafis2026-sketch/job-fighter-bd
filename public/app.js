const $ = s => document.querySelector(s);
const app = $('#app');
let cfg = { payNumber: '01760655353', price: 100, days: 30, adminSetup: false };
let me = JSON.parse(localStorage.getItem('jf_student') || 'null');
let sToken = localStorage.getItem('jf_stoken') || '';
let aToken = sessionStorage.getItem('jf_atoken') || '';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const bn = n => String(n).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
async function api(path, opts = {}, admin = false) {
  // Timeout so a slow/hung network can never leave the loading overlay
  // spinning forever with the button disabled (looks like "cannot enter").
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25000);
  let r;
  try {
    r = await fetch(path, { method: opts.method || (opts.body ? 'POST' : 'GET'),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (admin ? aToken : sToken) },
      body: opts.body ? JSON.stringify(opts.body) : undefined, signal: ctl.signal });
  } catch (e) {
    throw new Error(e && e.name === 'AbortError'
      ? 'নেট ধীর বা সার্ভার সাড়া দিচ্ছে না। একটু পরে আবার সাইন ইন চাপো।'
      : 'নেট সংযোগ পাওয়া যাচ্ছে না। ইন্টারনেট চেক করে আবার চেষ্টা করো।');
  } finally { clearTimeout(timer); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || 'সমস্যা হয়েছে'), data, { status: r.status });
  return data;
}
// Same normalization as the server: +880/880 prefix, spaces/dashes and
// Bengali digits (০১৭…) all become the canonical 01XXXXXXXXX number.
const bnDigits = s => String(s ?? '').replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d));
function normPhone(p) {
  let d = bnDigits(p).replace(/[\s\-()]/g, '');
  if (d.startsWith('+880')) d = '0' + d.slice(4);
  else if (d.startsWith('00880')) d = '0' + d.slice(5);
  else if (/^8801[3-9]\d{8}$/.test(d)) d = '0' + d.slice(3);
  return d;
}
const normPin = p => bnDigits(p).replace(/\s/g, '');
// ---------- branded loading overlay (login/submit/refresh) ----------
// Animated logo + spinning ring while an action runs. withLoading() disables
// the triggering button (no double-submit) and ALWAYS hides in finally —
// success or error. Counter-based so nested/overlapping actions stay correct.
let loadingCount = 0, loadingEl = null;
function showLoading() {
  loadingCount++;
  if (!loadingEl) {
    loadingEl = document.createElement('div');
    loadingEl.id = 'loadingOverlay';
    loadingEl.setAttribute('role', 'status');
    loadingEl.setAttribute('aria-live', 'polite');
    loadingEl.setAttribute('aria-label', 'লোড হচ্ছে');
    loadingEl.innerHTML = `<div class="loading-box"><div class="loading-ring"><img src="${LOGO}" alt=""></div>
      <div class="loading-text">লোড হচ্ছে<span class="loading-dots"><i>.</i><i>.</i><i>.</i></span></div></div>`;
    document.body.appendChild(loadingEl);
  }
  loadingEl.classList.add('show');
  document.body.setAttribute('aria-busy', 'true');
  app.setAttribute('aria-busy', 'true');
}
function hideLoading() {
  loadingCount = Math.max(0, loadingCount - 1);
  if (loadingCount > 0) return;
  if (loadingEl) loadingEl.classList.remove('show');
  document.body.removeAttribute('aria-busy');
  app.removeAttribute('aria-busy');
}
async function withLoading(fn, btn) {
  if (btn && btn.disabled) return; // already running: block double-submit
  if (btn) btn.disabled = true;
  showLoading();
  try { return await fn(); }
  finally { hideLoading(); if (btn && btn.isConnected) btn.disabled = false; }
}
function msg(el, text, ok) { const m = $(el); if (m) { m.className = ok ? 'ok' : 'err'; m.textContent = text; } }
function header() {
  return `<div class="top"><img src="${LOGO}" alt="logo"><div><b>Job Fighter BD</b><br><span class="muted">সরকারি চাকরির প্রস্তুতি</span></div>
  <span style="flex:1"></span>${me?.photo ? `<img src="${me.photo}" alt="">` : ''}<span>${esc(me?.name || '')}</span></div>`;
}
function hero() {
  return `<img class="logo" src="${LOGO}" alt="Job Fighter BD logo">
  <h1>Job Fighter <span class="bd">BD</span></h1>
  <div class="banner">সরকারি চাকরির প্রস্তুতি</div>
  <p class="sub">প্রতিদিন মডেল টেস্ট • MCQ প্র্যাকটিস</p>`;
}


// ---------- WhatsApp support (যেকোনো সহযোগিতার জন্য) ----------
const WA_NUMBER = '01867456666';
const WA_LINK = 'https://wa.me/8801867456666';
const WA_SVG = `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413"/></svg>`;
function waSupportHTML(compact) {
  return `<div class="wa-support${compact ? ' compact' : ''}">
    <div class="wa-support-text"><b>যেকোনো সহযোগিতার জন্য</b><br><span>WhatsApp-এ মেসেজ করো: <b>${WA_NUMBER}</b></span></div>
    <a class="wa-btn" href="${WA_LINK}" target="_blank" rel="noopener">${WA_SVG}<span>WhatsApp<br>${WA_NUMBER}</span></a></div>`;
}

// ---------- PWA: Add to Home Screen / install ----------
let deferredInstallPrompt = null;
let appInstalled = false;
const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); // show our own button instead of the mini-infobar
  deferredInstallPrompt = e;
});
window.addEventListener('appinstalled', () => {
  appInstalled = true;
  deferredInstallPrompt = null;
  document.querySelectorAll('.install-wrap').forEach(el => el.remove());
});
function installBtnHTML() {
  if (appInstalled || isStandalone()) return ''; // already on home screen
  return `<div class="install-wrap">
    <button class="install-btn" data-install>📱 হোম স্ক্রিনে অ্যাড করো</button>
    <div class="install-help" hidden>
      <b>কীভাবে অ্যাড করবে:</b><br>
      ⚠️ <b>Chrome ব্রাউজার ব্যবহার করো</b> — Opera Mini দিয়ে অ্যাড করলে লোগোর আইকন আসবে না, সাধারণ আইকন দেখাবে।<br>
      ১) Chrome ব্রাউজারে এই পেজ খুলে উপরের ডানদিকের <b>⋮ মেনু</b>তে চাপ দাও<br>
      ২) <b>“Add to Home screen”</b> / <b>“Install app”</b> (হোম স্ক্রিনে যোগ করো) বেছে নাও<br>
      ৩) <b>“Add” / “Install”</b> চাপলেই হোম স্ক্রিনে Job Fighter BD আইকন চলে আসবে 🎉<br>
      <span class="muted">iPhone হলে Safari-তে Share (⬆️) → “Add to Home Screen” চাপো।</span>
    </div></div>`;
}
function bindInstall() {
  document.querySelectorAll('[data-install]').forEach(btn => {
    btn.onclick = async () => {
      if (deferredInstallPrompt) {
        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        promptEvent.prompt();
        const choice = await promptEvent.userChoice.catch(() => null);
        if (choice && choice.outcome === 'accepted') {
          appInstalled = true;
          document.querySelectorAll('.install-wrap').forEach(el => el.remove());
        }
      } else {
        const help = btn.parentElement.querySelector('.install-help');
        if (help) help.hidden = !help.hidden;
      }
    };
  });
}
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then(reg => reg.update && reg.update()).catch(() => {});
  });
}

// ---------- first page / sign-in ----------
// Compact scenic login (Ajijul's design image): sky + leaves + Shaheed Minar +
// Bangladesh flag drawn with inline SVG (no external images), options close
// together so the whole page fits one mobile screen.
function loginSkySVG() {
  const leaf = (x, y, r, fill) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * .42}" fill="${fill}" transform="rotate(-38 ${x} ${y})"/>`;
  const leavesTL = [[8,6,26,'#1b8a43'],[34,2,24,'#27ae60'],[58,8,20,'#0d7a3e'],[16,26,22,'#27ae60'],[44,24,18,'#57cc7a'],[70,22,15,'#1b8a43'],[4,48,17,'#0d5c2e'],[28,44,15,'#3fbf63']].map(a=>leaf(...a)).join('');
  const leavesTR = [[424,4,20,'#1b8a43'],[402,0,17,'#27ae60'],[428,24,15,'#0d7a3e']].map(a=>leaf(...a)).join('');
  return `<svg class="sl-sky" viewBox="0 0 430 238" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
    <defs>
      <linearGradient id="slSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#5db9f5"/><stop offset=".55" stop-color="#bfe7fd"/><stop offset="1" stop-color="#eef9ff"/>
      </linearGradient>
      <linearGradient id="slMinar" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#8d9aa5"/><stop offset=".5" stop-color="#e6edf2"/><stop offset="1" stop-color="#7c8a94"/>
      </linearGradient>
    </defs>
    <rect width="430" height="238" fill="url(#slSky)"/>
    <g fill="#ffffff" opacity=".9">
      <ellipse cx="70" cy="52" rx="42" ry="13"/><ellipse cx="98" cy="44" rx="28" ry="11"/>
      <ellipse cx="238" cy="34" rx="38" ry="11"/><ellipse cx="262" cy="27" rx="24" ry="9"/>
      <ellipse cx="150" cy="86" rx="30" ry="9" opacity=".7"/>
    </g>
    <g fill="none" stroke="#33566b" stroke-width="2" stroke-linecap="round" opacity=".75">
      <path d="M52 96 q7 -7 14 0 q7 -7 14 0"/><path d="M238 66 q6 -6 12 0 q6 -6 12 0"/>
    </g>
    <g aria-label="Shaheed Minar">
      <path d="M282 238 L320 108 L340 238 Z" fill="url(#slMinar)"/>
      <path d="M362 238 L380 108 L416 238 Z" fill="url(#slMinar)"/>
      <path d="M334 238 L351 40 L368 238 Z" fill="url(#slMinar)"/>
      <g stroke="#5f6e78" stroke-width="1.6" opacity=".65">
        <path d="M351 52 L346 238"/><path d="M351 52 L358 238"/>
        <path d="M320 116 L312 238"/><path d="M380 116 L390 238"/>
      </g>
      <circle cx="351" cy="152" r="14" fill="#f42a41"/>
      <path d="M268 238 Q351 222 430 238 L430 238 L268 238Z" fill="#57a773"/>
    </g>
    <g aria-label="Bangladesh flag">
      <rect x="390" y="26" width="3.5" height="118" fill="#37474f"/>
      <path d="M394 28 q20 -7 36 1 v27 q-16 -8 -36 -1 Z" fill="#006a4e"/>
      <circle cx="411" cy="42" r="8.5" fill="#f42a41"/>
    </g>
    ${leavesTL}${leavesTR}
  </svg>`;
}
function loginFooterSVG() {
  const leaf = (x, y, r, fill) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * .42}" fill="${fill}" transform="rotate(-42 ${x} ${y})"/>`;
  const leaves = [[10,44,24,'#0d5c2e'],[34,48,22,'#1b8a43'],[58,50,19,'#27ae60'],[16,28,18,'#27ae60'],[42,32,16,'#57cc7a'],[78,52,15,'#0d7a3e'],[4,24,14,'#57cc7a']].map(a=>leaf(...a)).join('');
  return `<svg class="sl-wave" viewBox="0 0 430 56" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path d="M0 34 Q140 8 280 26 T430 18 V56 H0 Z" fill="#c8102e"/>
    <path d="M0 42 Q150 16 300 34 T430 28 V56 H0 Z" fill="#0d7a3e"/>
    <path d="M0 50 Q170 28 430 40 V56 H0 Z" fill="#052e15"/>
    ${leaves}
  </svg>`;
}
const PHONE_SVG = `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/></svg>`;
const LOCK_SVG = `<svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><path d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5Zm-3 8V7a3 3 0 1 1 6 0v3H9Zm3 4a2 2 0 0 1 1 3.73V19a1 1 0 1 1-2 0v-1.27A2 2 0 0 1 12 14Z"/></svg>`;
function viewLogin(loginMsg) {
  document.body.classList.remove('admin-mode');
  document.body.classList.add('login-mode');
  app.innerHTML = `<div class="scenic-login">
    <header class="sl-header">
      ${loginSkySVG()}
      <img class="sl-logo" src="${LOGO}" alt="Job Fighter BD logo">
      <h1 class="sl-title">Job Fighter <span>BD</span></h1>
      <div class="sl-pill">— সরকারি চাকরির প্রস্তুতি —</div>
      <p class="sl-sub">প্রতিদিন মডেল টেস্ট • MCQ প্র্যাকটিস</p>
    </header>
    <div class="sl-card">
      <div class="sl-field">
        <span class="sl-field-icon">${PHONE_SVG}</span>
        <div><label for="phone">মোবাইল নম্বর</label>
        <input id="phone" name="student-phone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="01XXXXXXXXX"></div>
      </div>
      <div class="sl-field">
        <span class="sl-field-icon">${LOCK_SVG}</span>
        <div><label for="pin">PIN (ছাত্র অ্যাকাউন্টের, অ্যাডমিন পাসওয়ার্ড নয়)</label>
        <div class="pin-wrap"><input id="pin" name="student-pin" type="password" inputmode="numeric" autocomplete="off" placeholder="আপনার PIN">
        <button type="button" class="pin-eye" id="pinEye" aria-label="PIN দেখো/লুকাও">👁</button></div></div>
      </div>
      <button class="sl-login-btn" id="login"><span class="sl-enter" aria-hidden="true">➜</span> সাইন ইন করুন <span aria-hidden="true">→</span></button>
      <div id="m"></div>
      <div class="sl-divider"><span>অথবা</span></div>
      <button class="sl-dashed" id="goSignup" title="নতুন অ্যাকাউন্ট"><span class="sl-coin" aria-hidden="true">🪙</span> মাত্র ${bn(cfg.price)} টাকায় ${bn(cfg.days)} দিন</button>
      <button class="sl-dashed" id="goAdmin"><span class="sl-admin-icon" aria-hidden="true">👤</span> অ্যাডমিন লগইন</button>
      <a class="sl-wa" href="${WA_LINK}" target="_blank" rel="noopener">
        <span class="sl-wa-icon">${WA_SVG}</span>
        <span class="sl-wa-text"><b>হোয়াটসঅ্যাপ সাপোর্ট</b><b>${WA_NUMBER}</b></span>
        <span class="sl-wa-chev" aria-hidden="true">›</span></a>
    </div>
    ${installBtnHTML()}
    <footer class="sl-footer">${loginFooterSVG()}</footer>
  </div>`;
  bindInstall();
  if (loginMsg) msg('#m', loginMsg);
  $('#pinEye').onclick = () => { const f = $('#pin'); f.type = f.type === 'password' ? 'text' : 'password'; f.focus(); };
  const doLogin = () => $('#login').click();
  $('#phone').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
  $('#pin').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
  $('#login').onclick = e => withLoading(async () => {
    const phone = normPhone($('#phone').value), pin = normPin($('#pin').value);
    if (!/^01[3-9]\d{8}$/.test(phone)) { msg('#m', 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দাও (যেমন 017XXXXXXXX)'); return; }
    if (!pin) { msg('#m', 'PIN দাও — অ্যাকাউন্ট খোলার সময় যে ৪–৬ সংখ্যার PIN বানিয়েছিলে'); return; }
    try { const d = await api('/api/login', { body: { phone, pin } });
      sToken = d.token; me = d.student; localStorage.setItem('jf_stoken', sToken); localStorage.setItem('jf_student', JSON.stringify(me)); await viewHome();
    } catch (err) { msg('#m', err.message); }
  }, e.currentTarget);
  $('#goSignup').onclick = viewSignup;
  $('#goAdmin').onclick = viewAdminLogin;
}
function viewSignup() { document.body.classList.remove('login-mode');
  app.innerHTML = `${hero()}<div class="card"><h2 class="center">নতুন অ্যাকাউন্ট (${bn(cfg.price)} টাকায় ১ মাস)</h2>
    <div class="ok">আগে বিকাশ/নগদ <b>Send Money</b> করো এই নম্বরে: <b id="paynum">${cfg.payNumber}</b>
    <button class="small ghost" id="copy">নম্বর কপি</button><br>তারপর নিচে তথ্য দিয়ে রিকোয়েস্ট পাঠাও। অ্যাডমিন যাচাই করে অ্যাকসেপ্ট করলে ৩০ দিন পরীক্ষা দিতে পারবে।</div>
    <label>নাম</label><input id="name">
    <label>মোবাইল নম্বর</label><input id="phone" inputmode="numeric" placeholder="01XXXXXXXXX">
    <label>PIN বানাও (৪–৬ সংখ্যা)</label><input id="pin" name="student-pin" type="password" inputmode="numeric" autocomplete="off">
    <label>কোন মাধ্যমে পাঠিয়েছ?</label><select id="method"><option>bKash</option><option>Nagad</option></select>
    <label>যে নম্বর থেকে টাকা পাঠিয়েছ</label><input id="sender" inputmode="numeric" placeholder="01XXXXXXXXX">
    <label>TrxID</label><input id="trxid" placeholder="যেমন: 9HX7K2LMNP">
    <button id="go">রিকোয়েস্ট পাঠাও</button><div id="m"></div>
    <button class="ghost" id="back">← সাইন ইন</button>${waSupportHTML(true)}</div>`;
  $('#copy').onclick = () => navigator.clipboard.writeText(cfg.payNumber);
  $('#back').onclick = viewLogin;
  $('#go').onclick = async e => {
    let d = null;
    await withLoading(async () => {
      try { d = await api('/api/signup', { body: { name: $('#name').value.trim(), phone: normPhone($('#phone').value), pin: normPin($('#pin').value),
        method: $('#method').value, sender: normPhone($('#sender').value), trxid: $('#trxid').value.trim() } });
        sToken = d.token; me = d.student; localStorage.setItem('jf_stoken', sToken); localStorage.setItem('jf_student', JSON.stringify(me));
      } catch (err) { msg('#m', err.message); }
    }, e.currentTarget);
    if (d) { alert(d.message); await withLoading(() => viewHome()); }
  };
}

// ---------- student home ----------
async function viewHome() { document.body.classList.remove('login-mode');
  try { me = (await api('/api/me')).student; localStorage.setItem('jf_student', JSON.stringify(me)); }
  catch (e) {
    if (e && e.status === 401) { sToken = ''; me = null; localStorage.removeItem('jf_stoken'); localStorage.removeItem('jf_student');
      return viewLogin('সেশন শেষ হয়ে গেছে। আবার নম্বর ও PIN দিয়ে সাইন ইন করো।'); }
    return viewLogin((e && e.message) || 'তথ্য লোড হয়নি। আবার সাইন ইন চাপো।');
  }
  const st = me.status;
  const statusText = { active: 'সক্রিয় ✅', pending: 'পেন্ডিং ⏳ অ্যাডমিনের অনুমোদনের অপেক্ষায়', rejected: 'বাতিল ❌', expired: 'মেয়াদ শেষ ❌' }[st];
  let live = [], results = [], banks = {}, board = null;
  const [examsRes, boardRes] = await Promise.allSettled([
    st === 'active' ? api('/api/exams') : Promise.resolve(null), api('/api/leaderboard')]);
  if (examsRes.status === 'fulfilled' && examsRes.value) { live = examsRes.value.live; results = examsRes.value.results; banks = examsRes.value.banks || {}; }
  if (boardRes.status === 'fulfilled') board = boardRes.value;
  app.innerHTML = `${header()}<div class="card">
    <p>অবস্থা: <span class="badge ${st}">${statusText}</span>
    ${me.expiry ? `<br><span class="muted">মেয়াদ শেষ: ${new Date(me.expiry).toLocaleDateString('bn-BD')}</span>` : ''}</p>
    <div class="row"><button class="ghost" id="statusBtn">আমার রিকোয়েস্টের অবস্থা</button>
    <button class="ghost" id="profileBtn">প্রোফাইল এডিট</button></div>
    <button class="ghost" id="logout">সাইন আউট</button>${installBtnHTML()}${waSupportHTML(true)}</div>
    ${st !== 'active' ? `<div class="card"><p>${st === 'expired' || st === 'rejected' ? 'আবার ১০০ টাকা পাঠিয়ে নতুন TrxID দিয়ে রিকোয়েস্ট করো।' : 'অ্যাডমিন অ্যাকসেপ্ট করলেই পরীক্ষা চালু হবে।'}</p>
      <button id="renew">${st === 'pending' ? 'অবস্থা আবার চেক করো' : 'নবায়ন / নতুন রিকোয়েস্ট'}</button></div>` : `
    <div class="card"><h3>📝 মডেল টেস্ট দাও</h3>
      <p class="muted">বিষয় বেছে নাও — প্রতিটা বিষয়ে আলাদা আলাদা পরীক্ষা দিতে পারো, আবার সব বিষয় একত্রেও দিতে পারো।</p>
      <div class="subjects">
        ${[['bangla','📖','বাংলা'],['english','🔤','ইংরেজি'],['gk','🌍','সাধারণ জ্ঞান'],['math','➗','গণিত']]
          .map(([k, icon, label]) => `<button class="subj-card" data-subject="${k}"><span class="subj-icon">${icon}</span>${label}
            ${banks[k] ? `<span class="subj-bank">${bn(banks[k])}টি প্রশ্নের ব্যাংক</span>` : ''}</button>`).join('')}
        <button class="subj-card mixed" data-subject="mixed"><span class="subj-icon">🎯</span>সব বিষয় একত্রে (মিশ্র)
          <span class="subj-bank">বাংলা + ইংরেজি + সাধারণ জ্ঞান + গণিত${banks.mixed ? ` • মোট ${bn(banks.mixed)}টি প্রশ্ন` : ''}</span></button>
      </div>
      <label>প্রশ্ন সংখ্যা</label>
      <div class="count-row">${[10, 15, 25].map(n => `<button class="count-btn" data-count="${n}">${bn(n)}টি</button>`).join('')}</div>
      <label><input type="checkbox" id="timer" style="width:auto"> টাইমার (প্রশ্নপ্রতি ১ মিনিট)</label>
      <label><input type="checkbox" id="neg" style="width:auto"> নেগেটিভ মার্কিং (ভুলে −০.২৫)</label>
      <button id="start">পরীক্ষা শুরু করো</button><div id="m"></div></div>
    ${live.length ? `<div class="card"><h3>🔴 লাইভ টেস্ট ও বিশেষ পরীক্ষা</h3>
      ${live.map(e => `<p><b>${esc(e.title)}</b> — ${bn(e.count)} প্রশ্ন <button class="small" data-set="${e.id}">শুরু করো</button></p>`).join('')}</div>` : ''}
    ${results.length ? `<div class="card"><h3>আমার ফলাফল</h3><table>${results.map(r =>
      `<tr><td>${esc(r.title)}</td><td>${bn(r.score)}/${bn(r.total)}</td><td>${new Date(r.created).toLocaleDateString('bn-BD')}</td></tr>`).join('')}</table></div>` : ''}`}`;
  if (board) app.innerHTML += leaderboardHTML(board);
  bindInstall();
  $('#logout').onclick = () => { sToken = ''; me = null; localStorage.removeItem('jf_stoken'); localStorage.removeItem('jf_student'); viewLogin(); };
  $('#statusBtn').onclick = viewStatus;
  $('#profileBtn').onclick = viewProfile;
  const renew = $('#renew'); if (renew) renew.onclick = () => st === 'pending' ? viewHome() : viewSignup();
  const start = $('#start');
  if (start) {
    let selSubject = 'mixed', selCount = 10;
    const subjNames = { bangla: 'বাংলা', english: 'ইংরেজি', gk: 'সাধারণ জ্ঞান', math: 'গণিত', mixed: 'সব বিষয় একত্রে (মিশ্র)' };
    const paint = () => {
      document.querySelectorAll('[data-subject]').forEach(b => b.classList.toggle('sel', b.dataset.subject === selSubject));
      document.querySelectorAll('[data-count]').forEach(b => b.classList.toggle('sel', Number(b.dataset.count) === selCount));
      start.textContent = `${subjNames[selSubject]} পরীক্ষা শুরু করো (${bn(selCount)} প্রশ্ন) →`;
    };
    document.querySelectorAll('[data-subject]').forEach(b => b.onclick = () => { selSubject = b.dataset.subject; paint(); });
    document.querySelectorAll('[data-count]').forEach(b => b.onclick = () => { selCount = Number(b.dataset.count); paint(); });
    paint();
    start.onclick = () => withLoading(async () => {
      try { const d = await api('/api/exams/start', { body: { subject: selSubject, count: selCount } });
        runExam(d, $('#timer').checked ? d.questions.length * 60 : 0, $('#neg').checked ? 0.25 : 0);
      } catch (e) { msg('#m', e.message); }
    }, start);
  }
  document.querySelectorAll('[data-set]').forEach(b => b.onclick = () => withLoading(async () => {
    try { const d = await api('/api/exams/start', { body: { setId: b.dataset.set } });
      runExam(d, (d.durationMin || d.questions.length) * 60, d.negative || 0);
    } catch (e) { alert(e.message); }
  }, b));
}
async function viewStatus() {
  const d = await api('/api/my-status');
  app.innerHTML = `${header()}<div class="card"><h3>আমার রিকোয়েস্টের অবস্থা</h3>
    <p>অ্যাকাউন্ট: <span class="badge ${d.student.status}">${esc(d.student.status)}</span>
    ${d.student.expiry ? `<br>মেয়াদ শেষ: ${new Date(d.student.expiry).toLocaleDateString('bn-BD')}` : ''}</p>
    <table><tr><th>মাধ্যম</th><th>TrxID</th><th>টাকা</th><th>অবস্থা</th></tr>
    ${d.payments.map(p => `<tr><td>${esc(p.method)}<br><span class="muted">${esc(p.sender)}</span></td><td>${esc(p.trxid)}</td><td>${bn(p.amount)}</td>
      <td><span class="badge ${p.status === 'approved' ? 'active' : p.status}">${{pending:'পেন্ডিং',approved:'সম্পন্ন ✅',rejected:'বাতিল ❌'}[p.status]}</span></td></tr>`).join('') || '<tr><td colspan="4">কোনো রিকোয়েস্ট নেই</td></tr>'}
    </table><button id="again">অবস্থা আবার চেক করো</button><button class="ghost" id="back">← হোম</button>${waSupportHTML(true)}</div>`;
  $('#again').onclick = e => withLoading(() => viewStatus(), e.currentTarget);
  $('#back').onclick = e => withLoading(() => viewHome(), e.currentTarget);
}
function viewProfile() {
  app.innerHTML = `${header()}<div class="card"><h3>প্রোফাইল এডিট</h3>
    ${me.photo ? `<img class="logo" style="width:110px;height:110px" src="${me.photo}">` : ''}
    <label>নাম</label><input id="name" value="${esc(me.name)}">
    <label>ছবি</label><input id="photo" type="file" accept="image/*">
    <button id="save">সেভ করো</button><div id="m"></div><button class="ghost" id="back">← হোম</button></div>`;
  let photo = me.photo || '';
  $('#photo').onchange = e => { const f = e.target.files[0]; if (!f) return;
    const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 300;
      c.getContext('2d').drawImage(img, 0, 0, 300, 300); photo = c.toDataURL('image/jpeg', .8); };
    img.src = URL.createObjectURL(f); };
  $('#save').onclick = e => withLoading(async () => {
    try { const d = await api('/api/profile', { body: { name: $('#name').value, photo } });
      me = d.student; localStorage.setItem('jf_student', JSON.stringify(me)); msg('#m', 'সেভ হয়েছে ✅', true);
    } catch (err) { msg('#m', err.message); }
  }, e.currentTarget);
  $('#back').onclick = viewHome;
}


function leaderboardHTML(board, adminView) {
  const rows = adminView ? (board.rows || []).slice(0, 10) : (board.top || []);
  const range = `${new Date(board.weekStart).toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', timeZone: 'Asia/Dhaka' })} – ${new Date(board.weekEnd).toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' })}`;
  const medal = r => r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : bn(r);
  const row = r => `<tr class="${!adminView && board.me && r.rank === board.me.rank ? 'lb-me' : ''}">
    <td class="lb-rank">${medal(r.rank)}</td>
    <td>${r.photo ? `<img class="lb-photo" src="${r.photo}" alt="">` : '<span class="lb-photo lb-initial">👤</span>'} <b>${esc(r.name)}</b>${!adminView && board.me && r.rank === board.me.rank ? ' (তুমি)' : ''}</td>
    <td><b>${bn(r.points)}</b> পয়েন্ট</td><td>${bn(r.exams)}টি পরীক্ষা</td><td>গড় ${bn(r.avg)}%</td></tr>`;
  const ownOutside = !adminView && board.me && !rows.some(r => r.rank === board.me.rank);
  return `<div class="card lb-card"><h3>🏆 সাপ্তাহিক লিডারবোর্ড</h3>
    <p class="muted">এই সপ্তাহ (${range}) • পয়েন্ট = সঠিক উত্তরের মোট নম্বর</p>
    ${rows.length ? `<div class="adm-table-wrap"><table class="lb-table"><tr><th>র‍্যাংক</th><th>শিক্ষার্থী</th><th>পয়েন্ট</th><th>পরীক্ষা</th><th>গড়</th></tr>
      ${rows.map(row).join('')}${ownOutside ? row(board.me) : ''}</table></div>`
      : '<p>এই সপ্তাহে এখনো কেউ পরীক্ষা দেয়নি। প্রথম পরীক্ষা দিয়ে লিডারবোর্ডে ওঠো! 🎯</p>'}
    ${!adminView && board.me ? `<p class="ok">তোমার র‍্যাংক: <b>${bn(board.me.rank)}</b> • পয়েন্ট: <b>${bn(board.me.points)}</b></p>` : ''}</div>`;
}

// ---------- exam (5 per page, single submit) ----------
function runExam(exam, seconds, negative) {
  const answers = new Array(exam.questions.length).fill(-1);
  let page = 0; const per = 5, pages = Math.ceil(exam.questions.length / per);
  let left = seconds, timerInt = null;
  function render() {
    const start = page * per, qs = exam.questions.slice(start, start + per);
    app.innerHTML = `${header()}<div class="card"><h3>${esc(exam.title)}</h3>
      <p class="muted">পৃষ্ঠা ${bn(page + 1)}/${bn(pages)} ${seconds ? `• বাকি সময়: <b id="t">${bn(Math.floor(left/60))}:${bn(String(left%60).padStart(2,'0'))}</b>` : ''}</p>
      ${qs.map((q, i) => `<div style="margin:16px 0"><b>${bn(start + i + 1)}. ${esc(q.q)}</b>
        ${q.o.map((o, j) => `<button class="opt ${answers[start+i] === j ? 'sel' : ''}" data-q="${start+i}" data-o="${j}">${'কখগঘ'[j]}. ${esc(o)}</button>`).join('')}</div>`).join('')}
      <div class="row">${page > 0 ? '<button class="ghost" id="prev">← আগের</button>' : '<span></span>'}
      ${page < pages - 1 ? '<button id="next">পরের →</button>' : '<button class="red" id="submit">সাবমিট</button>'}</div></div>`;
    document.querySelectorAll('.opt').forEach(b => b.onclick = () => { answers[+b.dataset.q] = +b.dataset.o; render(); });
    if ($('#prev')) $('#prev').onclick = () => { page--; render(); };
    if ($('#next')) $('#next').onclick = () => { page++; render(); };
    if ($('#submit')) $('#submit').onclick = submit;
  }
  let submitting = false;
  async function submit() {
    if (submitting) return; submitting = true;
    clearInterval(timerInt);
    let d;
    try { d = await withLoading(() => api('/api/exams/submit', { body: { examId: exam.examId, setId: exam.setId, answers, negative } }), $('#submit')); }
    catch (e) { submitting = false; alert(e.message); return; }
    app.innerHTML = `${header()}<div class="card center"><h3>${esc(d.result.title)}</h3>
      <div class="big">${bn(d.result.score)} / ${bn(d.result.total)}</div>
      <p>সঠিক ${bn(d.result.correct)} • ভুল ${bn(d.result.wrong)}</p></div>
      <div class="card"><h3>প্রশ্নভিত্তিক বিশ্লেষণ</h3>
      ${d.analysis.map((a, i) => `<div style="margin:14px 0"><b>${bn(i+1)}. ${esc(a.q)}</b> ${a.ok ? '✅' : '❌'}
        ${a.o.map((o, j) => `<button class="opt ${j === a.answer ? 'right' : (j === a.given ? 'wrong' : '')}" disabled>${'কখগঘ'[j]}. ${esc(o)}</button>`).join('')}
        ${a.explanation ? `<p class="muted">ব্যাখ্যা: ${esc(a.explanation)}</p>` : ''}</div>`).join('')}
      <button id="home">হোমে ফিরো</button></div>`;
    $('#home').onclick = e => withLoading(() => viewHome(), e.currentTarget);
  }
  render();
  if (seconds) timerInt = setInterval(() => { left--; const t = $('#t');
    if (t) t.textContent = `${bn(Math.floor(left/60))}:${bn(String(left%60).padStart(2,'0'))}`;
    if (left <= 0) submit(); }, 1000);
}

// ---------- admin ----------
function viewAdminLogin() { document.body.classList.remove('admin-mode'); document.body.classList.remove('login-mode');
  const setup = !cfg.adminSetup;
  app.innerHTML = `${hero()}<div class="card"><h2 class="center">🔐 অ্যাডমিন ${setup ? 'অ্যাকাউন্ট খুলো' : 'লগইন'}</h2>
    ${setup ? '<p class="muted center">প্রথমবার: নিজের নম্বর ও পাসওয়ার্ড বানিয়ে নাও। পাসওয়ার্ড মনে রেখো।</p>' : ''}
    <label>মোবাইল নম্বর</label><input id="phone" inputmode="numeric" value="${cfg.payNumber}">
    <label>পাসওয়ার্ড</label><input id="pw" type="password">
    ${setup ? '<label>পাসওয়ার্ড আবার লিখো</label><input id="pw2" type="password"><label>সেটআপ কী (যদি সেট করা থাকে)</label><input id="key">' : ''}
    <button id="go">${setup ? 'অ্যাডমিন অ্যাকাউন্ট খুলো' : 'অ্যাডমিন লগইন'}</button><div id="m"></div>
    <button class="ghost" id="back">← ফিরে যাও</button></div>`;
  $('#back').onclick = viewLogin;
  $('#go').onclick = e => withLoading(async () => {
    try {
      if (setup && $('#pw').value !== $('#pw2').value) throw new Error('দুইবার পাসওয়ার্ড এক হয়নি');
      const d = await api(setup ? '/api/admin/setup' : '/api/admin/login',
        { body: { phone: normPhone($('#phone').value), password: $('#pw').value, setupKey: setup ? $('#key').value : undefined } }, true);
      aToken = d.token; sessionStorage.setItem('jf_atoken', aToken); cfg.adminSetup = true; await viewAdmin();
    } catch (err) { msg('#m', err.message); }
  }, e.currentTarget);
}
let adminTab = 'dashboard', adminData = null, editingSet = null;
const ADMIN_MENU = [
  ['dashboard', '🏠', 'ড্যাশবোর্ড'], ['payments', '💰', 'পেমেন্ট রিকোয়েস্ট'],
  ['students', '👥', 'শিক্ষার্থী ম্যানেজমেন্ট'], ['exams', '📝', 'পরীক্ষা ও প্রশ্ন'],
  ['notices', '📣', 'নোটিশ'], ['leaderboard', '🏆', 'লিডারবোর্ড'], ['report', '📊', 'রিপোর্ট'],
  ['settings', '⚙️', 'সেটিংস'], ['help', '🎧', 'সাহায্য'],
];
function adminScenery() {
  // Inline SVG: Shaheed Minar + Bangladesh flag + crowd/trees silhouette (no external images)
  return `<svg class="adm-scene" viewBox="0 0 460 120" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <circle cx="392" cy="34" r="52" fill="#ffffff" opacity=".14"/>
    <g fill="#062d16" opacity=".55"><circle cx="40" cy="86" r="26"/><circle cx="84" cy="76" r="32"/><circle cx="128" cy="88" r="24"/><rect x="0" y="96" width="460" height="24"/></g>
    <g fill="#041f0e"><circle cx="150" cy="92" r="7"/><path d="M140 120v-16q10-8 20 0v16Z"/><path d="M156 96l14-18 5 4-12 18Z"/>
    <circle cx="190" cy="90" r="7"/><path d="M180 120v-18q10-8 20 0v18Z"/><path d="M184 94l-14-16 5-4 13 15Z"/>
    <circle cx="228" cy="94" r="6"/><path d="M219 120v-14q9-7 18 0v14Z"/></g>
    <g><path d="M300 118 L322 34 L332 118Z" fill="#e8f3e4"/><path d="M332 118 L344 18 L356 118Z" fill="#ffffff"/>
    <path d="M356 118 L368 34 L390 118Z" fill="#e8f3e4"/><circle cx="345" cy="52" r="9" fill="#f42a41"/>
    <rect x="292" y="114" width="106" height="6" fill="#041f0e"/></g>
    <g><rect x="398" y="8" width="4" height="112" fill="#263238"/>
    <path d="M402 10 q28 -8 52 2 v30 q-24 -10 -52 -2Z" fill="#006a4e"/><circle cx="428" cy="25" r="10" fill="#f42a41"/></g>
  </svg>`;
}
function adminNotices() {
  // Real notices derived from live admin data (no fabricated dates/counts).
  const list = [{ text: 'Job Fighter BD অ্যাপ ব্যবহারের জন্য ধন্যবাদ।', date: new Date() }];
  const pending = adminData.payments.filter(p => p.status === 'pending');
  if (pending.length) list.push({ text: `${bn(pending.length)}টি পেমেন্ট রিকোয়েস্ট অনুমোদনের অপেক্ষায় আছে।`, date: new Date(pending[0].created) });
  const live = adminData.examSets.filter(e => e.status === 'live');
  if (live.length) list.push({ text: `${bn(live.length)}টি পরীক্ষা এখন লাইভ আছে: ${live.map(e => e.title).join(', ')}`, date: new Date(live[0].created || Date.now()) });
  const expired = adminData.students.filter(x => x.status === 'expired');
  if (expired.length) list.push({ text: `${bn(expired.length)}জন শিক্ষার্থীর মেয়াদ শেষ হয়েছে — নবায়নের কথা জানাতে পারো।`, date: new Date() });
  adminData.payments.filter(p => p.status === 'approved').slice(0, 3)
    .forEach(p => list.push({ text: `${p.student.name}-এর পেমেন্ট অনুমোদিত হয়েছে (${bn(p.amount)} টাকা)।`, date: new Date(p.reviewedAt || p.created) }));
  return list;
}
function incomeChart() {
  // Cumulative approved-payment income by day, current month — real data only.
  const now = new Date(), y = now.getFullYear(), m = now.getMonth(), today = now.getDate();
  const daily = new Array(today).fill(0);
  adminData.payments.filter(p => p.status === 'approved').forEach(p => {
    const d = new Date(p.reviewedAt || p.created);
    if (d.getFullYear() === y && d.getMonth() === m && d.getDate() <= today) daily[d.getDate() - 1] += p.amount;
  });
  let run = 0; const cum = daily.map(v => (run += v));
  const max = Math.max(100, Math.ceil(run / 50) * 50);
  const W = 520, H = 210, L = 44, B = 26, T = 14;
  const X = i => L + (today === 1 ? 0 : i * (W - L - 16) / (today - 1));
  const Y = v => T + (H - T - B) * (1 - v / max);
  const pts = cum.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  const grid = [0, .5, 1].map(f => { const v = Math.round(max * f);
    return `<line x1="${L}" y1="${Y(v)}" x2="${W - 10}" y2="${Y(v)}" stroke="#d7e8d5"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="#567">${bn(v)}</text>`; }).join('');
  const labels = [...new Set([1, 7, 14, 21, today].filter(d => d <= today))]
    .map(d => `<text x="${X(d - 1)}" y="${H - 6}" text-anchor="middle" font-size="12" fill="#567">${bn(d)} ${now.toLocaleDateString('en-GB', { month: 'short' })}</text>`).join('');
  const last = cum[cum.length - 1] || 0;
  return `<svg class="adm-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="এই মাসের আয়ের গ্রাফ">
    ${grid}<polyline points="${pts}" fill="none" stroke="#0d7a3e" stroke-width="3" stroke-linejoin="round"/>
    <polygon points="${L},${Y(0)} ${pts} ${X(today - 1)},${Y(0)}" fill="#0d7a3e" opacity=".10"/>
    ${cum.map((v, i) => (i === today - 1 || daily[i] > 0) ? `<circle cx="${X(i)}" cy="${Y(v)}" r="4" fill="#0d7a3e"/>` : '').join('')}
    <g><rect x="${Math.min(X(today - 1) - 8, W - 86)}" y="${Math.max(Y(last) - 34, 2)}" rx="9" width="78" height="26" fill="#0d5c2e"/>
    <text x="${Math.min(X(today - 1) - 8, W - 86) + 39}" y="${Math.max(Y(last) - 34, 2) + 18}" text-anchor="middle" font-size="14" font-weight="700" fill="#fff">৳${bn(last)}</text></g>
    ${labels}</svg>`;
}
function adminAvatarHTML(big) {
  const photo = adminData && adminData.admin && adminData.admin.photo;
  return photo ? `<img class="adm-avatar${big ? ' big' : ''}" src="${photo}" alt="Admin">`
               : `<span class="adm-avatar${big ? ' big' : ''}">AH</span>`;
}
async function viewAdmin() {
  try { adminData = await api('/api/admin/dashboard', {}, true); }
  catch { return viewAdminLogin(); }
  document.body.classList.remove('login-mode');
  document.body.classList.add('admin-mode');
  const t = adminData.totals;
  const pendingPays = adminData.payments.filter(p => p.status === 'pending').length;
  const notices = adminNotices();
  const todayStr = new Date().toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' });
  let body = '';
  if (adminTab === 'dashboard') {
    const stat = (cls, icon, label, val, tab) => `<div class="adm-stat ${cls}">
      <div class="adm-stat-icon">${icon}</div><div class="adm-stat-main"><span>${label}</span><b>${bn(val)}</b>
      <button class="adm-detail" data-goto="${tab}">বিস্তারিত দেখুন →</button></div></div>`;
    body = `<div class="adm-stats">
      ${stat('blue', '👥', 'মোট শিক্ষার্থী', t.students, 'students')}
      ${stat('green', '🧾', 'পেন্ডিং আবেদন', pendingPays, 'payments')}
      ${stat('orange', '✔️', 'সক্রিয় শিক্ষার্থী', t.active, 'students')}
      ${stat('purple', '🕐', 'মেয়াদ শেষ', t.expired, 'students')}</div>
    <div class="adm-two">
      <section class="adm-panel"><h3 class="adm-panel-head">📊 আয়ের সারসংক্ষেপ <span class="adm-month">📅 এই মাস</span></h3>
        <div class="adm-income"><div class="adm-chart-wrap">${incomeChart()}</div>
        <div class="adm-income-nums">
          <div>💰<span>এই মাসের আয়</span><b>৳${bn(t.incomeMonth)}</b></div>
          <div>🪙<span>মোট আয়</span><b>৳${bn(t.incomeTotal)}</b></div>
        </div></div></section>
      <section class="adm-panel"><h3 class="adm-panel-head">📣 সাম্প্রতিক নোটিশ <button class="adm-all" data-goto="notices">সব দেখুন →</button></h3>
        <ul class="adm-notices">${notices.slice(0, 4).map(n =>
          `<li><span class="adm-dot"></span><span>${esc(n.text)}</span><time>${n.date.toLocaleDateString('bn-BD')}</time></li>`).join('')}</ul></section>
    </div>
    <div class="adm-two">
      <section class="adm-panel"><h3 class="adm-panel-head">⭐ দ্রুত কার্যক্রম</h3>
        <div class="adm-quick">
          ${[['payments','💳','পেমেন্ট রিকোয়েস্ট','blue'],['students','👥','শিক্ষার্থী ম্যানেজমেন্ট','purple'],
             ['exams','📝','পরীক্ষা ও প্রশ্ন','orange'],['settings','⚙️','সেটিংস','green']]
            .map(([k, i, l, c]) => `<button class="adm-quick-card ${c}" data-goto="${k}"><span>${i}</span>${l}</button>`).join('')}
        </div></section>
      <section class="adm-panel adm-support"><h3 class="adm-panel-head">🎧 সহায়তা কেন্দ্র</h3>
        <p>✔️ যেকোনো সমস্যায় আমাদের সাথে যোগাযোগ করুন।<br>✔️ আপনার প্রশ্নের উত্তর পাবেন দ্রুত।</p>
        ${waSupportHTML(false)}
        <p class="adm-support-bubble">আমরা আছি আপনার সাথে!</p></section>
    </div>`;
  } else if (adminTab === 'payments') {
    body = `<section class="adm-panel"><h3 class="adm-panel-head">💰 পেমেন্ট রিকোয়েস্ট</h3><div class="adm-table-wrap">
    <table><tr><th>শিক্ষার্থী</th><th>পেমেন্ট</th><th>অবস্থা</th><th></th></tr>
    ${adminData.payments.map(p => `<tr><td><b>${esc(p.student.name)}</b><br>${esc(p.student.phone)}</td>
      <td>${esc(p.method)} ${bn(p.amount)} টাকা<br>পাঠিয়েছে: ${esc(p.sender)}<br>TrxID: <b>${esc(p.trxid)}</b><br><span class="muted">${new Date(p.created).toLocaleString('bn-BD')}</span></td>
      <td><span class="badge ${p.status === 'approved' ? 'active' : p.status}">${{pending:'পেন্ডিং',approved:'অনুমোদিত',rejected:'বাতিল'}[p.status]}</span></td>
      <td>${p.status === 'pending' ? `<button class="small" data-approve="${p.id}">অ্যাকসেপ্ট</button><button class="small red" data-reject="${p.id}">বাতিল</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="4">কোনো রিকোয়েস্ট নেই</td></tr>'}</table></div></section>`;
  } else if (adminTab === 'students') {
    body = `<section class="adm-panel"><h3 class="adm-panel-head">👥 শিক্ষার্থী ম্যানেজমেন্ট</h3>
    <input id="search" placeholder="নাম/নম্বর দিয়ে খোঁজো"><div class="adm-table-wrap"><table id="st"><tr><th>নাম</th><th>নম্বর</th><th>অবস্থা</th><th>মেয়াদ</th></tr>
    ${adminData.students.map(s => `<tr data-s="${esc(s.name)} ${esc(s.phone)}"><td>${esc(s.name)}</td><td>${esc(s.phone)}</td>
      <td><span class="badge ${s.status}">${{active:'সক্রিয়',pending:'পেন্ডিং',rejected:'বাতিল',expired:'মেয়াদ শেষ'}[s.status] || esc(s.status)}</span></td><td>${s.expiry ? new Date(s.expiry).toLocaleDateString('bn-BD') : '—'}</td></tr>`).join('') || '<tr><td colspan="4">এখনো কোনো শিক্ষার্থী নেই</td></tr>'}</table></div></section>`;
  } else if (adminTab === 'exams') {
    body = `<section class="adm-panel"><h3 class="adm-panel-head">📝 পরীক্ষা ও প্রশ্ন</h3>
    <button id="newSet">+ নতুন পরীক্ষা বানাও</button>
    ${adminData.examSets.map(e => `<p><b>${esc(e.title)}</b> (${esc(e.subject)}, ${bn(e.count)} প্রশ্ন)
      <span class="badge ${e.status === 'live' ? 'active' : ''}">${e.status === 'live' ? '🔴 লাইভ' : 'ড্রাফট'}</span>
      <button class="small ghost" data-edit="${e.id}">এডিট</button><button class="small red" data-del="${e.id}">মুছো</button></p>`).join('') || '<p>এখনো কোনো পরীক্ষা বানানো হয়নি। বিষয়ভিত্তিক পরীক্ষা (বাংলা/ইংরেজি/সাধারণ জ্ঞান/গণিত/মিশ্র) শিক্ষার্থীরা সরাসরি দিতে পারে।</p>'}
    <div id="setForm"></div></section>`;
  } else if (adminTab === 'notices') {
    body = `<section class="adm-panel"><h3 class="adm-panel-head">📣 নোটিশ</h3>
      <ul class="adm-notices">${notices.map(n =>
        `<li><span class="adm-dot"></span><span>${esc(n.text)}</span><time>${n.date.toLocaleDateString('bn-BD')}</time></li>`).join('')}</ul>
      <p class="muted">নোটিশগুলো অ্যাপের আসল অবস্থা থেকে তৈরি হয় — পেন্ডিং রিকোয়েস্ট, লাইভ পরীক্ষা ও অনুমোদিত পেমেন্ট অনুযায়ী বদলায়।</p></section>`;
  } else if (adminTab === 'leaderboard') {
    body = leaderboardHTML(adminData.leaderboard || { rows: [], weekStart: new Date(), weekEnd: new Date() }, true);
  } else if (adminTab === 'report') {
    const approved = adminData.payments.filter(p => p.status === 'approved').length;
    const rejected = adminData.payments.filter(p => p.status === 'rejected').length;
    const live = adminData.examSets.filter(e => e.status === 'live').length;
    const row = (l, v) => `<tr><td>${l}</td><td><b>${v}</b></td></tr>`;
    body = `<section class="adm-panel"><h3 class="adm-panel-head">📊 রিপোর্ট</h3><div class="adm-table-wrap"><table>
      ${row('মোট শিক্ষার্থী', bn(t.students))}${row('সক্রিয় শিক্ষার্থী', bn(t.active))}
      ${row('পেন্ডিং শিক্ষার্থী', bn(t.pending))}${row('মেয়াদ শেষ', bn(t.expired))}
      ${row('পেন্ডিং পেমেন্ট রিকোয়েস্ট', bn(pendingPays))}${row('অনুমোদিত পেমেন্ট', bn(approved))}
      ${row('বাতিল পেমেন্ট', bn(rejected))}${row('এই মাসের আয়', '৳' + bn(t.incomeMonth))}
      ${row('মোট আয়', '৳' + bn(t.incomeTotal))}
      ${row('মোট পরীক্ষা (অ্যাডমিনের বানানো)', bn(adminData.examSets.length) + 'টি, লাইভ ' + bn(live) + 'টি')}
      ${t.results !== undefined ? row('জমা পড়া পরীক্ষার ফলাফল', bn(t.results) + 'টি') : ''}
      </table></div>
      <h3 class="adm-panel-head" style="margin-top:18px">📊 আয়ের সারসংক্ষেপ (এই মাস)</h3>${incomeChart()}</section>`;
  } else if (adminTab === 'help') {
    body = `<section class="adm-panel adm-support"><h3 class="adm-panel-head">🎧 সহায়তা কেন্দ্র</h3>
      <p>✔️ যেকোনো সমস্যায় আমাদের সাথে যোগাযোগ করুন।<br>✔️ আপনার প্রশ্নের উত্তর পাবেন দ্রুত।</p>
      ${waSupportHTML(false)}
      <p class="muted">পেমেন্ট যাচাই: শিক্ষার্থীর পাঠানো TrxID নিজের বিকাশ/নগদ অ্যাপে মিলিয়ে তারপর পেমেন্ট রিকোয়েস্ট থেকে অ্যাকসেপ্ট করো। অ্যাকসেপ্ট করলেই শিক্ষার্থীর ৩০ দিনের মেয়াদ চালু হবে।</p></section>`;
  } else {
    body = `<section class="adm-panel"><h3 class="adm-panel-head">⚙️ সেটিংস</h3>
      <p>অ্যাডমিন নম্বর: <b>${esc(adminData.admin?.phone || cfg.payNumber)}</b><br>
      পেমেন্ট নম্বর (বিকাশ/নগদ): <b>${esc(cfg.payNumber)}</b><br>
      কোর্স ফি: <b>${bn(cfg.price)} টাকা</b> • মেয়াদ: <b>${bn(cfg.days)} দিন</b></p>
      <h4 class="adm-subhead">📷 প্রোফাইলের ছবি</h4>
      <div class="adm-photo-edit">
        <span id="admPhotoPreview">${adminAvatarHTML(true)}</span>
        <div><label>নিজের ছবি বেছে নাও</label><input id="admPhotoFile" type="file" accept="image/*">
        <p class="muted">ছবি বাছলেই আগে প্রিভিউ দেখাবে; "ছবি সেভ করো" চাপলে সাইডবার ও উপরের হেডারে বসবে।</p>
        <div class="row"><button id="admPhotoSave">ছবি সেভ করো</button>
        ${adminData.admin?.photo ? '<button class="ghost" id="admPhotoRemove">ছবি সরাও</button>' : ''}</div>
        <div id="admPhotoMsg"></div></div>
      </div>
      <label>পুরনো পাসওয়ার্ড</label><input id="oldPw" type="password">
      <label>নতুন পাসওয়ার্ড</label><input id="newPw" type="password">
      <button id="chgPw">পাসওয়ার্ড বদলাও</button><div id="m"></div>
      ${waSupportHTML(true)}</section>`;
  }
  const menuLabel = (ADMIN_MENU.find(([k]) => k === adminTab) || ADMIN_MENU[0])[2];
  app.innerHTML = `<div class="adm">
    <header class="adm-header">
      <img class="adm-logo" src="${LOGO}" alt="Job Fighter BD logo">
      <div class="adm-title"><h1>Job Fighter <span>BD</span></h1><p>— সরকারি চাকরির প্রস্তুতি —</p></div>
      ${adminScenery()}
      <div class="adm-admin-chip">
        <button class="adm-bell" data-goto="payments" aria-label="পেন্ডিং রিকোয়েস্ট">🔔${pendingPays ? `<span class="adm-bell-badge">${bn(pendingPays)}</span>` : ''}</button>
        ${adminAvatarHTML(false)}
        <span class="adm-admin-name"><b>Ajijul Haque</b><small>Admin</small></span>
      </div>
    </header>
    <div class="adm-layout">
      <aside class="adm-sidebar">
        <div class="adm-profile">${adminAvatarHTML(true)}
          <b>Ajijul Haque</b><span class="adm-role">✔️ Administrator</span><button class="adm-photo-btn" data-goto="settings">📷 ছবি বদলাও</button></div>
        <nav class="adm-menu">
          ${ADMIN_MENU.map(([k, i, l]) => `<button data-tab="${k}" class="${adminTab === k ? 'sel' : ''}"><span>${i}</span>${l}${k === 'payments' && pendingPays ? `<em>${bn(pendingPays)}</em>` : ''}</button>`).join('')}
          <button id="out" class="adm-logout"><span>↩️</span>লগআউট</button>
        </nav>
        <p class="adm-slogan">তোমার স্বপ্ন<br>আমাদের সমর্থন</p>
      </aside>
      <main class="adm-main">
        <div class="adm-pagehead"><h2>🏠 ${menuLabel}</h2><span>📅 আজ: ${todayStr}</span></div>
        ${body}
      </main>
    </div>
    <footer class="adm-footer"><span>© 2026 Job Fighter BD. All Rights Reserved.</span>
      <span>গোপনীয়তা নীতি | শর্তাবলী | যোগাযোগ</span>
      <span>Developed with ❤️ for Job Aspirants</span></footer>
  </div>`;
  $('#out').onclick = () => { aToken = ''; sessionStorage.removeItem('jf_atoken'); adminTab = 'dashboard'; viewLogin(); };
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { adminTab = b.dataset.tab; withLoading(() => viewAdmin(), b); });
  document.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => { adminTab = b.dataset.goto; withLoading(() => viewAdmin(), b); });
  document.querySelectorAll('[data-approve]').forEach(b => b.onclick = () => withLoading(async () => { try { await api('/api/admin/review', { body: { paymentId: b.dataset.approve, action: 'approve' } }, true); await viewAdmin(); } catch (e) { alert(e.message); } }, b));
  document.querySelectorAll('[data-reject]').forEach(b => b.onclick = () => withLoading(async () => { try { await api('/api/admin/review', { body: { paymentId: b.dataset.reject, action: 'reject' } }, true); await viewAdmin(); } catch (e) { alert(e.message); } }, b));
  const search = $('#search');
  if (search) search.oninput = () => document.querySelectorAll('#st tr[data-s]').forEach(r => r.style.display = r.dataset.s.includes(search.value) ? '' : 'none');
  if ($('#newSet')) $('#newSet').onclick = () => setForm(null);
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => setForm(adminData.examSets.find(e => e.id === b.dataset.edit)));
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { if (confirm('পরীক্ষাটি মুছে ফেলবে?')) withLoading(async () => { try { await api('/api/admin/exam-sets/' + b.dataset.del, { method: 'DELETE' }, true); await viewAdmin(); } catch (e) { alert(e.message); } }, b); });
  let pendingAdminPhoto = null;
  const admFile = $('#admPhotoFile');
  if (admFile) admFile.onchange = e => { const f = e.target.files[0]; if (!f) return;
    if (f.size > 8 * 1024 * 1024) { msg('#admPhotoMsg', 'ছবিটা বেশি বড়; ৮ MB-এর ছোট ছবি দাও'); return; }
    const img = new Image();
    img.onload = () => { const side = Math.min(img.width, img.height);
      const c = document.createElement('canvas'); c.width = c.height = 400;
      c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 400, 400);
      pendingAdminPhoto = c.toDataURL('image/jpeg', .85);
      $('#admPhotoPreview').innerHTML = `<img class="adm-avatar big" src="${pendingAdminPhoto}" alt="প্রিভিউ">`;
      msg('#admPhotoMsg', 'প্রিভিউ দেখাচ্ছে — ঠিক থাকলে "ছবি সেভ করো" চাপো', true);
      URL.revokeObjectURL(img.src); };
    img.onerror = () => msg('#admPhotoMsg', 'এই ফাইলটা ছবি হিসেবে পড়া গেল না');
    img.src = URL.createObjectURL(f); };
  if ($('#admPhotoSave')) $('#admPhotoSave').onclick = async () => {
    if (!pendingAdminPhoto) { msg('#admPhotoMsg', 'আগে একটা ছবি বেছে নাও'); return; }
    try { const d = await api('/api/admin/profile-photo', { body: { photo: pendingAdminPhoto } }, true);
      adminData.admin.photo = d.photo; pendingAdminPhoto = null; viewAdmin(); }
    catch (e) { msg('#admPhotoMsg', e.message); } };
  if ($('#admPhotoRemove')) $('#admPhotoRemove').onclick = async () => {
    if (!confirm('প্রোফাইলের ছবি সরিয়ে ফেলবে?')) return;
    try { await api('/api/admin/profile-photo', { body: { photo: '' } }, true);
      adminData.admin.photo = ''; viewAdmin(); }
    catch (e) { msg('#admPhotoMsg', e.message); } };
  if ($('#chgPw')) $('#chgPw').onclick = async () => {
    try { await api('/api/admin/change-password', { body: { oldPassword: $('#oldPw').value, newPassword: $('#newPw').value } }, true); msg('#m', 'পাসওয়ার্ড বদলানো হয়েছে ✅', true); }
    catch (e) { msg('#m', e.message); }
  };
}
(async () => {
  try { cfg = await api('/api/config'); } catch {}
  if (sToken && me) viewHome(); else viewLogin();
  try { if (window.__jfHideSplash) window.__jfHideSplash(); } catch {}
})();

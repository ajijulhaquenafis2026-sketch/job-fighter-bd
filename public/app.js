const $ = s => document.querySelector(s);
const app = $('#app');
let cfg = { payNumber: '01760655353', price: 100, days: 30, freeLimit: 3, adminSetup: false };
let me = JSON.parse(localStorage.getItem('jf_student') || 'null');
// Cookie mirror: some phone browsers / home-screen shortcuts wipe or split
// localStorage, which made a ticked 'মনে রাখো' look unsaved. The session
// token (never the password) is also kept in a 30-day cookie and read back
// from there, so one login really does survive closing/reopening the app.
const jfCookie = name => { const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : ''; };
const jfSetCookie = (name, val, days) => { document.cookie = name + '=' + encodeURIComponent(val) + '; path=/; max-age=' + (days * 86400) + '; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : ''); };
const jfDelCookie = name => { document.cookie = name + '=; path=/; max-age=0; SameSite=Lax'; };
let sToken = localStorage.getItem('jf_stoken') || sessionStorage.getItem('jf_stoken') || jfCookie('jf_stoken') || '';
let aToken = localStorage.getItem('jf_atoken') || sessionStorage.getItem('jf_atoken') || jfCookie('jf_atoken') || '';
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch {}
// Remember-me sessions: only the signed session token is saved (never the
// plaintext password/PIN). Remembered = localStorage (survives closing the
// app, ~30 days); not remembered = sessionStorage only. Logout clears both,
// so the next অ্যাডমিন লগইন click asks for the password again.
function saveAdminToken(tok, remember) {
  aToken = tok || '';
  localStorage.removeItem('jf_atoken'); sessionStorage.removeItem('jf_atoken');
  if (aToken) { (remember === false ? sessionStorage : localStorage).setItem('jf_atoken', aToken);
    if (remember === false) jfDelCookie('jf_atoken'); else jfSetCookie('jf_atoken', aToken, 30); }
  localStorage.setItem('jf_admin_remember', remember === false ? '0' : '1');
}
function clearAdminToken() {
  aToken = ''; localStorage.removeItem('jf_atoken'); sessionStorage.removeItem('jf_atoken'); jfDelCookie('jf_atoken');
}
function saveStudentToken(tok, remember) {
  sToken = tok || '';
  localStorage.removeItem('jf_stoken'); sessionStorage.removeItem('jf_stoken');
  if (sToken) { (remember === false ? sessionStorage : localStorage).setItem('jf_stoken', sToken);
    if (remember === false) jfDelCookie('jf_stoken'); else jfSetCookie('jf_stoken', sToken, 30); }
  localStorage.setItem('jf_student_remember', remember === false ? '0' : '1');
}
function clearStudentToken() { sToken = ''; localStorage.removeItem('jf_stoken'); sessionStorage.removeItem('jf_stoken'); jfDelCookie('jf_stoken'); }
const rememberChecked = id => { const el = document.getElementById(id); return !el || el.checked; };
const rememberBoxHTML = (id, key) => `<label class="remember-row"><input type="checkbox" id="${id}" ${localStorage.getItem(key) === '0' ? '' : 'checked'}> <span>মনে রাখো — পাসওয়ার্ড সেভ থাকুক (এক ক্লিকে ঢুকতে পারবে)</span></label>`;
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
// Animated open-book page-flipping loader while an action runs. withLoading() disables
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
    loadingEl.innerHTML = `<div class="loading-box"><div class="book-loader" aria-hidden="true"><div class="book"><span class="book-page book-page-left"></span><span class="book-page book-page-right"></span><span class="book-flip"></span><span class="book-flip f2"></span><span class="book-flip f3"></span></div><div class="book-loading-text">লোড হচ্ছে...</div></div></div>`;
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

// ---------- in-app back navigation (visible button + phone/browser back) ----------
// Every screen registers itself with enterScreen(). Inner screens push a
// history entry, so the phone/browser back button (popstate) and the visible
// "← পিছনে" button both return to the previous screen instead of exiting the
// app. Only root screens (login / student home / admin dashboard) have no
// previous screen; phone back there exits as usual.
const navStack = [];
let navCurrent = null, navRestoring = false, navSuppressPop = false, navSeq = 0;
const backBarHTML = (label = '') => `<div class="back-bar"><button type="button" class="back-btn" data-app-back aria-label="পিছনে যাও">← পিছনে</button>${label ? `<span class="back-bar-label">${label}</span>` : ''}</div>`;
function navToast(text) {
  let el = document.getElementById('navToast');
  if (!el) { el = document.createElement('div'); el.id = 'navToast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = text; el.classList.add('show');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 2200);
}
function enterScreen(name, render, opts = {}) {
  const entry = { name, render, root: !!opts.root, onBack: opts.onBack || null, fallback: opts.fallback || null };
  if (navRestoring) { navCurrent = entry; return; }
  if (navCurrent && navCurrent.name === name && !opts.force) {
    navCurrent.render = render; navCurrent.onBack = entry.onBack; navCurrent.fallback = entry.fallback; return;
  }
  if (opts.root) navStack.length = 0;
  else if (navCurrent && !opts.replace) navStack.push(navCurrent);
  navCurrent = entry;
  try { history.pushState({ jfScreen: name, jfSeq: ++navSeq }, '', '#' + name); } catch {}
}
async function goBack(fromPop = false) {
  const cur = navCurrent;
  if (cur && cur.onBack) {
    const handled = await cur.onBack();
    if (handled) {
      // Staying on this screen (e.g. exam previous page / cancelled exit):
      // restore the history entry the phone back button just consumed.
      if (fromPop) { try { history.pushState({ jfScreen: cur.name, jfSeq: ++navSeq }, '', '#' + cur.name); } catch {} }
      return true;
    }
  }
  const prev = navStack.pop();
  if (!prev) {
    if (cur && cur.fallback) {
      navRestoring = true;
      try { await cur.fallback(); } finally { navRestoring = false; }
      return true;
    }
    if (!fromPop) navToast('এটাই প্রথম পেজ — অ্যাপ থেকে বের হতে ফোনের ব্যাক বাটন চাপো');
    return false;
  }
  if (!fromPop) { navSuppressPop = true; try { history.back(); } catch { navSuppressPop = false; } }
  navRestoring = true; navCurrent = prev;
  try { await prev.render(); } finally { navRestoring = false; }
  window.scrollTo(0, 0);
  return true;
}
document.addEventListener('click', e => {
  if (e.target.closest && e.target.closest('[data-app-back]')) goBack();
});
window.addEventListener('popstate', () => {
  if (navSuppressPop) { navSuppressPop = false; return; }
  if (document.getElementById('pinResetModal')) {
    closePinResetModal();
    try { history.pushState({ jfScreen: navCurrent && navCurrent.name, jfSeq: ++navSeq }, '', '#' + (navCurrent ? navCurrent.name : '')); } catch {}
    return;
  }
  if (navStack.length || (navCurrent && (navCurrent.onBack || navCurrent.fallback))) { goBack(true); return; }
  // Root screen (login/home/dashboard): let this back press exit the app.
  navSuppressPop = true;
  try { history.back(); } catch { navSuppressPop = false; }
});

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


// ---------- weekly live-quiz notice (shown on login + student home) ----------
const liveQuizNoticeHTML = (extraClass = '') => `<p class="live-quiz-notice ${extraClass}" role="note">📢 <strong>প্রতিদিন রাত ৮টা–৯টা</strong> লাইভ পরীক্ষা — এই এক ঘণ্টার মধ্যে যেকোনো সময় যোগ দাও, পরীক্ষা শেষে <strong>লিডারবোর্ডে</strong> দেখো তুমি কত নম্বরে!</p>`;

// ---------- WhatsApp support (যেকোনো সহযোগিতার জন্য) ----------
const WA_NUMBER = '01867456666';
const WA_LINK = 'https://wa.me/8801867456666';
const WA_SVG = `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413"/></svg>`;
function waSupportHTML(compact) {
  return `<div class="wa-support${compact ? ' compact' : ''}">
    <div class="wa-support-text"><b>যেকোনো সহযোগিতার জন্য</b><br><span>WhatsApp-এ মেসেজ করো: <b>${WA_NUMBER}</b></span></div>
    <a class="wa-btn" href="${WA_LINK}" target="_blank" rel="noopener">${WA_SVG}<span>WhatsApp<br>${WA_NUMBER}</span></a></div>`;
}

// ---------- app link share/copy (অ্যাপের ভিতরে অ্যাপের লিংক) ----------
// Ajijul asked (2026-12-30) for the app's own link inside the app so it can
// be shared/copied easily. Pure presentation: never touches accounts/data.
const APP_LINK = 'https://job-fighter-bd.vercel.app/';
function shareAppLinkHTML(extraClass = '') {
  return `<section class="app-link-share ${extraClass}" aria-label="অ্যাপের লিংক শেয়ার করো">
    <div class="als-title">🔗 অ্যাপের লিংক শেয়ার করো</div>
    <a class="als-link" href="${APP_LINK}" target="_blank" rel="noopener">${APP_LINK}</a>
    <div class="als-btns">
      <button type="button" class="als-share" data-share-app-link>📤 শেয়ার করো</button>
      <button type="button" class="als-copy" data-copy-app-link>📋 লিংক কপি করো</button>
    </div>
    <div class="als-msg" data-app-link-msg role="status" aria-live="polite"></div>
  </section>`;
}
function bindShareAppLink() {
  document.querySelectorAll('[data-share-app-link]').forEach(btn => {
    btn.onclick = async () => {
      const wrap = btn.closest('.app-link-share');
      const say = t => { const m = wrap && wrap.querySelector('[data-app-link-msg]'); if (m) m.textContent = t; };
      const shareData = { title: 'Job Fighter BD', text: 'Job Fighter BD — সরকারি চাকরির প্রস্তুতির অনলাইন মডেল টেস্ট অ্যাপ', url: APP_LINK };
      if (navigator.share) {
        try { await navigator.share(shareData); say('শেয়ার করা হয়েছে ✅'); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }
      }
      // No share sheet (or it failed): fall back to copying the link.
      const copyBtn = wrap && wrap.querySelector('[data-copy-app-link]');
      if (copyBtn) copyBtn.click(); else say(APP_LINK);
    };
  });
  document.querySelectorAll('[data-copy-app-link]').forEach(btn => {
    btn.onclick = async () => {
      const wrap = btn.closest('.app-link-share');
      const say = t => { const m = wrap && wrap.querySelector('[data-app-link-msg]'); if (m) m.textContent = t; };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(APP_LINK);
        else {
          const ta = document.createElement('textarea');
          ta.value = APP_LINK; ta.style.position = 'fixed'; ta.style.opacity = '0';
          document.body.appendChild(ta); ta.select();
          document.execCommand('copy'); ta.remove();
        }
        say('লিংক কপি হয়েছে ✅ এখন যেখানে খুশি পেস্ট করে পাঠাও');
      } catch (e) { say('কপি হয়নি — লিংকটা চেপে ধরে কপি করো: ' + APP_LINK); }
    };
  });
}


// ---------- push notifications (নোটিফিকেশন চালু করো) ----------
// Opt-in only: permission is requested ONLY when the student taps the
// button. Once allowed, notifications reach the phone even when the app
// is closed (service worker push). Android Chrome works directly;
// iPhone needs the app added to the home screen first (iOS rule).
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent);
function pushOptInHTML(extraClass = '') {
  return `<section class="push-optin ${extraClass}" aria-label="নোটিফিকেশন">
    <div class="push-optin-title">🔔 নোটিফিকেশন</div>
    <p class="push-optin-sub">চালু করলে অ্যাপের ভিতরে না ঢুকলেও লাইভ পরীক্ষা ও জরুরি খবর ফোনে পৌঁছাবে।</p>
    <button type="button" class="push-optin-btn" data-push-btn>🔔 নোটিফিকেশন চালু করো</button>
    <div class="push-optin-msg" data-push-msg role="status" aria-live="polite"></div>
  </section>`;
}
const urlB64ToUint8 = b64 => {
  const pad = '='.repeat((4 - b64.length % 4) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
};
async function currentPushSub() {
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch { return null; }
}
function bindPushOptIn() {
  document.querySelectorAll('[data-push-btn]').forEach(btn => {
    const wrap = btn.closest('.push-optin');
    const say = t => { const m = wrap && wrap.querySelector('[data-push-msg]'); if (m) m.textContent = t; };
    const paint = async () => {
      if (!pushSupported()) {
        btn.textContent = '🔔 নোটিফিকেশন চালু করো';
        say(isIOS() && !isStandalone()
          ? 'iPhone-এ নোটিফিকেশন পেতে আগে Safari-র Share (⬆️) → “Add to Home Screen” দিয়ে অ্যাপটা হোম স্ক্রিনে অ্যাড করে সেখান থেকে খুলো, তারপর এই বাটন চাপো।'
          : 'এই ব্রাউজারে নোটিফিকেশন চলবে না। Chrome ব্রাউজারে অ্যাপটা খুলে চেষ্টা করো।');
        return;
      }
      if (Notification.permission === 'denied') {
        btn.textContent = '🔔 নোটিফিকেশন চালু করো';
        say('নোটিফিকেশন বন্ধ করা আছে (Block)। ব্রাউজারের সেটিংসে এই সাইটের Notification “Allow” করে আবার চেষ্টা করো।');
        return;
      }
      const sub = await currentPushSub();
      if (sub && Notification.permission === 'granted') {
        btn.textContent = '🔕 নোটিফিকেশন বন্ধ করো';
        say('✅ নোটিফিকেশন চালু আছে — অ্যাপ বন্ধ থাকলেও খবর পৌঁছাবে।');
      } else {
        btn.textContent = '🔔 নোটিফিকেশন চালু করো';
        say('এখনো বন্ধ আছে। বাটন চেপে “Allow” দিলেই চালু হবে।');
      }
    };
    paint();
    btn.onclick = async () => {
      if (!pushSupported()) { paint(); return; }
      btn.disabled = true;
      try {
        const existing = await currentPushSub();
        if (existing && Notification.permission === 'granted') {
          await api('/api/push/unsubscribe', { body: { endpoint: existing.endpoint } }).catch(() => {});
          await existing.unsubscribe().catch(() => {});
          say('নোটিফিকেশন বন্ধ করা হয়েছে।');
          return;
        }
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') {
          say('অনুমতি দেওয়া হয়নি, তাই নোটিফিকেশন চালু হয়নি। আবার বাটন চেপে “Allow” দাও।');
          return;
        }
        const reg = await navigator.serviceWorker.ready;
        const { publicKey } = await api('/api/push/public-key');
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true, applicationServerKey: urlB64ToUint8(publicKey) });
        const d = await api('/api/push/subscribe', { body: { subscription: sub.toJSON() } });
        say(d.message || 'নোটিফিকেশন চালু হয়েছে ✅');
      } catch (e) {
        say('নোটিফিকেশন চালু করা গেল না। ইন্টারনেট চেক করে আবার চেষ্টা করো।' +
          (isIOS() && !isStandalone() ? ' iPhone হলে আগে হোম স্ক্রিনে অ্যাড করে সেখান থেকে খুলো।' : ''));
      } finally { btn.disabled = false; paint(); }
    };
  });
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


// ---------- animated video guide (🎬 ভিডিও গাইড) ----------
// Step-by-step animated walkthrough inside the app: a phone mockup per step,
// a tapping finger + ripple on the element to press, auto-play with
// play/pause, next/prev, dots and a progress bar. Pure presentation —
// it never touches accounts, exams or payments.
// Two modes (Ajijul, 2026-12-30): OUTSIDE (login page, before sign-in) the
// button opens the FULL detail guide (14 steps, whole app). INSIDE (student
// home, after login) the button opens ONLY the Premium Membership guide —
// how to take Premium, nothing else.
const videoGuideBtnHTML = (extraClass = '', mode = 'full') =>
  `<button type="button" class="video-guide-btn ${extraClass}" data-video-guide="${mode === 'premium' ? 'premium' : 'full'}">${mode === 'premium'
    ? '🎬 প্রিমিয়াম মেম্বারশিপ নেওয়ার ভিডিও গাইড'
    : '🎬 ভিডিও গাইড — কীভাবে ব্যবহার করবে দেখো'}</button>`;
let guideTimer = null;
function stopGuideTimer() { if (guideTimer) { clearInterval(guideTimer); guideTimer = null; } }
function premiumGuideSteps() {
  const price = bn(cfg.price || 100), days = bn(cfg.days || 30);
  const mock = (inner) => `<div class="vg-phone"><div class="vg-notch"></div><div class="vg-screen">${inner}</div></div>`;
  const tap = (label, cls = '') => `<div class="vg-tap-wrap"><span class="vg-ripple"></span><span class="vg-finger" aria-hidden="true">👆</span><span class="vg-tap-target ${cls}">${label}</span></div>`;
  const field = (label, val) => `<div class="vg-field"><small>${label}</small><b>${val}</b></div>`;
  return [
    { icon: '👑', title: 'ধাপ ১: Premium বাটনে চাপ দাও',
      text: `হোম পেজের ওপরে সোনালি “Premium Membership মাত্র ${price} টাকায় ${days} দিন” বাটনে চাপ দাও।`,
      mock: mock(`<div class="vg-appname small">Job Fighter <span>BD</span></div>${tap(`👑 Premium Membership মাত্র ${price} টাকায় ${days} দিন`, 'gold')}<div class="vg-tiles"><span>📖 বাংলা</span><span>abc ইংরেজি</span><span>🌍 সাধারণ জ্ঞান</span><span>➗ গণিত</span></div>`) },
    { icon: '💎', title: `ধাপ ২: মাত্র ${price} টাকায় ${days} দিন আনলিমিটেড`,
      text: `Premium নিলে ${days} দিন আনলিমিটেড সব পরীক্ষা দিতে পারবে — লাইভ টেস্ট আর বিগত সালের সব প্রশ্নসহ।`,
      mock: mock(`<div class="vg-premium">👑 Premium Membership<br><b>${price} টাকা / ${days} দিন</b><br><small>আনলিমিটেড সব পরীক্ষা</small></div><div class="vg-check">✅ লাইভ টেস্ট &nbsp; ✅ বিগত সালের প্রশ্ন</div>`) },
    { icon: '📱', title: 'ধাপ ৩: বিকাশ/নগদ Send Money করো',
      text: `বিকাশ অথবা নগদ থেকে Send Money করো এই নম্বরে: ${cfg.payNumber} — ঠিক ${price} টাকা পাঠাও।`,
      mock: mock(`${field('বিকাশ/নগদ Send Money', cfg.payNumber)}${field('পরিমাণ', `${price} টাকা`)}${tap('Send Money করো', 'gold')}`) },
    { icon: '🧾', title: 'ধাপ ৪: TrxID-টা লিখে রাখো',
      text: 'টাকা পাঠানোর পর SMS-এ একটা TrxID আসবে। ওই TrxID-টা কপি করে রাখো, পরের ধাপে লাগবে।',
      mock: mock(`<div class="vg-live">📩 টাকা পাঠানো সফল<br><b>TrxID: 9HX7K2LMNP</b><br><small>এই কোডটা লিখে রাখো</small></div>`) },
    { icon: '📝', title: 'ধাপ ৫: তথ্য দিয়ে রিকোয়েস্ট পাঠাও',
      text: 'Premium পেজে কোন মাধ্যমে পাঠিয়েছ (বিকাশ/নগদ), যে নম্বর থেকে পাঠিয়েছ আর TrxID দিয়ে “Premium রিকোয়েস্ট পাঠাও” চাপো।',
      mock: mock(`${field('কোন মাধ্যমে পাঠিয়েছ?', 'bKash')}${field('যে নম্বর থেকে পাঠিয়েছ', '017XXXXXXXX')}${field('TrxID', '9HX7K2LMNP')}${tap('Premium রিকোয়েস্ট পাঠাও', 'gold')}`) },
    { icon: '⏳', title: 'ধাপ ৬: অ্যাডমিন অ্যাকসেপ্ট করলেই চালু',
      text: `রিকোয়েস্ট পেন্ডিং থাকবে। অ্যাডমিন যাচাই করে অ্যাকসেপ্ট করলেই তোমার Premium ${days} দিনের জন্য চালু হয়ে যাবে — এক অ্যাকসেপ্টেই পুরো মাস!`,
      mock: mock(`<div class="vg-live">⏳ রিকোয়েস্ট পেন্ডিং<br><b>অ্যাডমিন অ্যাকসেপ্ট করলেই</b><br>👑 Premium চালু (${days} দিন)</div>`) },
  ];
}
function guideSteps() {
  const free = bn(cfg.freeLimit || 3), price = bn(cfg.price || 100), days = bn(cfg.days || 30);
  const mock = (inner) => `<div class="vg-phone"><div class="vg-notch"></div><div class="vg-screen">${inner}</div></div>`;
  const tap = (label, cls = '') => `<div class="vg-tap-wrap"><span class="vg-ripple"></span><span class="vg-finger" aria-hidden="true">👆</span><span class="vg-tap-target ${cls}">${label}</span></div>`;
  const field = (label, val) => `<div class="vg-field"><small>${label}</small><b>${val}</b></div>`;
  return [
    { icon: '🆓', title: 'ধাপ ১: ফ্রি অ্যাকাউন্ট খোলো',
      text: `স্বাগতম! প্রথম ${free}টি পরীক্ষা একদম ফ্রি। লগইন পেজে “ফ্রি অ্যাকাউন্ট খুলুন” বাটনে চাপ দাও, কোনো টাকা লাগবে না।`,
      mock: mock(`${field('মোবাইল নম্বর', '01XXXXXXXXX')}${field('PIN', '••••')}${tap('🆓 ফ্রি অ্যাকাউন্ট খুলুন', 'green')}`) },
    { icon: '📝', title: 'ধাপ ২: নাম, নম্বর আর PIN দাও',
      text: 'তোমার নাম, ১১ সংখ্যার মোবাইল নম্বর আর নিজের বানানো ৪–৬ সংখ্যার PIN দাও। PIN-টা মনে রেখো!',
      mock: mock(`${field('নাম', 'তোমার নাম')}${field('মোবাইল নম্বর', '017XXXXXXXX')}${field('PIN বানাও (৪–৬ সংখ্যা)', '••••')}${tap('ফ্রি অ্যাকাউন্ট খুলুন', 'green')}`) },
    { icon: '🔐', title: 'ধাপ ৩: সাইন ইন করো',
      text: 'এরপর থেকে মোবাইল নম্বর আর PIN দিয়ে সাইন ইন করলেই ঢুকতে পারবে। “মনে রাখো”তে টিক রাখলে এক ক্লিকেই ঢুকবে।',
      mock: mock(`${field('মোবাইল নম্বর', '017XXXXXXXX')}${field('PIN', '••••')}<div class="vg-check">☑ মনে রাখো — পাসওয়ার্ড সেভ থাকুক</div>${tap('➜ সাইন ইন করুন', 'green')}`) },
    { icon: '🏠', title: 'ধাপ ৪: হোম পেজ',
      text: `হোমে দেখবে ফ্রি পরীক্ষা কয়টি বাকি, বিষয়ের টাইল, বিগত সালের প্রশ্ন আর লিডারবোর্ড — সব এক জায়গায়।`,
      mock: mock(`<div class="vg-appname small">Job Fighter <span>BD</span></div><div class="vg-status">ফ্রি পরীক্ষা বাকি: <b>${free}টি</b></div><div class="vg-tiles"><span>📖 বাংলা</span><span>abc ইংরেজি</span><span>🌍 সাধারণ জ্ঞান</span><span>➗ গণিত</span></div>`) },
    { icon: '🎯', title: 'ধাপ ৫: বিষয় বেছে নাও',
      text: 'বাংলা, ইংরেজি, সাধারণ জ্ঞান, গণিত — অথবা সব একত্রে মিশ্র পরীক্ষা। পছন্দের টাইলে চাপ দাও।',
      mock: mock(`<div class="vg-tiles big"><span class="sel">📖 বাংলা ✓</span><span>abc ইংরেজি</span><span>🌍 সাধারণ জ্ঞান</span><span>➗ গণিত</span></div>${tap('🎯 মিশ্র / সব একত্রে', 'red')}`) },
    { icon: '▶️', title: 'ধাপ ৬: প্রশ্ন সংখ্যা ঠিক করে শুরু',
      text: '১০, ১৫ বা ২৫টি প্রশ্ন বেছে নাও। চাইলে টাইমার আর নেগেটিভ মার্কিংও চালু করতে পারো। তারপর “পরীক্ষা শুরু করো”।',
      mock: mock(`<div class="vg-counts"><span class="sel">১০টি</span><span>১৫টি</span><span>২৫টি</span></div><div class="vg-check">☐ টাইমার &nbsp; ☐ নেগেটিভ মার্কিং</div>${tap('পরীক্ষা শুরু করো →', 'green')}`) },
    { icon: '✔️', title: 'ধাপ ৭: টিক দিয়ে উত্তর দাও',
      text: 'প্রতি পেজে ৫টি প্রশ্ন। সঠিক উত্তরে টিক দাও, তারপর পরের পেজে যাও।',
      mock: mock(`<div class="vg-q">১. বাংলাদেশের রাজধানী কোনটি?</div><div class="vg-opts"><span>ক) চট্টগ্রাম</span><span class="sel">খ) ঢাকা ✓</span><span>গ) খুলনা</span><span>ঘ) রাজশাহী</span></div>${tap('পরের পেজ →', 'green')}`) },
    { icon: '📤', title: 'ধাপ ৮: শেষে একবার সাবমিট',
      text: 'সব প্রশ্ন শেষ হলে একবারই সাবমিট চাপো — সঙ্গে সঙ্গে রেজাল্ট দেখাবে।',
      mock: mock(`<div class="vg-q">সব প্রশ্নের উত্তর দেওয়া হয়েছে</div><div class="vg-progress-dots"><span class="done"></span><span class="done"></span><span class="done"></span><span class="done"></span><span class="done"></span></div>${tap('সাবমিট করো', 'red')}`) },
    { icon: '📊', title: 'ধাপ ৯: রেজাল্ট আর বিশ্লেষণ',
      text: 'কত পেলে, কোনটা ভুল হলো, সঠিক উত্তর কী — প্রতিটি প্রশ্নের ব্যাখ্যাসহ বিশ্লেষণ দেখতে পাবে।',
      mock: mock(`<div class="vg-score">৮/১০ 🎉</div><div class="vg-analysis"><span class="right">✅ সঠিক উত্তর: ঢাকা</span><span class="wrong">❌ তোমার উত্তর ভুল ছিল</span><span>💡 ব্যাখ্যা: ঢাকা বাংলাদেশের রাজধানী।</span></div>`) },
    { icon: '📚', title: 'ধাপ ১০: বিগত সালের প্রশ্ন',
      text: 'বিসিএস, ব্যাংক, প্রাথমিক, নিবন্ধন, মন্ত্রণালয়, রেলওয়ে, পুলিশ — বিগত সালের প্রশ্ন উত্তর ও ব্যাখ্যাসহ অনুশীলন করো।',
      mock: mock(`${tap('📚 বিগত সালের প্রশ্ন', 'blue')}<div class="vg-tiles"><span>বিসিএস</span><span>ব্যাংক</span><span>প্রাথমিক</span><span>পুলিশ</span></div><div class="vg-check">📖 অনুশীলন • উত্তরসহ দেখো</div>`) },
    { icon: '📢', title: 'ধাপ ১১: প্রতিদিন রাত ৮টা–৯টা লাইভ পরীক্ষা',
      text: 'প্রতিদিন রাত ৮টা থেকে ৯টার মধ্যে যেকোনো সময় লাইভ পরীক্ষায় যোগ দাও — ২৫ প্রশ্ন, ২৫ মিনিট। শেষে লিডারবোর্ডে দেখবে তুমি কত নম্বরে!',
      mock: mock(`<div class="vg-live">📢 প্রতিদিন রাত ৮টা–৯টা<br><b>লাইভ পরীক্ষা</b><br>২৫ প্রশ্ন • ২৫ মিনিট<br>🏆 লিডারবোর্ড</div>`) },
    { icon: '🏆', title: 'ধাপ ১২: সাপ্তাহিক লিডারবোর্ড',
      text: 'পরীক্ষায় পয়েন্ট পেয়ে লিডারবোর্ডে ওপরে ওঠো। প্রথম, দ্বিতীয়, তৃতীয় স্থানে থাকবে মুকুট আর পদক!',
      mock: mock(`<div class="vg-podium"><span class="p2">🥈<small>২</small></span><span class="p1">👑🥇<small>১</small></span><span class="p3">🥉<small>৩</small></span></div><div class="vg-check">🏆 সাপ্তাহিক লিডারবোর্ড</div>`) },
    { icon: '👑', title: `ধাপ ১৩: Premium মাত্র ${price} টাকায় ${days} দিন`,
      text: `ফ্রি পরীক্ষা শেষ হলে Premium নাও: বিকাশ/নগদ Send Money করো ${cfg.payNumber} নম্বরে, তারপর TrxID দিয়ে রিকোয়েস্ট পাঠাও। অ্যাডমিন অ্যাকসেপ্ট করলেই ${days} দিন আনলিমিটেড!`,
      mock: mock(`<div class="vg-premium">👑 Premium Membership<br><b>${price} টাকা / ${days} দিন</b></div>${field('বিকাশ/নগদ Send Money', cfg.payNumber)}${field('TrxID', '9HX7K2LMNP')}${tap('Premium রিকোয়েস্ট পাঠাও', 'gold')}`) },
    { icon: '💬', title: 'ধাপ ১৪: প্রোফাইল আর সাহায্য',
      text: `প্রোফাইলে নাম-ছবি বদলাতে পারো। যেকোনো সমস্যায় WhatsApp করো ${WA_NUMBER} নম্বরে। তোমার স্বপ্ন, আমাদের সমর্থন!`,
      mock: mock(`<div class="vg-profile"><span class="vg-avatar">👤</span><b>তোমার নাম</b><small>প্রোফাইল এডিট</small></div>${tap('💬 WhatsApp ' + WA_NUMBER, 'wa')}<div class="vg-slogan">তোমার স্বপ্ন আমাদের সমর্থন</div>`) },
  ];
}
function viewVideoGuide(mode = 'full') {
  const premiumOnly = mode === 'premium';
  const backTo = (me && sToken) ? () => viewHome() : () => viewLogin();
  enterScreen('video-guide', () => viewVideoGuide(mode), { fallback: backTo, onBack: () => { stopGuideTimer(); return false; } });
  document.body.classList.remove('login-mode');
  const steps = premiumOnly ? premiumGuideSteps() : guideSteps();
  let idx = 0, playing = true;
  const STEP_MS = 4200;
  app.innerHTML = `${backBarHTML(premiumOnly ? '🎬 প্রিমিয়াম গাইড' : '🎬 ভিডিও গাইড')}<div class="card vg-card">
    <h2 class="center vg-heading">${premiumOnly ? '🎬 প্রিমিয়াম মেম্বারশিপ গাইড' : '🎬 ভিডিও গাইড'}</h2>
    <p class="muted center">${premiumOnly ? 'কীভাবে প্রিমিয়াম মেম্বারশিপ নিবে — ধাপে ধাপে দেখো' : 'অ্যাপটা কীভাবে ব্যবহার করবে — ধাপে ধাপে দেখো'}</p>
    <div class="vg-progress" role="progressbar" aria-label="গাইডের অগ্রগতি" aria-valuemin="1" aria-valuemax="${steps.length}">
      <div class="vg-progress-bar" id="vgBar"></div></div>
    <div id="vgStage" aria-live="polite"></div>
    <div class="vg-dots" id="vgDots">${steps.map((_, i) => `<button type="button" class="vg-dot" data-guide-dot="${i}" aria-label="ধাপ ${bn(i + 1)}"></button>`).join('')}</div>
    <div class="vg-controls">
      <button type="button" class="ghost vg-nav" id="vgPrev">⏮ আগের</button>
      <button type="button" class="vg-play" id="vgPlay" aria-label="চালাও বা থামাও">⏸ থামাও</button>
      <button type="button" class="ghost vg-nav" id="vgNext">পরের ⏭</button>
    </div>
    <p class="muted center" id="vgCount"></p>
    <button type="button" class="ghost" id="vgClose">← ফিরে যাও</button>
  </div>`;
  const stage = $('#vgStage'), bar = $('#vgBar'), count = $('#vgCount'), playBtn = $('#vgPlay');
  function paint() {
    const st = steps[idx];
    stage.innerHTML = `<div class="vg-step" key="${idx}">
      <div class="vg-visual">${st.mock}</div>
      <h3 class="vg-title"><span class="vg-step-icon">${st.icon}</span> ${st.title}</h3>
      <p class="vg-text">${st.text}</p></div>`;
    bar.style.width = ((idx + 1) / steps.length * 100) + '%';
    bar.parentElement.setAttribute('aria-valuenow', String(idx + 1));
    count.textContent = `ধাপ ${bn(idx + 1)} / ${bn(steps.length)}`;
    document.querySelectorAll('[data-guide-dot]').forEach((d, i) => d.classList.toggle('sel', i === idx));
    $('#vgPrev').disabled = idx === 0;
    $('#vgNext').textContent = idx === steps.length - 1 ? 'আবার শুরু ↺' : 'পরের ⏭';
    playBtn.textContent = playing ? '⏸ থামাও' : '▶ চালাও';
  }
  function schedule() {
    stopGuideTimer();
    if (!playing) return;
    guideTimer = setInterval(() => {
      if (!document.getElementById('vgStage')) { stopGuideTimer(); return; }
      idx = idx >= steps.length - 1 ? 0 : idx + 1;
      paint();
    }, STEP_MS);
  }
  $('#vgNext').onclick = () => { idx = idx >= steps.length - 1 ? 0 : idx + 1; paint(); schedule(); };
  $('#vgPrev').onclick = () => { if (idx > 0) idx--; paint(); schedule(); };
  playBtn.onclick = () => { playing = !playing; paint(); schedule(); };
  document.querySelectorAll('[data-guide-dot]').forEach(d => d.onclick = () => { idx = Number(d.dataset.guideDot); paint(); schedule(); });
  $('#vgClose').onclick = () => { stopGuideTimer(); goBack(); };
  paint(); schedule();
}
function bindVideoGuide() {
  document.querySelectorAll('[data-video-guide]').forEach(b => b.onclick = () => viewVideoGuide(b.dataset.videoGuide === 'premium' ? 'premium' : 'full'));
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
  enterScreen('login', () => viewLogin(), { root: true });
  document.body.classList.remove('admin-mode');
  document.body.classList.add('login-mode');
  app.innerHTML = `<div class="scenic-login">${backBarHTML()}
    <header class="sl-header">
      ${loginSkySVG()}
      <img class="sl-logo" src="${LOGO}" alt="Job Fighter BD logo">
      <h1 class="sl-title">Job Fighter <span>BD</span></h1>
      <div class="sl-pill">— সরকারি চাকরির প্রস্তুতি —</div>
      <p class="sl-sub">প্রতিদিন মডেল টেস্ট • MCQ প্র্যাকটিস</p>
    </header>
    ${liveQuizNoticeHTML('lqn-login')}
    <div class="sl-card">
      <div class="sl-field">
        <span class="sl-field-icon">${PHONE_SVG}</span>
        <div><label for="phone">মোবাইল নম্বর</label>
        <input id="phone" name="username" type="tel" inputmode="numeric" autocomplete="username" placeholder="01XXXXXXXXX" value="${esc(me?.phone || '')}"></div>
      </div>
      <div class="sl-field">
        <span class="sl-field-icon">${LOCK_SVG}</span>
        <div><label for="pin">PIN (ছাত্র অ্যাকাউন্টের, অ্যাডমিন পাসওয়ার্ড নয়)</label>
        <div class="pin-wrap"><input id="pin" name="password" type="password" inputmode="numeric" autocomplete="current-password" placeholder="আপনার PIN">
        <button type="button" class="pin-eye" id="pinEye" aria-label="PIN দেখো/লুকাও">👁</button></div></div>
      </div>
      ${rememberBoxHTML('studentRemember', 'jf_student_remember')}
      <button class="sl-login-btn" id="login"><span class="sl-enter" aria-hidden="true">➜</span> সাইন ইন করুন <span aria-hidden="true">→</span></button>
      <div id="m"></div>
      <div class="sl-divider"><span>অথবা</span></div>
      <button class="sl-dashed" id="goFreeSignup" title="ফ্রি অ্যাকাউন্ট"><span class="sl-coin" aria-hidden="true">🆓</span> ফ্রি অ্যাকাউন্ট খুলুন</button>
      ${videoGuideBtnHTML('sl-video-guide', 'full')}
      <button class="sl-dashed discreet" id="goAdmin"><span class="sl-admin-icon" aria-hidden="true">👤</span> ${aToken ? 'অ্যাডমিন প্যানেল (সেভ করা আছে — এক ক্লিকে ঢুকো)' : 'অ্যাডমিন লগইন'}</button>
      <a class="sl-wa" href="${WA_LINK}" target="_blank" rel="noopener">
        <span class="sl-wa-icon">${WA_SVG}</span>
        <span class="sl-wa-text"><b>হোয়াটসঅ্যাপ সাপোর্ট</b><b>${WA_NUMBER}</b></span>
        <span class="sl-wa-chev" aria-hidden="true">›</span></a>
    </div>
    ${shareAppLinkHTML('als-login')}
    ${pushOptInHTML('push-login')}
    ${installBtnHTML()}
    <footer class="sl-footer">${loginFooterSVG()}</footer>
  </div>`;
  bindInstall();
  bindShareAppLink();
  bindPushOptIn();
  bindVideoGuide();
  if (loginMsg) msg('#m', loginMsg);
  $('#pinEye').onclick = () => { const f = $('#pin'); f.type = f.type === 'password' ? 'text' : 'password'; f.focus(); };
  const doLogin = () => $('#login').click();
  $('#phone').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
  $('#pin').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
  $('#login').onclick = e => withLoading(async () => {
    const phone = normPhone($('#phone').value), pin = normPin($('#pin').value);
    if (!/^01[3-9]\d{8}$/.test(phone)) { msg('#m', 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দাও (যেমন 017XXXXXXXX)'); return; }
    if (!pin) { msg('#m', 'PIN দাও — অ্যাকাউন্ট খোলার সময় যে ৪–৬ সংখ্যার PIN বানিয়েছিলে'); return; }
    try { const remember = rememberChecked('studentRemember'); const d = await api('/api/login', { body: { phone, pin, remember } });
      me = d.student; saveStudentToken(d.token, remember); localStorage.setItem('jf_student', JSON.stringify(me)); await viewHome();
    } catch (err) { msg('#m', err.message); }
  }, e.currentTarget);
  $('#goFreeSignup').onclick = viewFreeSignup;
  $('#goAdmin').onclick = e => { if (aToken) withLoading(() => viewAdmin(), e.currentTarget); else viewAdminLogin(); };
}
// Free account: name + mobile + PIN only. Premium offer appears only inside
// the app after sign-in (corner button / after the free limit), never here.
function viewFreeSignup() { enterScreen('free-signup', viewFreeSignup, { fallback: () => viewLogin() }); document.body.classList.remove('login-mode');
  app.innerHTML = `${backBarHTML()}${hero()}<div class="card"><h2 class="center">🆓 ফ্রি অ্যাকাউন্ট খুলুন</h2>
    <p class="muted center">নাম, মোবাইল নম্বর আর PIN দিলেই অ্যাকাউন্ট খুলে যাবে। ${bn(cfg.freeLimit || 3)}টি পরীক্ষা একদম ফ্রিতে দিতে পারবে।</p>
    <label>নাম</label><input id="name" autocomplete="name">
    <label>মোবাইল নম্বর</label><input id="phone" name="student-phone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="01XXXXXXXXX">
    <label>PIN বানাও (৪–৬ সংখ্যা)</label>
    <div class="pin-wrap"><input id="pin" name="student-pin" type="password" inputmode="numeric" autocomplete="off" value="">
    <button type="button" class="pin-eye" id="freePinEye" aria-label="PIN দেখো/লুকাও">👁</button></div>
    <button id="go">ফ্রি অ্যাকাউন্ট খুলুন</button><div id="m"></div>
    <button class="ghost" id="back">← সাইন ইন</button>${waSupportHTML(true)}</div>`;
  $('#pin').value = '';
  bindEye('freePinEye', 'pin');
  $('#back').onclick = () => goBack();
  $('#go').onclick = e => withLoading(async () => {
    const phone = normPhone($('#phone').value), pin = normPin($('#pin').value);
    if (!$('#name').value.trim()) { msg('#m', 'নাম দাও'); return; }
    if (!/^01[3-9]\d{8}$/.test(phone)) { msg('#m', 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দাও (যেমন 017XXXXXXXX)'); return; }
    if (!/^\d{4,6}$/.test(pin)) { msg('#m', 'PIN ৪–৬ সংখ্যার হতে হবে'); return; }
    try {
      const d = await api('/api/free-signup', { body: { name: $('#name').value.trim(), phone, pin } });
      me = d.student; saveStudentToken(d.token, true); localStorage.setItem('jf_student', JSON.stringify(me));
      await viewHome();
    } catch (err) { msg('#m', err.message); }
  }, e.currentTarget);
}
function viewSignup() { enterScreen('premium', viewSignup, { fallback: () => me ? viewHome() : viewLogin() }); document.body.classList.remove('login-mode');
  app.innerHTML = `${backBarHTML()}${hero()}<div class="card"><h2 class="center">👑 Premium Membership মাত্র ${bn(cfg.price)} টাকায় ${bn(cfg.days)} দিনের জন্য</h2>
    <p class="muted center">Premium নিলে ${bn(cfg.days)} দিন আনলিমিটেড সব পরীক্ষা (লাইভ টেস্টসহ) দিতে পারবে।</p>
    <div class="ok">আগে বিকাশ/নগদ <b>Send Money</b> করো এই নম্বরে: <b id="paynum">${cfg.payNumber}</b>
    <button class="small ghost" id="copy">নম্বর কপি</button><br>তারপর নিচে তথ্য দিয়ে রিকোয়েস্ট পাঠাও। অ্যাডমিন যাচাই করে অ্যাকসেপ্ট করলেই Premium চালু হবে।</div>
    <label>নাম</label><input id="name" value="${esc(me?.name || '')}">
    <label>মোবাইল নম্বর</label><input id="phone" inputmode="numeric" placeholder="01XXXXXXXXX" value="${esc(me?.phone || '')}">
    <label>${me ? 'তোমার PIN (অ্যাকাউন্টের PIN)' : 'PIN বানাও (৪–৬ সংখ্যা)'}</label><input id="pin" name="student-pin" type="password" inputmode="numeric" autocomplete="off" value="">
    <label>কোন মাধ্যমে পাঠিয়েছ?</label><select id="method"><option>bKash</option><option>Nagad</option></select>
    <label>যে নম্বর থেকে টাকা পাঠিয়েছ</label><input id="sender" inputmode="numeric" placeholder="01XXXXXXXXX">
    <label>TrxID</label><input id="trxid" placeholder="যেমন: 9HX7K2LMNP">
    <button id="go">Premium রিকোয়েস্ট পাঠাও</button><div id="m"></div>
    <button class="ghost" id="back">← ${me ? 'হোম' : 'সাইন ইন'}</button>${waSupportHTML(true)}</div>`;
  $('#pin').value = '';
  $('#copy').onclick = () => navigator.clipboard.writeText(cfg.payNumber);
  $('#back').onclick = () => goBack();
  $('#go').onclick = async e => {
    let d = null;
    await withLoading(async () => {
      try { d = await api('/api/signup', { body: { name: $('#name').value.trim(), phone: normPhone($('#phone').value), pin: normPin($('#pin').value),
        method: $('#method').value, sender: normPhone($('#sender').value), trxid: $('#trxid').value.trim() } });
        me = d.student; saveStudentToken(d.token, true); localStorage.setItem('jf_student', JSON.stringify(me));
      } catch (err) { msg('#m', err.message); }
    }, e.currentTarget);
    if (d) { alert(d.message); await withLoading(() => viewHome()); }
  };
}

// ---------- student home (sample-2 scenic design) ----------
// Scenic sky header + Shaheed Minar + Bangladesh flag (inline SVG, no
// external images), Premium banner, status card with progress ring,
// colorful subject tiles, red mixed button, podium leaderboard.
// All data/actions are the existing ones; only the presentation changed.
function homeSkySVG() {
  return `<svg class="sh-sky" viewBox="0 0 430 150" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
    <defs>
      <linearGradient id="shSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#7ecbf2"/><stop offset=".6" stop-color="#c9ecfd"/><stop offset="1" stop-color="#eef9ff"/>
      </linearGradient>
      <linearGradient id="shMinar" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#a7b6bf"/><stop offset=".5" stop-color="#eef4f7"/><stop offset="1" stop-color="#93a5af"/>
      </linearGradient>
    </defs>
    <rect width="430" height="150" fill="url(#shSky)"/>
    <circle cx="382" cy="34" r="26" fill="#ffd21f" opacity=".9"/>
    <g fill="#ffffff" opacity=".92">
      <ellipse cx="196" cy="30" rx="34" ry="10"/><ellipse cx="218" cy="23" rx="22" ry="8"/>
      <ellipse cx="96" cy="52" rx="26" ry="8" opacity=".75"/>
    </g>
    <g aria-label="Shaheed Minar" opacity=".95">
      <path d="M286 150 L312 62 L330 150 Z" fill="url(#shMinar)"/>
      <path d="M352 150 L366 62 L396 150 Z" fill="url(#shMinar)"/>
      <path d="M326 150 L340 26 L354 150 Z" fill="url(#shMinar)"/>
      <circle cx="340" cy="96" r="10" fill="#f42a41"/>
    </g>
    <g aria-label="Bangladesh flag">
      <rect x="384" y="12" width="3.5" height="92" fill="#37474f"/>
      <path d="M388 14 q20 -7 38 1 v28 q-18 -8 -38 -1 Z" fill="#006a4e"/>
      <circle cx="405" cy="28" r="9" fill="#f42a41"/>
    </g>
  </svg>`;
}
async function viewHome() { document.body.classList.remove('login-mode');
  try { me = (await api('/api/me')).student; localStorage.setItem('jf_student', JSON.stringify(me)); }
  catch (e) {
    if (e && e.status === 401) { me = null; clearStudentToken(); localStorage.removeItem('jf_student');
      return viewLogin('সেশন শেষ হয়ে গেছে। আবার নম্বর ও PIN দিয়ে সাইন ইন করো।'); }
    return viewLogin((e && e.message) || 'তথ্য লোড হয়নি। আবার সাইন ইন চাপো।');
  }
  enterScreen('home', () => viewHome(), { root: true });
  const st = me.status;
  const premium = !!me.premium;
  const freeLimit = me.freeLimit || cfg.freeLimit || 3;
  const freeRemaining = me.freeRemaining ?? freeLimit;
  const freeUsed = me.freeUsed ?? Math.max(0, freeLimit - freeRemaining);
  const statusLabel = { active: 'Premium সক্রিয় 👑', free: 'ফ্রি অ্যাকাউন্ট', pending: 'Premium রিকোয়েস্ট পেন্ডিং ⏳', rejected: 'ফ্রি অ্যাকাউন্ট', expired: 'Premium মেয়াদ শেষ ❌' }[st] || st;
  let live = [], results = [], banks = {}, board = null;
  const [examsRes, boardRes, dailyRes] = await Promise.allSettled([api('/api/exams'), api('/api/leaderboard'), api('/api/live/status')]);
  if (examsRes.status === 'fulfilled' && examsRes.value) { live = examsRes.value.live; results = examsRes.value.results; banks = examsRes.value.banks || {}; }
  if (boardRes.status === 'fulfilled') board = boardRes.value;
  const dailyLive = dailyRes.status === 'fulfilled' ? dailyRes.value : null;
  const premiumOffer = `Premium Membership মাত্র ${bn(cfg.price)} টাকায় ${bn(cfg.days)} দিন`;
  const exhausted = !premium && freeRemaining <= 0;
  // Progress ring: share of the free exams already used (full = শেষ);
  // Premium shows a full gold ring.
  const ringPct = premium ? 100 : Math.min(100, Math.round(freeUsed / freeLimit * 100));
  const ringC = 2 * Math.PI * 30;
  const ring = `<div class="sh-ring${premium ? ' gold' : ''}" role="img"
      aria-label="${premium ? 'Premium আনলিমিটেড' : `ফ্রি পরীক্ষা ${bn(freeUsed)}টির মধ্যে ${bn(freeLimit)}টি দেওয়া হয়েছে, বাকি ${bn(freeRemaining)}টি`}">
    <svg viewBox="0 0 72 72"><circle class="sh-ring-track" cx="36" cy="36" r="30"/>
    <circle class="sh-ring-bar" cx="36" cy="36" r="30" style="--ring-c:${ringC.toFixed(1)};--ring-off:${(ringC * (1 - ringPct / 100)).toFixed(1)}"/></svg>
    <span class="sh-ring-text"><b>${premium ? '👑' : `${bn(freeUsed)}/${bn(freeLimit)}`}</b>
    <small>${premium ? 'Premium' : (exhausted ? 'শেষ' : 'দেওয়া')}</small></span></div>`;
  const subjects = [['bangla', '📖', 'বাংলা', 'green'], ['english', 'abc', 'ইংরেজি', 'blue'],
    ['gk', '🌍', 'সাধারণ জ্ঞান', 'orange'], ['math', '➗', 'গণিত', 'purple']];
  app.innerHTML = `<div class="student-home">${backBarHTML()}
    <header class="sh-header home-anim" style="--d:0s">
      ${homeSkySVG()}
      <img class="sh-logo" src="${LOGO}" alt="Job Fighter BD logo">
      <div class="sh-head-main">
        <h1 class="sh-title">Job Fighter <span>BD</span></h1>
        <div class="sh-pill">সরকারি চাকরির প্রস্তুতি</div>
      </div>
      <div class="sh-student">
        ${me.photo ? `<img class="sh-photo" src="${me.photo}" alt="">`
          : `<span class="sh-photo sh-initial">${esc((me.name || '?').trim().charAt(0) || '?')}</span>`}
        <span class="sh-student-name">${esc(me.name || '')}</span>
      </div>
    </header>
    ${premium
      ? `<div class="sh-premium-banner is-premium home-anim" style="--d:.06s"><span aria-hidden="true">👑</span>
          Premium সক্রিয় — আনলিমিটেড পরীক্ষা${me.expiry ? ` • মেয়াদ ${new Date(me.expiry).toLocaleDateString('bn-BD')}` : ''}</div>`
      : `<button class="sh-premium-banner home-anim" style="--d:.06s" id="premiumCorner">
          <span aria-hidden="true">👑</span> ${premiumOffer}</button>`}
    ${liveQuizNoticeHTML('home-anim')}
    ${dailyLiveCardHTML(dailyLive)}
    ${pushOptInHTML('home-anim')}
    <section class="sh-status home-anim" style="--d:.12s">
      <div class="sh-status-main">
        <p class="sh-status-line">অবস্থা: <span class="sh-status-pill ${st}">${statusLabel}</span></p>
        ${premium
          ? `<p class="sh-status-big">আনলিমিটেড পরীক্ষা দিতে পারবে</p>
             ${me.expiry ? `<p class="sh-status-sub">মেয়াদ শেষ: ${new Date(me.expiry).toLocaleDateString('bn-BD')}</p>` : ''}`
          : `<p class="sh-status-big">ফ্রি পরীক্ষা বাকি: ${bn(freeRemaining)}টি</p>
             <p class="sh-status-sub">${bn(freeLimit)}টির মধ্যে ${bn(freeUsed)}টি দেওয়া হয়েছে</p>`}
        ${st === 'pending' ? '<p class="sh-status-sub">অ্যাডমিন অ্যাকসেপ্ট করলেই Premium আনলিমিটেড চালু হবে। ততক্ষণ ফ্রি পরীক্ষা দিতে পারো।</p>' : ''}
      </div>
      ${ring}
    </section>
    <h2 class="sh-section home-anim" style="--d:.18s">বিষয়ভিত্তিক পরীক্ষা <span class="sh-target" aria-hidden="true">🎯</span></h2>
    <div class="sh-subjects home-anim" style="--d:.22s">
      ${subjects.map(([k, icon, label, color]) => `<button class="sh-tile ${color}" data-subject="${k}">
        <span class="sh-tile-icon">${icon}</span>
        <span class="sh-tile-text"><b>${label}</b><small>১০/১৫/২৫ প্রশ্ন${banks[k] ? ` • ${bn(banks[k])}টি ব্যাংক` : ''}</small></span>
        <span class="sh-tile-check" aria-hidden="true">✓</span></button>`).join('')}
    </div>
    <button class="sh-mixed home-anim" style="--d:.28s" data-subject="mixed">
      <span aria-hidden="true">🎯</span> মিশ্র / সব একত্রে <span class="sh-mixed-chev" aria-hidden="true">›</span></button>
    <button class="sh-pastq home-anim" style="--d:.3s" id="pastqBtn">
      <span aria-hidden="true">📚</span><span class="sh-pastq-text"><b>বিগত সালের প্রশ্ন</b>
      <small>বিসিএস • ব্যাংক • প্রাথমিক • নিবন্ধন • মন্ত্রণালয় • রেলওয়ে • পুলিশ — উত্তর ও ব্যাখ্যাসহ</small></span>
      <span class="sh-mixed-chev" aria-hidden="true">›</span></button>
    ${videoGuideBtnHTML('home-anim', 'premium')}
    ${shareAppLinkHTML('home-anim')}
    ${exhausted ? `<section class="sh-card center home-anim" id="examOpts" style="--d:.32s">
        <h3>🎯 তোমার ${bn(freeLimit)}টি ফ্রি পরীক্ষা শেষ</h3>
        <p>আরও পরীক্ষা দিতে Premium নাও — আনলিমিটেড সব পরীক্ষা, লাইভ টেস্টসহ।</p>
        <button class="premium-btn big" id="premiumAfterLimit">👑 ${premiumOffer}</button></section>`
      : `<section class="sh-card sh-exam-opts home-anim" id="examOpts" style="--d:.32s">
        <label class="sh-opt-label">প্রশ্ন সংখ্যা</label>
        <div class="count-row">${[10, 15, 25].map(n => `<button class="count-btn" data-count="${n}">${bn(n)}টি</button>`).join('')}</div>
        <div class="sh-checks">
          <label><input type="checkbox" id="timer"> টাইমার (প্রশ্নপ্রতি ১ মিনিট)</label>
          <label><input type="checkbox" id="neg"> নেগেটিভ মার্কিং (ভুলে −০.২৫)</label>
        </div>
        <button id="start">পরীক্ষা শুরু করো</button><div id="m"></div><div id="premiumPrompt"></div>
      </section>`}
    ${live.length ? `<section class="sh-card home-anim" style="--d:.36s"><h3>🔴 লাইভ টেস্ট ও বিশেষ পরীক্ষা ${premium ? '' : '<span class="badge pending">👑 Premium-only</span>'}</h3>
      ${premium ? '' : '<p class="muted">লাইভ টেস্ট শুধু Premium শিক্ষার্থীদের জন্য।</p>'}
      ${live.map(e => `<p><b>${esc(e.title)}</b> — ${bn(e.count)} প্রশ্ন ${premium
        ? `<button class="small" data-set="${e.id}">শুরু করো</button>`
        : `<button class="small ghost" data-premium-lock="1">🔒 Premium নাও</button>`}</p>`).join('')}</section>` : ''}
    <div id="homeBoard"></div>
    ${results.length ? `<section class="sh-card home-anim" style="--d:.44s"><h3>আমার ফলাফল</h3><table>${results.map(r =>
      `<tr><td>${esc(r.title)}</td><td>${bn(r.score)}/${bn(r.total)}</td><td>${new Date(r.created).toLocaleDateString('bn-BD')}</td></tr>`).join('')}</table></section>` : ''}
    <div class="sh-two home-anim" style="--d:.48s">
      <button class="sh-outline" id="statusBtn">আমার রিকোয়েস্টের অবস্থা</button>
      <button class="sh-outline" id="profileBtn">প্রোফাইল এডিট</button>
    </div>
    <a class="sh-wa home-anim" style="--d:.52s" href="${WA_LINK}" target="_blank" rel="noopener">
      <span class="sh-wa-icon">${WA_SVG}</span>
      <span class="sh-wa-text"><b>যেকোনো সহযোগিতার জন্য WhatsApp</b><span>${WA_NUMBER}</span></span>
      <span class="sh-wa-chev" aria-hidden="true">›</span></a>
    <button class="sh-signout home-anim" style="--d:.56s" id="logout">সাইন আউট</button>
    ${installBtnHTML()}
    <footer class="sh-footer home-anim" style="--d:.6s">
      <p class="sh-slogan">তোমার স্বপ্ন আমাদের সমর্থন</p>
      <p>© 2026 Job Fighter BD</p>
      <p>প্রতিদিন মডেল টেস্ট • MCQ প্র্যাকটিস</p>
    </footer>
  </div>`;
  if (board) $('#homeBoard').innerHTML = leaderboardHTML(board);
  bindDailyLive();
  bindInstall();
  bindShareAppLink();
  bindPushOptIn();
  bindVideoGuide();
  $('#logout').onclick = () => { me = null; clearStudentToken(); localStorage.removeItem('jf_student'); viewLogin(); };
  $('#statusBtn').onclick = viewStatus;
  $('#profileBtn').onclick = viewProfile;
  const pq = $('#pastqBtn'); if (pq) pq.onclick = () => withLoading(() => viewPast(), pq);
  const premiumCorner = $('#premiumCorner'); if (premiumCorner) premiumCorner.onclick = viewSignup;
  const premiumAfterLimit = $('#premiumAfterLimit'); if (premiumAfterLimit) premiumAfterLimit.onclick = viewSignup;
  document.querySelectorAll('[data-premium-lock]').forEach(b => b.onclick = viewSignup);
  const start = $('#start');
  let selSubject = 'mixed', selCount = 10;
  const subjNames = { bangla: 'বাংলা', english: 'ইংরেজি', gk: 'সাধারণ জ্ঞান', math: 'গণিত', mixed: 'সব বিষয় একত্রে (মিশ্র)' };
  const paint = () => {
    document.querySelectorAll('[data-subject]').forEach(b => {
      b.classList.toggle('sel', b.dataset.subject === selSubject);
      b.setAttribute('aria-pressed', b.dataset.subject === selSubject ? 'true' : 'false');
    });
    document.querySelectorAll('[data-count]').forEach(b => b.classList.toggle('sel', Number(b.dataset.count) === selCount));
    if (start) start.textContent = `${subjNames[selSubject]} পরীক্ষা শুরু করো (${bn(selCount)} প্রশ্ন) →`;
  };
  // Tapping a subject/mixed tile must visibly do something: select it AND
  // bring the question-count + start button (or, when the free exams are
  // finished, the Premium card explaining why) into view. Before this,
  // tapping "মিশ্র / সব একত্রে" only changed a border below the fold, so
  // it looked like nothing loaded — especially with free exams exhausted,
  // when there is no start button at all.
  document.querySelectorAll('[data-subject]').forEach(b => b.onclick = () => {
    selSubject = b.dataset.subject; paint();
    const opts = $('#examOpts');
    if (opts) opts.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  document.querySelectorAll('[data-count]').forEach(b => b.onclick = () => { selCount = Number(b.dataset.count); paint(); });
  paint();
  if (start) {
    start.onclick = () => withLoading(async () => {
      try { const d = await api('/api/exams/start', { body: { subject: selSubject, count: selCount } });
        if (d.student) { me = d.student; localStorage.setItem('jf_student', JSON.stringify(me)); }
        runExam(d, $('#timer').checked ? d.questions.length * 60 : 0, $('#neg').checked ? 0.25 : 0);
      } catch (e) {
        msg('#m', e.message);
        if (e.code === 'FREE_LIMIT_REACHED' || e.code === 'PREMIUM_ONLY') {
          $('#premiumPrompt').innerHTML = `<button class="premium-btn big" id="premiumFromLimit">👑 ${premiumOffer}</button>`;
          $('#premiumFromLimit').onclick = viewSignup;
        }
      }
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
  enterScreen('status', () => viewStatus(), { fallback: () => viewHome() });
  app.innerHTML = `${backBarHTML()}${header()}<div class="card"><h3>আমার রিকোয়েস্টের অবস্থা</h3>
    <p>অ্যাকাউন্ট: <span class="badge ${d.student.status}">${esc(d.student.status)}</span>
    ${d.student.expiry ? `<br>মেয়াদ শেষ: ${new Date(d.student.expiry).toLocaleDateString('bn-BD')}` : ''}</p>
    <table><tr><th>মাধ্যম</th><th>TrxID</th><th>টাকা</th><th>অবস্থা</th></tr>
    ${d.payments.map(p => `<tr><td>${esc(p.method)}<br><span class="muted">${esc(p.sender)}</span></td><td>${esc(p.trxid)}</td><td>${bn(p.amount)}</td>
      <td><span class="badge ${p.status === 'approved' ? 'active' : p.status}">${{pending:'পেন্ডিং',approved:'সম্পন্ন ✅',rejected:'বাতিল ❌'}[p.status]}</span></td></tr>`).join('') || '<tr><td colspan="4">কোনো রিকোয়েস্ট নেই</td></tr>'}
    </table><button id="again">অবস্থা আবার চেক করো</button><button class="ghost" id="back">← হোম</button>${waSupportHTML(true)}</div>`;
  $('#again').onclick = e => withLoading(() => viewStatus(), e.currentTarget);
  $('#back').onclick = () => goBack();
}
function viewProfile() {
  enterScreen('profile', viewProfile, { fallback: () => viewHome() });
  app.innerHTML = `${backBarHTML()}${header()}<div class="card"><h3>প্রোফাইল এডিট</h3>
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
  $('#back').onclick = () => goBack();
}



// ---------- daily live exam (প্রতিদিন রাত ৮টা) ----------
let dailyLiveTimer = null;
function fmtCountdown(ms) {
  if (ms <= 0) return '০০:০০:০০';
  const t = Math.floor(ms / 1000);
  const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), sec = t % 60;
  const pad = n => bn(String(n).padStart(2, '0'));
  return `${pad(h)}:${pad(m)}:${pad(sec)}`;
}
const fmtDuration = sec => sec === null || sec === undefined ? '—'
  : `${bn(Math.floor(sec / 60))} মি. ${bn(String(sec % 60).padStart(2, '0'))} সে.`;
function dailyLeaderboardHTML(board) {
  const rows = (board && board.top) || [];
  const medal = r => r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : bn(r);
  const row = r => `<tr class="${board.me && r.rank === board.me.rank ? 'lb-me' : ''}">
    <td class="lb-rank">${medal(r.rank)}</td>
    <td>${r.photo ? `<img class="lb-photo" src="${r.photo}" alt="">` : '<span class="lb-photo lb-initial">👤</span>'} <b>${esc(r.name)}</b>${board.me && r.rank === board.me.rank ? ' (তুমি)' : ''}</td>
    <td><b>${bn(r.score)}/${bn(r.total)}</b></td><td>${fmtDuration(r.durationSec)}</td></tr>`;
  const top3 = rows.slice(0, 3);
  const podiumOrder = [top3[1], top3[0], top3[2]].filter(Boolean);
  const podium = podiumOrder.map(r => `<div class="sh-podium-item rank-${r.rank}${board.me && r.rank === board.me.rank ? ' me' : ''}">
      ${r.rank === 1 ? '<span class="sh-crown" aria-hidden="true">👑</span>' : ''}
      <span class="sh-podium-circle">${r.photo ? `<img src="${r.photo}" alt="">` : `<span class="sh-podium-initial">${esc(String(r.name || '?').trim().charAt(0) || '?')}</span>`}<span class="sh-podium-medal">${medal(r.rank)}</span></span>
      <b>${esc(r.name)}${board.me && r.rank === board.me.rank ? ' (তুমি)' : ''}</b>
      <small class="sh-podium-points">${r.rank === 1 ? '🏆 ' : ''}${bn(r.score)}/${bn(r.total)}</small>
      <span class="sh-pedestal"><span>${bn(r.rank)}</span></span></div>`).join('');
  const ownOutside = board.me && !rows.some(r => r.rank === board.me.rank);
  return `<div class="daily-board">
    <div class="sh-board-head"><h3>🏆 আজকের লাইভ পরীক্ষার লিডারবোর্ড</h3><span>${bn(board.participants || 0)} জন দিয়েছে</span></div>
    ${rows.length ? `<div class="sh-podium">${podium}</div>
      <div class="adm-table-wrap"><table class="lb-table"><tr><th>র‍্যাংক</th><th>শিক্ষার্থী</th><th>নম্বর</th><th>সময়</th></tr>
      ${rows.map(row).join('')}${ownOutside ? row(board.me) : ''}</table></div>`
      : '<p>এখনো কেউ আজকের লাইভ পরীক্ষা জমা দেয়নি। প্রথম হয়ে লিডারবোর্ডে ওঠো! 🎯</p>'}
    ${board.me ? `<p class="ok">তোমার র‍্যাংক: <b>${bn(board.me.rank)}</b> • নম্বর: <b>${bn(board.me.score)}/${bn(board.me.total)}</b></p>` : ''}
  </div>`;
}
function dailyLiveCardHTML(live) {
  if (!live) return '';
  const accessNote = live.premiumOnly
    ? (live.premium ? '👑 Premium শিক্ষার্থীদের জন্য' : '👑 শুধু Premium শিক্ষার্থীদের জন্য')
    : 'সব শিক্ষার্থীর জন্য খোলা';
  let inner = '';
  if (!live.enabled || live.phase === 'disabled') {
    inner = `<p class="daily-live-sub">আজকের লাইভ পরীক্ষা বন্ধ আছে।</p>`;
  } else if (live.submitted) {
    inner = `<p class="daily-live-sub">✅ আজকের লাইভ পরীক্ষা দেওয়া হয়েছে — তোমার নম্বর <b>${bn(live.myResult.score)}/${bn(live.myResult.total)}</b></p>
      ${dailyLeaderboardHTML(live.leaderboard)}
      <p class="daily-live-sub">রাত ৯টা পর্যন্ত অন্যরা যোগ দিতে পারবে; দেরিতে শুরু করা শিক্ষার্থীরা শেষ করলেই লিডারবোর্ডে উঠবে — সবার শেষে চূড়ান্ত লিডারবোর্ড।</p>
      <p class="daily-live-sub">পরের লাইভ পরীক্ষা আগামীকাল রাত ৮টায় — বাকি <b data-live-countdown="${live.tomorrowStartsAt}">…</b></p>`;
  } else if (live.phase === 'before') {
    inner = `<p class="daily-live-sub">আজ রাত ৮টায় শুরু হবে, রাত ৯টা পর্যন্ত যোগ দেওয়া যাবে — শুরু হতে বাকি <b class="daily-live-count" data-live-countdown="${live.startsAt}">…</b></p>
      <p class="daily-live-sub">${bn(live.questions)} প্রশ্ন • ${bn(live.durationMin)} মিনিট • ${accessNote} • ফ্রি পরীক্ষা থেকে কাটবে না</p>`;
  } else if (live.phase === 'open') {
    inner = `<p class="daily-live-sub">🔴 এখন চলছে! রাত ৯টা পর্যন্ত যোগ দেওয়া যাবে — যোগ দেওয়ার বাকি <b class="daily-live-count" data-live-countdown="${live.joinEndsAt}">…</b></p>
      <p class="daily-live-sub">${bn(live.questions)} প্রশ্ন • ${bn(live.durationMin)} মিনিট • ${accessNote} • একজন একবারই দিতে পারবে</p>
      ${live.premiumOnly && !live.premium
        ? `<button class="premium-btn big" id="dailyLivePremium">👑 Premium নিয়ে লাইভ পরীক্ষা দাও</button>`
        : `<button class="daily-live-join" id="dailyLiveJoin">🔴 লাইভ পরীক্ষায় যোগ দাও</button>`}
      <div id="dailyLiveMsg"></div>`;
  } else {
    inner = `<p class="daily-live-sub">আজকের লাইভ পরীক্ষায় যোগ দেওয়ার সময় (রাত ৮টা–৯টা) শেষ। দেরিতে শুরু করা শিক্ষার্থীরা শেষ করলেই লিডারবোর্ডে উঠবে — সবার শেষে চূড়ান্ত লিডারবোর্ড। পরেরটা আগামীকাল রাত ৮টায় — বাকি <b data-live-countdown="${live.tomorrowStartsAt}">…</b></p>
      ${dailyLeaderboardHTML(live.leaderboard)}`;
  }
  return `<section class="sh-card daily-live home-anim" style="--d:.1s">
    <div class="daily-live-head"><h3>🔴 প্রতিদিন রাত ৮টা–৯টা লাইভ পরীক্ষা</h3><span>${accessNote}</span></div>
    ${inner}</section>`;
}
function bindDailyLive() {
  if (dailyLiveTimer) { clearInterval(dailyLiveTimer); dailyLiveTimer = null; }
  const tick = () => {
    const els = document.querySelectorAll('[data-live-countdown]');
    if (!els.length) { if (dailyLiveTimer) clearInterval(dailyLiveTimer); dailyLiveTimer = null; return; }
    els.forEach(el => {
      const left = new Date(el.dataset.liveCountdown).getTime() - Date.now();
      el.textContent = fmtCountdown(left);
      if (left <= 0 && el.closest('.daily-live')) { clearInterval(dailyLiveTimer); dailyLiveTimer = null; viewHome(); }
    });
  };
  tick();
  dailyLiveTimer = setInterval(tick, 1000);
  const join = $('#dailyLiveJoin');
  if (join) join.onclick = () => withLoading(async () => {
    try {
      const d = await api('/api/live/start', { body: {} });
      if (d.student) { me = d.student; localStorage.setItem('jf_student', JSON.stringify(me)); }
      runExam(d, d.durationSec || 25 * 60, 0, { live: true });
    } catch (e) {
      msg('#dailyLiveMsg', e.message);
      if (e.code === 'PREMIUM_ONLY') viewSignup();
      else if (e.code === 'LIVE_ALREADY_DONE' || e.code === 'LIVE_CLOSED') viewHome();
    }
  }, join);
  const prem = $('#dailyLivePremium');
  if (prem) prem.onclick = viewSignup;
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
  if (adminView) {
    return `<div class="card lb-card"><h3>🏆 সাপ্তাহিক লিডারবোর্ড</h3>
    <p class="muted">এই সপ্তাহ (${range}) • পয়েন্ট = সঠিক উত্তরের মোট নম্বর</p>
    ${rows.length ? `<div class="adm-table-wrap"><table class="lb-table"><tr><th>র‍্যাংক</th><th>শিক্ষার্থী</th><th>পয়েন্ট</th><th>পরীক্ষা</th><th>গড়</th></tr>
      ${rows.map(row).join('')}${ownOutside ? row(board.me) : ''}</table></div>`
      : '<p>এই সপ্তাহে এখনো কেউ পরীক্ষা দেয়নি। প্রথম পরীক্ষা দিয়ে লিডারবোর্ডে ওঠো! 🎯</p>'}
    ${!adminView && board.me ? `<p class="ok">তোমার র‍্যাংক: <b>${bn(board.me.rank)}</b> • পয়েন্ট: <b>${bn(board.me.points)}</b></p>` : ''}</div>`;
  }
  // Student home (sample-2): podium circles ২–১–৩, full list expandable.
  const top3 = rows.slice(0, 3);
  const podiumOrder = [top3[1], top3[0], top3[2]].filter(Boolean);
  const podium = podiumOrder.map(r => `<div class="sh-podium-item rank-${r.rank}${board.me && r.rank === board.me.rank ? ' me' : ''}">
      ${r.rank === 1 ? '<span class="sh-crown" aria-hidden="true">👑</span>' : ''}
      <span class="sh-podium-circle">${r.photo ? `<img src="${r.photo}" alt="">` : `<span class="sh-podium-initial">${esc(String(r.name || '?').trim().charAt(0) || '?')}</span>`}<span class="sh-podium-medal">${medal(r.rank)}</span></span>
      <b>${esc(r.name)}${board.me && r.rank === board.me.rank ? ' (তুমি)' : ''}</b>
      <small class="sh-podium-points">${r.rank === 1 ? '🏆 ' : ''}${bn(r.points)} পয়েন্ট</small>
      <span class="sh-pedestal"><span>${bn(r.rank)}</span></span></div>`).join('');
  return `<section class="sh-card sh-board home-anim" style="--d:.4s">
    <div class="sh-board-head"><h3>🏆 সাপ্তাহিক লিডারবোর্ড</h3><span>এই সপ্তাহ</span></div>
    <p class="muted sh-board-range">${range} • পয়েন্ট = সঠিক উত্তরের মোট নম্বর</p>
    ${rows.length ? `<div class="sh-podium">${podium}</div>
      <details class="sh-board-details"><summary>সবার র‍্যাংক দেখো</summary>
      <div class="adm-table-wrap"><table class="lb-table"><tr><th>র‍্যাংক</th><th>শিক্ষার্থী</th><th>পয়েন্ট</th><th>পরীক্ষা</th><th>গড়</th></tr>
      ${rows.map(row).join('')}${ownOutside ? row(board.me) : ''}</table></div></details>`
      : '<p>এই সপ্তাহে এখনো কেউ পরীক্ষা দেয়নি। প্রথম পরীক্ষা দিয়ে লিডারবোর্ডে ওঠো! 🎯</p>'}
    ${board.me ? `<p class="ok">তোমার র‍্যাংক: <b>${bn(board.me.rank)}</b> • পয়েন্ট: <b>${bn(board.me.points)}</b></p>` : ''}</section>`;
}

// ---------- exam (5 per page, single submit) ----------
function runExam(exam, seconds, negative, opts = {}) {
  const answers = new Array(exam.questions.length).fill(-1);
  let page = 0; const per = 5, pages = Math.ceil(exam.questions.length / per);
  let left = seconds, timerInt = null;
  enterScreen('exam', () => render(), { fallback: () => viewHome(), onBack: async () => {
    if (page > 0) { page--; render(); window.scrollTo(0, 0); return true; }
    if (!confirm('পরীক্ষা ছেড়ে হোমে ফিরবে? উত্তর জমা হবে না।')) return true;
    clearInterval(timerInt);
    navStack.length = 0;
    await viewHome();
    return true;
  } });
  function render() {
    const start = page * per, qs = exam.questions.slice(start, start + per);
    app.innerHTML = `${backBarHTML()}${header()}<div class="card"><h3>${esc(exam.title)}</h3>
      <p class="muted">পৃষ্ঠা ${bn(page + 1)}/${bn(pages)} ${seconds ? `• বাকি সময়: <b id="t">${bn(Math.floor(left/60))}:${bn(String(left%60).padStart(2,'0'))}</b>` : ''}</p>
      ${qs.map((q, i) => `<div style="margin:16px 0"><b>${bn(start + i + 1)}. ${esc(q.q)}</b>${q.src ? `<div class="muted" style="font-size:12.5px">📌 ${esc(q.src)}</div>` : ''}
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
    try { d = await withLoading(() => opts.live
      ? api('/api/live/submit', { body: { examId: exam.examId, answers } })
      : api('/api/exams/submit', { body: { examId: exam.examId, setId: exam.setId, answers, negative } }), $('#submit')); }
    catch (e) { submitting = false; alert(e.message); return; }
    if (d.student) { me = d.student; localStorage.setItem('jf_student', JSON.stringify(me)); }
    const renderResult = () => {
    enterScreen('result', renderResult, { replace: true, fallback: () => viewHome() });
    app.innerHTML = `${backBarHTML()}${header()}<div class="card center"><h3>${esc(d.result.title)}</h3>
      <div class="big">${bn(d.result.score)} / ${bn(d.result.total)}</div>
      <p>সঠিক ${bn(d.result.correct)} • ভুল ${bn(d.result.wrong)}</p>
      ${opts.live ? `<p>আজকের লাইভ পরীক্ষা শেষ ✅ পরেরটা আগামীকাল রাত ৮টায়।</p>` : ''}
      ${!opts.live && me && !me.premium ? `<p><b>ফ্রি পরীক্ষা বাকি: ${bn(me.freeRemaining ?? 0)}টি</b></p>
        ${(me.freeRemaining ?? 0) <= 0 ? `<button class="premium-btn big" id="premiumResult">👑 Premium Membership মাত্র ${bn(cfg.price)} টাকায় ${bn(cfg.days)} দিনের জন্য</button>` : ''}` : ''}</div>
      ${opts.live && d.leaderboard ? `<div class="card">${dailyLeaderboardHTML(d.leaderboard)}</div>` : ''}
      <div class="card"><h3>প্রশ্নভিত্তিক বিশ্লেষণ</h3>
      ${d.analysis.map((a, i) => `<div style="margin:14px 0"><b>${bn(i+1)}. ${esc(a.q)}</b> ${a.ok ? '✅' : '❌'}
        ${a.o.map((o, j) => `<button class="opt ${j === a.answer ? 'right' : (j === a.given ? 'wrong' : '')}" disabled>${'কখগঘ'[j]}. ${esc(o)}</button>`).join('')}
        ${a.src ? `<p class="muted" style="font-size:12.5px">📌 ${esc(a.src)}</p>` : ''}${a.explanation ? `<p class="muted">ব্যাখ্যা: ${esc(a.explanation)}</p>` : ''}</div>`).join('')}
      <button id="home">হোমে ফিরো</button></div>`;
    $('#home').onclick = e => withLoading(() => viewHome(), e.currentTarget);
    if ($('#premiumResult')) $('#premiumResult').onclick = viewSignup;
    };
    renderResult();
  }
  render();
  if (seconds) timerInt = setInterval(() => { left--; const t = $('#t');
    if (t) t.textContent = `${bn(Math.floor(left/60))}:${bn(String(left%60).padStart(2,'0'))}`;
    if (left <= 0) submit(); }, 1000);
}

// ---------- past-years questions (বিগত সালের প্রশ্ন) ----------
async function viewPast() {
  const meta = await api('/api/pastq/meta');
  enterScreen('pastq', () => viewPast(), { fallback: () => viewHome() });
  let cat = 'all', subj = 'all', count = 10;
  const catBtns = [{key:'all',label:'সব চাকরি',count:meta.total}, ...meta.cats];
  function subjects() {
    if (cat === 'all') return [...new Set(meta.cats.flatMap(c => c.subjects))];
    const c = meta.cats.find(x => x.key === cat); return c ? c.subjects : [];
  }
  function render() {
    app.innerHTML = `${backBarHTML()}${header()}<div class="card">
      <h3>📚 বিগত সালের প্রশ্ন <span class="muted">(${bn(meta.total)}টি)</span></h3>
      <p class="muted">বিগত সালের চাকরির পরীক্ষার ধাঁচের প্রশ্ন, উত্তর ও ব্যাখ্যাসহ।
      ${meta.premium ? '👑 Premium: আনলিমিটেড অনুশীলন ও উত্তর দেখা।'
        : 'ফ্রি অ্যাকাউন্টে ১টি নমুনা অনুশীলন (১০ প্রশ্ন) ও ১০টি উত্তরসহ দেখা যাবে। সব পেতে Premium নাও।'}</p>
      <label>পরীক্ষার ধরন</label>
      <div class="count-row" style="flex-wrap:wrap">${catBtns.map(c =>
        `<button class="count-btn ${cat===c.key?'sel':''}" data-cat="${c.key}">${esc(c.label)} (${bn(c.count)})</button>`).join('')}</div>
      <label>বিষয়</label>
      <div class="count-row" style="flex-wrap:wrap"><button class="count-btn ${subj==='all'?'sel':''}" data-subj="all">সব বিষয়</button>
      ${subjects().map(x => `<button class="count-btn ${subj===x?'sel':''}" data-subj="${esc(x)}">${esc(x)}</button>`).join('')}</div>
      <label>প্রশ্ন সংখ্যা</label>
      <div class="count-row">${[10,15,25,50].map(n =>
        `<button class="count-btn ${count===n?'sel':''}" data-n="${n}">${bn(n)}টি</button>`).join('')}</div>
      <button id="pastStart">✍️ অনুশীলন শুরু করো</button>
      <button class="ghost" id="pastBrowse">👀 উত্তরসহ প্রশ্ন দেখো</button>
      <div id="m"></div><div id="pastList"></div>
      <button class="ghost" id="back">← হোম</button></div>`;
    document.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { cat = b.dataset.cat; subj = 'all'; render(); });
    document.querySelectorAll('[data-subj]').forEach(b => b.onclick = () => { subj = b.dataset.subj; render(); });
    document.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { count = +b.dataset.n; render(); });
    $('#back').onclick = () => goBack();
    $('#pastStart').onclick = e => withLoading(async () => {
      try { const d = await api('/api/pastq/start', { body: { cat, subj, count } });
        runExam(d, 0, 0);
      } catch (err) { msg('#m', err.message);
        if (err.code === 'PREMIUM_ONLY') { $('#pastList').innerHTML =
          `<button class="premium-btn big" id="pastPremium">👑 Premium Membership মাত্র ${bn(cfg.price)} টাকায় ${bn(cfg.days)} দিন</button>`;
          $('#pastPremium').onclick = viewSignup; } }
    }, e.currentTarget);
    $('#pastBrowse').onclick = e => browse(0, e.currentTarget);
  }
  async function browse(page, btn) {
    await withLoading(async () => {
      try {
        const d = await api(`/api/pastq/browse?cat=${encodeURIComponent(cat)}&subj=${encodeURIComponent(subj)}&page=${page}`);
        const pages = Math.max(1, Math.ceil(d.total / d.per));
        $('#pastList').innerHTML = `<h4>উত্তরসহ প্রশ্ন (${bn(d.total)}টি)${d.premium ? '' : ' — ফ্রি নমুনা'}</h4>` +
          d.items.map((q, i) => `<div style="margin:14px 0"><b>${bn(page*d.per+i+1)}. ${esc(q.q)}</b>
            ${q.src ? `<div class="muted" style="font-size:12.5px">📌 ${esc(q.src)} • ${esc(q.subj)}</div>` : ''}
            ${q.o.map((o, j) => `<button class="opt ${j===q.a?'right':''}" disabled>${'কখগঘ'[j]}. ${esc(o)}${j===q.a?' ✅':''}</button>`).join('')}
            ${q.e ? `<p class="muted">ব্যাখ্যা: ${esc(q.e)}</p>` : ''}</div>`).join('') +
          `<div class="row">${page>0?'<button class="ghost" id="bpPrev">← আগের</button>':'<span></span>'}
           <span class="muted">${bn(page+1)}/${bn(pages)}</span>
           ${page<pages-1?'<button id="bpNext">পরের →</button>':'<span></span>'}</div>` +
          (d.premium ? '' : `<button class="premium-btn big" id="pastPremium2">👑 সব প্রশ্ন পেতে Premium নাও</button>`);
        if ($('#bpPrev')) $('#bpPrev').onclick = e2 => browse(page-1, e2.currentTarget);
        if ($('#bpNext')) $('#bpNext').onclick = e2 => browse(page+1, e2.currentTarget);
        if ($('#pastPremium2')) $('#pastPremium2').onclick = viewSignup;
        $('#pastList').scrollIntoView({ behavior:'smooth' });
      } catch (err) { msg('#m', err.message); }
    }, btn);
  }
  render();
}

// ---------- admin ----------
// Eye toggle for password/PIN fields (see exactly what was typed/autofilled).
function bindEye(btnId, inputId) {
  const b = document.getElementById(btnId), f = document.getElementById(inputId);
  if (b && f) b.onclick = () => { f.type = f.type === 'password' ? 'text' : 'password'; f.focus(); };
}
// Distinct Bengali message per server error code, so a wrong number format,
// a non-admin number, a wrong password and a missing admin account never
// look like the same failure.
const ADMIN_ERR = {
  INVALID_PHONE: 'মোবাইল নম্বরটা ঠিক ফরম্যাটে দাও (01 দিয়ে শুরু ১১ সংখ্যা)।',
  NOT_ADMIN_NUMBER: 'এই নম্বরটা অ্যাডমিন নম্বর নয়। অ্যাডমিনের নিজের নম্বরটা দাও।',
  WRONG_PASSWORD: 'অ্যাডমিন পাসওয়ার্ড ভুল হয়েছে। ছাত্র PIN নয়, অ্যাডমিন পাসওয়ার্ড দাও। ভুলে গেলে নিচে "পাসওয়ার্ড ভুলে গেছো?" চাপো।',
  ADMIN_NOT_SETUP: 'এখনো অ্যাডমিন অ্যাকাউন্ট খোলা হয়নি। আগে অ্যাডমিন অ্যাকাউন্ট খুলো।',
  WRONG_SETUP_KEY: 'সেটআপ কী ভুল হয়েছে। নিজের বানানো সেটআপ শব্দটা ঠিক করে দাও।',
  PASSWORD_TOO_SHORT: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।',
  PASSWORD_MISMATCH: 'দুইবার পাসওয়ার্ড এক হয়নি। দুই জায়গায় একই পাসওয়ার্ড দাও।',
  PASSWORD_REQUIRED: 'অ্যাডমিন পাসওয়ার্ড দাও।',
};
const adminErrMsg = err => ADMIN_ERR[err && err.code] || (err && err.message) || 'সমস্যা হয়েছে';
function viewAdminLogin(loginMsg, okMsg) { if (aToken && !loginMsg && !okMsg) { viewAdmin(); return; } enterScreen('admin-login', () => viewAdminLogin(), { fallback: () => viewLogin() }); document.body.classList.remove('admin-mode'); document.body.classList.remove('login-mode');
  const setup = !cfg.adminSetup;
  // Distinct id/name + autocomplete="new-password": the browser must never
  // autofill the student PIN into the admin password field (or vice versa).
  app.innerHTML = `${backBarHTML()}${hero()}<div class="card"><h2 class="center">🔐 অ্যাডমিন ${setup ? 'অ্যাকাউন্ট খুলো' : 'লগইন'}</h2>
    ${setup ? '<p class="muted center">প্রথমবার: নিজের নম্বর ও পাসওয়ার্ড বানিয়ে নাও। পাসওয়ার্ড মনে রেখো।</p>' : ''}
    <label for="adminPhone">অ্যাডমিন মোবাইল নম্বর</label>
    <input id="adminPhone" name="username" type="tel" inputmode="numeric" autocomplete="username" value="${cfg.payNumber}">
    <label for="adminPassword">অ্যাডমিন পাসওয়ার্ড (ছাত্র PIN নয়)</label>
    <div class="pin-wrap"><input id="adminPassword" name="password" type="password" autocomplete="${setup ? 'new-password' : 'current-password'}" value="">
    <button type="button" class="pin-eye" id="adminPwEye" aria-label="পাসওয়ার্ড দেখো/লুকাও">👁</button></div>
    ${setup ? `<label for="adminPassword2">পাসওয়ার্ড আবার লিখো</label>
    <div class="pin-wrap"><input id="adminPassword2" name="admin-password-confirm" type="password" autocomplete="new-password" value="">
    <button type="button" class="pin-eye" id="adminPw2Eye" aria-label="পাসওয়ার্ড দেখো/লুকাও">👁</button></div>
    <label for="adminSetupKey">সেটআপ কী (নিজের বানানো সেটআপ শব্দ)</label>
    <input id="adminSetupKey" name="admin-setup-key" type="password" autocomplete="off" value="">` : ''}
    ${rememberBoxHTML('adminRemember', 'jf_admin_remember')}
    <button id="go">${setup ? 'অ্যাডমিন অ্যাকাউন্ট খুলো' : 'অ্যাডমিন লগইন'}</button><div id="m"></div>
    ${setup ? '' : '<button class="link-btn" id="forgotPw">পাসওয়ার্ড ভুলে গেছো?</button>'}
    <button class="ghost" id="back">← ফিরে যাও</button></div>`;
  // Clear secret fields on open, whatever the browser tried to autofill.
  if (setup) { $('#adminPassword').value = ''; $('#adminPassword2').value = ''; $('#adminSetupKey').value = ''; }
  bindEye('adminPwEye', 'adminPassword');
  if (setup) bindEye('adminPw2Eye', 'adminPassword2');
  if (okMsg) msg('#m', okMsg, true);
  else if (loginMsg) msg('#m', loginMsg);
  $('#back').onclick = () => goBack();
  if ($('#forgotPw')) $('#forgotPw').onclick = () => viewAdminRecovery();
  const submit = e => withLoading(async () => {
    const phone = normPhone($('#adminPhone').value);
    if (!/^01[3-9]\d{8}$/.test(phone)) { msg('#m', ADMIN_ERR.INVALID_PHONE); return; }
    if (!$('#adminPassword').value) { msg('#m', ADMIN_ERR.PASSWORD_REQUIRED); return; }
    try {
      if (setup && $('#adminPassword').value !== $('#adminPassword2').value) throw new Error(ADMIN_ERR.PASSWORD_MISMATCH);
      const remember = rememberChecked('adminRemember');
      const d = await api(setup ? '/api/admin/setup' : '/api/admin/login',
        { body: { phone, password: $('#adminPassword').value, remember, setupKey: setup ? $('#adminSetupKey').value : undefined } }, true);
      saveAdminToken(d.token, remember); cfg.adminSetup = true; await viewAdmin();
    } catch (err) {
      if (err && err.code === 'ADMIN_NOT_SETUP') { cfg.adminSetup = false; viewAdminLogin(ADMIN_ERR.ADMIN_NOT_SETUP); return; }
      msg('#m', adminErrMsg(err));
    }
  }, e && e.currentTarget);
  $('#go').onclick = submit;
  $('#adminPhone').addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
  $('#adminPassword').addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
}
// Admin password recovery: admin number + setup key (the word Ajijul chose
// at setup; checked only on the server) + new password twice.
function viewAdminRecovery() { enterScreen('admin-recovery', viewAdminRecovery, { fallback: () => viewAdminLogin() }); document.body.classList.remove('admin-mode'); document.body.classList.remove('login-mode');
  app.innerHTML = `${backBarHTML()}${hero()}<div class="card"><h2 class="center">🔑 অ্যাডমিন পাসওয়ার্ড রিসেট</h2>
    <p class="muted center">অ্যাডমিন নম্বর, নিজের বানানো সেটআপ শব্দ (সেটআপ কী) আর নতুন পাসওয়ার্ড দাও। শিক্ষার্থী, পেমেন্ট ও পরীক্ষার সব তথ্য আগের মতোই থাকবে।</p>
    <label for="recoveryPhone">অ্যাডমিন মোবাইল নম্বর</label>
    <input id="recoveryPhone" name="admin-recovery-phone" type="tel" inputmode="numeric" autocomplete="tel" value="${cfg.payNumber}">
    <label for="recoverySetupKey">সেটআপ কী (নিজের বানানো সেটআপ শব্দ)</label>
    <div class="pin-wrap"><input id="recoverySetupKey" name="admin-recovery-setup-key" type="password" autocomplete="off" value="">
    <button type="button" class="pin-eye" id="recoveryKeyEye" aria-label="সেটআপ কী দেখো/লুকাও">👁</button></div>
    <label for="recoveryNewPassword">নতুন অ্যাডমিন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)</label>
    <div class="pin-wrap"><input id="recoveryNewPassword" name="admin-new-password" type="password" autocomplete="new-password" value="">
    <button type="button" class="pin-eye" id="recoveryPwEye" aria-label="পাসওয়ার্ড দেখো/লুকাও">👁</button></div>
    <label for="recoveryConfirmPassword">নতুন পাসওয়ার্ড আবার লিখো</label>
    <div class="pin-wrap"><input id="recoveryConfirmPassword" name="admin-new-password-confirm" type="password" autocomplete="new-password" value="">
    <button type="button" class="pin-eye" id="recoveryPw2Eye" aria-label="পাসওয়ার্ড দেখো/লুকাও">👁</button></div>
    <button id="recoverGo">পাসওয়ার্ড রিসেট করো</button><div id="m"></div>
    <button class="ghost" id="back">← অ্যাডমিন লগইনে ফিরে যাও</button></div>`;
  $('#recoverySetupKey').value = ''; $('#recoveryNewPassword').value = ''; $('#recoveryConfirmPassword').value = '';
  bindEye('recoveryKeyEye', 'recoverySetupKey');
  bindEye('recoveryPwEye', 'recoveryNewPassword');
  bindEye('recoveryPw2Eye', 'recoveryConfirmPassword');
  $('#back').onclick = () => goBack();
  $('#recoverGo').onclick = e => withLoading(async () => {
    const phone = normPhone($('#recoveryPhone').value);
    if (!/^01[3-9]\d{8}$/.test(phone)) { msg('#m', ADMIN_ERR.INVALID_PHONE); return; }
    if (!$('#recoverySetupKey').value) { msg('#m', 'সেটআপ কী দাও — নিজের বানানো সেটআপ শব্দটা।'); return; }
    if ($('#recoveryNewPassword').value.length < 6) { msg('#m', ADMIN_ERR.PASSWORD_TOO_SHORT); return; }
    if ($('#recoveryNewPassword').value !== $('#recoveryConfirmPassword').value) { msg('#m', ADMIN_ERR.PASSWORD_MISMATCH); return; }
    try {
      const d = await api('/api/admin/recover', { body: { phone,
        setupKey: $('#recoverySetupKey').value,
        newPassword: $('#recoveryNewPassword').value,
        confirmPassword: $('#recoveryConfirmPassword').value } }, true);
      clearAdminToken(); // old sessions invalidated
      viewAdminLogin(null, d.message || 'অ্যাডমিন পাসওয়ার্ড রিসেট হয়েছে ✅ এখন নতুন পাসওয়ার্ড দিয়ে অ্যাডমিন লগইন করো।');
    } catch (err) {
      if (err && err.code === 'ADMIN_NOT_SETUP') { cfg.adminSetup = false; viewAdminLogin(ADMIN_ERR.ADMIN_NOT_SETUP); return; }
      msg('#m', adminErrMsg(err));
    }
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
// Student PIN reset modal (admin panel): set a new 4–6 digit PIN twice.
// Only the PIN changes; status/expiry/payments/results are preserved and
// the student's old sessions are invalidated by the server.
function openPinResetModal(studentId, name, phone) {
  closePinResetModal();
  const overlay = document.createElement('div');
  overlay.id = 'pinResetModal';
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" aria-label="PIN রিসেট">
    <h3>🔑 PIN রিসেট</h3>
    <p><b>${esc(name)}</b><br>${esc(phone)}</p>
    <p class="muted">নতুন PIN বসালে আগের PIN আর চলবে না। শিক্ষার্থীকে নতুন PINটা জানিয়ে দিও। মেয়াদ, পেমেন্ট ও ফলাফল আগের মতোই থাকবে।</p>
    <label for="resetPinNew">নতুন PIN (৪–৬ সংখ্যা)</label>
    <div class="pin-wrap"><input id="resetPinNew" name="student-new-pin" type="password" inputmode="numeric" autocomplete="off" value="">
    <button type="button" class="pin-eye" id="resetPinEye" aria-label="PIN দেখো/লুকাও">👁</button></div>
    <label for="resetPinConfirm">নতুন PIN আবার লিখো</label>
    <div class="pin-wrap"><input id="resetPinConfirm" name="student-new-pin-confirm" type="password" inputmode="numeric" autocomplete="off" value="">
    <button type="button" class="pin-eye" id="resetPin2Eye" aria-label="PIN দেখো/লুকাও">👁</button></div>
    <button id="resetPinSave">PIN রিসেট করো</button><div id="resetPinMsg"></div>
    <button class="ghost" id="resetPinCancel">বাতিল</button></div>`;
  document.body.appendChild(overlay);
  $('#resetPinNew').value = ''; $('#resetPinConfirm').value = '';
  bindEye('resetPinEye', 'resetPinNew');
  bindEye('resetPin2Eye', 'resetPinConfirm');
  $('#resetPinCancel').onclick = closePinResetModal;
  overlay.addEventListener('click', e => { if (e.target === overlay) closePinResetModal(); });
  $('#resetPinNew').focus();
  $('#resetPinSave').onclick = e => withLoading(async () => {
    const pin = normPin($('#resetPinNew').value), confirm = normPin($('#resetPinConfirm').value);
    if (!/^\d{4,6}$/.test(pin)) { msg('#resetPinMsg', 'নতুন PIN ৪–৬ সংখ্যার হতে হবে।'); return; }
    if (pin !== confirm) { msg('#resetPinMsg', 'দুইবার PIN এক হয়নি। দুই জায়গায় একই PIN দাও।'); return; }
    try {
      const d = await api('/api/admin/students/' + encodeURIComponent(studentId) + '/reset-pin',
        { body: { pin, confirmPin: confirm } }, true);
      closePinResetModal();
      alert((d.message || 'PIN রিসেট হয়েছে ✅') + '\nশিক্ষার্থী: ' + name + ' (' + phone + ')');
      await viewAdmin();
    } catch (err) { msg('#resetPinMsg', err.message); }
  }, e.currentTarget);
}
function closePinResetModal() {
  const el = document.getElementById('pinResetModal');
  if (el) el.remove();
}
async function viewAdmin() {
  try { adminData = await api('/api/admin/dashboard', {}, true); }
  catch (e) { if (e && (e.status === 401 || e.status === 403)) clearAdminToken(); return viewAdminLogin(); }
  document.body.classList.remove('login-mode');
  document.body.classList.add('admin-mode');
  const tabNow = adminTab;
  enterScreen('admin-' + tabNow, () => { adminTab = tabNow; return viewAdmin(); },
    tabNow === 'dashboard' ? { root: true } : { fallback: () => { adminTab = 'dashboard'; return viewAdmin(); } });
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
    <p class="muted">শিক্ষার্থী PIN দিয়ে ঢুকতে না পারলে তার নামের পাশে <b>PIN রিসেট</b> চেপে নতুন PIN বসিয়ে দাও, তারপর শিক্ষার্থীকে নতুন PINটা জানিয়ে দাও। মেয়াদ, পেমেন্ট ও ফলাফল আগের মতোই থাকবে।</p>
    <input id="search" placeholder="নাম/নম্বর দিয়ে খোঁজো"><div class="adm-table-wrap"><table id="st"><tr><th>নাম</th><th>নম্বর</th><th>প্ল্যান</th><th>অবস্থা</th><th>ফ্রি পরীক্ষা</th><th>মেয়াদ</th><th></th></tr>
    ${adminData.students.map(s => `<tr data-s="${esc(s.name)} ${esc(s.phone)}"><td>${esc(s.name)}</td><td>${esc(s.phone)}</td>
      <td><span class="badge ${s.premium ? 'active' : 'pending'}">${s.premium ? '👑 Premium' : '🆓 Free'}</span></td>
      <td><span class="badge ${s.status}">${{active:'সক্রিয়',free:'ফ্রি',pending:'পেন্ডিং',rejected:'বাতিল',expired:'মেয়াদ শেষ'}[s.status] || esc(s.status)}</span>${s.blocked ? ' <span class="badge blocked">🚫 ব্লক</span>' : ''}</td>
      <td>${bn(s.freeUsed || 0)}/${bn(s.freeLimit || 3)}টি ব্যবহৃত${s.premium ? '' : `<br><span class="muted">বাকি ${bn(s.freeRemaining ?? 0)}টি</span>`}</td>
      <td>${s.expiry ? new Date(s.expiry).toLocaleDateString('bn-BD') : '—'}</td>
      <td><button class="small" data-reset-pin="${s.id}" data-student-name="${esc(s.name)}" data-student-phone="${esc(s.phone)}">PIN রিসেট</button> ${s.blocked ? `<button class="small" data-unblock="${s.id}" data-student-name="${esc(s.name)}">✅ আনব্লক</button>` : `<button class="small red" data-block="${s.id}" data-student-name="${esc(s.name)}">🚫 ব্লক</button>`}</td></tr>`).join('') || '<tr><td colspan="7">এখনো কোনো শিক্ষার্থী নেই</td></tr>'}</table></div></section>`;
  } else if (adminTab === 'exams') {
    const dl = adminData.dailyLive || { enabled: true, premiumOnly: false, participants: [] };
    body = `<section class="adm-panel"><h3 class="adm-panel-head">🔴 প্রতিদিন রাত ৮টা–৯টা লাইভ পরীক্ষা</h3>
    <p class="muted">প্রতিদিন রাত ৮টায় (যোগ দেওয়া ৮:০০–৮:২৫), ২৫ প্রশ্ন, ২৫ মিনিট, সবার একই প্রশ্ন, একজন একবারই। ফ্রি পরীক্ষা থেকে কাটে না।</p>
    <label class="remember-row"><input type="checkbox" id="dailyLiveEnabled" ${dl.enabled ? 'checked' : ''}> <span>লাইভ পরীক্ষা চালু আছে</span></label>
    <label class="remember-row"><input type="checkbox" id="dailyLivePremiumOnly" ${dl.premiumOnly ? 'checked' : ''}> <span>শুধু Premium শিক্ষার্থীরা দিতে পারবে (টিক না দিলে সবার জন্য খোলা)</span></label>
    <button id="dailyLiveSave">সেটিংস সেভ করো</button><div id="dailyLiveAdminMsg"></div>
    <h4 class="adm-subhead">আজকের অংশগ্রহণকারী (${bn((dl.participants || []).length)} জন)</h4>
    ${(dl.participants || []).length ? `<div class="adm-table-wrap"><table><tr><th>র‍্যাংক</th><th>শিক্ষার্থী</th><th>নম্বর</th><th>নম্বর (মোবাইল)</th><th>সময়</th></tr>
      ${dl.participants.map(r => `<tr><td>${bn(r.rank)}</td><td><b>${esc(r.name)}</b></td><td>${bn(r.score)}/${bn(r.total)}</td><td>${esc(r.phone || '')}</td><td>${fmtDuration(r.durationSec)}</td></tr>`).join('')}</table></div>`
      : '<p class="muted">আজ এখনো কেউ জমা দেয়নি।</p>'}
    </section>
    <section class="adm-panel"><h3 class="adm-panel-head">📝 পরীক্ষা ও প্রশ্ন</h3>
    <button id="newSet">+ নতুন পরীক্ষা বানাও</button>
    ${adminData.examSets.map(e => `<p><b>${esc(e.title)}</b> (${esc(e.subject)}, ${bn(e.count)} প্রশ্ন)
      <span class="badge ${e.status === 'live' ? 'active' : ''}">${e.status === 'live' ? '🔴 লাইভ' : 'ড্রাফট'}</span>
      <button class="small ghost" data-edit="${e.id}">এডিট</button><button class="small red" data-del="${e.id}">মুছো</button></p>`).join('') || '<p>এখনো কোনো পরীক্ষা বানানো হয়নি। বিষয়ভিত্তিক পরীক্ষা (বাংলা/ইংরেজি/সাধারণ জ্ঞান/গণিত/মিশ্র) শিক্ষার্থীরা সরাসরি দিতে পারে।</p>'}
    <div id="setForm"></div></section>`;
  } else if (adminTab === 'notices') {
    const pushInfo = adminData.push || { subscribers: 0, lastSent: null };
    body = `<section class="adm-panel"><h3 class="adm-panel-head">🔔 নোটিফিকেশন পাঠাও</h3>
      <p class="muted">যেসব শিক্ষার্থী নোটিফিকেশন চালু করেছে, তাদের ফোনে সরাসরি পৌঁছাবে — অ্যাপ বন্ধ থাকলেও। এখন চালু করেছে: <b>${bn(pushInfo.subscribers)} জন</b>। প্রতিদিন সন্ধ্যায় (রাত ৮টার লাইভ পরীক্ষার আগে) স্বয়ংক্রিয় রিমাইন্ডারও যাবে।</p>
      <label for="pushTitle">শিরোনাম</label>
      <input id="pushTitle" value="🔴 আজ রাত ৮টায় লাইভ পরীক্ষা">
      <label for="pushBody">বার্তা</label>
      <textarea id="pushBody" rows="3">Job Fighter BD-তে আজ রাত ৮টা–৯টার মধ্যে যেকোনো সময় লাইভ পরীক্ষায় যোগ দাও — ২৫ প্রশ্ন, ২৫ মিনিট, সবার জন্য খোলা। তৈরি থেকো!</textarea>
      <button id="pushSend">🔔 সবাইকে নোটিফিকেশন পাঠাও</button><div id="pushAdminMsg"></div>
      ${pushInfo.lastSent ? `<p class="muted">সর্বশেষ পাঠানো: “${esc(pushInfo.lastSent.title)}” — ${bn(pushInfo.lastSent.sent)}টি সফল, ${bn(pushInfo.lastSent.failed)}টি ব্যর্থ (${new Date(pushInfo.lastSent.at).toLocaleString('bn-BD')})</p>` : ''}
      </section>
    <section class="adm-panel"><h3 class="adm-panel-head">📣 নোটিশ</h3>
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
      <label>পুরনো পাসওয়ার্ড</label><input id="oldPw" name="admin-old-password" type="password" autocomplete="off" value="">
      <label>নতুন পাসওয়ার্ড</label><input id="newPw" name="admin-new-password" type="password" autocomplete="new-password" value="">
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
        <div class="adm-pagehead">${backBarHTML()}<h2>🏠 ${menuLabel}</h2><span>📅 আজ: ${todayStr}</span></div>
        ${body}
      </main>
    </div>
    <footer class="adm-footer"><span>© 2026 Job Fighter BD. All Rights Reserved.</span>
      <span>গোপনীয়তা নীতি | শর্তাবলী | যোগাযোগ</span>
      <span>Developed with ❤️ for Job Aspirants</span></footer>
  </div>`;
  $('#out').onclick = () => { clearAdminToken(); adminTab = 'dashboard'; viewLogin(); };
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { adminTab = b.dataset.tab; withLoading(() => viewAdmin(), b); });
  document.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => { adminTab = b.dataset.goto; withLoading(() => viewAdmin(), b); });
  document.querySelectorAll('[data-approve]').forEach(b => b.onclick = () => withLoading(async () => { try { await api('/api/admin/review', { body: { paymentId: b.dataset.approve, action: 'approve' } }, true); await viewAdmin(); } catch (e) { alert(e.message); } }, b));
  document.querySelectorAll('[data-reject]').forEach(b => b.onclick = () => withLoading(async () => { try { await api('/api/admin/review', { body: { paymentId: b.dataset.reject, action: 'reject' } }, true); await viewAdmin(); } catch (e) { alert(e.message); } }, b));
  document.querySelectorAll('[data-reset-pin]').forEach(b => b.onclick = () => openPinResetModal(b.dataset.resetPin, b.dataset.studentName, b.dataset.studentPhone));
  document.querySelectorAll('[data-block]').forEach(b => b.onclick = () => { if (confirm('🚫 ' + b.dataset.studentName + '-কে ব্লক করবে?\nব্লক থাকলে সে সাইন ইন বা পরীক্ষা দিতে পারবে না। তার সব তথ্য আগের মতোই থাকবে, পরে আনব্লক করা যাবে।')) withLoading(async () => { try { const d = await api('/api/admin/students/' + encodeURIComponent(b.dataset.block) + '/block', { body: { blocked: true } }, true); alert(d.message); await viewAdmin(); } catch (e) { alert(e.message); } }, b); });
  document.querySelectorAll('[data-unblock]').forEach(b => b.onclick = () => { if (confirm('✅ ' + b.dataset.studentName + '-কে আনব্লক করবে?\nআনব্লক করলে সে আবার সাইন ইন করে পরীক্ষা দিতে পারবে।')) withLoading(async () => { try { const d = await api('/api/admin/students/' + encodeURIComponent(b.dataset.unblock) + '/block', { body: { blocked: false } }, true); alert(d.message); await viewAdmin(); } catch (e) { alert(e.message); } }, b); });
  const search = $('#search');
  if (search) search.oninput = () => document.querySelectorAll('#st tr[data-s]').forEach(r => r.style.display = r.dataset.s.includes(search.value) ? '' : 'none');
  if ($('#dailyLiveSave')) $('#dailyLiveSave').onclick = e => withLoading(async () => {
    try {
      const d = await api('/api/admin/live-settings', { body: {
        enabled: $('#dailyLiveEnabled').checked,
        premiumOnly: $('#dailyLivePremiumOnly').checked } }, true);
      adminData.dailyLive = { ...(adminData.dailyLive || {}), ...d.dailyLive };
      msg('#dailyLiveAdminMsg', 'সেভ হয়েছে ✅ ' + (d.dailyLive.enabled
        ? (d.dailyLive.premiumOnly ? 'লাইভ পরীক্ষা চালু, শুধু Premium-দের জন্য।' : 'লাইভ পরীক্ষা চালু, সবার জন্য খোলা।')
        : 'লাইভ পরীক্ষা বন্ধ করা হয়েছে।'), true);
    } catch (err) { msg('#dailyLiveAdminMsg', err.message); }
  }, e.currentTarget);
  if ($('#pushSend')) $('#pushSend').onclick = e => withLoading(async () => {
    const title = $('#pushTitle').value.trim(), bodyText = $('#pushBody').value.trim();
    if (!title || !bodyText) { msg('#pushAdminMsg', 'শিরোনাম ও বার্তা দুটোই লিখো।'); return; }
    if (!confirm('সব শিক্ষার্থীকে এই নোটিফিকেশন পাঠাবে?\n\n' + title + '\n' + bodyText)) return;
    try {
      const d = await api('/api/admin/push/send', { body: { title, body: bodyText } }, true);
      msg('#pushAdminMsg', '✅ ' + d.message + ' (মোট চালু: ' + bn(d.subscribers) + ' জন)', true);
      if (adminData.push) adminData.push.subscribers = d.subscribers;
    } catch (err) { msg('#pushAdminMsg', err.message); }
  }, e.currentTarget);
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
    try { const d = await api('/api/admin/change-password', { body: { oldPassword: $('#oldPw').value, newPassword: $('#newPw').value, remember: localStorage.getItem('jf_admin_remember') !== '0' } }, true);
      if (d.token) saveAdminToken(d.token, localStorage.getItem('jf_admin_remember') !== '0'); // stay signed in; other sessions invalidated
      $('#oldPw').value = ''; $('#newPw').value = '';
      msg('#m', 'পাসওয়ার্ড বদলানো হয়েছে ✅', true); }
    catch (e) { msg('#m', e.message); }
  };
}
(async () => {
  try { cfg = await api('/api/config'); } catch {}
  if (sToken && me) viewHome(); else viewLogin();
  try { if (window.__jfHideSplash) window.__jfHideSplash(); } catch {}
})();

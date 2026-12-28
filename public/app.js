const $ = s => document.querySelector(s);
const app = $('#app');
let cfg = { payNumber: '01760655353', price: 100, days: 30, adminSetup: false };
let me = JSON.parse(localStorage.getItem('jf_student') || 'null');
let sToken = localStorage.getItem('jf_stoken') || '';
let aToken = sessionStorage.getItem('jf_atoken') || '';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const bn = n => String(n).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
async function api(path, opts = {}, admin = false) {
  const r = await fetch(path, { method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (admin ? aToken : sToken) },
    body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || 'সমস্যা হয়েছে'), data);
  return data;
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
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  });
}

// ---------- first page / sign-in ----------
function viewLogin() {
  app.innerHTML = `${hero()}<div class="card">
    <label>মোবাইল নম্বর</label><input id="phone" inputmode="numeric" placeholder="01XXXXXXXXX">
    <label>PIN</label><input id="pin" type="password" inputmode="numeric" placeholder="তোমার PIN">
    <button id="login">সাইন ইন করুন →</button><div id="m"></div>
    <p class="center muted">নতুন অ্যাকাউন্ট খুলতে চাও?</p>
    <button class="ghost" id="goSignup">মাত্র ${bn(cfg.price)} টাকায় ${bn(cfg.days)} দিন</button>
    <button class="ghost" id="goAdmin">🔐 অ্যাডমিন লগইন</button>
    ${installBtnHTML()}</div>`;
  bindInstall();
  $('#login').onclick = async () => {
    try { const d = await api('/api/login', { body: { phone: $('#phone').value.trim(), pin: $('#pin').value } });
      sToken = d.token; me = d.student; localStorage.setItem('jf_stoken', sToken); localStorage.setItem('jf_student', JSON.stringify(me)); viewHome();
    } catch (e) { msg('#m', e.message); }
  };
  $('#goSignup').onclick = viewSignup;
  $('#goAdmin').onclick = viewAdminLogin;
}
function viewSignup() {
  app.innerHTML = `${hero()}<div class="card"><h2 class="center">নতুন অ্যাকাউন্ট (${bn(cfg.price)} টাকায় ১ মাস)</h2>
    <div class="ok">আগে বিকাশ/নগদ <b>Send Money</b> করো এই নম্বরে: <b id="paynum">${cfg.payNumber}</b>
    <button class="small ghost" id="copy">নম্বর কপি</button><br>তারপর নিচে তথ্য দিয়ে রিকোয়েস্ট পাঠাও। অ্যাডমিন যাচাই করে অ্যাকসেপ্ট করলে ৩০ দিন পরীক্ষা দিতে পারবে।</div>
    <label>নাম</label><input id="name">
    <label>মোবাইল নম্বর</label><input id="phone" inputmode="numeric" placeholder="01XXXXXXXXX">
    <label>PIN বানাও (৪–৬ সংখ্যা)</label><input id="pin" type="password" inputmode="numeric">
    <label>কোন মাধ্যমে পাঠিয়েছ?</label><select id="method"><option>bKash</option><option>Nagad</option></select>
    <label>যে নম্বর থেকে টাকা পাঠিয়েছ</label><input id="sender" inputmode="numeric" placeholder="01XXXXXXXXX">
    <label>TrxID</label><input id="trxid" placeholder="যেমন: 9HX7K2LMNP">
    <button id="go">রিকোয়েস্ট পাঠাও</button><div id="m"></div>
    <button class="ghost" id="back">← সাইন ইন</button></div>`;
  $('#copy').onclick = () => navigator.clipboard.writeText(cfg.payNumber);
  $('#back').onclick = viewLogin;
  $('#go').onclick = async () => {
    try { const d = await api('/api/signup', { body: { name: $('#name').value.trim(), phone: $('#phone').value.trim(), pin: $('#pin').value,
      method: $('#method').value, sender: $('#sender').value.trim(), trxid: $('#trxid').value.trim() } });
      sToken = d.token; me = d.student; localStorage.setItem('jf_stoken', sToken); localStorage.setItem('jf_student', JSON.stringify(me));
      alert(d.message); viewHome();
    } catch (e) { msg('#m', e.message); }
  };
}

// ---------- student home ----------
async function viewHome() {
  try { me = (await api('/api/me')).student; localStorage.setItem('jf_student', JSON.stringify(me)); } catch { return viewLogin(); }
  const st = me.status;
  const statusText = { active: 'সক্রিয় ✅', pending: 'পেন্ডিং ⏳ অ্যাডমিনের অনুমোদনের অপেক্ষায়', rejected: 'বাতিল ❌', expired: 'মেয়াদ শেষ ❌' }[st];
  let live = [], results = [], banks = {};
  if (st === 'active') { try { const d = await api('/api/exams'); live = d.live; results = d.results; banks = d.banks || {}; } catch {} }
  app.innerHTML = `${header()}<div class="card">
    <p>অবস্থা: <span class="badge ${st}">${statusText}</span>
    ${me.expiry ? `<br><span class="muted">মেয়াদ শেষ: ${new Date(me.expiry).toLocaleDateString('bn-BD')}</span>` : ''}</p>
    <div class="row"><button class="ghost" id="statusBtn">আমার রিকোয়েস্টের অবস্থা</button>
    <button class="ghost" id="profileBtn">প্রোফাইল এডিট</button></div>
    <button class="ghost" id="logout">সাইন আউট</button>${installBtnHTML()}</div>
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
  bindInstall();
  $('#logout').onclick = () => { sToken = ''; me = null; localStorage.clear(); viewLogin(); };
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
    start.onclick = async () => {
      start.disabled = true;
      try { const d = await api('/api/exams/start', { body: { subject: selSubject, count: selCount } });
        runExam(d, $('#timer').checked ? d.questions.length * 60 : 0, $('#neg').checked ? 0.25 : 0);
      } catch (e) { start.disabled = false; msg('#m', e.message); }
    };
  }
  document.querySelectorAll('[data-set]').forEach(b => b.onclick = async () => {
    const d = await api('/api/exams/start', { body: { setId: b.dataset.set } });
    runExam(d, (d.durationMin || d.questions.length) * 60, d.negative || 0);
  });
}
async function viewStatus() {
  const d = await api('/api/my-status');
  app.innerHTML = `${header()}<div class="card"><h3>আমার রিকোয়েস্টের অবস্থা</h3>
    <p>অ্যাকাউন্ট: <span class="badge ${d.student.status}">${esc(d.student.status)}</span>
    ${d.student.expiry ? `<br>মেয়াদ শেষ: ${new Date(d.student.expiry).toLocaleDateString('bn-BD')}` : ''}</p>
    <table><tr><th>মাধ্যম</th><th>TrxID</th><th>টাকা</th><th>অবস্থা</th></tr>
    ${d.payments.map(p => `<tr><td>${esc(p.method)}<br><span class="muted">${esc(p.sender)}</span></td><td>${esc(p.trxid)}</td><td>${bn(p.amount)}</td>
      <td><span class="badge ${p.status === 'approved' ? 'active' : p.status}">${{pending:'পেন্ডিং',approved:'সম্পন্ন ✅',rejected:'বাতিল ❌'}[p.status]}</span></td></tr>`).join('') || '<tr><td colspan="4">কোনো রিকোয়েস্ট নেই</td></tr>'}
    </table><button id="again">অবস্থা আবার চেক করো</button><button class="ghost" id="back">← হোম</button></div>`;
  $('#again').onclick = viewStatus; $('#back').onclick = viewHome;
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
  $('#save').onclick = async () => { const d = await api('/api/profile', { body: { name: $('#name').value, photo } });
    me = d.student; localStorage.setItem('jf_student', JSON.stringify(me)); msg('#m', 'সেভ হয়েছে ✅', true); };
  $('#back').onclick = viewHome;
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
  async function submit() {
    clearInterval(timerInt);
    const d = await api('/api/exams/submit', { body: { examId: exam.examId, setId: exam.setId, answers, negative } });
    app.innerHTML = `${header()}<div class="card center"><h3>${esc(d.result.title)}</h3>
      <div class="big">${bn(d.result.score)} / ${bn(d.result.total)}</div>
      <p>সঠিক ${bn(d.result.correct)} • ভুল ${bn(d.result.wrong)}</p></div>
      <div class="card"><h3>প্রশ্নভিত্তিক বিশ্লেষণ</h3>
      ${d.analysis.map((a, i) => `<div style="margin:14px 0"><b>${bn(i+1)}. ${esc(a.q)}</b> ${a.ok ? '✅' : '❌'}
        ${a.o.map((o, j) => `<button class="opt ${j === a.answer ? 'right' : (j === a.given ? 'wrong' : '')}" disabled>${'কখগঘ'[j]}. ${esc(o)}</button>`).join('')}
        ${a.explanation ? `<p class="muted">ব্যাখ্যা: ${esc(a.explanation)}</p>` : ''}</div>`).join('')}
      <button id="home">হোমে ফিরো</button></div>`;
    $('#home').onclick = viewHome;
  }
  render();
  if (seconds) timerInt = setInterval(() => { left--; const t = $('#t');
    if (t) t.textContent = `${bn(Math.floor(left/60))}:${bn(String(left%60).padStart(2,'0'))}`;
    if (left <= 0) submit(); }, 1000);
}

// ---------- admin ----------
function viewAdminLogin() {
  const setup = !cfg.adminSetup;
  app.innerHTML = `${hero()}<div class="card"><h2 class="center">🔐 অ্যাডমিন ${setup ? 'অ্যাকাউন্ট খুলো' : 'লগইন'}</h2>
    ${setup ? '<p class="muted center">প্রথমবার: নিজের নম্বর ও পাসওয়ার্ড বানিয়ে নাও। পাসওয়ার্ড মনে রেখো।</p>' : ''}
    <label>মোবাইল নম্বর</label><input id="phone" inputmode="numeric" value="${cfg.payNumber}">
    <label>পাসওয়ার্ড</label><input id="pw" type="password">
    ${setup ? '<label>পাসওয়ার্ড আবার লিখো</label><input id="pw2" type="password"><label>সেটআপ কী (যদি সেট করা থাকে)</label><input id="key">' : ''}
    <button id="go">${setup ? 'অ্যাডমিন অ্যাকাউন্ট খুলো' : 'অ্যাডমিন লগইন'}</button><div id="m"></div>
    <button class="ghost" id="back">← ফিরে যাও</button></div>`;
  $('#back').onclick = viewLogin;
  $('#go').onclick = async () => {
    try {
      if (setup && $('#pw').value !== $('#pw2').value) throw new Error('দুইবার পাসওয়ার্ড এক হয়নি');
      const d = await api(setup ? '/api/admin/setup' : '/api/admin/login',
        { body: { phone: $('#phone').value.trim(), password: $('#pw').value, setupKey: setup ? $('#key').value : undefined } }, true);
      aToken = d.token; sessionStorage.setItem('jf_atoken', aToken); cfg.adminSetup = true; viewAdmin();
    } catch (e) { msg('#m', e.message); }
  };
}
let adminTab = 'payments', adminData = null, editingSet = null;
async function viewAdmin() {
  try { adminData = await api('/api/admin/dashboard', {}, true); }
  catch { return viewAdminLogin(); }
  const t = adminData.totals;
  let body = '';
  if (adminTab === 'payments') {
    body = `<table><tr><th>শিক্ষার্থী</th><th>পেমেন্ট</th><th>অবস্থা</th><th></th></tr>
    ${adminData.payments.map(p => `<tr><td><b>${esc(p.student.name)}</b><br>${esc(p.student.phone)}</td>
      <td>${esc(p.method)} ${bn(p.amount)} টাকা<br>পাঠিয়েছে: ${esc(p.sender)}<br>TrxID: <b>${esc(p.trxid)}</b><br><span class="muted">${new Date(p.created).toLocaleString('bn-BD')}</span></td>
      <td><span class="badge ${p.status === 'approved' ? 'active' : p.status}">${{pending:'পেন্ডিং',approved:'অনুমোদিত',rejected:'বাতিল'}[p.status]}</span></td>
      <td>${p.status === 'pending' ? `<button class="small" data-approve="${p.id}">অ্যাকসেপ্ট</button><button class="small red" data-reject="${p.id}">বাতিল</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="4">কোনো রিকোয়েস্ট নেই</td></tr>'}</table>`;
  } else if (adminTab === 'students') {
    body = `<input id="search" placeholder="নাম/নম্বর দিয়ে খোঁজো"><table id="st"><tr><th>নাম</th><th>নম্বর</th><th>অবস্থা</th><th>মেয়াদ</th></tr>
    ${adminData.students.map(s => `<tr data-s="${esc(s.name)} ${esc(s.phone)}"><td>${esc(s.name)}</td><td>${esc(s.phone)}</td>
      <td><span class="badge ${s.status}">${esc(s.status)}</span></td><td>${s.expiry ? new Date(s.expiry).toLocaleDateString('bn-BD') : '—'}</td></tr>`).join('')}</table>`;
  } else if (adminTab === 'exams') {
    body = `<button id="newSet">+ নতুন পরীক্ষা বানাও</button>
    ${adminData.examSets.map(e => `<p><b>${esc(e.title)}</b> (${esc(e.subject)}, ${bn(e.count)} প্রশ্ন)
      <span class="badge ${e.status === 'live' ? 'active' : ''}">${e.status === 'live' ? '🔴 লাইভ' : 'ড্রাফট'}</span>
      <button class="small ghost" data-edit="${e.id}">এডিট</button><button class="small red" data-del="${e.id}">মুছো</button></p>`).join('') || '<p>এখনো কোনো পরীক্ষা বানানো হয়নি।</p>'}
    <div id="setForm"></div>`;
  } else {
    body = `<label>পুরনো পাসওয়ার্ড</label><input id="oldPw" type="password">
      <label>নতুন পাসওয়ার্ড</label><input id="newPw" type="password">
      <button id="chgPw">পাসওয়ার্ড বদলাও</button><div id="m"></div>`;
  }
  app.innerHTML = `<div class="top"><img src="${LOGO}"><div><b>🛡️ অ্যাডমিন ড্যাশবোর্ড</b><br><span class="muted">Job Fighter BD</span></div>
    <span style="flex:1"></span><button class="small ghost" id="out">লগআউট</button></div>
    <div class="card"><div class="grid">
      <div class="tile">শিক্ষার্থী<br><span class="big">${bn(t.students)}</span></div>
      <div class="tile">পেন্ডিং<br><span class="big">${bn(t.pending)}</span></div>
      <div class="tile">সক্রিয়<br><span class="big">${bn(t.active)}</span></div>
      <div class="tile">মেয়াদ শেষ<br><span class="big">${bn(t.expired)}</span></div>
      <div class="tile">এই মাসের আয়<br><span class="big">${bn(t.incomeMonth)}৳</span></div>
      <div class="tile">মোট আয়<br><span class="big">${bn(t.incomeTotal)}৳</span></div></div></div>
    <div class="card"><div class="tabs">
      ${[['payments','💰 পেমেন্ট রিকোয়েস্ট'],['students','👥 শিক্ষার্থী'],['exams','📝 পরীক্ষা ও প্রশ্ন'],['settings','⚙️ সেটিংস']]
        .map(([k, label]) => `<button data-tab="${k}" class="${adminTab === k ? 'sel' : ''}">${label}</button>`).join('')}
      </div><div style="margin-top:14px">${body}</div></div>`;
  $('#out').onclick = () => { aToken = ''; sessionStorage.removeItem('jf_atoken'); viewLogin(); };
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { adminTab = b.dataset.tab; viewAdmin(); });
  document.querySelectorAll('[data-approve]').forEach(b => b.onclick = async () => { await api('/api/admin/review', { body: { paymentId: b.dataset.approve, action: 'approve' } }, true); viewAdmin(); });
  document.querySelectorAll('[data-reject]').forEach(b => b.onclick = async () => { await api('/api/admin/review', { body: { paymentId: b.dataset.reject, action: 'reject' } }, true); viewAdmin(); });
  const search = $('#search');
  if (search) search.oninput = () => document.querySelectorAll('#st tr[data-s]').forEach(r => r.style.display = r.dataset.s.includes(search.value) ? '' : 'none');
  if ($('#newSet')) $('#newSet').onclick = () => setForm(null);
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => setForm(adminData.examSets.find(e => e.id === b.dataset.edit)));
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (confirm('পরীক্ষাটি মুছে ফেলবে?')) { await api('/api/admin/exam-sets/' + b.dataset.del, { method: 'DELETE' }, true); viewAdmin(); } });
  if ($('#chgPw')) $('#chgPw').onclick = async () => {
    try { await api('/api/admin/change-password', { body: { oldPassword: $('#oldPw').value, newPassword: $('#newPw').value } }, true); msg('#m', 'পাসওয়ার্ড বদলানো হয়েছে ✅', true); }
    catch (e) { msg('#m', e.message); }
  };
}
function setForm(set) {
  editingSet = set;
  const qsText = set ? set.questions.map(q => [q.q, ...q.o, q.a + 1, q.e || ''].join('\n')).join('\n---\n') : '';
  $('#setForm').innerHTML = `<h3>${set ? 'পরীক্ষা এডিট' : 'নতুন পরীক্ষা'}</h3>
    <label>পরীক্ষার নাম</label><input id="sTitle" value="${esc(set?.title || '')}" placeholder="যেমন: NSI লাইভ টেস্ট ১">
    <label>বিষয়</label><select id="sSubject">${[['mixed','সব বিষয় একত্রে (মিশ্র)'],['bangla','বাংলা'],['english','ইংরেজি'],['gk','সাধারণ জ্ঞান'],['math','গণিত']]
      .map(([v, l]) => `<option value="${v}" ${set?.subject === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <div class="row"><div><label>সময় (মিনিট)</label><input id="sDur" type="number" value="${set?.durationMin || 25}"></div>
    <div><label>নেগেটিভ মার্কিং</label><input id="sNeg" type="number" step="0.25" value="${set?.negative || 0}"></div></div>
    <label>অবস্থা</label><select id="sStatus"><option value="draft" ${set?.status !== 'live' ? 'selected' : ''}>ড্রাফট (লুকানো)</option>
    <option value="live" ${set?.status === 'live' ? 'selected' : ''}>🔴 লাইভ (শিক্ষার্থীরা দেখবে)</option></select>
    <label>প্রশ্নগুলো (একসঙ্গে অনেক পেস্ট করা যাবে)</label>
    <p class="muted">প্রতিটা প্রশ্নের ধরন: ১ম লাইনে প্রশ্ন, পরের ৪ লাইনে অপশন, তারপর সঠিক উত্তরের নম্বর (১–৪), চাইলে পরের লাইনে ব্যাখ্যা। প্রশ্নের মাঝে আলাদা লাইনে --- দাও।</p>
    <textarea id="sQs" rows="14" placeholder="বাংলাদেশের রাজধানী কোনটি?&#10;ঢাকা&#10;চট্টগ্রাম&#10;খুলনা&#10;রাজশাহী&#10;1&#10;ঢাকা বাংলাদেশের রাজধানী।&#10;---&#10;পরের প্রশ্ন...">${esc(qsText)}</textarea>
    <button id="saveSet">সেভ করো</button><div id="m"></div>`;
  $('#saveSet').onclick = async () => {
    const questions = $('#sQs').value.split(/\n---\n?/).map(block => {
      const lines = block.split('\n').map(x => x.trim()).filter(Boolean);
      if (lines.length < 6) return null;
      return { q: lines[0], o: lines.slice(1, 5), a: Number(lines[5]) - 1, e: lines[6] || '' };
    }).filter(Boolean);
    try { await api('/api/admin/exam-sets', { body: { id: set?.id, title: $('#sTitle').value.trim(), subject: $('#sSubject').value,
      durationMin: Number($('#sDur').value), negative: Number($('#sNeg').value), status: $('#sStatus').value, questions } }, true);
      viewAdmin();
    } catch (e) { msg('#m', e.message); }
  };
  $('#setForm').scrollIntoView({ behavior: 'smooth' });
}

(async () => {
  try { cfg = await api('/api/config'); } catch {}
  if (sToken && me) viewHome(); else viewLogin();
})();

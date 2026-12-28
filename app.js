import { firebaseConfig } from './firebase-config.js';
import { initializeApp, deleteApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, deleteUser }
  from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, getDoc, getDocFromCache, setDoc,
  updateDoc, deleteDoc, collection, query, where, onSnapshot, writeBatch, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

const DOMAIN = '@price-survey.local';
const OWNER = 'admin' + DOMAIN;     // لازم يطابق owner() في firestore.rules // Firebase محتاج إيميل، فبنكمّل اسم المستخدم بالنهاية دي من غير ما حد يشوفها
const CHUNK = 300;                    // عدد العملاء في كل مستند
const DEFAULT_CATALOG = {
  priceLabel: 'سعر بيع الكيس الواحد للمستهلك بالجنيه',
  products: [
    { id: 'classic', name: 'نسكافيه 3×1', en: 'NESCAFE 3in1', color: '#c62828', active: true },
    { id: 'gold', name: 'نسكافيه 3×1 جولد', en: 'NESCAFE 3in1 Gold', color: '#b08a1e', active: true },
    { id: 'hazelnut', name: 'نسكافيه 3×1 بندق', en: 'NESCAFE 3in1 Hzn', color: '#3f7d3a', active: true },
    { id: 'choco', name: 'نسكافيه 3×1 شوكولاتة', en: 'NESCAFE 3in1 Choc', color: '#5b3426', active: true },
    { id: 'caramel', name: 'نسكافيه 3×1 كراميل', en: 'NESCAFE 3in1 Caramel', color: '#d9822b', active: true },
    { id: 'milky', name: 'نسكافيه 3×1 باللبن', en: 'NESCAFE 3in1 Milky', color: '#5aa7d6', active: true },
    { id: 'vanilla', name: 'نسكافيه 3×1 فانيليا', en: 'NESCAFE 3in1 Vanilia', color: '#e3c55a', active: true },
    { id: 'shot9', name: 'نسكافيه 3×1 شوت 9 جم', en: 'NESCAFE 3in1 Shot 9 gm', color: '#e0605a', active: true },
    { id: 'doubleshot9', name: 'نسكافيه 3×1 دبل شوت 9 جم', en: 'NESCAFE 3in1 Double Shot 9g', color: '#241f1d', active: true },
    { id: 'shotchocohzn9', name: 'نسكافيه 3×1 شوت شوكولاتة بندق 9 جم', en: 'NESCAFE 3in1 Shot Choco Hzn 9g', color: '#8a6d3b', active: true },
    { id: 'shotcrmlvnl9', name: 'نسكافيه 3×1 شوت كراميل فانيليا 9 جم', en: 'NESCAFE 3in1 Shot Crml Vnl 9g', color: '#7a4fa0', active: true }
  ]
};

const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// "3×1" لازم تتقري من الشمال لليمين وسط الكلام العربي
const pname = n => esc(n).replace(/\d+\s*×\s*\d+/g, x => `<bdi dir="ltr">${x}</bdi>`);
const short = n => n.replace(/^نسكافيه\s*3\s*×\s*1\s*/, '') || 'عادي';
const today = () => new Date().toLocaleDateString('en-CA');
const fmt = n => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const digits = s => String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
// توحيد الحروف علشان البحث يلاقي "أسواق" لو كتبت "اسواق"
const norm = s => digits(s).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[\u064b-\u0652ـ]/g, '').replace(/\s+/g, ' ').trim();
const uniq = a => [...new Set(a.filter(Boolean))].sort();
// اسم الدخول عربي أو إنجليزي. "أحمد" و"احمد" نفس الحساب.
const cleanUser = u => norm(u).replace(/[\u200b-\u200f\u061c]/g, '');
const validUser = u => /^[a-z0-9\u0621-\u064a][a-z0-9\u0621-\u064a ._-]{1,29}$/.test(u);
// Firebase بيقبل إيميل بحروف إنجليزي بس، فالاسم العربي بيتحول بـ Punycode (نفس طريقة أسماء المواقع العربي)
const PUNY = (() => {
  const base = 36, tMin = 1, tMax = 26, skew = 38, damp = 700;
  const adapt = (d, n, first) => { d = first ? Math.floor(d / damp) : d >> 1; d += Math.floor(d / n); let k = 0;
    for (; d > ((base - tMin) * tMax) >> 1; k += base) d = Math.floor(d / (base - tMin)); return k + Math.floor((base - tMin + 1) * d / (d + skew)); };
  const dig = d => String.fromCharCode(d + 22 + 75 * (d < 26));
  const val = c => { c = c.charCodeAt(0); return c - 48 < 10 ? c - 22 : c - 97 < 26 ? c - 97 : base; };
  const encode = str => {
    const cps = [...str].map(c => c.codePointAt(0)); let out = cps.filter(c => c < 128).map(c => String.fromCharCode(c)).join('');
    let h = out.length, b = h, n = 128, delta = 0, bias = 72; if (b) out += '-';
    while (h < cps.length) {
      const m = Math.min(...cps.filter(c => c >= n)); delta += (m - n) * (h + 1); n = m;
      for (const c of cps) {
        if (c < n) delta++;
        if (c === n) { let q = delta;
          for (let k = base; ; k += base) { const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias; if (q < t) break;
            out += dig(t + (q - t) % (base - t)); q = Math.floor((q - t) / (base - t)); }
          out += dig(q); bias = adapt(delta, h + 1, h === b); delta = 0; h++; }
      }
      delta++; n++;
    }
    return out;
  };
  const decode = s => {
    const out = []; let i = 0, n = 128, bias = 72, p = s.lastIndexOf('-');
    if (p > 0) { for (const c of s.slice(0, p)) out.push(c.charCodeAt(0)); p++; } else p = 0;
    while (p < s.length) {
      const old = i;
      for (let w = 1, k = base; ; k += base) { const d = val(s[p++]); i += d * w; const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias; if (d < t) break; w *= base - t; }
      bias = adapt(i - old, out.length + 1, old === 0); n += Math.floor(i / (out.length + 1)); i %= out.length + 1; out.splice(i++, 0, n);
    }
    return String.fromCodePoint(...out);
  };
  return { encode, decode };
})();
const userKey = u => { u = cleanUser(u).replace(/ /g, '_'); return /^[\x21-\x7e]+$/.test(u) ? u : 'xn--' + PUNY.encode(u); };
const toEmail = u => userKey(u) + DOMAIN;
// المناديب بيدخلوا باسم المستخدم بس. Firebase لازم ياخد كلمة سر، فبنعملها من الاسم نفسه.
// ده مش حماية: أي حد يعرف اسم مندوب يقدر يدخل بيه. المدير بس اللي ليه كلمة سر حقيقية.
const repPass = u => `ns3x1-${userKey(u)}-rep`;
const showUser = e => { const k = e.replace(DOMAIN, ''); try { return (k.startsWith('xn--') ? PUNY.decode(k.slice(4)) : k).replace(/_/g, ' '); } catch { return k; } };

let toastTimer;
function toast(msg, bad) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'on' + (bad ? ' bad' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = ''), bad ? 6000 : 2800);
}
function explain(e) {
  console.error(e);
  const c = e?.code || '';
  if (/invalid-credential|wrong-password|user-not-found/.test(c)) return 'اسم المستخدم أو كلمة السر غلط.';
  if (/too-many-requests/.test(c)) return 'محاولات كتير. استنى شوية وجرب تاني.';
  if (/network|unavailable/.test(c)) return 'مفيش اتصال بالإنترنت. اتأكد من النت وجرب تاني.';
  if (/permission-denied/.test(c)) return 'العملية مرفوضة. راجع قواعد Firestore وصلاحية الحساب.';
  if (/email-already-in-use/.test(c)) return 'اسم المستخدم ده متسجل قبل كده. اختار اسم تاني.';
  if (/weak-password/.test(c)) return 'كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.';
  if (/invalid-email/.test(c)) return 'الاسم ده مش مقبول. جرب اسم أقصر من غير رموز.';
  if (/operation-not-allowed|configuration-not-found/.test(c)) return 'فعّل Email/Password من Authentication في Firebase.';
  return 'حصل خطأ: ' + (e?.message || c);
}

if (Object.values(firebaseConfig).some(v => v === 'PASTE_HERE')) {
  app.innerHTML = `<div class="login stack"><h1>الموقع شغال، ناقص ربط Firebase</h1>
    <p>افتح ملف <b class="num">firebase-config.js</b> والصق فيه إعدادات مشروعك من Firebase Console. الخطوات في ملف README.</p></div>`;
} else start();

function start() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
  const fb = initializeApp(firebaseConfig);
  const auth = getAuth(fb);
  const db = initializeFirestore(fb, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });

  const S = { user: null, me: null, view: 'customers', customers: [], byCode: new Map(), catalog: DEFAULT_CATALOG,
    round: { start: '2000-01-01' }, mine: [], visits: [], users: [], f: { q: '', region: '', leader: '', status: 'todo', shown: 50 },
    rf: { from: '', to: '', region: '', leader: '' }, code: null, custVersion: null };
  let subs = [], resultsSub = null, session = 0, typedName = '';
  const isAdmin = () => S.me?.role === 'admin';
  const isSup = () => S.me?.role === 'supervisor';
  const ROLES = { admin: 'مدير', supervisor: 'مشرف', rep: 'مندوب' };
  const active = () => S.catalog.products.filter(p => p.active);

  onAuthStateChanged(auth, async user => {
    const run = ++session;
    subs.forEach(u => u()); subs = []; resultsSub?.(); resultsSub = null;
    Object.assign(S, { user, me: null, mine: [], visits: [], users: [], customers: [], byCode: new Map(), custVersion: null, view: 'customers', code: null });
    if (!user) return loginView();
    app.innerHTML = '<p class="boot">جاري تحميل العملاء…</p>';
    try {
      const ref = doc(db, 'users', user.email);
      let snap = await getDoc(ref);
      if (!snap.exists()) {
        // أول دخول: المدير الرئيسي بياخد صلاحية مدير، وأي اسم تاني بيبقى مندوب
        const first = user.email === OWNER ? { name: 'المدير', role: 'admin', active: true } : { name: (typedName || showUser(user.email)).slice(0, 40), role: 'rep', active: true };
        try { await setDoc(ref, first); snap = await getDoc(ref); }
        catch (e) { if (e.code === 'permission-denied') return blocked(); throw e; }
      }
      if (run !== session) return;
      S.me = snap.data();
      if (!S.me.active) return blocked();
      listen();
    } catch (e) {
      app.innerHTML = `<div class="login stack"><h1>ماقدرناش نفتح السيرفي</h1><p>${esc(explain(e))}</p><button class="btn main" id="again">حاول تاني</button> <button class="btn" id="out">خروج</button></div>`;
      $('#again').onclick = () => location.reload();
      $('#out').onclick = () => signOut(auth);
    }
  });

  function blocked() {
    app.innerHTML = `<div class="login stack"><h1>الحساب ده مش متفعل</h1>
      <p>المدير وقّف الحساب ده. اطلب منه يفعّله من صفحة المستخدمين.</p>
      <p class="soft"><bdi>${esc(showUser(S.user.email))}</bdi></p><button class="btn main" id="out">خروج</button></div>`;
    $('#out').onclick = () => signOut(auth);
  }

  function loginView() {
    app.innerHTML = `<form class="login stack"><div class="sign"><b>سيرفي الأسعار</b>نسكافيه <bdi dir="ltr">3×1</bdi></div>
      <label class="f">اسمك<input name="u" autocomplete="username" autocapitalize="none" dir="auto" maxlength="30" required></label>
      <label class="f" id="pw" hidden>كلمة السر<input name="p" type="password" autocomplete="current-password" dir="ltr"></label>
      <p class="err" role="alert"></p><button class="btn main" style="width:100%">دخول</button></form>`;
    const f = $('form'), pw = $('#pw'), err = $('.err', f);
    const needPw = () => toEmail(f.u.value) === OWNER;
    const syncPw = () => { if (needPw()) pw.hidden = false; };
    // تغيير الاسم بيرجّع الشاشة لاسم المستخدم بس، إلا لو الاسم admin
    f.u.oninput = () => { if (!needPw()) { pw.hidden = true; f.p.value = ''; } syncPw(); err.textContent = ''; };
    f.onsubmit = async e => {
      e.preventDefault();
      const u = cleanUser(f.u.value), b = $('button', f);
      if (!validUser(u)) { err.textContent = 'اكتب اسم من حرفين لـ 30 حرف، عربي أو إنجليزي، من غير رموز.'; return; }
      if (!pw.hidden && !f.p.value) { err.textContent = 'اكتب كلمة السر.'; f.p.focus(); return; }
      b.disabled = true; err.textContent = ''; typedName = f.u.value.trim().replace(/\s+/g, ' ');
      const noMatch = x => /invalid-credential|wrong-password|user-not-found|invalid-login/.test(x?.code || '');
      try {
        if (!pw.hidden) return await signInWithEmailAndPassword(auth, toEmail(u), f.p.value);
        try { await signInWithEmailAndPassword(auth, toEmail(u), repPass(u)); }
        catch (x) {
          if (!noMatch(x)) throw x;
          // اسم جديد: نعمله حساب مندوب على طول
          try { await createUserWithEmailAndPassword(auth, toEmail(u), repPass(u)); }
          catch (y) {
            if (!/email-already-in-use/.test(y.code || '')) throw y;
            // الاسم موجود وليه كلمة سر (مدير، أو حساب اتعمل قبل كده بكلمة سر)
            pw.hidden = false; f.p.focus();
            err.textContent = 'الاسم ده متسجل بكلمة سر. اكتب كلمة السر، أو ادخل باسم تاني.';
          }
        }
      } catch (x) { err.textContent = explain(x); }
      finally { b.disabled = false; }
    };
    syncPw();
  }

  /* ---------- البيانات ---------- */
  function listen() {
    const fail = e => toast(explain(e), true);
    subs.push(onSnapshot(doc(db, 'config', 'catalog'), s => { if (s.exists()) S.catalog = s.data(); refresh(); }, fail));
    subs.push(onSnapshot(doc(db, 'config', 'round'), s => { if (s.exists()) S.round = s.data(); refresh(); }, fail));
    subs.push(onSnapshot(doc(db, 'config', 'customers'), s => loadCustomers(s.exists() ? s.data() : null).catch(fail), fail));
    subs.push(onSnapshot(query(collection(db, 'visits'), where('uid', '==', S.user.uid)), { includeMetadataChanges: true }, s => {
      S.mine = s.docs.map(d => ({ id: d.id, ...d.data(), pending: d.metadata.hasPendingWrites })).sort((a, b) => b.at - a.at);
      refresh();
    }, fail));
    if (isSup()) { S.view = 'results'; S.rf.leader = S.me.leader; }
    if (isAdmin()) subs.push(onSnapshot(collection(db, 'users'), s => { S.users = s.docs.map(d => ({ email: d.id, ...d.data() })); refresh('users'); }, fail));
    render();
  }

  async function loadCustomers(meta) {
    if (!meta) { S.custVersion = 'none'; return refresh(); }
    if (meta.version === S.custVersion) return;
    const parts = await Promise.all(Array.from({ length: meta.chunks }, async (_, i) => {
      const ref = doc(db, 'customers', `${meta.version}_${i}`);
      try { return await getDocFromCache(ref); } catch { return getDoc(ref); }
    }));
    S.customers = parts.flatMap(p => p.data()?.rows || []);
    S.customers.forEach(c => (c.k = norm(`${c.code} ${c.acc} ${c.name} ${c.address}`)));
    S.byCode = new Map(S.customers.map(c => [c.code, c]));
    S.custVersion = meta.version;
    refresh();
  }

  // تحديث من السيرفر ما يمسحش حاجة المستخدم بيكتبها
  function refresh(only) {
    if (!S.me || S.view === 'form' || S.view === 'products' || S.view === 'data') return;
    if (only && S.view !== only) return;
    if (S.view === 'users' && (only !== 'users' || $('#supout')?.children.length)) return;
    if (S.view === 'customers' && $('#list')) { fillFilters(); return fillList(); }
    render();
  }

  /* ---------- الهيكل ---------- */
  function render() {
    const tabs = isSup() ? [['results', 'نتايج فريقي'], ['customers', 'العملاء'], ['mine', 'زياراتي']] : [['customers', 'العملاء'], ['mine', 'زياراتي']];
    if (isAdmin()) tabs.push(['results', 'النتايج'], ['products', 'المنتجات'], ['users', 'المستخدمين'], ['data', 'ملف العملاء']);
    app.innerHTML = `<header class="top"><div><strong>سيرفي الأسعار</strong><nav aria-label="الصفحات">${tabs.map(([k, t]) =>
      `<button data-v="${k}" ${S.view === k || (S.view === 'form' && k === 'customers') ? 'aria-current="page"' : ''}>${t}</button>`).join('')}</nav>
      <div class="who"><span>${esc(S.me.name)}</span><button id="out">خروج</button></div></div></header><main class="stack"></main>`;
    $('nav').onclick = e => { const b = e.target.closest('button'); if (b && leaveForm()) go(b.dataset.v); };
    $('#out').onclick = () => {
      if (S.mine.some(v => v.pending) && !confirm('فيه زيارات لسه ما اترفعتش. لو خرجت دلوقتي ممكن تضيع. تخرج برضه؟')) return;
      if (leaveForm()) signOut(auth);
    };
    const m = $('main');
    m.classList.toggle('narrow', ['customers', 'form', 'mine'].includes(S.view));
    ({ customers: customersView, form: formView, mine: mineView, results: resultsView, products: productsView, users: usersView, data: dataView })[S.view](m);
  }
  function go(v) {
    if (v !== 'results') { resultsSub?.(); resultsSub = null; }
    S.view = v; dirty = false; render(); scrollTo(0, 0);
  }
  let dirty = false;
  const leaveForm = () => !dirty || confirm('فيه تعديلات ما اتحفظتش. تسيبها؟');
  addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });

  const opts = (vals, cur, all) => `<option value="">${all}</option>` + vals.map(v => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');

  /* ---------- العملاء ---------- */
  function customersView(m) {
    m.innerHTML = `<label class="f">ابحث بالاسم أو الكود أو العنوان<input id="q" type="search" value="${esc(S.f.q)}"></label>
      <div class="row"><label class="f">المنطقة<select id="fr"></select></label><label class="f">التيم ليدر<select id="fl"></select></label></div>
      <div class="seg" id="seg">${[['todo', 'لسه'], ['done', 'تم'], ['', 'الكل']].map(([k, t]) => `<button type="button" data-s="${k}" aria-pressed="${S.f.status === k}">${t}</button>`).join('')}</div>
      <p class="soft" id="count"></p><ul class="list" id="list"></ul><button class="btn" id="more" hidden>اعرض عملاء أكتر</button>`;
    fillFilters();
    const set = (k, v) => { S.f[k] = v; S.f.shown = 50; fillList(); };
    $('#q').oninput = e => set('q', e.target.value);
    $('#fr').onchange = e => set('region', e.target.value);
    $('#fl').onchange = e => set('leader', e.target.value);
    $('#seg').onclick = e => { const b = e.target.closest('button'); if (!b) return; $('#seg').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); set('status', b.dataset.s); };
    $('#more').onclick = () => { S.f.shown += 50; fillList(); };
    $('#list').onclick = e => { const b = e.target.closest('[data-c]'); if (b) { S.code = b.dataset.c; go('form'); } };
    fillList();
  }
  function fillFilters() {
    $('#fr').innerHTML = opts(uniq(S.customers.map(c => c.region)), S.f.region, 'كل المناطق');
    $('#fl').innerHTML = opts(uniq(S.customers.map(c => c.leader)), S.f.leader, 'كل التيم ليدرز');
  }
  const doneMap = () => { const d = new Map(); S.mine.filter(v => v.date >= S.round.start).forEach(v => d.has(v.code) || d.set(v.code, v)); return d; };
  function fillList() {
    const done = doneMap(), words = norm(S.f.q).split(' ').filter(Boolean);
    const hit = S.customers.filter(c => (!S.f.region || c.region === S.f.region) && (!S.f.leader || c.leader === S.f.leader)
      && (!S.f.status || (S.f.status === 'done') === done.has(c.code)) && words.every(w => c.k.includes(w)));
    $('#count').textContent = !S.custVersion ? 'جاري تحميل العملاء…'
      : S.customers.length ? (hit.length ? `${fmt(hit.length)} عميل` : 'مفيش عميل بالمواصفات دي. جرب كلمة تانية أو غيّر الفلتر.')
      : isAdmin() ? 'لسه مفيش عملاء. ارفع ملف الإكسيل من صفحة "ملف العملاء".' : 'لسه مفيش عملاء. المدير لازم يرفع الملف الأول.';
    $('#list').innerHTML = hit.slice(0, S.f.shown).map(c => { const v = done.get(c.code);
      return `<li><button class="cust" data-c="${esc(c.code)}"><b>${esc(c.name)}</b><span class="${v?.pending ? 'wait' : 'done'}">${v ? (v.pending ? 'مستني النت' : 'تم') : ''}</span>
        <span class="soft"><span class="num">${esc(c.code)}</span>، ${esc(c.type)}، ${esc(c.gov)}</span><span class="addr">${esc(c.address)}</span></button></li>`; }).join('');
    $('#more').hidden = hit.length <= S.f.shown;
  }

  /* ---------- تسجيل الأسعار ---------- */
  function formView(m) {
    const c = S.byCode.get(S.code);
    if (!c) return go('customers');
    const now = S.mine.find(v => v.code === c.code && v.date === today());
    const prev = S.mine.find(v => v.code === c.code && v.date < today());
    m.innerHTML = `<div><h1>${esc(c.name)}</h1><p class="soft"><span class="num">${esc(c.code)}</span>، ${esc(c.type)}، ${esc(c.gov)}</p><p class="soft">${esc(c.address)}</p></div>
      <p><b>المطلوب:</b> ${esc(S.catalog.priceLabel)}</p>${now ? '<p class="done">العميل ده متسجل النهارده. الحفظ هيعدّل نفس الزيارة.</p>' : ''}
      <form novalidate><ul class="shelf">${active().map(p => { const na = now?.na.includes(p.id), last = prev?.prices[p.id];
        return `<li class="tag ${na ? 'off' : ''}" data-p="${esc(p.id)}" style="--c:${esc(p.color)}"><span class="name" id="n-${esc(p.id)}">${pname(p.name)}</span>
          <span class="price"><input inputmode="decimal" autocomplete="off" aria-labelledby="n-${esc(p.id)}" value="${esc(now?.prices[p.id] ?? '')}" ${na ? 'disabled' : ''}><span>ج.م</span></span>
          <label class="na"><input type="checkbox" ${na ? 'checked' : ''}>غير متوفر</label><span class="last">${last != null ? `آخر سعر <span class="num">${fmt(last)}</span>` : ''}</span></li>`; }).join('')}</ul>
      <label class="f" style="margin-top:1rem">ملاحظات (اختياري)<textarea name="note" rows="2" maxlength="500">${esc(now?.note)}</textarea></label>
      <div class="savebar"><p class="err" role="alert"></p><button class="btn main">احفظ الأسعار</button><button type="button" class="btn" id="back">رجوع</button></div></form>`;
    const form = $('form', m);
    form.oninput = e => {
      dirty = true; $('.err', form).textContent = '';
      const tag = e.target.closest('.tag'); if (!tag) return;
      tag.classList.remove('bad');
      if (e.target.type === 'checkbox') { const i = $('.price input', tag); i.disabled = e.target.checked; if (e.target.checked) i.value = ''; tag.classList.toggle('off', e.target.checked); }
    };
    // Enter ينقل للمنتج اللي بعده بدل ما يحفظ بالغلط
    form.onkeydown = e => {
      if (e.key !== 'Enter' || !e.target.matches('.price input')) return;
      e.preventDefault();
      const all = [...form.querySelectorAll('.price input:not(:disabled)')], n = all[all.indexOf(e.target) + 1];
      n ? n.focus() : $('.savebar .main').focus();
    };
    $('#back').onclick = () => leaveForm() && go('customers');
    form.onsubmit = e => {
      e.preventDefault();
      const prices = {}, na = []; let bad = null, missing = null;
      form.querySelectorAll('.tag').forEach(t => {
        const id = t.dataset.p, raw = digits($('.price input', t).value).replace(/[٫,،]/g, '.').trim();
        t.classList.remove('bad');
        if ($('.na input', t).checked) return na.push(id);
        if (!raw) { missing ??= t; return t.classList.add('bad'); }
        const n = Number(raw);
        if (!/^\d+(\.\d{1,2})?$/.test(raw) || n <= 0 || n > 9999) { bad ??= t; return t.classList.add('bad'); }
        prices[id] = n;
      });
      if (bad || missing) {
        $('.err', form).textContent = bad ? 'فيه سعر مكتوب غلط. اكتب رقم زي 7 أو 7.5' : 'فيه منتج ناقص. اكتب سعره أو علّم على "غير متوفر".';
        $('.price input', bad || missing).focus(); return;
      }
      const at = Date.now(), date = today();
      const v = { code: c.code, name: c.name, region: c.region, gov: c.gov, leader: c.leader, acc: c.acc, type: c.type, address: c.address,
        uid: S.user.uid, by: S.user.email, byName: S.me.name, date, at, savedAt: serverTimestamp(), prices, na, note: form.note.value.trim() };
      // من غير await: لو مفيش نت الزيارة بتتحفظ على الموبايل وتترفع لوحدها بعدين
      setDoc(doc(db, 'visits', `${date}_${encodeURIComponent(c.code)}_${S.user.uid}`), v).catch(x => toast('الزيارة ما اتحفظتش. ' + explain(x), true));
      toast(navigator.onLine ? 'الأسعار اتحفظت' : 'اتحفظت على الموبايل، وهتترفع لما النت يرجع');
      go('customers');
    };
  }

  /* ---------- زياراتي ---------- */
  function mineView(m) {
    const wait = S.mine.filter(v => v.pending).length;
    m.innerHTML = `<h1>زياراتي</h1><p class="soft">${fmt(S.mine.length)} زيارة، منهم ${fmt(S.mine.filter(v => v.date === today()).length)} النهارده.</p>
      ${wait ? `<p class="wait">${fmt(wait)} زيارة مستنية النت علشان تترفع. افتح الموقع لما النت يرجع.</p>` : ''}
      ${S.mine.length ? `<ul class="list">${S.mine.slice(0, 200).map(v => `<li><button class="cust" data-c="${esc(v.code)}" ${v.date === today() && S.byCode.has(v.code) ? '' : 'disabled'}>
        <b>${esc(v.name)}</b><span class="${v.pending ? 'wait' : 'done'}">${v.pending ? 'مستني النت' : 'اترفع'}</span>
        <span class="soft"><span class="num">${esc(v.date)}</span>، ${fmt(Object.keys(v.prices).length)} سعر، ${fmt(v.na.length)} غير متوفر${v.date === today() ? '، اضغط للتعديل' : ''}</span></button></li>`).join('')}</ul>`
      : '<p>لسه ما سجلتش زيارات. اختار عميل من صفحة العملاء وابدأ.</p>'}`;
    m.onclick = e => { const b = e.target.closest('[data-c]'); if (b) { S.code = b.dataset.c; go('form'); } };
  }

  /* ---------- النتايج ---------- */
  function watchResults() {
    resultsSub?.();
    // المشرف بيجيب زيارات فريقه بس (القواعد بترفض غير كده)، والتاريخ بيتفلتر هنا
    const q = isSup() ? query(collection(db, 'visits'), where('leader', '==', S.me.leader))
      : query(collection(db, 'visits'), where('date', '>=', S.rf.from), where('date', '<=', S.rf.to));
    resultsSub = onSnapshot(q, s => {
      S.visits = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(v => v.date >= S.rf.from && v.date <= S.rf.to).sort((a, b) => b.at - a.at); fillResults();
    }, e => toast(explain(e), true));
  }
  const byRep = vs => { const g = new Map();
    vs.forEach(v => { const r = g.get(v.by) || { name: v.byName, n: 0, today: 0, last: '', set: new Set() };
      r.n++; r.set.add(v.code); if (v.date === today()) r.today++; if (v.date > r.last) r.last = v.date; g.set(v.by, r); });
    return [...g.values()].map(r => ({ ...r, custs: r.set.size })).sort((a, b) => b.custs - a.custs); };
  const inScope = x => (!S.rf.region || x.region === S.rf.region) && (!S.rf.leader || x.leader === S.rf.leader);
  const latest = vs => { const seen = new Map(); vs.forEach(v => seen.has(v.code) || seen.set(v.code, v)); return [...seen.values()]; };
  function stats(p, vs) {
    const a = vs.map(v => v.prices[p.id]).filter(n => n != null), na = vs.filter(v => v.na.includes(p.id)).length;
    if (!a.length) return { n: 0, na };
    const c = new Map(); a.forEach(x => c.set(x, (c.get(x) || 0) + 1));
    const mode = [...c].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0];
    return { n: a.length, na, min: Math.min(...a), max: Math.max(...a), avg: a.reduce((x, y) => x + y, 0) / a.length, mode: mode[0], modeN: mode[1] };
  }
  function resultsView(m) {
    if (!S.rf.from) S.rf.from = S.round.start > '2000-01-01' ? S.round.start : today().slice(0, 8) + '01';
    if (!S.rf.to || S.rf.auto === undefined) { S.rf.to = today(); S.rf.auto = true; }
    if (isSup()) S.rf.leader = S.me.leader;
    m.innerHTML = `<div class="row"><h1 style="flex:1 1 200px">${isSup() ? `نتايج فريق ${esc(S.me.leader)}` : 'نتايج الأسعار'}</h1><button class="btn main" id="xl">نزّل ملف إكسيل</button></div>
      <div class="row"><label class="f">من<input type="date" id="from" value="${S.rf.from}"></label><label class="f">إلى<input type="date" id="to" value="${S.rf.to}"></label>
      <label class="f">المنطقة<select id="rr">${opts(uniq(S.customers.map(c => c.region)), S.rf.region, 'كل المناطق')}</select></label>
      ${isSup() ? '' : `<label class="f">التيم ليدر<select id="rl">${opts(uniq(S.customers.map(c => c.leader)), S.rf.leader, 'كل التيم ليدرز')}</select></label>`}</div>
      <div id="res" class="stack"></div>
      <div class="panel stack" ${isSup() ? 'hidden' : ''}><h2>جولة جديدة</h2><p class="soft">${S.round.start > '2000-01-01' ? `الجولة الحالية بدأت <span class="num">${esc(S.round.start)}</span>.` : 'لسه ما حددتش بداية جولة.'}
        بداية جولة جديدة بترجّع كل العملاء "لسه" عند المناديب، والأسعار القديمة بتفضل محفوظة.</p><button class="btn" id="round">ابدأ جولة جديدة من النهارده</button></div>`;
    $('#from').onchange = e => { if (e.target.value) { S.rf.from = e.target.value; watchResults(); } };
    $('#to').onchange = e => { if (e.target.value) { S.rf.to = e.target.value; S.rf.auto = false; watchResults(); } };
    $('#rr').onchange = e => { S.rf.region = e.target.value; fillResults(); };
    if ($('#rl')) $('#rl').onchange = e => { S.rf.leader = e.target.value; fillResults(); };
    $('#xl').onclick = exportExcel;
    $('#round').onclick = async () => {
      if (!confirm('تبدأ جولة جديدة من النهارده؟ كل العملاء هيرجعوا "لسه".')) return;
      try { await setDoc(doc(db, 'config', 'round'), { start: today() }); S.rf.from = today(); S.round = { start: today() }; resultsSub?.(); resultsSub = null; render(); toast('الجولة الجديدة بدأت'); }
      catch (e) { toast(explain(e), true); }
    };
    fillResults();
    if (!resultsSub) watchResults();
  }
  function fillResults() {
    const box = $('#res'); if (!box) return;
    const all = S.visits.filter(inScope), vs = latest(all), custs = S.customers.filter(inScope), seen = new Set(vs.map(v => v.code));
    if (!all.length) { box.innerHTML = '<div class="panel"><p>مفيش زيارات في الفترة دي. غيّر التاريخ أو الفلتر.</p></div>'; return; }
    const groups = uniq(custs.map(c => c.leader)).map(l => { const g = custs.filter(c => c.leader === l); return [l, g.filter(c => seen.has(c.code)).length, g.length]; });
    box.innerHTML = `<p>اتسجل <b>${fmt(seen.size)}</b> عميل من <b>${fmt(custs.length)}</b>. الأرقام من آخر زيارة لكل عميل.</p>
      <div class="scroll"><table><thead><tr><th>المنتج</th><th class="n">السعر الأكثر تكرارًا</th><th class="n">أقل</th><th class="n">متوسط</th><th class="n">أعلى</th><th class="n">عدد الأسعار</th><th class="n">غير متوفر</th></tr></thead><tbody>
      ${S.catalog.products.map(p => [p, stats(p, vs)]).filter(([p, s]) => p.active || s.n || s.na).map(([p, s]) => `<tr><td><i class="chip" style="background:${esc(p.color)}"></i>${pname(p.name)}</td>
        <td class="n">${s.n ? `<span class="mode">${fmt(s.mode)}</span>` : '-'}</td><td class="n">${s.n ? fmt(s.min) : '-'}</td><td class="n">${s.n ? fmt(s.avg) : '-'}</td><td class="n">${s.n ? fmt(s.max) : '-'}</td>
        <td class="n">${fmt(s.n)}</td><td class="n">${fmt(s.na)}</td></tr>`).join('')}</tbody></table></div>
      <h2>التغطية حسب التيم ليدر</h2><div class="scroll"><table><tbody>${groups.map(([l, d, t]) => `<tr><td>${esc(l)}</td><td class="n">${fmt(d)} من ${fmt(t)}</td><td style="width:45%"><div class="cover"><i style="width:${d / t * 100}%"></i></div></td></tr>`).join('')}</tbody></table></div>
      <h2>حسب المندوب</h2><div class="scroll"><table><thead><tr><th>المندوب</th><th class="n">عملاء اتزاروا</th><th class="n">زيارات</th><th class="n">النهارده</th><th class="n">آخر زيارة</th></tr></thead><tbody>${byRep(all).map(r => `<tr><td>${esc(r.name)}</td><td class="n">${fmt(r.custs)}</td><td class="n">${fmt(r.n)}</td><td class="n">${fmt(r.today)}</td><td class="n">${esc(r.last)}</td></tr>`).join('')}</tbody></table></div>
      <h2>آخر الزيارات</h2><div class="scroll"><table><thead><tr><th>التاريخ</th><th>العميل</th><th>المندوب</th>${active().map(p => `<th class="n pcol" style="--c:${esc(p.color)}">${pname(short(p.name))}</th>`).join('')}<th>ملاحظات</th><th></th></tr></thead><tbody>
      ${all.slice(0, 50).map(v => `<tr><td class="n">${esc(v.date)}</td><td>${esc(v.name)}<br><span class="soft num">${esc(v.code)}</span></td><td>${esc(v.byName)}</td>${active().map(p => `<td class="n">${v.prices[p.id] != null ? fmt(v.prices[p.id]) : v.na.includes(p.id) ? '<span class="soft">مفيش</span>' : '-'}</td>`).join('')}<td>${esc(v.note)}</td><td>${isAdmin() ? `<button class="btn danger small" data-del="${esc(v.id)}">امسح</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
      ${all.length > 50 ? `<p class="soft">معروض آخر 50 من ${fmt(all.length)} زيارة. الباقي في ملف الإكسيل.</p>` : ''}`;
    box.onclick = async e => {
      const id = e.target.dataset?.del; if (!id) return;
      const v = S.visits.find(x => x.id === id);
      if (!confirm(`تمسح زيارة ${v.name} يوم ${v.date} نهائيًا؟`)) return;
      try { await deleteDoc(doc(db, 'visits', id)); toast('الزيارة اتمسحت'); } catch (x) { toast(explain(x), true); }
    };
  }

  let xlsxReady;
  const loadXlsx = () => (xlsxReady ??= new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = 'xlsx.full.min.js';
    s.onload = () => ok(window.XLSX); s.onerror = () => { xlsxReady = null; no(new Error('ملف xlsx.full.min.js ما اتحملش')); };
    document.head.append(s);
  }));
  async function exportExcel() {
    const all = S.visits.filter(inScope);
    if (!all.length) return toast('مفيش زيارات في الفترة دي', true);
    let X; try { X = await loadXlsx(); } catch (e) { return toast(explain(e), true); }
    const ps = S.catalog.products.filter(p => p.active || all.some(v => v.prices[p.id] != null || v.na.includes(p.id)));
    const base = ['Code', 'Desc _ l5', 'Gov', 'Team Leader', 'Acc-Code', 'Type Customer', 'Customer name', 'Address'];
    const row = v => [v.code, v.region, v.gov, v.leader, v.acc, v.type, v.name, v.address, ...ps.map(p => v.prices[p.id] ?? (v.na.includes(p.id) ? 'غير متوفر' : null)), v.date, v.byName, v.note];
    const table = vs => [[...base, ...ps.map(p => p.en || p.name), 'Date', 'Surveyed by', 'Notes'], [...base.map(() => null), ...ps.map(p => p.name)], ...vs.map(row)];
    const vs = latest(all), wb = X.utils.book_new();
    const add = (name, rows, widths) => { const ws = X.utils.aoa_to_sheet(rows); ws['!cols'] = widths.map(wch => ({ wch })); X.utils.book_append_sheet(wb, ws, name); return ws; };
    const w = [11, 18, 24, 18, 13, 12, 28, 45, ...ps.map(() => 18), 12, 16, 30];
    add('Report', table(vs), w)['!autofilter'] = { ref: X.utils.encode_range({ s: { r: 1, c: 0 }, e: { r: vs.length + 1, c: w.length - 1 } }) };
    add('Summary', [['المنتج', 'السعر الأكثر تكرارًا', 'أقل', 'متوسط', 'أعلى', 'عدد الأسعار', 'غير متوفر'],
      ...ps.map(p => { const s = stats(p, vs); return [p.name, s.mode, s.min, s.n ? Math.round(s.avg * 100) / 100 : undefined, s.max, s.n, s.na]; })], [36, 20, 10, 10, 10, 13, 13]);
    add('All visits', table(all), w);
    X.writeFile(wb, `Price_Survey_${S.rf.from}_${S.rf.to}.xlsx`);
  }

  /* ---------- المنتجات ---------- */
  function productsView(m) {
    const line = p => `<div class="prod" data-id="${esc(p.id)}"><input type="color" aria-label="اللون" value="${esc(p.color)}"><input type="text" class="pn" aria-label="اسم المنتج" placeholder="اسم المنتج" value="${esc(p.name)}">
      <input type="text" class="pe" dir="ltr" aria-label="اسم عمود الإكسيل" placeholder="اسم عمود الإكسيل" value="${esc(p.en)}"><label class="check"><input type="checkbox" ${p.active ? 'checked' : ''}>يظهر في السيرفي</label></div>`;
    m.innerHTML = `<h1>المنتجات</h1><form class="panel stack"><label class="f">السعر المطلوب من المندوب<input name="pl" value="${esc(S.catalog.priceLabel)}" required></label>
      <div id="ps">${S.catalog.products.map(line).join('')}</div>
      <p class="soft">لو منتج وقف، شيل علامة "يظهر في السيرفي". أسعاره القديمة هتفضل في التقارير.</p>
      <div class="row"><button type="button" class="btn" id="addp">ضيف منتج</button><button class="btn main">احفظ المنتجات</button></div></form>`;
    $('form', m).oninput = () => (dirty = true);
    $('#addp').onclick = () => { $('#ps').insertAdjacentHTML('beforeend', line({ id: 'p' + Date.now().toString(36), name: '', en: '', color: '#2b7f93', active: true })); $('#ps').lastElementChild.querySelector('.pn').focus(); dirty = true; };
    $('form', m).onsubmit = async e => {
      e.preventDefault();
      const products = [...m.querySelectorAll('.prod')].map(d => ({ id: d.dataset.id, name: $('.pn', d).value.trim(), en: $('.pe', d).value.trim(), color: $('[type=color]', d).value, active: $('[type=checkbox]', d).checked }));
      if (products.some(p => !p.name)) return toast('فيه منتج من غير اسم', true);
      try { const cat = { priceLabel: e.target.pl.value.trim(), products }; await setDoc(doc(db, 'config', 'catalog'), cat); S.catalog = cat; dirty = false; toast('المنتجات اتحفظت'); }
      catch (x) { toast(explain(x), true); }
    };
  }

  /* ---------- المستخدمين ---------- */
  function usersView(m) {
    const keep = $('#nu') && Object.fromEntries(new FormData($('#nu')));
    m.innerHTML = `<h1>المستخدمين</h1><form id="nu" class="panel stack"><h2>ضيف مستخدم</h2><div class="row"><label class="f">الاسم<input name="name" required></label>
      <label class="f">اسم الدخول<input name="u" dir="auto" autocapitalize="none" autocomplete="off" maxlength="30" required></label>
      <label class="f">الصلاحية<select name="role"><option value="rep">مندوب</option><option value="supervisor">مشرف</option><option value="admin">مدير</option></select></label>
      <label class="f" id="nld" hidden>فريق مين<select name="leader">${uniq(S.customers.map(c => c.leader)).map(l => `<option>${esc(l)}</option>`).join('')}</select></label>
      <label class="f" id="npw" hidden>كلمة السر<input name="p" dir="ltr" minlength="6" autocomplete="new-password"></label></div>
      <p class="soft" id="nhint"></p><button class="btn main">ضيف المستخدم</button></form>
      <div class="panel stack"><h2>حسابات المشرفين</h2>${(() => { const ls = uniq(S.customers.map(c => c.leader)), have = new Set(S.users.filter(u => u.role === 'supervisor').map(u => u.leader)), miss = ls.filter(l => !have.has(l));
        return !ls.length ? '<p>ارفع ملف العملاء الأول علشان أسماء المشرفين تظهر.</p>'
          : miss.length ? `<p>هيتعمل حساب لكل مشرف من غير حساب (${fmt(miss.length)}): ${miss.map(esc).join('، ')}. كل واحد هيدخل باسمه وكلمة سر هتظهرلك مرة واحدة بس.</p><button class="btn main" id="mksup">اعمل حسابات المشرفين</button>`
          : '<p>كل المشرفين ليهم حسابات.</p>'; })()}<div id="supout" class="stack"></div></div>
      <div class="scroll"><table><thead><tr><th>الاسم</th><th>اسم الدخول</th><th>الصلاحية</th><th></th></tr></thead><tbody>${S.users.map(u => `<tr><td>${esc(u.name)}</td><td><bdi>${esc(showUser(u.email))}</bdi></td>
        <td>${ROLES[u.role] || 'مندوب'}${u.leader ? `<br><span class="soft">${esc(u.leader)}</span>` : ''}</td><td>${u.email === S.user.email ? '<span class="soft">حسابك</span>' : `<button class="btn small ${u.active ? 'danger' : ''}" data-u="${esc(u.email)}">${u.active ? 'وقّف الحساب' : 'فعّل الحساب'}</button>`}</td></tr>`).join('')}</tbody></table></div>`;
    if (keep) for (const [k, v] of Object.entries(keep)) $('#nu').elements[k].value = v;
    const syncRole = () => { const r = $('#nu').role.value, adm = r !== 'rep'; $('#npw').hidden = !adm; $('#nu').p.required = adm; $('#nld').hidden = r !== 'supervisor';
      $('#nhint').textContent = r === 'supervisor' ? 'المشرف بيشوف زيارات فريقه بس، وبيدخل باسمه وكلمة السر.' : adm ? 'المدير بيدخل باسم المستخدم وكلمة السر. سلّمه كلمة السر بنفسك، لأنها مش هتظهر تاني.' : 'مش لازم تضيف المناديب. أي حد يكتب اسمه في شاشة الدخول بيتعمله حساب مندوب لوحده. استخدم الفورم ده أساسًا لإضافة مدير.'; };
    $('#nu').role.onchange = syncRole; syncRole();
    $('#nu').onsubmit = async e => {
      e.preventDefault();
      const f = e.target, b = $('.main', f), email = toEmail(f.u.value), name = f.name.value.trim(), role = f.role.value;
      if (toEmail(f.u.value) === OWNER) return toast('الاسم admin محجوز للمدير الرئيسي. اختار اسم تاني.', true);
      if (!validUser(cleanUser(f.u.value))) return toast('اسم المستخدم من حرفين لـ 30 حرف، عربي أو إنجليزي، من غير رموز.', true);
      b.disabled = true;
      // تطبيق تاني مؤقت علشان إنشاء الحساب ما يخرجش المدير من حسابه
      const tmp = initializeApp(firebaseConfig, 'new-user-' + Date.now());
      try {
        const cred = await createUserWithEmailAndPassword(getAuth(tmp), email, role === 'admin' ? f.p.value : repPass(f.u.value));
        try { await setDoc(doc(db, 'users', email), role === 'supervisor' ? { name, role, active: true, leader: f.leader.value } : { name, role, active: true }); }
        catch (x) { await deleteUser(cred.user); throw x; }
        const nf = $('#nu'); if (nf) { nf.reset(); syncRole(); } toast(`${name} اتضاف`);
      } catch (x) { toast(explain(x), true); }
      finally { await deleteApp(tmp); const nb = $('#nu .main'); if (nb) nb.disabled = false; }
    };
    const mk = $('#mksup');
    if (mk) mk.onclick = async () => {
      const have = new Set(S.users.filter(u => u.role === 'supervisor').map(u => u.leader));
      const miss = uniq(S.customers.map(c => c.leader)).filter(l => !have.has(l));
      if (!confirm(`هيتعمل ${miss.length} حساب مشرف. كمّل؟`)) return;
      mk.disabled = true; mk.textContent = 'جاري العمل…';
      const abc = 'abcdefghjkmnpqrstuvwxyz23456789', made = [], fail = [];
      const tmp = initializeApp(firebaseConfig, 'sup-' + Date.now()), ta = getAuth(tmp);
      for (const l of miss) {
        const pass = [...crypto.getRandomValues(new Uint32Array(8))].map(x => abc[x % abc.length]).join('');
        if (!validUser(cleanUser(l))) { fail.push([l, 'الاسم فيه رموز أو أطول من 30 حرف']); continue; }
        try {
          const cred = await createUserWithEmailAndPassword(ta, toEmail(l), pass);
          try { await setDoc(doc(db, 'users', toEmail(l)), { name: l, role: 'supervisor', active: true, leader: l }); }
          catch (x) { await deleteUser(cred.user); throw x; }
          made.push([l, pass]);
        } catch (x) { fail.push([l, /email-already-in-use/.test(x.code || '') ? 'الاسم ده ليه حساب قبل كده' : explain(x)]); }
      }
      await deleteApp(tmp);
      const text = made.map(([l, p]) => `${l}\nاسم الدخول: ${l}\nكلمة السر: ${p}`).join('\n\n');
      const out = $('#supout'); if (!out) return;
      out.innerHTML = (made.length ? `<p class="err">انسخ كلمات السر دي دلوقتي وابعت لكل مشرف بتاعته. مش هتظهر تاني.</p>
        <div class="scroll"><table><thead><tr><th>المشرف واسم الدخول</th><th>كلمة السر</th></tr></thead><tbody>${made.map(([l, p]) => `<tr><td>${esc(l)}</td><td><span class="num" style="font-weight:650;font-size:1.05rem">${p}</span></td></tr>`).join('')}</tbody></table></div>
        <button class="btn" id="cpsup">انسخ الكل</button>` : '') + (fail.length ? `<p>ماتعملش: ${fail.map(([l, w]) => `${esc(l)} (${esc(w)})`).join('، ')}</p>` : '');
      const cp = $('#cpsup'); if (cp) cp.onclick = () => navigator.clipboard.writeText(text).then(() => toast('اتنسخ'), () => toast('النسخ ما اشتغلش. انسخهم بإيدك من الجدول.', true));
      mk.remove();
    };
    $('tbody', m).onclick = async e => {
      const id = e.target.dataset?.u; if (!id) return;
      try { await updateDoc(doc(db, 'users', id), { active: !S.users.find(u => u.email === id).active }); } catch (x) { toast(explain(x), true); }
    };
  }

  /* ---------- رفع ملف العملاء ---------- */
  function parseCustomers(X, buf) {
    const wb = X.read(buf, { type: 'array' });
    const rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames.find(n => n.trim().toLowerCase() === 'data') || wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
    const want = { code: 'code', region: 'desc _ l5', gov: 'gov', leader: 'team leader', acc: 'acc-code', type: 'type customer', name: 'customer name', address: 'address' };
    const head = (rows[0] || []).map(h => String(h).trim().toLowerCase());
    const idx = Object.fromEntries(Object.entries(want).map(([k, h]) => [k, head.indexOf(h)]));
    const miss = Object.entries(want).filter(([k]) => idx[k] < 0).map(([, h]) => h);
    if (miss.length) throw new Error('الأعمدة دي ناقصة في تابة Data: ' + miss.join(', '));
    const map = new Map(), leaders = new Map(); let merged = 0, skipped = 0;
    for (const r of rows.slice(1)) {
      const c = Object.fromEntries(Object.entries(idx).map(([k, i]) => [k, String(r[i] ?? '').replace(/\s+/g, ' ').trim()]));
      if (!c.code || !c.name) { if (r.some(x => String(x).trim())) skipped++; continue; }
      const lk = c.leader.toLowerCase(); if (!leaders.has(lk)) leaders.set(lk, c.leader); c.leader = leaders.get(lk);
      const old = map.get(c.code);
      if (old) { merged++; if (!old.type.split(' / ').includes(c.type)) old.type += ' / ' + c.type; } else map.set(c.code, c);
    }
    return { list: [...map.values()], merged, skipped };
  }
  function dataView(m) {
    m.innerHTML = `<h1>ملف العملاء</h1><div class="panel stack"><p>${S.customers.length ? `عندك دلوقتي <b>${fmt(S.customers.length)}</b> عميل. رفع ملف جديد هيستبدل القايمة، والزيارات القديمة هتفضل زي ما هي.` : 'ارفع ملف الإكسيل اللي فيه تابة Data.'}</p>
      <label class="f">ملف الإكسيل<input type="file" id="file" accept=".xlsx,.xls"></label><div id="pre" class="stack"></div></div>`;
    $('#file').onchange = async e => {
      const file = e.target.files[0]; if (!file) return;
      const pre = $('#pre'); pre.textContent = 'جاري قراءة الملف…';
      try {
        const { list, merged, skipped } = parseCustomers(await loadXlsx(), await file.arrayBuffer());
        if (!list.length) throw new Error('الملف مفيهوش عملاء');
        pre.innerHTML = `<p><b>${fmt(list.length)}</b> عميل جاهزين.${merged ? ` ${fmt(merged)} صف مكرر بنفس الكود اتدمجوا.` : ''}${skipped ? ` ${fmt(skipped)} صف من غير كود أو اسم اتسابوا.` : ''}</p>
          <p class="soft">أول عميل: ${esc(list[0].name)}، <span class="num">${esc(list[0].code)}</span></p><button class="btn main" id="up">ارفع القايمة</button>`;
        $('#up').onclick = async ev => {
          ev.target.disabled = true; ev.target.textContent = 'جاري الرفع…';
          try {
            const old = await getDoc(doc(db, 'config', 'customers')), version = Date.now().toString(36), chunks = Math.ceil(list.length / CHUNK), b = writeBatch(db);
            for (let i = 0; i < chunks; i++) b.set(doc(db, 'customers', `${version}_${i}`), { rows: list.slice(i * CHUNK, (i + 1) * CHUNK) });
            if (old.exists()) for (let i = 0; i < old.data().chunks; i++) b.delete(doc(db, 'customers', `${old.data().version}_${i}`));
            b.set(doc(db, 'config', 'customers'), { version, chunks, count: list.length, updatedAt: serverTimestamp() });
            await b.commit();
            toast(`${fmt(list.length)} عميل اترفعوا`); go('customers');
          } catch (x) { toast(explain(x), true); ev.target.disabled = false; ev.target.textContent = 'ارفع القايمة'; }
        };
      } catch (x) { pre.innerHTML = `<p class="err">${esc(x.message)}</p>`; }
    };
  }
}

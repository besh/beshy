// Beshy on a phone or tablet: queue, library, 3D review, compare, notes, concept art, new models. Talks only to server/beshy_phone.py.
import { View, toBlender } from '/view.js';
import { kv, readPicture, choosePictures, openPad, hidePad, padOpen, dropDrawing } from '/m/pad.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const I = {
  q: 'M4 6h16M4 12h16M4 18h10', lib: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9', back: 'M15 5l-7 7 7 7', pen: 'M4 20l1-4L16 5l3 3L8 19z',
  ok: 'M5 12.5l4.5 4.5L19 7', find: 'M17 11a6 6 0 11-12 0 6 6 0 0112 0zM20 20l-4.5-4.5', undo: 'M9 7L4 12l5 5M4 12h10a5 5 0 015 5', x: 'M6 6l12 12M18 6L6 18',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', down: 'M7 10l5 5 5-5', off: 'M3 9a14 14 0 0118 0M6.5 13a9 9 0 0111 0M10 17a3.5 3.5 0 014 0M4 4l16 16', plus: 'M12 5v14M5 12h14', art: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4', spin: 'M20 12a8 8 0 11-2.5-5.8M20 3v4h-4', bell: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4',
};
const ic = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}"/></svg>`;
const COLOR = { working: '#f5a02a', handed: '#b48cff', review: '#4fb3ff', notes: '#ff8a7a', approved: '#4cc38a', delivered: '#7d8089' };
const LABEL = { review: 'To review', working: 'AI working', approved: 'Approved', delivered: 'Picked up', notes: 'Notes on computer', handed: 'Handed off' };
// Tablets held sideways (and other big screens) get two panes at home and a side panel with more controls in the viewer.
const WIDE = matchMedia('(min-width: 900px) and (min-height: 560px)');
const RED = '#ff4d42', LIVE = ['queued', 'preparing', 'agent', 'exporting'];

const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('beshy.' + k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('beshy.' + k, JSON.stringify(v)); } catch (e) { /* storage is full or off */ } } };
const S = { me: null, feed: null, offline: false, search: '', status: '', project: store.get('project', ''), ai: store.get('ai', null), aiNew: store.get('aiNew', null), shown: 60 };

class Offline extends Error {}
async function api(path, body) {
  let r;
  try {
    r = await fetch(path, { method: body ? 'POST' : 'GET', headers: body ? { 'X-Beshy': '1', 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(body && (body.shots || body.image || body.refs) ? 120000 : 15000) });
  } catch (e) { throw new Offline('Can\'t reach your computer.'); }
  if ([502, 503, 504].includes(r.status)) throw new Offline('Can\'t reach Beshy on your computer.');
  const j = await r.json().catch(() => ({}));
  if (j.unpaired) { S.me = { paired: false }; closeViewer(); render(); }
  if (!r.ok) throw new Error(j.error || 'Something went wrong on the computer.');
  return j;
}
function toast(msg, bad) { const d = document.createElement('div'); d.textContent = msg; if (bad) d.className = 'bad'; $('#toast').append(d); setTimeout(() => d.remove(), bad ? 6500 : 3500); }
const fail = (e) => { console.error(e); toast(e.message || String(e), true); };

const asset = (id) => S.feed && S.feed.assets.find((a) => a.id === id);
const last = (a) => a.versions[a.versions.length - 1];
const fileUrl = (a, v, f) => `/files/${a.id}/versions/${v.id}/${f}?t=${v.t}`;
const thumb = (a, v) => (v ? `<img loading="lazy" src="${fileUrl(a, v, 'thumb.png')}" alt="">` : '');
const ago = (t) => { const m = Math.round((Date.now() / 1000 - t) / 60); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : m < 2880 ? 'yesterday' : `${Math.round(m / 1440)} days ago`; };
const mins = (s) => (s < 60 ? 'just started' : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min`);
const liveJob = (id) => S.feed && S.feed.jobs.find((j) => j.asset === id && LIVE.includes(j.status) && j.kind !== 'critique');
const go = (h) => { location.hash = h; };
const route = () => { const p = location.hash.replace(/^#\/?/, '').split('/'); return { page: ['library', 'm', 'new', 'draw'].includes(p[0]) ? p[0] : 'queue', id: p[1], tab: p[2] || '3d' }; };

// ------------------------------------------------------------------ pages
function render() {
  const el = $('#app'), r = route();
  if (S.me && !S.me.paired) return renderPair();
  if (!S.feed) {
    el.innerHTML = S.offline ? offline() : `<div class="empty" style="margin:auto"><img src="/m/icon-192.png" width="72" height="72" alt=""><b>Connecting to your computer</b></div>`;
    if (S.offline) $('#retry').onclick = () => start();
    return;
  }
  if (r.page === 'draw' || (r.page === 'new' && el.dataset.tab === 'new')) return;       // nothing here changes by itself, and a redraw would interrupt typing
  if (r.page === 'new') return newPage();
  const wide = WIDE.matches, tab = r.page === 'library' ? 'library' : r.page === 'm' ? (S.tab || 'queue') : 'queue', shows = wide ? 'home' : tab;
  S.tab = tab;
  const keep = el.dataset.tab === shows ? $$('.body', el).map((b) => b.scrollTop) : [], typing = document.activeElement && document.activeElement.id === 'find';
  if (typing && el.dataset.tab === shows) { $('#list').innerHTML = libraryList(); if (wide) $('#queue').innerHTML = queueList(); return bindLists(); }
  const n = S.feed.assets.filter((a) => a.status === 'review').length;
  el.dataset.tab = shows;
  if (wide) el.innerHTML = `<header class="bar">${LOGO}${projectPick()}<button class="btn pri sm" data-go="#/new">${ic('plus')}New model</button>${pcTag()}</header><div class="home"><main class="body" id="queue">${queueList()}</main><main class="body">${libraryPage()}</main></div>`;
  else {
    el.innerHTML = (tab === 'queue' ? `<header class="bar">${LOGO}${pcTag()}</header><main class="body">${queueList()}</main>` : `<header class="bar"><h1 class="g">Library</h1>${projectPick()}</header><main class="body">${libraryPage()}</main>`)
      + `<nav class="tabs"><button data-go="#/queue" class="${tab === 'queue' ? 'on' : ''}">${n ? `<em>${n}</em>` : ''}${ic('q')}Queue</button><button data-go="#/new">${ic('plus')}New</button>
    <button data-go="#/library" class="${tab === 'library' ? 'on' : ''}">${ic('lib')}Library</button></nav>`;
  }
  $$('.body', el).forEach((b, i) => { b.scrollTop = keep[i] || 0; });
  bindLists();
  if ($('#pcBtn')) $('#pcBtn').onclick = pcDialog;
  const f = $('#find');
  if (f) f.oninput = () => { S.search = f.value; S.shown = 60; $('#list').innerHTML = libraryList(); bindLists(); };
  const pj = $('#proj');
  if (pj) pj.onchange = () => { S.project = pj.value; store.set('project', S.project); S.shown = 60; render(); };
  $$('[data-st]').forEach((b) => (b.onclick = () => { S.status = b.dataset.st; S.shown = 60; render(); }));
}
function bindLists() {
  $$('[data-go]', $('#app')).forEach((b) => (b.onclick = () => go(b.dataset.go)));
  $$('[data-job]', $('#app')).forEach((b) => (b.onclick = () => jobDialog(b.dataset.job)));
  if ($('#moreCells')) $('#moreCells').onclick = () => { S.shown += 120; $('#list').innerHTML = libraryList(); bindLists(); };
}
const offline = () => `<div class="empty" style="margin:auto">${ic('off')}<b>Can't reach your computer</b>Check that the computer is awake with Beshy running, and that Tailscale is on, on this phone and on the computer.<br><br><button class="btn" id="retry" style="margin:auto">Try again</button></div>`;
const pcTag = () => `<button class="pc d" id="pcBtn"><i class="dot" style="background:${S.offline ? '#ff6a5f' : '#37c871'}"></i>${S.offline ? 'Reconnecting' : esc(S.feed.pc)}</button>`;

const LOGO = '<img src="/m/icon-192.png" width="30" height="30" alt=""><h1 class="g">Beshy</h1>';
function queueList() {
  const rev = S.feed.assets.filter((a) => a.status === 'review' && a.versions.length).sort((a, b) => last(b).created - last(a).created);
  const jobs = S.feed.jobs.filter((j) => LIVE.includes(j.status)), bad = S.feed.jobs.filter((j) => j.status === 'error');
  const row = (go, a, v, title, sub, end = '') => `<button class="row" ${go}>${v ? `<img class="th" src="${fileUrl(a, v, 'thumb.png')}" alt="">` : '<span class="th"></span>'}<span class="g"><b class="cut">${esc(title)}</b><span class="d cut" style="display:block">${sub}</span></span>${end}</button>`;
  let h = '';
  if (rev.length) {
    const a = rev[0], v = last(a);
    h += `<div class="lab">Ready for you (${rev.length})</div><button class="hero" data-go="#/m/${a.id}"><span class="im">${thumb(a, v)}</span><span class="ft"><span class="g"><b class="cut">${esc(a.name)} ${v.id}</b><span class="d">Finished ${ago(v.created)}</span></span><span class="btn pri sm">Review</span></span></button>`;
    h += rev.slice(1).map((x) => row(`data-go="#/m/${x.id}"`, x, last(x), `${x.name} ${last(x).id}`, `Finished ${ago(last(x).created)}`, `<i class="dot" style="background:${COLOR.review}"></i>`)).join('');
  }
  if (jobs.length) h += `<div class="lab">Working now (${jobs.length})</div>` + jobs.map((j) => { const a = asset(j.asset); return row(`data-job="${j.id}"`, a, a && last(a), `${a ? a.name : j.title} ${j.kind === 'critique' ? '' : j.version}`, `${esc(j.status === 'queued' ? 'Waiting in the queue' : j.phase)}, ${mins(j.elapsed)}`); }).join('');
  if (bad.length) h += `<div class="lab">Did not finish (${bad.length})</div>` + bad.map((j) => { const a = asset(j.asset); return row(`data-job="${j.id}"`, a, a && last(a), a ? a.name : j.title, `<span class="err">${esc(j.error)}</span>`); }).join('');
  if (!rev.length && !jobs.length && !bad.length) h += `<div class="empty">${ic('ok')}<b>Nothing is waiting for you</b>Open a model from the library to mark it up. New versions show up here.</div>`;
  return h;
}
function inProject() { return S.feed.assets.filter((a) => a.versions.length && (!S.project || a.project === S.project)); }
function libraryList() {
  const q = S.search.trim().toLowerCase();
  const l = inProject().filter((a) => (!S.status || a.status === S.status) && (!q || (a.name + ' ' + a.folder).toLowerCase().includes(q)));
  if (!l.length) return `<div class="empty">${ic('find')}<b>No models here</b>${q ? 'Try another word.' : 'Pick another filter or project.'}</div>`;
  return `<div class="grid">${l.slice(0, S.shown).map((a) => `<button class="cell" data-go="#/m/${a.id}"><span class="im">${thumb(a, last(a))}</span><span class="n">${a.status ? `<i class="dot" title="${esc(LABEL[a.status] || '')}" style="background:${COLOR[a.status]}"></i>` : ''}<span class="cut">${esc(a.name)}</span></span></button>`).join('')}</div>
    ${l.length > S.shown ? `<button class="btn wide" id="moreCells" style="margin-top:14px">Show more (${l.length - S.shown})</button>` : ''}`;
}
const projectOptions = (id) => S.feed.projects.map((p) => `<option value="${esc(p.id)}" ${p.id === id ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
function projectPick() {
  if (S.project && !S.feed.projects.some((p) => p.id === S.project)) S.project = '';
  return S.feed.projects.length ? `<select class="proj" id="proj" aria-label="Project"><option value="">All projects</option>${projectOptions(S.project)}</select>` : '';
}
function libraryPage() {
  const all = inProject(), count = {};
  for (const a of all) if (a.status) count[a.status] = (count[a.status] || 0) + 1;
  if (S.status && !count[S.status]) S.status = '';
  return `<label class="srch">${ic('find')}<input id="find" type="search" placeholder="Search ${all.length} models" value="${esc(S.search)}" autocomplete="off" enterkeyhint="search"></label>
    <div class="chips"><button class="chip ${S.status ? '' : 'on'}" data-st="">All</button>${Object.keys(LABEL).filter((k) => count[k]).map((k) => `<button class="chip ${S.status === k ? 'on' : ''}" data-st="${k}">${LABEL[k]} ${count[k]}</button>`).join('')}</div>
    <div id="list">${libraryList()}</div>`;
}

// ------------------------------------------------------------------ dialogs
function dialog(html) {
  const d = $('#dlg');
  d.innerHTML = `<div role="dialog" aria-modal="true">${html}</div>`; d.hidden = false;
  d.onclick = (e) => { if (e.target === d || e.target.closest('[data-x]')) closeDialog(); };
  return d;
}
function closeDialog() { $('#dlg').hidden = true; $('#dlg').innerHTML = ''; }
function jobDialog(id) {
  const j = S.feed.jobs.find((x) => x.id === id);
  if (!j) return;
  const a = asset(j.asset), live = LIVE.includes(j.status);
  const d = dialog(`<h2>${esc(a ? a.name : j.title)}</h2><div class="d">${live ? `${esc(j.phase)}. ${mins(j.elapsed)}${j.provider ? `, ${esc(j.provider)}` : ''}` : `<span class="err">${esc(j.error)}</span>`}</div>
    ${a && a.versions.length ? '<button class="btn wide" id="jOpen">Open the current version</button>' : ''}
    ${live ? '<button class="btn wide err" id="jStop">Stop this job</button>' : j.kind !== 'sketch' ? '<button class="btn pri wide" id="jRetry">Try again</button>' : '<button class="btn pri wide" id="jRow" hidden>Edit it and try again</button>'}<button class="btn wide" data-x>Close</button>`);
  if ($('#jOpen', d)) $('#jOpen', d).onclick = () => { closeDialog(); go('#/m/' + a.id); };
  // A build that failed can be edited and sent again: its drawings and pictures were kept on this device.
  if (j.kind === 'sketch' && !live) kv.get('sent.' + j.asset).then((x) => { if (x && $('#jRow')) { $('#jRow').hidden = false; $('#jRow').onclick = async () => { await restoreNew(x); closeDialog(); go('#/new'); }; } });
  if ($('#jRetry', d)) $('#jRetry', d).onclick = () => api(`/api/jobs/${id}/retry`, {}).then(() => { closeDialog(); toast('Started again.'); return poll(true); }).catch(fail);
  if ($('#jStop', d)) $('#jStop', d).onclick = (e) => {
    const b = e.currentTarget;
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to stop it. Its work is lost.'; return; }
    api(`/api/jobs/${id}/cancel`, {}).then(async () => {
      closeDialog();
      const x = j.kind === 'sketch' && !hasNew() && await kv.get('sent.' + j.asset);
      if (x) await restoreNew(x);
      toast(x ? 'Stopped. Your drawings are back under New.' : 'Stopped.'); return poll(true);
    }).catch(fail);
  };
}
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// From the Home Screen, iOS draws the page under the status bar but still reports it that much too short, which leaves an
// empty strip at the bottom. When the missing height is exactly the status bar's, the layout is stretched to the real edge.
function fillScreen() {
  const st = parseFloat(getComputedStyle($('#app')).paddingTop) || 0, wide = innerWidth > innerHeight;
  const full = wide ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height), gap = full - innerHeight;
  document.documentElement.style.setProperty('--gap', apple && standalone() && st > 0 && Math.abs(gap - st) <= 4 ? gap + 'px' : '0px');
}
fillScreen();
for (const ev of ['resize', 'orientationchange', 'pageshow']) window.addEventListener(ev, () => { fillScreen(); setTimeout(fillScreen, 350); });
let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; });
async function pcDialog() {
  let sub = null;
  const can = isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (can) sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  const on = sub && S.me.push && Notification.permission === 'granted';
  const why = !isSecureContext ? 'Notifications need the Tailscale address. This phone is on the plain Wi-Fi one.' : apple && !standalone() ? 'On iPhone, notifications work after you add Beshy to your Home Screen: Share, then Add to Home Screen.' : can ? '' : 'This browser can\'t show notifications.';
  const d = dialog(`<h2>${esc(S.feed.pc)}</h2><div class="d">Paired as ${esc(S.me.name)}, over ${location.protocol === 'https:' ? 'Tailscale' : 'Wi-Fi'}. Beshy ${esc(S.me.version)}.</div>
    ${why ? `<div class="tip">${why}</div>` : `<button class="btn wide ${on ? '' : 'pri'}" id="pPush">${ic('bell')}${on ? 'Turn notifications off' : 'Notify me when a model is ready'}</button>`}
    ${installEvent && !standalone() ? '<button class="btn wide" id="pInst">Add Beshy to the home screen</button>' : ''}
    <button class="btn wide err" id="pOut">Unpair this phone</button><button class="btn wide" data-x>Close</button>`);
  if ($('#pInst', d)) $('#pInst', d).onclick = () => { installEvent.prompt(); installEvent = null; closeDialog(); };
  if ($('#pPush', d)) $('#pPush', d).onclick = () => setPush(!on, sub).then(closeDialog).catch(fail);
  $('#pOut', d).onclick = async (e) => {
    const b = e.currentTarget;
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to unpair'; return; }
    try { if (sub) await sub.unsubscribe(); await api('/api/unpair', {}); closeDialog(); S.feed = null; S.me = { paired: false }; render(); } catch (err) { fail(err); }
  };
}
async function setPush(on, sub) {
  if (!on) { if (sub) await sub.unsubscribe(); await api('/api/push', {}); S.me.push = false; return toast('Notifications are off.'); }
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked for Beshy in this phone\'s settings.');
  const reg = await navigator.serviceWorker.ready;
  const raw = Uint8Array.from(atob(S.me.vapid.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  if (sub) await sub.unsubscribe();
  sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
  await api('/api/push', { endpoint: sub.endpoint });
  S.me.push = true;
  toast('Notifications are on. A test one is on its way.');
}

// ------------------------------------------------------------------ pairing
const secret = () => (location.hash.match(/^#pair=([\w-]+)$/) || [])[1];
const deviceName = () => { const u = navigator.userAgent, m = u.match(/Android[^;]*; ([^;)]+?)(?: Build|\))/); return apple ? (/iPad|Mac/.test(u) ? 'iPad' : 'iPhone') : m && m[1].length > 1 ? m[1] : /Android/.test(u) ? 'Android phone' : /Windows/.test(u) ? 'Windows browser' : 'Phone'; };
async function renderPair() {
  const el = $('#app'), sec = secret();
  delete el.dataset.tab;
  const head = '<img src="/m/icon-192.png" width="62" height="62" alt="">';
  const home = apple && !standalone() ? '<div class="tip"><b>Want it on your Home Screen, with notifications?</b><br>Do that first: tap Share, then Add to Home Screen. Open Beshy from there and type the number your computer shows. iPhone keeps the two apart, so a pairing made here does not carry over.</div>' : '';
  if (sec) {
    let info;
    try { info = await api('/api/pair/check', { secret: sec }); } catch (e) { if (secret() === sec) { history.replaceState(null, '', '#/'); toast(e.message, true); renderPair(); } return; }
    el.innerHTML = `<main class="pairp">${head}<h1>Pair with ${esc(info.pc)}</h1><div class="d" style="font-size:15px">Check that your computer shows this same number.</div>
      <div class="code">${info.code.slice(0, 3)} ${info.code.slice(3)}</div><button class="btn pri wide" id="doPair">Pair this phone</button>${home}</main>`;
    $('#doPair').onclick = () => doPair({ secret: sec });
    return;
  }
  if ($('#codeIn')) return;
  el.innerHTML = `<main class="pairp">${head}<h1>Pair with your computer</h1><div class="d" style="font-size:15px">On your computer, open Beshy, press the phone button at the top and choose Pair a phone. Then type the number it shows.</div>
    <input class="codein" id="codeIn" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000 000" aria-label="Pairing number"><button class="btn pri wide" id="doPair">Pair this phone</button>${home}</main>`;
  const inp = $('#codeIn');
  inp.oninput = () => { const v = inp.value.replace(/\D/g, '').slice(0, 6); inp.value = v.length > 3 ? v.slice(0, 3) + ' ' + v.slice(3) : v; };
  $('#doPair').onclick = () => { const code = inp.value.replace(/\D/g, ''); if (code.length !== 6) return toast('The number has six digits.', true); doPair({ code }); };
  inp.onkeydown = (e) => { if (e.key === 'Enter') $('#doPair').click(); };
}
async function doPair(b) {
  const btn = $('#doPair'); btn.disabled = true;
  try {
    await api('/api/pair', { ...b, name: deviceName() });
    history.replaceState(null, '', '#/queue');
    await start();
    toast('Paired with your computer.');
  } catch (e) { btn.disabled = false; fail(e); }
}

// ------------------------------------------------------------------ viewer
const V = { view: null, view2: null, id: '', vid: '', cmp: '', tab: '', url: '', url2: '', pct: 50, notes: [], instr: '', drawing: true, open: false, W: 1, H: 1, stroke: null, sending: false };
const stage = $('#stage'), gl = $('#gl'), gl2 = $('#gl2'), ov = $('#ov');
const dpr = () => Math.min(window.devicePixelRatio || 1, 2);
const HEAVY = 30 * 1024 * 1024;

function ensureView() {
  if (V.view) return;
  V.view = new View(gl);
  V.view.showGrid = false;
  V.view.onCamera = () => { if (V.tab === 'cmp' && V.view2) V.view2.request(); paint(); };
  new ResizeObserver(measure).observe(stage);
  measure();
}
function measure() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (w < 2 || h < 2 || !V.view || (w === V.W && h === V.H)) return;
  V.W = w; V.H = h;
  ov.width = w * dpr(); ov.height = h * dpr();
  V.view.resize(w, h); if (V.view2) V.view2.resize(w, h);
  paint();
}
function closeViewer() { $('#viewer').hidden = true; if (V.view) V.view.setSpin(false); V.tab = ''; V.id = ''; }
const draftKey = () => `draft.${V.id}.${V.vid}`;
const saveDraft = () => { const has = V.notes.length || V.instr.trim(); if (has) store.set(draftKey(), { notes: V.notes, instr: V.instr }); else localStorage.removeItem('beshy.' + draftKey()); };

async function openViewer(id, tab) {
  const a = asset(id);
  if (!a || !a.versions.length) { toast('That model is not in the library any more.', true); return go('#/queue'); }
  $('#viewer').hidden = false;
  ensureView(); measure();
  if (V.id !== id) { V.id = id; V.vid = last(a).id; V.cmp = ''; V.url = ''; V.open = false; V.pct = 50; loadDraft(); V.view.clear(); }
  if (tab === 'mark' && V.tab !== 'mark') { V.drawing = true; V.view.setSpin(false); }
  V.tab = tab;
  chrome();
  await loadModels();
}
function loadDraft() { const d = store.get(draftKey(), {}); V.notes = d.notes || []; V.instr = d.instr || ''; }
function pickVersion(vid) { V.vid = vid; V.cmp = ''; loadDraft(); chrome(); loadModels().catch(fail); }

async function loadModels(force) {
  const a = asset(V.id), v = a.versions.find((x) => x.id === V.vid), box = $('#vLoad'), url = fileUrl(a, v, 'model.glb');
  if (V.url !== url) {
    if (v.bytes > HEAVY && !force && !store.get('heavy.' + url, false)) {
      box.hidden = false;
      box.innerHTML = `<b>This is a big model</b><span class="d">${Math.round(v.bytes / 1048576)} MB to download, and it may be slow on a phone.</span><button class="btn pri" id="anyway">Open it</button>`;
      $('#anyway').onclick = () => { store.set('heavy.' + url, true); loadModels(true).catch(fail); };
      return;
    }
    V.url = url; box.hidden = false;
    box.innerHTML = '<span class="d">Loading the model</span><span class="pg"><i style="width:0"></i></span>';
    try {
      const bar = $('.pg i', box);
      const ok = await V.view.load(url, (e) => { bar.style.width = Math.min(100, e.loaded / Math.max(v.bytes, 1) * 100) + '%'; });
      if (ok === false) return;
    } catch (e) {
      if (V.url === url) { V.url = ''; box.innerHTML = '<b>The model did not load</b><button class="btn" id="again">Try again</button>'; $('#again').onclick = () => loadModels(true).catch(fail); }
      throw new Error('The model did not load.');
    }
    if (V.url !== url) return;
    box.hidden = true;
    V.view.frame('persp');
    if (V.vid === last(a).id && a.status === 'review') { api(`/api/assets/${a.id}/update`, { seen: V.vid }).then(() => poll(true)).catch(() => {}); }
  }
  const on = V.tab === 'cmp' && V.cmp;
  gl2.style.display = on ? 'block' : 'none';
  wipe();
  if (!on) return;
  if (!V.view2) { V.view2 = new View(gl2, V.view); V.view2.showGrid = false; V.view2.renderer.setSize(V.W, V.H, false); }
  const c = a.versions.find((x) => x.id === V.cmp), u2 = fileUrl(a, c, 'model.glb');
  if (V.url2 !== u2) { V.url2 = u2; try { await V.view2.load(u2); } catch (e) { V.url2 = ''; throw new Error(`${V.cmp} did not load.`); } }
  V.view2.render();
}
function wipe() {
  const on = V.tab === 'cmp' && !!V.cmp, num = (x) => +String(x || 'V0').slice(1), curLeft = num(V.vid) < num(V.cmp);
  $('#wipe').hidden = !on;
  const L = `inset(0 ${100 - V.pct}% 0 0)`, R = `inset(0 0 0 ${V.pct}%)`;
  gl.style.clipPath = on ? (curLeft ? L : R) : ''; gl2.style.clipPath = on ? (curLeft ? R : L) : '';
  if (!on) return;
  $('#wipe').style.setProperty('--x', V.pct + '%');
  $('#wGrab').setAttribute('aria-valuenow', Math.round(V.pct));
  // The version being compared against can be changed from its own label, on whichever side it is.
  const l = $('.pill.l'), r = $('#wR');
  l.classList.toggle('r', curLeft); l.classList.toggle('l', !curLeft); r.classList.toggle('r', !curLeft); r.classList.toggle('l', curLeft);
  $('#wL').textContent = V.cmp + (asset(V.id).versions.length > 2 ? ' ▾' : ''); r.textContent = V.vid;
}
{
  const gr = $('#wGrab'), at = (p) => { V.pct = Math.max(0, Math.min(100, p)); wipe(); };
  gr.addEventListener('pointerdown', (e) => { e.preventDefault(); gr.setPointerCapture(e.pointerId); });
  gr.addEventListener('pointermove', (e) => { if (gr.hasPointerCapture(e.pointerId)) at((e.clientX - stage.getBoundingClientRect().left) / V.W * 100); });
  gr.addEventListener('keydown', (e) => { const d = { ArrowLeft: -3, ArrowRight: 3 }[e.key]; if (d) { e.preventDefault(); at(V.pct + d); } });
}

// The bars around the picture, for the tab that is open.
function chrome() {
  const a = asset(V.id), mark = V.tab === 'mark', others = a.versions.filter((x) => x.id !== V.vid);
  if (!others.find((x) => x.id === V.cmp)) { const i = a.versions.findIndex((x) => x.id === V.vid); V.cmp = (a.versions[i - 1] || others[0] || {}).id || ''; }
  if (V.tab === 'cmp' && !V.cmp) V.tab = '3d';
  $('#vName').textContent = a.name;
  $('#vVer').innerHTML = `${V.vid}${V.vid === last(a).id && a.versions.length > 1 ? ', newest' : ''}${mark || a.versions.length < 2 ? '' : ' ▾'}`;
  $('#vPick').innerHTML = a.versions.map((x) => `<option value="${x.id}" ${x.id === V.vid ? 'selected' : ''}>${x.id}${x.title ? ' - ' + esc(x.title.slice(0, 50)) : ''}</option>`).reverse().join('');
  $('#vPick').disabled = mark || a.versions.length < 2;
  $('#wPick').innerHTML = others.map((x) => `<option ${x.id === V.cmp ? 'selected' : ''}>${x.id}</option>`).join('');
  $('#vSeg').hidden = mark && !WIDE.matches;
  $$('#vSeg button').forEach((b) => { b.classList.toggle('on', b.dataset.t === V.tab); b.disabled = b.dataset.t === 'cmp' && !others.length; });
  $('#vUndo').hidden = !mark; $('#drawSeg').hidden = !mark; $('#vFrame').hidden = mark && V.drawing;
  $$('#drawSeg button').forEach((b) => b.classList.toggle('on', (b.dataset.d === 'draw') === V.drawing));
  wipe(); sheet(); viewTools(); paint();
}
function sheet() {
  const a = asset(V.id), v = a.versions.find((x) => x.id === V.vid), el = $('#sheet'), newest = V.vid === last(a).id, job = liveJob(a.id);
  if (V.tab === 'mark') return markSheet(el);
  const wide = WIDE.matches, draft = V.notes.length || V.instr.trim(), ok = newest && ['approved', 'delivered'].includes(a.status);
  const text = v.summary;
  el.innerHTML = `${job ? `<div style="display:flex;align-items:center;gap:9px;margin-bottom:10px"><i class="dot" style="background:var(--a)"></i><span class="g cut">${job.version}: ${esc(job.phase)}, ${mins(job.elapsed)}</span></div>` : ''}
    ${V.tab === 'cmp' ? '<div class="d">Drag the handle to wipe between versions. Turning the model turns both.</div>' : `<b>${text ? 'What changed' : v.title === 'Imported' ? 'Imported model' : esc(v.title || 'First version')}</b><div class="sum ${V.open ? 'open' : ''}" id="sum">${esc(text || (v.created ? 'Added ' + ago(v.created) : ''))}</div>${text ? `<button class="more" id="sMore">${V.open ? 'Show less' : 'Show all'}</button>` : ''}`}
    ${wide && a.versions.length > 1 ? `<div class="lab">Versions</div><div class="vers">${[...a.versions].reverse().map((x) => `<button data-v="${x.id}" class="${x.id === V.vid ? 'on' : ''}">${thumb(a, x)}<span class="g"><b>${x.id}</b><span class="d cut" style="display:block">${esc(x.title || (x.created ? ago(x.created) : ''))}</span></span></button>`).join('')}</div>` : ''}
    ${V.tab === 'cmp' && !wide ? '' : (wide ? '<div class="lab">Concept art</div>' : '') + artRow(a.refs || [])}
    ${wide ? `<button class="btn wide" id="bFrom" style="margin-top:16px">${ic('plus')}New model in this style</button>` : ''}
    <div class="two"><button class="btn" id="bMark">${ic('pen')}${draft ? 'Finish notes' : 'Mark up'}</button>${newest ? `<button class="btn ${ok ? 'ok' : 'pri'}" id="bOk" ${job ? 'disabled' : ''}>${ic('ok')}${ok ? 'Approved' : 'Approve'}</button>` : `<button class="btn" id="bNew">Go to ${last(a).id}</button>`}</div>`;
  const s = $('#sum'), m = $('#sMore');
  if (m) { if (!V.open && s.scrollHeight <= s.clientHeight + 2) m.hidden = true; m.onclick = () => { V.open = !V.open; sheet(); }; }
  bindArt(el, a);
  $$('[data-v]', el).forEach((b) => (b.onclick = () => pickVersion(b.dataset.v)));
  if ($('#bFrom')) $('#bFrom').onclick = async () => { await newReady; NEW.like = [{ asset: a.id, version: V.vid }]; if (a.project) NEW.project = a.project; keepNew(); go('#/new'); };
  $('#bMark').onclick = () => go(`#/m/${a.id}/mark`);
  if ($('#bNew')) $('#bNew').onclick = () => pickVersion(last(a).id);
  if ($('#bOk')) $('#bOk').onclick = async () => {
    try { await api(`/api/assets/${a.id}/update`, { approved: ok ? '' : V.vid, seen: V.vid }); await poll(true); toast(ok ? 'Approval taken back.' : `${a.name} ${V.vid} is approved.`); } catch (e) { fail(e); }
  };
}
$('#vBack').innerHTML = ic('back'); $('#vUndo').innerHTML = ic('undo'); $('#vFrame').innerHTML = ic('fit');
$('#vBack').onclick = () => { if (V.tab === 'mark') { saveDraft(); return go('#/m/' + V.id); } go('#/' + (S.tab || 'queue')); };
$('#vFrame').onclick = () => V.view.frame('persp');
$('#vPick').onchange = (e) => pickVersion(e.target.value);
$('#wPick').onchange = (e) => { V.cmp = e.target.value; chrome(); loadModels().catch(fail); };
$$('#vSeg button').forEach((b) => (b.onclick = () => go(`#/m/${V.id}${b.dataset.t === '3d' ? '' : '/' + b.dataset.t}`)));
$$('#drawSeg button').forEach((b) => (b.onclick = () => { V.drawing = b.dataset.d === 'draw'; chrome(); }));
$('#vUndo').onclick = () => {
  const n = V.notes[V.notes.length - 1];
  if (!n) return toast('Nothing to undo.');
  if (n.strokes.length > 1) n.strokes.pop(); else V.notes.pop();
  renumber(); saveDraft(); chrome();
};

// ------------------------------------------------------------------ marks
// Points are stored as offsets from the picture's centre in units of its height, like on the computer, so they survive a resize.
const toU = (x, y) => [(x - V.W / 2) / V.H, (y - V.H / 2) / V.H], fromU = (u, w, h) => [u[0] * h + w / 2, u[1] * h + h / 2];
const sameCam = (a, b) => { const d3 = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), d = d3(a.pos, a.target) || 1; return d3(a.pos, b.pos) < d * 2e-3 && d3(a.target, b.target) < d * 2e-3; };
const renumber = () => V.notes.forEach((n, i) => { n.n = i + 1; });
const pickAt = (x, y) => V.view.pick(x / V.W * 2 - 1, 1 - y / V.H * 2);
function drawStroke(c, pts, w, h, k) {
  c.lineCap = c.lineJoin = 'round'; c.beginPath();
  pts.forEach((u, i) => { const p = fromU(u, w, h); if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); });
  c.lineWidth = 7 * k; c.strokeStyle = 'rgba(15,15,18,.45)'; c.stroke(); c.lineWidth = 4 * k; c.strokeStyle = RED; c.stroke();
}
function paintMarks(c, w, h, k, cam) {
  for (const n of V.notes) {
    let p = null;
    if (sameCam(n.cam, cam)) {
      for (const s of n.strokes) if (s.length > 1) drawStroke(c, s, w, h, k);
      p = fromU(n.strokes[0][0], w, h);
    } else if (n.world) { const q = V.view.project(n.world); if (!q.behind) p = [(q.x * 0.5 + 0.5) * w, (0.5 - q.y * 0.5) * h]; }
    if (!p) continue;
    const r = 14 * k, x = Math.max(r + 2, Math.min(w - r - 2, p[0])), y = Math.max(r + 2, Math.min(h - r - 2, p[1]));
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = RED; c.fill(); c.lineWidth = 2 * k; c.strokeStyle = '#fff'; c.stroke();
    c.fillStyle = '#fff'; c.font = `700 ${15 * k}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(n.n, x, y + k * 0.5);
  }
}
function paint() {
  const c = ov.getContext('2d'); c.clearRect(0, 0, ov.width, ov.height);
  if (V.tab !== 'mark') return;
  paintMarks(c, ov.width, ov.height, dpr(), V.view.getCam());
  if (V.stroke && V.stroke.pts.length > 1) drawStroke(c, V.stroke.pts, ov.width, ov.height, dpr());
}
const xy = (e) => { const r = ov.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
// While drawing, one finger (or the mouse) draws and two fingers turn and zoom. Once a pencil has been used, only the pencil
// draws and fingers always turn. Listening on the stage lets a touch be taken or left to the 3D controls underneath.
let pencil = false;
stage.addEventListener('touchmove', (e) => { if (V.stroke) e.preventDefault(); }, { passive: false, capture: true });
stage.addEventListener('pointerdown', (e) => {
  if (e.replay || V.tab !== 'mark' || !V.drawing || e.target !== gl || !$('#vLoad').hidden) return;
  const pen = e.pointerType === 'pen', s = V.stroke;
  if (pen && !pencil) { pencil = true; toast('The pencil draws, fingers turn the model.'); }
  if (s && s.pen) return e.stopPropagation();       // a palm resting on the glass
  if (s && !pen) {                                  // a second finger: hand both to the 3D controls
    V.stroke = null; paint();
    const r = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: s.id, pointerType: e.pointerType, clientX: s.at[0], clientY: s.at[1] });
    r.replay = true; gl.dispatchEvent(r);
    return;
  }
  if (pencil && e.pointerType === 'touch') return;
  if (e.pointerType === 'mouse' && e.button) return;
  e.preventDefault(); e.stopPropagation(); gl.setPointerCapture(e.pointerId);
  if (document.activeElement) document.activeElement.blur();
  V.view.controls.enabled = !pen;
  const p = xy(e); V.stroke = { id: e.pointerId, pen, pts: [toU(...p)], from: p, at: [e.clientX, e.clientY], far: 0 };
}, true);
stage.addEventListener('pointermove', (e) => {
  if (!V.stroke || V.stroke.id !== e.pointerId) return;
  e.stopPropagation(); V.stroke.at = [e.clientX, e.clientY];
  for (const ev of (e.getCoalescedEvents ? e.getCoalescedEvents() : [e])) { const p = xy(ev); V.stroke.far = Math.max(V.stroke.far, Math.hypot(p[0] - V.stroke.from[0], p[1] - V.stroke.from[1])); V.stroke.pts.push(toU(...p)); }
  paint();
}, true);
stage.addEventListener('pointercancel', (e) => { if (V.stroke && V.stroke.id === e.pointerId) { V.stroke = null; V.view.controls.enabled = true; paint(); } }, true);
stage.addEventListener('pointerup', (e) => {
  const s = V.stroke;
  if (!s || s.id !== e.pointerId) return;
  e.stopPropagation(); V.view.controls.enabled = true;
  V.stroke = null;
  const tap = s.far < 8, pts = tap ? [s.pts[0]] : s.pts.filter((p, i, l) => i % 2 === 0 || i === l.length - 1), P = pts.map((u) => fromU(u, V.W, V.H));
  const mid = [P.reduce((a, p) => a + p[0], 0) / P.length, P.reduce((a, p) => a + p[1], 0) / P.length];
  let hit = null;
  for (const c of tap ? [P[0]] : [mid, P[0], P[P.length >> 1]]) if ((hit = pickAt(...c))) break;
  if (tap && !hit) { paint(); return toast('Tap on the model, or circle the part you mean.'); }
  const cam = V.view.getCam(), prev = V.notes[V.notes.length - 1];
  // A second stroke drawn before the note has words belongs to the same note (an X, an arrow head).
  if (prev && !tap && prev.kind === 'pen' && !prev.text && Date.now() - prev.at < 1500 && sameCam(prev.cam, cam)) { prev.strokes.push(pts); prev.at = Date.now(); saveDraft(); return paint(); }
  V.notes.push({ n: 0, kind: tap ? 'pin' : 'pen', strokes: [pts], text: '', cam, at: Date.now(), world: hit ? hit.point : null, anchor: hit ? { object: hit.object, point: toBlender(hit.point).map((x) => +x.toFixed(4)) } : null });
  renumber(); saveDraft(); chrome();
}, true);

const aiNow = (build) => {
  const o = S.me.ai; let c = build ? S.aiNew : S.ai;
  const p = c && o.providers.find((x) => x.id === c.provider);
  if (!p || !p.models.find((m) => m.id === c.model)) c = build ? o.build : o.current;
  if (!c) return null;
  const q = o.providers.find((x) => x.id === c.provider);
  return { ...c, label: `${((q && q.models.find((m) => m.id === c.model)) || {}).label || c.model}, ${c.effort}` };
};
function markSheet(el) {
  const n = V.notes.length, ai = aiNow(), had = document.activeElement && document.activeElement.dataset.n;
  el.innerHTML = `${V.notes.map((x, i) => `<div class="note"><span class="num">${x.n}</span><textarea rows="1" data-n="${i}" placeholder="What should change here?" enterkeyhint="done">${esc(x.text)}</textarea><button class="ib" data-del="${i}" aria-label="Remove note ${x.n}">${ic('x')}</button></div>`).join('')}
    <div class="note"><textarea rows="1" id="mInstr" placeholder="${n ? 'Anything about the whole model? (optional)' : 'Circle a part above, or write about the whole model'}">${esc(V.instr)}</textarea></div>
    ${artRow(asset(V.id).refs || [])}
    ${aiButton('mAi', ai)}
    <button class="btn pri wide" id="mSend"></button>`;
  const btn = () => { const b = $('#mSend'); b.textContent = V.sending ? 'Sending' : n ? `Send ${n} note${n === 1 ? '' : 's'}` : 'Send'; b.disabled = V.sending || !ai || (!n && !V.instr.trim()); };
  $$('[data-n]', el).forEach((t) => { t.oninput = () => { V.notes[t.dataset.n].text = t.value; saveDraft(); }; t.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); t.blur(); } }; });
  $('#mInstr').oninput = (e) => { V.instr = e.target.value; saveDraft(); btn(); };
  $$('[data-del]', el).forEach((b) => (b.onclick = () => { V.notes.splice(+b.dataset.del, 1); renumber(); saveDraft(); chrome(); }));
  bindArt(el, asset(V.id));
  $('#mAi').onclick = () => aiDialog(); $('#mSend').onclick = () => send().catch(fail);
  btn();
  if (had) { const t = $(`[data-n="${had}"]`); if (t) t.focus(); }
  el.scrollTop = n > 1 ? el.scrollHeight : 0;
}
const aiButton = (id, ai) => `<button class="ai" id="${id}">${ai ? esc(ai.label) : S.me.ai.providers.length ? 'Choose which AI does the work' : 'No AI subscription is ready on your computer'}${ic('down')}</button>`;
function aiDialog(build) {
  const cur = aiNow(build) || {}, o = S.me.ai, p = o.providers.find((x) => x.id === cur.provider);
  const efforts = p ? p.effortsByModel[cur.model] || p.efforts : [];
  const d = dialog(`<h2>Which AI does the work</h2>${o.error && !o.providers.length ? `<div class="err">${esc(o.error)}</div>` : ''}${o.providers.map((x) => `<div class="lab">${esc(x.name)}</div>${x.models.map((m) => `<button class="opt ${x.id === cur.provider && m.id === cur.model ? 'on' : ''}" data-p="${x.id}" data-m="${esc(m.id)}">${esc(m.label)}${x.id === cur.provider && m.id === cur.model ? ic('ok') : ''}</button>`).join('')}`).join('')}
    <div class="lab">Effort</div><div class="chips" style="margin-top:0">${efforts.map((e) => `<button class="chip ${e === cur.effort ? 'on' : ''}" data-e="${esc(e)}">${esc(e)}</button>`).join('')}</div><button class="btn pri wide" data-x>Done</button>`);
  const set = (c) => { if (build) { S.aiNew = c; store.set('aiNew', c); } else { S.ai = c; store.set('ai', c); } aiDialog(build); if (build) newPage(); else sheet(); };
  $$('[data-m]', d).forEach((b) => (b.onclick = () => {
    const q = o.providers.find((x) => x.id === b.dataset.p), ef = q.effortsByModel[b.dataset.m] || q.efforts;
    set({ provider: q.id, model: b.dataset.m, effort: ef.includes(cur.effort) ? cur.effort : ef.includes('high') ? 'high' : ef[ef.length - 1] });
  }));
  $$('[data-e]', d).forEach((b) => (b.onclick = () => set({ provider: cur.provider, model: cur.model, effort: b.dataset.e })));
}
// One picture per angle that has notes, clean and marked, exactly like the computer sends them.
function shoot(marks) {
  V.view.render();
  const s = Math.min(1, 1600 / Math.max(gl.width, gl.height)), c = document.createElement('canvas');
  c.width = Math.round(gl.width * s); c.height = Math.round(gl.height * s);
  const x = c.getContext('2d'), g = x.createRadialGradient(c.width / 2, c.height * 0.38, 0, c.width / 2, c.height * 0.38, c.height * 0.7);
  g.addColorStop(0, '#3a3b40'); g.addColorStop(1, '#232428'); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(gl, 0, 0, c.width, c.height);
  if (marks) paintMarks(x, c.width, c.height, dpr() * s, V.view.getCam());
  return c.toDataURL('image/png');
}
async function send() {
  const a = asset(V.id), ai = aiNow();
  if (!$('#vLoad').hidden) return toast('Wait for the model to finish loading.', true);
  const empty = V.notes.find((n) => !n.text.trim());
  if (empty && !V.instr.trim()) { toast(`Say what should change at note ${empty.n}.`, true); const t = $(`[data-n="${empty.n - 1}"]`); return t && t.focus(); }
  if (document.activeElement) document.activeElement.blur();
  await new Promise((r) => setTimeout(r, 350));      // lets the keyboard close, so the pictures have the full height again
  const here = V.view.getCam(), groups = [];
  for (const n of V.notes) { let g = groups.find((x) => sameCam(x.cam, n.cam)); if (!g) groups.push((g = { cam: n.cam, notes: [] })); g.notes.push(n); }
  if (!groups.length) groups.push({ cam: here, notes: [] });
  if (groups.length > 6) return toast('Notes from more than six angles are too many for one go. Send some first.', true);
  const mode = V.view.mode; V.view.setMode('lit');
  const shots = groups.map((g) => { V.view.setCam(g.cam); return { clean: shoot(false), annotated: shoot(true), camera: { location: toBlender(g.cam.pos), target: toBlender(g.cam.target), fov: g.cam.fov, aspect: V.W / V.H } }; });
  V.view.setMode(mode); V.view.setCam(here);
  V.sending = true; sheet();
  try {
    const r = await api(`/api/assets/${a.id}/revise`, { base: V.vid, shots, instruction: V.instr, ai: ai && { provider: ai.provider, model: ai.model, effort: ai.effort },
      notes: V.notes.map((n) => ({ n: n.n, kind: n.kind, text: n.text, anchor: n.anchor, shot: groups.findIndex((g) => g.notes.includes(n)) + 1 })) });
    V.notes = []; V.instr = ''; saveDraft();
    await poll(true).catch(() => {});
    toast(`Sent. Your computer is making ${r.version}.`);
    go('#/queue');
  } finally { V.sending = false; if (V.tab === 'mark') sheet(); }
}

// ------------------------------------------------------------------ camera angles and shading (tablet)
const VIEWS = [['persp', '3/4'], ['front', 'Front'], ['right', 'Side'], ['back', 'Back'], ['top', 'Top']], LOOKS = [['lit', 'Full'], ['clay', 'Clay'], ['topo', 'Mesh'], ['unlit', 'Flat']];
function viewTools() {
  const el = $('#vTools'), b = (at, l, on) => `<button ${at} class="${on ? 'on' : ''}">${l}</button>`;
  el.innerHTML = VIEWS.map(([k, l]) => b(`data-f="${k}"`, l)).join('') + '<hr>' + LOOKS.map(([k, l]) => b(`data-l="${k}"`, l, V.view.mode === k)).join('')
    + (V.tab === 'mark' ? '' : '<hr>' + b('data-spin="1" aria-label="Turntable"', ic('spin'), V.view.spinning));
  $$('[data-f]', el).forEach((x) => (x.onclick = () => V.view.frame(x.dataset.f)));
  $$('[data-l]', el).forEach((x) => (x.onclick = () => { V.view.setMode(x.dataset.l); if (V.view2) V.view2.setMode(x.dataset.l); viewTools(); }));
  if ($('[data-spin]', el)) $('[data-spin]', el).onclick = () => { V.view.setSpin(!V.view.spinning); viewTools(); };
}

// ------------------------------------------------------------------ concept art
const refUrl = (a, f) => `/files/${a.id}/refs/${encodeURIComponent(f)}`;
const asData = (url) => fetch(url).then((r) => r.blob()).then((b) => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => no(new Error('That picture did not load.')); f.readAsDataURL(b); }));
function artRow(refs) {
  const a = asset(V.id);
  return `<div class="art">${refs.map((f) => `<button data-art="${esc(f)}" aria-label="Open this picture"><img src="${refUrl(a, f)}" alt=""></button>`).join('')}<button class="add" data-artadd>${ic('art')}<span>${refs.length ? 'Add' : 'Add concept art or a sketch'}</span></button></div>`;
}
function bindArt(el, a) {
  $$('[data-art]', el).forEach((b) => (b.onclick = () => artDialog(refUrl(a, b.dataset.art), b.dataset.art.startsWith('sketch_') ? 'Your sketch' : 'Concept art', () => drawRef(a.id, refUrl(a, b.dataset.art), b.dataset.art),
    () => api(`/api/assets/${a.id}/refs/delete`, { name: b.dataset.art }).then((r) => setRefs(a.id, r.refs)).catch(fail))));
  if (!$('[data-artadd]', el)) return;
  $('[data-artadd]', el).onclick = () => {
    const d = dialog(`<h2>Show the AI what you mean</h2><div class="d">Pictures stay with the model. The AI looks at them every time it changes it.</div>
      <button class="btn pri wide" id="aDraw">${ic('pen')}Draw a sketch</button><button class="btn wide" id="aPick">${ic('art')}Photo or picture</button><button class="btn wide" data-x>Cancel</button>`);
    $('#aDraw', d).onclick = () => { closeDialog(); drawRef(a.id); };
    $('#aPick', d).onclick = () => choosePictures(true, (fs) => { closeDialog(); addRefs(a.id, fs).catch(fail); });
  };
}
function setRefs(id, refs) { const a = asset(id); if (a) a.refs = refs; if (!$('#viewer').hidden && V.id === id && !padOpen()) sheet(); }
async function addRefs(id, files) {
  for (const f of files) setRefs(id, (await api(`/api/assets/${id}/refs`, { image: await readPicture(f) })).refs);
  toast(files.length === 1 ? 'Picture added.' : `${files.length} pictures added.`);
}
async function drawRef(id, src, name) {
  try {
    await openPad({ key: `art.${id}.${name || ''}`, title: src ? 'Draw on the picture' : `Sketch for ${esc(asset(id).name)}`, background: src ? await asData(src) : '',
      done: async (out) => {
        if (!out.main) return;
        try { setRefs(id, (await api(`/api/assets/${id}/refs`, { image: out.main, sketch: true })).refs); toast('Sketch added.'); return 'drop'; } catch (e) { fail(e); return false; }
      } });
    go('#/draw');
  } catch (e) { fail(e); }
}
function artDialog(src, title, draw, del) {
  const d = dialog(`<h2>${title}</h2><img class="big" src="${src}" alt=""><button class="btn pri wide" id="aOn">${ic('pen')}Draw on it</button><button class="btn wide err" id="aDel">Remove it</button><button class="btn wide" data-x>Close</button>`);
  d.firstElementChild.classList.add('wideish');
  $('#aOn', d).onclick = () => { closeDialog(); draw(); };
  $('#aDel', d).onclick = (e) => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to remove it'; return; } closeDialog(); del(); };
}
// Pictures can also be pasted, or dragged in from another app next to Beshy on a tablet.
function droppedPictures(files) {
  const l = [...files].filter((f) => f.type.startsWith('image/')), r = route();
  if (!l.length || padOpen() || !S.feed) return false;
  if (r.page === 'new') addNewArt(l).catch(fail); else if (!$('#viewer').hidden && V.id) addRefs(V.id, l).catch(fail); else return false;
  return true;
}
window.addEventListener('paste', (e) => { if (e.clipboardData && droppedPictures(e.clipboardData.files)) e.preventDefault(); });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => { e.preventDefault(); droppedPictures(e.dataTransfer.files); });

// ------------------------------------------------------------------ a new model
const SIDES = [['main', 'Sketch'], ['front', 'Front'], ['side', 'Side'], ['back', 'Back'], ['top', 'Top']];
const blank = () => ({ name: '', prompt: '', height: '', project: null, like: [], art: [], drawn: {} });
let NEW = blank(), newTimer = 0, building = false;
const LOOK = { style: '', bevel: 45, detail: 60, ...store.get('look', {}) };
const newReady = kv.get('new').then((x) => { if (x) NEW = { ...blank(), ...x }; });
function keepNew() { clearTimeout(newTimer); newTimer = setTimeout(() => kv.set('new', NEW), 400); }
async function restoreNew(x) { clearTimeout(newTimer); NEW = { ...blank(), ...x.form }; await kv.set('new', NEW); await kv.set('pad.new', x.pad); }
const hasNew = () => !!(NEW.prompt.trim() || NEW.art.length || Object.keys(NEW.drawn).length);
const likeOf = (a) => (a.versions.find((v) => v.id === a.approved) || last(a)).id;

function newPage() {
  const el = $('#app'), body = $('.body', el), top = body && el.dataset.tab === 'new' ? body.scrollTop : 0, ai = aiNow(true), sides = SIDES.filter(([k]) => NEW.drawn[k]);
  if (NEW.project === null || (NEW.project && !S.feed.projects.some((p) => p.id === NEW.project))) NEW.project = S.project || '';
  NEW.like = NEW.like.filter((x) => { const a = asset(x.asset); return a && a.versions.some((v) => v.id === x.version); });
  el.dataset.tab = 'new';
  el.innerHTML = `<header class="bar"><button class="ib" id="nBack" aria-label="Back">${ic('back')}</button><h1 class="g">New model</h1>${hasNew() || NEW.name ? '<button class="more" id="nClear">Clear</button>' : ''}</header>
    <main class="body newp"><section>
      <button class="canvas ${sides.length ? 'has' : ''}" id="nDraw">${sides.length ? sides.map(([k, l]) => `<span><img src="${NEW.drawn[k]}" alt=""><em>${l}</em></span>`).join('') : `${ic('pen')}<b>Draw it</b><span class="d">A quick sketch from any angle. Add front, side, back and top views for a closer match.</span>`}</button>
      <div class="lab">Concept art</div><div class="art">${NEW.art.map((s, i) => `<button data-nart="${i}" aria-label="Open this picture"><img src="${s}" alt=""></button>`).join('')}${NEW.art.length < 6 ? `<button class="add" id="nArt">${ic('art')}<span>${NEW.art.length ? 'Add' : 'Add photos or pictures'}</span></button>` : ''}</div>
    </section><section>
      <label class="fld"><span>What is it?</span><textarea id="nPrompt" rows="3" placeholder="A chunky handheld rescue radio with an orange push-to-talk button">${esc(NEW.prompt)}</textarea></label>
      <div class="pair"><label class="fld"><span>Name</span><input id="nName" value="${esc(NEW.name)}" placeholder="Rescue radio" autocomplete="off" maxlength="80"></label>
      <label class="fld"><span>Height in cm</span><input id="nHeight" value="${esc(NEW.height)}" inputmode="decimal" placeholder="Optional" autocomplete="off"></label></div>
      ${S.feed.projects.length ? `<label class="fld"><span>Project</span><select id="nProj"><option value="">None</option>${projectOptions(NEW.project)}</select></label>` : ''}
      <div class="fld"><span>Match the style of</span>${NEW.like.map((x, i) => { const a = asset(x.asset), v = a.versions.find((y) => y.id === x.version); return `<div class="row slim"><img class="th" src="${fileUrl(a, v, 'thumb.png')}" alt=""><span class="g"><b class="cut">${esc(a.name)}</b><span class="d">${v.id}</span></span><button class="ib" data-unlike="${i}" aria-label="Remove">${ic('x')}</button></div>`; }).join('')}
        ${NEW.like.length < 3 ? `<button class="btn wide" id="nLike">${ic('find')}${NEW.like.length ? 'Add another model' : 'Pick a model (optional)'}</button>` : ''}</div>
      ${NEW.like.length ? '' : `<details class="fld" id="nMore" ${S.moreNew ? 'open' : ''}><summary>Style, corners and detail</summary>
        <label class="fld"><span>Art style</span><textarea id="nStyle" rows="2" placeholder="Stylised, chunky, matte painted plastic">${esc(LOOK.style)}</textarea></label>
        <label class="fld"><span>Corners: sharp to soft</span><input type="range" id="nBevel" min="0" max="100" value="${LOOK.bevel}"></label>
        <label class="fld"><span>Detail: blockout to everything</span><input type="range" id="nDetail" min="0" max="100" value="${LOOK.detail}"></label></details>`}
      ${aiButton('nAi', ai)}
      <button class="btn pri wide" id="nBuild"></button>
    </section></main>`;
  $('.body', el).scrollTop = top;
  const btn = () => { const b = $('#nBuild'); b.textContent = building ? 'Sending' : 'Build it'; b.disabled = building || !ai || !hasNew(); };
  const text = (id, k) => { $(id).oninput = (e) => { NEW[k] = e.target.value; keepNew(); btn(); }; };
  text('#nPrompt', 'prompt'); text('#nName', 'name'); text('#nHeight', 'height');
  if ($('#nProj')) $('#nProj').onchange = (e) => { NEW.project = e.target.value; keepNew(); };
  if ($('#nMore')) {
    $('#nMore').ontoggle = (e) => { S.moreNew = e.target.open; };
    for (const [id, k] of [['#nStyle', 'style'], ['#nBevel', 'bevel'], ['#nDetail', 'detail']]) $(id).oninput = (e) => { LOOK[k] = k === 'style' ? e.target.value : +e.target.value; store.set('look', LOOK); };
  }
  $('#nBack').onclick = () => go('#/' + (S.tab || 'queue'));
  $('#nDraw').onclick = () => openPad({ key: 'new', title: 'Draw it', views: SIDES, done: (out) => { NEW.drawn = out; keepNew(); } }).then(() => go('#/draw')).catch(fail);
  if ($('#nArt')) $('#nArt').onclick = () => choosePictures(true, (fs) => addNewArt(fs).catch(fail));
  $$('[data-nart]', el).forEach((b) => (b.onclick = () => { const i = +b.dataset.nart; artDialog(NEW.art[i], 'Concept art', () => drawNewArt(i), () => { NEW.art.splice(i, 1); keepNew(); newPage(); }); }));
  $$('[data-unlike]', el).forEach((b) => (b.onclick = () => { NEW.like.splice(+b.dataset.unlike, 1); keepNew(); newPage(); }));
  if ($('#nLike')) $('#nLike').onclick = likeDialog;
  if ($('#nClear')) $('#nClear').onclick = async (e) => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to clear'; return; } await clearNew(); newPage(); };
  $('#nAi').onclick = () => aiDialog(true); $('#nBuild').onclick = () => build().catch(fail);
  btn();
}
async function clearNew() { clearTimeout(newTimer); NEW = blank(); await kv.set('new', undefined); await dropDrawing('new'); }
async function addNewArt(files) {
  const room = 6 - NEW.art.length;
  for (const f of files.slice(0, room)) NEW.art.push(await readPicture(f));
  if (files.length > room) toast('Six pictures is the most for one model.');
  keepNew(); if (route().page === 'new') newPage();
}
function drawNewArt(i) {
  openPad({ key: 'newart', title: 'Draw on the picture', background: NEW.art[i], done: (out) => { if (out.main) { NEW.art[i] = out.main; keepNew(); } return 'drop'; }, close: () => dropDrawing('newart') }).then(() => go('#/draw')).catch(fail);
}
function likeDialog() {
  const taken = NEW.like.map((x) => x.asset);
  const d = dialog(`<h2>Match the style of</h2><label class="srch">${ic('find')}<input id="lFind" type="search" placeholder="Search your models" autocomplete="off" enterkeyhint="search"></label><div class="grid picks" id="lList"></div><button class="btn wide" data-x>Cancel</button>`);
  d.firstElementChild.classList.add('wideish');
  const fill = () => {
    const words = $('#lFind').value.toLowerCase().split(/\s+/).filter(Boolean), pn = (a) => (S.feed.projects.find((p) => p.id === a.project) || {}).name || '';
    const hits = S.feed.assets.filter((a) => a.versions.length && !taken.includes(a.id) && words.every((w) => `${a.name} ${a.folder} ${pn(a)}`.toLowerCase().includes(w)))
      .sort((x, y) => (NEW.project ? (y.project === NEW.project) - (x.project === NEW.project) : 0) || x.name.localeCompare(y.name));
    $('#lList').innerHTML = hits.slice(0, 90).map((a) => `<button class="cell" data-like="${a.id}"><span class="im">${thumb(a, a.versions.find((v) => v.id === likeOf(a)))}</span><span class="n"><span class="cut">${esc(a.name)}</span></span></button>`).join('') || '<div class="d">No model matches that.</div>';
    $$('[data-like]', d).forEach((b) => (b.onclick = () => { const a = asset(b.dataset.like); NEW.like.push({ asset: a.id, version: likeOf(a) }); keepNew(); closeDialog(); newPage(); }));
  };
  $('#lFind').oninput = fill; fill();
}
async function build() {
  const ai = aiNow(true), { main, ...views } = NEW.drawn;
  building = true; newPage();
  try {
    const r = await api('/api/new', { name: NEW.name.trim() || NEW.prompt.trim().split(/\s+/).slice(0, 4).join(' ').slice(0, 40), prompt: NEW.prompt, height: NEW.height, project: NEW.project, like: NEW.like, ...LOOK,
      sketch: main || null, views, refs: NEW.art, ai: { provider: ai.provider, model: ai.model, effort: ai.effort } });
    // Kept until the model exists, so a build that fails does not cost the drawings.
    await kv.set('sent.' + r.asset, { form: NEW, pad: await kv.get('pad.new') });
    store.set('sentNew', [...store.get('sentNew', []), r.asset]);
    await clearNew();
    await poll(true).catch(() => {});
    toast('Sent. Your computer is building it.');
    go('#/queue');
  } finally { building = false; if (route().page === 'new') newPage(); }
}
// Drops the kept copy of a sent model once it has been built.
function tidySent() {
  const l = store.get('sentNew', []), left = l.filter((id) => { const a = asset(id), done = a && a.versions.length; if (done) kv.set('sent.' + id, undefined); return !done; });
  while (left.length > 8) kv.set('sent.' + left.shift(), undefined);
  if (left.length !== l.length) store.set('sentNew', left);
}

// ------------------------------------------------------------------ running
async function apply() {
  const r = route();
  closeDialog();
  if (r.page === 'draw') { if (padOpen()) return; history.replaceState(null, '', '#/queue'); }
  hidePad();
  if (secret() && S.me && S.me.paired) history.replaceState(null, '', '#/queue');
  if (!S.feed) return render();
  if (r.page === 'new') await newReady;
  if ($('#app').dataset.tab === 'new') delete $('#app').dataset.tab;
  if (r.page === 'm' && r.id) { render(); return openViewer(r.id, ['cmp', 'mark'].includes(r.tab) ? r.tab : '3d'); }
  if (V.view && !$('#viewer').hidden) V.view.clear();
  V.url = ''; closeViewer(); render();
}
let polling = null;
async function poll(now) {
  if (polling && !now) return polling;
  polling = (async () => {
    try {
      const f = await api('/api/feed?since=' + ((S.feed && S.feed.v) || ''));
      const same = S.feed && f.v === S.feed.v, was = S.feed && JSON.stringify(S.feed.jobs), wasOff = S.offline;
      S.feed = f.assets ? f : { ...S.feed, ...f }; S.offline = false; tidySent();
      if (same && !wasOff && was === JSON.stringify(f.jobs)) return;
      if ($('#dlg').hidden) render();
      if (!$('#viewer').hidden && asset(V.id) && V.tab !== 'mark') chrome();
    } catch (e) {
      if (e instanceof Offline && !S.offline) { S.offline = true; if ($('#dlg').hidden) render(); }
      if (now) throw e;
    } finally { polling = null; }
  })();
  return polling;
}
async function start() {
  try { S.me = await api('/api/me'); S.offline = false; } catch (e) { S.offline = true; return render(); }
  if (!S.me.paired) return render();
  if (!S.feed && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  await poll(true).catch(() => {});
  await apply();
}
WIDE.addEventListener('change', () => { if (!S.feed) return; if (route().page === 'new') return newPage(); render(); if (!$('#viewer').hidden && asset(V.id)) chrome(); });
window.addEventListener('hashchange', () => { if (S.me && !S.me.paired) return render(); apply().catch(fail); });
setInterval(() => { if (document.visibilityState !== 'visible') return; if (!S.me || !S.feed) { if (!S.me) start(); else if (S.me.paired) start(); return; } if (S.me.paired) poll().catch(() => {}); }, 4000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.me && S.me.paired) poll().catch(() => {}); });
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.go) go(e.data.go); });
}
start().catch(fail);

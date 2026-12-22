// The drawing pad of the phone and tablet app: paper you can zoom, pencil pressure, undo, tracing. Drawings are kept as
// strokes on the device until they are sent, so closing the pad (or the app) never loses one.
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const PAPER = '#f4ecdc', INK = '#2a2724', NOTE = '#e2452f';
const COLORS = [INK, '#8b8780', '#ffffff', '#c8402f', '#f08a24', '#f2c53d', '#4f9a55', '#2f7fb5', '#5a4a9c', '#8a5a34'];

// ------------------------------------------------------------------ storage: pictures are too big for localStorage
let db = null;
const open = () => (db ||= new Promise((ok, no) => { const r = indexedDB.open('beshy', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
const tx = async (mode, fn) => { const d = await open(); return new Promise((ok, no) => { const r = fn(d.transaction('kv', mode).objectStore('kv')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
export const kv = {
  get: (k) => tx('readonly', (s) => s.get(k)).catch(() => undefined),
  set: (k, v) => tx('readwrite', (s) => (v === undefined ? s.delete(k) : s.put(v, k))).catch((e) => console.error('draft not kept', e)),
};

// ------------------------------------------------------------------ pictures
export const image = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That picture could not be opened.')); i.src = src; });
// Any picture the device can show becomes a PNG or JPEG of a sensible size. Writing it again also drops hidden data such as where a photo was taken.
export async function readPicture(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = await image(url), k = Math.min(1, 2000 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    const png = /png|webp/.test(file.type) ? c.toDataURL('image/png') : '';
    return png && png.length < 5e6 ? png : c.toDataURL('image/jpeg', 0.9);
  } finally { URL.revokeObjectURL(url); }
}
export function choosePictures(many, cb) {
  const i = document.createElement('input');
  i.type = 'file'; i.accept = 'image/*'; i.multiple = many; i.hidden = true;
  document.body.append(i);
  i.onchange = () => { const f = [...i.files]; i.remove(); if (f.length) cb(f); };
  i.oncancel = () => i.remove();
  i.click();
}

// ------------------------------------------------------------------ strokes: { t: tool, c: colour, s: size, m: mirrored, p: [x, y, width factor, ...] }
function segment(c, s, i) {        // the piece that ends half way to point i, so a line can grow while it is drawn
  const p = s.p, n = i * 3, ax = p[n - 3], ay = p[n - 2], bx = p[n], by = p[n + 1], first = i === 1;
  c.beginPath();
  c.moveTo(first ? ax : (p[n - 6] + ax) / 2, first ? ay : (p[n - 5] + ay) / 2);
  c.quadraticCurveTo(ax, ay, (ax + bx) / 2, (ay + by) / 2);
  c.lineWidth = s.s * (p[n - 1] + p[n + 2]) / 2; c.stroke();
}
function setup(c, s) { c.lineCap = c.lineJoin = 'round'; c.strokeStyle = c.fillStyle = s.t === 'erase' ? '#000' : s.c; c.globalCompositeOperation = s.t === 'erase' ? 'destination-out' : 'source-over'; }
function both(c, s, w, fn) { c.save(); setup(c, s); fn(); if (s.m) { c.translate(w, 0); c.scale(-1, 1); fn(); } c.restore(); }
function stroke(c, s, w) {
  const p = s.p, n = p.length / 3;
  both(c, s, w, () => {
    if (n === 1) { c.beginPath(); c.arc(p[0], p[1], s.s * p[2] / 2, 0, 7); c.fill(); return; }
    if (s.t === 'line') { c.lineWidth = s.s; c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(p[3], p[4]); c.stroke(); return; }
    for (let i = 1; i < n; i++) segment(c, s, i);
    const e = p.length; c.beginPath(); c.lineWidth = s.s * p[e - 1]; c.moveTo((p[e - 6] + p[e - 3]) / 2, (p[e - 5] + p[e - 2]) / 2); c.lineTo(p[e - 3], p[e - 2]); c.stroke();
  });
}
const cleared = (l) => { for (let i = l.length - 1; i >= 0; i--) if (l[i].t === 'clear') return i + 1; return 0; };
function strokes(c, list, w) { for (const s of list.slice(cleared(list))) stroke(c, s, w); }
const used = (l) => l && l.slice(cleared(l)).some((s) => s.t !== 'erase');

// ------------------------------------------------------------------ the pad
const I = {
  x: 'M6 6l12 12M18 6L6 18', pencil: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', brush: 'M20 4c-5 1-9 5-11 9l2 2c4-2 8-6 9-11zM8 14c-3 0-4 2-4 6 4 0 6-1 6-4', note: 'M4 5h16v11H10l-4 4v-4H4zM8 9h8M8 12h5',
  erase: 'M8 19h11M5 14l8-9 6 6-7 8H9zM9 9.5l6 6', line: 'M5 19L19 5', undo: 'M9 7L4 12l5 5M4 12h10a5 5 0 015 5', redo: 'M15 7l5 5-5 5M20 12H10a5 5 0 00-5 5', trace: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4',
  mirror: 'M12 3v18M9 7L4 17h5zM15 7l5 10h-5z', grid: 'M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16', ghost: 'M9 4h11v11H9zM4 9v11h11', clear: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', hand: 'M8 12V6a1.5 1.5 0 013 0v5M11 10V4.5a1.5 1.5 0 013 0V11M14 7a1.5 1.5 0 013 0v7a6 6 0 01-11 3l-2.5-4a1.4 1.4 0 012.3-1.6L8 13.5',
};
const ic = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}"/></svg>`;
const TOOLS = [['pencil', 'Pencil'], ['brush', 'Brush'], ['line', 'Line'], ['note', 'Note'], ['erase', 'Eraser']];
let P = null;               // the open pad
const mem = (() => { try { return JSON.parse(localStorage.getItem('beshy.pad')) || {}; } catch (e) { return {}; } })();
const B = { tool: 'pencil', color: '#c8402f', size: { pencil: 5, brush: 60, line: 5, note: 7, erase: 60 }, mirror: false, grid: false, ghost: true, ...mem, pen: false, finger: false };
const keep = () => { try { localStorage.setItem('beshy.pad', JSON.stringify({ tool: B.tool, color: B.color, size: B.size, grid: B.grid, ghost: B.ghost })); } catch (e) { /* full or off */ } };
export const padOpen = () => !!P;

// o: { key, title, views: [[id, label]], background: data URL, done(pictures), close() }
export async function openPad(o) {
  const old = (await kv.get('pad.' + o.key)) || null, bg = o.background ? await image(o.background) : null;
  let W = old ? old.W : 0, H = old ? old.H : 0;
  if (!W) {
    const r = bg ? bg.naturalWidth / bg.naturalHeight : innerWidth > innerHeight ? 4 / 3 : 3 / 4;
    W = Math.round(r >= 1 ? 1800 : 1800 * r); H = Math.round(r >= 1 ? 1800 / r : 1800);
  }
  const views = o.views || [['main', '']], trace = {};
  for (const [v, src] of Object.entries((old && old.trace) || {})) trace[v] = { src, im: await image(src).catch(() => null) };
  P = { o, W, H, bg, views, view: views[0][0], docs: (old && old.docs) || {}, trace, redo: [], T: { s: 1, x: 0, y: 0 }, ptr: new Map(), live: null, moved: false };
  B.mirror = false;
  const el = $('#pad');
  el.innerHTML = `<header class="bar"><button class="ib" data-a="close" aria-label="Close">${ic('x')}</button><b class="g cut">${o.title}</b><button class="btn pri sm" data-a="done">Done</button></header>
    ${o.views ? `<div class="pviews"><div class="seg">${views.map(([id, l]) => `<button data-v="${id}">${l}</button>`).join('')}</div></div>` : ''}
    <div class="parea"><div class="paper" style="width:${W}px;height:${H}px"><canvas width="${W}" height="${H}"></canvas><canvas width="${W}" height="${H}"></canvas><canvas width="${W}" height="${H}"></canvas></div>
      <button class="ib float" data-a="fit" aria-label="Fit the paper" hidden>${ic('fit')}</button></div>
    <div class="ptools"></div>`;
  el.hidden = false;
  [P.cBg, P.cInk, P.cLive] = $$('.paper canvas', el).map((c) => c.getContext('2d'));
  P.area = $('.parea', el); P.paper = $('.paper', el);
  P.area.addEventListener('pointerdown', down); P.area.addEventListener('pointermove', move);
  P.area.addEventListener('pointerup', up); P.area.addEventListener('pointercancel', up);
  P.area.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });       // also stops Scribble from taking pencil strokes
  P.ro = new ResizeObserver(() => { if (P && !P.zoomed) fit(); }); P.ro.observe(P.area);
  el.onclick = click; el.oninput = input;
  if (new Set(Object.keys(P.docs)).size) P.view = (views.find(([v]) => used(P.docs[v])) || views[0])[0];
  fit(); show();
}
export function hidePad() {
  if (!P) return;
  save(true); P.ro.disconnect();
  const o = P.o; P = null;
  $('#pad').hidden = true; $('#pad').innerHTML = '';
  if (o.close) o.close();
}
const list = () => (P.docs[P.view] ||= []);
let timer = 0;
function save(now) {
  clearTimeout(timer);
  const p = P, run = () => {
    const any = Object.values(p.docs).some((l) => l.length) || Object.keys(p.trace).length;
    kv.set('pad.' + p.o.key, any ? { W: p.W, H: p.H, docs: p.docs, trace: Object.fromEntries(Object.entries(p.trace).map(([k, t]) => [k, t.src])) } : undefined);
  };
  if (now) run(); else timer = setTimeout(run, 600);
}
export const dropDrawing = (key) => kv.set('pad.' + key, undefined);

function backdrop() {
  const c = P.cBg, { W, H } = P, t = P.trace[P.view];
  const place = (im, a) => { const k = Math.min(W / im.naturalWidth, H / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k; c.globalAlpha = a; c.drawImage(im, (W - w) / 2, (H - h) / 2, w, h); c.globalAlpha = 1; };
  c.fillStyle = PAPER; c.fillRect(0, 0, W, H);
  if (P.bg) place(P.bg, 1);
  if (t && t.im) place(t.im, 0.35);
  if (B.ghost && P.o.views) {      // another view, faintly, so heights and widths line up
    const from = { side: ['front', 'back'], back: ['front'], top: ['front'], front: ['side'] }[P.view], v = (from || []).find((x) => used(P.docs[x]));
    if (v) { const g = document.createElement('canvas'); g.width = W; g.height = H; strokes(g.getContext('2d'), P.docs[v], W); c.globalAlpha = 0.13; c.drawImage(g, 0, 0); c.globalAlpha = 1; }
  }
  c.lineWidth = 1.5; c.strokeStyle = '#2f7fb533';
  if (B.grid) { const n = Math.min(W, H) / 12; c.beginPath(); for (let x = W / 2 % n; x < W; x += n) { c.moveTo(x, 0); c.lineTo(x, H); } for (let y = H / 2 % n; y < H; y += n) { c.moveTo(0, y); c.lineTo(W, y); } c.stroke(); }
  if (B.mirror) { c.strokeStyle = '#2f7fb5aa'; c.setLineDash([14, 10]); c.beginPath(); c.moveTo(W / 2, 0); c.lineTo(W / 2, H); c.stroke(); c.setLineDash([]); }
}
function ink() { P.cInk.clearRect(0, 0, P.W, P.H); P.cLive.clearRect(0, 0, P.W, P.H); strokes(P.cInk, list(), P.W); }
function show() { backdrop(); ink(); tools(); }
function tools() {
  const el = $('#pad'), t = B.tool, l = list(), b = (attr, icon, label, on, extra = '') => `<button ${attr} class="pt ${on ? 'on' : ''} ${extra}" aria-pressed="${!!on}">${ic(icon)}<span>${label}</span></button>`;
  $$('[data-v]', el).forEach((x) => { x.classList.toggle('on', x.dataset.v === P.view); x.textContent = P.views.find(([v]) => v === x.dataset.v)[1] + (used(P.docs[x.dataset.v]) ? ' •' : ''); });
  $('.ptools', el).innerHTML = `<div class="pg1">${TOOLS.map(([id, n]) => b(`data-t="${id}"`, id, n, t === id, id === 'line' ? 'w' : '')).join('')}</div>
    <div class="pg2"><button data-a="undo" class="pt" ${l.length ? '' : 'disabled'}>${ic('undo')}<span>Undo</span></button><button data-a="redo" class="pt" ${P.redo.length ? '' : 'disabled'}>${ic('redo')}<span>Redo</span></button></div>
    <label class="psize"><i style="width:${dot()}px;height:${dot()}px;background:${ink2()}"></i><input type="range" min="0" max="100" value="${Math.round(Math.sqrt((B.size[t] - 2) / 138) * 100)}" aria-label="Size"></label>
    ${t === 'note' || t === 'erase' ? '' : `<div class="pcol">${COLORS.map((c) => `<button data-c="${c}" class="${(t === 'brush' ? B.color : B.pencil || INK) === c ? 'on' : ''}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}<label class="any" aria-label="Any colour"><input type="color" value="${t === 'brush' ? B.color : B.pencil || INK}"></label></div>`}
    <div class="pg3">${b('data-a="mirror"', 'mirror', 'Mirror', B.mirror)}${P.bg ? '' : b('data-a="trace"', 'trace', P.trace[P.view] ? 'Untrace' : 'Trace', P.trace[P.view])}${b('data-a="grid"', 'grid', 'Grid', B.grid, 'w')}${P.o.views ? b('data-a="ghost"', 'ghost', 'Overlay', B.ghost, 'w') : ''}${B.pen ? b('data-a="finger"', 'hand', 'Finger', B.finger) : ''}${b('data-a="clear"', 'clear', 'Clear', false)}</div>`;
}
const ink2 = () => (B.tool === 'note' ? NOTE : B.tool === 'erase' ? '#fff' : B.tool === 'brush' ? B.color : B.pencil || INK), dot = () => Math.max(3, Math.min(30, B.size[B.tool] * P.T.s));
function input(e) {
  if (e.target.type === 'range') { B.size[B.tool] = Math.round(2 + (e.target.value / 100) ** 2 * 138); const i = $('.psize i'); i.style.width = i.style.height = dot() + 'px'; keep(); }
  if (e.target.type === 'color') { if (B.tool === 'brush') B.color = e.target.value; else B.pencil = e.target.value; $('.psize i').style.background = e.target.value; keep(); }
}
function click(e) {
  const b = e.target.closest('button');
  if (!b || !P) return;
  const d = b.dataset;
  if (d.v) { P.view = d.v; P.redo = []; return show(); }
  if (d.t) { B.tool = d.t; keep(); return tools(); }
  if (d.c) { if (B.tool === 'brush') B.color = d.c; else B.pencil = d.c; keep(); return tools(); }
  if (d.a === 'undo') undo();
  if (d.a === 'redo' && P.redo.length) { list().push(P.redo.pop()); ink(); tools(); save(); }
  if (d.a === 'clear' && used(list())) { list().push({ t: 'clear' }); P.redo = []; ink(); tools(); save(); }
  if (d.a === 'fit') fit();
  if (['mirror', 'grid', 'ghost', 'finger'].includes(d.a)) { B[d.a] = !B[d.a]; keep(); backdrop(); tools(); }
  if (d.a === 'trace') {
    if (P.trace[P.view]) { delete P.trace[P.view]; save(); return show(); }
    choosePictures(false, async ([f]) => { const p = P, v = p.view, src = await readPicture(f); p.trace[v] = { src, im: await image(src) }; if (P === p) { save(); show(); } });
  }
  if (d.a === 'close') history.back();
  if (d.a === 'done') finish(b);
}
function undo() { const l = list(); if (!l.length) return; P.redo.push(l.pop()); ink(); tools(); save(); }
async function finish(b) {
  const out = {}, c = document.createElement('canvas'); c.width = P.W; c.height = P.H;
  const x = c.getContext('2d'), layer = document.createElement('canvas'); layer.width = P.W; layer.height = P.H;
  for (const [v] of P.views) {
    if (!used(P.docs[v])) continue;
    x.fillStyle = PAPER; x.fillRect(0, 0, P.W, P.H);
    if (P.bg) x.drawImage(P.bg, 0, 0, P.W, P.H);
    const l = layer.getContext('2d'); l.clearRect(0, 0, P.W, P.H); strokes(l, P.docs[v], P.W); x.drawImage(layer, 0, 0);
    out[v] = P.bg ? c.toDataURL('image/jpeg', 0.92) : c.toDataURL('image/png');
  }
  b.disabled = true;
  const p = P;
  const r = await p.o.done(out);
  if (r === false) { b.disabled = false; return; }
  if (r === 'drop') { p.docs = {}; p.trace = {}; }
  if (P === p) history.back();
}

// ------------------------------------------------------------------ zoom and drawing
function put() {
  const { s, x, y } = P.T;
  P.paper.style.transform = `translate(${x}px,${y}px) scale(${s})`;
  $('[data-a=fit]', P.area).hidden = !P.zoomed;
}
function fit() {
  const w = P.area.clientWidth, h = P.area.clientHeight, s = Math.min((w - 16) / P.W, (h - 16) / P.H);
  P.zoomed = false; P.T = { s, x: (w - P.W * s) / 2, y: (h - P.H * s) / 2 }; put();
}
const pos = (e) => { const r = P.area.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const paper = ([x, y]) => [(x - P.T.x) / P.T.s, (y - P.T.y) / P.T.s];
function point(e) {
  const [x, y] = paper(pos(e)), w = e.pointerType === 'pen' && ['pencil', 'brush', 'note'].includes(B.tool) ? 0.3 + e.pressure * 1.4 : 1;
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(w * 100) / 100];
}
function down(e) {
  if (e.target.closest('button') || (e.pointerType === 'mouse' && e.button)) return;
  e.preventDefault();
  const pen = e.pointerType === 'pen';
  if (pen && !B.pen) { B.pen = true; tools(); }
  if (P.live && P.live.pen) return;                       // the palm that rests on the glass while the pencil draws
  P.area.setPointerCapture(e.pointerId);
  if (pen) P.ptr.clear();
  P.ptr.set(e.pointerId, pos(e));
  if (P.live) cancel();
  if (P.ptr.size === 1 && (pen || !B.pen || B.finger || e.pointerType === 'mouse')) {
    const t = B.tool;
    P.live = { id: e.pointerId, pen, s: { t, c: t === 'note' ? NOTE : t === 'brush' ? B.color : B.pencil || INK, s: B.size[t], ...(B.mirror ? { m: 1 } : {}), p: point(e) } };
  } else if (P.ptr.size === 2) P.tap = { t: e.timeStamp, far: 0 };
}
function cancel() { const erased = P.live.s.t === 'erase'; P.live = null; if (erased) ink(); else P.cLive.clearRect(0, 0, P.W, P.H); }
function move(e) {
  if (!P.ptr.has(e.pointerId)) return;
  const v = P.live;
  if (v && v.id === e.pointerId) {
    const s = v.s, c = s.t === 'erase' ? P.cInk : P.cLive, evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const ev of evs.length ? evs : [e]) {
      const q = point(ev), n = s.p.length;
      if (s.t === 'line') { s.p = [s.p[0], s.p[1], 1, q[0], q[1], 1]; c.clearRect(0, 0, P.W, P.H); stroke(c, s, P.W); continue; }
      if (Math.hypot(q[0] - s.p[n - 3], q[1] - s.p[n - 2]) < 1.5 / Math.max(P.T.s, 0.5)) continue;
      s.p.push(...q);
      both(c, s, P.W, () => segment(c, s, s.p.length / 3 - 1));
    }
    return;
  }
  const a = [...P.ptr.values()], id = [...P.ptr.keys()], q = pos(e), was = P.ptr.get(e.pointerId);
  P.ptr.set(e.pointerId, q);
  if (P.tap) P.tap.far += Math.hypot(q[0] - was[0], q[1] - was[1]);
  if (a.length > 2) return;
  if (P.tap && P.tap.far < 8) return;
  const b = a.map((p, i) => (id[i] === e.pointerId ? q : p)), mid = (l) => (l.length < 2 ? l[0] : [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2]), gap = (l) => (l.length < 2 ? 1 : Math.hypot(l[0][0] - l[1][0], l[0][1] - l[1][1]) || 1);
  const m0 = mid(a), m1 = mid(b), T = P.T, s = Math.max(0.12, Math.min(8, T.s * gap(b) / gap(a))), k = s / T.s;
  P.T = { s, x: m1[0] - (m0[0] - T.x) * k, y: m1[1] - (m0[1] - T.y) * k }; P.zoomed = true; put();
}
function up(e) {
  if (!P || !P.ptr.has(e.pointerId)) return;
  P.ptr.delete(e.pointerId);
  const v = P.live;
  if (v && v.id === e.pointerId) {
    if (e.type === 'pointercancel') return cancel();
    P.live = null; P.cLive.clearRect(0, 0, P.W, P.H);
    if (v.s.t === 'line' && v.s.p.length < 6) return;
    list().push(v.s); P.redo = [];
    if (v.s.t === 'erase') ink(); else stroke(P.cInk, v.s, P.W);
    tools(); return save();
  }
  if (!P.ptr.size && P.tap) { if (e.timeStamp - P.tap.t < 260 && P.tap.far < 8) undo(); P.tap = null; }     // two fingers, one quick tap
}

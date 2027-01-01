// Beshy UI
import { View, toBlender } from './view.js';
import { initSets } from './sets.js';

const MAC = /Mac/.test(navigator.platform);

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const clone = (o) => JSON.parse(JSON.stringify(o));
const RED = '#ff4d42';

const ICONS = {
  cursor: 'M4 3l7 17 2.5-7.5L21 10z', pen: 'M12 20h9 M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z',
  eraser: 'M20 20H9L4 15a2 2 0 010-3l8-8a2 2 0 013 0l5 5a2 2 0 010 3l-7 8 M7 12l6 6', arrow: 'M5 19L19 5 M9 5h10v10',
  box: 'M4 5h16v14H4z', circle: 'M12 3a9 9 0 100 18 9 9 0 000-18z', text: 'M5 5h14 M12 5v15 M9 20h6',
  faces: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M12 12l8-4.5 M12 12v9 M12 12L4 7.5', trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8z M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5L19 19 M5 19l1.5-1.5 M17.5 6.5L19 5',
  wire: 'M12 3a9 9 0 100 18 9 9 0 000-18z M3 12h18 M12 3c3 3 3 15 0 18 M12 3c-3 3-3 15 0 18',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4z M12 11a3 3 0 100 6 3 3 0 000-6z',
  target: 'M12 8a4 4 0 100 8 4 4 0 000-8z M12 2v4 M12 18v4 M2 12h4 M18 12h4', grid: 'M4 4h16v16H4z M4 10h16 M4 15h16 M10 4v16 M15 4v16',
  phone: 'M8 2.5h8a1.5 1.5 0 011.5 1.5v16a1.5 1.5 0 01-1.5 1.5H8A1.5 1.5 0 016.5 20V4A1.5 1.5 0 018 2.5z M11 18.5h2',
  gear: 'M12 9a3 3 0 100 6 3 3 0 000-6z M19 12a7 7 0 00-.1-1.3l2-1.6-2-3.4-2.4 1a7 7 0 00-2.2-1.3L14 3h-4l-.3 2.4a7 7 0 00-2.2 1.3l-2.4-1-2 3.4 2 1.6a7 7 0 000 2.6l-2 1.6 2 3.4 2.4-1a7 7 0 002.2 1.3L10 21h4l.3-2.4a7 7 0 002.2-1.3l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.3z',
  folder: 'M3 6h6l2 2h10v11H3z', chev: 'M6 9l6 6 6-6', chevr: 'M9 6l6 6-6 6', layers: 'M12 3l9 5-9 5-9-5z M3 13l9 5 9-5',
  chat: 'M4 5h16v11H9l-5 4z', spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  star: 'M12 3l2.7 5.6 6.1.8-4.5 4.2 1.2 6L12 16.8 6.5 19.6l1.2-6L3.2 9.4l6.1-.8z', more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  x: 'M6 6l12 12 M18 6L6 18', file: 'M6 3h8l4 4v14H6z M14 3v4h4', up: 'M12 19V5 M6 11l6-6 6 6',
  shield: 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z', plus: 'M12 5v14 M5 12h14', cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M12 12l8-4.5 M12 12v9 M12 12L4 7.5',
  pencil: 'M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19z',
  pin: 'M12 21s-6-5.3-6-10a6 6 0 1112 0c0 4.7-6 10-6 10z M12 9a2 2 0 100 4 2 2 0 000-4z',
  download: 'M12 4v11 M7 11l5 5 5-5 M5 20h14', expand: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
  undo: 'M9 7L4 12l5 5 M4 12h11a5 5 0 010 10h-3',
  spin: 'M20 12a8 8 0 11-2.6-5.9 M20 3v5h-5',
  person: 'M12 3a2.6 2.6 0 100 5.2A2.6 2.6 0 0012 3z M7 21v-6l-1-1v-2.5a2 2 0 012-2h8a2 2 0 012 2V14l-1 1v6 M12 15v6',
  branch: 'M6 4v16 M6 14c0-4 12-2 12-7 M18 7l-3-3 M18 7l3-3',
  bone: 'M7 4a2.5 2.5 0 00-2 4 2.5 2.5 0 003 3l5 5a2.5 2.5 0 003 3 2.5 2.5 0 002-4 2.5 2.5 0 00-3-3l-5-5a2.5 2.5 0 00-3-3z',
};
const ic = (n, extra = '') => `<svg class="ic" viewBox="0 0 24 24" ${extra}><path d="${ICONS[n] || ''}"/></svg>`;

const S = {
  state: null, assets: [], asset: null, vid: null, mode: 'lit', tool: 'orbit',
  notes: [], preserve: [], instruction: '', active: null, jobs: [], ai: {}, takes: 1, center: 'review',
  compare: false, cmpVid: null, search: '', stage: 'review', projects: [], scan: {}, statusF: '', project: localStorage.getItem('beshy.project') || '', scanSeen: true,
  recipe: Object.assign({
    retopo: { goal: 'reduce', target: '', keepUV: true },
    uv: { method: 'auto', layout: 'atlas', margin: '8' },
    texture: { action: 'bake', res: '2048', mapBase: true, mapRough: true, mapMetal: true, mapNormal: true },
    review: { pass: 'notes' },
    rig: { type: 'auto', naming: 'generic', aIdle: true, aWalk: true, aRun: false, aJump: false, aWave: false, keepRig: false },
  }, JSON.parse(localStorage.getItem('beshy.recipe') || '{}')), closed: JSON.parse(localStorage.getItem('beshy.closed') || '{}'),
};

const STAGES = {
  review: { label: 'Review', icon: 'chat', task: 'revise', btn: 'Generate revision', mode: 'lit' },
  retopo: { label: 'Retopology', icon: 'wire', task: 'retopo', btn: 'Run retopology', mode: 'topo' },
  uv: { label: 'UV', icon: 'grid', task: 'uv', btn: 'Unwrap UVs', mode: 'checker' },
  texture: { label: 'Texture', icon: 'layers', task: 'texture', btn: 'Generate textures', mode: 'lit' },
  rig: { label: 'Rig', icon: 'bone', task: 'rig', btn: 'Rig the model', mode: 'lit' },
};

async function api(path, body) {
  const opt = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Beshy': '1' }, body: JSON.stringify(body) };
  const r = await fetch(path, opt);
  let j = {};
  try { j = await r.json(); } catch (e) { /* not json */ }
  // A failed job is a normal reply that carries its own error text and status.
  if (!r.ok || (j.error && !j.status)) throw new Error(j.error || r.statusText || 'Request failed');
  return j;
}
function toast(msg, err = false, ms = 4200) {
  const d = document.createElement('div');
  d.className = 'toast' + (err ? ' err' : '');
  d.textContent = msg;
  $('#toasts').append(d);
  setTimeout(() => d.remove(), err ? 9000 : ms);
}
const fail = (e) => { console.error(e); toast(e.message || String(e), true); };
window.addEventListener('error', (e) => api('/api/clientlog', { msg: `${e.message} @ ${e.filename}:${e.lineno}` }).catch(() => {}));
window.addEventListener('unhandledrejection', (e) => api('/api/clientlog', { msg: 'rejection: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason) }).catch(() => {}));

// ------------------------------------------------------------------ viewport
const vp = $('#vp'), gl = $('#gl'), gl2 = $('#gl2'), ov = $('#ov');
const view = new View(gl);
const view2 = new View(gl2, view);
let W = 10, H = 10;
const dpr = () => Math.min(window.devicePixelRatio || 1, 2);

view.onCamera = () => { if (S.compare) view2.request(); drawOverlay(); updateHint(); };
new ResizeObserver(() => {
  W = vp.clientWidth; H = vp.clientHeight;
  if (W < 2 || H < 2) return;
  ov.width = W * dpr(); ov.height = H * dpr();
  view.resize(W, H); view2.resize(W, H);
  drawOverlay();
}).observe(vp);

const toU = (x, y) => [(x - W / 2) / H, (y - H / 2) / H];
const fromU = (u, w, h) => [u[0] * h + w / 2, u[1] * h + h / 2];
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function sameCam(a, b) {
  if (!a || !b) return false;
  const d = dist3(a.pos, a.target) || 1;
  return dist3(a.pos, b.pos) < d * 2e-3 && dist3(a.target, b.target) < d * 2e-3 && Math.abs(a.fov - b.fov) < 0.01;
}
const liveNotes = () => S.notes.filter((n) => !n.resolved);

function shapePath(ctx, sh, w, h, k) {
  const P = sh.pts.map((u) => fromU(u, w, h));
  ctx.beginPath();
  if (sh.type === 'pen') {
    P.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  } else if (sh.type === 'circle') {
    const [a, b] = P;
    ctx.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, 0, 0, Math.PI * 2);
  } else if (sh.type === 'box') {
    const [a, b] = P;
    ctx.rect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
  } else if (sh.type === 'arrow') {
    const [a, b] = P;
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), L = 15 * k;
    ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    ctx.moveTo(b[0] - L * Math.cos(ang - 0.45), b[1] - L * Math.sin(ang - 0.45)); ctx.lineTo(b[0], b[1]);
    ctx.lineTo(b[0] - L * Math.cos(ang + 0.45), b[1] - L * Math.sin(ang + 0.45));
  }
}
function drawShape(ctx, sh, w, h, k) {
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (sh.type === 'text') {
    const p = fromU(sh.pts[0], w, h);
    ctx.font = `600 ${17 * k}px "Segoe UI", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4 * k; ctx.strokeStyle = 'rgba(15,15,18,.85)';
    ctx.strokeText(sh.text, p[0], p[1]);
    ctx.fillStyle = RED; ctx.fillText(sh.text, p[0], p[1]);
  } else {
    shapePath(ctx, sh, w, h, k);
    ctx.lineWidth = 6 * k; ctx.strokeStyle = 'rgba(15,15,18,.45)'; ctx.stroke();
    ctx.lineWidth = 3.2 * k; ctx.strokeStyle = RED; ctx.stroke();
  }
  ctx.restore();
}
function shapeBox(sh, w, h) {
  const P = sh.pts.map((u) => fromU(u, w, h));
  let x0 = Math.min(...P.map((p) => p[0])), x1 = Math.max(...P.map((p) => p[0]));
  let y0 = Math.min(...P.map((p) => p[1])), y1 = Math.max(...P.map((p) => p[1]));
  if (sh.type === 'text') { x1 = x0 + sh.text.length * 9 * (h / H); y0 -= 12 * (h / H); y1 += 12 * (h / H); }
  return [x0, y0, x1, y1];
}
function noteBox(n, w, h) {
  let b = null;
  const add = (x0, y0, x1, y1) => { b = b ? [Math.min(b[0], x0), Math.min(b[1], y0), Math.max(b[2], x1), Math.max(b[3], y1)] : [x0, y0, x1, y1]; };
  for (const sh of n.shapes) add(...shapeBox(sh, w, h));
  for (let i = 0; i + 2 < n.tris.length; i += 9 * Math.max(1, Math.floor(n.tris.length / 9 / 80))) {
    const p = view.project(n.tris.slice(i, i + 3));
    const x = (p.x * 0.5 + 0.5) * w, y = (-p.y * 0.5 + 0.5) * h;
    add(x, y, x, y);
  }
  if (n.pin) { const p = view.project(n.pin); const x = (p.x * 0.5 + 0.5) * w, y = (-p.y * 0.5 + 0.5) * h; add(x, y, x, y); }
  return b;
}
function badgePos(n, w, h) {
  if (n.pin && !n.shapes.length) { const p = view.project(n.pin), o = 9 * (h / H); return p.behind ? null : [(p.x * 0.5 + 0.5) * w + o, (-p.y * 0.5 + 0.5) * h + o]; }
  if (n.shapes.length) {
    const sh = n.shapes[0], b = shapeBox(sh, w, h);
    if (sh.type === 'arrow' || sh.type === 'pen') return fromU(sh.pts[0], w, h);
    if (sh.type === 'text') return [b[0] - 18 * (h / H), (b[1] + b[3]) / 2];
    return [b[0] + (b[2] - b[0]) * 0.15, b[1] + (b[3] - b[1]) * 0.15];
  }
  const b = noteBox(n, w, h);
  return b ? [b[0], b[1]] : null;
}
function drawBadge(ctx, n, w, h, k, active) {
  const p = badgePos(n, w, h);
  if (!p) return;
  const r = 13 * k, x = p[0] - r * 0.7, y = p[1] - r * 0.7;
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = RED; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 5 * k; ctx.fill();
  ctx.shadowBlur = 0; ctx.lineWidth = 2 * k; ctx.strokeStyle = active ? '#ffd28a' : '#fff'; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = `700 ${14 * k}px "Segoe UI", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(n.n), x, y + 0.5 * k);
  ctx.restore();
}
function paintMarks(ctx, w, h, k, cam) {
  for (const n of liveNotes()) {
    const here = sameCam(n.cam, cam);
    if (!here && n.shapes.length) continue;
    if (here) for (const sh of n.shapes) drawShape(ctx, sh, w, h, k);
    if (here || n.tris.length || n.pin) drawBadge(ctx, n, w, h, k, n.id === S.active);
  }
}
let drag = null;
function drawOverlay() {
  const ctx = ov.getContext('2d'), k = dpr();
  ctx.clearRect(0, 0, ov.width, ov.height);
  if (!S.asset || S.center !== 'review') return;
  paintMarks(ctx, ov.width, ov.height, k, view.getCam());
  paintLabels(ctx, k);
  if (drag && drag.shape && drag.shape.pts.length > 1) drawShape(ctx, drag.shape, ov.width, ov.height, k);
}
// Names over the models shown beside this one.
function paintLabels(ctx, k) {
  ctx.font = `600 ${12 * k}px "Segoe UI", system-ui, sans-serif`; ctx.textAlign = 'center';
  let row = 0, right = -1e9;
  for (const l of view.labels) {
    const p = view.project(l.point);
    if (p.behind) continue;
    const x = (p.x + 1) / 2 * ov.width, w = ctx.measureText(l.name).width / 2 + 7 * k;
    row = x - w < right ? row + 1 : 0; right = row ? right : x + w;       // names that would touch step up a line
    const y = (1 - p.y) / 2 * ov.height - (12 + row * 21) * k;
    ctx.fillStyle = 'rgba(20,21,23,.82)'; ctx.fillRect(x - w, y - 13 * k, w * 2, 18 * k);
    ctx.fillStyle = '#d7d7da'; ctx.fillText(l.name, x, y);
  }
  ctx.textAlign = 'left';
}
function updateHighlights() {
  let flat = [];
  for (const n of liveNotes()) if (n.tris.length) flat = flat.concat(n.tris);
  if (drag && drag.tris) flat = flat.concat(drag.tris);
  view.setHighlights(flat);
}

const TOOLS = [
  ['orbit', 'cursor', 'Orbit and select (V). Drag to rotate, right-drag to pan, wheel to zoom.'],
  ['pen', 'pen', 'Draw freehand (P)'], ['circle', 'circle', 'Circle a problem (C)'], ['arrow', 'arrow', 'Arrow (A)'],
  ['box', 'box', 'Box (B)'], ['text', 'text', 'Text label (T)'], ['faces', 'faces', 'Paint faces on the model (F)'],
  ['pin', 'pin', 'Drop a pin on the surface; it stays put from every angle (N)'],
  ['eraser', 'eraser', 'Erase a mark (E)'],
];
const TIPS = {
  pen: 'Draw on the model. The view is locked while you mark it up.', circle: 'Drag a circle around the problem.',
  arrow: 'Drag an arrow; it points at where you let go.', box: 'Drag a box around the area.', text: 'Click where the label should go.',
  faces: 'Drag over the model to paint the faces you mean.', pin: 'Click a spot on the model to pin a note to it.', eraser: 'Click a mark or its number to remove that note.',
};
function setTool(t) {
  S.tool = t;
  ov.classList.toggle('draw', t !== 'orbit');
  $$('#tools button[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
  $('#textEntry').hidden = true;
  updateHint();
}
function updateHint() {
  let h = '';
  if (S.asset && S.center === 'review') {
    if (S.tool !== 'orbit') h = TIPS[S.tool] + '  Hold Shift to add to the selected note.  V returns to orbit.';
    else {
      const cam = view.getCam();
      const away = liveNotes().filter((n) => n.shapes.length && !sameCam(n.cam, cam)).length;
      if (away) h = `${away} mark${away > 1 ? 's are' : ' is'} drawn on another view. Click a note to jump back to it.`;
    }
  }
  $('#vpHint').textContent = h;
}

function evPos(e) { const r = ov.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
function pickAt(x, y) { return view.pick((x / W) * 2 - 1, -(y / H) * 2 + 1); }
function brush(x, y) {
  const R = 9;
  for (const [dx, dy] of [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R], [R * 0.7, R * 0.7], [-R * 0.7, R * 0.7], [R * 0.7, -R * 0.7], [-R * 0.7, -R * 0.7]]) {
    const h = pickAt(x + dx, y + dy);
    if (!h || drag.keys.has(h.key) || drag.tris.length > 9 * 8000) continue;
    drag.keys.add(h.key);
    drag.tris.push(...h.tri.map((v) => +v.toFixed(5)));
    drag.objects.add(h.object);
    if (!drag.first) drag.first = h;
  }
  updateHighlights();
}
ov.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !S.asset) return;
  const [x, y] = evPos(e);
  if (S.tool === 'text') {
    const t = $('#textEntry');
    t.hidden = false; t.value = '';
    t.style.left = Math.min(x, W - 250) + 'px'; t.style.top = (y - 16) + 'px';
    t.dataset.u = JSON.stringify(toU(x, y)); t.dataset.shift = e.shiftKey ? '1' : '';
    setTimeout(() => t.focus(), 0);
    return;
  }
  if (S.tool === 'eraser') return eraseAt(x, y);
  if (S.tool === 'pin') {
    const h = pickAt(x, y);
    if (!h) return toast('Click on the model to drop a pin.');
    return addMark({ kind: 'pin', pin: h.point.map((v) => +v.toFixed(5)), hit: h, shift: e.shiftKey });
  }
  ov.setPointerCapture(e.pointerId);
  drag = { shift: e.shiftKey, x0: x, y0: y };
  if (S.tool === 'faces') { drag.tris = []; drag.keys = new Set(); drag.objects = new Set(); brush(x, y); }
  else drag.shape = { type: S.tool, pts: [toU(x, y)] };
});
ov.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const [x, y] = evPos(e);
  if (drag.tris) return brush(x, y);
  if (drag.shape.type === 'pen') drag.shape.pts.push(toU(x, y)); else drag.shape.pts[1] = toU(x, y);
  drawOverlay();
});
ov.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const d = drag, [x, y] = evPos(e);
  drag = null;
  if (d.tris) {
    if (d.tris.length) addMark({ kind: 'faces', tris: d.tris, objects: [...d.objects], hit: d.first, shift: d.shift });
    else updateHighlights();
    return;
  }
  if (Math.hypot(x - d.x0, y - d.y0) < 6 && d.shape.pts.length < 6) return drawOverlay();
  addMark({ kind: d.shape.type, shape: d.shape, shift: d.shift });
});
$('#textEntry').addEventListener('keydown', (e) => {
  const t = e.target;
  if (e.key === 'Escape') { t.hidden = true; return; }
  if (e.key !== 'Enter') return;
  const text = t.value.trim();
  t.hidden = true;
  if (text) addMark({ kind: 'text', shape: { type: 'text', pts: [JSON.parse(t.dataset.u)], text }, text, shift: !!t.dataset.shift });
});
function eraseAt(x, y) {
  const cam = view.getCam();
  for (const n of [...liveNotes()].reverse()) {
    const bp = badgePos(n, W, H);
    let hit = bp && Math.hypot(bp[0] - 9 - x, bp[1] - 9 - y) < 16;
    if (!hit && sameCam(n.cam, cam)) for (const sh of n.shapes) {
      const b = shapeBox(sh, W, H);
      if (x > b[0] - 8 && x < b[2] + 8 && y > b[1] - 8 && y < b[3] + 8) hit = true;
    }
    if (hit) return removeNote(n.id);
  }
}

function anchorFor(m) {
  if (m.hit) return m.hit;
  const sh = m.shape, P = sh.pts.map((u) => fromU(u, W, H));
  let cands = [];
  if (sh.type === 'arrow') cands = [P[1], P[0]];
  else if (sh.type === 'pen') { const c = [P.reduce((a, p) => a + p[0], 0) / P.length, P.reduce((a, p) => a + p[1], 0) / P.length]; cands = [c, P[0], P[P.length >> 1]]; }
  else if (sh.type === 'text') cands = [P[0]];
  else { const c = [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2]; cands = [c, [c[0], P[0][1]], [c[0], P[1][1]], [P[0][0], c[1]], [P[1][0], c[1]]]; }
  for (const c of cands) { const h = pickAt(c[0], c[1]); if (h) return h; }
  return null;
}
const HIST = { undo: [], redo: [] };
function pushHistory() { HIST.undo.push(JSON.stringify(S.notes)); if (HIST.undo.length > 40) HIST.undo.shift(); HIST.redo = []; }
function undo(redo) {
  const from = redo ? HIST.redo : HIST.undo, to = redo ? HIST.undo : HIST.redo;
  if (!from.length) return toast(redo ? 'Nothing to redo.' : 'Nothing to undo.');
  to.push(JSON.stringify(S.notes));
  S.notes = JSON.parse(from.pop()); S.active = null;
  renumber(); updateHighlights(); drawOverlay(); renderRight(); saveReviewSoon(); updateHint();
}
function addMark(m) {
  pushHistory();
  const cam = view.getCam();
  cam.aspect = W / H;
  let n = S.notes.find((x) => x.id === S.active);
  if (!(m.shift && n && !n.resolved && sameCam(n.cam, cam))) {
    n = { id: uid(), n: 0, kind: m.kind, shapes: [], tris: [], objects: [], text: m.text || '', cam, resolved: false, anchor: null, crop: '', pin: m.pin || null };
    S.notes.push(n);
  }
  if (m.shape) n.shapes.push(m.shape);
  if (m.tris) { n.tris = n.tris.concat(m.tris); n.objects = [...new Set([...n.objects, ...m.objects])]; }
  if (!n.anchor) { const h = anchorFor(m); if (h) n.anchor = { object: h.object, point: toBlender(h.point).map((v) => +v.toFixed(4)) }; }
  renumber();
  S.active = n.id;
  updateHighlights(); drawOverlay();
  n.crop = cropNote(n);
  renderRight(); saveReviewSoon(); updateHint();
  if (!m.text) setTimeout(() => { const t = $(`.note[data-id="${n.id}"] textarea`); if (t) t.focus(); }, 30);
}
function renumber() { S.notes.filter((n) => !n.resolved).forEach((n, i) => (n.n = i + 1)); }
function removeNote(id) {
  pushHistory();
  S.notes = S.notes.filter((n) => n.id !== id);
  if (S.active === id) S.active = null;
  renumber(); updateHighlights(); drawOverlay(); renderRight(); saveReviewSoon(); updateHint();
}

function composite({ marks = true, highlights = true, maxW = 1600, context = marks } = {}) {
  view.showContext = context;
  view.showHighlights = highlights;
  view.render();
  const s = Math.min(1, maxW / gl.width);
  const c = document.createElement('canvas');
  c.width = Math.round(gl.width * s); c.height = Math.round(gl.height * s);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(c.width / 2, c.height * 0.38, 0, c.width / 2, c.height * 0.38, c.width * 0.7);
  g.addColorStop(0, '#3a3b40'); g.addColorStop(0.6, '#26272b'); g.addColorStop(1, '#1b1c1f');
  ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(gl, 0, 0, c.width, c.height);
  if (marks) paintMarks(ctx, c.width, c.height, c.height / H, view.getCam());
  view.showHighlights = view.showContext = true;
  view.render();
  return c;
}
function cropNote(n) {
  try {
    const c = composite({ maxW: 1400 });
    const b = noteBox(n, c.width, c.height);
    if (!b) return '';
    let w = Math.max((b[2] - b[0]) * 1.7, c.height * 0.22), h = Math.max((b[3] - b[1]) * 1.7, c.height * 0.22);
    if (w / h > 92 / 70) h = w * 70 / 92; else w = h * 92 / 70;
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    const o = document.createElement('canvas');
    o.width = 184; o.height = 140;
    o.getContext('2d').drawImage(c, cx - w / 2, cy - h / 2, w, h, 0, 0, 184, 140);
    return o.toDataURL('image/jpeg', 0.8);
  } catch (e) { return ''; }
}

// ------------------------------------------------------------------ review persistence
let saveTimer = null;
function saveReviewSoon() {
  localStatus();
  if (!S.asset || !S.vid) return;
  const aid = S.asset.id, vid = S.vid, data = { notes: S.notes, preserve: S.preserve, instruction: S.instruction };
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => api(`/api/assets/${aid}/versions/${vid}/review`, data).catch(() => {}), 500);
}

// ------------------------------------------------------------------ assets
async function refreshAssets() {
  const j = await api('/api/assets');
  S.assets = j.assets; S.projects = j.projects || []; S.scan = j.scan || {};
  if (S.asset) S.asset = S.assets.find((a) => a.id === S.asset.id) || null;
  renderProjects();
  renderStatusBar();
  renderTree(); renderCrumb();
  if (S.center === 'board') SETS.draw();
}
// ------------------------------------------------------------------ status
const STATUS = { working: 'AI working', handed: 'Handed off', review: 'To review', notes: 'Notes not sent', approved: 'Approved, to pick up', delivered: 'Picked up' };
function localStatus() {
  // Keeps the selected asset's marker current between library polls.
  const a = S.asset;
  if (a && a.versions.length && S.vid === a.versions[a.versions.length - 1].id && ['', 'notes'].includes(a.status || '')) {
    const n = S.notes.filter((x) => !x.resolved).length;
    a.status = n || (S.instruction || '').trim() ? 'notes' : (a.approved === S.vid ? 'approved' : '');
    a.statusText = n ? `${n} note${n === 1 ? '' : 's'} on ${S.vid} not sent yet` : a.status === 'notes' ? `An instruction on ${S.vid} is not sent yet` : a.status ? `${S.vid} approved` : '';
  }
  renderStatusBar(); renderTree();
}
function renderStatusBar() {
  for (const a of S.assets) if (activeJobsFor(a.id).length && a.status !== 'working') { a.status = 'working'; a.statusText = 'An AI job is running'; }
  const inProj = SETS.lib().filter((a) => !S.project || (S.project === '-' ? !a.project : a.project === S.project));
  const n = {};
  for (const a of inProj) if (a.status) n[a.status] = (n[a.status] || 0) + 1;
  if (S.statusF && !n[S.statusF] && S.statusF !== 'none') S.statusF = '';
  const keys = Object.keys(STATUS).filter((k) => n[k]);
  const untouched = inProj.filter((a) => !a.status).length;
  $('#statusBar').innerHTML = keys.length ? keys.map((k) => `<button class="chip ${S.statusF === k ? 'on' : ''}" data-sf="${k}" title="Show only these"><span class="st ${k}"></span>${STATUS[k]} ${n[k]}</button>`).join('')
    + `<button class="chip ${S.statusF === 'none' ? 'on' : ''}" data-sf="none" title="Assets with nothing in progress">Untouched ${untouched}</button>`
    + (n.approved ? `<button class="chip act" id="readyPrompt" title="Copy a prompt that tells your agent to bring the approved models into your project">Copy pickup prompt</button>` : '') : '';
}
$('#statusBar').addEventListener('click', (e) => {
  if (e.target.closest('#readyPrompt')) return copyPickupPrompt();
  const c = e.target.closest('[data-sf]');
  if (!c) return;
  S.statusF = S.statusF === c.dataset.sf ? '' : c.dataset.sf; renderStatusBar(); renderTree();
});
function copyPickupPrompt() {
  const pid = curProject(), ready = S.assets.filter((a) => a.status === 'approved' && (!pid || a.project === pid));
  const base = `http://127.0.0.1:${S.state.port || 47810}`, ws = S.state.workspace;
  const text = `I approved ${ready.length} model${ready.length === 1 ? '' : 's'} in Beshy (${ready.map((a) => a.name).join(', ')}) and want ${ready.length === 1 ? 'it' : 'them'} brought into the project.\n`
    + `GET ${base}/api/ready${pid ? '?project=' + pid : ''} lists what is waiting: asset id, approved version, the original source file and the path of the approved model.blend. `
    + `For each one, export it with the "export" call in that list (or copy its model.blend), bring it into the project where its source came from, check it in the game, `
    + `then POST the "markDelivered" call with {"version", "by", "path"} so Beshy shows it as picked up. `
    + `If Beshy is closed, read ${ws}${MAC ? '/' : '\\'}ready.json instead. Details are in ${S.state.agentsDoc || 'AGENTS.md'}.`;
  navigator.clipboard.writeText(text).then(() => toast('Pickup prompt copied. Paste it to your agent.'), () => prompt('Copy this prompt:', text));
}
async function setAssetFlag(a, body) {
  try { await api(`/api/assets/${a.id}/update`, body); await refreshAssets(); } catch (e) { fail(e); }
}

// ------------------------------------------------------------------ projects
const curProject = () => (S.project && S.project !== '-' && S.projects.some((p) => p.id === S.project) ? S.project : '');
let scanTimer = null;
function renderProjects() {
  const sel = $('#projSel');
  if (S.project && S.project !== '-' && !S.projects.some((p) => p.id === S.project)) S.project = '';
  const loose = SETS.lib().filter((a) => !a.project).length;
  sel.innerHTML = `<option value="">All projects (${SETS.lib().length})</option>`
    + S.projects.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${p.count})</option>`).join('')
    + (S.projects.length && loose ? `<option value="-">No project (${loose})</option>` : '')
    + `<option disabled>──────────</option><option value="+new">New project...</option>`
    + (curProject() ? `<option value="+set">Project settings and art direction...</option><option value="+del">Remove this project...</option>` : '');
  sel.value = S.project || '';
  const p = S.projects.find((x) => x.id === S.project), sc = S.scan || {};
  $('#btnProjSync').hidden = !(p && p.root) || !!sc.running;
  const bar = $('#scanBar'), pn = (S.projects.find((x) => x.id === sc.project) || {}).name || 'project';
  if (sc.running) {
    bar.hidden = false;
    bar.innerHTML = `<a id="scanCancel">Cancel</a>Importing ${esc(pn)}: ${sc.done} of ${sc.total || '...'}<div class="cur">${esc(sc.current || 'Looking for model files...')}</div><div class="bar"><i style="width:${sc.total ? Math.round(100 * sc.done / sc.total) : 0}%"></i></div>`;
    $('#scanCancel').onclick = () => api('/api/projects/cancel', {}).catch(fail);
    if (!scanTimer) scanTimer = setInterval(() => refreshAssets().catch(() => {}), 3000);
  } else {
    if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
    const errs = sc.errors || [];
    if (sc.finished && !S.scanSeen) {
      S.scanSeen = true;
      bar.hidden = false;
      bar.innerHTML = `<a id="scanClose">Close</a>${esc(pn)}: ${sc.added} imported, ${sc.updated} updated${errs.length ? `, ${errs.length} failed` : ''}.`
        + errs.map((e) => `<div class="cur" title="${esc(e.error)}">${esc(e.file.split(/[\\/]/).pop())}: ${esc(e.error.split('\n').pop())}</div>`).join('');
      $('#scanClose').onclick = () => { bar.hidden = true; };
    }
  }
}
$('#projSel').addEventListener('change', async (e) => {
  const v = e.target.value;
  if (v === '+new') { e.target.value = S.project || ''; return projectDialog(); }
  if (v === '+set') { e.target.value = S.project || ''; return projectSettings(); }
  if (v === '+del') {
    e.target.value = S.project || '';
    const p = S.projects.find((x) => x.id === S.project);
    if (!p) return;
    const all = confirm(`Remove the project "${p.name}"?\n\nOK also deletes its ${p.count} asset${p.count === 1 ? '' : 's'} from Beshy.\nCancel keeps them (you will be asked once more).`);
    if (!all && !confirm(`Remove the project "${p.name}" but keep its assets in the library?`)) return;
    try { await api(`/api/projects/${p.id}/delete`, { assets: all }); S.project = ''; localStorage.setItem('beshy.project', ''); await refreshAssets(); } catch (err) { fail(err); }
    return;
  }
  S.project = v; localStorage.setItem('beshy.project', v); renderProjects(); renderTree();
});
$('#btnProjSync').onclick = async () => { try { S.scanSeen = false; await api(`/api/projects/${S.project}/sync`, {}); await refreshAssets(); } catch (e) { fail(e); } };
async function projectSettings() {
  const pid = curProject();
  if (!pid) return;
  let name = null, style = null;
  const draw = () => {
    const p = S.projects.find((x) => x.id === pid);
    if (!p) return closeModal();
    if (name === null) { name = p.name; style = p.style || ''; }
    const m = modal(`<div class="dhead" data-narrow>${ic('folder')} ${esc(p.name)}: project settings</div>
      <div class="dsub">The art direction below is added to every brief for assets in this project: revisions, sketches, retopology, UVs, textures and AI critiques. Use it to keep all the models in one style.</div>
      <div class="dbody"><label class="field"><span>Name</span><input id="psName" value="${esc(name)}" spellcheck="false"></label>
      <label class="field"><span>Art direction</span><textarea id="psStyle" rows="9" spellcheck="true" placeholder="Example: Chunky, toy-like proportions. Big rounded bevels, no sharp edges. Flat saturated colours, one material slot per colour, no textures. Details are modelled, large and few. Slightly oversized handles, buttons and wheels.">${esc(style)}</textarea></label>
      <div class="field"><span>Style reference images (${p.styleRefs.length} of 8). The AI is shown these with every task.</span></div>
      <div class="row" style="flex-wrap:wrap;gap:8px">${p.styleRefs.map((f) => `<div style="position:relative"><img src="/api/projects/${pid}/style/${encodeURIComponent(f)}" title="${esc(f)}" style="width:92px;height:92px;object-fit:cover;border-radius:8px;border:1px solid var(--line)"><button class="iconbtn" data-sdel="${esc(f)}" title="Remove" style="position:absolute;top:2px;right:2px;background:var(--panel)">&times;</button></div>`).join('')}
        ${p.styleRefs.length < 8 ? '<button class="btn" id="psAdd" style="width:92px;height:92px">Add image</button>' : ''}<input type="file" id="psFile" accept="image/png,image/jpeg,image/webp" multiple hidden></div>
      ${p.root ? `<div class="dim" style="font-size:12.5px;margin-top:10px">Imports from ${esc(p.root)}</div>` : ''}</div>
      <div class="dfoot"><div class="grow"></div><button class="btn" id="psCancel">Close</button><button class="btn primary" id="psSave">Save</button></div>`, { sticky: true });
    const keep = () => { name = $('#psName', m).value; style = $('#psStyle', m).value; };
    const reload = async (j) => { S.projects = j.projects; renderProjects(); draw(); };
    $('#psCancel', m).onclick = closeModal;
    $('#psSave', m).onclick = async () => { keep(); try { const j = await api(`/api/projects/${pid}/update`, { name, style }); S.projects = j.projects; renderProjects(); closeModal(); toast('Project settings saved. They apply to the next AI task.'); } catch (e) { fail(e); } };
    if ($('#psAdd', m)) $('#psAdd', m).onclick = () => $('#psFile', m).click();
    $('#psFile', m).onchange = async (e) => {
      keep();
      try { let j; for (const f of e.target.files) j = await api(`/api/projects/${pid}/style/add`, { name: f.name, data: await readFile(f) }); if (j) await reload(j); } catch (err) { fail(err); await refreshAssets(); draw(); }
    };
    m.querySelectorAll('[data-sdel]').forEach((b) => { b.onclick = async () => { keep(); try { await reload(await api(`/api/projects/${pid}/style/delete`, { name: b.dataset.sdel })); } catch (e) { fail(e); } }; });
  };
  draw();
}
async function projectDialog() {
  let cur = null, name = '', blendOnly = false;
  const go = async (p) => { try { cur = await api('/api/browse?path=' + encodeURIComponent(p)); draw(); } catch (e) { fail(e); } };
  const draw = () => {
    const m = modal(`<div class="dhead" data-narrow>${ic('folder')} New project</div><div class="dsub">A project groups assets. Point it at a folder and Beshy imports every model file under it, keeping the sub-folders. Your files are never modified; Sync later picks up new and changed files.</div>
      <div class="dbody"><label class="field"><span>Name</span><input id="pName" value="${esc(name)}" spellcheck="false" placeholder="My game"></label>
      <div class="field"><span>Folder to import from (optional)</span></div>
      <div class="row" style="margin-bottom:8px"><button class="btn small" id="pUp" ${cur.parent === null ? 'disabled' : ''}>${ic('up')}</button>
        <input class="in" id="pPath" value="${esc(cur.path)}" placeholder="No folder: start with an empty project" spellcheck="false"></div>
      <div class="browser" style="height:220px">${cur.dirs.map((d) => `<div class="brow" data-dir="${esc(d.path)}">${ic('folder')}${esc(d.name)}</div>`).join('') || '<div class="empty">No sub-folders here.</div>'}</div>
      <label class="row" style="margin-top:10px;gap:8px"><input type="checkbox" id="pBlend" ${blendOnly ? 'checked' : ''}> Blender files only (skip .fbx, .glb and other exports)</label></div>
      <div class="dfoot"><span class="dim">${cur.path ? 'Imports everything under: ' + esc(cur.path) : 'Empty project'}</span><div class="grow"></div>
        <button class="btn" id="pCancel">Cancel</button><button class="btn primary" id="pGo">Create</button></div>`, { sticky: true });
    const keep = () => { name = $('#pName', m).value; blendOnly = $('#pBlend', m).checked; };
    $('#pUp', m).onclick = () => { keep(); go(cur.parent); };
    $('#pPath', m).onkeydown = (e) => { if (e.key === 'Enter') { keep(); go(e.target.value.trim()); } };
    $('#pCancel', m).onclick = closeModal;
    $('.browser', m).onclick = (e) => { const d = e.target.closest('[data-dir]'); if (d) { keep(); go(d.dataset.dir); } };
    $('#pGo', m).onclick = async () => {
      keep();
      const root = $('#pPath', m).value.trim();
      const nm = name.trim() || root.split(/[\\/]/).filter(Boolean).pop() || '';
      try {
        const j = await api('/api/projects', { name: nm, root, exts: blendOnly ? ['.blend'] : [] });
        S.project = j.project; localStorage.setItem('beshy.project', j.project); S.scanSeen = false;
        closeModal(); await refreshAssets();
      } catch (e) { fail(e); }
    };
  };
  await go('');
}

const fileUrl = (aid, vid, f, t) => `/files/${aid}/versions/${vid}/${f}?t=${t || 0}`;
function renderTree() {
  if (S.leftTab === 'shots') return renderShots();
  const q = S.search.toLowerCase();
  const list = SETS.lib().filter((a) => (!S.statusF || (S.statusF === 'none' ? !a.status : a.status === S.statusF)) && (!S.project || (S.project === '-' ? !a.project : a.project === S.project)) && (!q || a.name.toLowerCase().includes(q) || (a.folder || '').toLowerCase().includes(q)));
  const folders = {};
  for (const a of list) (folders[a.folder || ''] ||= []).push(a);
  let h = '';
  for (const f of Object.keys(folders).sort()) {
    const closed = S.closed[f] && !q;
    const fst = [...new Set(folders[f].map((a) => a.status).filter(Boolean))];
    if (f) h += `<div class="folder" data-folder="${esc(f)}">${ic(closed ? 'chevr' : 'chev')}${ic('folder')}<span>${esc(f)}</span><span class="fst">${closed ? fst.map((k) => `<span class="st ${k}" title="${STATUS[k]}"></span>`).join('') : ''}</span></div>`;
    if (closed) continue;
    for (const a of folders[f]) {
      const v = a.versions[a.versions.length - 1];
      const img = v ? `<img src="${fileUrl(a.id, v.id, 'thumb.png', v.t)}" alt="">` : `<span class="ph"></span>`;
      h += `<div class="arow ${S.asset && S.asset.id === a.id ? 'sel' : ''}" data-id="${a.id}" style="${f ? '' : 'padding-left:8px'}">${img}
        <span class="nm">${esc(a.name)}${v ? '' : ' <span class="dim">(building)</span>'}</span>
        ${SETS.count(a.id) ? `<button class="vbadge ${SETS.busy(a.id) ? 'busy' : ''}" data-vary="${a.id}" title="Compare its variations">${ic('branch')}${SETS.count(a.id)}</button>` : ''}
        ${a.status ? `<span class="st ${a.status}" title="${esc(STATUS[a.status] + ': ' + a.statusText)}"></span>` : ''}
        ${v && a.status !== 'working' ? `<button class="iconbtn ok ${['approved', 'delivered'].includes(a.status) ? 'on' : ''}" data-ok="${a.id}" title="${['approved', 'delivered'].includes(a.status) ? 'Approved. Click to undo.' : 'Approve this version: marks it ready for your agent to pick up'}">&#10003;</button>` : ''}
        <button class="iconbtn more" data-more="${a.id}" title="Rename, move or delete">${ic('more', 'style="stroke-width:3"')}</button></div>`;
    }
  }
  $('#tree').innerHTML = h || `<div class="empty">${S.assets.length ? 'No assets match.' : 'No assets yet.<br>Import a model, or start one from a sketch.'}</div>`;
}
$('#tree').addEventListener('click', (e) => {
  if (S.leftTab === 'shots') {
    const shots = (S.asset && S.asset.shots) || [];
    if (e.target.closest('#shotAdd')) {
      const name = (prompt('Name this view:', `View ${shots.length + 1}`) || '').trim();
      if (name) saveShots([...shots, { id: uid(), name, cam: view.getCam() }]).catch(fail);
      return;
    }
    const del = e.target.closest('[data-shotdel]');
    if (del) return saveShots(shots.filter((s) => s.id !== del.dataset.shotdel)).catch(fail);
    const row = e.target.closest('[data-shot]'), s = row && shots.find((x) => x.id === row.dataset.shot);
    if (s) view.setCam(s.cam);
    return;
  }
  const more = e.target.closest('[data-more]');
  if (more) return assetDialog(more.dataset.more);
  const vb = e.target.closest('[data-vary]');
  if (vb) { S.varyBase = null; return SETS.openVary(vb.dataset.vary); }
  const ok = e.target.closest('[data-ok]'), oa = ok && S.assets.find((x) => x.id === ok.dataset.ok);
  if (oa) return setAssetFlag(oa, { approved: ['approved', 'delivered'].includes(oa.status) ? '' : oa.versions[oa.versions.length - 1].id });
  const f = e.target.closest('.folder');
  if (f) { S.closed[f.dataset.folder] = !S.closed[f.dataset.folder]; localStorage.setItem('beshy.closed', JSON.stringify(S.closed)); return renderTree(); }
  const r = e.target.closest('.arow');
  if (r) selectAsset(r.dataset.id).catch(fail);
});
$('#assetSearch').addEventListener('input', (e) => { S.search = e.target.value; renderTree(); });

async function selectAsset(id, vid) {
  const a = S.assets.find((x) => x.id === id);
  if (!a) return;
  const changed = !S.asset || S.asset.id !== id;
  S.asset = a;
  if (changed) {
    S.preserve = []; S.cmpVid = null;
    if (S.state.settings.triangleBudget) S.recipe.retopo.target = '';
  }
  localStorage.setItem('beshy.asset', id);
  setCenter('review');
  renderTree(); renderCrumb(); renderRefs();
  const v = a.versions.find((x) => x.id === vid) || a.versions[a.versions.length - 1];
  if (!v) { S.vid = null; S.notes = []; view.clear(); view2.clear(); renderVersions(); renderRight(); renderEmpty(); drawOverlay(); return; }
  await selectVersion(v.id, changed);
}
async function selectVersion(vid, frame = false) {
  const a = S.asset, v = a.versions.find((x) => x.id === vid);
  if (!v) return;
  S.vid = vid; S.active = null; HIST.undo = []; HIST.redo = [];
  renderVersions(); renderEmpty();
  const rv = await api(`/api/assets/${a.id}/versions/${vid}/review`).catch(() => ({}));
  if (S.asset !== a || S.vid !== vid) return;
  if (vid === a.versions[a.versions.length - 1].id && a.seen !== vid) {
    // Opening the newest version counts as having looked at it.
    a.seen = vid; api(`/api/assets/${a.id}/update`, { seen: vid }).catch(() => {});
    if (a.status === 'review') { a.status = ''; a.statusText = ''; setTimeout(() => { if (S.asset === a) localStatus(); }, 0); }
  }
  S.notes = rv.notes || [];
  if (rv.preserve) S.preserve = rv.preserve;
  S.instruction = rv.instruction || '';
  renumber();
  renderRight();
  const ok = await view.load(fileUrl(a.id, vid, 'model.glb', v.t));
  if (ok) await SETS.applyContext(false);
  if (S.asset !== a || S.vid !== vid) return;
  renderAnim();
  view.setBones(S.stage === 'rig');
  if (!ok) return;
  if (frame) view.frame('persp');
  updateHighlights(); drawOverlay(); updateHint(); renderInfo();
  if (S.stage !== 'review') renderRight();
  drawUVPanel();
  await syncCompare();
}
function renderInfo() {
  const v = S.asset && S.asset.versions.find((x) => x.id === S.vid);
  const st = v && v.stats;
  $('#vpInfo').innerHTML = st ? `${esc(S.vid)} &nbsp;·&nbsp; ${Number(st.triangles || 0).toLocaleString()} tris<br>${(st.size || []).map((n) => (+n).toFixed(2)).join(' × ')} m${useLines()}` : '';
}
// What AI runs used. Claude Code also says what the same work costs at API list prices; Codex reports tokens only.
const COST_NOTE = 'The dollar figure is what the work would cost at API list prices. On a subscription you are not billed that amount; the run counts towards your plan\'s limits.';
const fmtTok = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + 'M' : n >= 1000 ? Math.round(n / 1000) + 'k' : String(n)) + ' tokens';
const fmtUse = (u) => fmtTok(u.total) + (u.priced ? ` · $${u.cost.toFixed(2)}${u.priced < u.runs ? '+' : ''} at API prices` : '');
function useLines() {
  const a = S.asset, v = a.versions.find((x) => x.id === S.vid), u = v && v.usage;
  return (u ? `<br>${fmtUse(u)}` : '') + (a.usage && a.usage.runs > (u ? u.runs : 0) ? `<br>All runs: ${fmtUse(a.usage)}` : '');
}
// The middle value of your own past runs with an AI model, for this kind of task when there are enough of them.
function usualUse(model, task) {
  const all = S.assets.flatMap((a) => a.versions).filter((v) => v.usage && v.model === model), same = all.filter((v) => v.kind === task);
  const us = (same.length >= 3 ? same : all).map((v) => v.usage);
  if (!us.length) return '';
  const mid = (k) => us.map((u) => u[k] / u.runs).sort((x, y) => x - y)[Math.floor(us.length / 2)];
  return `Usually ${fmtTok(Math.round(mid('total')))}${us.every((u) => u.priced) ? ` · $${mid('cost').toFixed(2)} at API prices` : ''} per run`;
}
function renderCrumb() {
  const a = S.asset;
  $('#crumb').innerHTML = a ? `${ic('folder')}${a.folder ? `<span>${esc(a.folder)}</span><span>/</span>` : ''}<b>${esc(a.name)}</b>${SETS.hidden(a) ? ' <button class="btn small" id="crumbVary" title="Back to the variations">Back</button>' : ''}` : '';
  if ($('#crumbVary')) $('#crumbVary').onclick = () => SETS.openVary(a.vary.asset);
  $('#btnOpenBlender').disabled = !(a && S.vid);
}
function renderEmpty() {
  const e = $('#vpEmpty');
  if (!S.asset) e.innerHTML = `<h2>Welcome to Beshy</h2><div>Import a model to review it, or start a new one from a sketch.</div>
    <div class="row"><button class="btn primary" id="e1">${ic('up')} Import a model</button><button class="btn" id="e2">${ic('pencil')} New from sketch</button></div>`;
  else if (!S.asset.versions.length) e.innerHTML = `<div class="spin"></div><div>${esc(S.asset.name)} is being built...</div>`;
  else e.innerHTML = '';
  $('#e1') && ($('#e1').onclick = importDialog);
  $('#e2') && ($('#e2').onclick = () => setCenter('sketch'));
  $('#tools').style.display = S.asset && S.asset.versions.length ? '' : 'none';
}

// ------------------------------------------------------------------ versions / compare
const MAX_JOBS = 24;   // running plus queued; the server works four at a time
S.health = {};
const liveJobs = () => S.jobs.filter((j) => !j.final);
const jobsFull = () => liveJobs().length >= MAX_JOBS;
function activeJobsFor(aid) { return S.jobs.filter((j) => j.asset === aid && !j.final); }
function dropJob(job) { S.jobs = S.jobs.filter((j) => j !== job); }
function renderVersions() {
  const a = S.asset;
  let h = '';
  if (a) {
    for (const v of a.versions) {
      const tip = [v.id, v.title, v.model ? `${v.model} (${v.effort})` : '', v.usage ? fmtUse(v.usage) : ''].filter(Boolean).join(' - ');
      h += `<div class="ver ${v.id === S.vid ? 'sel' : ''} ${S.compare && v.id === S.cmpVid && v.id !== S.vid ? 'cmp' : ''}" data-v="${v.id}" title="${esc(tip)}">
        <img src="${fileUrl(a.id, v.id, 'thumb.png', v.t)}" alt=""><span>${v.id}${{ retopo: ' · topo', uv: ' · UV', texture: ' · tex', rig: ' · rig', cleanup: ' · fix', agent: ' · agent', gameready: ' · game', parts: ' · parts' }[v.kind] || (v.variant && v.variant.n > 1 ? ` · T${v.variant.i}` : '')}</span><button class="vm" data-vm="${v.id}" title="Export, delete and more">⋯</button></div>`;
    }
    for (const j of activeJobsFor(a.id)) if (j.kind !== 'critique') h += `<div class="ver pending" title="${esc(j.phase || '')}"><div class="spin"></div><span>${esc(j.version)}</span></div>`;
  }
  $('#versions').innerHTML = h || '<span class="dim">Versions of the selected asset appear here.</span>';
  const others = a ? a.versions.filter((v) => v.id !== S.vid) : [];
  if (!others.find((v) => v.id === S.cmpVid)) S.cmpVid = others.length ? others[others.length - 1].id : null;
  if (a && S.vid && !S.cmpVidPinned) {
    const i = a.versions.findIndex((v) => v.id === S.vid);
    if (i > 0) S.cmpVid = a.versions[i - 1].id;
  }
  $('#cmpSelect').innerHTML = others.map((v) => `<option ${v.id === S.cmpVid ? 'selected' : ''}>${v.id}</option>`).join('');
  $('#cmpSelect').disabled = $('#cmpToggle').disabled = !others.length;
  const el = $('#versions .ver.sel');
  if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  renderCrumb();
}
$('#versions').addEventListener('contextmenu', (e) => { const v = e.target.closest('[data-v]'); if (v) { e.preventDefault(); versionMenu(v.dataset.v); } });
$('#versions').addEventListener('click', (e) => {
  if (e.target.dataset.vm) return versionMenu(e.target.dataset.vm);
  const v = e.target.closest('[data-v]');
  if (v && v.dataset.v !== S.vid) selectVersion(v.dataset.v).catch(fail);
});
async function syncCompare() {
  const a = S.asset, on = S.compare && a && S.cmpVid && S.cmpVid !== S.vid;
  gl2.style.display = on ? 'block' : 'none';
  compareStyle();
  if (!on) return;
  const v = a.versions.find((x) => x.id === S.cmpVid);
  view2.mode = view.mode;
  view2.showGrid = false;
  await view2.load(fileUrl(a.id, v.id, 'model.glb', v.t));
  await view2.setContext(view.ctxOpts);
  view2.render();
}
$('#cmpToggle').addEventListener('change', (e) => { S.compare = e.target.checked; renderVersions(); syncCompare().catch(fail); });
$('#cmpSelect').addEventListener('change', (e) => { S.cmpVid = e.target.value; S.cmpVidPinned = true; renderVersions(); syncCompare().catch(fail); });
function compareStyle() {
  const on = gl2.style.display === 'block', pct = +$('#cmpSlider').value, wipe = on && $('#cmpMode').value === 'wipe';
  gl2.style.opacity = wipe ? 1 : pct / 100;
  // The older version is always on the left, whichever of the two is open.
  const num = (v) => +String(v || 'V0').slice(1), curLeft = num(S.vid) < num(S.cmpVid), L = `inset(0 ${100 - pct}% 0 0)`, R = `inset(0 0 0 ${pct}%)`;
  gl.style.clipPath = wipe ? (curLeft ? L : R) : '';
  gl2.style.clipPath = wipe ? (curLeft ? R : L) : '';
  $('#wipeLine').hidden = !wipe;
  $('#wipeLine').style.left = pct + '%';
  $('#wipeL').textContent = curLeft ? S.vid : S.cmpVid;
  $('#wipeR').textContent = curLeft ? S.cmpVid : S.vid;
  $('#wipeGrab').setAttribute('aria-valuenow', Math.round(pct));
  $('#cmpPct').textContent = Math.round(pct) + '%';
  $('#cmpSlider').hidden = $('#cmpPct').hidden = $('#cmpMode').value === 'wipe';
}
$('#cmpSlider').addEventListener('input', compareStyle);
$('#cmpMode').value = localStorage.getItem('beshy.cmpMode') || 'wipe';
$('#cmpMode').addEventListener('change', (e) => { localStorage.setItem('beshy.cmpMode', e.target.value); compareStyle(); });
{
  const grab = $('#wipeGrab'), slider = $('#cmpSlider');
  const at = (pct) => { slider.value = Math.max(0, Math.min(100, pct)); compareStyle(); };
  grab.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); grab.setPointerCapture(e.pointerId); grab.focus({ preventScroll: true }); });
  grab.addEventListener('pointermove', (e) => { if (grab.hasPointerCapture(e.pointerId)) at((e.clientX - vp.getBoundingClientRect().left) / W * 100); });
  grab.addEventListener('dblclick', () => at(50));
  grab.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -2, ArrowRight: 2 }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); at(+slider.value + d); }
  });
  compareStyle();
}

// ------------------------------------------------------------------ references
function renderRefs() {
  const a = S.asset, el = $('#refs');
  $('#btnAddRef').disabled = !a;
  if (!a) { el.innerHTML = ''; return; }
  el.classList.toggle('one', a.refs.length === 1);
  el.innerHTML = a.refs.map((f) => `<div class="ref ${S.refOverlay === f ? 'on' : ''}" data-f="${esc(f)}"><img src="/files/${a.id}/refs/${esc(f)}" alt=""><div class="rb"><button data-ra="overlay" title="Overlay on the viewport to compare">${ic('layers')}</button><button data-ra="del" title="Remove">${ic('x')}</button></div></div>`).join('')
    || '<div class="refdrop">Drop, paste or add concept art.<br>The AI uses it as the target look.</div>';
}
$('#refs').addEventListener('click', (e) => {
  const r = e.target.closest('.ref');
  if (!r) return;
  const ra = e.target.closest('[data-ra]')?.dataset.ra;
  if (ra === 'overlay') return setRefOverlay(S.refOverlay === r.dataset.f ? null : r.dataset.f);
  if (ra === 'del') { if (S.refOverlay === r.dataset.f) setRefOverlay(null); return api(`/api/assets/${S.asset.id}/refs/delete`, { name: r.dataset.f }).then(afterRef).catch(fail); }
  modal(`<div class="lightbox"><img src="${r.querySelector('img').src}"></div>`, { bare: true });
});
function setRefOverlay(f) {
  S.refOverlay = f;
  const on = !!(f && S.asset);
  $('#refOverlay').hidden = $('#refCtl').hidden = !on;
  if (on) { $('#refOverlay').src = `/files/${S.asset.id}/refs/${f}`; $('#refOverlay').style.opacity = $('#refOpacity').value / 100; }
  renderRefs();
}
$('#refOpacity').addEventListener('input', (e) => { $('#refOverlay').style.opacity = e.target.value / 100; });
$('#refOff').onclick = () => setRefOverlay(null);
function afterRef(j) { const i = S.assets.findIndex((a) => a.id === j.asset.id); if (i >= 0) S.assets[i] = j.asset; if (S.asset && S.asset.id === j.asset.id) S.asset = j.asset; renderRefs(); }
const readFile = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
async function addRefFiles(files) {
  if (!S.asset) return;
  for (const f of files) if (f.type.startsWith('image/')) afterRef(await api(`/api/assets/${S.asset.id}/refs`, { image: await readFile(f) }));
}
$('#btnAddRef').onclick = () => $('#refFile').click();
$('#refFile').addEventListener('change', (e) => { addRefFiles([...e.target.files]).catch(fail); e.target.value = ''; });
$('#refPanel').addEventListener('dragover', (e) => e.preventDefault());
$('#refPanel').addEventListener('drop', (e) => { e.preventDefault(); addRefFiles([...e.dataTransfer.files]).catch(fail); });
document.addEventListener('paste', (e) => {
  if (/INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  const fs = [...(e.clipboardData?.files || [])];
  if (!fs.length) return;
  if (S.center === 'sketch') readFile(fs[0]).then(sketchLoad); else addRefFiles(fs).catch(fail);
});

// ------------------------------------------------------------------ AI settings helpers
const prov = (id) => S.state.providers.find((p) => p.id === id);
const ready = (p) => p && p.installed && p.loggedIn;
function resolveTask(task, s = S.state.settings) {
  const t = s.tasks[task] || {};
  const pid = t.provider || s.defaultProvider, p = prov(pid);
  if (!p) return null;
  const own = s.providers[pid] || {};
  const model = t.model || own.model || p.defaultModel;
  let effort = t.effort || own.effort || p.defaultEffort;
  const allowed = p.effortsByModel[model] || p.efforts;
  if (!allowed.includes(effort)) effort = allowed.includes('high') ? 'high' : allowed[allowed.length - 1];
  return { p, model, effort, label: (p.models.find((m) => m.id === model) || {}).label || model };
}
// What a send will really run with: the task's settings, unless changed for this session in the send card.
function effAI(task) {
  const r = resolveTask(task);
  if (!r) return null;
  const o = S.ai[task], p = o && prov(o.provider);
  if (!o || !ready(p)) return { ...r, over: false };
  const model = p.models.find((m) => m.id === o.model) ? o.model : p.defaultModel;
  const allowed = p.effortsByModel[model] || p.efforts;
  const effort = allowed.includes(o.effort) ? o.effort : allowed.includes('high') ? 'high' : allowed[allowed.length - 1];
  return { p, model, effort, over: true };
}
const aiPayload = (task) => { const e = effAI(task); return e && e.over ? { provider: e.p.id, model: e.model, effort: e.effort } : undefined; };
function aiPicker(task, takes) {
  const e = effAI(task);
  if (!e) return `<div class="using"><a data-act="settings">Choose an AI subscription</a></div>`;
  const ps = S.state.providers.filter(ready), allowed = e.p.effortsByModel[e.model] || e.p.efforts, usual = usualUse(e.model, task);
  const short = (l) => l.replace(/^Claude /, '').replace(/ \(.*\)$/, '');
  return `<div class="aipick" data-aitask="${task}">
    <select data-ai="provider" title="Subscription for this send">${ps.map((p) => `<option value="${p.id}" ${p.id === e.p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
    <select data-ai="model" title="Model for this send">${e.p.models.map((m) => `<option value="${esc(m.id)}" ${m.id === e.model ? 'selected' : ''}>${esc(short(m.label || m.id))}</option>`).join('')}<option value="+other">Other model id...</option></select>
    <select data-ai="effort" title="Effort for this send">${allowed.map((x) => `<option ${x === e.effort ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
    ${takes ? `<select id="takes" title="Run several agents on the same brief and keep the take you like best">${[1, 2, 3].map((n) => `<option value="${n}" ${n === S.takes ? 'selected' : ''}>${n} take${n > 1 ? 's' : ''}</option>`).join('')}</select>` : ''}</div>
    <div class="using">${e.over ? `Changed for this session only. <a data-act="aireset">Use my defaults</a>` : `Your default for this task. <a data-act="settings">Settings</a>`}${usual ? `<br><span title="${esc('Based on your own past runs with this model. ' + COST_NOTE)}">${usual}${takes && S.takes > 1 ? `, times ${S.takes} takes` : ''}</span>` : ''}</div>`;
}
function renderChips() {
  const b = S.state.blender;
  $('#blenderChip').title = b.ok ? 'Blender ' + b.version + ' connected' : 'Blender not found';
  $('#blenderChip').innerHTML = `<span class="dot ${b.ok ? '' : 'bad'}"></span>${b.ok ? 'Blender ' + esc(b.version.replace(/ LTS.*/, '')) + ' connected' : 'Blender not found'}`;
  const r = resolveTask('revise');
  $('#aiChip').classList.toggle('need', !r);
  $('#aiChip').innerHTML = `${ic('spark')}${r ? esc(r.p.name) + ' · ' + esc(r.label.replace(/^Claude /, '').replace(/ \(.*\)$/, '')) : 'Choose AI'}`;
}

// ------------------------------------------------------------------ right panel
function renderRight() {
  if (S.center === 'sketch') return renderSketchPanel();
  if (S.center === 'board') return SETS.renderPanel();
  const a = S.asset, live = liveNotes(), v = a && a.versions.find((x) => x.id === S.vid);
  let h = `<div class="panel" style="flex:none"><div class="rhead">${ic(STAGES[S.stage].icon)} ${STAGES[S.stage].label}<div class="grow"></div><span class="dim" style="font-size:12.5px;font-weight:400;white-space:nowrap">${a && S.vid ? `${S.vid} · ${live.length} note${live.length === 1 ? '' : 's'}` : ''}</span>
    ${a && S.vid && S.stage === 'review' ? `<button class="btn small" id="btnCritique" style="margin-left:4px;font-weight:400" title="Have the AI review the model and pin its own notes" ${jobsFull() || activeJobsFor(a.id).some((j) => j.kind === 'critique') ? 'disabled' : ''}>${ic('spark')} Suggest notes</button>` : ''}</div></div>`;
  h += `<div id="jobCard"></div>`;
  if (!a || !S.vid) { $('#right').innerHTML = h + (a ? '' : `<div class="card dim">Select an asset to review it.</div>`); return renderJob(); }
  if (v && v.kind !== 'import' && v.summary) h += `<div class="card"><div class="lbl">${ic('spark')} What changed in ${v.id}</div><div class="summary">${esc(v.summary.replace(/^#+ .*\n+/, '').replace(/\*\*|`/g, ''))}</div></div>`;
  for (const n of S.notes) {
    h += `<div class="card note ${n.id === S.active ? 'active' : ''} ${n.resolved ? 'resolved' : ''}" data-id="${n.id}">
      <div class="badge">${n.resolved ? '✓' : n.n}</div>
      <textarea placeholder="What should change here?" spellcheck="false">${esc(n.text)}</textarea>
      ${n.crop ? `<img class="crop" src="${n.crop}" alt="">` : '<span class="crop"></span>'}
      <div class="meta">${n.ai ? '<span style="color:var(--acc2)">AI suggestion</span>' : ''}${n.anchor ? `<span title="Object under the mark">${esc(n.anchor.object)}</span>` : ''}
        <button data-act="resolve">${n.resolved ? 'Reopen' : 'Resolve'}</button><button data-act="del">Delete</button></div></div>`;
  }
  if (!S.notes.length) h += `<div class="card dim">${S.stage === 'review' ? 'Pick a drawing tool on the left edge of the viewport and mark what is wrong. Each mark becomes a numbered note you can describe here. Or press Suggest notes and let the AI review it first.' : 'Optional: mark areas that need special care in this pass (for example where to keep more detail). Each mark becomes a numbered note.'}</div>`;
  h += recipeCard();
  h += `<div class="card"><div class="lbl">${ic('shield')} Preserve</div>
    <div class="chips">${S.preserve.map((p, i) => `<span class="pchip">${esc(p)}<button data-pdel="${i}">×</button></span>`).join('')}</div>
    <input class="in" id="preserveIn" placeholder="e.g. Silhouette, glove shape (Enter to add)" spellcheck="false"></div>`;
  h += `<div class="card"><div class="lbl">${ic('pencil')} ${S.stage === 'review' ? 'Revision instruction' : 'Extra instruction'}</div>
    <textarea class="ta" id="instr" placeholder="${S.stage === 'review' ? "Anything the marks don't say. Optional." : 'Anything specific for this pass. Optional.'}" spellcheck="false">${esc(S.instruction)}</textarea>
    <button class="btn primary big" id="btnSend" style="margin-top:10px" ${jobsFull() ? 'disabled' : ''}>${ic('spark')} ${STAGES[S.stage].btn}${S.takes > 1 ? ` · ${S.takes} takes` : ''}</button>
    ${aiPicker(STAGES[S.stage].task, true)}
    <button class="btn small" id="btnHandoff" style="margin-top:10px;width:100%" title="Write the brief to a folder and copy a prompt, so an agent in T3 or a terminal does the work with its own project knowledge">Hand this to my own agent instead...</button>
    ${S.asset && S.asset.versions.length ? (() => { const nv = S.asset.versions[S.asset.versions.length - 1].id, on = ['approved', 'delivered'].includes(S.asset.status); return `<button class="btn small ${on ? 'okbtn' : ''}" id="btnApprove" style="margin-top:6px;width:100%" title="Marks ${nv} as ready, so your own agent can find it in the ready list and bring it into your project">${on ? '&#10003; ' + nv + ' approved, ready to pick up (undo)' : 'Approve ' + nv + ': ready to pick up'}</button>`; })() : ''}
    ${S.stage !== 'review' && SETS.lib().filter((x) => x.versions.length).length > 1 ? `<button class="btn small" id="btnBatch" style="margin-top:10px;width:100%">Run on several assets...</button>` : ''}</div>`;
  $('#right').innerHTML = h;
  renderJob();
}
$('#right').addEventListener('input', (e) => {
  const card = e.target.closest('.note');
  if (card) { const n = S.notes.find((x) => x.id === card.dataset.id); if (n) { n.text = e.target.value; saveReviewSoon(); } }
  if (e.target.id === 'instr') { S.instruction = e.target.value; saveReviewSoon(); }
  if (e.target.dataset.ai) {
    const task = e.target.closest('[data-aitask]').dataset.aitask, cur = effAI(task), k = e.target.dataset.ai;
    const o = { provider: cur.p.id, model: cur.model, effort: cur.effort };
    if (k === 'model' && e.target.value === '+other') {
      // A model newer than Beshy's list: the id is passed straight to the CLI and remembered.
      const id = (prompt(`Model id for ${cur.p.name} (exactly as its CLI accepts it, for example claude-opus-5-6):`) || '').trim();
      if (!id) return renderRight();
      const xm = Object.assign({}, S.state.settings.extraModels || {});
      xm[cur.p.id] = [id, ...(xm[cur.p.id] || []).filter((x) => x !== id)];
      api('/api/settings', { extraModels: xm }).then((st) => { S.state = st; S.ai[task] = Object.assign(o, { model: id }); renderRight(); }).catch((err) => { fail(err); renderRight(); });
      return;
    }
    o[k] = e.target.value;
    if (k === 'provider') { const own = S.state.settings.providers[o.provider] || {}, p = prov(o.provider); o.model = own.model || p.defaultModel; o.effort = own.effort || p.defaultEffort; }
    S.ai[task] = o;
    return renderRight();
  }
  if (e.target.id === 'takes') { S.takes = +e.target.value || 1; return renderRight(); }
  if (e.target.dataset.rc) {
    S.recipe[S.stage][e.target.dataset.rc] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    localStorage.setItem('beshy.recipe', JSON.stringify(S.recipe));
    if (e.target.dataset.rc === 'pass') return renderRight();
  }
  if (e.target.dataset.pal !== undefined) { SK.palette[+e.target.dataset.pal] = e.target.value; savePalette(); }
  if (e.target.dataset.sk) { SK[e.target.dataset.sk] = e.target.value; if (['style', 'bevel', 'detail'].includes(e.target.dataset.sk)) localStorage.setItem('beshy.' + e.target.dataset.sk, e.target.value); }
});
$('#right').addEventListener('keydown', (e) => {
  if (e.target.id === 'preserveIn' && e.key === 'Enter' && e.target.value.trim()) {
    S.preserve.push(e.target.value.trim()); saveReviewSoon(); renderRight(); $('#preserveIn').focus();
  }
});
$('#right').addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'settings') return settingsDialog(false);
  if (act === 'waittoggle') { S.showWait = !S.showWait; return renderJob(); }
  const jc = e.target.closest('[data-job]'), jb = jc && S.jobs.find((j) => j.id === jc.dataset.job);
  if (act === 'cancel' && jb) return api(`/api/jobs/${jb.id}/cancel`, {}).catch(fail);
  if (act === 'dismiss' && jb) { dropJob(jb); renderRight(); return; }
  if (act === 'retry' && jb) return api(`/api/jobs/${jb.id}/retry`, { ai: aiPayload(jb.kind) }).then((j) => { dropJob(jb); watchJob(j.job); }).catch(fail);
  if (act === 'jobtoggle' && jb) { S.jobOpen = S.jobOpen === jb.id ? null : jb.id; return renderJob(); }
  if (act === 'aireset') { delete S.ai[e.target.closest('[data-aitask]').dataset.aitask]; return renderRight(); }
  if (e.target.dataset.pdel !== undefined) { S.preserve.splice(+e.target.dataset.pdel, 1); saveReviewSoon(); return renderRight(); }
  if (e.target.dataset.pct) {
    const tris = view.stats().reduce((a, s) => a + s.tris, 0);
    S.recipe.retopo.target = String(Math.round(tris * e.target.dataset.pct / 100));
    localStorage.setItem('beshy.recipe', JSON.stringify(S.recipe));
    return renderRight();
  }
  if (e.target.closest('#btnCheck')) return checkMesh();
  if (e.target.closest('#btnFix')) return fixMesh();
  if (e.target.closest('#btnGame')) return toolVersion('gameready', 'game-ready pass done. Its summary says what changed.');
  if (e.target.closest('#btnPartsMat')) return toolVersion('parts', 'split by material.');
  if (e.target.closest('#btnPartsAI')) return partsAI().catch(fail);
  if (e.target.closest('#btnBatch')) return batchDialog();
  if (e.target.closest('#btnSend')) return sendRevision().catch(fail);
  if (e.target.closest('#btnHandoff')) return sendRevision(true).catch(fail);
  if (e.target.closest('#btnApprove')) {
    const a = S.asset, on = ['approved', 'delivered'].includes(a.status);
    if (!on && a.status === 'notes' && !confirm('This version still has notes you have not sent. Approve it anyway?')) return;
    return setAssetFlag(a, { approved: on ? '' : a.versions[a.versions.length - 1].id }).then(renderRight);
  }
  if (e.target.closest('#btnCritique')) return sendCritique().catch(fail);
  if (e.target.closest('#palAdd')) { if (SK.palette.length < 8) SK.palette.push(['#6b7a3c', '#2b2d31', '#f5822a', '#c9c2b4', '#e9e2d2', '#3d4046', '#b23a2e', '#3a6ea5'][SK.palette.length]); savePalette(); return renderRight(); }
  if (e.target.closest('#skRefAdd')) return $('#skRefFile').click();
  if (e.target.dataset.skrefdel !== undefined) { skRefs.splice(+e.target.dataset.skrefdel, 1); return renderRight(); }
  if (e.target.dataset.paldel !== undefined) { SK.palette.splice(+e.target.dataset.paldel, 1); savePalette(); return renderRight(); }
  if (e.target.closest('#btnBuild')) return sendSketch().catch(fail);
  if (e.target.closest('#btnBuildList')) return sendList().catch(fail);
  const card = e.target.closest('.note');
  if (!card) return;
  const n = S.notes.find((x) => x.id === card.dataset.id);
  if (!n) return;
  if (act === 'del') return removeNote(n.id);
  if (act === 'resolve') { pushHistory(); n.resolved = !n.resolved; renumber(); updateHighlights(); drawOverlay(); saveReviewSoon(); return renderRight(); }
  if (S.active !== n.id || !sameCam(n.cam, view.getCam())) {
    S.active = n.id;
    $$('.note').forEach((c) => c.classList.toggle('active', c.dataset.id === n.id));
    if (!sameCam(n.cam, view.getCam())) view.setCam(n.cam);
    drawOverlay();
  }
});

function texThumb(image) {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    c.getContext('2d').drawImage(image, 0, 0, 96, 96);
    return c.toDataURL('image/jpeg', 0.8);
  } catch (e) { return ''; }
}
function recipeCard() {
  const st = S.stage, r = S.recipe[st];
  if (st === 'review') return `<div class="card"><div class="lbl">${ic('layers')} Kind of pass</div>
    <select data-rc="pass" class="sel" style="width:100%;max-width:none">${[['notes', 'Fix what I marked'], ['refine', 'Refine: add the next level of detail everywhere'], ['polish', 'Polish: edges, shading and materials only']].map(([v, l]) => `<option value="${v}" ${v === r.pass ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <div class="dim" style="margin-top:6px">${{ notes: 'Only the things you marked or wrote change.', refine: 'For a blockout or early version: keeps the shape, adds real detail. Your notes still apply.', polish: 'Keeps every shape. Cleans up edges, shading and materials. Your notes still apply.' }[r.pass] || ''}</div></div>`;
  const stats = view.stats(), tris = stats.reduce((a, s) => a + s.tris, 0);
  const chk = (key, label) => `<label class="check"><input type="checkbox" data-rc="${key}" ${r[key] ? 'checked' : ''}> ${label}</label>`;
  const sel = (key, opts) => `<select data-rc="${key}">${opts.map(([v, l]) => `<option value="${v}" ${v === r[key] ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  if (st === 'retopo') {
    return `<div class="card"><div class="lbl">${ic('wire')} Topology</div>
      <div style="margin-bottom:6px">Now: <b>${tris.toLocaleString()}</b> triangles in ${stats.length} object${stats.length === 1 ? '' : 's'}</div>
      ${stats.slice(0, 8).map((s) => `<div class="statrow"><span>${esc(s.name)}</span><span>${s.tris.toLocaleString()}</span></div>`).join('')}
      ${stats.length > 8 ? `<div class="statrow"><span>and ${stats.length - 8} more</span><span></span></div>` : ''}
      <label class="field" style="margin-top:10px"><span>Goal</span>${sel('goal', [['reduce', 'Reduce the triangle count'], ['quads', 'Rebuild as clean quads']])}</label>
      <label class="field"><span>Target triangles</span><input data-rc="target" value="${esc(r.target)}" placeholder="${retopoDefault(tris).toLocaleString()} ${S.state.settings.triangleBudget ? '(default)' : '(half)'}" inputmode="numeric"></label>
      <div class="pctrow">${[75, 50, 25, 10].map((p) => `<button class="btn small" data-pct="${p}">${p}%</button>`).join('')}</div>
      ${chk('keepUV', 'Keep existing UVs and textures working')}</div>${healthCard()}${toolsCard()}`;
  }
  if (st === 'uv') {
    const missing = stats.filter((s) => !s.uv);
    return `<div class="card"><div class="lbl">${ic('grid')} UV layout</div>
      <div class="dim" style="margin-bottom:8px">The checker shows the current UVs: squares should be square and about the same size everywhere. Pink means no UVs.</div>
      ${missing.length ? missing.slice(0, 6).map((s) => `<div class="statrow bad"><span>${esc(s.name)}</span><span>no UVs</span></div>`).join('') : stats.length ? `<div class="statrow"><span>All ${stats.length} object${stats.length === 1 ? ' has' : 's have'} UVs</span><span></span></div>` : ''}
      <label class="field" style="margin-top:10px"><span>Method</span>${sel('method', [['auto', 'Let the AI choose per part'], ['seams', 'Seams and unwrap (fewer, larger islands)'], ['smart', 'Smart UV Project (fast, more islands)']])}</label>
      <label class="field"><span>Layout</span>${sel('layout', [['atlas', 'One atlas for the whole asset'], ['object', 'Each object gets its own 0-1 square']])}</label>
      <label class="field"><span>Island margin (px at 2048)</span><input data-rc="margin" value="${esc(r.margin)}" inputmode="numeric"></label></div>`;
  }
  if (st === 'rig') {
    const ri = view.rigInfo();
    return `<div class="card"><div class="lbl">${ic('bone')} Skeleton</div>
      <div style="margin-bottom:8px">${ri.bones ? `<b>${ri.bones}</b> bones, ${view.clips.length} animation clip${view.clips.length === 1 ? '' : 's'}${view.clips.length ? ': ' + esc(view.clips.map((c) => c.name).join(', ')) : ''}` : 'This version has no skeleton yet.'}</div>
      ${ri.bones ? chk('keepRig', 'Keep this skeleton, only add animations') : ''}
      <label class="field" style="margin-top:8px"><span>What is it?</span>${sel('type', [['auto', 'Let the AI decide'], ['humanoid', 'Humanoid (two legs)'], ['quadruped', 'Four-legged'], ['prop', 'Prop with moving parts']])}</label>
      <label class="field"><span>Bone names</span>${sel('naming', [['generic', 'Plain (spine, upperarm.L)'], ['unreal', 'Unreal mannequin'], ['unity', 'Unity / Mixamo humanoid']])}</label>
      <div class="field" style="margin:8px 0 4px"><span>Animations to make</span></div>
      <div class="row" style="flex-wrap:wrap;gap:4px 16px">${chk('aIdle', 'Idle')}${chk('aWalk', 'Walk')}${chk('aRun', 'Run')}${chk('aJump', 'Jump')}${chk('aWave', 'Wave')}</div>
      <div class="dim" style="margin-top:8px">Describe any other clip in the instruction below.</div></div>`;
  }
  const tx = view.textures();
  return `<div class="card"><div class="lbl">${ic('layers')} Textures</div>
    <div style="margin-bottom:4px">${tx.maps.length ? `${tx.maps.length} image map${tx.maps.length === 1 ? '' : 's'} in this version` : 'No image textures yet'}${tx.flat.length ? `, ${tx.flat.length} flat-colour material${tx.flat.length === 1 ? '' : 's'}` : ''}.</div>
    <div class="texgrid">${tx.maps.slice(0, 8).map((m) => `<figure title="${esc(m.name)} (${m.w}x${m.h})"><img src="${texThumb(m.image)}" alt="">${esc(m.label.split(' ')[0])} ${m.w}</figure>`).join('')}
      ${tx.flat.slice(0, Math.max(0, 8 - tx.maps.length)).map((m) => `<figure title="${esc(m.name)}"><span class="sw" style="background:${m.color}"></span>${esc(m.name.slice(0, 9))}</figure>`).join('')}</div>
    <label class="field"><span>What to do</span>${sel('action', [['bake', 'Bake the current look into image textures'], ['paint', 'Create a new surface look from my notes, then bake']])}</label>
    <label class="field"><span>Resolution</span>${sel('res', [['1024', '1024 x 1024'], ['2048', '2048 x 2048'], ['4096', '4096 x 4096']])}</label>
    <div class="row" style="flex-wrap:wrap;gap:4px 16px">${chk('mapBase', 'Base colour')}${chk('mapRough', 'Roughness')}${chk('mapMetal', 'Metallic')}${chk('mapNormal', 'Normal')}</div></div>`;
}
const hk = () => (S.asset && S.vid ? `${S.asset.id}/${S.vid}` : '');
function healthCard() {
  const r = S.health[hk()], head = `<div class="card"><div class="lbl">${ic('shield')} Mesh health</div>`;
  if (!r) return `${head}<div class="dim">Looks for stray geometry, flipped faces, duplicate vertices and other things that break exports. Instant, no AI.</div>
    <button class="btn" id="btnCheck" style="margin-top:8px;width:100%" ${S.checking ? 'disabled' : ''}>${S.checking ? 'Checking...' : 'Check this mesh'}</button></div>`;
  const rows = (r.issues || []).map((i) => `<div class="statrow ${i.level === 'bad' ? 'bad' : i.level === 'info' ? 'info' : ''}" title="${esc((i.objects || []).join(', '))}"><span>${esc(i.text[0].toUpperCase() + i.text.slice(1))}</span><span>${i.count.toLocaleString()}</span></div>`).join('');
  return `${head}${rows || '<div class="statrow"><span>No problems found</span><span>OK</span></div>'}
    ${r.fixable ? `<button class="btn" id="btnFix" style="margin-top:8px;width:100%" ${S.checking ? 'disabled' : ''}>${S.checking ? 'Working...' : 'Fix what can be fixed (new version)'}</button>` : ''}</div>`;
}
function toolsCard() {
  const n = view.stats().length, dis = S.checking ? 'disabled' : '';
  return `<div class="card"><div class="lbl">${ic('cube')} Prepare for a game engine</div>
    <div class="dim">Instant, no AI. Each makes a new version.</div>
    <button class="btn" id="btnGame" style="margin-top:8px;width:100%" ${dis} title="Stands the model on the ground at the origin, applies transforms, tidies names and removes empty material slots">Make game-ready</button>
    <div class="lbl" style="margin-top:14px">${ic('grid')} Parts</div>
    <div class="dim">${n} object${n === 1 ? '' : 's'} now. Separate parts make notes, rigging and per-part edits more precise.</div>
    <button class="btn" id="btnPartsMat" style="margin-top:8px;width:100%" ${dis}>Split by material (instant)</button>
    <button class="btn" id="btnPartsAI" style="margin-top:6px;width:100%" ${jobsFull() ? 'disabled' : ''}>${ic('spark')} Split into named parts with AI</button></div>`;
}
async function toolVersion(act, done) {
  const a = S.asset, vid = S.vid;
  if (!a || S.checking) return;
  S.checking = true; renderRight();
  try {
    const j = await api(`/api/assets/${a.id}/versions/${vid}/${act}`, {});
    await refreshAssets();
    S.checking = false;
    await selectAsset(a.id, j.version);
    toast(`${j.version}: ${done}`, false, 8000);
    return;
  } catch (e) { fail(e); }
  S.checking = false; renderRight();
}
async function partsAI() {
  if (!S.asset || !S.vid) return;
  if (!resolveTask('parts')) return settingsDialog(false);
  const j = await api(`/api/assets/${S.asset.id}/revise`, { kind: 'parts', base: S.vid, shots: [], notes: [], preserve: S.preserve, instruction: S.instruction, recipe: {}, ai: aiPayload('parts') });
  toast('The AI is dividing the model into named parts. It lands as a new version.');
  watchJob(j.job);
}
async function checkMesh() {
  const k = hk(), a = S.asset, vid = S.vid;
  if (!k || S.checking) return;
  S.checking = true; renderRight();
  try { S.health[k] = (await api(`/api/assets/${a.id}/versions/${vid}/check`, {})).report; } catch (e) { fail(e); }
  S.checking = false; renderRight();
}
async function fixMesh() {
  const a = S.asset, vid = S.vid;
  if (!a || S.checking) return;
  S.checking = true; renderRight();
  try {
    const j = await api(`/api/assets/${a.id}/versions/${vid}/cleanup`, {});
    await refreshAssets();
    S.checking = false;
    await selectAsset(a.id, j.version);
    toast(`${j.version} is the cleaned-up mesh. Compare it with ${vid} to be sure nothing visible changed.`, false, 8000);
    return checkMesh();
  } catch (e) { fail(e); }
  S.checking = false; renderRight();
}
// Run the current tab's task, with the current options, on the newest version of several assets.
function batchDialog() {
  const st = S.stage, task = STAGES[st].task, list = SETS.lib().filter((a) => a.versions.length), pick = new Set(S.asset ? [S.asset.id] : []);
  const draw = () => {
    const room = MAX_JOBS - liveJobs().length;
    const m = modal(`<div class="dhead" data-narrow>${ic(STAGES[st].icon)} ${STAGES[st].label} on several assets</div>
      <div class="dsub">Uses the options set in the ${STAGES[st].label} tab and each asset's newest version. ${S.state.settings.backgroundMode ? 'One runs at a time in background mode.' : 'Up to four run at a time.'}</div>
      <div class="dbody"><div class="browser" style="height:320px">${list.map((a) => `<label class="brow"><input type="checkbox" data-b="${a.id}" ${pick.has(a.id) ? 'checked' : ''}> ${esc(a.folder ? a.folder + ' / ' : '')}${esc(a.name)} <span class="dim" style="margin-left:auto">${a.versions[a.versions.length - 1].id}</span></label>`).join('')}</div></div>
      <div class="dfoot"><button class="btn small" id="bAll">All</button><button class="btn small" id="bNone">None</button><div class="grow"></div>
        <button class="btn" id="bCancel">Cancel</button><button class="btn primary" id="bGo" ${pick.size && pick.size <= room ? '' : 'disabled'}>Run on ${pick.size} asset${pick.size === 1 ? '' : 's'}</button></div>`, { sticky: true });
    $$('[data-b]', m).forEach((c) => (c.onchange = () => { c.checked ? pick.add(c.dataset.b) : pick.delete(c.dataset.b); draw(); }));
    $('#bAll', m).onclick = () => { list.forEach((a) => pick.add(a.id)); draw(); };
    $('#bNone', m).onclick = () => { pick.clear(); draw(); };
    $('#bCancel', m).onclick = closeModal;
    $('#bGo', m).onclick = async () => {
      closeModal();
      const recipe = recipePayload();
      const useBudget = st === 'retopo' && S.state.settings.triangleBudget && !S.recipe.retopo.target;
      if (st === 'retopo' && !useBudget) {
        const tris = view.stats().reduce((x, y) => x + y.tris, 0);
        recipe.pct = tris ? Math.max(1, Math.min(100, Math.round(recipe.target / tris * 100))) : 50;
        delete recipe.target;
      }
      let n = 0;
      for (const a of list.filter((x) => pick.has(x.id))) {
        try {
          const version = a.versions[a.versions.length - 1];
          if (useBudget) recipe.target = retopoDefault(version.stats?.triangles);
          const j = await api(`/api/assets/${a.id}/revise`, { base: version.id, shots: [], notes: [], preserve: [], instruction: S.instruction, kind: task, recipe, ai: aiPayload(task) });
          watchJob(j.job); n++;
        } catch (e) { fail(e); }
      }
      if (n) toast(`${STAGES[st].label} started on ${n} asset${n === 1 ? '' : 's'}.`);
    };
  };
  draw();
}
function retopoDefault(tris) {
  const budget = S.state.settings.triangleBudget;
  return budget ? Math.min(tris || budget, budget) : Math.round(tris / 2);
}
function recipePayload() {
  const st = S.stage;
  if (st === 'review') return { pass: S.recipe.review.pass };
  const r = clone(S.recipe[st]);
  if (st === 'retopo') { const tris = view.stats().reduce((a, s) => a + s.tris, 0); r.target = parseInt(String(r.target).replace(/[^0-9]/g, ''), 10) || retopoDefault(tris); }
  if (st === 'rig') r.clips = [['aIdle', 'Idle'], ['aWalk', 'Walk'], ['aRun', 'Run'], ['aJump', 'Jump'], ['aWave', 'Wave']].filter(([k]) => r[k]).map(([, n]) => n);
  if (st === 'texture') r.maps = { base: r.mapBase, rough: r.mapRough, metal: r.mapMetal, normal: r.mapNormal };
  return r;
}
function drawUVPanel() {
  const show = S.stage === 'uv' && S.center === 'review' && S.asset && S.vid;
  $('#uvPanel').hidden = !show;
  if (!show) return;
  const r = view.drawUV($('#uvCanvas'));
  $('#uvCap').textContent = r && r.tris ? `${r.tris.toLocaleString()} UV triangles${r.out ? ` · ${r.out.toLocaleString()} outside the 0-1 square` : ''}` : 'This model has no UVs yet.';
}
function setStage(st) {
  S.stage = st;
  $$('#stageSeg button').forEach((b) => b.classList.toggle('on', b.dataset.stage === st));
  setMode(STAGES[st].mode);
  view.setBones(st === 'rig');
  if (S.center !== 'review') setCenter('review'); else renderRight();
  drawUVPanel();
}

function renderAnim() {
  const el = $('#animBar');
  el.hidden = !view.clips.length;
  if (view.clips.length) el.innerHTML = `Animation <select id="animSel"><option value="-1">Saved pose</option>${view.clips.map((c, i) => `<option value="${i}" ${i === view.playing ? 'selected' : ''}>${esc(c.name || 'Clip ' + (i + 1))} (${c.duration.toFixed(1)}s)</option>`).join('')}</select>`;
}
$('#animBar').addEventListener('change', (e) => { if (e.target.id === 'animSel') { view.playClip(+e.target.value); drawOverlay(); } });
function helpDialog() {
  const K = [['1 - 6', 'Lit, Clay, Wire, Unlit, Matcap, Normals'], ['V', 'Orbit (no drawing)'], ['P / C / A / B', 'Pen, circle, arrow, box'], ['T', 'Text note'], ['F', 'Paint faces'], ['N', 'Pin a point on the surface'], ['E', 'Eraser'],
    ['Ctrl+Z / Ctrl+Y', 'Undo / redo notes'], ['Ctrl+Enter', 'Send to the AI'], [MAC ? 'Home (fn + left arrow)' : 'Home', 'Frame the model'], ['G', 'Grid on / off'], ['R', 'Turntable on / off'], ['Esc', 'Back to orbit, or close a dialog'],
    ['Left drag', 'Orbit'], ['Right drag', 'Pan'], ['Wheel', 'Zoom'], ['Right-click a version', 'Export, run again, delete and more'], ['Drop a file', 'Model: import it. Image: add as reference'], ['Ctrl+V', 'Paste an image as reference']];
  const m = modal(`<div class="dhead" data-narrow>Shortcuts</div><div class="dbody"><div class="keys">${K.map(([k, d]) => `<kbd>${esc(MAC ? k.replace('Ctrl+Y', 'Shift+Ctrl+Z').replace(/Ctrl\+/g, '\u2318') : k)}</kbd><span>${esc(d)}</span>`).join('')}</div></div>
    <div class="dfoot"><div class="grow"></div><button class="btn" id="hClose">Close</button></div>`);
  $('#hClose', m).onclick = closeModal;
}
function renderJob() {
  const el = $('#jobCard');
  if (!el) return;
  if (!S.jobs.length) { el.innerHTML = ''; $('#vpBusy').hidden = true; return; }
  const mm = (j) => `${Math.floor(j.elapsed / 60)}:${String(j.elapsed % 60).padStart(2, '0')}`;
  const scroll = {};
  for (const lg of el.querySelectorAll('.joblog')) scroll[lg.dataset.log] = lg.scrollTop + lg.clientHeight >= lg.scrollHeight - 30 ? -1 : lg.scrollTop;
  const many = S.jobs.length > 1, wait = S.jobs.filter((j) => j.status === 'queued'), fold = wait.length > 1 && !S.showWait;
  el.innerHTML = S.jobs.filter((j) => !fold || j.status !== 'queued').map((j) => {
    const busy = !j.final, open = !many || S.jobOpen === j.id;
    return `<div class="card job" data-job="${j.id}" style="border-color:${j.status === 'error' ? 'var(--red)' : 'var(--acc)'}">
    <div class="jobhead">${busy ? '<div class="spin"></div>' : ''}<b>${esc(j.title)}${!['critique', 'vary'].includes(j.kind) && j.version ? ` · ${esc(j.version)}` : ''}</b><div class="grow"></div><span class="dim">${mm(j)}</span>
      ${many ? `<button class="btn small" data-act="jobtoggle">${open ? 'Hide' : 'Log'}</button>` : ''}
      ${busy ? '<button class="btn small" data-act="cancel">Cancel</button>' : `${j.status !== 'done' && !['sketch', 'vary'].includes(j.kind) ? '<button class="btn small" data-act="retry" title="Run the same brief again with the model chosen below">Retry</button>' : ''}<button class="btn small" data-act="dismiss">Dismiss</button>`}</div>
    <div class="dim" style="margin-top:4px">${esc(j.status === 'error' && j.error ? j.error.split('\n')[0].slice(0, 160) : j.phase)}${j.model ? ` · ${esc(j.model)} · ${esc(j.effort)}` : ''}</div>
    ${j.preview && busy && (open || many) ? `<img class="jobprev ${many && !open ? 'mini' : ''}" src="${j.preview}" alt="" title="The agent's latest check render">` : ''}
    ${open ? `<div class="joblog" data-log="${j.id}">${j.log.map((l) => `<div class="${l.k}">${esc(l.m)}</div>`).join('') || '<div class="dim">Starting...</div>'}</div>` : ''}</div>`;
  }).join('') + (wait.length > 1 ? `<div class="card job jobhead"><b>${wait.length} more waiting</b><span class="dim grow">${fold ? esc(wait.map((j) => j.title.replace(/^\S+ /, '')).join(', ')) : ''}</span><button class="btn small" data-act="waittoggle">${fold ? 'Show' : 'Hide'}</button></div>` : '');
  for (const lg of el.querySelectorAll('.joblog')) { const s = scroll[lg.dataset.log]; lg.scrollTop = s === undefined || s === -1 ? lg.scrollHeight : s; }
  const vb = $('#vpBusy'), mine = S.asset ? activeJobsFor(S.asset.id) : [];
  vb.hidden = !mine.length;
  if (mine.length) vb.innerHTML = `<div class="spin"></div><span>${mine.length > 1 ? `${mine.length} AI jobs running · ${mine.map((j) => esc(j.version)).join(', ')}` : `${esc(mine[0].phase)} · ${esc(mine[0].version)} · ${mm(mine[0])}`}</span>`;
}
async function syncJobs() {
  // Shows every job the server is working on, including ones started or recovered while this window was not looking.
  const st = await api('/api/state');
  for (const j of st.jobs) if (!S.jobs.some((x) => x.id === j.id)) watchJob(j);
}
async function watchJob(first) {
  if (S.jobs.find((x) => x.id === first.id)) return;
  const job = { ...first, log: first.log || [], final: false };
  S.jobs.push(job);
  renderRight(); renderVersions();
  const id = first.id;
  let misses = 0;
  while (S.jobs.includes(job)) {
    await new Promise((r) => setTimeout(r, 1500));
    let j;
    try { j = await api(`/api/jobs/${id}?since=${job.log.length}`); misses = 0; } catch (e) {
      if (!/no such job/i.test(e.message || '')) {
        // The server is not answering. Jobs outlive a restart, so keep asking instead of giving up.
        if (++misses === 8) { job.phase = 'Reconnecting to Beshy'; renderJob(); }
        continue;
      }
      // The server is up but does not know this id: drop the card and pick up whatever it is really running.
      dropJob(job);
      await syncJobs().catch(() => {});
      await refreshAssets().catch(() => {});
      renderRight(); renderVersions();
      return;
    }
    if (j.logLen < job.log.length) { job.log = []; continue; }   // the server restarted and began a new log
    if (!S.jobs.includes(job)) return;
    const was = job.phase + job.preview;
    Object.assign(job, { ...j, log: job.log.concat(j.log) });
    if (S.center === 'board' && was !== job.phase + job.preview) SETS.draw();
    if (['done', 'error', 'cancelled'].includes(j.status)) {
      job.final = true;
      await refreshAssets();
      const va = S.assets.find((a) => a.id === j.asset), hid = SETS.hidden(va);
      if (hid || j.kind === 'setcheck') { SETS.draw(); if (j.status === 'done' && (j.kind === 'setcheck' || !liveJobs().some((x) => x !== job && x.kind === j.kind))) notify(hid ? 'The variations are ready to compare.' : 'The set check is ready.'); }
      else notify(j.status === 'done' ? (j.kind === 'critique' ? 'The AI review is ready.' : `${j.version} of ${j.title.replace(/^\S+ /, '')} is ready.`) : j.status === 'error' ? 'A Beshy job failed.' : '');
      if (j.status === 'done' && j.kind === 'critique') { dropJob(job); applyCritique(j); return; }
      if (j.status === 'done' && j.kind === 'setcheck') { dropJob(job); renderRight(); SETS.lookDone(); return; }
      if (j.status === 'done') {
        toast(hid ? `Variation ${va.vary.n} is ready.` : j.kind === 'sketch' ? `${va ? va.name : 'The model'} is ready.` : `${j.version} is ready.`);
        const mine = S.asset && S.asset.id === j.asset;
        dropJob(job);
        // With several takes running, stay put until the last one lands so the artist is not yanked around.
        if ((mine && !activeJobsFor(j.asset).length) || (j.kind === 'sketch' && !liveJobs().length && S.center !== 'board')) await selectAsset(j.asset, j.version);
        else { renderVersions(); renderRight(); }
      } else {
        if (j.status === 'error') toast(j.error || 'The revision failed.', true);
        if (S.asset) { renderVersions(); renderEmpty(); } else { renderEmpty(); }
        renderRight();
      }
      return;
    }
    renderJob();
  }
}

async function sendRevision(handoff = false) {
  const a = S.asset, notes = liveNotes();
  if (!a || !S.vid) return;
  if (S.stage === 'review' && S.recipe.review.pass === 'notes' && !notes.length && !S.instruction.trim()) return toast('Mark something on the model or write an instruction first.', true);
  if (!handoff && !resolveTask(STAGES[S.stage].task)) return settingsDialog(false);
  const saved = view.getCam(), groups = [], around = SETS.contextWords();
  for (const n of notes) {
    let g = groups.find((x) => sameCam(x.cam, n.cam));
    if (!g) groups.push((g = { cam: n.cam, notes: [] }));
    g.notes.push(n);
  }
  if (!groups.length) groups.push({ cam: { ...saved, aspect: W / H }, notes: [] });
  const prevMode = view.mode, prevActive = S.active;
  S.active = null;
  view.setMode('lit');
  const shots = [];
  for (const g of groups) {
    view.setCam(g.cam);
    shots.push({
      clean: composite({ marks: false, highlights: false }).toDataURL('image/png'),
      annotated: composite({ marks: true }).toDataURL('image/png'),
      camera: { location: toBlender(g.cam.pos), target: toBlender(g.cam.target), fov: g.cam.fov, aspect: W / H },
    });
  }
  view.setMode(prevMode); view.setCam(saved); S.active = prevActive; drawOverlay();
  const payload = {
    base: S.vid, shots, instruction: S.instruction, preserve: S.preserve, kind: STAGES[S.stage].task, recipe: recipePayload(), ai: aiPayload(STAGES[S.stage].task),
    ...(around ? { around } : {}),
    notes: notes.map((n) => {
      const o = { n: n.n, kind: n.kind, text: n.text, shot: groups.findIndex((g) => g.notes.includes(n)) + 1, anchor: n.anchor };
      if (n.tris.length) {
        const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
        for (let i = 0; i < n.tris.length; i += 3) { const b = toBlender(n.tris.slice(i, i + 3)); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], b[k]); mx[k] = Math.max(mx[k], b[k]); } }
        o.faces = { count: n.tris.length / 9, objects: n.objects, min: mn, max: mx };
      }
      return o;
    }),
  };
  askNotify();
  if (handoff) {
    const h = await api(`/api/assets/${a.id}/handoff`, payload);
    setTimeout(() => refreshAssets().catch(() => {}), 300);
    try { await navigator.clipboard.writeText(h.prompt); } catch (e) { /* shown in the dialog instead */ }
    const m = modal(`<div class="dhead" data-narrow>${ic('spark')} Handed off</div>
      <div class="dsub">The brief, your marked-up screenshots and a copy of the model are in a folder any agent can read. Paste this into your T3 thread (it is on the clipboard already). When that agent is done it registers the result here as the next version.</div>
      <div class="dbody"><textarea class="ta" id="hoText" rows="6" readonly spellcheck="false">${esc(h.prompt)}</textarea>
        <div class="dim" style="margin-top:8px;user-select:text">${esc(h.dir)}</div></div>
      <div class="dfoot"><div class="grow"></div><button class="btn" id="hoCopy">Copy again</button><button class="btn primary" id="hoClose">Done</button></div>`);
    $('#hoCopy', m).onclick = () => { $('#hoText', m).select(); navigator.clipboard.writeText(h.prompt).then(() => toast('Copied.')).catch(() => document.execCommand('copy')); };
    $('#hoClose', m).onclick = closeModal;
    return;
  }
  const n = Math.max(1, Math.min(3, S.takes || 1, MAX_JOBS - liveJobs().length));
  for (let i = 1; i <= n; i++) {
    const j = await api(`/api/assets/${a.id}/revise`, n > 1 ? { ...payload, variant: { i, n } } : payload);
    watchJob(j.job);
  }
  toast(n > 1 ? `${n} takes started. Each becomes its own version; keep the one you like.` : 'Sent to the AI. This usually takes several minutes.');
}

function askNotify() { try { if (window.Notification && Notification.permission === 'default') Notification.requestPermission(); } catch (e) { /* unsupported */ } }
function notify(body) { try { if (body && document.hidden && window.Notification && Notification.permission === 'granted') new Notification('Beshy', { body, icon: '/icon.png' }); } catch (e) { /* unsupported */ } }

async function sendCritique() {
  if (!S.asset || !S.vid) return;
  if (!resolveTask('critique')) return settingsDialog(false);
  askNotify();
  const j = await api(`/api/assets/${S.asset.id}/revise`, { kind: 'critique', base: S.vid, ai: aiPayload('critique') });
  toast('The AI is reviewing the model. Its notes will be pinned here when it is done.');
  watchJob(j.job);
}
function applyCritique(j) {
  const res = j.result || {}, list = res.notes || [];
  if (!S.asset || S.asset.id !== j.asset || S.vid !== res.base) { renderRight(); return toast(`The AI review of ${res.base} finished, but you are looking at something else. Run it again from that version.`, true); }
  if (!list.length) { renderRight(); return toast(res.summary ? 'No problems found. ' + res.summary : 'The AI found nothing it wanted to change.', false, 9000); }
  pushHistory();
  const cam = { ...view.getCam(), aspect: W / H };
  for (const x of list) {
    const pin = x.point ? [x.point[0], x.point[2], -x.point[1]] : view.center.toArray();
    S.notes.push({ id: uid(), n: 0, kind: 'pin', shapes: [], tris: [], objects: [], text: x.text, cam, resolved: false, crop: '', pin, ai: true,
      anchor: { object: x.object || 'model', point: x.point || toBlender(pin) } });
  }
  renumber(); drawOverlay();
  for (const n of S.notes) if (n.ai && !n.crop) n.crop = cropNote(n);
  renderRight(); saveReviewSoon(); updateHint();
  toast(`${list.length} note${list.length === 1 ? '' : 's'} suggested. Edit, delete or resolve them, then generate a revision.`, false, 8000);
}

// ------------------------------------------------------------------ export, version menu, refresh, drop import
async function exportDialog(vid = S.vid) {
  const a = S.asset;
  if (!a || !vid) return;
  let cur = null, busy = false, engine = localStorage.getItem('beshy.engine') || '', lods = localStorage.getItem('beshy.lods') === '1', fmt = localStorage.getItem('beshy.fmt') || 'fbx', name = `${a.name.replace(/[^\w\- ]+/g, '').trim().replace(/ +/g, '_') || a.id}_${vid}`;
  const go = async (p) => { try { cur = await api('/api/browse?path=' + encodeURIComponent(p)); draw(); } catch (e) { fail(e); } };
  const FM = [['fbx', 'FBX (Unreal, Unity)'], ['glb', 'GLB (glTF binary)'], ['obj', 'OBJ'], ['stl', 'STL (3D printing)'], ['blend', 'Blender file'], ['mp4', 'Turntable video (MP4)']];
  const draw = () => {
    const m = modal(`<div class="dhead" data-narrow>${ic('download')} Export ${esc(a.name)} ${vid}</div><div class="dsub">Writes a full-quality copy for use outside Beshy.</div>
      <div class="dbody"><div class="row"><label class="field grow"><span>Format</span><select id="xFmt">${FM.map(([v, l]) => `<option value="${v}" ${v === fmt ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field grow"><span>File name</span><input id="xName" value="${esc(name)}" spellcheck="false"></label></div>
      ${fmt === 'fbx' ? `<label class="field"><span>Set up for</span><select id="xEngine">${[['', 'Any tool'], ['unreal', 'Unreal Engine'], ['unity', 'Unity']].map(([v, l]) => `<option value="${v}" ${v === engine ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
      ${['fbx', 'glb', 'obj'].includes(fmt) ? `<label class="check" style="margin:0 0 10px"><input type="checkbox" id="xLods" ${lods ? 'checked' : ''}> Also write LOD files at 50%, 25% and 12% of the triangles (_LOD1, _LOD2, _LOD3)</label>` : ''}
      <div class="row" style="margin-bottom:8px"><button class="btn small" id="xUp" ${cur.parent === null ? 'disabled' : ''}>${ic('up')}</button>
        <input class="in" id="xPath" value="${esc(cur.path)}" placeholder="Choose a folder" spellcheck="false"></div>
      <div class="browser" style="height:260px">${cur.dirs.map((d) => `<div class="brow" data-dir="${esc(d.path)}">${ic('folder')}${esc(d.name)}</div>`).join('') || '<div class="empty">No sub-folders here. Export will go into this folder.</div>'}</div></div>
      <div class="dfoot">${busy ? `<div class="spin"></div><span class="dim">${fmt === 'mp4' ? 'Rendering 180 frames in Blender, about a minute...' : 'Exporting...'}</span>` : `<span class="dim">Into: ${esc(cur.path || 'pick a folder')}</span>`}<div class="grow"></div>
        <button class="btn" id="xCancel">Cancel</button><button class="btn primary" id="xGo" ${cur.path && !busy ? '' : 'disabled'}>Export</button></div>`, { sticky: true });
    $('#xFmt', m).onchange = (e) => { fmt = e.target.value; if (fmt !== 'mp4') localStorage.setItem('beshy.fmt', fmt); draw(); };
    if ($('#xEngine', m)) $('#xEngine', m).onchange = (e) => { engine = e.target.value; localStorage.setItem('beshy.engine', engine); };
    if ($('#xLods', m)) $('#xLods', m).onchange = (e) => { lods = e.target.checked; localStorage.setItem('beshy.lods', lods ? '1' : '0'); };
    $('#xName', m).oninput = (e) => { name = e.target.value; };
    $('#xUp', m).onclick = () => go(cur.parent);
    $('#xPath', m).onkeydown = (e) => { if (e.key === 'Enter') go(e.target.value.trim()); };
    $('#xCancel', m).onclick = closeModal;
    $('.browser', m).onclick = (e) => { const d = e.target.closest('[data-dir]'); if (d) go(d.dataset.dir); };
    $('#xGo', m).onclick = async () => {
      busy = true; draw();
      try {
        const body = { format: fmt, dir: cur.path, name: name.trim(), clay: S.mode === 'clay', engine: fmt === 'fbx' ? engine : '', lods: lods && ['fbx', 'glb', 'obj'].includes(fmt) ? [50, 25, 12] : [] };
        let j = await api(`/api/assets/${a.id}/versions/${vid}/export`, body);
        if (j.exists) { if (!confirm(`${j.path} already exists. Replace it?`)) { busy = false; return draw(); } j = await api(`/api/assets/${a.id}/versions/${vid}/export`, { ...body, overwrite: true }); }
        closeModal(); toast('Exported to ' + j.path + (j.lods ? ` plus ${j.lods} LOD files beside it` : ''), false, 8000);
        S.state.settings.lastExport = cur.path;
      } catch (e) { busy = false; draw(); fail(e); }
    };
  };
  await go(S.state.settings.lastExport || S.state.settings.lastBrowse || '');
}
function versionMenu(vid) {
  const a = S.asset, v = a && a.versions.find((x) => x.id === vid);
  if (!v) return;
  const when = v.created ? new Date(v.created * 1000).toLocaleString() : '';
  const kind = { import: 'Imported', revise: 'Revision', sketch: 'Built from sketch', retopo: 'Retopology', uv: 'UV unwrap', texture: 'Texture', rig: 'Rig', cleanup: 'Mesh cleanup', agent: 'Returned by an agent', gameready: 'Game-ready pass', parts: 'Split into parts', vary: 'Variation' }[v.kind] || '';
  const m = modal(`<div class="dhead" data-narrow>${esc(a.name)} ${vid}</div>
    <div class="dsub">${esc([kind, v.base ? 'from ' + v.base : '', v.model ? `${v.model}, ${v.effort} effort` : '', v.seconds ? `${Math.round(v.seconds / 60) || 1} min` : '', when].filter(Boolean).join(' · '))}</div>
    <div class="dbody">${v.usage ? `<div class="use"><b>${fmtUse(v.usage)}</b><small>${fmtTok(v.usage.input)} read, ${fmtTok(v.usage.cached)} re-read from cache, ${fmtTok(v.usage.output)} written.${v.usage.priced ? ' ' + esc(COST_NOTE) : ''}</small></div>` : ''}${v.summary && v.kind !== 'import' ? `<div class="summary" style="margin-bottom:12px">${esc(v.summary.replace(/\*\*|`/g, ''))}</div>` : ''}
    <div class="menu"><button class="btn" data-m="export">${ic('download')} Export this version...</button>
      ${v.rerun ? `<button class="btn" data-m="rerun" ${jobsFull() ? 'disabled' : ''}>${ic('spark')} Run this brief again as a new version</button>` : ''}
      <button class="btn" data-m="vary">${ic('branch')} Make variations...</button>
      <button class="btn" data-m="like">${ic('plus')} New from this version...</button>
      <button class="btn" data-m="open">${ic('cube')} Open in Blender</button>
      <button class="btn" data-m="refresh">${ic('undo')} Reload after editing in Blender</button>
      <button class="btn" data-m="reveal">${ic('folder')} Show files</button>
      <button class="btn danger" data-m="delete" ${a.versions.length < 2 ? 'disabled' : ''}>${ic('trash')} Delete this version</button></div></div>
    <div class="dfoot"><div class="grow"></div><button class="btn" data-m="close">Close</button></div>`);
  m.querySelector('.dialog').onclick = async (e) => {
    const act = e.target.closest('[data-m]')?.dataset.m;
    if (!act) return;
    closeModal();
    try {
      if (act === 'export') return exportDialog(vid);
      if (act === 'like') return newFrom(a, vid);
      if (act === 'vary') { S.varyBase = vid; return SETS.openVary(SETS.hidden(a) ? a.vary.asset : a.id); }
      if (act === 'rerun') { const j = await api(`/api/assets/${a.id}/versions/${vid}/rerun`, { ai: aiPayload(v.kind) }); toast('Running the same brief again. It lands as a new version.'); return watchJob(j.job); }
      if (act === 'open') { await api(`/api/assets/${a.id}/versions/${vid}/open`, {}); return toast(`Opening ${vid} in Blender. Save there and Beshy picks the change up when you come back.`); }
      if (act === 'reveal') return api(`/api/assets/${a.id}/versions/${vid}/reveal`, {});
      if (act === 'refresh') { if (S.vid !== vid) await selectVersion(vid); return refreshFromBlender(true); }
      if (act === 'delete') {
        if (!confirm(`Delete ${vid} of "${a.name}"? This cannot be undone.`)) return;
        const j = await api(`/api/assets/${a.id}/versions/${vid}/delete`, {});
        const i = S.assets.findIndex((x) => x.id === a.id); S.assets[i] = j.asset; S.asset = j.asset;
        renderTree();
        if (S.vid === vid) await selectVersion(j.asset.versions[j.asset.versions.length - 1].id); else { renderVersions(); await syncCompare(); }
      }
    } catch (err) { fail(err); }
  };
}
let refreshing = false;
async function refreshFromBlender(force) {
  if (!S.asset || !S.vid || refreshing) return;
  refreshing = true;
  const a = S.asset.id, v = S.vid;
  try {
    if (force) toast('Reloading from Blender...');
    const j = await api(`/api/assets/${a}/versions/${v}/refresh`, { ifStale: !force });
    if (j.refreshed) {
      await refreshAssets();
      if (S.asset && S.asset.id === a && S.vid === v) await selectVersion(v);
      toast(`${v} now shows what was saved in Blender.`);
    }
  } catch (e) { if (force) fail(e); }
  refreshing = false;
}
window.addEventListener('focus', () => refreshFromBlender(false));
// Versions can also arrive from outside (an agent registering its result), so look again when the window comes back.
async function pollLibrary() {
  if (document.hidden || !S.state) return;
  const before = S.asset ? S.asset.versions.length : -1, count = S.assets.length;
  try { await refreshAssets(); await syncJobs(); } catch (e) { return; }
  if (S.asset && S.asset.versions.length > before && before >= 0 && !activeJobsFor(S.asset.id).length) {
    const nv = S.asset.versions[S.asset.versions.length - 1];
    renderVersions();
    if (nv.kind === 'agent') toast(`${nv.id} arrived: ${nv.title || 'returned by an agent'}. Click it to review.`, false, 9000);
  } else if (S.assets.length !== count) renderTree();
}
window.addEventListener('focus', pollLibrary);
setInterval(pollLibrary, 15000);

let dragDepth = 0;
const MODEL_RE = /\.(blend|glb|gltf|fbx|obj|stl|ply)$/i;
window.addEventListener('dragenter', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { dragDepth++; $('#vpDrop').hidden = S.center !== 'review'; } });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#vpDrop').hidden = true; } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => { e.preventDefault(); dragDepth = 0; $('#vpDrop').hidden = true; });
vp.addEventListener('drop', async (e) => {
  e.preventDefault();
  const files = [...e.dataTransfer.files], model = files.find((f) => MODEL_RE.test(f.name));
  try {
    if (model) {
      if (model.size > 140e6) return toast('That file is too large to drop. Use Import and pick it from its folder.', true);
      toast(`Importing ${model.name}...`);
      const j = await api('/api/assets/upload', { filename: model.name, data: await readFile(model), folder: S.asset ? S.asset.folder : '', project: curProject() });
      await refreshAssets(); await selectAsset(j.asset.id);
    } else await addRefFiles(files);
  } catch (err) { fail(err); }
});

// ------------------------------------------------------------------ shots (saved camera views)
async function saveShots(shots) {
  const j = await api(`/api/assets/${S.asset.id}/update`, { shots });
  const i = S.assets.findIndex((x) => x.id === j.asset.id); S.assets[i] = j.asset; S.asset = j.asset;
  renderTree();
}
function renderShots() {
  const a = S.asset;
  if (!a) { $('#tree').innerHTML = '<div class="empty">Select an asset to see its saved views.</div>'; return; }
  const shots = a.shots || [];
  $('#tree').innerHTML = `<div style="padding:2px 4px 8px"><button class="btn small" id="shotAdd" style="width:100%;justify-content:center">${ic('camera')} Save the current view</button></div>`
    + (shots.map((s) => `<div class="shot" data-shot="${s.id}">${ic('camera')}<span class="nm">${esc(s.name)}</span><button class="iconbtn" data-shotdel="${s.id}" title="Remove">${ic('x')}</button></div>`).join('')
      || '<div class="empty">Saved views bring the camera back to the exact same spot, so you can judge every version from the same angle.</div>');
}

// ------------------------------------------------------------------ sketch to model
const SK = { triangleBudget: '', name: '', folder: '', height: '', prompt: '', style: localStorage.getItem('beshy.style') || '',
  bevel: localStorage.getItem('beshy.bevel') || '45', detail: localStorage.getItem('beshy.detail') || '60', palette: JSON.parse(localStorage.getItem('beshy.palette') || '[]') };
SK.like = [];       // models whose style the next build should match: [{ asset, version }]
// The style picker: a search box whose list is open while the box has focus (CSS), filtered as you type.
let likeAt = 0;
const likeVersion = (a) => a.versions.find((v) => v.id === a.approved) || a.versions[a.versions.length - 1];
function pickLike(id) {
  const a = S.assets.find((x) => x.id === id);
  if (!a) return;
  addLike(a, likeVersion(a).id);
  SK.likeQ = ''; likeAt = 0;
  document.activeElement.blur();
  renderRight();
}
$('#right').addEventListener('mousedown', (e) => { if (e.target.closest('[data-likepick]')) e.preventDefault(); });   // keeps the list open until the click lands
$('#right').addEventListener('click', (e) => { const b = e.target.closest('[data-likepick]'); if (b) pickLike(b.dataset.likepick); });
$('#right').addEventListener('input', (e) => {
  if (e.target.id !== 'skLike') return;
  SK.likeQ = e.target.value; likeAt = 0;
  $('#skLikeList').innerHTML = likeRows(); $('#skLikeList').scrollTop = 0;
});
$('#right').addEventListener('keydown', (e) => {
  if (e.target.id !== 'skLike') return;
  const rows = $$('#skLikeList [data-likepick]');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    likeAt = Math.max(0, Math.min(rows.length - 1, likeAt + (e.key === 'ArrowDown' ? 1 : -1)));
    rows.forEach((r, i) => r.classList.toggle('on', i === likeAt));
    if (rows[likeAt]) rows[likeAt].scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') { e.preventDefault(); if (rows[likeAt]) pickLike(rows[likeAt].dataset.likepick); }
  else if (e.key === 'Escape') { e.stopPropagation(); e.target.blur(); }
});
document.addEventListener('click', (e) => { const b = e.target.closest('[data-likedel]'); if (b) { SK.like.splice(+b.dataset.likedel, 1); renderRight(); } });
function addLike(a, version) { SK.like = SK.like.filter((x) => x.asset !== a.id).concat({ asset: a.id, version }).slice(-3); }
function likeRows() {
  const pid = curProject(), taken = SK.like.map((x) => x.asset), words = (SK.likeQ || '').toLowerCase().split(/\s+/).filter(Boolean);
  const pname = (a) => (S.projects.find((p) => p.id === a.project) || {}).name || '';
  const hits = SETS.lib().filter((a) => a.versions.length && !taken.includes(a.id))
    .map((a) => ({ a, where: [a.project !== pid ? pname(a) : '', a.folder].filter(Boolean).join(' / ') }))
    .filter(({ a, where }) => { const t = `${a.name} ${where} ${pname(a)}`.toLowerCase(); return words.every((w) => t.includes(w)); });
  // This project's models first, then names that start with what was typed, then by name.
  const rank = ({ a }) => (pid && a.project !== pid ? 2 : 0) + (words.length && !a.name.toLowerCase().startsWith(words[0]) ? 1 : 0);
  hits.sort((x, y) => rank(x) - rank(y) || x.a.name.localeCompare(y.a.name));
  return hits.map(({ a, where }, i) => {
    const v = likeVersion(a);
    return `<button type="button" tabindex="-1" data-likepick="${esc(a.id)}" class="${i === likeAt ? 'on' : ''}"><img loading="lazy" src="${fileUrl(a.id, v.id, 'thumb.png', v.t)}" alt=""><span class="grow"><b>${esc(a.name)}</b><small>${esc(where)}</small></span></button>`;
  }).join('') || '<div class="dim" style="padding:10px">No model matches that.</div>';
}
// The project a new model lands in: the one being shown, else the one its style model belongs to.
function newProject() {
  const a = SK.like.map((x) => S.assets.find((y) => y.id === x.asset)).find((x) => x && S.projects.some((p) => p.id === x.project));
  return curProject() || (a ? a.project : '');
}
// Opens the New page with this version as the style to match. Anything already typed there stays.
function newFrom(a, vid) {
  SK.like = []; addLike(a, vid); SETS.listMode = false;
  if (a.folder) SK.folder = a.folder;
  setCenter('sketch');
  $('#right').scrollTop = 0;
  $('[data-sk=name]').focus();
}
function likeField() {
  const chips = SK.like.map((x, i) => {
    const a = S.assets.find((y) => y.id === x.asset), v = a && a.versions.find((y) => y.id === x.version);
    return v ? `<div class="like"><img src="${fileUrl(a.id, v.id, 'thumb.png', v.t)}" alt=""><span class="grow"><b>${esc(a.name)}</b><small>${v.id}</small></span><button class="iconbtn" data-likedel="${i}" title="Remove">${ic('x')}</button></div>` : '';
  }).join('');
  return `<div class="field"><span>Match the style of (optional)</span>${chips}${SK.like.length < 3 ? `<div class="likepick"><input id="skLike" value="${esc(SK.likeQ || '')}" placeholder="${SK.like.length ? 'Search to add another model...' : 'Search your models...'}" spellcheck="false" autocomplete="off"><div id="skLikeList" class="likelist">${likeRows()}</div></div>` : ''}
    ${SK.like.length ? '<small class="dim" style="display:block;margin-top:6px">A new, different object that looks like part of the same set. Its proportions, edges, materials and level of detail come from here.</small>' : ''}</div>`;
}
const savePalette = () => localStorage.setItem('beshy.palette', JSON.stringify(SK.palette));
const sk = $('#sketchCanvas'), skx = sk.getContext('2d');
let skTool = 'pencil', skDirty = false, skDown = null, skView = 'main';
const skRefs = [];     // concept art for the next build: [{ name, data }]
const skStore = {};   // view -> PNG data URL, for the views that are not on the canvas right now
const SK_VIEWS = [['main', 'Sketch'], ['front', 'Front'], ['side', 'Side'], ['back', 'Back'], ['top', 'Top']];
function skStash() { if (skDirty) skStore[skView] = sk.toDataURL('image/png'); else delete skStore[skView]; }
function skSwitch(v) {
  skStash();
  skView = v;
  sketchClear();
  if (skStore[v]) sketchLoad(skStore[v]);
  renderSketchSeg();
}
function sketchClear() { skx.fillStyle = '#f4ecdc'; skx.fillRect(0, 0, sk.width, sk.height); skDirty = false; }
function sketchLoad(dataUrl) {
  const im = new Image();
  im.onload = () => {
    sketchClear();
    const s = Math.min(sk.width / im.width, sk.height / im.height);
    skx.drawImage(im, (sk.width - im.width * s) / 2, (sk.height - im.height * s) / 2, im.width * s, im.height * s);
    skDirty = true;
  };
  im.src = dataUrl;
}
const skPos = (e) => { const r = sk.getBoundingClientRect(); return [(e.clientX - r.left) * sk.width / r.width, (e.clientY - r.top) * sk.height / r.height]; };
sk.addEventListener('pointerdown', (e) => { sk.setPointerCapture(e.pointerId); skDown = skPos(e); });
sk.addEventListener('pointermove', (e) => {
  if (!skDown) return;
  const p = skPos(e);
  skx.lineCap = 'round'; skx.lineJoin = 'round';
  skx.strokeStyle = skTool === 'pencil' ? '#2a2724' : skTool === 'red' ? '#e2452f' : '#f4ecdc';
  skx.lineWidth = skTool === 'eraser' ? 34 : 3.5;
  skx.beginPath(); skx.moveTo(skDown[0], skDown[1]); skx.lineTo(p[0], p[1]); skx.stroke();
  skDown = p; skDirty = true;
});
sk.addEventListener('pointerup', () => { skDown = null; renderSketchSeg(); });
function renderSketchSeg() {
  $('#sketchSeg').innerHTML = [['pencil', 'pencil', 'Pencil'], ['red', 'pen', 'Red callout'], ['eraser', 'eraser', 'Eraser']]
    .map(([id, i, l]) => `<button data-sk="${id}" class="${skTool === id ? 'on' : ''}">${ic(i)} ${l}</button>`).join('');
  $('#sketchViewSeg').innerHTML = SK_VIEWS.map(([id, l]) => `<button data-skv="${id}" class="${skView === id ? 'on' : ''}" title="${id === 'main' ? 'A free sketch from any angle' : 'A flat drawing of the ' + l.toLowerCase() + ' view. Optional: more views mean a more accurate model'}">${l}${skStore[id] || (id === skView && skDirty) ? ' •' : ''}</button>`).join('');
}
$('#sketchViewSeg').addEventListener('click', (e) => { const b = e.target.closest('[data-skv]'); if (b && b.dataset.skv !== skView) skSwitch(b.dataset.skv); });
$('#sketchSeg').addEventListener('click', (e) => { const b = e.target.closest('[data-sk]'); if (b) { skTool = b.dataset.sk; renderSketchSeg(); } });
$('#btnSketchClear').onclick = sketchClear;
$('#btnSketchLoad').onclick = () => $('#sketchFile').click();
$('#sketchFile').addEventListener('change', async (e) => { if (e.target.files[0]) sketchLoad(await readFile(e.target.files[0])); e.target.value = ''; });
$('#btnSketchClose').onclick = () => setCenter('review');
$('.sketchvp').addEventListener('dragover', (e) => e.preventDefault());
$('.sketchvp').addEventListener('drop', async (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) sketchLoad(await readFile(f)); });

document.addEventListener('change', async (e) => {
  if (e.target.id !== 'skRefFile') return;
  for (const f of e.target.files) if (skRefs.length < 6) skRefs.push({ name: f.name, data: await readFile(f) });
  renderRight();
});
// A redraw of the right panel must not take the cursor away from someone typing in it.
function keepFocus() {
  const f = document.activeElement, sel = !$('#right').contains(f) ? '' : f.id ? '#' + f.id : f.dataset.sk ? `[data-sk=${f.dataset.sk}]` : f.dataset.vy ? `[data-vy=${f.dataset.vy}]` : '';
  const at = sel && ['text', 'textarea'].includes(f.type) ? f.selectionStart : null;
  return () => {
    const back = sel && $('#right').querySelector(sel);
    if (back) { back.focus({ preventScroll: true }); if (typeof at === 'number') back.setSelectionRange(at, at); }
  };
}
function renderSketchPanel() {
  const folders = [...new Set(S.assets.map((a) => a.folder).filter(Boolean))];
  const busy = jobsFull(), pid = newProject();
  const back = keepFocus(), many = SETS.listMode, only = (h) => (many ? '' : h);
  $('#right').innerHTML = `<div class="panel" style="flex:none"><div class="rhead">${ic('spark')} New model</div></div>
    <div id="jobCard"></div>
    <div class="card"><div class="seg wide" style="margin-bottom:12px"><button data-skmode="one" class="${many ? '' : 'on'}">One model</button><button data-skmode="list" class="${many ? 'on' : ''}">A list of models</button></div>
      <div class="dim" style="margin-bottom:10px">${many ? `Type or paste what you need on the left. Everything here applies to all of them${pid ? ', and they land in the project <b>' + esc((S.projects.find((p) => p.id === pid) || {}).name || '') + '</b>' : ''}.</div>` : `Start a model from a description, concept art, a sketch, or any mix of them. The AI builds a first version in Blender${pid ? ' in the project <b>' + esc((S.projects.find((p) => p.id === pid) || {}).name || '') + '</b>, following its art direction' : ''}. Then review it like any other model. The canvas on the left is optional.</div>`}
      ${only(`<label class="field"><span>Name</span><input data-sk="name" value="${esc(SK.name)}" placeholder="Rescue radio" spellcheck="false"></label>`)}
      <label class="field"><span>Folder (optional)</span><input data-sk="folder" value="${esc(SK.folder)}" list="folders" placeholder="Gear" spellcheck="false"><datalist id="folders">${folders.map((f) => `<option value="${esc(f)}">`).join('')}</datalist></label>
      ${many ? `<label class="field"><span>What they have in common (optional)</span><textarea id="lsCommon" rows="3" placeholder="Props for an old fishing harbour. Worn and salty." spellcheck="false">${esc(SETS.LIST.common)}</textarea></label>` : ''}
      ${only(`<label class="field"><span>Height in cm (optional)</span><input data-sk="height" value="${esc(SK.height)}" placeholder="24" inputmode="decimal"></label>
      <label class="field"><span>What is it?</span><textarea data-sk="prompt" rows="4" placeholder="A chunky handheld rescue radio with an orange push-to-talk button and a rubber bumper." spellcheck="false">${esc(SK.prompt)}</textarea></label>`)}
      <label class="field"><span>Triangle budget per model</span><input data-sk="triangleBudget" inputmode="numeric" value="${esc(SK.triangleBudget)}" placeholder="${S.state.settings.triangleBudget ? S.state.settings.triangleBudget.toLocaleString() + ' (default)' : 'No limit'}"></label>
      <div class="using" style="margin:-4px 0 10px;text-align:left">Blank uses <a data-act="settings">Settings</a>. Enter 0 for no limit. Beshy can simplify dense meshes with removable modifiers.</div>
      ${likeField()}
      ${many && !SK.like.length ? `<label class="check" style="margin-bottom:12px" title="The others wait for it, then match its proportions, edges, materials and level of detail"><input type="checkbox" id="lsFollow" ${SETS.LIST.follow ? 'checked' : ''}> Build the first one first, then match the rest to it</label>` : ''}
      ${only(`<div class="field"><span>Concept art (optional, up to 6 images)</span></div>
      <div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:10px">${skRefs.map((r, i) => `<span style="position:relative"><img src="${r.data}" title="${esc(r.name)}" style="width:64px;height:64px;object-fit:cover;border-radius:6px;border:1px solid var(--line)"><button class="iconbtn" data-skrefdel="${i}" title="Remove" style="position:absolute;top:0;right:0;background:var(--panel)">&times;</button></span>`).join('')}
        ${skRefs.length < 6 ? '<button class="btn small" id="skRefAdd" style="height:64px">Add image</button>' : ''}<input type="file" id="skRefFile" accept="image/png,image/jpeg,image/webp" multiple hidden></div>`)}
      ${SK.like.length ? '' : `<label class="field"><span>Art style (remembered)</span><textarea data-sk="style" rows="3" placeholder="Stylised, chunky, bevelled forms; matte painted plastic..." spellcheck="false">${esc(SK.style)}</textarea></label>
      <label class="field"><span>Corner radius</span><input type="range" min="0" max="100" data-sk="bevel" value="${esc(SK.bevel)}"></label><div class="rangelbl"><span>sharp</span><span>soft</span></div>
      <label class="field" style="margin-top:8px"><span>Level of detail</span><input type="range" min="0" max="100" data-sk="detail" value="${esc(SK.detail)}"></label><div class="rangelbl"><span>blockout</span><span>fully detailed</span></div>
      <div class="field" style="margin:8px 0 4px"><span>Palette (optional)</span></div>
      <div class="pal">${SK.palette.map((c, i) => `<span class="sw"><input type="color" data-pal="${i}" value="${esc(c)}"><button data-paldel="${i}" title="Remove">×</button></span>`).join('')}
        <button class="btn small" id="palAdd" ${SK.palette.length >= 8 ? 'disabled' : ''}>${ic('plus')} Colour</button></div>`}
      <button class="btn primary big" id="${many ? 'btnBuildList' : 'btnBuild'}" ${busy ? 'disabled' : ''}>${ic('spark')} Build model</button>
      ${aiPicker('sketch', false)}</div>`;
  back();
  if (many) SETS.draw();
  renderJob();
}
function sketchBudget() {
  return SK.triangleBudget.trim() ? { triangleBudget: SK.triangleBudget.trim() } : {};
}
async function sendList() {
  $('#btnBuildList').disabled = true;
  await SETS.sendList({ ...sketchBudget(), folder: SK.folder.trim(), project: newProject(), ...(SK.like.length ? { like: SK.like } : { style: SK.style, bevel: SK.bevel, detail: SK.detail, palette: SK.palette }), ai: aiPayload('sketch') }, 'sketch');
  if (!SETS.listMode) SK.triangleBudget = '';
  SK.like = []; SK.likeQ = '';
  renderRight();
}
async function sendSketch() {
  skStash();
  if (!SK.prompt.trim() && !Object.keys(skStore).length && !skRefs.length) return toast('Describe what to build, add concept art, or draw a sketch first.', true);
  if (!resolveTask('sketch')) return settingsDialog(false);
  const j = await api('/api/assets/sketch', { ...sketchBudget(), name: SK.name.trim() || 'New model', folder: SK.folder.trim(), project: newProject(), height: SK.height.trim(), prompt: SK.prompt, ...(SK.like.length ? { like: SK.like } : { style: SK.style, bevel: SK.bevel, detail: SK.detail, palette: SK.palette }), sketch: skStore.main || null, views: Object.fromEntries(Object.entries(skStore).filter(([k]) => k !== 'main')), refs: skRefs.map((r) => r.data), ai: aiPayload('sketch') });
  // Sent: start the next one clean, so an old sketch or description never ends up in another model.
  skRefs.length = 0; SK.like = []; SK.likeQ = ''; SK.name = SK.prompt = SK.height = SK.triangleBudget = '';
  Object.keys(skStore).forEach((k) => delete skStore[k]);
  skView = 'main'; sketchClear(); renderSketchSeg();
  toast('Building. This usually takes several minutes.');
  await refreshAssets();
  watchJob(j.job);
}
function setCenter(c) {
  S.center = c;
  $('#reviewPane').hidden = c !== 'review';
  $('#sketchPane').hidden = c !== 'sketch' || SETS.listMode;
  $('#boardPane').hidden = !SETS.onPage();
  SETS.draw();
  if (c === 'sketch') { renderSketchSeg(); if (!skDirty) sketchClear(); }
  renderRight();
}

// ------------------------------------------------------------------ modals
function modal(html, { bare = false, sticky = false } = {}) {
  const m = $('#modal');
  m.innerHTML = bare ? html : `<div class="dialog ${html.includes('data-narrow') ? 'narrow' : ''}">${html}</div>`;
  m.hidden = false;
  m.onclick = (e) => { if (e.target === m && !sticky) closeModal(); else if (bare && !sticky) closeModal(); };
  return m;
}
function closeModal() { $('#modal').hidden = true; $('#modal').innerHTML = ''; }

// ------------------------------------------------------------------ updates
let UP = { state: '' }, upTimer = 0;
const upWorking = (s) => ['downloading', 'waiting', 'installing'].includes(s);
function renderUpdate() {
  const b = $('#btnUpdate');
  b.hidden = !UP.state;
  b.textContent = UP.state === 'available' ? `Update to ${UP.latest}` : UP.state === 'waiting' ? 'Update waiting' : 'Updating...';
  b.title = 'A new version of Beshy is ready to install';
}
const noteLine = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '$1');
function relNotes(md) {
  return md.split(/\r?\n/).reduce((h, l) => {
    const li = l.match(/^\s*[-*] (.*)/), open = h.endsWith('</li>');
    return h + (li ? (open ? '' : '<ul>') + `<li>${noteLine(li[1])}</li>` : (open ? '</ul>' : '') + (l.trim() ? `<p>${noteLine(l.replace(/^#+ /, ''))}</p>` : ''));
  }, '').replace(/<\/li>$/, '</li></ul>');
}
async function updateDialog() {
  UP = await api('/api/update'); renderUpdate();
  let gone = 0;
  const mb = (n) => (n / 1048576).toFixed(1);
  const draw = () => {
    const u = UP, jobs = `${u.jobs} AI job${u.jobs === 1 ? '' : 's'}`;
    const body = u.state === 'downloading' ? `Downloading${u.size ? `: ${mb(u.done)} of ${mb(u.size)} MB` : ''}<div class="upbar"><i style="width:${u.size ? u.done / u.size * 100 : 30}%"></i></div>`
      : u.state === 'waiting' ? `Ready to install. Beshy is waiting for ${u.jobs ? jobs : 'its current work'} to finish, so nothing is lost. You can keep working.`
        : u.state === 'installing' ? 'Installing. Beshy closes and comes back by itself, usually within a minute. This page reloads when it is back.'
          : `${u.error ? `<div class="bad" style="margin-bottom:10px">${esc(u.error)}</div>` : ''}<div class="relnotes">${relNotes(u.notes)}</div>
            <div class="dim">${u.kind === 'manual' ? 'This copy of Beshy can\'t update itself. Download the new version instead.' : u.kind === 'git' ? 'This copy runs from its code folder, so updating pulls the newest code from GitHub. It stops if you have changes there.' : `${u.size ? mb(u.size) + ' MB. ' : ''}Your models and settings stay as they are.`}${u.kind !== 'manual' && u.jobs ? ` It waits for ${jobs} to finish first.` : ''}</div>`;
    const m = modal(`<div data-narrow class="dhead" id="upDlg">Beshy ${esc(u.latest)}</div><div class="dsub">You have ${esc(u.version)}.</div><div class="dbody">${body}</div>
      <div class="dfoot"><a class="dim" href="${esc(u.page)}" target="_blank" rel="noopener">Download page</a><div class="grow"></div>
      ${u.state === 'waiting' ? '<button class="btn" id="upStop">Don\'t update now</button>' : ''}${u.state === 'installing' ? '' : `<button class="btn" id="upClose">${upWorking(u.state) ? 'Hide' : 'Later'}</button>`}
      ${u.state === 'available' && u.kind !== 'manual' ? '<button class="btn primary" id="upGo">Update now</button>' : ''}</div>`, { sticky: true });
    if ($('#upClose', m)) $('#upClose', m).onclick = closeModal;
    if ($('#upStop', m)) $('#upStop', m).onclick = () => api('/api/update/cancel', {}).catch(fail);
    if ($('#upGo', m)) $('#upGo', m).onclick = async () => {
      try { await saveReviewNow(); UP = await api('/api/update/install', {}); renderUpdate(); draw(); watch(); } catch (e) { fail(e); }
    };
  };
  const watch = () => {
    clearInterval(upTimer);
    upTimer = setInterval(async () => {
      let u;
      try { u = await (await fetch('/api/update')).json(); } catch (e) {
        if (UP.state !== 'installing') { UP.state = 'installing'; renderUpdate(); if ($('#upDlg')) draw(); }
        if (++gone === 180) toast('Beshy has not come back yet. Start it again from its icon.', true, 60000);
        return;
      }
      if (u.version !== UP.version) { clearInterval(upTimer); await saveReviewNow().catch(() => {}); return location.reload(); }
      if (gone && u.state !== 'installing') { clearInterval(upTimer); closeModal(); UP = u; renderUpdate(); return toldUpdate(u); }
      const same = JSON.stringify(u) === JSON.stringify(UP), shown = $('#upDlg') && !$('#modal').hidden;
      UP = u; renderUpdate();
      if (!upWorking(u.state)) clearInterval(upTimer);
      if (!same && shown) draw();
    }, 1000);
  };
  draw();
  if (upWorking(UP.state)) watch();
}
function toldUpdate(u) {
  if (u.updated) toast(`Beshy is now ${u.updated}.`, false, 8000);
  if (u.failed) toast(`The update did not work, and your version was put back. ${u.failed}`, true, 30000);
  if (u.updated || u.failed) api('/api/update/seen', {}).catch(() => {});
}

// ------------------------------------------------------------------ phone access
async function phoneDialog(onboarding = false) {
  let d = await api('/api/phone'), via = '', busy = '', enable = '', note = '';
  const ago = (t) => { const m = Math.round((Date.now() / 1000 - t) / 60); return m < 2 ? 'now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const set = async (what, path, body) => {
    busy = what; note = ''; draw();
    try { const r = await api(path, body); d = { ...d, ...r }; enable = (r.tailscale || {}).enable || ''; } catch (e) { note = e.message; }
    busy = ''; draw();
  };
  const urls = () => ({ ts: (d.tailscale || {}).url || '', wifi: d.wifiUrl });
  const draw = () => {
    const ts = d.tailscale || {}, u = urls();
    if (!u[via]) via = u.ts ? 'ts' : u.wifi ? 'wifi' : '';
    const sw = (id, on, title, sub) => `<label class="prow"><span class="grow"><b>${title}</b><small>${sub}</small></span><span class="toggle"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} ${busy ? 'disabled' : ''}><span></span></span></label>`;
    const tsBox = {
      missing: ['Not installed on this computer', 'Install it here and on your phone, and sign in to both with the same account. It is free for personal use.', '<button class="btn small" id="tsGet">Get Tailscale</button><button class="btn small" id="tsAgain">Check again</button>'],
      signedout: ['Not connected', 'Open Tailscale and sign in. This page notices by itself.', '<button class="btn small primary" id="tsOpen">Open Tailscale</button><button class="btn small" id="tsAgain">Check again</button>'],
      off: ['Ready to connect', enable ? 'Your Tailscale account needs HTTPS allowed once. Open the page, allow it, then press Connect again.' : 'Gives this computer a private address that only your own Tailscale devices can open.', `${enable ? '<button class="btn small primary" id="tsAllow">Open the page</button>' : ''}<button class="btn small ${enable ? '' : 'primary'}" id="tsOn">${busy === 'ts' ? 'Connecting...' : 'Connect'}</button>`],
      on: ['Connected', `<span style="user-select:text">${esc(u.ts)}</span>`, '<button class="btn small" id="tsOff">Disconnect</button>'],
    }[ts.state || 'missing'];
    let h = `<div class="dhead" data-narrow>${ic('phone')} ${onboarding ? 'Use Beshy from your phone?' : 'Beshy on your phone'}</div><div class="dsub">${onboarding ? 'Optional. You can set this up later with the phone button at the top. ' : ''}Review, compare, approve and send notes from your phone. The computer does the work, so it has to be on.</div><div class="dbody">
      ${sw('phOn', d.enabled, 'Phone access', d.enabled ? 'On. Beshy keeps running when you close its window.' : 'Off. Nothing outside this computer can reach Beshy.')}`;
    if (d.error) h += `<div class="bad" style="margin:6px 0">${esc(d.error)}</div>`;
    if (note) h += `<div class="bad" style="margin:6px 0">${esc(note)}</div>`;
    if (d.enabled) {
      h += `<div class="prow"><span class="grow"><b>Tailscale</b><small>${tsBox[0]}. ${tsBox[1]}</small></span>${tsBox[2]}</div>
        ${sw('phWifi', d.wifi, 'Home Wi-Fi', d.wifi ? `<span style="user-select:text">${esc(d.wifiUrl)}</span>. No notifications, and not encrypted, so use it only on a network you trust.` : 'Works at home without Tailscale. No notifications, and not encrypted.')}
        ${sw('phAwake', d.awake, 'Keep this computer awake', 'Stops it going to sleep while phone access is on.')}
        ${sw('phStart', d.startup, 'Start when I sign in', 'Runs quietly, without opening a window.')}
        <div class="sect">Phones</div>`;
      h += d.devices.map((x) => `<div class="prow"><span class="grow"><b>${esc(x.name)}</b><small>Last used ${ago(x.seen)}${x.push ? ', notifications on' : ''}</small></span><button class="btn small" data-rm="${x.id}">Remove</button></div>`).join('');
      if (d.pair && via) {
        const link = u[via] + '#pair=' + d.pair.secret, q = qrcode(0, 'M');
        q.addData(link); q.make();
        h += `<div class="pairbox"><div class="qr">${q.createSvgTag({ cellSize: 4, margin: 8, scalable: true })}</div><div class="grow">
          ${u.ts && u.wifi ? `<div class="seg" style="margin-bottom:10px"><button class="${via === 'ts' ? 'on' : ''}" data-via="ts">Tailscale</button><button class="${via === 'wifi' ? 'on' : ''}" data-via="wifi">Wi-Fi</button></div>` : ''}
          <div>Scan this with your phone's camera.</div><div class="paircode">${d.pair.code.slice(0, 3)} ${d.pair.code.slice(3)}</div><small class="dim">Your phone shows the same number, or asks you to type it. ${via === 'ts' ? 'Tailscale must be on, on the phone.' : 'The phone must be on this Wi-Fi.'}</small></div></div>`;
      } else h += `<div style="margin-top:10px"><button class="btn ${via ? 'primary' : ''}" id="phPair" ${via ? '' : 'disabled'}>Pair a phone</button>${via ? '' : ' <small class="dim">Connect Tailscale or turn on Wi-Fi first.</small>'}</div>`;
    }
    h += '</div><div class="dfoot"><div class="grow"></div>' + (onboarding && !d.devices.length ? `<button class="btn ${d.enabled ? '' : 'primary'}" id="phClose">${d.enabled ? 'Finish later' : 'Skip for now'}</button>` : `<button class="btn ${onboarding ? 'primary' : ''}" id="phClose">${onboarding ? 'Start using Beshy' : 'Close'}</button>`) + '</div>';
    const top = ($('#modal .dbody') || {}).scrollTop || 0, m = modal(h, { sticky: true });
    $('.dbody', m).scrollTop = d.pair ? 1e6 : top;
    const on = (id, fn) => { const e = $(id, m); if (e) e[e.type === 'checkbox' ? 'onchange' : 'onclick'] = fn; };
    on('#phOn', (e) => set('set', '/api/phone/set', { enabled: e.target.checked }));
    on('#phWifi', (e) => set('set', '/api/phone/set', { wifi: e.target.checked }));
    on('#phAwake', (e) => set('set', '/api/phone/set', { awake: e.target.checked }));
    on('#phStart', (e) => set('set', '/api/phone/set', { startup: e.target.checked }));
    on('#tsGet', () => window.open('https://tailscale.com/download/' + (MAC ? 'mac' : 'windows'), '_blank'));
    on('#tsAllow', () => window.open(enable, '_blank'));
    on('#tsAgain', async () => { try { d = await api('/api/phone'); } catch (e) { note = e.message; } draw(); });
    on('#tsOpen', () => set('open', '/api/phone/tailscale/open', {}));
    on('#tsOn', () => set('ts', '/api/phone/tailscale', { on: true }));
    on('#tsOff', () => set('ts', '/api/phone/tailscale', { on: false }));
    on('#phPair', () => set('pair', '/api/phone/pair', {}));
    on('#phClose', () => { closeModal(); if (onboarding) toast('You are set. Import a model or start from a sketch.'); api('/api/phone/pair/stop', {}).catch(() => {}); });
    $$('[data-via]', m).forEach((b) => (b.onclick = () => { via = b.dataset.via; draw(); }));
    $$('[data-rm]', m).forEach((b) => (b.onclick = () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Remove?'; return; } set('rm', '/api/phone/remove', { id: b.dataset.rm }); }));
  };
  draw();
  let tick = 0;
  // While a code is showing, watch for the phone that uses it.
  const timer = setInterval(async () => {
    if ($('#modal').hidden || !$('#phClose')) return clearInterval(timer);
    if (busy) return;
    const was = (d.tailscale || {}).state;
    if (d.enabled && ['missing', 'signedout'].includes(was) && ++tick % 3 === 0) {
      // Tailscale is being installed or signed in to right now: notice when that is done.
      try { const r = await api('/api/phone'); if (r.tailscale.state !== was && !busy) { d = r; draw(); } } catch (e) { /* the next tick tries again */ }
    }
    if (!d.pair) return;
    try {
      const r = await api('/api/phone?quick=1');
      if (r.paired || !r.pair) { d = { ...d, ...r }; draw(); toast(r.paired ? `${(r.devices.find((x) => x.id === r.paired) || {}).name || 'Your phone'} is paired.` : 'That code expired. Press Pair a phone for a new one.', !r.paired); }
    } catch (e) { /* the next tick tries again */ }
  }, 1500);
}

function settingsDialog(onboarding) {
  const d = clone(S.state.settings);
  let scanning = false, waiting = '';
  // After "Sign in now": looks every few seconds whether the sign-in is done, for as long as this dialog is open.
  const waitForSignIn = async (id) => {
    waiting = id; draw();
    for (const end = Date.now() + 6e5; Date.now() < end;) {
      await new Promise((r) => setTimeout(r, 4000));
      if (waiting !== id || !$('#sSave')) return;
      let st;
      try { st = await api('/api/detect', { quick: true }); } catch (e) { continue; }
      if (waiting !== id || !$('#sSave')) return;
      S.state = st;
      if (ready(prov(id))) { waiting = ''; d.defaultProvider ||= id; draw(); renderChips(); return toast(`Signed in to ${prov(id).name}.`); }
    }
    waiting = ''; if ($('#sSave')) draw();
  };
  const draw = () => {
    const st = S.state, b = st.blender, body = $('#modal .dbody'), top = body ? body.scrollTop : 0;
    const opts = (list, val, first) => (first ? `<option value="">${esc(first)}</option>` : '') + list.map((o) => `<option value="${esc(o.id)}" ${o.id === val ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
    const modelList = (p, val) => { const l = p.models.slice(); if (val && !l.find((m) => m.id === val)) l.push({ id: val, label: val }); l.push({ id: '__custom', label: 'Other model id...' }); return l; };
    const effList = (p, model) => (p.effortsByModel[model] || p.efforts).map((e) => ({ id: e, label: e }));
    let h = `<div class="dhead">${onboarding ? '<span class="logo"></span> Welcome to Beshy' : ic('gear') + ' Settings'}</div>
      <div class="dsub">${onboarding ? 'Beshy looked for Blender and for AI subscriptions on this computer. Pick the one to use by default. You can also skip this: viewing and marking up models works without one.' : 'Blender, AI subscriptions, and which model handles each task.'}</div>
      <div class="dbody">
      <div class="sect">Blender <small>${b.ok ? `<span class="ok">Found</span> · ${esc(b.version)}` : `<span class="bad">Not found. Install Blender or paste the path to ${MAC ? 'Blender.app' : 'blender.exe'}.</span>`}</small></div>
      <div class="field"><input id="sBlender" value="${esc(d.blender || b.path || '')}" placeholder="${MAC ? '/Applications/Blender.app' : 'C:\\Program Files\\Blender Foundation\\Blender 4.5\\blender.exe'}" spellcheck="false"></div>
      <label class="check"><input type="checkbox" id="sBackground" ${d.backgroundMode ? 'checked' : ''}> Work in the background</label>
      <div class="dim">Run one AI job at a time and limit Blender to at most four CPU threads. Running jobs can finish.</div>
      <label class="check" style="margin-top:10px"><input type="checkbox" id="sGpu" ${d.gpuBaking ? 'checked' : ''}> Prefer GPU for texture baking</label>
      <div class="dim">Use a compatible Cycles GPU when available. Previews already use graphics acceleration. Mesh editing still uses the CPU.</div>
      <div class="sect">Model defaults</div>
      <label class="field"><span>Triangle budget per model</span><input id="sBudget" inputmode="numeric" value="${esc(d.triangleBudget || '')}" placeholder="No limit"></label>
      <div class="dim">Applies to new models and variations. Beshy adds removable Decimate modifiers if needed. This also sets the initial target in Retopology. Leave blank to turn off.</div>
      <div class="sect">AI subscriptions <small>Beshy uses the apps you are already signed in to. No API keys.</small><div class="grow"></div>
        <button class="btn small" id="sScan" ${scanning ? 'disabled' : ''}>${scanning ? 'Scanning...' : 'Scan again'}</button></div>`;
    for (const p of st.providers) {
      const ok = ready(p), own = d.providers[p.id] || {};
      const model = own.model || p.defaultModel;
      const status = ok ? `<span class="ok">Ready</span> · ${esc(p.account || 'signed in')} · ${esc(p.version)}` : p.installed ? `<span class="bad">Installed, but not signed in</span> · ${esc(p.version)}` : `<span class="bad">Not found on this computer</span>`;
      h += `<div class="prov ${d.defaultProvider === p.id ? 'def' : ''} ${ok ? '' : 'off'}">
        <input type="radio" name="defp" value="${p.id}" ${d.defaultProvider === p.id ? 'checked' : ''} ${ok ? '' : 'disabled'} title="Use as default">
        <div><div class="pn">${esc(p.name)} <small class="dim" style="font-weight:400">via ${esc(p.via)}</small>${d.defaultProvider === p.id ? ' <small style="color:var(--acc2);font-weight:400">· default</small>' : ''}</div><div class="ps">${status}</div></div>
        ${ok ? `<select data-pm="${p.id}" title="Default model for this subscription">${opts(modelList(p, model), model)}</select>
        <select data-pe="${p.id}" title="Default effort">${opts(effList(p, model), own.effort || p.defaultEffort)}</select>` : '<span></span><span></span>'}
        ${ok ? '' : `<div class="hint">${esc(p.installed ? p.loginHint : p.installHint)} ${p.installed ? `<button class="btn small" data-login="${p.id}" style="margin-left:10px;font-family:inherit">${waiting === p.id ? 'Open sign-in again' : 'Sign in now'}</button>` : ''}${waiting === p.id ? '<div style="margin-top:6px;color:var(--acc2)">Waiting for you to finish signing in...</div>' : ''}</div>`}</div>`;
    }
    if (!st.providers.some(ready)) h += `<div class="bad" style="margin:6px 0">No signed-in subscription was found. Only the AI features need one.</div>`;
    else if (!d.defaultProvider) h += `<div style="margin:6px 0;color:var(--acc2)">Select the subscription Beshy should use by default.</div>`;
    h += `<div class="sect">Tasks <small>Override the subscription, model or effort per kind of job.</small></div><div class="tasks">
      <span class="th">Task</span><span class="th">Subscription</span><span class="th">Model</span><span class="th">Effort</span>`;
    const defName = (prov(d.defaultProvider) || {}).name;
    for (const [t, label] of Object.entries(st.tasks)) {
      const tv = d.tasks[t], p = prov(tv.provider || d.defaultProvider);
      const model = p ? (tv.model || (d.providers[p.id] || {}).model || p.defaultModel) : '';
      h += `<span>${esc(label)}</span>
        <select data-tp="${t}">${opts(st.providers.filter(ready).map((x) => ({ id: x.id, label: x.name })), tv.provider, 'Default' + (defName ? ` (${defName})` : ''))}</select>
        <select data-tm="${t}" ${p ? '' : 'disabled'}>${p ? opts(modelList(p, tv.model), tv.model, "Subscription's default") : ''}</select>
        <select data-te="${t}" ${p ? '' : 'disabled'}>${p ? opts(effList(p, model), tv.effort, 'Default') : ''}</select>`;
    }
    const ai = ready(prov(d.defaultProvider));
    h += '</div>';
    if (!onboarding) h += `<div class="sect">Updates <small>You have Beshy ${esc(st.version || '')}.</small><div class="grow"></div><button class="btn small" id="sUpdate">Check now</button></div>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="sUpAuto" ${d.updateCheck === false ? '' : 'checked'}> Look for a new version once a day. Nothing is installed until you say so.</label>`;
    h += `</div><div class="dfoot"><span class="dim">Agents run with full access to the version folder they are editing.</span><div class="grow"></div>
      ${onboarding ? '' : '<button class="btn" id="sCancel">Cancel</button>'}
      <button class="btn primary" id="sSave">${onboarding ? (ai ? 'Continue' : 'Continue without AI') : 'Save'}</button></div>`;
    const m = modal(h, { sticky: true });
    if (top) $('.dbody', m).scrollTop = top;
    const pickModel = (el, set) => { let v = el.value; if (v === '__custom') v = (prompt('Model id to pass to the CLI:') || '').trim(); set(v); draw(); };
    $$('input[name=defp]', m).forEach((r) => (r.onchange = () => { d.defaultProvider = r.value; draw(); }));
    $$('[data-pm]', m).forEach((s) => (s.onchange = () => pickModel(s, (v) => { (d.providers[s.dataset.pm] ||= {}).model = v || prov(s.dataset.pm).defaultModel; })));
    $$('[data-pe]', m).forEach((s) => (s.onchange = () => { (d.providers[s.dataset.pe] ||= {}).effort = s.value; }));
    $$('[data-tp]', m).forEach((s) => (s.onchange = () => { d.tasks[s.dataset.tp] = { provider: s.value, model: '', effort: '' }; draw(); }));
    $$('[data-tm]', m).forEach((s) => (s.onchange = () => pickModel(s, (v) => { d.tasks[s.dataset.tm].model = v; })));
    $$('[data-te]', m).forEach((s) => (s.onchange = () => { d.tasks[s.dataset.te].effort = s.value; }));
    $$('[data-login]', m).forEach((b) => (b.onclick = () => api('/api/provider/login', { id: b.dataset.login }).then(() => { toast('Finish signing in in the window that opened.', false, 9000); if (waiting !== b.dataset.login) waitForSignIn(b.dataset.login); }).catch(fail)));
    $('#sBackground', m).onchange = (e) => { d.backgroundMode = e.target.checked; };
    $('#sGpu', m).onchange = (e) => { d.gpuBaking = e.target.checked; };
    $('#sBudget', m).oninput = (e) => { d.triangleBudget = e.target.value.trim(); };
    $('#sBlender', m).onchange = (e) => { d.blender = e.target.value.trim(); };
    $('#sScan', m).onclick = async () => {
      scanning = true; draw();
      try { if (d.blender) await api('/api/settings', { blender: d.blender }); S.state = await api('/api/detect', {}); } catch (e) { fail(e); }
      scanning = false;
      if (!ready(prov(d.defaultProvider))) d.defaultProvider = '';
      draw(); renderChips();
    };
    if ($('#sUpAuto', m)) $('#sUpAuto', m).onchange = (e) => { d.updateCheck = e.target.checked; };
    if ($('#sUpdate', m)) $('#sUpdate', m).onclick = async (e) => {
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Checking...';
      try { UP = await api('/api/update/check', {}); renderUpdate(); } catch (err) { btn.disabled = false; btn.textContent = 'Check now'; return toast('GitHub could not be reached. Try again later.', true); }
      if (UP.state) return updateDialog().catch(fail);
      btn.textContent = 'Up to date';
    };
    if ($('#sCancel', m)) $('#sCancel', m).onclick = closeModal;
    $('#sSave', m).onclick = async () => {
      try {
        const previousBudget = S.state.settings.triangleBudget;
        S.state = await api('/api/settings', { ...d, onboarded: true });
        if (previousBudget !== S.state.settings.triangleBudget) {
          S.recipe.retopo.target = '';
          localStorage.setItem('beshy.recipe', JSON.stringify(S.recipe));
        }
        closeModal(); renderChips(); renderRight();
        if (onboarding && ai) phoneDialog(true).catch(fail);
        else if (onboarding) toast('You are set. When you want AI, press Choose AI at the top.', false, 9000);
      } catch (e) { fail(e); }
    };
  };
  draw();
}

async function importDialog() {
  let cur = null, sel = null, busy = false;
  const go = async (p) => { try { cur = await api('/api/browse?path=' + encodeURIComponent(p)); sel = null; draw(); } catch (e) { fail(e); } };
  const folders = [...new Set(S.assets.map((a) => a.folder).filter(Boolean))];
  const draw = () => {
    const kb = (n) => (n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.ceil(n / 1e3) + ' KB');
    const m = modal(`<div class="dhead" data-narrow>${ic('up')} Import a model</div><div class="dsub">.blend, .glb, .gltf, .fbx, .obj, .stl or .ply. Beshy works on its own copy; your file is never modified.</div>
      <div class="dbody"><div class="row" style="margin-bottom:8px"><button class="btn small" id="bUp" ${cur.parent === null ? 'disabled' : ''}>${ic('up')}</button>
        <input class="in" id="bPath" value="${esc(cur.path)}" placeholder="This computer" spellcheck="false"></div>
      <div class="browser">${cur.dirs.map((d) => `<div class="brow" data-dir="${esc(d.path)}">${ic('folder')}${esc(d.name)}</div>`).join('')}
        ${cur.files.map((f) => `<div class="brow ${sel && sel.path === f.path ? 'sel' : ''}" data-file="${esc(f.path)}">${ic('file')}${esc(f.name)}<span class="sz">${kb(f.size)}</span></div>`).join('')}
        ${!cur.dirs.length && !cur.files.length ? '<div class="empty">No folders or model files here.</div>' : ''}</div>
      <div class="row" style="margin-top:10px"><label class="field grow"><span>Name</span><input id="bName" value="${esc(sel ? sel.name : '')}" spellcheck="false"></label>
        <label class="field grow"><span>Folder (optional)</span><input id="bFolder" list="bf" value="${esc(sel ? sel.folder : '')}" spellcheck="false"><datalist id="bf">${folders.map((f) => `<option value="${esc(f)}">`).join('')}</datalist></label></div></div>
      <div class="dfoot">${busy ? '<div class="spin"></div><span class="dim">Blender is converting the model...</span>' : ''}<div class="grow"></div>
        <button class="btn" id="bCancel">Cancel</button><button class="btn primary" id="bGo" ${sel && !busy ? '' : 'disabled'}>Import</button></div>`, { sticky: true });
    $('#bUp', m).onclick = () => go(cur.parent);
    $('#bPath', m).onkeydown = (e) => { if (e.key === 'Enter') go(e.target.value.trim()); };
    $('#bCancel', m).onclick = closeModal;
    $('.browser', m).onclick = (e) => {
      const d = e.target.closest('[data-dir]'), f = e.target.closest('[data-file]');
      if (d) return go(d.dataset.dir);
      if (f) { const p = f.dataset.file, base = p.split(/[\\/]/).pop().replace(/\.[^.]+$/, ''); sel = { path: p, name: base, folder: sel ? $('#bFolder', m).value : '' }; draw(); }
    };
    $('#bGo', m).onclick = async () => {
      sel.name = $('#bName', m).value.trim() || sel.name; sel.folder = $('#bFolder', m).value.trim();
      busy = true; draw();
      try {
        const j = await api('/api/assets/import', { path: sel.path, name: sel.name, folder: sel.folder, project: curProject() });
        closeModal(); await refreshAssets(); await selectAsset(j.asset.id);
      } catch (e) { busy = false; draw(); fail(e); }
    };
  };
  await go(S.state.settings.lastBrowse || '');
}

function assetDialog(id) {
  const a = S.assets.find((x) => x.id === id);
  if (!a) return;
  const folders = [...new Set(S.assets.map((x) => x.folder).filter(Boolean))];
  const m = modal(`<div class="dhead" data-narrow>${esc(a.name)}</div><div class="dbody">
    <label class="field"><span>Name</span><input id="aName" value="${esc(a.name)}" spellcheck="false"></label>
    <label class="field"><span>Folder</span><input id="aFolder" list="af" value="${esc(a.folder || '')}" spellcheck="false"><datalist id="af">${folders.map((f) => `<option value="${esc(f)}">`).join('')}</datalist></label>
    ${S.projects.length ? `<label class="field"><span>Project</span><select id="aProj" class="sel"><option value="">No project</option>${S.projects.map((p) => `<option value="${esc(p.id)}" ${a.project === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}
    <div class="dim" style="font-size:12.5px">${a.versions.length} version${a.versions.length === 1 ? '' : 's'}${a.source && a.source !== 'sketch' ? ' · imported from ' + esc(a.source) : ''}</div></div>
    <div class="dfoot"><button class="btn danger" id="aDel">Delete asset</button><button class="btn" id="aShow">Show files</button><div class="grow"></div>
    <button class="btn" id="aCancel">Cancel</button><button class="btn primary" id="aSave">Save</button></div>`);
  $('#aCancel', m).onclick = closeModal;
  $('#aShow', m).onclick = () => { const v = a.versions[a.versions.length - 1]; if (v) api(`/api/assets/${a.id}/versions/${v.id}/reveal`, {}).catch(fail); };
  $('#aSave', m).onclick = async () => {
    try { await api(`/api/assets/${a.id}/update`, { name: $('#aName', m).value.trim() || a.name, folder: $('#aFolder', m).value.trim(), project: $('#aProj', m) ? $('#aProj', m).value : (a.project || '') }); closeModal(); await refreshAssets(); renderCrumb(); } catch (e) { fail(e); }
  };
  $('#aDel', m).onclick = async () => {
    const nv = SETS.count(a.id);
    if (!confirm(`Delete "${a.name}" and all ${a.versions.length} of its versions from Beshy?${nv ? ` Its ${nv} variation${nv === 1 ? '' : 's'} you have not kept go too.` : ''} The file you imported is not touched.`)) return;
    try {
      await api(`/api/assets/${a.id}/delete`, {}); closeModal();
      if (S.asset && S.asset.id === a.id) { S.asset = null; S.vid = null; S.notes = []; view.clear(); view2.clear(); renderVersions(); renderRefs(); renderEmpty(); drawOverlay(); renderRight(); $('#vpInfo').innerHTML = ''; }
      await refreshAssets();
    } catch (e) { fail(e); }
  };
}

// ------------------------------------------------------------------ chrome
function buildChrome() {
  $('#leftTabs').innerHTML = `<button data-lt="assets" class="on">Assets</button><button data-lt="shots">Shots</button>`;
  $('#leftTabs').onclick = (e) => {
    const b = e.target.closest('[data-lt]');
    if (!b) return;
    S.leftTab = b.dataset.lt;
    $$('#leftTabs button').forEach((x) => x.classList.toggle('on', x === b));
    $('.search').style.display = S.leftTab === 'shots' ? 'none' : '';
    renderTree();
  };
  $('#btnNewFrom').innerHTML = `${ic('plus')} New from this`;
  $('#btnNewFrom').onclick = () => (S.asset && S.vid ? newFrom(S.asset, S.vid) : toast('Select a model first.', true));
  $('#btnExport').innerHTML = `${ic('download')} Export`;
  $('#btnExport').onclick = () => exportDialog().catch(fail);
  $('#btnFocus').innerHTML = ic('expand');
  $('#btnFocus').onclick = (e) => { $('#app').classList.toggle('focus'); e.currentTarget.classList.toggle('on'); };
  $('#refOff').innerHTML = ic('x');
  $('#refTitle').innerHTML = `${ic('star')} Reference`;
  $('#btnImport').textContent = 'Import';
  $('#btnSketch').textContent = 'New'; $('#btnSketch').title = 'Start a new model from a description, concept art or a sketch';
  $('#btnSettings').innerHTML = ic('gear');
  $('#btnPhone').innerHTML = ic('phone');
  $('#btnOpenBlender').innerHTML = `${ic('cube')} Open in Blender`;
  $('#btnFrame').innerHTML = ic('target');
  $('#btnGrid').innerHTML = ic('grid');
  $('#btnRender').innerHTML = ic('camera');
  $('#verIcon').innerHTML = ic('layers');
  $('#stageSeg').innerHTML = Object.entries(STAGES).map(([id, s]) => `<button data-stage="${id}" title="${s.label}" class="${id === S.stage ? 'on' : ''}">${ic(s.icon)} ${s.label}</button>`).join('');
  $('#stageSeg').onclick = (e) => { const b = e.target.closest('[data-stage]'); if (b) setStage(b.dataset.stage); };
  $('#modeSeg').innerHTML = MODES.map(([id, i, l, tip], n) => `<button data-mode="${id}" class="${id === 'lit' ? 'on' : ''}" title="${tip} (${n + 1})">${i ? ic(i) + ' ' : ''}${l}</button>`).join('');
  $('#viewSeg').innerHTML = [['front', 'Front'], ['right', 'Side'], ['back', 'Back'], ['top', 'Top'], ['persp', 'Persp']]
    .map(([id, l]) => `<button data-view="${id}" title="${id === 'persp' ? 'Perspective' : l + ' view'}">${l}</button>`).join('');
  $('#btnSpin').innerHTML = ic('spin');
  $('#btnSpin').onclick = (e) => { view.setSpin(!view.spinning); e.currentTarget.classList.toggle('on', view.spinning); };
  $('#tools').innerHTML = TOOLS.map(([id, i, tip]) => `<button data-tool="${id}" title="${esc(tip)}" class="${id === 'orbit' ? 'on' : ''}">${ic(i)}</button>`).join('')
    + `<div class="tsep"></div><button id="btnUndo" title="${MAC ? 'Undo (\u2318Z). Redo is Shift+\u2318Z.' : 'Undo (Ctrl+Z). Redo is Ctrl+Y.'}">${ic('undo')}</button><button id="btnClearMarks" title="Delete all notes on this version">${ic('trash')}</button>`;
}
const MODES = [['lit', 'sun', 'Lit', 'Materials and lighting'], ['clay', 'circle', 'Clay', 'One grey material: judge the forms'], ['wire', 'wire', 'Wire', 'Wireframe'],
  ['unlit', 'box', 'Unlit', 'Flat colours, no lighting'], ['matcap', '', 'Matcap', 'Glossy studio sphere: shows dents and surface flow'], ['normals', '', 'Normals', 'Surface direction as colour: flipped or broken shading shows up']];
function setMode(m) {
  S.mode = m; view.setMode(m); view2.setMode(m);
  $$('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
}
$('#modeSeg').addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); });
$('#viewSeg').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) view.frame(b.dataset.view); });
$('#tools').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tool]');
  if (b) return setTool(b.dataset.tool);
  if (e.target.closest('#btnUndo')) return undo(false);
  if (e.target.closest('#btnClearMarks') && S.notes.length && confirm('Delete all notes on this version?')) {
    pushHistory();
    S.notes = []; S.active = null; updateHighlights(); drawOverlay(); renderRight(); saveReviewSoon(); updateHint();
  }
});
$('#btnFrame').onclick = () => view.frame('persp');
$('#btnGrid').onclick = (e) => { view.showGrid = !view.showGrid; e.currentTarget.classList.toggle('on', view.showGrid); view.request(); };
$('#btnImport').onclick = () => importDialog().catch(fail);
$('#btnSketch').onclick = () => { SETS.listMode = false; setCenter('sketch'); };
$('#btnSettings').onclick = $('#aiChip').onclick = () => settingsDialog(false);
$('#btnHelp').onclick = helpDialog;
$('#btnPhone').onclick = () => phoneDialog().catch(fail);
$('#btnOpenBlender').onclick = () => S.asset && S.vid && api(`/api/assets/${S.asset.id}/versions/${S.vid}/open`, {}).then(() => toast(`Opening ${S.vid} in Blender. Edits you save there change this version.`)).catch(fail);
$('#btnRender').onclick = async (e) => {
  if (!S.asset || !S.vid) return;
  const b = e.currentTarget, c = view.getCam();
  b.disabled = true; b.innerHTML = '<div class="spin"></div>';
  try {
    const j = await api(`/api/assets/${S.asset.id}/versions/${S.vid}/render`, { camera: { location: toBlender(c.pos), target: toBlender(c.target), fov: c.fov }, w: Math.round(W * 1.5), h: Math.round(H * 1.5), clay: S.mode === 'clay' });
    $('#renderShot img').src = j.url; $('#renderShot').hidden = false;
  } catch (err) { fail(err); }
  b.disabled = false; b.innerHTML = ic('camera');
};
$('#renderShot button').onclick = () => ($('#renderShot').hidden = true);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (!$('#modal').hidden && !$('#modal .dialog #sSave')) closeModal(); else if (!$('#renderShot').hidden) $('#renderShot').hidden = true; else setTool('orbit'); return; }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && S.center === 'review') return sendRevision().catch(fail);
  if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase()) && !/INPUT|TEXTAREA/.test(document.activeElement.tagName) && S.center === 'review' && $('#modal').hidden) {
    e.preventDefault();
    return undo(e.key.toLowerCase() === 'y' || e.shiftKey);
  }
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || e.ctrlKey || e.metaKey || e.altKey || !$('#modal').hidden || S.center !== 'review') return;
  const k = e.key.toLowerCase();
  if (e.key === '?') return helpDialog();
  const map = { v: 'orbit', p: 'pen', c: 'circle', a: 'arrow', b: 'box', t: 'text', f: 'faces', e: 'eraser', n: 'pin' };
  if (map[k]) { setTool(map[k]); e.preventDefault(); }
  else if (k === 'g') $('#btnGrid').click();
  else if (k === 'home') view.frame('persp');
  else if ('123456'.includes(k)) setMode(MODES[+k - 1][0]);
  else if (k === 'r') $('#btnSpin').click();
});

// ------------------------------------------------------------------ boot
async function saveReviewNow() {
  if (S.asset && S.vid) await api(`/api/assets/${S.asset.id}/versions/${S.vid}/review`, { notes: S.notes, preserve: S.preserve, instruction: S.instruction });
}
const SETS = initSets({ S, $, $$, api, toast, fail, ic, esc, fileUrl, view, view2, aiPicker, aiPayload, resolveTask, MAX_JOBS, liveJobs, jobsFull, refresh: refreshAssets, drawOverlay, selectAsset, setCenter,
  setStage, renderRight, renderJob, watchJob, settingsDialog, modal, closeModal, askNotify, toolVersion, saveReviewSoon, keepFocus });
async function boot() {
  buildChrome();
  S.state = await api('/api/state');
  renderChips();
  await refreshAssets();
  renderVersions(); renderRefs(); renderEmpty(); renderRight();
  const last = new URLSearchParams(location.hash.slice(1)).get('asset') || localStorage.getItem('beshy.asset');
  const pick = S.assets.find((a) => a.id === last && a.versions.length) || SETS.lib().find((a) => a.versions.length);
  if (pick) await selectAsset(pick.id);
  for (const j of S.state.jobs) watchJob(j);
  if (!S.state.settings.onboarded) settingsDialog(true);
  // A window left open across an update would keep running the old page, with job cards nobody updates any more.
  let version = '';
  const ping = async () => {
    let v;
    try {
      const r = await (await fetch('/api/ping')).json();
      v = r.version;
      if (r.update && !upWorking(UP.state)) { UP = { ...UP, ...r.update }; renderUpdate(); toldUpdate(r.update); }
    } catch (e) { return; }
    if (!version) version = v;
    const busy = S.center !== 'review' || !$('#modal').hidden || drag || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (v === version || busy) return;
    await saveReviewNow();
    location.reload();
  };
  $('#btnUpdate').onclick = () => updateDialog().catch(fail);
  setInterval(() => ping().catch(() => {}), 20000);
  setTimeout(() => ping().catch(() => {}), 6000);
  ping().catch(() => {});
  selfTest();
}

// #test=marks|settings|sketch|import|wire : drives the UI for automated screenshots.
async function selfTest() {
  const t = new URLSearchParams(location.hash.slice(1)).get('test') || (location.hash.includes('stage=') ? 'stage' : '');
  if (t === 'projset') { S.project = (S.projects[0] || {}).id || ''; renderProjects(); return projectSettings(); }
  if (!t) return;
  await new Promise((r) => setTimeout(r, 400));
  const hp = new URLSearchParams(location.hash.slice(1));
  if (hp.get('stage')) setStage(hp.get('stage'));
  if (t === 'stagesend') { S.instruction = hp.get('instr') || ''; if (hp.get('target')) S.recipe.retopo.target = hp.get('target'); if (hp.get('res')) S.recipe.texture.res = hp.get('res'); await sendRevision(); return; }
  if (hp.get('mode')) setMode(hp.get('mode'));
  if (hp.get('spin')) $('#btnSpin').click();
  if (t === 'takes') {
    S.instruction = hp.get('instr') || ''; S.takes = +(hp.get('n') || 2);
    if (hp.get('model')) S.ai.revise = { provider: hp.get('prov') || 'claude', model: hp.get('model'), effort: hp.get('effort') || 'low' };
    renderRight(); await sendRevision(); return;
  }
  if (t === 'picker') { S.ai.revise = { provider: hp.get('prov') || 'codex', model: '', effort: 'low' }; S.takes = 3; return renderRight(); }
  // Real pointer events on the overlay: pen stroke, circle, pin, then undo and redo.
  if (t === 'draw') {
    S.notes = []; HIST.undo = []; HIST.redo = [];
    const r = ov.getBoundingClientRect();
    const ev = (type, x, y) => ov.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: r.left + x, clientY: r.top + y }));
    const stroke = (pts) => { ev('pointerdown', ...pts[0]); for (const q of pts.slice(1)) ev('pointermove', ...q); ev('pointerup', ...pts[pts.length - 1]); };
    const log = [];
    setTool('pen'); stroke(Array.from({ length: 24 }, (_, i) => [W * 0.42 + i * 6, H * 0.3 + Math.sin(i / 3) * 18])); log.push('pen=' + S.notes.length);
    setTool('circle'); stroke([[W * 0.4, H * 0.5], [W * 0.45, H * 0.56], [W * 0.5, H * 0.64]]); log.push('circle=' + S.notes.length);
    setTool('box'); stroke([[W * 0.52, H * 0.66], [W * 0.56, H * 0.7], [W * 0.6, H * 0.76]]); log.push('box=' + S.notes.length);
    setTool('arrow'); stroke([[W * 0.7, H * 0.2], [W * 0.6, H * 0.25], [W * 0.54, H * 0.3]]); log.push('arrow=' + S.notes.length);
    setTool('faces'); stroke(Array.from({ length: 20 }, (_, i) => [W * 0.47 + i * 3, H * 0.8])); log.push('faces=' + S.notes.length);
    setTool('pin'); stroke([[W * 0.5, H * 0.42]]); log.push('pin=' + S.notes.length);
    const full = S.notes.length;
    undo(false); undo(false); log.push('undo2=' + S.notes.length);
    undo(true); log.push('redo=' + S.notes.length);
    setTool('eraser'); stroke([[W * 0.4, H * 0.5]]); stroke([[W * 0.45, H * 0.5]]); log.push('erase=' + S.notes.length);
    setTool('orbit'); document.activeElement.blur(); renderRight();
    const txt = log.join(' ') + ' kinds=' + S.notes.map((n) => n.kind).join(',') + ' anchors=' + S.notes.filter((n) => n.anchor).length + ' of ' + full;
    document.title = 'TEST ' + txt; toast(txt, false, 60000);
    return;
  }
  if (t === 'shotsave') {
    window.prompt = () => 'Front check'; $('[data-lt="shots"]').click(); view.frame('front');
    const b = [...document.querySelectorAll('#tree button')].find((x) => /Save the current view/.test(x.textContent));
    if (b) b.click();
    await new Promise((r) => setTimeout(r, 900));
    toast('shots=' + ((S.asset && S.asset.shots) || []).length, false, 60000);
    return;
  }
  if (hp.get('ref') && S.asset && (S.asset.refs || []).length) setRefOverlay(S.asset.refs[0]);
  if (t === 'handoff') { S.instruction = 'Make the boots taller.'; return sendRevision(true); }
  if (t === 'game') return toolVersion('gameready', 'done');
  if (t === 'partsmat') return toolVersion('parts', 'done');
  if (t === 'views') {
    setCenter('sketch'); skx.strokeStyle = '#2a2724'; skx.lineWidth = 5;
    skSwitch('front'); skx.strokeRect(520, 300, 360, 520); skx.strokeRect(640, 180, 120, 120); skDirty = true;
    skSwitch('side'); skx.strokeRect(600, 300, 200, 520); skx.strokeRect(650, 180, 100, 120); skDirty = true;
    skSwitch('top'); skx.beginPath(); skx.ellipse(700, 500, 180, 100, 0, 0, 7); skx.stroke(); skDirty = true;
    renderSketchSeg();
    if (hp.get('send')) { SK.name = 'View test'; SK.prompt = 'A simple toy robot: box body, cube head.'; S.ai.sketch = { provider: 'claude', model: 'claude-haiku-5-5', effort: 'low' }; renderRight(); await sendSketch(); }
    return;
  }
  if (t === 'help') return helpDialog();
  // Clicks every control that is safe to click and reports script errors and controls that changed nothing.
  if (t === 'audit') {
    const errs = [], quiet = [], skip = /btnSend|btnCritique|btnOpenBlender|btnFix|btnBuild|btnClearMarks|btnRender|btnCheck/;
    window.addEventListener('error', (e) => errs.push(e.message));
    window.addEventListener('unhandledrejection', (e) => errs.push(String(e.reason && e.reason.message || e.reason)));
    let n = 0;
    const camKey = () => JSON.stringify(view.getCam()) + view.mode + view.spinning + view.showGrid + S.tool + S.stage + S.center + S.leftTab;
    const run = async (sel, label) => {
      for (let i = 0; ; i++) {
        const el = [...document.querySelectorAll(sel)].filter((x) => !x.disabled && x.offsetParent !== null && !skip.test(x.id) && !/cancel|del|dismiss|retry/.test(x.dataset.act || ''))[i];
        if (!el) break;
        const name = label + ':' + (el.id || Object.entries(el.dataset).map((d) => d.join('=')).join(',') || el.textContent.trim().slice(0, 20));
        let muts = 0; const mo = new MutationObserver((m) => (muts += m.length)); mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
        const k0 = camKey(), e0 = errs.length;
        el.click(); n++;
        await new Promise((r) => setTimeout(r, 120));
        mo.disconnect();
        if (!muts && camKey() === k0 && errs.length === e0) quiet.push(name);
        if (errs.length > e0) errs[errs.length - 1] = name + ' -> ' + errs[errs.length - 1];
        if (!$('#modal').hidden) { closeModal(); await new Promise((r) => setTimeout(r, 30)); }
        if (!$('#renderShot').hidden) $('#renderShot').hidden = true;
      }
    };
    await run('#top button, header button', 'top');
    for (const st of Object.keys(STAGES)) { setStage(st); await run('#right button', 'right-' + st); }
    setStage('review');
    await run('.toolbar button', 'toolbar'); await run('#tools button', 'tools'); await run('#bottom button, #bottom input[type=checkbox]', 'bottom');
    await run('#leftTabs button, #left .phead button, #refPanel button', 'left');
    setCenter('sketch'); await run('#sketchPane button', 'sketch'); await run('#right button', 'sketchpanel'); setCenter('review');
    const txt = `clicked=${n} errors=${errs.length} quiet=${quiet.length}`;
    document.title = 'AUDIT ' + txt;
    document.body.innerHTML = `<pre style="color:#fff;font:14px Consolas;padding:20px;white-space:pre-wrap">AUDIT ${txt}\n\nERRORS\n${errs.join('\n') || 'none'}\n\nNO VISIBLE EFFECT\n${quiet.join('\n') || 'none'}</pre>`;
    return;
  }
  if (t === 'batch') return batchDialog();
  if (t === 'check') return checkMesh();
  if (t === 'fix') return fixMesh();
  if (hp.get('v') && S.asset && S.asset.versions.find((x) => x.id === hp.get('v'))) { await selectVersion(hp.get('v')); if (hp.get('stage')) setStage(hp.get('stage')); }
  if (hp.get('anim')) { $('#animSel').value = hp.get('anim'); view.playClip(+hp.get('anim')); if (hp.get('at')) { view.mixer.setTime(+hp.get('at')); view.playing = -1; view.render(); } }
  // Scripted demo: load a sketch image and fill the form, or place given marks on the model; optionally send.
  if (t === 'demo') {
    const ai = hp.get('model') ? { provider: hp.get('prov') || 'claude', model: hp.get('model'), effort: hp.get('effort') || 'medium' } : null;
    if (hp.get('img')) {
      setCenter('sketch');
      const blob = await (await fetch(hp.get('img'))).blob();
      sketchLoad(await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); }));
      await new Promise((r) => setTimeout(r, 600));
      for (const k of ['name', 'folder', 'height', 'prompt', 'style', 'bevel', 'detail']) if (hp.get(k) !== null) SK[k] = hp.get(k);
      if (ai) S.ai.sketch = ai;
      renderRight();
      if (hp.get('send')) await sendSketch();
      return;
    }
    if (!S.asset) return;
    if (hp.get('frame')) view.frame(hp.get('frame'));
    S.notes = []; S.instruction = hp.get('instr') || '';
    for (const m of JSON.parse(hp.get('marks') || '[]')) {
      addMark({ kind: m.k, shape: { type: m.k, pts: m.p.map(([x, y]) => toU(W * x, H * y)) } });
      S.notes[S.notes.length - 1].text = m.t || '';
    }
    if (hp.get('pass')) S.recipe.review.pass = hp.get('pass');
    if (ai) S.ai.revise = ai;
    S.active = null; setTool('orbit'); document.activeElement.blur(); drawOverlay(); renderRight();
    if (hp.get('send')) await sendRevision();
    return;
  }
  if (t === 'critique') return sendCritique();
  if (t === 'export') return exportDialog();
  if (t === 'vmenu') return versionMenu(S.vid);
  if (t === 'shots') { $('[data-lt="shots"]').click(); return; }
  if (t === 'wipe') { $('#cmpToggle').checked = true; S.compare = true; $('#cmpMode').value = 'wipe'; renderVersions(); await syncCompare(); return; }
  if (t === 'settings') return settingsDialog(false);
  if (t === 'vary') { SETS.openVary(S.asset.id); return; }
  if (t === 'set') { SETS.openSet(); return; }
  if (t === 'list') { SETS.LIST.text = hp.get('list') || 'Crate, 60 cm: wooden, with iron corners\nBarrel, 90 cm\nLantern, 35 cm: brass with a wire handle\nToolbox'; SETS.listMode = true; setCenter('sketch'); return; }
  if (t === 'phone') return phoneDialog();
  if (t === 'import') return importDialog();
  if (t === 'sketch') { setCenter('sketch'); skx.strokeStyle = '#2a2724'; skx.lineWidth = 4; skx.strokeRect(500, 300, 400, 500); skDirty = true; return; }
  if (t === 'sketchsend') {
    setCenter('sketch');
    skx.strokeStyle = '#2a2724'; skx.lineWidth = 5; skx.lineJoin = 'round';
    skx.strokeRect(520, 380, 360, 480);               // body
    skx.strokeRect(560, 160, 60, 220);                // antenna
    skx.strokeRect(690, 330, 70, 50); skx.strokeRect(780, 330, 70, 50);   // knobs
    skx.strokeRect(570, 440, 260, 120);               // screen
    for (let i = 0; i < 4; i++) skx.strokeRect(580, 610 + i * 50, 240, 22);  // speaker slots
    skx.strokeStyle = '#e2452f'; skx.strokeRect(490, 520, 30, 120);
    skx.fillStyle = '#e2452f'; skx.font = '34px Segoe UI'; skx.fillText('orange talk button', 150, 590);
    skDirty = true;
    Object.assign(SK, { name: 'Rescue radio', folder: 'Gear', height: '24', prompt: 'A chunky handheld rescue radio: olive green body with a dark rubber bumper, short thick antenna, two knobs on top, a small screen, speaker slots and an orange push-to-talk button on the side.', style: 'Stylised and chunky with generous bevels, like a toy. Matte painted plastic.' });
    renderRight();
    await sendSketch();
    return;
  }
  if (t === 'wire') return setMode('wire');
  if (t === 'clay') return setMode('clay');
  if (t === 'compare') { $('#cmpToggle').checked = true; S.compare = true; S.cmpVid = 'V01'; S.cmpVidPinned = true; renderVersions(); await syncCompare(); return; }
  if (t === 'send' && S.asset) {
    S.notes = []; S.instruction = new URLSearchParams(location.hash.slice(1)).get('instr') || '';
    addMark({ kind: 'circle', shape: { type: 'circle', pts: [toU(W * 0.42, H * 0.12), toU(W * 0.6, H * 0.36)] } });
    S.notes[0].text = new URLSearchParams(location.hash.slice(1)).get('note') || '';
    await sendRevision();
    return;
  }
  if (t === 'marks' && S.asset) {
    S.notes = [];
    addMark({ kind: 'circle', shape: { type: 'circle', pts: [toU(W * 0.36, H * 0.52), toU(W * 0.46, H * 0.66)] } });
    S.notes[0].text = 'Add volume at the wrist. Keep the glove silhouette.';
    addMark({ kind: 'arrow', shape: { type: 'arrow', pts: [toU(W * 0.66, H * 0.2), toU(W * 0.53, H * 0.3)] } });
    S.notes[1].text = 'Raise the collar under the chin.';
    drag = { tris: [], keys: new Set(), objects: new Set() };
    for (let i = 0; i < 40; i++) brush(W * 0.47 + i * 2, H * 0.8 + Math.sin(i / 4) * 10);
    const d = drag; drag = null;
    if (d.tris.length) addMark({ kind: 'faces', tris: d.tris, objects: [...d.objects], hit: d.first });
    S.preserve = ['Silhouette', 'Helmet'];
    document.activeElement.blur(); renderRight();
    document.title = 'TEST notes=' + S.notes.length + ' anchors=' + S.notes.filter((n) => n.anchor).length;
  }
}
boot().catch((e) => { fail(e); api('/api/clientlog', { msg: 'boot: ' + (e.stack || e) }).catch(() => {}); });

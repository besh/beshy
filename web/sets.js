// More than one model at a time: variations, models shown around this one for scale, a list of new models, and the set check.
export function initSets(B) {
  const { S, $, $$, api, toast, fail, ic, esc, fileUrl, view, view2, aiPicker, aiPayload, refresh } = B;
  const load = (k, d) => { try { return Object.assign(d, JSON.parse(localStorage.getItem(k) || '{}')); } catch (e) { return d; } };
  const store = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const hidden = (a) => !!(a && a.vary && !a.vary.kept);
  const lib = () => S.assets.filter((a) => !hidden(a));
  const by = (id) => S.assets.find((a) => a.id === id);
  const last = (a) => a.versions[a.versions.length - 1];
  const thumb = (a, v = last(a)) => fileUrl(a.id, v.id, 'thumb.png', v.t);
  const fmtM = (v) => (v < 0.1 ? `${Math.round(v * 1000)} mm` : v < 1 ? `${Math.round(v * 100)} cm` : v < 10 ? `${v.toFixed(2)} m` : `${Math.round(v)} m`);
  const plain = (s) => (s || '').replace(/^#+ .*\n+/, '').replace(/\*\*|`/g, '');
  const vpBox = $('#vp');
  let board = null;          // what the middle page shows: { type: 'vary', id } or { type: 'set', project, folder }

  // ---------------------------------------------------------------- context around the model
  const CTX = Object.assign(load('beshy.ctx', { person: false, room: false }), { others: [], open: false, q: '' });
  const ctxOn = () => CTX.person || CTX.room || CTX.others.length > 0;
  function ctxUrls() {
    return CTX.others.map((x) => ({ a: by(x.asset), v: x.version })).filter(({ a, v }) => a && a.versions.some((y) => y.id === v) && !(S.asset && a.id === S.asset.id && v === S.vid))
      .map(({ a, v }) => ({ url: fileUrl(a.id, v, 'model.glb', a.versions.find((y) => y.id === v).t), name: hidden(a) ? `Variation ${a.vary.n}` : a.name }));
  }
  async function applyContext(frame) {
    vpBox.classList.toggle('ctx', ctxOn());
    const o = { person: CTX.person, room: CTX.room, others: ctxUrls(), me: S.asset ? (hidden(S.asset) ? `Variation ${S.asset.vary.n}` : S.asset.name) : '' };
    store('beshy.ctx', { person: CTX.person, room: CTX.room });
    $('#btnCtx').classList.toggle('on', ctxOn());
    renderCtx();
    const bad = await view.setContext(o);
    if (S.compare && view2.root) await view2.setContext(o);
    if (bad && bad.length) toast(`Could not load ${bad.join(', ')}.`, true);
    if (frame) view.frameAll(o.others.length > 2 ? 'row' : 'persp');
    B.drawOverlay();
  }
  function renderCtx() {
    const el = $('#ctxPanel');
    el.hidden = !CTX.open;
    if (!CTX.open) return;
    const typing = document.activeElement && document.activeElement.id === 'cxFind', at = typing ? document.activeElement.selectionStart : 0;
    el.innerHTML = `<div class="cxh"><b>In context</b><div class="grow"></div><button class="iconbtn" id="cxClose" title="Close this panel">${ic('x')}</button></div>
      <label class="check"><input type="checkbox" data-cx="person" ${CTX.person ? 'checked' : ''}> A person, 1.75 m tall</label>
      <label class="check"><input type="checkbox" data-cx="room" ${CTX.room ? 'checked' : ''}> A room with a door</label>
      <div class="cxl">Beside it</div>
      ${CTX.others.map((x, i) => { const a = by(x.asset); return a ? `<div class="like"><img src="${thumb(a, a.versions.find((v) => v.id === x.version) || last(a))}" alt=""><span class="grow"><b>${esc(hidden(a) ? `Variation ${a.vary.n}` : a.name)}</b><small>${esc(x.version)}</small></span><button class="iconbtn" data-cxdel="${i}" title="Remove">${ic('x')}</button></div>` : ''; }).join('')}
      <div class="likepick"><input id="cxFind" class="in" value="${esc(CTX.q)}" placeholder="Search to add a model..." spellcheck="false" autocomplete="off"><div class="likelist" id="cxList">${ctxRows()}</div></div>
      <div class="row" style="margin-top:10px"><button class="btn small" id="cxFrame">Show everything</button><button class="btn small" id="cxOff" ${ctxOn() ? '' : 'disabled'}>Clear</button></div>`;
    if (typing) { const f = $('#cxFind'); f.focus({ preventScroll: true }); f.setSelectionRange(at, at); }
  }
  function ctxRows() {
    const words = CTX.q.toLowerCase().split(/\s+/).filter(Boolean), me = S.asset || {}, taken = CTX.others.map((x) => x.asset);
    const hits = lib().filter((a) => a.versions.length && a.id !== me.id && !taken.includes(a.id) && words.every((w) => `${a.name} ${a.folder || ''}`.toLowerCase().includes(w)));
    const near = (a) => (a.project === me.project ? 0 : 2) + (a.folder === me.folder ? 0 : 1);
    return hits.sort((x, y) => near(x) - near(y) || x.name.localeCompare(y.name)).slice(0, 60)
      .map((a) => `<button type="button" tabindex="-1" data-cxadd="${esc(a.id)}"><img loading="lazy" src="${thumb(a)}" alt=""><span class="grow"><b>${esc(a.name)}</b><small>${esc(a.folder || '')}</small></span></button>`).join('') || '<div class="dim" style="padding:10px">No model matches that.</div>';
  }
  const addOther = (a, v = last(a).id) => { CTX.others = CTX.others.filter((x) => x.asset !== a.id).concat({ asset: a.id, version: v }).slice(-12); };
  $('#btnCtx').innerHTML = ic('person');
  $('#btnCtx').onclick = () => {
    CTX.open = !CTX.open;
    if (CTX.open && !ctxOn()) { CTX.person = true; return applyContext(true).catch(fail); }
    renderCtx();
  };
  const cp = $('#ctxPanel');
  cp.addEventListener('mousedown', (e) => { if (e.target.closest('[data-cxadd]')) e.preventDefault(); });
  cp.addEventListener('change', (e) => { if (e.target.dataset.cx) { CTX[e.target.dataset.cx] = e.target.checked; applyContext(true).catch(fail); } });
  cp.addEventListener('input', (e) => { if (e.target.id === 'cxFind') { CTX.q = e.target.value; $('#cxList').innerHTML = ctxRows(); } });
  cp.addEventListener('keydown', (e) => { if (e.target.id === 'cxFind' && e.key === 'Enter') { const b = $('#cxList [data-cxadd]'); if (b) b.click(); } if (e.key === 'Escape') { e.stopPropagation(); e.target.blur(); } });
  cp.addEventListener('click', (e) => {
    const add = e.target.closest('[data-cxadd]'), del = e.target.closest('[data-cxdel]');
    if (add) { CTX.q = ''; document.activeElement.blur(); addOther(by(add.dataset.cxadd)); return applyContext(true).catch(fail); }
    if (del) { CTX.others.splice(+del.dataset.cxdel, 1); return applyContext(false).catch(fail); }
    if (e.target.closest('#cxClose')) { CTX.open = false; return renderCtx(); }
    if (e.target.closest('#cxFrame')) return view.frameAll(CTX.others.length > 2 ? 'row' : 'persp');
    if (e.target.closest('#cxOff')) { CTX.person = CTX.room = false; CTX.others = []; return applyContext(false).then(() => view.frame('persp')).catch(fail); }
  });
  // In words, for the brief: what else is in the marked-up pictures.
  function contextWords() {
    if (!ctxOn()) return '';
    const names = ctxUrls().map((x) => x.name);
    return [CTX.person ? 'a grey figure of a person, 1.75 m tall' : '', CTX.room ? 'a plain room' : '', names.length ? `other models (${names.join(', ')})` : ''].filter(Boolean).join(', ');
  }
  async function lineUp(main, others, person) {
    CTX.others = []; CTX.person = !!person; CTX.room = false;
    others.forEach((a) => addOther(a));
    CTX.open = false;
    await B.selectAsset(main.id);
    await applyContext(true);
  }

  // ---------------------------------------------------------------- variations
  const VY = load('beshy.vary', { count: 3, far: 2, keep: ['size'], keepNote: '', prompt: '', rough: true });
  VY.prompt = VY.keepNote = ''; VY.mix = '';
  const FAR = [[1, 'Same thing, new details'], [2, 'Same thing, redesigned'], [3, 'Same family, new design']];
  const LOCKS = [['size', 'Size'], ['colours', 'Colours'], ['silhouette', 'Silhouette'], ['layout', 'Part layout']];
  const varsOf = (id) => S.assets.filter((a) => a.vary && a.vary.asset === id).sort((x, y) => x.vary.n - y.vary.n);
  const isRough = (a) => a.vary.rough && !a.versions.some((v) => v.recipe && v.recipe.pass === 'finish');
  const openVary = (id) => { board = { type: 'vary', id }; B.setCenter('board'); };
  const card = (a, base, live) => {
    const v = a.versions.length ? last(a) : null, job = live.find((j) => j.asset === a.id), me = a.id === base.id, n = me ? 'Original' : a.vary.n;
    const title = me ? base.name : (v && a.versions[0].title) || (a.vary.mix ? 'Combined' : '');
    return `<div class="vcard ${me ? 'orig' : ''} ${!me && !hidden(a) ? 'kept' : ''}" data-vc="${esc(a.id)}">
      <div class="vpic" ${v ? 'data-va="open"' : ''}>${v ? `<img src="${thumb(a, me ? base.versions.find((x) => x.id === S.varyBase) || v : v)}" alt="">` : job && job.preview ? `<img class="wip" src="${job.preview}" alt="">` : ''}
        <span class="vnum">${n}</span>${me || !v ? '' : `<span class="vtag">${hidden(a) ? (isRough(a) ? 'Rough' : 'Finished') : 'Kept'}</span>`}
        ${job ? `<div class="vjob"><div class="spin"></div><span>${esc(job.phase || 'Waiting')}</span></div>` : ''}</div>
      <div class="vtxt"><b title="${esc(title)}">${esc(title || 'Being made')}</b><small title="${esc(v ? plain(v.summary) : '')}">${me ? 'What the others are made from' : esc(v ? plain(a.versions[0].summary).split('\n').slice(1).join(' ').trim() || plain(v.summary) : a.vary.mix ? a.vary.mix.join(' + ') : '')}</small></div>
      <div class="vbtns">${me ? '<button class="btn small" data-va="open">Open</button>' : v ? `<button class="btn small" data-va="open" title="Look at it in 3D and mark it up">Open</button>
        ${isRough(a) && !job ? '<button class="btn small" data-va="finish" title="Have the AI turn this rough into a finished model">Finish</button>' : ''}
        ${hidden(a) ? '<button class="btn small okbtn" data-va="keep" title="Make it a model of its own in the library">Keep</button>' : ''}
        <button class="iconbtn" data-va="more" title="More">${ic('more', 'style="stroke-width:3"')}</button>` : job ? '<button class="btn small" data-va="cancel">Cancel</button>' : ''}</div></div>`;
  };
  function mixPicks() {
    const base = by(board.id), nums = [...new Set((VY.mix.match(/\d+/g) || []).map(Number))];
    const out = varsOf(board.id).filter((a) => a.versions.length && nums.includes(a.vary.n)).map((a) => ({ asset: a.id, version: last(a).id, label: `Variation ${a.vary.n}` }));
    if (/\boriginal\b/i.test(VY.mix)) out.unshift({ asset: base.id, version: S.varyBase, label: 'The original' });
    return out;
  }
  function mixState() {
    const p = mixPicks(), b = $('#vyMixGo');
    if (!b) return;
    b.disabled = p.length < 2 || B.jobsFull();
    $('#vyMixUse').textContent = p.length ? `Uses ${p.map((x) => x.label.replace('Variation ', '').replace('The original', 'the original')).join(', ')}${p.length < 2 ? '. Name one more.' : ''}` : 'Name the variations by number.';
  }
  function drawVary() {
    const base = by(board.id), el = $('#boardPane');
    if (!base) return B.setCenter('review');
    if (!base.versions.some((v) => v.id === S.varyBase)) S.varyBase = last(base).id;
    const vs = varsOf(base.id), ready = vs.filter((a) => a.versions.length), loose = vs.filter(hidden), live = B.liveJobs();
    if (el.dataset.for !== 'vary:' + base.id) {
      el.dataset.for = 'vary:' + base.id;
      el.innerHTML = `<div class="toolbar"><b style="padding-left:6px">Variations of ${esc(base.name)}</b><div class="grow"></div><button class="btn small" data-vb="line">${ic('cube')} Side by side in 3D</button><button class="btn small" data-vb="clear">Discard the rest</button><button class="btn small" data-vb="back">Back to review</button></div>
        <div class="board"><div class="vgrid"></div></div>
        <div class="mixbar"><textarea id="vyMix" rows="1" placeholder="Combine them: the body from 2 with the handle from 4" spellcheck="false">${esc(VY.mix)}</textarea><span class="dim" id="vyMixUse"></span><button class="btn primary" id="vyMixGo">Combine</button></div>`;
    }
    $('.vgrid', el).innerHTML = card(base, base, []) + vs.map((a) => card(a, base, live)).join('')
      + (vs.length ? '' : `<div class="vhint"><b>Nothing here yet</b>Choose on the right how many you want and how different they may be. They land here side by side.</div>`);
    $('.mixbar', el).hidden = ready.length < 1;
    $('[data-vb=line]', el).disabled = !ready.length;
    $('[data-vb=clear]', el).disabled = !loose.length;
    mixState();
  }
  function varyPanel() {
    const base = by(board.id), f = B.keepFocus();
    if (!base) return;
    $('#right').innerHTML = `<div class="panel" style="flex:none"><div class="rhead">${ic('branch')} Make variations</div></div>
      <div class="card">
        ${base.versions.length > 1 ? `<label class="field"><span>Start from</span><select data-vy="base">${base.versions.map((v) => `<option ${v.id === S.varyBase ? 'selected' : ''}>${v.id}</option>`).join('')}</select></label>` : ''}
        <div class="field"><span>How many</span><div class="seg wide">${[1, 2, 3, 4, 5, 6].map((n) => `<button data-vyset="count:${n}" class="${VY.count === n ? 'on' : ''}">${n}</button>`).join('')}</div></div>
        <div class="field"><span>How different</span><div class="picks">${FAR.map(([k, l]) => `<button data-vyset="far:${k}" class="${VY.far === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        <div class="field"><span>Must stay the same</span><div class="chips" style="margin:0">${LOCKS.map(([k, l]) => `<button class="chip ${VY.keep.includes(k) ? 'on' : ''}" data-vylock="${k}">${l}</button>`).join('')}</div>
          <input data-vy="keepNote" value="${esc(VY.keepNote)}" placeholder="Anything else, e.g. the grip" spellcheck="false" style="margin-top:6px"></div>
        <label class="field"><span>Direction for all of them (optional)</span><textarea data-vy="prompt" rows="3" placeholder="More heavy duty, like it belongs on a ship." spellcheck="false">${esc(VY.prompt)}</textarea></label>
        <label class="check" title="Quick shapes and colours to choose from. Then press Finish on the ones worth finishing."><input type="checkbox" data-vy="rough" ${VY.rough ? 'checked' : ''}> Rough first, finish the ones I pick</label>
        <button class="btn primary big" id="vyGo" style="margin-top:8px" ${B.jobsFull() ? 'disabled' : ''}>${ic('spark')} Make ${VY.count} variation${VY.count === 1 ? '' : 's'}</button>
        ${aiPicker('vary', false)}</div><div id="jobCard"></div>`;
    f();
    B.renderJob();
  }
  const saveVY = () => store('beshy.vary', { count: VY.count, far: VY.far, keep: VY.keep, rough: VY.rough });
  async function makeVariations(extra) {
    if (!B.resolveTask('vary')) return B.settingsDialog(false);
    const id = board.id, r = await api(`/api/assets/${id}/vary`, { base: S.varyBase, far: VY.far, rough: VY.rough, ai: aiPayload('vary'), ...extra });
    B.askNotify();
    await refresh();
    for (const x of r.made) B.watchJob(x.job);
    draw();
    return r.made.length;
  }
  async function varyAct(act, a) {
    if (act === 'open') return a.id === board.id ? B.selectAsset(a.id, S.varyBase) : B.selectAsset(a.id);
    if (act === 'cancel') { const j = B.liveJobs().find((x) => x.asset === a.id); return j && api(`/api/jobs/${j.id}/cancel`, {}); }
    if (act === 'finish') {
      const j = await api(`/api/assets/${a.id}/revise`, { kind: 'revise', base: last(a).id, shots: [], notes: [], preserve: [], instruction: '', recipe: { pass: 'finish' }, ai: aiPayload('vary') });
      toast(`Finishing variation ${a.vary.n}.`);
      B.watchJob(j.job); await refresh(); return draw();
    }
    if (act === 'keep') {
      const name = prompt('Name for the new model:', a.name);
      if (name === null) return;
      await api(`/api/assets/${a.id}/update`, { keep: true, name: name.trim() || a.name });
      await refresh(); draw();
      return toast(`${name.trim() || a.name} is in your library now.`);
    }
    if (act === 'more') {
      const base = by(board.id);
      const m = B.modal(`<div class="dhead" data-narrow>${esc(a.name)}</div><div class="dbody"><div class="summary" style="margin-bottom:12px">${esc(plain(last(a).summary))}</div>
        <div class="menu"><button class="btn" data-x="promote">${ic('layers')} Use as the next version of ${esc(base.name)}</button><button class="btn" data-x="vary">${ic('branch')} Make variations of this one</button>
        <button class="btn danger" data-x="drop">${ic('trash')} ${hidden(a) ? 'Discard' : 'Delete'}</button></div></div><div class="dfoot"><div class="grow"></div><button class="btn" data-x="no">Close</button></div>`);
      m.querySelectorAll('[data-x]').forEach((b) => (b.onclick = async () => {
        B.closeModal();
        try {
          if (b.dataset.x === 'promote') {
            toast('Copying it over...');
            const r = await api(`/api/assets/${a.id}/versions/${last(a).id}/promote`, { to: base.id });
            await refresh(); draw(); toast(`It is ${r.version} of ${base.name} now.`);
          }
          if (b.dataset.x === 'vary') { if (hidden(a)) { await api(`/api/assets/${a.id}/update`, { keep: true }); await refresh(); } S.varyBase = last(a).id; openVary(a.id); }
          if (b.dataset.x === 'drop' && confirm(`${hidden(a) ? 'Discard' : 'Delete'} "${a.name}"? This cannot be undone.`)) { await api(`/api/assets/${a.id}/delete`, {}); await refresh(); draw(); }
        } catch (e) { fail(e); }
      }));
    }
  }

  // ---------------------------------------------------------------- a list of new models
  const LIST = { text: '', common: '', follow: true };
  const UNIT = { mm: 0.1, cm: 1, m: 100, in: 2.54, ft: 30.48 };
  function parseList(text) {
    let lines = text.split(/\n/).map((s) => s.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
    // "crate, barrel, lantern" on one line is a list too; "Crate, 60 cm" is not.
    if (lines.length === 1 && !lines[0].includes(':')) {
      const parts = lines[0].split(/[,;]/).map((s) => s.trim()).filter(Boolean);
      if (parts.length > 1 && !parts.some((p) => /^\d/.test(p))) lines = parts;
    }
    return lines.map((s) => {
      const i = s.indexOf(':');
      let head = (i < 0 ? s : s.slice(0, i)).trim(), desc = i < 0 ? '' : s.slice(i + 1).trim(), height = '';
      const h = head.match(/[,(]?\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m|in|ft)\b\s*(?:tall|high)?\)?/i);
      if (h) { height = String(Math.round(parseFloat(h[1].replace(',', '.')) * UNIT[h[2].toLowerCase()] * 10) / 10); head = head.replace(h[0], ' ').trim(); }
      if (!desc && /[,;]/.test(head)) { const k = head.search(/[,;]/); desc = head.slice(k + 1).trim(); head = head.slice(0, k).trim(); }
      head = head.replace(/[\s,;]+$/, '').slice(0, 60);
      return { name: head.charAt(0).toUpperCase() + head.slice(1), height, desc };
    }).filter((x) => x.name);
  }
  function listPreview() {
    const xs = parseList(LIST.text), room = B.MAX_JOBS - B.liveJobs().length;
    const el = $('#lsRows'), go = $('#btnBuildList');
    if (el) el.innerHTML = xs.length ? `<table class="ltab"><tr><th></th><th>Name</th><th>Height</th><th>Description</th></tr>${xs.map((x, i) => `<tr><td class="dim">${i + 1}</td><td><b>${esc(x.name)}</b></td><td>${x.height ? esc(x.height) + ' cm' : '<span class="dim">up to the AI</span>'}</td><td>${esc(x.desc) || '<span class="dim">just the name</span>'}</td></tr>`).join('')}</table>${xs.length > room ? `<div class="bad" style="margin-top:10px">There is room for ${room} more jobs right now. Shorten the list or wait for some to finish.</div>` : ''}` : '<div class="dim">What Beshy understood shows up here.</div>';
    if (go) { go.disabled = !xs.length || xs.length > room; go.innerHTML = `${ic('spark')} Build ${xs.length || ''} model${xs.length === 1 ? '' : 's'}`; }
  }
  function drawList() {
    const el = $('#boardPane');
    if (el.dataset.for !== 'list') {
      el.dataset.for = 'list';
      el.innerHTML = `<div class="toolbar"><b style="padding-left:6px">A list of models</b><div class="grow"></div><button class="btn small" data-vb="back">Back to review</button></div>
        <div class="board"><div class="lsbox"><label class="field"><span>One per line. A height and a description are optional.</span><textarea id="lsText" rows="12" placeholder="Crate, 60 cm: wooden, with iron corners&#10;Barrel, 90 cm&#10;Lantern, 35 cm: brass with a wire handle&#10;Toolbox" spellcheck="false"></textarea></label><div id="lsRows"></div></div></div>`;
      $('#lsText').value = LIST.text;
    }
    listPreview();
  }
  async function sendList(shared, task) {
    const xs = parseList(LIST.text);
    if (!B.resolveTask(task)) return B.settingsDialog(false);
    const names = xs.map((x) => x.name), follow = LIST.follow && !shared.like && xs.length > 1;
    let first = '', n = 0;
    const jobs = [];
    for (const x of xs) {
      const others = names.filter((y) => y !== x.name).join(', ');
      const text = [x.desc ? `${x.name}: ${x.desc}` : `${x.name}.`, LIST.common.trim(), others ? `It is one of a set for the same place in the same game, being built at the same time: ${others}. Size it and style it so they belong together.` : ''].filter(Boolean).join('\n\n');
      try {
        const j = await api('/api/assets/sketch', { ...shared, name: x.name, height: x.height, prompt: text, ...(follow && first ? { follow: first } : {}) });
        first ||= j.asset; n++; jobs.push(j.job);
      } catch (e) { fail(e); break; }
    }
    if (n === xs.length) { LIST.text = LIST.common = ''; $('#boardPane').dataset.for = ''; }
    B.askNotify();
    await refresh();
    jobs.forEach((j) => B.watchJob(j));
    if (n) toast(`${n} model${n === 1 ? '' : 's'} queued. Four are built at a time; each shows up in your library when it lands.`, false, 8000);
    if (n === xs.length) { SETS.listMode = false; B.setCenter('review'); }
  }

  // ---------------------------------------------------------------- set check
  let CK = null, ckTurn = 0;
  const budgets = load('beshy.budget', {});
  const setKey = () => (board.project || 'all');
  const inSet = (a) => !board.project || (board.project === '-' ? !a.project : a.project === board.project);
  const openSet = () => { board = { type: 'set', project: S.project || '', folder: null }; CK = null; B.setCenter('board'); runCheck(); };
  async function runCheck() {
    const turn = ++ckTurn, b = board, q = new URLSearchParams();
    if (b.project) q.set('project', b.project);
    if (b.folder !== null) q.set('folder', b.folder);
    if (budgets[setKey()]) q.set('budget', budgets[setKey()]);
    try { const r = await api('/api/setcheck?' + q); if (turn === ckTurn && board === b) { CK = r; draw(); B.renderRight(); } } catch (e) { fail(e); }
  }
  const FIX = { retopo: 'Reduce it...', refine: 'Refine it...', note: 'Fix with AI...', gameready: 'Fix it now', texture: 'Texture it...', uv: 'Unwrap it...' };
  function drawSet() {
    const el = $('#boardPane'), pname = board.project === '-' ? 'models without a project' : (S.projects.find((p) => p.id === board.project) || {}).name || 'all models';
    const folders = [...new Set(lib().filter(inSet).map((a) => a.folder || ''))].sort();
    el.dataset.for = 'set';
    const top = el.querySelector('.board'), keep = top ? top.scrollTop : 0;
    const head = `<div class="toolbar"><b style="padding-left:6px">Set check: ${esc(pname)}</b>
      ${folders.length > 1 ? `<select class="sel" id="ckFolder" style="width:auto">${[['*', 'All folders'], ...folders.map((f) => [f, f || 'No folder'])].map(([v, l]) => `<option value="${esc(v)}" ${(board.folder === null ? '*' : board.folder) === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>` : ''}
      <label class="dim ckb">Triangle budget <input class="in" id="ckBudget" value="${esc(budgets[setKey()] || '')}" placeholder="none" inputmode="numeric"></label>
      <div class="grow"></div><button class="btn small" data-vb="line">${ic('cube')} Side by side in 3D</button><button class="btn small" data-vb="again">Check again</button><button class="btn small" data-vb="back">Back to review</button></div>`;
    if (!CK) { el.innerHTML = head + '<div class="board"><div class="vhint"><div class="spin"></div>Reading the models...</div></div>'; return; }
    const ai = {};
    for (const i of (CK.ai && CK.ai.issues) || []) (ai[i.id] ||= []).push(i);
    const rows = CK.models.map((m) => ({ ...m, all: [...m.issues, ...(ai[m.id] || []).filter((i) => i.version === m.version).map((i) => ({ ...i, key: 'ai', fix: i.fix ? { do: 'note', text: i.fix } : null }))] }));
    const off = rows.filter((r) => r.all.length), fine = rows.filter((r) => !r.all.length), n = off.reduce((a, r) => a + r.all.length, 0);
    CK.rows = rows;
    const row = (r) => {
      const a = by(r.id), f = r.facts;
      return !a ? '' : `<div class="ckrow" data-ck="${esc(r.id)}"><img src="${fileUrl(r.id, r.version, 'thumb.png', r.t)}" alt="" data-ckopen title="Open it">
        <div class="ckname"><b>${esc(r.name)}</b><small>${f ? `${f.size.map(fmtM).join(' × ')}<br>${f.tris.toLocaleString()} triangles` : ''}</small><span class="sws">${((f && f.colours) || []).slice(0, 7).map(([h]) => `<i style="background:${h}" title="${h}" class="${(r.odd || []).includes(h) ? 'odd' : ''}"></i>`).join('')}</span></div>
        <div class="ckiss">${r.all.map((i, k) => `<div class="cki ${i.level}"><span>${i.key === 'ai' ? '<em>AI</em> ' : ''}${esc(i.text)}</span>${i.fix ? `<button class="btn small" data-ckfix="${k}" title="${esc(i.fix.text || '')}">${FIX[i.fix.do]}</button>` : ''}</div>`).join('')}</div></div>`;
    };
    el.innerHTML = `${head}<div class="board"><div class="cksum"><div class="ckbig"><b>${rows.length < 3 ? 'Too few to compare' : n ? `${off.length} of ${rows.length} models don't match` : `All ${rows.length} models match`}</b>
        <span class="dim">${rows.length < 3 ? 'A set check needs at least three models.' : `The middle of this set is ${CK.median.tris.toLocaleString()} triangles and ${fmtM(CK.median.size)} on the longest side.`}</span></div>
        ${CK.palette.length ? `<div class="ckpal"><span class="dim">Shared colours</span><div class="sws big">${CK.palette.map((c) => `<i style="background:${c.hex}" title="${c.hex}, on ${c.models} models"></i>`).join('')}</div></div>` : ''}</div>
      ${CK.ai && CK.ai.verdict ? `<div class="cknote"><em>AI</em> ${esc(CK.ai.verdict)} <span class="dim">${new Date(CK.ai.time * 1000).toLocaleString()}</span></div>` : ''}
      ${CK.general.map((g) => `<div class="cknote">${esc(g.text)}</div>`).join('')}
      ${off.map(row).join('')}
      ${fine.length ? `<div class="sect">${off.length ? 'No problems' : ''}</div><div class="ckfine">${fine.map((r) => `<button data-ck="${esc(r.id)}" data-ckopen title="${esc(r.name)}"><img loading="lazy" src="${fileUrl(r.id, r.version, 'thumb.png', r.t)}" alt=""><span>${esc(r.name)}</span></button>`).join('')}</div>` : ''}</div>`;
    el.querySelector('.board').scrollTop = keep;
  }
  function setPanel() {
    const f = B.keepFocus(), live = B.liveJobs().some((j) => j.kind === 'setcheck'), n = lib().filter((a) => a.versions.length && inSet(a) && (board.folder === null || (a.folder || '') === board.folder)).length;
    $('#right').innerHTML = `<div class="panel" style="flex:none"><div class="rhead">${ic('shield')} Set check</div></div>
      <div class="card"><div class="lbl">Measured, no AI</div><div class="dim">Triangles, units, colours, UVs, materials and where each model stands, compared with the rest of the set.</div></div>
      <div class="card"><div class="lbl">${ic('spark')} Ask the AI to look</div><div class="dim" style="margin-bottom:10px">It sees a picture and the size of every model, and judges what can't be measured: real-world size, style, level of detail and finish. One run for the whole set.</div>
        <button class="btn primary big" id="ckLook" ${n < 2 || n > 40 || live || B.jobsFull() ? 'disabled' : ''}>${live ? 'Looking...' : `Look at ${n} model${n === 1 ? '' : 's'}`}</button>${n > 40 ? '<div class="using">It can look at 40 at a time. Pick a folder.</div>' : ''}
        ${aiPicker('setcheck', false)}</div><div id="jobCard"></div>`;
    f();
    B.renderJob();
  }
  async function applyFix(r, fix) {
    const a = by(r.id);
    await B.selectAsset(a.id);
    if (fix.do === 'retopo') { S.recipe.retopo.goal = 'reduce'; B.setStage('retopo'); S.recipe.retopo.target = String(fix.target); return B.renderRight(); }
    if (fix.do === 'uv' || fix.do === 'texture') return B.setStage(fix.do);
    B.setStage(fix.do === 'gameready' ? S.stage : 'review');
    if (fix.do === 'gameready') return B.toolVersion('gameready', 'stood on the ground at its origin.');
    if (fix.do === 'refine') { S.recipe.review.pass = 'refine'; return B.renderRight(); }
    if (!S.instruction.includes(fix.text)) S.instruction = [S.instruction.trim(), fix.text].filter(Boolean).join('\n');
    S.recipe.review.pass = 'notes';
    B.saveReviewSoon(); B.renderRight();
    const i = $('#instr');
    if (i) { i.scrollIntoView({ block: 'center' }); i.focus(); }
    toast('The fix is written as an instruction. Change it if you like, then press Generate revision.', false, 7000);
  }

  // ---------------------------------------------------------------- the page in the middle
  function draw() {
    if (S.center === 'sketch' && SETS.listMode) return drawList();
    if (S.center !== 'board' || !board) return;
    if (board.type === 'vary') drawVary(); else drawSet();
  }
  const bp = $('#boardPane');
  bp.addEventListener('click', (e) => {
    const vb = e.target.closest('[data-vb]')?.dataset.vb, va = e.target.closest('[data-va]'), vc = e.target.closest('[data-vc]'), ck = e.target.closest('[data-ck]');
    if (vb === 'back') { SETS.listMode = false; if (S.asset && hidden(S.asset) && board && by(board.id)) return B.selectAsset(board.id).catch(fail); return B.setCenter('review'); }
    if (vb === 'again') { CK = null; draw(); return runCheck(); }
    if (vb === 'line' && board.type === 'vary') return lineUp(by(board.id), varsOf(board.id).filter((a) => a.versions.length), false).catch(fail);
    if (vb === 'line') {
      const long = (r) => (r.facts ? Math.max(...r.facts.size) : 0), rows = (CK && CK.rows) || [];
      const huge = rows.filter((r) => long(r) > 12 * CK.median.size && r.issues.some((i) => i.key === 'scale'));       // would shrink all the others to dots
      const as = rows.filter((r) => !huge.includes(r)).slice(0, 12).sort((x, y) => long(x) - long(y)).map((r) => by(r.id)).filter(Boolean);
      if (huge.length) toast(`Left out ${huge.map((r) => `${r.name} (${fmtM(long(r))})`).join(', ')}, or the others would be too small to see.`, false, 8000);
      else if (rows.length > 12) toast('Showing the first 12, the ones with problems before the rest.');
      return as.length ? lineUp(as[0], as.slice(1), true).catch(fail) : null;
    }
    if (vb === 'clear') {
      const loose = varsOf(board.id).filter(hidden);
      if (!confirm(`Discard the ${loose.length} variation${loose.length === 1 ? '' : 's'} you have not kept? This cannot be undone.`)) return;
      return (async () => { for (const a of loose) await api(`/api/assets/${a.id}/delete`, {}); await refresh(); draw(); })().catch(fail);
    }
    if (va && vc) return varyAct(va.dataset.va, by(vc.dataset.vc)).catch(fail);
    if (e.target.closest('#vyMixGo')) {
      const from = mixPicks(), rough = from.some((x) => by(x.asset).vary && isRough(by(x.asset)));
      return makeVariations({ from, prompt: VY.mix, rough }).then(() => { VY.mix = ''; $('#vyMix').value = ''; mixState(); toast('Combining them. It lands here as a new variation.'); }).catch(fail);
    }
    if (ck && e.target.closest('[data-ckfix]')) { const r = CK.rows.find((x) => x.id === ck.dataset.ck); return applyFix(r, r.all[+e.target.closest('[data-ckfix]').dataset.ckfix].fix).catch(fail); }
    if (ck && e.target.closest('[data-ckopen]')) return B.selectAsset(ck.dataset.ck).catch(fail);
  });
  bp.addEventListener('input', (e) => {
    if (e.target.id === 'vyMix') { VY.mix = e.target.value; mixState(); }
    if (e.target.id === 'lsText') { LIST.text = e.target.value; listPreview(); }
  });
  bp.addEventListener('keydown', (e) => { if (e.target.id === 'vyMix' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!$('#vyMixGo').disabled) $('#vyMixGo').click(); } });
  bp.addEventListener('change', (e) => {
    if (e.target.id === 'ckFolder') { board.folder = e.target.value === '*' ? null : e.target.value; CK = null; draw(); B.renderRight(); runCheck(); }
    if (e.target.id === 'ckBudget') { budgets[setKey()] = e.target.value.replace(/\D/g, ''); store('beshy.budget', budgets); runCheck(); }
  });
  const rp = $('#right');
  rp.addEventListener('input', (e) => {
    const k = e.target.dataset.vy;
    if (k === 'base') { S.varyBase = e.target.value; draw(); } else if (k === 'rough') { VY.rough = e.target.checked; saveVY(); } else if (k) VY[k] = e.target.value;
    if (e.target.id === 'lsCommon') LIST.common = e.target.value;
    if (e.target.id === 'lsFollow') LIST.follow = e.target.checked;
  });
  rp.addEventListener('click', (e) => {
    const set = e.target.closest('[data-vyset]'), lock = e.target.closest('[data-vylock]'), md = e.target.closest('[data-skmode]');
    if (set) { const [k, v] = set.dataset.vyset.split(':'); VY[k] = +v; saveVY(); return varyPanel(); }
    if (lock) { const k = lock.dataset.vylock; VY.keep = VY.keep.includes(k) ? VY.keep.filter((x) => x !== k) : [...VY.keep, k]; saveVY(); return varyPanel(); }
    if (md) { SETS.listMode = md.dataset.skmode === 'list'; return B.setCenter('sketch'); }
    if (e.target.closest('#vyGo')) {
      e.target.closest('#vyGo').disabled = true;
      return makeVariations({ count: VY.count, keep: VY.keep, keepNote: VY.keepNote, prompt: VY.prompt }).then((n) => n && toast(`${n} variation${n === 1 ? '' : 's'} started. They land here as they finish.`)).catch((x) => { fail(x); varyPanel(); });
    }
    if (e.target.closest('#ckLook')) {
      if (!B.resolveTask('setcheck')) return B.settingsDialog(false);
      return api('/api/setcheck/look', { project: board.project, folder: board.folder, ai: aiPayload('setcheck') }).then((j) => { B.askNotify(); B.watchJob(j.job); }).catch(fail);
    }
  });
  $('#btnVary').innerHTML = `${ic('branch')} Variations`;
  $('#btnVary').onclick = () => { const a = S.asset; if (!a || !S.vid) return toast('Select a model first.', true); if (hidden(a)) return openVary(a.vary.asset); S.varyBase = S.vid; openVary(a.id); };
  $('#btnSet').innerHTML = ic('shield');
  $('#btnSet').onclick = openSet;

  const SETS = {
    listMode: false, hidden, lib, openVary, openSet, applyContext, contextWords, draw, parseList, LIST, sendList,
    onPage: () => S.center === 'board' || (S.center === 'sketch' && SETS.listMode),
    renderPanel: () => { if (!board) return; if (board.type === 'vary') varyPanel(); else setPanel(); },
    count: (id) => S.assets.filter((a) => hidden(a) && a.vary.asset === id).length,
    busy: (id) => S.assets.some((a) => hidden(a) && a.vary.asset === id && a.status === 'working'),
    lookDone: () => { if (board && board.type === 'set' && S.center === 'board') return runCheck(); toast('The AI has looked at the set. Open Set check to read it.', false, 8000); },
    ctx: CTX, lineUp,
  };
  return SETS;
}

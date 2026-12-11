/* Browasm unified runtime — front end. Vanilla ES modules, no build step. */

const el = id => document.getElementById(id);
const view = el('view');
const toastEl = el('toast');
const modalEl = el('modal');
const paletteEl = el('palette');

const S = {
  catalog: null,
  settings: { theme: 'dark', accent: '#72e6c4', loadedModel: null },
  cfg: { name: 'My Browasm Browser', template: 'nova', theme: 'dark', accent: '#72e6c4', notes: true, bookmarks: true },
  projectId: null,
  compare: [],
  chatId: null,
  presetId: null,
  view: 'dashboard',
};

/* ------------------------------------------------------------------ helpers */

const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const request = (path, options) => fetch(path, { signal: AbortSignal.timeout(8000), ...options });

async function api(path, opts = {}) {
  const r = await request('/api/' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const raw = await r.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { /* non-JSON body */ }
  if (!r.ok) {
    const message = (data && data.error) || (raw && raw.slice(0, 160)) || `Request failed (${r.status})`;
    throw new Error(message);
  }
  return data;
}

const send = (method, body) => ({ method, body: JSON.stringify(body ?? {}) });

let toastTimer = null;
function toast(message, kind = 'ok') {
  toastEl.textContent = message;
  toastEl.className = 'show' + (kind === 'err' ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.className = ''; }, 3400);
}

function openModal(title, html) {
  el('modal-title').textContent = title;
  el('modal-body').innerHTML = html;
  if (!modalEl.open) modalEl.showModal();
  return el('modal-body');
}
const closeModal = () => { if (modalEl.open) modalEl.close(); };
el('modal-close').onclick = closeModal;
modalEl.addEventListener('click', e => { if (e.target === modalEl) closeModal(); });

function confirmDialog(message) {
  return new Promise(resolve => {
    const body = openModal('Please confirm', `
      <p>${esc(message)}</p>
      <div class="toolbar"><button class="danger" id="cf-yes">Yes, continue</button>
      <button class="ghost" id="cf-no" autofocus>Cancel</button></div>`);
    body.querySelector('#cf-yes').onclick = () => { closeModal(); resolve(true); };
    body.querySelector('#cf-no').onclick = () => { closeModal(); resolve(false); };
    modalEl.addEventListener('close', () => resolve(false), { once: true });
  });
}

function textDialog(title, label, value = '') {
  return new Promise(resolve => {
    const body = openModal(title, `
      <label class="field">${esc(label)}<input id="td-input" value="${esc(value)}"></label>
      <div class="toolbar"><button class="primary" id="td-ok">Save</button>
      <button class="ghost" id="td-cancel">Cancel</button></div>`);
    const input = body.querySelector('#td-input');
    input.focus();
    input.select();
    const submit = () => { const v = input.value; closeModal(); resolve(v); };
    body.querySelector('#td-ok').onclick = submit;
    input.onkeydown = event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      submit();
    };
    body.querySelector('#td-cancel').onclick = () => { closeModal(); resolve(null); };
    modalEl.addEventListener('close', () => resolve(null), { once: true });
  });
}

const fmtBytes = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? (n / 1024).toFixed(0) + ' KB' : n + ' B';
const fmtTime = iso => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const shortId = id => String(id || '').slice(0, 8);

function download(name, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/* Deterministic JSON, identical to the server's canonical(), so a checksum can be
   recomputed in the browser instead of trusted. */
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  }
  return JSON.stringify(value ?? null);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* ------------------------------------------------------------------ navigation */

const VIEWS = [
  { id: 'dashboard', label: 'Dashboard', glyph: '▤', group: 'FACTORY', fn: viewDashboard },
  { id: 'library', label: 'Template library', glyph: '◫', group: 'FACTORY', fn: viewLibrary },
  { id: 'flagship', label: 'Flagship 50', glyph: '✦', group: 'FACTORY', fn: viewFlagship },
  { id: 'builder', label: 'Builder studio', glyph: '⚒', group: 'FACTORY', fn: viewBuilder },
  { id: 'wasm', label: 'WASM lab', glyph: '⬡', group: 'FACTORY', fn: viewWasm },
  { id: 'store', label: 'Component store', glyph: '▦', group: 'FACTORY', fn: viewStore },
  { id: 'export', label: 'Export & bundle', glyph: '⤓', group: 'FACTORY', fn: viewExport },
  { id: 'workloads', label: 'Multi-VM control', glyph: '⚙', group: 'RUNTIME', tag: 'CORE', fn: viewWorkloads },
  { id: 'k8s', label: 'Kubernetes', glyph: '⌗', group: 'RUNTIME', fn: viewK8s },
  { id: 'receipts', label: 'Provenance', glyph: '⛓', group: 'RUNTIME', fn: viewReceipts },
  { id: 'selftest', label: 'Tests & CI', glyph: '✓', group: 'RUNTIME', fn: viewSelftest },
  { id: 'chat', label: 'Chat workspace', glyph: '◍', group: 'AI', tag: 'STUB', fn: viewChat },
  { id: 'models', label: 'Model library', glyph: '◈', group: 'AI', fn: viewModels },
  { id: 'promptlab', label: 'Prompt lab', glyph: '⌘', group: 'AI', fn: viewPromptLab },
  { id: 'guide', label: 'Run guide', glyph: '?', group: 'HELP', fn: viewGuide },
];

function renderNav() {
  const groups = [...new Set(VIEWS.map(v => v.group))];
  el('nav').innerHTML = groups.map(group => `
    <div class="nav-group">${esc(group)}</div>
    ${VIEWS.filter(v => v.group === group).map(v => `
      <button class="nav-item" data-view="${v.id}" aria-current="${S.view === v.id ? 'page' : 'false'}">
        <span class="glyph" aria-hidden="true">${v.glyph}</span>${esc(v.label)}
        ${v.tag ? `<span class="tag">${esc(v.tag)}</span>` : ''}
      </button>`).join('')}`).join('');
}

el('nav').addEventListener('click', e => {
  const b = e.target.closest('[data-view]');
  if (b) navigate(b.dataset.view);
});

let navigationVersion = 0;
async function navigate(id, push = true) {
  const target = VIEWS.find(v => v.id === id) || VIEWS[0];
  const version = ++navigationVersion;
  const visible = () => version === navigationVersion;
  const refresh = () => { if (visible()) return navigate(target.id, false); };
  S.view = target.id;
  if (push && location.hash !== '#' + target.id) history.pushState(null, '', '#' + target.id);
  renderNav();
  el('crumbs').innerHTML = `Workspace / <b>${esc(target.label)}</b>`;
  view.innerHTML = `<h1 tabindex="-1">${esc(target.label)}</h1><p role="status">Loading…</p>`;
  view.querySelector('h1').focus({ preventScroll: true });
  try {
    await target.fn(visible, refresh);
  } catch (error) {
    if (!visible()) return;
    view.innerHTML = `<div class="panel"><h1>This view could not load</h1>
      <p class="muted">${esc(error.message)}</p>
      <button class="primary" id="retry">Retry</button></div>`;
    el('retry').onclick = () => navigate(target.id, false);
  }
  if (!visible()) return;
  const h1 = view.querySelector('h1');
  if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
}

window.addEventListener('hashchange', () => navigate((location.hash || '#dashboard').slice(1), false));

/* ------------------------------------------------------------------ palette */

const paletteState = { items: [], index: 0, version: 0 };

async function buildPalette(query = '') {
  const version = ++paletteState.version;
  const items = VIEWS.map(v => ({ label: v.label, hint: v.group, run: () => navigate(v.id) }));
  try {
    const projects = await api('projects');
    projects.forEach(p => items.push({
      label: p.config?.name || 'Untitled project', hint: 'project',
      run: () => { S.projectId = p.id; S.cfg = p.config; navigate('builder'); },
    }));
  } catch { /* palette still works for views */ }
  try {
    const chats = await api('chats');
    chats.forEach(c => items.push({
      label: c.title, hint: 'conversation', run: () => { S.chatId = c.id; navigate('chat'); },
    }));
  } catch { /* optional */ }

  if (version !== paletteState.version || !paletteEl.open) return;
  const q = query.trim().toLowerCase();
  paletteState.items = (q ? items.filter(i => (i.label + ' ' + i.hint).toLowerCase().includes(q)) : items).slice(0, 40);
  paletteState.index = 0;
  el('palette-list').innerHTML = paletteState.items.map((i, n) => `
    <button data-i="${n}" data-active="${n === 0}"><span>${esc(i.label)}</span>
    <span class="muted" style="margin-left:auto">${esc(i.hint)}</span></button>`).join('') ||
    '<p class="muted" style="padding:10px">No match.</p>';
}

function openPalette() {
  if (paletteEl.open || modalEl.open) return;
  paletteEl.showModal();
  paletteState.items = [];
  el('palette-list').textContent = 'Loading commands…';
  el('palette-input').value = '';
  buildPalette();
  el('palette-input').focus();
}

el('open-palette').onclick = openPalette;
el('palette-input').addEventListener('input', e => buildPalette(e.target.value));
el('palette-list').addEventListener('click', e => {
  const b = e.target.closest('[data-i]');
  if (!b) return;
  paletteEl.close();
  paletteState.items[Number(b.dataset.i)].run();
});
el('palette-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    e.preventDefault();
    const item = paletteState.items[paletteState.index];
    if (item) { paletteEl.close(); item.run(); }
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const step = e.key === 'ArrowDown' ? 1 : -1;
    paletteState.index = Math.max(0, Math.min(paletteState.items.length - 1, paletteState.index + step));
    el('palette-list').querySelectorAll('button').forEach((b, i) => b.dataset.active = String(i === paletteState.index));
  }
});

document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
});

/* ------------------------------------------------------------------ theme */

function applyTheme() {
  document.documentElement.dataset.theme = S.settings.theme;
  document.documentElement.style.setProperty('--accent', S.settings.accent);
  el('accent').value = S.settings.accent;
}

async function saveSettings(patch) {
  try {
    S.settings = await api('settings', send('PUT', patch));
    applyTheme();
    return true;
  } catch (error) { toast(error.message, 'err'); return false; }
}

el('theme-toggle').onclick = () => saveSettings({ theme: S.settings.theme === 'dark' ? 'light' : 'dark' });
el('accent').onchange = e => saveSettings({ accent: e.target.value });

/* ------------------------------------------------------------------ dashboard */

async function viewDashboard(visible) {
  const [stats, projects] = await Promise.all([api('stats'), api('projects')]);
  const c = stats.counts;
  const receipts = await api('receipts?limit=6');
  if (!visible()) return;
  const chain = stats.chain;

  view.innerHTML = `
    <div class="kicker">Unified runtime</div>
    <h1>Dashboard</h1>
    <p class="lead">One local app for the four things the prototypes did separately: browser template design,
    WebAssembly experiments, workload control and an LLM workspace — with a receipt for every write.</p>

    <div class="grid stats">
      ${[['Projects', c.projects], ['Bookmarks', c.bookmarks], ['Conversations', c.chats],
         ['Workloads', c.workloads + (c.running ? ` (${c.running} on)` : '')],
         ['Receipts', c.receipts], ['Extensions', c.extensions]]
        .map(([k, v]) => `<div class="stat"><b>${esc(v)}</b><small>${esc(k)}</small></div>`).join('')}
    </div>

    <div class="split" style="margin-top:16px">
      <div class="stack">
        <div class="panel">
          <h2>Runtime</h2>
          <table>
            <tbody>
              <tr><td class="muted">Node</td><td class="mono">${esc(stats.node)}</td></tr>
              <tr><td class="muted">Database</td><td class="mono">${esc(stats.dbPath)} · ${esc(fmtBytes(stats.dbBytes))}</td></tr>
              <tr><td class="muted">Uptime</td><td>${esc(stats.uptime)}s</td></tr>
              <tr><td class="muted">Memory</td><td>${esc(fmtBytes(stats.rss))}</td></tr>
              <tr><td class="muted">Catalog</td><td>${esc(stats.catalog.templates)} templates · ${esc(stats.catalog.categories)} categories · ${esc(stats.catalog.flagships)} flagships</td></tr>
              <tr><td class="muted">Receipt chain</td><td>${chain.ok
                ? `<span class="badge ok">verified</span> ${esc(chain.links)} links`
                : `<span class="badge bad">broken at ${esc(chain.at)}</span>`}</td></tr>
            </tbody>
          </table>
        </div>
        <div class="panel">
          <h2>Quick actions</h2>
          <div class="toolbar" style="margin:0">
            <button class="primary" data-go="builder">New build</button>
            <button data-go="chat">Open chat</button>
            <button data-go="workloads">Add workload</button>
            <button data-go="selftest">Run self-test</button>
          </div>
        </div>
      </div>

      <div class="stack">
        <div class="panel flush">
          <div class="panel-head"><h2>Recent builds</h2>
            <span class="spacer"></span>
            <button class="ghost tiny" data-go="library">Browse templates</button></div>
          ${projects.length ? `<table><tbody>${projects.slice(0, 6).map(p => `
            <tr><td><b>${esc(p.config?.name || 'Untitled')}</b><br><span class="muted">${esc(p.config?.template || '—')}</span></td>
            <td class="muted">${esc(fmtTime(p.updated))}</td>
            <td class="num"><button class="tiny" data-open="${p.id}">Edit</button></td></tr>`).join('')}
          </tbody></table>` : '<div class="empty">No builds yet. Start from the template library.</div>'}
        </div>
        <div class="panel flush">
          <div class="panel-head"><h2>Latest receipts</h2><span class="spacer"></span>
            <button class="ghost tiny" data-go="receipts">All receipts</button></div>
          ${receipts.rows.length ? `<table><tbody>${receipts.rows.map(r => `
            <tr><td class="mono">${esc(r.action)}</td><td class="muted mono">${esc(shortId(r.subject))}</td>
            <td class="muted">${esc(fmtTime(r.created))}</td></tr>`).join('')}</tbody></table>`
            : '<div class="empty">Nothing written yet.</div>'}
        </div>
      </div>
    </div>`;

  view.querySelectorAll('[data-go]').forEach(b => b.onclick = () => navigate(b.dataset.go));
  view.querySelectorAll('[data-open]').forEach(b => b.onclick = async () => {
    const p = (await api('projects')).find(x => x.id === b.dataset.open);
    if (p) { S.projectId = p.id; S.cfg = p.config; navigate('builder'); }
  });
}

/* ------------------------------------------------------------------ library */

const libraryState = { q: '', cat: '', sort: 'category' };

async function viewLibrary() {
  const templates = S.catalog.templates;
  const categories = [...new Set(templates.map(t => t.category))].sort();

  view.innerHTML = `
    <div class="kicker">Factory</div>
    <h1>Template library</h1>
    <p class="lead">${templates.length} browser concepts across ${categories.length} categories. Every entry is a
    named concept with a category and a tagline; none carries a detailed spec yet, and the builder treats them that way.</p>
    <div class="toolbar">
      <input type="search" id="lib-q" placeholder="Search templates" aria-label="Search templates" value="${esc(libraryState.q)}">
      <select id="lib-cat" aria-label="Filter by category" style="width:auto">
        <option value="">All categories</option>
        ${categories.map(c => `<option ${libraryState.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select>
      <select id="lib-sort" aria-label="Sort" style="width:auto">
        <option value="category" ${libraryState.sort === 'category' ? 'selected' : ''}>Sort: category</option>
        <option value="name" ${libraryState.sort === 'name' ? 'selected' : ''}>Sort: name</option>
      </select>
      <span class="muted" id="lib-count"></span>
      <span class="spacer" style="margin-left:auto"></span>
      <button id="lib-compare">Compare (${S.compare.length})</button>
    </div>
    <div class="grid cols" id="lib-grid"></div>`;

  function draw() {
    const q = libraryState.q.toLowerCase();
    let rows = templates.filter(t =>
      (t.name + ' ' + t.category + ' ' + t.tagline).toLowerCase().includes(q) &&
      (!libraryState.cat || t.category === libraryState.cat));
    rows = rows.sort((a, b) => libraryState.sort === 'name'
      ? a.name.localeCompare(b.name) : (a.category + a.name).localeCompare(b.category + b.name));
    el('lib-count').textContent = `${rows.length} of ${templates.length} shown`;
    el('lib-grid').innerHTML = rows.map(t => `
      <div class="card">
        <span class="meta">${esc(t.category)}</span>
        <h3>${esc(t.name)}</h3>
        <p>${esc(t.tagline)}</p>
        <div class="row">
          <button class="primary tiny" data-pick="${esc(t.id)}">Customize</button>
          <button class="tiny" data-cmp="${esc(t.id)}">${S.compare.includes(t.id) ? 'In compare' : 'Compare'}</button>
        </div>
      </div>`).join('') || '<div class="empty">No template matches that search.</div>';
    el('lib-compare').textContent = `Compare (${S.compare.length})`;
  }

  el('lib-q').oninput = e => { libraryState.q = e.target.value; draw(); };
  el('lib-cat').onchange = e => { libraryState.cat = e.target.value; draw(); };
  el('lib-sort').onchange = e => { libraryState.sort = e.target.value; draw(); };

  el('lib-grid').onclick = e => {
    const pick = e.target.closest('[data-pick]');
    const cmp = e.target.closest('[data-cmp]');
    if (pick) {
      const t = templates.find(x => x.id === pick.dataset.pick);
      S.projectId = null;
      S.cfg = { ...S.cfg, name: t.name, template: t.id };
      navigate('builder');
    }
    if (cmp) {
      const id = cmp.dataset.cmp;
      if (S.compare.includes(id)) S.compare = S.compare.filter(x => x !== id);
      else if (S.compare.length >= 3) return toast('Compare holds three templates at a time', 'err');
      else S.compare.push(id);
      draw();
    }
  };

  el('lib-compare').onclick = () => {
    if (!S.compare.length) return toast('Add templates to compare first', 'err');
    const rows = S.compare.map(id => templates.find(t => t.id === id)).filter(Boolean);
    openModal('Compare templates', `
      <table>
        <thead><tr><th>Field</th>${rows.map(r => `<th>${esc(r.name)}</th>`).join('')}</tr></thead>
        <tbody>
          <tr><td class="muted">Template id</td>${rows.map(r => `<td class="mono">${esc(r.id)}</td>`).join('')}</tr>
          <tr><td class="muted">Category</td>${rows.map(r => `<td>${esc(r.category)}</td>`).join('')}</tr>
          <tr><td class="muted">Tagline</td>${rows.map(r => `<td>${esc(r.tagline)}</td>`).join('')}</tr>
          <tr><td class="muted">Spec status</td>${rows.map(() => '<td><span class="badge warn">concept</span></td>').join('')}</tr>
        </tbody>
      </table>
      <div class="note"><b>Why the table is short.</b> The catalog holds a name, a category and a tagline per
      template. Feature rows are not invented here; add them to <span class="mono">catalog.json</span> when real
      specs exist.</div>`);
  };

  draw();
}

/* ------------------------------------------------------------------ flagship */

async function viewFlagship() {
  const flags = S.catalog.flagships;
  const byId = new Map(S.catalog.templates.map(t => [t.id, t]));
  view.innerHTML = `
    <div class="kicker">Factory</div>
    <h1>Flagship 50</h1>
    <p class="lead">The 50 flagship concepts, each bound to a template by an explicit id in the catalog rather
    than by name matching. Every card opens the builder with that template selected.</p>
    <div class="toolbar"><input type="search" id="fl-q" placeholder="Search flagships" aria-label="Search flagships">
      <span class="muted" id="fl-count"></span></div>
    <div class="grid cols" id="fl-grid"></div>`;

  function draw() {
    const q = el('fl-q').value.toLowerCase();
    const rows = flags.filter(f => (f.name + ' ' + (byId.get(f.template)?.name || '')).toLowerCase().includes(q));
    el('fl-count').textContent = `${rows.length} of ${flags.length}`;
    el('fl-grid').innerHTML = rows.map(f => {
      const t = byId.get(f.template);
      return `<div class="card">
        <span class="meta">FLAGSHIP ${esc(f.id)}</span>
        <h3>${esc(f.name)}</h3>
        <p>${t ? esc(t.name) + ' · ' + esc(t.category) : 'Unmapped'}</p>
        <div class="row"><button class="primary tiny" data-pick="${esc(f.template)}" ${t ? '' : 'disabled'}>Customize</button></div>
      </div>`;
    }).join('') || '<div class="empty">No flagship matches that search.</div>';
  }

  el('fl-q').oninput = draw;
  el('fl-grid').onclick = e => {
    const b = e.target.closest('[data-pick]');
    if (!b || b.disabled) return;
    const t = byId.get(b.dataset.pick);
    S.projectId = null;
    S.cfg = { ...S.cfg, name: t.name, template: t.id };
    navigate('builder');
  };
  draw();
}

/* ------------------------------------------------------------------ builder */

const notesBuffer = new Map();

async function viewBuilder(visible, refresh) {
  const templates = S.catalog.templates;
  const projectId = S.projectId;
  if (projectId) {
    const project = await api('projects/' + projectId);
    if (!visible()) return;
    S.cfg = project.config;
  }

  view.innerHTML = `
    <div class="kicker">Factory</div>
    <h1>Builder studio</h1>
    <p class="lead">Configure a build, preview a live HTTPS page beside it, and store the project in SQLite.
    This app designs configurations; it does not run a browser engine.</p>

    <div class="split">
      <div class="panel">
        <h2>Configuration</h2>
        <label class="field">Name<input id="b-name" maxlength="100" value="${esc(S.cfg.name)}"></label>
        <label class="field">Template
          <select id="b-template">
            ${templates.map(t => `<option value="${esc(t.id)}" ${S.cfg.template === t.id ? 'selected' : ''}>${esc(t.name)} — ${esc(t.category)}</option>`).join('')}
          </select>
        </label>
        <label class="field">Theme
          <select id="b-theme">
            <option value="dark" ${S.cfg.theme === 'dark' ? 'selected' : ''}>Dark</option>
            <option value="light" ${S.cfg.theme === 'light' ? 'selected' : ''}>Light</option>
          </select>
        </label>
        <label class="field">Accent<input type="color" id="b-accent" value="${esc(S.cfg.accent)}"></label>
        <label class="check"><input type="checkbox" id="b-notes" ${S.cfg.notes ? 'checked' : ''}> Project notes</label>
        <label class="check"><input type="checkbox" id="b-bookmarks" ${S.cfg.bookmarks ? 'checked' : ''}> Bookmarks</label>

        <details class="source-picker">
          <summary>Upstream sources</summary>
          <p class="muted">Select the source projects to include in this build’s export.</p>
          ${S.catalog.sources.map(source => `
            <label class="check"><input type="checkbox" data-build-source="${esc(source.id)}"
              ${S.cfg.sourceIds?.includes(source.id) ? 'checked' : ''}> ${esc(source.name)}</label>`).join('')}
        </details>

        <div class="toolbar">
          <button class="primary" id="b-save">${S.projectId ? 'Update build' : 'Save build'}</button>
          <button id="b-duplicate">Save as new</button>
          ${S.projectId ? '<button class="danger" id="b-delete">Delete</button>' : ''}
        </div>
        <h3 style="margin-top:14px">Live config</h3>
        <pre class="code" id="b-json"></pre>
        <div class="muted" id="b-status" style="margin-top:8px">${S.projectId ? 'Editing ' + esc(shortId(S.projectId)) : 'Unsaved build'}</div>
      </div>

      <div class="stack">
        <div class="panel">
          <h2 id="b-brand">Preview</h2>
          <div class="preview-chrome">
            <input id="b-url" type="url" placeholder="https://example.org" aria-label="Preview URL">
            <button class="tiny" id="b-go">Preview</button>
            <button class="tiny" id="b-tab">Open tab</button>
          </div>
          <iframe class="preview-frame" title="Sandboxed page preview" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"></iframe>
          <p class="muted" style="margin-top:8px">Many sites refuse framing; the preview then stays blank while
          Open tab still works. Only https URLs are accepted.</p>
        </div>
        <div class="panel" id="b-extras"></div>
      </div>
    </div>`;

  const readForm = () => ({
    ...S.cfg,
    name: el('b-name').value,
    template: el('b-template').value,
    theme: el('b-theme').value,
    accent: el('b-accent').value,
    notes: el('b-notes').checked,
    bookmarks: el('b-bookmarks').checked,
    sourceIds: [...view.querySelectorAll('[data-build-source]:checked')].map(input => input.dataset.buildSource),
  });

  function paint() {
    S.cfg = readForm();
    el('b-brand').textContent = S.cfg.name || 'Preview';
    el('b-brand').style.color = S.cfg.accent;
    el('b-json').textContent = JSON.stringify(S.cfg, null, 2);
  }

  ['b-name', 'b-template', 'b-theme', 'b-accent', 'b-notes', 'b-bookmarks']
    .forEach(id => { el(id).oninput = paint; el(id).onchange = paint; });
  view.querySelectorAll('[data-build-source]').forEach(input => { input.onchange = paint; });

  let extrasVersion = 0;
  async function renderExtras() {
    const version = ++extrasVersion;
    const current = () => visible() && version === extrasVersion;
    const box = el('b-extras');
    const parts = [];
    if (S.cfg.notes) {
      parts.push(`<h2>Notes</h2>
        <textarea id="b-memo" aria-label="Project notes" placeholder="Notes stay with this project"></textarea>
        <div class="toolbar"><button id="b-save-notes">Save notes</button>
        <span class="muted" id="b-notes-state"></span></div>`);
    }
    if (S.cfg.bookmarks) {
      parts.push(`<h2 style="margin-top:16px">Bookmarks</h2>
        <div class="toolbar">
          <input id="b-bm-url" type="url" placeholder="https://example.org" aria-label="Bookmark URL" style="flex:1">
          <input id="b-bm-title" placeholder="Title (optional)" aria-label="Bookmark title" style="width:170px">
          <button id="b-add-bm">Add</button>
        </div>
        <div id="b-marks"></div>`);
    }
    box.innerHTML = parts.join('') || '<p class="muted">Notes and bookmarks are switched off for this build.</p>';

    if (S.cfg.notes) {
      const memo = el('b-memo');
      const state = el('b-notes-state');
      const button = el('b-save-notes');
      const existing = notesBuffer.get(projectId);
      memo.value = existing?.value ?? '';
      state.textContent = existing?.dirty ? 'Unsaved changes' : projectId ? 'Saved' : 'Save the build first';
      memo.oninput = () => {
        notesBuffer.set(projectId, { value: memo.value, dirty: true });
        state.textContent = 'Unsaved changes';
      };
      button.disabled = !projectId;
      button.onclick = async () => {
        const value = memo.value;
        button.disabled = true;
        try {
          await api('projects/' + projectId + '/notes', send('PUT', { content: value }));
          if (notesBuffer.get(projectId)?.value === value) notesBuffer.set(projectId, { value, dirty: false });
          if (current()) {
            state.textContent = notesBuffer.get(projectId)?.dirty ? 'Unsaved changes' : 'Saved';
            toast('Notes saved');
          }
        } catch (error) { if (current()) toast(error.message, 'err'); }
        finally { button.disabled = false; }
      };
      if (projectId && !existing) {
        button.disabled = true;
        state.textContent = 'Loading notes…';
        try {
          const { content } = await api('projects/' + projectId + '/notes');
          if (current() && !notesBuffer.has(projectId)) {
            notesBuffer.set(projectId, { value: content, dirty: false });
            memo.value = content;
            state.textContent = 'Saved';
          }
        } catch (error) {
          if (current() && !notesBuffer.has(projectId)) state.textContent = 'Could not load notes';
        } finally { button.disabled = false; }
      }
    }
    if (!current() || !S.cfg.bookmarks) return;
    const marks = el('b-marks');
    const add = el('b-add-bm');
    const url = el('b-bm-url');
    const title = el('b-bm-title');
    add.disabled = !projectId;
    async function renderMarks() {
      if (!projectId) { marks.textContent = 'Save the build to add bookmarks.'; return; }
      try {
        const rows = await api('projects/' + projectId + '/bookmarks');
        if (!current()) return;
        marks.innerHTML = rows.length ? `<table><tbody>${rows.map(row => `
          <tr><td><a href="${esc(row.url)}" target="_blank" rel="noopener noreferrer">${esc(row.title)}</a></td>
          <td class="num"><button class="tiny danger" data-rm="${esc(row.id)}">Remove</button></td></tr>`).join('')}
          </tbody></table>` : '<p class="muted">No bookmarks yet.</p>';
      } catch (error) { if (current()) marks.textContent = error.message; }
    }
    marks.onclick = async event => {
      const button = event.target.closest('[data-rm]');
      if (!button) return;
      try {
        const path = 'projects/' + projectId + '/bookmarks/' + button.dataset.rm;
        if (!(await confirmDialog('Remove this bookmark?')) || !current()) return;
        await api(path, { method: 'DELETE' });
        if (current()) await renderMarks();
      } catch (error) { if (current()) toast(error.message, 'err'); }
    };
    add.onclick = async () => {
      add.disabled = true;
      try {
        await api('projects/' + projectId + '/bookmarks', send('POST', { url: url.value, title: title.value || S.cfg.name }));
        if (!current()) return;
        url.value = title.value = '';
        await renderMarks();
        if (current()) toast('Bookmark added');
      } catch (error) { if (current()) toast(error.message, 'err'); }
      finally { add.disabled = false; }
    };
    await renderMarks();
  }

  let saving = false;
  async function save(asNew) {
    if (saving) return;
    saving = true;
    try {
      const payload = readForm();
      const id = asNew ? null : projectId;
      const row = await api(id ? 'projects/' + id : 'projects', send(id ? 'PUT' : 'POST', payload));
      if (!visible()) return;
      if (!projectId && notesBuffer.has(null)) {
        notesBuffer.set(row.id, notesBuffer.get(null));
        notesBuffer.delete(null);
      }
      S.projectId = row.id;
      toast(asNew ? 'Saved as a new build' : 'Saved');
      await refresh();
    } catch (error) { if (visible()) toast(error.message, 'err'); }
    finally { saving = false; }
  }

  el('b-save').onclick = () => save(false);
  el('b-duplicate').onclick = () => save(true);
  if (el('b-delete')) el('b-delete').onclick = async () => {
    if (!(await confirmDialog('Delete this build, its notes and its bookmarks?')) || !visible()) return;
    try {
      await api('projects/' + projectId, { method: 'DELETE' });
      notesBuffer.delete(projectId);
      if (S.projectId === projectId) S.projectId = null;
      if (!visible()) return;
      toast('Build deleted');
      navigate('library');
    } catch (error) { toast(error.message, 'err'); }
  };

  const safeUrl = () => {
    const u = new URL(el('b-url').value);
    if (u.protocol !== 'https:') throw new Error('Only https URLs can be previewed');
    if (u.username || u.password) throw new Error('Remove credentials from the URL');
    return u.href;
  };
  el('b-go').onclick = () => {
    try { view.querySelector('iframe').src = safeUrl(); }
    catch (error) { toast(error.message, 'err'); }
  };
  el('b-tab').onclick = () => {
    try { window.open(safeUrl(), '_blank', 'noopener,noreferrer'); }
    catch (error) { toast(error.message, 'err'); }
  };

  for (const id of ['b-notes', 'b-bookmarks']) el(id).onchange = () => { paint(); void renderExtras(); };
  paint();
  await renderExtras();
}

/* ------------------------------------------------------------------ wasm */

async function viewWasm(visible) {
  const bytes = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, 1, 7, 1, 96, 2, 127, 127, 1, 127, 3, 2, 1, 0, 7, 7, 1, 3, 97, 100, 100, 0, 0, 10, 9, 1, 7, 0, 32, 0, 32, 1, 106, 11]);

  view.innerHTML = `
    <div class="kicker">Factory</div>
    <h1>WASM lab</h1>
    <p class="lead">A real 41-byte WebAssembly module, assembled by hand, compiled by the browser and executed
    through <span class="mono">WebAssembly.instantiate</span>. Everything on this page is measured, not simulated.</p>

    <div class="split">
      <div class="panel">
        <h2>Call add(i32, i32)</h2>
        <label class="field">First integer<input id="w-x" type="number" value="20"></label>
        <label class="field">Second integer<input id="w-y" type="number" value="22"></label>
        <div class="toolbar"><button class="primary" id="w-run">Execute</button></div>
        <pre class="code" id="w-out">Ready. Module is ${bytes.length} bytes.</pre>
        <div class="muted" style="margin-top:8px">WebAssembly available:
          <b>${typeof WebAssembly === 'object' ? 'yes' : 'no'}</b> · module validates:
          <b>${WebAssembly.validate(bytes) ? 'yes' : 'no'}</b></div>
      </div>
      <div class="panel">
        <h2>Throughput benchmark</h2>
        <p class="muted">Runs the exported function in a tight loop and times it, alongside the same addition in
        plain JavaScript, so the comparison is honest about what the module is.</p>
        <div class="toolbar">
          <label class="field" style="margin:0;flex:1">Iterations<input id="w-n" type="number" value="2000000" min="1000" step="100000"></label>
          <button class="primary" id="w-bench" style="align-self:flex-end">Run benchmark</button>
        </div>
        <pre class="code" id="w-bench-out">Not run yet.</pre>
      </div>
    </div>`;

  showSourceExamples();
  const { instance } = await WebAssembly.instantiate(bytes);
  if (!visible()) return;

  el('w-run').onclick = () => {
    const x = el('w-x').valueAsNumber;
    const y = el('w-y').valueAsNumber;
    if (![x, y].every(v => Number.isInteger(v) && v >= -2147483648 && v <= 2147483647)) {
      return toast('Enter two signed 32-bit integers', 'err');
    }
    el('w-out').textContent = JSON.stringify({
      engine: 'WebAssembly', result: instance.exports.add(x, y),
      moduleBytes: bytes.length, signed32: x + y | 0,
    }, null, 2);
  };

  el('w-bench').onclick = () => {
    const n = Math.max(1000, Math.min(50_000_000, Number(el('w-n').value) || 0));
    let acc = 0;
    const t0 = performance.now();
    for (let i = 0; i < n; i++) acc = instance.exports.add(acc, 1);
    const wasmMs = performance.now() - t0;
    let acc2 = 0;
    const t1 = performance.now();
    for (let i = 0; i < n; i++) acc2 = (acc2 + 1) | 0;
    const jsMs = performance.now() - t1;
    el('w-bench-out').textContent = JSON.stringify({
      iterations: n,
      wasm: { ms: +wasmMs.toFixed(2), opsPerSec: Math.round(n / (wasmMs / 1000)), result: acc },
      javascript: { ms: +jsMs.toFixed(2), opsPerSec: Math.round(n / (jsMs / 1000)), result: acc2 },
      note: 'A one-instruction call across the JS boundary is the worst case for WASM; this measures overhead, not speed-up.',
    }, null, 2);
  };
}

function showSourceExamples() {
  const section = document.createElement('section');
  section.className = 'panel source-panel';
  const sources = S.catalog.sources.filter(source => source.example);
  section.innerHTML = `
    <h2>Upstream WebAssembly examples</h2>
    <p class="muted">These modules come from the pinned source projects. Your browser runs them in its WebAssembly engine.</p>
    <div class="toolbar">${sources.map(source => `<button data-example="${esc(source.id)}">
      ${esc(source.name)} · ${esc(source.example.export)}(${source.example.arguments.join(', ')})
    </button>`).join('')}</div>
    <pre class="code" aria-live="polite">Choose an example.</pre>`;
  view.append(section);
  const output = section.querySelector('pre');
  let requestId = 0;
  section.onclick = async event => {
    const id = event.target.closest('[data-example]')?.dataset.example;
    const source = sources.find(source => source.id === id);
    if (!source) return;
    const current = ++requestId;
    const example = source.example;
    output.textContent = 'Loading the pinned module…';
    try {
      const response = await request(`/source-examples/${id}/${example.filename}`);
      if (!response.ok) throw new Error((await response.json()).error);
      const module = await WebAssembly.compile(await response.arrayBuffer());
      if (WebAssembly.Module.imports(module).length) throw new Error('This example should have no host imports');
      const args = example.operandType === 'i64' ? example.arguments.map(value => BigInt(value)) : example.arguments;
      const result = String(new WebAssembly.Instance(module).exports[example.export](...args));
      if (result !== example.result) throw new Error('The example returned an unexpected result');
      if (section.isConnected && current === requestId) {
        output.textContent = JSON.stringify({ source: source.name, commit: source.commit, result }, null, 2);
      }
    } catch (error) {
      if (section.isConnected && current === requestId) output.textContent = error.message;
    }
  };
}

/* ------------------------------------------------------------------ store */

async function viewStore(visible, refresh) {
  const rows = await api('extensions');
  if (!visible()) return;
  const installed = rows.filter(r => r.installed).length;
  view.innerHTML = `
    <div class="kicker">Factory</div>
    <h1>Component store</h1>
    <p class="lead">Twelve browser components that can be switched on for a build. Installing one records the
    choice in SQLite and in the export bundle; no third-party code is downloaded or executed.</p>
    <div class="toolbar"><span class="badge">${installed} of ${rows.length} installed</span>
      <span class="muted">Runtime column shows the target the component was designed for.</span></div>
    <div class="grid cols">
      ${rows.map(r => `
        <div class="card">
          <span class="meta">${esc(r.category)}</span>
          <h3>${esc(r.name)}</h3>
          <p>${esc(r.description)}</p>
          <div class="row">
            <span class="badge">${esc(r.runtime)} · ${esc(r.version)}</span>
            <span class="spacer" style="margin-left:auto"></span>
            ${r.installed
              ? `<button class="tiny danger" data-remove="${esc(r.id)}">Remove</button>`
              : `<button class="primary tiny" data-install="${esc(r.id)}">Install</button>`}
          </div>
        </div>`).join('')}
    </div>`;

  view.querySelectorAll('[data-install]').forEach(b => b.onclick = async () => {
    try { await api('extensions/' + b.dataset.install + '/install', send('POST', {})); toast('Installed'); refresh(); }
    catch (error) { toast(error.message, 'err'); }
  });
  view.querySelectorAll('[data-remove]').forEach(b => b.onclick = async () => {
    try { await api('extensions/' + b.dataset.remove, { method: 'DELETE' }); toast('Removed'); refresh(); }
    catch (error) { toast(error.message, 'err'); }
  });
  showSources();
}

function showSources() {
  const section = document.createElement('section');
  section.className = 'panel source-panel';
  section.innerHTML = `
    <h2>Upstream source projects</h2>
    <p class="muted">These source trees are pinned to the commits in the uploaded ZIPs. Attach them to a build in Builder Studio.</p>
    <div class="grid cols">${S.catalog.sources.map(source => {
      const upstream = source.repository.replace(/\.git$/, '');
      const tree = `${upstream}/tree/${source.commit}`;
      return `<section class="card">
        <small>${esc(source.role)}</small>
        <h3>${esc(source.name)}</h3>
        <p>${esc(source.description)}</p>
        <p class="mono muted">${esc(source.commit.slice(0, 12))} · ${source.files} archive entries</p>
        <p>Build entry: <a href="${esc(tree + '/' + source.buildFile)}" target="_blank" rel="noopener noreferrer">${esc(source.buildFile)}</a></p>
        <div class="toolbar">
          <button data-read-source="${esc(source.id)}">Read local README</button>
          <a href="${esc(tree)}" target="_blank" rel="noopener noreferrer">Pinned source</a>
          ${source.licenses.map((file, index) => `<a href="${esc(tree + '/' + file)}" target="_blank" rel="noopener noreferrer">License${source.licenses.length > 1 ? ' ' + (index + 1) : ''}</a>`).join('')}
        </div>
      </section>`;
    }).join('')}</div>`;
  view.append(section);
  section.onclick = async event => {
    const id = event.target.closest('[data-read-source]')?.dataset.readSource;
    const source = S.catalog.sources.find(source => source.id === id);
    if (!source) return;
    const panel = openModal(source.name + ' README', '<pre class="code tall" aria-live="polite">Loading README…</pre>');
    const output = panel.querySelector('pre');
    try {
      const response = await request(`/source-docs/${source.id}.txt`);
      if (!response.ok) throw new Error((await response.json()).error);
      output.textContent = await response.text();
    } catch (error) { output.textContent = error.message; }
  };
}

/* ------------------------------------------------------------------ export */

async function viewExport(visible) {
  const projects = await api('projects');
  if (!visible()) return;
  const selected = S.projectId && projects.some(p => p.id === S.projectId) ? S.projectId : projects[0]?.id;

  view.innerHTML = `
    <div class="kicker">Factory</div>
    <h1>Export &amp; bundle</h1>
    <p class="lead">A bundle carries the configuration, notes, bookmarks and installed components, plus a
    SHA-256 over a key-sorted JSON body. The hash is bound to the project id and can be recomputed in the
    browser, so it is a tamper check — still not a signature.</p>
    <div class="toolbar">
      <select id="e-project" style="width:auto">${projects.map(p => `
        <option value="${esc(p.id)}" ${p.id === selected ? 'selected' : ''}>${esc(p.config?.name || 'Untitled')} — ${esc(shortId(p.id))}</option>`).join('')}
      </select>
      <button class="primary" id="e-download" ${projects.length ? '' : 'disabled'}>Download bundle</button>
      <button id="e-verify" ${projects.length ? '' : 'disabled'}>Verify checksum here</button>
    </div>
    ${projects.length ? '<pre class="code tall" id="e-preview">Loading…</pre>'
      : '<div class="empty">No saved builds to export yet.</div>'}`;

  if (!projects.length) return;

  let current = null;
  let requestId = 0;
  async function load() {
    const request = ++requestId;
    current = null;
    el('e-preview').textContent = 'Loading…';
    try {
      const result = await api('projects/' + el('e-project').value + '/export');
      if (!visible() || request !== requestId) return;
      current = result;
      el('e-preview').textContent = JSON.stringify(current, null, 2);
    } catch (error) {
      if (visible() && request === requestId) el('e-preview').textContent = error.message;
    }
  }

  el('e-project').onchange = load;
  el('e-download').onclick = () => {
    if (!current) return;
    download(`browasm-${shortId(current.id)}.json`, JSON.stringify(current, null, 2));
    toast('Bundle downloaded');
  };
  el('e-verify').onclick = async () => {
    if (!current) return;
    const record = current;
    const { sha256, ...content } = record;
    try {
      const local = await sha256Hex(canonical(content));
      if (!visible() || current !== record) return;
      toast(local === sha256 ? 'Checksum verified in the browser' : 'Checksum mismatch', local === sha256 ? 'ok' : 'err');
      el('e-preview').textContent = JSON.stringify({ ...record, verifiedInBrowser: local === sha256, recomputed: local }, null, 2);
    } catch (error) { if (visible()) toast(error.message, 'err'); }
  };

  await load();
}

/* ------------------------------------------------------------------ chat */

async function viewChat(visible, refresh) {
  const chats = await api('chats');
  if (!visible()) return;
  if (S.chatId && !chats.some(c => c.id === S.chatId)) S.chatId = null;
  if (!S.chatId && chats.length) S.chatId = chats[0].id;
  const active = chats.find(c => c.id === S.chatId) || null;
  const models = S.catalog.models;

  view.innerHTML = `
    <div class="kicker">AI workspace</div>
    <h1>Chat workspace</h1>
    <p class="lead">Conversations, model choice and prompts are stored in SQLite. Generation is a local stub:
    WebLLM weights are not bundled with this build, and the reply says so.</p>

    <div class="chat-shell">
      <div class="stack" style="gap:8px">
        <button class="primary" id="c-new">New conversation</button>
        <div class="chat-list" id="c-list">
          ${chats.length ? chats.map(c => `
            <button data-chat="${esc(c.id)}" class="${c.id === S.chatId ? 'active' : ''}">
              <b>${esc(c.title)}</b><br><span class="muted mono">${esc(c.model)}</span>
            </button>`).join('') : '<p class="muted" style="padding:8px">No conversations yet.</p>'}
        </div>
      </div>

      <div class="chat-main">
        <div class="panel-head">
          <h2>${esc(active ? active.title : 'No conversation')}</h2>
          <span class="spacer"></span>
          ${active ? `<select id="c-model" style="width:auto" aria-label="Model">
            ${models.map(m => `<option value="${esc(m.id)}" ${m.id === active.model ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
          </select>
          <button class="tiny" id="c-rename">Rename</button>
          <button class="tiny danger" id="c-delete">Delete</button>` : ''}
        </div>
        <div class="messages" id="c-messages"></div>
        <div class="composer">
          <textarea id="c-input" placeholder="Write a message…" aria-label="Message" ${active ? '' : 'disabled'}></textarea>
          <button class="primary" id="c-send" ${active ? '' : 'disabled'}>Send</button>
        </div>
      </div>
    </div>`;

  el('c-new').onclick = async () => {
    try {
      const row = await api('chats', send('POST', { title: 'New conversation', model: S.settings.loadedModel || models[0].id }));
      if (!visible()) return;
      S.chatId = row.id;
      refresh();
    } catch (error) { toast(error.message, 'err'); }
  };

  el('c-list').onclick = e => {
    const b = e.target.closest('[data-chat]');
    if (b) { S.chatId = b.dataset.chat; refresh(); }
  };

  if (!active) {
    el('c-messages').innerHTML = '<div class="empty">Start a conversation to see messages here.</div>';
    return;
  }

  const messages = await api('chats/' + active.id + '/messages');
  if (!visible()) return;
  el('c-messages').innerHTML = messages.length
    ? messages.map(m => `<div class="msg ${m.role === 'user' ? 'user' : 'assistant'}">
        <span class="who">${m.role === 'user' ? 'You' : 'Stub responder'}</span>${esc(m.content)}</div>`).join('')
    : '<div class="empty">No messages yet. Say something.</div>';
  el('c-messages').scrollTop = el('c-messages').scrollHeight;

  el('c-send').onclick = async () => {
    const content = el('c-input').value.trim();
    if (!content) return;
    el('c-send').disabled = true;
    try {
      await api('chats/' + active.id + '/messages', send('POST', { content }));
      if (!visible()) return;
      el('c-input').value = '';
      await refresh();
    } catch (error) {
      toast(error.message, 'err');
      if (visible()) el('c-send').disabled = false;
    }
  };
  el('c-input').onkeydown = e => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) el('c-send').click();
  };

  el('c-model').onchange = async e => {
    try { await api('chats/' + active.id, send('PUT', { model: e.target.value })); toast('Model updated'); }
    catch (error) { toast(error.message, 'err'); }
  };
  el('c-rename').onclick = async () => {
    const title = await textDialog('Rename conversation', 'Title', active.title);
    if (title === null || !title.trim()) return;
    try { await api('chats/' + active.id, send('PUT', { title })); refresh(); }
    catch (error) { toast(error.message, 'err'); }
  };
  el('c-delete').onclick = async () => {
    if (!(await confirmDialog('Delete this conversation and its messages?'))) return;
    try { await api('chats/' + active.id, { method: 'DELETE' }); if (visible()) { S.chatId = null; refresh(); } }
    catch (error) { toast(error.message, 'err'); }
  };
}

/* ------------------------------------------------------------------ models */

async function viewModels(visible, refresh) {
  const settings = await api('settings');
  if (!visible()) return;
  const models = S.catalog.models;
  view.innerHTML = `
    <div class="kicker">AI workspace</div>
    <h1>Model library</h1>
    <p class="lead">Models WebLLM can run in a browser through WebGPU. None of the weights ship with this
    repository; selecting a model records the choice and is used as the default for new conversations.</p>
    <div class="note"><b>Not bundled.</b> This build has no model files and no WebGPU inference path. The chat
    view answers with a labelled stub. Sizes are omitted on purpose rather than guessed.</div>
    <div class="grid cols">
      ${models.map(m => `
        <div class="card">
          <span class="meta">${esc(m.family)} · ${esc(m.params)}</span>
          <h3>${esc(m.name)}</h3>
          <p>${esc(m.note)}</p>
          <div class="row">
            <span class="badge">${esc(m.quant)} · ${esc(m.backend)}</span>
            <span class="spacer" style="margin-left:auto"></span>
            ${settings.loadedModel === m.id
              ? '<span class="badge ok">active</span>'
              : `<button class="tiny" data-model="${esc(m.id)}">Set active</button>`}
          </div>
        </div>`).join('')}
    </div>`;
  view.querySelectorAll('[data-model]').forEach(b => b.onclick = async () => {
    if (await saveSettings({ loadedModel: b.dataset.model })) { toast('Default model updated'); refresh(); }
  });
}

/* ------------------------------------------------------------------ prompt lab */

async function viewPromptLab(visible, refresh) {
  const presets = await api('presets');
  if (!visible()) return;
  if (S.presetId && !presets.some(p => p.id === S.presetId)) S.presetId = null;
  if (!S.presetId && presets.length) S.presetId = presets[0].id;
  const active = presets.find(p => p.id === S.presetId) || null;
  const templates = S.catalog.templates;

  view.innerHTML = `
    <div class="kicker">AI workspace</div>
    <h1>Prompt lab</h1>
    <p class="lead">Reusable prompts with variables. Rendering, saving and sending are real; the model that
    would answer is not bundled.</p>
    <div class="split">
      <div class="panel">
        <h2>Presets</h2>
        <div id="p-list">
          ${presets.length ? presets.map(p => `
            <button class="nav-item" data-preset="${esc(p.id)}" aria-current="${p.id === S.presetId ? 'page' : 'false'}"
              style="width:100%;margin-bottom:4px">${esc(p.name)}</button>`).join('')
            : '<p class="muted">No presets yet.</p>'}
        </div>
        <div class="toolbar">
          <button class="primary tiny" id="p-new">New preset</button>
          ${active ? '<button class="tiny danger" id="p-del">Delete</button>' : ''}
        </div>
      </div>

      <div class="panel">
        ${active ? `
          <h2>${esc(active.name)}</h2>
          <label class="field">Prompt body<textarea id="p-body" style="min-height:150px">${esc(active.body)}</textarea></label>
          <div class="toolbar">
            <label class="field" style="margin:0;flex:1">Input<input id="p-input" placeholder="Text for {{input}}"></label>
            <label class="field" style="margin:0">Template
              <select id="p-template">${templates.slice(0, 40).map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select>
            </label>
          </div>
          <div class="toolbar">
            <button class="primary" id="p-render">Render</button>
            <button id="p-save">Save changes</button>
            <button id="p-copy">Copy</button>
            <button id="p-send">Send to chat</button>
          </div>
          <h3>Rendered prompt</h3>
          <pre class="code" id="p-out">Render to see the result.</pre>`
        : '<div class="empty">Create a preset to begin.</div>'}
      </div>
    </div>`;

  el('p-list').onclick = e => {
    const b = e.target.closest('[data-preset]');
    if (b) { S.presetId = b.dataset.preset; refresh(); }
  };

  el('p-new').onclick = async () => {
    const name = await textDialog('New preset', 'Name', 'Untitled prompt');
    if (name === null || !name.trim()) return;
    try {
      const row = await api('presets', send('POST', { name, body: '{{input}}' }));
      if (!visible()) return;
      S.presetId = row.id;
      refresh();
    } catch (error) { toast(error.message, 'err'); }
  };

  if (!active) return;

  const render = () => {
    const t = S.catalog.templates.find(x => x.id === el('p-template').value);
    const out = el('p-body').value
      .replaceAll('{{input}}', el('p-input').value)
      .replaceAll('{{template}}', t ? t.name : '')
      .replaceAll('{{category}}', t ? t.category : '');
    el('p-out').textContent = out;
    return out;
  };

  el('p-render').onclick = render;
  el('p-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(render()); toast('Copied'); }
    catch { toast('Clipboard is blocked in this browser', 'err'); }
  };
  el('p-save').onclick = async () => {
    try {
      const row = await api('presets', send('POST', { id: active.id, name: active.name, body: el('p-body').value }));
      if (!visible()) return;
      S.presetId = row.id;
      toast('Preset saved');
      refresh();
    } catch (error) { toast(error.message, 'err'); }
  };
  el('p-del').onclick = async () => {
    if (!(await confirmDialog('Delete this preset?'))) return;
    try { await api('presets/' + active.id, { method: 'DELETE' }); if (visible()) { S.presetId = null; refresh(); } }
    catch (error) { toast(error.message, 'err'); }
  };
  el('p-send').onclick = async () => {
    try {
      const text = render();
      const chatRow = await api('chats', send('POST', { title: active.name, model: S.settings.loadedModel || S.catalog.models[0].id }));
      await api('chats/' + chatRow.id + '/messages', send('POST', { content: text }));
      if (!visible()) return;
      S.chatId = chatRow.id;
      toast('Sent to chat');
      navigate('chat');
    } catch (error) { toast(error.message, 'err'); }
  };
}

/* ------------------------------------------------------------------ workloads */

async function viewWorkloads(visible, refresh) {
  const rows = await api('workloads');
  if (!visible()) return;
  view.innerHTML = `
    <div class="kicker">Runtime</div>
    <h1>Multi-VM control</h1>
    <p class="lead">A workload registry with start, stop and restart state changes, each written as a receipt.
    This is a control plane and record, not a container runtime: nothing is actually launched.</p>
    <div class="split wide">
      <div class="panel flush">
        <div class="panel-head"><h2>Workloads</h2><span class="spacer"></span>
          <span class="badge">${rows.filter(r => r.status === 'running').length} running</span></div>
        ${rows.length ? `<table>
          <thead><tr><th>Name</th><th>Runtime</th><th>Resources</th><th>Status</th><th class="num">Actions</th></tr></thead>
          <tbody>${rows.map(w => `
            <tr>
              <td><b>${esc(w.name)}</b><br><span class="muted mono">${esc(shortId(w.id))}</span></td>
              <td class="mono">${esc(w.runtime)}</td>
              <td class="muted">${esc(w.cpu)} cpu · ${esc(w.memory)} · ${esc(w.replicas)}x</td>
              <td>${w.status === 'running' ? '<span class="badge ok">running</span>' : '<span class="badge">stopped</span>'}</td>
              <td class="num" style="white-space:nowrap">
                <button class="tiny" data-act="${esc(w.id)}:${w.status === 'running' ? 'stop' : 'start'}">${w.status === 'running' ? 'Stop' : 'Start'}</button>
                <button class="tiny" data-act="${esc(w.id)}:restart">Restart</button>
                <button class="tiny danger" data-del="${esc(w.id)}">Delete</button>
              </td>
            </tr>`).join('')}</tbody></table>`
          : '<div class="empty">No workloads. Create one on the right.</div>'}
      </div>

      <div class="panel">
        <h2>New workload</h2>
        <label class="field">Name<input id="wl-name" placeholder="render-node-a"></label>
        <label class="field">Runtime
          <select id="wl-runtime">
            <option value="wasm">wasm</option><option value="node">node</option>
            <option value="python">python</option><option value="container">container</option>
          </select>
        </label>
        <div class="toolbar" style="margin:0 0 12px">
          <label class="field" style="margin:0;flex:1">CPU<input id="wl-cpu" value="0.5"></label>
          <label class="field" style="margin:0;flex:1">Memory<input id="wl-mem" value="256Mi"></label>
          <label class="field" style="margin:0;width:80px">Replicas<input id="wl-rep" type="number" value="1" min="1" max="20"></label>
        </div>
        <label class="field">Command<input id="wl-cmd" placeholder="optional"></label>
        <button class="primary" id="wl-add">Create workload</button>
        <div class="note" style="margin-top:14px"><b>Simulated execution.</b> Status changes are stored and
        receipted; no process starts. The Kubernetes view renders manifests from these rows.</div>
      </div>
    </div>`;

  el('wl-add').onclick = async () => {
    try {
      await api('workloads', send('POST', {
        name: el('wl-name').value, runtime: el('wl-runtime').value,
        cpu: el('wl-cpu').value, memory: el('wl-mem').value,
        replicas: Number(el('wl-rep').value), command: el('wl-cmd').value,
      }));
      toast('Workload created');
      refresh();
    } catch (error) { toast(error.message, 'err'); }
  };

  view.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    const [id, action] = b.dataset.act.split(':');
    try { await api(`workloads/${id}/${action}`, send('POST', {})); refresh(); }
    catch (error) { toast(error.message, 'err'); }
  });
  view.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!(await confirmDialog('Delete this workload?'))) return;
    try { await api('workloads/' + b.dataset.del, { method: 'DELETE' }); refresh(); }
    catch (error) { toast(error.message, 'err'); }
  });
}

/* ------------------------------------------------------------------ k8s */

async function viewK8s(visible, refresh) {
  const data = await api('manifests');
  if (!visible()) return;
  view.innerHTML = `
    <div class="kicker">Runtime</div>
    <h1>Kubernetes manifests</h1>
    <p class="lead">Deployment YAML generated from the workload registry: one manifest per workload, with
    resources and replicas carried across. Generation is real; applying it is up to your cluster.</p>
    <div class="toolbar">
      <span class="badge">${esc(data.count)} manifest${data.count === 1 ? '' : 's'}</span>
      <button id="k-copy">Copy YAML</button>
      <button id="k-download" ${data.count ? '' : 'disabled'}>Download .yaml</button>
      <button id="k-refresh">Refresh</button>
    </div>
    ${data.count ? `<pre class="code tall" id="k-out">${esc(data.yaml)}</pre>`
      : '<div class="empty">No workloads yet. Add one in Multi-VM control and the manifest appears here.</div>'}`;

  el('k-refresh').onclick = () => refresh();
  if (!data.count) return;
  el('k-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(data.yaml); toast('Copied'); }
    catch { toast('Clipboard is blocked in this browser', 'err'); }
  };
  el('k-download').onclick = () => download('browasm-workloads.yaml', data.yaml, 'text/yaml');
}

/* ------------------------------------------------------------------ receipts */

async function viewReceipts(visible, refresh) {
  const data = await api('receipts?limit=100');
  if (!visible()) return;
  const chain = data.chain;
  view.innerHTML = `
    <div class="kicker">Runtime</div>
    <h1>Provenance</h1>
    <p class="lead">Every write appends a receipt. Each link hashes its action, subject, payload and the previous
    link's hash, so changing any earlier row breaks every hash after it — a real tamper-evident chain, not a
    timestamp log.</p>
    <div class="toolbar">
      ${chain.ok ? `<span class="badge ok">chain verified · ${esc(chain.links)} links</span>`
        : `<span class="badge bad">broken at link ${esc(chain.at)}: ${esc(chain.reason)}</span>`}
      <span class="muted mono">head ${esc((chain.head || '').slice(0, 24))}…</span>
      <span class="spacer" style="margin-left:auto"></span>
      <button id="r-verify">Verify now</button>
      <button id="r-export">Export JSON</button>
    </div>
    <div class="panel flush">
      ${data.rows.length ? `<table>
        <thead><tr><th>Seq</th><th>Action</th><th>Subject</th><th>When</th><th>Hash</th></tr></thead>
        <tbody>${data.rows.map(r => `
          <tr>
            <td class="num mono">${esc(r.seq)}</td>
            <td class="mono">${esc(r.action)}</td>
            <td class="mono muted">${esc(shortId(r.subject))}</td>
            <td class="muted">${esc(fmtTime(r.created))}</td>
            <td class="mono muted">${esc(r.hash.slice(0, 16))}…</td>
          </tr>`).join('')}</tbody></table>`
        : '<div class="empty">No receipts yet. Save a build or create a workload.</div>'}
    </div>`;

  el('r-verify').onclick = async () => {
    try {
      const v = await api('receipts/verify');
      if (!visible()) return;
      toast(v.ok ? `Chain verified: ${v.links} links` : `Chain broken at link ${v.at}: ${v.reason}`, v.ok ? 'ok' : 'err');
      refresh();
    } catch (error) { if (visible()) toast(error.message, 'err'); }
  };
  el('r-export').onclick = () => download('browasm-receipts.json', JSON.stringify(data, null, 2));
}

/* ------------------------------------------------------------------ self test */

async function viewSelftest(visible) {
  view.innerHTML = `
    <div class="kicker">Runtime</div>
    <h1>Tests &amp; CI</h1>
    <p class="lead">Nine assertions executed by the running server against its own database, catalog and receipt
    chain. This is the same code the test suite exercises, run on demand from the browser.</p>
    <div class="toolbar"><button class="primary" id="t-run">Run self-test</button>
      <span class="muted" id="t-summary">Not run yet.</span></div>
    <div class="panel flush" id="t-body"><div class="empty">Run the self-test to see results.</div></div>`;

  el('t-run').onclick = async () => {
    el('t-run').disabled = true;
    el('t-summary').textContent = 'Running…';
    try {
      const data = await api('selftest');
      if (!visible()) return;
      el('t-summary').textContent = `${data.passed} of ${data.total} passed at ${fmtTime(data.ran)}`;
      el('t-body').innerHTML = `<table>
        <thead><tr><th>Check</th><th>Result</th><th class="num">Time</th><th>Detail</th></tr></thead>
        <tbody>${data.results.map(r => `
          <tr>
            <td><b>${esc(r.name)}</b></td>
            <td>${r.pass ? '<span class="badge ok">pass</span>' : '<span class="badge bad">fail</span>'}</td>
            <td class="num mono">${r.ms.toFixed(1)} ms</td>
            <td class="muted">${esc(r.detail)}</td>
          </tr>`).join('')}</tbody></table>`;
    } catch (error) {
      toast(error.message, 'err');
      if (visible()) el('t-summary').textContent = 'Self-test failed to run.';
    } finally {
      if (visible()) el('t-run').disabled = false;
    }
  };
}

/* ------------------------------------------------------------------ guide */

async function viewGuide() {
  view.innerHTML = `
    <div class="kicker">Help</div>
    <h1>Run guide</h1>
    <p class="lead">How to run this, what the API does, and which parts are real. Read the last table before
    describing this project to anyone.</p>

    <div class="split">
      <div class="panel">
        <h2>Start it</h2>
        <pre class="code">Node 22.13 or newer is required
because of the built-in node:sqlite.

  npm start          # http://127.0.0.1:4173
  npm run dev        # same, with --watch
  npm test           # node --test
  npm run check      # syntax + tests</pre>
        <p class="muted">Environment: <span class="mono">PORT</span>, <span class="mono">HOST</span>,
        <span class="mono">BROWASM_DB</span>, <span class="mono">BROWASM_ORIGINS</span>,
        <span class="mono">BROWASM_API_TOKEN</span>. The Host header must match
        <span class="mono">BROWASM_ORIGINS</span>, which blocks DNS-rebinding pages.</p>
      </div>
      <div class="panel">
        <h2>What each area does</h2>
        <table><tbody>
          <tr><td><b>Template library</b></td><td class="muted">105 concepts, 30 categories, search, compare, builder hand-off</td></tr>
          <tr><td><b>Builder studio</b></td><td class="muted">Config, live HTTPS preview, notes, bookmarks, SQLite</td></tr>
          <tr><td><b>WASM lab</b></td><td class="muted">Real module execution and a measured benchmark</td></tr>
          <tr><td><b>Component store</b></td><td class="muted">Twelve components, install state persisted</td></tr>
          <tr><td><b>Multi-VM control</b></td><td class="muted">Workload registry and status changes (simulated execution)</td></tr>
          <tr><td><b>Kubernetes</b></td><td class="muted">Deployment YAML generated from workloads</td></tr>
          <tr><td><b>Provenance</b></td><td class="muted">Hash-chained receipts for every write</td></tr>
          <tr><td><b>Chat workspace</b></td><td class="muted">Conversations persisted; replies from a labelled stub</td></tr>
        </tbody></table>
      </div>
    </div>

    <div class="panel" style="margin-top:16px">
      <h2>API</h2>
      <table>
        <thead><tr><th>Method</th><th>Path</th><th>Purpose</th></tr></thead>
        <tbody>
          ${[['GET', '/api/health', 'status and counts'],
             ['GET', '/api/stats', 'telemetry, chain state, catalog size'],
             ['GET', '/api/catalog', 'templates, flagships, extensions, models, presets'],
             ['GET, POST', '/api/projects', 'list and create builds'],
             ['GET, PUT, DELETE', '/api/projects/:id', 'read, update, delete'],
             ['GET', '/api/projects/:id/export', 'bundle with canonical checksum'],
             ['GET, PUT', '/api/projects/:id/notes', 'notes'],
             ['GET, POST', '/api/projects/:id/bookmarks', 'bookmarks'],
             ['DELETE', '/api/projects/:id/bookmarks/:bid', 'remove a bookmark'],
             ['GET, POST', '/api/chats', 'conversations'],
             ['GET, PUT, DELETE', '/api/chats/:id', 'conversation detail'],
             ['GET, POST', '/api/chats/:id/messages', 'messages and stub reply'],
             ['GET, POST', '/api/presets', 'prompt presets'],
             ['DELETE', '/api/presets/:id', 'remove a preset'],
             ['GET, POST', '/api/workloads', 'workload registry'],
             ['PUT, DELETE', '/api/workloads/:id', 'update or remove'],
             ['POST', '/api/workloads/:id/:action', 'start, stop, restart'],
             ['GET', '/api/manifests', 'generated deployment YAML'],
             ['GET', '/api/extensions', 'component catalog with install state'],
             ['POST', '/api/extensions/:id/install', 'install'],
             ['DELETE', '/api/extensions/:id', 'remove'],
             ['GET', '/api/receipts', 'recent receipts and chain state'],
             ['GET', '/api/receipts/verify', 'recompute the chain'],
             ['GET', '/api/selftest', 'nine live assertions'],
             ['GET, PUT', '/api/settings', 'theme, accent, default model']]
            .map(([m, p, d]) => `<tr><td class="mono">${esc(m)}</td><td class="mono">${esc(p)}</td><td class="muted">${esc(d)}</td></tr>`).join('')}
        </tbody>
      </table>
    </div>

    <div class="panel" style="margin-top:16px">
      <h2>Real, simulated, and absent</h2>
      <table>
        <thead><tr><th>Area</th><th>Status</th><th>What that means</th></tr></thead>
        <tbody>
          <tr><td>Storage, validation, receipts, checksums</td><td><span class="badge ok">real</span></td>
            <td>SQLite writes, canonical JSON hashing, chain verification</td></tr>
          <tr><td>WASM execution and benchmark</td><td><span class="badge ok">real</span></td>
            <td>Browser compiles and runs the module; timings are measured</td></tr>
          <tr><td>Kubernetes YAML</td><td><span class="badge ok">real</span></td>
            <td>Generated from your workload rows; nothing is applied to a cluster</td></tr>
          <tr><td>Workload start and stop</td><td><span class="badge warn">simulated</span></td>
            <td>Status is stored and receipted; no process or container starts</td></tr>
          <tr><td>Chat replies</td><td><span class="badge warn">stub</span></td>
            <td>Deterministic local text that says it is not model output</td></tr>
          <tr><td>WebLLM weights, WebGPU inference</td><td><span class="badge bad">absent</span></td>
            <td>Not bundled, no inference path in this build</td></tr>
          <tr><td>Browser engine, installers, VPN, wallets</td><td><span class="badge bad">absent</span></td>
            <td>Out of scope: this app designs configurations and records state</td></tr>
        </tbody>
      </table>
    </div>`;
}

/* ------------------------------------------------------------------ boot */

async function boot() {
  try {
    const [catalog, settings, health] = await Promise.all([request('/catalog.json').then(r => {
      if (!r.ok) throw new Error('Catalog could not load');
      return r.json();
    }), api('settings'), api('health')]);
    S.catalog = catalog;
    S.settings = settings;
    applyTheme();
    el('health-dot').classList.remove('bad');
    el('health-text').textContent = `${health.templates} templates · v${health.version}`;
    if (!S.cfg.template || !catalog.templates.some(t => t.id === S.cfg.template)) S.cfg.template = catalog.templates[0].id;
  } catch (error) {
    view.innerHTML = `<div class="panel"><h1>Browasm could not start</h1>
      <p>${esc(error.message)}</p>
      <p class="muted">Check that the server is running on this address, then reload.</p>
      <button class="primary" id="boot-retry">Reload</button></div>`;
    el('boot-retry').onclick = () => location.reload();
    el('health-dot').classList.add('bad');
    el('health-text').textContent = 'runtime unreachable';
    return;
  }
  await navigate((location.hash || '#dashboard').slice(1), false);
}

boot();

/* Browasm unified runtime — front end. Vanilla ES modules, no build step. */

export const el = id => document.getElementById(id);
export const view = el('view');
const toastEl = el('toast');
const modalEl = el('modal');
const paletteEl = el('palette');

export const S = {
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

export const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const request = (path, options) => fetch(path, { signal: AbortSignal.timeout(8000), ...options });

export async function api(path, opts = {}) {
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

export const send = (method, body) => ({ method, body: JSON.stringify(body ?? {}) });

let toastTimer = null;
export function toast(message, kind = 'ok') {
  toastEl.textContent = message;
  toastEl.className = 'show' + (kind === 'err' ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.className = ''; }, 3400);
}

export function openModal(title, html) {
  el('modal-title').textContent = title;
  el('modal-body').innerHTML = html;
  if (!modalEl.open) modalEl.showModal();
  return el('modal-body');
}
const closeModal = () => { if (modalEl.open) modalEl.close(); };
el('modal-close').onclick = closeModal;
modalEl.addEventListener('click', e => { if (e.target === modalEl) closeModal(); });

export function confirmDialog(message) {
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

export function textDialog(title, label, value = '') {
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

export const fmtBytes = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? (n / 1024).toFixed(0) + ' KB' : n + ' B';
export const fmtTime = iso => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
export const shortId = id => String(id || '').slice(0, 8);

export function download(name, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/* Deterministic JSON, identical to the server's canonical(), so a checksum can be
   recomputed in the browser instead of trusted. */
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  }
  return JSON.stringify(value ?? null);
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* ------------------------------------------------------------------ navigation */

let VIEWS = [];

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
export async function navigate(id, push = true) {
  const target = VIEWS.find(v => v.id === (id === 'library' ? 'templates' : id)) || VIEWS[0];
  if (!target || !S.catalog) return;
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

export async function saveSettings(patch) {
  try {
    S.settings = await api('settings', send('PUT', patch));
    applyTheme();
    return true;
  } catch (error) { toast(error.message, 'err'); return false; }
}

el('theme-toggle').onclick = () => saveSettings({ theme: S.settings.theme === 'dark' ? 'light' : 'dark' });
el('accent').onchange = e => saveSettings({ accent: e.target.value });

/* ------------------------------------------------------------------ boot */

export async function boot(views) {
  VIEWS = views;
  try {
    const [catalog, settings, health] = await Promise.all([request('/catalog.json').then(r => {
      if (!r.ok) throw new Error('Catalog could not load');
      return r.json();
    }), api('settings'), api('health')]);
    S.catalog = catalog;
    S.settings = settings;
    S.inference = health.inference ?? { mode: 'stub' };
    applyTheme();
    el('health-dot').classList.remove('bad');
    el('health-text').textContent = `${health.templates} templates · v${health.runtimeVersion}`;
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

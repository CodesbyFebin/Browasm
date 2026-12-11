import { S, el, view, esc, request, api, send, toast, openModal, confirmDialog, fmtBytes, fmtTime, shortId, download, canonical, sha256Hex, navigate } from './core.js';

/* ------------------------------------------------------------------ dashboard */

export async function viewDashboard(visible) {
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

export async function viewLibrary() {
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

export async function viewFlagship() {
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


/* ------------------------------------------------------------------ template home */

const homeState = {};
function homeFor(t) {
  if (!homeState[t.id]) {
    homeState[t.id] = {
      cart: {}, balance: 12480, xp: 1240, progress: 42, streak: 12, water: 5, cal: 1450,
      tasks: (t.demoItems || []).map(d => ({ t: d, done: false })), taskInput: '', booked: [],
      liked: [], playing: (t.demoItems || [])[0] || '', q: '', blocks: (t.demoItems || []).slice(0, 2),
      comments: [], comment: '', reading: 0,
    };
  }
  return homeState[t.id];
}

const priceFor = (name, i) => 19 + (name.length * 3 + i * 17) % 120;
const money = n => '$' + n.toLocaleString('en-US');

function homeChrome(t, inner) {
  return `<div class="home-top">
      <span class="home-dot r"></span><span class="home-dot y"></span><span class="home-dot g"></span>
      <span class="home-url">${esc(t.id)}.browasm.local</span>
      <span class="badge">${esc(t.layout)}</span>
    </div>
    <div class="home-tabs">${(t.features || []).slice(0, 4).map((f, i) =>
      `<span class="home-tab${i === 0 ? ' on' : ''}">${esc(f)}</span>`).join('')}</div>
    <div class="home-body">${inner}</div>`;
}

export function renderHome(t) {
  const h = homeFor(t);
  const items = t.demoItems || [];
  switch (t.homeType) {
    case 'commerce': {
      const count = Object.values(h.cart).reduce((a, b) => a + b, 0);
      const total = Object.entries(h.cart).reduce((s, [k, v]) => s + v * priceFor(k, items.indexOf(k)), 0);
      return homeChrome(t, `
        <div class="home-row"><b>Shop</b><span class="badge">${count} in cart · ${money(total)}</span></div>
        <input class="input" placeholder="Search products" data-home-input="q" value="${esc(h.q)}">
        <div class="home-grid">${items.filter(i => i.toLowerCase().includes(h.q.toLowerCase())).map((i, idx) => `
          <div class="home-card"><b>${esc(i)}</b><span class="muted">${money(priceFor(i, idx))}</span>
            <button class="tiny primary" data-home-act="add" data-name="${esc(i)}">Add</button></div>`).join('')}</div>
        <div class="home-row"><button class="tiny" data-home-act="checkout">Checkout</button></div>`);
    }
    case 'finance':
      return homeChrome(t, `
        <div class="home-card big"><span class="muted">Available balance</span>
          <b class="home-big">${money(h.balance)}</b>
          <div class="home-row"><button class="tiny primary" data-home-act="deposit">Deposit +$500</button>
            <button class="tiny" data-home-act="send">Send $250</button></div></div>
        <div class="home-grid">${items.map(i => `
          <div class="home-card"><b>${esc(i)}</b><span class="muted">+$120 on close</span>
            <button class="tiny" data-home-act="trade" data-name="${esc(i)}">Trade</button></div>`).join('')}</div>`);
    case 'booking':
      return homeChrome(t, `
        <div class="home-row"><b>Available now</b><span class="badge">${h.booked.length} booked</span></div>
        <div class="home-grid">${items.map(i => `
          <div class="home-card"><b>${esc(i)}</b>
            <button class="tiny${h.booked.includes(i) ? '' : ' primary'}" data-home-act="book" data-name="${esc(i)}"
              ${h.booked.includes(i) ? 'disabled' : ''}>${h.booked.includes(i) ? 'Booked' : 'Book'}</button></div>`).join('')}</div>`);
    case 'learning':
      return homeChrome(t, `
        <div class="home-row"><b>Course progress</b><span class="badge ok">XP ${h.xp}</span></div>
        <div class="bar"><span style="width:${h.progress}%"></span></div>
        <div class="home-grid">${items.map(i => `
          <div class="home-card"><b>${esc(i)}</b>
            <button class="tiny" data-home-act="lesson" data-name="${esc(i)}">Complete +40 XP</button></div>`).join('')}</div>`);
    case 'health':
      return homeChrome(t, `
        <div class="home-row"><b>Today</b><span class="badge">streak ${h.streak}</span></div>
        <div class="home-grid">
          <div class="home-card"><b>${h.water} glasses</b>
            <button class="tiny primary" data-home-act="water">Log water</button></div>
          <div class="home-card"><b>${h.cal} kcal</b>
            <button class="tiny" data-home-act="meal">Log meal +200</button></div>
        </div>
        <div class="home-grid">${items.map(i => `
          <div class="home-card"><b>${esc(i)}</b>
            <button class="tiny" data-home-act="done" data-name="${esc(i)}">Done</button></div>`).join('')}</div>`);
    case 'player':
      return homeChrome(t, `
        <div class="home-card big"><span class="muted">Now playing</span><b>${esc(h.playing)}</b>
          <div class="home-row"><button class="tiny primary" data-home-act="next">Next track</button>
            <button class="tiny" data-home-act="like" data-name="${esc(h.playing)}">${h.liked.includes(h.playing) ? 'Liked' : 'Like'}</button></div></div>
        <div class="home-grid">${items.map(i => `
          <div class="home-card"><b>${esc(i)}</b>
            <button class="tiny" data-home-act="play" data-name="${esc(i)}">Play</button></div>`).join('')}</div>`);
    case 'media':
      return homeChrome(t, `
        <div class="home-row"><b>Videos</b><span class="badge">${h.liked.length} liked</span></div>
        <div class="home-grid">${items.map(i => `
          <div class="home-card thumb"><b>${esc(i)}</b>
            <div class="home-row"><button class="tiny" data-home-act="like" data-name="${esc(i)}">${h.liked.includes(i) ? 'Liked' : 'Like'}</button>
            <button class="tiny" data-home-act="share" data-name="${esc(i)}">Share</button></div></div>`).join('')}</div>`);
    case 'feed':
      return homeChrome(t, `
        <div class="home-row"><input class="input" placeholder="Share something" data-home-input="comment" value="${esc(h.comment)}">
          <button class="tiny primary" data-home-act="post">Post</button></div>
        ${h.comments.length ? h.comments.map(c => `<p class="home-post">You: ${esc(c)}</p>`).join('')
          : '<p class="muted">No posts yet.</p>'}
        <div class="home-grid">${items.map(i => `
          <div class="home-card"><b>${esc(i)}</b>
            <button class="tiny" data-home-act="like" data-name="${esc(i)}">${h.liked.includes(i) ? 'Liked' : 'Like'}</button></div>`).join('')}</div>`);
    case 'reader':
      return homeChrome(t, `
        <div class="home-row"><b>Reading list</b><span class="badge">${h.reading}% read</span></div>
        <div class="bar"><span style="width:${h.reading}%"></span></div>
        <div class="home-grid">${items.map(i => `
          <div class="home-card"><b>${esc(i)}</b>
            <button class="tiny" data-home-act="read" data-name="${esc(i)}">Read +15%</button></div>`).join('')}</div>`);
    case 'builder':
      return homeChrome(t, `
        <div class="home-row"><b>Canvas</b><span class="badge">${h.blocks.length} blocks</span></div>
        <div class="home-canvas">${h.blocks.map((b, i) => `
          <div class="home-block">${esc(b)} <button class="tiny" data-home-act="remove" data-idx="${i}" aria-label="Remove block">Remove</button></div>`).join('')
          || '<p class="muted">Empty canvas. Add a block below.</p>'}</div>
        <div class="home-row">${items.map(i => `<button class="tiny" data-home-act="add-block" data-name="${esc(i)}">+ ${esc(i)}</button>`).join('')}</div>`);
    case 'productivity':
      return homeChrome(t, `
        <div class="home-row"><input class="input" placeholder="Add a task" data-home-input="taskInput" value="${esc(h.taskInput)}">
          <button class="tiny primary" data-home-act="add-task">Add</button></div>
        <div class="home-stack">${h.tasks.map((task, i) => `<label class="home-task">
            <input type="checkbox" data-home-act="toggle-task" data-idx="${i}" ${task.done ? 'checked' : ''}>
            <span class="${task.done ? 'done' : ''}">${esc(task.t)}</span></label>`).join('')}</div>
        <p class="muted">${h.tasks.filter(x => x.done).length}/${h.tasks.length} done · XP ${h.xp}</p>`);
    default:
      return homeChrome(t, `
        <div class="home-grid">
          <div class="home-card"><b>${esc(t.score ?? '—')}</b><span class="muted">Template score</span></div>
          <div class="home-card"><b>${esc(t.rating ?? '—')}</b><span class="muted">Rating</span></div>
          <div class="home-card"><b>${esc(t.users ?? '—')}</b><span class="muted">Users</span></div>
        </div>
        <div class="home-row">${items.map(i => `
          <button class="tiny" data-home-act="toast" data-name="${esc(i)}">${esc(i)}</button>`).join('')}</div>`);
  }
}

export function homeClick(event, t, root) {
  const button = event.target.closest('[data-home-act]');
  if (!button) return;
  const h = homeFor(t);
  const act = button.dataset.homeAct;
  const name = button.dataset.name || '';
  const say = message => toast(message);

  if (act === 'add') { h.cart[name] = (h.cart[name] || 0) + 1; say(name + ' added to cart'); }
  else if (act === 'checkout') {
    const count = Object.values(h.cart).reduce((a, c) => a + c, 0);
    if (!count) return say('Cart is empty');
    const total = Object.entries(h.cart).reduce((s, [k, v]) => s + v * priceFor(k, (t.demoItems || []).indexOf(k)), 0);
    h.cart = {};
    say('Checked out ' + count + ' item' + (count === 1 ? '' : 's') + ' · ' + money(total));
  }
  else if (act === 'deposit') { h.balance += 500; say('Deposit +$500'); }
  else if (act === 'send') {
    if (h.balance < 250) return say('Not enough balance');
    h.balance -= 250; say('Sent $250 — balance ' + money(h.balance));
  }
  else if (act === 'trade') { h.balance += 120; say(name + ' closed +$120'); }
  else if (act === 'book') { if (!h.booked.includes(name)) h.booked.push(name); say(name + ' booked'); }
  else if (act === 'lesson') { h.xp += 40; h.progress = Math.min(100, h.progress + 10); say(name + ' complete · +40 XP'); }
  else if (act === 'water') { h.water += 1; say('Water logged'); }
  else if (act === 'meal') { h.cal += 200; say('Meal logged · +200 kcal'); }
  else if (act === 'done') { h.xp += 30; say(name + ' done · +30 XP'); }
  else if (act === 'next') {
    const i = (t.demoItems || []).indexOf(h.playing);
    h.playing = t.demoItems[(i + 1) % t.demoItems.length];
    say('Playing ' + h.playing);
  }
  else if (act === 'play') { h.playing = name; say('Playing ' + name); }
  else if (act === 'like') {
    h.liked = h.liked.includes(name) ? h.liked.filter(x => x !== name) : [...h.liked, name];
    say(h.liked.includes(name) ? 'Saved ' + name : 'Removed ' + name);
  }
  else if (act === 'share') say('Share sheet opened for ' + name + ' (demo)');
  else if (act === 'post') {
    if (!h.comment.trim()) return say('Write something first');
    h.comments = [h.comment.trim(), ...h.comments]; h.comment = '';
    say('Post published');
  }
  else if (act === 'read') { h.reading = Math.min(100, h.reading + 15); say('Read ' + name + ' · ' + h.reading + '%'); }
  else if (act === 'add-block') { h.blocks.push(name); say(name + ' block added'); }
  else if (act === 'remove') { h.blocks.splice(Number(button.dataset.idx), 1); say('Block removed'); }
  else if (act === 'add-task') {
    const value = h.taskInput.trim();
    if (!value) return say('Type a task first');
    h.tasks.push({ t: value, done: false }); h.taskInput = '';
    say('Task added');
  }
  else if (act === 'toggle-task') {
    const i = Number(button.dataset.idx);
    h.tasks[i].done = !h.tasks[i].done;
    if (h.tasks[i].done) h.xp += 10;
  }
  else if (act === 'toast') say(name);

  if (root) {
    root.innerHTML = renderHome(t);
    const input = root.querySelector('[data-home-input]');
    if (input) input.focus();
  }
}

/* ------------------------------------------------------------------ builder */

const notesBuffer = new Map();

export async function viewBuilder(visible, refresh) {
  const templates = S.catalog.templates;
  const projectId = S.projectId;
  // A build saved before the catalog carried themes stores "dark" or "light".
  const LEGACY_THEMES = { dark: 'Midnight', light: 'Mono' };
  if (projectId) {
    const project = await api('projects/' + projectId);
    if (!visible()) return;
    S.cfg = project.config;
  }

  const themeName = LEGACY_THEMES[S.cfg.theme] || S.cfg.theme;
  const engineName = S.cfg.engine || S.catalog.engines[0];
  if (themeName !== S.cfg.theme) S.cfg.theme = themeName;
  if (!S.cfg.engine) S.cfg.engine = engineName;
  if (!S.cfg.toggles) S.cfg.toggles = {};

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
        <div class="toolbar" style="margin:0 0 12px">
          <label class="field" style="margin:0;flex:1">Theme
            <select id="b-theme">
              ${Object.keys(S.catalog.themes).map(name => `<option ${themeName === name ? 'selected' : ''}>${esc(name)}</option>`).join('')}
            </select>
          </label>
          <label class="field" style="margin:0;flex:1">Engine target
            <select id="b-engine">
              ${S.catalog.engines.map(name => `<option ${engineName === name ? 'selected' : ''}>${esc(name)}</option>`).join('')}
            </select>
          </label>
        </div>
        <label class="field">Accent<input type="color" id="b-accent" value="${esc(S.cfg.accent)}"></label>
        <h3 style="margin-top:6px">Features</h3>
        ${S.catalog.toggleDefs.map(def => `
          <label class="check" title="${esc(def.desc)}">
            <input type="checkbox" data-toggle="${esc(def.key)}" ${S.cfg.toggles?.[def.key] ? 'checked' : ''}>
            ${esc(def.label)}
          </label>`).join('')}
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
          <div id="b-home" class="home-frame"></div>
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
    engine: el('b-engine').value,
    accent: el('b-accent').value,
    notes: el('b-notes').checked,
    bookmarks: el('b-bookmarks').checked,
    toggles: Object.fromEntries([...view.querySelectorAll('[data-toggle]')]
      .map(input => [input.dataset.toggle, input.checked])),
    sourceIds: [...view.querySelectorAll('[data-build-source]:checked')].map(input => input.dataset.buildSource),
  });

  const homeBox = el('b-home');
  const paintHome = () => {
    const template = templates.find(t => t.id === S.cfg.template) || templates[0];
    homeBox.innerHTML = renderHome(template);
    homeBox.onclick = event => homeClick(event, template, homeBox);
    homeBox.oninput = event => {
      const input = event.target.closest('[data-home-input]');
      if (input) homeFor(template)[input.dataset.homeInput] = input.value;
    };
    homeBox.dataset.theme = S.cfg.theme;
    homeBox.dataset.engine = S.cfg.engine;
  };

  function paint() {
    S.cfg = readForm();
    el('b-brand').textContent = S.cfg.name || 'Preview';
    el('b-brand').style.color = S.cfg.accent;
    paintHome();
    el('b-json').textContent = JSON.stringify(S.cfg, null, 2);
  }

  ['b-name', 'b-template', 'b-theme', 'b-engine', 'b-accent', 'b-notes', 'b-bookmarks']
    .forEach(id => { el(id).oninput = paint; el(id).onchange = paint; });
  view.querySelectorAll('[data-toggle]').forEach(input => { input.onchange = paint; });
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

export async function viewWasm(visible) {

  const executable = S.catalog.modules.filter(module => module.bytes);
  const addition = executable.find(module => module.id === 'add');

  view.innerHTML = `
    <div class="kicker">Factory</div>
    <h1>WASM lab</h1>
    <p class="lead"><span class="badge ok">Real</span> Run signed 32-bit WebAssembly operations in this browser. Results wrap at signed 32-bit boundaries.</p>

    <div class="split">
      <div class="panel">
        <h2>Call a module</h2>
        <label class="field">Operation <select id="w-module">
          ${executable.map(module => `<option value="${esc(module.id)}">${esc(module.name)}</option>`).join('')}
        </select></label>
        <label class="field">First integer<input id="w-x" type="number" value="20"></label>
        <label class="field">Second integer<input id="w-y" type="number" value="22"></label>
        <div class="toolbar"><button class="primary" id="w-run">Execute</button></div>
        <pre class="code" id="w-out">Ready.</pre>
        <div class="muted" style="margin-top:8px">WebAssembly available:
          <b>${typeof WebAssembly === 'object' ? 'yes' : 'no'}</b> · module validates:
          <b>${WebAssembly.validate(Uint8Array.from(addition.bytes)) ? 'yes' : 'no'}</b></div>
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
  showModuleReferences();
  const instances = new Map(await Promise.all(executable.map(async module => {
    const { instance } = await WebAssembly.instantiate(Uint8Array.from(module.bytes));
    return [module.id, instance];
  })));
  if (!visible()) return;

  el('w-run').onclick = () => {
    const x = el('w-x').valueAsNumber;
    const y = el('w-y').valueAsNumber;
    if (![x, y].every(v => Number.isInteger(v) && v >= -2147483648 && v <= 2147483647)) {
      return toast('Enter two signed 32-bit integers', 'err');
    }
    const module = executable.find(module => module.id === el('w-module').value);
    el('w-out').textContent = JSON.stringify({
      engine: 'WebAssembly', operation: module.export, result: instances.get(module.id).exports[module.export](x, y),
      moduleBytes: module.bytes.length,
    }, null, 2);
  };

  el('w-bench').onclick = () => {
    const n = Math.max(1000, Math.min(50_000_000, Number(el('w-n').value) || 0));
    let acc = 0;
    const t0 = performance.now();
    for (let i = 0; i < n; i++) acc = instances.get(addition.id).exports.add(acc, 1);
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

function showModuleReferences() {
  const section = document.createElement('section');
  section.className = 'panel source-panel';
  section.innerHTML = `<h2>Module references</h2>
    <p class="muted">These concepts describe planned modules and contain no executable bytes.</p>
    <div class="grid cols">${S.catalog.modules.filter(module => !module.bytes).map(module => `
      <article class="card"><small>Reference</small><h3>${esc(module.name)}</h3>
      <p>${esc(module.description)}</p></article>`).join('')}</div>`;
  view.append(section);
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

export async function viewStore(visible, refresh) {
  const rows = await api('components');
  if (!visible()) return;
  const installed = rows.filter(r => r.installed).length;
  view.innerHTML = `
    <div class="kicker">Factory</div>
    <h1>Components</h1>
    <p class="lead"><span class="badge warn">Recorded only</span> Select component concepts for the export bundle. Browasm stores the selection in SQLite.</p>
    <div class="toolbar"><span class="badge">${installed} of ${rows.length} selected</span></div>
    <div class="grid cols">
      ${rows.map(r => `
        <div class="card">
          <span class="meta">${esc(r.category)}</span>
          <h3>${esc(r.name)}</h3>
          <p>${esc(r.description)}</p>
          <div class="row">
            <span class="badge">${esc(r.runtime)}${r.version ? ' · ' + esc(r.version) : ''}</span>
            <span class="spacer" style="margin-left:auto"></span>
            ${r.installed
              ? `<button class="tiny danger" data-remove="${esc(r.id)}">Remove</button>`
              : `<button class="primary tiny" data-install="${esc(r.id)}">Select</button>`}
          </div>
        </div>`).join('')}
    </div>`;

  view.querySelectorAll('[data-install]').forEach(b => b.onclick = async () => {
    try { await api('components/' + b.dataset.install + '/install', send('POST', {})); toast('Component selected'); refresh(); }
    catch (error) { toast(error.message, 'err'); }
  });
  view.querySelectorAll('[data-remove]').forEach(b => b.onclick = async () => {
    try { await api('components/' + b.dataset.remove, { method: 'DELETE' }); toast('Removed'); refresh(); }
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

export async function viewExport(visible) {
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

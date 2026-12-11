import { S, el, view, esc, api, send, toast, confirmDialog, saveSettings } from './core.js';

/* ------------------------------------------------------------------ guide */

export async function viewGuide() {
  view.innerHTML = `
    <div class="kicker">Help</div>
    <h1>Run guide</h1>
    <p class="lead">Set up the local workspace, use its API, and understand the capabilities of each view.</p>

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
          <tr><td><b>Templates</b></td><td class="muted">105 concepts, 30 categories, search, compare, builder hand-off</td></tr>
          <tr><td><b>Builder studio</b></td><td class="muted">Config, live HTTPS preview, notes, bookmarks, SQLite</td></tr>
          <tr><td><b>WASM lab</b></td><td class="muted">Real module execution and a measured benchmark</td></tr>
          <tr><td><b>Components</b></td><td class="muted">40 component concepts with recorded selections</td></tr>
          <tr><td><b>Multi-VM control</b></td><td class="muted">Bundled local WASM execution and recorded lifecycle for other workloads</td></tr>
          <tr><td><b>Kubernetes</b></td><td class="muted">Deployment YAML generated from workloads</td></tr>
          <tr><td><b>Provenance</b></td><td class="muted">Hash-chained receipts for every write</td></tr>
          <tr><td><b>Chat workspace</b></td><td class="muted">Persisted conversations with optional hosted Z.ai or loopback Ollama inference</td></tr>
          <tr><td><b>Agent jobs and releases</b></td><td class="muted">Fixed local checks and checksummed release records</td></tr>
          <tr><td><b>Full-stack lab</b></td><td class="muted">Read-only API tester, whitelisted SQLite rows, and sanitized request logs</td></tr>
          <tr><td><b>Analytics, Team, and Settings</b></td><td class="muted">SQL summaries, local roster records, and persistent preferences</td></tr>
          <tr><td><b>WASM resources</b></td><td class="muted">50 external reference links</td></tr>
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
             ['GET, POST', '/api/chats/:id/messages', 'messages and configured responder'],
             ['GET, POST', '/api/presets', 'prompt presets'],
             ['DELETE', '/api/presets/:id', 'remove a preset'],
             ['GET, POST', '/api/workloads', 'workload registry'],
             ['PUT, DELETE', '/api/workloads/:id', 'update or remove'],
             ['POST', '/api/workloads/:id/:action', 'start, stop, restart'],
             ['GET', '/api/manifests', 'generated deployment YAML'],
             ['GET', '/api/components', 'component catalog with install state'],
             ['POST', '/api/components/:id/install', 'install'],
             ['DELETE', '/api/components/:id', 'remove'],
             ['GET', '/api/receipts', 'recent receipts and chain state'],
             ['GET', '/api/receipts/verify', 'recompute the chain'],
             ['GET', '/api/selftest', 'ten live assertions'],
             ['GET, PUT', '/api/settings', 'theme, accent, default model'],
             ['GET', '/api/releases', 'local release records'],
             ['POST', '/api/projects/:id/release', 'record bundle checksum'],
             ['DELETE', '/api/releases/:id', 'remove release record'],
             ['GET', '/api/resources', '50 external resource links'],
             ['GET', '/api/logs', 'recent sanitized request metadata'],
             ['GET', '/api/db/tables', 'readable SQLite tables'],
             ['GET', '/api/db/:table', 'bounded rows and allowed columns'],
             ['GET', '/api/analytics', 'SQL-derived summaries'],
             ['GET, POST', '/api/team', 'list and create roster records'],
             ['PUT, DELETE', '/api/team/:id', 'update or remove roster records'],
             ['GET', '/api/jobs', 'local check history'],
             ['POST', '/api/jobs/:kind/run', 'run a built-in check']]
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
          <tr><td>Local WASM workloads</td><td><span class="badge ok">real</span></td><td>Start, stop, and restart bundled arithmetic operations.</td></tr>
          <tr><td>Other workload lifecycle</td><td><span class="badge warn">simulated</span></td>
            <td>Status is stored and receipted; no process or container starts</td></tr>
          <tr><td>Component selection</td><td><span class="badge warn">recorded only</span></td>
            <td>SQLite records selections for exports. No extension runtime is provided.</td></tr>
          <tr><td>Agent jobs, analytics, history and inspection</td><td><span class="badge ok">real</span></td>
            <td>Built-in checks, SQL reports, local records, and bounded diagnostic reads.</td></tr>
          <tr><td>Release records</td><td><span class="badge ok">real · local record</span></td>
            <td>Saved project checksums and sizes. Hosting and deployments are absent.</td></tr>
          <tr><td>Opt-in hosted Z.ai chat</td><td><span class="badge ok">real when configured</span></td><td>The hosted provider receives recent turns and generates the reply.</td></tr>
          <tr><td>Opt-in Ollama chat</td><td><span class="badge ok">real when configured</span></td><td>Loopback service generates the reply.</td></tr>
          <tr><td>Default chat replies</td><td><span class="badge warn">stub</span></td>
            <td>Deterministic local text that says it is not model output</td></tr>
          <tr><td>WebLLM weights, WebGPU inference</td><td><span class="badge bad">absent</span></td>
            <td>Not bundled, no inference path in this build</td></tr>
          <tr><td>Browser engine, installers, VPN, wallets</td><td><span class="badge bad">absent</span></td>
            <td>Out of scope: this app designs configurations and records state</td></tr>
        </tbody>
      </table>
    </div>`;
}

export async function viewAnalytics(visible) {
  const data = await api('analytics');
  if (!visible()) return;
  const templates = new Map(S.catalog.templates.map(template => [template.id, template.name]));
  const chart = (title, rows, label = value => value) => {
    const max = Math.max(1, ...rows.map(row => row.count));
    return `<section class="panel"><h2>${esc(title)}</h2>
      ${rows.length ? `<ul class="sample-chart">${rows.map(row => `
        <li><span>${esc(label(row.label ?? 'Unknown'))}</span>
          <meter min="0" max="${max}" value="${row.count}" aria-label="${esc(label(row.label ?? 'Unknown'))}"></meter>
          <strong>${row.count}</strong></li>`).join('')}</ul>` : '<p class="muted">No data yet.</p>'}
    </section>`;
  };
  view.innerHTML = `<h1>Analytics</h1>
    <p class="lead"><span class="badge ok">Real</span> Results come from this workspace's SQLite records.</p>
    <div class="grid cols">
      ${chart('Projects by template', data.projectsByTemplate, id => templates.get(id) ?? id)}
      ${chart('Receipts by day', data.receiptsByDay)}
      ${chart('Workloads by status', data.workloadsByStatus)}
    </div>`;
}

export async function viewTeam(visible, refresh) {
  const members = await api('team');
  if (!visible()) return;
  const roles = role => ['owner', 'editor', 'viewer'].map(value =>
    `<option value="${value}"${value === role ? ' selected' : ''}>${value}</option>`).join('');
  view.innerHTML = `
    <h1>Team</h1>
    <p class="lead"><span class="badge ok">Real · local records</span> Keep a roster of collaborators. Invitations, accounts, and access control are absent.</p>
    <form class="panel" id="team-form">
      <label class="field">Email <input type="email" name="email" required maxlength="254"></label>
      <label class="field">Role <select name="role">${roles('viewer')}</select></label>
      <button class="primary" id="team-save">Add record</button>
      <button type="button" id="team-cancel" hidden>Cancel edit</button>
    </form>
    <section class="panel source-panel"><h2>Local roster</h2>
      ${members.map(member => `<article class="card wrap-content">
        <h3>${esc(member.email)}</h3><p class="muted">${esc(member.role)} · ${esc(member.status)}</p>
        <div class="toolbar"><button data-edit-member="${esc(member.id)}">Edit</button>
        <button class="danger" data-remove-member="${esc(member.id)}">Remove</button></div>
      </article>`).join('') || '<p>No team records yet.</p>'}
    </section>`;
  const form = el('team-form');
  const save = el('team-save');
  const cancel = el('team-cancel');
  let editing = null;
  form.onsubmit = async event => {
    event.preventDefault();
    save.disabled = true;
    const data = Object.fromEntries(new FormData(form));
    try {
      await api(editing ? 'team/' + editing : 'team', send(editing ? 'PUT' : 'POST', data));
      if (visible()) { toast('Team record saved'); await refresh(); }
    } catch (error) { if (visible()) toast(error.message, 'err'); }
    finally { save.disabled = false; }
  };
  cancel.onclick = () => { editing = null; form.reset(); save.textContent = 'Add record'; cancel.hidden = true; };
  for (const button of view.querySelectorAll('[data-edit-member]')) button.onclick = () => {
    const member = members.find(row => row.id === button.dataset.editMember);
    editing = member.id;
    form.elements.email.value = member.email;
    form.elements.role.value = member.role;
    save.textContent = 'Save changes';
    cancel.hidden = false;
    form.elements.email.focus();
  };
  for (const button of view.querySelectorAll('[data-remove-member]')) button.onclick = async () => {
    if (!(await confirmDialog('Remove this team record?')) || !visible()) return;
    try {
      await api('team/' + button.dataset.removeMember, { method:'DELETE' });
      if (visible()) await refresh();
    } catch (error) { if (visible()) toast(error.message, 'err'); }
  };
}

export async function viewSettings(visible) {
  const settings = await api('settings');
  if (!visible()) return;
  view.innerHTML = `
    <h1>Settings</h1><p class="lead"><span class="badge ok">Real</span> Workspace preferences persist in SQLite.</p>
    <form class="panel" id="settings-form">
      <label class="field">Theme <select name="theme">
        ${['dark', 'light'].map(theme => `<option value="${theme}"${theme === settings.theme ? ' selected' : ''}>${theme}</option>`).join('')}
      </select></label>
      <label class="field">Accent <input name="accent" type="color" value="${esc(settings.accent)}"></label>
      <label class="field">Default model reference <select name="loadedModel">
        <option value="">Use the first model reference</option>
        ${S.catalog.models.map(model => `<option value="${esc(model.id)}"${model.id === settings.loadedModel ? ' selected' : ''}>${esc(model.name)}</option>`).join('')}
      </select></label>
      <button class="primary">Save settings</button>
    </form>`;
  el('settings-form').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    data.loadedModel ||= null;
    if (await saveSettings(data) && visible()) toast('Settings saved');
  };
}

export async function viewStackLab(visible) {
  const tables = await api('db/tables');
  if (!visible()) return;
  const endpoints = ['health', 'stats', 'projects', 'workloads', 'analytics', 'resources', 'selftest'];
  view.innerHTML = `
    <h1>Full-stack lab</h1>
    <p class="lead"><span class="badge ok">Real</span> Inspect Browasm's read-only API, selected SQLite rows, and recent request metadata.</p>
    <div class="grid cols">
      <section class="panel"><h2>API tester</h2>
        <label class="field">Endpoint <select id="stack-endpoint">${endpoints.map(endpoint => `<option value="${endpoint}">GET /api/${endpoint}</option>`).join('')}</select></label>
        <button class="primary" id="stack-request">Send request</button>
        <pre class="code tall" id="stack-response" aria-live="polite">Choose an endpoint.</pre>
      </section>
      <section class="panel"><h2>Database viewer</h2>
        <label class="field">Table <select id="stack-table">${tables.map(table => `<option>${esc(table)}</option>`).join('')}</select></label>
        <button id="stack-open">Read rows</button>
        <pre class="code tall" id="stack-rows" aria-live="polite">Select a table.</pre>
      </section>
      <section class="panel"><h2>Recent requests</h2>
        <button id="stack-log">Refresh requests</button>
        <pre class="code tall" id="stack-requests" aria-live="polite">Load recent requests to inspect them.</pre>
      </section>
    </div>`;
  for (const [buttonId, outputId, path] of [
    ['stack-request', 'stack-response', () => el('stack-endpoint').value],
    ['stack-open', 'stack-rows', () => 'db/' + encodeURIComponent(el('stack-table').value)],
    ['stack-log', 'stack-requests', () => 'logs'],
  ]) {
    const button = el(buttonId);
    const output = el(outputId);
    button.onclick = async () => {
      button.disabled = true;
      output.textContent = 'Loading…';
      try { output.textContent = JSON.stringify(await api(path()), null, 2); }
      catch (error) { output.textContent = error.message; }
      finally { button.disabled = false; }
    };
  }
}

export async function viewResources(visible) {
  const { source, entries, sections } = await api('resources');
  if (!visible()) return;
  view.innerHTML = `
    <h1>WASM resources</h1>
    <p class="lead">${entries.length} external links in ${sections.length} sections, selected from
      <a href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">${esc(source.name)}</a> (${esc(source.license)}).</p>
    <label class="field">Filter resources <input type="search" id="resource-search" placeholder="Name or section"></label>
    <div class="grid cols" id="resource-cards"></div>`;
  const search = el('resource-search');
  const cards = el('resource-cards');
  const render = () => {
    const term = search.value.trim().toLowerCase();
    cards.innerHTML = sections.map(section => {
      const matches = entries.filter(entry => entry.section === section && (entry.title + ' ' + section).toLowerCase().includes(term));
      if (!matches.length) return '';
      return `<section class="panel wrap-content"><h2>${esc(section)}</h2><ul>${matches.map(entry =>
        `<li><a href="${esc(entry.url)}" target="_blank" rel="noopener noreferrer">${esc(entry.title)}</a></li>`).join('')}</ul></section>`;
    }).join('') || '<p>No matching resources.</p>';
  };
  search.oninput = render;
  render();
}

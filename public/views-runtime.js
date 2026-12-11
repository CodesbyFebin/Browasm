import { S, el, view, esc, api, send, toast, confirmDialog, fmtBytes, fmtTime, shortId, download } from './core.js';

/* ------------------------------------------------------------------ workloads */

export async function viewWorkloads(visible, refresh) {
  const rows = await api('workloads');
  if (!visible()) return;
  view.innerHTML = `
    <div class="kicker">Runtime</div>
    <h1>Multi-VM control</h1>
    <p class="lead">Start, stop, or restart a bundled WASM module in the local server. Other workloads record lifecycle state for planning.</p>
    <div class="split wide">
      <div class="panel flush">
        <div class="panel-head"><h2>Workloads</h2><span class="spacer"></span>
          <button class="tiny" id="wl-refresh">Refresh results</button></div>
        ${rows.length ? `<table>
          <thead><tr><th>Name</th><th>Runtime</th><th>Resources</th><th>Status</th><th class="num">Actions</th></tr></thead>
          <tbody>${rows.map(w => `
            <tr>
              <td><b>${esc(w.name)}</b><br><span class="muted mono">${esc(shortId(w.id))}</span></td>
              <td class="mono">${esc(w.runtime)}<br>${w.execution?.mode === 'local-wasm'
                ? `<span class="badge ok">Local WASM</span><br>${esc(w.execution.module)}
                   ${w.execution.sample ? `<br><small>Runs: ${esc(w.execution.sample.executions)} · Result: ${esc(w.execution.sample.result)}</small>` : ''}`
                : '<span class="badge warn">Recorded only</span>'}</td>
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
        <label class="field">Local WASM module
          <select id="wl-module"><option value="">Record lifecycle only</option>
            ${S.catalog.modules.filter(module => module.bytes).map(module => `<option value="${esc(module.id)}">${esc(module.name)}</option>`).join('')}
          </select>
        </label>
        <label class="field">Manifest command<input id="wl-cmd" placeholder="optional"></label>
        <button class="primary" id="wl-add">Create workload</button>
        <p class="muted">Local WASM runs one operation at a time on the Browasm server. CPU, memory, replicas, and commands are manifest settings.</p>
      </div>
    </div>`;

  el('wl-refresh').onclick = refresh;
  el('wl-runtime').onchange = () => {
    const module = el('wl-module');
    module.disabled = el('wl-runtime').value !== 'wasm';
    if (module.disabled) module.value = '';
  };
  el('wl-add').onclick = async () => {
    try {
      await api('workloads', send('POST', {
        name: el('wl-name').value, runtime: el('wl-runtime').value,
        cpu: el('wl-cpu').value, memory: el('wl-mem').value,
        replicas: Number(el('wl-rep').value), command: el('wl-cmd').value, module: el('wl-module').value || null,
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

export async function viewK8s(visible, refresh) {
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

export async function viewReceipts(visible, refresh) {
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

export async function viewSelftest(visible) {
  view.innerHTML = `
    <div class="kicker">Runtime</div>
    <h1>Tests &amp; CI</h1>
    <p class="lead">Ten assertions executed by the running server against its own database, catalog and receipt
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

export async function viewAgents(visible, refresh) {
  const jobs = await api('jobs');
  if (!visible()) return;
  view.innerHTML = `
    <h1>Agent jobs</h1>
    <p class="lead"><span class="badge ok">Real</span> Run a built-in local check and keep its result. These jobs run Browasm functions with fixed inputs.</p>
    <section class="panel">
      <div class="toolbar">
        <label class="field">Check <select id="job-kind">
          <option value="selftest">Run self-tests</option>
          <option value="receipts">Verify receipt chain</option>
          <option value="catalog">Check template links</option>
        </select></label>
        <button class="primary" id="job-run">Run check</button>
      </div>
      <div id="job-status" role="status"></div>
    </section>
    <section class="panel source-panel"><h2>Job history</h2>
      ${jobs.map(job => `<article class="card"><h3>${esc(job.label)}</h3><p>${esc(job.log)}</p>
        <p class="muted">${esc(job.status)} · ${esc(fmtTime(job.finished))}</p></article>`).join('') || '<p>No checks have run yet.</p>'}
    </section>`;
  const run = el('job-run');
  run.onclick = async () => {
    run.disabled = true;
    el('job-status').textContent = 'Running…';
    try {
      const job = await api('jobs/' + el('job-kind').value + '/run', send('POST', {}));
      if (visible()) { toast(job.log, job.status === 'failed' ? 'err' : 'ok'); await refresh(); }
    } catch (error) {
      if (visible()) el('job-status').textContent = error.message;
    } finally {
      run.disabled = false;
    }
  };
}

export async function viewReleases(visible, refresh) {
  const [projects, releases] = await Promise.all([api('projects'), api('releases')]);
  if (!visible()) return;
  view.innerHTML = `
    <h1>Releases</h1>
    <p class="lead"><span class="badge ok">Real · local record</span> Record a project's export hash, size, and date. Hosting and deployment are absent.</p>
    <section class="panel">
      <div class="toolbar">
        <label class="field">Project <select id="release-project">
          ${projects.map(project => `<option value="${esc(project.id)}">${esc(project.config?.name || 'Unnamed project')}</option>`).join('') || '<option value="">No saved projects</option>'}
        </select></label>
        <button class="primary" id="release-record" ${projects.length ? '' : 'disabled'}>Record release</button>
      </div>
    </section>
    <section class="panel source-panel"><h2>Recorded releases</h2>
      ${releases.map(row => `<article class="card wrap-content">
        <h3>${esc(row.name)}</h3><p class="mono">${esc(row.sha256)}</p>
        <p class="muted">${esc(fmtBytes(Number(row.bytes)))} · ${esc(fmtTime(row.created))}</p>
        <button class="danger tiny" data-release-delete="${esc(row.id)}">Remove record</button>
      </article>`).join('') || '<p>No releases recorded.</p>'}
    </section>`;
  el('release-record').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await api('projects/' + el('release-project').value + '/release', send('POST', {}));
      if (visible()) { toast('Release recorded'); await refresh(); }
    } catch (error) { if (visible()) toast(error.message, 'err'); }
    finally { button.disabled = false; }
  };
  for (const button of view.querySelectorAll('[data-release-delete]')) button.onclick = async () => {
    if (!(await confirmDialog('Remove this release record?')) || !visible()) return;
    try {
      await api('releases/' + button.dataset.releaseDelete, { method:'DELETE' });
      if (visible()) await refresh();
    } catch (error) { if (visible()) toast(error.message, 'err'); }
  };
}

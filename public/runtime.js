import { call, escapeHTML } from './ui.js';

export const runtimeKinds = {wasm:'Browser WASM', webllm:'WebLLM', ollama:'Ollama'};
export const runtimeTargets = {local:'Local', kubernetes:'Kubernetes'};
export const defaultRuntime = {kind:'wasm', target:'local', cpu:1, memory:512, replicas:1};

const bytes = Uint8Array.from([
  0,97,115,109,1,0,0,0,1,7,1,96,2,127,127,1,127,3,3,2,0,0,
  7,18,2,3,97,100,100,0,0,8,109,117,108,116,105,112,108,121,0,1,
  10,17,2,7,0,32,0,32,1,106,11,7,0,32,0,32,1,108,11
]);

export function showLab(view, notify) {
  view.innerHTML = `
    <h1>WASM runtime lab</h1>
    <p class="lead">Execute compiled WebAssembly addition or multiplication. Results wrap at signed 32-bit boundaries.</p>
    <section class="panel">
      <form class="toolbar" id="wasm-form">
        <label>First integer <input name="x" type="number" required min="-2147483648" max="2147483647" value="20"></label>
        <label>Second integer <input name="y" type="number" required min="-2147483648" max="2147483647" value="22"></label>
        <label>Operation <select name="operation"><option value="add">Addition</option><option value="multiply">Multiplication</option></select></label>
        <button class="primary">Execute WASM</button>
      </form>
      <pre class="code" id="output" aria-live="polite">Ready.</pre>
    </section>`;
  const form = view.querySelector('#wasm-form');
  const output = view.querySelector('#output');
  form.onsubmit = async event => {
    event.preventDefault();
    const {x, y, operation} = form.elements;
    const operands = [x.valueAsNumber, y.valueAsNumber];
    const name = operation.value;
    if (!operands.every(number => Number.isInteger(number) && number >= -2147483648 && number <= 2147483647)) {
      return notify('Enter two signed 32-bit integers');
    }
    try {
      const start = performance.now();
      const {instance} = await WebAssembly.instantiate(bytes);
      const instantiateMs = Number((performance.now() - start).toFixed(3));
      output.textContent = JSON.stringify({engine:'WebAssembly', operation:name, result:instance.exports[name](...operands), moduleBytes:bytes.length, instantiateMs}, null, 2);
    } catch (error) {
      if (form.isConnected) notify(error.message);
    }
  };
}

export function showRuntime(view, {notify, navigate, openProject}) {
  view.innerHTML = `
    <h1>Runtime control</h1>
    <p class="lead">Inspect this browser, reopen saved workload plans, and verify Browasm exports.</p>
    <div class="workspace-grid">
      <section class="panel">
        <h2>Runtime status</h2>
        <dl class="detail-list">
          <dt>Browser WebAssembly</dt><dd>${typeof WebAssembly === 'object' ? 'Available' : 'Unavailable'}</dd>
          <dt>Browser WebGPU API</dt><dd>${navigator.gpu ? 'Detected' : 'Unavailable'}</dd>
          <dt>SQLite API</dt><dd id="runtime-health" aria-live="polite">Checking…</dd>
        </dl>
        <button id="runtime-lab">Open WASM lab</button>
      </section>
      <section class="panel">
        <h2>Export verification</h2>
        <p>Compare an exported project’s contents with its SHA-256 checksum.</p>
        <label>Saved project export <input id="receipt" type="file" accept=".json,application/json"></label>
        <output id="receipt-result" aria-live="polite"></output>
      </section>
    </div>
    <section class="panel section-gap">
      <h2>Saved workload plans</h2>
      <p>Plans describe a target and resource requirements. Browasm stores them in project exports for use in your own environment.</p>
      <button id="runtime-builder">Open Builder Studio</button>
      <div id="workloads" class="grid"><p>Loading plans…</p></div>
    </section>`;
  const health = view.querySelector('#runtime-health');
  const workloads = view.querySelector('#workloads');
  const receipt = view.querySelector('#receipt');
  const result = view.querySelector('#receipt-result');
  view.querySelector('#runtime-lab').onclick = () => navigate('lab');
  view.querySelector('#runtime-builder').onclick = () => navigate('builder');

  call('health').then(() => {health.textContent = 'Available'}).catch(() => {health.textContent = 'Unavailable'});
  call('projects').then(rows => {
    const planned = rows.filter(row => row.config.runtime);
    workloads.innerHTML = planned.map(row => {
      const {kind, target, cpu, memory, replicas} = row.config.runtime;
      return `<section class="card"><small>${escapeHTML(runtimeKinds[kind])} · ${escapeHTML(runtimeTargets[target])}</small>
        <h3>${escapeHTML(row.config.name)}</h3><p>${cpu} CPU · ${memory} MiB · ${replicas} replica(s)</p>
        <button data-plan="${escapeHTML(row.id)}">Edit plan</button></section>`;
    }).join('') || '<p>No saved runtime plans yet.</p>';
    workloads.onclick = event => {
      const id = event.target.closest('[data-plan]')?.dataset.plan;
      const row = planned.find(item => item.id === id);
      if (row) openProject(row);
    };
  }).catch(error => {workloads.textContent = error.message});

  receipt.onchange = async () => {
    const file = receipt.files[0];
    result.textContent = '';
    if (!file) return;
    try {
      const {sha256, ...content} = JSON.parse(await file.text());
      if (content.format !== 'browasm/project-v2' || !/^[0-9a-f]{64}$/.test(sha256)) throw new Error('Invalid Browasm export');
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(content)));
      const digest = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
      if (receipt.files[0] === file) result.textContent = digest === sha256 ? 'Checksum matches' : 'Checksum mismatch';
    } catch (error) {
      if (receipt.files[0] === file) {
        result.textContent = 'Could not verify this file';
        if (receipt.isConnected) notify(error.message);
      }
    }
  };
}

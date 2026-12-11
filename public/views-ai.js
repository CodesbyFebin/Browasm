import { S, el, view, esc, api, send, toast, textDialog, confirmDialog, saveSettings, navigate } from './core.js';

/* ------------------------------------------------------------------ chat */

export async function viewChat(visible, refresh) {
  const chats = await api('chats');
  if (!visible()) return;
  if (S.chatId && !chats.some(c => c.id === S.chatId)) S.chatId = null;
  if (!S.chatId && chats.length) S.chatId = chats[0].id;
  const active = chats.find(c => c.id === S.chatId) || null;
  const models = S.catalog.models;
  const mode = S.inference?.mode || 'stub';
  const live = mode === 'ollama' || mode === 'zai';
  const backendLabel = mode === 'zai'
    ? `z-ai (hosted GLM${S.inference.model ? ' · ' + esc(S.inference.model) : ' · CLI default model'})`
    : mode === 'ollama' ? `Ollama · ${esc(S.inference.model)}` : null;

  view.innerHTML = `
    <div class="kicker">AI workspace</div>
    <h1>Chat workspace</h1>
    <p class="lead">${mode === 'zai'
      ? `<span class="badge ok">z-ai live</span> Sends turns to the hosted model through the z-ai SDK
         (${S.inference.model ? 'model <strong>' + esc(S.inference.model) + '</strong>' : 'CLI default model'}).`
      : mode === 'ollama'
        ? `<span class="badge ok">Ollama configured</span> Sends turns to the loopback model <strong>${esc(S.inference.model)}</strong>.`
        : '<span class="badge warn">Stub</span> Replies are labeled deterministic examples.'}
      Conversations persist in SQLite.</p>

    <div class="chat-shell">
      <div class="stack" style="gap:8px">
        <button class="primary" id="c-new">New conversation</button>
        <div class="chat-list" id="c-list">
          ${chats.length ? chats.map(c => `
            <button data-chat="${esc(c.id)}" class="${c.id === S.chatId ? 'active' : ''}">
              <b>${esc(c.title)}</b><br><span class="muted mono">${esc(live ? (S.inference.model || mode) : c.model)}</span>
            </button>`).join('') : '<p class="muted" style="padding:8px">No conversations yet.</p>'}
        </div>
      </div>

      <div class="chat-main">
        <div class="panel-head">
          <h2>${esc(active ? active.title : 'No conversation')}</h2>
          <span class="spacer"></span>
          ${active ? `${live ? '' : `<select id="c-model" style="width:auto" aria-label="Model reference">
            ${models.map(m => `<option value="${esc(m.id)}" ${m.id === active.model ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
          </select>`}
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
        <span class="who">${m.role === 'user' ? 'You'
          : m.provider === 'zai' ? 'z-ai · ' + esc(m.model || 'CLI default')
          : m.provider === 'ollama' ? 'Ollama · ' + esc(m.model)
          : 'Stub responder'}</span>${esc(m.content)}</div>`).join('')
    : '<div class="empty">No messages yet. Say something.</div>';
  el('c-messages').scrollTop = el('c-messages').scrollHeight;

  el('c-send').onclick = async () => {
    const content = el('c-input').value.trim();
    if (!content) return;
    el('c-send').disabled = true;
    try {
      await api('chats/' + active.id + '/messages', { ...send('POST', { content }), signal: AbortSignal.timeout(65_000) });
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

  if (el('c-model')) el('c-model').onchange = async e => {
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

export async function viewModels(visible, refresh) {
  const settings = await api('settings');
  if (!visible()) return;
  const models = S.catalog.models;
  view.innerHTML = `
    <div class="kicker">AI workspace</div>
    <h1>Model library</h1>
    <p class="lead">Models WebLLM can run in a browser through WebGPU. None of the weights ship with this
    repository; selecting a model records the choice and is used as the default for new conversations.</p>
    <div class="note"><b>WebGPU inference is absent.</b> These are references and no weights ship with Browasm.
      ${mode === 'zai' ? 'Chat is served by the hosted z-ai model through the SDK.'
        : mode === 'ollama' ? 'Chat uses the separately configured Ollama model.'
        : 'With no backend configured, chat uses a labeled stub.'}</div>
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

export async function viewPromptLab(visible, refresh) {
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
      await api('chats/' + chatRow.id + '/messages', { ...send('POST', { content: text }), signal: AbortSignal.timeout(65_000) });
      if (!visible()) return;
      S.chatId = chatRow.id;
      toast('Sent to chat');
      navigate('chat');
    } catch (error) { toast(error.message, 'err'); }
  };
}

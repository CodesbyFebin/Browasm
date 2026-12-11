import { call, download, escapeHTML, payload } from './ui.js';

export function showChat(view, catalog, notify) {
  view.innerHTML = `
    <h1>WebLLM studio</h1>
    <p class="lead">Try prompt templates and save conversations locally. Demo replies are curated examples. Model selections are for reference.</p>
    <div class="workspace-grid">
      <section class="panel">
        <h2>Conversation</h2>
        <div class="toolbar">
          <button id="new-chat">New chat</button>
          <button id="export-chat" disabled>Export chat</button>
          <button id="delete-chat" disabled>Delete chat</button>
        </div>
        <label class="section-gap">Saved chats <select id="chat-history"><option value="">New chat</option></select></label>
        <div id="chat-messages" class="conversation" aria-live="polite"><p>No messages yet.</p></div>
        <form id="chat-form">
          <label>Model reference <select name="model">${catalog.models.map(model =>
            `<option value="${escapeHTML(model.id)}">${escapeHTML(model.name)} · ${escapeHTML(model.params)}</option>`).join('')}</select></label>
          <label>Prompt <textarea name="prompt" required maxlength="2000"></textarea></label>
          <button class="primary">Send prompt</button>
          <span id="chat-status" role="status"></span>
        </form>
      </section>
      <section class="panel">
        <h2>Prompt library</h2>
        <label>Template <select id="prompt-template"><option value="">Choose a template</option>${catalog.prompts.map(template =>
          `<option value="${escapeHTML(template.id)}">${escapeHTML(template.category)} · ${escapeHTML(template.name)}</option>`).join('')}</select></label>
        <p id="prompt-system"></p>
        <button id="use-template" disabled>Use template</button>
      </section>
    </div>`;

  const form = view.querySelector('#chat-form');
  const {model, prompt} = form.elements;
  const history = view.querySelector('#chat-history');
  const transcript = view.querySelector('#chat-messages');
  const newButton = view.querySelector('#new-chat');
  const exportButton = view.querySelector('#export-chat');
  const deleteButton = view.querySelector('#delete-chat');
  const sendButton = form.querySelector('button');
  const status = view.querySelector('#chat-status');
  const templateSelect = view.querySelector('#prompt-template');
  const templateDescription = view.querySelector('#prompt-system');
  const useTemplate = view.querySelector('#use-template');
  let current = null;
  let chosenTemplate;
  let busy = false;

  function render(next = null) {
    current = next;
    history.value = next?.id ?? '';
    model.value = next?.model ?? catalog.models[0].id;
    prompt.value = '';
    chosenTemplate = undefined;
    transcript.innerHTML = next?.messages.map(message =>
      `<div class="message"><strong>${message.role === 'user' ? 'You' : 'Demo response'}</strong><p>${escapeHTML(message.content)}</p></div>`
    ).join('') || '<p>No messages yet.</p>';
    transcript.scrollTop = transcript.scrollHeight;
    controls();
  }

  function controls() {
    history.disabled = busy;
    newButton.disabled = busy;
    model.disabled = busy || !!current;
    prompt.disabled = busy;
    sendButton.disabled = busy;
    useTemplate.disabled = busy || !templateSelect.value;
    exportButton.disabled = busy || !current;
    deleteButton.disabled = busy || !current;
  }

  async function refreshHistory() {
    const rows = await call('chats');
    history.replaceChildren(new Option('New chat', ''), ...rows.map(row => new Option(row.title, row.id)));
    history.value = current?.id ?? '';
  }

  async function run(action) {
    if (busy) return;
    busy = true;
    controls();
    status.textContent = 'Working…';
    try {
      await action();
    } catch (error) {
      if (form.isConnected) notify(error.message);
    } finally {
      busy = false;
      status.textContent = '';
      controls();
    }
  }

  history.onchange = () => {
    const id = history.value;
    void run(async () => {
      try {
        render(id ? await call('chats/' + id) : null);
      } finally {
        history.value = current?.id ?? '';
      }
    });
  };
  newButton.onclick = () => render();
  exportButton.onclick = () => download('browasm-chat-' + current.id + '.json', current);
  deleteButton.onclick = () => {
    if (!confirm('Delete this chat?')) return;
    void run(async () => {
      await call('chats/' + current.id, {method:'DELETE'});
      render();
      await refreshHistory();
    });
  };
  form.onsubmit = event => {
    event.preventDefault();
    void run(async () => {
      const body = {prompt:prompt.value, template:chosenTemplate};
      if (!current) body.model = model.value;
      const next = await call(current ? 'chats/' + current.id : 'chats', payload('POST', body));
      render(next);
      await refreshHistory();
      if (form.isConnected) prompt.focus();
    });
  };
  templateSelect.onchange = () => {
    const template = catalog.prompts.find(item => item.id === templateSelect.value);
    templateDescription.textContent = template?.system ?? '';
    controls();
  };
  useTemplate.onclick = () => {
    const template = catalog.prompts.find(item => item.id === templateSelect.value);
    if (!template) return;
    prompt.value = template.prompt;
    chosenTemplate = template.id;
    prompt.focus();
  };

  void run(refreshHistory);
}

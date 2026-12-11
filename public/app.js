import { call, download, escapeHTML, payload } from './ui.js';
import { defaultRuntime, runtimeKinds, runtimeTargets, showLab, showRuntime } from './runtime.js';
import { showChat } from './chat.js';

const view = document.getElementById('view');
const toast = document.getElementById('toast');
const navigation = document.querySelector('aside');
let toastTimer;
let catalog;
let editor = {id:null, config:{name:'My Browasm Browser', template:'nova', theme:'dark', accent:'#72e6c4', notes:true, bookmarks:true}};

function notify(message) {
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3000);
}

function openProject(row) {
  editor = {id:row.id, config:row.config};
  navigate('builder');
}

function navigate(section) {
  for (const button of navigation.querySelectorAll('button')) {
    const active = button.dataset.view === section;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  const screens = {
    catalog:() => library(false),
    flagship:() => library(true),
    components,
    builder:studio,
    projects,
    runtime:() => showRuntime(view, {notify, navigate, openProject}),
    lab:() => showLab(view, notify),
    chat:() => showChat(view, catalog, notify)
  };
  screens[section]();
}

function library(flagship) {
  const templates = catalog.templates;
  const source = flagship ? catalog.flagships.map(flag => templates.find(template => template.id === flag.template)) : templates;
  const categories = [...new Set(source.map(template => template.category))].sort();
  view.innerHTML = `
    <h1>${flagship ? 'Premium flagship collection' : 'Browser template library'}</h1>
    <p class="lead">${source.length} browser concepts across ${categories.length} categories. Choose a template to customize and save a project.</p>
    <div class="toolbar">
      <label>Search templates <input id="search" type="search"></label>
      <label>Category <select id="category"><option value="">All categories</option>${categories.map(category => `<option>${escapeHTML(category)}</option>`).join('')}</select></label>
      <span class="template-count" id="count" role="status"></span>
    </div>
    <div id="cards" class="grid"></div>`;
  const search = view.querySelector('#search');
  const category = view.querySelector('#category');
  const count = view.querySelector('#count');
  const cards = view.querySelector('#cards');
  function draw() {
    const query = search.value.trim().toLowerCase();
    const filtered = source.filter(template => (!category.value || template.category === category.value) &&
      [template.name, template.category, template.tagline, ...(template.features ?? [])].join(' ').toLowerCase().includes(query));
    count.textContent = filtered.length + ' shown';
    cards.innerHTML = filtered.map(template => `
      <section class="card">
        <small>${escapeHTML(template.category)}</small>
        <h2>${escapeHTML(template.name)}</h2>
        <p>${escapeHTML(template.tagline)}</p>
        ${template.summary ? `<details><summary>Concept details</summary><p>${escapeHTML(template.summary)}</p>
          <ul>${template.features.map(feature => `<li>${escapeHTML(feature)}</li>`).join('')}</ul>
          <p class="muted">Suggested layout: ${escapeHTML(template.layout)}</p></details>` : ''}
        <button class="primary" data-pick="${escapeHTML(template.id)}">Customize</button>
      </section>`).join('') || '<p>No matching templates.</p>';
  }
  search.oninput = category.onchange = draw;
  cards.onclick = event => {
    const id = event.target.closest('[data-pick]')?.dataset.pick;
    const template = source.find(item => item.id === id);
    if (!template) return;
    editor = {id:null, config:{...editor.config, name:template.name, template:id, accent:template.accent, layout:template.layout}};
    navigate('builder');
  };
  draw();
}

function components() {
  const categories = [...new Set(catalog.components.map(item => item.category))].sort();
  view.innerHTML = `
    <h1>Component catalog</h1>
    <p class="lead">Explore engine, theme, and extension concepts from the Factory prototype. Descriptions show proposed capabilities.</p>
    <div class="toolbar">
      <label>Search components <input id="component-search" type="search"></label>
      <label>Category <select id="component-category"><option value="">All categories</option>${categories.map(category => `<option>${escapeHTML(category)}</option>`).join('')}</select></label>
    </div>
    <div class="grid" id="component-cards"></div>`;
  const search = view.querySelector('#component-search');
  const category = view.querySelector('#component-category');
  const cards = view.querySelector('#component-cards');
  function draw() {
    const query = search.value.trim().toLowerCase();
    cards.innerHTML = catalog.components
      .filter(item => (!category.value || item.category === category.value) && (item.name + ' ' + item.summary).toLowerCase().includes(query))
      .map(item => `<section class="card"><small>${escapeHTML(item.category)}</small><h2>${escapeHTML(item.name)}</h2><p>${escapeHTML(item.summary)}</p></section>`)
      .join('') || '<p>No matching components.</p>';
  }
  search.oninput = category.onchange = draw;
  draw();
}

function safeURL(value) {
  let url;
  try {url = new URL(value)} catch {throw new Error('Enter an HTTPS URL without credentials')}
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Enter an HTTPS URL without credentials');
  return url.href;
}

function studio() {
  const draft = editor;
  const kinds = Object.entries(runtimeKinds).map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
  const targets = Object.entries(runtimeTargets).map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
  view.innerHTML = `
    <h1>Builder studio</h1>
    <p class="lead">Customize a project, preview an HTTPS page, and save a workload plan for export.</p>
    <div class="studio">
      <form class="panel" id="build-form">
        <h2>Browser configuration</h2>
        <label>Name <input name="name" maxlength="100" required></label>
        <label>Template <select name="template">${catalog.templates.map(template =>
          `<option value="${escapeHTML(template.id)}">${escapeHTML(template.name)}</option>`).join('')}</select></label>
        <label>Theme <select name="theme"><option value="dark">Dark</option><option value="light">Light</option></select></label>
        <label>Accent <input name="accent" type="color"></label>
        <label>Preview layout <select name="layout"><option value="">Default</option><option>Vertical</option><option>Tabs Top</option><option>Floating</option></select></label>
        <label><input name="notes" type="checkbox"> Project notes</label>
        <label><input name="bookmarks" type="checkbox"> Bookmarks</label>
        <label><input name="plan" type="checkbox"> Include a runtime plan</label>
        <fieldset id="runtime-fields">
          <legend>Workload plan</legend>
          <label>Runtime <select name="kind">${kinds}</select></label>
          <label>Target <select name="target">${targets}</select></label>
          <div class="resource-fields">
            <label>CPU cores <input name="cpu" type="number" required min="1" max="64"></label>
            <label>Memory (MiB) <input name="memory" type="number" required min="64" max="65536"></label>
            <label>Replicas <input name="replicas" type="number" required min="1" max="100"></label>
          </div>
        </fieldset>
        <div class="workspace-tools">
          <button class="primary" id="save">Save build</button>
          <button type="submit" id="duplicate">Save as new</button>
        </div>
        <h3>Current configuration</h3><pre class="code" id="config"></pre>
      </form>
      <section class="panel preview">
        <div id="preview-shell">
          <h2 id="brand">Browser preview</h2>
          <div class="toolbar">
            <label>HTTPS address <input id="url" type="url" placeholder="https://example.org"></label>
            <button id="preview">Preview</button><button id="open">Open tab</button>
          </div>
          <p class="muted">Some websites block iframe previews. Use Open tab for those sites.</p>
          <iframe title="Sandboxed page preview" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"></iframe>
        </div>
        <section id="notes-panel">
          <h3>Notes</h3>
          <textarea id="memo" maxlength="16000" aria-label="Project notes"></textarea>
          <button id="saveNotes">Save notes</button>
        </section>
        <section id="marks-panel">
          <h3>Bookmarks</h3>
          <button id="addMark">Save URL</button>
          <div id="marks"></div>
        </section>
      </section>
    </div>`;

  const select = id => view.querySelector('#' + id);
  const form = select('build-form');
  const fields = form.elements;
  const saveButton = select('save');
  const duplicateButton = select('duplicate');
  const name = select('brand');
  const preview = select('preview-shell');
  const configuration = select('config');
  const memo = select('memo');
  const saveNotes = select('saveNotes');
  const marks = select('marks');
  const addMark = select('addMark');
  const notesPanel = select('notes-panel');
  const marksPanel = select('marks-panel');
  const runtimeFields = select('runtime-fields');
  const url = select('url');
  const frame = view.querySelector('iframe');

  const active = () => form.isConnected && editor === draft;
  const alertCurrent = message => {if (active()) notify(message)};
  const projectPath = id => 'projects/' + id;
  let bookmarkRequest = 0;

  for (const key of ['name', 'template', 'theme', 'accent']) fields.namedItem(key).value = draft.config[key];
  fields.layout.value = draft.config.layout ?? '';
  fields.notes.checked = draft.config.notes;
  fields.bookmarks.checked = draft.config.bookmarks;
  fields.plan.checked = !!draft.config.runtime;
  for (const [key, value] of Object.entries(draft.config.runtime ?? defaultRuntime)) fields.namedItem(key).value = value;

  function readConfig() {
    const config = {
      name:fields.namedItem('name').value, template:fields.template.value, theme:fields.theme.value,
      accent:fields.accent.value, notes:fields.notes.checked, bookmarks:fields.bookmarks.checked
    };
    if (fields.layout.value) config.layout = fields.layout.value;
    if (fields.plan.checked) {
      config.runtime = {kind:fields.kind.value, target:fields.target.value, cpu:fields.cpu.valueAsNumber,
        memory:fields.memory.valueAsNumber, replicas:fields.replicas.valueAsNumber};
    }
    return config;
  }

  function update() {
    draft.config = readConfig();
    name.textContent = draft.config.name || 'Browser preview';
    name.style.color = draft.config.accent;
    preview.classList.toggle('light', draft.config.theme === 'light');
    preview.dataset.layout = fields.layout.value;
    configuration.textContent = JSON.stringify(draft.config, null, 2);
    runtimeFields.hidden = runtimeFields.disabled = !fields.plan.checked;
    notesPanel.hidden = !draft.config.notes;
    marksPanel.hidden = !draft.config.bookmarks;
    saveButton.textContent = draft.id ? 'Update build' : 'Save build';
    saveButton.disabled = duplicateButton.disabled = !!draft.saving;
  }

  async function loadNotes() {
    const id = draft.id;
    memo.value = draft.note ?? '';
    if (!id || draft.note !== undefined) return;
    saveNotes.disabled = true;
    try {
      const {content} = await call(projectPath(id) + '/notes');
      if (draft.id === id && draft.note === undefined) {
        draft.note = content;
        if (active()) memo.value = content;
      }
    } catch (error) {
      alertCurrent(error.message);
    } finally {
      saveNotes.disabled = false;
    }
  }

  async function loadBookmarks() {
    const request = ++bookmarkRequest;
    const id = draft.id;
    if (!id) {
      marks.replaceChildren();
      return;
    }
    try {
      const rows = await call(projectPath(id) + '/bookmarks');
      if (!active() || request !== bookmarkRequest || draft.id !== id) return;
      marks.innerHTML = rows.map(row => `<p><a href="${escapeHTML(row.url)}" rel="noopener noreferrer" target="_blank">${escapeHTML(row.title)}</a>
        <button data-remove="${escapeHTML(row.id)}">Remove</button></p>`).join('');
    } catch (error) {
      alertCurrent(error.message);
    }
  }

  form.oninput = update;
  form.addEventListener('projectchange', () => {
    update();
    marks.replaceChildren();
    void loadNotes();
    void loadBookmarks();
  });
  memo.oninput = () => {draft.note = memo.value};
  select('preview').onclick = () => {
    try {frame.src = safeURL(url.value)} catch (error) {notify(error.message)}
  };
  select('open').onclick = () => {
    try {window.open(safeURL(url.value), '_blank', 'noopener,noreferrer')} catch (error) {notify(error.message)}
  };
  saveNotes.onclick = async () => {
    if (!draft.id) return notify('Save the project first');
    saveNotes.disabled = true;
    try {
      await call(projectPath(draft.id) + '/notes', payload('PUT', {content:memo.value}));
      alertCurrent('Notes saved');
    } catch (error) {
      alertCurrent(error.message);
    } finally {
      saveNotes.disabled = false;
    }
  };
  addMark.onclick = async () => {
    if (!draft.id) return notify('Save the project first');
    addMark.disabled = true;
    try {
      await call(projectPath(draft.id) + '/bookmarks', payload('POST', {url:safeURL(url.value), title:draft.config.name}));
      if (active()) await loadBookmarks();
    } catch (error) {
      alertCurrent(error.message);
    } finally {
      addMark.disabled = false;
    }
  };
  marks.onclick = async event => {
    const button = event.target.closest('[data-remove]');
    if (!button || !draft.id) return;
    button.disabled = true;
    try {
      await call(projectPath(draft.id) + '/bookmarks/' + button.dataset.remove, {method:'DELETE'});
      if (active()) await loadBookmarks();
    } catch (error) {
      alertCurrent(error.message);
    } finally {
      button.disabled = false;
    }
  };

  form.onsubmit = async event => {
    event.preventDefault();
    if (draft.saving) return;
    const priorId = draft.id;
    const id = event.submitter === duplicateButton ? null : priorId;
    draft.saving = true;
    update();
    try {
      const row = await call(id ? projectPath(id) : 'projects', payload(id ? 'PUT' : 'POST', draft.config));
      if (editor !== draft || draft.id !== priorId) return;
      draft.id = row.id;
      if (priorId && row.id !== priorId) draft.note = undefined;
      if (row.id !== priorId) view.querySelector('#build-form')?.dispatchEvent(new Event('projectchange'));
      alertCurrent('Saved in SQLite');
    } catch (error) {
      alertCurrent(error.message);
    } finally {
      draft.saving = false;
      if (active()) update();
      else if (editor === draft) view.querySelector('#build-form')?.dispatchEvent(new Event('input'));
    }
  };

  update();
  void loadNotes();
  void loadBookmarks();
}

function projects() {
  view.innerHTML = '<h1>Saved builds</h1><p class="lead">Reopen or export projects stored in SQLite.</p><div id="saved" class="grid"><p>Loading projects…</p></div>';
  const list = view.querySelector('#saved');

  async function load() {
    try {
      const rows = await call('projects');
      if (!list.isConnected) return;
      list.innerHTML = rows.map(row => `
        <section class="card">
          <small>${escapeHTML(row.config.template)}</small>
          <h2>${escapeHTML(row.config.name)}</h2>
          <p>${escapeHTML(row.updated)}</p>
          <div class="actions" data-project="${escapeHTML(row.id)}">
            <button class="primary" data-action="edit">Edit</button>
            <button data-action="export">Export</button>
            <button data-action="delete">Delete</button>
          </div>
        </section>`).join('') || '<p>No saved projects. Create one in Builder Studio.</p>';
      list.onclick = async event => {
        const button = event.target.closest('[data-action]');
        if (!button) return;
        const id = button.parentElement.dataset.project;
        switch (button.dataset.action) {
          case 'edit':
            openProject(rows.find(row => row.id === id));
            break;
          case 'export':
            try {
              download('browasm-' + id + '.json', await call('projects/' + id + '/export'));
              if (list.isConnected) notify('Export downloaded');
            } catch (error) {
              if (list.isConnected) notify(error.message);
            }
            break;
          case 'delete':
            if (!confirm('Delete this project?')) return;
            button.disabled = true;
            try {
              await call('projects/' + id, {method:'DELETE'});
              if (editor.id === id) {
                editor.id = null;
                delete editor.note;
                view.querySelector('#build-form')?.dispatchEvent(new Event('projectchange'));
              }
              if (list.isConnected) await load();
            } catch (error) {
              if (list.isConnected) notify(error.message);
              button.disabled = false;
            }
            break;
        }
      };
    } catch (error) {
      if (list.isConnected) list.textContent = error.message;
    }
  }

  void load();
}

async function start() {
  try {
    const response = await fetch('/catalog.json');
    if (!response.ok) throw new Error('The template catalog could not be loaded');
    catalog = await response.json();
    navigation.onclick = event => {
      const section = event.target.closest('[data-view]')?.dataset.view;
      if (section) navigate(section);
    };
    navigate('catalog');
  } catch (error) {
    view.textContent = error.message;
  }
}

void start();

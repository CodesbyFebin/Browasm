import { createDiscovery, parsePublicOrigin } from './site.mjs';
import { configureInference, infer } from './local-inference.mjs';
import { configureZai, zaiInfer } from './zai-inference.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.BROWASM_DB || path.join(root, 'browasm.db');
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
const startedAt = Date.now();
let inference;
let ollama;
let publicOrigin;
try {
  publicOrigin = parsePublicOrigin(process.env.BROWASM_PUBLIC_ORIGIN);
  // Precedence: z-ai SDK (real hosted LLM) → Ollama (local) → none (stub).
  // Whichever resolves first is the active backend; the others are ignored.
  inference = configureZai(process.env);
  if (process.env.BROWASM_ZAI_MODEL) {
    console.warn('BROWASM_ZAI_MODEL is ignored: `z-ai chat` has no --model flag, so the provider chooses the model.');
  }
  if (!inference) ollama = configureInference(process.env);
}
catch (error) { console.error(error.message); process.exit(1); }
const pendingInference = new Set();

/** A single descriptor used by /api/health and the chat reply payloads. */
const inferenceMode = inference
  // The provider chooses the model and `z-ai chat` has no --model flag, so nothing is
  // assumed here: each turn records whatever the response reports.
  ? { provider: 'zai', mode: 'zai', model: null, modelSource: 'provider' }
  : ollama
    ? { provider: 'ollama', mode: 'ollama', model: ollama.model }
    : { provider: 'stub', mode: 'stub', model: null };

/* ------------------------------------------------------------------ database */

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
const schema = `
CREATE TABLE IF NOT EXISTS projects(
  id TEXT PRIMARY KEY, config TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 3, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS project_notes(
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  content TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS project_bookmarks(
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  url TEXT NOT NULL, title TEXT NOT NULL, created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS bookmarks_project_idx ON project_bookmarks(project_id);
CREATE TABLE IF NOT EXISTS chats(
  id TEXT PRIMARY KEY, title TEXT NOT NULL, model TEXT NOT NULL,
  created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages(
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  role TEXT NOT NULL, content TEXT NOT NULL, created TEXT NOT NULL, provider TEXT, model TEXT);
CREATE INDEX IF NOT EXISTS messages_chat_idx ON messages(chat_id);
CREATE TABLE IF NOT EXISTS workloads(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, runtime TEXT NOT NULL,
  cpu TEXT NOT NULL, memory TEXT NOT NULL, replicas INTEGER NOT NULL,
  command TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'stopped',
  created TEXT NOT NULL, updated TEXT NOT NULL, local_module TEXT);
CREATE TABLE IF NOT EXISTS extensions(
  id TEXT PRIMARY KEY, installed TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS team(
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, role TEXT NOT NULL, status TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS releases(
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL, bytes INTEGER NOT NULL, created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS releases_project_idx ON releases(project_id);
CREATE TABLE IF NOT EXISTS jobs(
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, label TEXT NOT NULL, status TEXT NOT NULL,
  log TEXT NOT NULL, created TEXT NOT NULL, finished TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS presets(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS receipts(
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL, action TEXT NOT NULL,
  subject TEXT NOT NULL, payload TEXT NOT NULL, prev TEXT NOT NULL,
  hash TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

function transaction(run) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

transaction(() => {
  db.exec(schema);
  const columns = table => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name));
  if (!columns('projects').has('version')) {
    db.exec('ALTER TABLE projects ADD COLUMN version INTEGER NOT NULL DEFAULT 3');
  }
  if (!columns('project_notes').has('updated')) {
    db.exec(`ALTER TABLE project_notes ADD COLUMN updated TEXT NOT NULL DEFAULT '';
      UPDATE project_notes SET updated=(SELECT updated FROM projects WHERE id=project_id)`);
  }
  if (!columns('messages').has('provider')) db.exec('ALTER TABLE messages ADD COLUMN provider TEXT');
  if (!columns('messages').has('model')) db.exec('ALTER TABLE messages ADD COLUMN model TEXT');
  if (!columns('workloads').has('local_module')) db.exec('ALTER TABLE workloads ADD COLUMN local_module TEXT');
  const chatColumns = columns('chats');
  if (chatColumns.has('messages')) {
    db.exec(`ALTER TABLE chats ADD COLUMN created TEXT NOT NULL DEFAULT '';
      UPDATE chats SET created=updated`);
    const insert = db.prepare('INSERT INTO messages(id,chat_id,role,content,created) VALUES(?,?,?,?,?)');
    for (const chat of db.prepare('SELECT id, messages, updated FROM chats').all()) {
      for (const message of JSON.parse(chat.messages)) {
        insert.run(randomUUID(), chat.id, message.role, message.content, chat.updated);
      }
    }
    db.exec('ALTER TABLE chats DROP COLUMN messages');
  }
});

const catalog = JSON.parse(fs.readFileSync(path.join(root, 'public/catalog.json'), 'utf8'));
const knownSources = new Set(catalog.sources.map(source => source.id));
const catalogById = new Map(catalog.templates.map(t => [t.id, t]));
const THEME_NAMES = Object.keys(catalog.themes);
// A build saved before the catalog carried themes stored "dark" or "light".
const LEGACY_THEMES = { dark: 'Midnight', light: 'Mono' };
const extensionById = new Map(catalog.extensions.map(e => [e.id, e]));
const modelById = new Map(catalog.models.map(m => [m.id, m]));

const localModules = new Map(catalog.modules.filter(module => module.bytes).map(module => {
  const code = new WebAssembly.Module(Uint8Array.from(module.bytes));
  return [module.id, new WebAssembly.Instance(code).exports[module.export]];
}));
const executionSamples = new Map();
function sampleWorkload(row, executions) {
  return { revision: row.updated, executions, result: localModules.get(row.local_module)(executions, 2) };
}
function workloadStatus(row) {
  const sample = executionSamples.get(row.id);
  const current = row.status === 'running' && sample?.revision === row.updated;
  return { ...row, execution: row.local_module
    ? { mode: 'local-wasm', module: row.local_module, sample: current ? sample : null }
    : { mode: 'recorded-only' } };
}
const workloadTimer = setInterval(() => {
  const active = db.prepare("SELECT id,local_module,updated FROM workloads WHERE status='running' AND local_module IS NOT NULL").all();
  const next = new Map(active.filter(row => localModules.has(row.local_module)).map(row => {
    const sample = executionSamples.get(row.id);
    const executions = sample?.revision === row.updated ? sample.executions : 0;
    return [row.id, sampleWorkload(row, executions + 1)];
  }));
  executionSamples.clear();
  for (const [id, sample] of next) executionSamples.set(id, sample);
}, 1000);
workloadTimer.unref();

/* Seed defaults once. User deletions persist across restarts. */
transaction(() => {
  if (settings('presetsInitialized')) return;
  if (db.prepare('SELECT count(*) c FROM presets').get().c === 0) {
    const insert = db.prepare('INSERT INTO presets(id,name,body,created) VALUES(?,?,?,?)');
    const stamp = new Date().toISOString();
    for (const preset of catalog.presets) insert.run(preset.id, preset.name, preset.body, stamp);
  }
  setSetting('presetsInitialized', true);
});

/* ------------------------------------------------------------------ helpers */

const now = () => new Date().toISOString();
const GENESIS = '0'.repeat(64);
const maxBody = 65536;

/** Deterministic JSON: object keys sorted at every depth, so a hash never depends on key order. */
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort()
      .map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  }
  return JSON.stringify(value ?? null);
}
const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');

function settings(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return fallback; }
}
function setSetting(key, value) {
  db.prepare(`INSERT INTO settings(key,value) VALUES(?,?)
              ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(key, JSON.stringify(value));
}

/** Append one link to the tamper-evident receipt chain. */
function receipt(action, subject, payload) {
  const prev = db.prepare('SELECT hash FROM receipts ORDER BY seq DESC LIMIT 1').get()?.hash || GENESIS;
  const body = { action, subject, payload, prev, created: now() };
  const hash = sha256(canonical(body));
  const id = randomUUID();
  db.prepare('INSERT INTO receipts(id,action,subject,payload,prev,hash,created) VALUES(?,?,?,?,?,?,?)')
    .run(id, action, subject, canonical(payload), prev, hash, body.created);
  return { id, hash };
}

function receipted(action, subject, payload, write) {
  const result = write();
  receipt(action, subject, payload);
  return result;
}

function verifyChain() {
  const rows = db.prepare('SELECT * FROM receipts ORDER BY seq').all();
  let prev = GENESIS;
  let seq = 1;
  for (const row of rows) {
    if (row.seq !== seq) return { ok: false, at: seq, reason: 'missing receipt' };
    if (row.prev !== prev) return { ok: false, at: row.seq, reason: 'prev hash mismatch' };
    let payload;
    try { payload = JSON.parse(row.payload); }
    catch { return { ok: false, at: row.seq, reason: 'invalid payload JSON' }; }
    const expected = sha256(canonical({
      action: row.action, subject: row.subject, payload, prev: row.prev, created: row.created,
    }));
    if (expected !== row.hash) return { ok: false, at: row.seq, reason: 'payload hash mismatch' };
    prev = row.hash;
    seq++;
  }
  return { ok: true, links: rows.length, head: prev };
}

/* ------------------------------------------------------------------ validation */

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

function validConfig(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) fail(422, 'Configuration object required');
  if (typeof x.name !== 'string' || !x.name.trim()) fail(422, 'Name is required');
  if (x.name.length > 100) fail(422, 'Name must be 100 characters or fewer');
  if (typeof x.template !== 'string' || !catalogById.has(x.template)) fail(422, 'Unknown template');
  if (typeof x.accent !== 'string' || !/^#[0-9a-f]{6}$/i.test(x.accent)) fail(422, 'Accent must be #rrggbb');
  const theme = LEGACY_THEMES[x.theme] || x.theme;
  if (!THEME_NAMES.includes(theme)) fail(422, 'Theme must be one of ' + THEME_NAMES.join(', '));
  if (x.notes !== undefined && typeof x.notes !== 'boolean') fail(422, 'notes must be boolean');
  if (x.bookmarks !== undefined && typeof x.bookmarks !== 'boolean') fail(422, 'bookmarks must be boolean');
  const engine = x.engine ?? catalog.engines[0];
  if (!catalog.engines.includes(engine)) fail(422, 'Unknown engine target');

  const toggles = {};
  if (x.toggles !== undefined) {
    if (!x.toggles || typeof x.toggles !== 'object' || Array.isArray(x.toggles)) fail(422, 'toggles must be an object');
    for (const def of catalog.toggleDefs) {
      if (x.toggles[def.key] === undefined) continue;
      if (typeof x.toggles[def.key] !== 'boolean') fail(422, `toggle ${def.key} must be boolean`);
      toggles[def.key] = x.toggles[def.key];
    }
  }

  const config = {
    name: x.name.trim(), template: x.template, accent: x.accent.toLowerCase(),
    theme, engine, toggles, notes: x.notes ?? true, bookmarks: x.bookmarks ?? true,
  };
  if (x.layout !== undefined) {
    if (!['Vertical', 'Tabs Top', 'Floating'].includes(x.layout)) fail(422, 'Invalid preview layout');
    config.layout = x.layout;
  }
  if (x.runtime !== undefined) {
    const { kind, target, cpu, memory, replicas } = x.runtime ?? {};
    const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
    if (!['wasm', 'webllm', 'ollama'].includes(kind) || !['local', 'kubernetes'].includes(target) ||
        !integer(cpu, 1, 64) || !integer(memory, 64, 65536) || !integer(replicas, 1, 100)) fail(422, 'Invalid runtime plan');
    config.runtime = { kind, target, cpu, memory, replicas };
  }
  if (x.sourceIds !== undefined) {
    if (!Array.isArray(x.sourceIds) || x.sourceIds.length > knownSources.size ||
        !x.sourceIds.every(id => knownSources.has(id)) || new Set(x.sourceIds).size !== x.sourceIds.length) {
      fail(422, 'Select distinct upstream sources from the catalog');
    }
    config.sourceIds = [...x.sourceIds];
  }
  return config;
}

function validHttpsUrl(value) {
  if (typeof value !== 'string' || !value.length) fail(422, 'URL is required');
  if (value.length > 2048) fail(422, 'URL must be 2048 characters or fewer');
  let u;
  try { u = new URL(value); } catch { fail(422, 'Not a valid URL'); }
  if (u.protocol !== 'https:') fail(422, 'Only https URLs are allowed');
  if (u.username || u.password) fail(422, 'Remove embedded credentials from the URL');
  return u.href;
}

function text(value, label, max) {
  if (typeof value !== 'string') fail(422, label + ' must be text');
  if (value.length > max) fail(422, `${label} must be ${max} characters or fewer`);
  return value;
}

/* ------------------------------------------------------------------ data access */

function project(id) {
  const row = db.prepare('SELECT * FROM projects WHERE id=?').get(id);
  if (!row) fail(404, 'Project not found');
  let config;
  try { config = JSON.parse(row.config); } catch { fail(500, 'Stored configuration is unreadable for this project'); }
  return { id: row.id, config, version: row.version, updated: row.updated };
}

const nextStamp = previous => new Date(Math.max(Date.now(), (Date.parse(previous) || 0) + 1)).toISOString();
function touch(id, previous) {
  db.prepare('UPDATE projects SET updated=? WHERE id=?').run(nextStamp(previous), id);
}

function chat(id) {
  const row = db.prepare('SELECT * FROM chats WHERE id=?').get(id);
  if (!row) fail(404, 'Conversation not found');
  return row;
}

function workload(id) {
  const row = db.prepare('SELECT * FROM workloads WHERE id=?').get(id);
  if (!row) fail(404, 'Workload not found');
  return row;
}

function projectExport(id) {
  const p = project(id);
  const notes = db.prepare('SELECT content FROM project_notes WHERE project_id=?').get(id)?.content || '';
  const bookmarks = db.prepare('SELECT url,title FROM project_bookmarks WHERE project_id=? ORDER BY created').all(id);
  const extensions = db.prepare('SELECT id FROM extensions ORDER BY id').all().map(r => r.id);
  const content = {
    format: 'browasm/project-v3', id: p.id, version: p.version,
    config: p.config, notes, bookmarks, extensions,
  };
  if (p.config.sourceIds?.length) {
    content.sources = p.config.sourceIds.map(id => {
      const { name, repository, commit, archive, sha256 } = catalog.sources.find(source => source.id === id);
      return { id, name, repository, commit, archive, sha256 };
    });
  }
  return { ...content, sha256: sha256(canonical(content)) };
}

/* ------------------------------------------------------------------ request plumbing */

/** A handler result that carries an HTTP status; plain values return 200. */
const CREATED = Symbol('created');
const created = body => ({ [CREATED]: true, body });

function reply(res, status, data, head = false) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(head ? undefined : body);
}

async function readBody(req) {
  const type = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') fail(415, 'Content-Type must be application/json');
  let bytes = 0;
  const parts = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > maxBody) fail(413, 'Request body too large');
    parts.push(chunk);
  }
  if (!bytes) fail(400, 'Request body is empty');
  let value;
  try { value = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { fail(400, 'Body is not valid JSON'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Body must be a JSON object');
  return value;
}

let boundPort = port;
const trustedOrigins = () => new Set(
  (process.env.BROWASM_ORIGINS || `http://127.0.0.1:${boundPort},http://localhost:${boundPort},http://[::1]:${boundPort}`)
    .split(',').map(s => s.trim()).filter(Boolean)
);

if (publicOrigin && !trustedOrigins().has(publicOrigin)) {
  console.error('Include BROWASM_PUBLIC_ORIGIN in BROWASM_ORIGINS before publishing documentation.');
  process.exit(1);
}

function checkAuth(req) {
  const token = process.env.BROWASM_API_TOKEN;
  if (!token) return;
  const expected = Buffer.from(`Bearer ${token}`);
  const received = Buffer.from(req.headers.authorization || '');
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) fail(401, 'Unauthorized');
}

/* ------------------------------------------------------------------ routes */

const routes = [];
const jsonBody = (handler, prepare) => ({ handler, prepare, requiredBody: true });
function route(method, pattern, handler) {
  const entry = typeof handler === 'function' ? { handler, requiredBody: false } : handler;
  if (entry.handler.constructor.name === 'AsyncFunction') {
    throw new Error(`Route handlers must be synchronous: ${method} ${pattern}`);
  }
  routes.push({ method, pattern, ...entry });
}

function matchPattern(pattern, pathname) {
  const want = pattern.slice(1).split('/');
  const have = pathname.slice(1).split('/');
  if (want.length !== have.length) return null;
  const params = {};
  for (let i = 0; i < want.length; i++) {
    if (!have[i]) return null;
    if (want[i].startsWith(':')) {
      try { params[want[i].slice(1)] = decodeURIComponent(have[i]); }
      catch { fail(400, 'Invalid path encoding'); }
    }
    else if (want[i] !== have[i]) return null;
  }
  return params;
}

const uuid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/* --- meta --- */
route('GET', '/api/health', () => ({
  status: 'ok', runtimeVersion: '2.1.0',
  inference: inferenceMode,
  uptime: Math.round((Date.now() - startedAt) / 1000),
  templates: catalog.templates.length, flagships: catalog.flagships.length, version: 3,
}));

route('GET', '/api/catalog', () => catalog);

route('GET', '/api/stats', () => {
  const counts = {
    projects: db.prepare('SELECT count(*) c FROM projects').get().c,
    notes: db.prepare('SELECT count(*) c FROM project_notes').get().c,
    bookmarks: db.prepare('SELECT count(*) c FROM project_bookmarks').get().c,
    chats: db.prepare('SELECT count(*) c FROM chats').get().c,
    messages: db.prepare('SELECT count(*) c FROM messages').get().c,
    workloads: db.prepare('SELECT count(*) c FROM workloads').get().c,
    running: db.prepare("SELECT count(*) c FROM workloads WHERE status='running'").get().c,
    extensions: db.prepare('SELECT count(*) c FROM extensions').get().c,
    presets: db.prepare('SELECT count(*) c FROM presets').get().c,
    receipts: db.prepare('SELECT count(*) c FROM receipts').get().c,
  };
  let dbBytes = 0;
  try { dbBytes = fs.statSync(dbPath).size; } catch {}
  return {
    counts, dbBytes, dbPath: path.basename(dbPath),
    uptime: Math.round((Date.now() - startedAt) / 1000),
    node: process.versions.node, rss: process.memoryUsage().rss,
    catalog: {
      templates: catalog.templates.length,
      categories: new Set(catalog.templates.map(t => t.category)).size,
      flagships: catalog.flagships.length,
      extensions: catalog.extensions.length,
      models: catalog.models.length,
    },
    chain: verifyChain(), loadedModel: settings('loadedModel', null),
  };
});

/* --- projects --- */
route('GET', '/api/projects', () => db.prepare('SELECT * FROM projects ORDER BY updated DESC').all().map(row => {
  let config = null;
  try { config = JSON.parse(row.config); } catch {}
  return { id: row.id, config, version: row.version, updated: row.updated };
}));

route('POST', '/api/projects', jsonBody(ctx => {
  const config = validConfig(ctx.body);
  const id = randomUUID();
  const at = now();
  return receipted('project.create', id, { name: config.name, template: config.template }, () => {
    db.prepare('INSERT INTO projects(id,config,version,updated) VALUES(?,?,?,?)').run(id, JSON.stringify(config), 3, at);
    return created({ id, config, version: 3, updated: at });
  });
}));

route('GET', '/api/projects/:id', ctx => project(idOf(ctx)));
route('PUT', '/api/projects/:id', jsonBody(ctx => {
  const id = idOf(ctx);
  const config = validConfig(ctx.body);
  return receipted('project.update', id, { name: config.name }, () => {
    const current = project(id);
    for (const key of ['layout', 'runtime', 'sourceIds']) {
      if (config[key] === undefined && current.config[key] !== undefined) config[key] = current.config[key];
    }
    const at = nextStamp(current.updated);
    db.prepare('UPDATE projects SET config=?,version=?,updated=? WHERE id=?').run(JSON.stringify(config), 3, at, id);
    return { id, config, version: 3, updated: at };
  });
}));
route('DELETE', '/api/projects/:id', ctx => {
  const id = idOf(ctx);
  return receipted('project.delete', id, {}, () => {
    project(id);
    db.prepare('DELETE FROM projects WHERE id=?').run(id);
    return { deleted: true };
  });
});
route('GET', '/api/projects/:id/export', ctx => projectExport(idOf(ctx)));

route('GET', '/api/projects/:id/notes', ctx => {
  const id = idOf(ctx);
  project(id);
  return { content: db.prepare('SELECT content FROM project_notes WHERE project_id=?').get(id)?.content || '' };
});
route('PUT', '/api/projects/:id/notes', jsonBody(ctx => {
  const id = idOf(ctx);
  const { body } = ctx;
  const content = text(body.content, 'Notes', 16000);
  return receipted('notes.update', id, { length: content.length }, () => {
    const { updated } = project(id);
    db.prepare(`INSERT INTO project_notes(project_id,content,updated) VALUES(?,?,?)
              ON CONFLICT(project_id) DO UPDATE SET content=excluded.content, updated=excluded.updated`)
      .run(id, content, nextStamp(updated));
    touch(id, updated);
    return { saved: true };
  });
}));

route('GET', '/api/projects/:id/bookmarks', ctx => {
  const id = idOf(ctx);
  project(id);
  return db.prepare('SELECT id,url,title,created FROM project_bookmarks WHERE project_id=? ORDER BY created DESC').all(id);
});
route('POST', '/api/projects/:id/bookmarks', jsonBody(ctx => {
  const id = idOf(ctx);
  const { body } = ctx;
  const url = validHttpsUrl(body.url);
  const title = body.title === undefined ? '' : text(body.title, 'Title', 120);
  const bid = randomUUID();
  return receipted('bookmark.create', id, { bookmark: bid }, () => {
    const { updated } = project(id);
    db.prepare('INSERT INTO project_bookmarks(id,project_id,url,title,created) VALUES(?,?,?,?,?)')
      .run(bid, id, url, title.trim() || url, now());
    touch(id, updated);
    return created({ id: bid, url, title: title.trim() || url });
  });
}));
route('DELETE', '/api/projects/:id/bookmarks/:bookmarkId', ctx => {
  const id = idOf(ctx);
  return receipted('bookmark.delete', id, { bookmark: ctx.params.bookmarkId }, () => {
    const { updated } = project(id);
    const result = db.prepare('DELETE FROM project_bookmarks WHERE id=? AND project_id=?')
      .run(ctx.params.bookmarkId, id);
    if (!result.changes) fail(404, 'Bookmark not found');
    touch(id, updated);
    return { deleted: true };
  });
});

/* --- chats --- */
route('GET', '/api/chats', () => db.prepare('SELECT * FROM chats ORDER BY updated DESC').all());

route('POST', '/api/chats', jsonBody(ctx => {
  const { body } = ctx;
  const title = body.title === undefined ? 'New conversation' : text(body.title, 'Title', 120).trim() || 'New conversation';
  const model = body.model === undefined ? (catalog.models[0]?.id ?? '') : String(body.model);
  if (!modelById.has(model)) fail(422, 'Unknown model');
  const id = randomUUID();
  const at = now();
  return receipted('chat.create', id, { model }, () => {
    db.prepare('INSERT INTO chats(id,title,model,created,updated) VALUES(?,?,?,?,?)').run(id, title, model, at, at);
    return created(chat(id));
  });
}));

route('GET', '/api/chats/:id', ctx => ({ ...chat(ctx.params.id) }));

route('PUT', '/api/chats/:id', jsonBody(ctx => {
  const { body } = ctx;
  if (body.model !== undefined && !modelById.has(body.model)) fail(422, 'Unknown model');
  return receipted('chat.update', ctx.params.id, {}, () => {
    const row = chat(ctx.params.id);
    const title = body.title === undefined ? row.title : text(body.title, 'Title', 120).trim() || row.title;
    db.prepare('UPDATE chats SET title=?,model=?,updated=? WHERE id=?')
      .run(title, body.model ?? row.model, nextStamp(row.updated), row.id);
    return chat(row.id);
  });
}));

route('DELETE', '/api/chats/:id', ctx => {
  return receipted('chat.delete', ctx.params.id, {}, () => {
    chat(ctx.params.id);
    db.prepare('DELETE FROM chats WHERE id=?').run(ctx.params.id);
    return { deleted: true };
  });
});

route('GET', '/api/chats/:id/messages', ctx => {
  chat(ctx.params.id);
  return db.prepare('SELECT * FROM messages WHERE chat_id=? ORDER BY created, rowid').all(ctx.params.id);
});

async function prepareChatTurn({ body, params: { id } }) {
  const content = text(body.content, 'Message', 8000).trim();
  if (!content) fail(422, 'Message is empty');
  const row = chat(id);
  // No backend configured: deterministic stub that says it is not a model.
  if (!inference && !ollama) return { content, answer: stubReply(content, row.model), row, ...inferenceMode };
  if (pendingInference.has(id)) fail(409, 'This conversation already has a pending reply');
  const prior = db.prepare(`SELECT role,content FROM messages WHERE chat_id=? AND role IN ('user','assistant')
    ORDER BY created DESC, rowid DESC LIMIT 12`).all(id).reverse();
  const messages = prior.map(({ role, content }) => ({ role, content: content.slice(0, 8000) }));
  messages.push({ role: 'user', content });
  pendingInference.add(id);
  try {
    // Primary: z-ai SDK (hosted GLM). Secondary: Ollama (loopback).
    const turn = inference
      ? await zaiInfer(inference, messages)
      : { content: await infer(ollama, messages), model: ollama.model };
    return { content, answer: turn.content, row, ...inferenceMode, model: turn.model };
  } catch (error) {
    fail(502, error.message);
  } finally { pendingInference.delete(id); }
}

route('POST', '/api/chats/:id/messages', jsonBody(({ prepared }) => {
  const { content, answer, row, mode, model } = prepared;
  return receipted('chat.message', row.id, { mode, model }, () => {
    const current = chat(row.id);
    if (current.updated !== row.updated) fail(409, 'Conversation changed while the reply was prepared. Retry the message.');
    const at = nextStamp(row.updated);
    const insert = db.prepare('INSERT INTO messages(id,chat_id,role,content,created,provider,model) VALUES(?,?,?,?,?,?,?)');
    insert.run(randomUUID(), row.id, 'user', content, at, null, null);
    insert.run(randomUUID(), row.id, 'assistant', answer, at, mode, model);
    db.prepare('UPDATE chats SET updated=? WHERE id=?').run(at, row.id);
    return created({
      messages: db.prepare('SELECT * FROM messages WHERE chat_id=? ORDER BY created, rowid').all(row.id),
      model, mode,
    });
  });
}, prepareChatTurn));

/* --- prompt presets --- */
route('GET', '/api/presets', () => db.prepare('SELECT * FROM presets ORDER BY created').all());

route('POST', '/api/presets', jsonBody(ctx => {
  const { body } = ctx;
  const name = text(body.name, 'Name', 80).trim();
  if (!name) fail(422, 'Name is required');
  const bodyText = text(body.body, 'Prompt', 4000);
  if (!bodyText.trim()) fail(422, 'Prompt is empty');
  const updating = body.id !== undefined;
  const id = updating ? body.id : randomUUID();
  if (typeof id !== 'string') fail(422, 'Preset ID must be text');
  return receipted(updating ? 'preset.update' : 'preset.create', id, { name }, () => {
    if (updating) {
      const result = db.prepare('UPDATE presets SET name=?,body=? WHERE id=?').run(name, bodyText, id);
      if (!result.changes) fail(404, 'Preset not found');
      return { id, name, body: bodyText };
    }
    db.prepare('INSERT INTO presets(id,name,body,created) VALUES(?,?,?,?)').run(id, name, bodyText, now());
    return created({ id, name, body: bodyText });
  });
}));

route('DELETE', '/api/presets/:id', ctx => {
  return receipted('preset.delete', ctx.params.id, {}, () => {
    const result = db.prepare('DELETE FROM presets WHERE id=?').run(ctx.params.id);
    if (!result.changes) fail(404, 'Preset not found');
    return { deleted: true };
  });
});

/* --- workloads --- */
const RUNTIMES = ['wasm', 'node', 'python', 'container'];

route('GET', '/api/workloads', () => db.prepare('SELECT * FROM workloads ORDER BY created DESC').all().map(workloadStatus));

route('POST', '/api/workloads', jsonBody(ctx => {
  const { body } = ctx;
  const name = text(body.name, 'Name', 80).trim();
  if (!name) fail(422, 'Name is required');
  const runtime = String(body.runtime ?? 'wasm');
  if (!RUNTIMES.includes(runtime)) fail(422, 'Unknown runtime');
  const cpu = text(String(body.cpu ?? '0.5'), 'CPU', 16);
  const memory = text(String(body.memory ?? '256Mi'), 'Memory', 16);
  const replicas = Number(body.replicas ?? 1);
  if (!Number.isInteger(replicas) || replicas < 1 || replicas > 20) fail(422, 'Replicas must be 1 to 20');
  const command = text(String(body.command ?? ''), 'Command', 400);
  const module = body.module ?? null;
  if (module !== null && (runtime !== 'wasm' || !localModules.has(module))) fail(422, 'Select a bundled WASM module for local execution');
  const id = randomUUID();
  const at = now();
  return receipted('workload.create', id, { name, runtime, replicas, module }, () => {
    db.prepare(`INSERT INTO workloads(id,name,runtime,cpu,memory,replicas,command,status,created,updated,local_module)
              VALUES(?,?,?,?,?,?,?,'stopped',?,?,?)`)
      .run(id, name, runtime, cpu, memory, replicas, command, at, at, module);
    return created(workloadStatus(workload(id)));
  });
}));

route('PUT', '/api/workloads/:id', jsonBody(ctx => {
  const { body } = ctx;
  const row = workload(ctx.params.id);
  const name = body.name === undefined ? row.name : text(body.name, 'Name', 80).trim() || row.name;
  const replicas = body.replicas === undefined ? row.replicas : Number(body.replicas);
  if (!Number.isInteger(replicas) || replicas < 1 || replicas > 20) fail(422, 'Replicas must be 1 to 20');
  return receipted('workload.update', row.id, { name, replicas }, () => {
    workload(row.id);
    db.prepare('UPDATE workloads SET name=?,replicas=?,updated=? WHERE id=?').run(name, replicas, nextStamp(row.updated), row.id);
    return workloadStatus(workload(row.id));
  });
}));

route('DELETE', '/api/workloads/:id', ctx => {
  return receipted('workload.delete', ctx.params.id, {}, () => {
    workload(ctx.params.id);
    db.prepare('DELETE FROM workloads WHERE id=?').run(ctx.params.id);
    return { deleted: true };
  });
});

route('POST', '/api/workloads/:id/:action', ctx => {
  const { action } = ctx.params;
  if (!['start', 'stop', 'restart'].includes(action)) fail(404, 'Unknown workload action');
  const status = action === 'stop' ? 'stopped' : 'running';
  const row = workload(ctx.params.id);
  const mode = row.local_module ? 'local-wasm' : 'recorded-only';
  return receipted('workload.' + action, row.id, { status, mode }, () => {
    db.prepare('UPDATE workloads SET status=?,updated=? WHERE id=?').run(status, nextStamp(row.updated), row.id);
    const result = workloadStatus(workload(row.id));
    if (result.local_module && status === 'running') result.execution.sample = sampleWorkload(result, 1);
    return result;
  });
});

route('GET', '/api/manifests', () => {
  const rows = db.prepare('SELECT * FROM workloads ORDER BY name').all();
  const images = { node: 'node:22-alpine', python: 'python:3.12-slim' };
  const yaml = rows.map(w => {
    const image = images[w.runtime];
    return [
      'apiVersion: apps/v1',
      'kind: Deployment',
      'metadata:',
      `  name: ${(w.name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 25).replace(/^-+|-+$/g, '') || 'workload')}-${w.id}`,
      '  labels: { app: browasm, workload: ' + JSON.stringify(w.id) + ' }',
      'spec:',
      `  replicas: ${w.replicas}`,
      '  selector: { matchLabels: { app: ' + JSON.stringify(w.id) + ' } }',
      '  template:',
      '    metadata: { labels: { app: ' + JSON.stringify(w.id) + ' } }',
      '    spec:',
      '      containers:',
      `        - name: ${w.runtime}`,
      ...(image ? [] : ['          # PLACEHOLDER: replace with your published workload image before applying.']),
      `          image: ${image || 'replace-me.invalid/runtime:tag'}`,
      '          resources:',
      `            requests: { cpu: ${JSON.stringify(w.cpu)}, memory: ${JSON.stringify(w.memory)} }`,
      ...(w.command ? [`          command: [${JSON.stringify('/bin/sh')}, ${JSON.stringify('-c')}, ${JSON.stringify(w.command)}]`] : []),
    ].join('\n');
  }).join('\n---\n');
  return { count: rows.length, yaml: rows.length ? yaml + '\n' : '' };
});

/* --- extensions --- */
route('GET', '/api/components', () => catalog.extensions.map(e => ({
  ...e, installed: Boolean(db.prepare('SELECT 1 FROM extensions WHERE id=?').get(e.id)),
})));

route('POST', '/api/components/:id/install', ctx => {
  if (!extensionById.has(ctx.params.id)) fail(404, 'Extension not found');
  return receipted('extension.install', ctx.params.id, {}, () => {
    db.prepare('INSERT OR IGNORE INTO extensions(id,installed) VALUES(?,?)').run(ctx.params.id, now());
    return { installed: true };
  });
});

route('DELETE', '/api/components/:id', ctx => {
  if (!extensionById.has(ctx.params.id)) fail(404, 'Extension not found');
  return receipted('extension.remove', ctx.params.id, {}, () => {
    db.prepare('DELETE FROM extensions WHERE id=?').run(ctx.params.id);
    return { installed: false };
  });
});

/* --- receipts --- */
route('GET', '/api/receipts', ctx => {
  const limit = Number(ctx.url.searchParams.get('limit') ?? 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) fail(422, 'Receipt limit must be 1 to 200');
  return {
    chain: verifyChain(),
    rows: db.prepare('SELECT * FROM receipts ORDER BY seq DESC LIMIT ?').all(limit),
  };
});
route('GET', '/api/receipts/verify', () => verifyChain());

/* --- self test --- */
route('GET', '/api/selftest', () => runSelftest());

function runSelftest() {
  const results = [];
  const check = (name, fn) => {
    const t0 = process.hrtime.bigint();
    try {
      const detail = fn();
      results.push({ name, pass: true, detail, ms: Number(process.hrtime.bigint() - t0) / 1e6 });
    } catch (error) {
      results.push({ name, pass: false, detail: error.message, ms: Number(process.hrtime.bigint() - t0) / 1e6 });
    }
  };
  const expect = (cond, message) => { if (!cond) throw new Error(message); };
  const fixture = run => {
    db.exec('SAVEPOINT selftest');
    try { return run(); }
    finally { db.exec('ROLLBACK TO selftest; RELEASE selftest'); }
  };

  check('catalog integrity', () => {
    expect(catalog.templates.length === 105, 'expected 105 templates');
    expect(new Set(catalog.templates.map(t => t.category)).size === 30, 'expected 30 categories');
    expect(new Set(catalog.templates.map(t => t.id)).size === 105, 'duplicate template ids');
    expect(catalog.flagships.every(f => catalogById.has(f.template)), 'flagship without template');
    return '105 templates, 30 categories, 50 mapped flagships';
  });
  check('canonical json is key-order independent', () => {
    const a = sha256(canonical({ b: 2, a: [1, { d: 4, c: 3 }] }));
    const b = sha256(canonical({ a: [1, { c: 3, d: 4 }], b: 2 }));
    expect(a === b, 'hash depends on key order');
    return 'stable across reordering';
  });
  check('config validation rejects bad input', () => {
    const bad = [
      { name: '', template: 'nova', theme: 'dark', accent: '#abcdef' },
      { name: 'x', template: 'nope', theme: 'dark', accent: '#abcdef' },
      { name: 'x', template: 'nova', theme: 'blue', accent: '#abcdef' },
      { name: 'x', template: 'nova', theme: 'dark', accent: '#FFF' },
    ];
    for (const body of bad) {
      let rejected = false;
      try { validConfig(body); } catch { rejected = true; }
      expect(rejected, 'accepted an invalid config');
    }
    return '4 invalid configs rejected';
  });
  check('url validation blocks javascript: and credentials', () => {
    for (const u of ['javascript:alert(1)', 'https://user:pw@example.org', 'http://example.org']) {
      let rejected = false;
      try { validHttpsUrl(u); } catch { rejected = true; }
      expect(rejected, 'accepted ' + u);
    }
    return '3 unsafe urls rejected';
  });
  check('receipt chain verifies', () => {
    const v = verifyChain();
    expect(v.ok, v.reason || 'chain broken');
    return v.links + ' links, head ' + v.head.slice(0, 12);
  });
  check('sqlite cascade delete', () => fixture(() => {
    const id = randomUUID();
    db.prepare('INSERT INTO projects(id,config,version,updated) VALUES(?,?,?,?)').run(id, '{}', 3, now());
    db.prepare('INSERT INTO project_notes(project_id,content,updated) VALUES(?,?,?)').run(id, 'x', now());
    db.prepare('INSERT INTO project_bookmarks(id,project_id,url,title,created) VALUES(?,?,?,?,?)')
      .run(randomUUID(), id, 'https://example.org', 't', now());
    db.prepare('DELETE FROM projects WHERE id=?').run(id);
    const notes = db.prepare('SELECT count(*) c FROM project_notes WHERE project_id=?').get(id).c;
    const marks = db.prepare('SELECT count(*) c FROM project_bookmarks WHERE project_id=?').get(id).c;
    expect(notes === 0 && marks === 0, 'orphan rows remain');
    return 'notes and bookmarks removed with the project';
  }));
  check('wasm modules execute', () => {
    const executable = catalog.modules.filter(module => module.bytes);
    expect(executable.length === 2, 'expected two executable modules');
    const results = executable.map(module => new WebAssembly.Instance(
      new WebAssembly.Module(Uint8Array.from(module.bytes))
    ).exports[module.export](20, 22));
    expect(results[0] === 42 && results[1] === 440, 'unexpected arithmetic result');
    return 'add returned 42 and multiply returned 440';
  });
  check('note writes move project.updated', () => fixture(() => {
    const id = randomUUID();
    const before = new Date(Date.now() - 5000).toISOString();
    db.prepare('INSERT INTO projects(id,config,version,updated) VALUES(?,?,?,?)').run(id, '{}', 3, before);
    touch(id, before);
    const after = db.prepare('SELECT updated FROM projects WHERE id=?').get(id).updated;
    db.prepare('DELETE FROM projects WHERE id=?').run(id);
    expect(after > before, 'updated did not move');
    return 'moved by ' + Math.round(new Date(after) - new Date(before)) + ' ms';
  }));
  check('export checksum matches content', () => fixture(() => {
    const id = randomUUID();
    db.prepare('INSERT INTO projects(id,config,version,updated) VALUES(?,?,?,?)').run(id, '{}', 3, now());
    const exported = projectExport(id);
    const { sha256: given, ...content } = exported;
    expect(content.id === id && sha256(canonical(content)) === given, 'checksum mismatch');
    return 'verified with a temporary project';
  }));

  check('resource catalog and viewer boundary', () => {
    expect(catalog.resources.length === 50, 'expected 50 resources');
    expect(new Set(catalog.resources.map(resource => resource.section)).size === 4, 'expected four resource sections');
    expect(!visibleTables.has('sqlite_master'), 'SQLite internals exposed');
    return '50 resources, four sections, whitelisted database tables';
  });

  return { ran: now(), passed: results.filter(r => r.pass).length, total: results.length, results };
}

/* --- settings --- */
route('GET', '/api/settings', () => ({
  loadedModel: settings('loadedModel', null),
  theme: settings('theme', 'dark'),
  accent: settings('accent', '#72e6c4'),
}));

route('PUT', '/api/settings', jsonBody(ctx => {
  const { body } = ctx;
  const changes = {};
  if (body.loadedModel !== undefined) {
    if (body.loadedModel !== null && !modelById.has(String(body.loadedModel))) fail(422, 'Unknown model');
    changes.loadedModel = body.loadedModel;
  }
  if (body.theme !== undefined) {
    if (!['dark', 'light'].includes(body.theme)) fail(422, 'Theme must be dark or light');
    changes.theme = body.theme;
  }
  if (body.accent !== undefined) {
    if (!/^#[0-9a-f]{6}$/i.test(body.accent)) fail(422, 'Accent must be #rrggbb');
    changes.accent = body.accent.toLowerCase();
  }
  return receipted('settings.update', 'workspace', { keys: Object.keys(changes) }, () => {
    for (const [key, value] of Object.entries(changes)) setSetting(key, value);
    return { loadedModel: settings('loadedModel', null), theme: settings('theme', 'dark'), accent: settings('accent', '#72e6c4') };
  });
}));

/* --- releases --- */
const releaseQuery = `
  SELECT r.*, json_extract(receipts.payload, '$.sha256') AS sha256
  FROM releases r
  JOIN receipts ON receipts.action='release.create' AND receipts.subject=r.id
`;
route('GET', '/api/releases', () => db.prepare(releaseQuery + ' ORDER BY r.created DESC, r.id').all());

route('POST', '/api/projects/:id/release', ctx => {
  const projectId = idOf(ctx);
  const id = randomUUID();
  const payload = {};
  return receipted('release.create', id, payload, () => {
    const bundle = projectExport(projectId);
    const row = { id, project_id: projectId, name: bundle.config.name, bytes: Buffer.byteLength(JSON.stringify(bundle)),
      created: now(), sha256: bundle.sha256 };
    db.prepare('INSERT INTO releases(id,project_id,name,bytes,created) VALUES(?,?,?,?,?)')
      .run(row.id, row.project_id, row.name, row.bytes, row.created);
    Object.assign(payload, { projectId, sha256: row.sha256, bytes: row.bytes });
    return created(row);
  });
});

route('DELETE', '/api/releases/:id', ({ params: { id } }) => {
  return receipted('release.delete', id, {}, () => {
    if (!db.prepare('DELETE FROM releases WHERE id=?').run(id).changes) fail(404, 'Release not found');
    return { deleted: true };
  });
});

/* --- local diagnostics --- */
const requestLog = [];
const visibleTables = new Map([
  ['projects', ['id', 'config', 'version', 'updated']],
  ['project_notes', ['project_id', 'updated']],
  ['project_bookmarks', ['id', 'project_id', 'title', 'created']],
  ['chats', ['id', 'title', 'model', 'created', 'updated']],
  ['messages', ['id', 'chat_id', 'role', 'created']],
  ['workloads', ['id', 'name', 'runtime', 'cpu', 'memory', 'replicas', 'status', 'created', 'updated']],
  ['extensions', ['id', 'installed']],
  ['team', ['id', 'email', 'role', 'status', 'created']],
  ['releases', ['id', 'project_id', 'name', 'bytes', 'created']],
  ['jobs', ['id', 'kind', 'label', 'status', 'created', 'finished']],
  ['presets', ['id', 'name', 'created']],
  ['receipts', ['seq', 'id', 'action', 'subject', 'prev', 'hash', 'created']],
  ['settings', ['key']],
]);

route('GET', '/api/resources', () => ({
  source: catalog.resourceSource,
  sections: [...new Set(catalog.resources.map(resource => resource.section))],
  entries: catalog.resources,
}));
route('GET', '/api/logs', () => [...requestLog].reverse());
route('GET', '/api/db/tables', () => [...visibleTables.keys()]);
route('GET', '/api/db/:table', ({ params: { table } }) => {
  const columns = visibleTables.get(table);
  if (!columns) fail(404, 'Table is not available');
  const rows = db.prepare(`SELECT ${columns.join(', ')} FROM ${table} ORDER BY rowid DESC LIMIT 100`).all();
  return { table, columns, rows, total: db.prepare(`SELECT count(*) AS count FROM ${table}`).get().count };
});

route('GET', '/api/analytics', () => ({
  projectsByTemplate: db.prepare(`SELECT json_extract(config, '$.template') AS label, count(*) AS count
    FROM projects WHERE json_valid(config) GROUP BY label ORDER BY count DESC, label`).all(),
  receiptsByDay: db.prepare(`SELECT substr(created, 1, 10) AS label, count(*) AS count FROM receipts
    GROUP BY label ORDER BY label DESC LIMIT 30`).all().reverse(),
  workloadsByStatus: db.prepare('SELECT status AS label, count(*) AS count FROM workloads GROUP BY status ORDER BY status').all(),
}));

/* --- local team records --- */
const teamRoles = new Set(['owner', 'editor', 'viewer']);
function validMember(body) {
  const email = text(body.email, 'Email', 254).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(422, 'Enter a valid email');
  if (!teamRoles.has(body.role)) fail(422, 'Unknown team role');
  return { email, role: body.role };
}
function checkMemberEmail(email, id) {
  if (db.prepare('SELECT id FROM team WHERE email=? AND id<>?').get(email, id)) {
    fail(409, 'That email is already recorded');
  }
}

route('GET', '/api/team', () => db.prepare('SELECT * FROM team ORDER BY created DESC, id').all());
route('POST', '/api/team', jsonBody(({ body }) => {
  const member = validMember(body);
  const row = { id: randomUUID(), ...member, status: 'recorded', created: now() };
  return receipted('team.create', row.id, { role: row.role }, () => {
    checkMemberEmail(row.email, row.id);
    db.prepare('INSERT INTO team(id,email,role,status,created) VALUES(?,?,?,?,?)')
      .run(row.id, row.email, row.role, row.status, row.created);
    return created(row);
  });
}));
route('PUT', '/api/team/:id', jsonBody(({ body, params: { id } }) => {
  const payload = {};
  return receipted('team.update', id, payload, () => {
    const existing = db.prepare('SELECT * FROM team WHERE id=?').get(id);
    if (!existing) fail(404, 'Team record not found');
    const member = validMember({ ...existing, ...body });
    checkMemberEmail(member.email, id);
    payload.role = member.role;
    db.prepare('UPDATE team SET email=?, role=? WHERE id=?').run(member.email, member.role, id);
    return { ...existing, ...member };
  });
}));
route('DELETE', '/api/team/:id', ({ params: { id } }) => {
  return receipted('team.delete', id, {}, () => {
    if (!db.prepare('DELETE FROM team WHERE id=?').run(id).changes) fail(404, 'Team record not found');
    return { deleted: true };
  });
});

/* --- deterministic local jobs --- */
const jobTypes = new Map([
  ['selftest', { label: 'Run self-tests', run: () => {
    const checks = runSelftest();
    return { pass: checks.passed === checks.total, log: `${checks.passed} of ${checks.total} self-checks passed.` };
  } }],
  ['receipts', { label: 'Verify receipt chain', run: () => {
    const chain = verifyChain();
    return { pass: chain.ok, log: chain.ok ? `Verified ${chain.links} receipts.` : `First broken receipt: ${chain.at}.` };
  } }],
  ['catalog', { label: 'Check template links', run: () => {
    const valid = catalog.flagships.filter(flagship => catalogById.has(flagship.template)).length;
    return { pass: valid === catalog.flagships.length, log: `${valid} of ${catalog.flagships.length} flagship links resolved.` };
  } }],
]);
route('GET', '/api/jobs', () => db.prepare('SELECT * FROM jobs ORDER BY created DESC, id').all());
route('POST', '/api/jobs/:kind/run', ({ params: { kind } }) => {
  const job = jobTypes.get(kind);
  if (!job) fail(404, 'Unknown local job');
  const id = randomUUID();
  const started = now();
  const result = job.run();
  const row = { id, kind, label: job.label, status: result.pass ? 'completed' : 'failed', log: result.log, created: started, finished: now() };
  return receipted('job.run', id, { kind, status: row.status }, () => {
    db.prepare('INSERT INTO jobs(id,kind,label,status,log,created,finished) VALUES(?,?,?,?,?,?,?)')
      .run(row.id, row.kind, row.label, row.status, row.log, row.created, row.finished);
    return created(row);
  });
});

/* ------------------------------------------------------------------ stub responder */

/**
 * Deliberately not a language model. WebLLM weights are not bundled, so the
 * server answers with a deterministic local reply and says so in the text.
 */
function stubReply(prompt, model) {
  const words = prompt.trim().split(/\s+/).filter(Boolean).length;
  const first = prompt.trim().split(/[.!?\n]/)[0].slice(0, 140);
  const name = modelById.get(model)?.name || 'no model';
  return [
    `Local stub responder. No language model is loaded, so this is not model output: WebLLM weights are not bundled with this build (selected model: ${name}).`,
    '',
    `I received ${words} word${words === 1 ? '' : 's'}. Opening line: "${first}".`,
    '',
    'The conversation, model choice and prompt are stored in SQLite, so this transcript is real; only the generation is simulated. Wire the browser WebLLM runtime into this route to replace it.',
  ].join('\n');
}

/* ------------------------------------------------------------------ http server */

const staticFiles = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/core.js': ['core.js', 'text/javascript; charset=utf-8'],
  '/views-factory.js': ['views-factory.js', 'text/javascript; charset=utf-8'],
  '/views-runtime.js': ['views-runtime.js', 'text/javascript; charset=utf-8'],
  '/views-ai.js': ['views-ai.js', 'text/javascript; charset=utf-8'],
  '/views-workspace.js': ['views-workspace.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/catalog.json': ['catalog.json', 'application/json; charset=utf-8'],
};

const sourceAssets = new Map(catalog.sources.flatMap(source => [
  [`/source-docs/${source.id}.txt`, { source, file: source.readme, type: 'text/plain; charset=utf-8' }],
  ...(source.example ? [[`/source-examples/${source.id}/${source.example.filename}`, {
    source, file: source.example.path, type: 'application/wasm', digest: source.example.sha256,
  }]] : []),
]));

function sourceAsset({ source, file, digest }) {
  const base = path.join(root, source.path);
  let candidate;
  try { candidate = fs.realpathSync(path.join(base, file)); }
  catch (error) {
    if (error.code === 'ENOENT') fail(404, 'Source checkout missing. Run git submodule update --init.');
    throw error;
  }
  if (!candidate.startsWith(base + path.sep)) fail(404, 'Source file not available');
  const data = fs.readFileSync(candidate);
  if (digest && createHash('sha256').update(data).digest('hex') !== digest) {
    fail(409, 'The example differs from the pinned upstream file');
  }
  return data;
}

function idOf(ctx) {
  const id = ctx.params.id;
  if (!uuid(id)) fail(404, 'Project not found');
  return id;
}

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
    "connect-src 'self'", "frame-src https:", "object-src 'none'",
    "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '));
}

const discovery = createDiscovery({ routes, publicOrigin });

const server = http.createServer(async (req, res) => {
  securityHeaders(res);
  const started = performance.now();
  let requestRoute = 'unmatched';
  res.once('finish', () => {
    requestLog.push({method:req.method, route:requestRoute, status:res.statusCode, ms:Math.round(performance.now() - started), at:now()});
    if (requestLog.length > 100) requestLog.shift();
  });
  const head = req.method === 'HEAD';
  const method = head ? 'GET' : req.method;
  try {
    if (!['GET', 'HEAD', 'POST', 'PUT', 'DELETE'].includes(req.method)) fail(405, 'Method not allowed');

    const trusted = trustedOrigins();
    const requestHost = req.headers.host || '';
    if (!trusted.has(`http://${requestHost}`) && !trusted.has(`https://${requestHost}`)) {
      fail(421, 'Unknown Host header');
    }
    if (method !== 'GET' && req.headers.origin && !trusted.has(req.headers.origin)) {
      fail(403, 'Origin denied');
    }

    const url = new URL(req.url, `http://${requestHost}`);
    const pathname = url.pathname;

    if (pathname.startsWith('/api/')) {
      res.setHeader('X-Robots-Tag', 'noindex');
      checkAuth(req);
      const apiPath = pathname.replace(/^\/api\/extensions(?=\/|$)/, '/api/components');
      for (const entry of routes) {
        if (entry.method !== method) continue;
        const params = matchPattern(entry.pattern, apiPath);
        if (!params) continue;
        requestRoute = entry.pattern;
        const writes = method !== 'GET';
        const hasBody = Number(req.headers['content-length']) > 0 || !!req.headers['transfer-encoding'];
        const body = writes && (entry.requiredBody || hasBody) ? await readBody(req) : undefined;
        const context = { body, url, params };
        const prepared = entry.prepare ? await entry.prepare(context) : undefined;
        const invoke = () => {
          const result = entry.handler({ ...context, prepared });
          if (typeof result?.then === 'function') throw new Error('Route returned an asynchronous result');
          return result;
        };
        const out = writes ? transaction(invoke) : invoke();
        if (out?.[CREATED]) {
          return reply(res, 201, out.body, head);
        }
        return reply(res, 200, out, head);
      }
      fail(404, 'API route not found');
    }

    const page = method === 'GET' ? discovery(url, boundPort) : undefined;
    if (page) {
      requestRoute = pathname;
      if (page.noindex) res.setHeader('X-Robots-Tag', 'noindex');
      res.writeHead(200, {
        'Content-Type': page.contentType,
        'Content-Length': Buffer.byteLength(page.body),
        'Cache-Control': 'no-cache',
      });
      return res.end(head ? undefined : page.body);
    }

    const asset = sourceAssets.get(pathname);
    if (method === 'GET' && asset) {
      const body = sourceAsset(asset);
      res.writeHead(200, { 'Content-Type': asset.type, 'Content-Length': body.length, 'Cache-Control': 'no-cache' });
      return res.end(head ? undefined : body);
    }

    if (method === 'GET' && Object.hasOwn(staticFiles, pathname)) {
      if (pathname === '/') res.setHeader('X-Robots-Tag', 'noindex');
      const [file, type] = staticFiles[pathname];
      const body = fs.readFileSync(path.join(root, 'public', file));
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': body.length,
        'Cache-Control': 'no-cache',
      });
      return res.end(head ? undefined : body);
    }
    fail(404, 'Not found');
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (status === 500) console.error('[500]', req.method, req.url, error);
    return reply(res, status, { error: status === 500 ? 'Internal server error' : error.message }, head);
  }
});

server.on('error', error => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Set PORT to another value and try again.`);
  } else {
    console.error('Server error:', error.message);
  }
  process.exit(1);
});

server.listen(port, host, () => {
  boundPort = server.address().port;
  console.log(`Browasm unified runtime on http://${host}:${boundPort}`);
  console.log(`  database : ${dbPath}`);
  console.log(`  catalog  : ${catalog.templates.length} templates, ${catalog.flagships.length} flagships`);
  console.log(`  auth     : ${process.env.BROWASM_API_TOKEN ? 'bearer token required' : 'local only, no token'}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      clearInterval(workloadTimer);
      try { db.close(); } catch {}
      process.exit(0);
    });
  });
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import net from 'node:net';
import http from "node:http";
import { once } from "node:events";
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/* ------------------------------------------------------------------ harness */

/** Boot a server on port 0 and read the real port from its startup line. */
async function boot(env = {}) {
  const child = spawn(process.execPath, ['start.mjs'], {
    // z-ai stays off by default so the stub path is hermetic; a test that
    // wants the hosted backend passes BROWASM_ZAI=1 in env to opt in.
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', BROWASM_DB: ':memory:', BROWASM_ZAI: '0', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', d => { stdout += d; });
  child.stderr.on('data', d => { stderr += d; });

  const deadline = Date.now() + 8000;
  let port = null;
  while (Date.now() < deadline && port === null) {
    const match = stdout.match(/runtime on http:\/\/127\.0\.0\.1:(\d+)/);
    if (match) port = Number(match[1]);
    else if (child.exitCode !== null) break;
    else await new Promise(r => setTimeout(r, 25));
  }
  if (port === null) {
    child.kill();
    throw new Error(`server did not start. stdout=${stdout.trim()} stderr=${stderr.trim()}`);
  }
  const stopped = new Promise(resolve => child.once('exit', resolve));
  return {
    base: `http://127.0.0.1:${port}`,
    port,
    stderr: () => stderr,
    async stop() {
      if (child.exitCode === null) child.kill('SIGTERM');
      await stopped;
    },
  };
}

const json = (method, body, headers = {}) => ({
  method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body ?? {}),
});

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  }
  return JSON.stringify(value ?? null);
}
const sha = text => createHash('sha256').update(text, 'utf8').digest('hex');

/** Raw request, because fetch rewrites the Host header. */
function raw(port, lines) {
  return new Promise(resolve => {
    const socket = net.connect(port, '127.0.0.1', () => socket.write(lines.join('\r\n') + '\r\n\r\n'));
    let data = '';
    socket.on('data', chunk => { data += chunk; });
    socket.on('end', () => resolve(data));
    socket.setTimeout(2000, () => { socket.destroy(); resolve(data); });
  });
}

const config = { name: 'Test build', template: 'nova', theme: 'dark', accent: '#123456' };

/* ------------------------------------------------------------------ tests */

test('catalog, CRUD, notes, bookmarks, checksum and receipts', async () => {
  const srv = await boot();
  try {
    const catalog = await fetch(srv.base + '/api/catalog').then(r => r.json());
    assert.equal(catalog.templates.length, 105);
    assert.equal(catalog.flagships.length, 50);
    assert.equal(new Set(catalog.templates.map(t => t.category)).size, 30);
    assert.ok(catalog.flagships.every(f => catalog.templates.some(t => t.id === f.template)), 'flagship without template');
    assert.equal(catalog.sources.length, 12);
    assert.equal(new Set(catalog.sources.map(source => source.id)).size, 12);
    const pinned = catalog.sources.find(source => source.example);
    const sourceIds = catalog.sources.map(source => source.id);
    assert.equal((await fetch(srv.base + '/api/projects', json('POST', { ...config, sourceIds: ['unknown'] }))).status, 422);
    const sourceDoc = await fetch(srv.base + '/source-docs/' + pinned.id + '.txt');
    const fixture = await fetch(srv.base + '/source-examples/' + pinned.id + '/' + pinned.example.filename);
    if (fs.existsSync(path.join(pinned.path, pinned.example.path))) {
      assert.match(sourceDoc.headers.get('content-type'), /^text\/plain/);
      assert.match(await sourceDoc.text(), new RegExp(pinned.name, 'i'));
      assert.equal(fixture.headers.get('content-type'), 'application/wasm');
      assert.equal(createHash('sha256').update(Buffer.from(await fixture.arrayBuffer())).digest('hex'), pinned.example.sha256);
    } else {
      assert.equal(sourceDoc.status, 404);
      assert.equal(fixture.status, 404);
    }
    assert.equal((await fetch(srv.base + '/source-docs/not-a-source.txt')).status, 404);


    assert.equal((await fetch(srv.base + '/api/projects', json('POST', { ...config, template: 'nope' }))).status, 422);
    const created = await fetch(srv.base + '/api/projects', json('POST', { ...config, sourceIds }));
    assert.equal(created.status, 201);
    const { id, updated: firstUpdated } = await created.json();

    const edited = await fetch(srv.base + '/api/projects/' + id, json('PUT', { ...config, name: 'Edited' }));
    assert.equal(edited.status, 200);
    const { updated: editedUpdated } = await edited.json();
    assert.ok(editedUpdated > firstUpdated);
    assert.equal((await fetch(srv.base + '/api/projects/' + id + '/notes', json('PUT', { content: 'Saved note' }))).status, 200);
    assert.equal(await fetch(srv.base + '/api/projects/' + id + '/notes').then(r => r.json()).then(j => j.content), 'Saved note');

    const afterNote = await fetch(srv.base + '/api/projects/' + id).then(r => r.json());
    assert.ok(afterNote.updated > editedUpdated, 'notes write did not bump updated');

    assert.equal((await fetch(srv.base + '/api/projects/' + id + '/bookmarks', json('POST', { url: 'javascript:alert(1)' }))).status, 422);
    assert.equal((await fetch(srv.base + '/api/projects/' + id + '/bookmarks', json('POST', { url: 'https://user:pw@example.org' }))).status, 422);
    const mark = await fetch(srv.base + '/api/projects/' + id + '/bookmarks', json('POST', { url: 'https://example.org', title: 'Example' }));
    assert.equal(mark.status, 201);
    const bookmark = await mark.json();
    assert.equal(bookmark.title, 'Example');
    const afterBookmark = await fetch(srv.base + '/api/projects/' + id).then(r => r.json());
    assert.ok(afterBookmark.updated > afterNote.updated, 'bookmark write did not bump updated');

    const exported = await fetch(srv.base + '/api/projects/' + id + '/export').then(r => r.json());
    const { sha256, ...content } = exported;
    assert.equal(sha256, sha(canonical(content)), 'checksum does not match canonical content');
    assert.equal(content.id, id, 'checksum is not bound to the project id');
    assert.equal(content.notes, 'Saved note');
    assert.deepEqual(content.sources.map(source => source.id), sourceIds);
    assert.equal(content.sources.find(source => source.id === pinned.id).commit, pinned.commit);
    assert.equal(content.bookmarks.length, 1);

    // A second export with the same content must hash identically (key order stability).
    const again = await fetch(srv.base + '/api/projects/' + id + '/export').then(r => r.json());
    assert.equal(again.sha256, sha256);

    const chain = await fetch(srv.base + '/api/receipts/verify').then(r => r.json());
    assert.equal(chain.ok, true);
    assert.ok(chain.links >= 4, 'expected a receipt per write, saw ' + chain.links);

    assert.equal((await fetch(srv.base + '/api/projects/' + id + '/bookmarks/' + bookmark.id, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(srv.base + '/api/projects/' + id, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(srv.base + '/api/projects/' + id)).status, 404);
  } finally {
    await srv.stop();
  }
});

test('host allowlist blocks rebinding, origin check blocks cross-site writes', async () => {
  const srv = await boot();
  try {
    const body = JSON.stringify(config);
    const rebound = await raw(srv.port, [
      'POST /api/projects HTTP/1.1', 'Host: evil.example', 'Origin: http://evil.example',
      'Content-Type: application/json', `Content-Length: ${Buffer.byteLength(body)}`,
      'Connection: close', '', body,
    ]);
    assert.match(rebound, /^HTTP\/1\.1 421\b/, 'a foreign Host header must be refused');

    const crossSite = await fetch(srv.base + '/api/projects', json('POST', config, { Origin: 'https://evil.example' }));
    assert.equal(crossSite.status, 403);

    const sameOrigin = await fetch(srv.base + '/api/projects', json('POST', config, { Origin: srv.base }));
    assert.equal(sameOrigin.status, 201);

    const head = await fetch(srv.base + '/', { method: 'HEAD' });
    assert.equal(head.status, 200);
  } finally {
    await srv.stop();
  }
});

test('http hygiene: exact content type, no trailing route segments, method limits', async () => {
  const srv = await boot();
  try {
    const created = await fetch(srv.base + '/api/projects', json('POST', config)).then(r => r.json());
    const id = created.id;

    const wrongType = await fetch(srv.base + '/api/projects', {
      method: 'POST', headers: { 'Content-Type': 'application/jsonfoo' }, body: JSON.stringify(config),
    });
    assert.equal(wrongType.status, 415);

    const empty = await fetch(srv.base + '/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
    assert.equal(empty.status, 400);

    const huge = await fetch(srv.base + '/api/projects', json('POST', { ...config, pad: 'x'.repeat(70000) }));
    assert.equal(huge.status, 413);

    const extra = '00000000-0000-0000-0000-000000000000';
    assert.equal((await fetch(srv.base + `/api/projects/${id}/export/${extra}`)).status, 404);
    assert.equal((await fetch(srv.base + `/api/projects/${id}/notes/${extra}`)).status, 404);
    assert.equal((await fetch(srv.base + '/api/projects/not-a-uuid')).status, 404);
    assert.equal((await fetch(srv.base + '/api/projects', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 405);
  } finally {
    await srv.stop();
  }
});

test('workloads, manifests, extensions, chats and the self-test endpoint', async () => {
  const srv = await boot();
  try {
    const created = await fetch(srv.base + '/api/workloads', json('POST', {
      name: 'render node a', runtime: 'wasm', cpu: '1', memory: '512Mi', replicas: 2, command: 'serve --port 8080',
    }));
    assert.equal(created.status, 201);
    const workload = await created.json();
    assert.equal(workload.status, 'stopped');

    const started = await fetch(srv.base + `/api/workloads/${workload.id}/start`, json('POST', {})).then(r => r.json());
    assert.equal(started.status, 'running');
    assert.equal((await fetch(srv.base + `/api/workloads/${workload.id}/nope`, json('POST', {}))).status, 404);

    const manifests = await fetch(srv.base + '/api/manifests').then(r => r.json());
    assert.equal(manifests.count, 1);
    assert.match(manifests.yaml, /kind: Deployment/);
    assert.match(manifests.yaml, /replicas: 2/);
    for (const runtime of ['container', 'node', 'python']) {
      assert.equal((await fetch(srv.base + '/api/workloads', json('POST', { name: runtime, runtime }))).status, 201);
    }
    const allManifests = await fetch(srv.base + '/api/manifests').then(response => response.json());
    assert.equal(allManifests.count, 4);
    const docs = allManifests.yaml.split('\n---\n');
    const placeholders = docs.filter(doc => doc.includes('# PLACEHOLDER:'));
    assert.equal(placeholders.length, 2);
    for (const runtime of ['wasm', 'container']) {
      const doc = docs.find(doc => doc.includes(`- name: ${runtime}\n`));
      assert.match(doc, /# PLACEHOLDER:[^\n]+\n\s+image: replace-me\.invalid\/runtime:tag/);
    }
    assert.match(docs.find(doc => doc.includes('- name: node\n')), /image: node:22-alpine/);
    assert.match(docs.find(doc => doc.includes('- name: python\n')), /image: python:3\.12-slim/);


    const extensions = await fetch(srv.base + '/api/extensions').then(r => r.json());
    assert.equal(extensions.length, 40);
    assert.equal((await fetch(srv.base + '/api/extensions/vertical-tabs/install', json('POST', {}))).status, 200);
    const after = await fetch(srv.base + '/api/extensions').then(r => r.json());
    assert.equal(after.find(e => e.id === 'vertical-tabs').installed, true);

    const chat = await fetch(srv.base + '/api/chats', json('POST', { title: 'Audit', model: 'qwen2.5-1.5b' })).then(r => r.json());
    const reply = await fetch(srv.base + `/api/chats/${chat.id}/messages`, json('POST', { content: 'Summarise the notes.' }));
    assert.equal(reply.status, 201);
    const messages = (await reply.json()).messages;
    assert.equal(messages.length, 2);
    assert.equal(messages[0].role, 'user');
    assert.match(messages[1].content, /stub responder/i, 'the reply must admit it is a stub');
    assert.equal((await fetch(srv.base + `/api/chats/${chat.id}/messages`, json('POST', { content: '   ' }))).status, 422);

    const preset = await fetch(srv.base + '/api/presets', json('POST', { name: 'Review', body: '{{input}}' })).then(r => r.json());
    const changed = await fetch(srv.base + '/api/presets', json('POST', { id: preset.id, name: 'Review', body: 'Review {{input}}' }));
    assert.equal(changed.status, 200);
    assert.equal((await changed.json()).id, preset.id);

    const self = await fetch(srv.base + '/api/selftest').then(r => r.json());
    assert.equal(self.total, 10);
    assert.equal(self.passed, self.total, 'self-test reported a failure: ' + JSON.stringify(self.results.filter(r => !r.pass)));

    const stats = await fetch(srv.base + '/api/stats').then(r => r.json());
    assert.equal(stats.chain.ok, true);
    assert.equal(stats.counts.workloads, 4);
  } finally {
    await srv.stop();
  }
});

test('receipt chain detects tampering with an earlier row', async () => {
  const dbPath = path.join(os.tmpdir(), `browasm-test-${Date.now()}.db`);
  const srv = await boot({ BROWASM_DB: dbPath });
  try {
    for (const name of ['one', 'two', 'three']) {
      await fetch(srv.base + '/api/projects', json('POST', { ...config, name }));
    }
    const before = await fetch(srv.base + '/api/receipts/verify').then(r => r.json());
    assert.equal(before.ok, true);
    assert.equal(before.links, 3);

    await srv.stop();

    const db = new DatabaseSync(dbPath);
    db.prepare("UPDATE receipts SET action='project.tampered' WHERE seq=1").run();
    db.close();

    const reopened = await boot({ BROWASM_DB: dbPath });
    try {
      const after = await fetch(reopened.base + '/api/receipts/verify').then(r => r.json());
      assert.equal(after.ok, false, 'tampering was not detected');
      assert.equal(after.at, 1);
    } finally {
      await reopened.stop();
    }
  } finally {
    await srv.stop().catch(() => {});
    for (const suffix of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(dbPath + suffix); } catch {}
    }
  }
});

test('optional bearer token gate', async () => {
  const srv = await boot({ BROWASM_API_TOKEN: 'test-only-token' });
  try {
    assert.equal((await fetch(srv.base + '/api/projects')).status, 401);
    assert.equal((await fetch(srv.base + '/api/projects', { headers: { Authorization: 'Bearer wrong-token-xx' } })).status, 401);
    assert.equal((await fetch(srv.base + '/api/projects', { headers: { Authorization: 'Bearer test-only-token' } })).status, 200);
    assert.equal((await fetch(srv.base + '/')).status, 200, 'static files stay available');
  } finally {
    await srv.stop();
  }
});

test('version guard runs before SQLite and upgrades existing databases without losing data', async () => {
  const source = fs.readFileSync(new URL('./start.mjs', import.meta.url), 'utf8');
  const guard = source.indexOf('process.exit(1)');
  assert.ok(guard > 0 && guard < source.indexOf("await import('./server.mjs')"));
  if (process.env.BROWASM_TEST_NODE20) {
    const run = spawnSync(process.env.BROWASM_TEST_NODE20, ['start.mjs'], { encoding: 'utf8', timeout: 5000 });
    assert.equal(run.status, 1);
    assert.equal(run.stdout, '');
    assert.match(run.stderr, /^Browasm requires Node 22\.13 or newer \(running 20\.\d+\.\d+\)\.\n$/);
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browasm-upgrade-'));
  const dbPath = path.join(dir, 'legacy.db');
  const id = '00000000-0000-0000-0000-000000000001';
  const stamp = '2026-01-01T00:00:00.000Z';
  const legacy = new DatabaseSync(dbPath);
  legacy.exec(`CREATE TABLE projects(id TEXT PRIMARY KEY, config TEXT NOT NULL, updated TEXT NOT NULL);
    CREATE TABLE project_notes(project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, content TEXT NOT NULL DEFAULT '');
    CREATE TABLE project_bookmarks(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, url TEXT NOT NULL, title TEXT NOT NULL, created TEXT NOT NULL);
    CREATE TABLE chats(id TEXT PRIMARY KEY, model TEXT NOT NULL, title TEXT NOT NULL, messages TEXT NOT NULL, updated TEXT NOT NULL);`);
  legacy.prepare('INSERT INTO projects VALUES(?,?,?)').run(id, JSON.stringify(config), stamp);
  legacy.prepare('INSERT INTO project_notes VALUES(?,?)').run(id, 'Legacy note');
  legacy.prepare('INSERT INTO project_bookmarks VALUES(?,?,?,?,?)').run(id, id, 'https://example.org/', 'Legacy bookmark', stamp);
  legacy.prepare('INSERT INTO chats VALUES(?,?,?,?,?)').run(id, 'legacy-model', 'Legacy chat', JSON.stringify([
    { role:'user', content:'Original prompt' }, { role:'assistant', content:'Original demo message' },
  ]), stamp);
  legacy.close();
  let srv;
  try {
    srv = await boot({ BROWASM_DB: dbPath });
    const project = await fetch(srv.base + '/api/projects/' + id + '/export').then(r => r.json());
    assert.equal(project.notes, 'Legacy note');
    assert.equal(project.bookmarks[0].title, 'Legacy bookmark');
    const messages = await fetch(srv.base + '/api/chats/' + id + '/messages').then(r => r.json());
    assert.deepEqual(messages.map(message => message.content), ['Original prompt', 'Original demo message']);
    await srv.stop();
    srv = await boot({ BROWASM_DB: dbPath });
    assert.equal((await fetch(srv.base + '/api/chats/' + id + '/messages').then(r => r.json())).length, 2);
    assert.equal((await fetch(srv.base + '/api/projects/' + id, { method:'DELETE' })).status, 200);
    const check = new DatabaseSync(dbPath);
    try {
      const row = check.prepare('SELECT (SELECT count(*) FROM project_notes) + (SELECT count(*) FROM project_bookmarks) AS orphans').get();
      assert.equal(row.orphans, 0);
    } finally { check.close(); }
  } finally {
    if (srv) await srv.stop();
    fs.rmSync(dir, { recursive:true, force:true });
  }
});

test('resources, analytics, and diagnostics read actual local state', async () => {
  const srv = await boot();
  const get = path => fetch(srv.base + '/api/' + path).then(response => response.json());
  try {
    const resources = await get('resources');
    assert.equal(resources.source.license, 'CC0-1.0');
    assert.equal(resources.entries.length, 50);
    assert.equal(resources.sections.length, 4);
    assert.equal(new Set(resources.entries.map(row => row.url)).size, 50);
    assert.equal((await fetch(srv.base + '/api/db/sqlite_master')).status, 404);
    assert.equal((await get('db/tables')).length, 13);
    assert.deepEqual(await get('analytics'), { projectsByTemplate:[], receiptsByDay:[], workloadsByStatus:[] });
    const response = await fetch(srv.base + '/api/projects', json('POST', config));
    assert.equal(response.status, 201);
    assert.deepEqual((await get('analytics')).projectsByTemplate, [{ label:'nova', count:1 }]);
    assert.equal((await get('db/projects')).total, 1);
    const log = await get('logs');
    assert.ok(log.some(row => row.method === 'POST' && row.route === '/api/projects' && row.status === 201));
    assert.ok(log.every(row => !('body' in row) && !('headers' in row)));
  } finally { await srv.stop(); }
});

test('release records, roster changes, and local jobs persist with one receipt each', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browasm-v21-'));
  const env = { BROWASM_DB:path.join(dir, 'workspace.db') };
  let srv = await boot(env);
  const req = (route, opts) => fetch(srv.base + '/api/' + route, opts);
  const get = route => req(route).then(response => response.json());
  try {
    const project = await req('projects', json('POST', config)).then(response => response.json());
    const bundle = await get('projects/' + project.id + '/export');
    const recorded = await req('projects/' + project.id + '/release', { method:'POST' });
    assert.equal(recorded.status, 201);
    const release = await recorded.json();
    assert.equal(release.sha256, bundle.sha256);
    assert.ok(!Object.hasOwn(release, 'url'));
    const memberResponse = await req('team', json('POST', { email:'owner@example.org', role:'owner' }));
    assert.equal(memberResponse.status, 201);
    const member = await memberResponse.json();
    assert.equal((await req('team', json('POST', { email:'Owner@example.org', role:'viewer' }))).status, 409);
    assert.equal((await req('team/' + member.id, json('PUT', { role:'editor' }))).status, 200);
    const job = await req('jobs/selftest/run', { method:'POST' });
    assert.equal(job.status, 201);
    assert.match((await job.json()).log, /10 of 10/);
    assert.equal((await req('jobs/unknown/run', { method:'POST' })).status, 404);
    await srv.stop();
    srv = await boot(env);
    assert.equal((await get('projects'))[0].id, project.id);
    assert.equal((await get('releases'))[0].sha256, bundle.sha256);
    assert.equal((await get('team'))[0].role, 'editor');
    assert.equal((await get('jobs'))[0].status, 'completed');
    assert.equal((await get('receipts/verify')).links, 5);
    assert.equal((await req('team/' + member.id, { method:'DELETE' })).status, 200);
    assert.equal((await req('releases/' + release.id, { method:'DELETE' })).status, 200);
    assert.deepEqual(await get('team'), []);
    assert.deepEqual(await get('releases'), []);
  } finally {
    await srv.stop();
    fs.rmSync(dir, { recursive:true, force:true });
  }
});

test('a blocked receipt rolls back a project write and successful retry commits once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browasm-receipt-rollback-'));
  let srv;
  let db;
  try {
    const dbPath = path.join(dir, 'workspace.db');
    srv = await boot({ BROWASM_DB: dbPath });
    db = new DatabaseSync(dbPath);
    db.exec(`CREATE TRIGGER blocked_receipt BEFORE INSERT ON receipts
      BEGIN SELECT RAISE(ABORT, 'blocked receipt for rollback test'); END`);
    const post = () => fetch(srv.base + '/api/projects', json('POST', config));
    const count = db.prepare('SELECT (SELECT count(*) FROM projects) projects, (SELECT count(*) FROM receipts) receipts');
    const rejected = await post();
    assert.equal(rejected.status, 500);
    assert.deepEqual({ ...count.get() }, { projects: 0, receipts: 0 });

    db.exec('DROP TRIGGER blocked_receipt');
    const successful = await post();
    assert.equal(successful.status, 201);
    assert.deepEqual({ ...count.get() }, { projects: 1, receipts: 1 });
    const project = await successful.json();
    const receipt = db.prepare('SELECT action, subject FROM receipts').get();
    assert.deepEqual({ ...receipt }, { action: 'project.create', subject: project.id });
  } finally {
    db?.close();
    if (srv) await srv.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('malformed or incomplete bodies do not acquire the SQLite write lock', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browasm-body-before-transaction-'));
  let srv;
  let db;
  let pending;
  try {
    const dbPath = path.join(dir, 'workspace.db');
    srv = await boot({ BROWASM_DB: dbPath });
    db = new DatabaseSync(dbPath);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [type, body, status] of [
        ['text/plain', '{}', 415],
        ['application/json', '\x7b', 400],
        ['application/json', JSON.stringify({ text: 'x'.repeat(66000) }), 413],
      ]) {
        const response = await fetch(srv.base + '/api/projects', {
          method: 'POST', headers: { 'Content-Type': type }, body,
          signal: AbortSignal.timeout(2500),
        });
        assert.equal(response.status, status);
      }
    } finally { db.exec('ROLLBACK'); }

    const payload = JSON.stringify(config);
    pending = await new Promise((resolve, reject) => {
      const socket = net.connect(srv.port, '127.0.0.1', () => {
        const headers = ['POST /api/projects HTTP/1.1', `Host: 127.0.0.1:${srv.port}`,
          'Content-Type: application/json', `Content-Length: ${Buffer.byteLength(payload)}`,
          'Connection: close', '', ''].join('\r\n');
        socket.write(headers + payload[0], () => resolve(socket));
      });
      socket.once('error', reject);
    });
    const independent = await fetch(srv.base + '/api/projects', {
      ...json('POST', { ...config, name: 'Independent project' }), signal: AbortSignal.timeout(2500),
    });
    assert.equal(independent.status, 201);
    assert.equal(db.prepare('SELECT count(*) n FROM projects').get().n, 1);
  } finally {
    pending?.destroy();
    db?.close();
    if (srv) await srv.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('local WASM lifecycle runs arithmetic, samples progress, and stops', async () => {
  const srv = await boot();
  try {
    const create = data => fetch(srv.base + '/api/workloads', json('POST', data));
    assert.equal((await create({ name:'Bad module', runtime:'node', module:'add' })).status, 422);
    const created = await create({ name:'Local multiply', runtime:'wasm', module:'multiply' });
    assert.equal(created.status, 201);
    const item = await created.json();
    assert.equal(item.execution.mode, 'local-wasm');
    const action = async name => {
      const response = await fetch(`${srv.base}/api/workloads/${item.id}/${name}`, { method:'POST' });
      assert.equal(response.status, 200);
      return response.json();
    };
    const start = await action('start');
    assert.equal(start.execution.sample.result, 2);
    let current;
    const deadline = Date.now() + 4500;
    while (Date.now() < deadline) {
      current = (await fetch(srv.base + '/api/workloads').then(response => response.json()))[0];
      if (current.execution.sample?.executions >= 2) break;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    assert.ok(current.execution.sample?.executions >= 2);
    assert.equal(current.execution.sample.result, current.execution.sample.executions * 2);
    assert.equal((await action('restart')).execution.sample.executions, 1);
    const stop = await action('stop');
    assert.equal(stop.status, 'stopped');
    assert.equal(stop.execution.sample, null);
    assert.equal((await fetch(srv.base + '/api/receipts/verify').then(response => response.json())).links, 4);
  } finally { await srv.stop(); }
});

test('configured inference uses the loopback model and records replies only on success', async () => {
  const requests = [];
  let succeed = true;
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  let received;
  const incoming = new Promise(resolve => { received = resolve; });
  const model = http.createServer(async (request, response) => {
    let body = '';
    request.setEncoding('utf8');
    for await (const piece of request) body += piece;
    requests.push({ path: request.url, body: JSON.parse(body) });
    if (requests.length === 1) { received(); await waiting; }
    if (!succeed) { response.writeHead(404); response.end('{}'); return; }
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ message: { role:'assistant', content:'reply from loopback fixture' } }));
  });
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  let srv;
  try {
    srv = await boot({ BROWASM_OLLAMA_MODEL:'test-model', BROWASM_OLLAMA_PORT:String(model.address().port) });
    const req = (path, options) => fetch(srv.base + '/api/' + path, options);
    const get = path => req(path).then(response => response.json());
    assert.deepEqual((await get('health')).inference, { provider:'ollama', mode:'ollama', model:'test-model' });
    const chat = await req('chats', json('POST', { title:'Live chat' })).then(response => response.json());
    const path = `chats/${chat.id}/messages`;
    const pending = req(path, json('POST', { content:'First prompt' }));
    await incoming;
    const unrelated = await req('projects', { ...json('POST', config), signal:AbortSignal.timeout(2500) });
    assert.equal(unrelated.status, 201);
    assert.equal((await req(path, json('POST', { content:'Overlapping prompt' }))).status, 409);
    release();
    const first = await pending;
    assert.equal(first.status, 201);
    const turn = await first.json();
    assert.equal(turn.mode, 'ollama');
    assert.equal(turn.messages[1].provider, 'ollama');
    assert.equal(turn.messages[1].model, 'test-model');
    assert.equal(requests[0].path, '/api/chat');
    assert.equal(requests[0].body.stream, false);
    assert.equal(requests[0].body.model, 'test-model');

    succeed = false;
    assert.equal((await req(path, json('POST', { content:'Second prompt' }))).status, 502);
    assert.deepEqual((await get(path)).map(row => row.content), ['First prompt', 'reply from loopback fixture']);
    assert.deepEqual(requests[1].body.messages.map(row => row.role), ['user', 'assistant', 'user']);
    assert.equal((await get('receipts/verify')).links, 3);
  } finally {
    release();
    if (srv) await srv.stop();
    await new Promise(resolve => model.close(resolve));
  }
});

test('configured Z.ai records provider provenance and removes reply files', {
  skip: process.platform === 'win32' ? 'fixture uses a POSIX launcher' : false,
}, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browasm-zai-fixture-'));
  fs.writeFileSync(path.join(dir, 'z-ai'), `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args.includes('--model')) process.exit(3);
const prompt = args[args.indexOf('--prompt') + 1];
if (prompt === 'time out') {
  process.on('SIGTERM', () => {});
  setInterval(() => {}, 1000);
} else if (prompt === 'fail') {
  console.error('private provider detail');
  process.exitCode = 2;
} else {
  const result = { choices: [{ message: { content: 'Fixture reply' } }] };
  if (prompt === 'with model') result.model = 'glm-observed';
  fs.writeFileSync(args[args.indexOf('--output') + 1], JSON.stringify(result));
}
`, { mode: 0o700 });
  const env = {
    PATH: dir + path.delimiter + process.env.PATH,
    TMPDIR: dir,
    BROWASM_ZAI_MODEL: 'ignored-legacy-model',
  };
  let srv;
  try {
    srv = await boot({ ...env, BROWASM_ZAI: '' });
    const health = () => fetch(srv.base + '/api/health').then(r => r.json());
    assert.equal((await health()).inference.mode, 'stub');
    await srv.stop();
    srv = await boot({ ...env, BROWASM_ZAI: '1', BROWASM_ZAI_TIMEOUT_MS: '800' });
    assert.deepEqual((await health()).inference, {
      provider: 'zai', mode: 'zai', model: null, modelSource: 'provider',
    });
    const chat = await fetch(srv.base + '/api/chats', json('POST', { title: 'Fixture turn' })).then(r => r.json());
    assert.ok(chat.id);
    const endpoint = srv.base + '/api/chats/' + chat.id + '/messages';
    for (const [content, model] of [['with model', 'glm-observed'], ['without model', null]]) {
      const response = await fetch(endpoint, json('POST', { content }));
      assert.equal(response.status, 201);
      const turn = await response.json();
      assert.equal(turn.messages.at(-1).model, model);
      assert.equal(turn.messages.at(-1).provider, 'zai');
      assert.deepEqual(fs.readdirSync(dir), ['z-ai']);
    }
    const receiptsBefore = await fetch(srv.base + '/api/receipts').then(r => r.json());
    for (const [content, expected] of [['fail', 'Z-AI CLI failed to complete the turn'], ['time out', 'Z-AI inference timed out']]) {
      const response = await fetch(endpoint, json('POST', { content }));
      assert.equal(response.status, 502);
      assert.equal((await response.json()).error, expected);
      assert.deepEqual(fs.readdirSync(dir), ['z-ai']);
    }
    assert.equal((await fetch(endpoint).then(r => r.json())).length, 4);
    assert.deepEqual(await fetch(srv.base + '/api/receipts').then(r => r.json()), receiptsBefore);
  } finally {
    await srv?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the container health probe works with the deployment Host and API token', async () => {
  for (const origins of ['', 'https://browasm.example']) {
    for (const token of ['', 'fixture-token']) {
      const env = { BROWASM_ORIGINS: origins, BROWASM_API_TOKEN: token };
      const srv = await boot(env);
      try {
        const probe = spawnSync(process.execPath, ['healthcheck.mjs'], {
          env: { ...process.env, ...env, PORT: String(srv.port) },
          encoding: 'utf8', timeout: 5000,
        });
        assert.equal(probe.status, 0, probe.stderr);
      } finally {
        await srv.stop();
      }
    }
  }
});

test('the z-ai SDK backend serves real replies when enabled and the CLI is present', { concurrency: false }, async t => {
  if (process.env.BROWASM_TEST_LIVE_ZAI !== '1') {
    t.skip('set BROWASM_TEST_LIVE_ZAI=1 with a configured CLI to run hosted inference');
    return;
  }
  let zaiBin;
  try { zaiBin = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['z-ai'], { encoding: 'utf8' }).stdout.trim().split(/\r?\n/)[0]; }
  catch { zaiBin = ''; }
  assert.ok(zaiBin, 'z-ai CLI is required for the opted-in live test');

  const srv = await boot({ BROWASM_ZAI: '1', BROWASM_ZAI_TIMEOUT_MS: '60000' });
  try {
    const health = await fetch(srv.base + '/api/health').then(r => r.json());
    assert.equal(health.inference.provider, 'zai');
    assert.equal(health.inference.mode, 'zai');
    const chat = await fetch(srv.base + '/api/chats', json('POST', { title: 'Live z-ai', model: 'qwen2.5-1.5b' })).then(r => r.json());
    const turn = await fetch(srv.base + `/api/chats/${chat.id}/messages`, json('POST', { content: 'Reply with exactly: ZAI_LIVE' }));
    assert.equal(turn.status, 201, 'a real backend should return 201, not 502');
    const body = await turn.json();
    assert.equal(body.mode, 'zai');
    assert.equal(body.messages[1].provider, 'zai');
    assert.ok(body.messages[1].content.trim().length > 0, 'the reply must be a real, non-empty string');
    assert.doesNotMatch(body.messages[1].content, /stub responder/i, 'a real backend must not emit the stub disclaimer');
  } finally {
    await srv.stop();
  }
});

test('a receipt payload edited to non-JSON is reported, not thrown', async () => {
  const dbPath = path.join(os.tmpdir(), `browasm-payload-${Date.now()}.db`);
  const srv = await boot({ BROWASM_DB: dbPath });
  try {
    await fetch(srv.base + '/api/projects', json('POST', { ...config, name: 'Payload probe' }));
    assert.equal((await fetch(srv.base + '/api/receipts/verify').then(r => r.json())).ok, true);
    await srv.stop();

    const db = new DatabaseSync(dbPath);
    db.prepare("UPDATE receipts SET payload='not-json{' WHERE seq=1").run();
    db.close();

    const reopened = await boot({ BROWASM_DB: dbPath });
    try {
      const res = await fetch(reopened.base + '/api/receipts/verify');
      assert.equal(res.status, 200, 'a corrupt payload must not become a 500');
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.equal(body.at, 1);
      assert.match(body.reason, /JSON/i);
    } finally {
      await reopened.stop();
    }
  } finally {
    await srv.stop().catch(() => {});
    for (const suffix of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(dbPath + suffix); } catch {}
    }
  }
});

test('public discovery keeps deployment metadata and workspace API auth separate', async () => {
  const local = await boot();
  try {
    const about = await fetch(local.base + '/about');
    assert.equal(about.headers.get('x-robots-tag'), 'noindex');
    assert.match(await about.text(), /<h1>About Browasm<\/h1>/);
    assert.match(await fetch(local.base + '/robots.txt').then(r => r.text()), /Disallow: \//);
    assert.doesNotMatch(await fetch(local.base + '/sitemap.xml').then(r => r.text()), /<loc>/);
  } finally { await local.stop(); }

  const origin = 'https://browasm.example';
  const srv = await boot({
    BROWASM_PUBLIC_ORIGIN: origin, BROWASM_ORIGINS: origin, BROWASM_API_TOKEN: 'fixture-token',
  });
  const get = (pathname, method = 'GET') => new Promise((resolve, reject) => {
    const request = http.request(srv.base + pathname, { method, headers: { Host: 'browasm.example' } }, response => {
      const parts = [];
      response.on('data', part => parts.push(part));
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(parts) }));
      response.on('error', reject);
    });
    request.on('error', reject);
    request.setTimeout(3000, () => request.destroy(new Error('Public request timed out')));
    request.end();
  });
  const text = async pathname => {
    const response = await get(pathname);
    assert.equal(response.status, 200, pathname);
    return response.body.toString('utf8');
  };
  try {
    const spec = JSON.parse(fs.readFileSync(new URL('./spec/browasm-spec.json', import.meta.url), 'utf8'));
    const sitemap = await text('/sitemap.xml');
    assert.equal([...sitemap.matchAll(/<loc>/g)].length, 24);
    for (const { path: pathname, indexable } of spec.publicPages) {
      const response = await get(pathname);
      assert.equal(response.status, 200, pathname);
      assert.equal(response.headers['x-robots-tag'], indexable ? undefined : 'noindex', pathname);
      const html = response.body.toString('utf8');
      assert.equal([...html.matchAll(/<h1>/g)].length, 1, pathname);
      assert.ok(html.includes('href="' + origin + pathname + '"'), pathname);
      assert.match(html, /<meta name="description" content="[^"]+"/);
      assert.match(html, /<meta property="og:image" content="https:\/\/browasm\.example\/browasm-social\.png"/);
      const schema = JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]);
      assert.equal(schema.url, origin + pathname);
      assert.equal(sitemap.includes('<loc>' + origin + pathname + '</loc>'), indexable, pathname);
    }
    const head = await get('/about', 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(head.body.length, 0);
    assert.ok(Number(head.headers['content-length']) > 0);
    const image = await get('/browasm-social.png');
    assert.equal(image.headers['content-type'], 'image/png');
    assert.equal(image.body.readUInt32BE(16), 1200);
    assert.equal(image.body.readUInt32BE(20), 630);

    const robots = await text('/robots.txt');
    for (const agent of ['Googlebot', 'Bingbot', 'GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) {
      assert.ok(robots.includes('User-agent: ' + agent + '\n'), agent);
    }
    assert.ok(robots.includes('Sitemap: ' + origin + '/sitemap.xml'));
    assert.match(await text('/robots.ts'), /export function robots/);
    assert.match(await text('/sitemap.ts'), /export function sitemap/);
    for (const slug of ['index', 'how-to', 'tutorials', 'crawlers-and-llms']) {
      const path = '/llms.mdx/docs/' + slug + '/content.md';
      assert.match(await text(path), /^# /);
      assert.ok((await text('/llms.txt')).includes(origin + path));
    }
    assert.match(await text('/llms-full.txt'), /# API reference/);
    const { reads } = JSON.parse(await text('/catalog/reads.json'));
    const { intents } = JSON.parse(await text('/catalog/intents.json'));
    assert.deepEqual([...reads, ...intents].map(entry => entry.id).sort(),
      spec.routes.map(({ method, path }) => method.toLowerCase() + ':' + path).sort());
    assert.ok(intents.every(intent => intent.receipt));
    const errors = JSON.parse(await text('/catalog/errors.json'));
    assert.equal(errors.codes['421'].httpStatus, 421);
    assert.ok(errors.chain_errors.includes('invalid payload JSON'));

    const index = JSON.parse(await text('/code/index.json'));
    const search = JSON.parse(await text('/code/search.json?q=wasm'));
    assert.ok(search.matches.length > 0 && search.matches.length <= 50);
    for (const entry of index.files) {
      const source = await get(entry.url);
      assert.equal(source.status, 200);
      assert.equal(sha(source.body), entry.sha256, entry.path);
    }
    assert.equal((await get('/code/raw/server.mjs')).status, 404);
    assert.equal((await get('/code/raw/%2e%2e%2f.env')).status, 404);
    assert.equal((await get('/api/projects')).status, 401);
    assert.equal((await get('/')).headers['x-robots-tag'], 'noindex');
  } finally { await srv.stop(); }
});

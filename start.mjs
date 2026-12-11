/**
 * Entry point. The version guard must run before node:sqlite is imported,
 * because importing it on an older Node throws before any of our code runs.
 */
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Browasm requires Node 22.13 or newer (running ${process.versions.node}).`);
  process.exit(1);
}
const command = process.argv[2];
if (command === '--write-spec' || command === '--check-spec') {
  await generateSpec(command === '--check-spec');
} else if (command === '--check-sources') {
  await checkSources();
} else {
  await import('./server.mjs');
}

async function checkSources() {
  const { existsSync, readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { execFileSync } = await import('node:child_process');
  const { createHash } = await import('node:crypto');
  const root = fileURLToPath(new URL('.', import.meta.url));
  const sources = JSON.parse(readFileSync(new URL('public/catalog.json', import.meta.url))).sources;
  const git = (...args) => execFileSync('git', args, {cwd:root, encoding:'utf8'}).trim();
  const index = new Map(git('ls-files', '--stage', 'vendor').split('\n').filter(Boolean).map(line => {
    const [entry, path] = line.split('\t');
    return [path, entry.split(' ')];
  }));

  for (const source of sources) {
    const [mode, revision] = index.get(source.path) || [];
    if (mode !== '160000' || revision !== source.commit ||
        git('config', '-f', '.gitmodules', '--get', `submodule.${source.id}.path`) !== source.path ||
        git('config', '-f', '.gitmodules', '--get', `submodule.${source.id}.url`) !== source.repository) {
      throw new Error(`Invalid source pin for ${source.name}`);
    }
    if (!existsSync(new URL(source.path + '/.git', import.meta.url))) {
      throw new Error(`Missing ${source.name} checkout. Run git submodule update --init.`);
    }
    if (git('-C', source.path, 'rev-parse', 'HEAD') !== source.commit ||
        git('-C', source.path, 'status', '--short', '--untracked-files=no')) {
      throw new Error(`Source checkout differs from the archive revision: ${source.name}`);
    }
    for (const path of [source.readme, source.buildFile, ...source.licenses]) {
      if (!existsSync(new URL(`${source.path}/${path}`, import.meta.url))) throw new Error(`Missing ${source.name} source file: ${path}`);
    }
    if (!source.example) continue;
    const example = source.example;
    const bytes = readFileSync(new URL(`${source.path}/${example.path}`, import.meta.url));
    if (createHash('sha256').update(bytes).digest('hex') !== example.sha256) throw new Error(`Modified example: ${source.name}`);
    const module = new WebAssembly.Module(bytes);
    if (WebAssembly.Module.imports(module).length) throw new Error(`Unexpected host imports: ${source.name}`);
    const args = example.operandType === 'i64' ? example.arguments.map(value => BigInt(value)) : example.arguments;
    if (String(new WebAssembly.Instance(module).exports[example.export](...args)) !== example.result) {
      throw new Error(`Unexpected example result: ${source.name}`);
    }
  }
  console.log(`Verified ${sources.length} pinned sources and ${sources.filter(source => source.example).length} WASM examples.`);
}

async function generateSpec(checkOnly) {
  const {readFileSync, writeFileSync} = await import('node:fs');
  const {DatabaseSync} = await import('node:sqlite');
  const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
  const output = new URL('spec/browasm-spec.json', import.meta.url);
  const sources = {server:read('server.mjs'), app:read('public/app.js'), css:read('public/style.css')};

  const fileMap = {
    'start.mjs':'Runtime floor, startup and spec generation',
    'server.mjs':'SQLite schema, migration, domain logic and HTTP route table',
    'package.json':'Node engines and npm entry points',
    '.nvmrc':'Default development Node major',
    '.gitmodules':'Upstream source repositories at archived revisions',
    '.env.example':'Local runtime configuration examples',
    '.gitignore':'Ignore local databases and environment overrides',
    'LICENSE':'MIT license',
    'README.md':'Setup, capability states, API, migration and audit notes',
    'public/index.html':'Workspace shell, palette and accessible dialogs',
    'public/style.css':'Theme tokens and responsive layout',
    'public/app.js':'Hash router, all fifteen views and client behavior',
    'public/catalog.json':'Factory templates, flagship links, components, models and prompt defaults',
    'smoke.test.mjs':'Seven integration tests',
    '.github/workflows/ci.yml':'Node 22 and 24 test matrix',
    'spec/browasm-spec.json':'Generated blueprint for the shipped source',
  };
  // Use the next registration as a boundary so both concise and block handlers are included.
  const registrations = [...sources.server.matchAll(/^route\('([A-Z]+)', '([^']+)',/gm)];
  const routeSpec = registrations.map((match, index) => {
    const [, method, path] = match;
    const end = registrations[index + 1]?.index ?? sources.server.length;
    const source = sources.server.slice(match.index, end);
    return {
      method,
      path,
      params:[...path.matchAll(/:([A-Za-z]+)/g)].map(param => param[1]),
      auth:'bearer when BROWASM_API_TOKEN is set',
      writes:method !== 'GET',
      receipt:/\breceipted\(/.test(source),
    };
  });
  if (routeSpec.some(route => route.writes !== route.receipt)) throw new Error('Route and receipt declarations disagree');

  const views = [...sources.app.matchAll(/^  \{ id: '([^']+)', label: '([^']+)', glyph: '([^']+)', group: '([^']+)'/gm)]
    .map(([, id, label, glyph, group]) => ({id, label, glyph, domain:group.toLowerCase(), route:'#' + id}));
  const database = new DatabaseSync(':memory:');
  let tables;
  try {
    const ddl = sources.server.match(/^const schema = `([\s\S]+?)^`;/m)?.[1];
    if (!ddl) throw new Error('SQLite schema declaration was not found');
    database.exec(ddl);
    tables = database.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all()
      .map(({name}) => ({
        name,
        columns:database.prepare('SELECT name, type FROM pragma_table_info(?)').all(name),
        foreignKeys:database.prepare('SELECT "from" AS column, "table" AS referencedTable, "to" AS referencedColumn, on_delete AS onDelete FROM pragma_foreign_key_list(?)').all(name),
      }));
  } finally { database.close(); }

  const catalog = JSON.parse(read('public/catalog.json'));
  const pkg = JSON.parse(read('package.json'));
  const declarations = (selector, expression) => {
    const start = sources.css.indexOf(selector + ' {');
    if (start === -1) throw new Error('Missing CSS declaration: ' + selector);
    const block = sources.css.slice(start, sources.css.indexOf('}', start));
    return Object.fromEntries([...block.matchAll(expression)].map(([, key, value]) => [key, value.trim()]));
  };
  const colorPattern = /(--[a-z-]+):\s*(#[a-z0-9]+);/g;
  const dark = declarations(':root', colorPattern);
  const light = {...dark, ...declarations('[data-theme="light"]', colorPattern)};
  const rules = [
    'Reject a Host outside the configured origins with status 421.',
    'Reject foreign Origins on every write and require an exact JSON media type on body routes.',
    'Match routes by method and exact segment count so appended segments return 404.',
    'Only created(body) carries a status override and arrays remain ordinary response bodies.',
    'Render HttpError through the HTTP request boundary and keep unexpected errors generic.',
    'Enable foreign keys and cascade children when a project or conversation is deleted.',
    'Advance the parent project timestamp when notes or bookmarks change.',
    'Keep unsaved notes in a module-level project buffer across view renders.',
    'Hash key-sorted export JSON including the project id and verify it with SubtleCrypto.',
    'Commit each API mutation with its receipt and verify the chain from its genesis.',
    'Store server-owned data in SQLite and preserve existing projects and chat messages on upgrade.',
    'Put destructive actions and text entry in accessible dialogs and focus the current heading.',
    'Bound loading time and keep stale requests from replacing the current view.',
    'Label simulated actions and stub replies and use only fields present in the shipped catalog.',
  ];
  const buildPhases = [
    ['Scaffold and guard','npm start prints URL, database and auth mode; Node 20 exits with one sentence.'],
    ['Schema and domain','Ten SQLite tables are available; deleting a project leaves zero orphan notes or bookmarks.'],
    ['Route table and security','A foreign Host gets 421 and an extra export segment gets 404.'],
    ['Factory domain','The project export checksum matches an independent canonical recomputation.'],
    ['Runtime domain','Changing receipt 1 makes verification fail at sequence 1 after restart.'],
    ['AI domain','A posted chat message receives a stored reply that explicitly names the stub.'],
    ['Shell and views','Fifteen hash-routed views support heading focus, a command palette and dialogs.'],
    ['Proof','The seven tests, nine live checks, and mobile headless pass succeed; the README records capabilities and audit fixes.'],
  ];
  const acceptance = [
    ['npm run check on Node 22 and 24','Syntax and generated spec checks pass, with seven tests per version.'],
    ['Raw socket POST with Host evil.example','421 Unknown Host header'],
    ['POST with a foreign Origin','403 Origin denied'],
    ['GET /api/projects/:id/export/<uuid>','404 API route not found'],
    ['PUT notes then GET the project','The project updated stamp advances.'],
    ['GET /api/selftest','9 of 9 pass.'],
    ['Change receipt row 1, restart, then verify','ok is false at sequence 1.'],
    ['Headless navigation at width 390px','All 15 views focus their h1 without console errors or page overflow.'],
    ['POST /api/chats/:id/messages','The stored assistant reply includes stub responder.'],
  ];

  const spec = {
    specVersion:'1.0.0',
    product:{
      name:'Browasm', tagline:'Browser engineering and runtime workspace',
      positioning:'A local application for designing browser configurations, planning workloads and trying prompt workflows.',
      honestyRule:'Label every surface according to the capabilities it actually provides.',
      audience:['Browser prototype builders','WebAssembly learners','Local workflow developers'],
    },
    stack:{
      runtime:pkg.engines.node, dependencies:Object.keys(pkg.dependencies ?? {}), moduleSystem:pkg.type, fileMap,
      gitSubmodules:catalog.sources.map(({path, repository, commit}) => ({path, repository, commit})),
    },
    domains:[
      {id:'factory', owns:['Templates','Flagship mapping','Projects','Notes','Bookmarks','Browser previews','Exports','Component selections','WASM lab']},
      {id:'runtime', owns:['Workload registry','Simulated workload states','Kubernetes YAML','Receipt chain','Diagnostics']},
      {id:'ai', owns:['Conversations','Messages','Model references','Prompt presets','Stub responder']},
      {id:'help', owns:['Run guide','Capability descriptions','Local setup']},
    ],
    views, routes:routeSpec, tables,
    invariants:rules.map((rule, index) => ({id:'I' + (index + 1), rule})),
    tokens:{
      dark, light,
      typeScale:[...new Set([...sources.css.matchAll(/font-size:\s*([^;{}]+)/g)].map(match => match[1].trim()))],
      space:[...new Set([...sources.css.matchAll(/(?:gap|padding):\s*([^;{}]+)/g)].map(match => match[1].trim()))],
      radius:[...new Set([...sources.css.matchAll(/border-radius:\s*([^;{}]+)/g)].map(match => match[1].trim()))],
      breakpoints:[...new Set([...sources.css.matchAll(/@media\s*\(max-width:\s*([^)]+)\)/g)].map(match => match[1]))],
      motion:[...new Set([...sources.css.matchAll(/(?:transition|animation):\s*([^;{}]+)/g)].map(match => match[1].trim()))],
    },
    catalog:{
      counts:{templates:catalog.templates.length, categories:new Set(catalog.templates.map(template => template.category)).size,
        flagships:catalog.flagships.length, components:catalog.extensions.length, models:catalog.models.length, presets:catalog.presets.length, upstreamSources:catalog.sources.length},
      templateFields:[...new Set(catalog.templates.flatMap(Object.keys))],
    },
    capabilityStates:{
      real:['SQLite persistence','Input validation','HTTPS iframe preview','Canonical checksums','Hash-linked receipts','WebAssembly execution and timing','Kubernetes YAML generation','Prompt rendering'],
      simulated:['Workload start, stop and restart','Component selection state','Deterministic chat replies'],
      absent:['Browser engine','Native installers','Container execution','Cluster deployment','WebLLM inference','VPN','Wallets and payments','Multi-user hosting'],
    },
    buildPhases:buildPhases.map(([name, done], index) => ({phase:index + 1, name, done})),
    acceptance:acceptance.map(([check, expect]) => ({check, expect})),
    nonGoals:['Ship a browser engine','Generate native installers','Run processes or containers','Manage a live cluster','Bundle or execute language models','Provide a VPN','Handle wallets or payments','Host multiple users'],
  };
  const sizes = [views.length, routeSpec.length, tables.length, acceptance.length, Object.keys(fileMap).length];
  if (sizes.join(',') !== '15,38,10,9,16') throw new Error('Unexpected blueprint counts: ' + sizes.join(', '));
  const generated = JSON.stringify(spec, null, 2) + '\n';
  if (!checkOnly) writeFileSync(output, generated);
  else if (read('spec/browasm-spec.json') !== generated) throw new Error('Blueprint is stale. Run node start.mjs --write-spec.');
}

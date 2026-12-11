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
  const { readFileSync, writeFileSync } = await import('node:fs');
  const { DatabaseSync } = await import('node:sqlite');
  const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
  const path = 'spec/browasm-spec.json';
  const original = read(path);
  const spec = JSON.parse(original);
  const server = read('server.mjs');
  const app = read('public/app.js');
  const css = read('public/style.css');
  const catalog = JSON.parse(read('public/catalog.json'));
  const registrations = [...server.matchAll(/^route\('([A-Z]+)', '([^']+)',/gm)];
  spec.routes = registrations.map((match, index) => {
    const [, method, path] = match;
    const end = registrations[index + 1]?.index ?? server.length;
    const writes = method !== 'GET';
    const receipt = /\breceipted\(/.test(server.slice(match.index, end));
    if (writes !== receipt) throw new Error('Route and receipt declarations disagree at ' + path);
    const bodyRequired = /^route\([^,]+, [^,]+, jsonBody\(/.test(server.slice(match.index, end));
    return {method, path, bodyRequired, params:[...path.matchAll(/:([A-Za-z]+)/g)].map(param => param[1]),
      auth:'bearer when BROWASM_API_TOKEN is set', writes, receipt};
  });
  const { pages } = await import('./site-content.mjs');
  spec.publicPages = [...pages.values()].map(({ path, title, type }) => ({ path, title, type, indexable: path !== '/seo' }));
  spec.views = [...app.matchAll(/^  \{ id: '([^']+)', label: '([^']+)', glyph: '([^']+)', group: '([^']+)'/gm)]
    .map(([, id, label, glyph, group]) => ({id, label, glyph, domain:group.toLowerCase(), route:'#' + id}));

  const db = new DatabaseSync(':memory:');
  try {
    const ddl = server.match(/^const schema = `([\s\S]+?)^`;/m)?.[1];
    if (!ddl) throw new Error('SQLite schema declaration was not found');
    db.exec(ddl);
    spec.tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all()
      .map(({name}) => ({name, columns:db.prepare('SELECT name, type FROM pragma_table_info(?)').all(name)}));
  } finally { db.close(); }

  const tokens = selector => {
    const start = css.indexOf(selector + ' {');
    if (start === -1) throw new Error('Missing selector ' + selector);
    const block = css.slice(start, css.indexOf('}', start));
    return Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
  };
  spec.tokens.dark = tokens(':root');
  spec.tokens.light = tokens('[data-theme="light"]');
  spec.catalog = {
    templates:catalog.templates.length, categories:new Set(catalog.templates.map(template => template.category)).size,
    flagships:catalog.flagships.length, components:catalog.extensions.length, modules:catalog.modules.length,
    executableModules:catalog.modules.filter(module => module.bytes).length, sources:catalog.sources.length,
    models:catalog.models.length, presets:catalog.presets.length,
    templateFields:[...new Set(catalog.templates.flatMap(Object.keys))],
    resources:catalog.resources.length, resourceSections:new Set(catalog.resources.map(entry => entry.section)).size,
  };
  spec.stack.gitSubmodules = catalog.sources.map(({path, repository, commit}) => ({path, repository, commit}));
  const expected = [52,22,13,18,105,30,50,40,8,2,12,5,4,50,4];
  const actual = [spec.routes.length,spec.views.length,spec.tables.length,spec.invariants.length,
    ...Object.values(spec.catalog).filter(value => typeof value === 'number')];
  if (String(actual) !== String(expected)) throw new Error('Unexpected v2.1 blueprint counts: ' + actual.join(', '));
  for (const { path } of spec.stack.files) read(path);
  const generated = JSON.stringify(spec, null, 2) + '\n';
  if (!checkOnly) writeFileSync(new URL(path, import.meta.url), generated);
  else if (original !== generated) throw new Error('Blueprint is stale. Run node start.mjs --write-spec.');
}

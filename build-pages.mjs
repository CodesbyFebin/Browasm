import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createDiscovery, parsePublicOrigin } from './site.mjs';
import { pages } from './site-content.mjs';

const site = new URL(process.env.BROWASM_PAGES_URL ??
  'https://codesbyfebin.github.io/Browasm-WASM-Browser-Factory/');
const publicOrigin = parsePublicOrigin(site.origin);
const basePath = site.pathname.replace(/\/$/, '');
if (!/^\/(?:[A-Za-z0-9._-]+\/?)*$/.test(site.pathname) || site.search || site.hash || site.username || site.password) {
  throw new Error('BROWASM_PAGES_URL must be a public HTTPS URL with an optional project path.');
}
const spec = JSON.parse(readFileSync(new URL('./spec/browasm-spec.json', import.meta.url)));
const routes = spec.routes.map(({ method, path, bodyRequired }) => ({ method, pattern: path, requiredBody: bodyRequired }));
const discovery = createDiscovery({ routes, publicOrigin, basePath, staticSite: true });
const out = resolve('dist-pages');
for (const pathname of discovery.staticPaths) {
  const file = pathname === '/' || pages.has(pathname) ? join(out, pathname, 'index.html') : join(out, pathname);
  const result = discovery(new URL(publicOrigin + pathname));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, result.body);
}
writeFileSync(join(out, '.nojekyll'), '');
console.log('Built ' + discovery.staticPaths.length + ' files for ' + publicOrigin + basePath + '/.');

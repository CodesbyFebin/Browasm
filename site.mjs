import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pages, siteNav, machineLinks, getMarkdownPath } from './site-content.mjs';
import { robots } from './robots.mjs';
import { sitemap } from './sitemap.mjs';

const escape = value => String(value).replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const localFile = path => readFileSync(new URL(path, import.meta.url));
const link = ([path, title]) => '<a href="' + escape(path) + '">' + escape(title) + '</a>';
const imagePath = '/browasm-social.png';
const indexablePaths = [...pages.keys()].filter(path => path !== '/seo');
const landing = {
  path: '/', title: 'Browasm', description: 'Explore Browasm’s browser design workspace, WASM lab, and public API documentation.',
  type: 'AboutPage',
  sections: [
    ['Explore the workspace', 'Use the guides to build a browser concept, try the WebAssembly lab, and verify an exported bundle.'],
    ['Run Browasm locally', 'This site hosts documentation and examples. Start the Node app to use the SQLite workspace, runtime diagnostics, and live API.'],
  ],
  links: [['/docs', 'Read the documentation'], ['/docs/how-to', 'Run Browasm locally'], ['/urls', 'Browse all pages']],
};
const sourceSearch = '<section><h2>Search public code</h2><form id="code-search">' +
  '<label for="code-query">Search term</label><input id="code-query" type="search" maxlength="120" required>' +
  '<button type="submit">Search</button></form><p id="code-status" role="status"></p><ul id="code-results" class="links"></ul></section>';
const sources = new Map([
  ['public/app.js', 'Workspace navigation and view registry'],
  ['public/core.js', 'Browser API client and application helpers'],
  ['public/views-runtime.js', 'Workload and diagnostics views'],
  ['robots.mjs', 'Robots.txt generator'],
  ['sitemap.mjs', 'Sitemap XML generator'],
]);
const type = {
  html: 'text/html; charset=utf-8', text: 'text/plain; charset=utf-8',
  markdown: 'text/markdown; charset=utf-8', xml: 'application/xml; charset=utf-8',
  json: 'application/json; charset=utf-8', css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8', png: 'image/png',
};

const errorReasons = {
  400: 'Malformed JSON or request', 401: 'Missing or invalid bearer token',
  403: 'Origin denied', 404: 'Route or resource missing', 405: 'Method not allowed',
  409: 'Request conflicts with current workspace state', 413: 'Request body too large',
  415: 'Unsupported content type', 421: 'Host is outside the configured allowlist',
  422: 'Input validation failed', 500: 'Internal server error', 502: 'Inference provider failed',
};
const chainErrors = ['missing receipt', 'prev hash mismatch', 'invalid payload JSON', 'payload hash mismatch'];

export function parsePublicOrigin(value) {
  if (!value) return null;
  let url;
  try { url = new URL(value); } catch { /* report a single configuration error below */ }
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.href !== url.origin + '/') {
    throw new Error('BROWASM_PUBLIC_ORIGIN must be an HTTPS origin without a path, credentials, query, or fragment.');
  }
  return url.origin;
}

function markdown(page, links = page.links) {
  return [
    '# ' + page.title, '', page.description, '',
    ...page.sections.flatMap(([title, text, code]) => [
      '## ' + title, '', text, '', ...(code ? ['```', code, '```', ''] : []),
    ]),
    ...(links.length ? ['## Related links', '', ...links.map(([url, title]) => '- [' + title + '](' + url + ')'), ''] : []),
  ].join('\n');
}

function routeTable(routes) {
  return '<div class="table-scroll"><table><thead><tr><th scope="col">Method</th><th scope="col">Route</th><th scope="col">Receipt</th></tr></thead><tbody>' +
    routes.map(({ method, pattern }) => '<tr><td>' + escape(method) + '</td><td><code>' +
      escape(pattern) + '</code></td><td>' + (method === 'GET' ? '—' : 'Yes') + '</td></tr>').join('') + '</tbody></table></div>';
}

function auditPanel(sitePath) {
  return '<section><h2>Page checks</h2><form id="seo-form"><label for="seo-page">Page</label>' +
    '<select id="seo-page">' + indexablePaths.map(path => '<option value="' + escape(sitePath(path)) + '">' +
      escape(path) + '</option>').join('') + '</select><button type="submit">Run audit</button></form>' +
    '<p id="seo-status" role="status">Choose a page to inspect.</p><div class="table-scroll"><table>' +
    '<thead><tr><th scope="col">Check</th><th scope="col">Result</th><th scope="col">Evidence</th></tr></thead>' +
    '<tbody id="seo-results"></tbody></table></div></section>' +
    '<section><h2>Core Web Vitals</h2><p id="seo-vitals">Collecting lab observations for this audit page.</p>' +
    '<p>Use field data for production LCP, CLS, and INP. This panel has no Search Console or CrUX connection.</p></section>';
}

function html(page, origin, index, routes, sitePath, staticSite, basePath) {
  const canonical = origin + sitePath(page.path);
  const social = origin + sitePath(imagePath);
  const showLink = ([path, title]) => link([sitePath(path), title]);
  const title = page.title + (page.title.includes('Browasm') ? '' : ' | Browasm');
  const schema = JSON.stringify({
    '@context': 'https://schema.org', '@type': page.type, name: page.title,
    description: page.description, url: canonical, image: social, inLanguage: 'en',
    isPartOf: { '@type': 'WebSite', name: 'Browasm', url: origin + sitePath(staticSite ? '/' : '/about') },
  }).replaceAll('<', '\\u003c');
  const related = page.path === '/urls'
    ? [...pages.values()].filter(entry => entry.path !== '/urls').map(entry => [entry.path, entry.title]).concat(machineLinks)
    : page.links.filter(([path]) => !staticSite || (!path.startsWith('/#') && !path.startsWith('/api/')));
  const workspace = staticSite ? ['/docs/how-to', 'Run Browasm locally'] : ['/', 'Open workspace'];
  const sections = page.sections.map(([heading, text, code]) => '<section><h2>' + escape(heading) +
    '</h2><p>' + escape(text) + '</p>' + (code ? '<pre><code>' + escape(code) + '</code></pre>' : '') + '</section>').join('');
  const copy = page.path.startsWith('/docs')
    ? '<div class="doc-actions"><a id="markdown-link" href="' + sitePath(getMarkdownPath(page.path)) +
      '">View Markdown</a><button id="copy-markdown" type="button">Copy Markdown</button><small id="copy-status" role="status"></small></div>' : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title><meta name="description" content="${escape(page.description)}">
<link rel="canonical" href="${escape(canonical)}"><meta name="robots" content="${index ? 'index,follow' : 'noindex,follow'}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Browasm">
<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(page.description)}">
<meta property="og:url" content="${escape(canonical)}"><meta property="og:image" content="${escape(social)}">
<meta property="og:image:type" content="image/png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Browasm browser design and WebAssembly workspace">
<link rel="stylesheet" href="${sitePath('/site.css')}"><script type="application/ld+json">${schema}</script>
<script type="module" src="${sitePath('/site.js')}"></script></head>
<body data-site-base="${escape(basePath)}" data-static-site="${staticSite}"><a class="skip" href="#main">Skip to content</a><header class="site-header">
<a class="brand" href="${sitePath(staticSite ? '/' : '/about')}">◈ Browasm</a><nav aria-label="Public pages">${siteNav.map(showLink).join('')}</nav>
<a class="workspace" href="${sitePath(workspace[0])}">${workspace[1]}</a></header><main id="main">
<div class="intro"><h1>${escape(page.title)}</h1><p>${escape(page.description)}</p>${copy}</div>
<div class="site-body">${sections}
${page.path === '/api-docs' ? '<section><h2>Workspace API routes</h2>' + (staticSite ? '<p>These routes run on a Browasm Node server. This Pages deployment serves the reference and static catalogs.</p>' : '') + routeTable(routes) + '</section>' + sourceSearch : ''}
${page.path === '/seo' ? auditPanel(sitePath) : ''}
${related.length ? '<section><h2>Related links</h2><ul class="links">' +
    related.map(item => '<li>' + showLink(item) + '</li>').join('') + '</ul></section>' : ''}
</div></main><footer><nav aria-label="Project and policies">${[
    ['/contact', 'Contact'], ['/privacy', 'Privacy'], ['/terms', 'Terms'], ['/cookies', 'Cookies'],
    ['/security', 'Security'], ['/status', 'Status'], ['/urls', 'All URLs'],
  ].map(showLink).join('')}</nav></footer></body></html>`;
}

const asJson = value => JSON.stringify(value, null, 2) + '\n';
const payload = (contentType, body, noindex = false) => ({ contentType, body, noindex });

export function createDiscovery({ routes, publicOrigin, basePath = '', staticSite = false }) {
  const sitePath = path => path.startsWith('/') && !path.startsWith('//')
    ? basePath + path + (staticSite && pages.has(path) ? '/' : '') : path;
  const documentLinks = page => page.links.filter(([path]) => !staticSite || (!path.startsWith('/#') && !path.startsWith('/api/')))
    .map(([path, title]) => [sitePath(path), title]);
  const publishedPaths = (staticSite ? ['/', ...indexablePaths] : indexablePaths).map(sitePath);
  const operations = routes.map(({ pattern: path, method, requiredBody }) => ({
    id: method.toLowerCase() + ':' + path, method, path,
    params: [...path.matchAll(/:([A-Za-z]+)/g)].map(([, key]) => key),
    bodyRequired: Boolean(requiredBody), auth: 'Bearer when BROWASM_API_TOKEN is configured',
    receipt: method !== 'GET',
  }));
  const sourceEntries = [...sources].map(([path, description]) => {
    const content = localFile(path);
    return { path, description, url: sitePath('/code/raw/' + path), content,
      sha256: createHash('sha256').update(content).digest('hex') };
  });
  const docsByPath = new Map([...pages.values()].filter(page => page.path.startsWith('/docs'))
    .map(page => [getMarkdownPath(page.path), markdown(page, documentLinks(page))]));
  docsByPath.set('/llms.mdx/docs/content.md', docsByPath.get('/llms.mdx/docs/index/content.md'));
  const fixed = new Map([
    ['/robots.txt', payload(type.text, robots(publicOrigin, basePath))],
    ['/sitemap.xml', payload(type.xml, sitemap(publicOrigin, publishedPaths))],
    ['/robots.ts', payload(type.text, localFile('robots.mjs'), true)],
    ['/sitemap.ts', payload(type.text, localFile('sitemap.mjs'), true)],
    ['/site.css', payload(type.css, localFile('public/site.css'))],
    ['/site.js', payload(type.js, localFile('public/site.js'))],
    [imagePath, payload(type.png, localFile('public/browasm-social.png'))],
    ['/catalog/intents.json', payload(type.json, asJson({ runtime: staticSite ? 'self-hosted Browasm' : 'Browasm Node API', intents: operations.filter(entry => entry.receipt) }))],
    ['/catalog/reads.json', payload(type.json, asJson({ runtime: staticSite ? 'self-hosted Browasm' : 'Browasm Node API', reads: operations.filter(entry => !entry.receipt) }))],
    ['/catalog/errors.json', payload(type.json, asJson({
      codes: Object.fromEntries(Object.entries(errorReasons).map(([status, summary]) => [status, { httpStatus: Number(status), summary }])),
      chain_errors: chainErrors,
    }))],
    ['/code/index.json', payload(type.json, asJson({ files: sourceEntries.map(({ content, ...entry }) => ({
      ...entry, bytes: content.length,
    })), examples: [sitePath(getMarkdownPath('/docs/how-to'))] }))],
    ...sourceEntries.map(({ url, content }) => [url.slice(basePath.length), payload(type.text, content, true)]),
    ...[...docsByPath].map(([path, body]) => [path, payload(type.markdown, body)]),
  ]);
  const resolve = (url, boundPort) => {
    const { pathname } = url;
    const origin = publicOrigin || 'http://127.0.0.1:' + boundPort;
    const page = staticSite && pathname === '/' ? landing : pages.get(pathname);
    if (page) {
      const index = Boolean(publicOrigin && pathname !== '/seo');
      return payload(type.html, html(page, origin, index, routes, sitePath, staticSite, basePath), !index);
    }
    if (fixed.has(pathname)) return fixed.get(pathname);
    if (pathname === '/llms.txt') {
      const body = '# Browasm\n\n> Local-first browser design and WASM workspace.\n\n## Guides\n\n' +
        [...pages.values()].filter(entry => entry.path.startsWith('/docs')).map(entry =>
          '- [' + entry.title + '](' + origin + sitePath(getMarkdownPath(entry.path)) + '): ' + entry.description).join('\n') +
        '\n\n## Resources\n\n' + machineLinks.filter(([path]) => path.startsWith('/catalog/') || path === '/llms-full.txt')
          .map(([path, label]) => '- [' + label + '](' + origin + sitePath(path) + ')').join('\n') + '\n';
      return payload(type.text, body);
    }
    if (pathname === '/llms-full.txt') {
      return payload(type.text, indexablePaths.map(path => markdown(pages.get(path), documentLinks(pages.get(path)))).join('\n---\n\n'));
    }
    if (pathname === '/code/search.json') {
      const query = (url.searchParams.get('q') || '').trim().slice(0, 120).toLowerCase();
      const matches = [];
      if (staticSite || query) {
        for (const entry of sourceEntries) {
          const lines = entry.content.toString('utf8').split('\n');
          for (const [index, line] of lines.entries()) {
            if ((staticSite && line.trim()) || (!staticSite && line.toLowerCase().includes(query))) {
              matches.push({ path: entry.path, url: entry.url, line: index + 1, text: line.trim().slice(0, 260) });
            }
            if (!staticSite && matches.length === 50) break;
          }
          if (!staticSite && matches.length === 50) break;
        }
      }
      return payload(type.json, asJson({ mode: staticSite ? 'static-index' : 'server-search', query, matches }), true);
    }
    return undefined;
  };
  resolve.staticPaths = ['/', ...pages.keys(), ...fixed.keys(), '/llms.txt', '/llms-full.txt', '/code/search.json'];
  return resolve;
}

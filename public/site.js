const byId = id => document.getElementById(id);
const siteBase = document.body.dataset.siteBase || '';
const staticSite = document.body.dataset.staticSite === 'true';
const sitePath = path => siteBase + path;
const request = (path, options = {}) => fetch(path, { signal: AbortSignal.timeout(5000), ...options });

const copy = byId('copy-markdown');
if (copy) copy.onclick = async () => {
  const status = byId('copy-status');
  try {
    const response = await request(byId('markdown-link').getAttribute('href'));
    if (!response.ok) throw new Error('Markdown request failed');
    await navigator.clipboard.writeText(await response.text());
    status.textContent = 'Markdown copied.';
  } catch {
    status.textContent = 'Clipboard unavailable. Open View Markdown to copy the text.';
  }
};

const search = byId('code-search');
if (search) {
  let staticIndex;
  search.onsubmit = async event => {
    event.preventDefault();
    const query = byId('code-query').value.trim().toLowerCase();
    if (!query) return;
    const button = search.querySelector('button');
    const status = byId('code-status');
    const results = byId('code-results');
    button.disabled = true;
    results.replaceChildren();
    status.textContent = 'Searching…';
    try {
      let matches;
      if (staticSite) {
        staticIndex ??= (await loadCode(sitePath('/code/search.json'))).matches;
        matches = staticIndex.filter(entry => entry.text.toLowerCase().includes(query)).slice(0, 50);
      } else {
        matches = (await loadCode('/code/search.json?q=' + encodeURIComponent(query))).matches;
      }
      for (const result of matches) {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = result.url;
        link.textContent = result.path + ':' + result.line;
        const excerpt = document.createElement('code');
        excerpt.textContent = result.text;
        item.append(link, ' ', excerpt);
        results.append(item);
      }
      status.textContent = matches.length ? matches.length + ' matching lines shown.' : 'No matches.';
    } catch (error) {
      status.textContent = 'Search failed. ' + error.message;
    } finally {
      button.disabled = false;
    }
  };
}

async function loadCode(path) {
  const response = await request(path);
  if (!response.ok) throw new Error('The source index returned HTTP ' + response.status);
  return response.json();
}

const form = byId('seo-form');
if (form) {
  const status = byId('seo-status');
  const tbody = byId('seo-results');
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    tbody.replaceChildren();
    status.textContent = 'Checking page…';
    try {
      const rows = await audit(byId('seo-page').value);
      for (const [label, result, evidence] of rows) {
        const tr = tbody.insertRow();
        for (const value of [label, result, evidence]) tr.insertCell().textContent = value;
      }
      status.textContent = 'Audit complete.';
    } catch (error) {
      status.textContent = 'Audit failed. ' + error.message;
    } finally {
      button.disabled = false;
    }
  };
  measureVitals(byId('seo-vitals'));
}

async function audit(path) {
  const response = await request(path);
  if (!response.ok) throw new Error('Page returned HTTP ' + response.status);
  const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
  const meta = name => doc.querySelector('meta[name="' + name + '"]')?.content || '';
  const og = name => doc.querySelector('meta[property="og:' + name + '"]')?.content || '';
  const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
  const headings = [...doc.querySelectorAll('main h1,main h2,main h3,main h4,main h5,main h6')].map(h => Number(h.tagName[1]));
  const headingOK = doc.querySelectorAll('h1').length === 1 && headings[0] === 1 && headings.every((level, i) => !i || level <= headings[i - 1] + 1);
  const images = [...doc.querySelectorAll('img')];
  const links = [...new Set([...doc.querySelectorAll('a[href]')].map(a => a.getAttribute('href')))]
    .filter(href => href.startsWith('/') && !href.startsWith('//')).map(href => href.split('#')[0]);
  const localLinks = [...new Set(links)];
  const [robots, sitemap, stylesheet, linkIssues, social] = await Promise.all([
    request(sitePath('/robots.txt')).then(r => r.text()),
    request(sitePath('/sitemap.xml')).then(r => r.text()),
    request(sitePath('/site.css')).then(r => r.text()),
    Promise.all(localLinks.map(async href => {
      try {
        const r = await request(href, { method: 'HEAD' });
        return r.ok || (r.status === 401 && href.startsWith('/api/')) ? null : href + ' (' + r.status + ')';
      } catch { return href + ' (unreachable)'; }
    })),
    og('image') ? request(new URL(og('image')).pathname, { method: 'HEAD' }) : null,
  ]);
  const broken = linkIssues.filter(Boolean);
  const siteUrls = [...new DOMParser().parseFromString(sitemap, 'application/xml').querySelectorAll('loc')]
    .map(el => el.textContent);
  const noindex = (meta('robots') + ' ' + (response.headers.get('X-Robots-Tag') || '')).includes('noindex');
  let schema;
  try { schema = JSON.parse(doc.querySelector('script[type="application/ld+json"]')?.textContent); } catch { /* reported below */ }
  const row = (label, pass, evidence) => [label, pass ? 'Pass' : 'Review', evidence];
  return [
    ['Indexing directive', noindex ? 'Noindex' : 'Indexable', meta('robots') || 'No robots meta tag'],
    row('Title and description', Boolean(doc.title && meta('description')), doc.title || 'Missing title'),
    row('Image alt text', images.every(img => img.hasAttribute('alt')), images.length + ' inline image elements checked'),
    row('XML sitemap', siteUrls.includes(canonical), siteUrls.length + ' published URLs'),
    row('Open Graph image', Boolean(social?.ok && social.headers.get('Content-Type')?.startsWith('image/')),
      social?.ok ? og('image:type') + ', ' + og('image:width') + ' × ' + og('image:height') : 'Image unavailable'),
    row('Broken internal links', !broken.length, broken.join(', ') || localLinks.length + ' destinations responded'),
    row('Heading hierarchy', headingOK, headings.map(level => 'H' + level).join(' → ')),
    ['Backlink strategy', 'Manual', 'Review relevant upstream project and community links. This app has no backlink data.'],
    row('Clean slug', /^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*\/?$/.test(path.slice(siteBase.length)), path),
    row('Internal links', localLinks.length > 0, localLinks.length + ' destinations. External URLs are outside this scan.'),
    row('Canonical URL', Boolean(canonical && new URL(canonical).pathname === path), canonical || 'Missing canonical'),
    row('HTTPS canonical', canonical.startsWith('https://'), 'Public TLS is verified at the deployment origin.'),
    row('Image encoding', social?.headers.get('Content-Type') === 'image/png', 'PNG social card, ' +
      (social?.headers.get('Content-Length') || 'unknown') + ' bytes. Review any inline image sizes separately.'),
    row('Structured data', schema?.['@type'] && schema.url === canonical, schema?.['@type'] || 'Invalid or missing JSON-LD'),
    ['Search Console', 'Manual', 'Verify the production property, submit its sitemap, then inspect indexing reports.'],
    siteBase ? ['Robots.txt', 'Manual', 'The project file is informational. Crawlers use the host-root robots.txt.'] :
      row('Robots.txt', robots.includes('User-agent: Googlebot'), noindex ? 'Local crawling disabled unless an HTTPS origin is configured.' : 'Inspect policy and sitemap directive.'),
    row('Mobile layout signals', meta('viewport').includes('width=device-width') && stylesheet.includes('@media'),
      'Viewport declaration and responsive CSS. Verify layout at target viewport sizes.'),
  ];
}

function measureVitals(output) {
  let lcp = null;
  let cls = null;
  const render = () => {
    output.textContent = 'This page, lab observations. LCP: ' + (lcp === null ? 'unavailable' : Math.round(lcp) + ' ms') +
      '. CLS: ' + (cls === null ? 'unavailable' : cls.toFixed(3)) + '. INP: field data required.';
  };
  if (globalThis.PerformanceObserver) {
    if (PerformanceObserver.supportedEntryTypes.includes('largest-contentful-paint')) {
      new PerformanceObserver(list => {
        lcp = list.getEntries().at(-1)?.startTime ?? lcp;
        render();
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    }
    if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
      const shifts = [];
      new PerformanceObserver(list => {
        shifts.push(...list.getEntries().filter(entry => !entry.hadRecentInput));
        let first = null;
        let previous = null;
        let score = 0;
        for (const entry of shifts) {
          if (first === null || entry.startTime - previous >= 1000 || entry.startTime - first >= 5000) {
            first = entry.startTime;
            score = 0;
          }
          previous = entry.startTime;
          score += entry.value;
          cls = Math.max(cls ?? 0, score);
        }
        render();
      }).observe({ type: 'layout-shift', buffered: true });
      cls = 0;
    }
  }
  render();
}

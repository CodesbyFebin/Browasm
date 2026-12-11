const xmlEscape = value => value.replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);

export function sitemap(publicOrigin, paths) {
  const locations = publicOrigin
    ? paths.map(path => '  <url><loc>' + xmlEscape(publicOrigin + path) + '</loc></url>')
    : [];
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...locations, '</urlset>', ''].join('\n');
}

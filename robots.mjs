export const crawlerTokens = [
  '*', 'Googlebot', 'Bingbot', 'GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended',
];

export function robots(publicOrigin, basePath = '') {
  const rules = publicOrigin
    ? ['Allow: ' + basePath + '/', ...['/api/', '/source-docs/', '/source-examples/', '/code/raw/']
      .map(path => 'Disallow: ' + basePath + path)]
    : ['Disallow: /'];
  const groups = crawlerTokens.map(token => ['User-agent: ' + token, ...rules].join('\n'));
  if (publicOrigin) groups.push('Sitemap: ' + publicOrigin + basePath + '/sitemap.xml');
  return groups.join('\n\n') + '\n';
}

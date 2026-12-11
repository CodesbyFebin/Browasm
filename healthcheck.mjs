/**
 * Container healthcheck.
 *
 * A bare `fetch('http://127.0.0.1:PORT/api/health')` fails whenever the deployment is
 * configured the way the deploy docs recommend:
 *   - with BROWASM_ORIGINS set to a public domain, the probe's Host (127.0.0.1:PORT) is
 *     not in the allowlist, so the server answers 421;
 *   - with BROWASM_API_TOKEN set, /api/health requires the bearer token, so it answers 401.
 * Both leave the container permanently unhealthy. This probe speaks to the server with a
 * Host taken from the allowlist and the token when one is configured.
 */
import http from 'node:http';

const port = Number(process.env.PORT || 4173);
const origins = (process.env.BROWASM_ORIGINS || `http://127.0.0.1:${port}`)
  .split(',').map(s => s.trim()).filter(Boolean);

let host;
try {
  host = new URL(origins[0]).host;
} catch {
  console.error(`healthcheck: BROWASM_ORIGINS is not a valid origin list: ${origins[0]}`);
  process.exit(1);
}

const headers = { Host: host };
if (process.env.BROWASM_API_TOKEN) headers.Authorization = `Bearer ${process.env.BROWASM_API_TOKEN}`;

const request = http.request(
  { host: '127.0.0.1', port, path: '/api/health', method: 'GET', headers, timeout: 4000 },
  response => {
    let body = '';
    response.on('data', chunk => { body += chunk; });
    response.on('end', () => {
      if (response.statusCode === 200) {
        process.exit(0);
      }
      console.error(`healthcheck: /api/health returned ${response.statusCode} (Host: ${host}) ${body.slice(0, 160)}`);
      process.exit(1);
    });
  }
);
request.on('timeout', () => { console.error('healthcheck: timed out'); request.destroy(); process.exit(1); });
request.on('error', error => { console.error('healthcheck: ' + error.message); process.exit(1); });
request.end();

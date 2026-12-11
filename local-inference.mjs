import http from 'node:http';

export function configureInference(env) {
  const model = env.BROWASM_OLLAMA_MODEL?.trim();
  if (!model) return null;
  const port = Number(env.BROWASM_OLLAMA_PORT ?? 11434);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('BROWASM_OLLAMA_PORT must be a port from 1 to 65535');
  }
  return { model, port };
}

export function infer({ port, model }, messages) {
  const body = JSON.stringify({ model, messages, stream: false, options: { num_predict: 512 } });
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: '/api/chat',
      method: 'POST',
      agent: false,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      signal: AbortSignal.timeout(60_000),
    }, res => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`Local Ollama returned HTTP ${res.statusCode}. Check that the configured model is installed.`));
        return;
      }
      let size = 0;
      const chunks = [];
      res.on('data', chunk => {
        size += chunk.length;
        if (size > 256 * 1024) {
          res.destroy(new Error('Local model response was too large'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => {
        try {
          const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const content = value.message?.content;
          if (typeof content !== 'string' || !content.trim()) throw new Error();
          resolve(content);
        } catch {
          reject(new Error('Local Ollama returned no usable reply'));
        }
      });
    });
    req.on('error', error => {
      reject(new Error(error.name === 'AbortError' ? 'Local Ollama timed out' : 'Could not connect to local Ollama'));
    });
    req.end(body);
  });
}

/**
 * Z-AI SDK inference backend.
 *
 * This wires the chat route to the real z-ai-web-dev-sdk CLI (`z-ai chat ...`),
 * which talks to a hosted GLM model. It is the *primary* real LLM backend for
 * this build because the z-ai SDK is available in the deployment environment.
 * Ollama (local-inference.mjs) and the deterministic stub remain as alternatives,
 * selected once at startup by the order z-ai, then Ollama, then stub. A failed turn
 * returns 502 and writes nothing; it does not fall through to another backend. The
 * active mode is disclosed at /api/health and in every reply.
 *
 * Design notes:
 * - We shell out to the `z-ai` CLI rather than `import` the SDK, because the
 *   server is dependency-free (no node_modules) and the CLI is the supported
 *   entry point in this environment. The call is a single short-lived child
 *   process per turn.
 * - A multi-turn transcript is flattened to the CLI's `--prompt` + `--system`
 *   shape: the most recent user turn is the prompt; prior turns become a
 *   condensed system preamble so the model sees the conversation history.
 * - On any failure we reject so the chat handler can fail(502) without
 *   committing a turn (the receipt path is atomic, I6).
 * - The CLI prints a few banner lines on stdout before the JSON, so we use
 *   `--output` to a temp file and read the JSON back, which is robust.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

/** Resolve the z-ai CLI path once. Returns null if it is not installed. */
export function resolveZaiCli() {
  try {
    const which = process.platform === 'win32' ? 'where' : 'which';
    const out = execFileSync(which, ['z-ai'], { encoding: 'utf8' }).trim();
    return out.split(/\r?\n/)[0] || null;
  } catch {
    return null;
  }
}

/**
 * Configure the z-ai backend from env. Enabled when BROWASM_ZAI is set to a
 * truthy value (or when the CLI is present and BROWASM_ZAI is not explicitly
 * disabled with BROWASM_ZAI=0). BROWASM_ZAI_SYSTEM sets a base system
 * instruction. The model is chosen by the provider: `z-ai chat` has no --model
 * flag, so no model is requested and the reply's model is whatever the response
 * reports (recorded per turn, never assumed).
 */
export function configureZai(env) {
  const explicit = env.BROWASM_ZAI;
  if (explicit === '0' || explicit === 'false') return null;
  const cli = resolveZaiCli();
  if (!cli) return null;
  if (explicit === undefined && !env.BROWASM_ZAI_MODEL) return null;
  return {
    cli,
    model: env.BROWASM_ZAI_MODEL?.trim() || null,
    system: env.BROWASM_ZAI_SYSTEM?.trim() || null,
    timeoutMs: Math.min(Number(env.BROWASM_ZAI_TIMEOUT_MS) || 60_000, 120_000),
  };
}

function preamble(messages) {
  // Flatten prior turns into a compact system preamble for the CLI.
  const history = messages.slice(0, -1);
  const last = messages[messages.length - 1];
  if (!history.length) return { prompt: last.content, system: null };
  const compact = history
    .map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n\n');
  return {
    prompt: last.content,
    system: `You are continuing a multi-turn conversation. Earlier turns, oldest first:\n\n${compact}\n\nReply to the final user turn.`,
  };
}

/**
 * Run one inference turn. `messages` is an array of {role, content} with the
 * final entry being the new user turn. Resolves to the assistant reply string.
 */
export function zaiInfer(cfg, messages) {
  const { prompt, system } = preamble(messages);
  const baseSystem = cfg.system;
  const fullSystem = [baseSystem, system].filter(Boolean).join('\n\n') || undefined;
  return new Promise((resolve, reject) => {
    let dir = null;
    let settled = false;
    let timer = null;

    // The temp directory holds the reply for this turn, so it must not outlive the
    // turn: every terminal path (success, CLI failure, timeout, spawn error) cleans up.
    const settle = async (fn, value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      const stale = dir;
      dir = null;
      if (stale) await rm(stale, { recursive: true, force: true }).catch(() => {});
      fn(value);
    };

    (async () => {
      try {
        dir = await mkdtemp(join(tmpdir(), 'browasm-zai-'));
        const outFile = join(dir, 'reply.json');
        // `z-ai chat` accepts only --prompt, --system, --thinking, --output, --stream.
        // There is no --model flag, so the provider chooses the model and we record what
        // it reports rather than a name we configured.
        const args = ['chat', '--prompt', prompt, '--output', outFile];
        if (fullSystem) args.push('--system', fullSystem);
        const child = spawn(cfg.cli, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        let stderr = '';
        child.stderr.on('data', c => { stderr += c; });
        timer = setTimeout(() => {
          child.kill('SIGTERM');
          settle(reject, new Error('Z-AI inference timed out'));
        }, cfg.timeoutMs);
        child.on('error', err => {
          settle(reject, new Error(`Z-AI CLI failed to start: ${err.message}`));
        });
        child.on('close', async code => {
          if (code !== 0) {
            settle(reject, new Error(`Z-AI CLI exited with code ${code}${stderr ? ': ' + stderr.trim().slice(0, 200) : ''}`));
            return;
          }
          try {
            if (!existsSync(outFile)) throw new Error('Z-AI CLI wrote no output file');
            const parsed = JSON.parse(await readFile(outFile, 'utf8'));
            const content = parsed?.choices?.[0]?.message?.content;
            if (typeof content !== 'string' || !content.trim()) throw new Error('Z-AI returned no usable reply');
            const model = typeof parsed?.model === 'string' && parsed.model.trim() ? parsed.model.trim() : null;
            settle(resolve, { content: content.trim(), model });
          } catch (error) {
            settle(reject, new Error(`Z-AI reply could not be read: ${error.message}`));
          }
        });
      } catch (error) {
        settle(reject, error);
      }
    })().catch(error => settle(reject, error));
  });
}

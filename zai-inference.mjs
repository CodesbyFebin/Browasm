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
import { execFile, execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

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

/** Enable hosted inference only when explicitly opted in and the CLI is available. */
export function configureZai(env) {
  if (env.BROWASM_ZAI !== '1') return null;
  const cli = resolveZaiCli();
  if (!cli) return null;
  const timeout = Number(env.BROWASM_ZAI_TIMEOUT_MS);
  return {
    cli,
    system: env.BROWASM_ZAI_SYSTEM?.trim() || null,
    timeoutMs: Number.isInteger(timeout) && timeout > 0 ? Math.min(timeout, 120_000) : 60_000,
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

/** Run one CLI turn and return its text and provider-reported model. */
export async function zaiInfer(cfg, messages) {
  const { prompt, system } = preamble(messages);
  const fullSystem = [cfg.system, system].filter(Boolean).join('\n\n');
  const dir = await mkdtemp(join(tmpdir(), 'browasm-zai-'));
  try {
    const outFile = join(dir, 'reply.json');
    const args = ['chat', '--prompt', prompt, '--output', outFile];
    if (fullSystem) args.push('--system', fullSystem);
    try {
      await run(cfg.cli, args, {
        timeout: cfg.timeoutMs,
        killSignal: 'SIGKILL',
        windowsHide: true,
      });
    } catch (error) {
      if (error.killed) throw new Error('Z-AI inference timed out');
      // CLI stderr and the command line can contain prompts or provider credentials.
      throw new Error('Z-AI CLI failed to complete the turn');
    }
    let parsed;
    try {
      parsed = JSON.parse(await readFile(outFile, 'utf8'));
    } catch {
      throw new Error('Z-AI reply could not be read');
    }
    const content = parsed?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('Z-AI returned no usable reply');
    const model = typeof parsed?.model === 'string' ? parsed.model.trim() || null : null;
    return { content: content.trim(), model };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

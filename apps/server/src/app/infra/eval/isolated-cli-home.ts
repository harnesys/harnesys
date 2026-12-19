import { chmodSync, copyFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { chmod, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { EVAL_CANCEL_GRACE_MS, EVAL_PANE_MAX_AGE_MS } from '../../domain/eval/eval-policy.ts';
import type { ExternalCliExit } from './external-cli-driver.ts';
export interface EvalPane {
  paneDir: string;
  paneHome: string;
  markerPath: string;
}
interface EvalPaneMarker {
  pid: number;
  runId: string;
  createdAt: string;
}
export interface SpawnDetachedOptions<In extends 'ignore' | 'pipe' = 'ignore' | 'pipe'> {
  cwd: string;
  env: Record<string, string>;
  stdin: In;
}
export type CliProcess<In extends 'ignore' | 'pipe' = 'ignore' | 'pipe'> = Bun.Subprocess<
  In,
  'pipe',
  'pipe'
>;
export type CliFailureKind = 'auth' | 'config' | 'failed';
export interface CliEnvPolicy {
  readonly allowedKeys?: readonly string[];
  readonly allowedSecretKeys?: readonly string[];
  readonly allowedPrefixes?: readonly string[];
  readonly blockedKeys?: readonly string[];
  readonly blockedPrefixes?: readonly string[];
}
export type { CliTextRedaction } from './cli-text-redaction.ts';
export {
  classifyCliFailureText,
  collectAuthSecretValues,
  EVAL_CLI_TOOL_OUTPUT_MAX_CHARS,
  redactCliText,
  sanitizeCliErrorText,
  sanitizeCliOutputText,
  sanitizeCliToolValue,
} from './cli-text-redaction.ts';
export const EVAL_CLI_STDERR_MAX_BYTES = 32 * 1024;
const EVAL_OWNER_MARKER = '.harnesys-eval-owner.json';
const DEFAULT_PATH = '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin';
const SECRET_ENV_KEY_PATTERN =
  /(?:^|_)(?:API[_-]?KEY|ACCESS[_-]?TOKEN|REFRESH[_-]?TOKEN|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?|AUTHORIZATION|AUTH)(?:$|_)/i;
function isSafeRunId(runId: string): boolean {
  return runId.length > 0 && runId !== '.' && runId !== '..' && !/[/\\\0]/.test(runId);
}
function assertSafePaneDir(paneDir: string): string {
  const resolved = resolve(paneDir);
  if (basename(dirname(resolved)) !== 'panes' || basename(dirname(dirname(resolved))) !== 'eval') {
    throw new Error('refusing to remove a directory outside eval panes');
  }
  return resolved;
}
export async function createEvalPane(layoutHome: string, runId: string): Promise<EvalPane> {
  if (!isSafeRunId(runId)) {
    throw new Error('invalid eval run id');
  }
  const base = join(layoutHome, 'eval', 'panes');
  await mkdir(base, { recursive: true, mode: 0o700 });
  await chmod(base, 0o700);
  const paneDir = join(base, runId);
  const paneHome = join(paneDir, 'home');
  for (const dir of [paneDir, paneHome, join(paneDir, 'tmp')]) {
    await mkdir(dir, { mode: 0o700 });
    await chmod(dir, 0o700);
  }
  const markerPath = join(paneDir, EVAL_OWNER_MARKER);
  const marker: EvalPaneMarker = { pid: process.pid, runId, createdAt: new Date().toISOString() };
  writePrivateFile(markerPath, JSON.stringify(marker));
  return { paneDir, paneHome, markerPath };
}
export async function removeEvalPane(paneDir: string): Promise<void> {
  await rm(assertSafePaneDir(paneDir), { recursive: true, force: true });
}
export function isProcessAlive(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    return code !== 'ESRCH';
  }
}
async function shouldReapPane(dirPath: string, maxAgeMs: number, now: number): Promise<boolean> {
  try {
    const raw = await readFile(join(dirPath, EVAL_OWNER_MARKER), 'utf8');
    const marker: unknown = JSON.parse(raw);
    if (typeof marker === 'object' && marker !== null && 'pid' in marker) {
      const pid = marker.pid;
      if (typeof pid === 'number' && !isProcessAlive(pid)) {
        return true;
      }
    }
  } catch {}
  try {
    const stats = await stat(dirPath);
    return now - stats.mtimeMs > maxAgeMs;
  } catch {
    return false;
  }
}
export async function reapEvalPanes(
  layoutHome: string,
  maxAgeMs: number = EVAL_PANE_MAX_AGE_MS,
): Promise<void> {
  const base = join(layoutHome, 'eval', 'panes');
  const entries = await readdir(base, { withFileTypes: true }).catch(() => []);
  const now = Date.now();
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const dirPath = join(base, entry.name);
    try {
      if (await shouldReapPane(dirPath, maxAgeMs, now)) {
        await removeEvalPane(dirPath);
      }
    } catch {}
  }
}
export function writePrivateFile(path: string, content: string | Uint8Array): void {
  writeFileSync(path, content, { mode: 0o600 });
  chmodSync(path, 0o600);
}
export function copyUserAuthFile(source: string, dest: string): void {
  if (!statSync(source).isFile()) {
    throw new Error('auth source is not a regular file');
  }
  rmSync(dest, { force: true });
  copyFileSync(source, dest);
  chmodSync(dest, 0o600);
}
export function isRegularFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
function isForbiddenEnvKey(key: string, policy: CliEnvPolicy): boolean {
  if (key === 'AI_AGENT') {
    return true;
  }
  if (policy.allowedSecretKeys?.includes(key)) {
    return false;
  }
  if (SECRET_ENV_KEY_PATTERN.test(key)) {
    return true;
  }
  if (policy.allowedKeys?.includes(key)) {
    return false;
  }
  if (policy.allowedPrefixes?.some((prefix) => key.startsWith(prefix))) {
    return false;
  }
  if (policy.blockedKeys?.includes(key)) {
    return true;
  }
  return policy.blockedPrefixes?.some((prefix) => key.startsWith(prefix)) ?? false;
}
export function buildWhitelistedEnv(
  paneHome: string,
  extra: Record<string, string> = {},
  policy: CliEnvPolicy = {},
  pathEnv?: string,
): Record<string, string> {
  const resolvedPath =
    pathEnv !== undefined && pathEnv.length > 0 ? pathEnv : (process.env.PATH ?? DEFAULT_PATH);
  const env: Record<string, string> = {
    PATH: resolvedPath,
    HOME: paneHome,
    USER: process.env.USER ?? process.env.LOGNAME ?? '',
    LANG: process.env.LANG ?? 'en_US.UTF-8',
    TERM: process.env.TERM ?? 'dumb',
    TMPDIR: join(dirname(paneHome), 'tmp'),
  };
  for (const [key, value] of Object.entries(extra)) {
    if (!isForbiddenEnvKey(key, policy)) {
      env[key] = value;
    }
  }
  env.PATH = resolvedPath;
  return env;
}
export function spawnDetached<In extends 'ignore' | 'pipe'>(
  argv: readonly string[],
  opts: SpawnDetachedOptions<In>,
): CliProcess<In> {
  return Bun.spawn([...argv], {
    cwd: opts.cwd,
    env: opts.env,
    stdin: opts.stdin,
    stdout: 'pipe',
    stderr: 'pipe',
    detached: true,
  });
}
export async function waitForDetachedExit(proc: CliProcess): Promise<ExternalCliExit> {
  try {
    const code = await proc.exited;
    const rawSignal = proc.signalCode;
    const signal = rawSignal === null ? null : String(rawSignal);
    return { code: signal === null ? code : null, signal };
  } catch {
    return { code: null, signal: null };
  }
}
export function terminateProcessGroup(pid: number, signal: NodeJS.Signals): void {
  if (!Number.isSafeInteger(pid) || pid <= 1 || pid === process.pid) {
    return;
  }
  try {
    process.kill(-pid, signal);
    return;
  } catch {}
  try {
    process.kill(pid, signal);
  } catch {}
}
async function waitForExitOrTimeout(exited: Promise<unknown>, timeoutMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolveExit) => {
    timer = setTimeout(() => resolveExit(false), timeoutMs);
  });
  const result = await Promise.race([
    exited.then(
      () => true,
      () => true,
    ),
    timeout,
  ]);
  if (timer !== undefined) {
    clearTimeout(timer);
  }
  return result;
}
export async function cancelDetachedProcess(
  proc: CliProcess,
  exit: Promise<unknown>,
  graceMs: number = EVAL_CANCEL_GRACE_MS,
): Promise<void> {
  if (proc.exitCode === null && proc.signalCode === null) {
    terminateProcessGroup(proc.pid, 'SIGTERM');
  }
  if (await waitForExitOrTimeout(exit, graceMs)) {
    return;
  }
  terminateProcessGroup(proc.pid, 'SIGKILL');
  await exit.catch(() => undefined);
}
function retainTail(current: Uint8Array, chunk: Uint8Array, limit: number): Uint8Array {
  if (chunk.length >= limit) {
    return chunk.slice(chunk.length - limit);
  }
  const combined = new Uint8Array(current.length + chunk.length);
  combined.set(current, 0);
  combined.set(chunk, current.length);
  return combined.length <= limit ? combined : combined.slice(combined.length - limit);
}
export async function collectStderrBounded(
  stream: ReadableStream<Uint8Array> | undefined,
  maxBytes: number,
): Promise<string> {
  if (stream === undefined) {
    return '';
  }
  const limit = Math.max(0, Math.floor(maxBytes));
  const reader = stream.getReader();
  let tail: Uint8Array = new Uint8Array(0);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (limit > 0) {
        tail = retainTail(tail, value, limit);
      }
    }
  } catch {}
  try {
    await reader.cancel();
  } catch {}
  return Buffer.from(tail).toString('utf8');
}
export async function* iterateLines(
  stream: ReadableStream<Uint8Array> | undefined,
): AsyncGenerator<string> {
  if (stream === undefined) {
    return;
  }
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        yield line.endsWith('\r') ? line.slice(0, -1) : line;
        newlineIndex = buffer.indexOf('\n');
      }
    }
    buffer += decoder.decode();
    if (buffer.length > 0) {
      yield buffer.endsWith('\r') ? buffer.slice(0, -1) : buffer;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {}
  }
}
export function isEnoentError(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
    return true;
  }
  let message = '';
  if (error instanceof Error) {
    message = error.message;
  } else if (typeof error === 'string') {
    message = error;
  }
  return /\bENOENT\b/.test(message);
}

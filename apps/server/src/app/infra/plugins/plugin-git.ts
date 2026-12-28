import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  isIpLiteral,
  isPrivateAddress,
  stripHostBrackets,
} from '../../domain/browser/host-allowlist.ts';
import {
  PluginConflictException,
  PluginValidationException,
} from '../../domain/plugin/plugin.error.ts';

const PLUGIN_GIT_TIMEOUT_MS = 120_000;
const GITHUB_SHORTHAND_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const SCHEME_PREFIX_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

export interface ResolveGitSourceOptions {
  /** Internal test-only opt-in to allow local filesystem git repositories. */
  allowLocalFile?: boolean;
}

export interface ClonePluginRequest {
  source: string;
  dest: string;
  ref?: string;
  /** Internal test-only opt-in to allow cloning local filesystem git repositories. */
  allowLocalFile?: boolean;
}

export interface PluginRevision {
  revision: string;
}

export interface UpdatePluginCheckoutRequest {
  path: string;
  ref?: string;
}

interface SpawnGitResult {
  code: number;
  stdout: string;
  stderr: string;
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function assertHttpsGitUrl(source: string): string {
  const trimmed = source.trim();
  if (
    trimmed.length === 0 ||
    hasControlChar(trimmed) ||
    /\s/.test(trimmed) ||
    trimmed.startsWith('-') ||
    /^ext::/i.test(trimmed)
  ) {
    throw new PluginValidationException(`unsafe git source URL: ${trimmed}`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new PluginValidationException(`git source must be a valid https:// URL: ${trimmed}`);
  }
  if (parsed.protocol !== 'https:') {
    throw new PluginValidationException(
      `unsupported git protocol "${parsed.protocol}" — only https:// is allowed`,
    );
  }
  const bareHost = stripHostBrackets(parsed.hostname);
  if (!bareHost || bareHost.startsWith('-')) {
    throw new PluginValidationException(`invalid git remote host: ${trimmed}`);
  }
  if (
    bareHost === 'localhost' ||
    bareHost.endsWith('.localhost') ||
    (isIpLiteral(bareHost) && isPrivateAddress(bareHost))
  ) {
    throw new PluginValidationException(`private or loopback git host is blocked: ${bareHost}`);
  }
  return trimmed;
}

function assertLocalGitSource(source: string): string {
  const trimmed = source.trim();
  if (
    trimmed.length === 0 ||
    hasControlChar(trimmed) ||
    trimmed.startsWith('-') ||
    /^ext::/i.test(trimmed) ||
    /^git@/i.test(trimmed)
  ) {
    throw new PluginValidationException(`unsafe git source: ${trimmed}`);
  }
  if (SCHEME_PREFIX_RE.test(trimmed)) {
    return assertHttpsGitUrl(trimmed);
  }
  return trimmed;
}

export function resolveGitSource(source: string, options?: ResolveGitSourceOptions): string {
  const trimmed = source.trim();
  if (trimmed.length === 0) {
    throw new PluginValidationException('source is required');
  }
  if (hasControlChar(trimmed) || trimmed.startsWith('-') || /^ext::/i.test(trimmed)) {
    throw new PluginValidationException(`unsafe git source: ${trimmed}`);
  }
  if (GITHUB_SHORTHAND_RE.test(trimmed) && !trimmed.includes('..')) {
    const withoutGit = trimmed.endsWith('.git') ? trimmed.slice(0, -4) : trimmed;
    return `https://github.com/${withoutGit}.git`;
  }
  if (
    options?.allowLocalFile === true &&
    !SCHEME_PREFIX_RE.test(trimmed) &&
    !/^git@/i.test(trimmed)
  ) {
    return assertLocalGitSource(trimmed);
  }
  return assertHttpsGitUrl(trimmed);
}

export function buildPluginGitArgs(
  args: readonly string[],
  options?: { allowLocalFile?: boolean },
): string[] {
  const prefix: string[] = [];
  if (options?.allowLocalFile !== true) {
    prefix.push('-c', 'protocol.file.allow=never');
  }
  prefix.push(
    '-c',
    'protocol.ext.allow=never',
    '-c',
    'core.hooksPath=/dev/null',
    '-c',
    'core.fsmonitor=false',
  );
  return [...prefix, ...args];
}

export function buildPluginCloneArgs(
  request: Pick<ClonePluginRequest, 'source' | 'dest'>,
): string[] {
  return ['clone', '--depth', '1', '--no-recurse-submodules', '--', request.source, request.dest];
}

const GITHUB_CLONE_RE = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/i;

export async function clonePlugin(request: ClonePluginRequest): Promise<PluginRevision> {
  const allowLocalFile = request.allowLocalFile === true;
  const source = allowLocalFile
    ? assertLocalGitSource(request.source)
    : assertHttpsGitUrl(request.source);
  const dest = request.dest;
  if (existsSync(dest)) {
    throw new PluginConflictException(`plugin path exists: ${dest}`);
  }
  if (request.ref !== undefined && request.ref.length > 0) {
    assertGitRef(request.ref);
  }
  await assertGithubRepoVisible(source);
  await mkdir(dirname(dest), { recursive: true });
  await runGit(dirname(dest), buildPluginCloneArgs({ source, dest }), { allowLocalFile });
  if (request.ref !== undefined && request.ref.length > 0) {
    await runGit(
      dest,
      ['fetch', '--depth', '1', '--no-recurse-submodules', 'origin', request.ref],
      {
        allowLocalFile,
      },
    );
    await runGit(dest, ['checkout', '--force', 'FETCH_HEAD'], { allowLocalFile });
  }
  const revision = await runGit(dest, ['rev-parse', 'HEAD'], { allowLocalFile });
  return { revision };
}

async function assertGithubRepoVisible(source: string): Promise<void> {
  const match = GITHUB_CLONE_RE.exec(source);
  if (match === null) {
    return;
  }
  const owner = match[1] as string;
  const repo = match[2] as string;
  if (owner === '.' || owner === '..' || repo === '.' || repo === '..') {
    return;
  }
  let response: Response;
  try {
    response = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      {
        headers: { accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(10_000),
      },
    );
  } catch {
    return;
  }
  if (response.status === 404) {
    throw new PluginValidationException(
      `repository not found (or private): ${owner}/${repo} — GitHub hides private and missing repos behind the same 404 for anonymous access`,
    );
  }
}

export function isMarketplaceJsonUrl(source: string): boolean {
  const trimmed = source.trim();
  return /^https?:\/\//i.test(trimmed) && /marketplace\.json(\?|$)/i.test(trimmed);
}

export function slugFromSource(source: string): string {
  const trimmed = source
    .trim()
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '');
  if (GITHUB_SHORTHAND_RE.test(trimmed) && !trimmed.includes('..')) {
    return sanitizeSlug(trimmed.replace(/\//g, '-'));
  }
  try {
    const url = new URL(trimmed);
    const parts = url.pathname.split('/').filter(Boolean);
    const last = parts.at(-1)?.replace(/\.json$/i, '') ?? 'marketplace';
    const owner = parts.at(-2);
    if (owner && last) {
      return sanitizeSlug(`${owner}-${last}`);
    }
    return sanitizeSlug(last);
  } catch {
    const segment = trimmed.split(/[/:]/).filter(Boolean).at(-1) ?? 'marketplace';
    return sanitizeSlug(segment);
  }
}

function sanitizeSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/\.\.+/g, '-')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[._-]+/, '');
  return cleaned || 'marketplace';
}

export async function updatePluginCheckout(
  request: UpdatePluginCheckoutRequest,
): Promise<PluginRevision> {
  const cwd = request.path;
  if (request.ref !== undefined) {
    assertGitRef(request.ref);
    await runGit(cwd, ['fetch', '--depth', '1', '--no-recurse-submodules', 'origin', request.ref]);
    await runGit(cwd, ['checkout', '--force', 'FETCH_HEAD']);
  } else {
    await runGit(cwd, ['fetch', '--depth', '1', '--no-recurse-submodules', 'origin']);
    await runGit(cwd, ['reset', '--hard', 'FETCH_HEAD']);
  }
  const revision = await runGit(cwd, ['rev-parse', 'HEAD']);
  return { revision };
}

export async function removePluginPath(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true });
}

function assertGitRef(ref: string): void {
  if (ref.length === 0 || ref.startsWith('-') || hasControlChar(ref) || /\s/.test(ref)) {
    throw new PluginValidationException('invalid ref');
  }
}

async function runGit(
  cwd: string,
  args: string[],
  options?: { allowLocalFile?: boolean },
): Promise<string> {
  const res = await spawnGit({ cwd, args, allowLocalFile: options?.allowLocalFile });
  if (res.code !== 0) {
    const detail = (res.stderr || res.stdout).trim();
    throw new Error(detail || `git ${args[0] ?? ''} failed (${res.code})`);
  }
  return res.stdout.trim();
}

async function spawnGit(request: {
  cwd: string;
  args: string[];
  timeoutMs?: number;
  allowLocalFile?: boolean;
}): Promise<SpawnGitResult> {
  const timeoutMs = request.timeoutMs ?? PLUGIN_GIT_TIMEOUT_MS;
  const fullArgs = buildPluginGitArgs(request.args, { allowLocalFile: request.allowLocalFile });
  let proc: ReturnType<typeof Bun.spawn> | undefined;
  try {
    proc = Bun.spawn(['git', ...fullArgs], {
      cwd: request.cwd,
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_ASKPASS: 'echo',
      },
    });
  } catch (err) {
    const msg = String(err);
    if (/ENOENT|not found/i.test(msg)) {
      throw new Error('git not found');
    }
    throw err;
  }
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    try {
      proc?.kill();
    } catch {
      undefined;
    }
  }, timeoutMs);
  try {
    const stdoutStream =
      proc.stdout != null && typeof proc.stdout !== 'number'
        ? (proc.stdout as ReadableStream)
        : null;
    const stderrStream =
      proc.stderr != null && typeof proc.stderr !== 'number'
        ? (proc.stderr as ReadableStream)
        : null;
    const [stdout, stderr, code] = await Promise.all([
      stdoutStream ? new Response(stdoutStream).text() : '',
      stderrStream ? new Response(stderrStream).text() : '',
      proc.exited,
    ]);
    if (timedOut) {
      throw new Error('git timeout');
    }
    return { code, stdout, stderr };
  } finally {
    clearTimeout(timeout);
  }
}

import { isIpLiteral, isPrivateAddress } from '../../../../domain/browser/host-allowlist.ts';
import { GitOperationException } from '../../../../domain/source/source.error.ts';
import { gitEnv } from './git-env.ts';

const SCP_REMOTE_RE = /^([a-zA-Z0-9._-]+)@([a-zA-Z0-9][a-zA-Z0-9._-]*):([^\s]+)$/;

export function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function assertSafeBranch(branch: string): void {
  const trimmed = branch.trim();
  if (
    !trimmed ||
    trimmed.startsWith('-') ||
    trimmed.includes('..') ||
    trimmed.startsWith('/') ||
    trimmed.includes('\\') ||
    hasControlChar(trimmed)
  ) {
    throw new GitOperationException(`invalid branch name: ${branch}`);
  }
}

function stripUrlHostBrackets(hostname: string): string {
  const lower = hostname.trim().toLowerCase().replace(/\.$/, '');
  const unbracketed = lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower;
  const zoneIndex = unbracketed.indexOf('%');
  return zoneIndex === -1 ? unbracketed : unbracketed.slice(0, zoneIndex);
}

function unsafeRemoteError(url: string, detail?: string): GitOperationException {
  const suffix = detail === undefined ? '' : ` (${detail})`;
  return new GitOperationException(`unsafe git remote URL${suffix}: ${sanitizeGitText(url)}`);
}

function assertSafeHttpHost(url: string, bareHost: string): void {
  if (
    bareHost === 'localhost' ||
    bareHost.endsWith('.localhost') ||
    (isIpLiteral(bareHost) && isPrivateAddress(bareHost))
  ) {
    throw unsafeRemoteError(url, 'private HTTP host blocked');
  }
}

function assertSafeSchemeUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw unsafeRemoteError(url);
  }
  const bareHost = stripUrlHostBrackets(parsed.hostname);
  if (!bareHost || bareHost.startsWith('-')) {
    throw unsafeRemoteError(url);
  }
  if (parsed.protocol === 'https:') {
    return;
  }
  if (parsed.protocol === 'ssh:') {
    if (parsed.username.startsWith('-')) {
      throw unsafeRemoteError(url);
    }
    return;
  }
  if (parsed.protocol === 'http:') {
    assertSafeHttpHost(url, bareHost);
    return;
  }
  throw unsafeRemoteError(url);
}

function assertSafeScpUrl(url: string): void {
  const scp = SCP_REMOTE_RE.exec(url);
  if (scp === null) {
    throw unsafeRemoteError(url);
  }
  const user = scp[1] ?? '';
  const pathPart = scp[3] ?? '';
  if (user.startsWith('-') || pathPart.startsWith(':') || pathPart.startsWith('//')) {
    throw unsafeRemoteError(url);
  }
}

export function assertSafeGitRemoteUrl(url: string): void {
  if (
    !url ||
    hasControlChar(url) ||
    /\s/.test(url) ||
    url.startsWith('-') ||
    /^ext::/i.test(url) ||
    /^file:/i.test(url)
  ) {
    throw unsafeRemoteError(url);
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(url)) {
    assertSafeSchemeUrl(url);
    return;
  }
  assertSafeScpUrl(url);
}

export function assertSafeLocalGitUrl(url: string): void {
  if (!url || url.startsWith('-') || hasControlChar(url) || /^ext::/i.test(url)) {
    throw unsafeRemoteError(url);
  }
}

export function buildGitCloneArgs(input: {
  url: string;
  partialPath: string;
  branch?: string;
  credentialHelper?: string;
  allowLocalFile: boolean;
}): string[] {
  const args: string[] = [];
  if (!input.allowLocalFile) {
    args.push('-c', 'protocol.file.allow=never');
  }
  if (input.credentialHelper) {
    args.push('-c', `credential.helper=${input.credentialHelper}`);
  }
  args.push('clone');
  if (input.branch) {
    args.push('--branch', input.branch);
  }
  args.push('--', input.url, input.partialPath);
  return args;
}

export function sanitizeGitText(text: string): string {
  return text
    .replace(/\b(https?|git|ssh):\/\/[^\s'"\\]+/gi, (url) => {
      try {
        const parsed = new URL(url);
        if (parsed.username || parsed.password) {
          parsed.username = '';
          parsed.password = '';
          return parsed.toString();
        }
      } catch {
        return url.replace(/\/\/[^/@\s]+@/g, '//');
      }
      return url;
    })
    .replace(/\/\/[^/@\s]+@/g, '//');
}

export async function runGit(args: string[], cwd?: string): Promise<string> {
  const proc = Bun.spawn(['git', '-c', 'protocol.ext.allow=never', ...args], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
    env: gitEnv({ GIT_TERMINAL_PROMPT: '0' }),
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) {
    const safeArgs = args.map((arg) => sanitizeGitText(arg)).join(' ');
    const detail = sanitizeGitText((stderr || stdout || `exit ${code}`).trim());
    throw new GitOperationException(`git ${safeArgs} failed: ${detail}`);
  }
  return stdout.trim();
}

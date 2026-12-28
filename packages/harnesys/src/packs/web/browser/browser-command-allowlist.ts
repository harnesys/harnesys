import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { browserHome } from './browser-home.ts';

const GET_SUBCOMMANDS = new Set(['title', 'text', 'url', 'count']);
const IS_SUBCOMMANDS = new Set(['visible', 'enabled', 'checked']);

const SIMPLE_COMMANDS = new Set([
  'open',
  'snapshot',
  'click',
  'dblclick',
  'type',
  'fill',
  'press',
  'hover',
  'focus',
  'select',
  'check',
  'uncheck',
  'scroll',
  'scrollintoview',
  'wait',
  'back',
  'forward',
  'reload',
  'tab',
  'screenshot',
  'close',
]);

const ALLOWED_FLAGS = new Set([
  '--json',
  '--text',
  '--timeout',
  '--full-page',
  '--label',
  '--interactive',
  '--compact',
  '--depth',
  '--selector',
  '--new-tab',
  '--by',
  '-i',
  '-c',
  '-d',
  '-s',
]);

export class BrowserCommandNotAllowedError extends Error {
  readonly command: string;
  readonly code = 'browser_command_not_allowed';

  constructor(command: string, reason: string) {
    super(
      `[browser_command_not_allowed] "${command}" is unavailable in credentialed sessions: ${reason}. Use the allowed interaction commands, or ask the user for a separate session.`,
    );
    this.name = 'BrowserCommandNotAllowedError';
    this.command = command;
  }
}

export function assertBrowserCommandAllowed(command: string, args: readonly string[]): void {
  if (!SIMPLE_COMMANDS.has(command)) {
    if (command === 'get') {
      assertGetCommand(args);
      return;
    }
    if (command === 'is') {
      assertSubcommand(command, args, IS_SUBCOMMANDS);
      assertFlagsAllowed(command, args);
      return;
    }
    throw new BrowserCommandNotAllowedError(command, 'command is not on the allowlist');
  }
  assertFlagsAllowed(command, args);
  assertNavigationTarget(command, args);
}

function assertNavigationTarget(command: string, args: readonly string[]): void {
  if (command === 'open') {
    assertSafeTargets(command, args);
    return;
  }
  if (command === 'tab' && args[0] === 'new') {
    assertSafeTargets(command, args.slice(1));
  }
}

function assertSafeTargets(command: string, tokens: readonly string[]): void {
  for (let index = 0; index < tokens.length; index += 1) {
    const raw = tokens[index] ?? '';
    const token = raw.trim();
    if (token.length === 0) {
      throw new BrowserCommandNotAllowedError(
        command,
        'only http:// and https:// URLs are allowed in credentialed sessions',
      );
    }
    if (token.startsWith('-')) {
      if (VALUE_FLAGS.has(token)) {
        index += 1;
      }
      continue;
    }
    let parsed: URL;
    try {
      parsed = new URL(token);
    } catch {
      throw new BrowserCommandNotAllowedError(
        command,
        'only http:// and https:// URLs are allowed in credentialed sessions',
      );
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new BrowserCommandNotAllowedError(
        command,
        'only http:// and https:// URLs are allowed in credentialed sessions',
      );
    }
  }
}

function assertGetCommand(args: readonly string[]): void {
  assertSubcommand('get', args, GET_SUBCOMMANDS);
  assertFlagsAllowed('get', args);
}

function assertSubcommand(
  command: string,
  args: readonly string[],
  allowed: ReadonlySet<string>,
): void {
  const sub = args[0];
  if (sub === undefined || !allowed.has(sub)) {
    throw new BrowserCommandNotAllowedError(command, `subcommand "${sub ?? ''}" is not allowed`);
  }
}

const VALUE_FLAGS = new Set([
  '--text',
  '--timeout',
  '--selector',
  '--depth',
  '--label',
  '--by',
  '-s',
  '-d',
]);

function assertFlagsAllowed(command: string, args: readonly string[]): void {
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index] ?? '';
    if (token === '-' || /^-\d/.test(token)) {
      continue;
    }
    if (!token.startsWith('-')) {
      continue;
    }
    if (!ALLOWED_FLAGS.has(token)) {
      throw new BrowserCommandNotAllowedError(command, `flag "${token}" is not allowed`);
    }
    if (VALUE_FLAGS.has(token)) {
      index += 1;
    }
  }
}

function policyDir(env: NodeJS.ProcessEnv = process.env): string {
  return join(browserHome(env), 'browser-policy');
}

const POLICY_DENY = [
  'evaluate',
  'addscript',
  'addinitscript',
  'addstyle',
  'expose',
  'setcontent',
  'cookies_set',
  'cookies_clear',
  'state_save',
  'state_load',
  'state_list',
  'state_show',
  'state_clear',
  'state_rename',
  'storage_get',
  'storage_set',
  'storage_clear',
  'network_route',
  'network_unroute',
  'network_requests',
  'har_start',
  'har_stop',
  'flow_save',
  'flow_run',
  'flow_steps',
  'upload',
  'download',
  'waitfordownload',
  'webmcp',
  'batch',
] as const;

const LOGIN_POLICY_DENY = POLICY_DENY.filter((action) => action !== 'cookies_set');

const policyPathCache = new Map<string, string>();

async function writePolicy(
  dir: string,
  filename: string,
  deny: readonly string[],
): Promise<string> {
  const filePath = join(dir, filename);
  const cached = policyPathCache.get(filePath);
  if (cached !== undefined) {
    return cached;
  }
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await chmod(dir, 0o700).catch(() => {});
  await writeFile(filePath, JSON.stringify({ default: 'allow', deny }), { mode: 0o600 });
  await chmod(filePath, 0o600).catch(() => {});
  policyPathCache.set(filePath, filePath);
  return filePath;
}

export async function hardenedActionPolicyPath(
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  return writePolicy(policyDir(env), 'action-policy.json', POLICY_DENY);
}

export async function loginActionPolicyPath(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  return writePolicy(policyDir(env), 'login-action-policy.json', LOGIN_POLICY_DENY);
}

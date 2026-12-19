import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { type CliTextRedaction, collectAuthSecretValues } from '../cli-text-redaction.ts';
import {
  buildWhitelistedEnv,
  type CliEnvPolicy,
  copyUserAuthFile,
  isRegularFile,
  writePrivateFile,
} from '../isolated-cli-home.ts';
import {
  mergeOpencodeCatalogMetadata,
  type OpencodeCatalogMetadata,
  parseOpencodeConfigMetadata,
  parseOpencodeModelsCacheMetadata,
} from './opencode-catalog.ts';
import { PROVIDER_ENV_BLOCKED_PREFIXES } from './provider-env-policy.ts';

const OPENCODE_ENV_ALLOWED_KEYS = ['OPENCODE_CONFIG_DIR', 'OPENCODE_DISABLE_AUTOUPDATE'] as const;
const OPENCODE_ENV_POLICY: CliEnvPolicy = {
  allowedKeys: OPENCODE_ENV_ALLOWED_KEYS,
  blockedPrefixes: ['OPENCODE_', ...PROVIDER_ENV_BLOCKED_PREFIXES],
};
const OPENCODE_CONFIG_FILES = ['opencode.json', 'opencode.jsonc'] as const;
const OPENCODE_ENV_REFERENCE_PATTERN = /\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g;
const OPENCODE_CONFIG_RESERVED_ENV_KEYS = new Set([
  'HOME',
  'PATH',
  'USER',
  'LOGNAME',
  'LANG',
  'TERM',
  'TMPDIR',
  'AI_AGENT',
]);

export function buildOpencodeEnv(
  paneHome: string,
  extra: Record<string, string>,
  referencedEnvKeys: readonly string[] = [],
  pathEnv?: string,
): Record<string, string> {
  const policy: CliEnvPolicy =
    referencedEnvKeys.length === 0
      ? OPENCODE_ENV_POLICY
      : { ...OPENCODE_ENV_POLICY, allowedSecretKeys: referencedEnvKeys };
  return buildWhitelistedEnv(paneHome, extra, policy, pathEnv);
}

function opencodeCachePath(): string {
  return join(homedir(), '.cache', 'opencode', 'models.json');
}

function opencodeHostDbPath(): string {
  return join(homedir(), '.local', 'share', 'opencode', 'opencode.db');
}

function isReservedConfigEnvKey(key: string): boolean {
  return (
    OPENCODE_CONFIG_RESERVED_ENV_KEYS.has(key) ||
    key.startsWith('OPENCODE_') ||
    key.startsWith('XDG_')
  );
}

export function extractOpencodeEnvReferences(contents: readonly string[]): string[] {
  const names = new Set<string>();
  for (const content of contents) {
    for (const match of content.matchAll(OPENCODE_ENV_REFERENCE_PATTERN)) {
      const name = match[1];
      if (name !== undefined && !isReservedConfigEnvKey(name)) {
        names.add(name);
      }
    }
  }
  return [...names];
}

export interface OpencodeConfigCopy {
  readonly allowedEnvKeys: string[];
  readonly configEnv: Record<string, string>;
  readonly secretValues: string[];
  readonly metadata: OpencodeCatalogMetadata;
}

function copyModelsCache(cacheDir: string): string | null {
  const source = opencodeCachePath();
  if (!isRegularFile(source)) {
    return null;
  }
  const dest = join(cacheDir, 'opencode', 'models.json');
  mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
  copyUserAuthFile(source, dest);
  return readFileSync(dest, 'utf8');
}

export function copyOpencodeConfigFiles(configDir: string, cacheDir: string): OpencodeConfigCopy {
  const contents: string[] = [];
  const sourceDir = join(homedir(), '.config', 'opencode');
  for (const name of OPENCODE_CONFIG_FILES) {
    const source = join(sourceDir, name);
    if (!isRegularFile(source)) {
      continue;
    }
    const content = readFileSync(source, 'utf8');
    contents.push(content);
    writePrivateFile(join(configDir, name), content);
  }
  const cacheContent = copyModelsCache(cacheDir);
  const metadata = mergeOpencodeCatalogMetadata(
    parseOpencodeModelsCacheMetadata(cacheContent),
    parseOpencodeConfigMetadata(contents),
  );
  const referencedKeys = extractOpencodeEnvReferences(contents);
  const configEnv: Record<string, string> = {};
  for (const key of referencedKeys) {
    const value = process.env[key];
    if (value !== undefined) {
      configEnv[key] = value;
    }
  }
  return {
    allowedEnvKeys: Object.keys(configEnv),
    configEnv,
    secretValues: Object.values(configEnv),
    metadata,
  };
}

function hostOpencodeEnv(pathEnv?: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !key.startsWith('OPENCODE_') && !key.startsWith('XDG_')) {
      env[key] = value;
    }
  }
  if (pathEnv !== undefined && pathEnv.length > 0) {
    env.PATH = pathEnv;
  }
  env.HOME = homedir();
  env.XDG_DATA_HOME = join(homedir(), '.local', 'share');
  env.XDG_CACHE_HOME = join(homedir(), '.cache');
  env.XDG_STATE_HOME = join(homedir(), '.local', 'state');
  return env;
}

function collectCredentialExportSecrets(exportJson: string): string[] {
  try {
    const parsed: unknown = JSON.parse(exportJson);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const secrets = new Set<string>();
    for (const entry of parsed) {
      if (typeof entry !== 'object' || entry === null || !('value' in entry)) {
        continue;
      }
      for (const secret of collectAuthSecretValues(JSON.stringify(entry.value))) {
        secrets.add(secret);
      }
    }
    return [...secrets].slice(0, 200);
  } catch {
    return [];
  }
}

export function seedOpencodeCredentials(input: {
  paneDir: string;
  paneHome: string;
  env: Record<string, string>;
  binaryPath?: string | null;
  pathEnv?: string;
}): string[] {
  const binaryPath = input.binaryPath === undefined ? Bun.which('opencode') : input.binaryPath;
  if (binaryPath === null || !isRegularFile(opencodeHostDbPath())) {
    return [];
  }
  const exported = Bun.spawnSync([binaryPath, 'auth', 'export'], {
    env: hostOpencodeEnv(input.pathEnv),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: 10_000,
  });
  if (exported.exitCode !== 0) {
    return [];
  }
  const exportJson = exported.stdout.toString();
  if (exportJson.trim().length === 0) {
    return [];
  }
  const tmpDir = join(input.paneDir, 'tmp');
  mkdirSync(tmpDir, { recursive: true, mode: 0o700 });
  const exportPath = join(tmpDir, 'auth-export.json');
  try {
    writePrivateFile(exportPath, exportJson);
    Bun.spawnSync([binaryPath, 'auth', 'import', '--standalone', exportPath], {
      env: input.env,
      cwd: input.paneDir,
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: 10_000,
    });
  } finally {
    rmSync(exportPath, { force: true });
  }
  return collectCredentialExportSecrets(exportJson);
}

export function mergeRedactionSecrets(
  redaction: CliTextRedaction,
  secrets: readonly string[],
): CliTextRedaction {
  return { ...redaction, secrets: [...(redaction.secrets ?? []), ...secrets] };
}

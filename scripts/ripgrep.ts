import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const ROOT = join(import.meta.dir, '..');
export const RIPGREP_VERSION = '16.0.0';

interface RipgrepTargetSpec {
  asset: string;
  sha256: string;
  archive: 'tar.gz' | 'zip';
  binary: string;
}

export const RIPGREP_TARGETS = {
  'darwin-arm64': {
    asset: `ripgrep-${RIPGREP_VERSION}-aarch64-apple-darwin.tar.gz`,
    sha256: '5a145656d5067144001bfce6648767fd3254599aa736f1ffdb7fb907760b8ca1',
    archive: 'tar.gz',
    binary: 'rg',
  },
  'darwin-x64': {
    asset: `ripgrep-${RIPGREP_VERSION}-x86_64-apple-darwin.tar.gz`,
    sha256: 'aa9183b0e0bfac03c5818895ad18b75001c402d230063898abfe5a58cd413caa',
    archive: 'tar.gz',
    binary: 'rg',
  },
  'linux-arm64': {
    asset: `ripgrep-${RIPGREP_VERSION}-aarch64-unknown-linux-musl.tar.gz`,
    sha256: '374f1886be881e8e8683d7107278f7af1b6017fda75eb97de71f5783f42b0110',
    archive: 'tar.gz',
    binary: 'rg',
  },
  'linux-x64': {
    asset: `ripgrep-${RIPGREP_VERSION}-x86_64-unknown-linux-musl.tar.gz`,
    sha256: '54268ab4643c00a290a29b0086066d64b3f56236dd805ec64629a86f9bd29fd0',
    archive: 'tar.gz',
    binary: 'rg',
  },
  'windows-arm64': {
    asset: `ripgrep-${RIPGREP_VERSION}-aarch64-pc-windows-msvc.zip`,
    sha256: '3302ede09745d33ca2b287bf3c6434c54cb35c3b408a7d3a265939961add5a1a',
    archive: 'zip',
    binary: 'rg.exe',
  },
  'windows-x64': {
    asset: `ripgrep-${RIPGREP_VERSION}-x86_64-pc-windows-msvc.zip`,
    sha256: 'f418ae83e63046a94a7b5f3a44bf3a169f66e689164856ecee02547131c73931',
    archive: 'zip',
    binary: 'rg.exe',
  },
} as const satisfies Record<string, RipgrepTargetSpec>;

export type RipgrepTarget = keyof typeof RIPGREP_TARGETS;

const RUST_TARGETS: Record<string, RipgrepTarget> = {
  'aarch64-apple-darwin': 'darwin-arm64',
  'x86_64-apple-darwin': 'darwin-x64',
  'aarch64-unknown-linux-gnu': 'linux-arm64',
  'aarch64-unknown-linux-musl': 'linux-arm64',
  'x86_64-unknown-linux-gnu': 'linux-x64',
  'x86_64-unknown-linux-musl': 'linux-x64',
  'aarch64-pc-windows-msvc': 'windows-arm64',
  'x86_64-pc-windows-msvc': 'windows-x64',
};

function isRipgrepTarget(value: string): value is RipgrepTarget {
  return Object.hasOwn(RIPGREP_TARGETS, value);
}

export function currentRipgrepTarget(): RipgrepTarget {
  const platform = process.platform === 'win32' ? 'windows' : process.platform;
  const key = `${platform}-${process.arch}`;
  if (isRipgrepTarget(key)) {
    return key;
  }
  throw new Error(
    `ripgrep: unsupported host platform ${process.platform}/${process.arch} — supported: ${Object.keys(RIPGREP_TARGETS).join(', ')}`,
  );
}

export function ripgrepTargetForRust(rustTarget: string): RipgrepTarget {
  const target = RUST_TARGETS[rustTarget];
  if (target === undefined) {
    throw new Error(
      `ripgrep: unsupported rust target "${rustTarget}" — supported: ${Object.keys(RUST_TARGETS).join(', ')}`,
    );
  }
  return target;
}

export function ripgrepTargetForBun(bunTarget: string): RipgrepTarget {
  const suffix = bunTarget.startsWith('bun-') ? bunTarget.slice(4) : bunTarget;
  if (isRipgrepTarget(suffix)) {
    return suffix;
  }
  throw new Error(
    `ripgrep: unsupported bun target "${bunTarget}" — supported: ${Object.keys(RIPGREP_TARGETS).join(', ')}`,
  );
}

function targetFromArg(raw: string | undefined): RipgrepTarget {
  if (raw === undefined || raw.trim() === '') {
    return currentRipgrepTarget();
  }
  const value = raw.trim();
  if (isRipgrepTarget(value)) {
    return value;
  }
  if (value.startsWith('bun-')) {
    return ripgrepTargetForBun(value);
  }
  if (Object.hasOwn(RUST_TARGETS, value)) {
    return ripgrepTargetForRust(value);
  }
  throw new Error(
    `ripgrep: unknown target "${raw}" — supported: ${Object.keys(RIPGREP_TARGETS).join(', ')} or Rust/Bun triples`,
  );
}

function cacheDir(): string {
  const override = process.env.HARNESYS_RIPGREP_CACHE?.trim();
  return override ? resolve(override) : join(ROOT, '.cache', 'ripgrep', RIPGREP_VERSION);
}

export function cachedRipgrepPath(target: RipgrepTarget): string {
  return join(cacheDir(), target, RIPGREP_TARGETS[target].binary);
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function escapePowerShell(value: string): string {
  return value.replaceAll("'", "''");
}

// Expand-Archive can fail to autoload its PowerShell module when spawned from Bun on Windows,
// reporting success while extracting nothing. Call the .NET zip types directly instead.
export function powershellZipExtractCommand(archivePath: string, destDir: string): string {
  const archive = escapePowerShell(archivePath);
  const dest = escapePowerShell(destDir);
  return [
    `$ErrorActionPreference = 'Stop'`,
    `if (-not ('System.IO.Compression.ZipFile' -as [type])) { Add-Type -AssemblyName System.IO.Compression.FileSystem }`,
    `$zip = [System.IO.Compression.ZipFile]::OpenRead('${archive}')`,
    `try {`,
    `  foreach ($entry in $zip.Entries) {`,
    `    $target = Join-Path '${dest}' $entry.FullName`,
    `    if ($entry.FullName.EndsWith('/') -or $entry.FullName.EndsWith('\\')) {`,
    `      New-Item -ItemType Directory -Force -Path $target | Out-Null`,
    `      continue`,
    `    }`,
    `    $parent = Split-Path -Parent $target`,
    `    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }`,
    `    [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $true)`,
    `  }`,
    `} finally { $zip.Dispose() }`,
  ].join('\n');
}

function extractArchive(archivePath: string, destDir: string, archive: 'tar.gz' | 'zip'): string {
  const result =
    archive === 'zip'
      ? process.platform === 'win32'
        ? Bun.spawnSync(
            [
              'powershell',
              '-NoProfile',
              '-NonInteractive',
              '-Command',
              powershellZipExtractCommand(archivePath, destDir),
            ],
            { stdout: 'pipe', stderr: 'pipe' },
          )
        : Bun.spawnSync(['unzip', '-q', archivePath, '-d', destDir], {
            stdout: 'pipe',
            stderr: 'pipe',
          })
      : Bun.spawnSync(['tar', '-xzf', archivePath, '-C', destDir], {
          stdout: 'pipe',
          stderr: 'pipe',
        });
  const output = [result.stderr.toString().trim(), result.stdout.toString().trim()]
    .filter((line) => line !== '')
    .join('\n');
  if (result.exitCode !== 0) {
    throw new Error(
      `ripgrep: failed to extract ${archivePath}${output === '' ? '' : `: ${output}`}`,
    );
  }
  return output;
}

export function findBinary(dir: string, binary: string): string | undefined {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = findBinary(full, binary);
      if (nested !== undefined) {
        return nested;
      }
      continue;
    }
    if (entry.isFile() && entry.name.toLowerCase() === binary.toLowerCase()) {
      return full;
    }
  }
  return undefined;
}

export async function ensureRipgrepCached(
  target: RipgrepTarget = currentRipgrepTarget(),
): Promise<string> {
  const dest = cachedRipgrepPath(target);
  if (existsSync(dest)) {
    return dest;
  }
  const spec = RIPGREP_TARGETS[target];
  const url = `https://github.com/BurntSushi/ripgrep/releases/download/${RIPGREP_VERSION}/${spec.asset}`;
  const response = await fetch(url, {
    redirect: 'follow',
    headers: { 'user-agent': 'harnesys-ripgrep-stage' },
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) {
    throw new Error(`ripgrep: failed to download ${url}: HTTP ${response.status}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const actual = sha256Hex(bytes);
  if (actual !== spec.sha256) {
    throw new Error(
      `ripgrep: checksum mismatch for ${spec.asset}: expected ${spec.sha256}, got ${actual}`,
    );
  }
  const work = mkdtempSync(join(tmpdir(), 'harnesys-ripgrep-'));
  try {
    const archivePath = join(work, spec.asset);
    writeFileSync(archivePath, bytes);
    const extracted = join(work, 'extract');
    mkdirSync(extracted, { recursive: true });
    const extractOutput = extractArchive(archivePath, extracted, spec.archive);
    const found = findBinary(extracted, spec.binary);
    if (found === undefined) {
      throw new Error(
        `ripgrep: ${spec.asset} does not contain ${spec.binary}${extractOutput === '' ? '' : ` (extractor output: ${extractOutput})`}`,
      );
    }
    mkdirSync(dirname(dest), { recursive: true });
    const temp = `${dest}.tmp-${process.pid}`;
    copyFileSync(found, temp);
    if (!target.startsWith('windows')) {
      chmodSync(temp, 0o755);
    }
    renameSync(temp, dest);
    return dest;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function copyStaged(source: string, dest: string, target: RipgrepTarget): Promise<string> {
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(source, dest);
  if (!target.startsWith('windows')) {
    chmodSync(dest, 0o755);
  }
  return dest;
}

export async function stageBundledRipgrep(input: {
  assetsDir: string;
  target?: RipgrepTarget;
}): Promise<string> {
  const target = input.target ?? currentRipgrepTarget();
  const source = await ensureRipgrepCached(target);
  const dest = join(input.assetsDir, 'bin', target, RIPGREP_TARGETS[target].binary);
  return copyStaged(source, dest, target);
}

export async function stageRipgrepBinary(input: {
  outFile: string;
  target?: RipgrepTarget;
}): Promise<string> {
  const target = input.target ?? currentRipgrepTarget();
  const source = await ensureRipgrepCached(target);
  return copyStaged(source, input.outFile, target);
}

function usage(): string {
  return [
    'usage: bun scripts/ripgrep.ts [options]',
    '',
    'Options:',
    '  --target <key|bun-target|rust-target>  Target platform (default: current host)',
    '  --assets <dir>                         Stage to <dir>/bin/<target>/rg(.exe)',
    '  --out <file>                           Copy binary to a specific file',
    '  --print                                Print cached binary path',
    '',
    `Targets: ${Object.keys(RIPGREP_TARGETS).join(', ')}`,
  ].join('\n');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let targetArg: string | undefined;
  let assetsDir: string | undefined;
  let outFile: string | undefined;
  let printPath = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--help' || arg === '-h') {
      console.log(usage());
      return;
    }
    if (arg === '--print') {
      printPath = true;
      continue;
    }
    if (arg === '--target' || arg === '--assets' || arg === '--out') {
      const value = args[i + 1];
      if (value === undefined) {
        throw new Error(`ripgrep: missing value for ${arg}`);
      }
      i += 1;
      if (arg === '--target') {
        targetArg = value;
      } else if (arg === '--assets') {
        assetsDir = value;
      } else {
        outFile = value;
      }
      continue;
    }
    throw new Error(`ripgrep: unknown argument "${arg}"`);
  }
  const target = targetFromArg(targetArg);
  if (printPath) {
    console.log(await ensureRipgrepCached(target));
  }
  if (assetsDir !== undefined) {
    const staged = await stageBundledRipgrep({ assetsDir: resolve(ROOT, assetsDir), target });
    console.log(`ripgrep: ${target} -> ${staged}`);
  }
  if (outFile !== undefined) {
    const staged = await stageRipgrepBinary({ outFile: resolve(ROOT, outFile), target });
    console.log(`ripgrep: ${target} -> ${staged}`);
  }
  if (!printPath && assetsDir === undefined && outFile === undefined) {
    console.log(await ensureRipgrepCached(target));
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

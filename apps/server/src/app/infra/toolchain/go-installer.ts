import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ToolchainRuntimeAction } from '@harnesys/contracts';
import type { ScannedRuntime } from './runtime-types.ts';

const INDEX_URL = 'https://go.dev/dl/?mode=json&include=all';
const INDEX_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 600_000;
const SDK_DIR = '.sdk';
const GO_RUNTIME_ACTIONS: ToolchainRuntimeAction[] = ['update', 'reinstall', 'remove'];

interface GoFile {
  filename: string;
  os: string;
  arch: string;
  kind: string;
}

interface GoRelease {
  version: string;
  stable: boolean;
  files: GoFile[];
}

export interface GoInstallRequest {
  version: string;
  home: string;
  force?: boolean;
}

export async function downloadGoVersion(request: GoInstallRequest): Promise<ScannedRuntime> {
  const release = await resolveGoRelease(request.version);
  const version = release.version.replace(/^go/, '');
  const target = join(request.home, SDK_DIR, `go${version}`);
  if (!request.force && existsSync(join(target, 'bin', 'go'))) {
    return goRuntimeEntry(version, target);
  }
  const file = release.files.find(
    (candidate) =>
      candidate.kind === 'archive' &&
      candidate.os === goOsName() &&
      candidate.arch === goArchName() &&
      candidate.filename.endsWith('.tar.gz'),
  );
  if (file === undefined) {
    throw new Error(`no Go archive for ${goOsName()}/${goArchName()} in ${release.version}`);
  }
  const archivePath = join(tmpdir(), `harnesys-${file.filename}-${crypto.randomUUID()}`);
  const workDir = join(dirname(target), `.go${version}.tmp-${crypto.randomUUID()}`);
  try {
    const response = await fetch(`https://go.dev/dl/${file.filename}`, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (!response.ok || response.body === null) {
      throw new Error(`${file.filename} is not available (HTTP ${response.status})`);
    }
    await Bun.write(archivePath, await response.arrayBuffer());
    mkdirSync(workDir, { recursive: true });
    await extractArchive(archivePath, workDir);
    await assertGoRuns(workDir, version);
    rmSync(target, { recursive: true, force: true });
    renameSync(workDir, target);
    return goRuntimeEntry(version, target);
  } catch (error) {
    rmSync(workDir, { recursive: true, force: true });
    throw error;
  } finally {
    rmSync(archivePath, { force: true });
  }
}

export async function resolveGoVersion(input: string): Promise<string> {
  const release = await resolveGoRelease(input);
  return release.version.replace(/^go/, '');
}

function goRuntimeEntry(version: string, target: string): ScannedRuntime {
  return {
    id: `go-${version}`,
    language: 'go',
    manager: 'go',
    version,
    binDir: join(target, 'bin'),
    rootDir: target,
    actions: GO_RUNTIME_ACTIONS,
  };
}

async function resolveGoRelease(input: string): Promise<GoRelease> {
  const response = await fetch(INDEX_URL, { signal: AbortSignal.timeout(INDEX_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`Go release index is unreachable (HTTP ${response.status})`);
  }
  const releases = (await response.json()) as GoRelease[];
  const wanted = input.trim().replace(/^go/, '');
  const exact = releases.find((release) => release.version === `go${wanted}` && release.stable);
  if (exact !== undefined) {
    return exact;
  }
  const latestMatching = releases.find(
    (release) => release.stable && release.version.startsWith(`go${wanted}.`),
  );
  if (latestMatching !== undefined) {
    return latestMatching;
  }
  throw new Error(`Go version "${input}" not found in the release index`);
}

async function extractArchive(archivePath: string, target: string): Promise<void> {
  const proc = Bun.spawn(['tar', '-xzf', archivePath, '--strip-components=1', '-C', target], {
    stdout: 'pipe',
    stderr: 'pipe',
    stdin: 'ignore',
  });
  const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) {
    throw new Error(stderr.trim() || `tar failed (${code})`);
  }
}

async function assertGoRuns(target: string, version: string): Promise<void> {
  const proc = Bun.spawn([join(target, 'bin', 'go'), 'version'], {
    stdout: 'pipe',
    stderr: 'pipe',
    stdin: 'ignore',
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0 || !stdout.includes(`go${version}`)) {
    throw new Error(
      stderr.trim() ||
        `downloaded Go binary does not run on this host (exit ${code}) — check the architecture`,
    );
  }
}

function goOsName(): 'darwin' | 'linux' {
  if (process.platform === 'darwin' || process.platform === 'linux') {
    return process.platform;
  }
  throw new Error(`Go install is not supported on ${process.platform}`);
}

function goArchName(): 'amd64' | 'arm64' {
  if (process.arch === 'x64') {
    return 'amd64';
  }
  if (process.arch === 'arm64') {
    return 'arm64';
  }
  throw new Error(`Go install is not supported for ${process.arch}`);
}

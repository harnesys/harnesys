import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import type { HostFacts } from '@harnesys/contracts';
import { releaseAssetTarget } from '../../../domain/host/doctor-checks.ts';
import type { SftpPort, SftpSession } from '../../../domain/host/sftp.port.ts';
import { isNoSuchFileError } from '../sftp/sftp.error.ts';

const DOWNLOAD_TIMEOUT_MS = 300_000;
const SUMS_NAME = 'harnesys-SHA256SUMS';
const CLIENT_DIST_NAME = 'client-dist.tar.gz';
const BINARIES = ['harnesys', 'harnesys-host', 'harnesys-web'] as const;

interface ReleaseAsset {
  releaseName: string;
  localName: string;
  mode: number;
}

export interface UploadReleaseInput {
  orgId: string;
  hostId: string;
  sftp: SftpPort;
  version: string;
  facts: HostFacts;
  localDir: string;
  log?(line: string): Promise<void> | void;
}

export async function uploadReleaseAssets(input: UploadReleaseInput): Promise<string[]> {
  const target = releaseAssetTarget(input.version, input.facts.os, input.facts.arch);
  if (target === null) {
    throw new Error(
      `No release assets are published for ${input.facts.os}/${input.facts.arch}; upload mode needs a matching release of v${input.version}.`,
    );
  }
  const baseUrl = target.url.slice(0, target.url.lastIndexOf('/'));
  const assets: ReleaseAsset[] = BINARIES.map((binary) => ({
    releaseName: `${binary}-${target.os}-${target.arch}`,
    localName: binary,
    mode: 0o755,
  }));
  const payloadName = `harnesys-assets-${target.os}-${target.arch}.tar.gz`;
  assets.push({ releaseName: payloadName, localName: payloadName, mode: 0o600 });
  assets.push({
    releaseName: CLIENT_DIST_NAME,
    localName: CLIENT_DIST_NAME,
    mode: 0o600,
  });
  await input.log?.(`Downloading v${input.version} assets for ${target.os}/${target.arch} ...`);
  const sums = await downloadOptional(`${baseUrl}/${SUMS_NAME}`, SUMS_NAME);
  const expected = sums === null ? null : parseSums(sums);
  if (expected === null) {
    await input.log?.(`No ${SUMS_NAME} published; uploading without checksum verification.`);
  }
  const files: Array<{ asset: ReleaseAsset; data: Uint8Array }> = [];
  for (const asset of assets) {
    const data = await download(`${baseUrl}/${asset.releaseName}`, asset.releaseName);
    if (expected !== null) {
      verify(asset.releaseName, data, expected);
    }
    files.push({ asset, data });
  }
  await input.log?.(`Uploading ${files.length + 1} files to ${input.localDir} ...`);
  const session = await input.sftp.open(input.orgId, input.hostId);
  try {
    await session.mkdir(input.localDir, true);
    for (const file of files) {
      const remotePath = posix.join(input.localDir, file.asset.localName);
      await removeIfPresent(session, remotePath);
      await session.writeFile(remotePath, file.data, { mode: file.asset.mode });
    }
    if (sums !== null) {
      const sumsPath = posix.join(input.localDir, SUMS_NAME);
      await removeIfPresent(session, sumsPath);
      await session.writeFile(sumsPath, sums, { mode: 0o600 });
    }
  } finally {
    await session.close().catch(() => undefined);
  }
  return [...assets.map((asset) => asset.localName), ...(sums === null ? [] : [SUMS_NAME])];
}

async function downloadOptional(url: string, name: string): Promise<Uint8Array | null> {
  let response: Response;
  try {
    response = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
  } catch {
    throw new Error(`Could not check ${name} at ${url}.`);
  }
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`Release asset ${name} is not available (HTTP ${response.status}) at ${url}.`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

async function download(url: string, name: string): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
  } catch {
    throw new Error(`Could not download ${name} from ${url}.`);
  }
  if (!response.ok) {
    throw new Error(`Release asset ${name} is not available (HTTP ${response.status}) at ${url}.`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

function parseSums(sums: Uint8Array): Map<string, string> {
  const entries = new Map<string, string>();
  for (const line of new TextDecoder().decode(sums).split('\n')) {
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line.trim());
    if (match === null) {
      continue;
    }
    const hash = match[1];
    const name = match[2];
    if (hash !== undefined && name !== undefined) {
      entries.set(name.trim(), hash.toLowerCase());
    }
  }
  return entries;
}

function verify(name: string, data: Uint8Array, expected: Map<string, string>): void {
  const hash = expected.get(name);
  if (hash === undefined) {
    throw new Error(`${SUMS_NAME} has no entry for ${name}; refusing an unverified upload.`);
  }
  const actual = createHash('sha256').update(data).digest('hex');
  if (actual !== hash) {
    throw new Error(`Checksum mismatch for ${name}: expected ${hash}, got ${actual}.`);
  }
}

async function removeIfPresent(session: SftpSession, remotePath: string): Promise<void> {
  try {
    const entry = await session.stat(remotePath);
    if (entry.kind === 'directory') {
      throw new Error(`Refusing to overwrite the directory ${remotePath}.`);
    }
    await session.remove(remotePath);
  } catch (error) {
    if (isNoSuchFileError(error)) {
      return;
    }
    throw error;
  }
}

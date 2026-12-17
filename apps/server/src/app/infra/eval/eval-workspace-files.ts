import { createHash } from 'node:crypto';
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  stat,
  writeFile,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { EvalRelativePathSchema } from '@harnesys/contracts';
import { EvalWorkspaceValidation } from '../../domain/eval/eval-lab.error.ts';
import { assertWorkspaceCopyCaps } from '../../domain/eval/eval-lab-policy.ts';
import { EVAL_WORKSPACE_OWNER_MARKER } from '../../domain/eval/eval-workspace.port.ts';

export interface EvalWorkspaceScannedFile {
  path: string;
  absolutePath: string;
  sha256: string;
  sizeBytes: number;
  executable: boolean;
}

export interface EvalBoundedText {
  text: string;
  truncated: boolean;
  binary: boolean;
}

export function sha256Hex(data: string | Uint8Array): string {
  const hash = createHash('sha256');
  hash.update(typeof data === 'string' ? Buffer.from(data, 'utf8') : data);
  return hash.digest('hex');
}

export function assertRelativeEvalPath(path: string): string {
  const parsed = EvalRelativePathSchema.safeParse(path);
  if (!parsed.success) {
    throw new EvalWorkspaceValidation('invalid_relative_path', { issues: parsed.error.issues });
  }
  if (parsed.data.split('/').includes(EVAL_WORKSPACE_OWNER_MARKER)) {
    throw new EvalWorkspaceValidation('reserved_workspace_path');
  }
  return parsed.data;
}

function isInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

export function workspaceJoinSafe(rootDir: string, relativePath: string): string {
  const safePath = assertRelativeEvalPath(relativePath);
  const root = resolve(rootDir);
  const target = resolve(root, safePath);
  if (!isInside(root, target) || target === root) {
    throw new EvalWorkspaceValidation('path_escapes_workspace');
  }
  return target;
}

async function assertRealContained(rootDir: string, targetPath: string): Promise<string> {
  const rootReal = await realpath(rootDir);
  const targetReal = await realpath(targetPath);
  if (!isInside(rootReal, targetReal) || targetReal === rootReal) {
    throw new EvalWorkspaceValidation('path_escapes_workspace');
  }
  return targetReal;
}

function isMarkerName(name: string): boolean {
  return name === EVAL_WORKSPACE_OWNER_MARKER;
}

async function walkRegularFiles(
  rootDir: string,
  currentDir: string,
  result: string[],
): Promise<void> {
  const entries = await readdir(currentDir, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    if (isMarkerName(entry.name) || entry.isSymbolicLink()) {
      continue;
    }
    const absolutePath = join(currentDir, entry.name);
    if (entry.isDirectory()) {
      await walkRegularFiles(rootDir, absolutePath, result);
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    const rel = relative(rootDir, absolutePath).split(sep).join('/');
    const parsed = EvalRelativePathSchema.safeParse(rel);
    if (parsed.success) {
      result.push(rel);
    }
  }
}

export async function listWorkspaceRegularFiles(rootDir: string): Promise<string[]> {
  const result: string[] = [];
  await walkRegularFiles(rootDir, rootDir, result);
  result.sort((left, right) => left.localeCompare(right));
  return result;
}

export async function scanWorkspaceFiles(
  rootDir: string,
  onError?: (relativePath: string, error: unknown) => void,
): Promise<EvalWorkspaceScannedFile[]> {
  const paths = await listWorkspaceRegularFiles(rootDir);
  const files: EvalWorkspaceScannedFile[] = [];
  for (const relativePath of paths) {
    try {
      const absolutePath = workspaceJoinSafe(rootDir, relativePath);
      const info = await lstat(absolutePath);
      if (info.isSymbolicLink() || !info.isFile()) {
        continue;
      }
      const real = await assertRealContained(rootDir, absolutePath);
      const data = await Bun.file(real).bytes();
      files.push({
        path: relativePath,
        absolutePath,
        sha256: sha256Hex(data),
        sizeBytes: data.byteLength,
        executable: (info.mode & 0o111) !== 0,
      });
    } catch (error) {
      if (onError === undefined) {
        throw error;
      }
      onError(relativePath, error);
    }
  }
  files.sort((left, right) => left.path.localeCompare(right.path));
  return files;
}

export async function writeFixtureFiles(
  rootDir: string,
  files: readonly { path: string; content: string; executable?: boolean }[],
): Promise<void> {
  for (const file of files) {
    const target = workspaceJoinSafe(rootDir, file.path);
    const parent = dirname(target);
    await mkdir(parent, { recursive: true, mode: 0o700 });
    const mode = file.executable === true ? 0o755 : 0o644;
    await writeFile(target, file.content, { encoding: 'utf8', mode });
    await chmod(target, mode);
  }
}

interface CopyState {
  bytes: number;
  files: number;
}

async function copyRegularFilesRecursive(
  sourceRoot: string,
  destRoot: string,
  sourceDir: string,
  destDir: string,
  state: CopyState,
): Promise<void> {
  const entries = await readdir(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    if (isMarkerName(entry.name) || entry.isSymbolicLink()) {
      continue;
    }
    const sourcePath = join(sourceDir, entry.name);
    const sourceInfo = await lstat(sourcePath);
    if (sourceInfo.isSymbolicLink()) {
      continue;
    }
    if (sourceInfo.isDirectory()) {
      const destSub = join(destDir, entry.name);
      await mkdir(destSub, { recursive: true, mode: 0o700 });
      await copyRegularFilesRecursive(sourceRoot, destRoot, sourcePath, destSub, state);
      continue;
    }
    if (!sourceInfo.isFile()) {
      continue;
    }
    const real = await assertRealContained(sourceRoot, sourcePath);
    const realInfo = await stat(real);
    if (!realInfo.isFile()) {
      continue;
    }
    const nextFiles = state.files + 1;
    const nextBytes = state.bytes + realInfo.size;
    assertWorkspaceCopyCaps(nextBytes, nextFiles);
    state.files = nextFiles;
    state.bytes = nextBytes;
    const rel = relative(sourceRoot, sourcePath);
    const target = workspaceJoinSafe(destRoot, rel.split(sep).join('/'));
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    await copyFile(real, target);
    const mode = (realInfo.mode & 0o111) !== 0 ? 0o755 : 0o644;
    await chmod(target, mode);
  }
}

export async function copyWorkspaceDirectory(sourceDir: string, destRoot: string): Promise<void> {
  const sourceInfo = await lstat(sourceDir).catch(() => null);
  if (sourceInfo === null || sourceInfo.isSymbolicLink() || !sourceInfo.isDirectory()) {
    throw new EvalWorkspaceValidation('workspace_ref_unavailable');
  }
  const sourceReal = await realpath(sourceDir);
  await copyRegularFilesRecursive(sourceReal, destRoot, sourceReal, destRoot, {
    bytes: 0,
    files: 0,
  });
}

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

export async function readTextFileBounded(
  absolutePath: string,
  maxBytes: number,
): Promise<EvalBoundedText> {
  const limit = Math.max(0, Math.floor(maxBytes));
  const handle = await open(absolutePath, 'r');
  try {
    const buffer = Buffer.alloc(limit + 1);
    const { bytesRead } = await handle.read(buffer, 0, limit + 1, 0);
    const truncated = bytesRead > limit;
    const slice = buffer.subarray(0, Math.min(bytesRead, limit));
    if (slice.includes(0)) {
      return { text: '', truncated, binary: true };
    }
    try {
      return { text: UTF8_DECODER.decode(slice), truncated, binary: false };
    } catch {
      return { text: '', truncated, binary: true };
    }
  } finally {
    await handle.close();
  }
}

export function truncateUtf8Bytes(
  text: string,
  maxBytes: number,
): { text: string; truncated: boolean } {
  if (maxBytes <= 0) {
    return { text: '', truncated: text.length > 0 };
  }
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.byteLength <= maxBytes) {
    return { text, truncated: false };
  }
  let end = maxBytes;
  while (end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) {
    end -= 1;
  }
  return { text: bytes.subarray(0, end).toString('utf8'), truncated: true };
}

export async function resolveWorkspaceFileSafe(
  rootDir: string,
  relativePath: string,
): Promise<string | null> {
  try {
    const target = workspaceJoinSafe(rootDir, relativePath);
    const info = await lstat(target);
    if (info.isSymbolicLink() || !info.isFile()) {
      return null;
    }
    const rootReal = await realpath(rootDir);
    const targetReal = await realpath(target);
    if (!isInside(rootReal, targetReal) || targetReal === rootReal) {
      return null;
    }
    return targetReal;
  } catch {
    return null;
  }
}

import {
  chmod,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  rmdir,
  writeFile,
} from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { EvalWorkspaceValidation } from '../../domain/eval/eval-lab.error.ts';
import { EVAL_WORKSPACE_OWNER_MARKER } from '../../domain/eval/eval-workspace.port.ts';
import { isProcessAlive } from './isolated-cli-home.ts';

export type EvalSandboxRootKind = 'workspaces' | 'checks';

export interface EvalWorkspaceBaselineEntry {
  content: string;
  truncated: boolean;
}

export interface EvalOwnerMarker {
  pid: number;
  createdAt: string;
  kind: EvalSandboxRootKind;
  orgId?: string;
  benchId?: string;
  trialId?: string;
  runId?: string;
  checkId?: string;
  baseline?: Record<string, EvalWorkspaceBaselineEntry>;
}

export function evalSandboxRoot(layoutHome: string, kind: EvalSandboxRootKind): string {
  return resolve(join(layoutHome, 'eval', kind));
}

export function assertSafeEvalSegment(segment: string): string {
  if (
    segment.length === 0 ||
    segment === '.' ||
    segment === '..' ||
    segment.includes('/') ||
    segment.includes('\\') ||
    segment.includes('\0')
  ) {
    throw new EvalWorkspaceValidation('invalid_path_segment');
  }
  return segment;
}

export function assertEvalPathInsideRoot(root: string, target: string): string {
  const resolvedRoot = resolve(root);
  const resolvedTarget = resolve(target);
  const rel = relative(resolvedRoot, resolvedTarget);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new EvalWorkspaceValidation('path_outside_sandbox');
  }
  return resolvedTarget;
}

function isInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

export function evalSandboxDir(
  layoutHome: string,
  kind: EvalSandboxRootKind,
  segments: readonly string[],
): string {
  const root = evalSandboxRoot(layoutHome, kind);
  const safeSegments = segments.map((segment) => assertSafeEvalSegment(segment));
  return assertEvalPathInsideRoot(root, join(root, ...safeSegments));
}

export async function writeEvalOwnerMarker(
  dirPath: string,
  marker: EvalOwnerMarker,
): Promise<void> {
  const markerPath = join(dirPath, EVAL_WORKSPACE_OWNER_MARKER);
  await writeFile(markerPath, JSON.stringify(marker), { mode: 0o600 });
  await chmod(markerPath, 0o600);
}

export async function readEvalOwnerMarker(dirPath: string): Promise<EvalOwnerMarker | null> {
  try {
    const raw = await readFile(join(dirPath, EVAL_WORKSPACE_OWNER_MARKER), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const marker = parsed as Partial<EvalOwnerMarker>;
    if (typeof marker.pid !== 'number' || typeof marker.createdAt !== 'string') {
      return null;
    }
    return marker as EvalOwnerMarker;
  } catch {
    return null;
  }
}

export async function ensureEvalSandboxDir(
  layoutHome: string,
  kind: EvalSandboxRootKind,
  segments: readonly string[],
): Promise<string> {
  const root = evalSandboxRoot(layoutHome, kind);
  const safeSegments = segments.map((segment) => assertSafeEvalSegment(segment));
  let current = root;
  const chain = ['', ...safeSegments];
  for (const segment of chain) {
    current = segment === '' ? root : join(current, segment);
    const existing = await lstat(current).catch(() => null);
    if (existing !== null && (existing.isSymbolicLink() || !existing.isDirectory())) {
      throw new EvalWorkspaceValidation('sandbox_path_invalid');
    }
    await mkdir(current, { recursive: true, mode: 0o700 });
    await chmod(current, 0o700);
    const rootInfo = await lstat(root);
    if (rootInfo.isSymbolicLink()) {
      throw new EvalWorkspaceValidation('sandbox_root_symlink');
    }
    const rootReal = await realpath(root);
    const currentReal = await realpath(current);
    if (currentReal !== rootReal && !isInside(rootReal, currentReal)) {
      throw new EvalWorkspaceValidation('path_outside_sandbox');
    }
  }
  return assertEvalPathInsideRoot(root, current);
}

export async function removeEvalSandboxDir(
  layoutHome: string,
  kind: EvalSandboxRootKind,
  segments: readonly string[],
): Promise<void> {
  const root = evalSandboxRoot(layoutHome, kind);
  const target = evalSandboxDir(layoutHome, kind, segments);
  let info = await lstat(target).catch(() => null);
  if (info === null) {
    return;
  }
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new EvalWorkspaceValidation('sandbox_target_invalid');
  }
  const rootInfo = await lstat(root).catch(() => null);
  if (rootInfo?.isSymbolicLink()) {
    throw new EvalWorkspaceValidation('sandbox_root_symlink');
  }
  const rootReal = await realpath(root).catch(() => root);
  const targetReal = await realpath(target).catch(() => target);
  if (targetReal === rootReal || !isInside(rootReal, targetReal)) {
    throw new EvalWorkspaceValidation('path_outside_sandbox');
  }
  info = await lstat(targetReal);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new EvalWorkspaceValidation('sandbox_target_invalid');
  }
  await rm(targetReal, { recursive: true, force: true });
}

function markerPid(marker: EvalOwnerMarker | null): number | null {
  if (marker === null || !Number.isSafeInteger(marker.pid) || marker.pid <= 0) {
    return null;
  }
  return marker.pid;
}

async function shouldReapDir(dirPath: string, maxAgeMs: number, now: number): Promise<boolean> {
  const marker = await readEvalOwnerMarker(dirPath);
  const pid = markerPid(marker);
  if (pid !== null && !isProcessAlive(pid)) {
    return true;
  }
  const info = await lstat(dirPath).catch(() => null);
  return info !== null && now - info.mtimeMs > maxAgeMs;
}

interface ReapChildInput {
  layoutHome: string;
  kind: EvalSandboxRootKind;
  parentName: string;
  childName: string;
  maxAgeMs: number;
  now: number;
}

async function reapChild(input: ReapChildInput): Promise<void> {
  const { layoutHome, kind, parentName, childName, maxAgeMs, now } = input;
  const childPath = join(evalSandboxRoot(layoutHome, kind), parentName, childName);
  try {
    if (await shouldReapDir(childPath, maxAgeMs, now)) {
      await removeEvalSandboxDir(layoutHome, kind, [parentName, childName]);
    }
  } catch {}
}

async function reapParent(
  layoutHome: string,
  kind: EvalSandboxRootKind,
  parentName: string,
  maxAgeMs: number,
  now: number,
): Promise<void> {
  const root = evalSandboxRoot(layoutHome, kind);
  const parentPath = join(root, parentName);
  const children = await readdir(parentPath, { withFileTypes: true }).catch(() => []);
  for (const child of children) {
    if (child.isDirectory() && !child.isSymbolicLink()) {
      await reapChild({ layoutHome, kind, parentName, childName: child.name, maxAgeMs, now });
    }
  }
  await rmdir(parentPath).catch(() => undefined);
}

export async function reapEvalSandboxDirs(
  layoutHome: string,
  kind: EvalSandboxRootKind,
  maxAgeMs: number,
): Promise<void> {
  const root = evalSandboxRoot(layoutHome, kind);
  const rootInfo = await lstat(root).catch(() => null);
  if (rootInfo === null || rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    return;
  }
  const parents = await readdir(root, { withFileTypes: true }).catch(() => []);
  const now = Date.now();
  for (const parent of parents) {
    if (!parent.isDirectory() || parent.isSymbolicLink()) {
      continue;
    }
    const parentPath = join(root, parent.name);
    const marker = await readEvalOwnerMarker(parentPath);
    if (marker !== null && (await shouldReapDir(parentPath, maxAgeMs, now))) {
      await removeEvalSandboxDir(layoutHome, kind, [parent.name]).catch(() => undefined);
      continue;
    }
    await reapParent(layoutHome, kind, parent.name, maxAgeMs, now);
  }
}

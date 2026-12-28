import { createHash } from 'node:crypto';
import { SourcePathInvalidException } from './source.error.ts';
import { PathTooLongException, SourcePathTakenException } from './source-path.error.ts';
import type { SourcePathEntry } from './source-path-registry.port.ts';

export type LayoutVersion = 1 | 2;

export const MAX_PATH_LENGTH = 1024;

const MAX_FOLDER_NAME_LENGTH = 64;
const MAX_BRANCH_LABEL_LENGTH = 48;
const FOLDER_HASH_SUFFIX_LENGTH = 9;
const RESERVED_FOLDER_NAME = 'workspace';
const HARNESYS_PREFIX = '.harnesys';

function hash8(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 8);
}

function isHarnesysMetadataName(candidate: string): boolean {
  return candidate === HARNESYS_PREFIX || candidate.startsWith(`${HARNESYS_PREFIX}-`);
}

function sanitizeSegment(value: string): string {
  return value
    .replace(/[^A-Za-z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+/, '')
    .replace(/[-.]+$/, '');
}

export function safeFolderName(name: string): string {
  const normalized = name.normalize('NFC').trim();
  if (normalized === '.' || normalized === '..') {
    throw new SourcePathInvalidException(`invalid folder name: ${name}`);
  }
  if (isHarnesysMetadataName(normalized)) {
    throw new SourcePathInvalidException(`folder name is reserved for metadata: ${name}`);
  }
  const derived = sanitizeSegment(normalized);
  const base = derived === '' ? `source-${hash8(normalized)}` : derived;
  if (base.toLowerCase() === RESERVED_FOLDER_NAME) {
    throw new SourcePathInvalidException(`folder name is reserved: ${name}`);
  }
  if (base.length > MAX_FOLDER_NAME_LENGTH) {
    return `${base.slice(0, MAX_FOLDER_NAME_LENGTH - FOLDER_HASH_SUFFIX_LENGTH)}-${hash8(normalized)}`;
  }
  return base;
}

export function sourcePathKey(path: string): string {
  return path.normalize('NFC').replace(/\\/g, '/').toLowerCase();
}

export interface WorktreePathInput {
  sourcePath: string;
  branch: string;
}

export function worktreePathFor(input: WorktreePathInput): string {
  const sourceRoot = input.sourcePath.normalize('NFC');
  const branch = input.branch.normalize('NFC');
  if (branch === '' || branch === '.' || branch === '..' || branch.includes('\0')) {
    throw new SourcePathInvalidException(`invalid branch name: ${input.branch}`);
  }
  if (isHarnesysMetadataName(branch)) {
    throw new SourcePathInvalidException(`branch name is reserved for metadata: ${input.branch}`);
  }
  const derived = sanitizeSegment(branch);
  const base = derived === '' ? 'branch' : derived;
  const needsHash = base !== branch || base.length > MAX_BRANCH_LABEL_LENGTH;
  const label = needsHash ? `${base.slice(0, MAX_BRANCH_LABEL_LENGTH)}~${hash8(branch)}` : base;
  if (
    label === '.' ||
    label === '..' ||
    label.includes('/') ||
    label.includes('\\') ||
    label.includes('\0')
  ) {
    throw new SourcePathInvalidException(`invalid worktree label: ${label}`);
  }
  if (label.includes('~') && !/^[^~]+~[0-9a-f]{8}$/.test(label)) {
    throw new SourcePathInvalidException(`invalid worktree label: ${label}`);
  }
  const path = `${sourceRoot}.${label}`;
  if (path.length > MAX_PATH_LENGTH) {
    throw new PathTooLongException(path, MAX_PATH_LENGTH);
  }
  return path;
}

function isDescendantPath(childKey: string, parentKey: string): boolean {
  const prefix = parentKey.endsWith('/') ? parentKey : `${parentKey}/`;
  return childKey.startsWith(prefix);
}

export function isSameOrNestedPath(aKey: string, bKey: string): boolean {
  return aKey === bKey || isDescendantPath(aKey, bKey) || isDescendantPath(bKey, aKey);
}

export interface SourcePathOverlapCandidate {
  path: string;
  sourceId?: string | null;
}

export function assertNoPathOverlap(
  candidate: SourcePathOverlapCandidate,
  existing: readonly SourcePathEntry[],
): void {
  const candidateKey = sourcePathKey(candidate.path);
  for (const entry of existing) {
    if (candidate.sourceId && entry.sourceId === candidate.sourceId) {
      continue;
    }
    if (isSameOrNestedPath(candidateKey, entry.pathKey)) {
      throw new SourcePathTakenException(entry.path);
    }
  }
}

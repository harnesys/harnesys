import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

const MAX_SAMPLED_FILES = 128;
const MAX_ENTRIES_PER_DIR = 64;
const MAX_DEPTH = 8;
const SKIPPED_ENTRIES = new Set(['.git', '.harnesys-mirror']);

interface FolderFingerprint {
  version: 1;
  entries: string[];
  files: number;
  bytes: number;
}

interface SampleState {
  files: number;
  bytes: number;
}

export async function computeFolderFingerprint(root: string): Promise<string> {
  const topLevel = await readSortedEntries(root);
  const state: SampleState = { files: 0, bytes: 0 };
  await sampleFiles(root, state, 0);
  const fingerprint: FolderFingerprint = {
    version: 1,
    entries: topLevel.map((entry) => entry.name),
    files: state.files,
    bytes: state.bytes,
  };
  return JSON.stringify(fingerprint);
}

async function sampleFiles(dir: string, state: SampleState, depth: number): Promise<void> {
  if (state.files >= MAX_SAMPLED_FILES || depth > MAX_DEPTH) {
    return;
  }
  const entries = await readSortedEntries(dir);
  for (const entry of entries.slice(0, MAX_ENTRIES_PER_DIR)) {
    if (state.files >= MAX_SAMPLED_FILES) {
      return;
    }
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      await sampleFiles(path, state, depth + 1);
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    const info = await stat(path);
    state.files += 1;
    state.bytes += info.size;
  }
}

async function readSortedEntries(dir: string) {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries.filter((entry) => !SKIPPED_ENTRIES.has(entry.name)).sort(compareNames);
}

function compareNames(left: { name: string }, right: { name: string }): number {
  if (left.name === right.name) {
    return 0;
  }
  return left.name < right.name ? -1 : 1;
}

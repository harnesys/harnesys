import { readFileSync, realpathSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { MIME_MAP } from '../constants.ts';
import type { FileAccessPolicy } from '../ports/file-access.ts';
import type { PathsConfig } from '../ports/paths.ts';

export type AttachmentReadReason = 'file_missing' | 'read_error' | 'policy_denied';

export interface AttachmentFile {
  bytes: Uint8Array;
  mediaType?: string;
}

export interface AttachmentReaderInput {
  paths?: PathsConfig;
  fileAccess?: FileAccessPolicy;
}

export type AttachmentFileReader = (locator: string) => AttachmentFile;
export type AttachmentFileReaderAsync = (locator: string) => Promise<AttachmentFile>;

interface AttachmentError extends Error {
  reason: AttachmentReadReason;
}

function readError(reason: AttachmentReadReason, message: string): AttachmentError {
  const error = new Error(message) as AttachmentError;
  error.reason = reason;
  return error;
}

function baseOf(paths: PathsConfig | undefined): string {
  return paths?.cwd ?? process.cwd();
}

export function resolveThreadPath(locator: string, paths: PathsConfig | undefined): string {
  if (path.isAbsolute(locator)) {
    return path.resolve(locator);
  }
  return path.join(baseOf(paths), locator);
}

export function assertReadable(
  abs: string,
  input: { paths?: PathsConfig; fileAccess?: FileAccessPolicy },
): void {
  let resolved: string;
  try {
    resolved = realpathSync(abs);
  } catch {
    throw readError('file_missing', `File not found: ${abs}`);
  }
  if (input.fileAccess) {
    const gate = input.fileAccess({ path: resolved, action: 'read' });
    if (gate.decision === 'deny') {
      throw readError('policy_denied', `File access denied: ${abs} (${gate.reason})`);
    }
    if (gate.decision === 'ask') {
      throw readError('policy_denied', `File access requires approval: ${abs}`);
    }
    return;
  }
  const roots = [input.paths?.cwd, input.paths?.threadDir].filter((root) => root !== undefined);
  if (roots.length === 0) {
    roots.push(process.cwd());
  }
  const allowed = roots.some((root) => {
    const realRoot = realpathSync(root);
    return resolved === realRoot || resolved.startsWith(`${realRoot}${path.sep}`);
  });
  if (!allowed) {
    throw readError('policy_denied', `Path escapes allowed roots: ${abs}`);
  }
}

export async function assertReadableAsync(
  abs: string,
  input: { paths?: PathsConfig; fileAccess?: FileAccessPolicy },
): Promise<void> {
  let resolved: string;
  try {
    resolved = await realpath(abs);
  } catch {
    throw readError('file_missing', `File not found: ${abs}`);
  }
  if (input.fileAccess) {
    const gate = input.fileAccess({ path: resolved, action: 'read' });
    if (gate.decision === 'deny') {
      throw readError('policy_denied', `File access denied: ${abs} (${gate.reason})`);
    }
    if (gate.decision === 'ask') {
      throw readError('policy_denied', `File access requires approval: ${abs}`);
    }
    return;
  }
  const roots = [input.paths?.cwd, input.paths?.threadDir].filter((root) => root !== undefined);
  if (roots.length === 0) {
    roots.push(process.cwd());
  }
  let allowed = false;
  for (const root of roots) {
    const realRoot = await realpath(root).catch(() => undefined);
    if (
      realRoot !== undefined &&
      (resolved === realRoot || resolved.startsWith(`${realRoot}${path.sep}`))
    ) {
      allowed = true;
      break;
    }
  }
  if (!allowed) {
    throw readError('policy_denied', `Path escapes allowed roots: ${abs}`);
  }
}

export function readFileBytes(abs: string): AttachmentFile {
  try {
    const bytes = new Uint8Array(readFileSync(abs));
    return { bytes, ...mediaTypeOf(abs) };
  } catch (error) {
    throw readFailure(abs, error);
  }
}

export async function readFileBytesAsync(abs: string): Promise<AttachmentFile> {
  try {
    const bytes = new Uint8Array(await readFile(abs));
    return { bytes, ...mediaTypeOf(abs) };
  } catch (error) {
    throw readFailure(abs, error);
  }
}

function mediaTypeOf(abs: string): { mediaType: string | undefined } {
  const dot = abs.lastIndexOf('.');
  const mediaType = dot < 0 ? undefined : MIME_MAP[abs.slice(dot).toLowerCase()];
  return { mediaType };
}

function readFailure(abs: string, error: unknown): AttachmentError {
  const code = (error as { code?: string }).code;
  if (code === 'ENOENT' || code === 'ENOTDIR') {
    return readError('file_missing', `File not found: ${abs}`);
  }
  return readError('read_error', `Failed to read file: ${abs}`);
}

export function attachmentReader(input: AttachmentReaderInput): AttachmentFileReader {
  return (locator) => {
    const abs = resolveThreadPath(locator, input.paths);
    assertReadable(abs, input);
    return readFileBytes(abs);
  };
}

export function attachmentReaderAsync(input: AttachmentReaderInput): AttachmentFileReaderAsync {
  return async (locator) => {
    const abs = resolveThreadPath(locator, input.paths);
    await assertReadableAsync(abs, input);
    return await readFileBytesAsync(abs);
  };
}

import type { WorkflowAmendmentPatchOp } from '@harnesys/contracts';

export interface WorkflowPatchError {
  opIndex: number;
  path: string;
  message: string;
}

export type WorkflowPatchResult =
  | { ok: true; value: unknown }
  | { ok: false; error: WorkflowPatchError };

type PathSegment = string | number;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => cloneJson(entry));
  }
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = cloneJson(entry);
    }
    return out;
  }
  return value;
}

function decodePointer(segment: string): string {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~');
}

function parsePatchPath(path: string): PathSegment[] | null {
  if (path.length === 0) {
    return null;
  }
  if (path.startsWith('/')) {
    return path
      .slice(1)
      .split('/')
      .map((segment) => decodePointer(segment));
  }
  const normalized = path
    .replace(/\[([^\]]+)\]/g, '.$1')
    .split('.')
    .filter((segment) => segment.length > 0);
  if (normalized.length === 0) {
    return null;
  }
  return normalized.map((segment) =>
    /^(0|[1-9][0-9]*)$/.test(segment) ? Number.parseInt(segment, 10) : segment,
  );
}

function arrayIndex(segment: PathSegment | undefined): number | null {
  if (typeof segment === 'number') {
    return Number.isInteger(segment) && segment >= 0 ? segment : null;
  }
  if (typeof segment === 'string' && /^(0|[1-9][0-9]*)$/.test(segment)) {
    return Number.parseInt(segment, 10);
  }
  return null;
}

function readChild(container: unknown, segment: PathSegment): unknown {
  if (Array.isArray(container)) {
    const index = arrayIndex(segment);
    if (index === null || index >= container.length) {
      return undefined;
    }
    return container[index];
  }
  if (isRecord(container) && typeof segment === 'string' && Object.hasOwn(container, segment)) {
    return container[segment];
  }
  return undefined;
}

function traverseParent(
  root: unknown,
  segments: readonly PathSegment[],
): { found: true; parent: unknown } | { found: false; message: string } {
  let current = root;
  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index];
    if (segment === undefined) {
      return { found: false, message: 'invalid path segment' };
    }
    if (Array.isArray(current)) {
      const arrayPosition = arrayIndex(segment);
      if (arrayPosition === null || arrayPosition >= current.length) {
        return { found: false, message: `array index ${String(segment)} is out of range` };
      }
      current = current[arrayPosition];
      continue;
    }
    if (!isRecord(current) || typeof segment !== 'string' || !Object.hasOwn(current, segment)) {
      return { found: false, message: `missing parent segment "${String(segment)}"` };
    }
    current = current[segment];
  }
  return { found: true, parent: current };
}

function applyOne(root: unknown, op: WorkflowAmendmentPatchOp): unknown {
  const segments = parsePatchPath(op.path);
  if (segments === null) {
    throw new PatchFailure(`invalid patch path "${op.path}"`);
  }
  const last = segments[segments.length - 1];
  if (last === undefined) {
    throw new PatchFailure(`invalid patch path "${op.path}"`);
  }
  const traversed = traverseParent(root, segments);
  if (!traversed.found) {
    throw new PatchFailure(traversed.message);
  }
  const parent = traversed.parent;
  if (op.op === 'add') {
    if (Array.isArray(parent)) {
      const value = cloneJson(op.value);
      if (last === '-') {
        parent.push(value);
        return root;
      }
      const index = arrayIndex(last);
      if (index === null || index > parent.length) {
        throw new PatchFailure(`array add index ${String(last)} is out of range`);
      }
      parent.splice(index, 0, value);
      return root;
    }
    if (!isRecord(parent) || typeof last !== 'string') {
      throw new PatchFailure('add target parent must be an object or array');
    }
    parent[last] = cloneJson(op.value);
    return root;
  }
  if (op.op === 'remove') {
    if (Array.isArray(parent)) {
      const index = arrayIndex(last);
      if (index === null || index >= parent.length) {
        throw new PatchFailure(`array remove index ${String(last)} is out of range`);
      }
      parent.splice(index, 1);
      return root;
    }
    if (!isRecord(parent) || typeof last !== 'string' || !Object.hasOwn(parent, last)) {
      throw new PatchFailure(`cannot remove missing path "${op.path}"`);
    }
    delete parent[last];
    return root;
  }
  if (Array.isArray(parent)) {
    const index = arrayIndex(last);
    if (index === null || index >= parent.length) {
      throw new PatchFailure(`array replace index ${String(last)} is out of range`);
    }
    parent[index] = cloneJson(op.value);
    return root;
  }
  if (!isRecord(parent) || typeof last !== 'string' || !Object.hasOwn(parent, last)) {
    throw new PatchFailure(`cannot replace missing path "${op.path}"`);
  }
  parent[last] = cloneJson(op.value);
  return root;
}

class PatchFailure extends Error {}

export function applyWorkflowPatch(
  spec: unknown,
  ops: readonly WorkflowAmendmentPatchOp[],
): WorkflowPatchResult {
  let value = cloneJson(spec);
  for (const [opIndex, op] of ops.entries()) {
    try {
      value = applyOne(value, op);
    } catch (error) {
      if (error instanceof PatchFailure) {
        return {
          ok: false,
          error: { opIndex, path: op.path, message: error.message },
        };
      }
      throw error;
    }
  }
  return { ok: true, value };
}

export function readPatchPath(value: unknown, path: string): unknown {
  const segments = parsePatchPath(path);
  if (segments === null) {
    return undefined;
  }
  let current = value;
  for (const segment of segments) {
    current = readChild(current, segment);
    if (current === undefined) {
      return undefined;
    }
  }
  return current;
}

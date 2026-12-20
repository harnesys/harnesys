import type { WorkflowAmendmentPatchOp } from '@harnesys/contracts';
import { deepJsonEqual } from '../../common/model/json-schema-validate';

function escapePointer(segment: string): string {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1');
}

function joinPointer(base: string, segment: string): string {
  return `${base}/${escapePointer(segment)}`;
}

function cloneJsonValue<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

function diffJson(
  base: unknown,
  next: unknown,
  path: string,
  ops: WorkflowAmendmentPatchOp[],
): void {
  if (deepJsonEqual(base, next)) {
    return;
  }
  if (base !== null && next !== null && typeof base === 'object' && typeof next === 'object') {
    if (Array.isArray(base) && Array.isArray(next)) {
      if (base.length === next.length) {
        for (let index = 0; index < base.length; index += 1) {
          diffJson(base[index], next[index], joinPointer(path, String(index)), ops);
        }
        return;
      }
      ops.push({
        op: 'replace',
        path: path.length === 0 ? '/' : path,
        value: cloneJsonValue(next),
      });
      return;
    }
    if (!Array.isArray(base) && !Array.isArray(next)) {
      diffObjects(base as Record<string, unknown>, next as Record<string, unknown>, path, ops);
      return;
    }
  }
  ops.push({ op: 'replace', path: path.length === 0 ? '/' : path, value: cloneJsonValue(next) });
}

function diffObjects(
  base: Record<string, unknown>,
  next: Record<string, unknown>,
  path: string,
  ops: WorkflowAmendmentPatchOp[],
): void {
  for (const [key, value] of Object.entries(base)) {
    const nextValue = next[key];
    if (!(key in next)) {
      ops.push({ op: 'remove', path: joinPointer(path, key) });
    } else {
      diffJson(value, nextValue, joinPointer(path, key), ops);
    }
  }
  for (const [key, value] of Object.entries(next)) {
    if (!(key in base)) {
      ops.push({ op: 'add', path: joinPointer(path, key), value: cloneJsonValue(value) });
    }
  }
}

/** Produces JSON Pointer patch ops for the amendment record (derivedSpec is authoritative). */
export function computeAmendmentPatch(base: unknown, next: unknown): WorkflowAmendmentPatchOp[] {
  const ops: WorkflowAmendmentPatchOp[] = [];
  diffJson(base, next, '', ops);
  return ops;
}

export function countAmendmentPatchOps(patch: readonly WorkflowAmendmentPatchOp[]): number {
  return patch.length;
}

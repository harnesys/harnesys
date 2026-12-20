import { createHash } from 'node:crypto';
import type { WorkflowSpec } from '@harnesys/contracts';
import { WorkflowValidation } from './workflow-definition.error.ts';

function canonicalize(value: unknown, path: string): string {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new WorkflowValidation('spec_not_serializable', { path });
    }
    return JSON.stringify(value);
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const parts = value.map((item, index) => canonicalize(item ?? null, `${path}[${index}]`));
    return `[${parts.join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const entries: string[] = [];
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry === undefined) {
        continue;
      }
      entries.push(`${JSON.stringify(key)}:${canonicalize(entry, `${path}.${key}`)}`);
    }
    return `{${entries.join(',')}}`;
  }
  throw new WorkflowValidation('spec_not_serializable', { path });
}

export function canonicalWorkflowJson(value: unknown): string {
  return canonicalize(value, '$');
}

export function workflowContentHash(spec: WorkflowSpec): string {
  const digest = createHash('sha256').update(canonicalWorkflowJson(spec), 'utf8').digest('hex');
  return `sha256:${digest}`;
}

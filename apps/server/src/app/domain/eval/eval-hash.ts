import { createHash } from 'node:crypto';
import type { EvalJsonValue } from '@harnesys/contracts';
import { EvalLabValidation } from './eval-lab.error.ts';

function canonicalValue(value: EvalJsonValue, path: string): string {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new EvalLabValidation('canonical_json_invalid', { path });
    }
    return JSON.stringify(value);
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item, index) => canonicalValue(item, `${path}[${index}]`)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort();
    const entries = keys.map((key) => {
      const entry = value[key];
      if (entry === undefined) {
        throw new EvalLabValidation('canonical_json_invalid', { path: `${path}.${key}` });
      }
      return `${JSON.stringify(key)}:${canonicalValue(entry, `${path}.${key}`)}`;
    });
    return `{${entries.join(',')}}`;
  }
  throw new EvalLabValidation('canonical_json_invalid', { path });
}

export function canonicalJson(value: EvalJsonValue): string {
  return canonicalValue(value, '$');
}

export function evalContentHash(value: EvalJsonValue): string {
  return `v1:${createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex')}`;
}

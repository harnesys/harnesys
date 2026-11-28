import { AddonError, isAddonError } from '@harnesys/sdk';
import {
  digestRecords,
  parseJsonBody,
  type ResponseShape,
  responseBase,
  type ShapingContext,
  saveBodyToFile,
  savedBodyNote,
  shapeResponse,
} from './shape.ts';
import { byteLength } from './truncate.ts';
import type { HttpResponse } from './types.ts';

export const BATCH_MAX_CALLS = 20;
export const BATCH_MAX_OPERATIONS = 100;

export interface CallEntry {
  operation: string;
  input: Record<string, unknown>;
}

export interface BatchFailure {
  index: number;
  operation: string;
  error: string;
}

export interface BatchOutcome<TResult> {
  total: number;
  done: number;
  skipped: number;
  ok: TResult[];
  failed: BatchFailure[];
}

export interface ShapedCall {
  index: number;
  operation: string;
  response: HttpResponse;
}

export function stopOnErrorOf(input: Record<string, unknown>): boolean {
  return input.stopOnError === true;
}

export function parseCallEntries(input: Record<string, unknown>): CallEntry[] | null {
  const raw = input.calls;
  if (raw === undefined || raw === null) {
    return null;
  }
  assertSingleOrBatch(input, 'calls');
  return requireArray(raw, 'calls', BATCH_MAX_CALLS).map((entry, index) => {
    const record = requireRecord(entry, `calls[${index}]`);
    return { operation: requireOperationId(record, `calls[${index}]`), input: record };
  });
}

export function parseOperationList(
  input: Record<string, unknown>,
  key: string,
  max: number,
): string[] | null {
  const raw = input[key];
  if (raw === undefined || raw === null) {
    return null;
  }
  assertSingleOrBatch(input, key);
  return requireArray(raw, key, max).map((item, index) => {
    if (typeof item !== 'string' || item.length === 0) {
      throw new AddonError('invalid_params', {
        detail: `${key}[${index}] must be a non-empty operation id`,
      });
    }
    return item;
  });
}

export async function runBatch<TEntry, TResult>(
  entries: readonly TEntry[],
  options: { stopOnError: boolean },
  operationOf: (entry: TEntry) => string,
  apply: (entry: TEntry, index: number) => Promise<TResult>,
): Promise<BatchOutcome<TResult>> {
  const ok: TResult[] = [];
  const failed: BatchFailure[] = [];
  let skipped = 0;
  for (const [index, entry] of entries.entries()) {
    if (options.stopOnError && failed.length > 0) {
      skipped += 1;
      continue;
    }
    try {
      ok.push(await apply(entry, index));
    } catch (error) {
      failed.push({ index, operation: operationOf(entry), error: errorText(error) });
    }
  }
  return { total: entries.length, done: ok.length, skipped, ok, failed };
}

export async function shapeBatchResponses(
  ctx: ShapingContext,
  calls: readonly ShapedCall[],
  shape: ResponseShape | null,
  maxBytes: number,
): Promise<unknown[]> {
  if (shape === null || shape.saveToFile !== true) {
    const inlineShape = shape === null ? null : { ...shape, saveToFile: false };
    const shaped: unknown[] = [];
    for (const call of calls) {
      const response = await shapeResponse(
        ctx,
        call.operation,
        call.response,
        inlineShape,
        maxBytes,
      );
      shaped.push({
        index: call.index,
        operation: call.operation,
        ...(response as Record<string, unknown>),
      });
    }
    return shaped;
  }
  if (calls.length === 0) {
    return [];
  }
  const savedTo = await saveBodyToFile(
    ctx,
    `${calls[0]?.operation ?? 'api'}-batch`,
    batchDocument(calls),
  );
  return calls.map((call) => ({
    index: call.index,
    operation: call.operation,
    ...savedBatchEntry(call, savedTo, shape),
  }));
}

export function errorText(error: unknown): string {
  if (isAddonError(error)) {
    return `${error.reason}: ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}

export function batchOutcomeResult<T>(
  outcome: BatchOutcome<T>,
  extra: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...extra,
    total: outcome.total,
    done: outcome.done,
    ...(outcome.skipped > 0 ? { skipped: outcome.skipped } : {}),
    ok: outcome.ok,
    failed: outcome.failed,
  };
}

function batchDocument(calls: readonly ShapedCall[]): string {
  return JSON.stringify(
    calls.map((call) => ({
      index: call.index,
      operation: call.operation,
      status: call.response.status,
      body: call.response.body ?? null,
    })),
  );
}

function savedBatchEntry(
  call: ShapedCall,
  savedTo: string,
  shape: ResponseShape,
): Record<string, unknown> {
  const raw = call.response.body ?? '';
  const parsed = parseJsonBody(call.response.body);
  const digest = digestRecords(parsed, shape.previewLimit, shape.fields);
  const counters =
    digest === null
      ? {}
      : { records: digest.records, recordsAt: digest.path, preview: digest.preview };
  const note =
    raw.length === 0 ? { note: 'response body is empty' } : savedBodyNote(savedTo, parsed, digest);
  return { ...responseBase(call.response), savedTo, bytes: byteLength(raw), ...counters, ...note };
}

function assertSingleOrBatch(input: Record<string, unknown>, key: string): void {
  if (typeof input.operation === 'string' && input.operation.length > 0) {
    throw new AddonError('invalid_params', {
      detail: `pass either operation (single call) or ${key} (batch), not both`,
    });
  }
}

function requireArray(raw: unknown, key: string, max: number): unknown[] {
  if (!Array.isArray(raw)) {
    throw new AddonError('invalid_params', { detail: `${key} must be an array of entries` });
  }
  if (raw.length === 0) {
    throw new AddonError('invalid_params', {
      detail: `${key} is empty; pass at least one entry or omit ${key} for a single call`,
    });
  }
  if (raw.length > max) {
    throw new AddonError('invalid_params', {
      detail: `${key} accepts at most ${max} entries; split the batch into several calls`,
    });
  }
  return raw;
}

function requireRecord(value: unknown, where: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new AddonError('invalid_params', { detail: `${where} must be an object` });
  }
  return value as Record<string, unknown>;
}

function requireOperationId(record: Record<string, unknown>, where: string): string {
  const operation = record.operation;
  if (typeof operation !== 'string' || operation.length === 0) {
    throw new AddonError('invalid_params', { detail: `${where} requires a non-empty operation` });
  }
  return operation;
}

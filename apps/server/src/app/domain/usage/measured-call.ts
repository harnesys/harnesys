import type { ModelCallEntry, ModelCallRecorder } from './model-call-ledger.port.ts';

type MeasuredMeta = Omit<ModelCallEntry, 'status' | 'usage' | 'durationMs'>;

export async function measuredCall<T>(
  record: ModelCallRecorder,
  meta: MeasuredMeta,
  fn: () => Promise<T>,
  usageOf: (value: T) => unknown = () => undefined,
): Promise<T> {
  const startedAt = Date.now();
  try {
    const value = await fn();
    await record({
      ...meta,
      status: 'ok',
      usage: usageOf(value),
      durationMs: Date.now() - startedAt,
    });
    return value;
  } catch (error) {
    await record({ ...meta, status: 'error', durationMs: Date.now() - startedAt });
    throw error;
  }
}

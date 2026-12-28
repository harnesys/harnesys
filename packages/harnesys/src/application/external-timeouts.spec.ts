import { afterEach, describe, expect, test } from 'bun:test';
import {
  composeTimeoutSignal,
  configureExternalTimeouts,
  DEFAULT_EXTERNAL_TIMEOUTS,
  getExternalTimeouts,
  resetExternalTimeouts,
} from './external-timeouts.ts';

afterEach(() => {
  resetExternalTimeouts();
});

describe('external timeouts', () => {
  test('exposes centralized default timeout constants', () => {
    expect(DEFAULT_EXTERNAL_TIMEOUTS).toEqual({
      mcpConnectMs: 30_000,
      mcpListToolsMs: 30_000,
      mcpCallToolMs: 120_000,
      mcpResourceMs: 120_000,
      embeddingsMs: 60_000,
      decisionMs: 60_000,
      mediaMs: 120_000,
    });
    expect(getExternalTimeouts()).toEqual(DEFAULT_EXTERNAL_TIMEOUTS);
  });

  test('supports runtime overrides and reset', () => {
    configureExternalTimeouts({ mcpConnectMs: 5_000, mediaMs: 15_000 });
    expect(getExternalTimeouts().mcpConnectMs).toBe(5_000);
    expect(getExternalTimeouts().mediaMs).toBe(15_000);
    expect(getExternalTimeouts().decisionMs).toBe(60_000);
    resetExternalTimeouts();
    expect(getExternalTimeouts()).toEqual(DEFAULT_EXTERNAL_TIMEOUTS);
  });

  test('composeTimeoutSignal aborts on caller signal or timeout', async () => {
    const caller = new AbortController();
    const combined = composeTimeoutSignal(caller.signal, 10_000);
    expect(combined.aborted).toBe(false);
    caller.abort(new Error('caller-cancelled'));
    expect(combined.aborted).toBe(true);

    const timed = composeTimeoutSignal(undefined, 20);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(timed.aborted).toBe(true);
  });
});

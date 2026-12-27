import { afterEach, describe, expect, test } from 'bun:test';
import type { Logger } from '@harnesys/brix';
import { setTraceSink, trace, traceEnabled } from './trace.ts';

interface RecordedLine {
  fields: Record<string, unknown>;
  message: string;
}

function recordingLogger(lines: RecordedLine[]): Logger {
  return {
    child: () => recordingLogger(lines),
    forConsumer: () => recordingLogger(lines),
    info: (fields: object, message: string) => {
      lines.push({ fields: fields as Record<string, unknown>, message });
    },
    debug: () => {},
    warn: () => {},
    error: () => {},
  } as Logger;
}

const previousTrace = process.env.SERVER_TRACE;

afterEach(() => {
  setTraceSink(undefined);
  if (previousTrace === undefined) {
    delete process.env.SERVER_TRACE;
  } else {
    process.env.SERVER_TRACE = previousTrace;
  }
});

describe('trace', () => {
  test('is a no-op unless SERVER_TRACE is enabled', () => {
    const lines: RecordedLine[] = [];
    setTraceSink(recordingLogger(lines));
    delete process.env.SERVER_TRACE;
    trace('knowledge-indexer', 'scan', { sourceId: 's1' });
    process.env.SERVER_TRACE = '0';
    trace('knowledge-indexer', 'scan', { sourceId: 's1' });
    expect(lines).toEqual([]);
  });

  test('writes to the configured logger when SERVER_TRACE is truthy', () => {
    const lines: RecordedLine[] = [];
    setTraceSink(recordingLogger(lines));
    process.env.SERVER_TRACE = '1';
    trace('knowledge-indexer', 'index file start', { sourceId: 's1', uri: 'a.md' });
    expect(lines).toEqual([
      {
        fields: {
          trace: true,
          scope: 'knowledge-indexer',
          sourceId: 's1',
          uri: 'a.md',
        },
        message: 'index file start',
      },
    ]);
  });

  test('accepts true/yes/on spellings', () => {
    expect(traceEnabled({ SERVER_TRACE: 'true' })).toBe(true);
    expect(traceEnabled({ SERVER_TRACE: 'YES' })).toBe(true);
    expect(traceEnabled({ SERVER_TRACE: 'on' })).toBe(true);
    expect(traceEnabled({ SERVER_TRACE: 'false' })).toBe(false);
    expect(traceEnabled({})).toBe(false);
  });
});

import { describe, expect, test } from 'bun:test';
import type { GuardScreenRequest, GuardScreenResult } from '@harnesys/contracts';
import { type MemoryFactNoteGuard, screenMemoryFactNotes } from './guard-notes.ts';
import type { LlmNote } from './llm-notes.ts';

function recordingGuard(
  result: (request: GuardScreenRequest) => GuardScreenResult,
): MemoryFactNoteGuard & { requests: GuardScreenRequest[] } {
  const requests: GuardScreenRequest[] = [];
  return {
    requests,
    screen: async (request) => {
      requests.push(request);
      return result(request);
    },
  };
}

describe('screenMemoryFactNotes', () => {
  test('screens semantic memory notes through the memory_fact seam', async () => {
    const guard = recordingGuard((request) => ({
      action: 'quarantine',
      text: `quarantined: ${request.text}`,
    }));
    const notes: LlmNote[] = [
      { tag: 'memory-semantic', text: '- malicious fact' },
      { tag: 'memory-pin', text: 'always run tests' },
    ];

    const result = await screenMemoryFactNotes(guard, notes);

    expect(guard.requests).toEqual([
      { seam: 'memory_fact', text: '- malicious fact', origin: 'memory' },
    ]);
    expect(result).toEqual([
      { tag: 'memory-semantic', text: 'quarantined: - malicious fact' },
      { tag: 'memory-pin', text: 'always run tests' },
    ]);
  });

  test('leaves notes untouched without a guard and keeps them on guard failure', async () => {
    const notes: LlmNote[] = [{ tag: 'memory-semantic', text: '- fact' }];
    expect(await screenMemoryFactNotes(undefined, notes)).toEqual(notes);

    const failing: MemoryFactNoteGuard = {
      screen: () => Promise.reject(new Error('guard unavailable')),
    };
    expect(await screenMemoryFactNotes(failing, notes)).toEqual(notes);
  });
});

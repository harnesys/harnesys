import { describe, expect, test } from 'bun:test';
import type { EvalEventFrame, EvalStreamEvent } from '@harnesys/contracts';
import { emptyEvalRunStats } from './eval-stats.ts';
import { projectEvalTrace } from './eval-trace-projection.ts';

const BENCH_ID = '11111111-1111-4111-8111-111111111111';
const PARTICIPANT_ID = '22222222-2222-4222-8222-222222222222';
const RUN_ID = '33333333-3333-4333-8333-333333333333';

function frame(
  seq: number,
  event: EvalStreamEvent,
  at = `2026-12-24T10:00:0${seq}.000Z`,
): EvalEventFrame {
  return {
    seq,
    benchId: BENCH_ID,
    participantId: PARTICIPANT_ID,
    runId: RUN_ID,
    at,
    event,
    runStats: emptyEvalRunStats(),
  };
}

describe('eval trace projection', () => {
  test('pairs tool started/completed frames into compact tool calls', () => {
    const projection = projectEvalTrace([
      frame(1, {
        type: 'tool.started',
        toolCallId: 'call-1',
        name: 'memory_read',
        input: { query: 'deploy rules', k: 3 },
      }),
      frame(2, {
        type: 'reasoning.delta',
        text: 'thinking '.repeat(100),
      }),
      frame(3, {
        type: 'tool.completed',
        toolCallId: 'call-1',
        name: 'memory_read',
        ok: true,
        output: { matches: [{ key: 'deploy', text: 'use staging first' }] },
      }),
      frame(4, {
        type: 'tool.started',
        toolCallId: 'call-2',
        name: 'memory_write',
        input: { action: 'write', scope: 'long', text: 'secret '.repeat(300) },
      }),
      frame(5, {
        type: 'tool.completed',
        toolCallId: 'call-2',
        name: 'memory_write',
        ok: false,
        error: 'near-duplicate memory found',
      }),
    ]);
    expect(projection.toolCalls).toHaveLength(2);
    expect(projection.toolCalls[0]).toEqual({
      toolCallId: 'call-1',
      name: 'memory_read',
      startedSeq: 1,
      completedSeq: 3,
      at: '2026-12-24T10:00:01.000Z',
      args: { query: 'deploy rules', k: 3 },
      ok: true,
      result: { matches: [{ key: 'deploy', text: 'use staging first' }] },
      error: null,
    });
    const write = projection.toolCalls[1];
    expect(write?.name).toBe('memory_write');
    expect(write?.ok).toBe(false);
    expect(write?.error).toBe('near-duplicate memory found');
    expect(write?.result).toBeNull();
    const args = write?.args as { scope?: string; text?: string };
    expect(args.scope).toBe('long');
    expect((args.text ?? '').endsWith('…')).toBe(true);
    expect((args.text ?? '').length).toBeLessThanOrEqual(600);
  });

  test('extracts injected memory snapshots with facts from context events', () => {
    const projection = projectEvalTrace([
      frame(1, {
        type: 'context',
        kind: 'memory_semantic',
        text: '<memory-semantic>\n- deploy: staging first [updated 24.12, accesses 2]\n- style: concise replies [updated 20.12, accesses 1]\n</memory-semantic>',
        hash: 'abc123',
      }),
      frame(2, {
        type: 'context',
        kind: 'team',
        text: '<team>\nYou are Reviewer.\n</team>',
        hash: 'team1',
      }),
      frame(3, {
        type: 'context',
        kind: 'memory_pin',
        text: '<memory-pin>\nalpha rule\n</memory-pin>',
        hash: 'pin1',
        supersedes: true,
      }),
    ]);
    expect(projection.memoryNotes).toEqual([
      {
        seq: 1,
        at: '2026-12-24T10:00:01.000Z',
        kind: 'memory_semantic',
        tag: 'memory-semantic',
        facts: [
          'deploy: staging first [updated 24.12, accesses 2]',
          'style: concise replies [updated 20.12, accesses 1]',
        ],
        text: '<memory-semantic>\n- deploy: staging first [updated 24.12, accesses 2]\n- style: concise replies [updated 20.12, accesses 1]\n</memory-semantic>',
        hash: 'abc123',
        supersedes: false,
      },
      {
        seq: 3,
        at: '2026-12-24T10:00:03.000Z',
        kind: 'memory_pin',
        tag: 'memory-pin',
        facts: ['alpha rule'],
        text: '<memory-pin>\nalpha rule\n</memory-pin>',
        hash: 'pin1',
        supersedes: true,
      },
    ]);
  });
});

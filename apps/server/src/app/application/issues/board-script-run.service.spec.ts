import { describe, expect, test } from 'bun:test';
import { boardScriptStdin } from './board-script-harness.ts';
import { harness, issueOf, request } from './board-script-run.fixture.ts';

describe('BoardScriptRunService', () => {
  test('stdin document carries card context without the script command or args', () => {
    const issue = issueOf();
    const doc = JSON.parse(
      boardScriptStdin({
        run: { step: 'lint', phase: 'gate' },
        orgId: 'org-1',
        issue,
        board: { id: 'board-1', name: 'Board' },
        workspace: '/work',
        firedAt: '2026-01-01T00:00:00.000Z',
      }),
    ) as Record<string, unknown>;
    expect(doc.kind).toBe('board-script');
    expect(doc.step).toBe('lint');
    expect(doc.statusKey).toBe('n2');
    expect(JSON.stringify(doc)).not.toContain('command');
    expect(doc.script).toBeUndefined();
  });

  test('runs a script in the card workspace and settles its verdict', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [
        request({
          command: `printf '%s' '{"verdict":"valid","summary":"package ok","diagnostics":{"count":3}}'`,
        }),
      ],
      sourceToken: 'test-1',
    });
    await h.service.drain();
    expect(h.runs.rows.size).toBe(1);
    const run = [...h.runs.rows.values()][0];
    expect(run?.status).toBe('completed');
    expect(run?.verdict).toBe('valid');
    expect(run?.summary).toBe('package ok');
    expect(run?.diagnostics).toEqual({ count: 3 });
    expect(run?.cwd).toBe(process.cwd());
    expect(h.comments).toHaveLength(1);
    expect(h.comments[0]?.body).toContain('Script step `validate`: completed · valid');
    expect(h.settled).toHaveLength(1);
    expect(h.events).toHaveLength(1);
  });

  test('keeps non-zero exits as infrastructure failures, not verdicts', async () => {
    const h = harness();
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [request({ command: 'echo broken >&2; exit 3' }, ['valid', 'invalid'])],
      sourceToken: 'test-2',
    });
    await h.service.drain();
    const run = [...h.runs.rows.values()][0];
    expect(run?.status).toBe('failed');
    expect(run?.outcome).toBe('failed');
    expect(run?.verdict).toBeNull();
    expect(run?.summary).toContain('exit 3');
    expect(run?.stderrTail).toContain('broken');
  });

  test('fails closed when the card has no resolvable workspace', async () => {
    const h = harness({ cwd: null });
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [request({ command: 'echo should-not-run' })],
      sourceToken: 'test-3',
    });
    await h.service.drain();
    const run = [...h.runs.rows.values()][0];
    expect(run?.status).toBe('failed');
    expect(run?.summary).toContain('workspace unavailable');
    expect(h.comments[0]?.body).toContain('workspace unavailable');
  });

  test('does not schedule a duplicate step while the same step is active', async () => {
    const h = harness();
    const slow = request({ command: 'sleep 0.1; printf \'%s\' \'{"verdict":"valid"}\'' });
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [slow],
      sourceToken: 'test-4a',
    });
    await h.service.schedule({
      orgId: 'org-1',
      issue: h.issue,
      board: { id: 'board-1', name: 'Board' },
      requests: [slow],
      sourceToken: 'test-4b',
    });
    await h.service.drain();
    expect(h.runs.rows.size).toBe(1);
  });
});

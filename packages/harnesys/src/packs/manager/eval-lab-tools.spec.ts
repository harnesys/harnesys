import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { EvalLabToolsPort } from '../../ports/eval-lab-tools.ts';
import { createEvalLabTools } from './create-eval-lab-tools.ts';
import { EVAL_LAB_TOOL_DESCRIPTIONS } from './eval-lab-tool-descriptions.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-9',
  sourceIds: [],
  threadId: 'thread-1',
};
const ctx = { cwd: '/tmp', paths: { allow: [] }, agentId: 'agent-9' };

interface RecordedCall {
  method: string;
  args: unknown[];
}

function fakePort(
  options: { calls?: RecordedCall[]; result?: (method: string, args: unknown[]) => unknown } = {},
): EvalLabToolsPort {
  const calls = options.calls ?? [];
  return new Proxy(
    {},
    {
      get: (_target, property) => {
        if (typeof property !== 'string') {
          return undefined;
        }
        return async (...args: unknown[]) => {
          calls.push({ method: property, args });
          if (options.result !== undefined) {
            return options.result(property, args);
          }
          return { ok: true, method: property };
        };
      },
    },
  ) as EvalLabToolsPort;
}

function toolMap(port: EvalLabToolsPort) {
  return new Map(createEvalLabTools(port, () => scope).map((tool) => [tool.name, tool]));
}

describe('eval lab tools', () => {
  test('registers every described tool in the manager group', () => {
    const tools = createEvalLabTools(fakePort(), () => scope);
    expect(tools.map((tool) => tool.name).sort()).toEqual(
      EVAL_LAB_TOOL_DESCRIPTIONS.map((entry) => entry.name).sort(),
    );
    expect(new Set(tools.map((tool) => tool.name)).size).toBe(tools.length);
    for (const tool of tools) {
      expect(tool.group).toBe('manager');
      expect(tool.description.trim().length).toBeGreaterThan(0);
      expect(tool.input.type).toBe('object');
    }
  });

  test('eval_create_experiment forwards variants and mixed participants', async () => {
    const calls: RecordedCall[] = [];
    const byName = toolMap(fakePort({ calls }));
    const result = await byName.get('eval_create_experiment')?.execute(
      {
        title: 'Coder parity',
        suite: { presetKey: 'code-fix' },
        variants: [
          {
            label: 'coder-prompt',
            sourceAgentId: '11111111-1111-4111-8111-111111111111',
            patch: { instructions: 'Be concise' },
          },
        ],
        participants: [
          {
            label: 'opencode-sonnet',
            target: {
              kind: 'external',
              runnerId: 'opencode',
              model: 'anthropic/claude-sonnet-4',
              variant: 'high',
            },
          },
        ],
        repeatCount: 2,
        start: false,
      },
      ctx,
    );
    expect(result).toEqual({ ok: true, method: 'createExperiment' });
    expect(calls).toEqual([
      {
        method: 'createExperiment',
        args: [
          scope,
          {
            title: 'Coder parity',
            suite: { presetKey: 'code-fix' },
            variants: [
              {
                label: 'coder-prompt',
                sourceAgentId: '11111111-1111-4111-8111-111111111111',
                patch: { instructions: 'Be concise' },
              },
            ],
            participants: [
              {
                label: 'opencode-sonnet',
                target: {
                  kind: 'external',
                  runnerId: 'opencode',
                  model: 'anthropic/claude-sonnet-4',
                  variant: 'high',
                },
              },
            ],
            repeatCount: 2,
            start: false,
          },
        ],
      },
    ]);
  });

  test('eval_create_experiment rejects missing variants and participants', async () => {
    const calls: RecordedCall[] = [];
    const byName = toolMap(fakePort({ calls }));
    const missing = await byName
      .get('eval_create_experiment')
      ?.execute({ title: 'Empty', suite: { presetKey: 'code-fix' } }, ctx);
    expect(missing).toEqual({
      error:
        'title, suite and at least one variant or participant are required for eval_create_experiment',
    });
    expect(calls).toEqual([]);
  });

  test('participant tools require both ids and forward parsed input', async () => {
    const calls: RecordedCall[] = [];
    const byName = toolMap(fakePort({ calls }));
    const missing = await byName.get('eval_run_participant')?.execute({ benchId: 'bench-1' }, ctx);
    expect(missing).toEqual({
      error: 'benchId and participantId are required for eval_run_participant',
    });
    const run = await byName
      .get('eval_run_participant')
      ?.execute({ benchId: 'bench-1', participantId: 'p-1' }, ctx);
    expect(run).toEqual({ ok: true, method: 'runParticipant' });
    expect(calls).toEqual([
      { method: 'runParticipant', args: [scope, { benchId: 'bench-1', participantId: 'p-1' }] },
    ]);
  });

  test('eval_promote_variant is approval-gated and requires confirm', async () => {
    const calls: RecordedCall[] = [];
    const byName = toolMap(fakePort({ calls }));
    const promote = byName.get('eval_promote_variant');
    expect(
      promote?.gate?.(
        { variantId: 'v-1', target: { kind: 'existing', agentId: 'a-1' }, confirm: true },
        { cwd: '/tmp' },
      ),
    ).toEqual({ decision: 'ask' });
    const unconfirmed = await promote?.execute(
      { variantId: 'v-1', target: { kind: 'existing', agentId: 'a-1' }, confirm: false },
      ctx,
    );
    expect(unconfirmed).toEqual({ error: 'confirm must be true for eval_promote_variant' });
    expect(calls).toEqual([]);
    const promoted = await promote?.execute(
      { variantId: 'v-1', target: { kind: 'existing', agentId: 'a-1' }, confirm: true },
      ctx,
    );
    expect(promoted).toEqual({ ok: true, method: 'promoteVariant' });
    expect(calls).toEqual([
      {
        method: 'promoteVariant',
        args: [
          scope,
          {
            variantId: 'v-1',
            target: { kind: 'existing', agentId: 'a-1' },
            confirm: true,
          },
        ],
      },
    ]);
  });

  test('port errors become { error: message } results', async () => {
    const byName = toolMap(
      fakePort({
        result: () => {
          throw new Error('runner unavailable');
        },
      }),
    );
    const runners = await byName.get('eval_list_runners')?.execute({}, ctx);
    const detail = await byName.get('eval_get_experiment')?.execute({ benchId: 'bench-1' }, ctx);
    expect(runners).toEqual({ error: 'runner unavailable' });
    expect(detail).toEqual({ error: 'runner unavailable' });
  });
});

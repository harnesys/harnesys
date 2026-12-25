import { describe, test } from 'bun:test';
import { forward } from './eval-lab-tools.test-fixtures.ts';

interface ForwardCase {
  tool: string;
  input: Record<string, unknown>;
  method: string;
  forwarded?: Record<string, unknown>;
}

const CASES: ForwardCase[] = [
  // eval_preset
  {
    tool: 'eval_preset',
    input: { action: 'list', tag: 'code' },
    method: 'listPresets',
    forwarded: { tag: 'code' },
  },
  {
    tool: 'eval_preset',
    input: { action: 'get', presetKey: 'code-fix' },
    method: 'getPreset',
    forwarded: { presetKey: 'code-fix' },
  },
  {
    tool: 'eval_preset',
    input: { action: 'fork', presetKey: 'code-fix', name: 'Custom' },
    method: 'forkPreset',
    forwarded: { presetKey: 'code-fix', name: 'Custom' },
  },
  // eval_suite
  { tool: 'eval_suite', input: { action: 'list' }, method: 'listSuites' },
  {
    tool: 'eval_suite',
    input: { action: 'get', suiteId: 'suite-1', version: 2 },
    method: 'getSuite',
    forwarded: { suiteId: 'suite-1', version: 2 },
  },
  {
    tool: 'eval_suite',
    input: {
      action: 'create',
      name: 'Suite',
      description: 'desc',
      definition: { schemaVersion: 1, name: 'Suite', cases: [] },
    },
    method: 'createSuite',
    forwarded: {
      name: 'Suite',
      description: 'desc',
      definition: { schemaVersion: 1, name: 'Suite', cases: [] },
    },
  },
  {
    tool: 'eval_suite',
    input: {
      action: 'create_version',
      suiteId: 'suite-1',
      baseVersion: 1,
      definition: { schemaVersion: 1, name: 'Suite v2', cases: [] },
    },
    method: 'createSuiteVersion',
    forwarded: {
      suiteId: 'suite-1',
      baseVersion: 1,
      definition: { schemaVersion: 1, name: 'Suite v2', cases: [] },
    },
  },
  {
    tool: 'eval_suite',
    input: { action: 'import', artifact: { kind: 'harnesys.eval-suite' } },
    method: 'importSuite',
    forwarded: { artifact: { kind: 'harnesys.eval-suite' } },
  },
  {
    tool: 'eval_suite',
    input: { action: 'export', suiteId: 'suite-1', version: 2 },
    method: 'exportSuite',
    forwarded: { suiteId: 'suite-1', version: 2 },
  },
  // eval_runner
  { tool: 'eval_runner', input: { action: 'list' }, method: 'listRunners' },
  {
    tool: 'eval_runner',
    input: { action: 'models', runnerId: 'opencode', query: 'sonnet', limit: 10 },
    method: 'listRunnerModels',
    forwarded: { runnerId: 'opencode', query: 'sonnet', limit: 10 },
  },
  // eval_variant
  {
    tool: 'eval_variant',
    input: { action: 'list', agentId: 'agent-1', limit: 5 },
    method: 'listVariants',
    forwarded: { agentId: 'agent-1', limit: 5 },
  },
  {
    tool: 'eval_variant',
    input: { action: 'get', variantId: 'variant-1' },
    method: 'getVariant',
    forwarded: { variantId: 'variant-1' },
  },
  {
    tool: 'eval_variant',
    input: { action: 'diff', variantId: 'variant-1' },
    method: 'diffVariant',
    forwarded: { variantId: 'variant-1' },
  },
  {
    tool: 'eval_variant',
    input: {
      action: 'create',
      name: 'Coder tuned',
      source: { kind: 'agent', agentId: 'agent-1' },
      patch: { instructions: 'Be concise' },
    },
    method: 'createVariant',
    forwarded: {
      name: 'Coder tuned',
      source: { kind: 'agent', agentId: 'agent-1' },
      patch: { instructions: 'Be concise' },
    },
  },
  {
    tool: 'eval_variant',
    input: {
      action: 'promote',
      variantId: 'variant-1',
      target: { kind: 'existing', agentId: 'agent-1' },
      confirm: true,
    },
    method: 'promoteVariant',
    forwarded: {
      variantId: 'variant-1',
      target: { kind: 'existing', agentId: 'agent-1' },
      confirm: true,
    },
  },
  {
    tool: 'eval_variant',
    input: { action: 'compare', benchId: 'bench-1', participantIds: ['p-1'] },
    method: 'compareVariants',
    forwarded: { benchId: 'bench-1', participantIds: ['p-1'] },
  },
  // eval_experiment
  {
    tool: 'eval_experiment',
    input: {
      action: 'create',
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
    method: 'createExperiment',
    forwarded: {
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
  },
  {
    tool: 'eval_experiment',
    input: { action: 'start', benchId: 'bench-1' },
    method: 'startExperiment',
    forwarded: { benchId: 'bench-1' },
  },
  {
    tool: 'eval_experiment',
    input: { action: 'rerun', benchId: 'bench-1' },
    method: 'rerunExperiment',
    forwarded: { benchId: 'bench-1' },
  },
  {
    tool: 'eval_experiment',
    input: { action: 'run_participant', benchId: 'bench-1', participantId: 'p-1' },
    method: 'runParticipant',
    forwarded: { benchId: 'bench-1', participantId: 'p-1' },
  },
  {
    tool: 'eval_experiment',
    input: { action: 'cancel_participant', benchId: 'bench-1', participantId: 'p-1' },
    method: 'cancelParticipant',
    forwarded: { benchId: 'bench-1', participantId: 'p-1' },
  },
  {
    tool: 'eval_experiment',
    input: { action: 'cancel', benchId: 'bench-1' },
    method: 'cancelExperiment',
    forwarded: { benchId: 'bench-1' },
  },
  {
    tool: 'eval_experiment',
    input: { action: 'get', benchId: 'bench-1', includeTrials: true },
    method: 'getExperiment',
    forwarded: { benchId: 'bench-1', includeTrials: true },
  },
  {
    tool: 'eval_experiment',
    input: { action: 'list', limit: 5, includeArchived: true },
    method: 'listExperiments',
    forwarded: { limit: 5, includeArchived: true },
  },
  {
    tool: 'eval_experiment',
    input: { action: 'wait', benchId: 'bench-1', timeoutMs: 1000, includeTrials: true },
    method: 'waitExperiment',
    forwarded: { benchId: 'bench-1', timeoutMs: 1000, includeTrials: true },
  },
  // eval_participant
  {
    tool: 'eval_participant',
    input: {
      action: 'add',
      benchId: 'bench-1',
      target: { kind: 'agent', agentId: 'agent-1' },
      label: 'coder',
    },
    method: 'addParticipant',
    forwarded: {
      benchId: 'bench-1',
      target: { kind: 'agent', agentId: 'agent-1' },
      label: 'coder',
    },
  },
  {
    tool: 'eval_participant',
    input: {
      action: 'update',
      benchId: 'bench-1',
      participantId: 'p-1',
      target: {
        kind: 'external',
        runnerId: 'opencode',
        model: 'anthropic/claude-sonnet-4',
        variant: 'high',
      },
      label: 'sonnet',
    },
    method: 'updateParticipant',
    forwarded: {
      benchId: 'bench-1',
      participantId: 'p-1',
      target: {
        kind: 'external',
        runnerId: 'opencode',
        model: 'anthropic/claude-sonnet-4',
        variant: 'high',
      },
      label: 'sonnet',
    },
  },
  {
    tool: 'eval_participant',
    input: { action: 'remove', benchId: 'bench-1', participantId: 'p-1' },
    method: 'removeParticipant',
    forwarded: { benchId: 'bench-1', participantId: 'p-1' },
  },
  // eval_trial
  {
    tool: 'eval_trial',
    input: { action: 'retry', benchId: 'bench-1', trialId: 'trial-1' },
    method: 'retryTrial',
    forwarded: { benchId: 'bench-1', trialId: 'trial-1' },
  },
  {
    tool: 'eval_trial',
    input: { action: 'trace', benchId: 'bench-1', trialId: 'trial-1', maxEvents: 30 },
    method: 'getTrialTrace',
    forwarded: { benchId: 'bench-1', trialId: 'trial-1', maxEvents: 30 },
  },
  {
    tool: 'eval_trial',
    input: { action: 'grade', benchId: 'bench-1', trialId: 'trial-1' },
    method: 'gradeTrial',
    forwarded: { benchId: 'bench-1', trialId: 'trial-1' },
  },
  {
    tool: 'eval_trial',
    input: {
      action: 'set_verdict',
      benchId: 'bench-1',
      outcome: 'winner',
      winnerParticipantId: 'p-1',
      notes: 'best',
    },
    method: 'setVerdict',
    forwarded: { benchId: 'bench-1', outcome: 'winner', winnerParticipantId: 'p-1', notes: 'best' },
  },
];

describe('eval lab tool actions', () => {
  test('all resource actions forward to the matching port method', async () => {
    for (const item of CASES) {
      await forward(item.tool, item.input, item.method, item.forwarded);
    }
  });
});

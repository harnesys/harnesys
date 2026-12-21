import { describe, expect, test } from 'bun:test';
import type {
  BoardRuleInput,
  RuleAction,
  RuleTrigger,
  WorkflowCapabilities,
  WorkflowJsonSchema,
  WorkflowSpec,
} from '@harnesys/contracts';
import { RuleValidationException } from '../../domain/issue/board.error.ts';
import type { PublishedWorkflowVersion } from '../../domain/issue/workflow-board.port.ts';
import { WorkflowDefinitionLookupPort } from '../../domain/issue/workflow-board.port.ts';
import {
  type BoardRuleValidationPorts,
  validateBoardRuleReferences,
} from './board-rule-validation.ts';

const ORG = 'org-1';
const WORKFLOW_ID = '99999999-9999-4999-8999-999999999999';

function version(outputSchema: WorkflowJsonSchema = {}): PublishedWorkflowVersion {
  return {
    workflowId: WORKFLOW_ID,
    versionId: '88888888-8888-4888-8888-888888888888',
    versionNumber: 2,
    slug: 'audit',
    name: 'Audit',
    tags: [],
    spec: {
      schemaVersion: 1,
      meta: { name: 'Audit', tags: [] },
      inputs: {},
      outputs: {},
      phases: [],
      graph: { nodes: [], edges: [] },
    } as WorkflowSpec,
    outputSchema,
    capabilities: {} as WorkflowCapabilities,
    contentHash: 'hash',
    publishedAt: '2026-12-03T00:00:00.000Z',
  };
}

class FakeLookup extends WorkflowDefinitionLookupPort {
  constructor(
    private readonly found: PublishedWorkflowVersion | undefined,
    private readonly exists = true,
  ) {
    super();
  }

  async resolvePublished(): Promise<PublishedWorkflowVersion | undefined> {
    return this.found;
  }

  override async workflowExists(): Promise<boolean> {
    return this.exists;
  }
}

function ports(lookup: WorkflowDefinitionLookupPort): BoardRuleValidationPorts {
  return {
    labels: { findById: async () => undefined, listByOrg: async () => [] } as never,
    agents: { findById: async () => undefined } as never,
    actors: { findById: async () => null } as never,
    departments: { findById: async () => undefined } as never,
    profiles: { findById: async () => undefined } as never,
    workflows: lookup,
  };
}

function rule(actions: RuleAction[], trigger: RuleTrigger): BoardRuleInput {
  return { trigger, conditions: [], guards: [], actions, position: 0, enabled: true };
}

const RUN = {
  type: 'run_workflow' as const,
  step: 'audit',
  workflowId: WORKFLOW_ID,
  workflowVersion: 2,
  phase: 'gate' as const,
  comment: 'always' as const,
};

describe('run_workflow rule validation', () => {
  test('accepts a published workflow version and compatible verdict schema', async () => {
    await expect(
      validateBoardRuleReferences(
        ports(
          new FakeLookup(
            version({
              type: 'object',
              properties: { verdict: { type: 'string', enum: ['pass', 'reject'] } },
            }),
          ),
        ),
        ORG,
        new Set(['todo', 'review']),
        rule([{ ...RUN, verdicts: ['pass'] }], { type: 'status_entered', statusKey: 'review' }),
      ),
    ).resolves.toBeUndefined();
  });

  test('rejects an unknown workflow or unpublished version', async () => {
    await expect(
      validateBoardRuleReferences(
        ports(new FakeLookup(undefined, false)),
        ORG,
        new Set(['review']),
        rule([RUN], { type: 'status_entered', statusKey: 'review' }),
      ),
    ).rejects.toThrow('unknown rule workflow');
    await expect(
      validateBoardRuleReferences(
        ports(new FakeLookup(undefined, true)),
        ORG,
        new Set(['review']),
        rule([RUN], { type: 'status_entered', statusKey: 'review' }),
      ),
    ).rejects.toThrow('version 2 is not published');
  });

  test('rejects verdicts not allowed by the workflow output schema', async () => {
    await expect(
      validateBoardRuleReferences(
        ports(
          new FakeLookup(
            version({
              type: 'object',
              properties: { verdict: { type: 'string', enum: ['pass'] } },
            }),
          ),
        ),
        ORG,
        new Set(['review']),
        rule([{ ...RUN, verdicts: ['pass', 'reject'] }], {
          type: 'status_entered',
          statusKey: 'review',
        }),
      ),
    ).rejects.toThrow('not allowed by workflow "Audit" outputSchema: reject');
  });

  test('rejects duplicate workflow steps and script/workflow step collisions', async () => {
    const lookup = ports(new FakeLookup(version()));
    await expect(
      validateBoardRuleReferences(
        lookup,
        ORG,
        new Set(['review']),
        rule([RUN, { ...RUN }], { type: 'status_entered', statusKey: 'review' }),
      ),
    ).rejects.toThrow('declares run_workflow step "audit" more than once');
    await expect(
      validateBoardRuleReferences(
        lookup,
        ORG,
        new Set(['review']),
        rule(
          [
            RUN,
            {
              type: 'run_script',
              step: 'audit',
              script: { command: 'true', shell: 'bash', timeoutS: 5 },
              phase: 'gate',
              comment: 'always',
            },
          ],
          { type: 'status_entered', statusKey: 'review' },
        ),
      ),
    ).rejects.toThrow('for both run_script and run_workflow');
  });

  test('rejects unknown workflow_settled statusKey', async () => {
    await expect(
      validateBoardRuleReferences(
        ports(new FakeLookup(version())),
        ORG,
        new Set(['review']),
        rule([{ type: 'set_status', statusKey: 'review' }], {
          type: 'workflow_settled',
          step: 'audit',
          outcomes: ['completed'],
          statusKey: 'gone',
        }),
      ),
    ).rejects.toThrow(RuleValidationException);
  });
});

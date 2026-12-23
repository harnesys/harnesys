import { describe, expect, test } from 'bun:test';
import { WorkflowSpecSchema, type WorkflowValidationIssue } from '@harnesys/contracts';
import {
  actionForWorkflowIssue,
  withWorkflowIssueAction,
  withWorkflowIssueActions,
  workflowIssuesFromZod,
} from './workflow-validation.ts';

function issue(overrides: Partial<WorkflowValidationIssue>): WorkflowValidationIssue {
  return {
    path: ['graph', 'nodes', 0, 'prompt'],
    code: 'unknown_step_reference',
    message: 'missing reference',
    severity: 'error',
    nodeId: 'ask',
    ...overrides,
  };
}

describe('workflow validation issue actions', () => {
  test('keeps actions provided by CORE or structural validators', () => {
    const coreIssue = issue({ action: 'CORE-provided action' });
    const enriched = withWorkflowIssueAction(coreIssue);
    expect(enriched.action).toBe('CORE-provided action');
    expect(withWorkflowIssueActions([coreIssue])[0]?.action).toBe('CORE-provided action');
  });

  test('derives actionable text by code, prefix and path for SR-DEF issues', () => {
    expect(actionForWorkflowIssue(issue({ code: 'unknown_step_reference' }))).toContain(
      'steps.<nodeId>',
    );
    expect(actionForWorkflowIssue(issue({ code: 'limit_max_items' }))).toContain('4096');
    expect(actionForWorkflowIssue(issue({ code: 'limit_custom' }))).toContain('named limit');
    expect(actionForWorkflowIssue(issue({ code: 'schema_contradiction' }))).toContain(
      'JSON Schema',
    );
    expect(
      actionForWorkflowIssue(
        issue({
          code: 'invalid_type',
          message: 'Expected object',
          path: ['graph', 'nodes', 3],
        }),
      ),
    ).toContain('graph.nodes.3');
    expect(
      actionForWorkflowIssue(issue({ code: 'something_else', severity: 'warning' })),
    ).toContain('Review this warning');
  });

  test('explains fail.code slug format against WORKFLOW_ERROR_CODES', () => {
    const parsed = WorkflowSpecSchema.safeParse({
      meta: { name: 'Bad fail code' },
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          { id: 'stop', type: 'fail', code: 'loop_exhausted', message: 'no' },
          { id: 'done', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'stop' },
          { id: 'e2', from: 'stop', fromHandle: 'error', to: 'done' },
        ],
      },
    });
    expect(parsed.success).toBe(false);
    if (parsed.success) {
      return;
    }
    const failIssue = workflowIssuesFromZod(parsed.error).find(
      (entry) => entry.path[entry.path.length - 1] === 'code',
    );
    expect(failIssue?.message).toContain('WORKFLOW_ERROR_CODES');
    expect(failIssue?.message).toContain('kebab-case');
    expect(failIssue?.action).toContain('loop-exhausted');
    expect(failIssue?.action).toContain('agent_failed');
  });

  test('maps Zod issues to contract issues with non-empty actions', () => {
    const parsed = WorkflowSpecSchema.safeParse({
      meta: { name: '' },
      graph: { nodes: 'bad', edges: [] },
    });
    expect(parsed.success).toBe(false);
    if (parsed.success) {
      return;
    }
    const issues = workflowIssuesFromZod(parsed.error);
    expect(issues.length).toBeGreaterThan(0);
    for (const entry of issues) {
      expect(entry.action?.length ?? 0).toBeGreaterThan(0);
      expect(entry.action).toContain(entry.path.length > 0 ? entry.path.join('.') : 'spec');
    }
  });
});

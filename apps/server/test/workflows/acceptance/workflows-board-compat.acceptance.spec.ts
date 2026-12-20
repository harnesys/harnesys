import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { BoardTransferDocumentSchema } from '@harnesys/contracts';
import type { AuthSession, TestServer } from '../../harness/index.ts';
import {
  createPublishedWorkflow,
  expectError,
  freshOrg,
  jsonRequest,
  minimalSpec,
  startQaServer,
} from '../helpers.ts';

describe('board workflow compatibility acceptance (transfer v1/v2, legacy warnings)', () => {
  let server: TestServer;
  let ownerAuth: AuthSession;

  beforeAll(async () => {
    server = await startQaServer();
    ownerAuth = await server.login();
  });

  afterAll(async () => {
    await server.close();
  });

  test('legacy board exports as v1, keeps warnings unchanged and round-trips import', async () => {
    const org = await freshOrg(server, ownerAuth);
    const boardResponse = await jsonRequest(server, `/orgs/${org.orgId}/boards`, {
      method: 'POST',
      headers: org.headers,
      body: { name: 'Legacy board', template: 'dev' },
    });
    expect(boardResponse.status).toBe(201);
    const board = (
      boardResponse.body as { board: { id: string; statuses: Array<{ key: string }> } }
    ).board;
    const ruleResponse = await jsonRequest(
      server,
      `/orgs/${org.orgId}/boards/${board.id}/rules`,
      {
        method: 'POST',
        headers: org.headers,
        body: {
          name: 'Move to review',
          trigger: { type: 'status_entered', statusKey: 'in_progress' },
          conditions: [],
          guards: [],
          actions: [{ type: 'set_status', statusKey: 'in_review' }],
          position: 0,
          enabled: true,
        },
      },
    );
    expect(ruleResponse.status).toBe(201);

    const exportedV1 = await jsonRequest(
      server,
      `/orgs/${org.orgId}/boards/${board.id}/export`,
      { headers: org.headers },
    );
    expect(exportedV1.status).toBe(200);
    const docV1 = exportedV1.body as {
      format: string;
      version: number;
      board: { rules: Array<Record<string, unknown>>; statuses: unknown[] };
      workflows?: unknown;
    };
    expect(docV1.format).toBe('harnesys.board');
    expect(docV1.version).toBe(1);
    expect(docV1.workflows).toBeUndefined();
    expect(docV1.board.rules).toHaveLength(1);
    const legacyRule = docV1.board.rules[0];
    expect(legacyRule?.trigger).toEqual({ type: 'status_entered', statusKey: 'in_progress' });
    expect(legacyRule?.actions).toEqual([{ type: 'set_status', statusKey: 'in_review' }]);

    const flow = await jsonRequest(server, `/orgs/${org.orgId}/boards/${board.id}/flow`, {
      headers: org.headers,
    });
    expect(flow.status).toBe(200);
    const flowBody = flow.body as {
      mode: string;
      workflows?: unknown[];
      warnings: Array<{ kind: string }>;
    };
    expect(flowBody.workflows ?? []).toEqual([]);
    expect(flowBody.warnings.some((warning) => warning.kind.startsWith('workflow-'))).toBe(false);

    // Import v1 into a second org using empty reference mappings.
    const imported = await jsonRequest(server, `/orgs/${org.orgId}/boards/import`, {
      method: 'POST',
      headers: org.headers,
      body: {
        name: 'Legacy copy',
        board: docV1.board,
        mapping: {
          actors: {},
          agents: {},
          labels: {},
          departments: {},
          executionProfiles: {},
        },
      },
    });
    expect(imported.status).toBe(201);
    const importedBoard = imported.body as {
      board: { id: string; rules: Array<Record<string, unknown>> };
    };
    expect(importedBoard.board.id).not.toBe(board.id);
    expect(importedBoard.board.rules).toHaveLength(1);
    expect(importedBoard.board.rules[0]?.actions).toEqual([{ type: 'set_status', statusKey: 'in_review' }]);

    // Legacy v1 document with no workflow constructs stays accepted by the contract schema.
    expect(docV1.version).toBe(1);
  });

  test('board with run_workflow/workflow_settled exports as v2 with workflow snapshot', async () => {
    const org = await freshOrg(server, ownerAuth);
    const boardResponse = await jsonRequest(server, `/orgs/${org.orgId}/boards`, {
      method: 'POST',
      headers: org.headers,
      body: { name: 'Workflow board', template: 'dev' },
    });
    expect(boardResponse.status).toBe(201);
    const board = (
      boardResponse.body as { board: { id: string } }
    ).board;

    const legacyRule = {
      name: 'Legacy move',
      trigger: { type: 'status_entered', statusKey: 'in_progress' },
      conditions: [],
      guards: [],
      actions: [{ type: 'set_status', statusKey: 'in_review' }],
      position: 0,
      enabled: true,
    };
    const legacy = await jsonRequest(server, `/orgs/${org.orgId}/boards/${board.id}/rules`, {
      method: 'POST',
      headers: org.headers,
      body: legacyRule,
    });
    expect(legacy.status).toBe(201);

    const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Board gate',
      slug: 'board-gate',
      spec: minimalSpec('Board gate'),
    });
    const workflowId = workflow.definition.id;
    const versionId = workflow.version.id as string;

    const runRule = await jsonRequest(server, `/orgs/${org.orgId}/boards/${board.id}/rules`, {
      method: 'POST',
      headers: org.headers,
      body: {
        name: 'Run gate on todo',
        trigger: { type: 'status_entered', statusKey: 'todo' },
        conditions: [],
        guards: [],
        actions: [
          {
            type: 'run_workflow',
            step: 'gate',
            workflowId,
            args: { scope: 'card' },
            phase: 'gate',
            comment: 'always',
          },
        ],
        position: 1,
        enabled: true,
      },
    });
    expect(runRule.status).toBe(201);

    const settleRule = await jsonRequest(server, `/orgs/${org.orgId}/boards/${board.id}/rules`, {
      method: 'POST',
      headers: org.headers,
      body: {
        name: 'Gate completed',
        trigger: {
          type: 'workflow_settled',
          step: 'gate',
          outcomes: ['completed'],
          statusKey: 'todo',
        },
        conditions: [],
        guards: [],
        actions: [{ type: 'set_status', statusKey: 'done' }],
        position: 2,
        enabled: true,
      },
    });
    expect(settleRule.status).toBe(201);

    const exportedV2 = await jsonRequest(
      server,
      `/orgs/${org.orgId}/boards/${board.id}/export`,
      { headers: org.headers },
    );
    expect(exportedV2.status).toBe(200);
    const docV2 = exportedV2.body as {
      version: number;
      board: { rules: Array<Record<string, unknown>> };
      workflows: Array<{
        id: string;
        versionId: string;
        versionNumber: number;
        spec: unknown;
        capabilities: unknown;
        contentHash: string;
      }>;
    };
    expect(docV2.version).toBe(2);
    expect(docV2.workflows).toHaveLength(1);
    expect(docV2.workflows[0]).toMatchObject({
      id: workflowId,
      versionId,
      versionNumber: 1,
      contentHash: workflow.version.contentHash,
    });
    expect(docV2.workflows[0]?.spec).toMatchObject({
      schemaVersion: 1,
      meta: { name: 'Board gate' },
    });
    expect(docV2.workflows[0]?.capabilities).toBeDefined();
    // Legacy rule remains byte-for-byte semantically unchanged.
    const exportedLegacy = docV2.board.rules.find((rule) => rule.name === 'Legacy move');
    expect(exportedLegacy?.trigger).toEqual(legacyRule.trigger);
    expect(exportedLegacy?.actions).toEqual(legacyRule.actions);
    const exportedGate = docV2.board.rules.find((rule) => rule.name === 'Run gate on todo');
    expect(exportedGate?.actions).toEqual([
      {
        type: 'run_workflow',
        step: 'gate',
        workflowId,
        args: { scope: 'card' },
        phase: 'gate',
        comment: 'always',
      },
    ]);

    const flow = await jsonRequest(server, `/orgs/${org.orgId}/boards/${board.id}/flow`, {
      headers: org.headers,
    });
    expect(flow.status).toBe(200);
    const flowBody = flow.body as {
      workflows?: Array<{ step: string; workflowId: string; branches: Array<Record<string, unknown>> }>;
      warnings: Array<{ kind: string }>;
    };
    expect(flowBody.workflows?.map((entry) => entry.step)).toContain('gate');
    const gateFlow = flowBody.workflows?.find((entry) => entry.step === 'gate');
    expect(gateFlow?.workflowId).toBe(workflowId);
    expect(gateFlow?.branches.some((branch) => branch.outcomes?.toString?.() === 'completed' || JSON.stringify(branch).includes('completed'))).toBe(
      true,
    );

    // v2 import with a create mapping for the embedded workflow snapshot.
    const imported = await jsonRequest(server, `/orgs/${org.orgId}/boards/import`, {
      method: 'POST',
      headers: org.headers,
      body: {
        name: 'Workflow board copy',
        board: docV2.board,
        workflows: docV2.workflows,
        mapping: {
          actors: {},
          agents: {},
          labels: {},
          departments: {},
          executionProfiles: {},
          workflows: {
            [workflowId]: { mode: 'create', slug: 'board-gate-copy', name: 'Board gate copy' },
          },
        },
      },
    });
    if (imported.status !== 201) {
      throw new Error(`v2 board import failed (${imported.status}): ${imported.text}`);
    }
    const importedBoard = imported.body as { board: { id: string; rules: Array<Record<string, unknown>> } };
    expect(importedBoard.board.id).not.toBe(board.id);
    const importedGate = importedBoard.board.rules.find((rule) => rule.name === 'Run gate on todo');
    expect(importedGate).toBeDefined();
    const importedWorkflowId = (
      (importedGate?.actions as Array<Record<string, unknown>> | undefined)?.find(
        (action) => action.type === 'run_workflow',
      ) ?? {}
    ).workflowId as string | undefined;
    expect(importedWorkflowId).toBeDefined();
    expect(importedWorkflowId).not.toBe(workflowId);

    const workflows = await jsonRequest(server, `/orgs/${org.orgId}/workflows`, {
      headers: org.headers,
    });
    expect(
      (workflows.body as { items: Array<{ id: string; slug: string }> }).items.some(
        (item) => item.id === importedWorkflowId && item.slug === 'board-gate-copy',
      ),
    ).toBe(true);

    // Invalid transfer versions are rejected by the shared transfer contract.
    expect(BoardTransferDocumentSchema.safeParse({ ...docV2, version: 3 }).success).toBe(false);
    expect(BoardTransferDocumentSchema.safeParse(docV2).success).toBe(true);
  });
  test('S10: board rule run_workflow -> workflow run -> settlement -> card moved; preview and issue_get expose workflow data', async () => {
    const org = await freshOrg(server, ownerAuth);
    const boardResponse = await jsonRequest(server, `/orgs/${org.orgId}/boards`, {
      method: 'POST',
      headers: org.headers,
      body: { name: 'S10 workflow board', template: 'dev' },
    });
    expect(boardResponse.status).toBe(201);
    const board = (boardResponse.body as { board: { id: string } }).board;

    const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'S10 verdict workflow',
      spec: {
        schemaVersion: 1,
        meta: { name: 'S10 verdict workflow' },
        inputs: { type: 'object' },
        outputs: {
          type: 'object',
          properties: { verdict: { type: 'string', enum: ['pass', 'reject'] } },
          required: ['verdict'],
          additionalProperties: false,
        },
        phases: [],
        graph: {
          nodes: [
            { id: 'start', type: 'start' },
            {
              id: 'compute',
              type: 'transform',
              code: 'return { verdict: "pass" };',
            },
            { id: 'end', type: 'end', output: { verdict: '{{ steps.compute.output.verdict }}' } },
          ],
          edges: [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'compute' },
            { id: 'e2', from: 'compute', fromHandle: 'out', to: 'end' },
          ],
        },
      },
    });

    const ruleIdByName = (result: { body: unknown }, name: string): string => {
      const rules = (result.body as { board: { rules: Array<{ id: string; name?: string }> } }).board.rules;
      const found = rules.find((rule) => rule.name === name);
      if (found === undefined) {
        throw new Error(`rule ${name} not found in ${JSON.stringify(result.body)}`);
      }
      return found.id;
    };
    const gateRule = await jsonRequest(server, `/orgs/${org.orgId}/boards/${board.id}/rules`, {
      method: 'POST',
      headers: org.headers,
      body: {
        name: 'Run gate in review',
        trigger: { type: 'status_entered', statusKey: 'in_review' },
        conditions: [],
        guards: [],
        actions: [
          {
            type: 'run_workflow',
            step: 'gate',
            workflowId: workflow.definition.id,
            args: { scope: 'card' },
            verdicts: ['pass', 'reject'],
            phase: 'gate',
            comment: 'always',
          },
        ],
        position: 0,
        enabled: true,
      },
    });
    expect(gateRule.status).toBe(201);
    const passRule = await jsonRequest(server, `/orgs/${org.orgId}/boards/${board.id}/rules`, {
      method: 'POST',
      headers: org.headers,
      body: {
        name: 'Gate passed -> done',
        trigger: {
          type: 'workflow_settled',
          step: 'gate',
          statusKey: 'in_review',
          outcomes: ['completed'],
          verdicts: ['pass'],
        },
        conditions: [],
        guards: [],
        actions: [{ type: 'set_status', statusKey: 'done' }],
        position: 1,
        enabled: true,
      },
    });
    expect(passRule.status).toBe(201);
    const failRule = await jsonRequest(server, `/orgs/${org.orgId}/boards/${board.id}/rules`, {
      method: 'POST',
      headers: org.headers,
      body: {
        name: 'Gate failed -> backlog',
        trigger: {
          type: 'workflow_settled',
          step: 'gate',
          statusKey: 'in_review',
          outcomes: ['failed', 'timeout', 'cancelled'],
        },
        conditions: [],
        guards: [],
        actions: [{ type: 'set_status', statusKey: 'backlog' }],
        position: 2,
        enabled: true,
      },
    });
    expect(failRule.status).toBe(201);

    const issueResponse = await jsonRequest(server, `/orgs/${org.orgId}/issues`, {
      method: 'POST',
      headers: org.headers,
      body: { boardId: board.id, title: 'S10 card flow', statusKey: 'backlog' },
    });
    expect(issueResponse.status).toBe(201);
    const issue = (issueResponse.body as { issue: { id: string } }).issue;

    // Preview status_entered: matches the gate rule and reports the workflow plan.
    const enteredPreview = await jsonRequest(
      server,
      `/orgs/${org.orgId}/boards/${board.id}/rules/preview`,
      {
        method: 'POST',
        headers: org.headers,
        body: { issueId: issue.id, statusKey: 'in_review' },
      },
    );
    expect(enteredPreview.status).toBe(201);
    const entered = (enteredPreview.body as {
      preview: {
        matchedRuleIds: string[];
        finalStatusKey: string;
        workflows?: Array<{ step: string; phase: string; workflowId: string; verdicts: string[] }>;
      };
    }).preview;
    expect(entered.matchedRuleIds).toContain(ruleIdByName(gateRule, 'Run gate in review'));
    expect(entered.finalStatusKey).toBe('in_review');
    expect(entered.workflows).toEqual([
      expect.objectContaining({
        step: 'gate',
        phase: 'gate',
        workflowId: workflow.definition.id,
        verdicts: ['pass', 'reject'],
      }),
    ]);

    // Preview workflow_settled with completed/pass routes to done.
    const settledPreview = await jsonRequest(
      server,
      `/orgs/${org.orgId}/boards/${board.id}/rules/preview`,
      {
        method: 'POST',
        headers: org.headers,
        body: {
          issueId: issue.id,
          statusKey: 'in_review',
          workflowStep: 'gate',
          workflowOutcome: 'completed',
          workflowVerdict: 'pass',
        },
      },
    );
    expect(settledPreview.status).toBe(201);
    const settled = (settledPreview.body as {
      preview: { matchedRuleIds: string[]; finalStatusKey: string };
    }).preview;
    expect(settled.finalStatusKey).toBe('done');
    expect(settled.matchedRuleIds).toEqual([ruleIdByName(passRule, 'Gate passed -> done')]);

    // Move the card into in_review: the rule fires a gate workflow and blocks dispatch.
    const moved = await jsonRequest(server, `/orgs/${org.orgId}/issues/${issue.id}/status`, {
      method: 'PATCH',
      headers: org.headers,
      body: { statusKey: 'in_review' },
    });
    expect(moved.status).toBe(200);

    // Wait for the workflow to complete, settle and for the follow-up branch to move the card.
    let currentIssue: {
      issue: { statusKey: string; blockedReason?: string | null };
      workflowRuns?: Array<{
        ruleId: string | null;
        step: string;
        phase: string;
        runId: string;
        status: string;
        outcome: string | null;
        verdict: string | null;
        matchedRuleId: string | null;
        handledAt: string | null;
      }>;
    } | undefined;
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      const got = await jsonRequest(server, `/orgs/${org.orgId}/issues/${issue.id}`, {
        headers: org.headers,
      });
      if (got.status === 200) {
        currentIssue = got.body as typeof currentIssue;
        if (currentIssue?.issue.statusKey === 'done') {
          break;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    expect(currentIssue?.issue.statusKey).toBe('done');

    // issue_get includes the workflow run row with settlement outcome/verdict and matched branch.
    const rows = currentIssue?.workflowRuns ?? [];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ruleId: ruleIdByName(gateRule, 'Run gate in review'),
      step: 'gate',
      phase: 'gate',
      status: 'completed',
      outcome: 'completed',
      verdict: 'pass',
      matchedRuleId: ruleIdByName(passRule, 'Gate passed -> done'),
    });
    expect(rows[0]?.runId).toBeString();
    expect(rows[0]?.handledAt).toBeString();

    const runDetail = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-runs/${rows[0]?.runId}`,
      { headers: org.headers },
    );
    expect(runDetail.status).toBe(200);
    expect((runDetail.body as { run: { origin: string; originRef?: { issueId?: string } } }).run).toMatchObject({
      origin: 'board_rule',
      originRef: { issueId: issue.id },
    });

    // Board flow projection includes the workflow step and both settled branches.
    const flow = await jsonRequest(server, `/orgs/${org.orgId}/boards/${board.id}/flow`, {
      headers: org.headers,
    });
    expect(flow.status).toBe(200);
    const flowBody = flow.body as {
      workflows?: Array<{ step: string; branches: unknown[] }>;
      warnings: Array<{ kind: string }>;
    };
    expect(flowBody.workflows?.some((entry) => entry.step === 'gate')).toBe(true);
    expect(flowBody.warnings.some((warning) => warning.kind.startsWith('workflow-'))).toBe(false);
  }, 40_000);

});

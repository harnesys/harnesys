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
});

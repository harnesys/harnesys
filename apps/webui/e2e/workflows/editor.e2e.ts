import { type E2eApi, type E2eState, expect, test } from '../harness/fixtures.ts';

function workflowUrl(orgId: string, workflowId: string): string {
  return `/o/${encodeURIComponent(orgId)}/workflows/${encodeURIComponent(workflowId)}`;
}

function simpleSpec(name: string, withInput = false): Record<string, unknown> {
  return {
    schemaVersion: 1,
    meta: { name, description: 'E2E editor workflow', tags: ['e2e'] },
    inputs: withInput
      ? {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
          additionalProperties: false,
        }
      : { type: 'object', properties: {} },
    outputs: { type: 'object', properties: {} },
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'end', type: 'end' },
      ],
      edges: [{ id: 'edge-start-end', from: 'start', fromHandle: 'out', to: 'end' }],
    },
  };
}

function containerSpec(name: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    meta: { name, description: 'E2E drill workflow', tags: ['e2e', 'drill'] },
    inputs: {
      type: 'object',
      properties: { items: { type: 'array', items: { type: 'string' } } },
      required: ['items'],
    },
    outputs: { type: 'object', properties: {} },
    phases: [{ id: 'audit', title: 'Audit' }],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'each',
          type: 'foreach',
          label: 'Audit files',
          phase: 'audit',
          items: 'inputs.items',
          maxItems: 100,
          errorMode: 'fail-fast',
          streaming: false,
          body: {
            nodes: [
              { id: 'start', type: 'start' },
              { id: 'inner-note', type: 'note', text: 'Inside foreach', level: 'info' },
              { id: 'end', type: 'end' },
            ],
            edges: [
              { id: 'e-inner-1', from: 'start', fromHandle: 'out', to: 'inner-note' },
              { id: 'e-inner-2', from: 'inner-note', fromHandle: 'out', to: 'end' },
            ],
          },
        },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { id: 'e-start-each', from: 'start', fromHandle: 'out', to: 'each' },
        { id: 'e-each-done', from: 'each', fromHandle: 'done', to: 'end' },
        { id: 'e-each-empty', from: 'each', fromHandle: 'empty', to: 'end' },
      ],
    },
  };
}

interface CreatedWorkflow {
  definition: { id: string; name: string };
}

async function createWorkflow(
  api: E2eApi,
  state: E2eState,
  name: string,
  spec: Record<string, unknown>,
  publish = true,
): Promise<string> {
  const created = await api.request<CreatedWorkflow>(`/orgs/${state.orgId}/workflows`, {
    method: 'POST',
    orgId: state.orgId,
    body: { name, spec },
  });
  if (publish) {
    await api.request(`/orgs/${state.orgId}/workflows/${created.definition.id}/publish`, {
      method: 'POST',
      orgId: state.orgId,
      body: { changeNote: 'E2E publish' },
    });
  }
  return created.definition.id;
}

async function runApiAvailable(api: E2eApi, state: E2eState): Promise<boolean> {
  try {
    await api.request(`/orgs/${state.orgId}/workflow-runs?limit=1`, { orgId: state.orgId });
    return true;
  } catch {
    return false;
  }
}

test.describe('Workflow editor', () => {
  test('creates a workflow from the library, saves, publishes and lists it in Runs', async ({
    authedPage: page,
    api,
    e2eState,
  }) => {
    const orgId = e2eState.orgId;
    const name = `Editor E2E ${Date.now()}`;
    await page.goto(`/o/${orgId}/workflows`);
    await expect(page.getByTestId('workflows-library')).toBeVisible();
    await page.getByTestId('workflows-create').click();
    await expect(page.getByTestId('workflow-create-dialog')).toBeVisible();
    await page.getByTestId('workflow-create-name').fill(name);
    await page.getByTestId('workflow-create-submit').click();

    await expect(page.getByTestId('workflow-detail-surface')).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(new RegExp(`/o/${orgId}/workflows/[0-9a-f-]+$`));
    await expect(page.getByTestId('workflow-graph-canvas')).toBeVisible();
    await expect(page.getByTestId('workflow-node-start')).toBeVisible();
    await expect(page.getByTestId('workflow-node-end')).toBeVisible();

    await page.getByTestId('workflow-node-start').click();
    await expect(page.getByTestId('workflow-node-inspector')).toBeVisible();
    await page.getByTestId('wf-node-label').fill('Start here');
    await expect(page.getByTestId('workflow-node-start')).toContainText('Start here');
    await expect(page.getByTestId('workflow-save-draft')).toBeEnabled();
    await page.getByTestId('workflow-save-draft').click();
    await expect(page.getByTestId('workflow-publish')).toBeVisible({ timeout: 15_000 });

    await page.getByTestId('workflow-publish').click();
    await expect(page.getByTestId('workflow-publish-dialog')).toBeVisible();
    await page.getByTestId('workflow-publish-note').fill('E2E published version');
    await page.getByTestId('workflow-publish-confirm').click();
    await expect(page.getByTestId('workflow-publish-dialog')).toBeHidden();
    await expect(page.getByTestId('workflow-save-draft')).toBeDisabled({ timeout: 15_000 });

    await page.getByTestId('workflow-tab-settings').click();
    const version = page.getByTestId('workflow-version-1');
    await expect(version).toBeVisible({ timeout: 15_000 });
    await expect(version).toContainText('published');

    if (await runApiAvailable(api, e2eState)) {
      await page.getByTestId('workflow-tab-runs').click();
      await expect(page.getByTestId('workflow-runs-tab-list')).toBeVisible();
      await expect(page.getByTestId('workflow-runs-virtual-list')).toBeVisible({ timeout: 15_000 });
    }

    // The palette is available for graph edits.
    await page.getByTestId('workflow-tab-graph').click();
    await page.getByTestId('workflow-palette-note').click();
    await expect(page.getByTestId('workflow-node-note')).toBeAttached();
  });

  test('drills into a foreach body, edits, saves the draft and publishes', async ({
    authedPage: page,
    api,
    e2eState,
  }) => {
    const orgId = e2eState.orgId;
    const workflowId = await createWorkflow(
      api,
      e2eState,
      `Editor drill ${Date.now()}`,
      containerSpec('Editor drill'),
      false,
    );
    await page.goto(workflowUrl(orgId, workflowId));
    await expect(page.getByTestId('workflow-detail-surface')).toBeVisible({ timeout: 15_000 });
    const eachNode = page.getByTestId('workflow-node-each');
    await expect(eachNode).toBeVisible();
    await eachNode.dblclick();
    await expect(page.getByTestId('workflow-graph-breadcrumbs')).toContainText('Audit files');
    await expect(page.getByTestId('workflow-node-inner-note')).toBeVisible();
    await page.getByTestId('workflow-breadcrumb-0').click();
    await expect(page.getByTestId('workflow-node-each')).toBeVisible();

    await page.getByTestId('workflow-node-each').click();
    await expect(page.getByTestId('workflow-node-inspector')).toBeVisible();
    await page.getByTestId('wf-node-label').fill('Audit changed');
    await expect(page.getByTestId('workflow-node-each')).toContainText('Audit changed');
    await expect(page.getByTestId('workflow-save-draft')).toBeEnabled();
    await page.getByTestId('workflow-save-draft').click();
    await expect(page.getByTestId('workflow-publish')).toBeVisible({ timeout: 15_000 });

    await page.getByTestId('workflow-publish').click();
    await expect(page.getByTestId('workflow-publish-dialog')).toBeVisible();
    await page.getByTestId('workflow-publish-confirm').click();
    await expect(page.getByTestId('workflow-publish-dialog')).toBeHidden();
    await page.getByTestId('workflow-tab-settings').click();
    await expect(page.getByTestId('workflow-version-1')).toContainText('published', {
      timeout: 15_000,
    });
  });

  test('opens the JSON editor for the workflow spec', async ({ authedPage: page, api, e2eState }) => {
    const orgId = e2eState.orgId;
    const workflowId = await createWorkflow(
      api,
      e2eState,
      `Editor JSON ${Date.now()}`,
      simpleSpec('Editor JSON'),
    );
    await page.goto(workflowUrl(orgId, workflowId));
    await expect(page.getByTestId('workflow-detail-surface')).toBeVisible();
    await page.getByTestId('workflow-mode-json').click();
    await expect(page.getByTestId('workflow-json-tab')).toBeVisible();
    await page.getByTestId('workflow-mode-canvas').click();
    await expect(page.getByTestId('workflow-graph-canvas')).toBeVisible();
  });
});

test.describe('Workflow run launch from the editor', () => {
  test('fills arguments and starts a run that opens the live run page', async ({
    authedPage: page,
    api,
    e2eState,
  }) => {
    test.skip(!(await runApiAvailable(api, e2eState)), 'Requires the SR-RUN workflow-runs API');
    const orgId = e2eState.orgId;
    const workflowId = await createWorkflow(
      api,
      e2eState,
      `Run args ${Date.now()}`,
      simpleSpec('Run args', true),
    );
    await page.goto(workflowUrl(orgId, workflowId));
    await expect(page.getByTestId('workflow-detail-surface')).toBeVisible();
    await page.getByTestId('workflow-run').click();
    await expect(page.getByTestId('workflow-run-dialog')).toBeVisible();
    await page.getByTestId('workflow-run-arguments-field-name').fill('E2E');
    await page.getByTestId('workflow-run-confirm').click();
    await page.getByTestId('workflow-run-arguments-submit').click();

    await expect(page).toHaveURL(new RegExp(`/o/${orgId}/workflows/${workflowId}/runs/[0-9a-f-]+$`), {
      timeout: 15_000,
    });
    await expect(page.getByTestId('workflow-run-page')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('workflow-run-header')).toBeVisible();
    await expect(page.getByTestId('workflow-run-status')).toHaveAttribute('data-status', /./);
    await page.getByTestId('page-header-menu').click();
    await page.getByTestId('run-open-workflow').click();
    await expect(page.getByTestId('workflow-detail-surface')).toBeVisible();
  });
});

test.describe('Workflow human task in inbox', () => {
  test('renders WorkflowHumanForm in the inbox detail and submits a response', async ({
    authedPage: page,
    e2eState,
  }) => {
    const orgId = e2eState.orgId;
    const taskId = '22222222-2222-4222-8222-222222222222';
    const runId = '33333333-3333-4333-8333-333333333333';
    const workflowId = '11111111-1111-4111-8111-111111111111';
    const now = new Date().toISOString();
    let answered = false;
    const pendingTask = {
      id: taskId,
      orgId,
      runId,
      stepId: 'step-1',
      kind: 'approval',
      payload: { title: 'Approve deploy', prompt: 'Ship it?', allowAttachments: false },
      status: 'pending',
      createdAt: now,
    };
    const answeredTask = {
      ...pendingTask,
      status: 'answered',
      response: { kind: 'approval', decision: 'approved' },
      answeredAt: now,
    };
    const item = {
      id: 'notification:1',
      kind: 'workflow',
      title: 'Approve deploy',
      text: 'Workflow is waiting for your approval.',
      fields: [
        { label: 'Workflow', value: workflowId },
        { label: 'Human task', value: taskId },
      ],
      sourceKind: 'workflow_run',
      sourceId: runId,
      actorId: null,
      readAt: null,
      deliveredAt: null,
      createdAt: now,
      readOnly: false,
    };
    await page.route(`**/api/orgs/${orgId}/inbox**`, async (route) => {
      if (route.request().method() !== 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [item], unread: 1, notificationUnread: 1, nextCursor: null }),
      });
    });
    await page.route(`**/api/orgs/${orgId}/workflow-human-tasks**`, async (route) => {
      const request = route.request();
      if (
        request.method() === 'POST' &&
        request.url().includes(`/workflow-human-tasks/${taskId}/respond`)
      ) {
        answered = true;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ task: answeredTask }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [answered ? answeredTask : pendingTask] }),
      });
    });
    await page.goto(`/o/${orgId}/`);
    const row = page.getByTestId('inbox-item-notification:1');
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.click();
    const dialog = page.getByTestId('inbox-event-dialog');
    await expect(dialog).toBeVisible();
    const form = dialog.getByTestId('inbox-workflow-human-form');
    await expect(form).toBeVisible();
    await form.getByTestId('inbox-workflow-human-form-approve').click();
    await expect(dialog.getByTestId('inbox-workflow-human-form-responded')).toBeVisible();
  });
});

import { expect, test } from '../harness/fixtures.ts';
import {
  createPublishedWorkflowViaApi,
  createWorkflowViaApi,
  detectRuntimeWired,
  humanApprovalSpec,
  simpleSpec,
  waitForRunViaApi,
  workflowUrl,
} from './acceptance-helpers.ts';

function inputSchemaText(): string {
  return JSON.stringify(
    {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
      additionalProperties: false,
    },
    null,
    2,
  );
}

test.describe('Workflow acceptance S1/S7/S11 (UI)', () => {
  test('S7: creates, saves input schema, publishes, opens arguments form and starts a run', async ({
    authedPage: page,
    api,
    e2eState,
  }) => {
    const orgId = e2eState.orgId;
    const name = `Acceptance S7 ${Date.now()}`;
    await page.goto(`/o/${orgId}/workflows`);
    await expect(page.getByTestId('workflows-library')).toBeVisible();
    await page.getByTestId('workflows-create').click();
    await expect(page.getByTestId('workflow-create-dialog')).toBeVisible();
    await page.getByTestId('workflow-create-name').fill(name);
    await page.getByTestId('workflow-create-submit').click();

    await expect(page.getByTestId('workflow-detail-surface')).toBeVisible({ timeout: 15_000 });
    const workflowId = /\/workflows\/([0-9a-f-]+)/.exec(page.url())?.[1] ?? '';
    expect(workflowId.length).toBeGreaterThan(0);

    // Define typed arguments in Settings, save draft and publish v1.
    await page.getByTestId('workflow-tab-settings').click();
    const inputs = page.getByTestId('wf-settings-inputs');
    await expect(inputs).toBeVisible();
    await inputs.fill(inputSchemaText());
    await expect(page.getByTestId('workflow-save-draft')).toBeEnabled();
    await page.getByTestId('workflow-save-draft').click();
    await expect(page.getByTestId('workflow-save-draft')).toBeDisabled({ timeout: 15_000 });

    await page.getByTestId('workflow-publish').click();
    await expect(page.getByTestId('workflow-publish-dialog')).toBeVisible();
    await page.getByTestId('workflow-publish-note').fill('Acceptance publish v1');
    await page.getByTestId('workflow-publish-confirm').click();
    await expect(page.getByTestId('workflow-publish-dialog')).toBeHidden();
    await expect(page.getByTestId('workflow-version-1')).toContainText('published', {
      timeout: 15_000,
    });

    // Run dialog builds the form from inputSchema and shows preflight preview.
    await page.getByTestId('workflow-run').click();
    await expect(page.getByTestId('workflow-run-dialog')).toBeVisible();
    await expect(page.getByTestId('workflow-run-arguments')).toBeVisible();
    const nameField = page.getByTestId('workflow-run-arguments-field-name');
    await expect(nameField).toBeVisible();
    await expect(page.getByTestId('workflow-preflight')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('workflow-preflight')).toContainText('Agent calls');

    // Local argument validation blocks submit until required fields are filled.
    await page.getByTestId('workflow-run-arguments-submit').click();
    await expect(nameField).toHaveAttribute('aria-invalid', 'true');
    await nameField.fill('Acceptance run');
    await expect(nameField).not.toHaveAttribute('aria-invalid', 'true');

    await page.getByText('I confirm this run').click();
    const wired = await detectRuntimeWired(api, e2eState);
    await page.getByTestId('workflow-run-arguments-submit').click();

    if (wired) {
      await expect(page).toHaveURL(new RegExp(`/o/${orgId}/workflows/${workflowId}/runs/[0-9a-f-]+$`), {
        timeout: 15_000,
      });
      await expect(page.getByTestId('workflow-run-page')).toBeVisible();
      await expect(page.getByTestId('workflow-run-header')).toBeVisible();
      await expect(page.getByTestId('workflow-run-status')).toHaveAttribute('data-status', /.+/);
      await expect(page.getByTestId('run-inspector')).toBeVisible();
    } else {
      // Runtime adapters are still pending in this integration snapshot; the dialog must
      // surface a clear error instead of silently doing nothing.
      await expect(page.getByTestId('workflow-run-error')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('workflow-run-dialog')).toBeVisible();
    }
  });

  test('validation errors block publish and are shown on the graph issues panel', async ({
    authedPage: page,
    api,
    e2eState,
  }) => {
    const orgId = e2eState.orgId;
    const definition = await createWorkflowViaApi(api, e2eState, {
      name: `Validation acceptance ${Date.now()}`,
      spec: simpleSpec('Validation acceptance'),
    });
    await page.goto(workflowUrl(orgId, definition.id));
    await expect(page.getByTestId('workflow-detail-surface')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('workflow-graph-canvas')).toBeVisible();

    // Adding an unconnected node makes the graph invalid (unreachable node).
    await page.getByTestId('workflow-palette-note').click();
    await expect(page.getByTestId('workflow-node-note')).toBeAttached();
    const closeInspector = page.getByRole('button', { name: 'Close inspector' });
    if ((await closeInspector.count()) > 0) {
      await closeInspector.click();
    }
    const overview = page.getByTestId('workflow-graph-overview');
    await expect(overview).toBeVisible();
    await expect(overview).toContainText(/Validation \([1-9]/);
    await expect(overview).toContainText(/not reachable|unreachable/i);

    await page.getByTestId('workflow-publish').click();
    await expect(page.getByText('Fix validation errors before publishing')).toBeVisible();
    await expect(page.getByTestId('workflow-publish-dialog')).toBeHidden();
  });

  test('S1/S11: S1 template graph renders with drill-in and appears in the Workflows sidebar', async ({
    authedPage: page,
    api,
    e2eState,
  }) => {
    const orgId = e2eState.orgId;
    const slug = `s1-acceptance-${Date.now()}`;
    const instantiated = await api.request<{ definition: { id: string } }>(
      `/orgs/${orgId}/workflows/templates/bundled:audit-and-verify/instantiate`,
      {
        method: 'POST',
        orgId,
        body: { name: `S1 acceptance ${Date.now()}`, slug },
      },
    );
    const workflowId = instantiated.definition.id;
    await page.goto(workflowUrl(orgId, workflowId));
    await expect(page.getByTestId('workflow-detail-surface')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('workflow-node-discover')).toBeVisible();
    await expect(page.getByTestId('workflow-node-fan')).toBeVisible();

    // Drill into the foreach verification container and back via breadcrumbs.
    await page.getByTestId('workflow-node-fan').dblclick();
    await expect(page.getByTestId('workflow-graph-breadcrumbs')).toContainText(
      'Verify each candidate',
    );
    await expect(page.getByTestId('workflow-node-scan')).toBeVisible();
    await page.getByTestId('workflow-breadcrumb-0').click();
    await expect(page.getByTestId('workflow-node-fan')).toBeVisible();

    // Run dialog previews the S1 plan from the template definition.
    await page.getByTestId('workflow-run').click();
    await expect(page.getByTestId('workflow-run-dialog')).toBeVisible();
    await expect(page.getByTestId('workflow-preflight')).toBeVisible({ timeout: 15_000 });
    const dialog = page.getByTestId('workflow-run-dialog');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    // Sidebar Workflows section lists the definition and opens the library.
    await page.goto(`/o/${orgId}/workflows`);
    await expect(page.getByTestId('workflows-library')).toBeVisible();
    await expect(page.getByTestId('workflows-section')).toBeVisible();
    await expect(page.getByTestId(`workflow-row-${workflowId}`)).toBeVisible({ timeout: 15_000 });
  });

  test('hidden workflow threads are not visible in the UI sidebar or screens', async ({
    authedPage: page,
    api,
    e2eState,
  }) => {
    const orgId = e2eState.orgId;
    const hiddenTitle = `Hidden workflow thread ${Date.now()}`;
    const hidden = await api.request<{ id: string }>(`/orgs/${orgId}/threads`, {
      method: 'POST',
      orgId,
      body: { kind: 'workflow', title: hiddenTitle },
    });
    expect(hidden.id.length).toBeGreaterThan(0);

    await page.goto(`/o/${orgId}/workflows`);
    await expect(page.getByTestId('workflows-library')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('project-sidebar')).toBeVisible();
    await expect(page.getByTestId('workflows-section')).toBeVisible();
    await page.waitForTimeout(500);
    expect(await page.locator('body').innerText()).not.toContain(hiddenTitle);
    await expect(page.locator('body')).not.toContainText(hiddenTitle);
  });

  test('human task appears in the inbox and can be answered there', async ({
    authedPage: page,
    api,
    e2eState,
  }) => {
    const wired = await detectRuntimeWired(api, e2eState);
    test.skip(
      !wired,
      'Pending SR-DEF/SR-RUN wiring: workflow definition reader placeholder returns "not wired"',
    );
    const orgId = e2eState.orgId;
    const { definition } = await createPublishedWorkflowViaApi(api, e2eState, {
      name: `Human inbox ${Date.now()}`,
      spec: humanApprovalSpec(`Human inbox ${Date.now()}`),
    });
    const started = await api.request<{ run: { id: string } }>(
      `/orgs/${orgId}/workflow-runs`,
      {
        method: 'POST',
        orgId,
        body: { workflowId: definition.id, inputs: {}, origin: 'ui' },
      },
    );
    await waitForRunViaApi(api, e2eState, started.run.id, ['waiting']);

    await page.goto(`/o/${orgId}/workflows`);
    await expect(page.getByTestId('project-sidebar')).toBeVisible();
    await expect(page.getByTestId('inbox-section')).toBeVisible();
    const workflowGroup = page.getByTestId('inbox-group-workflow');
    await expect(workflowGroup).toBeVisible({ timeout: 15_000 });
    const item = workflowGroup.locator('[data-testid^="inbox-item-"]').first();
    await expect(item).toBeVisible();
    await item.click();

    await expect(page.getByTestId('inbox-detail')).toBeVisible();
    const form = page.getByTestId('inbox-workflow-human-form');
    await expect(form).toBeVisible({ timeout: 15_000 });
    const approve = form.locator('[data-testid$="-approve"]');
    await approve.click();
    await expect(form.locator('[data-testid$="-responded"]')).toBeVisible({ timeout: 15_000 });
  });
});

import { expect, test } from '@playwright/test';

/**
 * Live run page E2E. The DB harness and UI-ED route wiring land after this
 * branch; these specs target the final route
 * `/o/:orgId/workflows/:workflowId/runs/:runId` and the stable testids exported
 * by `features/workflows/runs/index.ts`.
 *
 * Required fixture env (set by the future workflow E2E harness after seeding):
 * - HARNESYS_E2E_ORG_ID, HARNESYS_E2E_WORKFLOW_ID, HARNESYS_E2E_RUN_ID
 * Optional:
 * - HARNESYS_E2E_FOREACH_RUN_ID (run with a foreach container to drill into)
 * - HARNESYS_E2E_DONE_STATUS (expected terminal status for live polling checks)
 */
const orgId = process.env.HARNESYS_E2E_ORG_ID ?? '';
const workflowId = process.env.HARNESYS_E2E_WORKFLOW_ID ?? '';
const runId = process.env.HARNESYS_E2E_RUN_ID ?? '';
const foreachRunId = process.env.HARNESYS_E2E_FOREACH_RUN_ID ?? '';
const doneStatus = process.env.HARNESYS_E2E_DONE_STATUS ?? '';
const hasBaseFixture = Boolean(orgId && workflowId && runId);

function runUrl(id: string): string {
  return `/o/${encodeURIComponent(orgId)}/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(id)}`;
}

test.describe('Workflow live run graph', () => {
  test.beforeEach(() => {
    test.skip(!hasBaseFixture, 'Requires the workflow E2E harness fixture (see handoff)');
  });

  test('renders the run, live connection, graph and inspector', async ({ page }) => {
    await page.goto(runUrl(runId));
    await expect(page.getByTestId('workflow-run-page')).toBeVisible();
    await expect(page.getByTestId('workflow-run-header')).toBeVisible();
    await expect(page.getByTestId('workflow-run-status')).toHaveAttribute('data-status', /./);
    await expect(page.getByTestId('run-connection-state')).toHaveAttribute('data-state', 'open');
    await expect(page.getByTestId('run-controls-bar')).toBeVisible();
    await expect(page.getByTestId('run-graph-keyboard')).toBeVisible();
    await page.getByTestId('toggle-inspector').click();
    await expect(page.getByTestId('run-inspector')).toBeVisible();
    await expect(page.getByTestId('run-inspector-empty')).toBeVisible();

    const firstNode = page.locator('[data-testid^="workflow-node-"]').first();
    await expect(firstNode).toBeVisible();
    await firstNode.click();
    await expect(page.getByTestId('run-inspector-overview')).toBeVisible();
    await expect(page.getByTestId('run-inspector-definition')).toBeVisible();
    await expect(page.getByTestId('run-inspector-input')).toBeVisible();

    if (doneStatus.length > 0) {
      await expect(page.getByTestId('workflow-run-status')).toHaveAttribute(
        'data-status',
        doneStatus,
        { timeout: 30_000 },
      );
    }
  });

  test('keyboard navigation selects nodes and toggles inspector actions', async ({ page }) => {
    await page.goto(runUrl(runId));
    const keyboard = page.getByTestId('run-graph-keyboard');
    await expect(keyboard).toBeVisible();
    await page.getByTestId('toggle-inspector').click();
    await keyboard.focus();
    await keyboard.press('ArrowDown');
    await expect(keyboard).toHaveAttribute('data-focused-node', /../);
    await expect(page.getByTestId('run-inspector-overview')).toBeVisible();
    await keyboard.press('Escape');
  });

  test('drills into foreach containers with a virtualized item list', async ({ page }) => {
    test.skip(!foreachRunId, 'Requires HARNESYS_E2E_FOREACH_RUN_ID');
    await page.goto(runUrl(foreachRunId));
    const containerNode = page.locator('[data-testid^="workflow-node-foreach:"]').first();
    await expect(containerNode).toBeVisible();
    await page.getByTestId('toggle-inspector').click();
    await containerNode.dblclick();
    await expect(page.getByTestId('run-breadcrumbs')).toBeVisible();
    await expect(page.getByTestId('run-foreach-items-panel')).toBeVisible();
    await expect(page.getByTestId('run-foreach-items')).toBeVisible();
    const search = page.getByTestId('run-foreach-search');
    await search.fill('0');
    await expect(search).toHaveValue('0');
    const firstItem = page.locator('[data-testid^="run-foreach-item-"]').first();
    if (await firstItem.count()) {
      await firstItem.click();
      await expect(page.getByTestId('run-inspector')).toBeVisible();
    }
    await page.getByTestId('run-breadcrumb-0').click();
    await expect(page.getByTestId('run-graph-keyboard')).toBeVisible();
  });

  test('opens the retry-with-input dialog and validates JSON locally', async ({ page }) => {
    await page.goto(runUrl(runId));
    const failedNode = page.locator('[data-testid^="workflow-node-"][data-status="failed"]').first();
    test.skip((await failedNode.count()) === 0, 'Requires a run with a failed step');
    await failedNode.click();
    const retryInput = page.getByTestId('run-step-retry-input');
    await expect(retryInput).toBeEnabled();
    await retryInput.click();
    await expect(page.getByTestId('run-retry-input-dialog')).toBeVisible();
    const editor = page.getByTestId('run-retry-input-editor');
    await editor.fill('{not json');
    await page.getByTestId('run-retry-input-submit').click();
    await expect(page.getByTestId('run-retry-input-error')).toBeVisible();
    await page.getByTestId('run-retry-input-cancel').click();
    await expect(page.getByTestId('run-retry-input-dialog')).toBeHidden();
  });

  test('shows a forbidden state when the run API answers 403', async ({ page }) => {
    await page.route(`**/api/orgs/${orgId}/workflow-runs/${runId}`, async (route) => {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Forbidden' }),
      });
    });
    await page.route(`**/api/orgs/${orgId}/workflow-runs/${runId}/events*`, async (route) => {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Forbidden' }),
      });
    });
    await page.goto(runUrl(runId));
    await expect(page.getByTestId('workflow-run-forbidden')).toBeVisible();
  });
});

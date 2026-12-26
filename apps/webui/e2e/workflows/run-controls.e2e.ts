import { expect, test } from '@playwright/test';

/**
 * Manual control, human input and amendment E2E for the live run page.
 * Targets the integrated route `/o/:orgId/workflows/:workflowId/runs/:runId`;
 * requires the DB Playwright harness and UI-ED route wiring.
 *
 * Fixture env:
 * - HARNESYS_E2E_ORG_ID, HARNESYS_E2E_WORKFLOW_ID
 * - HARNESYS_E2E_RUNNING_RUN_ID (running run for pause/stop controls)
 * - HARNESYS_E2E_HUMAN_RUN_ID (run paused on a pending human task)
 * - HARNESYS_E2E_AMEND_RUN_ID (run with at least one locked started/completed
 *   step and at least one unstarted node)
 * - HARNESYS_E2E_ALLOW_STOP=1 to allow destructive stop confirmation
 * - HARNESYS_E2E_ALLOW_PUBLISH=1 to allow saving an amendment as a draft version
 *   ("Save as version" -> saveAmendmentAsVersion)
 */
const orgId = process.env.HARNESYS_E2E_ORG_ID ?? '';
const workflowId = process.env.HARNESYS_E2E_WORKFLOW_ID ?? '';
const runningRunId = process.env.HARNESYS_E2E_RUNNING_RUN_ID ?? '';
const humanRunId = process.env.HARNESYS_E2E_HUMAN_RUN_ID ?? '';
const amendRunId = process.env.HARNESYS_E2E_AMEND_RUN_ID ?? '';
const allowStop = process.env.HARNESYS_E2E_ALLOW_STOP === '1';
const allowPublish = process.env.HARNESYS_E2E_ALLOW_PUBLISH === '1';

function runUrl(id: string): string {
  return `/o/${encodeURIComponent(orgId)}/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(id)}`;
}


async function openRunMenu(page: import('@playwright/test').Page): Promise<void> {
  await page.getByTestId('page-header-menu').click();
}

test.describe('Workflow run controls', () => {
  test.beforeEach(() => {
    test.skip(!orgId || !workflowId || !runningRunId, 'Requires HARNESYS_E2E_RUNNING_RUN_ID');
  });

  test('opens the destructive stop confirmation and can cancel it', async ({ page }) => {
    await page.goto(runUrl(runningRunId));
    await openRunMenu(page);
    const stop = page.getByTestId('run-control-stop');
    await expect(stop).toBeEnabled();
    await stop.click();
    await expect(page.getByTestId('run-confirm-dialog')).toBeVisible();
    await page.getByTestId('run-confirm-cancel').click();
    await expect(page.getByTestId('run-confirm-dialog')).toBeHidden();
    await expect(page.getByTestId('run-control-stop')).toBeEnabled();
  });

  test('pauses and resumes a running run', async ({ page }) => {
    await page.goto(runUrl(runningRunId));
    await openRunMenu(page);
    const pause = page.getByTestId('run-control-pause');
    await expect(pause).toBeEnabled();
    await pause.click();
    await expect(page.getByTestId('workflow-run-status')).toHaveAttribute('data-status', 'paused');
    await openRunMenu(page);
    const resume = page.getByTestId('run-control-resume');
    await expect(resume).toBeEnabled();
    await resume.click();
    await expect(page.getByTestId('workflow-run-status')).toHaveAttribute('data-status', /running|waiting/);
  });

  test('stops a running run after confirmation when enabled', async ({ page }) => {
    test.skip(!allowStop, 'Requires HARNESYS_E2E_ALLOW_STOP=1');
    await page.goto(runUrl(runningRunId));
    await openRunMenu(page);
    await page.getByTestId('run-control-stop').click();
    await expect(page.getByTestId('run-confirm-dialog')).toBeVisible();
    await page.getByTestId('run-confirm-submit').click();
    await expect(page.getByTestId('workflow-run-status')).toHaveAttribute('data-status', 'cancelled');
  });
});

test.describe('Workflow human forms in runs', () => {
  test.beforeEach(() => {
    test.skip(!orgId || !workflowId || !humanRunId, 'Requires HARNESYS_E2E_HUMAN_RUN_ID');
  });

  test('answers a pending human task from the run page', async ({ page }) => {
    await page.goto(runUrl(humanRunId));
    const tasks = page.getByTestId('run-human-tasks');
    await expect(tasks).toBeVisible();
    const form = tasks.locator('[data-testid^="run-human-form-"]').first();
    await expect(form).toBeVisible();
    const approve = form.locator('[data-testid$="-approve"]');
    const submit = form.locator('[data-testid$="-submit"]');
    if (await approve.count()) {
      await approve.click();
    } else if (await submit.count()) {
      await submit.click();
    }
    await expect(tasks.locator('[data-testid$="-responded"]').first()).toBeVisible();
  });
});

test.describe('Workflow amendments', () => {
  test.beforeEach(() => {
    test.skip(!orgId || !workflowId || !amendRunId, 'Requires HARNESYS_E2E_AMEND_RUN_ID');
  });

  test('shows locked nodes, validates edit JSON and saves an amendment', async ({ page }) => {
    await page.goto(runUrl(amendRunId));
    await openRunMenu(page);
    await page.getByTestId('run-control-amend').click();
    const dialog = page.getByTestId('run-amendment-dialog');
    await expect(dialog).toBeVisible();

    const lockedNode = dialog.locator('[data-testid="run-amendment-node"][data-locked="true"]').first();
    test.skip((await lockedNode.count()) === 0, 'Requires an amendment run with a locked step');
    await lockedNode.click();
    await expect(dialog.getByTestId('run-amendment-node-editor')).toBeDisabled();
    await expect(lockedNode.getByTestId('run-amendment-node-lock')).toBeVisible();

    const unlocked = dialog.locator('[data-testid="run-amendment-node"][data-locked="false"]').first();
    await expect(unlocked).toBeVisible();
    await unlocked.click();
    const editor = dialog.getByTestId('run-amendment-node-editor');
    await expect(editor).toBeEnabled();
    const current = JSON.parse(await editor.inputValue()) as Record<string, unknown>;
    const next = { ...current, label: `E2E amended ${Date.now()}` };
    await editor.fill(JSON.stringify(next, null, 2));
    await expect(dialog.getByTestId('run-amendment-node-error')).toHaveCount(0);
    await expect(dialog.getByTestId('run-amendment-save')).toBeEnabled();
    await dialog.getByTestId('run-amendment-save').click();
    await expect(dialog).toBeHidden();
  });

  test('rejects invalid JSON in the amendment editor', async ({ page }) => {
    await page.goto(runUrl(amendRunId));
    await openRunMenu(page);
    await page.getByTestId('run-control-amend').click();
    const dialog = page.getByTestId('run-amendment-dialog');
    const unlocked = dialog.locator('[data-testid="run-amendment-node"][data-locked="false"]').first();
    test.skip((await unlocked.count()) === 0, 'Requires an unlocked node in the amendment fixture');
    await unlocked.click();
    await dialog.getByTestId('run-amendment-node-editor').fill('{ broken');
    await expect(dialog.getByTestId('run-amendment-node-error')).toBeVisible();
    await expect(dialog.getByTestId('run-amendment-save')).toBeDisabled();
    await dialog.getByTestId('run-amendment-cancel').click();
  });

  test('publishes the draft as a new version when enabled', async ({ page }) => {
    test.skip(!allowPublish, 'Requires HARNESYS_E2E_ALLOW_PUBLISH=1');
    await page.goto(runUrl(amendRunId));
    await openRunMenu(page);
    await page.getByTestId('run-control-amend').click();
    const dialog = page.getByTestId('run-amendment-dialog');
    const unlocked = dialog.locator('[data-testid="run-amendment-node"][data-locked="false"]').first();
    await unlocked.click();
    const editor = dialog.getByTestId('run-amendment-node-editor');
    const current = JSON.parse(await editor.inputValue()) as Record<string, unknown>;
    await editor.fill(JSON.stringify({ ...current, label: `E2E version ${Date.now()}` }, null, 2));
    await dialog.getByTestId('run-save-version-note').fill('E2E amendment as version');
    await dialog.getByTestId('run-save-version').click();
    await expect(dialog).toBeVisible();
  });
});

import type {
  WorkflowWorkspaceRef,
  WorkflowWorktreePolicy,
  WorkflowWorktreeResult,
} from '@harnesys/contracts';
import { sha256Hex } from 'harnesys';
import type { SourceRecord } from '../../../domain/source/source-registry.port.ts';
import { boundHostId } from '../../../domain/source/ui-visibility.policy.ts';
import { hasGitVcs } from '../../../domain/source/vcs-capability.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import {
  issueIdOfWorkflowRun,
  type WorkflowItemWorktreeOutcome,
} from '../../../domain/workflow/run/workflow-workspace.port.ts';
import type { WorkflowWorkspaceDeps } from './workflow-workspace.deps.ts';
import { errorMessage, plainRecord } from './workflow-workspace.util.ts';

interface ItemWorktreeInput {
  orgId: string;
  run: WorkflowRunRecord;
  itemPathKey: string;
  itemKey: string;
  itemIndex?: number;
  workspace: WorkflowWorkspaceRef;
  issueId?: string;
  item?: unknown;
  policy?: WorkflowWorktreePolicy;
}

type ItemSourceResolution =
  | { ok: true; sourceId: string; hostId: string }
  | { ok: false; outcome: WorkflowItemWorktreeOutcome };

export async function ensureWorkflowItemWorktree(
  deps: WorkflowWorkspaceDeps,
  input: ItemWorktreeInput,
): Promise<WorkflowItemWorktreeOutcome> {
  const issueId = input.issueId ?? issueIdOfWorkflowRun(input.run);
  const issue =
    issueId === undefined ? undefined : await deps.issues.findById(input.orgId, issueId);
  const itemObject = plainRecord(input.item);
  const resolved = await resolveItemSource(deps, input.orgId, issue?.sourceId, itemObject);
  if (!resolved.ok) {
    return resolved.outcome;
  }
  const from = itemBranchOf(itemObject) ?? issue?.branch ?? undefined;
  return await createItemWorktree(deps, input, resolved, from, issueId);
}

async function resolveItemSource(
  deps: WorkflowWorkspaceDeps,
  orgId: string,
  issueSourceId: string | null | undefined,
  itemObject: Record<string, unknown> | undefined,
): Promise<ItemSourceResolution> {
  const itemSourceId = typeof itemObject?.sourceId === 'string' ? itemObject.sourceId : undefined;
  const sourceId =
    itemSourceId ?? issueSourceId ?? (await deps.sources.findDefaultSource(orgId))?.id;
  if (sourceId === undefined) {
    return {
      ok: false,
      outcome: {
        ok: false,
        message: 'worktree-per-item requires an issue source or an organization default git source',
        details: { code: 'workspace_unavailable' },
      },
    };
  }
  const source = await deps.sources.findById(orgId, sourceId);
  if (source === null) {
    return {
      ok: false,
      outcome: {
        ok: false,
        message: `worktree-per-item source not found: ${sourceId}`,
        details: { code: 'workspace_unavailable', sourceId },
      },
    };
  }
  if (!hasGitVcs(source)) {
    return {
      ok: false,
      outcome: {
        ok: false,
        message: `worktree-per-item requires a git source: ${sourceId}`,
        details: { code: 'workspace_unavailable', sourceId },
      },
    };
  }
  const hostId = boundHostId(source.distribution) ?? (await readySourceHost(deps, orgId, source));
  if (hostId === undefined) {
    return {
      ok: false,
      outcome: {
        ok: false,
        message: `no ready host for source ${sourceId} (prepare the source first)`,
        details: { code: 'workspace_unavailable', sourceId },
      },
    };
  }
  return { ok: true, sourceId, hostId };
}

function itemBranchOf(itemObject: Record<string, unknown> | undefined): string | undefined {
  if (typeof itemObject?.baseBranch === 'string') {
    return itemObject.baseBranch;
  }
  if (typeof itemObject?.branch === 'string') {
    return itemObject.branch;
  }
  return undefined;
}

async function createItemWorktree(
  deps: WorkflowWorkspaceDeps,
  input: ItemWorktreeInput,
  source: { sourceId: string; hostId: string },
  from: string | undefined,
  issueId: string | undefined,
): Promise<WorkflowItemWorktreeOutcome> {
  const operationId = worktreeOperationId(input.run.id, input.itemPathKey);
  const branch = itemBranchName(input.run.id, input.itemPathKey, input.itemKey);
  try {
    const worktree = await deps.createWorktree.execute({
      orgId: input.orgId,
      sourceId: source.sourceId,
      hostId: source.hostId,
      operationId,
      branch,
      createBranch: true,
      ...(from === undefined ? {} : { from }),
      issueId: issueId ?? null,
    });
    if (worktree.state === 'ready') {
      return {
        ok: true,
        result: {
          sourceId: source.sourceId,
          worktreeId: worktree.id,
          branch: worktree.branch,
          path: worktree.path,
          policy: input.policy ?? 'keep',
        },
      };
    }
    if (worktree.state === 'creating') {
      return {
        ok: false,
        pending: true,
        message: `workflow item worktree ${worktree.id} is still being created`,
        details: { worktreeId: worktree.id, hostId: source.hostId },
      };
    }
    return {
      ok: false,
      message: `workflow item worktree ${worktree.id} is ${worktree.state}`,
      details: { code: 'workspace_unavailable', worktreeId: worktree.id },
    };
  } catch (error) {
    return {
      ok: false,
      message: `failed to create workflow item worktree: ${errorMessage(error)}`,
      details: { code: 'workspace_unavailable', sourceId: source.sourceId, hostId: source.hostId },
    };
  }
}

export async function findWorkflowItemWorktree(
  deps: WorkflowWorkspaceDeps,
  input: { orgId: string; runId: string; itemPathKey: string },
): Promise<WorkflowWorktreeResult | undefined> {
  const operationId = worktreeOperationId(input.runId, input.itemPathKey);
  const row = await deps.worktrees.findByOperationId(input.orgId, operationId);
  if (row === null || row.state !== 'ready') {
    return undefined;
  }
  return {
    sourceId: row.sourceId,
    worktreeId: row.id,
    branch: row.branch,
    path: row.path,
    policy: 'keep',
  };
}

export async function cleanupWorkflowItemWorktree(
  deps: WorkflowWorkspaceDeps,
  input: {
    orgId: string;
    result: WorkflowWorktreeResult;
    policy: WorkflowWorktreePolicy;
    success: boolean;
  },
): Promise<WorkflowWorktreeResult> {
  if (input.policy !== 'cleanup-on-success' || !input.success) {
    return input.result;
  }
  try {
    await deps.deleteWorktree.execute({
      orgId: input.orgId,
      sourceId: input.result.sourceId,
      worktreeId: input.result.worktreeId,
    });
    return { ...input.result, policy: input.policy };
  } catch (error) {
    return {
      ...input.result,
      policy: input.policy,
      warning: `worktree kept: ${errorMessage(error)}`,
    };
  }
}

async function readySourceHost(
  deps: WorkflowWorkspaceDeps,
  orgId: string,
  source: SourceRecord,
): Promise<string | undefined> {
  const localHostId = deps.machineConfig.get().id;
  const materials = await deps.materializations.listForSource(orgId, source.id);
  const ready = materials.filter(
    (record) => record.state === 'ready' && (record.localPath?.trim() ?? '').length > 0,
  );
  const local = ready.find((record) => record.hostId === localHostId);
  if (local !== undefined) {
    return local.hostId;
  }
  const first = ready[0];
  if (first !== undefined) {
    return first.hostId;
  }
  const projections = await deps.materializations.listProjectionsForSource(orgId, source.id);
  const readyProjections = projections.filter(
    (record) => record.state === 'ready' && (record.localPath?.trim() ?? '').length > 0,
  );
  const localProjection = readyProjections.find((record) => record.hostId === localHostId);
  return localProjection?.hostId ?? readyProjections[0]?.hostId;
}

function worktreeOperationId(runId: string, itemPathKey: string): string {
  return `workflow-worktree:${sha256Hex(`${runId}:${itemPathKey}`)}`;
}

function itemBranchName(runId: string, itemPathKey: string, itemKey: string): string {
  const step = itemPathKey.split('/').pop() ?? 'step';
  const shortRun = runId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12) || 'run';
  return `workflow/${shortRun}/${branchSegment(step, 'step')}/${branchSegment(itemKey, 'item')}`;
}

function branchSegment(value: string, fallback: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const safe = (cleaned.length > 0 ? cleaned : fallback).slice(0, 64);
  return safe.replace(/-+$/g, '') || fallback;
}

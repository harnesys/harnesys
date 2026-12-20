import { Injectable } from '@harnesys/brix';
import type {
  PublishedWorkflowVersion,
  ResolvePublishedWorkflowInput,
  WorkflowBoardStartInput,
  WorkflowBoardStartResult,
} from '../../domain/issue/workflow-board.port.ts';
import {
  WorkflowBoardStartPort,
  WorkflowBoardTransferImportPort,
  WorkflowDefinitionLookupPort,
} from '../../domain/issue/workflow-board.port.ts';
import type { BoardTransferWorkflowSnapshot, WorkflowRun } from '@harnesys/contracts';

/**
 * Fallback providers registered by IssueInfraModule until SR-DEF/SR-RUN adapters are wired
 * by INT (`infra/workflows/definitions/**` and `infra/workflows/runtime/**`).
 * Fails closed with actionable errors instead of silently starting nothing.
 */
@Injectable()
export class UnconfiguredWorkflowDefinitionLookupAdapter extends WorkflowDefinitionLookupPort {
  async resolvePublished(
    _input: ResolvePublishedWorkflowInput,
  ): Promise<PublishedWorkflowVersion | undefined> {
    return undefined;
  }

  override async workflowExists(_orgId: string, _workflowId: string): Promise<boolean> {
    return false;
  }
}

@Injectable()
export class UnconfiguredWorkflowBoardStartAdapter extends WorkflowBoardStartPort {
  async start(_input: WorkflowBoardStartInput): Promise<WorkflowBoardStartResult> {
    throw new Error(
      'workflow runtime is not configured: wire WorkflowBoardStartPort to SR-RUN start use-case',
    );
  }

  async getRun(_input: { orgId: string; runId: string }): Promise<WorkflowRun | null> {
    return null;
  }
}


@Injectable()
export class UnconfiguredWorkflowBoardTransferImportAdapter extends WorkflowBoardTransferImportPort {
  async importSnapshot(_input: {
    orgId: string;
    snapshot: BoardTransferWorkflowSnapshot;
    slug?: string;
    name?: string;
  }): Promise<{ workflowId: string; versionId: string; versionNumber: number }> {
    throw new Error(
      'workflow import is not configured: wire WorkflowBoardTransferImportPort to SR-DEF import use-case',
    );
  }
}

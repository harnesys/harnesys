import type {
  WorkflowIssueOperations,
  WorkflowJsonSchema,
  WorkflowSpec,
} from '@harnesys/contracts';
import type {
  WorkflowResolvedDefinition,
  WorkflowResolvedVersion,
} from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import {
  WorkflowDefinitionReaderPort,
  WorkflowVersionWriterPort,
} from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import { WorkflowRunValidationException } from '../../../domain/workflow/run/workflow-run.errors.ts';

function unavailable(what: string): never {
  throw new WorkflowRunValidationException(
    `${what} is not wired: connect the SR-DEF definitions/versions adapter after G2`,
  );
}

/** Placeholder definition reader replaced by the SR-DEF repository adapter after merge. */
export class UnavailableWorkflowDefinitionReader extends WorkflowDefinitionReaderPort {
  override async resolvePublishedVersion(
    _orgId: string,
    _workflowId: string,
    _versionId?: string,
  ): Promise<WorkflowResolvedVersion | undefined> {
    return unavailable('workflow definition reader');
  }

  override async resolveVersion(
    _orgId: string,
    _workflowId: string,
    _versionId: string,
  ): Promise<WorkflowResolvedVersion | undefined> {
    return unavailable('workflow definition reader');
  }

  override async findDefinition(
    _orgId: string,
    _workflowId: string,
  ): Promise<WorkflowResolvedDefinition | undefined> {
    return unavailable('workflow definition reader');
  }
}

export class UnavailableWorkflowVersionWriter extends WorkflowVersionWriterPort {
  override async saveDraftVersion(_input: {
    orgId: string;
    workflowId: string;
    spec: WorkflowSpec;
    sourceRunId: string;
    amendmentId: string;
    actor: null;
    changeNote?: string;
  }): Promise<{ versionId: string; versionNumber?: number }> {
    return unavailable('workflow version writer');
  }
}

/** Placeholder issue operations adapter replaced by the IS implementation. */
export class UnavailableWorkflowIssueOperations implements WorkflowIssueOperations {
  async create(): Promise<never> {
    return unavailable('workflow issue operations');
  }
  async createMany(): Promise<never> {
    return unavailable('workflow issue operations');
  }
  async get(): Promise<never> {
    return unavailable('workflow issue operations');
  }
  async update(): Promise<never> {
    return unavailable('workflow issue operations');
  }
  async move(): Promise<never> {
    return unavailable('workflow issue operations');
  }
  async comment(): Promise<never> {
    return unavailable('workflow issue operations');
  }
  async attach(): Promise<never> {
    return unavailable('workflow issue operations');
  }
  async assign(): Promise<never> {
    return unavailable('workflow issue operations');
  }
  async wait(): Promise<never> {
    return unavailable('workflow issue operations');
  }
  async pollWait(): Promise<never> {
    return unavailable('workflow issue operations');
  }
  async notify(): Promise<never> {
    return unavailable('workflow issue operations');
  }
}

export type { WorkflowJsonSchema };

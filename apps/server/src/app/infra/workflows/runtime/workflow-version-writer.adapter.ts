import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type {
  ActorRef,
  WorkflowDefinition,
  WorkflowSpec,
  WorkflowVersion,
} from '@harnesys/contracts';
import {
  assertValidWorkflowSpec,
  draftVersionOf,
  latestVersionOf,
} from '../../../application/workflows/definitions/workflow.helpers.ts';
import { WorkflowNotFound } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { buildWorkflowVersionContent } from '../../../domain/workflow/definition/workflow-definition.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { WorkflowVersionWriterPort } from '../../../domain/workflow/run/workflow-definition-reader.port.ts';

/**
 * Saves an amended run spec into the workflow's draft version using the SR-DEF
 * repository semantics (mutable draft if present, otherwise the next version number).
 * Published versions stay immutable until an explicit publish.
 */
@Injectable()
export class WorkflowVersionWriterAdapter extends WorkflowVersionWriterPort {
  constructor(
    private readonly repository: WorkflowDefinitionRepositoryPort,
    private readonly validator: WorkflowSpecValidatorPort,
  ) {
    super();
  }

  override async saveDraftVersion(input: {
    orgId: string;
    workflowId: string;
    spec: WorkflowSpec;
    sourceRunId: string;
    amendmentId: string;
    actor: ActorRef | null;
    changeNote?: string;
  }): Promise<{
    versionId: string;
    versionNumber?: number;
    definition?: WorkflowDefinition;
    version?: WorkflowVersion;
    versions?: WorkflowVersion[];
  }> {
    const definition = await this.repository.getDefinition(input.orgId, input.workflowId);
    if (definition === null) {
      throw new WorkflowNotFound(input.workflowId);
    }
    const spec = await assertValidWorkflowSpec(this.validator, input.spec);
    const content = buildWorkflowVersionContent(spec);
    const versions = await this.repository.listVersions(input.orgId, input.workflowId);
    const draft = draftVersionOf(versions);
    const latest = latestVersionOf(versions);
    const now = new Date().toISOString();
    let savedVersionId: string;
    if (draft !== null) {
      const changeNote = input.changeNote ?? draft.changeNote;
      await this.repository.updateDraftVersion(input.orgId, input.workflowId, draft.id, {
        ...content,
        ...(changeNote === undefined ? {} : { changeNote }),
        updatedAt: now,
      });
      savedVersionId = draft.id;
    } else {
      const created = await this.repository.createVersion(input.orgId, input.workflowId, {
        id: randomUUID(),
        versionNumber: (latest?.versionNumber ?? 0) + 1,
        status: 'draft',
        ...content,
        ...(input.changeNote === undefined ? {} : { changeNote: input.changeNote }),
        publishedAt: null,
        publishedBy: null,
        createdAt: now,
      });
      savedVersionId = created.id;
    }
    const [updatedDefinition, updatedVersions] = await Promise.all([
      this.repository.getDefinition(input.orgId, input.workflowId),
      this.repository.listVersions(input.orgId, input.workflowId),
    ]);
    const version = updatedVersions.find((entry) => entry.id === savedVersionId);
    return {
      versionId: savedVersionId,
      ...(version === undefined ? {} : { versionNumber: version.versionNumber }),
      ...(updatedDefinition === null ? {} : { definition: updatedDefinition }),
      ...(version === undefined ? {} : { version }),
      versions: updatedVersions,
    };
  }
}

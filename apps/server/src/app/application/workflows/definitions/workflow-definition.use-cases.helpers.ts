import { expect } from 'bun:test';
import type { WorkflowSpec } from '@harnesys/contracts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import { WorkflowValidation } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import { GetWorkflowVersionUseCase } from '../versions/get-workflow-version.use-case.ts';
import { ListWorkflowVersionsUseCase } from '../versions/list-workflow-versions.use-case.ts';
import { PublishWorkflowUseCase } from '../versions/publish-workflow.use-case.ts';
import { CreateWorkflowUseCase } from './create-workflow.use-case.ts';
import { DeleteWorkflowUseCase } from './delete-workflow.use-case.ts';
import { GetWorkflowUseCase } from './get-workflow.use-case.ts';
import { InMemoryWorkflowDefinitionRepository } from './in-memory-workflow-definition.repository.ts';
import { ListWorkflowsUseCase } from './list-workflows.use-case.ts';
import { SetWorkflowArchiveUseCase } from './set-workflow-archive.use-case.ts';
import { UpdateWorkflowUseCase } from './update-workflow.use-case.ts';
import { ValidateWorkflowUseCase } from './validate-workflow.use-case.ts';
import {
  ContractsWorkflowSpecValidator,
  RecordingOrgAudit,
  RecordingWorkflowDefinitionEvents,
  StubWorkflowActors,
  TEST_ORG_ID,
  TEST_USER_ID,
} from './workflow-test.fixtures.ts';

export const principal: UserPrincipal = {
  kind: 'user',
  userId: TEST_USER_ID,
  orgId: TEST_ORG_ID,
  capabilities: ['desk.read', 'desk.write'],
  isHostAdmin: false,
};

export function setup() {
  const repository = new InMemoryWorkflowDefinitionRepository();
  const validator = new ContractsWorkflowSpecValidator();
  const actors = new StubWorkflowActors();
  const audit = new RecordingOrgAudit();
  const events = new RecordingWorkflowDefinitionEvents();
  return {
    repository,
    validator,
    actors,
    audit,
    events,
    create: new CreateWorkflowUseCase(repository, validator, actors, audit, events),
    get: new GetWorkflowUseCase(repository),
    list: new ListWorkflowsUseCase(repository),
    update: new UpdateWorkflowUseCase(repository, validator, audit, events),
    delete: new DeleteWorkflowUseCase(repository, audit, events),
    setArchive: new SetWorkflowArchiveUseCase(repository, audit, events),
    listVersions: new ListWorkflowVersionsUseCase(repository),
    getVersion: new GetWorkflowVersionUseCase(repository),
    publish: new PublishWorkflowUseCase(repository, validator, actors, audit, events),
    validate: new ValidateWorkflowUseCase(validator, repository),
  };
}

export const brokenSpec: WorkflowSpec = JSON.parse(
  '{"meta":{"name":"Broken"},"graph":{"nodes":[],"edges":[]}}',
);

export function validationIssuesOf(error: unknown) {
  expect(error).toBeInstanceOf(WorkflowValidation);
  const details = (error as WorkflowValidation).details as
    | { issues?: Array<{ action?: string }> }
    | undefined;
  expect(Array.isArray(details?.issues)).toBe(true);
  const issues = details?.issues ?? [];
  expect(issues.length).toBeGreaterThan(0);
  for (const issue of issues) {
    expect(issue.action?.length ?? 0).toBeGreaterThan(0);
  }
  return issues;
}

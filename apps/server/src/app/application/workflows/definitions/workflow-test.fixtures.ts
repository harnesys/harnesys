import type { ActorRef, WorkflowSpec, WorkflowTemplate } from '@harnesys/contracts';
import {
  ValidateWorkflowResponseSchema,
  validateWorkflowSpec,
  WorkflowSpecSchema,
} from '@harnesys/contracts';
import {
  OrgAudit,
  type OrgAuditListQuery,
  type OrgAuditPage,
  type OrgAuditRow,
} from '../../../domain/fleet/org-audit.port.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import type {
  WorkflowDefinitionEvent,
  WorkflowDefinitionEventListener,
} from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowDefinitionEventsPort } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import {
  type WorkflowSpecValidationResult,
  WorkflowSpecValidatorPort,
} from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { BundledWorkflowTemplatesPort } from '../../../domain/workflow/definition/workflow-template.repository.port.ts';

export const TEST_ORG_ID = '44444444-4444-4444-8444-444444444444';
export const TEST_USER_ID = 'user-1';
export const TEST_AGENT_ID = '11111111-1111-4111-8111-111111111111';
export const TEST_AGENT_ID_2 = '22222222-2222-4222-8222-222222222222';
export const TEST_SUBFLOW_ID = '55555555-5555-4555-8555-555555555555';

export function minimalSpec(name = 'Audit'): WorkflowSpec {
  return WorkflowSpecSchema.parse({
    meta: { name },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'done', type: 'end' },
      ],
      edges: [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
    },
  });
}

export function agentSpec(agentId = TEST_AGENT_ID): WorkflowSpec {
  return WorkflowSpecSchema.parse({
    meta: { name: 'Audit' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'ask', type: 'agent', agentId, prompt: 'Check the file' },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'ask' },
        { id: 'e2', from: 'ask', fromHandle: 'out', to: 'done' },
      ],
    },
  });
}

export function subflowSpec(workflowId = TEST_SUBFLOW_ID, versionId?: string): WorkflowSpec {
  return WorkflowSpecSchema.parse({
    meta: { name: 'Parent' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'call',
          type: 'subflow',
          workflowId,
          inputs: {},
          ...(versionId === undefined ? {} : { versionId }),
        },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'call' },
        { id: 'e2', from: 'call', fromHandle: 'out', to: 'done' },
      ],
    },
  });
}

export function testTemplate(
  id: string,
  source: 'bundled' | 'org',
  name: string,
  tags: string[] = ['audit'],
): WorkflowTemplate {
  return {
    id,
    source,
    name,
    description: `${name} template`,
    tags,
    spec: minimalSpec(name),
  };
}

export class ContractsWorkflowSpecValidator extends WorkflowSpecValidatorPort {
  override async validate(spec: unknown): Promise<WorkflowSpecValidationResult> {
    return ValidateWorkflowResponseSchema.parse(validateWorkflowSpec(spec));
  }
}

function testActorRef(id: string, displayName: string): ActorRef {
  return {
    id,
    kind: 'user',
    displayName,
    handle: 'test',
    avatar: null,
    color: null,
    status: 'active',
  };
}

export class StubWorkflowActors extends WorkflowActorRefPort {
  override async resolveUserActorRef(_orgId: string, userId: string): Promise<ActorRef | null> {
    return testActorRef(`actor-${userId}`, 'Test User');
  }

  override async resolveActorRefById(_orgId: string, actorId: string): Promise<ActorRef | null> {
    return testActorRef(actorId, 'Test User');
  }
}

export class RecordingWorkflowDefinitionEvents extends WorkflowDefinitionEventsPort {
  readonly events: WorkflowDefinitionEvent[] = [];

  override emit(event: WorkflowDefinitionEvent): void {
    this.events.push(event);
  }

  override subscribe(_listener: WorkflowDefinitionEventListener): () => void {
    return () => {};
  }
}

export class RecordingOrgAudit extends OrgAudit {
  readonly rows: OrgAuditRow[] = [];

  override async append(orgId: string, row: OrgAuditRow): Promise<void> {
    void orgId;
    this.rows.push(row);
  }

  override async list(_orgId: string, _query: OrgAuditListQuery): Promise<OrgAuditPage> {
    return { items: [], total: 0 };
  }
}

export class StubSecretStore extends SecretStorePort {
  readonly values = new Map<string, string>();

  seed(orgId: string, key: string, value: string): void {
    this.values.set(`${orgId}:${key}`, value);
  }

  override async get(orgId: string, key: string): Promise<string | null> {
    return this.values.get(`${orgId}:${key}`) ?? null;
  }

  override async set(orgId: string, key: string, value: string): Promise<void> {
    this.values.set(`${orgId}:${key}`, value);
  }

  override async delete(orgId: string, key: string): Promise<void> {
    this.values.delete(`${orgId}:${key}`);
  }

  override async listKeys(orgId: string): Promise<string[]> {
    const prefix = `${orgId}:`;
    return [...this.values.keys()]
      .filter((entry) => entry.startsWith(prefix))
      .map((entry) => entry.slice(prefix.length));
  }
}

export class StubBundledTemplates extends BundledWorkflowTemplatesPort {
  constructor(private readonly templates: WorkflowTemplate[]) {
    super();
  }

  override async list(): Promise<WorkflowTemplate[]> {
    return this.templates;
  }
}

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { CreateWorkflowUseCase } from '../../../application/workflows/definitions/create-workflow.use-case.ts';
import { ExportWorkflowUseCase } from '../../../application/workflows/definitions/export-workflow.use-case.ts';
import { ImportWorkflowUseCase } from '../../../application/workflows/definitions/import-workflow.use-case.ts';
import { UpdateWorkflowUseCase } from '../../../application/workflows/definitions/update-workflow.use-case.ts';
import { CreateWorkflowTemplateUseCase } from '../../../application/workflows/templates/create-workflow-template.use-case.ts';
import { PublishWorkflowUseCase } from '../../../application/workflows/versions/publish-workflow.use-case.ts';
import { WorkflowConflict } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import type { PersistenceHarness } from '../../persistence/org-persistence.fixture.ts';
import {
  DATABASE_URL,
  postgresHarness,
  RUN_POSTGRES,
} from '../../persistence/org-persistence.fixture.ts';
import { RecordingLogger } from '../../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../../persistence/transaction/org-transaction.store.ts';
import { CoreWorkflowSpecValidator } from './core-workflow-spec.validator.ts';
import { WorkflowDefinitionSqlAdapter } from './workflow-definition.sql.adapter.ts';
import {
  agentSpec,
  minimalSpec,
  RecordingAudit,
  subflowSpec,
  TEST_AGENT_ID,
  TEST_AGENT_ID_2,
  TestWorkflowActors,
  testPrincipal,
} from './workflow-sql.test-fixtures.ts';
import { WorkflowTemplateSqlAdapter } from './workflow-template.sql.adapter.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

describePostgres(
  `Workflow SQL adapters on Postgres (${DATABASE_URL ? 'configured' : 'skipped'})`,
  () => {
    const orgId = crypto.randomUUID();
    let harness: PersistenceHarness;
    let definitions: WorkflowDefinitionSqlAdapter;
    let templates: WorkflowTemplateSqlAdapter;
    const actors = new TestWorkflowActors();
    const audit = new RecordingAudit();
    const validator = new CoreWorkflowSpecValidator();
    const principal = testPrincipal(orgId);

    beforeAll(async () => {
      harness = postgresHarness();
      await harness.provider.openOrg(orgId);
      const transactions = new OrgTransactionStore(harness.provider, new RecordingLogger());
      definitions = new WorkflowDefinitionSqlAdapter(harness.provider, transactions, actors);
      templates = new WorkflowTemplateSqlAdapter(harness.provider, transactions, actors);
    });

    afterAll(async () => {
      const session = await harness.provider.openOrg(orgId);
      await session.kysely.deleteFrom('workflow_versions').where('org_id', '=', orgId).execute();
      await session.kysely.deleteFrom('workflow_definitions').where('org_id', '=', orgId).execute();
      await session.kysely.deleteFrom('workflow_templates').where('org_id', '=', orgId).execute();
      await harness.close();
    });

    test('definitions/versions publish, immutable draft update and rollback', async () => {
      const create = new CreateWorkflowUseCase(definitions, validator, actors, audit);
      const update = new UpdateWorkflowUseCase(definitions, validator, audit);
      const publish = new PublishWorkflowUseCase(definitions, validator, actors, audit);
      const created = await create.execute({
        orgId,
        principal,
        body: { name: 'Audit', slug: 'audit', tags: ['audit'], spec: agentSpec() },
      });
      expect(created.draft?.versionNumber).toBe(1);
      const v1Id = created.draft?.id ?? '';
      const published = await publish.execute({
        orgId,
        workflowId: created.id,
        principal,
        body: { changeNote: 'first' },
      });
      expect(published.definition.status).toBe('active');
      expect(published.definition.activeVersionId).toBe(v1Id);
      expect(
        (
          await definitions.listDefinitions(orgId, {
            tag: 'audit',
            status: 'active',
            query: 'audit',
          })
        ).map((item) => item.id),
      ).toEqual([created.id]);

      await expect(
        definitions.updateDraftVersion(orgId, created.id, v1Id, {
          spec: minimalSpec(),
          inputSchema: {},
          outputSchema: {},
          capabilities: published.version.capabilities,
          contentHash: 'sha256:changed',
          updatedAt: new Date().toISOString(),
        }),
      ).rejects.toBeInstanceOf(WorkflowConflict);
      const edited = await update.execute({
        orgId,
        workflowId: created.id,
        principal,
        body: { spec: minimalSpec() },
      });
      expect(edited.draft?.versionNumber).toBe(2);
      const v2 = await publish.execute({ orgId, workflowId: created.id, principal, body: {} });
      expect(v2.version.versionNumber).toBe(2);
      const rollback = await publish.execute({
        orgId,
        workflowId: created.id,
        principal,
        body: { spec: agentSpec(), changeNote: 'rollback' },
      });
      expect(rollback.version.versionNumber).toBe(3);
      expect(rollback.definition.activeVersionId).toBe(rollback.version.id);
      const versions = await definitions.listVersions(orgId, created.id);
      expect(versions.map((version) => version.versionNumber)).toEqual([3, 2, 1]);
    });

    test('export/import, templates and unique slug conflict', async () => {
      const create = new CreateWorkflowUseCase(definitions, validator, actors, audit);
      const publish = new PublishWorkflowUseCase(definitions, validator, actors, audit);
      const exporter = new ExportWorkflowUseCase(definitions);
      const importer = new ImportWorkflowUseCase(definitions, validator, actors, audit);
      const createTemplate = new CreateWorkflowTemplateUseCase(templates, validator, actors, audit);
      const target = await create.execute({
        orgId,
        principal,
        body: { name: 'Target', slug: 'target', spec: minimalSpec('Target') },
      });
      await publish.execute({ orgId, workflowId: target.id, principal, body: {} });
      const parent = await create.execute({
        orgId,
        principal,
        body: { name: 'Parent', slug: 'parent', spec: subflowSpec(target.id) },
      });
      await publish.execute({ orgId, workflowId: parent.id, principal, body: {} });
      const document = await exporter.execute({ orgId, workflowId: parent.id });
      expect(document.dependencies).toEqual([
        { workflowId: target.id, slug: 'target', name: 'Target' },
      ]);
      const source = await create.execute({
        orgId,
        principal,
        body: { name: 'Agent', slug: 'agent-flow', spec: agentSpec(TEST_AGENT_ID) },
      });
      await publish.execute({ orgId, workflowId: source.id, principal, body: {} });
      const agentDoc = await exporter.execute({ orgId, workflowId: source.id });
      const { definition: imported } = await importer.execute({
        orgId,
        principal,
        body: {
          document: agentDoc,
          slug: 'imported',
          agentMapping: { [TEST_AGENT_ID]: TEST_AGENT_ID_2 },
        },
      });
      expect(imported.activeVersion?.capabilities.agents).toEqual([
        { agentId: TEST_AGENT_ID_2, nodeIds: ['ask'] },
      ]);
      await expect(
        importer.execute({ orgId, principal, body: { document: agentDoc, slug: 'imported' } }),
      ).rejects.toBeInstanceOf(WorkflowConflict);

      const template = await createTemplate.execute({
        orgId,
        principal,
        body: { name: 'Tpl', tags: ['audit'], spec: minimalSpec('Tpl') },
      });
      expect((await templates.listTemplates(orgId)).map((item) => item.id)).toEqual([template.id]);
    });
  },
);

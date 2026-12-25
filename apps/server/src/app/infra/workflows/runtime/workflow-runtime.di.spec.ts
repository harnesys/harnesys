import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Brix, type DynamicModule, Module } from '@harnesys/brix';
import type { AppConfig } from '../../../../config.schema.ts';
import { AppConfigSchema } from '../../../../config.schema.ts';
import { AppModule } from '../../../app.module.ts';
import { WorkflowDecisionStepPort } from '../../../domain/workflow/run/workflow-decision.port.ts';
import { WorkflowDefinitionReaderPort } from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import { WorkflowLlmStepPort } from '../../../domain/workflow/run/workflow-llm.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowScriptPlacementPort } from '../../../domain/workflow/run/workflow-script.port.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { WorkflowWorkspaceResolverPort } from '../../../domain/workflow/run/workflow-workspace.port.ts';
import { WorkflowDecisionStepAdapter } from './decision/workflow-decision.adapter.ts';
import { WorkflowLlmStepAdapter } from './llm/workflow-llm.adapter.ts';
import { WorkflowRunSqlRepository } from './sql/workflow-run.sql.repository.ts';
import { WorkflowStepSqlRepository } from './sql/workflow-step.sql.repository.ts';
import { WorkflowBoardStartAdapter } from './workflow-board-start.adapter.ts';
import { WorkflowDefinitionReaderAdapter } from './workflow-definition-reader.adapter.ts';
import { WorkflowWorkspaceResolverAdapter } from './workflow-workspace.resolver.ts';

@Module({})
class WorkflowRuntimeDiTestModule {
  static forRoot(): DynamicModule {
    return { module: WorkflowRuntimeDiTestModule, imports: [AppModule.forRoot()] };
  }
}

function testConfig(home: string): AppConfig {
  return AppConfigSchema.parse({
    environment: 'test',
    server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api', version: null } },
    app: { name: 'Harnesys', version: 'test' },
    harnesys: {
      home,
      masterKey: '',
      publicUrl: '',
      previewSubdomainPrefix: 'preview',
      push: { subject: 'mailto:test@localhost', publicKey: '', privateKey: '' },
    },
    storage: { mode: 'sqlite', databaseUrl: '' },
  });
}

describe('WorkflowRuntime DI registration', () => {
  test('resolves SQL repositories, SR-DEF adapters and workspace resolver', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-workflow-runtime-di-'));
    mkdirSync(join(home, 'add-ons'), { recursive: true });
    const previous = {
      HARNESYS_HOME: process.env.HARNESYS_HOME,
      HARNESYS_ADDONS_DIR: process.env.HARNESYS_ADDONS_DIR,
      HARNESYS_BUNDLED_ASSETS: process.env.HARNESYS_BUNDLED_ASSETS,
      NODE_ENV: process.env.NODE_ENV,
    };
    process.env.HARNESYS_HOME = home;
    process.env.HARNESYS_ADDONS_DIR = join(home, 'add-ons');
    process.env.HARNESYS_BUNDLED_ASSETS = resolve(import.meta.dir, '../../../../assets');
    process.env.NODE_ENV = 'test';
    const app = Brix.create<AppConfig>(WorkflowRuntimeDiTestModule.forRoot(), {
      config: { schema: AppConfigSchema, preloadedConfig: testConfig(home) },
    });
    try {
      await app.init();
      const container = app.container;
      const runs = await container.resolve<WorkflowRunRepositoryPort>(WorkflowRunRepositoryPort);
      expect(runs).toBeInstanceOf(WorkflowRunSqlRepository);
      const steps = await container.resolve<WorkflowStepRepositoryPort>(WorkflowStepRepositoryPort);
      expect(steps).toBeInstanceOf(WorkflowStepSqlRepository);
      const reader = await container.resolve<WorkflowDefinitionReaderPort>(
        WorkflowDefinitionReaderPort,
      );
      expect(reader).toBeInstanceOf(WorkflowDefinitionReaderAdapter);
      const workspaces = await container.resolve<WorkflowWorkspaceResolverPort>(
        WorkflowWorkspaceResolverPort,
      );
      expect(workspaces).toBeInstanceOf(WorkflowWorkspaceResolverAdapter);
      const placement = await container.resolve<WorkflowScriptPlacementPort>(
        WorkflowScriptPlacementPort,
      );
      expect(placement).toBeInstanceOf(WorkflowWorkspaceResolverAdapter);
      const decisionSteps =
        await container.resolve<WorkflowDecisionStepPort>(WorkflowDecisionStepPort);
      expect(decisionSteps).toBeInstanceOf(WorkflowDecisionStepAdapter);
      const llmSteps = await container.resolve<WorkflowLlmStepPort>(WorkflowLlmStepPort);
      expect(llmSteps).toBeInstanceOf(WorkflowLlmStepAdapter);
      const boardStart =
        await container.resolve<WorkflowBoardStartAdapter>(WorkflowBoardStartAdapter);
      expect(boardStart).toBeInstanceOf(WorkflowBoardStartAdapter);
    } finally {
      await app.close();
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
      rmSync(home, { recursive: true, force: true });
    }
  });
});

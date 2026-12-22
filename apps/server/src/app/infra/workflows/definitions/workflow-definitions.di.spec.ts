import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Brix, type DynamicModule, Module } from '@harnesys/brix';
import type { AppConfig } from '../../../../config.schema.ts';
import { AppConfigSchema } from '../../../../config.schema.ts';
import { WorkflowRunsController } from '../../../api/rest/workflow-runs.controller.ts';
import { WorkflowsController } from '../../../api/rest/workflows.controller.ts';
import { AppModule } from '../../../app.module.ts';
import { WorkflowDefinitionsUseCaseModule } from '../../../application/workflows/definitions/workflow-definitions.use-case.module.ts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { CoreWorkflowSpecValidator } from './core-workflow-spec.validator.ts';
import { WorkflowActorAdapter } from './workflow-actor.adapter.ts';
import { WorkflowDefinitionSqlAdapter } from './workflow-definition.sql.adapter.ts';
import { WorkflowDefinitionsInfraModule } from './workflow-definitions.module.ts';

@Module({})
class WorkflowDefinitionsDiTestModule {
  static forRoot(): DynamicModule {
    return {
      module: WorkflowDefinitionsDiTestModule,
      imports: [
        AppModule.forRoot(),
        WorkflowDefinitionsInfraModule,
        WorkflowDefinitionsUseCaseModule,
      ],
    };
  }
}

describe('WorkflowDefinitions DI registration', () => {
  test('resolves definitions ports, CORE validator and controller in the app container', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-workflow-di-'));
    mkdirSync(join(home, 'add-ons'), { recursive: true });
    const previousEnv = {
      HARNESYS_HOME: process.env.HARNESYS_HOME,
      HARNESYS_ADDONS_DIR: process.env.HARNESYS_ADDONS_DIR,
      HARNESYS_BUNDLED_ASSETS: process.env.HARNESYS_BUNDLED_ASSETS,
      NODE_ENV: process.env.NODE_ENV,
    };
    process.env.HARNESYS_HOME = home;
    process.env.HARNESYS_ADDONS_DIR = join(home, 'add-ons');
    process.env.HARNESYS_BUNDLED_ASSETS = resolve(import.meta.dir, '../../../../assets');
    process.env.NODE_ENV = 'test';
    const config = AppConfigSchema.parse({
      environment: 'test',
      server: {
        host: '127.0.0.1',
        port: 47474,
        api: { prefix: 'api', version: null },
      },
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
    const app = Brix.create<AppConfig>(WorkflowDefinitionsDiTestModule.forRoot(), {
      config: { schema: AppConfigSchema, preloadedConfig: config },
    });
    try {
      await app.init();
      const repository = await app.container.resolve<WorkflowDefinitionRepositoryPort>(
        WorkflowDefinitionRepositoryPort,
      );
      expect(repository).toBeInstanceOf(WorkflowDefinitionSqlAdapter);
      const validator =
        await app.container.resolve<WorkflowSpecValidatorPort>(WorkflowSpecValidatorPort);
      expect(validator).toBeInstanceOf(CoreWorkflowSpecValidator);
      const actorPort = await app.container.resolve<WorkflowActorRefPort>(WorkflowActorRefPort);
      expect(actorPort).toBeInstanceOf(WorkflowActorAdapter);
      const controller = await app.container.resolve<WorkflowsController>(WorkflowsController);
      expect(controller).toBeInstanceOf(WorkflowsController);
      const runsController =
        await app.container.resolve<WorkflowRunsController>(WorkflowRunsController);
      expect(runsController).toBeInstanceOf(WorkflowRunsController);
    } finally {
      await app.close();
      for (const [key, value] of Object.entries(previousEnv)) {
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

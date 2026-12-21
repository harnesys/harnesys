import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Brix, type DynamicModule, Module } from '@harnesys/brix';
import type { AppConfig } from '../../../../../config.schema.ts';
import { AppConfigSchema } from '../../../../../config.schema.ts';
import { AppModule } from '../../../../app.module.ts';
import { OrgWorkflowsPackPort } from './org-workflows.pack.port.ts';
import { workflowToolsDeps } from './org-workflows-pack.holder.ts';
import { OrgWorkflowsToolsModule } from './org-workflows-tools.module.ts';

@Module({})
class WorkflowPackDiTestModule {
  static forRoot(): DynamicModule {
    return {
      module: WorkflowPackDiTestModule,
      imports: [AppModule.forRoot(), OrgWorkflowsToolsModule],
    };
  }
}

describe('OrgWorkflowsToolsModule DI registration', () => {
  test('resolves OrgWorkflowsPackPort and exposes it through the pack holder', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-workflow-pack-di-'));
    mkdirSync(join(home, 'add-ons'), { recursive: true });
    const previousEnv = {
      HARNESYS_HOME: process.env.HARNESYS_HOME,
      HARNESYS_ADDONS_DIR: process.env.HARNESYS_ADDONS_DIR,
      HARNESYS_BUNDLED_ASSETS: process.env.HARNESYS_BUNDLED_ASSETS,
      NODE_ENV: process.env.NODE_ENV,
    };
    process.env.HARNESYS_HOME = home;
    process.env.HARNESYS_ADDONS_DIR = join(home, 'add-ons');
    process.env.HARNESYS_BUNDLED_ASSETS = resolve(import.meta.dir, '../../../../../../assets');
    process.env.NODE_ENV = 'test';
    const config = AppConfigSchema.parse({
      environment: 'test',
      server: {
        host: '127.0.0.1',
        port: 47475,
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
    const app = Brix.create<AppConfig>(WorkflowPackDiTestModule.forRoot(), {
      config: { schema: AppConfigSchema, preloadedConfig: config },
    });
    try {
      await app.init();
      const port = await app.container.resolve<OrgWorkflowsPackPort>(OrgWorkflowsPackPort);
      expect(port).toBeInstanceOf(OrgWorkflowsPackPort);
      expect(workflowToolsDeps()).toBe(port);
    } finally {
      await app.close();
      expect(workflowToolsDeps()).toBeUndefined();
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

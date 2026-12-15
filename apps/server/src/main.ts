import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Brix, isClientAbortError, Logger, parseConfigYaml } from '@harnesys/brix';
import { AppModule } from './app/app.module';
import { ReconcileActorsUseCase } from './app/application/actors/reconcile-actors.use-case.ts';
import { RepairDeparturesUseCase } from './app/application/actors/repair-departures.use-case.ts';
import { BackfillLegacyAgentOwnersUseCase } from './app/application/agents/backfill-legacy-agent-owners.use-case.ts';
import { InitOwnerUseCase } from './app/application/identity/init-owner.use-case.ts';
import { RefreshAllSourceVcsUseCase } from './app/application/source/refresh-all-source-vcs.use-case.ts';
import { OwnerAlreadyInitializedException } from './app/domain/identity/identity.error.ts';
import { HostFsLayoutPort } from './app/domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from './app/domain/machine/machine-config.port.ts';
import { OrgMachineStore } from './app/domain/machine/org-machine-store.port.ts';
import { PresetLibraryPort } from './app/domain/presets/preset-library.port.ts';
import { OrgSettingsPort } from './app/domain/skills/org-settings.port.ts';
import { runCredentialPluginMode } from './app/infra/browser/credential-plugin-mode.ts';
import { fleetWorkerWebsocket, registerFleetWorkerWs } from './app/infra/fleet-hub/fleet-worker.ws';
import { reconcileOrgRegistry } from './app/infra/persistence/org-registry.reconciler.ts';
import {
  IdentityPersistenceProvider,
  MachinePersistenceProvider,
} from './app/infra/persistence/persistence-provider.ts';
import { StorageSelection } from './app/infra/persistence/storage-selection.ts';
import { importLegacyUserPresets } from './app/infra/presets/legacy-user-presets.ts';
import { systemPresetsSeed } from './app/infra/presets/system-presets-seed.ts';
import { PreviewGateway } from './app/infra/preview/preview.gateway.ts';
import { installPreviewHostDispatch } from './app/infra/preview/preview-host-dispatch.ts';
import { seedSystemSkills } from './app/infra/skills/system-skills-seed.ts';
import { registerTerminalWs } from './app/infra/terminal/terminal.ws';
import { AppConfigSchema } from './config.schema';
import {
  APP_CONFIG_DIR_PATH,
  APP_VERSION,
  bundledAssetsRoot,
  EMBEDDED_APP_CONFIG_YML,
} from './const';
import { scrubSecretEnv } from './process-secrets';

if (await runCredentialPluginMode(process.argv)) {
  process.exit(0);
}

const configFile = join(APP_CONFIG_DIR_PATH, 'application.yml');
const app = Brix.create(AppModule.forRoot(), {
  config: existsSync(configFile)
    ? { schema: AppConfigSchema, configDir: APP_CONFIG_DIR_PATH }
    : {
        schema: AppConfigSchema,
        preloadedConfig: parseConfigYaml(EMBEDDED_APP_CONFIG_YML, process.env),
      },
});

await app.init();

const boundaryLogger = app.container.resolve<Logger>(Logger).child('process-boundary');
process.on('unhandledRejection', (reason) => {
  if (isClientAbortError(reason)) {
    boundaryLogger.debug({ reason: String(reason) }, 'unhandled client-abort rejection');
    return;
  }
  boundaryLogger.error({ err: reason }, 'unhandled promise rejection');
});

const storageSelection = app.container.resolve<StorageSelection>(StorageSelection);
if (storageSelection.mode === 'postgres') {
  await app.container
    .resolve<IdentityPersistenceProvider>(IdentityPersistenceProvider)
    .openIdentity();
  await app.container.resolve<MachinePersistenceProvider>(MachinePersistenceProvider).openMachine();
  boundaryLogger.info({ storage: storageSelection.mode }, 'postgres storage initialized');
}

const seedLogger = app.container.resolve<Logger>(Logger).child('skills-seed');
try {
  const layout = app.container.resolve<HostFsLayoutPort>(HostFsLayoutPort);
  const result = seedSystemSkills({
    bundledRoot: bundledAssetsRoot(),
    targetDir: layout.systemSkillsDir(),
    appVersion: APP_VERSION,
  });
  seedLogger.info(
    { synced: result.synced, added: result.added, removed: result.removed },
    'system skills seed complete',
  );
} catch (error) {
  seedLogger.warn({ error }, 'system skills seed failed');
}

const presetSeedLogger = app.container.resolve<Logger>(Logger).child('presets-seed');
try {
  const layout = app.container.resolve<HostFsLayoutPort>(HostFsLayoutPort);
  const machine = app.container.resolve<MachinePersistenceProvider>(MachinePersistenceProvider);
  const library = app.container.resolve<PresetLibraryPort>(PresetLibraryPort);
  const seeded = await systemPresetsSeed({ machine, log: presetSeedLogger });
  presetSeedLogger.info({ ...seeded }, 'system presets seed complete');
  const legacy = await importLegacyUserPresets({ layout, library, log: presetSeedLogger });
  presetSeedLogger.info({ ...legacy }, 'legacy user presets import complete');
} catch (error) {
  presetSeedLogger.warn({ error }, 'presets seed failed');
}

const orgRegistryLogger = app.container.resolve<Logger>(Logger).child('org-registry');
try {
  await reconcileOrgRegistry({
    machine: app.container.resolve<MachinePersistenceProvider>(MachinePersistenceProvider),
    machineConfig: app.container.resolve<MachineConfigPort>(MachineConfigPort),
    store: app.container.resolve<OrgMachineStore>(OrgMachineStore),
    logger: orgRegistryLogger,
  });
} catch (error) {
  orgRegistryLogger.warn({ error }, 'org registry reconcile failed');
}

const orgSettingsLogger = app.container.resolve<Logger>(Logger).child('org-settings');
try {
  const orgSettings = app.container.resolve<OrgSettingsPort>(OrgSettingsPort);
  const orgs = app.container.resolve<OrgMachineStore>(OrgMachineStore).list();
  const results = await Promise.allSettled(orgs.map((entry) => orgSettings.load(entry.orgId)));
  const failed = results.filter((result) => result.status === 'rejected');
  if (failed.length > 0) {
    orgSettingsLogger.warn(
      { orgs: orgs.length, failed: failed.length },
      'org settings prime incomplete',
    );
  }
} catch (error) {
  orgSettingsLogger.warn({ error }, 'org settings prime failed');
}

registerFleetWorkerWs(app.hono, app.container);
registerTerminalWs(app.hono, app.container);

const ownerPassword = process.env.OWNER_PASSWORD;
const ownerLogin = process.env.OWNER_LOGIN || 'owner';
const ownerName = process.env.OWNER_NAME || 'Owner';
const scrubbedEnv = scrubSecretEnv();
boundaryLogger.info({ removed: scrubbedEnv }, 'platform secrets removed from process environment');
if (ownerPassword) {
  const ownerLogger = app.container.resolve<Logger>(Logger).child('owner-bootstrap');
  try {
    const result = await app.container.resolve<InitOwnerUseCase>(InitOwnerUseCase).execute({
      login: ownerLogin,
      name: ownerName,
      password: ownerPassword,
    });
    ownerLogger.info({ userId: result.userId }, 'owner created from env');
  } catch (error) {
    if (error instanceof OwnerAlreadyInitializedException) {
      ownerLogger.info({}, 'users already exist, OWNER_PASSWORD ignored');
    } else {
      ownerLogger.warn({ error }, 'owner bootstrap failed');
    }
  }
}

const actorReconcileLogger = app.container.resolve<Logger>(Logger).child('actor-reconcile');
try {
  const summary = await app.container
    .resolve<ReconcileActorsUseCase>(ReconcileActorsUseCase)
    .execute();
  actorReconcileLogger.info({ ...summary }, 'actor directory reconcile complete');
} catch (error) {
  actorReconcileLogger.warn({ error }, 'actor directory reconcile failed');
}

try {
  const repaired = await app.container
    .resolve<RepairDeparturesUseCase>(RepairDeparturesUseCase)
    .execute();
  actorReconcileLogger.info({ ...repaired }, 'departure repair complete');
} catch (error) {
  actorReconcileLogger.warn({ error }, 'departure repair failed');
}

try {
  const summary = await app.container
    .resolve<BackfillLegacyAgentOwnersUseCase>(BackfillLegacyAgentOwnersUseCase)
    .execute();
  actorReconcileLogger.info({ ...summary }, 'legacy agent owner backfill complete');
} catch (error) {
  actorReconcileLogger.warn({ error }, 'legacy agent owner backfill failed');
}

const previewGateway = app.container.resolve<PreviewGateway>(PreviewGateway);
installPreviewHostDispatch(app.hono, previewGateway);
await app.serve({ idleTimeout: 120, websocket: fleetWorkerWebsocket as object });
void app.container
  .resolve<RefreshAllSourceVcsUseCase>(RefreshAllSourceVcsUseCase)
  .execute()
  .catch((error) => {
    app.container
      .resolve<Logger>(Logger)
      .child('vcs-startup')
      .warn({ error }, 'startup vcs batch failed');
  });

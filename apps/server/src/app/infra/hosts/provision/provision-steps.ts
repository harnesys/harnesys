import type {
  ConfigureStep,
  DepsStep,
  InstallerStep,
  ProvisionStep,
  ServiceStep,
} from '../../../domain/host/provision-plan.ts';
import { configureScript } from './fleet-unit.ts';
import {
  failStep,
  type ProvisionRunState,
  type ProvisionStepContext,
  resolveNodeId,
} from './provision-context.ts';
import { beginStep, finishStep, runStepCommand, skipStep, stepIsDone } from './provision-exec.ts';
import {
  runAwaitNode,
  runLink,
  runMigrateSources,
  runPair,
  runTunnel,
} from './provision-fleet-steps.ts';
import { uploadReleaseAssets } from './release-upload.ts';

const DEPS_TIMEOUT_MS = 10 * 60_000;
const INSTALL_TIMEOUT_MS = 10 * 60_000;
const CONFIGURE_TIMEOUT_MS = 60_000;
const SERVICE_TIMEOUT_MS = 120_000;

export type { ProvisionRunState, ProvisionStepContext } from './provision-context.ts';

export async function prepareProvisionRun(
  context: ProvisionStepContext,
  state: ProvisionRunState,
): Promise<void> {
  if (context.connection.nodeId !== null) {
    state.nodeId = context.connection.nodeId;
    return;
  }
  state.nodeId = await resolveNodeId(context);
}

export async function runProvisionStep(
  step: ProvisionStep,
  context: ProvisionStepContext,
  state: ProvisionRunState,
): Promise<void> {
  if (stepIsDone(context.control, step.id)) {
    return;
  }
  switch (step.kind) {
    case 'preflight':
      return;
    case 'deps':
      return runDeps(step, context);
    case 'installer':
      return runInstall(step, context);
    case 'configure':
      return runConfigure(step, context);
    case 'service':
      return runService(step, context);
    case 'relay-tunnel':
      return runTunnel(step, context);
    case 'pair':
      return runPair(step, context, state);
    case 'await-node':
      return runAwaitNode(step, context, state);
    case 'link':
      return runLink(step, context, state);
    case 'migrate-sources':
      return runMigrateSources(step, context, state);
  }
}

async function runDeps(step: DepsStep, context: ProvisionStepContext): Promise<void> {
  if (step.script.trim() === '') {
    await skipStep(context.control, step.id, 'All required packages are present.');
    return;
  }
  await beginStep(context.control, step.id, step.label);
  await runStepCommand({
    orgId: context.orgId,
    hostId: context.hostId,
    stepId: step.id,
    label: step.label,
    control: context.control,
    exec: context.exec,
    command: { script: step.script, timeoutMs: DEPS_TIMEOUT_MS },
  });
  await finishStep(context.control, step.id, 'System dependencies are installed.');
}

async function runInstall(step: InstallerStep, context: ProvisionStepContext): Promise<void> {
  if (step.skipWhen?.includes('installed-version-matches')) {
    await skipStep(context.control, step.id, 'The relay version is already installed.');
    return;
  }
  await beginStep(context.control, step.id, step.label);
  const localDir = step.env.HARNESYS_LOCAL_DIR;
  const version = step.env.HARNESYS_VERSION;
  if (localDir !== undefined && localDir !== '') {
    if (version === undefined || version === '') {
      return await failStep(
        context,
        step.id,
        'The installer has no release version for the upload.',
      );
    }
    try {
      const files = await uploadReleaseAssets({
        orgId: context.orgId,
        hostId: context.hostId,
        sftp: context.sftp,
        version,
        facts: context.facts,
        localDir,
        log: async (line) => {
          await context.control.log(line);
        },
      });
      await context.control.log(`Uploaded ${files.length} release files to ${localDir}.`);
    } catch (error) {
      await failStep(
        context,
        step.id,
        error instanceof Error && error.message.trim() !== ''
          ? error.message
          : 'The release assets could not be uploaded.',
      );
    }
  }
  const command = context.installer.installer({ env: step.env, flags: step.flags });
  await runStepCommand({
    orgId: context.orgId,
    hostId: context.hostId,
    stepId: step.id,
    label: step.label,
    control: context.control,
    exec: context.exec,
    command: {
      argv: command.argv,
      stdin: command.stdin,
      timeoutMs: INSTALL_TIMEOUT_MS,
    },
  });
  await finishStep(context.control, step.id, 'The Harnesys binaries are installed.');
}

async function runConfigure(step: ConfigureStep, context: ProvisionStepContext): Promise<void> {
  await beginStep(context.control, step.id, step.label);
  await runStepCommand({
    orgId: context.orgId,
    hostId: context.hostId,
    stepId: step.id,
    label: step.label,
    control: context.control,
    exec: context.exec,
    command: {
      script: configureScript(step.envFile, step.env),
      timeoutMs: CONFIGURE_TIMEOUT_MS,
    },
  });
  await finishStep(context.control, step.id, `Wrote ${step.envFile} with mode 0600.`);
}

async function runService(step: ServiceStep, context: ProvisionStepContext): Promise<void> {
  if (step.unit.manager === 'manual') {
    await context.control.setStep(step.id, 'done', 'Manual service mode.');
    await context.control.log(`Start the worker manually:\n${step.unit.content}`);
    return;
  }
  await beginStep(context.control, step.id, step.label);
  await runStepCommand({
    orgId: context.orgId,
    hostId: context.hostId,
    stepId: step.id,
    label: step.label,
    control: context.control,
    exec: context.exec,
    command: { script: step.unit.installScript, timeoutMs: SERVICE_TIMEOUT_MS },
  });
  await finishStep(context.control, step.id, `The ${step.unit.manager} unit is installed.`);
}

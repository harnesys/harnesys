import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  EvalLabCreateSuiteInput,
  EvalLabCreateSuiteVersionInput,
  EvalLabExportSuiteInput,
  EvalLabForkPresetInput,
  EvalLabGetPresetInput,
  EvalLabGetSuiteInput,
  EvalLabImportSuiteInput,
  EvalLabListPresetsInput,
  EvalLabListRunnerModelsInput,
  EvalLabToolsPort,
} from '../../ports/eval-lab-tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { descriptionOf, requireField } from './create-eval-lab-tool-shared.ts';
import { runToolGuard } from './manager-tool-guard.ts';

export function createEvalLabSuiteTools(
  evalLab: EvalLabToolsPort,
  resolveScope: () => CapabilityScope,
): ToolDefinition[] {
  const scope = resolveScope;
  return [
    tool('eval_list_presets', {
      group: 'manager',
      description: descriptionOf('eval_list_presets'),
      input: { type: 'object', properties: { tag: { type: 'string' } } },
      execute: (raw) =>
        runToolGuard(() => {
          const input = raw as EvalLabListPresetsInput;
          return evalLab.listPresets(scope(), {
            ...(input.tag === undefined ? {} : { tag: input.tag }),
          });
        }),
    }),
    tool('eval_get_preset', {
      group: 'manager',
      description: descriptionOf('eval_get_preset'),
      input: {
        type: 'object',
        properties: { presetKey: { type: 'string' } },
        required: ['presetKey'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabGetPresetInput>;
          const presetKey = requireField(
            input as Record<string, unknown>,
            'presetKey',
            'eval_get_preset',
          );
          return typeof presetKey === 'string'
            ? await evalLab.getPreset(scope(), { presetKey })
            : presetKey;
        }),
    }),
    tool('eval_list_suites', {
      group: 'manager',
      description: descriptionOf('eval_list_suites'),
      input: { type: 'object', properties: {} },
      execute: () => runToolGuard(() => evalLab.listSuites(scope())),
    }),
    tool('eval_get_suite', {
      group: 'manager',
      description: descriptionOf('eval_get_suite'),
      input: {
        type: 'object',
        properties: { suiteId: { type: 'string' }, version: { type: 'number' } },
        required: ['suiteId'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabGetSuiteInput>;
          const suiteId = requireField(
            input as Record<string, unknown>,
            'suiteId',
            'eval_get_suite',
          );
          if (typeof suiteId !== 'string') {
            return suiteId;
          }
          return await evalLab.getSuite(scope(), {
            suiteId,
            ...(input.version === undefined ? {} : { version: input.version }),
          });
        }),
    }),
    tool('eval_create_suite', {
      group: 'manager',
      description: descriptionOf('eval_create_suite'),
      input: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
          definition: { type: 'object' },
        },
        required: ['name', 'definition'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabCreateSuiteInput>;
          const name = requireField(input as Record<string, unknown>, 'name', 'eval_create_suite');
          if (typeof name !== 'string') {
            return name;
          }
          if (input.definition === undefined) {
            return { error: 'definition is required for eval_create_suite' };
          }
          return await evalLab.createSuite(scope(), {
            name,
            definition: input.definition,
            ...(input.description === undefined ? {} : { description: input.description }),
          });
        }),
    }),
    tool('eval_fork_preset', {
      group: 'manager',
      description: descriptionOf('eval_fork_preset'),
      input: {
        type: 'object',
        properties: { presetKey: { type: 'string' }, name: { type: 'string' } },
        required: ['presetKey', 'name'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabForkPresetInput>;
          const presetKey = requireField(
            input as Record<string, unknown>,
            'presetKey',
            'eval_fork_preset',
          );
          if (typeof presetKey !== 'string') {
            return presetKey;
          }
          const name = requireField(input as Record<string, unknown>, 'name', 'eval_fork_preset');
          if (typeof name !== 'string') {
            return name;
          }
          return await evalLab.forkPreset(scope(), { presetKey, name });
        }),
    }),
    tool('eval_create_suite_version', {
      group: 'manager',
      description: descriptionOf('eval_create_suite_version'),
      input: {
        type: 'object',
        properties: {
          suiteId: { type: 'string' },
          baseVersion: { type: 'number' },
          definition: { type: 'object' },
        },
        required: ['suiteId', 'baseVersion', 'definition'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabCreateSuiteVersionInput>;
          const suiteId = requireField(
            input as Record<string, unknown>,
            'suiteId',
            'eval_create_suite_version',
          );
          if (typeof suiteId !== 'string') {
            return suiteId;
          }
          if (typeof input.baseVersion !== 'number' || input.definition === undefined) {
            return {
              error:
                'suiteId, baseVersion and definition are required for eval_create_suite_version',
            };
          }
          return await evalLab.createSuiteVersion(scope(), {
            suiteId,
            baseVersion: input.baseVersion,
            definition: input.definition,
          });
        }),
    }),
    tool('eval_import_suite', {
      group: 'manager',
      description: descriptionOf('eval_import_suite'),
      input: {
        type: 'object',
        properties: { artifact: { type: 'object' } },
        required: ['artifact'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabImportSuiteInput>;
          if (input.artifact === undefined) {
            return { error: 'artifact is required for eval_import_suite' };
          }
          return await evalLab.importSuite(scope(), { artifact: input.artifact });
        }),
    }),
    tool('eval_export_suite', {
      group: 'manager',
      description: descriptionOf('eval_export_suite'),
      input: {
        type: 'object',
        properties: { suiteId: { type: 'string' }, version: { type: 'number' } },
        required: ['suiteId'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabExportSuiteInput>;
          const suiteId = requireField(
            input as Record<string, unknown>,
            'suiteId',
            'eval_export_suite',
          );
          if (typeof suiteId !== 'string') {
            return suiteId;
          }
          return await evalLab.exportSuite(scope(), {
            suiteId,
            ...(input.version === undefined ? {} : { version: input.version }),
          });
        }),
    }),
    tool('eval_list_runners', {
      group: 'manager',
      description: descriptionOf('eval_list_runners'),
      input: { type: 'object', properties: {} },
      execute: () => runToolGuard(() => evalLab.listRunners(scope())),
    }),
    tool('eval_list_runner_models', {
      group: 'manager',
      description: descriptionOf('eval_list_runner_models'),
      input: {
        type: 'object',
        properties: {
          runnerId: { type: 'string' },
          query: { type: 'string' },
          limit: { type: 'number' },
        },
        required: ['runnerId'],
      },
      execute: (raw) =>
        runToolGuard(async () => {
          const input = raw as Partial<EvalLabListRunnerModelsInput>;
          const runnerId = requireField(
            input as Record<string, unknown>,
            'runnerId',
            'eval_list_runner_models',
          );
          if (typeof runnerId !== 'string') {
            return runnerId;
          }
          return await evalLab.listRunnerModels(scope(), {
            runnerId,
            ...(input.query === undefined ? {} : { query: input.query }),
            ...(input.limit === undefined ? {} : { limit: input.limit }),
          });
        }),
    }),
  ];
}

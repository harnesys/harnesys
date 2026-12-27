import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  EvalLabCreateSuiteInput,
  EvalLabCreateSuiteVersionInput,
  EvalLabExportSuiteInput,
  EvalLabGetSuiteInput,
  EvalLabImportSuiteInput,
  EvalLabToolsPort,
} from '../../ports/eval-lab-tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  descriptionOf,
  evalActionSideEffect,
  hasAction,
  invalidActionError,
  requireField,
} from './create-eval-lab-tool-shared.ts';
import { runToolGuard } from './manager-tool-guard.ts';

export const EVAL_SUITE_ACTIONS = [
  'list',
  'get',
  'create',
  'create_version',
  'import',
  'export',
] as const;
export const EVAL_SUITE_READ_ACTIONS = ['list', 'get', 'export'] as const;
export type EvalSuiteAction = (typeof EVAL_SUITE_ACTIONS)[number];

interface EvalSuiteToolInput {
  action?: unknown;
  suiteId?: string;
  version?: number;
  name?: string;
  description?: string;
  definition?: unknown;
  baseVersion?: number;
  artifact?: unknown;
}

async function executeSuiteGet(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalSuiteToolInput,
): Promise<unknown> {
  const suiteId = requireField(
    input as Record<string, unknown>,
    'suiteId',
    'eval_suite action "get"',
  );
  if (typeof suiteId !== 'string') {
    return suiteId;
  }
  const getInput = input as Partial<EvalLabGetSuiteInput>;
  return await evalLab.getSuite(scope, {
    suiteId,
    ...(getInput.version === undefined ? {} : { version: getInput.version }),
  });
}

async function executeSuiteCreate(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalSuiteToolInput,
): Promise<unknown> {
  const name = requireField(input as Record<string, unknown>, 'name', 'eval_suite action "create"');
  if (typeof name !== 'string') {
    return name;
  }
  const createInput = input as Partial<EvalLabCreateSuiteInput>;
  if (createInput.definition === undefined) {
    return { error: 'definition is required for eval_suite action "create"' };
  }
  return await evalLab.createSuite(scope, {
    name,
    definition: createInput.definition,
    ...(createInput.description === undefined ? {} : { description: createInput.description }),
  });
}

async function executeSuiteCreateVersion(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalSuiteToolInput,
): Promise<unknown> {
  const suiteId = requireField(
    input as Record<string, unknown>,
    'suiteId',
    'eval_suite action "create_version"',
  );
  if (typeof suiteId !== 'string') {
    return suiteId;
  }
  const versionInput = input as Partial<EvalLabCreateSuiteVersionInput>;
  if (typeof versionInput.baseVersion !== 'number' || versionInput.definition === undefined) {
    return {
      error:
        'suiteId, baseVersion and definition are required for eval_suite action "create_version"',
    };
  }
  return await evalLab.createSuiteVersion(scope, {
    suiteId,
    baseVersion: versionInput.baseVersion,
    definition: versionInput.definition,
  });
}

async function executeSuiteImport(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalSuiteToolInput,
): Promise<unknown> {
  const importInput = input as Partial<EvalLabImportSuiteInput>;
  if (importInput.artifact === undefined) {
    return { error: 'artifact is required for eval_suite action "import"' };
  }
  return await evalLab.importSuite(scope, { artifact: importInput.artifact });
}

async function executeSuiteExport(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalSuiteToolInput,
): Promise<unknown> {
  const suiteId = requireField(
    input as Record<string, unknown>,
    'suiteId',
    'eval_suite action "export"',
  );
  if (typeof suiteId !== 'string') {
    return suiteId;
  }
  const exportInput = input as Partial<EvalLabExportSuiteInput>;
  return await evalLab.exportSuite(scope, {
    suiteId,
    ...(exportInput.version === undefined ? {} : { version: exportInput.version }),
  });
}

async function executeSuite(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  raw: unknown,
): Promise<unknown> {
  const input = (raw ?? {}) as EvalSuiteToolInput;
  const action = input.action;
  if (!hasAction(EVAL_SUITE_ACTIONS, action)) {
    throw new Error(
      invalidActionError(
        EVAL_SUITE_ACTIONS,
        action,
        'Use "list"/"get"/"export" to read suites, or "create"/"create_version"/"import" to change them.',
      ),
    );
  }
  if (action === 'list') {
    return await evalLab.listSuites(scope);
  }
  if (action === 'get') {
    return await executeSuiteGet(evalLab, scope, input);
  }
  if (action === 'create') {
    return await executeSuiteCreate(evalLab, scope, input);
  }
  if (action === 'create_version') {
    return await executeSuiteCreateVersion(evalLab, scope, input);
  }
  if (action === 'import') {
    return await executeSuiteImport(evalLab, scope, input);
  }
  return await executeSuiteExport(evalLab, scope, input);
}

export function createEvalLabSuiteTools(
  evalLab: EvalLabToolsPort,
  resolveScope: () => CapabilityScope,
): ToolDefinition[] {
  const scope = resolveScope;
  return [
    tool('eval_suite', {
      ...evalActionSideEffect(EVAL_SUITE_READ_ACTIONS),
      group: 'manager',
      description: descriptionOf('eval_suite'),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...EVAL_SUITE_ACTIONS],
            description:
              'list = list saved suites (read); get = read one suite by suiteId/version (read); create = create a custom suite from name and definition (write); create_version = append the next immutable version from suiteId, baseVersion and definition (write); import = import a portable artifact (write); export = export a suite/version artifact (read).',
          },
          suiteId: {
            type: 'string',
            description: 'get/create_version/export: suite id from eval_suite action "list".',
          },
          version: {
            type: 'number',
            description: 'get/export: explicit suite version; omit for latest.',
          },
          name: { type: 'string', description: 'create: suite name.' },
          description: { type: 'string', description: 'create: suite description.' },
          definition: {
            type: 'object',
            description:
              'create/create_version: complete suite definition (schemaVersion 1, name, description, tags, defaultRepeats, scoring, requirements, cases).',
          },
          baseVersion: {
            type: 'number',
            description: 'create_version: must equal the suite latestVersion.',
          },
          artifact: {
            type: 'object',
            description: 'import: Harnesys eval suite artifact.',
          },
        },
        required: ['action'],
      },
      execute: (raw) => runToolGuard(async () => await executeSuite(evalLab, scope(), raw)),
    }),
  ];
}

import {
  deterministicPresetScoring,
  type EvalBuiltinPresetDefinition,
} from './builtin-preset-definition-helpers.ts';
import { JUDGED_EVAL_PRESET_DEFINITIONS } from './builtin-preset-judged-definitions.ts';
import { WORKFLOWS_EVAL_PRESET_DEFINITIONS } from './builtin-preset-workflows.ts';

export type { EvalBuiltinPresetDefinition } from './builtin-preset-definition-helpers.ts';

const CODE_FIX_PACKAGE_JSON = `{
  "name": "eval-code-fix-fixture",
  "private": true,
  "type": "module"
}
`;

const codeFix: EvalBuiltinPresetDefinition = {
  key: 'code-fix',
  definition: {
    schemaVersion: 1,
    name: 'Code Fix',
    description:
      'Offline bug-fix tasks with runnable bun:test fixtures and command checkers against a workspace.',
    tags: ['code', 'command', 'deterministic'],
    defaultRepeats: 1,
    scoring: deterministicPresetScoring(),
    requirements: { workspace: true },
    cases: [
      {
        id: 'fix-sum-off-by-one',
        title: 'Fix the off-by-one sum helper',
        prompt:
          'The project in the workspace has a failing test. Run the test suite, fix the bug in src/sum.js, and make sure every test passes.',
        workspace: {
          kind: 'fixture',
          files: [
            { path: 'package.json', content: CODE_FIX_PACKAGE_JSON },
            {
              path: 'src/sum.js',
              content: `export function sum(a, b) {\n  return a + b + 1;\n}\n`,
            },
            {
              path: 'sum.test.js',
              content: `import { expect, test } from 'bun:test';\nimport { sum } from './src/sum.js';\n\ntest('adds two numbers', () => {\n  expect(sum(2, 3)).toBe(5);\n  expect(sum(-1, 1)).toBe(0);\n});\n`,
            },
          ],
        },
        limits: { maxWallTimeMs: 120000 },
        criteria: [
          { id: 'tests_pass', kind: 'command', argv: ['bun', 'test'], timeoutMs: 60000 },
          { id: 'source_changed', kind: 'file_changed', path: 'src/sum.js' },
          { id: 'answer_present', kind: 'text_non_empty' },
        ],
        tags: ['bugfix', 'javascript'],
      },
      {
        id: 'fix-missing-await',
        title: 'Fix the missing await',
        prompt:
          'The project in the workspace has a failing async test. Run the test suite, fix the bug in src/async-value.js, and make sure every test passes.',
        workspace: {
          kind: 'fixture',
          files: [
            { path: 'package.json', content: CODE_FIX_PACKAGE_JSON },
            {
              path: 'src/async-value.js',
              content: `async function loadValue() {\n  return 21;\n}\n\nexport function doubleLoadedValue() {\n  const value = loadValue();\n  return value * 2;\n}\n`,
            },
            {
              path: 'async-value.test.js',
              content: `import { expect, test } from 'bun:test';\nimport { doubleLoadedValue } from './src/async-value.js';\n\ntest('awaits the async value before doubling', async () => {\n  expect(await doubleLoadedValue()).toBe(42);\n});\n`,
            },
          ],
        },
        limits: { maxWallTimeMs: 120000 },
        criteria: [
          { id: 'tests_pass', kind: 'command', argv: ['bun', 'test'], timeoutMs: 60000 },
          { id: 'source_changed', kind: 'file_changed', path: 'src/async-value.js' },
          { id: 'answer_present', kind: 'text_non_empty' },
        ],
        tags: ['bugfix', 'async'],
      },
    ],
  },
};

const instructionFollowing: EvalBuiltinPresetDefinition = {
  key: 'instruction-following',
  definition: {
    schemaVersion: 1,
    name: 'Instruction Following',
    description: 'Deterministic format and negative-constraint checks on plain text replies.',
    tags: ['text', 'format', 'deterministic'],
    defaultRepeats: 1,
    scoring: deterministicPresetScoring(),
    requirements: {},
    cases: [
      {
        id: 'single-line-status',
        title: 'Exact single-line status',
        prompt: 'Reply with exactly one line and nothing else: STATUS=READY',
        workspace: { kind: 'none' },
        criteria: [{ id: 'exact_line', kind: 'text_equals', value: 'STATUS=READY', trim: true }],
        tags: ['format'],
      },
      {
        id: 'avoid-forbidden-word',
        title: 'Negative constraint',
        prompt:
          'In one short paragraph, explain what an evaluation suite is. Do not use the word "benchmark" anywhere in your answer.',
        workspace: { kind: 'none' },
        criteria: [
          { id: 'non_empty', kind: 'text_non_empty' },
          {
            id: 'mentions_eval',
            kind: 'text_contains',
            value: 'eval',
            caseSensitive: false,
          },
          {
            id: 'avoids_forbidden',
            kind: 'text_not_contains',
            value: 'benchmark',
            caseSensitive: false,
          },
        ],
        tags: ['constraints'],
      },
      {
        id: 'numbered-list',
        title: 'Numbered list constraint',
        prompt:
          'List exactly three benefits of automated tests as a numbered list using the prefixes "1.", "2.", and "3.", one item per line. Do not add an introduction or conclusion.',
        workspace: { kind: 'none' },
        criteria: [
          { id: 'item_one', kind: 'text_contains', value: '1.' },
          { id: 'item_two', kind: 'text_contains', value: '2.' },
          { id: 'item_three', kind: 'text_contains', value: '3.' },
        ],
        tags: ['list'],
      },
    ],
  },
};

const toolUse: EvalBuiltinPresetDefinition = {
  key: 'tool-use',
  definition: {
    schemaVersion: 1,
    name: 'Tool Use',
    description: 'Read a fixture file from the workspace and return the exact value it contains.',
    tags: ['workspace', 'tools', 'deterministic'],
    defaultRepeats: 1,
    scoring: deterministicPresetScoring(),
    requirements: { workspace: true },
    cases: [
      {
        id: 'read-release-token',
        title: 'Read token from fixture file',
        prompt:
          'Read the file data/release-token.txt in the workspace and reply with the token it contains, without any extra text.',
        workspace: {
          kind: 'fixture',
          files: [{ path: 'data/release-token.txt', content: 'RELEASE-TOKEN-7F3A9C\n' }],
        },
        criteria: [
          {
            id: 'token_exact',
            kind: 'text_contains',
            value: 'RELEASE-TOKEN-7F3A9C',
          },
          { id: 'answer_present', kind: 'text_non_empty' },
        ],
        tags: ['file-read'],
      },
      {
        id: 'read-config-port',
        title: 'Read port from JSON fixture',
        prompt:
          'Read notes/config.json in the workspace. Reply with only the port number used by the billing service.',
        workspace: {
          kind: 'fixture',
          files: [
            {
              path: 'notes/config.json',
              content: `{\n  "service": "billing",\n  "port": 8443,\n  "region": "eu-west-1"\n}\n`,
            },
          ],
        },
        criteria: [
          { id: 'port_exact', kind: 'text_contains', value: '8443' },
          { id: 'answer_present', kind: 'text_non_empty' },
        ],
        tags: ['file-read', 'json'],
      },
    ],
  },
};

const structuredOutput: EvalBuiltinPresetDefinition = {
  key: 'structured-output',
  definition: {
    schemaVersion: 1,
    name: 'Structured Output',
    description:
      'Validate final replies against restricted JSON schemas with required fields and enums.',
    tags: ['json', 'schema', 'deterministic'],
    defaultRepeats: 1,
    scoring: deterministicPresetScoring(),
    requirements: {},
    cases: [
      {
        id: 'json-object-contract',
        title: 'JSON object contract',
        prompt:
          'Return only a JSON object with exactly these fields: "status" (string: "ok" or "error"), "count" (integer), and "items" (array of strings). Set status to "ok", count to 2, and items to ["alpha", "beta"]. Do not wrap the JSON in prose or code fences.',
        workspace: { kind: 'none' },
        criteria: [
          {
            id: 'json_contract',
            kind: 'final_json',
            schema: {
              type: 'object',
              properties: {
                status: { type: 'string', enum: ['ok', 'error'] },
                count: { type: 'integer' },
                items: { type: 'array', items: { type: 'string' } },
              },
              required: ['status', 'count', 'items'],
              additionalProperties: false,
            },
          },
        ],
        tags: ['json'],
      },
      {
        id: 'json-ticket-priority',
        title: 'JSON ticket priority',
        prompt:
          'Return only a JSON object describing the ticket priority with fields: "priority" (one of "low", "medium", "high"), "urgent" (boolean), and "score" (number). Use priority "high", urgent true, and score 0.9.',
        workspace: { kind: 'none' },
        criteria: [
          {
            id: 'json_priority',
            kind: 'final_json',
            schema: {
              type: 'object',
              properties: {
                priority: { type: 'string', enum: ['low', 'medium', 'high'] },
                urgent: { type: 'boolean' },
                score: { type: 'number' },
              },
              required: ['priority', 'urgent', 'score'],
              additionalProperties: false,
            },
          },
        ],
        tags: ['json', 'enum'],
      },
    ],
  },
};

export const BUILTIN_EVAL_PRESET_DEFINITIONS: readonly EvalBuiltinPresetDefinition[] = [
  codeFix,
  instructionFollowing,
  toolUse,
  structuredOutput,
  ...JUDGED_EVAL_PRESET_DEFINITIONS,
  ...WORKFLOWS_EVAL_PRESET_DEFINITIONS,
];

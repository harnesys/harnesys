import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSingleToolCall } from '../../application/tool-approve.ts';
import { deniedToolsList } from '../../application/tool-approve-checkpoint.ts';
import type { ToolCallContext } from '../../application/tool-call.ts';
import type { ToolGuardRule } from '../../domain/tool-guard.ts';
import { editFileTool } from '../../packs/files/edit-file.ts';
import { moveFileTool } from '../../packs/files/move-file.ts';
import { readFileTool } from '../../packs/files/read-file.ts';
import { writeFileTool } from '../../packs/files/write-file.ts';
import type { PermissionMap } from '../../ports/permissions.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { runToolGuards } from './tool-guard.ts';

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'harnesys-tool-guard-'));
  mkdirSync(join(root, 'src/fixtures'), { recursive: true });
  mkdirSync(join(root, 'real'), { recursive: true });
  writeFileSync(join(root, 'src/app.spec.ts'), 'old\n');
  writeFileSync(join(root, 'src/fixtures/a.spec.ts'), 'old\n');
  writeFileSync(join(root, 'src/app.ts'), 'old\n');
  writeFileSync(join(root, 'real/target.ts'), 'old\n');
  symlinkSync(join(root, 'real/target.ts'), join(root, 'link.ts'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function tools(): ToolDefinition[] {
  return [editFileTool(), writeFileTool(), moveFileTool(), readFileTool()];
}

function ctxOf(
  overrides: Partial<ToolCallContext> & { permissions?: PermissionMap } = {},
): ToolCallContext {
  const registry = new Map(tools().map((def) => [def.name, def]));
  return {
    state: {},
    output: undefined,
    paths: { cwd: root, allow: [] },
    toolRegistry: registry,
    signal: new AbortController().signal,
    runId: 'run-1',
    nodeId: 'node-1',
    nodeExecutionId: 'exec-1',
    sessionId: 'session-1',
    ...overrides,
  };
}

const protectSpecs: ToolGuardRule[] = [
  {
    id: 'protect-specs',
    tool: 'edit_*',
    path: '**/*.spec.ts',
    decision: 'deny',
    reason: 'tests are protected',
  },
];

describe('runToolGuards matching', () => {
  test('matches exact tool, tool glob, path glob relative to cwd and symlinks', async () => {
    const exact = await runToolGuards({
      rules: [{ tool: 'edit_file', decision: 'deny', reason: 'no edits' }],
      tool: 'edit_file',
      input: { path: 'src/app.ts' },
      cwd: root,
      pathTargets: [(input) => (input as { path?: string }).path],
    });
    expect(exact?.decision).toBe('deny');
    if (exact?.decision === 'deny') {
      expect(exact.reason).toBe(
        'blocked by guard "edit_file": "edit_file" matches "edit_file" — no edits',
      );
    }

    const glob = await runToolGuards({
      rules: protectSpecs,
      tool: 'edit_file',
      input: { path: 'src/app.spec.ts' },
      cwd: root,
      pathTargets: [(input) => (input as { path?: string }).path],
    });
    expect(glob?.decision).toBe('deny');
    if (glob?.decision === 'deny') {
      expect(glob.reason).toContain('blocked by guard "protect-specs"');
      expect(glob.reason).toContain('"edit_file"');
      expect(glob.reason).toContain('src/app.spec.ts');
      expect(glob.reason).toContain('matches "**/*.spec.ts"');
      expect(glob.reason).toContain('tests are protected');
    }

    const symlinkDenied = await runToolGuards({
      rules: [{ id: 'real-only', tool: '*', path: 'real/**', decision: 'deny' }],
      tool: 'edit_file',
      input: { path: 'link.ts' },
      cwd: root,
      pathTargets: [(input) => (input as { path?: string }).path],
    });
    expect(symlinkDenied?.decision).toBe('deny');
  });

  test('checks every path in multi-path calls and follows first-match order', async () => {
    const multi = await runToolGuards({
      rules: [
        {
          id: 'protect-specs',
          tool: '*',
          path: '**/*.spec.ts',
          decision: 'deny',
          reason: 'tests are protected',
        },
      ],
      tool: 'move_file',
      input: { from: 'src/app.ts', to: 'src/app.spec.ts' },
      cwd: root,
      pathTargets: [
        (input) => {
          const { from, to } = input as { from?: string; to?: string };
          return [from, to].filter((value): value is string => value !== undefined);
        },
      ],
    });
    expect(multi?.decision).toBe('deny');

    const allowFirst: ToolGuardRule[] = [
      { id: 'allow-fixtures', tool: 'edit_*', path: 'src/fixtures/**', decision: 'allow' },
      ...protectSpecs,
    ];
    const allowed = await runToolGuards({
      rules: allowFirst,
      tool: 'edit_file',
      input: { path: 'src/fixtures/a.spec.ts' },
      cwd: root,
      pathTargets: [(input) => (input as { path?: string }).path],
    });
    expect(allowed?.decision).toBe('allow');

    const denyFirst: ToolGuardRule[] = [
      ...protectSpecs,
      { id: 'allow-fixtures', tool: 'edit_*', path: 'src/fixtures/**', decision: 'allow' },
    ];
    const denied = await runToolGuards({
      rules: denyFirst,
      tool: 'edit_file',
      input: { path: 'src/fixtures/a.spec.ts' },
      cwd: root,
      pathTargets: [(input) => (input as { path?: string }).path],
    });
    expect(denied?.decision).toBe('deny');
  });

  test('a path rule does not match a tool without path arguments', async () => {
    const result = await runToolGuards({
      rules: [{ tool: 'echo', path: '**/*.spec.ts', decision: 'deny' }],
      tool: 'echo',
      input: {},
      cwd: root,
    });
    expect(result).toBeUndefined();
  });
});

describe('guard rules in the tool pipeline', () => {
  test('edit_file on a protected spec fails with reason and id, leaves file, records denial', async () => {
    const ctx = ctxOf({ toolGuards: protectSpecs });
    const done = await runSingleToolCall(
      {
        id: 'call-edit-denied',
        name: 'edit_file',
        args: { path: 'src/app.spec.ts', old_string: 'old', new_string: 'new' },
      },
      ctx,
      0,
    );
    expect(done.result.isError).toBe(true);
    expect(String(done.result.result)).toContain('blocked by guard "protect-specs"');
    expect(String(done.result.result)).toContain('tests are protected');
    expect(readFileSync(join(root, 'src/app.spec.ts'), 'utf8')).toBe('old\n');
    expect(deniedToolsList(ctx.state)).toContainEqual({
      tool: 'edit_file',
      reason: String(done.result.result),
    });
  });

  test('write_file, move_file destination and read_file on protected paths are denied', async () => {
    const broad: ToolGuardRule[] = [
      { id: 'protect-specs', tool: '*', path: '**/*.spec.ts', decision: 'deny', reason: 'tests' },
    ];
    const write = await runSingleToolCall(
      { id: 'call-write', name: 'write_file', args: { path: 'src/new.spec.ts', content: 'x' } },
      ctxOf({ toolGuards: broad }),
      0,
    );
    expect(write.result.isError).toBe(true);
    expect(String(write.result.result)).toContain('blocked by guard "protect-specs"');
    expect(existsSync(join(root, 'src/new.spec.ts'))).toBe(false);

    const move = await runSingleToolCall(
      {
        id: 'call-move',
        name: 'move_file',
        args: { from: 'src/app.ts', to: 'src/moved.spec.ts' },
      },
      ctxOf({ toolGuards: broad }),
      1,
    );
    expect(move.result.isError).toBe(true);
    expect(String(move.result.result)).toContain('src/moved.spec.ts');
    expect(existsSync(join(root, 'src/app.ts'))).toBe(true);

    const read = await runSingleToolCall(
      { id: 'call-read', name: 'read_file', args: { path: 'src/app.spec.ts' } },
      ctxOf({ toolGuards: broad }),
      2,
    );
    expect(read.result.isError).toBe(true);
    expect(String(read.result.result)).toContain('blocked by guard "protect-specs"');
  });

  test('tool-only guard blocks a tool call without path', async () => {
    const done = await runSingleToolCall(
      {
        id: 'call-tool',
        name: 'edit_file',
        args: { path: 'src/app.ts', old_string: 'old', new_string: 'new' },
      },
      ctxOf({
        toolGuards: [{ id: 'no-edits', tool: 'edit_file', decision: 'deny', reason: 'read only' }],
      }),
      0,
    );
    expect(done.result.isError).toBe(true);
    expect(String(done.result.result)).toBe(
      'blocked by guard "no-edits": "edit_file" matches "edit_file" — read only',
    );
    expect(readFileSync(join(root, 'src/app.ts'), 'utf8')).toBe('old\n');
  });

  test('allow rule does not bypass explicit permissions', async () => {
    const done = await runSingleToolCall(
      {
        id: 'call-allow-deny',
        name: 'edit_file',
        args: { path: 'src/app.ts', old_string: 'old', new_string: 'new' },
      },
      ctxOf({
        toolGuards: [{ id: 'allow-edits', tool: 'edit_*', decision: 'allow' }],
        permissions: { 'tool:edit_file': 'deny' },
      }),
      0,
    );
    expect(done.result.isError).toBe(true);
    expect(String(done.result.result)).toBe('permission denied: tool:edit_file');
    expect(readFileSync(join(root, 'src/app.ts'), 'utf8')).toBe('old\n');
  });

  test('allow exception permits the call and an agent without guards behaves as before', async () => {
    const guarded = await runSingleToolCall(
      {
        id: 'call-fixture-allow',
        name: 'edit_file',
        args: { path: 'src/fixtures/a.spec.ts', old_string: 'old', new_string: 'guarded' },
      },
      ctxOf({
        toolGuards: [
          { id: 'allow-fixtures', tool: 'edit_*', path: 'src/fixtures/**', decision: 'allow' },
          ...protectSpecs,
        ],
        permissions: { 'tool:edit_file': 'allow' },
      }),
      0,
    );
    expect(guarded.result.isError).toBe(false);
    expect(readFileSync(join(root, 'src/fixtures/a.spec.ts'), 'utf8')).toBe('guarded\n');

    const unguarded = await runSingleToolCall(
      {
        id: 'call-no-guards',
        name: 'edit_file',
        args: { path: 'src/app.ts', old_string: 'old', new_string: 'unguarded' },
      },
      ctxOf({ permissions: { 'tool:edit_file': 'allow' } }),
      1,
    );
    expect(unguarded.result.isError).toBe(false);
    expect(readFileSync(join(root, 'src/app.ts'), 'utf8')).toBe('unguarded\n');
  });
});

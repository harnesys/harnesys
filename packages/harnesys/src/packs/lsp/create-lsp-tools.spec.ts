import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { LspPort } from '../../ports/lsp.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { createLspTools, LSP_ACTIONS } from './create-lsp-tools.ts';
import { lspCapability } from './index.ts';

const ROOT = realpathSync(mkdtempSync(join(tmpdir(), 'harnesys-lsp-')));
afterAll(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

function makeFake(overrides: Partial<LspPort> = {}) {
  const calls: Array<{ method: string; request: unknown }> = [];
  const lsp: LspPort = {
    diagnostics: async (request) => {
      calls.push({ method: 'diagnostics', request });
      return [
        {
          path: request.path,
          line: 0,
          character: 0,
          endLine: 0,
          endCharacter: 1,
          severity: 'error',
          message: 'boom',
        },
      ];
    },
    definition: async (request) => {
      calls.push({ method: 'definition', request });
      return [
        {
          path: request.path,
          line: request.line,
          character: request.character,
          endLine: request.line,
          endCharacter: request.character,
        },
      ];
    },
    references: async (request) => {
      calls.push({ method: 'references', request });
      return [
        {
          path: request.path,
          line: request.line,
          character: request.character,
          endLine: request.line,
          endCharacter: request.character,
        },
      ];
    },
    hover: async (request) => {
      calls.push({ method: 'hover', request });
      return { contents: 'const x: number' };
    },
    completion: async () => {
      throw new Error('unused');
    },
    resolveCompletion: async () => {
      throw new Error('unused');
    },
    ...overrides,
  };
  return { lsp, calls };
}

function toolOf(lsp: LspPort): ToolDefinition {
  const created = createLspTools(lsp);
  expect(created.map((entry) => entry.name)).toEqual(['lsp']);
  const found = created.find((entry) => entry.name === 'lsp');
  if (found === undefined) {
    throw new Error('lsp tool was not created');
  }
  return found;
}

function context(): ToolContext {
  return {
    cwd: ROOT,
    paths: { allow: [ROOT] },
  } as ToolContext;
}

describe('lsp pack tool', () => {
  test('declares one read-only merged tool in the catalog meta', () => {
    expect(lspCapability.meta.tools.map((entry) => entry.name)).toEqual(['lsp']);
    expect(lspCapability.description).toContain('lsp');
    expect(lspCapability.description).not.toContain('lsp_');
    const tool = toolOf(makeFake().lsp);
    expect(tool.group).toBe('lsp');
    expect(tool.sideEffect).toBe('read');
    expect(tool.operations).toEqual(['fs.read']);
    const schema = tool.input as {
      required?: string[];
      properties?: { action?: { enum?: string[] } };
    };
    expect(schema.properties?.action?.enum).toEqual([...LSP_ACTIONS]);
    expect(schema.required).toEqual(['action', 'path']);
  });

  test('action diagnostics forwards the canonical path and roots without a position', async () => {
    const { lsp, calls } = makeFake();
    const tool = toolOf(lsp);
    const result = await tool.execute({ action: 'diagnostics', path: 'src/app.ts' }, context());
    expect(result).toEqual([
      {
        path: join(ROOT, 'src/app.ts'),
        line: 0,
        character: 0,
        endLine: 0,
        endCharacter: 1,
        severity: 'error',
        message: 'boom',
      },
    ]);
    expect(calls).toEqual([
      {
        method: 'diagnostics',
        request: {
          cwd: ROOT,
          path: join(ROOT, 'src/app.ts'),
          roots: [ROOT],
        },
      },
    ]);
  });

  test('positional actions forward 0-based line and character to the matching LSP method', async () => {
    const cases = [
      ['definition', 'definition'],
      ['references', 'references'],
      ['hover', 'hover'],
    ] as const;
    for (const [action, method] of cases) {
      const { lsp, calls } = makeFake();
      const tool = toolOf(lsp);
      const result = await tool.execute(
        { action, path: 'src/app.ts', line: 3, character: 7 },
        context(),
      );
      expect(calls).toEqual([
        {
          method,
          request: {
            cwd: ROOT,
            path: join(ROOT, 'src/app.ts'),
            line: 3,
            character: 7,
            roots: [ROOT],
          },
        },
      ]);
      if (action === 'hover') {
        expect(result).toEqual({ contents: 'const x: number' });
      } else {
        expect(result).toEqual([
          {
            path: join(ROOT, 'src/app.ts'),
            line: 3,
            character: 7,
            endLine: 3,
            endCharacter: 7,
          },
        ]);
      }
    }
  });

  test('unknown action is rejected with the valid action list and calls no LSP method', async () => {
    const { lsp, calls } = makeFake();
    const tool = toolOf(lsp);
    await expect(tool.execute({ action: 'rename', path: 'src/app.ts' }, context())).rejects.toThrow(
      /unknown action: "rename"; valid actions: diagnostics, definition, references, hover/,
    );
    expect(calls).toHaveLength(0);
  });

  test('positional actions require integer non-negative line and character', async () => {
    const { lsp, calls } = makeFake();
    const tool = toolOf(lsp);
    for (const input of [
      { action: 'definition', path: 'src/app.ts' },
      { action: 'references', path: 'src/app.ts', line: -1, character: 0 },
      { action: 'hover', path: 'src/app.ts', line: 1.5, character: 0 },
    ]) {
      await expect(tool.execute(input, context())).rejects.toThrow(
        /requires line and character as 0-based non-negative integers/,
      );
    }
    expect(calls).toHaveLength(0);
  });

  test('schema enforces action enum, required path, and non-negative integer positions', () => {
    const tool = toolOf(makeFake().lsp);
    expect(validateToolInput(tool.input, { action: 'diagnostics', path: 'a.ts' }).ok).toBe(true);
    expect(
      validateToolInput(tool.input, { action: 'definition', path: 'a.ts', line: 0, character: 0 })
        .ok,
    ).toBe(true);
    expect(validateToolInput(tool.input, { action: 'rename', path: 'a.ts' }).ok).toBe(false);
    expect(validateToolInput(tool.input, { action: 'diagnostics' }).ok).toBe(false);
    expect(
      validateToolInput(tool.input, { action: 'definition', path: 'a.ts', line: -1, character: 0 })
        .ok,
    ).toBe(false);
  });

  test('propagates language server errors unchanged', async () => {
    const { lsp } = makeFake({
      hover: async () => {
        throw new Error('no lsp server for .ts; configure one in Settings → LSP');
      },
    });
    const tool = toolOf(lsp);
    await expect(
      tool.execute({ action: 'hover', path: 'src/app.ts', line: 0, character: 0 }, context()),
    ).rejects.toThrow('no lsp server for .ts; configure one in Settings → LSP');
  });

  test('file access gate checks the read action on the requested path', async () => {
    const tool = toolOf(makeFake().lsp);
    const decision = await tool.gate?.(
      { action: 'diagnostics', path: 'secret.txt' },
      {
        cwd: ROOT,
        fileAccess: () => ({ decision: 'deny', reason: 'outside allowed roots' }),
      },
    );
    expect(decision).toEqual({ decision: 'deny', reason: 'outside allowed roots' });
    await expect(
      tool.execute({ action: 'diagnostics', path: 'secret.txt' }, {
        cwd: ROOT,
        paths: { allow: [] },
        fileAccess: () => ({ decision: 'deny', reason: 'outside allowed roots' }),
      } as ToolContext),
    ).rejects.toThrow('File access denied: secret.txt (outside allowed roots)');
  });
});

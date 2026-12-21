import { ensureFileAccessAsync, fileAccessGate } from '../../adapters/actions/file-guard.ts';
import type { LspPort } from '../../ports/lsp.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';

export const LSP_RUN_ROOT_GUIDANCE =
  "for a file in another project or a shared source, run that project's own checker from its directory instead, e.g. shell `cd <that dir> && npx tsc --noEmit`";

export const LSP_RUN_ROOT_NOTE = `The language server is rooted at the run root: files outside it are rejected — ${LSP_RUN_ROOT_GUIDANCE}.`;

function lspRoots(ctx: ToolContext): string[] {
  return ctx.fileAccess ? [ctx.cwd] : ctx.paths.allow;
}

export function createLspTools(lsp: LspPort): ToolDefinition[] {
  return [
    tool('lsp_diagnostics', {
      group: 'lsp',
      description: `Language-server diagnostics for a file (errors/warnings) from configured language servers and linters (org LSP config or enabled plugins). Line/character are 0-based in other lsp_* tools. ${LSP_RUN_ROOT_NOTE}`,
      operations: ['fs.read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'File path relative to the run root or absolute',
          },
        },
        required: ['path'],
      },
      gate: fileAccessGate('read', (input) => (input as { path?: string }).path),
      async execute(input, ctx) {
        const parsed = input as {
          path: string;
        };
        const canonical = await ensureFileAccessAsync(ctx, parsed.path, 'read');
        return lsp.diagnostics({ cwd: ctx.cwd, path: canonical, roots: lspRoots(ctx) });
      },
    }),
    tool('lsp_definition', {
      group: 'lsp',
      description: `Go to definition via LSP. line and character are 0-based. ${LSP_RUN_ROOT_NOTE}`,
      operations: ['fs.read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          line: { type: 'integer', minimum: 0 },
          character: { type: 'integer', minimum: 0 },
        },
        required: ['path', 'line', 'character'],
      },
      gate: fileAccessGate('read', (input) => (input as { path?: string }).path),
      async execute(input, ctx) {
        const parsed = input as {
          path: string;
          line: number;
          character: number;
        };
        const canonical = await ensureFileAccessAsync(ctx, parsed.path, 'read');
        return lsp.definition({
          cwd: ctx.cwd,
          path: canonical,
          line: parsed.line,
          character: parsed.character,
          roots: lspRoots(ctx),
        });
      },
    }),
    tool('lsp_references', {
      group: 'lsp',
      description: `Find references via LSP. line and character are 0-based. ${LSP_RUN_ROOT_NOTE}`,
      operations: ['fs.read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          line: { type: 'integer', minimum: 0 },
          character: { type: 'integer', minimum: 0 },
        },
        required: ['path', 'line', 'character'],
      },
      gate: fileAccessGate('read', (input) => (input as { path?: string }).path),
      async execute(input, ctx) {
        const parsed = input as {
          path: string;
          line: number;
          character: number;
        };
        const canonical = await ensureFileAccessAsync(ctx, parsed.path, 'read');
        return lsp.references({
          cwd: ctx.cwd,
          path: canonical,
          line: parsed.line,
          character: parsed.character,
          roots: lspRoots(ctx),
        });
      },
    }),
    tool('lsp_hover', {
      group: 'lsp',
      description: `Hover / type info via LSP. line and character are 0-based. ${LSP_RUN_ROOT_NOTE}`,
      operations: ['fs.read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          line: { type: 'integer', minimum: 0 },
          character: { type: 'integer', minimum: 0 },
        },
        required: ['path', 'line', 'character'],
      },
      gate: fileAccessGate('read', (input) => (input as { path?: string }).path),
      async execute(input, ctx) {
        const parsed = input as {
          path: string;
          line: number;
          character: number;
        };
        const canonical = await ensureFileAccessAsync(ctx, parsed.path, 'read');
        return lsp.hover({
          cwd: ctx.cwd,
          path: canonical,
          line: parsed.line,
          character: parsed.character,
          roots: lspRoots(ctx),
        });
      },
    }),
  ];
}

import { ensureFileAccessAsync, fileAccessGate } from '../../adapters/actions/file-guard.ts';
import type { LspPort } from '../../ports/lsp.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';

export const LSP_RUN_ROOT_GUIDANCE =
  "for a file in another project or a shared source, run that project's own checker from its directory instead, e.g. shell `cd <that dir> && npx tsc --noEmit`";

export const LSP_RUN_ROOT_NOTE = `The language server is rooted at the run root: files outside it are rejected — ${LSP_RUN_ROOT_GUIDANCE}.`;

export const LSP_ACTIONS = ['diagnostics', 'definition', 'references', 'hover'] as const;
export type LspAction = (typeof LSP_ACTIONS)[number];

function lspRoots(ctx: ToolContext): string[] {
  return ctx.fileAccess ? [ctx.cwd] : ctx.paths.allow;
}

function hasAction(value: unknown): value is LspAction {
  return typeof value === 'string' && (LSP_ACTIONS as readonly unknown[]).includes(value);
}

function shown(value: unknown): string {
  return JSON.stringify(value) ?? String(value);
}

function invalidActionError(action: unknown): string {
  return `unknown action: ${shown(action)}; valid actions: ${LSP_ACTIONS.join(', ')}. Use "diagnostics" for a file's errors and warnings, or "definition" / "references" / "hover" with 0-based line and character.`;
}

function requirePath(action: LspAction, path: unknown): string {
  if (typeof path !== 'string') {
    throw new Error(
      `lsp action "${action}" requires path (string): a file path relative to the run root or absolute.`,
    );
  }
  return path;
}

function requirePosition(
  action: Exclude<LspAction, 'diagnostics'>,
  line: unknown,
  character: unknown,
): { line: number; character: number } {
  if (
    typeof line !== 'number' ||
    !Number.isInteger(line) ||
    line < 0 ||
    typeof character !== 'number' ||
    !Number.isInteger(character) ||
    character < 0
  ) {
    throw new Error(
      `lsp action "${action}" requires line and character as 0-based non-negative integers (got line ${shown(line)}, character ${shown(character)}).`,
    );
  }
  return { line, character };
}

export function createLspTools(lsp: LspPort): ToolDefinition[] {
  const lspPath = (input: unknown): string | undefined => (input as { path?: string }).path;
  return [
    tool('lsp', {
      group: 'lsp',
      description: `Language server queries by action. action "diagnostics": errors/warnings for a file from configured language servers and linters (org LSP config or enabled plugins). action "definition": go to definition. action "references": find references. action "hover": hover / type info. line and character are 0-based and required for definition, references and hover. ${LSP_RUN_ROOT_NOTE}`,
      operations: ['fs.read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...LSP_ACTIONS],
            description:
              'diagnostics = errors/warnings for path; definition = go to definition; references = find references; hover = hover / type info. definition, references and hover require line and character.',
          },
          path: {
            type: 'string',
            description: 'File path relative to the run root or absolute',
          },
          line: {
            type: 'integer',
            minimum: 0,
            description: '0-based line for definition, references and hover.',
          },
          character: {
            type: 'integer',
            minimum: 0,
            description: '0-based character for definition, references and hover.',
          },
        },
        required: ['action', 'path'],
      },
      gate: fileAccessGate('read', lspPath),
      pathTargets: [lspPath],
      async execute(input, ctx) {
        const parsed = input as {
          action?: unknown;
          path?: unknown;
          line?: unknown;
          character?: unknown;
        };
        if (!hasAction(parsed.action)) {
          throw new Error(invalidActionError(parsed.action));
        }
        const action = parsed.action;
        const rawPath = requirePath(action, parsed.path);
        if (action === 'diagnostics') {
          const canonical = await ensureFileAccessAsync(ctx, rawPath, 'read');
          return lsp.diagnostics({ cwd: ctx.cwd, path: canonical, roots: lspRoots(ctx) });
        }
        const { line, character } = requirePosition(action, parsed.line, parsed.character);
        const canonical = await ensureFileAccessAsync(ctx, rawPath, 'read');
        const request = {
          cwd: ctx.cwd,
          path: canonical,
          line,
          character,
          roots: lspRoots(ctx),
        };
        if (action === 'definition') {
          return lsp.definition(request);
        }
        if (action === 'references') {
          return lsp.references(request);
        }
        return lsp.hover(request);
      },
    }),
  ];
}

import { definePack } from '../../domain/pack.ts';
import type { LspPort } from '../../ports/lsp.ts';
import { createLspTools, LSP_RUN_ROOT_NOTE } from './create-lsp-tools.ts';
export interface LspCapabilityPorts {
  lsp: LspPort;
}
export const lspCapability = definePack<LspCapabilityPorts, Record<string, unknown>>({
  name: 'lsp',
  version: '1.0.0',
  description: `Language server tools for configured language servers and linters: lsp with actions diagnostics, definition, references and hover. ${LSP_RUN_ROOT_NOTE}`,
  icon: 'lsp',
  meta: {
    tools: [
      {
        name: 'lsp',
        description:
          'Language-server diagnostics, definition, references and hover by action; line and character are 0-based.',
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({ tools: createLspTools(ctx.ports.lsp) }),
});

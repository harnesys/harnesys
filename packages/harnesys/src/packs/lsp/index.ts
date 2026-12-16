import { definePack } from '../../domain/pack.ts';
import type { LspPort } from '../../ports/lsp.ts';
import { createLspTools, LSP_RUN_ROOT_NOTE } from './create-lsp-tools.ts';
export interface LspCapabilityPorts {
  lsp: LspPort;
}
export const lspCapability = definePack<LspCapabilityPorts, Record<string, unknown>>({
  name: 'lsp',
  version: '1.0.0',
  description: `Language server tools for configured language servers and linters: lsp_diagnostics / lsp_definition / lsp_references / lsp_hover. ${LSP_RUN_ROOT_NOTE}`,
  icon: 'lsp',
  meta: {
    tools: [
      {
        name: 'lsp_diagnostics',
        description:
          'Language-server diagnostics for a file from configured language servers and linters.',
      },
      {
        name: 'lsp_definition',
        description: 'Go to definition via LSP.',
      },
      {
        name: 'lsp_references',
        description: 'Find references via LSP.',
      },
      {
        name: 'lsp_hover',
        description: 'Hover / type info via LSP.',
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({ tools: createLspTools(ctx.ports.lsp) }),
});

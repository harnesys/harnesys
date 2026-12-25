import { definePack } from '../../domain/pack.ts';
import type { McpManagePort } from '../../ports/mcp-manage.ts';
import { createMcpTools } from './create-mcp-tools.ts';
export interface McpCapabilityPorts {
  mcp: McpManagePort;
}
export const mcpCapability = definePack<McpCapabilityPorts, Record<string, unknown>>({
  name: 'mcp',
  version: '1.0.0',
  description: 'MCP server management: mcp with action list / connect / check / toggle / remove',
  icon: 'plug',
  meta: {
    tools: [
      {
        name: 'mcp',
        description:
          'Manage org-level MCP servers by action: list (config, cached connection status/connectedAt, tools and lastCheck { at, connected, error? }; mcp action check refreshes it), connect (register or replace a server, probe it and return its tools), check (fresh health probe), toggle (enable or disable a server) or remove (delete an entry; returns { removed }).',
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: createMcpTools({ mcp: ctx.ports.mcp, resolveScope: () => ctx.scope }),
  }),
});

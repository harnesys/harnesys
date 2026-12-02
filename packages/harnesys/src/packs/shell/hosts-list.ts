import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';

export type RemoteHostState = 'idle' | 'connecting' | 'connected' | 'error';

export interface RemoteHostEntry {
  name: string;
  host: string;
  port: number;
  username: string;
  state: RemoteHostState;
  fleetNode: boolean;
}

export type RemoteHostListProvider = () => RemoteHostEntry[] | Promise<RemoteHostEntry[]>;

export function hostsListTool(provider: RemoteHostListProvider): ToolDefinition {
  return tool('hosts_list', {
    description:
      'List this organization\'s registered SSH hosts: the exact connection name, address, port, username, last-known connection state, and whether the host is a fleet node. Use the name as target {kind:"ssh",host:"<name>"} for shell, terminal_spawn and port_forward, and as host for remote_copy. An empty list means no hosts are registered; the owner adds, trusts, edits, provisions, updates, restarts and removes hosts in Settings → Hosts. An SSH source on a host that is not a fleet node supports only files and terminal, not git, LSP, knowledge or agent runs.',
    operations: ['read'],
    sideEffect: 'read',
    input: { type: 'object', properties: {} },
    async execute() {
      return { hosts: await provider() };
    },
  });
}

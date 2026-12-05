export interface OperationLabel {
  label: string;
  description: string;
}

const OPERATION_LABELS: Record<string, OperationLabel> = {
  'fs.read': { label: 'File reads', description: 'Read files' },
  'fs.write': {
    label: 'File writes',
    description: 'Allows writes only where source access is set to Write',
  },
  process: {
    label: 'Shell',
    description: 'Run commands within the selected execution environment',
  },
  network: { label: 'Network', description: 'Fetch pages and call APIs' },
  mcp: { label: 'MCP tools', description: 'Tools from connected MCP servers' },
  mcp_manage: {
    label: 'MCP server management',
    description: 'Add, remove, and configure MCP servers',
  },
  agents: { label: 'Create agents', description: 'Add agents and subagents to the project' },
  read: {
    label: 'Read-only tools',
    description: 'Org directory, thread history, sources and host lists',
  },
  write: {
    label: 'Editing and admin tools',
    description: 'Agents, teams, members, units, escalation rules, sources and threads',
  },
};

export function isKnownOperation(op: string): boolean {
  return Object.hasOwn(OPERATION_LABELS, op);
}

export function operationLabel(op: string): OperationLabel {
  return OPERATION_LABELS[op] ?? { label: op, description: '' };
}

import { parseToolPolicyKey } from 'harnesys/domain';

export interface OperationLabel {
  label: string;
  description: string;
}

function humanizeToolName(name: string): string {
  const spaced = name.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  const trimmed = spaced.trim();
  if (trimmed.length === 0) {
    return name;
  }
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function toolLabel(name: string): string {
  if (name === 'mcp') {
    return 'MCP';
  }
  if (name.startsWith('mcp_')) {
    return `MCP ${name.slice(4).replace(/_/g, ' ')}`;
  }
  return humanizeToolName(name);
}

export function isKnownOperation(op: string): boolean {
  return parseToolPolicyKey(op) !== undefined;
}

export function operationLabel(op: string): OperationLabel {
  const parsed = parseToolPolicyKey(op);
  if (parsed === undefined) {
    return { label: op, description: 'Legacy rule key' };
  }
  const tool = toolLabel(parsed.tool);
  if (parsed.kind === 'action' && parsed.action !== undefined) {
    return {
      label: `${tool} · ${parsed.action}`,
      description: `Allows ${parsed.action} on ${parsed.tool} without asking`,
    };
  }
  return {
    label: tool,
    description: `Allows ${parsed.tool} without asking`,
  };
}

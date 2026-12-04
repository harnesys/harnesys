import type { ToolDefinition } from 'harnesys';
import { THREADS_HISTORY_TOOL } from 'harnesys';

const INVENTORY_HOST_TOOLS: readonly ToolDefinition[] = [
  {
    name: THREADS_HISTORY_TOOL,
    description:
      'Read older conversational messages of this thread before the current window (host run-context tool).',
    group: 'host',
    operations: ['read'],
    sideEffect: 'read',
    input: { type: 'object', properties: {} },
    execute: () => ({ error: 'inventory-only' }),
  },
];

export function withInventoryHostTools(
  baseRegistry: Map<string, ToolDefinition>,
): Map<string, ToolDefinition> {
  const registry = new Map(baseRegistry);
  for (const tool of INVENTORY_HOST_TOOLS) {
    if (!registry.has(tool.name)) {
      registry.set(tool.name, tool);
    }
  }
  return registry;
}

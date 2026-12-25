export const SANDBOX_DENIED_STATE_TOOLS: readonly string[] = [];
export const SANDBOX_DENIED_STATE_TOOL_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  pin: ['set', 'remove'],
  plan: ['save', 'item_update', 'delete'],
};
export function isSandboxDeniedStateCall(name: string, input: unknown): boolean {
  if (SANDBOX_DENIED_STATE_TOOLS.includes(name)) {
    return true;
  }
  const actions = SANDBOX_DENIED_STATE_TOOL_ACTIONS[name];
  if (actions === undefined) {
    return false;
  }
  const action =
    typeof input === 'object' && input !== null && !Array.isArray(input)
      ? (input as { action?: unknown }).action
      : undefined;
  return typeof action === 'string' && actions.includes(action);
}

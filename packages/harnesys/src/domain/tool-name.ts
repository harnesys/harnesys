export const CC_TOOL_ALIASES: Record<string, string> = {
  Read: 'read_file',
  Write: 'write_file',
  Edit: 'edit_file',
  Glob: 'glob',
  Grep: 'grep',
  LS: 'list_dir',
  Bash: 'shell',
  WebFetch: 'fetch',
};
export const PLANNED_CC_TOOLS: Record<string, string> = {
  TodoWrite: 'plan pack analog planned',
  WebSearch: 'analog planned',
  NotebookRead: 'analog planned',
  NotebookEdit: 'analog planned',
  KillShell: 'analog planned',
  BashOutput: 'analog planned',
  Task: 'agents_spawn semantics differ; unsupported',
};
export function resolveToolAlias(name: string): string {
  return CC_TOOL_ALIASES[name] ?? name;
}
export function canonicalToolNames(raw: unknown): { tools: string[] } | { error: string } {
  if (!Array.isArray(raw)) {
    return { error: 'must be an array of exact tool names' };
  }
  const tools: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string' || entry.trim() === '') {
      return { error: 'must contain only non-empty tool names' };
    }
    const name = resolveToolAlias(entry.trim());
    if (seen.has(name)) {
      continue;
    }
    seen.add(name);
    tools.push(name);
  }
  return { tools };
}
export function mcpToolPrefix(serverId: string, toolPrefix?: string): string {
  return toolPrefix ?? `${serverId}__`;
}

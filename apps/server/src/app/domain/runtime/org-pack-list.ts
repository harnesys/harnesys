const ORG_PACK_NAMES: readonly string[] = [
  'core',
  'files',
  'image',
  'decision',
  'shell',
  'web',
  'lsp',
  'agents',
  'automations',
  'mcp',
  'plan',
  'threads',
  'issues',
  'directory',
  'org-admin',
  'manager',
  'dashboards',
  'pin-memory',
  'semantic-memory',
  'knowledge-memory',
  'skills',
  'sources',
  'signals',
  'workflows',
];

const HOST_WIRED_PACKS: ReadonlySet<string> = new Set([
  'core',
  'files',
  'image',
  'decision',
  'shell',
  'web',
  'lsp',
  'agents',
  'automations',
  'mcp',
  'plan',
  'threads',
  'issues',
  'directory',
  'org-admin',
  'manager',
  'dashboards',
  'pin-memory',
  'semantic-memory',
  'knowledge-memory',
  'skills',
  'sources',
  'signals',
  'workflows',
]);

export function orgPackNames(): string[] {
  return [...ORG_PACK_NAMES];
}

export function isHostWired(packName: string): boolean {
  return HOST_WIRED_PACKS.has(packName);
}

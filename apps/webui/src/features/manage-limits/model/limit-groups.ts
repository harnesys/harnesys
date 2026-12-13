import type { CapacityEntry } from '@harnesys/contracts';

export interface LimitScopeRow {
  entry: CapacityEntry;
  depth: 0 | 1;
}

export interface LimitGroup {
  id: 'organization' | 'boards' | 'agents' | 'providers';
  label: string;
  emptyText: string;
  rows: LimitScopeRow[];
}

export interface LimitTables {
  runs: LimitGroup[];
  llm: LimitGroup[];
}

export function limitTables(items: readonly CapacityEntry[]): LimitTables {
  const organization: LimitScopeRow[] = [];
  const boards: LimitScopeRow[] = [];
  const agents: LimitScopeRow[] = [];
  const providers: LimitScopeRow[] = [];
  for (const entry of items) {
    if (entry.scale === 'llm') {
      providers.push({ entry, depth: entry.scopeKind === 'model' ? 1 : 0 });
      continue;
    }
    if (entry.scopeKind === 'organization') {
      organization.push({ entry, depth: 0 });
      continue;
    }
    if (entry.scopeKind === 'agent') {
      agents.push({ entry, depth: 0 });
      continue;
    }
    boards.push({ entry, depth: entry.scopeKind === 'column' ? 1 : 0 });
  }
  return {
    runs: [
      {
        id: 'organization',
        label: 'Organization',
        emptyText: 'The organization scope is not available.',
        rows: organization,
      },
      {
        id: 'boards',
        label: 'Boards and columns',
        emptyText: 'No boards yet. Board and column limits are edited in board settings.',
        rows: boards,
      },
      {
        id: 'agents',
        label: 'Agents',
        emptyText: 'No agents in this organization yet.',
        rows: agents,
      },
    ],
    llm: [
      {
        id: 'providers',
        label: 'Providers and models',
        emptyText:
          'No providers configured. Add a provider in Settings → Providers to cap LLM calls.',
        rows: providers,
      },
    ],
  };
}

export function hasConfiguredLimit(items: readonly CapacityEntry[]): boolean {
  return items.some((entry) => entry.limit !== null);
}

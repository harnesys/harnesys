import { useQuery } from '@tanstack/react-query';
import { searchThreadMessages } from '@/shared/api';
import { useOrgId } from '@/shared/config/location';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { useDebouncedValue } from '@/shared/lib/use-debounced-value';

const DEBOUNCE_MS = 200;

export function useThreadSearch(threadId: string, query: string) {
  const orgId = useOrgId() ?? '';
  const debounced = useDebouncedValue(query.trim(), DEBOUNCE_MS);
  const enabled = Boolean(threadId) && isSearchableQuery(debounced);
  const result = useQuery({
    queryKey: ['orgs', orgId, 'threads', threadId, 'search', debounced] as const,
    queryFn: () => searchThreadMessages(threadId, debounced),
    enabled,
    staleTime: 5_000,
  });
  return { debounced, enabled, ...result };
}

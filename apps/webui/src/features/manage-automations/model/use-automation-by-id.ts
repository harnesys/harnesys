import { useQuery } from '@tanstack/react-query';
import {
  type ClientAutomation,
  toClientAutomation,
  useAutomationStore,
} from '@/entities/automation';
import { deskAutomationsQueryKey } from '@/features/desk';
import { archivedAutomationsQuery, listAutomations } from '@/shared/api/automations';

export function useAutomationById(
  orgId: string,
  automationId: string,
): {
  automation: ClientAutomation | null;
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
} {
  const enabled = Boolean(orgId && automationId);
  const stored = useAutomationStore(
    (state) => state.items.find((item) => item.id === automationId) ?? null,
  );
  const activeQuery = useQuery({
    queryKey: deskAutomationsQueryKey(orgId),
    queryFn: () => listAutomations(orgId),
    enabled: enabled && stored === null,
  });
  const activeRow = activeQuery.data?.find((item) => item.id === automationId);
  const activeAutomation = activeRow ? toClientAutomation(activeRow) : null;
  const archivedQuery = useQuery({
    ...archivedAutomationsQuery(orgId),
    enabled: enabled && stored === null && activeQuery.isSuccess && activeAutomation === null,
  });
  const archivedRow = archivedQuery.data?.find((item) => item.id === automationId);
  const archivedAutomation = archivedRow ? toClientAutomation(archivedRow) : null;
  const automation = stored ?? activeAutomation ?? archivedAutomation;
  const isLoading =
    enabled &&
    automation === null &&
    (activeQuery.isPending ||
      (activeQuery.isSuccess && activeAutomation === null && archivedQuery.isPending));
  const error = activeQuery.error ?? archivedQuery.error ?? null;
  const retry = () => {
    void activeQuery.refetch();
    if (archivedQuery.isEnabled) {
      void archivedQuery.refetch();
    }
  };
  return { automation, isLoading, error, retry };
}

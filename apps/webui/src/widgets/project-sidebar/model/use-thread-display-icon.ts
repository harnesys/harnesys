import { useQuery } from '@tanstack/react-query';
import { useAutomationStore } from '@/entities/automation';
import { automationKindsQuery } from '@/shared/api/automations';

export interface ThreadDisplayIcon {
  icon: string | null;
  color: string | null;
}

/** Resolves an automation thread's icon/color from its trigger kind when the thread has none stored. */
export function useThreadDisplayIcon(thread: {
  id: string;
  orgId?: string;
  origin?: string;
  icon?: string | null;
  color?: string | null;
}): ThreadDisplayIcon {
  const automation = useAutomationStore((state) =>
    state.items.find((item) => item.projectId === thread.orgId && item.threadId === thread.id),
  );
  const needsKind = thread.origin === 'automation' && !thread.icon && automation !== undefined;
  const kinds = useQuery({
    ...automationKindsQuery(thread.orgId ?? ''),
    enabled: Boolean(thread.orgId) && needsKind,
  });
  const kind = needsKind ? kinds.data?.find((item) => item.kind === automation.kind) : undefined;
  return {
    icon: thread.icon ?? kind?.icon ?? null,
    color: thread.color ?? (kind?.color ? kind.color : null),
  };
}

import {
  type InboxItem,
  type InboxItemKind,
  InboxItemKindSchema,
  type InboxStatus,
} from '@harnesys/contracts';
import {
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  applyAllNotificationsRead,
  applyNotificationDeleted,
  applyNotificationRead,
} from '@/features/desk/model/patch-inbox';
import {
  deleteInboxNotification,
  inboxInfiniteQuery,
  inboxQuery,
  inboxScopeKey,
  markAllInboxRead,
  markInboxNotificationRead,
  setInboxApprovalArchived,
  setInboxNotificationArchived,
} from '@/shared/api/inbox';
import { useOrgId } from '@/shared/config/location';
import { toast } from '@/shared/ui/toast';
import { inboxItemArchiveTarget } from '@/widgets/project-sidebar/model/inbox-events';

export function useInboxItems(
  kind: InboxItemKind | undefined,
  status: InboxStatus,
  options: { archived?: boolean } = {},
) {
  const orgId = useOrgId() ?? '';
  return useInfiniteQuery(
    inboxInfiniteQuery(orgId, { kind, status, ...(options.archived ? { archived: true } : {}) }),
  );
}

export function useInboxUnread(orgId: string, kind?: InboxItemKind) {
  return useQuery(inboxQuery(orgId, { kind, status: 'unread', limit: 1 }));
}

export function useInboxUnreadByKind(orgId: string): Record<InboxItemKind, number> {
  const kinds = InboxItemKindSchema.options;
  const results = useQueries({
    queries: kinds.map((kind) => inboxQuery(orgId, { kind, status: 'unread', limit: 1 })),
  });
  const counts = {} as Record<InboxItemKind, number>;
  kinds.forEach((kind, index) => {
    counts[kind] = results[index]?.data?.unread ?? 0;
  });
  return counts;
}

export function useMarkInboxRead() {
  const orgId = useOrgId() ?? '';
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) => markInboxNotificationRead(orgId, itemId),
    onSuccess: (_response, itemId) => {
      applyNotificationRead(queryClient, orgId, itemId);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: inboxScopeKey(orgId) });
    },
  });
}

export function useDeleteInboxNotification() {
  const orgId = useOrgId() ?? '';
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) => deleteInboxNotification(orgId, itemId),
    onSuccess: (_response, itemId) => {
      applyNotificationDeleted(queryClient, orgId, itemId);
    },
    onError: (error) => {
      toast.add({
        title: 'Could not delete notification',
        description: error instanceof Error ? error.message : 'try again',
        type: 'error',
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: inboxScopeKey(orgId) });
    },
  });
}

export function useSetInboxArchived() {
  const orgId = useOrgId() ?? '';
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ item, archived }: { item: InboxItem; archived: boolean }) => {
      const target = inboxItemArchiveTarget(item);
      return target.kind === 'approval'
        ? setInboxApprovalArchived(orgId, target.id, archived)
        : setInboxNotificationArchived(orgId, target.id, archived);
    },
    onError: (error, { archived }) => {
      toast.add({
        title: archived ? 'Could not archive inbox item' : 'Could not restore inbox item',
        description: error instanceof Error ? error.message : 'try again',
        type: 'error',
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: inboxScopeKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: ['approvals', orgId] });
    },
  });
}

export function useMarkAllInboxRead() {
  const orgId = useOrgId() ?? '';
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => markAllInboxRead(orgId),
    onSuccess: (response) => {
      applyAllNotificationsRead(queryClient, orgId);
      toast.add({
        title: response.updated === 0 ? 'Nothing to mark' : 'Inbox updated',
        description:
          response.updated === 0
            ? 'Personal notifications were already read.'
            : `Marked ${response.updated} ${response.updated === 1 ? 'notification' : 'notifications'} as read.`,
        type: 'success',
      });
    },
    onError: (error) => {
      toast.add({
        title: 'Could not mark notifications read',
        description: error instanceof Error ? error.message : 'try again',
        type: 'error',
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: inboxScopeKey(orgId) });
    },
  });
}

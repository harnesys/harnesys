import type { InboxItem, InboxItemKind, InboxStatus } from '@harnesys/contracts';
import {
  AtSignIcon,
  BotIcon,
  Building2Icon,
  ChevronRightIcon,
  InboxIcon,
  InfoIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
  UserPlusIcon,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { useOrgId } from '@/shared/config/location';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/shared/ui/empty';
import { Skeleton } from '@/shared/ui/skeleton';
import { inboxKindLabel } from '../model/inbox-kind';
import {
  type InboxNavigate,
  inboxItemHasSubject,
  openInboxItemSubject,
} from '../model/inbox-subjects';
import { useInboxItems, useMarkInboxRead } from '../model/use-inbox-items';

const KIND_ICONS: Record<InboxItemKind, typeof InboxIcon> = {
  system: InfoIcon,
  assignment: UserPlusIcon,
  mention: AtSignIcon,
  escalation: TriangleAlertIcon,
  structure: Building2Icon,
  agent: BotIcon,
  approval: ShieldCheckIcon,
};

const EMPTY_COPY: Record<
  InboxItemKind | 'all',
  {
    unread: { title: string; description: string };
    history: { title: string; description: string };
  }
> = {
  all: {
    unread: {
      title: "You're all caught up",
      description:
        'Assignments, mentions, escalation alerts and approvals that need you land here.',
    },
    history: {
      title: 'No inbox history',
      description: 'Read notifications and decided approvals are kept here.',
    },
  },
  assignment: {
    unread: {
      title: 'No assignments',
      description: 'Issues assigned to you appear here.',
    },
    history: {
      title: 'No assignment history',
      description: 'Past assignments and their updates are kept here.',
    },
  },
  mention: {
    unread: {
      title: 'No mentions',
      description: 'Messages that mention you appear here.',
    },
    history: {
      title: 'No mention history',
      description: 'Read mentions are kept here.',
    },
  },
  escalation: {
    unread: {
      title: 'No escalation alerts',
      description:
        'When an escalation policy notifies you about a stalled, unassigned or overdue issue, it appears here. Pending approvals stay in the Approvals tab.',
    },
    history: {
      title: 'No escalation history',
      description:
        'Read escalation notifications, including approval escalations, are kept here. Decisions stay in the Approvals tab.',
    },
  },
  structure: {
    unread: {
      title: 'No structure notices',
      description: 'Unit and membership changes appear here.',
    },
    history: {
      title: 'No structure history',
      description: 'Read structure notices are kept here.',
    },
  },
  system: {
    unread: {
      title: 'No system notices',
      description: 'System notices appear here.',
    },
    history: {
      title: 'No system notice history',
      description: 'Read system notices are kept here.',
    },
  },
  agent: {
    unread: {
      title: 'No agent notices',
      description: 'Agent activity that needs you appears here.',
    },
    history: {
      title: 'No agent notice history',
      description: 'Read agent notices are kept here.',
    },
  },
  approval: {
    unread: {
      title: 'No approvals',
      description: 'Approvals you can decide appear here.',
    },
    history: {
      title: 'No approval history',
      description: 'Decided approvals are kept here.',
    },
  },
};

export function InboxList({ kind, status }: { kind?: InboxItemKind; status: InboxStatus }) {
  const items = useInboxItems(kind, status);
  if (items.isPending) {
    return (
      <div className="flex flex-col gap-3" data-testid="inbox-items-loading">
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-24 rounded-lg" />
        ))}
      </div>
    );
  }
  const rows = items.data?.pages.flatMap((page) => page.items) ?? [];
  if (rows.length === 0) {
    const copy = EMPTY_COPY[kind ?? 'all'][status];
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>{copy.title}</EmptyTitle>
          <EmptyDescription>{copy.description}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {rows.map((item) => (
        <InboxItemCard key={item.id} item={item} />
      ))}
      {items.hasNextPage ? (
        <Button
          variant="outline"
          size="sm"
          className="self-center"
          disabled={items.isFetchingNextPage}
          onClick={() => {
            void items.fetchNextPage();
          }}
          data-testid="inbox-load-more"
        >
          {items.isFetchingNextPage ? 'Loading…' : 'Load more'}
        </Button>
      ) : null}
    </div>
  );
}

function InboxItemCard({ item }: { item: InboxItem }) {
  const orgId = useOrgId() ?? '';
  const navigate = useNavigate();
  const markRead = useMarkInboxRead();
  const nav: InboxNavigate = (to) => {
    void navigate(to);
  };
  const canOpen = inboxItemHasSubject(item);
  const unread = item.kind !== 'approval' && !item.readOnly && item.readAt === null;
  const Icon = KIND_ICONS[item.kind];
  const open = () => {
    openInboxItemSubject(orgId, item, nav);
  };
  return (
    <article
      className="flex flex-col gap-2 rounded-lg border bg-card p-4"
      data-testid={`inbox-item-${item.id}`}
    >
      <header className="flex items-center gap-2">
        <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
          <Icon className="size-3.5" />
        </span>
        {canOpen ? (
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-1 text-left"
            onClick={open}
          >
            <span className="min-w-0 flex-1 truncate font-medium text-sm">{item.title}</span>
            <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        ) : (
          <span className="min-w-0 flex-1 truncate font-medium text-sm">{item.title}</span>
        )}
        {unread ? (
          <span
            role="img"
            aria-label="Unread"
            className="size-2 shrink-0 rounded-full bg-live"
            data-testid={`inbox-item-unread-${item.id}`}
          />
        ) : null}
        <span className="shrink-0 text-muted-foreground text-xs">
          {relativeTimeText(item.createdAt)}
        </span>
      </header>
      {item.text ? (
        <p className="break-words text-muted-foreground text-xs leading-snug">{item.text}</p>
      ) : null}
      {item.fields.length > 0 ? (
        <dl className="flex flex-col gap-1 rounded-md bg-muted/50 px-2.5 py-2">
          {item.fields.map((field) => (
            <div key={field.label} className="flex min-w-0 items-baseline gap-2 text-xs">
              <dt className="shrink-0 text-muted-foreground">{field.label}</dt>
              <dd className="min-w-0 truncate font-mono">
                {field.href ? (
                  <a href={field.href} className="underline-offset-2 hover:underline">
                    {field.value}
                  </a>
                ) : (
                  field.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      <footer className="flex items-center gap-2">
        <Badge variant="secondary">{inboxKindLabel(item.kind)}</Badge>
        {item.readOnly ? (
          <Badge variant="outline" title="Shared org notice — read-only">
            Org notice
          </Badge>
        ) : null}
        {unread ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-auto"
            disabled={markRead.isPending}
            onClick={() => {
              markRead.mutate(item.id);
            }}
            data-testid={`inbox-item-read-${item.id}`}
          >
            Mark read
          </Button>
        ) : null}
      </footer>
    </article>
  );
}

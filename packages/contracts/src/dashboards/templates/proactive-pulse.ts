import { itemRect } from '../doc.ts';
import { defineWidgetTemplate } from './define.ts';

export const proactivePulseTemplate = defineWidgetTemplate({
  id: 'proactive-pulse',
  title: 'Proactive pulse',
  description:
    'Unread inbox, pending approvals, active automations and unread feeds in one card, with the inbox queue below.',
  rect: { x: 0, y: 0, w: 408, h: 320 },
  doc: {
    schemaVersion: 1,
    title: 'Proactive pulse',
    icon: 'activity',
    primitive: 'custom',
    state: {},
    sources: [
      {
        kind: 'orgApi',
        id: 'inbox',
        method: 'GET',
        path: '/orgs/:orgId/inbox',
        query: { status: 'unread', limit: 20 },
        refresh: {
          mode: 'onEvent',
          topics: ['notifications', 'approval', 'feeds-changed', 'desk'],
        },
      },
      {
        kind: 'orgApi',
        id: 'approvals',
        method: 'GET',
        path: '/orgs/:orgId/approvals',
        query: { status: 'pending' },
        refresh: { mode: 'onEvent', topics: ['approval'] },
      },
      {
        kind: 'orgApi',
        id: 'automations',
        method: 'GET',
        path: '/orgs/:orgId/automations',
        refresh: { mode: 'onEvent', topics: ['automations-changed'] },
      },
      {
        kind: 'orgApi',
        id: 'feeds',
        method: 'GET',
        path: '/orgs/:orgId/feeds',
        refresh: { mode: 'onEvent', topics: ['feeds-changed'] },
      },
    ],
    derived: {
      inboxUnread: { ref: 'sources.inbox.unread' },
      approvalsPending: { fn: 'count', args: [{ ref: 'sources.approvals.items' }] },
      activeAutomations: {
        fn: 'count',
        args: [
          {
            fn: 'where',
            args: [{ ref: 'sources.automations.items' }, 'status', 'eq', 'active'],
          },
        ],
      },
      unreadFeeds: {
        fn: 'sum',
        args: [{ fn: 'pluck', args: [{ ref: 'sources.feeds.items' }, 'unreadCount'] }],
      },
    },
    config: {},
    items: [
      {
        id: 'inbox-metric',
        primitive: 'metric',
        title: 'Inbox unread',
        rect: itemRect(0, 0, 4, 2),
        props: { label: 'Inbox unread', format: 'number' },
        bindings: { value: { ref: 'derived.inboxUnread' } },
        on: {},
      },
      {
        id: 'approvals-metric',
        primitive: 'metric',
        title: 'Pending approvals',
        rect: itemRect(4, 0, 4, 2),
        props: { label: 'Pending approvals', format: 'number' },
        bindings: { value: { ref: 'derived.approvalsPending' } },
        on: {},
      },
      {
        id: 'automations-metric',
        primitive: 'metric',
        title: 'Active automations',
        rect: itemRect(8, 0, 4, 2),
        props: { label: 'Active automations', format: 'number' },
        bindings: { value: { ref: 'derived.activeAutomations' } },
        on: {},
      },
      {
        id: 'feeds-metric',
        primitive: 'metric',
        title: 'Unread feed entries',
        rect: itemRect(0, 2, 4, 2),
        props: { label: 'Unread feeds', format: 'number' },
        bindings: { value: { ref: 'derived.unreadFeeds' } },
        on: {},
      },
      {
        id: 'inbox-queue',
        primitive: 'table',
        title: 'Unread inbox',
        rect: itemRect(4, 2, 8, 8),
        props: {
          columns: [
            { key: 'kind', label: 'Kind', format: 'badge' },
            { key: 'title', label: 'Item', format: 'text' },
            { key: 'createdAt', label: 'When', format: 'date' },
          ],
          sortable: true,
          maxRows: 20,
        },
        bindings: { rows: { ref: 'sources.inbox.items' } },
        on: {},
      },
    ],
  },
});

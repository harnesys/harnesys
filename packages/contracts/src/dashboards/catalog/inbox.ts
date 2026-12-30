import { InboxListResponseSchema } from '../../inbox.ts';
import { defineCatalogEntry } from './define.ts';

export const inboxCatalogEntry = defineCatalogEntry({
  id: 'inbox',
  label: 'Inbox',
  description:
    'The signed-in user inbox: unread count, personal notifications, pending approvals and waiting threads.',
  method: 'GET',
  path: '/orgs/:orgId/inbox',
  response: InboxListResponseSchema,
  invalidatedBy: ['notifications', 'approval', 'feeds-changed', 'desk'],
});

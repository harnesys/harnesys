import { ListFeedsResponseSchema } from '../../feeds.ts';
import { defineCatalogEntry } from './define.ts';

export const feedsCatalogEntry = defineCatalogEntry({
  id: 'feeds',
  label: 'Feeds',
  description:
    'Activity feeds visible to the signed-in user with subscription state, unread counts and last entry time.',
  method: 'GET',
  path: '/orgs/:orgId/feeds',
  response: ListFeedsResponseSchema,
  invalidatedBy: ['feeds-changed'],
});

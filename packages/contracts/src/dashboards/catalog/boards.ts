import { ListIssueBoardsResponseSchema } from '../../issue-boards.ts';
import { defineCatalogEntry } from './define.ts';

export const boardsCatalogEntry = defineCatalogEntry({
  id: 'boards',
  label: 'Boards',
  description: 'Issue boards with statuses, rules, owning unit and run limits.',
  method: 'GET',
  path: '/orgs/:orgId/boards',
  response: ListIssueBoardsResponseSchema,
  invalidatedBy: ['desk'],
});

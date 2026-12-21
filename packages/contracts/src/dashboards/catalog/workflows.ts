import {
  ListWorkflowsQuerySchema,
  ListWorkflowsResponseSchema,
} from '../../workflows-definitions.ts';
import { defineCatalogEntry } from './define.ts';

export const workflowsCatalogEntry = defineCatalogEntry({
  id: 'workflows',
  label: 'Workflows',
  description: 'Workflow definitions with status, versions, run counts and specs.',
  method: 'GET',
  path: '/orgs/:orgId/workflows',
  query: ListWorkflowsQuerySchema,
  response: ListWorkflowsResponseSchema,
  invalidatedBy: ['workflows'],
});

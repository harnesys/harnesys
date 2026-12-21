import {
  ListWorkflowRunsQuerySchema,
  ListWorkflowRunsResponseSchema,
} from '../../workflows-run-api.ts';
import { defineCatalogEntry } from './define.ts';

export const workflowRunsCatalogEntry = defineCatalogEntry({
  id: 'workflow-runs',
  label: 'Workflow runs',
  description: 'Workflow runs with status, origin, timing and usage.',
  method: 'GET',
  path: '/orgs/:orgId/workflow-runs',
  query: ListWorkflowRunsQuerySchema,
  response: ListWorkflowRunsResponseSchema,
  invalidatedBy: ['workflow-runs'],
});

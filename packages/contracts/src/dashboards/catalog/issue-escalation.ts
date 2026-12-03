import { EscalateIssueResponseSchema } from '../../escalation.ts';
import { defineCatalogEntry } from './define.ts';

export const issueEscalationCatalogEntry = defineCatalogEntry({
  id: 'issue-escalation',
  label: 'Issue escalation',
  description:
    'Preview the next escalation step for an issue. Send confirm=true in the body to fire the first pending step; without it nothing fires. A no-pending-step response keeps fired false and carries the reason and a reassignment option.',
  method: 'POST',
  path: '/orgs/:orgId/issues/:issueId/escalate',
  response: EscalateIssueResponseSchema,
  invalidatedBy: ['desk'],
});

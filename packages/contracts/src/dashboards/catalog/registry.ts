import { agentsCatalogEntry } from './agents.ts';
import { approvalsCatalogEntry } from './approvals.ts';
import { automationsCatalogEntry } from './automations.ts';
import { boardsCatalogEntry } from './boards.ts';
import { dashboardsCatalogEntry } from './dashboards.ts';
import type { CatalogEntry } from './define.ts';
import { feedsCatalogEntry } from './feeds.ts';
import { inboxCatalogEntry } from './inbox.ts';
import { issueEscalationCatalogEntry } from './issue-escalation.ts';
import { issuesCatalogEntry } from './issues.ts';
import { membersCatalogEntry } from './members.ts';
import { sourcesCatalogEntry } from './sources.ts';
import { terminalsCatalogEntry } from './terminals.ts';
import { threadsCatalogEntry } from './threads.ts';
import { usageCatalogEntry } from './usage.ts';
import { usageRunsCatalogEntry } from './usage-runs.ts';
import { workflowRunsCatalogEntry } from './workflow-runs.ts';
import { workflowsCatalogEntry } from './workflows.ts';

export const CATALOG_ENTRIES: readonly CatalogEntry[] = [
  threadsCatalogEntry,
  approvalsCatalogEntry,
  agentsCatalogEntry,
  automationsCatalogEntry,
  inboxCatalogEntry,
  feedsCatalogEntry,
  boardsCatalogEntry,
  issuesCatalogEntry,
  issueEscalationCatalogEntry,
  sourcesCatalogEntry,
  terminalsCatalogEntry,
  membersCatalogEntry,
  dashboardsCatalogEntry,
  usageCatalogEntry,
  usageRunsCatalogEntry,
  workflowsCatalogEntry,
  workflowRunsCatalogEntry,
];

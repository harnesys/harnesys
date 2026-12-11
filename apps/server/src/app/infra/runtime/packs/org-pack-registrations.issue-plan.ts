import { issuesCapability, planCapability, registerPack } from 'harnesys';
import { ThreadPlanStoreAdapter } from '../../thread/thread-plan-store.adapter.ts';
import { OrgBoardPort } from './org-board.port.ts';
import { OrgIssuePort } from './org-issue.port.ts';
import type { WireOrgPackContext } from './org-pack-registrations.ts';
import { OrgPlanPort } from './org-plan.port.ts';

export function planRegistration(ctx: WireOrgPackContext) {
  if (!ctx.deps.persistence) {
    return undefined;
  }
  return registerPack(planCapability, {
    ports: {
      plan: new OrgPlanPort(new ThreadPlanStoreAdapter(ctx.deps.persistence), ctx.deps.planEvents),
    },
    resolveScope: ctx.liveScope,
  });
}

export function issuesRegistration(ctx: WireOrgPackContext) {
  const paths = ctx.deps.sourcesPack?.paths;
  const hostNames = ctx.deps.sourcesPack?.hostNames;
  const tracker =
    ctx.deps.issueTracker ??
    (ctx.deps.issues
      ? new OrgIssuePort({
          ...ctx.deps.issues,
          ...(paths === undefined ? {} : { paths }),
          ...(hostNames === undefined ? {} : { hostNames }),
        })
      : null);
  const watchdog =
    ctx.deps.boardWatchdog ?? (ctx.deps.issues ? new OrgBoardPort(ctx.deps.issues) : null);
  if (!tracker || !watchdog) {
    return undefined;
  }
  return registerPack(issuesCapability, {
    ports: { issues: tracker, watchdog },
    resolveScope: ctx.liveScope,
  });
}

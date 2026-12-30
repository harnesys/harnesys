import {
  automationsCapability,
  contentGuardCapability,
  dashboardsCapability,
  directoryCapability,
  feedsCapability,
  managerCapability,
  mcpCapability,
  orgAdminCapability,
  registerPack,
  skillsCapability,
  sourcesCapability,
  workflowsCapability,
} from 'harnesys';
import { OrgDashboardsPackPort } from './org-dashboards.pack.port.ts';
import { OrgFeedsPackPort } from './org-feeds.pack.port.ts';
import { OrgManagerPort } from './org-manager.port.ts';
import type { WireOrgPackContext } from './org-pack-registrations.ts';
import { OrgSkillsPackPort } from './org-skills.pack.port.ts';
import { OrgSourcesPort } from './org-sources.pack.port.ts';
import { workflowToolsDeps } from './workflows/org-workflows-pack.holder.ts';

export function directoryRegistration(ctx: WireOrgPackContext) {
  const directory = ctx.deps.directory;
  if (!directory) {
    return undefined;
  }
  return registerPack(directoryCapability, {
    ports: { directory },
    resolveScope: ctx.liveScope,
  });
}

export function orgAdminRegistration(ctx: WireOrgPackContext) {
  const admin = ctx.deps.orgAdmin;
  if (!admin) {
    return undefined;
  }
  return registerPack(orgAdminCapability, {
    ports: { admin },
    resolveScope: ctx.liveScope,
  });
}

export function automationsRegistration(ctx: WireOrgPackContext) {
  const automations = ctx.deps.automations;
  if (!automations) {
    return undefined;
  }
  return registerPack(automationsCapability, {
    ports: {
      automations,
      ...(ctx.deps.automationWorkspace === undefined
        ? {}
        : { workspace: ctx.deps.automationWorkspace }),
    },
    resolveScope: ctx.liveScope,
  });
}

export function contentGuardRegistration(ctx: WireOrgPackContext) {
  const contentGuard = ctx.deps.contentGuard;
  if (contentGuard === undefined) {
    return undefined;
  }
  return registerPack(contentGuardCapability, {
    ports: { guard: contentGuard },
    resolveScope: ctx.liveScope,
  });
}

export function managerRegistration(ctx: WireOrgPackContext) {
  if (!ctx.deps.manager) {
    return undefined;
  }
  return registerPack(managerCapability, {
    ports: {
      observation: new OrgManagerPort(ctx.deps.manager),
      ...(ctx.deps.evalLab === undefined ? {} : { evalLab: ctx.deps.evalLab }),
    },
    resolveScope: ctx.liveScope,
  });
}

export function dashboardsRegistration(ctx: WireOrgPackContext) {
  const deps = ctx.deps.dashboards;
  if (!deps) {
    return undefined;
  }
  return registerPack(dashboardsCapability, {
    ports: { dashboards: new OrgDashboardsPackPort(deps) },
    resolveScope: ctx.liveScope,
  });
}

export function feedsRegistration(ctx: WireOrgPackContext) {
  const deps = ctx.deps.feeds;
  if (!deps) {
    return undefined;
  }
  return registerPack(feedsCapability, {
    ports: { feeds: new OrgFeedsPackPort(deps) },
    resolveScope: ctx.liveScope,
  });
}

export function skillsRegistration(ctx: WireOrgPackContext) {
  if (!ctx.deps.skills) {
    return undefined;
  }
  return registerPack(skillsCapability, {
    ports: new OrgSkillsPackPort(ctx.deps.skills),
    resolveScope: ctx.liveScope,
  });
}

export function sourcesRegistration(ctx: WireOrgPackContext) {
  if (!ctx.deps.sourcesPack) {
    return undefined;
  }
  return registerPack(sourcesCapability, {
    ports: { sources: new OrgSourcesPort(ctx.deps.sourcesPack) },
    resolveScope: ctx.liveScope,
  });
}

export function mcpRegistration(ctx: WireOrgPackContext) {
  if (!ctx.deps.mcpManage) {
    return undefined;
  }
  return registerPack(mcpCapability, {
    ports: { mcp: ctx.deps.mcpManage },
    resolveScope: ctx.liveScope,
  });
}

export function workflowsRegistration(ctx: WireOrgPackContext) {
  const workflows = workflowToolsDeps();
  if (!workflows) {
    return undefined;
  }
  return registerPack(workflowsCapability, {
    ports: { workflows },
    resolveScope: ctx.liveScope,
  });
}

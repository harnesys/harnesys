import {
  WINDOW_SETTINGS_CATEGORIES,
  type WindowSettingsCategory,
} from '@/shared/config/settings-nav';

export type { WindowSettingsCategory };

export type StudioFocusKind =
  | 'thread'
  | 'file'
  | 'diff'
  | 'spawn'
  | 'terminal'
  | 'board'
  | 'dashboard'
  | 'feed'
  | 'eval'
  | 'evals'
  | 'eval-new'
  | 'workflows'
  | 'workflow'
  | 'workflow-run'
  | 'attachment'
  | 'automation'
  | 'git-history';

export type StudioFocus =
  | { kind: 'none' }
  | { kind: 'settings'; category: WindowSettingsCategory }
  | { kind: 'thread'; projectId: string; threadId: string }
  | { kind: 'file'; projectId: string; path: string }
  | { kind: 'diff'; projectId: string; path: string }
  | { kind: 'spawn'; projectId: string; threadId: string; spawnId: string }
  | { kind: 'terminal'; projectId: string; sessionId: string }
  | { kind: 'board'; projectId: string; boardId: string }
  | { kind: 'dashboard'; projectId: string; dashboardId: string }
  | { kind: 'feed'; projectId: string; feedId: string }
  | { kind: 'eval'; projectId: string; benchId: string }
  | { kind: 'evals'; projectId: string }
  | { kind: 'eval-new'; projectId: string }
  | { kind: 'workflows'; projectId: string }
  | { kind: 'workflow'; projectId: string; workflowId: string }
  | { kind: 'workflow-run'; projectId: string; workflowId: string; runId: string }
  | { kind: 'attachment'; projectId: string; issueId: string; attachmentId: string }
  | { kind: 'automation'; projectId: string; automationId: string }
  | { kind: 'git-history'; projectId: string };

export const studioPath = {
  onboardingChoose: '/onboarding/choose',
  onboardingCreate: '/onboarding/create',
  onboardingJoin: '/onboarding/join',
  onboardingProvider: (orgId: string) => `/onboarding/provider/${orgId}`,
  onboardingModels: (orgId: string) => `/onboarding/models/${orgId}`,
  onboardingPresets: (orgId: string) => `/onboarding/presets/${orgId}`,
  desk: (orgId: string) => `/o/${orgId}/`,
  evals: (orgId: string) => `/o/${orgId}/evals`,
  evalNew: (orgId: string, agentId?: string) =>
    agentId
      ? `/o/${orgId}/evals/new?agentId=${encodeURIComponent(agentId)}`
      : `/o/${orgId}/evals/new`,
  evalPresets: (orgId: string) => `/o/${orgId}/evals?panel=presets`,
  evalSuites: (orgId: string) => `/o/${orgId}/evals?panel=suites`,
  evalSuite: (orgId: string, suiteId: string) =>
    `/o/${orgId}/evals?panel=suites&suiteId=${encodeURIComponent(suiteId)}`,
  evalScorecards: (
    orgId: string,
    filters?: { agentId?: string; suiteKey?: string; variantHash?: string },
  ) => {
    const params = new URLSearchParams({ panel: 'scorecards' });
    if (filters?.agentId) {
      params.set('agentId', filters.agentId);
    }
    if (filters?.suiteKey) {
      params.set('suiteKey', filters.suiteKey);
    }
    if (filters?.variantHash) {
      params.set('variantHash', filters.variantHash);
    }
    return `/o/${orgId}/evals?${params.toString()}`;
  },
  evalScorecard: (orgId: string, scorecardId: string) =>
    `/o/${orgId}/evals?panel=scorecards&scorecardId=${encodeURIComponent(scorecardId)}`,
  eval: (orgId: string, benchId: string) => `/o/${orgId}/evals/${benchId}`,
  org: (orgId: string) => `/o/${orgId}/settings/hosts`,
  hosts: (orgId: string) => `/o/${orgId}/settings/hosts`,
  usage: (orgId: string) => `/o/${orgId}/settings/usage`,
  thread: (orgId: string, projectId: string, threadId: string) =>
    projectId === orgId
      ? `/o/${orgId}/thread/${threadId}`
      : `/o/${orgId}/${projectId}/thread/${threadId}`,
  file: (orgId: string, projectId: string, path: string) =>
    `/o/${orgId}/${projectId}/file${path.startsWith('/') ? path : `/${path}`}`,
  diff: (orgId: string, projectId: string, path: string) =>
    `/o/${orgId}/${projectId}/diff${path.startsWith('/') ? path : `/${path}`}`,
  gitHistory: (orgId: string, projectId: string) => `/o/${orgId}/${projectId}/git-history`,
  board: (orgId: string, boardId: string) => `/o/${orgId}/board/${boardId}`,
  dashboard: (orgId: string, dashboardId: string) => `/o/${orgId}/dashboard/${dashboardId}`,
  feed: (orgId: string, feedId: string) => `/o/${orgId}/feed/${feedId}`,
  automation: (orgId: string, automationId: string) =>
    `/o/${orgId}/automations/${encodeURIComponent(automationId)}`,
  workflows: (orgId: string) => `/o/${orgId}/workflows`,
  workflow: (orgId: string, workflowId: string) =>
    `/o/${orgId}/workflows/${encodeURIComponent(workflowId)}`,
  workflowRun: (orgId: string, workflowId: string, runId: string) =>
    `/o/${orgId}/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(runId)}`,
  attachment: (orgId: string, projectId: string, issueId: string, attachmentId: string) =>
    projectId === orgId
      ? `/o/${orgId}/attachment/${issueId}/${attachmentId}`
      : `/o/${orgId}/${projectId}/attachment/${issueId}/${attachmentId}`,
  spawn: (orgId: string, projectId: string, threadId: string, spawnId: string) =>
    projectId === orgId
      ? `/o/${orgId}/spawn/${threadId}/${spawnId}`
      : `/o/${orgId}/${projectId}/spawn/${threadId}/${spawnId}`,
  terminal: (orgId: string, projectId: string, sessionId: string) =>
    projectId === orgId
      ? `/o/${orgId}/terminal/${sessionId}`
      : `/o/${orgId}/${projectId}/terminal/${sessionId}`,
  settings: (orgId: string, category: WindowSettingsCategory = 'appearance') =>
    `/o/${orgId}/settings/${category}`,
  addon: (orgId: string, addonId: string) => `/o/${orgId}/settings/addons/${addonId}`,
  app: (orgId: string, providerId: string) => `/o/${orgId}/settings/apps/${providerId}`,
};

export const AROUND_THREAD_SEQ_PARAM = 'aroundThreadSeq';
export const AROUND_RUN_ID_PARAM = 'aroundRunId';

export function parseAroundThreadSeq(raw: string | null): number | undefined {
  if (raw === null) {
    return undefined;
  }
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

export function parseAroundRunId(raw: string | null): string | undefined {
  const value = raw?.trim();
  return value ? value : undefined;
}

export function parseWindowSettingsCategory(value: string | undefined): WindowSettingsCategory {
  if (value && (WINDOW_SETTINGS_CATEGORIES as readonly string[]).includes(value)) {
    return value as WindowSettingsCategory;
  }
  return 'appearance';
}

export function studioFocusProjectId(focus: StudioFocus): string | null {
  if (focus.kind === 'none' || focus.kind === 'settings') {
    return null;
  }
  return focus.projectId;
}

export function studioFocusThreadId(focus: StudioFocus): string | null {
  if (focus.kind === 'thread' || focus.kind === 'spawn') {
    return focus.threadId;
  }
  return null;
}

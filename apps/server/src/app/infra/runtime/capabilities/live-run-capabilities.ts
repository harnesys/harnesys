import type { OrgSettings } from '@harnesys/contracts';
import {
  createThreadsHistoryTool,
  type LiveCapabilities,
  type LiveCapabilitySource,
  type RunEventStore,
  type SkillRegistry,
  THREADS_HISTORY_TOOL,
  type ToolDefinition,
} from 'harnesys';
import type { OrgRuntimeDeps } from '../org-runtime.types.ts';
import type { CapabilityLiveBox } from '../org-runtime-universe.ts';
import type { CapabilityHostState, CapabilityHostVersions } from './capability-host.ts';

export function createCapabilityLiveBox(
  settings: Pick<OrgSettings, 'skillsPolicy' | 'skillsEnabled'>,
  skills: SkillRegistry,
): CapabilityLiveBox {
  return {
    skills,
    skillsPolicy: settings.skillsPolicy,
    skillsEnabled: settings.skillsEnabled,
  };
}

export function liveCapabilitySourceOf(input: {
  deps: OrgRuntimeDeps;
  threadId: string;
  events: RunEventStore;
  skills: SkillRegistry;
  live?: CapabilityLiveBox;
  initial: CapabilityHostState;
}): LiveCapabilitySource {
  let cachedState: CapabilityHostState | undefined;
  let cachedBase: Map<string, ToolDefinition> | undefined;
  let cachedRawBase: Map<string, ToolDefinition> | undefined;
  let cached: LiveCapabilities | undefined;
  return {
    initialRevision: input.initial.revision,
    async current() {
      const state = await input.deps.capabilities.current(input.deps.orgId);
      if (input.live !== undefined) {
        input.live.skills = input.skills;
        if (state.settings !== undefined) {
          input.live.skillsPolicy = state.settings.skillsPolicy;
          input.live.skillsEnabled = state.settings.skillsEnabled;
        }
      }
      if (state === cachedState && cached !== undefined) {
        return cached;
      }
      if (cachedBase === undefined || state.baseRegistry !== cachedRawBase) {
        cachedRawBase = state.baseRegistry;
        cachedBase = new Map(state.baseRegistry);
        cachedBase.set(
          THREADS_HISTORY_TOOL,
          createThreadsHistoryTool({ threadId: input.threadId, events: input.events }),
        );
      }
      cachedState = state;
      cached = {
        revision: state.revision,
        baseRegistry: cachedBase,
        packRegistrations: state.packRegistrations,
        skills: input.skills,
        ...(state.settings === undefined
          ? {}
          : {
              skillsPolicy: state.settings.skillsPolicy,
              skillsEnabled: state.settings.skillsEnabled,
            }),
        versions: versionsOf(state.versions),
      };
      return cached;
    },
  };
}

function versionsOf(versions: CapabilityHostVersions): Record<string, string | number> {
  return {
    skills: versions.skills,
    plugins: versions.plugins,
    mcp: versions.mcp,
    packs: versions.packs,
    settings: versions.settings,
  };
}

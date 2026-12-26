import { createDirectoryTeamCardNote } from './directory-team-card.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';

export function directoryNotes(deps: OrgRuntimeDeps, inboxAvailable?: boolean) {
  return deps.directory === undefined
    ? {}
    : {
        notes: [
          createDirectoryTeamCardNote({
            orgId: deps.orgId,
            directory: deps.directory,
            hostId: deps.machineConfig.get().id,
            ...(deps.inbox === undefined ? {} : { inbox: deps.inbox }),
            ...(inboxAvailable === undefined ? {} : { inboxAvailable }),
            agents: deps.agents,
          }),
        ],
      };
}

import type { LlmNoteProvider } from 'harnesys';
import { createDirectoryTeamCardNote } from './directory-team-card.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import { createThreadFeedbackNote } from './thread-feedback-note.ts';

export function directoryNotes(
  deps: OrgRuntimeDeps,
  inboxAvailable?: boolean,
): { notes: LlmNoteProvider[] } {
  if (deps.directory === undefined) {
    return { notes: [] };
  }
  return {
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

export function runNotesOf(
  deps: OrgRuntimeDeps,
  threadId: string,
  inboxAvailable: boolean,
): { notes?: LlmNoteProvider[] } {
  const notes = [
    ...directoryNotes(deps, inboxAvailable).notes,
    ...(deps.threadRatings === undefined
      ? []
      : [
          createThreadFeedbackNote({
            orgId: deps.orgId,
            threadId,
            threads: deps.threads,
            ratings: deps.threadRatings,
          }),
        ]),
  ];
  return notes.length === 0 ? {} : { notes };
}

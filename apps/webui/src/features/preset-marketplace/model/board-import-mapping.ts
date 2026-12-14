import type {
  ActorPublic,
  BoardImportLabelMapping,
  BoardImportMapping,
  BoardTransferActorRef,
  BoardTransferAgentRef,
  BoardTransferBoard,
  BoardTransferDepartmentRef,
  BoardTransferExecutionProfileRef,
  BoardTransferLabelRef,
} from '@harnesys/contracts';

export const CREATE_LABEL_VALUE = '__create_label__';

export interface BoardImportLabelTarget {
  id: string;
  title: string;
  color: string;
}

export interface BoardImportUnitTarget {
  id: string;
  name: string;
}

export interface BoardImportProfileTarget {
  id: string;
  name: string;
}

export interface BoardImportTargets {
  actors: readonly ActorPublic[];
  labels: readonly BoardImportLabelTarget[];
  departments: readonly BoardImportUnitTarget[];
  profiles: readonly BoardImportProfileTarget[];
}

export interface BoardImportChoices {
  actors: Record<string, string>;
  agents: Record<string, string>;
  labels: Record<string, string>;
  departments: Record<string, string>;
  executionProfiles: Record<string, string>;
}

export interface BoardImportIncomplete {
  actors: number;
  agents: number;
  labels: number;
  departments: number;
  executionProfiles: number;
  total: number;
}

export function activeImportActors(actors: readonly ActorPublic[]): ActorPublic[] {
  return actors.filter((actor) => actor.status === 'active');
}

export function activeImportAgentActors(actors: readonly ActorPublic[]): ActorPublic[] {
  return actors.filter(
    (actor) => actor.status === 'active' && actor.kind === 'agent' && actor.agentId !== null,
  );
}

export function initialBoardImportChoices(
  board: BoardTransferBoard,
  targets: BoardImportTargets,
): BoardImportChoices {
  const actors = activeImportActors(targets.actors);
  const agentActors = activeImportAgentActors(targets.actors);
  const departments = targets.departments;
  return {
    actors: Object.fromEntries(
      board.references.actors.map((ref) => [ref.id, matchActor(ref, actors)]),
    ),
    agents: Object.fromEntries(
      board.references.agents.map((ref) => [ref.id, matchAgent(ref, agentActors)]),
    ),
    labels: Object.fromEntries(
      board.references.labels.map((ref) => [ref.id, matchLabel(ref, targets.labels)]),
    ),
    departments: Object.fromEntries(
      board.references.departments.map((ref) => [ref.id, matchUnit(ref, departments)]),
    ),
    executionProfiles: Object.fromEntries(
      board.references.executionProfiles.map((ref) => [
        ref.id,
        matchProfile(ref, targets.profiles),
      ]),
    ),
  };
}

export function missingBoardImportChoices(
  board: BoardTransferBoard,
  choices: BoardImportChoices,
): BoardImportIncomplete {
  const missing = {
    actors: countMissing(board.references.actors, choices.actors),
    agents: countMissing(board.references.agents, choices.agents),
    labels: countMissing(board.references.labels, choices.labels),
    departments: countMissing(board.references.departments, choices.departments),
    executionProfiles: countMissing(board.references.executionProfiles, choices.executionProfiles),
  };
  return {
    ...missing,
    total:
      missing.actors +
      missing.agents +
      missing.labels +
      missing.departments +
      missing.executionProfiles,
  };
}

export function buildBoardImportMapping(
  board: BoardTransferBoard,
  choices: BoardImportChoices,
): BoardImportMapping {
  const labels: Record<string, BoardImportLabelMapping> = {};
  for (const ref of board.references.labels) {
    const choice = choices.labels[ref.id] ?? '';
    labels[ref.id] =
      choice === CREATE_LABEL_VALUE ? { mode: 'create' } : { mode: 'existing', labelId: choice };
  }
  return {
    actors: pickChoices(board.references.actors, choices.actors),
    agents: pickChoices(board.references.agents, choices.agents),
    labels,
    departments: pickChoices(board.references.departments, choices.departments),
    executionProfiles: pickChoices(board.references.executionProfiles, choices.executionProfiles),
  };
}

function pickChoices(
  refs: readonly { id: string }[],
  choices: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(refs.map((ref) => [ref.id, choices[ref.id] ?? '']));
}

function countMissing(refs: readonly { id: string }[], choices: Record<string, string>): number {
  return refs.filter((ref) => (choices[ref.id] ?? '') === '').length;
}

function matchActor(ref: BoardTransferActorRef, actors: readonly ActorPublic[]): string {
  const sameId = actors.find((actor) => actor.id === ref.id);
  if (sameId) {
    return sameId.id;
  }
  const handle = ref.handle?.trim().toLowerCase() ?? '';
  if (handle !== '') {
    const byHandle = actors.filter((actor) => actor.handle?.toLowerCase() === handle);
    if (byHandle.length === 1) {
      return byHandle[0]?.id ?? '';
    }
  }
  const byName = actors.filter(
    (actor) =>
      actor.kind === ref.kind &&
      normalizeName(actor.displayName) === normalizeName(ref.displayName),
  );
  return byName.length === 1 ? (byName[0]?.id ?? '') : '';
}

function matchAgent(ref: BoardTransferAgentRef, agentActors: readonly ActorPublic[]): string {
  const sameId = agentActors.find((actor) => actor.agentId === ref.id);
  if (sameId?.agentId) {
    return sameId.agentId;
  }
  const byName = agentActors.filter(
    (actor) => normalizeName(actor.displayName) === normalizeName(ref.name),
  );
  if (byName.length !== 1) {
    return '';
  }
  return byName[0]?.agentId ?? '';
}

function matchLabel(ref: BoardTransferLabelRef, labels: readonly BoardImportLabelTarget[]): string {
  if (ref.missing === true) {
    return CREATE_LABEL_VALUE;
  }
  const match = labels.find((label) => normalizeName(label.title) === normalizeName(ref.title));
  return match ? match.id : CREATE_LABEL_VALUE;
}

function matchUnit(
  ref: BoardTransferDepartmentRef,
  departments: readonly BoardImportUnitTarget[],
): string {
  const sameId = departments.find((unit) => unit.id === ref.id);
  if (sameId) {
    return sameId.id;
  }
  const byName = departments.filter((unit) => normalizeName(unit.name) === normalizeName(ref.name));
  return byName.length === 1 ? (byName[0]?.id ?? '') : '';
}

function matchProfile(
  ref: BoardTransferExecutionProfileRef,
  profiles: readonly BoardImportProfileTarget[],
): string {
  const sameId = profiles.find((profile) => profile.id === ref.id);
  if (sameId) {
    return sameId.id;
  }
  const byName = profiles.filter(
    (profile) => normalizeName(profile.name) === normalizeName(ref.name),
  );
  return byName.length === 1 ? (byName[0]?.id ?? '') : '';
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}

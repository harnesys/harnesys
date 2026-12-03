import type { AssignmentTarget } from '@harnesys/contracts';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { IssueValidationException } from '../../domain/issue/issue.error.ts';

export interface AssignmentInputFields {
  assigneeActorId?: string | null;
  assigneeAgentId?: string | null;
}

export async function assignmentTargetFromInput(
  input: AssignmentInputFields,
  actors: ActorDirectoryPort,
  orgId: string,
): Promise<AssignmentTarget | null | undefined> {
  if (input.assigneeActorId !== undefined && input.assigneeAgentId !== undefined) {
    throw new IssueValidationException(
      'provide either assigneeActorId or assigneeAgentId, not both',
    );
  }
  if (input.assigneeActorId !== undefined) {
    return input.assigneeActorId === null
      ? null
      : { kind: 'actor', actorId: input.assigneeActorId };
  }
  if (input.assigneeAgentId === undefined) {
    return undefined;
  }
  if (input.assigneeAgentId === null) {
    return null;
  }
  const actor = await actors.findByRef(orgId, 'agent', input.assigneeAgentId);
  if (actor === null) {
    throw new IssueValidationException(`unknown assignee agent: ${input.assigneeAgentId}`);
  }
  return { kind: 'actor', actorId: actor.id };
}

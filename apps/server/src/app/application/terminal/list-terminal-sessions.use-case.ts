import { Injectable } from '@harnesys/brix';
import type { TerminalSessionRecord } from '@harnesys/studio-shared';
import { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';

export interface ListTerminalSessionsInput {
  projectId?: string;
  orgId?: string;
  includeArchived?: boolean;
}

@Injectable()
export class ListTerminalSessionsUseCase {
  constructor(private readonly sessions: TerminalSessionsPort) {}

  execute(input: ListTerminalSessionsInput): TerminalSessionRecord[] {
    const options = { includeArchived: input.includeArchived === true };
    if (input.projectId) {
      return this.sessions.list(input.projectId, options);
    }
    return this.sessions.listAll(input.orgId, options);
  }
}

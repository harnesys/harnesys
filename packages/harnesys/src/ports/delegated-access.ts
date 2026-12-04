import type { WorkspaceRef } from '@harnesys/contracts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { ProcessJobTarget } from '../domain/process-job.ts';
import type { FileAccessPolicy } from './file-access.ts';
import type { PathsConfig } from './paths.ts';
import type { RuntimePromptInfo } from './runtime-prompt.ts';

export type DelegatedSourceLevel = 'read' | 'edit';

export interface DelegatedAccessRequest {
  agent: AgentDefinition;
  workspace?: WorkspaceRef;
  sourceIds?: string[];
  sourceLevels?: Record<string, DelegatedSourceLevel>;
}

export interface DelegatedAccess {
  fileAccess: FileAccessPolicy;
  paths?: PathsConfig;
  runtime?: RuntimePromptInfo;
  process?: ProcessJobTarget;
  warnings?: string[];
}

export type DelegatedAccessResolver = (request: DelegatedAccessRequest) => Promise<DelegatedAccess>;

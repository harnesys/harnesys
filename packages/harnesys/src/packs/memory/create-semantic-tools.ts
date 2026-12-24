import type { MemoryPolicy } from '@harnesys/contracts';
import type { MemoryScopeId, SemanticMemoryPort } from '../../ports/memory.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createSemanticReadTools } from './create-semantic-read-tools.ts';
import { createSemanticWriteTools } from './create-semantic-write-tools.ts';

export interface CreateSemanticToolsParams {
  port: SemanticMemoryPort;
  resolveScope: () => MemoryScopeId;
  policy?: MemoryPolicy;
}

export function createSemanticTools(params: CreateSemanticToolsParams): ToolDefinition[] {
  return [...createSemanticWriteTools(params), ...createSemanticReadTools(params)];
}

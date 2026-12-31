import type { Prompt } from '@harnesys/contracts';
import type { PromptRecord } from '../../domain/prompts/prompt.ts';
import { derivePromptSummary } from './prompt-summary.ts';

export function toCustomPromptPublic(record: PromptRecord): Prompt {
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    summary: derivePromptSummary(record.description),
    scope: record.scope,
    skills: record.skills,
    origin: { kind: 'custom' },
    canEdit: true,
    canDelete: true,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

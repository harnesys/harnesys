import {
  type WorkflowCapabilities,
  type WorkflowJsonSchema,
  WorkflowSlugSchema,
  type WorkflowSpec,
} from '@harnesys/contracts';
import { deriveWorkflowCapabilities } from './workflow-capabilities.ts';
import { WorkflowConflict, WorkflowValidation } from './workflow-definition.error.ts';
import { workflowContentHash } from './workflow-spec.hash.ts';

export interface WorkflowVersionContent {
  spec: WorkflowSpec;
  inputSchema: WorkflowJsonSchema;
  outputSchema: WorkflowJsonSchema;
  capabilities: WorkflowCapabilities;
  contentHash: string;
}

export function buildWorkflowVersionContent(spec: WorkflowSpec): WorkflowVersionContent {
  return {
    spec,
    inputSchema: spec.inputs,
    outputSchema: spec.outputs,
    capabilities: deriveWorkflowCapabilities(spec),
    contentHash: workflowContentHash(spec),
  };
}

export function slugifyWorkflowName(name: string): string {
  const normalized = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '');
  return normalized.length > 0 ? normalized : 'workflow';
}

export function assertValidWorkflowSlug(input: string): string {
  const parsed = WorkflowSlugSchema.safeParse(input);
  if (!parsed.success) {
    throw new WorkflowValidation('slug_invalid', { slug: input });
  }
  return parsed.data;
}

function candidateSlug(base: string, suffix: number): string {
  if (suffix === 1) {
    return base;
  }
  const tail = `-${suffix}`;
  const prefix = base.slice(0, 64 - tail.length).replace(/-+$/g, '');
  return `${prefix.length > 0 ? prefix : 'workflow'}${tail}`;
}

export async function resolveUniqueWorkflowSlug(
  base: string,
  isTaken: (slug: string) => Promise<boolean>,
): Promise<string> {
  const safeBase = assertValidWorkflowSlug(base);
  for (let suffix = 1; suffix <= 1000; suffix += 1) {
    const candidate = candidateSlug(safeBase, suffix);
    if (!(await isTaken(candidate))) {
      return candidate;
    }
  }
  throw new WorkflowConflict('slug_exhausted', { slug: safeBase });
}

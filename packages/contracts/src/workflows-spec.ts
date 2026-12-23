import { z } from 'zod';
import {
  WORKFLOW_MAX_PHASES,
  WorkflowBudgetSchema,
  WorkflowPhaseIdSchema,
} from './workflows-common.ts';
import { type WorkflowGraph, WorkflowGraphSchema, type WorkflowNode } from './workflows-graph.ts';
import { WorkflowJsonSchemaSchema } from './workflows-json-schema.ts';

export const WorkflowMetaSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    description: z.string().max(4000).optional(),
    tags: z.array(z.string().trim().min(1).max(48)).max(50).default([]),
    icon: z.string().trim().min(1).max(64).optional(),
    color: z.string().trim().min(1).max(64).optional(),
  })
  .strict();
export type WorkflowMeta = z.infer<typeof WorkflowMetaSchema>;

export const WorkflowPhaseSchema = z
  .object({
    id: WorkflowPhaseIdSchema,
    title: z.string().trim().min(1).max(120),
  })
  .strict();
export type WorkflowPhase = z.infer<typeof WorkflowPhaseSchema>;

function collectAllNodes(graph: WorkflowGraph, into: WorkflowNode[] = []): WorkflowNode[] {
  for (const node of graph.nodes) {
    into.push(node);
    if (node.type === 'parallel') {
      for (const branch of node.branches) {
        collectAllNodes(branch.graph, into);
      }
    } else if (node.type === 'foreach' || node.type === 'loop') {
      collectAllNodes(node.body, into);
    }
  }
  return into;
}

export const WorkflowSpecSchema = z
  .object({
    schemaVersion: z.literal(1).default(1),
    meta: WorkflowMetaSchema,
    inputs: WorkflowJsonSchemaSchema.default({}),
    outputs: WorkflowJsonSchemaSchema.default({}),
    phases: z.array(WorkflowPhaseSchema).max(WORKFLOW_MAX_PHASES).default([]),
    graph: WorkflowGraphSchema,
    budget: WorkflowBudgetSchema.optional(),
  })
  .strict()
  .superRefine((spec, ctx) => {
    const phaseIds = new Set<string>();
    for (const phase of spec.phases) {
      if (phaseIds.has(phase.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['phases'],
          message: `duplicate phase id "${phase.id}"`,
        });
      }
      phaseIds.add(phase.id);
    }
    for (const node of collectAllNodes(spec.graph)) {
      if (node.phase !== undefined && !phaseIds.has(node.phase)) {
        ctx.addIssue({
          code: 'custom',
          path: ['graph'],
          message: `node "${node.id}" references unknown phase "${node.phase}"`,
        });
      }
    }
  });
export type WorkflowSpec = z.infer<typeof WorkflowSpecSchema>;

import { z } from 'zod';
import { ActorRefSchema } from './actor.ts';
import { WorkflowDefinitionSchema } from './workflows-definitions.ts';
import { WorkflowSpecSchema } from './workflows-spec.ts';

export const WorkflowTemplateSourceSchema = z.enum(['bundled', 'org']);
export type WorkflowTemplateSource = z.infer<typeof WorkflowTemplateSourceSchema>;

export const WorkflowTemplateSchema = z.object({
  id: z.string().min(1).max(200),
  source: WorkflowTemplateSourceSchema,
  name: z.string().trim().min(1).max(160),
  description: z.string().max(4000).default(''),
  tags: z.array(z.string().trim().min(1).max(48)).max(50).default([]),
  spec: WorkflowSpecSchema,
  createdBy: ActorRefSchema.nullable().optional(),
  createdAt: z.string().min(1).optional(),
  updatedAt: z.string().min(1).optional(),
});
export type WorkflowTemplate = z.infer<typeof WorkflowTemplateSchema>;

export const ListWorkflowTemplatesQuerySchema = z.object({
  query: z.string().trim().min(1).max(200).optional(),
  tag: z.string().trim().min(1).max(48).optional(),
});
export type ListWorkflowTemplatesQuery = z.infer<typeof ListWorkflowTemplatesQuerySchema>;

export const ListWorkflowTemplatesResponseSchema = z.object({
  items: z.array(WorkflowTemplateSchema),
});
export type ListWorkflowTemplatesResponse = z.infer<typeof ListWorkflowTemplatesResponseSchema>;

export const CreateWorkflowTemplateBodySchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().max(4000).optional(),
  tags: z.array(z.string().trim().min(1).max(48)).max(50).optional(),
  spec: WorkflowSpecSchema,
});
export type CreateWorkflowTemplateBody = z.infer<typeof CreateWorkflowTemplateBodySchema>;

export const CreateWorkflowTemplateResponseSchema = z.object({
  template: WorkflowTemplateSchema,
});
export type CreateWorkflowTemplateResponse = z.infer<typeof CreateWorkflowTemplateResponseSchema>;

export const InstantiateWorkflowTemplateBodySchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  slug: z.string().trim().min(1).max(64).optional(),
  description: z.string().max(4000).optional(),
  tags: z.array(z.string().trim().min(1).max(48)).max(50).optional(),
  specOverride: WorkflowSpecSchema.optional(),
});
export type InstantiateWorkflowTemplateBody = z.infer<typeof InstantiateWorkflowTemplateBodySchema>;

export const InstantiateWorkflowTemplateResponseSchema = z.object({
  definition: WorkflowDefinitionSchema,
});
export type InstantiateWorkflowTemplateResponse = z.infer<
  typeof InstantiateWorkflowTemplateResponseSchema
>;

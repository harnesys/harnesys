import { z } from 'zod';
import { ActorKindSchema } from './actor.ts';
import { BoardRuleInputSchema, BoardStatusSchema } from './boards.ts';
import {
  IssueBoardMaxConcurrentRunsSchema,
  IssueBoardMaxRunsPerStatusSchema,
} from './issue-reliability.ts';
import { WorkflowSlugSchema } from './workflows-common.ts';
import { WorkflowCapabilitiesSchema } from './workflows-definitions.ts';
import { WorkflowSpecSchema } from './workflows-spec.ts';

export const BOARD_TRANSFER_FORMAT = 'harnesys.board';
export const BOARD_TRANSFER_VERSION = 1;
export const BOARD_TRANSFER_VERSION_V2 = 2;

export const BoardTransferActorRefSchema = z.object({
  id: z.string().min(1),
  kind: ActorKindSchema,
  displayName: z.string().min(1),
  handle: z.string().nullable().optional(),
  agentId: z.string().min(1).nullable().optional(),
  missing: z.boolean().optional(),
});
export type BoardTransferActorRef = z.infer<typeof BoardTransferActorRefSchema>;

export const BoardTransferAgentRefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  role: z.string().optional(),
  missing: z.boolean().optional(),
});
export type BoardTransferAgentRef = z.infer<typeof BoardTransferAgentRefSchema>;

export const BoardTransferLabelRefSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1),
  color: z.string().min(1),
  missing: z.boolean().optional(),
});
export type BoardTransferLabelRef = z.infer<typeof BoardTransferLabelRefSchema>;

export const BoardTransferDepartmentRefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  missing: z.boolean().optional(),
});
export type BoardTransferDepartmentRef = z.infer<typeof BoardTransferDepartmentRefSchema>;

export const BoardTransferExecutionProfileRefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  missing: z.boolean().optional(),
});
export type BoardTransferExecutionProfileRef = z.infer<
  typeof BoardTransferExecutionProfileRefSchema
>;

export const BoardTransferReferencesSchema = z.object({
  actors: z.array(BoardTransferActorRefSchema),
  agents: z.array(BoardTransferAgentRefSchema),
  labels: z.array(BoardTransferLabelRefSchema),
  departments: z.array(BoardTransferDepartmentRefSchema),
  executionProfiles: z.array(BoardTransferExecutionProfileRefSchema),
});
export type BoardTransferReferences = z.infer<typeof BoardTransferReferencesSchema>;

export const BoardTransferBoardSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().trim().optional(),
  color: z.string().trim().optional(),
  icon: z.string().trim().optional(),
  maxRunsPerStatus: IssueBoardMaxRunsPerStatusSchema,
  maxConcurrentRuns: IssueBoardMaxConcurrentRunsSchema.nullable(),
  statuses: z.array(BoardStatusSchema).min(2),
  rules: z.array(BoardRuleInputSchema),
  references: BoardTransferReferencesSchema,
});
export type BoardTransferBoard = z.infer<typeof BoardTransferBoardSchema>;

export const BoardTransferWorkflowSnapshotSchema = z.object({
  id: z.string().uuid(),
  slug: WorkflowSlugSchema,
  name: z.string().trim().min(1).max(160),
  description: z.string().max(4000).optional(),
  tags: z.array(z.string().trim().min(1).max(48)).max(50).default([]),
  versionId: z.string().uuid(),
  versionNumber: z.number().int().positive(),
  spec: WorkflowSpecSchema,
  capabilities: WorkflowCapabilitiesSchema,
  contentHash: z.string().min(1),
  publishedAt: z.string().min(1),
});
export type BoardTransferWorkflowSnapshot = z.infer<typeof BoardTransferWorkflowSnapshotSchema>;

export const BoardTransferDocumentV1Schema = z.object({
  format: z.literal(BOARD_TRANSFER_FORMAT),
  version: z.literal(BOARD_TRANSFER_VERSION),
  exportedAt: z.string().min(1),
  board: BoardTransferBoardSchema,
});
export type BoardTransferDocumentV1 = z.infer<typeof BoardTransferDocumentV1Schema>;

export const BoardTransferDocumentV2Schema = z.object({
  format: z.literal(BOARD_TRANSFER_FORMAT),
  version: z.literal(BOARD_TRANSFER_VERSION_V2),
  exportedAt: z.string().min(1),
  board: BoardTransferBoardSchema,
  workflows: z.array(BoardTransferWorkflowSnapshotSchema).default([]),
});
export type BoardTransferDocumentV2 = z.infer<typeof BoardTransferDocumentV2Schema>;

export const BoardTransferDocumentSchema = z.discriminatedUnion('version', [
  BoardTransferDocumentV1Schema,
  BoardTransferDocumentV2Schema,
]);
export type BoardTransferDocument = z.infer<typeof BoardTransferDocumentSchema>;

export const BoardImportLabelMappingSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('existing'), labelId: z.string().uuid() }),
  z.object({ mode: z.literal('create') }),
]);
export type BoardImportLabelMapping = z.infer<typeof BoardImportLabelMappingSchema>;

export const BoardImportWorkflowMappingSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('existing'),
    workflowId: z.string().uuid(),
    versionId: z.string().uuid().optional(),
  }),
  z.object({
    mode: z.literal('create'),
    slug: WorkflowSlugSchema.optional(),
    name: z.string().trim().min(1).max(160).optional(),
  }),
]);
export type BoardImportWorkflowMapping = z.infer<typeof BoardImportWorkflowMappingSchema>;

export const BoardImportMappingSchema = z.object({
  actors: z.record(z.string(), z.string().min(1)),
  agents: z.record(z.string(), z.string().min(1)),
  labels: z.record(z.string(), BoardImportLabelMappingSchema),
  departments: z.record(z.string(), z.string().min(1)),
  executionProfiles: z.record(z.string(), z.string().min(1)),
  workflows: z.record(z.string(), BoardImportWorkflowMappingSchema).optional(),
});
export type BoardImportMapping = z.infer<typeof BoardImportMappingSchema>;

import { z } from 'zod';
import { ActorKindSchema } from './actor.ts';
import { BoardRuleInputSchema, BoardStatusSchema } from './boards.ts';
import {
  IssueBoardMaxConcurrentRunsSchema,
  IssueBoardMaxRunsPerStatusSchema,
} from './issue-reliability.ts';

export const BOARD_TRANSFER_FORMAT = 'harnesys.board';
export const BOARD_TRANSFER_VERSION = 1;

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

export const BoardTransferDocumentSchema = z.object({
  format: z.literal(BOARD_TRANSFER_FORMAT),
  version: z.literal(BOARD_TRANSFER_VERSION),
  exportedAt: z.string().min(1),
  board: BoardTransferBoardSchema,
});
export type BoardTransferDocument = z.infer<typeof BoardTransferDocumentSchema>;

export const BoardImportLabelMappingSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('existing'), labelId: z.string().uuid() }),
  z.object({ mode: z.literal('create') }),
]);
export type BoardImportLabelMapping = z.infer<typeof BoardImportLabelMappingSchema>;

export const BoardImportMappingSchema = z.object({
  actors: z.record(z.string(), z.string().min(1)),
  agents: z.record(z.string(), z.string().min(1)),
  labels: z.record(z.string(), BoardImportLabelMappingSchema),
  departments: z.record(z.string(), z.string().min(1)),
  executionProfiles: z.record(z.string(), z.string().min(1)),
});
export type BoardImportMapping = z.infer<typeof BoardImportMappingSchema>;

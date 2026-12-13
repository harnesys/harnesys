import { z } from 'zod';
import { RunSettledOutcomeSchema } from './boards.ts';
import { IssueVerdictSchema } from './issue-fields.ts';
import { IssueFireTrailEntrySchema } from './issue-reliability.ts';
import {
  IssueAttachmentKindSchema,
  IssueCommentAuthorTypeSchema,
  IssuePrioritySchema,
  IssueTypeSchema,
} from './issues.ts';

const IsoDateSchema = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), 'expected an ISO date');

export const IssueExportQuerySchema = z.object({
  boardId: z.string().min(1),
  from: IsoDateSchema,
  to: IsoDateSchema,
  statusKey: z.string().min(1).optional(),
  limit: z.number().int().optional(),
  offset: z.number().int().optional(),
});
export type IssueExportQuery = z.infer<typeof IssueExportQuerySchema>;

export const IssueExportRunSchema = z.object({
  runId: z.string().nullable(),
  agentId: z.string(),
  state: z.string(),
  requestedStatus: z.string(),
  outcome: RunSettledOutcomeSchema.nullable(),
  verdict: IssueVerdictSchema.nullable(),
  stopReason: z.string().nullable(),
  settledAt: z.string().nullable(),
  costUsd: z.number(),
});
export type IssueExportRun = z.infer<typeof IssueExportRunSchema>;

export const IssueExportCommentSchema = z.object({
  id: z.string(),
  authorType: IssueCommentAuthorTypeSchema,
  authorAgentId: z.string().nullable(),
  authorActorId: z.string().nullable(),
  body: z.string(),
  createdAt: z.string(),
});
export type IssueExportComment = z.infer<typeof IssueExportCommentSchema>;

export const IssueExportAttachmentSchema = z.object({
  id: z.string(),
  kind: IssueAttachmentKindSchema,
  name: z.string(),
  mediaType: z.string(),
  sizeBytes: z.number(),
  createdAt: z.string(),
});
export type IssueExportAttachment = z.infer<typeof IssueExportAttachmentSchema>;

export const IssueExportIssueSchema = z.object({
  issueId: z.string(),
  boardId: z.string(),
  title: z.string(),
  statusKey: z.string(),
  priority: IssuePrioritySchema,
  type: IssueTypeSchema,
  labels: z.array(z.string()),
  assigneeAgentId: z.string().nullable(),
  clientKey: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  closedAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
  fireTrail: z.array(IssueFireTrailEntrySchema),
  comments: z.array(IssueExportCommentSchema),
  attachments: z.array(IssueExportAttachmentSchema),
  runs: z.array(IssueExportRunSchema),
  costUsd: z.number(),
});
export type IssueExportIssue = z.infer<typeof IssueExportIssueSchema>;

export const IssueExportResponseSchema = z.object({
  items: z.array(IssueExportIssueSchema),
  rowsTotal: z.number(),
  from: z.string(),
  to: z.string(),
});
export type IssueExportResponse = z.infer<typeof IssueExportResponseSchema>;

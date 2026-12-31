import { GIT_HOOK_CONTENT_MAX, GIT_HOOKS_CUSTOM_PATH_MAX } from '@harnesys/studio-shared';
import { z } from 'zod';

const HostIdSchema = z.string().uuid();
const WorktreeIdSchema = z.string().min(1);

export const GitHostWorktreeQuerySchema = z.object({
  hostId: HostIdSchema,
  worktreeId: WorktreeIdSchema,
});
export type GitHostWorktreeQuery = z.infer<typeof GitHostWorktreeQuerySchema>;

export const GitHostQuerySchema = z.object({
  hostId: HostIdSchema,
});
export type GitHostQuery = z.infer<typeof GitHostQuerySchema>;

export const GitDiffQuerySchema = GitHostWorktreeQuerySchema.extend({
  path: z.string().min(1),
});
export type GitDiffQuery = z.infer<typeof GitDiffQuerySchema>;

export const StageGitBodySchema = z.object({
  hostId: HostIdSchema,
  worktreeId: WorktreeIdSchema,
  paths: z.array(z.string()).optional(),
});
export type StageGitBody = z.infer<typeof StageGitBodySchema>;

export const UnstageGitBodySchema = z.object({
  hostId: HostIdSchema,
  worktreeId: WorktreeIdSchema,
  paths: z.array(z.string()).default([]),
});
export type UnstageGitBody = z.infer<typeof UnstageGitBodySchema>;

export const DiscardGitBodySchema = z.object({
  hostId: HostIdSchema,
  worktreeId: WorktreeIdSchema,
  paths: z.array(z.string()).min(1),
  untrackedPaths: z.array(z.string()).default([]),
});
export type DiscardGitBody = z.infer<typeof DiscardGitBodySchema>;

export const CommitGitBodySchema = z.object({
  hostId: HostIdSchema,
  worktreeId: WorktreeIdSchema,
  message: z.string().min(1),
  paths: z.array(z.string()).optional(),
  amend: z.boolean().optional(),
});
export type CommitGitBody = z.infer<typeof CommitGitBodySchema>;

export const GenerateCommitMessageBodySchema = z.object({
  hostId: HostIdSchema,
  worktreeId: WorktreeIdSchema,
  paths: z.array(z.string()).min(1),
});
export type GenerateCommitMessageBody = z.infer<typeof GenerateCommitMessageBodySchema>;

export const MergeGitBodySchema = z.object({
  hostId: HostIdSchema,
  worktreeId: WorktreeIdSchema,
  branch: z.string().min(1),
});
export type MergeGitBody = z.infer<typeof MergeGitBodySchema>;

export const CreateGitBranchBodySchema = z.object({
  hostId: HostIdSchema,
  worktreeId: WorktreeIdSchema,
  name: z.string().min(1),
  from: z.string().min(1).optional(),
});
export type CreateGitBranchBody = z.infer<typeof CreateGitBranchBodySchema>;

export const HostWorktreeBodySchema = z.object({
  hostId: HostIdSchema,
  worktreeId: WorktreeIdSchema,
});
export type HostWorktreeBody = z.infer<typeof HostWorktreeBodySchema>;

export const GitLogQuerySchema = z.object({
  hostId: HostIdSchema,
  worktreeId: WorktreeIdSchema,
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type GitLogQuery = z.infer<typeof GitLogQuerySchema>;

export const GitShowQuerySchema = z.object({
  hostId: HostIdSchema,
  worktreeId: WorktreeIdSchema,
  sha: z.string().min(4),
});
export type GitShowQuery = z.infer<typeof GitShowQuerySchema>;

export const GitRevertBodySchema = z.object({
  hostId: HostIdSchema,
  worktreeId: WorktreeIdSchema,
  sha: z.string().min(4),
});
export type GitRevertBody = z.infer<typeof GitRevertBodySchema>;

export const PutGitHookBodySchema = z
  .object({
    hostId: HostIdSchema,
    worktreeId: WorktreeIdSchema,
    content: z.string().max(GIT_HOOK_CONTENT_MAX).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((value) => value.content !== undefined || value.enabled !== undefined, {
    message: 'content or enabled is required',
  });
export type PutGitHookBody = z.infer<typeof PutGitHookBodySchema>;

export const SetGitHooksConfigBodySchema = z
  .object({
    hostId: HostIdSchema,
    worktreeId: WorktreeIdSchema,
    mode: z.enum(['default', 'custom', 'disabled']),
    path: z.string().max(GIT_HOOKS_CUSTOM_PATH_MAX).optional(),
  })
  .refine((value) => value.mode !== 'custom' || (value.path?.trim().length ?? 0) > 0, {
    message: 'path is required for custom hooks mode',
  });
export type SetGitHooksConfigBody = z.infer<typeof SetGitHooksConfigBodySchema>;

export const GitCompareQuerySchema = GitHostWorktreeQuerySchema.extend({
  ref: z.string().min(1).max(255),
  against: z.string().min(1).max(255).optional(),
});
export type GitCompareQuery = z.infer<typeof GitCompareQuerySchema>;

export const PushGitBodySchema = HostWorktreeBodySchema.extend({
  ref: z.string().min(1).max(255).optional(),
  tag: z.boolean().optional(),
});
export type PushGitBody = z.infer<typeof PushGitBodySchema>;

export const RebaseGitBodySchema = HostWorktreeBodySchema.extend({
  onto: z.string().min(1).max(255),
});
export type RebaseGitBody = z.infer<typeof RebaseGitBodySchema>;

export const RenameGitBranchBodySchema = HostWorktreeBodySchema.extend({
  oldName: z.string().min(1).max(255),
  newName: z.string().min(1).max(255),
});
export type RenameGitBranchBody = z.infer<typeof RenameGitBranchBodySchema>;

export const UpdateGitBranchBodySchema = HostWorktreeBodySchema.extend({
  branch: z.string().min(1).max(255),
});
export type UpdateGitBranchBody = z.infer<typeof UpdateGitBranchBodySchema>;

export const DeleteGitTagBodySchema = HostWorktreeBodySchema.extend({
  tag: z.string().min(1).max(255),
});
export type DeleteGitTagBody = z.infer<typeof DeleteGitTagBodySchema>;

export const DeleteRemoteBranchBodySchema = HostWorktreeBodySchema.extend({
  remote: z.string().min(1).max(255),
  branch: z.string().min(1).max(255),
});
export type DeleteRemoteBranchBody = z.infer<typeof DeleteRemoteBranchBodySchema>;

import { z } from 'zod';
import { AUTH_LOGIN_MAX_LENGTH, AUTH_PASSWORD_MAX_LENGTH } from './session.schema.ts';

export const INVITE_CODE_MAX_LENGTH = 256;
const MEMBER_CAPABILITY_MAX_LENGTH = 128;

export const MemberInviteBodySchema = z.object({
  capabilities: z.array(z.string().min(1).max(MEMBER_CAPABILITY_MAX_LENGTH)).min(1),
});
export type MemberInviteBody = z.infer<typeof MemberInviteBodySchema>;

export const MemberUpdateBodySchema = z.object({
  capabilities: z.array(z.string().min(1).max(MEMBER_CAPABILITY_MAX_LENGTH)).min(1),
});
export type MemberUpdateBody = z.infer<typeof MemberUpdateBodySchema>;

export const MemberRemoveQuerySchema = z.object({
  acknowledge: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});
export type MemberRemoveQuery = z.infer<typeof MemberRemoveQuerySchema>;

export const InviteAcceptBodySchema = z.object({
  code: z.string().min(1).max(INVITE_CODE_MAX_LENGTH),
  login: z.string().min(1).max(AUTH_LOGIN_MAX_LENGTH),
  password: z.string().min(1).max(AUTH_PASSWORD_MAX_LENGTH),
});
export type InviteAcceptBody = z.infer<typeof InviteAcceptBodySchema>;

export const InvitePreviewBodySchema = z.object({
  code: z.string().min(1).max(INVITE_CODE_MAX_LENGTH),
});
export type InvitePreviewBody = z.infer<typeof InvitePreviewBodySchema>;

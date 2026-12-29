import { EntityColorOrHexSchema } from '@harnesys/contracts';
import { z } from 'zod';
import {
  AVATAR_DATA_URL_PATTERN,
  AVATAR_MAX_CHARS,
  PROFILE_NAME_MAX_LENGTH,
} from '../../domain/identity/profile-rules.ts';

export const AUTH_LOGIN_MAX_LENGTH = 1024;
export const AUTH_PASSWORD_MAX_LENGTH = 256;
export const AUTH_NAME_MAX_LENGTH = 256;
export const AUTH_FAMILY_ID_MAX_LENGTH = 128;
export const AUTH_NODE_ID_MAX_LENGTH = 128;
export const AUTH_ACTION_MAX_LENGTH = 128;
export const AUTH_REFRESH_TOKEN_MAX_LENGTH = 1024;

export const SessionLoginBodySchema = z.object({
  login: z.string().min(1).max(AUTH_LOGIN_MAX_LENGTH),
  password: z.string().min(1).max(AUTH_PASSWORD_MAX_LENGTH),
});
export type SessionLoginBody = z.infer<typeof SessionLoginBodySchema>;

export const SessionOwnerInitBodySchema = z.object({
  login: z.string().min(1).max(AUTH_LOGIN_MAX_LENGTH),
  name: z.string().min(1).max(AUTH_NAME_MAX_LENGTH),
  password: z.string().min(1).max(AUTH_PASSWORD_MAX_LENGTH),
});
export type SessionOwnerInitBody = z.infer<typeof SessionOwnerInitBodySchema>;

export const SessionTicketBodySchema = z.object({
  nodeId: z.string().min(1).max(AUTH_NODE_ID_MAX_LENGTH).optional(),
  actions: z.array(z.string().min(1).max(AUTH_ACTION_MAX_LENGTH)).min(1),
});
export type SessionTicketBody = z.infer<typeof SessionTicketBodySchema>;

export const SessionChangePasswordBodySchema = z.object({
  currentPassword: z.string().min(1).max(AUTH_PASSWORD_MAX_LENGTH),
  newPassword: z.string().min(1).max(AUTH_PASSWORD_MAX_LENGTH),
});
export type SessionChangePasswordBody = z.infer<typeof SessionChangePasswordBodySchema>;

export const SessionRevokeBodySchema = z.object({
  familyId: z.string().min(1).max(AUTH_FAMILY_ID_MAX_LENGTH),
});
export type SessionRevokeBody = z.infer<typeof SessionRevokeBodySchema>;

export const SessionUpdateProfileBodySchema = z.object({
  name: z.string().trim().min(1).max(PROFILE_NAME_MAX_LENGTH),
  avatar: z.string().max(AVATAR_MAX_CHARS).regex(AVATAR_DATA_URL_PATTERN).nullable(),
  color: EntityColorOrHexSchema.nullable(),
});
export type SessionUpdateProfileBody = z.infer<typeof SessionUpdateProfileBodySchema>;

export const SCREEN_LOCK_TIMEOUTS = [60, 300, 900, 1800, 3600] as const;

export const TwoFactorCodeSchema = z.object({
  code: z.string().trim().min(6).max(16),
});
export type TwoFactorCodeBody = z.infer<typeof TwoFactorCodeSchema>;

export const TwoFactorPasswordSchema = z.object({
  password: z.string().min(1).max(AUTH_PASSWORD_MAX_LENGTH),
});
export type TwoFactorPasswordBody = z.infer<typeof TwoFactorPasswordSchema>;

export const TwoFactorDisableSchema = TwoFactorPasswordSchema.extend({
  code: z.string().trim().min(6).max(16),
});
export type TwoFactorDisableBody = z.infer<typeof TwoFactorDisableSchema>;

export const TwoFactorVerifySchema = z.object({
  challengeToken: z.string().min(1).max(256),
  code: z.string().trim().min(6).max(16),
});
export type TwoFactorVerifyBody = z.infer<typeof TwoFactorVerifySchema>;

export const ScreenLockSetSchema = z.object({
  password: z.string().min(1).max(AUTH_PASSWORD_MAX_LENGTH),
  pin: z.string().regex(/^\d{4,6}$/),
  timeoutSec: z.union([
    z.literal(60),
    z.literal(300),
    z.literal(900),
    z.literal(1800),
    z.literal(3600),
  ]),
});
export type ScreenLockSetBody = z.infer<typeof ScreenLockSetSchema>;

export const ScreenLockClearSchema = z.object({
  password: z.string().min(1).max(AUTH_PASSWORD_MAX_LENGTH),
});
export type ScreenLockClearBody = z.infer<typeof ScreenLockClearSchema>;

export const ScreenLockVerifySchema = z.object({
  pin: z.string().regex(/^\d{4,6}$/),
});
export type ScreenLockVerifyBody = z.infer<typeof ScreenLockVerifySchema>;

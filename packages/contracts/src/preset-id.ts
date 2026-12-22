import { z } from 'zod';

export const PRESET_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}\/[a-z0-9][a-z0-9-]{0,63}$/;
export const PRESET_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

export const PresetIdSchema = z.string().regex(PRESET_ID_PATTERN);
export type PresetId = z.infer<typeof PresetIdSchema>;

export const PresetSlugSchema = z.string().regex(PRESET_SLUG_PATTERN);
export type PresetSlug = z.infer<typeof PresetSlugSchema>;

export const SemverSchema = z.string().regex(/^\d+\.\d+\.\d+$/);
export type Semver = z.infer<typeof SemverSchema>;

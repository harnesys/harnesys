import { z } from 'zod';

export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export const LogFileSchema = z.object({
  path: z.string().min(1),
  maxSizeBytes: z.coerce.number().int().positive().default(10_485_760),
  maxFiles: z.coerce.number().int().positive().default(5),
});

const OptionalLogLevelSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
);

const OptionalLogPrettySchema = z.preprocess((value) => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === '') {
      return undefined;
    }
    if (normalized === 'true' || normalized === '1') {
      return true;
    }
    if (normalized === 'false' || normalized === '0') {
      return false;
    }
  }
  return value;
}, z.boolean().optional());

const OptionalLogFileSchema = z.preprocess((value) => {
  if (
    typeof value === 'object' &&
    value !== null &&
    'path' in value &&
    typeof (value as { path?: unknown }).path === 'string' &&
    (value as { path: string }).path.trim() === ''
  ) {
    return undefined;
  }
  return value;
}, LogFileSchema.optional());

export const LoggingBindingSchema = z.object({
  level: OptionalLogLevelSchema,
  pretty: OptionalLogPrettySchema,
  file: OptionalLogFileSchema,
});

export type LogFileOptions = z.infer<typeof LogFileSchema>;
export type LoggingBinding = z.infer<typeof LoggingBindingSchema>;

export interface LoggingConfig {
  level: LogLevel;
  pretty: boolean;
  file?: LogFileOptions;
}

function resolveEnvironment(config: unknown, env: string | undefined): string | undefined {
  if (env !== undefined && env.trim() !== '') {
    return env.trim();
  }
  if (typeof config === 'object' && config !== null) {
    const configured = (config as { environment?: unknown }).environment;
    if (typeof configured === 'string' && configured.trim() !== '') {
      return configured.trim();
    }
  }
  return undefined;
}

export function readLoggingConfig(config: unknown, env: string | undefined): LoggingConfig {
  const section = (config as Record<string, unknown>).logging;
  const binding = LoggingBindingSchema.parse(section ?? {});
  const resolvedEnv = resolveEnvironment(config, env);
  return {
    level: binding.level ?? (resolvedEnv === 'test' ? 'silent' : 'info'),
    pretty: binding.pretty ?? resolvedEnv !== 'production',
    file: binding.file,
  };
}

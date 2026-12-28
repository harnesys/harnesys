import { z } from 'zod';

export const ServerCorsBindingSchema = z.object({
  allowedOrigins: z.array(z.string()).default([]),
  allowTauriOrigins: z.boolean().optional(),
  allowLocalDevOrigins: z.boolean().optional(),
  maxAge: z.coerce.number().int().nonnegative().default(600),
});

export type ServerCorsBinding = z.infer<typeof ServerCorsBindingSchema>;

export const ServerBindingSchema = z.object({
  host: z.string().default('0.0.0.0'),
  port: z.coerce.number().int().positive().default(47474),
  api: z
    .object({
      prefix: z.string().default('api'),
      version: z
        .string()
        .nullable()
        .optional()
        .transform((value) => value || undefined),
    })
    .prefault({}),
  cors: ServerCorsBindingSchema.optional(),
});

export type ServerBinding = z.infer<typeof ServerBindingSchema>;

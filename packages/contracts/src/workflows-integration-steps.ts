import { z } from 'zod';
import { WorkflowJsonSchemaSchema } from './workflows-json-schema.ts';
import { WorkflowNodeBaseShape } from './workflows-node-base.ts';

export const WORKFLOW_HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'] as const;
export type WorkflowHttpMethod = (typeof WORKFLOW_HTTP_METHODS)[number];
export const WorkflowHttpMethodSchema = z.enum(WORKFLOW_HTTP_METHODS);

const VAULT_NAME_PATTERN = '[A-Za-z][A-Za-z0-9_-]{0,63}';
export const WorkflowVaultRefSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(
    new RegExp(`^(?:secret|var):${VAULT_NAME_PATTERN}$`),
    'expected a vault reference like secret:NAME or var:NAME',
  );
export type WorkflowVaultRef = z.infer<typeof WorkflowVaultRefSchema>;

export const WorkflowVaultSecretRefSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(
    new RegExp(`^(?:secret:${VAULT_NAME_PATTERN}|\\$\\{secret:${VAULT_NAME_PATTERN}\\})$`),
    'expected a Vault secret reference like secret:NAME or ${secret:NAME}',
  );
export type WorkflowVaultSecretRef = z.infer<typeof WorkflowVaultSecretRefSchema>;

export const WorkflowHttpAuthObjectSchema = z
  .object({
    ref: WorkflowVaultSecretRefSchema,
    scheme: z.enum(['bearer', 'basic', 'header']).default('bearer'),
    header: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/, 'expected a valid HTTP header name')
      .max(100)
      .optional(),
    username: z.string().max(200).optional(),
  })
  .strict()
  .superRefine((auth, ctx) => {
    if (auth.scheme === 'header' && auth.header === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['header'],
        message: 'auth.header is required when auth.scheme is "header"',
      });
    }
    if (auth.scheme === 'basic' && (auth.username === undefined || auth.username.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['username'],
        message: 'auth.username is required when auth.scheme is "basic"',
      });
    }
  });
export type WorkflowHttpAuthObject = z.infer<typeof WorkflowHttpAuthObjectSchema>;

export const WorkflowHttpAuthSchema = z.union([
  WorkflowVaultSecretRefSchema,
  WorkflowHttpAuthObjectSchema,
]);
export type WorkflowHttpAuth = z.infer<typeof WorkflowHttpAuthSchema>;

export const WORKFLOW_HTTP_HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

export const WorkflowHttpQueryValueSchema = z.union([
  z.string().max(4000),
  z.number().finite(),
  z.boolean(),
]);
export const WorkflowHttpQuerySchema = z.record(
  z.string().trim().min(1).max(200),
  WorkflowHttpQueryValueSchema,
);
export type WorkflowHttpQuery = z.infer<typeof WorkflowHttpQuerySchema>;

export const HttpNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('http'),
    method: WorkflowHttpMethodSchema.default('GET'),
    url: z.string().trim().min(1).max(4000),
    headers: z
      .record(
        z.string().regex(WORKFLOW_HTTP_HEADER_NAME, 'expected a valid HTTP header name').max(100),
        z.string().max(4000),
      )
      .optional(),
    query: WorkflowHttpQuerySchema.optional(),
    body: z
      .unknown()
      .describe('Optional JSON body rendered from templates; sent for non-GET/HEAD methods.')
      .optional(),
    auth: WorkflowHttpAuthSchema.optional(),
    outputSchema: WorkflowJsonSchemaSchema.optional(),
  })
  .strict();
export type HttpNode = z.infer<typeof HttpNodeSchema>;

export const ToolNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('tool'),
    name: z.string().trim().min(1).max(200),
    input: z.record(z.string(), z.unknown()).default({}),
    outputSchema: WorkflowJsonSchemaSchema.optional(),
  })
  .strict();
export type ToolNode = z.infer<typeof ToolNodeSchema>;

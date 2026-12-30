import { z } from 'zod';
import { JsonSchemaSubsetSchema, validateInputSchema } from './json-schema.ts';

export const DASHBOARD_SCHEMA_VERSION = 1;

const RectSchema = z.object({
  x: z.number().int().min(0).multipleOf(8),
  y: z.number().int().min(0).multipleOf(8),
  w: z.number().int().positive().multipleOf(8),
  h: z.number().int().positive().multipleOf(8),
});

/** A starter widget document offered to the dashboard template gallery. */
export interface DashboardWidgetTemplateDescriptor {
  id: string;
  title: string;
  description: string;
  rect: { x: number; y: number; w: number; h: number };
  /** WidgetDoc JSON with `:orgId` placeholders in org API paths. */
  doc: Record<string, unknown>;
}

export const DashboardWidgetTemplateDescriptorSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/, 'template id must be lowercase kebab-case'),
  title: z.string().min(1).max(120),
  description: z.string().max(500).default(''),
  rect: RectSchema,
  doc: z.record(z.string(), z.unknown()),
});

/** A read-only org API data source exposed to dashboard widgets through an add-on route. */
export interface DashboardCatalogDescriptor {
  id: string;
  label: string;
  description: string;
  method: 'GET' | 'POST';
  path: string;
  querySchema?: Record<string, unknown>;
  responseSchema: Record<string, unknown>;
  refreshTopics: string[];
  templates: DashboardWidgetTemplateDescriptor[];
}

export const DashboardCatalogDescriptorSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]*$/, 'entry id must be lowercase kebab-case'),
    label: z.string().min(1).max(120),
    description: z.string().max(500).default(''),
    method: z.enum(['GET', 'POST']).default('GET'),
    /** Add-on route path, e.g. `/schedules`; the host mounts it under the add-on route prefix. */
    path: z
      .string()
      .regex(/^\/[A-Za-z0-9/_:.-]*$/, 'path must start with / and use :param segments'),
    querySchema: JsonSchemaSubsetSchema.optional(),
    responseSchema: JsonSchemaSubsetSchema,
    refreshTopics: z.array(z.string().min(1).max(64)).max(20).default([]),
    templates: z.array(DashboardWidgetTemplateDescriptorSchema).max(20).default([]),
  })
  .superRefine((descriptor, ctx) => {
    if (descriptor.querySchema !== undefined) {
      for (const violation of validateInputSchema(descriptor.querySchema)) {
        ctx.addIssue({
          code: 'custom',
          path: ['querySchema', violation.path],
          message: `${violation.code}: ${violation.message}`,
        });
      }
    }
    const schemaViolations = validateInputSchema(descriptor.responseSchema);
    for (const violation of schemaViolations) {
      ctx.addIssue({
        code: 'custom',
        path: ['responseSchema', violation.path],
        message: `${violation.code}: ${violation.message}`,
      });
    }
    const ids = new Set<string>();
    for (const [index, template] of descriptor.templates.entries()) {
      if (ids.has(template.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['templates', index, 'id'],
          message: `duplicate template id: ${template.id}`,
        });
      }
      ids.add(template.id);
    }
  });

export const dashboardFamily = {
  family: 'dashboard',
  versions: [DASHBOARD_SCHEMA_VERSION],
  schema: (v: number): z.ZodType => {
    if (v !== DASHBOARD_SCHEMA_VERSION) {
      throw new Error(`dashboard descriptor schema version ${v} is not supported`);
    }
    return DashboardCatalogDescriptorSchema;
  },
};

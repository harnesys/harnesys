import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Inject, Injectable, Logger } from '@harnesys/brix';
import {
  WorkflowSlugSchema,
  WorkflowSpecSchema,
  type WorkflowTemplate,
  WorkflowTemplateSchema,
} from '@harnesys/contracts';
import { z } from 'zod';
import { bundledAssetsRoot } from '../../../../const.ts';
import { BundledWorkflowTemplatesPort } from '../../../domain/workflow/definition/workflow-template.repository.port.ts';

const BundledTemplateFileSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  description: z.string().max(4000).optional(),
  tags: z.array(z.string().trim().min(1).max(48)).max(50).optional(),
  spec: WorkflowSpecSchema,
});

type TemplateLogger = Pick<Logger, 'warn'>;

function listTemplateFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort();
}

function templateIdForStem(stem: string): string | null {
  const parsed = WorkflowSlugSchema.safeParse(stem);
  return parsed.success ? `bundled:${parsed.data}` : null;
}

function parseBundledTemplate(
  file: string,
  text: string,
  logger: TemplateLogger | undefined,
): WorkflowTemplate | null {
  const id = templateIdForStem(file.slice(0, -'.json'.length));
  if (id === null) {
    logger?.warn({ file }, 'bundled workflow template skipped: invalid file stem');
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    logger?.warn({ file, error }, 'bundled workflow template skipped: invalid JSON');
    return null;
  }
  const parsed = BundledTemplateFileSchema.safeParse(raw);
  if (!parsed.success) {
    logger?.warn(
      { file, issues: parsed.error.issues },
      'bundled workflow template skipped: schema',
    );
    return null;
  }
  const data = parsed.data;
  const template = WorkflowTemplateSchema.safeParse({
    id,
    source: 'bundled',
    name: data.name ?? data.spec.meta.name,
    description: data.description ?? data.spec.meta.description ?? '',
    tags: data.tags ?? data.spec.meta.tags,
    spec: data.spec,
  });
  if (!template.success) {
    logger?.warn(
      { file, issues: template.error.issues },
      'bundled workflow template skipped: template schema',
    );
    return null;
  }
  return template.data;
}

export function loadBundledWorkflowTemplates(
  dir: string,
  logger?: TemplateLogger,
): WorkflowTemplate[] {
  if (!existsSync(dir)) {
    return [];
  }
  let files: string[];
  try {
    files = listTemplateFiles(dir);
  } catch (error) {
    logger?.warn({ dir, error }, 'bundled workflow templates directory unreadable');
    return [];
  }
  const templates: WorkflowTemplate[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(join(dir, file), 'utf8');
    } catch (error) {
      logger?.warn({ file, error }, 'bundled workflow template skipped: unreadable file');
      continue;
    }
    const template = parseBundledTemplate(file, text, logger);
    if (template === null || seen.has(template.id)) {
      continue;
    }
    seen.add(template.id);
    templates.push(template);
  }
  return templates;
}

@Injectable()
export class BundledWorkflowTemplatesLoader extends BundledWorkflowTemplatesPort {
  constructor(@Inject(Logger) private readonly logger: Logger) {
    super();
  }

  override async list(): Promise<WorkflowTemplate[]> {
    return loadBundledWorkflowTemplates(join(bundledAssetsRoot(), 'workflows'), this.logger);
  }
}

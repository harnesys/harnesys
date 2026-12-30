import { Injectable } from '@harnesys/brix';
import { checkWidgetDoc } from '@harnesys/contracts';
import type { Violation } from '@harnesys/sdk';
import { DashboardCatalogDescriptorSchema } from '@harnesys/sdk';
import type { z } from 'zod';
import { AddonManifestInvalidException } from '../../../../domain/addons/errors.ts';
import type { FamilyModule } from '../../../../domain/addons/family-module.ts';
import type { Disposable, OwnerKey } from '../../../../domain/addons/owner.ts';
import { ownerKeyId } from '../../../../domain/addons/owner.ts';

type DashboardSchema = z.infer<typeof DashboardCatalogDescriptorSchema>;

const TEMPLATE_CHECK_ORG = 'template-org';

export interface AddonDashboardEntry {
  owner: OwnerKey;
  entryId: string;
  label: string;
  description: string;
  method: 'GET' | 'POST';
  path: string;
  querySchema?: Record<string, unknown>;
  responseSchema: Record<string, unknown>;
  refreshTopics: readonly string[];
  templates: readonly AddonDashboardTemplate[];
}

export interface AddonDashboardTemplate {
  templateId: string;
  title: string;
  description: string;
  rect: { x: number; y: number; w: number; h: number };
  doc: Record<string, unknown>;
}

@Injectable()
export class AddonDashboardTable {
  private readonly entries = new Map<string, AddonDashboardEntry>();

  register(owner: OwnerKey, d: DashboardSchema): Disposable {
    const key = `${ownerKeyId(owner)}/dashboard/${d.id}`;
    this.entries.set(key, {
      owner,
      entryId: d.id,
      label: d.label,
      description: d.description,
      method: d.method,
      path: d.path,
      ...(d.querySchema === undefined
        ? {}
        : { querySchema: d.querySchema as Record<string, unknown> }),
      responseSchema: d.responseSchema as Record<string, unknown>,
      refreshTopics: [...d.refreshTopics],
      templates: d.templates.map((template) => ({
        templateId: template.id,
        title: template.title,
        description: template.description,
        rect: { ...template.rect },
        doc: template.doc,
      })),
    });
    return {
      dispose: () => {
        this.entries.delete(key);
      },
    };
  }

  removeOwner(owner: OwnerKey): void {
    const prefix = `${ownerKeyId(owner)}/`;
    for (const key of this.entries.keys()) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key);
      }
    }
  }

  list(orgId: string): AddonDashboardEntry[] {
    return [...this.entries.values()].filter((entry) => entry.owner.orgId === orgId);
  }
}

function templateViolations(owner: OwnerKey, d: DashboardSchema): Violation[] {
  const violations: Violation[] = [];
  for (const template of d.templates) {
    const replaced = JSON.parse(
      JSON.stringify(template.doc).replaceAll(':orgId', TEMPLATE_CHECK_ORG),
    ) as unknown;
    const checked = checkWidgetDoc(TEMPLATE_CHECK_ORG, replaced);
    if (checked.ok) {
      continue;
    }
    for (const issue of checked.issues) {
      violations.push({
        path: `${owner.addonId}.dashboard.${d.id}.templates.${template.id}${issue.path === '' ? '' : `.${issue.path}`}`,
        code: 'dashboard_invalid_template',
        message: issue.message,
        severity: 'error',
      });
    }
  }
  return violations;
}

@Injectable()
export class DashboardFamilyModule implements FamilyModule<DashboardSchema> {
  readonly family = 'dashboard';
  readonly versions = [1] as const;
  readonly handlers = [];
  readonly permissions: readonly string[] = [];

  constructor(private readonly table: AddonDashboardTable) {}

  schema(_v: number): z.ZodType<DashboardSchema> {
    return DashboardCatalogDescriptorSchema as z.ZodType<DashboardSchema>;
  }

  register(owner: OwnerKey, d: DashboardSchema): Disposable {
    const violations = templateViolations(owner, d);
    if (violations.length > 0) {
      throw new AddonManifestInvalidException(violations);
    }
    return this.table.register(owner, d);
  }
}

import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@harnesys/brix';
import type {
  TriggerFireListResponse,
  TriggerInstanceStatus,
  TriggerInstanceView,
  TriggerScriptRunList,
} from '@harnesys/contracts';
import { TriggerScriptTestRequestSchema } from '@harnesys/contracts';
import type { JsonObject } from '@harnesys/sdk';
import { z } from 'zod';
import { ListTriggerScriptRunsUseCase } from '../../application/addons/triggers/list-trigger-script-runs.use-case.ts';
import { ManageTriggerInstanceUseCase } from '../../application/addons/triggers/manage-instance.use-case.ts';
import { TestTriggerScriptUseCase } from '../../application/addons/triggers/test-trigger-script.use-case.ts';
import { TriggerTargetUnionSchema } from '../../application/addons/triggers/trigger-target.schema.ts';
import {
  missingTargetWarning,
  triggerTargetHealth,
} from '../../application/addons/triggers/trigger-target-health.ts';
import { principalUserId } from '../../application/threads/run-attribution.ts';
import { AddonException } from '../../domain/addons/errors.ts';
import { PLATFORM_TRIGGER_OWNER } from '../../domain/addons/platform-trigger.ts';
import { OrgAddonRepositoryPort } from '../../domain/addons/ports/org-addon-repository.port.ts';
import type {
  TriggerInstancePatch,
  TriggerInstanceRow,
} from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { AddonOrgAdminGuard } from '../guards/addon-org-admin.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

const UpsertBodySchema = z.object({
  triggerId: z.string().min(1),
  label: z.string().min(1),
  config: z.record(z.string(), z.unknown()).default({}),
  instructions: z.string().default(''),
  target: TriggerTargetUnionSchema.optional(),
  enabled: z.boolean().default(true),
  once: z.boolean().default(false),
});
const PatchBodySchema = z.object({
  label: z.string().min(1).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  instructions: z.string().optional(),
  target: TriggerTargetUnionSchema.optional(),
  enabled: z.boolean().optional(),
  once: z.boolean().optional(),
});
const TriggerPageQuerySchema = z.object({
  limit: z.coerce.number().int().positive().max(100).default(20),
});
const TriggerListQuerySchema = z.object({
  archived: z.enum(['1', 'true']).optional(),
});

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/addons/:addonId/triggers')
export class AddonsOrgTriggersController {
  constructor(
    private readonly manage: ManageTriggerInstanceUseCase,
    private readonly instances: TriggerInstanceRepositoryPort,
    private readonly orgAddons: OrgAddonRepositoryPort,
    private readonly scriptRunList: ListTriggerScriptRunsUseCase,
    private readonly testScript: TestTriggerScriptUseCase,
    private readonly threads: ThreadRepositoryPort,
  ) {}
  @Get()
  async list(
    @Param('orgId') orgId: string,
    @Param('addonId') addonId: string,
    @Query(TriggerListQuerySchema) query: z.infer<typeof TriggerListQuerySchema>,
  ): Promise<{ items: TriggerInstanceView[] }> {
    const rows = await this.instances.list(orgId, addonId, {
      ...(query.archived === undefined ? {} : { archived: true }),
    });
    return { items: await Promise.all(rows.map((row) => this.viewOf(row))) };
  }

  @UseGuards(AddonOrgAdminGuard)
  @Post()
  async create(
    @Param('orgId') orgId: string,
    @Param('addonId') addonId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpsertBodySchema) body: z.infer<typeof UpsertBodySchema>,
  ): Promise<TriggerInstanceView> {
    const created = await this.manage.create({
      orgId,
      addonId,
      triggerId: body.triggerId,
      label: body.label,
      config: body.config as JsonObject,
      instructions: body.instructions,
      ...(body.target === undefined ? {} : { target: body.target }),
      enabled: body.enabled,
      once: body.once,
      actor: { kind: 'user', id: principalUserId(principal) ?? 'admin' },
      actorUserId: principalUserId(principal),
    });
    return this.viewOf(created);
  }

  @UseGuards(AddonOrgAdminGuard)
  @Patch(':tid')
  async patch(
    @Param('orgId') orgId: string,
    @Param('addonId') addonId: string,
    @Param('tid') tid: string,
    @Body(PatchBodySchema) body: z.infer<typeof PatchBodySchema>,
  ): Promise<TriggerInstanceView> {
    if (addonId !== PLATFORM_TRIGGER_OWNER) {
      await this.assertRow(orgId, addonId);
    }
    const patch: TriggerInstancePatch = {};
    if (body.label !== undefined) {
      patch.label = body.label;
    }
    if (body.config !== undefined) {
      patch.configJson = JSON.stringify(body.config);
    }
    if (body.instructions !== undefined) {
      patch.instructions = body.instructions;
    }
    if (body.target !== undefined) {
      patch.targetJson = JSON.stringify(body.target);
    }
    if (body.enabled !== undefined) {
      patch.enabled = body.enabled;
    }
    if (body.once !== undefined) {
      patch.once = body.once;
    }
    await this.manage.patch(orgId, tid, patch);
    const row = await this.instances.find(orgId, tid);
    if (!row) {
      throw new AddonException('not_found', 404, `Trigger instance not found: ${tid}`);
    }
    return this.viewOf(row);
  }

  @UseGuards(AddonOrgAdminGuard)
  @Delete(':tid')
  async delete(@Param('orgId') orgId: string, @Param('tid') tid: string): Promise<void> {
    await this.manage.delete({ orgId, instanceId: tid });
  }

  @UseGuards(AddonOrgAdminGuard)
  @Post(':tid/archive')
  async archive(@Param('orgId') orgId: string, @Param('tid') tid: string): Promise<void> {
    await this.manage.archive({ orgId, instanceId: tid });
  }

  @UseGuards(AddonOrgAdminGuard)
  @Post(':tid/restore')
  async restore(@Param('orgId') orgId: string, @Param('tid') tid: string): Promise<void> {
    await this.manage.restore({ orgId, instanceId: tid });
  }

  @UseGuards(AddonOrgAdminGuard)
  @Post(':tid/enable')
  async enable(@Param('orgId') orgId: string, @Param('tid') tid: string): Promise<void> {
    await this.manage.enable({ orgId, instanceId: tid });
  }

  @UseGuards(AddonOrgAdminGuard)
  @Post(':tid/disable')
  async disable(@Param('orgId') orgId: string, @Param('tid') tid: string): Promise<void> {
    await this.manage.disable({ orgId, instanceId: tid });
  }

  @UseGuards(AddonOrgAdminGuard)
  @Get(':tid/script-runs')
  async scriptRuns(
    @Param('orgId') orgId: string,
    @Param('addonId') addonId: string,
    @Param('tid') tid: string,
    @Query(TriggerPageQuerySchema) query: z.infer<typeof TriggerPageQuerySchema>,
  ): Promise<TriggerScriptRunList> {
    if (addonId !== PLATFORM_TRIGGER_OWNER) {
      await this.assertRow(orgId, addonId);
    }
    return await this.scriptRunList.execute({
      orgId,
      addonId,
      instanceId: tid,
      limit: query.limit,
    });
  }

  @Get(':tid/fires')
  async fires(
    @Param('orgId') orgId: string,
    @Param('addonId') addonId: string,
    @Param('tid') tid: string,
    @Query(TriggerPageQuerySchema) query: z.infer<typeof TriggerPageQuerySchema>,
  ): Promise<TriggerFireListResponse> {
    await this.assertInstanceOwner(orgId, addonId, tid);
    return { items: await this.instances.listFires(orgId, tid, query.limit) };
  }

  @UseGuards(AddonOrgAdminGuard)
  @Post(':tid/scripts/test')
  async testScriptRoute(
    @Param('orgId') orgId: string,
    @Param('addonId') addonId: string,
    @Param('tid') tid: string,
    @Body(TriggerScriptTestRequestSchema) body: z.infer<typeof TriggerScriptTestRequestSchema>,
  ) {
    if (addonId !== PLATFORM_TRIGGER_OWNER) {
      await this.assertRow(orgId, addonId);
    }
    return await this.testScript.execute({ orgId, addonId, instanceId: tid, body });
  }

  private async assertRow(orgId: string, addonId: string): Promise<void> {
    if (!(await this.orgAddons.find(orgId, addonId))) {
      throw new AddonException('not_found', 404, `Addon is not installed here: ${addonId}`);
    }
  }

  private async assertInstanceOwner(
    orgId: string,
    addonId: string,
    instanceId: string,
  ): Promise<void> {
    const row = await this.instances.find(orgId, instanceId);
    if (row === null || row.addonId !== addonId) {
      throw new AddonException('not_found', 404, `Trigger instance not found: ${instanceId}`);
    }
  }

  private async viewOf(row: TriggerInstanceRow): Promise<TriggerInstanceView> {
    const health = await triggerTargetHealth(this.threads, row.orgId, row);
    const warnings =
      row.archivedAt === null && health.missing && health.threadId !== null
        ? [missingTargetWarning(row.enabled, health.threadId)]
        : [];
    return {
      instanceId: row.id,
      addonId: row.addonId,
      triggerId: row.triggerId,
      label: row.label,
      config: this.jsonOf(row.configJson),
      instructions: row.instructions,
      target: this.parseOf(row.targetJson),
      status: this.statusOf(row),
      once: row.once,
      archivedAt: row.archivedAt,
      warnings,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private statusOf(row: TriggerInstanceRow): TriggerInstanceStatus {
    if (row.archivedAt !== null) {
      return 'archived';
    }
    return row.enabled ? 'active' : 'paused';
  }

  private jsonOf(json: string): Record<string, unknown> {
    try {
      const parsed: unknown = JSON.parse(json);
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Malformed rows surface as empty config.
    }
    return {};
  }

  private parseOf(json: string): unknown {
    try {
      return JSON.parse(json) as unknown;
    } catch {
      // Malformed rows surface as a null target.
      return null;
    }
  }
}

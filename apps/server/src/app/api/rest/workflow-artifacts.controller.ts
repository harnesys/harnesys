import { Controller, Get, Param, UseGuards } from '@harnesys/brix';
import { WORKFLOW_ARTIFACTS_PATH_SEGMENT } from '@harnesys/contracts';
import { WorkflowArtifactService } from '../../application/workflows/runs/workflow-artifact.service.ts';
import { WorkflowAuditService } from '../../application/workflows/runs/workflow-audit.service.ts';
import { WorkflowActorResolver } from '../../application/workflows/runs/workflow-actor.resolver.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { contentDisposition } from './content-disposition.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller(`orgs/:orgId/${WORKFLOW_ARTIFACTS_PATH_SEGMENT}`)
export class WorkflowArtifactsController {
  constructor(
    private readonly artifacts: WorkflowArtifactService,
    private readonly actors: WorkflowActorResolver,
    private readonly audit: WorkflowAuditService,
  ) {}

  @Get(':artifactId/content')
  async content(
    @Param('orgId') orgId: string,
    @Param('artifactId') artifactId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<Response> {
    const { artifact, bytes } = await this.artifacts.readContent({ orgId, artifactId });
    const actor =
      principal.kind === 'user' ? await this.actors.refOfUser(orgId, principal.userId) : null;
    await this.audit.record({
      orgId,
      actor,
      action: 'workflow_artifact_read',
      resource: artifact.id,
      result: 'ok',
    });
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': artifact.contentType || 'application/octet-stream',
        'Content-Disposition': contentDisposition('inline', artifact.name ?? artifact.id),
        'Cache-Control': 'private, no-store',
      },
    });
  }
}

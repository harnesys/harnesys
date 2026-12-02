import { Controller, Get, Param, UseGuards } from '@harnesys/brix';
import type { EventCatalogListResponse } from '@harnesys/contracts';
import { EventCatalogPort } from '../../domain/events/event-catalog.port.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/events')
export class EventsCatalogController {
  constructor(private readonly catalog: EventCatalogPort) {}

  @Get()
  async list(@Param('orgId') orgId: string): Promise<EventCatalogListResponse> {
    return { items: await this.catalog.list(orgId) };
  }
}

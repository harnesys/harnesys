import { Controller, Param, Post, UseGuards } from '@harnesys/brix';
import type { HostDoctorReport } from '@harnesys/contracts';
import { RunHostDoctorUseCase } from '../../application/hosts/run-host-doctor.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/hosts')
export class HostDoctorController {
  constructor(private readonly runDoctor: RunHostDoctorUseCase) {}

  @Post(':hostId/doctor')
  doctor(
    @Param('orgId') orgId: string,
    @Param('hostId') hostId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<HostDoctorReport> {
    return this.runDoctor.execute({ principal, orgId, hostId });
  }
}

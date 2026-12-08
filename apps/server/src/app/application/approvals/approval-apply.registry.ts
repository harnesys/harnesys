import { Injectable } from '@harnesys/brix';
import type { ApprovalKind } from '@harnesys/contracts';
import { ApprovalApplyPort } from '../../domain/approval/approval-apply.port.ts';

@Injectable()
export class ApprovalApplyRegistry {
  private readonly handlers = new Map<ApprovalKind, ApprovalApplyPort>();

  register(handler: ApprovalApplyPort): void {
    const existing = this.handlers.get(handler.kind);
    if (existing !== undefined && existing !== handler) {
      throw new Error(`approval apply handler already registered for kind ${handler.kind}`);
    }
    this.handlers.set(handler.kind, handler);
  }

  get(kind: ApprovalKind): ApprovalApplyPort | undefined {
    return this.handlers.get(kind);
  }
}

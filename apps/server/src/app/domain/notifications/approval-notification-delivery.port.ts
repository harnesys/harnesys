export interface ApprovalDeliveryInput {
  approvalId: string;
  title: string;
  text: string;
  createdAt: string;
  recipientActorIds: readonly string[];
}

export abstract class ApprovalNotificationDeliveryPort {
  abstract enqueueApproval(orgId: string, input: ApprovalDeliveryInput): Promise<void>;
}

import { Injectable } from '@harnesys/brix';
import type {
  InboundMessageSchema,
  InboundMessageSender,
  TransportSender,
  TriggerFireOutcomeSchema,
} from '@harnesys/sdk';
import type { z } from 'zod';
import type { BridgeInboundOutcome } from '../../../application/addons/bridge/bridge-inbound.port.ts';
import type { HostCallContext } from '../../../domain/addons/host-service.ts';
import { InboundAttachmentResolver } from '../bridge/inbound-attachment.resolver.ts';
import type { BridgeInboundInput } from '../families/sinks-reference.ts';
import { TransportInboundService } from '../families/transport/transport.family.ts';
import { TriggerFireService } from '../families/trigger/trigger-fire.sink.ts';
import { WorkerReportService } from '../families/worker/worker.family.ts';
import type { TriggerFireInput } from '../services/sinks.ts';
import { BridgeInboundSink, TriggerFireSink, WorkerReportSink } from '../services/sinks.ts';

type InboundMessage = z.infer<typeof InboundMessageSchema>;
type TriggerFireOutcome = z.infer<typeof TriggerFireOutcomeSchema>;

@Injectable()
export class TriggerFireSinkAdapter extends TriggerFireSink {
  constructor(private readonly fires: TriggerFireService) {
    super();
  }

  override async fire(ctx: HostCallContext, input: TriggerFireInput): Promise<TriggerFireOutcome> {
    return await this.fires.fire({
      orgId: ctx.orgId,
      addonId: ctx.addonId,
      instanceId: input.instanceId,
      runKey: input.runKey,
      ...(input.text === undefined ? {} : { text: input.text }),
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.fields === undefined ? {} : { fields: input.fields }),
      ...(input.payload === undefined ? {} : { payload: input.payload }),
    });
  }
}

@Injectable()
export class BridgeInboundSinkAdapter extends BridgeInboundSink {
  constructor(
    private readonly inboundService: TransportInboundService,
    private readonly attachments: InboundAttachmentResolver,
  ) {
    super();
  }

  override async inbound(
    ctx: HostCallContext,
    message: InboundMessage,
  ): Promise<BridgeInboundOutcome> {
    const resolved = await this.attachments.resolve(ctx.orgId, message.attachments ?? []);
    const from = toTransportSender(message.from);
    const input: BridgeInboundInput = {
      orgId: ctx.orgId,
      addonId: ctx.addonId,
      message: {
        channel: message.channel,
        text: message.text,
        ...(from === undefined ? {} : { from }),
      },
      ...(resolved.length === 0 ? {} : { attachments: resolved }),
    };
    return await this.inboundService.inbound(input);
  }
}

function toTransportSender(from: InboundMessageSender | undefined): TransportSender | undefined {
  if (from === undefined || from === '') {
    return undefined;
  }
  return typeof from === 'string' ? { providerUserId: from } : from;
}

@Injectable()
export class WorkerReportSinkAdapter extends WorkerReportSink {
  constructor(private readonly reportService: WorkerReportService) {
    super();
  }

  override async report(
    ctx: HostCallContext,
    input: { workerId: string; state: 'running' | 'stopped' | 'failed'; code?: string },
  ): Promise<void> {
    await this.reportService.report({
      orgId: ctx.orgId,
      addonId: ctx.addonId,
      workerId: input.workerId,
      state: input.state,
      ...(input.code === undefined ? {} : { code: input.code }),
    });
  }
}

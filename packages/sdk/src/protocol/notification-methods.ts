import { z } from 'zod';
import { CallMetaSchema } from './meta.ts';
import { hostMethod } from './method-spec.ts';

const empty = z.object({});
const str = z.string().min(1);

export const notificationMethods = {
  'notification.deliver': hostMethod(
    z
      .object({
        channelKind: str,
        recipient: z.record(z.string(), z.string()),
        title: str,
        text: z.string(),
        fields: z.array(z.object({ label: str, value: z.string(), href: str.optional() })),
        event: z.object({ name: str, occurredAt: str }),
        instanceId: str,
      })
      .extend({ _meta: CallMetaSchema }),
    empty,
  ),
};

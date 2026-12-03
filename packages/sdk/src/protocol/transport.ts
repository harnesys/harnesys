import { z } from 'zod';

export type MessageFormat = 'text' | 'markdown' | 'html';

export interface TransportAttachment {
  id?: string;
  kind?: string;
  name?: string;
  mimeType?: string;
  url?: string;
  path?: string;
  dataBase64?: string;
}

export interface TransportOption {
  id: string;
  label: string;
}

export const TransportSenderSchema = z.object({
  providerUserId: z.string().min(1),
  displayName: z.string().optional(),
});

export type TransportSender = z.infer<typeof TransportSenderSchema>;

export interface TransportMessage {
  channel: string;
  text: string;
  format?: MessageFormat;
  replyTo?: string;
  topic?: string;
  from?: TransportSender;
  attachments?: TransportAttachment[];
  options?: TransportOption[];
}

export const TransportAttachmentSchema = z
  .object({
    id: z.string().optional(),
    kind: z.string().optional(),
    name: z.string().optional(),
    mimeType: z.string().optional(),
    url: z.string().min(1).optional(),
    path: z.string().min(1).optional(),
    dataBase64: z.string().min(1).optional(),
  })
  .refine(
    (value) =>
      [value.url, value.path, value.dataBase64].filter((entry) => entry !== undefined).length === 1,
    { message: 'exactly one of url, path or dataBase64 is required' },
  );

export const TransportOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
});

export const TransportMessageSchema = z.object({
  channel: z.string().min(1),
  text: z.string(),
  format: z.enum(['text', 'markdown', 'html']).optional(),
  replyTo: z.string().optional(),
  topic: z.string().optional(),
  from: TransportSenderSchema.optional(),
  attachments: z.array(TransportAttachmentSchema).optional(),
  options: z.array(TransportOptionSchema).optional(),
});

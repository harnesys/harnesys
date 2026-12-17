import { z } from 'zod';

export const transcriptionBody = z.object({
  provider: z.string().trim().min(1),
  model: z.string().trim().min(1),
  audioBase64: z.string().min(1),
  mimeType: z.string().trim().min(1).optional(),
  language: z.string().trim().min(2).max(16).optional(),
  prompt: z.string().trim().min(1).max(1000).optional(),
});

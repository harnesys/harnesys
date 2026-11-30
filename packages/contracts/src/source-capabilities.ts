import { z } from 'zod';

export const SourceCapabilitiesSchema = z.object({
  files: z.boolean(),
  watch: z.boolean(),
  git: z.boolean(),
  lsp: z.boolean(),
  knowledge: z.boolean(),
  agentRuns: z.boolean(),
  terminal: z.boolean(),
});
export type SourceCapabilities = z.infer<typeof SourceCapabilitiesSchema>;

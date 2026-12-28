import { Injectable } from '@harnesys/brix';
import { z } from 'zod';
import { LSP_COMPLETION_ITEM_KINDS } from '../../domain/lsp/lsp.port.ts';
import { LspQueryUseCase } from './lsp-query.use-case.ts';

export const LspQuerySchema = z.object({
  sourceId: z.string().min(1),
  path: z.string().min(1),
  worktreeId: z.string().min(1).optional(),
  line: z.number().int().min(0).optional(),
  character: z.number().int().min(0).optional(),
  text: z.string().optional(),
});
export type LspQueryBody = z.infer<typeof LspQuerySchema>;

export const LspEventsQuerySchema = z.object({
  sourceId: z.string().min(1),
  worktreeId: z.string().min(1).optional(),
});

const LspDocumentPositionSchema = z.object({
  line: z.number().int().min(0),
  character: z.number().int().min(0),
});

export const LspDocumentChangeSchema = z.object({
  range: z
    .object({
      start: LspDocumentPositionSchema,
      end: LspDocumentPositionSchema,
    })
    .optional(),
  text: z.string(),
});

export const LspDocumentSyncSchema = z.object({
  sourceId: z.string().min(1),
  path: z.string().min(1),
  worktreeId: z.string().min(1).optional(),
  version: z.number().int().min(0),
  baseVersion: z.number().int().min(0).optional(),
  text: z.string().optional(),
  changes: z.array(LspDocumentChangeSchema).max(1000).optional(),
});
export type LspDocumentSyncBody = z.infer<typeof LspDocumentSyncSchema>;

const LspCompletionRangeSchema = z.object({
  line: z.number().int().min(0),
  character: z.number().int().min(0),
  endLine: z.number().int().min(0),
  endCharacter: z.number().int().min(0),
});

export const LspCompletionItemSchema = z.object({
  label: z.string().min(1),
  kind: z.enum(LSP_COMPLETION_ITEM_KINDS).optional(),
  detail: z.string().optional(),
  documentation: z.string().optional(),
  sortText: z.string().optional(),
  filterText: z.string().optional(),
  insertText: z.string().optional(),
  insertTextFormat: z.enum(['plaintext', 'snippet']).optional(),
  textEdit: z
    .object({
      range: LspCompletionRangeSchema,
      insertRange: LspCompletionRangeSchema.optional(),
      newText: z.string(),
    })
    .optional(),
  additionalTextEdits: z
    .array(z.object({ range: LspCompletionRangeSchema, newText: z.string() }))
    .optional(),
  commitCharacters: z.array(z.string()).optional(),
  preselect: z.boolean().optional(),
  deprecated: z.boolean().optional(),
  labelDetail: z.string().optional(),
  labelDescription: z.string().optional(),
  data: z.string().optional(),
});
export type LspCompletionItemBody = z.infer<typeof LspCompletionItemSchema>;

export const LspCompletionQuerySchema = LspQuerySchema.extend({
  line: z.number().int().min(0),
  character: z.number().int().min(0),
  triggerKind: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  triggerCharacter: z.string().optional(),
});
export type LspCompletionQueryBody = z.infer<typeof LspCompletionQuerySchema>;

export const LspCompletionResolveQuerySchema = z.object({
  sourceId: z.string().min(1),
  path: z.string().min(1),
  worktreeId: z.string().min(1).optional(),
  item: LspCompletionItemSchema,
});
export type LspCompletionResolveQueryBody = z.infer<typeof LspCompletionResolveQuerySchema>;

@Injectable()
export class LspDocumentSyncUseCase {
  constructor(private readonly query: LspQueryUseCase) {}

  execute(query: LspDocumentSyncBody & { orgId: string }) {
    return this.query.syncDocument(query);
  }
}

@Injectable()
export class LspDiagnosticsUseCase {
  constructor(private readonly query: LspQueryUseCase) {}

  execute(query: LspQueryBody & { orgId: string }): Promise<unknown> {
    return this.query.diagnostics({ ...query, path: query.path });
  }
}

@Injectable()
export class LspHoverUseCase {
  constructor(private readonly query: LspQueryUseCase) {}

  execute(query: LspQueryBody & { orgId: string }): Promise<unknown> {
    return this.query.hover(query);
  }
}

@Injectable()
export class LspDefinitionUseCase {
  constructor(private readonly query: LspQueryUseCase) {}

  execute(query: LspQueryBody & { orgId: string }): Promise<unknown> {
    return this.query.definition(query);
  }
}

@Injectable()
export class LspReferencesUseCase {
  constructor(private readonly query: LspQueryUseCase) {}

  execute(query: LspQueryBody & { orgId: string }): Promise<unknown> {
    return this.query.references(query);
  }
}

@Injectable()
export class LspCompletionUseCase {
  constructor(private readonly query: LspQueryUseCase) {}

  execute(query: LspCompletionQueryBody & { orgId: string }): Promise<unknown> {
    return this.query.completion(query);
  }
}

@Injectable()
export class LspCompletionResolveUseCase {
  constructor(private readonly query: LspQueryUseCase) {}

  execute(query: LspCompletionResolveQueryBody & { orgId: string }): Promise<unknown> {
    return this.query.resolveCompletion(query);
  }
}

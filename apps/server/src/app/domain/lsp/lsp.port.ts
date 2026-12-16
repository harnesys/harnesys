import type {
  LspCompletionItem,
  LspCompletionList,
  LspCompletionRequest,
  LspCompletionResolveRequest,
  LspDiagnostic,
  LspDiagnosticsRequest,
  LspHover,
  LspLocation,
  LspPositionRequest,
} from 'harnesys';

export { LSP_COMPLETION_ITEM_KINDS } from 'harnesys/lsp';
export type {
  LspCompletionItem,
  LspCompletionList,
  LspCompletionRequest,
  LspCompletionResolveRequest,
  LspDiagnostic,
  LspDiagnosticsRequest,
  LspHover,
  LspLocation,
  LspPositionRequest,
};

export abstract class LspPort {
  abstract diagnostics(orgId: string, request: LspDiagnosticsRequest): Promise<LspDiagnostic[]>;
  abstract definition(orgId: string, request: LspPositionRequest): Promise<LspLocation[]>;
  abstract references(orgId: string, request: LspPositionRequest): Promise<LspLocation[]>;
  abstract hover(orgId: string, request: LspPositionRequest): Promise<LspHover | null>;
  abstract completion(orgId: string, request: LspCompletionRequest): Promise<LspCompletionList>;
  abstract resolveCompletion(
    orgId: string,
    request: LspCompletionResolveRequest,
  ): Promise<LspCompletionItem>;
  abstract invalidateOrg(orgId: string): void;
  abstract invalidateServer(orgId: string, serverId: string): void;
  abstract onDiagnostics(
    orgId: string,
    listener: (frame: {
      orgId: string;
      cwd: string;
      serverId: string;
      path: string;
      diagnostics: LspDiagnostic[];
    }) => void,
  ): () => void;
}

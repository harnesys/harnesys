export interface ResolvedExternalPreviewTarget {
  url: string;
  origin: string;
  path: string;
  host: string;
}

export abstract class ExternalPreviewTargetResolverPort {
  abstract resolveInitialTarget(input: string): Promise<ResolvedExternalPreviewTarget>;
  abstract validateUrl(rawUrl: string): Promise<URL>;
}

export interface StaticPreviewRootRequest {
  projectRoot: string;
  relativePath: string;
}

export abstract class PreviewRootResolverPort {
  abstract resolveStaticRoot(request: StaticPreviewRootRequest): Promise<string>;
}

import { Module } from '@harnesys/brix';
import { PreviewRootResolverPort } from '../../domain/preview/preview-root-resolver.port.ts';
import { PreviewSessionRegistryPort } from '../../domain/preview/preview-session-registry.port.ts';
import { PreviewUrlPort } from '../../domain/preview/preview-url.port.ts';
import { InMemoryPreviewSessionAdapter } from './in-memory-preview-session.adapter.ts';
import { PreviewGateway } from './preview.gateway.ts';
import { PreviewHostResolver } from './preview-host-resolver.ts';
import { PreviewProxyServer } from './preview-proxy-server.ts';
import { PreviewRootAdapter } from './preview-root.adapter.ts';
import { PreviewStaticServer } from './preview-static-server.ts';
import { PreviewUrlAdapter } from './preview-url.adapter.ts';

@Module({
  global: true,
  providers: [
    { provide: PreviewSessionRegistryPort, useClass: InMemoryPreviewSessionAdapter },
    { provide: PreviewUrlPort, useClass: PreviewUrlAdapter },
    { provide: PreviewRootResolverPort, useClass: PreviewRootAdapter },
    PreviewHostResolver,
    PreviewStaticServer,
    PreviewProxyServer,
    PreviewGateway,
  ],
  exports: [PreviewSessionRegistryPort, PreviewUrlPort, PreviewRootResolverPort, PreviewGateway],
})
export class PreviewModule {}

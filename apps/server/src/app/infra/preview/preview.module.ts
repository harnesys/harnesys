import { Module } from '@harnesys/brix';
import { ExternalPreviewTargetResolverPort } from '../../domain/preview/external-preview-target.port.ts';
import { PreviewListeningPortsPort } from '../../domain/preview/preview-listening-ports.port.ts';
import { PreviewLoopbackPort } from '../../domain/preview/preview-loopback.port.ts';
import { PreviewRootResolverPort } from '../../domain/preview/preview-root-resolver.port.ts';
import { PreviewSessionRegistryPort } from '../../domain/preview/preview-session-registry.port.ts';
import { PreviewUrlPort } from '../../domain/preview/preview-url.port.ts';
import { ExternalPreviewTargetResolverAdapter } from './external-preview-target-resolver.adapter.ts';
import { InMemoryPreviewSessionAdapter } from './in-memory-preview-session.adapter.ts';
import { LocalPreviewListeningPortsAdapter } from './local-preview-listening-ports.adapter.ts';
import { PreviewGateway } from './preview.gateway.ts';
import { PreviewExternalProxyServer } from './preview-external-proxy-server.ts';
import { PreviewHostResolver } from './preview-host-resolver.ts';
import { PreviewLoopbackServer } from './preview-loopback-server.adapter.ts';
import { PreviewProxyServer } from './preview-proxy-server.ts';
import { PreviewRootAdapter } from './preview-root.adapter.ts';
import { PreviewStaticServer } from './preview-static-server.ts';
import { PreviewUrlAdapter } from './preview-url.adapter.ts';

@Module({
  global: true,
  providers: [
    { provide: PreviewSessionRegistryPort, useClass: InMemoryPreviewSessionAdapter },
    { provide: PreviewUrlPort, useClass: PreviewUrlAdapter },
    { provide: ExternalPreviewTargetResolverPort, useClass: ExternalPreviewTargetResolverAdapter },
    { provide: PreviewRootResolverPort, useClass: PreviewRootAdapter },
    { provide: PreviewListeningPortsPort, useClass: LocalPreviewListeningPortsAdapter },
    { provide: PreviewLoopbackPort, useClass: PreviewLoopbackServer },
    PreviewHostResolver,
    PreviewStaticServer,
    PreviewProxyServer,
    PreviewExternalProxyServer,
    PreviewGateway,
  ],
  exports: [
    PreviewSessionRegistryPort,
    PreviewUrlPort,
    ExternalPreviewTargetResolverPort,
    PreviewRootResolverPort,
    PreviewListeningPortsPort,
    PreviewLoopbackPort,
    PreviewGateway,
  ],
})
export class PreviewModule {}

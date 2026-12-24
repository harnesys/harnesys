import { Module } from '@harnesys/brix';
import {
  AgentPinStorePort,
  AgentPromotionStorePort,
  AgentSemanticStorePort,
  MemoryRetrievalStorePort,
  MemoryStatsStorePort,
  MemoryTraceStorePort,
  OrgMemorySettingsPort,
} from '../../domain/agent/agent-memory.port.ts';
import { MemoryCrawlerPort } from '../../domain/agent/memory-crawler.port.ts';
import { MemoryEventsPort } from '../../domain/agent/memory-events.port.ts';
import { AgentModule } from '../agent/agent.module.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { MemoryCrawler } from '../memory/memory-crawler.ts';
import { ProviderModule } from '../provider/provider.module.ts';
import { SecretModule } from '../secret/secret.module.ts';
import {
  AgentMemoryAdapter,
  AgentSemanticAdapter,
  MemoryRetrievalAdapter,
  MemoryStatsAdapter,
  MemoryTraceAdapter,
  OrgMemorySettingsAdapter,
} from './agent-memory.adapter.ts';
import { AgentPromotionAdapter } from './agent-promotion.adapter.ts';
import { MemoryEventsAdapter } from './memory-events.adapter.ts';

@Module({
  global: true,
  imports: [AgentModule, MachineHomeModule, ProviderModule, SecretModule],
  providers: [
    AgentMemoryAdapter,
    AgentSemanticAdapter,
    AgentPromotionAdapter,
    OrgMemorySettingsAdapter,
    MemoryTraceAdapter,
    MemoryRetrievalAdapter,
    MemoryStatsAdapter,
    MemoryCrawler,
    MemoryEventsAdapter,
    { provide: MemoryEventsPort, useClass: MemoryEventsAdapter },
    {
      provide: AgentPinStorePort,
      useFactory: (adapter: AgentMemoryAdapter) => adapter,
      inject: [AgentMemoryAdapter],
    },
    {
      provide: AgentSemanticStorePort,
      useFactory: (adapter: AgentSemanticAdapter) => adapter,
      inject: [AgentSemanticAdapter],
    },
    {
      provide: AgentPromotionStorePort,
      useFactory: (adapter: AgentPromotionAdapter) => adapter,
      inject: [AgentPromotionAdapter],
    },
    {
      provide: OrgMemorySettingsPort,
      useFactory: (adapter: OrgMemorySettingsAdapter) => adapter,
      inject: [OrgMemorySettingsAdapter],
    },
    {
      provide: MemoryTraceStorePort,
      useFactory: (adapter: MemoryTraceAdapter) => adapter,
      inject: [MemoryTraceAdapter],
    },
    {
      provide: MemoryRetrievalStorePort,
      useFactory: (adapter: MemoryRetrievalAdapter) => adapter,
      inject: [MemoryRetrievalAdapter],
    },
    {
      provide: MemoryStatsStorePort,
      useFactory: (adapter: MemoryStatsAdapter) => adapter,
      inject: [MemoryStatsAdapter],
    },
    {
      provide: MemoryCrawlerPort,
      useFactory: (crawler: MemoryCrawler) => crawler,
      inject: [MemoryCrawler],
    },
  ],
  exports: [
    AgentPinStorePort,
    AgentSemanticStorePort,
    AgentPromotionStorePort,
    OrgMemorySettingsPort,
    MemoryTraceStorePort,
    MemoryRetrievalStorePort,
    MemoryStatsStorePort,
    MemoryCrawler,
    MemoryCrawlerPort,
    MemoryEventsPort,
  ],
})
export class AgentMemoryModule {}

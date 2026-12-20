import { Module } from '@harnesys/brix';
import { WorkflowTriggerStartPort } from '../../application/addons/triggers/workflow-target.ts';
import { AutomationActivityPort } from '../../domain/automations/automation-activity.port.ts';
import { AutomationCatalogPort } from '../../domain/automations/automation-catalog.port.ts';
import type { AutomationCatalogContributorPort } from '../../domain/automations/automation-catalog-contributor.port.ts';
import { AutomationEventsPort } from '../../domain/automations/automation-events.port.ts';
import { AddonTriggerCatalogContributor } from '../addons/families/trigger/trigger.contributor.ts';
import { WorkflowTriggerStartAdapter } from '../workflows/runtime/workflow-trigger-start.adapter.ts';
import { WorkflowRuntimeModule } from '../workflows/runtime/workflow-runtime.module.ts';
import { AutomationActivityAdapter } from './automation-activity.adapter.ts';
import { AutomationCatalogContributors } from './automation-catalog-contributors.ts';
import { AutomationEventsAdapter } from './automation-events.adapter.ts';
import { CompositeAutomationCatalogAdapter } from './composite-automation-catalog.adapter.ts';

@Module({
  global: true,
  imports: [WorkflowRuntimeModule],
  providers: [
    {
      provide: AutomationCatalogContributors,
      useFactory: (...contributors: AutomationCatalogContributorPort[]) =>
        new AutomationCatalogContributors(contributors),
      inject: [AddonTriggerCatalogContributor],
    },
    { provide: AutomationCatalogPort, useClass: CompositeAutomationCatalogAdapter },
    { provide: AutomationEventsPort, useClass: AutomationEventsAdapter },
    { provide: AutomationActivityPort, useClass: AutomationActivityAdapter },
    {
      provide: WorkflowTriggerStartPort,
      useFactory: (adapter: WorkflowTriggerStartAdapter) => adapter,
      inject: [WorkflowTriggerStartAdapter],
    },
  ],
  exports: [
    AutomationCatalogPort,
    AutomationEventsPort,
    AutomationActivityPort,
    WorkflowTriggerStartPort,
  ],
})
export class AutomationsModule {}

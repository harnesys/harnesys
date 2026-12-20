import { Module } from '@harnesys/brix';
import {
  UnavailableWorkflowTriggerStartAdapter,
  WorkflowTriggerStartPort,
} from '../../application/addons/triggers/workflow-target.ts';
import { AutomationActivityPort } from '../../domain/automations/automation-activity.port.ts';
import { AutomationCatalogPort } from '../../domain/automations/automation-catalog.port.ts';
import type { AutomationCatalogContributorPort } from '../../domain/automations/automation-catalog-contributor.port.ts';
import { AutomationEventsPort } from '../../domain/automations/automation-events.port.ts';
import { AddonTriggerCatalogContributor } from '../addons/families/trigger/trigger.contributor.ts';
import { AutomationActivityAdapter } from './automation-activity.adapter.ts';
import { AutomationCatalogContributors } from './automation-catalog-contributors.ts';
import { AutomationEventsAdapter } from './automation-events.adapter.ts';
import { CompositeAutomationCatalogAdapter } from './composite-automation-catalog.adapter.ts';

@Module({
  global: true,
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
    // SR-RUN/INT replaces this stub with the workflow runtime adapter when workflows merge.
    { provide: WorkflowTriggerStartPort, useClass: UnavailableWorkflowTriggerStartAdapter },
  ],
  exports: [
    AutomationCatalogPort,
    AutomationEventsPort,
    AutomationActivityPort,
    WorkflowTriggerStartPort,
  ],
})
export class AutomationsModule {}

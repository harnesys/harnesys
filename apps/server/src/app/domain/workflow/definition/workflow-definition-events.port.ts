import type { WorkflowDefinition, WorkflowTemplate, WorkflowVersion } from '@harnesys/contracts';

export type WorkflowDefinitionEventAction =
  | 'created'
  | 'updated'
  | 'published'
  | 'archived'
  | 'restored'
  | 'imported'
  | 'instantiated'
  | 'version_saved'
  | 'deleted'
  | 'template_created'
  | 'template_deleted';

export type WorkflowDefinitionEvent =
  | {
      type: 'definition';
      action: Exclude<WorkflowDefinitionEventAction, 'template_created' | 'template_deleted'>;
      orgId: string;
      workflowId: string;
      versionId?: string;
      /** Complete public definition; omitted only for delete frames. */
      definition?: WorkflowDefinition;
      /** Changed version when the mutation touches one version. */
      version?: WorkflowVersion;
      /** Complete version list when the mutation replaces it (import). */
      versions?: WorkflowVersion[];
      at: string;
    }
  | {
      type: 'template';
      action: 'template_created' | 'template_deleted';
      orgId: string;
      templateId: string;
      template?: WorkflowTemplate;
      at: string;
    };

export type WorkflowDefinitionEventListener = (event: WorkflowDefinitionEvent) => void;

export abstract class WorkflowDefinitionEventsPort {
  abstract emit(event: WorkflowDefinitionEvent): void;
  abstract subscribe(listener: WorkflowDefinitionEventListener): () => void;
}

export type AgentChangeFieldKind =
  | 'tools'
  | 'list'
  | 'modes'
  | 'permissions'
  | 'mode'
  | 'budget'
  | 'sources'
  | 'source-levels'
  | 'plugins'
  | 'exposure'
  | 'workspace'
  | 'scalar';

export interface AgentChangeField {
  key: string;
  label: string;
  kind: AgentChangeFieldKind;
  before: unknown;
  after: unknown;
}

export interface AgentChangeListDelta {
  added: string[];
  removed: string[];
}

export type AgentChangeModeKind = 'added' | 'removed' | 'changed';

export interface AgentChangeModeField {
  label: string;
  value: string;
}

export interface AgentChangeModeChange {
  kind: AgentChangeModeKind;
  id: string;
  name: string;
  description: string | null;
  instructions: string | null;
  changes: AgentChangeModeField[];
}

export interface AgentChangeRecordEntry {
  key: string;
  before: unknown;
  after: unknown;
}

export interface AgentChangeBudgetChange {
  label: string;
  before: string;
  after: string;
}

export interface AgentChangeSourceLevelChange {
  source: string;
  before: string;
  after: string;
}

export interface AgentChangePluginChange {
  name: string;
  before: boolean;
  after: boolean;
}

export interface AgentChangeExposureChange {
  tool: string;
  before: string;
  after: string;
}

export type ToolAskAction = 'read' | 'edit';
export interface ToolAskSubject {
  file?: {
    path: string;
    action: ToolAskAction;
  };
  network?: {
    host: string;
  };
}
export interface AskBudget {
  kind: 'steps' | 'tokens' | 'deadline';
  limit: number;
  used: number;
  defaultExtend: number;
}

export abstract class AutomationActivityPort {
  abstract begin(orgId: string, instanceId: string, kind: string): void;
  abstract end(orgId: string, instanceId: string): void;
  abstract isRunning(orgId: string, instanceId: string): boolean;
}

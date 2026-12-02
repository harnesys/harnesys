export abstract class SignalStorePort {
  abstract recordFire(orgId: string, key: string): Promise<void>;
  abstract isFired(orgId: string, key: string): Promise<boolean>;
}

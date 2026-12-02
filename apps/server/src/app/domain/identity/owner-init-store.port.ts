export abstract class OwnerInitStore {
  abstract claim(userId: string): Promise<boolean>;
}

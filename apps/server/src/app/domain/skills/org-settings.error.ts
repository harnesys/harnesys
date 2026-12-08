export class OrgSettingsNotLoadedException extends Error {
  constructor(orgId: string) {
    super(
      `Organization settings for ${orgId} are not loaded; read them through OrgSettingsPort.load`,
    );
    this.name = 'OrgSettingsNotLoadedException';
  }
}

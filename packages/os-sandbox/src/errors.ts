export class OsSandboxUnavailableError extends Error {
  readonly code = 'sandbox_unavailable';

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

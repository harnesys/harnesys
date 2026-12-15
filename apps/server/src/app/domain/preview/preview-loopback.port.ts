export abstract class PreviewLoopbackPort {
  abstract allocate(token: string): number;
  abstract release(token: string): void;
}

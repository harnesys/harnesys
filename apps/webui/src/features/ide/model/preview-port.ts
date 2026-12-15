import { PREVIEW_PORT_MAX, PREVIEW_PORT_MIN } from '@harnesys/contracts';

export { PREVIEW_PORT_MAX, PREVIEW_PORT_MIN };

export function isValidPreviewPort(port: unknown): port is number {
  return (
    typeof port === 'number' &&
    Number.isInteger(port) &&
    port >= PREVIEW_PORT_MIN &&
    port <= PREVIEW_PORT_MAX
  );
}

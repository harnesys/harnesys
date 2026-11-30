import { SFTP_MAX_PACKET_BYTES } from './sftp-attrs.ts';
import { SftpProtocolError } from './sftp-protocol.error.ts';

export interface SftpFrame {
  type: number;
  body: Uint8Array;
}

export class SftpFramer {
  private chunks: Uint8Array[] = [];
  private total = 0;

  push(chunk: Uint8Array): void {
    if (chunk.byteLength === 0) {
      return;
    }
    this.chunks.push(chunk);
    this.total += chunk.byteLength;
  }

  next(): SftpFrame | null {
    if (this.total < 4) {
      return null;
    }
    this.ensureHeader();
    const head = this.chunks[0];
    if (head === undefined) {
      return null;
    }
    const length = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(0);
    if (length < 1 || length > SFTP_MAX_PACKET_BYTES) {
      throw new SftpProtocolError(`Invalid SFTP packet length: ${length}`);
    }
    const frameLength = length + 4;
    if (this.total < frameLength) {
      return null;
    }
    if ((this.chunks[0]?.byteLength ?? 0) < frameLength) {
      this.merge();
    }
    const packetBytes = this.chunks[0];
    if (packetBytes === undefined) {
      return null;
    }
    const type = packetBytes[4];
    if (type === undefined) {
      throw new SftpProtocolError('Empty SFTP packet');
    }
    const body = packetBytes.subarray(5, frameLength);
    const rest = packetBytes.subarray(frameLength);
    if (rest.byteLength === 0) {
      this.chunks.shift();
    } else {
      this.chunks[0] = rest;
    }
    this.total -= frameLength;
    return { type, body };
  }

  private ensureHeader(): void {
    while (this.total >= 4 && (this.chunks[0]?.byteLength ?? 0) < 4) {
      this.merge();
    }
  }

  private merge(): void {
    const merged = new Uint8Array(this.total);
    let offset = 0;
    for (const chunk of this.chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    this.chunks = [merged];
  }
}

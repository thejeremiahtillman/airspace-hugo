import type { Readable } from 'node:stream';
import type { Params } from './util';

/** A connection that outlives one request: a raw socket, an SSH shell or an SFTP link. */
export interface Session {
  /** Send keystrokes or a line to the far end. */
  write?(data: string): void;
  /** Run one named operation and return its JSON result. */
  call?(body: Params): Promise<unknown>;
  download?(path: string): Promise<{ size: number; stream: Readable }>;
  upload?(path: string, body: Readable): Promise<void>;
}

export const sessions = new Map<string, Session>();

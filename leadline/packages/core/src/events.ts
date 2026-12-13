/** One line of the agent's NDJSON stream. */
export type RunEvent =
  | { t: 'meta'; data: Record<string, unknown> }
  | { t: 'row'; id: string; data: Record<string, unknown> }
  | { t: 'progress'; done: number; total: number }
  | { t: 'note'; text: string }
  | { t: 'error'; message: string }
  | { t: 'done'; summary: string };

export const AGENT_PORT = 4177;

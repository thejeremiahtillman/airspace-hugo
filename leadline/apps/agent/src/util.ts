import { spawn } from 'node:child_process';
import dns from 'node:dns';
import net from 'node:net';
import { hostOf, type RunEvent } from '@leadline/core';

/** A problem the person can fix. Its message is shown as written. */
export class UserError extends Error {}

export type Params = Record<string, unknown>;

export interface Ctx {
  signal: AbortSignal;
  emit(e: RunEvent): void;
  row(id: string | number, data: Record<string, unknown>): void;
  meta(data: Record<string, unknown>): void;
  note(text: string): void;
  progress(done: number, total: number): void;
}

/** Runs to completion and returns the one-line summary kept in the log. */
export type Tool = (p: Params, ctx: Ctx) => Promise<string>;

export const str = (p: Params, k: string, def = ''): string => (typeof p[k] === 'string' ? (p[k] as string).trim() : def);

export function int(p: Params, k: string, def: number, min: number, max: number): number {
  const n = Number(p[k] ?? def);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
}

export function host(p: Params, k = 'host'): string {
  const h = hostOf(str(p, k));
  if (!h) throw new UserError('That is not a hostname or IP address.');
  return h;
}

export async function resolveHost(name: string): Promise<{ address: string; family: number }> {
  if (net.isIP(name)) return { address: name, family: net.isIP(name) };
  try {
    return await dns.promises.lookup(name);
  } catch {
    throw new UserError(`${name} does not resolve to an address. Check the spelling, or try the DNS lookup.`);
  }
}

export const timeout = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms).unref())]);

export const reverse = (ip: string): Promise<string | null> =>
  timeout(dns.promises.reverse(ip).then((n) => n[0] ?? null, () => null), 1500, null);

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const ms = (t0: bigint): number => Math.round(Number(process.hrtime.bigint() - t0) / 1e4) / 100;

/** Missing binary. Callers fall back to a method that needs no system command. */
export class NoBinary extends Error {}

export function run(
  cmd: string,
  args: string[],
  opts: { signal?: AbortSignal; onLine?: (line: string) => void; timeoutMs?: number } = {},
): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], signal: opts.signal, timeout: opts.timeoutMs });
    let out = '';
    let buf = '';
    const take = (chunk: Buffer) => {
      const s = chunk.toString();
      out += s;
      buf += s;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      lines.forEach((l) => opts.onLine?.(l));
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('error', (e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') reject(new NoBinary(cmd));
      else if (e.name === 'AbortError') resolve({ code: -1, out });
      else reject(e);
    });
    child.on('close', (code) => {
      if (buf) opts.onLine?.(buf);
      resolve({ code: code ?? -1, out });
    });
  });
}

/** Run fn over items, at most n at a time. Stops handing out work once aborted. */
export async function pool<T>(items: T[], n: number, signal: AbortSignal, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  const worker = async () => {
    while (i < items.length && !signal.aborted) await fn(items[i++]!);
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}

export type PortState = 'open' | 'closed' | 'filtered';

/** One TCP connect. Refused means closed, silence means filtered. */
export function tcpProbe(address: string, port: number, timeoutMs: number, banner = false) {
  return new Promise<{ state: PortState; ms: number; banner?: string }>((resolve) => {
    const t0 = process.hrtime.bigint();
    const sock = net.connect({ host: address, port });
    let done = false;
    const finish = (state: PortState, took = ms(t0), text?: string) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve({ state, ms: took, banner: text });
    };
    sock.setTimeout(timeoutMs, () => finish('filtered'));
    sock.on('error', (e: NodeJS.ErrnoException) => finish(e.code === 'ECONNREFUSED' ? 'closed' : 'filtered'));
    sock.on('connect', () => {
      const took = ms(t0);
      if (!banner) return finish('open', took);
      // Servers such as SSH and SMTP speak first. Give them a moment to say who they are.
      sock.once('data', (d) => finish('open', took, printable(d.toString('latin1').split(/\r?\n/)[0] ?? '').slice(0, 120)));
      setTimeout(() => finish('open', took), 400).unref();
    });
  });
}

export const printable = (s: string): string => s.replace(/[^\x20-\x7e\t\r\n]/g, '.');

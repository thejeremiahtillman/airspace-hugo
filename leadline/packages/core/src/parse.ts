import { normalizeMac } from './mac';

export type PingLine =
  | { kind: 'reply'; seq?: number; ttl?: number; rtt: number; from?: string }
  | { kind: 'lost'; seq?: number }
  | { kind: 'expired'; from: string };

/** One line of ping output from Linux (iputils), macOS or Windows. */
export function parsePingLine(line: string): PingLine | null {
  const seq = /icmp_seq[= ](\d+)/i.exec(line);
  const n = seq ? Number(seq[1]) : undefined;
  const expired = /from ([0-9a-f.:]+?):? .*time to live exceeded/i.exec(line);
  if (expired) return { kind: 'expired', from: expired[1]! };
  const time = /time[=<]\s*([\d.]+)\s*ms/i.exec(line);
  if (time) {
    const ttl = /ttl=(\d+)/i.exec(line);
    const from = /from ([0-9a-f.:]+?)[:\s]/i.exec(line);
    return { kind: 'reply', seq: n, ttl: ttl ? Number(ttl[1]) : undefined, rtt: Number(time[1]), from: from?.[1] };
  }
  if (/request time(d out|out)|no answer yet|unreachable/i.test(line)) return { kind: 'lost', seq: n };
  return null;
}

export interface TraceLine {
  hop: number;
  ip: string | null;
  rtt: number | null;
}

/** One hop line from `traceroute -n -q 1` or Windows `tracert -d`. */
export function parseTraceLine(line: string): TraceLine | null {
  const m = /^\s*(\d{1,3})\s+(.+)$/.exec(line);
  if (!m) return null;
  const hop = Number(m[1]);
  const rest = m[2]!;
  const ip = /(?:^|\s)((?:\d{1,3}\.){3}\d{1,3}|[0-9a-f]*:[0-9a-f:]+)(?:\s|$)/i.exec(rest)?.[1] ?? null;
  const times = [...rest.matchAll(/<?([\d.]+)\s*ms/g)].map((t) => Number(t[1]));
  if (!ip && !rest.includes('*')) return null;
  return { hop, ip, rtt: times.length ? Math.min(...times) : null };
}

/** IP to MAC pairs from `ip neigh`, `arp -an` or Windows `arp -a`. */
export function parseArp(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split('\n')) {
    const ip = /\(?((?:\d{1,3}\.){3}\d{1,3})\)?/.exec(line)?.[1];
    const mac = /(?:^|\s)([0-9a-f]{1,2}(?:[:-][0-9a-f]{1,2}){5})(?:\s|$)/i.exec(line)?.[1];
    if (!ip || !mac) continue;
    const norm = normalizeMac(mac);
    if (!norm || norm === 'FF:FF:FF:FF:FF:FF' || norm.startsWith('01:00:5E') || norm === '00:00:00:00:00:00') continue;
    out.set(ip, norm);
  }
  return out;
}

export interface RttStats {
  sent: number;
  received: number;
  lossPct: number;
  min: number;
  avg: number;
  max: number;
  /** Mean difference between consecutive replies. */
  jitter: number;
}

export function rttStats(samples: (number | null)[]): RttStats {
  const ok = samples.filter((s): s is number => s !== null);
  const sum = ok.reduce((a, b) => a + b, 0);
  let diff = 0;
  for (let i = 1; i < ok.length; i++) diff += Math.abs(ok[i]! - ok[i - 1]!);
  return {
    sent: samples.length,
    received: ok.length,
    lossPct: samples.length ? Math.round(((samples.length - ok.length) / samples.length) * 100) : 0,
    min: ok.length ? Math.min(...ok) : 0,
    avg: ok.length ? sum / ok.length : 0,
    max: ok.length ? Math.max(...ok) : 0,
    jitter: ok.length > 1 ? diff / (ok.length - 1) : 0,
  };
}

/**
 * Chart-sounding notation: a depth of 7.3 is printed as 7 with a small 3.
 * Readings of 100 and over drop the fraction, as charts do in deep water.
 */
export function splitSounding(value: number): { whole: string; frac: string } {
  if (!Number.isFinite(value)) return { whole: '?', frac: '' };
  if (value >= 100) return { whole: String(Math.round(value)), frac: '' };
  const tenths = Math.round(value * 10);
  return { whole: String(Math.floor(tenths / 10)), frac: String(tenths % 10) };
}

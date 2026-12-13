import { parsePingLine, parsePortSpec, parseTraceLine, rttStats, SERVICES } from '@leadline/core';
import { locate } from './extras';
import { host, int, NoBinary, pool, resolveHost, reverse, run, str, tcpProbe, UserError, type Ctx, type Tool } from '../util';

const P = process.platform;

function pingArgs(address: string, family: number, count: number): [string, string[]] {
  if (P === 'win32') return ['ping', ['-n', String(count), address]];
  if (P === 'darwin') return [family === 6 ? 'ping6' : 'ping', ['-n', '-c', String(count), '-i', '0.5', address]];
  return ['ping', ['-n', '-O', '-c', String(count), '-i', '0.5', '-W', '2', address]];
}

/** One echo with a short wait, used by the LAN sweep. Returns the round trip in ms, or null. */
export async function pingOnce(address: string, signal: AbortSignal): Promise<number | null> {
  const args = P === 'win32' ? ['-n', '1', '-w', '1000', address] : P === 'darwin' ? ['-n', '-c', '1', '-t', '1', address] : ['-n', '-c', '1', '-W', '1', address];
  const { code, out } = await run('ping', args, { signal });
  if (code !== 0) return null;
  for (const line of out.split('\n')) {
    const r = parsePingLine(line);
    if (r?.kind === 'reply') return r.rtt;
  }
  return null;
}

/** Without a ping binary, time TCP handshakes instead. A refusal still proves the host answered. */
async function tcpPing(address: string, port: number, count: number, ctx: Ctx): Promise<(number | null)[]> {
  const samples: (number | null)[] = [];
  for (let seq = 1; seq <= count && !ctx.signal.aborted; seq++) {
    const r = await tcpProbe(address, port, 2000);
    const rtt = r.state === 'filtered' ? null : r.ms;
    samples.push(rtt);
    ctx.row(seq, { seq, rtt, from: `${address}:${port}`, lost: rtt === null });
    if (seq < count) await new Promise((res) => setTimeout(res, 400));
  }
  return samples;
}

export const ping: Tool = async (p, ctx) => {
  const name = host(p);
  const count = int(p, 'count', 10, 1, 100);
  const { address, family } = await resolveHost(name);
  ctx.meta({ address, method: 'ICMP echo' });
  const samples: (number | null)[] = [];
  const put = (seq: number, rtt: number | null, extra: Record<string, unknown> = {}) => {
    while (samples.length < seq - 1) {
      samples.push(null);
      ctx.row(samples.length, { seq: samples.length, rtt: null, lost: true });
    }
    if (samples.length >= seq) return;
    samples.push(rtt);
    ctx.row(seq, { seq, rtt, lost: rtt === null, ...extra });
  };
  try {
    const [cmd, args] = pingArgs(address, family, count);
    let auto = 0;
    const base = P === 'darwin' ? 1 : 0; // macOS counts icmp_seq from 0
    await run(cmd, args, {
      signal: ctx.signal,
      onLine(line) {
        const r = parsePingLine(line);
        if (!r || r.kind === 'expired') return;
        const seq = r.seq === undefined ? ++auto : r.seq + base;
        if (r.kind === 'reply') put(seq, r.rtt, { ttl: r.ttl, from: r.from });
        else put(seq, null);
      },
    });
    if (!ctx.signal.aborted) while (samples.length < count) put(samples.length + 1, null);
  } catch (e) {
    if (!(e instanceof NoBinary)) throw e;
    const port = int(p, 'port', 443, 1, 65535);
    ctx.meta({ address, method: `TCP handshake to port ${port}` });
    ctx.note(`This machine has no ping command, so each reading times a TCP handshake to port ${port} instead.`);
    samples.push(...(await tcpPing(address, port, count, ctx)));
  }
  const s = rttStats(samples);
  ctx.meta({ stats: s });
  return s.received
    ? `${s.received} of ${s.sent} answered, ${s.avg.toFixed(1)} ms average, ${s.lossPct}% lost`
    : `No answer from ${name} in ${s.sent} tries`;
};

export const trace: Tool = async (p, ctx) => {
  const name = host(p);
  const maxHops = int(p, 'maxHops', 30, 1, 64);
  const { address, family } = await resolveHost(name);
  ctx.meta({ address });
  let reached = false;
  let last = 0;
  const pending: Promise<void>[] = [];
  const hop = (n: number, ip: string | null, rtt: number | null, approx = false) => {
    last = Math.max(last, n);
    if (ip === address) reached = true;
    ctx.row(n, { hop: n, ip, rtt, approx });
    if (ip) void reverse(ip).then((name) => name && !ctx.signal.aborted && ctx.row(n, { name }));
    if (ip && p.locate === true) pending.push(locate(ip, ctx.signal).then((geo) => void (geo && !ctx.signal.aborted && ctx.row(n, geo))));
  };
  const viaSystem = async () => {
    const [cmd, args] =
      P === 'win32'
        ? ['tracert', ['-d', '-h', String(maxHops), '-w', '2000', address]]
        : [family === 6 && P === 'darwin' ? 'traceroute6' : 'traceroute', ['-n', '-q', '1', '-w', '2', '-m', String(maxHops), address]];
    await run(cmd as string, args as string[], {
      signal: ctx.signal,
      onLine(line) {
        const t = parseTraceLine(line);
        if (t) hop(t.hop, t.ip, t.rtt);
      },
    });
  };
  /** No traceroute installed: send echoes with a rising hop limit and note who sends them back. */
  const viaPing = async () => {
    ctx.note('No traceroute command here, so hops come from ping with a rising hop limit. Times for middle hops are rough.');
    for (let ttl = 1; ttl <= maxHops && !reached && !ctx.signal.aborted; ttl++) {
      const args = P === 'darwin' ? ['-n', '-c', '1', '-t', '2', '-m', String(ttl), address] : ['-n', '-c', '1', '-W', '2', '-t', String(ttl), address];
      const t0 = Date.now();
      const { out } = await run('ping', args, { signal: ctx.signal });
      const took = Date.now() - t0;
      const parsed = out.split('\n').map(parsePingLine).find((r) => r && r.kind !== 'lost');
      if (parsed?.kind === 'expired') hop(ttl, parsed.from, took, true);
      else if (parsed?.kind === 'reply') hop(ttl, address, parsed.rtt);
      else hop(ttl, null, null);
    }
  };
  try {
    await viaSystem();
  } catch (e) {
    if (!(e instanceof NoBinary)) throw e;
    try {
      await viaPing();
    } catch (e2) {
      if (e2 instanceof NoBinary) throw new UserError('This machine has neither traceroute nor ping. Install one (on Debian or Ubuntu: apt install traceroute), then run this again.');
      throw e2;
    }
  }
  await Promise.all(pending);
  await new Promise((r) => setTimeout(r, 300)); // let the last reverse lookups land
  return reached ? `Reached ${name} in ${last} hops` : `Stopped after ${last} hops without reaching ${name}`;
};

export const ports: Tool = async (p, ctx) => {
  const name = host(p);
  let list: number[];
  try {
    list = parsePortSpec(str(p, 'ports', 'common'));
  } catch (e) {
    throw new UserError((e as Error).message);
  }
  const wait = int(p, 'timeout', 1500, 200, 10000);
  const { address } = await resolveHost(name);
  ctx.meta({ address, total: list.length });
  const tally = { open: 0, closed: 0, filtered: 0 };
  const showAll = list.length <= 128;
  let done = 0;
  let lastTick = 0;
  await pool(list, 256, ctx.signal, async (port) => {
    const r = await tcpProbe(address, port, wait, true);
    tally[r.state]++;
    done++;
    if (r.state === 'open' || showAll) ctx.row(port, { port, state: r.state, service: SERVICES[port] ?? '', banner: r.banner ?? '', ms: r.ms });
    if (Date.now() - lastTick > 200 || done === list.length) {
      lastTick = Date.now();
      ctx.progress(done, list.length);
      ctx.meta({ tally: { ...tally } });
    }
  });
  ctx.meta({ tally });
  return `${tally.open} open, ${tally.closed} closed, ${tally.filtered} filtered of ${done} ports on ${name}`;
};

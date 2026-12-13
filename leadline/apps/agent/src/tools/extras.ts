import dgram from 'node:dgram';
import { nbstatRequest, parseIPv4, parseNbstat, parseSnmpSysName, scopeOf, snmpSysNameRequest, normalizeMac } from '@leadline/core';
import { int, ms, NoBinary, run, UserError, type Ctx, type Tool } from '../util';
import { vendorOf } from './network';

/** Send one UDP question and wait briefly for one answer. */
function udpAsk(address: string, port: number, payload: Uint8Array, waitMs = 900): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    const end = (v: Uint8Array | null) => {
      clearTimeout(timer);
      try {
        sock.close();
      } catch {
        /* already closed */
      }
      resolve(v);
    };
    const timer = setTimeout(() => end(null), waitMs);
    sock.on('error', () => end(null));
    sock.on('message', (m) => end(m));
    sock.send(payload, port, address, (e) => e && end(null));
  });
}

/** Names a device gives for itself: NetBIOS (Windows, Samba, many printers) and SNMP sysName (network gear). */
export async function selfNames(ip: string): Promise<{ netbios?: string; snmp?: string }> {
  const [nb, sn] = await Promise.all([
    udpAsk(ip, 137, nbstatRequest(Math.floor(Math.random() * 65535))).then((m) => (m ? parseNbstat(m) : null)),
    udpAsk(ip, 161, snmpSysNameRequest(Math.floor(Math.random() * 0x7fffffff))).then((m) => (m ? parseSnmpSysName(m) : null)),
  ]);
  return { ...(nb ? { netbios: nb } : {}), ...(sn ? { snmp: sn } : {}) };
}

const isPublic = (ip: string) => {
  const n = parseIPv4(ip);
  return n === null ? !/^(f[cde]|::1$)/i.test(ip) : scopeOf(n) === 'public';
};

/** Rough position of a public address, from ipwho.is. Private addresses are never sent anywhere. */
export async function locate(ip: string, signal: AbortSignal): Promise<Record<string, unknown> | null> {
  if (!isPublic(ip)) return null;
  try {
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}?fields=success,latitude,longitude,city,country,country_code,connection`, { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
    const j = (await res.json()) as any;
    if (!j.success || typeof j.latitude !== 'number') return null;
    return { lat: j.latitude, lon: j.longitude, place: [j.city, j.country].filter(Boolean).join(', '), network: j.connection?.org || j.connection?.isp || '' };
  } catch {
    return null;
  }
}

const CF = 'https://speed.cloudflare.com';
const mbps = (bytes: number, millis: number) => (bytes * 8) / 1e6 / (millis / 1000);

export const speed: Tool = async (p, ctx) => {
  const seconds = int(p, 'seconds', 8, 4, 20);
  const signal = ctx.signal;
  const total = seconds * 2 + 2;
  let tick = 0;

  // Latency: time-to-headers of empty downloads.
  const pings: number[] = [];
  for (let i = 0; i < 8 && !signal.aborted; i++) {
    const t0 = process.hrtime.bigint();
    try {
      const r = await fetch(`${CF}/__down?bytes=0`, { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
      await r.arrayBuffer();
      if (i === 0) ctx.meta({ site: r.headers.get('cf-meta-colo') ?? r.headers.get('cf-ray')?.split('-')[1] ?? '' });
      if (i > 0) pings.push(ms(t0)); // the first request pays for the TLS handshake
    } catch {
      if (i === 0) throw new UserError('speed.cloudflare.com could not be reached from this network, so there is nothing to measure against.');
    }
  }
  pings.sort((a, b) => a - b);
  const latency = pings[Math.floor(pings.length / 2)] ?? null;
  ctx.meta({ latency });
  ctx.progress((tick = 2), total);

  /** Run `streams` workers until time is up; sample throughput four times a second. */
  const measure = async (phase: 'down' | 'up', streams: number, work: (count: (n: number) => void, stop: AbortSignal) => Promise<void>) => {
    const stop = new AbortController();
    const both = AbortSignal.any([signal, stop.signal]);
    let bytes = 0;
    let last = 0;
    let n = 0;
    const t0 = Date.now();
    const samples: number[] = [];
    const timer = setInterval(() => {
      const now = mbps(bytes - last, 250);
      last = bytes;
      samples.push(now);
      ctx.row(`${phase}${n}`, { phase, at: (++n * 250) / 1000, mbps: Math.round(now * 10) / 10 });
      if (n % 4 === 0) ctx.progress(++tick, total);
      ctx.meta({ [phase]: Math.round(mbps(bytes, Date.now() - t0) * 10) / 10 });
    }, 250);
    const killer = setTimeout(() => stop.abort(), seconds * 1000);
    await Promise.all(Array.from({ length: streams }, () => work((k) => (bytes += k), both).catch(() => undefined)));
    clearInterval(timer);
    clearTimeout(killer);
    // Drop the ramp-up quarter, then take the mean of what is left.
    const steady = samples.slice(Math.floor(samples.length / 4));
    const result = steady.length ? steady.reduce((a, b) => a + b, 0) / steady.length : 0;
    ctx.meta({ [phase]: Math.round(result * 10) / 10 });
    return result;
  };

  const down = await measure('down', 4, async (count, stop) => {
    while (!stop.aborted) {
      const r = await fetch(`${CF}/__down?bytes=25000000`, { signal: stop });
      for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) count(chunk.length);
    }
  });
  const blob = new Uint8Array(1_000_000);
  const up = signal.aborted ? 0 : await measure('up', 3, async (count, stop) => {
    while (!stop.aborted) {
      await fetch(`${CF}/__up`, { method: 'POST', body: blob, signal: stop });
      count(blob.length);
    }
  });
  return `${down.toFixed(1)} Mbps down, ${up.toFixed(1)} Mbps up${latency === null ? '' : `, ${latency.toFixed(0)} ms to the test site`}`;
};

export const bluetooth: Tool = async (p, ctx) => {
  const seconds = int(p, 'seconds', 8, 4, 30);
  let count = 0;
  const put = (id: string, data: Record<string, unknown>) => {
    count++;
    const mac = typeof data.address === 'string' ? normalizeMac(data.address) : null;
    ctx.row(id, { ...data, maker: mac ? vendorOf(mac) : '' });
  };
  try {
    if (process.platform === 'linux') {
      ctx.meta({ method: 'A live scan with bluetoothctl' });
      await run('bluetoothctl', ['--timeout', String(seconds), 'scan', 'on'], { signal: ctx.signal, timeoutMs: (seconds + 5) * 1000 });
      const { out } = await run('bluetoothctl', ['devices'], { timeoutMs: 5000 });
      if (/No default controller/i.test(out)) throw new UserError('This machine has no Bluetooth adapter switched on.');
      for (const m of [...out.matchAll(/^Device ([0-9A-F:]{17}) (.*)$/gim)].slice(0, 60)) {
        const info = (await run('bluetoothctl', ['info', m[1]!], { timeoutMs: 3000 })).out;
        put(m[1]!, {
          address: m[1], name: m[2] === m[1]!.replace(/:/g, '-') ? '' : m[2],
          signal: /RSSI:.*?(-?\d+)\s*(?:\)|$)/m.exec(info)?.[1] ?? '', state: /Connected: yes/.test(info) ? 'connected' : /Paired: yes/.test(info) ? 'paired' : 'nearby',
          kind: /Icon: (\S+)/.exec(info)?.[1]?.replace(/-/g, ' ') ?? '',
        });
      }
    } else if (process.platform === 'darwin') {
      ctx.meta({ method: 'The devices macOS already knows (system_profiler)' });
      ctx.note('macOS does not let a background program scan for strangers. This lists devices the Mac has paired with or is connected to. Use “Inspect a nearby device” for anything else.');
      const { out } = await run('system_profiler', ['SPBluetoothDataType', '-json'], { signal: ctx.signal, timeoutMs: 15000 });
      const data = (JSON.parse(out).SPBluetoothDataType ?? [])[0] ?? {};
      for (const [key, state] of [['device_connected', 'connected'], ['device_not_connected', 'paired']] as const) {
        for (const entry of data[key] ?? []) {
          for (const [name, d] of Object.entries(entry as Record<string, any>)) {
            put(d.device_address ?? name, { address: d.device_address ?? '', name, signal: d.device_rssi ?? '', state, kind: d.device_minorType ?? '' });
          }
        }
      }
    } else {
      ctx.meta({ method: 'The devices Windows already knows (Get-PnpDevice)' });
      ctx.note('This lists devices Windows has paired with. Use “Inspect a nearby device” for anything else.');
      const { out } = await run('powershell', ['-NoProfile', '-Command', 'Get-PnpDevice -Class Bluetooth | Select-Object FriendlyName,Status,InstanceId | ConvertTo-Json'], { signal: ctx.signal, timeoutMs: 15000 });
      const list = JSON.parse(out || '[]');
      for (const d of Array.isArray(list) ? list : [list]) {
        const mac = /DEV_([0-9A-F]{12})/i.exec(d.InstanceId ?? '')?.[1];
        if (mac) put(mac, { address: normalizeMac(mac) ?? '', name: d.FriendlyName ?? '', signal: '', state: d.Status === 'OK' ? 'connected' : 'paired', kind: '' });
      }
    }
  } catch (e) {
    if (e instanceof NoBinary) throw new UserError(`This machine lacks the ${e.message} command, so the agent cannot ask the Bluetooth adapter. On Debian or Ubuntu: apt install bluez.`);
    if (e instanceof SyntaxError) throw new UserError('The system returned a Bluetooth report this version cannot read.');
    throw e;
  }
  return `${count} Bluetooth ${count === 1 ? 'device' : 'devices'}`;
};

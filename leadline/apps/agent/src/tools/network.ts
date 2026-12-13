import dgram from 'node:dgram';
import dns from 'node:dns';
import os from 'node:os';
import { createRequire } from 'node:module';
import mdns from 'multicast-dns';
import { formatIPv4, hostsInSubnet, isRandomizedMac, magicPacket, maskFromPrefix, normalizeMac, ouiPrefix, parseArp, parseCidr, parseIPv4, subnetInfo } from '@leadline/core';
import { int, NoBinary, pool, reverse, run, sleep, str, tcpProbe, UserError, type Tool } from '../util';
import { pingOnce } from './reach';
import { selfNames } from './extras';

const oui = createRequire(import.meta.url)('oui-data') as Record<string, string>;

export function vendorOf(mac: string): string {
  const key = ouiPrefix(mac);
  const hit = key ? oui[key] : undefined;
  if (hit) return hit.split('\n')[0]!;
  return normalizeMac(mac) && isRandomizedMac(normalizeMac(mac)!) ? 'Private address (randomised by the device)' : '';
}

interface Iface {
  name: string;
  mac: string;
  v4: { address: string; cidr: string }[];
  v6: string[];
}

function interfaces(): Iface[] {
  return Object.entries(os.networkInterfaces()).flatMap(([name, addrs]) => {
    const live = (addrs ?? []).filter((a) => !a.internal);
    if (!live.length) return [];
    return [{
      name,
      mac: live[0]!.mac.toUpperCase(),
      v4: live.filter((a) => a.family === 'IPv4').map((a) => ({ address: a.address, cidr: a.cidr ?? a.address })),
      v6: live.filter((a) => a.family === 'IPv6').map((a) => a.address),
    }];
  });
}

async function defaultRoute(): Promise<{ gateway: string | null; dev: string | null }> {
  const tryRun = (cmd: string, args: string[]) => run(cmd, args, { timeoutMs: 3000 }).then((r) => r.out, () => '');
  if (process.platform === 'darwin') {
    const out = await tryRun('route', ['-n', 'get', 'default']);
    return { gateway: /gateway:\s*(\S+)/.exec(out)?.[1] ?? null, dev: /interface:\s*(\S+)/.exec(out)?.[1] ?? null };
  }
  if (process.platform === 'win32') {
    const out = await tryRun('route', ['print', '0.0.0.0']);
    return { gateway: /0\.0\.0\.0\s+0\.0\.0\.0\s+(\S+)/.exec(out)?.[1] ?? null, dev: null };
  }
  const out = (await tryRun('ip', ['route', 'show', 'default'])) || (await tryRun('route', ['-n']));
  const m = /default via (\S+) dev (\S+)/.exec(out) ?? /^0\.0\.0\.0\s+(\S+)\s+.*\s(\S+)$/m.exec(out);
  return { gateway: m?.[1] ?? null, dev: m?.[2] ?? null };
}

async function primary() {
  const all = interfaces();
  const route = await defaultRoute();
  const main = all.find((i) => i.name === route.dev && i.v4.length) ?? all.find((i) => i.v4.length) ?? null;
  return { all, route, main };
}

export const netinfo: Tool = async (p, ctx) => {
  const { all, route, main } = await primary();
  const info: Record<string, unknown> = {
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    interfaces: all,
    primary: main ? { name: main.name, address: main.v4[0]!.address, cidr: main.v4[0]!.cidr } : null,
    gateway: route.gateway,
    dns: dns.getServers(),
  };
  ctx.meta(info);
  if (p.external) {
    const ask = (url: string) =>
      fetch(url, { signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(4000)]) }).then((r) => (r.ok ? r.text() : null), () => null);
    const [v4, v6] = await Promise.all([ask('https://api.ipify.org'), ask('https://api6.ipify.org')]);
    ctx.meta({ external: { v4: v4?.trim() || null, v6: v6?.trim() || null, asked: true } });
  }
  return main ? `${main.v4[0]!.address} on ${main.name}` : 'No active network interface';
};

async function arpTable(): Promise<Map<string, string>> {
  const cmds: [string, string[]][] = process.platform === 'linux' ? [['ip', ['neigh', 'show']], ['arp', ['-an']]] : process.platform === 'win32' ? [['arp', ['-a']]] : [['arp', ['-an']]];
  for (const [cmd, args] of cmds) {
    try {
      return parseArp((await run(cmd, args, { timeoutMs: 4000 })).out);
    } catch {
      /* try the next command */
    }
  }
  return new Map();
}

export const lanscan: Tool = async (p, ctx) => {
  const { main, route } = await primary();
  const raw = str(p, 'cidr') || main?.v4[0]?.cidr || '';
  const cidr = parseCidr(raw);
  if (!cidr) throw new UserError(raw ? `"${raw}" is not a range. Use the form 192.168.1.0/24.` : 'No active interface found. Enter a range such as 192.168.1.0/24.');
  let hosts: string[];
  try {
    hosts = hostsInSubnet(cidr, 1024);
  } catch (e) {
    throw new UserError(`${(e as Error).message} Narrow it to a /22 or smaller.`);
  }
  const net = subnetInfo(cidr);
  ctx.meta({ range: `${net.network}/${net.prefix}`, total: hosts.length, self: main?.v4[0]?.address ?? null, gateway: route.gateway });
  let method: 'icmp' | 'tcp' = 'icmp';
  try {
    await pingOnce('127.0.0.1', ctx.signal);
  } catch (e) {
    if (!(e instanceof NoBinary)) throw e;
    method = 'tcp';
    ctx.note('This machine has no ping command, so the sweep knocks on a few TCP ports instead. Quiet devices may be missed.');
  }
  const probe = async (ip: string): Promise<number | null> => {
    if (method === 'icmp') return pingOnce(ip, ctx.signal);
    const tries = await Promise.all([80, 443, 22, 445, 62078].map((port) => tcpProbe(ip, port, 700)));
    const hit = tries.filter((t) => t.state !== 'filtered').sort((a, b) => a.ms - b.ms)[0];
    return hit ? hit.ms : null;
  };
  const found = new Set<string>();
  const describe = (ip: string) => ({ self: ip === main?.v4[0]?.address, gateway: ip === route.gateway });
  let done = 0;
  await pool(hosts, method === 'icmp' ? 64 : 48, ctx.signal, async (ip) => {
    const rtt = await probe(ip);
    if (rtt !== null) {
      found.add(ip);
      ctx.row(ip, { ip, rtt, answered: true, ...describe(ip) });
      void reverse(ip).then((name) => name && ctx.row(ip, { name }));
      void selfNames(ip).then((n) => (n.netbios || n.snmp) && ctx.row(ip, n));
    }
    if (++done % 16 === 0 || done === hosts.length) ctx.progress(done, hosts.length);
  });
  const arp = await arpTable();
  const first = parseIPv4(net.network)!;
  const mask = maskFromPrefix(net.prefix);
  for (const [ip, mac] of arp) {
    if (((parseIPv4(ip)! & mask) >>> 0) !== first) continue;
    if (!found.has(ip)) {
      found.add(ip);
      ctx.row(ip, { ip, rtt: null, answered: false, ...describe(ip) }); // in the ARP table but ignores echoes
    }
    ctx.row(ip, { mac, vendor: vendorOf(mac) });
  }
  if (main && found.has(main.v4[0]!.address)) ctx.row(main.v4[0]!.address, { mac: main.mac, vendor: vendorOf(main.mac) });
  if (!arp.size && found.size > 1) ctx.note('The system gave no ARP table, so hardware addresses and makers are missing.');
  await sleep(1000); // late NetBIOS and SNMP answers
  return `${found.size} ${found.size === 1 ? 'device' : 'devices'} on ${net.network}/${net.prefix}`;
};

export const discover: Tool = async (p, ctx) => {
  const seconds = int(p, 'seconds', 5, 2, 20);
  let count = 0;
  const seen = new Set<string>();
  const put = (id: string, data: Record<string, unknown>) => {
    if (!seen.has(id)) {
      seen.add(id);
      count++;
    }
    ctx.row(id, data);
  };

  // Bonjour: ask which service types exist, then ask each type who offers it.
  const m = mdns();
  const asked = new Set<string>();
  const ask = (name: string) => !asked.has(name) && (asked.add(name), m.query({ questions: [{ name, type: 'PTR' }] }));
  m.on('error', () => ctx.note('Could not open the mDNS port. Another program may hold it.'));
  m.on('response', (res: { answers: any[]; additionals: any[] }, rinfo: { address: string }) => {
    for (const a of [...res.answers, ...res.additionals]) {
      if (a.type === 'PTR' && a.name === '_services._dns-sd._udp.local') ask(String(a.data));
      else if (a.type === 'PTR' && /\._(tcp|udp)\.local$/.test(a.name)) {
        const inst = String(a.data);
        put(`m:${inst}`, { via: 'Bonjour', name: inst.replace(`.${a.name}`, ''), type: a.name.replace(/\.local$/, ''), address: rinfo.address });
      } else if (a.type === 'SRV' && seen.has(`m:${a.name}`)) ctx.row(`m:${a.name}`, { host: a.data.target, port: a.data.port });
    }
  });
  ask('_services._dns-sd._udp.local');

  // UPnP: one multicast search, every device answers by unicast.
  const ssdp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  ssdp.on('error', () => ctx.note('Could not send the UPnP search on this network.'));
  ssdp.on('message', (msg, rinfo) => {
    const head = Object.fromEntries([...msg.toString().matchAll(/^([\w-]+):\s*(.*)$/gm)].map((h) => [h[1]!.toLowerCase(), h[2]!.trim()]));
    const usn = head.usn ?? `${rinfo.address}${head.st ?? ''}`;
    put(`u:${usn}`, { via: 'UPnP', name: head.server ?? '', type: head.st ?? '', address: rinfo.address, location: head.location ?? '' });
  });
  const search = Buffer.from('M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ssdp:all\r\n\r\n');
  ssdp.bind(() => ssdp.send(search, 1900, '239.255.255.250', () => undefined));

  const end = Date.now() + seconds * 1000;
  while (Date.now() < end && !ctx.signal.aborted) {
    await sleep(250);
    ctx.progress(Math.min(seconds * 4, Math.round((seconds * 1000 - (end - Date.now())) / 250)), seconds * 4);
  }
  m.destroy();
  ssdp.close();
  return `${count} ${count === 1 ? 'service' : 'services'} announced in ${seconds} seconds`;
};

export const wol: Tool = async (p) => {
  const mac = normalizeMac(str(p, 'mac'));
  if (!mac) throw new UserError('That is not a MAC address. It looks like 3C:22:FB:12:34:56.');
  let broadcast = str(p, 'broadcast');
  if (!broadcast) {
    const { main } = await primary();
    const c = main ? parseCidr(main.v4[0]!.cidr) : null;
    broadcast = c ? formatIPv4((c.ip | (~maskFromPrefix(c.prefix) >>> 0)) >>> 0) : '255.255.255.255';
  }
  if (parseIPv4(broadcast) === null) throw new UserError('The broadcast address must be an IPv4 address, such as 192.168.1.255.');
  const sock = dgram.createSocket('udp4');
  const packet = magicPacket(mac);
  await new Promise<void>((resolve, reject) => {
    sock.once('error', reject);
    sock.bind(() => {
      sock.setBroadcast(true);
      let left = 3;
      for (let i = 0; i < 3; i++) sock.send(packet, 9, broadcast, (e) => (e ? reject(e) : --left === 0 && resolve()));
    });
  }).finally(() => sock.close());
  return `Sent 3 wake packets for ${mac} to ${broadcast}`;
};

export const vendor: Tool = async (p, ctx) => {
  const q = str(p, 'mac');
  const key = ouiPrefix(q);
  if (!key) throw new UserError('Enter a MAC address or its first three bytes, such as 3C:22:FB.');
  const hit = oui[key];
  const full = normalizeMac(q);
  ctx.meta({
    prefix: key.match(/.{2}/g)!.join(':'),
    vendor: hit?.split('\n')[0] ?? null,
    address: hit?.split('\n').slice(1).join(', ') ?? null,
    randomized: full ? isRandomizedMac(full) : (parseInt(key.slice(0, 2), 16) & 2) !== 0,
  });
  return hit ? `${key.match(/.{2}/g)!.join(':')} belongs to ${hit.split('\n')[0]}` : `No registered maker for ${key.match(/.{2}/g)!.join(':')}`;
};

import { Resolver } from 'node:dns/promises';
import dns from 'node:dns';
import net from 'node:net';
import { isHostname } from '@leadline/core';
import { host, ms, str, UserError, type Tool } from '../util';

const TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SOA', 'SRV', 'CAA', 'NAPTR'] as const;

function show(type: string, r: any): { value: string; ttl?: number } {
  switch (type) {
    case 'A':
    case 'AAAA':
      return { value: r.address, ttl: r.ttl };
    case 'MX':
      return { value: `${r.priority} ${r.exchange}` };
    case 'TXT':
      return { value: (r as string[]).join('') };
    case 'SOA':
      return { value: `${r.nsname} ${r.hostmaster} serial ${r.serial} refresh ${r.refresh} retry ${r.retry} expire ${r.expire} minimum ${r.minttl}` };
    case 'SRV':
      return { value: `${r.priority} ${r.weight} ${r.port} ${r.name}` };
    case 'CAA': {
      const key = Object.keys(r).find((k) => k !== 'critical') ?? '';
      return { value: `${r.critical} ${key} "${r[key]}"` };
    }
    case 'NAPTR':
      return { value: `${r.order} ${r.preference} "${r.flags}" "${r.service}" "${r.regexp}" ${r.replacement}` };
    default:
      return { value: String(r) };
  }
}

function resolver(server: string): Resolver {
  const r = new Resolver({ timeout: 3000, tries: 2 });
  if (server) {
    if (!net.isIP(server)) throw new UserError('The DNS server must be an IP address, such as 1.1.1.1.');
    r.setServers([server]);
  }
  return r;
}

export const dnsLookup: Tool = async (p, ctx) => {
  const name = host(p, 'name');
  const want = str(p, 'type', 'ALL').toUpperCase();
  const server = str(p, 'server');
  const r = resolver(server);
  ctx.meta({ server: server || dns.getServers()[0] || 'system' });
  let n = 0;
  if (net.isIP(name)) {
    const t0 = process.hrtime.bigint();
    const names = await r.reverse(name).catch(() => []);
    names.forEach((v, i) => ctx.row(`PTR-${i}`, { type: 'PTR', value: v, ms: ms(t0) }));
    return names.length ? `${name} points back to ${names[0]}` : `No PTR record for ${name}`;
  }
  const types = want === 'ALL' ? [...TYPES] : [want];
  if (want !== 'ALL' && !(TYPES as readonly string[]).includes(want) && want !== 'PTR') throw new UserError(`${want} is not a record type this tool asks for.`);
  let failure = '';
  await Promise.all(
    types.map(async (type) => {
      const t0 = process.hrtime.bigint();
      try {
        const recs: any[] = type === 'A' ? await r.resolve4(name, { ttl: true }) : type === 'AAAA' ? await r.resolve6(name, { ttl: true }) : await r.resolve(name, type as 'MX');
        const took = ms(t0);
        (Array.isArray(recs) ? recs : [recs]).forEach((rec, i) => {
          n++;
          ctx.row(`${type}-${i}`, { type, ...show(type, rec), ms: took });
        });
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code ?? '';
        if (!['ENODATA', 'ENOTFOUND'].includes(code)) failure = code;
        if (code === 'ENOTFOUND' && want !== 'ALL') failure = 'ENOTFOUND';
      }
    }),
  );
  if (!n && failure === 'ENOTFOUND') throw new UserError(`${name} does not exist in DNS (NXDOMAIN).`);
  if (!n && failure) throw new UserError(`The DNS server did not answer (${failure}). Try another server, such as 1.1.1.1.`);
  return n ? `${n} ${n === 1 ? 'record' : 'records'} for ${name}` : `No ${want === 'ALL' ? '' : `${want} `}records for ${name}`;
};

const PUBLIC: [string, string][] = [
  ['Cloudflare', '1.1.1.1'], ['Google', '8.8.8.8'], ['Quad9', '9.9.9.9'], ['OpenDNS', '208.67.222.222'],
];

export const resolvers: Tool = async (p, ctx) => {
  const name = host(p, 'name');
  if (!isHostname(name) || net.isIP(name)) throw new UserError('Enter a hostname to look up, such as example.com.');
  const extra = str(p, 'server');
  const list: [string, string][] = [...dns.getServers().slice(0, 2).map((s): [string, string] => ['This machine uses', s]), ...PUBLIC];
  if (extra) list.push(['Yours', extra]);
  const unique = list.filter(([, ip], i) => list.findIndex(([, x]) => x === ip) === i);
  let best: { label: string; ms: number } | null = null;
  await Promise.all(
    unique.map(async ([label, server]) => {
      const times: number[] = [];
      let answer = '';
      let error = '';
      for (let i = 0; i < 3 && !ctx.signal.aborted; i++) {
        const t0 = process.hrtime.bigint();
        try {
          const a = await resolver(server).resolve4(name);
          times.push(ms(t0));
          answer = a[0] ?? '';
        } catch (e) {
          error = (e as NodeJS.ErrnoException).code ?? 'failed';
        }
      }
      times.sort((a, b) => a - b);
      const median = times.length ? times[Math.floor(times.length / 2)]! : null;
      if (median !== null && (!best || median < best.ms)) best = { label: `${label} (${server})`, ms: median };
      ctx.row(server, { label, server, ms: median, answer, error: median === null ? error : '' });
    }),
  );
  const b = best as { label: string; ms: number } | null;
  return b ? `Fastest: ${b.label} at ${b.ms.toFixed(1)} ms` : 'No resolver answered';
};

function whoisQuery(server: string, q: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host: server, port: 43 });
    let text = '';
    const stop = () => sock.destroy();
    signal.addEventListener('abort', stop, { once: true });
    sock.setTimeout(8000, () => sock.destroy(new Error('timeout')));
    sock.on('connect', () => sock.write(`${q}\r\n`));
    sock.on('data', (d) => (text.length < 65536 ? (text += d.toString('utf8')) : sock.destroy()));
    sock.on('error', reject);
    sock.on('close', () => {
      signal.removeEventListener('abort', stop);
      resolve(text);
    });
  });
}

function rdapFields(j: any): [string, string][] {
  const out: [string, string][] = [];
  const add = (k: string, v: unknown) => v !== undefined && v !== null && v !== '' && out.push([k, String(v)]);
  add('Name', j.ldhName ?? j.name);
  add('Handle', j.handle);
  if (j.startAddress) add('Range', `${j.startAddress} to ${j.endAddress}`);
  if (j.startAutnum) add('AS numbers', j.startAutnum === j.endAutnum ? j.startAutnum : `${j.startAutnum} to ${j.endAutnum}`);
  add('Country', j.country);
  add('Type', j.type);
  for (const e of j.entities ?? []) {
    const fn = (e.vcardArray?.[1] ?? []).find((v: any[]) => v[0] === 'fn')?.[3];
    add((e.roles ?? ['entity']).map((r: string) => r[0]!.toUpperCase() + r.slice(1)).join(', '), fn ?? e.handle);
  }
  for (const ev of j.events ?? []) add(ev.eventAction[0].toUpperCase() + ev.eventAction.slice(1), String(ev.eventDate).slice(0, 10));
  add('Status', (j.status ?? []).join(', '));
  add('Name servers', (j.nameservers ?? []).map((n: any) => String(n.ldhName).toLowerCase()).join(', '));
  if (j.secureDNS) add('DNSSEC', j.secureDNS.delegationSigned ? 'signed' : 'unsigned');
  return out;
}

export const whois: Tool = async (p, ctx) => {
  const raw = str(p, 'query').replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  const asn = /^as(\d{1,10})$/i.exec(raw) ?? /^(\d{1,10})$/.exec(raw);
  const kind = asn ? 'autnum' : net.isIP(raw) ? 'ip' : isHostname(raw) ? 'domain' : null;
  if (!kind) throw new UserError('Enter a domain, an IP address or an AS number such as AS13335.');
  const q = asn ? asn[1]! : raw.toLowerCase();
  let got = 0;

  const rdap = fetch(`https://rdap.org/${kind}/${q}`, {
    headers: { accept: 'application/rdap+json' },
    signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(9000)]),
  })
    .then(async (res) => {
      if (res.status === 404) return ctx.note('RDAP has no entry for that. It may be unregistered.');
      if (!res.ok) return ctx.note(`RDAP answered ${res.status}.`);
      const fields = rdapFields(await res.json());
      if (fields.length) {
        got++;
        ctx.row('rdap', { source: 'RDAP', server: new URL(res.url).host, fields });
      }
    })
    .catch(() => ctx.note('RDAP could not be reached from this network.'));

  const classic = (async () => {
    const term = asn ? `AS${q}` : q;
    let server = 'whois.iana.org';
    for (let hop = 0; hop < 3; hop++) {
      const text = await whoisQuery(server, term, ctx.signal);
      if (!text.trim()) break;
      const next = /^\s*(?:refer|whois|Registrar WHOIS Server):\s*(?:whois:\/\/)?([a-z0-9.-]+)\s*$/im.exec(text)?.[1]?.toLowerCase();
      if (!next || next === server) {
        got++;
        ctx.row('whois', { source: 'Whois', server, text: text.trim() });
        break;
      }
      if (hop > 0) ctx.row('whois', { source: 'Whois', server, text: text.trim() });
      server = next;
    }
  })().catch(() => ctx.note('The whois servers (TCP port 43) could not be reached from this network.'));

  await Promise.all([rdap, classic]);
  if (!got) throw new UserError(`Neither RDAP nor whois returned a record for ${raw}.`);
  return `Registration record for ${raw}`;
};

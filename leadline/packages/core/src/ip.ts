/** IPv4 arithmetic. Addresses are unsigned 32-bit numbers. */

export function parseIPv4(s: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s.trim());
  if (!m) return null;
  let n = 0;
  for (let i = 1; i <= 4; i++) {
    const o = Number(m[i]);
    if (o > 255) return null;
    n = n * 256 + o;
  }
  return n;
}

export const formatIPv4 = (n: number): string =>
  [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');

export const isIPv4 = (s: string): boolean => parseIPv4(s) !== null;

export const isIPv6 = (s: string): boolean =>
  /^[0-9a-f:.]+(%[\w.-]+)?$/i.test(s) && (s.match(/:/g)?.length ?? 0) >= 2;

export const maskFromPrefix = (p: number): number => (p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0);

/** Returns null when the mask has holes (255.0.255.0). */
export function prefixFromMask(mask: number): number | null {
  const inv = ~mask >>> 0;
  if ((inv & (inv + 1)) !== 0) return null;
  return 32 - Math.round(Math.log2(inv + 1));
}

export interface Cidr {
  ip: number;
  prefix: number;
}

/** Accepts "10.0.0.7/24", "10.0.0.7 255.255.255.0" or a bare address (/32). */
export function parseCidr(s: string): Cidr | null {
  const t = s.trim();
  const [a, b, ...rest] = t.split(/[\s/]+/);
  if (!a || rest.length) return null;
  const ip = parseIPv4(a);
  if (ip === null) return null;
  if (b === undefined) return { ip, prefix: 32 };
  if (/^\d{1,2}$/.test(b)) {
    const prefix = Number(b);
    return prefix <= 32 ? { ip, prefix } : null;
  }
  const mask = parseIPv4(b);
  if (mask === null) return null;
  const prefix = prefixFromMask(mask);
  return prefix === null ? null : { ip, prefix };
}

export type Scope = 'private' | 'loopback' | 'link-local' | 'carrier NAT' | 'multicast' | 'reserved' | 'public';

export function scopeOf(ip: number): Scope {
  const inNet = (base: string, p: number) => ((ip & maskFromPrefix(p)) >>> 0) === parseIPv4(base);
  if (inNet('10.0.0.0', 8) || inNet('172.16.0.0', 12) || inNet('192.168.0.0', 16)) return 'private';
  if (inNet('127.0.0.0', 8)) return 'loopback';
  if (inNet('169.254.0.0', 16)) return 'link-local';
  if (inNet('100.64.0.0', 10)) return 'carrier NAT';
  if (inNet('224.0.0.0', 4)) return 'multicast';
  if (inNet('240.0.0.0', 4) || inNet('0.0.0.0', 8)) return 'reserved';
  return 'public';
}

export interface SubnetInfo {
  address: string;
  prefix: number;
  mask: string;
  wildcard: string;
  network: string;
  broadcast: string;
  first: string;
  last: string;
  total: number;
  usable: number;
  scope: Scope;
  /** Address bits, with a "|" where the network part ends. */
  bits: string;
}

export function subnetInfo({ ip, prefix }: Cidr): SubnetInfo {
  const mask = maskFromPrefix(prefix);
  const network = (ip & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const total = 2 ** (32 - prefix);
  const p2p = prefix >= 31;
  const raw = ip.toString(2).padStart(32, '0');
  const octets = (raw.match(/.{8}/g) ?? []).join('.');
  const cut = prefix + Math.floor(prefix / 8) - (prefix > 0 && prefix % 8 === 0 ? 1 : 0);
  return {
    address: formatIPv4(ip),
    prefix,
    mask: formatIPv4(mask),
    wildcard: formatIPv4(~mask >>> 0),
    network: formatIPv4(network),
    broadcast: formatIPv4(broadcast),
    first: formatIPv4(p2p ? network : network + 1),
    last: formatIPv4(p2p ? broadcast : broadcast - 1),
    total,
    usable: p2p ? total : total - 2,
    scope: scopeOf(ip),
    bits: prefix === 0 ? `|${octets}` : prefix === 32 ? `${octets}|` : `${octets.slice(0, cut)}|${octets.slice(cut)}`,
  };
}

/** Every usable host address in the subnet, as dotted strings. */
export function hostsInSubnet(c: Cidr, cap = 1024): string[] {
  const info = subnetInfo(c);
  if (info.usable > cap) throw new RangeError(`That range holds ${info.usable} addresses. The limit is ${cap}.`);
  const first = parseIPv4(info.first)!;
  return Array.from({ length: info.usable }, (_, i) => formatIPv4(first + i));
}

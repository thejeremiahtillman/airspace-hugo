import { isIPv4, isIPv6, parseCidr } from './ip';
import { normalizeMac } from './mac';

export type TargetKind = 'ipv4' | 'ipv6' | 'cidr' | 'host' | 'url' | 'mac' | 'asn' | 'invalid';

const HOST = /^(?=.{1,253}\.?$)[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?(\.[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?)*\.?$/i;

export const isHostname = (s: string): boolean => HOST.test(s);

export function classifyTarget(raw: string): TargetKind {
  const s = raw.trim();
  if (!s) return 'invalid';
  if (/^https?:\/\//i.test(s)) {
    try {
      new URL(s);
      return 'url';
    } catch {
      return 'invalid';
    }
  }
  if (isIPv4(s)) return 'ipv4';
  if (s.includes('/') && parseCidr(s)) return 'cidr';
  if (normalizeMac(s)) return 'mac';
  if (isIPv6(s)) return 'ipv6';
  if (/^as\d{1,10}$/i.test(s)) return 'asn';
  if (isHostname(s)) return 'host';
  return 'invalid';
}

/**
 * The host part of whatever the person typed: a URL, "host:port" or a bare name.
 * Returns null for anything that is not a plain hostname or IP address, which also
 * keeps option-looking strings ("-f") away from the system commands the agent runs.
 */
export function hostOf(raw: string): string | null {
  let s = raw.trim();
  if (/^https?:\/\//i.test(s)) {
    try {
      s = new URL(s).hostname.replace(/^\[|\]$/g, '');
    } catch {
      return null;
    }
  }
  if (isIPv4(s) || isIPv6(s)) return s;
  const noPort = s.replace(/:\d{1,5}$/, '');
  return isHostname(noPort) ? noPort.replace(/\.$/, '') : null;
}

/** Error text for a host field, or undefined when the value is usable. */
export function hostError(raw: string): string | undefined {
  if (!raw.trim()) return 'Enter a hostname or an IP address.';
  if (!hostOf(raw)) return 'That is not a hostname or IP address. Try example.com or 192.168.1.1.';
  return undefined;
}

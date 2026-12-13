import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { hostError, hostOf, normalizeMac, parseCidr } from '@leadline/core';
import { useTarget } from './store';

/**
 * A host field that starts from ?host= (when another instrument sent you here) or from the
 * shared target. Call commit() when a run starts so the next instrument opens on the same host.
 */
export function useHostField() {
  const [target, setTarget] = useTarget();
  const [params] = useSearchParams();
  const [host, setHost] = useState(params.get('host') ?? target);
  return { host, setHost, commit: () => setTarget(host), clean: hostOf(host) ?? host.trim() };
}

export { hostError };

export const domainError = (v: string) => {
  const h = hostOf(v);
  if (!v.trim()) return 'Enter a domain, such as example.com.';
  if (!h || !h.includes('.') || /^[\d.]+$/.test(h)) return 'That is not a domain. Try example.com.';
  return undefined;
};

export const urlError = (v: string) => {
  if (!v.trim()) return 'Enter a web address, such as https://example.com.';
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return u.hostname.includes('.') || u.hostname === 'localhost' ? undefined : 'That address has no domain. Try https://example.com.';
  } catch {
    return 'That is not a web address. Try https://example.com.';
  }
};

export const macError = (v: string) =>
  !v.trim() ? 'Enter a hardware address, such as 3C:22:FB:12:34:56.' : normalizeMac(v) ? undefined : 'A MAC address has six pairs of hex digits, such as 3C:22:FB:12:34:56.';

export const optionalIp = (v: string) => (!v.trim() || parseCidr(v)?.prefix === 32 ? undefined : 'Use an IPv4 address, such as 1.1.1.1.');

export const portError = (v: string) => (/^\d{1,5}$/.test(v) && +v >= 1 && +v <= 65535 ? undefined : 'A port is a number from 1 to 65535.');

/** Compare dotted addresses by value, so .9 sorts before .10. */
export const ipOrder = (a: string, b: string) => a.split('.').reduce((n, o) => n * 256 + +o, 0) - b.split('.').reduce((n, o) => n * 256 + +o, 0);

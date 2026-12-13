/** "a:b:c:d:e:f", "AABB.CCDD.EEFF" and "aa-bb-cc-dd-ee-ff" all become "AA:BB:CC:DD:EE:FF". */
export function normalizeMac(raw: string): string | null {
  const s = raw.trim();
  let hex: string;
  if (/^[0-9a-f]{1,2}([:-][0-9a-f]{1,2}){5}$/i.test(s)) {
    hex = s.split(/[:-]/).map((o) => o.padStart(2, '0')).join('');
  } else {
    hex = s.replace(/[.:-]/g, '');
    if (!/^[0-9a-f]{12}$/i.test(hex) || !/^([0-9a-f]{12}|[0-9a-f]{4}(\.[0-9a-f]{4}){2})$/i.test(s)) return null;
  }
  return (hex.toUpperCase().match(/.{2}/g) ?? []).join(':');
}

/** First three bytes as six hex digits, the key used by the IEEE vendor registry. */
export function ouiPrefix(raw: string): string | null {
  const s = raw.trim();
  if (/^[0-9a-f]{2}([:.-]?[0-9a-f]{2}){2}$/i.test(s)) return s.replace(/[:.-]/g, '').toUpperCase();
  const mac = normalizeMac(s);
  return mac ? mac.replace(/:/g, '').slice(0, 6) : null;
}

/** Locally administered addresses are made up by the device (private Wi-Fi addresses). */
export const isRandomizedMac = (mac: string): boolean => (parseInt(mac.slice(0, 2), 16) & 0b10) !== 0;

/** Wake-on-LAN payload: six 0xFF bytes, then the address sixteen times. */
export function magicPacket(mac: string): Uint8Array {
  const norm = normalizeMac(mac);
  if (!norm) throw new TypeError('Not a MAC address.');
  const bytes = norm.split(':').map((h) => parseInt(h, 16));
  const out = new Uint8Array(102).fill(0xff, 0, 6);
  for (let i = 0; i < 16; i++) out.set(bytes, 6 + i * 6);
  return out;
}

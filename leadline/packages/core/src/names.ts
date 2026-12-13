/** Wire formats for the two name lookups the LAN sweep adds: NetBIOS node status and SNMP sysName. */

/** NetBIOS node status request (RFC 1002, 4.2.17): asks a Windows or Samba host for its name table. */
export function nbstatRequest(txid: number): Uint8Array {
  const out = new Uint8Array(50);
  out.set([txid >> 8, txid & 255, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0x20], 0);
  // The wildcard name "*" padded with NULs, each byte split into two letters from A.
  out.set([0x43, 0x4b], 13);
  out.fill(0x41, 15, 45);
  out.set([0, 0, 0x21, 0, 1], 45);
  return out;
}

/** The machine name from a node status reply: the first unique (non-group) name with suffix 00. */
export function parseNbstat(msg: Uint8Array): string | null {
  if (msg.length < 57) return null;
  const count = msg[56]!;
  let workstation: string | null = null;
  for (let i = 0; i < count; i++) {
    const at = 57 + i * 18;
    if (at + 18 > msg.length) break;
    const name = String.fromCharCode(...msg.slice(at, at + 15)).replace(/[\s\0]+$/, '');
    const suffix = msg[at + 15]!;
    const group = (msg[at + 16]! & 0x80) !== 0;
    if (suffix === 0x00 && !group && /^[\x21-\x7e][\x20-\x7e]*$/.test(name)) return name;
    if (suffix === 0x20 && !group && !workstation) workstation = name;
  }
  return workstation;
}

const SYSNAME = [0x2b, 0x06, 0x01, 0x02, 0x01, 0x01, 0x05, 0x00]; // 1.3.6.1.2.1.1.5.0

/** SNMP v2c GET for sysName.0 with the given community (read-only "public" on most gear that has it on). */
export function snmpSysNameRequest(requestId: number, community = 'public'): Uint8Array {
  const tlv = (tag: number, body: number[]) => [tag, body.length, ...body];
  const comm = [...community].map((c) => c.charCodeAt(0));
  const id = [(requestId >>> 24) & 0x7f, (requestId >>> 16) & 255, (requestId >>> 8) & 255, requestId & 255];
  const varbind = tlv(0x30, [...tlv(0x06, SYSNAME), 0x05, 0x00]);
  const pdu = tlv(0xa0, [...tlv(0x02, id), 0x02, 0x01, 0x00, 0x02, 0x01, 0x00, ...tlv(0x30, varbind)]);
  return Uint8Array.from(tlv(0x30, [0x02, 0x01, 0x01, ...tlv(0x04, comm), ...pdu]));
}

/** The sysName string from a GET response, or null when the reply carries none. */
export function parseSnmpSysName(msg: Uint8Array): string | null {
  outer: for (let i = 0; i + SYSNAME.length + 2 <= msg.length; i++) {
    for (let j = 0; j < SYSNAME.length; j++) if (msg[i + j] !== SYSNAME[j]) continue outer;
    let at = i + SYSNAME.length;
    if (msg[at] !== 0x04) return null;
    let len = msg[at + 1]!;
    at += 2;
    if (len & 0x80) {
      const n = len & 0x7f;
      len = 0;
      for (let k = 0; k < n; k++) len = len * 256 + msg[at++]!;
    }
    const text = String.fromCharCode(...msg.slice(at, at + len)).trim();
    return text && /^[\x20-\x7e]+$/.test(text) ? text : null;
  }
  return null;
}

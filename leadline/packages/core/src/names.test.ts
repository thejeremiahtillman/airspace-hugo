import { describe, expect, it } from 'vitest';
import { nbstatRequest, parseNbstat, parseSnmpSysName, snmpSysNameRequest } from './names';

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

describe('NetBIOS node status', () => {
  it('builds the 50 byte wildcard query', () => {
    expect(hex(nbstatRequest(0xabcd))).toBe(`abcd00000001000000000000${'20'}${'434b'}${'41'.repeat(30)}0000210001`);
  });
  it('picks the unique 00 name and skips the workgroup', () => {
    const entry = (name: string, suffix: number, flags: number) => [...name.padEnd(15, ' ')].map((c) => c.charCodeAt(0)).concat(suffix, flags, 0);
    const reply = Uint8Array.from([
      ...new Array(56).fill(0), 3,
      ...entry('WORKGROUP', 0x00, 0x84), ...entry('DESKTOP-7Q2', 0x00, 0x04), ...entry('DESKTOP-7Q2', 0x20, 0x04),
      ...new Array(6).fill(0),
    ]);
    expect(parseNbstat(reply)).toBe('DESKTOP-7Q2');
    expect(parseNbstat(new Uint8Array(20))).toBeNull();
  });
});

describe('SNMP sysName', () => {
  it('encodes a v2c GET for 1.3.6.1.2.1.1.5.0', () => {
    expect(hex(snmpSysNameRequest(1))).toBe('3029020101' + '04067075626c6963' + 'a01c' + '020400000001' + '020100' + '020100' + '300e' + '300c' + '06082b06010201010500' + '0500');
  });
  it('reads the name out of a response', () => {
    const name = [...'core-switch-1'].map((c) => c.charCodeAt(0));
    const reply = Uint8Array.from([0x30, 0x40, 0x02, 0x01, 0x01, 0x04, 0x06, ...[...'public'].map((c) => c.charCodeAt(0)), 0xa2, 0x30, 0x02, 0x04, 0, 0, 0, 1, 2, 1, 0, 2, 1, 0, 0x30, 0x20, 0x30, 0x1e, 0x06, 0x08, 0x2b, 6, 1, 2, 1, 1, 5, 0, 0x04, name.length, ...name]);
    expect(parseSnmpSysName(reply)).toBe('core-switch-1');
    expect(parseSnmpSysName(Uint8Array.from([0x30, 0x02, 0x05, 0x00]))).toBeNull();
  });
});

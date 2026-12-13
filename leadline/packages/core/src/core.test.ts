import { describe, expect, it } from 'vitest';
import {
  classifyTarget, hostOf, hostsInSubnet, magicPacket, normalizeMac, ouiPrefix, parseArp, parseCidr, parsePingLine,
  parsePortSpec, parseTraceLine, prefixFromMask, parseIPv4, rttStats, splitSounding, subnetInfo, isRandomizedMac,
} from './index';

describe('ip', () => {
  it('describes a /24', () => {
    const s = subnetInfo(parseCidr('192.168.1.77/24')!);
    expect(s).toMatchObject({
      network: '192.168.1.0', broadcast: '192.168.1.255', first: '192.168.1.1', last: '192.168.1.254',
      mask: '255.255.255.0', wildcard: '0.0.0.255', usable: 254, scope: 'private',
    });
    expect(s.bits).toBe('11000000.10101000.00000001|.01001101');
  });
  it('handles odd prefixes and edge sizes', () => {
    expect(subnetInfo(parseCidr('10.1.2.3/20')!)).toMatchObject({ network: '10.1.0.0', broadcast: '10.1.15.255', usable: 4094 });
    expect(subnetInfo(parseCidr('10.0.0.1/31')!)).toMatchObject({ first: '10.0.0.0', last: '10.0.0.1', usable: 2 });
    expect(subnetInfo(parseCidr('8.8.8.8')!)).toMatchObject({ prefix: 32, usable: 1, scope: 'public' });
    expect(subnetInfo(parseCidr('0.0.0.0/0')!).total).toBe(2 ** 32);
    expect(subnetInfo(parseCidr('10.1.2.3/20')!).bits).toBe('00001010.00000001.0000|0010.00000011');
  });
  it('accepts dotted masks and rejects broken ones', () => {
    expect(parseCidr('10.0.0.7 255.255.254.0')).toEqual({ ip: parseIPv4('10.0.0.7'), prefix: 23 });
    expect(parseCidr('10.0.0.7 255.0.255.0')).toBeNull();
    expect(parseCidr('10.0.0.7/33')).toBeNull();
    expect(parseCidr('256.0.0.1/8')).toBeNull();
    expect(prefixFromMask(0)).toBe(0);
  });
  it('lists hosts with a cap', () => {
    expect(hostsInSubnet(parseCidr('192.168.0.9/30')!)).toEqual(['192.168.0.9', '192.168.0.10']);
    expect(() => hostsInSubnet(parseCidr('10.0.0.0/16')!)).toThrow(RangeError);
  });
});

describe('mac', () => {
  it('normalises the common spellings', () => {
    expect(normalizeMac('a:b:c:d:e:f')).toBe('0A:0B:0C:0D:0E:0F');
    expect(normalizeMac('aabb.ccdd.eeff')).toBe('AA:BB:CC:DD:EE:FF');
    expect(normalizeMac('AA-BB-CC-DD-EE-FF')).toBe('AA:BB:CC:DD:EE:FF');
    expect(normalizeMac('aabbccddeeff')).toBe('AA:BB:CC:DD:EE:FF');
    expect(normalizeMac('example.com')).toBeNull();
    expect(ouiPrefix('3c:22:fb')).toBe('3C22FB');
    expect(ouiPrefix('3c:22:fb:01:02:03')).toBe('3C22FB');
    expect(isRandomizedMac('DA:A1:19:00:00:01')).toBe(true);
    expect(isRandomizedMac('3C:22:FB:00:00:01')).toBe(false);
  });
  it('builds a 102 byte magic packet', () => {
    const p = magicPacket('01:02:03:04:05:06');
    expect(p.length).toBe(102);
    expect([...p.slice(0, 7)]).toEqual([255, 255, 255, 255, 255, 255, 1]);
    expect([...p.slice(96)]).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('ports', () => {
  it('parses lists and ranges', () => {
    expect(parsePortSpec('443, 22 8000-8002')).toEqual([22, 443, 8000, 8001, 8002]);
    expect(parsePortSpec('all').length).toBe(65535);
    expect(() => parsePortSpec('0')).toThrow();
    expect(() => parsePortSpec('90-80')).toThrow();
    expect(() => parsePortSpec('ssh')).toThrow();
  });
});

describe('targets', () => {
  it('classifies input', () => {
    expect(classifyTarget('1.1.1.1')).toBe('ipv4');
    expect(classifyTarget('10.0.0.0/8')).toBe('cidr');
    expect(classifyTarget('2606:4700::1111')).toBe('ipv6');
    expect(classifyTarget('https://example.com/a')).toBe('url');
    expect(classifyTarget('AS13335')).toBe('asn');
    expect(classifyTarget('example.com')).toBe('host');
    expect(classifyTarget('-rf /')).toBe('invalid');
  });
  it('extracts hosts and refuses option-shaped strings', () => {
    expect(hostOf('https://example.com:8443/x')).toBe('example.com');
    expect(hostOf('example.com:22')).toBe('example.com');
    expect(hostOf('-c 9999 example.com')).toBeNull();
    expect(hostOf('-example.com')).toBeNull();
    expect(hostOf('a;rm -rf')).toBeNull();
  });
});

describe('parsers', () => {
  it('reads ping lines from three systems', () => {
    expect(parsePingLine('64 bytes from 1.1.1.1: icmp_seq=3 ttl=57 time=12.4 ms')).toEqual({ kind: 'reply', seq: 3, ttl: 57, rtt: 12.4, from: '1.1.1.1' });
    expect(parsePingLine('Reply from 192.168.1.1: bytes=32 time<1ms TTL=64')).toMatchObject({ kind: 'reply', rtt: 1, ttl: 64, from: '192.168.1.1' });
    expect(parsePingLine('Request timeout for icmp_seq 4')).toEqual({ kind: 'lost', seq: 4 });
    expect(parsePingLine('no answer yet for icmp_seq=2')).toEqual({ kind: 'lost', seq: 2 });
    expect(parsePingLine('From 10.0.0.1 icmp_seq=1 Time to live exceeded')).toEqual({ kind: 'expired', from: '10.0.0.1' });
    expect(parsePingLine('36 bytes from 10.0.0.1: Time to live exceeded')).toEqual({ kind: 'expired', from: '10.0.0.1' });
    expect(parsePingLine('PING one.one.one.one (1.1.1.1) 56(84) bytes of data.')).toBeNull();
  });
  it('reads traceroute lines', () => {
    expect(parseTraceLine(' 1  192.168.1.1  1.234 ms')).toEqual({ hop: 1, ip: '192.168.1.1', rtt: 1.234 });
    expect(parseTraceLine(' 2  *')).toEqual({ hop: 2, ip: null, rtt: null });
    expect(parseTraceLine('  3    <1 ms     2 ms     1 ms  10.0.0.1')).toEqual({ hop: 3, ip: '10.0.0.1', rtt: 1 });
    expect(parseTraceLine('  4     *        *        *     Request timed out.')).toEqual({ hop: 4, ip: null, rtt: null });
    expect(parseTraceLine('traceroute to 1.1.1.1 (1.1.1.1), 30 hops max')).toBeNull();
  });
  it('reads ARP tables', () => {
    const arp = parseArp(
      '192.168.1.1 dev eth0 lladdr aa:bb:cc:00:11:22 REACHABLE\n192.168.1.9 dev eth0 FAILED\n' +
        '? (192.168.1.20) at 3c:22:fb:a:b:c on en0 ifscope [ethernet]\n  192.168.1.30   00-11-22-33-44-55   dynamic\n' +
        '? (192.168.1.255) at ff:ff:ff:ff:ff:ff on en0',
    );
    expect([...arp]).toEqual([
      ['192.168.1.1', 'AA:BB:CC:00:11:22'], ['192.168.1.20', '3C:22:FB:0A:0B:0C'], ['192.168.1.30', '00:11:22:33:44:55'],
    ]);
  });
  it('summarises round trips', () => {
    expect(rttStats([10, null, 14, 12])).toEqual({ sent: 4, received: 3, lossPct: 25, min: 10, avg: 12, max: 14, jitter: 3 });
    expect(rttStats([]).lossPct).toBe(0);
  });
  it('splits soundings', () => {
    expect(splitSounding(12.44)).toEqual({ whole: '12', frac: '4' });
    expect(splitSounding(0.96)).toEqual({ whole: '1', frac: '0' });
    expect(splitSounding(140.6)).toEqual({ whole: '141', frac: '' });
  });
});

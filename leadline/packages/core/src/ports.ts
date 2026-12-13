export const SERVICES: Record<number, string> = {
  7: 'echo', 20: 'FTP data', 21: 'FTP', 22: 'SSH', 23: 'Telnet', 25: 'SMTP', 53: 'DNS', 67: 'DHCP', 69: 'TFTP',
  80: 'HTTP', 88: 'Kerberos', 110: 'POP3', 111: 'rpcbind', 119: 'NNTP', 123: 'NTP', 135: 'MS RPC', 137: 'NetBIOS name',
  139: 'NetBIOS session', 143: 'IMAP', 161: 'SNMP', 179: 'BGP', 389: 'LDAP', 443: 'HTTPS', 445: 'SMB', 465: 'SMTPS',
  500: 'IKE', 514: 'syslog', 515: 'LPD printing', 548: 'AFP', 554: 'RTSP', 587: 'SMTP submission', 631: 'IPP printing',
  636: 'LDAPS', 853: 'DNS over TLS', 873: 'rsync', 993: 'IMAPS', 995: 'POP3S', 1080: 'SOCKS', 1194: 'OpenVPN',
  1433: 'SQL Server', 1521: 'Oracle', 1723: 'PPTP', 1883: 'MQTT', 1900: 'UPnP', 2049: 'NFS', 2375: 'Docker',
  2376: 'Docker TLS', 3000: 'dev server', 3306: 'MySQL', 3389: 'Remote Desktop', 3478: 'STUN', 5000: 'UPnP / dev server',
  5060: 'SIP', 5222: 'XMPP', 5353: 'mDNS', 5432: 'PostgreSQL', 5672: 'AMQP', 5900: 'VNC', 5985: 'WinRM', 6379: 'Redis',
  6443: 'Kubernetes API', 7000: 'AirPlay', 8000: 'HTTP alt', 8008: 'HTTP alt', 8080: 'HTTP proxy', 8443: 'HTTPS alt',
  8883: 'MQTT TLS', 8888: 'HTTP alt', 9000: 'HTTP alt', 9090: 'Prometheus', 9100: 'raw printing', 9200: 'Elasticsearch',
  11211: 'memcached', 27017: 'MongoDB', 32400: 'Plex', 49152: 'UPnP', 51820: 'WireGuard', 62078: 'iPhone sync',
};

/** TCP ports worth checking first on an unknown host. */
export const COMMON_PORTS: number[] = [
  21, 22, 23, 25, 53, 80, 88, 110, 111, 135, 139, 143, 179, 389, 443, 445, 465, 515, 548, 554, 587, 631, 636, 853, 873,
  993, 995, 1080, 1433, 1521, 1723, 1883, 2049, 2375, 2376, 3000, 3306, 3389, 5000, 5060, 5222, 5432, 5672, 5900, 5985,
  6379, 6443, 7000, 8000, 8008, 8080, 8443, 8883, 8888, 9000, 9090, 9100, 9200, 11211, 27017, 32400, 49152, 62078,
];

/** "common", "all", or a list such as "22, 80, 8000-8100". Throws RangeError with a readable message. */
export function parsePortSpec(spec: string): number[] {
  const s = spec.trim().toLowerCase();
  if (s === '' || s === 'common') return COMMON_PORTS;
  if (s === 'all') return Array.from({ length: 65535 }, (_, i) => i + 1);
  const out = new Set<number>();
  for (const part of s.split(/[\s,]+/).filter(Boolean)) {
    const m = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(part);
    if (!m) throw new RangeError(`"${part}" is not a port or a range. Use 443 or 8000-8100.`);
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : Number(m[2]);
    if (a < 1 || b > 65535 || a > b) throw new RangeError(`"${part}" is outside 1 to 65535.`);
    for (let p = a; p <= b; p++) out.add(p);
  }
  return [...out].sort((x, y) => x - y);
}

export function portSpecError(spec: string): string | undefined {
  try {
    parsePortSpec(spec);
    return undefined;
  } catch (e) {
    return (e as Error).message;
  }
}

export interface Instrument {
  id: string;
  path: string;
  name: string;
  /** One sentence that says what you get. Shown on the index and under the page title. */
  blurb: string;
}

export interface Group {
  name: string;
  about: string;
  items: Instrument[];
}

export const GROUPS: Group[] = [
  {
    name: 'This network',
    about: 'What is plugged in around you.',
    items: [
      { id: 'lanscan', path: '/sweep', name: 'LAN sweep', blurb: 'Lists every device that answers on your subnet, with its hardware address, maker and the name it gives itself.' },
      { id: 'discover', path: '/services', name: 'Service discovery', blurb: 'Listens for printers, speakers, TVs and anything else that announces itself over Bonjour or UPnP.' },
      { id: 'bluetooth', path: '/bluetooth', name: 'Bluetooth', blurb: 'Lists the Bluetooth devices around this machine and reads what a chosen one offers.' },
      { id: 'wol', path: '/wake', name: 'Wake on LAN', blurb: 'Sends the packet that switches a sleeping machine back on.' },
    ],
  },
  {
    name: 'Reach',
    about: 'Whether a host answers, and by what road.',
    items: [
      { id: 'ping', path: '/ping', name: 'Ping', blurb: 'Times round trips to a host and counts the ones that never come back.' },
      { id: 'trace', path: '/trace', name: 'Traceroute', blurb: 'Names each router between you and a host, shows where the delay piles up, and can plot the route on a map.' },
      { id: 'speed', path: '/speed', name: 'Speed test', blurb: 'Measures download, upload and delay between this machine and the nearest Cloudflare site.' },
      { id: 'ports', path: '/ports', name: 'Port scan', blurb: 'Knocks on TCP ports and sorts them into open, closed and filtered.' },
    ],
  },
  {
    name: 'Names',
    about: 'Who a name points to, and who owns it.',
    items: [
      { id: 'dns', path: '/dns', name: 'DNS lookup', blurb: 'Asks any DNS server for any record type, or for ten types at once.' },
      { id: 'resolvers', path: '/resolvers', name: 'Resolver race', blurb: 'Times your DNS server against four public ones on the same question.' },
      { id: 'whois', path: '/whois', name: 'Whois', blurb: 'Pulls the registration record for a domain, an IP address or an AS number.' },
    ],
  },
  {
    name: 'Inspect',
    about: 'What a server says when you talk to it.',
    items: [
      { id: 'cert', path: '/certificate', name: 'Certificate', blurb: 'Reads a server’s TLS certificate chain and counts the days until it expires.' },
      { id: 'http', path: '/http', name: 'HTTP inspector', blurb: 'Follows redirects, prints every response header and checks six security headers.' },
      { id: 'spider', path: '/spider', name: 'Site spider', blurb: 'Walks a site’s own links, reads its robots.txt and lists the outside sites it points to.' },
      { id: 'mail', path: '/mail', name: 'Mail check', blurb: 'Tests a domain’s MX, SPF and DMARC records and greets its mail server.' },
      { id: 'socket', path: '/socket', name: 'Socket terminal', blurb: 'Opens a raw TCP or TLS connection so you can type a protocol by hand.' },
    ],
  },
  {
    name: 'Sign in',
    about: 'Work on a machine you hold an account on.',
    items: [
      { id: 'ssh', path: '/ssh', name: 'SSH terminal', blurb: 'Opens a shell on a remote machine, with host key checking.' },
      { id: 'sftp', path: '/sftp', name: 'SFTP files', blurb: 'Browses a remote machine’s folders, and views, uploads, downloads, renames and deletes files.' },
    ],
  },
  {
    name: 'Reckon',
    about: 'Sums that need no network.',
    items: [
      { id: 'subnet', path: '/subnet', name: 'Subnet calculator', blurb: 'Turns an address and prefix into its network, broadcast, mask and host range.' },
      { id: 'vendor', path: '/vendor', name: 'MAC vendor', blurb: 'Names the maker behind a hardware address, from the IEEE registry.' },
    ],
  },
];

export const INSTRUMENTS: Instrument[] = GROUPS.flatMap((g) => g.items);
export const byId = (id: string): Instrument => INSTRUMENTS.find((i) => i.id === id)!;

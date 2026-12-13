import dns from 'node:dns';
import net from 'node:net';
import tls from 'node:tls';
import { randomUUID } from 'node:crypto';
import { isHostname } from '@leadline/core';
import { host, int, ms, printable, resolveHost, sleep, str, UserError, type Tool } from '../util';

export const cert: Tool = async (p, ctx) => {
  const name = host(p);
  const port = int(p, 'port', 443, 1, 65535);
  const { address } = await resolveHost(name);
  const sock = await new Promise<tls.TLSSocket>((resolve, reject) => {
    const s = tls.connect({ host: address, port, servername: net.isIP(name) ? undefined : name, rejectUnauthorized: false, timeout: 8000 }, () => resolve(s));
    s.on('timeout', () => s.destroy(new Error('timeout')));
    s.on('error', (e) => reject(new UserError(`No TLS handshake with ${name}:${port} (${(e as NodeJS.ErrnoException).code ?? e.message}). Check that the port speaks TLS.`)));
    ctx.signal.addEventListener('abort', () => s.destroy(), { once: true });
  });
  const cipher = sock.getCipher();
  ctx.meta({ address, protocol: sock.getProtocol(), cipher: cipher.name, trusted: sock.authorized, problem: sock.authorized ? '' : String(sock.authorizationError ?? '') });
  let c = sock.getPeerCertificate(true);
  const seen = new Set<string>();
  let leafDays = 0;
  for (let i = 0; c && c.fingerprint256 && !seen.has(c.fingerprint256); i++) {
    seen.add(c.fingerprint256);
    const days = Math.floor((Date.parse(c.valid_to) - Date.now()) / 864e5);
    if (i === 0) leafDays = days;
    const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v.join(', ') : (v ?? ''));
    ctx.row(i, {
      role: i === 0 ? 'Leaf' : c.issuerCertificate === c || c.subject?.CN === c.issuer?.CN ? 'Root' : 'Intermediate',
      subject: one(c.subject?.CN) || one(c.subject?.O),
      issuer: one(c.issuer?.CN) || one(c.issuer?.O),
      from: new Date(c.valid_from).toISOString().slice(0, 10),
      to: new Date(c.valid_to).toISOString().slice(0, 10),
      days,
      names: (c.subjectaltname ?? '').split(', ').filter((n) => n.startsWith('DNS:') || n.startsWith('IP Address:')).map((n) => n.replace(/^(DNS|IP Address):/, '')),
      key: c.bits ? `${(c as any).asn1Curve ? `EC ${(c as any).asn1Curve}` : 'RSA'} ${c.bits} bit` : '',
      serial: c.serialNumber,
      sha256: c.fingerprint256,
    });
    c = c.issuerCertificate;
  }
  sock.destroy();
  if (leafDays < 0) return `Certificate for ${name} expired ${-leafDays} days ago`;
  return `${name} certificate ${sock.authorized ? 'is trusted' : 'is not trusted'}, ${leafDays} days left`;
};

const AGENTS: Record<string, string> = {
  leadline: 'Leadline/0.1 (network diagnostics)',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  curl: 'curl/8.7.1',
};

const AUDIT: [string, string][] = [
  ['strict-transport-security', 'Tells browsers to use HTTPS only'],
  ['content-security-policy', 'Limits where scripts and frames may load from'],
  ['x-content-type-options', 'Stops browsers guessing file types'],
  ['x-frame-options', 'Stops other sites framing the page'],
  ['referrer-policy', 'Controls what the Referer header leaks'],
  ['permissions-policy', 'Switches off camera, microphone and similar features'],
];

function webUrl(raw: string): URL {
  const s = raw.trim();
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!/^https?:$/.test(u.protocol) || !u.hostname) throw new Error();
    return u;
  } catch {
    throw new UserError('Enter a web address, such as https://example.com.');
  }
}

export const http: Tool = async (p, ctx) => {
  let url = webUrl(str(p, 'url'));
  const method = str(p, 'method', 'GET') === 'HEAD' ? 'HEAD' : 'GET';
  const ua = AGENTS[str(p, 'agent', 'leadline')] ?? AGENTS.leadline!;
  let res: Response | null = null;
  let hops = 0;
  for (; hops < 8; hops++) {
    const t0 = process.hrtime.bigint();
    try {
      res = await fetch(url, { method, redirect: 'manual', headers: { 'user-agent': ua, accept: '*/*' }, signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(12000)]) });
    } catch (e) {
      const cause = ((e as Error).cause as NodeJS.ErrnoException | undefined)?.code ?? (e as Error).name;
      throw new UserError(`${url.host} did not answer (${cause}). Check the address, or try Ping and Port scan against it.`);
    }
    const headers = [...res.headers.entries()];
    ctx.row(hops, { step: hops + 1, status: res.status, statusText: res.statusText, url: url.href, ms: ms(t0), headers });
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      await res.body?.cancel();
      url = new URL(loc, url);
      continue;
    }
    break;
  }
  if (!res) throw new UserError('No response.');
  const type = res.headers.get('content-type') ?? '';
  let body = '';
  if (method === 'GET' && /text|json|xml|javascript/i.test(type)) body = (await res.text()).slice(0, 16000);
  else await res.body?.cancel();
  ctx.meta({
    body,
    type,
    audit: AUDIT.map(([header, why]) => ({ header, why, value: res!.headers.get(header) ?? '' })),
    secure: url.protocol === 'https:',
  });
  return `${res.status} ${res.statusText || ''} from ${url.host}${hops ? ` after ${hops} ${hops === 1 ? 'redirect' : 'redirects'}` : ''}`.replace(/\s+/g, ' ');
};

export const spider: Tool = async (p, ctx) => {
  const start = webUrl(str(p, 'url'));
  const max = int(p, 'max', 25, 1, 100);
  const ua = 'Leadline-spider/0.1';
  const get = (u: URL | string) => fetch(u, { headers: { 'user-agent': ua, accept: 'text/html,*/*;q=0.5' }, redirect: 'follow', signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(10000)]) });

  // Read robots.txt first and keep out of anything it disallows for all agents.
  const disallow: string[] = [];
  const sitemaps: string[] = [];
  try {
    const r = await get(new URL('/robots.txt', start));
    if (r.ok) {
      let applies = false;
      for (const line of (await r.text()).split('\n')) {
        const m = /^\s*([\w-]+)\s*:\s*(\S*)/.exec(line);
        if (!m) continue;
        const [k, v] = [m[1]!.toLowerCase(), m[2]!];
        if (k === 'user-agent') applies = v === '*';
        else if (k === 'disallow' && applies && v) disallow.push(v);
        else if (k === 'sitemap') sitemaps.push(v);
      }
    }
  } catch {
    /* no robots file */
  }
  ctx.meta({ disallow, sitemaps });
  const barred = (u: URL) => disallow.some((d) => u.pathname.startsWith(d.replace(/\*.*$/, '')));

  const queue: URL[] = [start];
  const seen = new Set<string>([start.href]);
  const external = new Set<string>();
  let fetched = 0;
  let skipped = 0;
  while (queue.length && fetched < max && !ctx.signal.aborted) {
    const u = queue.shift()!;
    if (barred(u)) {
      skipped++;
      ctx.row(u.href, { url: u.href, status: 'robots', links: 0, title: 'Skipped: robots.txt disallows it' });
      continue;
    }
    const t0 = process.hrtime.bigint();
    let status: number | string = 'error';
    let title = '';
    let links = 0;
    try {
      const res = await get(u);
      status = res.status;
      if ((res.headers.get('content-type') ?? '').includes('html')) {
        const html = (await res.text()).slice(0, 2_000_000);
        title = (/<title[^>]*>([^<]*)/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
        for (const m of html.matchAll(/<a\s[^>]*?href\s*=\s*(["'])(.*?)\1/gi)) {
          let next: URL;
          try {
            next = new URL(m[2]!.replace(/&amp;/g, '&'), res.url);
          } catch {
            continue;
          }
          if (!/^https?:$/.test(next.protocol)) continue;
          next.hash = '';
          links++;
          if (next.host !== start.host) external.add(next.origin);
          else if (!seen.has(next.href) && seen.size < max * 20) {
            seen.add(next.href);
            queue.push(next);
          }
        }
      } else await res.body?.cancel();
    } catch {
      /* recorded as an error row */
    }
    fetched++;
    ctx.row(u.href, { url: u.href, status, links, title, ms: ms(t0) });
    ctx.progress(fetched, Math.min(max, fetched + queue.length));
    await sleep(150);
  }
  ctx.meta({ external: [...external].sort().slice(0, 200), waiting: queue.length });
  return `${fetched} ${fetched === 1 ? 'page' : 'pages'} read on ${start.host}, ${external.size} outside sites linked${skipped ? `, ${skipped} skipped for robots.txt` : ''}`;
};

/** Minimal SMTP conversation: wait for a complete reply (a line with a space after the code). */
function smtpTalk(address: string, signal: AbortSignal): Promise<{ banner: string; ehlo: string[] }> {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host: address, port: 25 });
    let buf = '';
    let banner = '';
    signal.addEventListener('abort', () => sock.destroy(), { once: true });
    sock.setTimeout(8000, () => sock.destroy(new Error('timeout')));
    sock.on('error', reject);
    sock.on('data', (d) => {
      buf += d.toString('latin1');
      if (!/^\d{3} .*\r?\n$/m.test(buf) || !buf.endsWith('\n')) return;
      const lines = buf.trim().split(/\r?\n/);
      buf = '';
      if (!banner) {
        banner = printable(lines.join(' ')).slice(0, 200);
        sock.write('EHLO leadline.invalid\r\n');
      } else {
        sock.end('QUIT\r\n');
        resolve({ banner, ehlo: lines.map((l) => l.slice(4).trim()) });
      }
    });
    sock.on('close', () => reject(new Error('closed')));
  });
}

export const mail: Tool = async (p, ctx) => {
  const domain = host(p, 'domain');
  if (!isHostname(domain) || net.isIP(domain)) throw new UserError('Enter a mail domain, the part after the @, such as example.com.');
  const txt = (name: string) => dns.promises.resolveTxt(name).then((r) => r.map((c) => c.join('')), () => [] as string[]);
  let problems = 0;
  const put = (id: string, check: string, status: 'pass' | 'warn' | 'fail', detail: string) => {
    if (status !== 'pass') problems++;
    ctx.row(id, { check, status, detail });
  };

  const mx = (await dns.promises.resolveMx(domain).catch(() => [])).sort((a, b) => a.priority - b.priority);
  if (mx.length) put('mx', 'Mail servers (MX)', 'pass', mx.map((m) => `${m.priority} ${m.exchange}`).join(', '));
  else put('mx', 'Mail servers (MX)', 'fail', 'No MX records. Mail for this domain has nowhere to go.');

  const spf = (await txt(domain)).filter((t) => /^v=spf1\b/i.test(t));
  if (spf.length === 1) {
    const all = /([-~?+])all\b/i.exec(spf[0]!)?.[1];
    if (all === '-' || all === '~') put('spf', 'Sender policy (SPF)', 'pass', spf[0]!);
    else put('spf', 'Sender policy (SPF)', 'warn', `${spf[0]}. It ends without "-all" or "~all", so anyone may send as this domain.`);
  } else if (spf.length > 1) put('spf', 'Sender policy (SPF)', 'fail', `${spf.length} SPF records found. Receivers reject the lot. Merge them into one.`);
  else put('spf', 'Sender policy (SPF)', 'fail', 'No SPF record. Add a TXT record that starts with v=spf1.');

  const dmarc = (await txt(`_dmarc.${domain}`)).find((t) => /^v=DMARC1\b/i.test(t));
  if (!dmarc) put('dmarc', 'Forgery policy (DMARC)', 'fail', `No record at _dmarc.${domain}.`);
  else if (/\bp=none\b/i.test(dmarc)) put('dmarc', 'Forgery policy (DMARC)', 'warn', `${dmarc}. Policy "none" only reports forgeries. It does not stop them.`);
  else put('dmarc', 'Forgery policy (DMARC)', 'pass', dmarc);

  if (mx[0]) {
    try {
      const { address } = await resolveHost(mx[0].exchange);
      const { banner, ehlo } = await smtpTalk(address, ctx.signal);
      put('smtp', `Greeting from ${mx[0].exchange}`, 'pass', banner);
      if (ehlo.some((l) => /^STARTTLS$/i.test(l))) put('tls', 'Encryption (STARTTLS)', 'pass', 'Offered.');
      else put('tls', 'Encryption (STARTTLS)', 'warn', 'Not offered. Mail to this server travels unencrypted.');
    } catch {
      ctx.row('smtp', { check: `Greeting from ${mx[0].exchange}`, status: 'skip', detail: 'Port 25 could not be reached from this network. Many providers block it, so this says nothing about the server.' });
    }
  }
  return problems ? `${problems} ${problems === 1 ? 'problem' : 'problems'} in the mail setup of ${domain}` : `Mail setup of ${domain} passes every check`;
};

/** Open raw connections, keyed by session id, so the send endpoint can write to them. */
export const sessions = new Map<string, net.Socket>();

export const socket: Tool = async (p, ctx) => {
  const name = host(p);
  const port = int(p, 'port', 80, 1, 65535);
  const secure = p.tls === true;
  const { address } = await resolveHost(name);
  const id = randomUUID();
  let n = 0;
  let bytes = 0;
  await new Promise<void>((resolve, reject) => {
    const onUp = () => {
      sessions.set(id, sock);
      ctx.meta({ session: id, address, connected: true });
    };
    const sock: net.Socket = secure
      ? tls.connect({ host: address, port, servername: net.isIP(name) ? undefined : name, rejectUnauthorized: false }, onUp)
      : net.connect({ host: address, port }, onUp);
    sock.setTimeout(300_000, () => sock.destroy());
    ctx.signal.addEventListener('abort', () => sock.destroy(), { once: true });
    sock.on('data', (d) => {
      bytes += d.length;
      if (bytes < 1_000_000) ctx.row(`in-${n++}`, { dir: 'in', text: printable(d.toString('utf8')) });
    });
    sock.on('error', (e) => (sessions.has(id) ? undefined : reject(new UserError(`Could not connect to ${name}:${port} (${(e as NodeJS.ErrnoException).code ?? e.message}).`))));
    sock.on('close', () => {
      sessions.delete(id);
      ctx.meta({ connected: false });
      resolve();
    });
  });
  return `Session with ${name}:${port} closed after ${bytes} bytes received`;
};

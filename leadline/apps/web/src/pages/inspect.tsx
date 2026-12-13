import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, CheckField, Ledger, SelectField, Sounding, TextField } from '@leadline/ui';
import { domainError, hostError, portError, urlError, useHostField } from '../fields';
import { Facts, Onward, RunForm, RunStatus, State, ToolPage } from '../parts';
import { useRun } from '../useRun';

const usePortParam = (fallback: string) => useState(useSearchParams()[0].get('port') ?? fallback);

export function Certificate() {
  const f = useHostField();
  const [port, setPort] = usePortParam('443');
  const run = useRun('cert');
  const m = run.meta;
  return (
    <ToolPage
      id="cert"
      notes={
        <>
          <p>The leaf is the server’s own certificate. Each one above it vouches for the one below, up to a root your system already trusts.</p>
          <p>Renew before the leaf has 14 days left. Most automated setups renew at 30.</p>
          <p>Port 443 is HTTPS. Try 993 for IMAP, 465 for mail submission or 853 for DNS over TLS.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => (f.commit(), run.start({ host: f.host, port: Number(port) }, f.clean))} verb="Read certificate" busy="Reading…">
        <TextField label="Host" value={f.host} onChange={f.setHost} placeholder="example.com" validate={hostError} inputMode="url" />
        <TextField label="Port" value={port} onChange={setPort} validate={portError} inputMode="numeric" />
      </RunForm>
      <RunStatus run={run} working={`Shaking hands with ${run.target}.`} />
      {m.protocol ? (
        <Facts
          items={[
            ['Trust', m.trusted ? <State kind="good">trusted by this machine</State> : <State kind="bad">not trusted: {String(m.problem).replace(/_/g, ' ').toLowerCase()}</State>],
            ['Protocol', m.protocol],
            ['Cipher', <span className="data">{m.cipher}</span>],
            ['Server address', <span className="data">{m.address}</span>],
          ]}
        />
      ) : null}
      {run.rows.map((c) => (
        <section key={c.id} className="block" aria-labelledby={`cert-${c.id}`}>
          <h2 id={`cert-${c.id}`}>{c.role}: {c.subject}</h2>
          <Facts
            items={[
              ['Issued by', c.issuer],
              ['Valid', `${c.from} to ${c.to}`],
              ['Time left', c.days < 0 ? <State kind="bad">expired {-c.days} days ago</State> : c.days < 14 ? <State kind="bad">{c.days} days</State> : `${c.days} days`],
              ['Covers', c.names.length ? <span className="data">{c.names.join(', ')}</span> : ''],
              ['Key', c.key],
              ['Serial', <span className="data">{c.serial}</span>],
              ['SHA-256', <span className="data">{c.sha256}</span>],
            ]}
          />
        </section>
      ))}
    </ToolPage>
  );
}

export function Http() {
  const f = useHostField();
  const [method, setMethod] = useState('GET');
  const [agent, setAgent] = useState('leadline');
  const run = useRun('http');
  const last = run.rows[run.rows.length - 1];
  const audit = (run.meta.audit ?? []) as { header: string; why: string; value: string }[];
  return (
    <ToolPage
      id="http"
      notes={
        <>
          <p>Redirects are followed by hand, one request at a time, so you see every stop on the way and how long each took.</p>
          <p>Some sites answer a phone differently from a desktop, or block anything that is not a browser. Change who you claim to be to compare.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => (f.commit(), run.start({ url: f.host, method, agent }, f.clean))} verb="Send request" busy="Requesting…">
        <TextField label="Web address" value={f.host} onChange={f.setHost} placeholder="https://example.com" validate={urlError} inputMode="url" type="url" />
        <SelectField label="Method" value={method} onChange={setMethod} options={[['GET', 'GET (with the page)'], ['HEAD', 'HEAD (headers only)']]} />
        <SelectField label="Claim to be" value={agent} onChange={setAgent} options={[['leadline', 'Leadline'], ['firefox', 'Firefox on Linux'], ['iphone', 'Safari on iPhone'], ['curl', 'curl']]} />
      </RunForm>
      <RunStatus run={run} working={`Requesting ${run.target}.`} />
      <Ledger
        caption={run.rows.length ? 'The road there' : undefined}
        rows={run.rows}
        rowKey={(r) => r.id}
        columns={[
          { head: 'Step', cell: (r) => r.step, num: true },
          { head: 'Status', cell: (r) => <State kind={r.status < 300 ? 'good' : r.status < 400 ? 'dull' : 'bad'}>{r.status} {r.statusText}</State> },
          { head: 'Address', cell: (r) => r.url, mono: true },
          { head: 'Took', cell: (r) => <Sounding value={r.ms} />, num: true },
        ]}
      />
      {audit.length ? (
        <Ledger
          caption="Security headers"
          rows={audit}
          rowKey={(r) => r.header}
          columns={[
            { head: 'Header', cell: (r) => r.header, mono: true },
            { head: 'Set', cell: (r) => (r.value ? <State kind="good">yes</State> : <State kind="bad">missing</State>) },
            { head: 'What it does', cell: (r) => r.why },
          ]}
        />
      ) : null}
      {last && run.status === 'done' ? (
        <Ledger
          caption={`All ${last.headers.length} headers of the final response`}
          rows={last.headers as [string, string][]}
          rowKey={(_, i) => i}
          columns={[
            { head: 'Header', cell: (r) => r[0], mono: true },
            { head: 'Value', cell: (r) => r[1], mono: true },
          ]}
        />
      ) : null}
      {run.meta.body ? (
        <section className="block" aria-labelledby="h-body">
          <h2 id="h-body">Start of the body</h2>
          <pre className="raw" tabIndex={0}>{run.meta.body}</pre>
        </section>
      ) : null}
    </ToolPage>
  );
}

export function Spider() {
  const f = useHostField();
  const [max, setMax] = useState('25');
  const run = useRun('spider');
  const m = run.meta as { disallow?: string[]; sitemaps?: string[]; external?: string[]; waiting?: number };
  return (
    <ToolPage
      id="spider"
      notes={
        <>
          <p>The spider reads robots.txt first and stays out of every path it disallows. Those paths are listed, not fetched.</p>
          <p>It stays on the site you name, waits between requests and stops at the page limit. Broken links show up as 404 in the status column.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => (f.commit(), run.start({ url: f.host, max: Number(max) }, f.clean))} verb="Crawl" busy="Crawling…">
        <TextField label="Start at" value={f.host} onChange={f.setHost} placeholder="https://example.com" validate={urlError} inputMode="url" type="url" />
        <SelectField label="Stop after" value={max} onChange={setMax} options={[['10', '10 pages'], ['25', '25 pages'], ['50', '50 pages'], ['100', '100 pages']]} />
      </RunForm>
      <RunStatus run={run} working={`Crawling ${run.target}.`} />
      {m.disallow ? (
        <Facts
          items={[
            ['robots.txt disallows', m.disallow.length ? <span className="data">{m.disallow.join('  ')}</span> : 'Nothing'],
            ['Sitemaps', m.sitemaps?.length ? <span className="data">{m.sitemaps.join('  ')}</span> : ''],
            ['Links not followed', m.waiting ? `${m.waiting} still queued at the page limit` : ''],
          ]}
        />
      ) : null}
      <Ledger
        caption={run.rows.length ? 'Pages' : undefined}
        rows={run.rows}
        rowKey={(r) => r.id}
        columns={[
          { head: 'Status', cell: (r) => <State kind={r.status === 200 ? 'good' : r.status === 'robots' ? 'dull' : 'bad'}>{r.status}</State> },
          { head: 'Address', cell: (r) => r.url, mono: true },
          { head: 'Title', cell: (r) => r.title },
          { head: 'Links', cell: (r) => r.links, num: true },
          { head: 'Took', cell: (r) => (r.ms ? <Sounding value={r.ms} /> : ''), num: true },
        ]}
      />
      {m.external?.length ? (
        <section className="block" aria-labelledby="h-ext">
          <h2 id="h-ext">{m.external.length} outside sites it links to</h2>
          <p className="data wrap">{m.external.map((e) => e.replace(/^https?:\/\//, '')).join(', ')}</p>
        </section>
      ) : null}
    </ToolPage>
  );
}

const VERDICT = { pass: ['good', 'pass'], warn: ['bad', 'weak'], fail: ['bad', 'fail'], skip: ['dull', 'not tested'] } as const;

export function Mail() {
  const f = useHostField();
  const run = useRun('mail');
  return (
    <ToolPage
      id="mail"
      notes={
        <>
          <p>MX says where mail goes. SPF says which servers may send it. DMARC says what receivers should do with forgeries. A domain needs all three to keep its mail out of spam folders.</p>
          <p>The greeting test connects to port 25 and leaves after hello. It sends no mail.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => (f.commit(), run.start({ domain: f.host }, f.clean))} verb="Check mail setup" busy="Checking…">
        <TextField label="Mail domain" value={f.host} onChange={f.setHost} placeholder="example.com" validate={domainError} inputMode="url" hint="The part after the @." />
      </RunForm>
      <RunStatus run={run} working={`Checking ${run.target}.`} />
      <Ledger
        rows={run.rows}
        rowKey={(r) => r.id}
        columns={[
          { head: 'Check', cell: (r) => r.check },
          { head: 'Verdict', cell: (r) => { const [kind, word] = VERDICT[r.status as keyof typeof VERDICT]; return <State kind={kind}>{word}</State>; } },
          { head: 'Detail', cell: (r) => r.detail, mono: true },
        ]}
      />
      {run.status === 'done' ? <p>Next: <Onward to={`/dns?host=${run.target}`}>see every DNS record</Onward> for this domain.</p> : null}
    </ToolPage>
  );
}

const PRESETS: [string, (host: string) => string][] = [
  ['HTTP request', (h) => `GET / HTTP/1.1\r\nHost: ${h}\r\nConnection: close\r\n\r\n`],
  ['SMTP hello', () => 'EHLO leadline.invalid\r\n'],
  ['POP3 or IMAP goodbye', () => 'QUIT\r\n'],
];

export function Socket() {
  const f = useHostField();
  const [port, setPort] = usePortParam('80');
  const [secure, setSecure] = useState(false);
  const [line, setLine] = useState('');
  const [sent, setSent] = useState<{ after: number; text: string }[]>([]);
  const [sendError, setSendError] = useState('');
  const run = useRun('socket');
  const live = run.running && run.meta.connected === true;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView({ block: 'nearest' }), [run.rows.length, sent.length]);

  const send = async (text: string) => {
    setSendError('');
    const res = await fetch(`/api/socket/${run.meta.session}/send`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data: text }) }).catch(() => null);
    if (!res?.ok) return setSendError('That did not send. The connection has closed. Connect again.');
    setSent((s) => [...s, { after: run.rows.length, text }]);
    setLine('');
  };
  const transcript = run.rows.flatMap((r, i) => [...sent.filter((s) => s.after === i).map((s) => ({ dir: 'out', text: s.text })), r]).concat(sent.filter((s) => s.after >= run.rows.length).map((s) => ({ dir: 'out', text: s.text })) as never[]);

  return (
    <ToolPage
      id="socket"
      notes={
        <>
          <p>This is a bare connection. Nothing is sent until you send it, and replies appear exactly as the server wrote them.</p>
          <p>Mail, FTP and SSH servers speak first. Web servers wait for you. Each line you send ends with a carriage return and line feed, as most text protocols expect.</p>
          <p>Connections close after five quiet minutes.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => (f.commit(), setSent([]), run.start({ host: f.host, port: Number(port), tls: secure }, `${f.clean}:${port}`))} verb="Connect" busy="Connected" >
        <TextField label="Host" value={f.host} onChange={f.setHost} placeholder="example.com" validate={hostError} inputMode="url" />
        <TextField label="Port" value={port} onChange={setPort} validate={portError} inputMode="numeric" />
        <CheckField label="Wrap in TLS" checked={secure} onChange={setSecure} />
      </RunForm>
      <RunStatus run={run} working={live ? `Connected to ${run.target}. Stop to hang up.` : `Connecting to ${run.target}.`} />
      {transcript.length || live ? (
        <div className="raw transcript" tabIndex={0} role="log" aria-label="Conversation with the server">
          {transcript.map((t, i) => <span key={i} className={t.dir === 'out' ? 'said' : undefined}>{t.dir === 'out' ? t.text.replace(/^/gm, '> ').replace(/> $/, '') : t.text}</span>)}
          {!transcript.length ? <span className="waiting">Connected. The server has said nothing yet.</span> : null}
          <div ref={end} />
        </div>
      ) : null}
      {live ? (
        <form className="run-form" onSubmit={(e) => (e.preventDefault(), void send(`${line}\r\n`))}>
          <div className="fields">
            <TextField label="Line to send" value={line} onChange={setLine} placeholder="HELP" />
          </div>
          <div className="actions">
            <Button type="submit">Send line</Button>
            {PRESETS.map(([name, make]) => <Button key={name} onClick={() => void send(make(f.clean))}>{name}</Button>)}
          </div>
          {sendError ? <p className="status-line problem" role="alert">{sendError}</p> : null}
        </form>
      ) : null}
      {run.status === 'done' ? <p>The server hung up. <Onward to={`/ports?host=${f.clean}`}>Scan its ports</Onward> to see what else it offers.</p> : null}
    </ToolPage>
  );
}

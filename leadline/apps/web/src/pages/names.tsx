import { useState } from 'react';
import { Ledger, SelectField, Sounding, TextField } from '@leadline/ui';
import { domainError, hostError, optionalIp, useHostField } from '../fields';
import { Facts, Onward, RunForm, RunStatus, State, ToolPage } from '../parts';
import { useRun } from '../useRun';

const TYPES = ['ALL', 'A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SOA', 'SRV', 'CAA', 'NAPTR'];
const ORDER = Object.fromEntries(TYPES.map((t, i) => [t, i]));

export function Dns() {
  const f = useHostField();
  const [type, setType] = useState('ALL');
  const [server, setServer] = useState('');
  const run = useRun('dns');
  const rows = [...run.rows].sort((a, b) => (ORDER[a.type] ?? 99) - (ORDER[b.type] ?? 99));
  return (
    <ToolPage
      id="dns"
      notes={
        <>
          <p>Enter an IP address instead of a name to get its reverse (PTR) record.</p>
          <p>TTL is how many seconds other servers may cache the answer. A low TTL right after a change means the change is still spreading.</p>
          <p>Name a server, such as 1.1.1.1, to see what the outside world gets when your own resolver disagrees.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => (f.commit(), run.start({ name: f.host, type, server }, f.clean))} verb="Look up" busy="Asking…">
        <TextField label="Name or IP address" value={f.host} onChange={f.setHost} placeholder="example.com" validate={hostError} inputMode="url" />
        <SelectField label="Record type" value={type} onChange={setType} options={TYPES.map((t): [string, string] => [t, t === 'ALL' ? 'All ten types' : t])} />
        <TextField label="DNS server" value={server} onChange={setServer} placeholder="1.1.1.1" inputMode="decimal" validate={optionalIp} hint="Leave empty to ask the server this machine uses." />
      </RunForm>
      <RunStatus run={run} working={`Asking ${run.meta.server ?? 'the DNS server'} about ${run.target}.`} />
      <Ledger
        caption={rows.length ? `Answers from ${run.meta.server}` : undefined}
        rows={rows}
        rowKey={(r) => r.id}
        columns={[
          { head: 'Type', cell: (r) => r.type, mono: true },
          { head: 'Value', cell: (r) => r.value, mono: true },
          { head: 'TTL', cell: (r) => (r.ttl === undefined ? '' : `${r.ttl} s`), num: true },
          { head: 'Answer in', cell: (r) => <Sounding value={r.ms} />, num: true },
        ]}
      />
      {run.status === 'done' && rows.length ? <p>Next: <Onward to={`/whois?host=${run.target}`}>see who registered it</Onward> or <Onward to={`/resolvers?host=${run.target}`}>race the resolvers</Onward>.</p> : null}
    </ToolPage>
  );
}

export function Resolvers() {
  const f = useHostField();
  const [server, setServer] = useState('');
  const run = useRun('resolvers');
  const rows = [...run.rows].sort((a, b) => (a.ms ?? 1e9) - (b.ms ?? 1e9));
  return (
    <ToolPage
      id="resolvers"
      notes={
        <>
          <p>Each server gets the same question three times. The table shows the middle result, which evens out one unlucky packet.</p>
          <p>A server that already has the answer cached wins easily. Race a name you have not visited today for a fairer test.</p>
          <p>If the answers differ between servers, a CDN is steering by location or a filter is rewriting the reply.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => (f.commit(), run.start({ name: f.host, server }, f.clean))} verb="Race" busy="Racing…">
        <TextField label="Name to look up" value={f.host} onChange={f.setHost} placeholder="example.com" validate={domainError} inputMode="url" />
        <TextField label="Add a server" value={server} onChange={setServer} placeholder="94.140.14.14" inputMode="decimal" validate={optionalIp} hint="Optional. It joins the five already in the race." />
      </RunForm>
      <RunStatus run={run} working={`Asking every server for ${run.target}.`} />
      <Ledger
        rows={rows}
        rowKey={(r) => r.id}
        columns={[
          { head: 'Place', cell: (r) => (r.ms === null ? '' : rows.indexOf(r) + 1), num: true },
          { head: 'Server', cell: (r) => r.server, mono: true },
          { head: 'Run by', cell: (r) => r.label },
          { head: 'It answered', cell: (r) => (r.ms === null ? <State kind="bad">no answer ({r.error})</State> : r.answer), mono: true },
          { head: 'Middle of three', cell: (r) => (r.ms === null ? '' : <Sounding value={r.ms} />), num: true },
        ]}
      />
    </ToolPage>
  );
}

export function Whois() {
  const f = useHostField();
  const run = useRun('whois');
  const rdap = run.rows.find((r) => r.id === 'rdap');
  const classic = run.rows.find((r) => r.id === 'whois');
  return (
    <ToolPage
      id="whois"
      notes={
        <>
          <p>Two sources are asked at once. RDAP is the structured replacement for whois and gives the tidy summary. Classic whois, on TCP port 43, gives the registry’s full text.</p>
          <p>Owner names are often hidden behind a privacy service. The registrar, dates and name servers are always public.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => (f.commit(), run.start({ query: f.host }, f.host.trim()))} verb="Look up" busy="Asking…">
        <TextField
          label="Domain, IP address or AS number"
          value={f.host}
          onChange={f.setHost}
          placeholder="example.com"
          inputMode="url"
          validate={(v) => (/^as\d+$/i.test(v.trim()) ? undefined : hostError(v))}
        />
      </RunForm>
      <RunStatus run={run} working={`Asking the registries about ${run.target}.`} />
      {rdap ? (
        <section className="block" aria-labelledby="h-rdap">
          <h2 id="h-rdap">Summary from {rdap.server}</h2>
          <Facts items={(rdap.fields as [string, string][]).map(([k, v], i): [string, string] => [`${k}${(rdap.fields as [string, string][]).findIndex(([x]) => x === k) === i ? '' : ` (${i})`}`, v])} />
        </section>
      ) : null}
      {classic ? (
        <section className="block" aria-labelledby="h-whois">
          <h2 id="h-whois">Full record from {classic.server}</h2>
          <pre className="raw" tabIndex={0}>{classic.text}</pre>
        </section>
      ) : null}
    </ToolPage>
  );
}

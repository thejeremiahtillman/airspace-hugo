import { lazy, Suspense, useState } from 'react';
import { portSpecError } from '@leadline/core';
import { CheckField, Ledger, SelectField, Sounding, TextField } from '@leadline/ui';

import { hostError, useHostField } from '../fields';
import { Facts, Onward, RunForm, RunStatus, State, ToolPage } from '../parts';
import { Profile } from '../Profile';
import { useRun } from '../useRun';

// The coastline data is 55 KB, so the map loads only when a route has been located.
const RouteMap = lazy(() => import('../RouteMap').then((m) => ({ default: m.RouteMap })));

export function Ping() {
  const f = useHostField();
  const [count, setCount] = useState('10');
  const run = useRun('ping');
  const s = run.meta.stats as { received: number; sent: number; lossPct: number; min: number; avg: number; max: number; jitter: number } | undefined;
  return (
    <ToolPage
      id="ping"
      notes={
        <>
          <p>The chart reads like a depth survey: each line is one echo, and a slower reply hangs lower. A broken line ending in a cross is an echo that never came back.</p>
          <p>Jitter is the average change between one reply and the next. Calls and games suffer once it passes 30 ms.</p>
          <p>Some hosts drop echoes on purpose. No reply does not always mean the host is down. Try a port scan.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => (f.commit(), run.start({ host: f.host, count: Number(count) }, f.clean))} verb="Ping" busy="Pinging…">
        <TextField label="Host" value={f.host} onChange={f.setHost} placeholder="example.com" validate={hostError} inputMode="url" />
        <SelectField label="Echoes" value={count} onChange={setCount} options={['5', '10', '20', '50']} />
      </RunForm>
      <RunStatus run={run} working={`Pinging ${run.target}${run.meta.address && run.meta.address !== run.target ? ` at ${run.meta.address}` : ''}.`} />
      <Profile
        points={run.rows.map((r) => ({ label: String(r.seq), value: r.lost ? null : r.rtt }))}
        caption={`Round trip to ${run.target} in milliseconds, echo by echo. Deeper is slower.`}
      />
      {s && s.received ? (
        <Facts
          items={[
            ['Fastest', <Sounding value={s.min} />],
            ['Average', <Sounding value={s.avg} />],
            ['Slowest', <Sounding value={s.max} />],
            ['Jitter', <Sounding value={s.jitter} />],
            ['Lost', `${s.sent - s.received} of ${s.sent}`],
            ['Measured by', run.meta.method],
          ]}
        />
      ) : null}
      <Ledger
        rows={run.rows}
        rowKey={(r) => r.id}
        columns={[
          { head: 'Echo', cell: (r) => r.seq, num: true },
          { head: 'Answered by', cell: (r) => (r.lost ? <State kind="bad">no reply</State> : (r.from ?? run.meta.address)), mono: true },
          { head: 'Hops left (TTL)', cell: (r) => r.ttl ?? '', num: true },
          { head: 'Round trip', cell: (r) => (r.lost ? '' : <Sounding value={r.rtt} />), num: true },
        ]}
      />
      {run.status === 'done' ? <p>Next: <Onward to={`/trace?host=${run.target}`}>trace the route</Onward> or <Onward to={`/ports?host=${run.target}`}>scan its ports</Onward>.</p> : null}
    </ToolPage>
  );
}

export function Trace() {
  const f = useHostField();
  const [maxHops, setMaxHops] = useState('30');
  const [locate, setLocate] = useState(false);
  const run = useRun('trace');
  const rows = [...run.rows].sort((a, b) => a.hop - b.hop);
  return (
    <ToolPage
      id="trace"
      notes={
        <>
          <p>Each station on the chart is one router. A sudden drop that stays deep for every later hop marks the slow link. A single deep hop that recovers is a router that is slow to reply, not slow to forward.</p>
          <p>Routers that stay silent are drawn as broken lines. Traffic still passes through them.</p>
          <p>The map sends each public router address to ipwho.is to ask where it is. Addresses inside your own network are never sent. Positions are good to a city at best, and a router can sit far from where its owner is registered.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => (f.commit(), run.start({ host: f.host, maxHops: Number(maxHops), locate }, f.clean))} verb="Trace" busy="Tracing…">
        <TextField label="Host" value={f.host} onChange={f.setHost} placeholder="example.com" validate={hostError} inputMode="url" />
        <SelectField label="Give up after" value={maxHops} onChange={setMaxHops} options={[['15', '15 hops'], ['30', '30 hops'], ['64', '64 hops']]} />
        <CheckField label="Plot the route on a map" checked={locate} onChange={setLocate} />
      </RunForm>
      <RunStatus run={run} working={`Tracing the route to ${run.target}.`} />
      <Profile points={rows.map((r) => ({ label: String(r.hop), value: r.rtt }))} caption={`Delay at each hop on the way to ${run.target}, in milliseconds.`} />
      {rows.some((r) => typeof r.lat === 'number') ? (
        <Suspense fallback={null}>
        <RouteMap stops={rows.filter((r) => typeof r.lat === 'number').map((r) => ({ label: String(r.hop), lat: r.lat, lon: r.lon }))} caption={`Where the located routers on the way to ${run.target} sit.`} />
        </Suspense>
      ) : null}
      <Ledger
        rows={rows}
        rowKey={(r) => r.id}
        columns={[
          { head: 'Hop', cell: (r) => r.hop, num: true },
          { head: 'Router', cell: (r) => r.ip ?? <State kind="dull">silent</State>, mono: true },
          { head: 'Name', cell: (r) => r.name ?? '' },
          ...(locate ? [{ head: 'Place', cell: (r: (typeof rows)[number]) => [r.place, r.network].filter(Boolean).join(', ') }] : []),
          { head: 'Delay', cell: (r) => (r.rtt === null ? '' : <><Sounding value={r.rtt} />{r.approx ? <span className="aside"> rough</span> : null}</>), num: true },
          { head: 'Next', cell: (r) => (r.ip ? <Onward to={`/whois?host=${r.ip}`}>Whois</Onward> : '') },
        ]}
      />
    </ToolPage>
  );
}

const STATE = { open: 'good', closed: 'dull', filtered: 'bad' } as const;

export function Ports() {
  const f = useHostField();
  const [preset, setPreset] = useState('common');
  const [custom, setCustom] = useState('22, 80, 443, 8000-8100');
  const run = useRun('ports');
  const rows = [...run.rows].sort((a, b) => a.port - b.port);
  const t = run.meta.tally as { open: number; closed: number; filtered: number } | undefined;
  const spec = preset === 'custom' ? custom : preset;
  return (
    <ToolPage
      id="ports"
      notes={
        <>
          <p><strong>Open</strong> means a program accepted the connection. <strong>Closed</strong> means the host refused it, so the host is up but nothing listens there. <strong>Filtered</strong> means no answer at all, usually a firewall.</p>
          <p>Scan machines you run or have permission to test. A full scan of 65,535 ports can take several minutes against a firewalled host.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => (f.commit(), run.start({ host: f.host, ports: spec }, f.clean))} verb="Scan" busy="Scanning…">
        <TextField label="Host" value={f.host} onChange={f.setHost} placeholder="192.168.1.1" validate={hostError} inputMode="url" />
        <SelectField label="Ports" value={preset} onChange={setPreset} options={[['common', '63 common ports'], ['all', 'All 65,535'], ['custom', 'My own list']]} />
        {preset === 'custom' ? <TextField label="Port list" value={custom} onChange={setCustom} validate={portSpecError} hint="Single ports and ranges, separated by commas." /> : null}
      </RunForm>
      <RunStatus run={run} working={`Scanning ${run.target}.`} />
      {t ? <Facts items={[['Open', String(t.open)], ['Closed', String(t.closed)], ['Filtered', String(t.filtered)]]} /> : null}
      <Ledger
        rows={rows}
        rowKey={(r) => r.id}
        empty={run.status === 'done' ? (t && t.closed ? 'No open ports. The host answered, and refused every one.' : 'No open ports, and nothing refused either. The host is down or a firewall drops everything.') : undefined}
        columns={[
          { head: 'Port', cell: (r) => r.port, num: true },
          { head: 'State', cell: (r) => <State kind={STATE[r.state as keyof typeof STATE]}>{r.state}</State> },
          { head: 'Usually', cell: (r) => r.service },
          { head: 'It said', cell: (r) => r.banner, mono: true },
          { head: 'Answer in', cell: (r) => (r.state === 'filtered' ? '' : <Sounding value={r.ms} />), num: true },
          {
            head: 'Next',
            cell: (r) =>
              r.state !== 'open' ? '' : [443, 8443, 993, 995, 465, 636, 853].includes(r.port) ? (
                <Onward to={`/certificate?host=${run.target}&port=${r.port}`}>Certificate</Onward>
              ) : (
                <Onward to={`/socket?host=${run.target}&port=${r.port}`}>Talk to it</Onward>
              ),
          },
        ]}
      />
    </ToolPage>
  );
}

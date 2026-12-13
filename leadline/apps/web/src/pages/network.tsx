import { useState } from 'react';
import { parseCidr } from '@leadline/core';
import { Ledger, SelectField, Sounding, TextField } from '@leadline/ui';
import { ipOrder, macError } from '../fields';
import { Onward, RunForm, RunStatus, State, ToolPage } from '../parts';
import { useRun } from '../useRun';

export function LanSweep() {
  const [cidr, setCidr] = useState('');
  const run = useRun('lanscan');
  const rows = [...run.rows].sort((a, b) => ipOrder(a.ip, b.ip));
  return (
    <ToolPage
      id="lanscan"
      notes={
        <>
          <p>The sweep sends one echo to each address, then reads the system’s ARP table for hardware addresses. A device that ignores echoes but shows up in ARP is listed as silent.</p>
          <p>Each device that answers is also asked for its own name over NetBIOS (Windows, NAS boxes, printers) and SNMP (switches, access points).</p>
          <p>Phones often report a private, randomised hardware address. That is by design and has no maker.</p>
          <p>Ranges are capped at 1,022 addresses (a /22).</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => run.start({ cidr }, cidr || 'this subnet')} verb="Sweep" busy="Sweeping…">
        <TextField
          label="Range"
          value={cidr}
          onChange={setCidr}
          placeholder="192.168.1.0/24"
          inputMode="decimal"
          hint="Leave empty to sweep the subnet this machine is on."
          validate={(v) => (!v.trim() || parseCidr(v) ? undefined : 'Write a range as an address and prefix, such as 192.168.1.0/24.')}
        />
      </RunForm>
      <RunStatus run={run} working={`Sweeping ${run.meta.range ?? 'the subnet'}.`} />
      <Ledger
        caption={rows.length ? `${rows.length} ${rows.length === 1 ? 'device' : 'devices'} on ${run.meta.range}` : undefined}
        rows={rows}
        rowKey={(r) => r.id}
        empty={run.status === 'done' ? 'Nothing answered on that range. Check that you are on the network you meant to sweep.' : undefined}
        columns={[
          { head: 'Address', cell: (r) => <>{r.ip}{r.self ? <span className="aside"> this machine</span> : r.gateway ? <span className="aside"> gateway</span> : null}</>, mono: true },
          { head: 'Name', cell: (r) => r.name ?? r.netbios ?? r.snmp ?? '' },
          { head: 'Says it is', cell: (r) => [r.netbios && `${r.netbios} (NetBIOS)`, r.snmp && `${r.snmp} (SNMP)`].filter(Boolean).join(', ') },
          { head: 'Hardware address', cell: (r) => r.mac ?? '', mono: true },
          { head: 'Maker', cell: (r) => r.vendor ?? '' },
          { head: 'Round trip', cell: (r) => (r.answered ? <Sounding value={r.rtt} /> : <State kind="dull">silent</State>), num: true },
          { head: 'Next', cell: (r) => <><Onward to={`/ping?host=${r.ip}`}>Ping</Onward> <Onward to={`/ports?host=${r.ip}`}>Ports</Onward></> },
        ]}
      />
    </ToolPage>
  );
}

export function Discover() {
  const [seconds, setSeconds] = useState('5');
  const run = useRun('discover');
  const rows = [...run.rows].sort((a, b) => String(a.address).localeCompare(String(b.address), undefined, { numeric: true }) || String(a.type).localeCompare(String(b.type)));
  return (
    <ToolPage
      id="discover"
      notes={
        <>
          <p>Bonjour (mDNS) is how Apple devices, printers and Chromecasts announce themselves. UPnP is how routers, TVs and consoles do.</p>
          <p>Both use multicast, which stays inside your own network segment. Guest Wi-Fi often blocks it.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => run.start({ seconds: Number(seconds) })} verb="Listen" busy="Listening…">
        <SelectField label="Listen for" value={seconds} onChange={setSeconds} options={[['5', '5 seconds'], ['10', '10 seconds'], ['20', '20 seconds']]} />
      </RunForm>
      <RunStatus run={run} working="Listening for announcements." />
      <Ledger
        rows={rows}
        rowKey={(r) => r.id}
        empty={run.status === 'done' ? 'Nothing announced itself. Devices on a guest network or another VLAN cannot be heard from here.' : undefined}
        columns={[
          { head: 'Address', cell: (r) => r.address, mono: true },
          { head: 'Name', cell: (r) => r.name },
          { head: 'Service', cell: (r) => r.type, mono: true },
          { head: 'Heard over', cell: (r) => r.via },
          { head: 'Where', cell: (r) => (r.location ? <a href={r.location} target="_blank" rel="noreferrer">{r.location}</a> : r.port ? `${r.host ?? ''} port ${r.port}` : ''), mono: true },
        ]}
      />
    </ToolPage>
  );
}

export function Wake() {
  const [mac, setMac] = useState('');
  const [broadcast, setBroadcast] = useState('');
  const run = useRun('wol');
  return (
    <ToolPage
      id="wol"
      notes={
        <>
          <p>The target must be wired or on Wi-Fi that supports wake, with Wake on LAN switched on in its firmware and operating system.</p>
          <p>The packet is a broadcast, so it only reaches machines on your own subnet. Find hardware addresses with the LAN sweep while the machine is awake.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => run.start({ mac, broadcast }, mac)} verb="Send wake packet" busy="Sending…" stoppable={false}>
        <TextField label="Hardware address of the sleeping machine" value={mac} onChange={setMac} placeholder="3C:22:FB:12:34:56" validate={macError} />
        <TextField
          label="Broadcast address"
          value={broadcast}
          onChange={setBroadcast}
          placeholder="192.168.1.255"
          inputMode="decimal"
          hint="Leave empty to use this subnet’s broadcast address."
          validate={(v) => (!v.trim() || parseCidr(v)?.prefix === 32 ? undefined : 'Use an IPv4 address, such as 192.168.1.255.')}
        />
      </RunForm>
      <RunStatus run={run} working="Sending." />
      {run.status === 'done' ? <p>Give the machine half a minute, then <Onward to="/sweep">sweep the network</Onward> to see whether it came up.</p> : null}
    </ToolPage>
  );
}

import { useState } from 'react';
import { Button, Ledger, SelectField, Sounding } from '@leadline/ui';
import { Facts, RunForm, RunStatus, State, ToolPage } from '../parts';
import { useRun } from '../useRun';
import { AnimatedCounter } from '@/components/ui/animated-counter';

const Reading = ({ value, unit }: { value: number | null | undefined; unit: string }) =>
  value === null || value === undefined ? <Sounding value={null} /> : (
    <span className="snd"><AnimatedCounter value={value} decimals={1} duration={0.35} separator="" suffix={<span className="unit">{unit}</span>} /></span>
  );

export function Speed() {
  const [seconds, setSeconds] = useState('8');
  const run = useRun('speed');
  const m = run.meta;
  const phase = run.rows.length ? run.rows[run.rows.length - 1]!.phase : '';
  return (
    <ToolPage
      id="speed"
      notes={
        <>
          <p>The test moves real data to and from speed.cloudflare.com: four download streams, then three upload streams. On a fast line an 8 second run can use several hundred megabytes. Mind that on a metered connection.</p>
          <p>The result is the average after the first quarter of each phase, which skips the ramp-up.</p>
          <p>It measures this machine’s path. Wi-Fi, a VPN or a busy household all count against it. Test on a cable to judge the line itself.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => run.start({ seconds: Number(seconds) }, 'speed.cloudflare.com')} verb="Start test" busy="Testing…">
        <SelectField label="Length of each phase" value={seconds} onChange={setSeconds} options={[['5', '5 seconds'], ['8', '8 seconds'], ['15', '15 seconds']]} />
      </RunForm>
      <RunStatus run={run} working={phase === 'up' ? 'Measuring upload.' : phase === 'down' ? 'Measuring download.' : 'Measuring delay to the test site.'} />
      {m.latency !== undefined || m.down !== undefined ? (
        <dl className="big-three">
          <div><dt>Download</dt><dd><Reading value={m.down} unit="Mbps" /></dd></div>
          <div><dt>Upload</dt><dd><Reading value={m.up} unit="Mbps" /></dd></div>
          <div><dt>Delay</dt><dd><Reading value={m.latency} unit="ms" /></dd></div>
        </dl>
      ) : null}
      {m.site ? <Facts items={[['Test site', <span className="data">Cloudflare {m.site}</span>]]} /> : null}
    </ToolPage>
  );
}

/** Standard GATT services worth asking for. Web Bluetooth only reveals the ones named up front. */
const SERVICES: [string, string][] = [
  ['generic_access', 'Generic access'], ['device_information', 'Device information'], ['battery_service', 'Battery'], ['heart_rate', 'Heart rate'],
  ['human_interface_device', 'Keyboard or mouse (HID)'], ['current_time', 'Clock'], ['environmental_sensing', 'Environment sensor'],
  ['cycling_power', 'Cycling power'], ['running_speed_and_cadence', 'Running speed'], ['health_thermometer', 'Thermometer'], ['tx_power', 'Transmit power'],
];

interface Probe {
  name: string;
  services: string[];
  battery: number | null;
  maker: string;
  model: string;
}

async function probe(): Promise<Probe> {
  const bt = (navigator as any).bluetooth;
  const device = await bt.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES.map(([id]) => id) });
  const out: Probe = { name: device.name || 'Unnamed device', services: [], battery: null, maker: '', model: '' };
  const gatt = await device.gatt.connect();
  try {
    const text = async (svc: any, ch: string) => new TextDecoder().decode(await (await svc.getCharacteristic(ch)).readValue()).replace(/\0/g, '');
    for (const [id, label] of SERVICES) {
      const svc = await gatt.getPrimaryService(id).catch(() => null);
      if (!svc) continue;
      out.services.push(label);
      if (id === 'battery_service') out.battery = (await (await svc.getCharacteristic('battery_level')).readValue().catch(() => null))?.getUint8(0) ?? null;
      if (id === 'device_information') {
        out.maker = await text(svc, 'manufacturer_name_string').catch(() => '');
        out.model = await text(svc, 'model_number_string').catch(() => '');
      }
    }
  } finally {
    gatt.disconnect();
  }
  return out;
}

export function Bluetooth() {
  const [seconds, setSeconds] = useState('8');
  const run = useRun('bluetooth');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Probe | null>(null);
  const [problem, setProblem] = useState('');
  const supported = typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  const inspect = async () => {
    setBusy(true);
    setProblem('');
    try {
      setFound(await probe());
    } catch (e) {
      if ((e as Error).name !== 'NotFoundError') setProblem(`The device did not answer (${(e as Error).message}). Bring it closer, wake it, and try again.`);
    }
    setBusy(false);
  };
  return (
    <ToolPage
      id="bluetooth"
      notes={
        <>
          <p>There are two ways in. The scan asks the operating system: on Linux that is a live scan, on macOS and Windows it is the list of devices the system has already paired with.</p>
          <p>The inspector uses the browser instead. It opens the browser’s own device picker, connects to the one you choose and reads its standard services. It works in Chrome and Edge.</p>
          <p>Signal is in dBm. Around -50 is the same room, -90 is the edge of range.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => run.start({ seconds: Number(seconds) }, 'nearby')} verb="Scan" busy="Scanning…">
        <SelectField label="Scan for" value={seconds} onChange={setSeconds} options={[['5', '5 seconds'], ['8', '8 seconds'], ['20', '20 seconds']]} />
      </RunForm>
      <RunStatus run={run} working="Scanning for Bluetooth devices." />
      <Ledger
        caption={run.rows.length ? run.meta.method : undefined}
        rows={run.rows}
        rowKey={(r) => r.id}
        empty={run.status === 'done' ? 'No devices reported. Check that Bluetooth is switched on.' : undefined}
        columns={[
          { head: 'Name', cell: (r) => r.name || <span className="aside">unnamed</span> },
          { head: 'Address', cell: (r) => r.address, mono: true },
          { head: 'Maker', cell: (r) => r.maker },
          { head: 'Kind', cell: (r) => r.kind },
          { head: 'State', cell: (r) => <State kind={r.state === 'connected' ? 'good' : 'dull'}>{r.state}</State> },
          { head: 'Signal', cell: (r) => (r.signal === '' ? '' : `${r.signal} dBm`), num: true },
        ]}
      />
      <section className="block" aria-labelledby="h-inspect">
        <h2 id="h-inspect">Inspect a nearby device</h2>
        {supported ? (
          <div className="actions"><Button onClick={inspect} busy={busy} busyLabel="Waiting for your choice…">Choose a device</Button></div>
        ) : (
          <p>This browser has no Web Bluetooth, so it cannot open a device picker. Open Leadline in Chrome or Edge to use this part.</p>
        )}
        <div role="status" aria-live="polite">
          {problem ? <p className="status-line problem"><strong>That did not work.</strong> {problem}</p> : null}
          {found ? (
            <Facts
              items={[
                ['Name', found.name],
                ['Maker', found.maker],
                ['Model', found.model],
                ['Battery', found.battery === null ? '' : `${found.battery}%`],
                ['Services it offers', found.services.join(', ') || 'None of the standard ones'],
              ]}
            />
          ) : null}
        </div>
      </section>
    </ToolPage>
  );
}

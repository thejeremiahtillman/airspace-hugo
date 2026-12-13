import { useState } from 'react';
import { parseCidr, subnetInfo, ouiPrefix } from '@leadline/core';
import { TextField } from '@leadline/ui';
import { Facts, Onward, RunForm, RunStatus, ToolPage } from '../parts';
import { useRun } from '../useRun';

export function Subnet() {
  const [input, setInput] = useState('192.168.1.77/24');
  const cidr = parseCidr(input);
  const s = cidr ? subnetInfo(cidr) : null;
  const [net, hostBits] = s ? s.bits.split('|') : ['', ''];
  return (
    <ToolPage
      id="subnet"
      notes={
        <>
          <p>The answer updates as you type. Nothing leaves this page.</p>
          <p>In the bit pattern, the bold digits are the network part, shared by every address in the subnet. The rest number the hosts.</p>
          <p>A /31 has two addresses and both are usable, for links between two routers. A /32 is a single host.</p>
        </>
      }
    >
      <div className="run-form">
        <div className="fields">
          <TextField
            label="Address and prefix"
            value={input}
            onChange={setInput}
            placeholder="10.0.0.7/20"
            inputMode="decimal"
            hint="A prefix (/24) or a dotted mask (255.255.255.0) both work."
            validate={(v) => (parseCidr(v) ? undefined : 'Write an IPv4 address and a prefix, such as 10.0.0.7/20 or 10.0.0.7 255.255.240.0.')}
          />
        </div>
      </div>
      {s ? (
        <>
          <p className="verdict" role="status">
            <span className="reading">{s.network}/{s.prefix}</span> holds {s.usable.toLocaleString('en')} usable {s.usable === 1 ? 'address' : 'addresses'}.
          </p>
          <Facts
            items={[
              ['Network', <span className="data">{s.network}</span>],
              ['First host', <span className="data">{s.first}</span>],
              ['Last host', <span className="data">{s.last}</span>],
              ['Broadcast', <span className="data">{s.broadcast}</span>],
              ['Mask', <span className="data">{s.mask}</span>],
              ['Wildcard', <span className="data">{s.wildcard}</span>],
              ['Total addresses', s.total.toLocaleString('en')],
              ['Kind', s.scope],
              ['Bits', <span className="data bits" aria-label={`${s.prefix} network bits, ${32 - s.prefix} host bits`}><strong>{net}</strong>{hostBits}</span>],
            ]}
          />
          {s.usable <= 1022 && s.scope === 'private' ? <p>Next: <Onward to="/sweep">sweep a range like this</Onward> for live devices.</p> : null}
        </>
      ) : null}
    </ToolPage>
  );
}

export function Vendor() {
  const [mac, setMac] = useState('');
  const run = useRun('vendor');
  const m = run.meta;
  return (
    <ToolPage
      id="vendor"
      notes={
        <>
          <p>The first three bytes of a hardware address are sold in blocks by the IEEE. They name the company that made the network chip, which is not always the brand on the box.</p>
          <p>The registry ships with the app and holds about 55,000 blocks. Lookups never leave this machine.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => run.start({ mac }, mac.trim())} verb="Find maker" busy="Looking…" stoppable={false}>
        <TextField
          label="Hardware address or its first three bytes"
          value={mac}
          onChange={setMac}
          placeholder="3C:22:FB"
          validate={(v) => (ouiPrefix(v) ? undefined : 'Enter at least three pairs of hex digits, such as 3C:22:FB.')}
        />
      </RunForm>
      <RunStatus run={run} working="Looking it up." />
      {m.prefix ? (
        <Facts
          items={[
            ['Block', <span className="data">{m.prefix}</span>],
            ['Maker', m.vendor ?? 'Not in the registry'],
            ['Registered address', m.address],
            ['Note', m.randomized ? 'This is a locally administered address. The device made it up (phones do this for privacy), so it has no maker.' : ''],
          ]}
        />
      ) : null}
    </ToolPage>
  );
}

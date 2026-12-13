import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Button, Ledger } from '@leadline/ui';
import { GROUPS, INSTRUMENTS } from '../catalogue';
import { Facts } from '../parts';
import { useRun } from '../useRun';

export function Home() {
  const info = useRun('netinfo', { log: false });
  const m = info.meta;
  useEffect(() => {
    document.title = 'Leadline: network instruments';
    void info.start({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const p = m.primary as { name: string; address: string; cidr: string } | null | undefined;
  return (
    <article className="page home">
      <header className="page-head">
        <h1 className="position">
          {p ? (
            <>
              This machine is <span className="reading">{p.address}</span> on {p.name}
              {m.gateway ? <>, behind <span className="reading">{m.gateway}</span></> : null}.
            </>
          ) : info.running ? (
            'Taking a fix on this machine…'
          ) : (
            `${INSTRUMENTS.length} network instruments, run from your own machine.`
          )}
        </h1>
        <p className="lede">
          Aim any of {INSTRUMENTS.length} instruments at a host. The target follows you from one to the next, and every run is written to the log.
        </p>
        {p ? <Link className="btn" data-variant="primary" to="/sweep">Sweep {p.cidr.replace(/\.\d+\//, '.0/')}</Link> : null}
      </header>

      <div className="page-body">
        {p ? (
          <section className="block" aria-labelledby="h-here">
            <h2 id="h-here">Where you are</h2>
            <Facts
              items={[
                ['Host name', <span className="data">{m.hostname}</span>],
                ['System', m.platform],
                ['Gateway', m.gateway ? <span className="data">{m.gateway}</span> : 'None found'],
                ['DNS servers', <span className="data">{(m.dns as string[]).join(', ') || 'None set'}</span>],
                ['Public address', m.external ? (
                  <span className="data">{[m.external.v4, m.external.v6].filter(Boolean).join(', ') || 'No answer from the outside server'}</span>
                ) : (
                  <Button onClick={() => info.start({ external: true })} busy={info.running} busyLabel="Asking…">Ask api.ipify.org</Button>
                )],
              ]}
            />
            <Ledger
              caption="Interfaces"
              rows={m.interfaces as { name: string; mac: string; v4: { cidr: string }[]; v6: string[] }[]}
              rowKey={(r) => r.name}
              columns={[
                { head: 'Name', cell: (r) => r.name, mono: true },
                { head: 'IPv4', cell: (r) => r.v4.map((a) => a.cidr).join(', ') || 'None', mono: true },
                { head: 'IPv6', cell: (r) => r.v6.join(', ') || 'None', mono: true },
                { head: 'Hardware address', cell: (r) => r.mac, mono: true },
              ]}
            />
          </section>
        ) : null}

        {GROUPS.map((g) => (
          <section key={g.name} className="block legend" aria-labelledby={`g-${g.name}`}>
            <div className="legend-head">
              <h2 id={`g-${g.name}`}>{g.name}</h2>
              <p>{g.about}</p>
            </div>
            <ul>
              {g.items.map((i) => (
                <li key={i.id}>
                  <Link to={i.path}>{i.name}</Link>
                  <p>{i.blurb}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="credits">The password field and the rolling speed-test digits are adapted from <a href="https://rareui.com" target="_blank" rel="noreferrer">Rare UI</a>.</p>
      </div>
    </article>
  );
}

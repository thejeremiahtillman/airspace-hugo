import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button, Ledger } from '@leadline/ui';
import { INSTRUMENTS } from '../catalogue';
import { clearLog, useLog } from '../store';
import { State } from '../parts';

const when = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function Log() {
  const entries = useLog();
  const [sure, setSure] = useState(false);
  useEffect(() => {
    document.title = 'Log | Leadline';
  }, []);
  return (
    <article className="page">
      <header className="page-head">
        <h1>Log</h1>
        <p className="lede">Every finished run, newest first. It is kept in this browser only, up to 200 entries.</p>
      </header>
      <div className="page-body">
        <Ledger
          rows={entries}
          rowKey={(e) => e.at}
          empty={<>Nothing logged yet. <Link to="/ping">Ping a host</Link> and the result will be written here.</>}
          columns={[
            { head: 'When', cell: (e) => when.format(e.at), mono: true },
            {
              head: 'Instrument',
              cell: (e) => {
                const tool = INSTRUMENTS.find((i) => i.id === e.tool);
                return tool ? <Link to={e.target ? `${tool.path}?host=${encodeURIComponent(e.target)}` : tool.path}>{tool.name}</Link> : e.tool;
              },
            },
            { head: 'Target', cell: (e) => e.target || 'This network', mono: true },
            { head: 'Result', cell: (e) => (e.ok ? e.summary : <State kind="bad">{e.summary}</State>) },
          ]}
        />
        {entries.length ? (
          <div className="actions">
            {sure ? (
              <>
                <Button onClick={() => (clearLog(), setSure(false))}>Yes, erase {entries.length} {entries.length === 1 ? 'entry' : 'entries'}</Button>
                <Button onClick={() => setSure(false)}>Keep them</Button>
              </>
            ) : (
              <Button onClick={() => setSure(true)}>Erase the log</Button>
            )}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function NotFound() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = 'Off the chart | Leadline';
  }, []);
  return (
    <article className="page lost">
      <header className="page-head">
        <h1>Off the chart.</h1>
        <p className="lede">
          No instrument lives at <span className="reading">{pathname}</span>. The address may be mistyped, or the page may have moved.
        </p>
        <Link className="btn" data-variant="primary" to="/">Back to all instruments</Link>
      </header>
      <svg className="lost-mark" viewBox="0 0 320 200" aria-hidden="true">
        <line x1="0" x2="320" y1="24" y2="24" />
        <line x1="160" x2="160" y1="24" y2="176" strokeDasharray="5 5" />
        <path d="M152 168l16 16m0 -16l-16 16" />
        <text x="176" y="182">no bottom found</text>
      </svg>
    </article>
  );
}

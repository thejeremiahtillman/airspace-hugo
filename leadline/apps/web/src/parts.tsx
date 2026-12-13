import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, FormTried } from '@leadline/ui';
import { byId } from './catalogue';
import type { Run } from './useRun';

/** Page frame for one instrument: the title names the place, notes sit in the margin. */
export function ToolPage({ id, notes, children }: { id: string; notes?: ReactNode; children: ReactNode }) {
  const tool = byId(id);
  useEffect(() => {
    document.title = `${tool.name} | Leadline`;
  }, [tool.name]);
  return (
    <article className="page">
      <header className="page-head">
        <h1>{tool.name}</h1>
        <p className="lede">{tool.blurb}</p>
      </header>
      <div className="page-body">{children}</div>
      {notes ? <aside className="margin" aria-label="Notes on this instrument">{notes}</aside> : null}
    </article>
  );
}

interface FormProps {
  run: Run;
  onRun: () => void;
  /** The verb on the button, e.g. "Ping", and its form while working, e.g. "Pinging…". */
  verb: string;
  busy: string;
  children: ReactNode;
  stoppable?: boolean;
}

/** Fields, one primary action, and a way to stop. Blocks submit while any field is invalid. */
export function RunForm({ run, onRun, verb, busy, children, stoppable = true }: FormProps) {
  const [tried, setTried] = useState(false);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const bad = e.currentTarget.querySelector<HTMLElement>('[data-invalid="true"]');
    if (bad) {
      setTried(true);
      bad.focus();
      return;
    }
    onRun();
  };
  return (
    <form className="run-form" onSubmit={submit} noValidate>
      <FormTried.Provider value={tried}>
        <div className="fields">{children}</div>
      </FormTried.Provider>
      <div className="actions">
        <Button type="submit" variant="primary" busy={run.running} busyLabel={busy}>{verb}</Button>
        {stoppable && run.running ? <Button onClick={run.stop}>Stop</Button> : null}
      </div>
    </form>
  );
}

/** What is happening now, said once, where a screen reader will hear it. */
export function RunStatus({ run, working }: { run: Run; working: string }) {
  const p = run.progress;
  return (
    <div className="status" role="status" aria-live="polite">
      {run.status === 'running' ? (
        <p className="status-line">
          {working}
          {p ? <span className="data"> {p.done} of {p.total}</span> : null}
          {p ? <progress value={p.done} max={p.total} aria-label="Progress" /> : null}
        </p>
      ) : null}
      {run.status === 'done' ? <p className="status-line verdict">{run.summary}.</p> : null}
      {run.status === 'stopped' ? <p className="status-line">Stopped. The readings so far are below.</p> : null}
      {run.status === 'error' ? <p className="status-line problem"><strong>That did not work.</strong> {run.error}</p> : null}
      {run.notes.map((n) => <p key={n} className="status-note">{n}</p>)}
    </div>
  );
}

/** A link that carries on the investigation with another instrument. */
export function Onward({ to, children }: { to: string; children: ReactNode }) {
  return <Link className="onward" to={to}>{children}</Link>;
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  const shown = items.filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false);
  if (!shown.length) return null;
  return (
    <dl className="facts">
      {shown.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** States are words first. The mark in front is a shape, so colour never carries it alone. */
export function State({ kind, children }: { kind: 'good' | 'bad' | 'dull'; children: ReactNode }) {
  return <span className={`state state-${kind}`}>{children}</span>;
}

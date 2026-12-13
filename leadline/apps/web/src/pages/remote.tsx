import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { Button, CheckField, FormTried, Ledger, SelectField, TextField } from '@leadline/ui';
import { hostError, portError, useHostField } from '../fields';
import { Facts, RunForm, RunStatus, ToolPage } from '../parts';
import { useRun, type Run } from '../useRun';
import { PasswordInput } from '@/components/ui/password-input';

/** Label, hint and error around the Rare UI password input, matching the other fields. */
function SecretField({ label, value, onChange, hint, required }: { label: string; value: string; onChange: (v: string) => void; hint?: string; required?: string }) {
  const id = useId();
  const tried = useContext(FormTried);
  const [touched, setTouched] = useState(false);
  const problem = required && !value ? required : undefined;
  const show = (touched || tried) && problem;
  return (
    <div className="secret">
      <label htmlFor={id}>{label}</label>
      <PasswordInput id={id} value={value} onChange={onChange} autoComplete="off" onBlur={() => setTouched(true)} data-invalid={problem ? 'true' : undefined} aria-invalid={show ? true : undefined} aria-describedby={show || hint ? `${id}-d` : undefined} />
      {show ? <span className="error" id={`${id}-d`}>{problem}</span> : hint ? <span className="hint" id={`${id}-d`}>{hint}</span> : null}
    </div>
  );
}

/** Sign-in fields shared by the terminal and the file browser. Secrets stay in memory only. */
function useSignIn() {
  const f = useHostField();
  const [port, setPort] = useState('22');
  const [user, setUser] = useState('');
  const [auth, setAuth] = useState('password');
  const [password, setPassword] = useState('');
  const [key, setKey] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [accept, setAccept] = useState(false);
  const keyId = useId();
  const params = (run: Run) => ({
    host: f.host, port: Number(port), user,
    ...(auth === 'password' ? { password } : { key, passphrase }),
    ...(accept ? { acceptKey: /is now (SHA256:\S+)\./.exec(run.error)?.[1] } : {}),
  });
  const fields = (run: Run): ReactNode => (
    <>
      <TextField label="Host" value={f.host} onChange={f.setHost} placeholder="server.example.com" validate={hostError} inputMode="url" />
      <TextField label="Port" value={port} onChange={setPort} validate={portError} inputMode="numeric" />
      <TextField label="User name" value={user} onChange={setUser} placeholder="root" autoComplete="username" validate={(v) => (v.trim() ? undefined : 'Enter the user name to sign in as.')} />
      <SelectField label="Sign in with" value={auth} onChange={setAuth} options={[['password', 'A password'], ['key', 'A private key']]} />
      {auth === 'password' ? (
        <SecretField label="Password" value={password} onChange={setPassword} required="Enter the password." />
      ) : (
        <>
          <div className="field">
            <label htmlFor={keyId}>Private key</label>
            <textarea id={keyId} value={key} onChange={(e) => setKey(e.target.value)} spellCheck={false} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" aria-describedby={`${keyId}-h`} />
            <span className="hint" id={`${keyId}-h`}>Paste the contents of the key file, such as ~/.ssh/id_ed25519.</span>
          </div>
          <SecretField label="Key passphrase" value={passphrase} onChange={setPassphrase} hint="Leave empty if the key has none." />
        </>
      )}
      {/host key .* has changed/.test(run.error) || accept ? <CheckField label="Accept the new host key" checked={accept} onChange={setAccept} /> : null}
    </>
  );
  return { f, user, fields, params, label: `${user}@${f.clean}`, ready: auth === 'password' || key.trim() !== '' };
}

const SECRETS = (
  <p>Your password or key goes from this page to the agent on this machine and on to the server. Neither is written to disk or to the log.</p>
);

function HostKey({ run }: { run: Run }) {
  if (!run.meta.hostKey) return null;
  return (
    <Facts
      items={[
        ['Signed in as', <span className="data">{run.meta.user}@{run.meta.address}</span>],
        ['Host key', <span className="data">{run.meta.hostKey}</span>],
        ['Seen before', run.meta.firstVisit ? 'No. First visit, so the key is now remembered.' : 'Yes, and it matches.'],
      ]}
    />
  );
}

const post = (session: string, kind: 'send' | 'call', body: unknown) =>
  fetch(`/api/session/${session}/${kind}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export function Ssh() {
  const s = useSignIn();
  const box = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const session = useRef('');
  const run = useRun('ssh', { onRow: (d) => term.current?.write(d.text) });
  const live = run.running && run.meta.connected === true;
  session.current = live ? run.meta.session : '';

  useEffect(() => {
    if (!box.current) return;
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(n).trim();
    const t = new Terminal({
      fontFamily: v('--font-data'), fontSize: 14, cursorBlink: false, convertEol: false,
      theme: { background: v('--surface'), foreground: v('--text'), cursor: v('--accent'), cursorAccent: v('--surface'), selectionBackground: v('--line') },
    });
    const f = new FitAddon();
    t.loadAddon(f);
    t.open(box.current);
    f.fit();
    t.write('Not connected. Fill in the form above and open a shell.');
    t.onData((data) => session.current && void post(session.current, 'send', { data }));
    const watch = new ResizeObserver(() => {
      f.fit();
      if (session.current) void post(session.current, 'call', { op: 'resize', cols: t.cols, rows: t.rows });
    });
    watch.observe(box.current);
    term.current = t;
    fit.current = f;
    return () => {
      watch.disconnect();
      t.dispose();
    };
  }, []);

  useEffect(() => {
    if (live) term.current?.focus();
  }, [live]);

  const go = () => {
    if (!s.ready) return;
    s.f.commit();
    term.current?.reset();
    fit.current?.fit();
    void run.start({ ...s.params(run), cols: term.current?.cols, rows: term.current?.rows }, s.label);
  };
  return (
    <ToolPage
      id="ssh"
      notes={
        <>
          {SECRETS}
          <p>The first time you reach a server its host key is remembered in <code>~/.leadline/known_hosts.json</code>. If the key ever changes, the connection is refused until you accept the new one.</p>
          <p>Type <code>exit</code> or press Stop to hang up.</p>
        </>
      }
    >
      <RunForm run={run} onRun={go} verb="Open shell" busy="Connected">{s.fields(run)}</RunForm>
      <RunStatus run={run} working={live ? `Shell open on ${run.target}. Click the terminal to type.` : `Signing in to ${run.target}.`} />
      <HostKey run={run} />
      <div className="term" ref={box} aria-label="Terminal" />
    </ToolPage>
  );
}

interface Entry {
  name: string;
  kind: 'folder' | 'file' | 'link';
  size: number;
  mtime: number;
  perms: string;
}

const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);
const date = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const join = (dir: string, name: string) => `${dir.replace(/\/$/, '')}/${name}`;

export function Sftp() {
  const s = useSignIn();
  const run = useRun('sftp');
  const live = run.running && run.meta.connected === true;
  const id = run.meta.session as string | undefined;
  const [dir, setDir] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  const [view, setView] = useState<{ name: string; text: string; note: string } | null>(null);
  const [doomed, setDoomed] = useState('');
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const [folder, setFolder] = useState('');

  const call = async (body: Record<string, unknown>, doing: string): Promise<any | null> => {
    if (!id) return null;
    setBusy(doing);
    setProblem('');
    try {
      const res = await post(id, 'call', body);
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      return j;
    } catch (e) {
      setProblem((e as Error).message || 'The connection has closed. Connect again.');
      return null;
    } finally {
      setBusy('');
    }
  };
  const open = async (path: string) => {
    const j = await call({ op: 'list', path }, 'Reading the folder…');
    if (!j) return;
    setDir(j.path);
    setEntries(j.entries);
    setView(null);
    setDoomed('');
    setRenaming(null);
  };
  useEffect(() => {
    if (live && id) void open(run.meta.home ?? '.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, id]);

  const act = async (body: Record<string, unknown>, doing: string, done: string) => {
    if (await call(body, doing)) {
      setSaid(done);
      await open(dir);
    }
  };
  const read = async (e: Entry) => {
    const j = await call({ op: 'read', path: join(dir, e.name) }, 'Reading the file…');
    if (j) setView({ name: e.name, text: j.text, note: j.binary ? 'This is not a text file. Download it to open it.' : j.truncated ? `Showing the first 256 KB of ${size(j.size)}.` : '' });
  };
  const upload = async (file: File) => {
    if (!id) return;
    setBusy(`Uploading ${file.name}…`);
    setProblem('');
    const res = await fetch(`/api/session/${id}/file?path=${encodeURIComponent(join(dir, file.name))}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file }).catch(() => null);
    setBusy('');
    if (!res?.ok) return setProblem((await res?.json().catch(() => null))?.error ?? 'The upload did not finish. Check the connection and try again.');
    setSaid(`Uploaded ${file.name}.`);
    await open(dir);
  };
  const parts = dir.split('/').filter(Boolean);

  return (
    <ToolPage
      id="sftp"
      notes={
        <>
          {SECRETS}
          <p>Files open here as text, up to 256 KB. Anything larger or binary is offered as a download.</p>
          <p>Deleting is permanent. The server has no bin. A folder must be empty before it can be deleted.</p>
        </>
      }
    >
      <RunForm run={run} onRun={() => s.ready && (s.f.commit(), void run.start(s.params(run), s.label))} verb="Connect" busy="Connected">{s.fields(run)}</RunForm>
      <RunStatus run={run} working={live ? `Connected to ${run.target}. Stop to hang up.` : `Signing in to ${run.target}.`} />
      <HostKey run={run} />
      {live && dir ? (
        <section className="block" aria-label="Remote files">
          <nav className="crumbs" aria-label="Folder path">
            <button type="button" onClick={() => open('/')}>/</button>
            {parts.map((p, i) => (
              <span key={i}>
                <button type="button" onClick={() => open(`/${parts.slice(0, i + 1).join('/')}`)} aria-current={i === parts.length - 1 ? 'location' : undefined}>{p}</button>/
              </span>
            ))}
          </nav>
          <div role="status" aria-live="polite">
            {busy ? <p className="status-note">{busy}</p> : problem ? <p className="status-line problem"><strong>That did not work.</strong> {problem}</p> : said ? <p className="status-note">{said}</p> : null}
          </div>
          <Ledger
            caption={`${entries.length} ${entries.length === 1 ? 'item' : 'items'} in ${dir}`}
            rows={entries}
            rowKey={(e) => e.name}
            empty="This folder is empty. Upload a file or make a folder below."
            columns={[
              {
                head: 'Name',
                cell: (e) =>
                  renaming?.from === e.name ? (
                    <form className="row-actions" onSubmit={(ev) => (ev.preventDefault(), renaming.to.trim() && void act({ op: 'rename', path: join(dir, e.name), to: join(dir, renaming.to.trim()) }, 'Renaming…', `Renamed ${e.name} to ${renaming.to.trim()}.`))}>
                      <input aria-label={`New name for ${e.name}`} value={renaming.to} onChange={(ev) => setRenaming({ from: e.name, to: ev.target.value })} autoFocus />
                      <button type="submit" className="linkish">Save</button>
                      <button type="button" className="linkish" onClick={() => setRenaming(null)}>Cancel</button>
                    </form>
                  ) : (
                    <button type="button" className="linkish" onClick={() => (e.kind === 'file' ? read(e) : open(join(dir, e.name)))}>{e.name}{e.kind === 'folder' ? '/' : ''}</button>
                  ),
                mono: true,
              },
              { head: 'Size', cell: (e) => (e.kind === 'file' ? size(e.size) : ''), num: true },
              { head: 'Changed', cell: (e) => date.format(e.mtime) },
              { head: 'Rights', cell: (e) => e.perms, mono: true },
              {
                head: 'Do',
                cell: (e) => (
                  <span className="row-actions">
                    {e.kind === 'file' ? <a href={`/api/session/${id}/file?path=${encodeURIComponent(join(dir, e.name))}`} download={e.name}>Download</a> : null}
                    <button type="button" className="linkish" onClick={() => setRenaming({ from: e.name, to: e.name })}>Rename</button>
                    {doomed === e.name ? (
                      <>
                        <button type="button" className="linkish" onClick={() => act({ op: 'remove', path: join(dir, e.name), kind: e.kind }, 'Deleting…', `Deleted ${e.name}.`)}>Yes, delete it for good</button>
                        <button type="button" className="linkish" onClick={() => setDoomed('')}>Keep</button>
                      </>
                    ) : (
                      <button type="button" className="linkish" onClick={() => setDoomed(e.name)}>Delete</button>
                    )}
                  </span>
                ),
              },
            ]}
          />
          {view ? (
            <section className="block" aria-labelledby="h-view">
              <h2 id="h-view">{view.name}</h2>
              {view.note ? <p className="status-note">{view.note}</p> : null}
              {view.text ? <pre className="raw" tabIndex={0}>{view.text}</pre> : null}
            </section>
          ) : null}
          <div className="fields">
            <div className="field">
              <label htmlFor="up">Upload a file to this folder</label>
              <input id="up" className="file-input" type="file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
            </div>
            <form className="run-form" onSubmit={(e) => (e.preventDefault(), folder.trim() && (void act({ op: 'mkdir', path: join(dir, folder.trim()) }, 'Making the folder…', `Made ${folder.trim()}.`), setFolder('')))}>
              <TextField label="New folder name" value={folder} onChange={setFolder} />
              <div className="actions"><Button type="submit">Make folder</Button></div>
            </form>
          </div>
        </section>
      ) : null}
    </ToolPage>
  );
}

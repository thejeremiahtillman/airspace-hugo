import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { GROUPS } from './catalogue';
import { Home } from './pages/Home';
import { Discover, LanSweep, Wake } from './pages/network';
import { Ping, Ports, Trace } from './pages/reach';
import { Dns, Resolvers, Whois } from './pages/names';
import { Certificate, Http, Mail, Socket, Spider } from './pages/inspect';
import { Subnet, Vendor } from './pages/reckon';
import { Log, NotFound } from './pages/misc';

// The terminal is the heaviest part of the app, so it loads only when someone opens it.
const Ssh = lazy(() => import('./pages/remote').then((m) => ({ default: m.Ssh })));
const Speed = lazy(() => import('./pages/extras').then((m) => ({ default: m.Speed })));
const Bluetooth = lazy(() => import('./pages/extras').then((m) => ({ default: m.Bluetooth })));
const Sftp = lazy(() => import('./pages/remote').then((m) => ({ default: m.Sftp })));

/** null while the first check is in flight, then true or false. */
function useAgent(): boolean | null {
  const [up, setUp] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    const check = () => fetch('/api/health').then((r) => live && setUp(r.ok), () => live && setUp(false));
    check();
    const t = setInterval(check, 5000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  return up;
}

export function App() {
  const up = useAgent();
  const { pathname } = useLocation();
  useEffect(() => window.scrollTo(0, 0), [pathname]);
  return (
    <div className="sheet">
      <a className="skip" href="#main">Skip to the instrument</a>
      <header className="side">
        <Link to="/" className="wordmark" aria-label="Leadline, overview">Leadline</Link>
        <nav className="bar-links" aria-label="Sections">
          <NavLink to="/" end>Instruments</NavLink>
          <NavLink to="/log">Log</NavLink>
        </nav>
        <nav className="side-nav" aria-label="Instruments">
          <ul>
            <li><NavLink to="/" end>Overview</NavLink></li>
          </ul>
          {GROUPS.map((g) => (
            <section key={g.name} aria-labelledby={`nav-${g.name}`}>
              <h2 id={`nav-${g.name}`}>{g.name}</h2>
              <ul>
                {g.items.map((i) => <li key={i.id}><NavLink to={i.path}>{i.name}</NavLink></li>)}
              </ul>
            </section>
          ))}
          <section aria-labelledby="nav-kept">
            <h2 id="nav-kept">Kept</h2>
            <ul>
              <li><NavLink to="/log">Log</NavLink></li>
            </ul>
          </section>
        </nav>
      </header>
      <main id="main" tabIndex={-1}>
        {up === false ? (
          <p className="offline" role="alert">
            <strong>The agent is not running.</strong> Leadline’s instruments run from a small program on this machine. Start it with <code>pnpm dev</code> in the project folder. This notice clears itself once it answers.
          </p>
        ) : null}
        <Suspense fallback={<p className="status-note" role="status">Loading the instrument…</p>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/sweep" element={<LanSweep />} />
          <Route path="/services" element={<Discover />} />
          <Route path="/wake" element={<Wake />} />
          <Route path="/ping" element={<Ping />} />
          <Route path="/trace" element={<Trace />} />
          <Route path="/ports" element={<Ports />} />
          <Route path="/dns" element={<Dns />} />
          <Route path="/resolvers" element={<Resolvers />} />
          <Route path="/whois" element={<Whois />} />
          <Route path="/certificate" element={<Certificate />} />
          <Route path="/http" element={<Http />} />
          <Route path="/spider" element={<Spider />} />
          <Route path="/mail" element={<Mail />} />
          <Route path="/socket" element={<Socket />} />
          <Route path="/bluetooth" element={<Bluetooth />} />
          <Route path="/speed" element={<Speed />} />
          <Route path="/ssh" element={<Ssh />} />
          <Route path="/sftp" element={<Sftp />} />
          <Route path="/subnet" element={<Subnet />} />
          <Route path="/vendor" element={<Vendor />} />
          <Route path="/log" element={<Log />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
      </main>
    </div>
  );
}

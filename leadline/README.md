# Leadline

Twenty network instruments in one app, run from your own machine. It joins the LAN scanner, ping,
traceroute, port scanner, DNS, whois and speed test of a network analyzer with the SSH, SFTP, certificate,
HTTP, spider, mail, socket, Bluetooth, subnet and MAC tools of a network toolbox.

A browser cannot send ICMP, read the ARP table or open raw sockets. So Leadline has two halves: a small
Node agent that does the network work on `127.0.0.1`, and a React app that drives it.

## Run it

Needs Node 20 or newer and pnpm 10.

```sh
pnpm install
pnpm dev            # agent on 127.0.0.1:4177, app on http://localhost:5173
```

Or as one process, with the agent serving the built app:

```sh
pnpm build && pnpm start      # http://127.0.0.1:4177
```

`pnpm test` runs the core unit tests. `pnpm typecheck` checks all four packages.
`node scripts/contrast.mjs` recomputes the colour contrast ratios.

## Layout

| Path | What it is |
|---|---|
| `apps/agent` | Node HTTP server. One endpoint, `POST /api/run/:tool`, streams results as NDJSON. |
| `apps/web` | React 19 and Vite app. One page per instrument, a shared target and a run log. |
| `packages/core` | Pure TypeScript shared by both: IPv4 maths, parsers for ping, traceroute and ARP output, port lists, input checks. Unit tested. |
| `packages/ui` | Design tokens, base styles and the form, ledger and sounding components. |

## Instruments

| Group | Instrument | How it works |
|---|---|---|
| This network | LAN sweep | One echo per address (up to a /22), then the system ARP table for hardware addresses, the bundled IEEE registry for makers, reverse DNS for names. Each device is also asked for its NetBIOS and SNMP name |
| | Service discovery | mDNS (Bonjour) browse and a UPnP SSDP search |
| | Bluetooth | Live scan through `bluetoothctl` on Linux. Paired devices on macOS and Windows. A Web Bluetooth inspector reads a chosen device's services in Chrome and Edge |
| | Wake on LAN | Magic packet to the subnet broadcast address, UDP port 9 |
| Reach | Ping | System `ping`, parsed line by line. Falls back to timing TCP handshakes when there is no ping binary |
| | Traceroute | System `traceroute` or `tracert`. Falls back to ping with a rising hop limit. Optional map: public hops are located through ipwho.is and drawn on a bundled coastline |
| | Speed test | Four download and three upload streams against speed.cloudflare.com |
| | Port scan | TCP connect scan, 256 at a time: open, closed or filtered, with the service banner when the server speaks first |
| Names | DNS lookup | Ten record types, against any server. PTR for IP addresses |
| | Resolver race | Median of three lookups against your resolver and four public ones |
| | Whois | RDAP summary plus classic port 43 whois, following registry referrals |
| Inspect | Certificate | TLS handshake, full chain, days to expiry, trust verdict |
| | HTTP inspector | Manual redirect following, all headers, six security headers checked |
| | Site spider | Same-site crawl up to 100 pages. Obeys robots.txt |
| | Mail check | MX, SPF, DMARC, SMTP greeting and STARTTLS |
| | Socket terminal | Raw TCP or TLS session you type into |
| Sign in | SSH terminal | Shell over `ssh2` in an xterm.js terminal. Password or private key. Host keys remembered in `~/.leadline/known_hosts.json`, and a changed key is refused |
| | SFTP files | Browse, view, upload, download, rename, delete, make folders |
| Reckon | Subnet calculator | Runs in the browser, no agent needed |
| | MAC vendor | Lookup in the bundled IEEE registry |

Left out on purpose: default-password checks against FTP, SSH and web logins, and Shodan device search.
Not built: plain FTP and Telnet clients (both send passwords in the clear), and a local file manager.

## Safety

The agent can scan and connect on your behalf, so it listens on `127.0.0.1` only and refuses any request
whose `Host` or `Origin` is not this machine. That blocks other websites and DNS rebinding. Hostnames are
validated before they reach a system command, and commands run without a shell.

SSH passwords and private keys travel from the page to the agent and on to the server. They are held in
memory for the life of the connection and are never written to disk or to the run log.

Three instruments call outside services, each only when you run it: the speed test (speed.cloudflare.com),
the route map (ipwho.is, public hop addresses only) and the public address button (api.ipify.org).

Scan and crawl only what you run or have permission to test.

## Design

Quality line: reads like a surveyor's field log, and every run ends in one sentence that answers the question.

The look comes from hydrographic charts. Sea-glass paper, green-black type, square corners, hairlines only inside
tables. Latency is drawn as a depth profile and written in chart-sounding notation, with the tenth set
small and low. Readings inside a sentence switch to the data typeface. The palette is called Deep water.
Its dark teal accent is kept for the one primary action on a screen.

Fonts, both self-hosted under the SIL Open Font License:

- **Newsreader**, mostly in italic. Charts letter water features in italic serif, and it stays readable at 15px.
- **Sometype Mono** for addresses and readings. Its slashed zero and wide digits keep `0`, `O`, `1` and `l` apart.

Colour tokens and computed WCAG contrast (light theme, then dark):

| Pair | Light | Dark |
|---|---|---|
| `--text` on `--bg` | 13.74:1 | 14.27:1 |
| `--text` on `--surface` | 15.17:1 | 12.34:1 |
| `--text-muted` on `--bg` | 6.73:1 | 8.08:1 |
| `--text-muted` on `--surface` | 7.43:1 | 6.99:1 |
| `--on-accent` on `--accent` | 6.92:1 | 10.04:1 |
| `--ok` on `--bg` | 6.77:1 | 10.08:1 |
| `--danger` on `--bg` | 6.32:1 | 8.89:1 |
| `--line-strong` (field borders) on `--bg` | 4.47:1 | 4.83:1 |
| `--line-strong` on `--surface` | 4.93:1 | 4.17:1 |

## Credits

Two components come from [Rare UI](https://rareui.com) by Swami Malode: the animated counter on the speed
test and the password field on the SSH and SFTP sign-in forms. Both live in `apps/web/src/components/ui`
with their changes listed at the top of each file, and both were restyled to the rules above: no gradient
mask, no bounce, square corners, token colours, 44px toggle. They bring in Motion and Tailwind 4, which is
loaded without its reset so the base styles here stay in charge.

Rare UI is licensed MIT with the Commons Clause and an attribution condition. Keep the visible link to
rareui.com (it sits on the Overview page), keep the notice in the source files, and do not sell or
redistribute the components on their own. The licence text is in `apps/web/src/components/ui/RAREUI-LICENSE`.

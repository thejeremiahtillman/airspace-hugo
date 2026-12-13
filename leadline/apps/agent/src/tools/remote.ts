import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import { Client, type ConnectConfig, type SFTPWrapper } from 'ssh2';
import { sessions } from '../sessions';
import { host, int, resolveHost, str, UserError, type Ctx, type Params, type Tool } from '../util';

/** Host keys seen before, so a changed key is caught the way OpenSSH catches it. */
const KNOWN = path.join(os.homedir(), '.leadline', 'known_hosts.json');
const readKnown = (): Record<string, string> => {
  try {
    return JSON.parse(fs.readFileSync(KNOWN, 'utf8'));
  } catch {
    return {};
  }
};
function remember(where: string, print: string) {
  fs.mkdirSync(path.dirname(KNOWN), { recursive: true, mode: 0o700 });
  fs.writeFileSync(KNOWN, JSON.stringify({ ...readKnown(), [where]: print }, null, 2), { mode: 0o600 });
}

/** Sign in over SSH. Passwords and keys pass through to the server and are never stored or logged. */
async function connect(p: Params, ctx: Ctx): Promise<{ conn: Client; label: string }> {
  const name = host(p);
  const port = int(p, 'port', 22, 1, 65535);
  const username = str(p, 'user');
  if (!username) throw new UserError('Enter the user name to sign in as.');
  const key = typeof p.key === 'string' && p.key.trim() ? p.key : undefined;
  const password = typeof p.password === 'string' && p.password ? p.password : undefined;
  if (!key && !password) throw new UserError('Enter a password or paste a private key.');
  const { address } = await resolveHost(name);
  const where = `${name}:${port}`;
  const known = readKnown()[where];
  let print = '';
  let changed = false;
  const conn = new Client();
  const config: ConnectConfig = {
    host: address,
    port,
    username,
    password,
    privateKey: key,
    passphrase: typeof p.passphrase === 'string' && p.passphrase ? p.passphrase : undefined,
    readyTimeout: 12000,
    keepaliveInterval: 20000,
    hostHash: 'sha256',
    hostVerifier: (hash: string) => {
      print = `SHA256:${Buffer.from(hash, 'hex').toString('base64').replace(/=+$/, '')}`;
      changed = Boolean(known && known !== print && p.acceptKey !== print);
      return !changed;
    },
  };
  await new Promise<void>((resolve, reject) => {
    ctx.signal.addEventListener('abort', () => conn.end(), { once: true });
    conn.once('ready', resolve);
    conn.once('error', (e: Error & { level?: string }) => {
      if (changed) {
        return reject(new UserError(`The host key of ${where} has changed since you last connected. It was ${known} and is now ${print}. If the server was reinstalled, tick “Accept the new host key” and connect again. If not, someone may be intercepting the connection.`));
      }
      if (e.level === 'client-authentication') return reject(new UserError(`${where} refused that ${key ? 'key' : 'password'} for ${username}.`));
      if (/passphrase|parse|privateKey/i.test(e.message)) return reject(new UserError(`That private key could not be read: ${e.message}.`));
      reject(new UserError(`Could not reach SSH on ${where} (${(e as NodeJS.ErrnoException).code ?? e.message}). Check the port with a port scan.`));
    });
    try {
      conn.connect(config);
    } catch (e) {
      reject(new UserError(`That private key could not be read: ${(e as Error).message}.`));
    }
  });
  if (known !== print) remember(where, print);
  ctx.meta({ address, hostKey: print, firstVisit: !known, user: username });
  return { conn, label: `${username}@${name}` };
}

export const ssh: Tool = async (p, ctx) => {
  const { conn, label } = await connect(p, ctx);
  const id = randomUUID();
  const started = Date.now();
  await new Promise<void>((resolve, reject) => {
    conn.shell({ term: 'xterm-256color', cols: int(p, 'cols', 80, 20, 400), rows: int(p, 'rows', 24, 5, 200) }, (err, stream) => {
      if (err) return reject(new UserError(`Signed in, but the server would not open a shell (${err.message}).`));
      const utf8 = new StringDecoder('utf8');
      let n = 0;
      sessions.set(id, {
        write: (data) => void stream.write(data),
        call: async (body) => {
          if (body.op === 'resize') stream.setWindow(int(body, 'rows', 24, 5, 200), int(body, 'cols', 80, 20, 400), 0, 0);
          return { ok: true };
        },
      });
      ctx.meta({ session: id, connected: true });
      const out = (d: Buffer) => ctx.row(`o${n++}`, { text: utf8.write(d) });
      stream.on('data', out);
      stream.stderr.on('data', out);
      stream.on('close', () => conn.end());
    });
    conn.on('close', () => {
      sessions.delete(id);
      ctx.meta({ connected: false });
      resolve();
    });
  });
  return `Shell on ${label} closed after ${Math.max(1, Math.round((Date.now() - started) / 1000))} seconds`;
};

const KIND = (mode: number) => ((mode & 0o170000) === 0o040000 ? 'folder' : (mode & 0o170000) === 0o120000 ? 'link' : 'file');
const perms = (mode: number) => [...'rwxrwxrwx'].map((c, i) => (mode & (1 << (8 - i)) ? c : '-')).join('');

export const sftp: Tool = async (p, ctx) => {
  const { conn, label } = await connect(p, ctx);
  const id = randomUUID();
  const s = await new Promise<SFTPWrapper>((resolve, reject) =>
    conn.sftp((e, sftp) => (e ? reject(new UserError(`Signed in, but the server does not offer SFTP (${e.message}).`)) : resolve(sftp))),
  );
  const wrap = <T>(fn: (cb: (e: Error | null | undefined, v?: T) => void) => void) =>
    new Promise<T>((resolve, reject) => fn((e, v) => (e ? reject(new UserError(sftpWhy(e))) : resolve(v as T))));
  const need = (b: Params, k: string) => {
    const v = str(b, k);
    if (!v) throw new UserError('No path given.');
    return v;
  };
  sessions.set(id, {
    async call(b) {
      switch (b.op) {
        case 'list': {
          const dir = await wrap<string>((cb) => s.realpath(str(b, 'path') || '.', cb));
          const list = await wrap<{ filename: string; attrs: { mode: number; size: number; mtime: number } }[]>((cb) => s.readdir(dir, cb));
          return {
            path: dir,
            entries: list
              .map((e) => ({ name: e.filename, kind: KIND(e.attrs.mode), size: e.attrs.size, mtime: e.attrs.mtime * 1000, perms: perms(e.attrs.mode) }))
              .sort((a, z) => Number(z.kind === 'folder') - Number(a.kind === 'folder') || a.name.localeCompare(z.name)),
          };
        }
        case 'read': {
          const file = need(b, 'path');
          const st = await wrap<{ size: number }>((cb) => s.stat(file, cb));
          const chunks: Buffer[] = [];
          await new Promise<void>((resolve, reject) =>
            s.createReadStream(file, { start: 0, end: Math.min(st.size, 262144) - 1 }).on('data', (c: Buffer) => chunks.push(c)).on('end', resolve).on('error', (e: Error) => reject(new UserError(sftpWhy(e)))),
          );
          const buf = Buffer.concat(chunks);
          const binary = buf.subarray(0, 4096).includes(0);
          return { size: st.size, truncated: st.size > 262144, binary, text: binary ? '' : buf.toString('utf8') };
        }
        case 'mkdir':
          return wrap((cb) => s.mkdir(need(b, 'path'), cb)).then(() => ({ ok: true }));
        case 'rename':
          return wrap((cb) => s.rename(need(b, 'path'), need(b, 'to'), cb)).then(() => ({ ok: true }));
        case 'remove':
          return wrap((cb) => (b.kind === 'folder' ? s.rmdir(need(b, 'path'), cb) : s.unlink(need(b, 'path'), cb))).then(() => ({ ok: true }));
        default:
          throw new UserError('Unknown file operation.');
      }
    },
    async download(file) {
      const st = await wrap<{ size: number }>((cb) => s.stat(file, cb));
      return { size: st.size, stream: s.createReadStream(file) };
    },
    upload: (file, body) =>
      new Promise<void>((resolve, reject) => {
        const out = s.createWriteStream(file);
        out.on('close', () => resolve()).on('error', (e: Error) => reject(new UserError(sftpWhy(e))));
        body.on('error', reject).pipe(out);
      }),
  });
  const home = await wrap<string>((cb) => s.realpath('.', cb)).catch(() => '/');
  ctx.meta({ session: id, connected: true, home });
  await new Promise<void>((resolve) => conn.on('close', () => resolve()));
  sessions.delete(id);
  ctx.meta({ connected: false });
  return `File session on ${label} closed`;
};

function sftpWhy(e: Error & { code?: number | string }): string {
  if (e.code === 2) return 'No such file or folder on the server.';
  if (e.code === 3) return 'The server says you do not have permission for that.';
  if (e.code === 4) return 'The server refused. A folder must be empty before it can be removed, and a name must not already be taken.';
  return `The server refused: ${e.message}.`;
}

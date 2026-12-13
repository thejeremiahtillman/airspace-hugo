import { useCallback, useEffect, useRef, useState } from 'react';
import type { RunEvent } from '@leadline/core';
import { addLog } from './store';

export type Row = Record<string, any> & { id: string };

export interface RunState {
  status: 'idle' | 'running' | 'done' | 'error' | 'stopped';
  rows: Row[];
  meta: Record<string, any>;
  notes: string[];
  progress: { done: number; total: number } | null;
  summary: string;
  error: string;
  target: string;
}

const IDLE: RunState = { status: 'idle', rows: [], meta: {}, notes: [], progress: null, summary: '', error: '', target: '' };
const AGENT_DOWN = 'The Leadline agent is not answering on this machine. Start it with “pnpm dev” in the project folder, then run this again.';

function reduce(s: RunState, e: RunEvent): RunState {
  switch (e.t) {
    case 'row': {
      const i = s.rows.findIndex((r) => r.id === e.id);
      if (i === -1) return { ...s, rows: [...s.rows, { ...e.data, id: e.id }] };
      const rows = s.rows.slice();
      rows[i] = { ...rows[i]!, ...e.data };
      return { ...s, rows };
    }
    case 'meta':
      return { ...s, meta: { ...s.meta, ...e.data } };
    case 'note':
      return { ...s, notes: [...s.notes, e.text] };
    case 'progress':
      return { ...s, progress: { done: e.done, total: e.total } };
    case 'done':
      return { ...s, status: 'done', summary: e.summary, progress: null };
    case 'error':
      return { ...s, status: 'error', error: e.message, progress: null };
  }
}

/**
 * Runs one instrument on the agent and folds its event stream into state.
 * Rows that share an id are merged, so a late fact (a hostname, a maker) fills in its row.
 */
export function useRun(tool: string, opts: { log?: boolean; onRow?: (data: Record<string, any>) => void } = {}) {
  const onRow = useRef(opts.onRow);
  onRow.current = opts.onRow;
  const [state, setState] = useState<RunState>(IDLE);
  const ctl = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    ctl.current?.abort();
    ctl.current = null;
    setState((s) => (s.status === 'running' ? { ...s, status: 'stopped', progress: null } : s));
  }, []);

  useEffect(() => () => ctl.current?.abort(), []);

  const start = useCallback(
    async (params: Record<string, unknown>, target = '') => {
      ctl.current?.abort();
      const mine = new AbortController();
      ctl.current = mine;
      let s: RunState = { ...IDLE, status: 'running', target };
      setState(s);
      const apply = (e: RunEvent) => {
        if (ctl.current !== mine) return;
        // A terminal stream has no end, so its rows go straight to the caller instead of piling up in state.
        if (e.t === 'row' && onRow.current) return onRow.current(e.data);
        s = reduce(s, e);
        setState(s);
      };
      try {
        const res = await fetch(`/api/run/${tool}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params), signal: mine.signal });
        if (!res.ok || !res.body) throw new Error(res.status >= 500 ? AGENT_DOWN : ((await res.json().catch(() => null))?.error ?? AGENT_DOWN));
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += value;
          const lines = buf.split('\n');
          buf = lines.pop() ?? '';
          for (const line of lines) if (line) apply(JSON.parse(line) as RunEvent);
        }
        if (s.status === 'running') apply({ t: 'error', message: 'The agent stopped answering before the run finished. Check that it is still running.' });
      } catch (e) {
        if (mine.signal.aborted) return;
        apply({ t: 'error', message: e instanceof TypeError ? AGENT_DOWN : (e as Error).message });
      }
      if (ctl.current === mine) ctl.current = null;
      if (opts.log !== false && (s.status === 'done' || s.status === 'error')) {
        addLog({ at: Date.now(), tool, target, summary: s.status === 'done' ? s.summary : s.error, ok: s.status === 'done' });
      }
    },
    [tool, opts.log],
  );

  return { ...state, start, stop, running: state.status === 'running' };
}

export type Run = ReturnType<typeof useRun>;

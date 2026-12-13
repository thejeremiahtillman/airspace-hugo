import { useCallback, useSyncExternalStore } from 'react';

/** Small localStorage-backed stores. Every instrument shares one target and one log. */
function makeStore<T>(key: string, initial: T) {
  let value: T = initial;
  try {
    const raw = localStorage.getItem(key);
    if (raw) value = JSON.parse(raw) as T;
  } catch {
    /* storage is unavailable or the value is stale; start fresh */
  }
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) {
      value = next;
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* private mode: keep it in memory */
      }
      subs.forEach((f) => f());
    },
    subscribe(f: () => void) {
      subs.add(f);
      return () => void subs.delete(f);
    },
  };
}

export interface LogEntry {
  at: number;
  tool: string;
  target: string;
  summary: string;
  ok: boolean;
}

const target = makeStore<string>('leadline.target', '');
const log = makeStore<LogEntry[]>('leadline.log', []);

/** The host you last aimed an instrument at. It follows you from page to page. */
export function useTarget(): [string, (v: string) => void] {
  return [useSyncExternalStore(target.subscribe, target.get), useCallback((v: string) => target.set(v.trim()), [])];
}

export const useLog = (): LogEntry[] => useSyncExternalStore(log.subscribe, log.get);
export const addLog = (e: LogEntry) => log.set([e, ...log.get()].slice(0, 200));
export const clearLog = () => log.set([]);

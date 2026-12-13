import type { ReactNode } from 'react';

export interface Column<R> {
  head: string;
  cell: (row: R) => ReactNode;
  num?: boolean;
  mono?: boolean;
}

interface Props<R> {
  caption?: ReactNode;
  columns: Column<R>[];
  rows: R[];
  rowKey: (row: R, i: number) => string | number;
  /** Shown in place of the table when there is nothing to list. */
  empty?: ReactNode;
}

export function Ledger<R>({ caption, columns, rows, rowKey, empty }: Props<R>) {
  if (!rows.length) return empty ? <p className="ledger-empty">{empty}</p> : null;
  const cls = (c: Column<R>) => [c.num && 'num', (c.mono || c.num) && 'mono'].filter(Boolean).join(' ') || undefined;
  return (
    <div className="ledger-wrap" tabIndex={0} role="region" aria-label={typeof caption === 'string' ? caption : 'Results'}>
      <table className="ledger">
        {caption ? <caption>{caption}</caption> : null}
        <thead>
          <tr>{columns.map((c) => <th key={c.head} scope="col" className={c.num ? 'num' : undefined}>{c.head}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={rowKey(r, i)}>{columns.map((c) => <td key={c.head} className={cls(c)}>{c.cell(r)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

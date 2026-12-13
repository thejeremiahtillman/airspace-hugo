import type { ButtonHTMLAttributes } from 'react';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'plain';
  /** While true the button shows busyLabel, keeps its width and cannot be pressed again. */
  busy?: boolean;
  busyLabel?: string;
}

export function Button({ variant = 'plain', busy, busyLabel, children, disabled, type = 'button', ...rest }: Props) {
  return (
    <button {...rest} type={type} className={`btn ${rest.className ?? ''}`} data-variant={variant} data-busy={busy || undefined} disabled={disabled || busy}>
      <span style={{ display: 'grid' }}>
        <span style={{ gridArea: '1 / 1', visibility: busy ? 'hidden' : 'visible' }}>{children}</span>
        <span style={{ gridArea: '1 / 1', visibility: busy ? 'visible' : 'hidden' }} aria-hidden={!busy}>{busyLabel ?? children}</span>
      </span>
    </button>
  );
}

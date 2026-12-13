import { splitSounding } from '@leadline/core';

/** A measured value in chart notation. Screen readers get the plain decimal. */
export function Sounding({ value, unit = 'ms' }: { value: number | null | undefined; unit?: string }) {
  if (value === null || value === undefined) return <span className="snd" aria-label="no reading">–</span>;
  const { whole, frac } = splitSounding(value);
  const words = unit === 'ms' ? 'milliseconds' : unit;
  return (
    <span className="snd" role="text" aria-label={`${value >= 100 ? Math.round(value) : value.toFixed(1)} ${words}`}>
      <span aria-hidden="true">
        {whole}
        {frac ? <sub>{frac}</sub> : null}
        {unit ? <span className="unit">{unit}</span> : null}
      </span>
    </span>
  );
}

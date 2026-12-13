import { splitSounding } from '@leadline/core';

export interface Point {
  label: string;
  value: number | null;
}

/**
 * Latency drawn the way a survey draws depth: a waterline, a lead dropped at each station,
 * and the bed joined between them. Slow is deep. A station with no answer is a broken line.
 */
export function Profile({ points, caption }: { points: Point[]; caption: string }) {
  if (points.length < 2) return null;
  const W = 720;
  const H = 220;
  const top = 28;
  const floor = H - 44;
  const pad = 18;
  const max = Math.max(1, ...points.map((p) => p.value ?? 0));
  const x = (i: number) => pad + (i * (W - pad * 2)) / (points.length - 1);
  const y = (v: number) => top + (v / max) * (floor - top);
  const labelEvery = Math.ceil(points.length / 14);
  const bed: string[] = [];
  let pen = false;
  points.forEach((p, i) => {
    if (p.value === null) pen = false;
    else {
      bed.push(`${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`);
      pen = true;
    }
  });
  const deepest = points.reduce((a, p, i) => ((p.value ?? -1) > (points[a]!.value ?? -1) ? i : a), 0);
  return (
    <figure className="profile">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={caption} preserveAspectRatio="xMidYMid meet">
        <line x1={0} x2={W} y1={top} y2={top} className="p-water" />
        {points.map((p, i) => (
          <g key={i}>
            {p.value === null ? (
              <>
                <line x1={x(i)} x2={x(i)} y1={top} y2={floor} className="p-lost" />
                <path d={`M${x(i) - 4} ${floor - 4}l8 8m0 -8l-8 8`} className="p-cross" />
              </>
            ) : (
              <>
                <line x1={x(i)} x2={x(i)} y1={top} y2={y(p.value)} className="p-lead" />
                <rect x={x(i) - 2.5} y={y(p.value) - 2.5} width={5} height={5} className={i === deepest ? 'p-weight p-deep' : 'p-weight'} />
              </>
            )}
            {i % labelEvery === 0 || i === deepest ? (
              <text x={x(i)} y={H - 22} textAnchor="middle" className={i === deepest ? 'p-num p-num-deep' : 'p-num'}>
                {p.value === null ? '×' : sounding(p.value)}
              </text>
            ) : null}
            {i % labelEvery === 0 ? <text x={x(i)} y={H - 6} textAnchor="middle" className="p-label">{p.label}</text> : null}
          </g>
        ))}
        <path d={bed.join('')} className="p-bed" />
      </svg>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

function sounding(v: number) {
  const { whole, frac } = splitSounding(v);
  return (
    <>
      {whole}
      {frac ? <tspan dy="3" fontSize="9">{frac}</tspan> : null}
    </>
  );
}
